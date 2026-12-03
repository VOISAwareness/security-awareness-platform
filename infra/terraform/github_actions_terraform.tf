# The role the "Terraform" GitHub Actions workflow (.github/workflows/terraform.yml)
# runs as, so plan/apply can be run from GitHub instead of a laptop or Codespace.
#
# Bootstrap: a person applies this file once (Codespace or CloudShell); after
# that the workflow works. Changes to this file are always applied by a person:
# the role's name is outside the ${var.name_prefix}-* pattern its IAM rights
# cover, so the workflow can read this role but never widen its own access.
#
# Guard rails, on top of the workflow's "no destroy unless ticked" check:
# - only workflow runs on main can assume it (not branches, not pull requests);
# - every right is scoped to this project's resources;
# - the bucket, the tables and the API itself can never be deleted by it.

locals {
  github_repository = var.github_repository
  github_owner      = split("/", var.github_repository)[0]
  github_repo_name  = split("/", var.github_repository)[1]
  account_id        = data.aws_caller_identity.current.account_id
  region            = data.aws_region.current.region
  project_roles     = "arn:aws:iam::${local.account_id}:role/${var.name_prefix}-*"
  project_tables    = "arn:aws:dynamodb:${local.region}:${local.account_id}:table/${var.name_prefix}-*"
  project_functions = "arn:aws:lambda:${local.region}:${local.account_id}:function:${var.name_prefix}-*"
  project_rules     = "arn:aws:events:${local.region}:${local.account_id}:rule/${var.name_prefix}-*"
  project_topics    = "arn:aws:sns:${local.region}:${local.account_id}:${var.name_prefix}-*"
  project_ses_sets  = "arn:aws:ses:${local.region}:${local.account_id}:configuration-set/${var.name_prefix}-*"
  event_mappings    = "arn:aws:lambda:${local.region}:${local.account_id}:event-source-mapping:*"
  api_arn           = "arn:aws:apigateway:${local.region}::/apis/${aws_apigatewayv2_api.main.id}"
}

resource "aws_iam_role" "github_terraform" {
  name                 = "GitHubActionsTerraformRole"
  description          = "Terraform plan/apply from the GitHub Actions workflow on main"
  max_session_duration = 3600

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      # GitHub's sign-in to AWS: made by hand here, by github_oidc.tf in a new account.
      Principal = {
        Federated = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com"
      }
      Action = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = [
            "repo:${local.github_repository}:ref:refs/heads/main",
            # The same claim when the org's OIDC subject carries owner/repo IDs.
            "repo:${local.github_owner}@*/${local.github_repo_name}@*:ref:refs/heads/main",
          ]
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "github_terraform" {
  name = "terraform-project-resources"
  role = aws_iam_role.github_terraform.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "StateFile"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.assets.arn}/terraform/state/*"
      },
      {
        Sid    = "AssetsBucketSettings"
        Effect = "Allow"
        Action = [
          "s3:ListBucket",
          "s3:GetBucket*",
          "s3:GetAccelerateConfiguration",
          "s3:GetEncryptionConfiguration",
          "s3:GetLifecycleConfiguration",
          "s3:GetReplicationConfiguration",
          "s3:PutBucketCORS",
          "s3:PutBucketTagging",
          "s3:PutEncryptionConfiguration",
        ]
        Resource = aws_s3_bucket.assets.arn
      },
      {
        # Alarms and the dashboard (monitoring.tf), by this project's names.
        Sid    = "AlarmsAndDashboards"
        Effect = "Allow"
        Action = [
          "cloudwatch:PutMetricAlarm",
          "cloudwatch:DeleteAlarms",
          "cloudwatch:ListTagsForResource",
          "cloudwatch:TagResource",
          "cloudwatch:UntagResource",
          "cloudwatch:PutDashboard",
          "cloudwatch:GetDashboard",
          "cloudwatch:DeleteDashboards",
        ]
        Resource = [
          "arn:aws:cloudwatch:${local.region}:${local.account_id}:alarm:${var.name_prefix}-*",
          "arn:aws:cloudwatch::${local.account_id}:dashboard/${var.name_prefix}-*",
        ]
      },
      {
        # Reading alarms and dashboards has no resource-level scope.
        Sid      = "DescribeAlarmsAndDashboards"
        Effect   = "Allow"
        Action   = ["cloudwatch:DescribeAlarms", "cloudwatch:ListDashboards"]
        Resource = "*"
      },
      {
        Sid    = "Tables"
        Effect = "Allow"
        Action = [
          "dynamodb:Describe*",
          "dynamodb:ListTagsOfResource",
          "dynamodb:GetResourcePolicy",
          "dynamodb:CreateTable",
          "dynamodb:UpdateTable",
          "dynamodb:UpdateTimeToLive",
          "dynamodb:UpdateContinuousBackups",
          "dynamodb:TagResource",
          "dynamodb:UntagResource",
        ]
        Resource = [local.project_tables, "${local.project_tables}/index/*"]
      },
      {
        Sid    = "Functions"
        Effect = "Allow"
        Action = [
          "lambda:Get*",
          "lambda:List*",
          "lambda:CreateFunction",
          "lambda:UpdateFunctionCode",
          "lambda:UpdateFunctionConfiguration",
          "lambda:DeleteFunction",
          "lambda:AddPermission",
          "lambda:RemovePermission",
          "lambda:TagResource",
          "lambda:UntagResource",
          # versioned releases (phase 4b): each change is a numbered version and
          # callers use the function's "live" alias, so a release is undone by
          # pointing the alias back. Provisioned concurrency also sits on an alias
          # (production settings, phase 5). The pattern covers every version and
          # alias ARN (function:<name>:<qualifier>).
          "lambda:PublishVersion",
          "lambda:CreateAlias",
          "lambda:UpdateAlias",
          "lambda:DeleteAlias",
          "lambda:PutProvisionedConcurrencyConfig",
          "lambda:DeleteProvisionedConcurrencyConfig",
        ]
        Resource = local.project_functions
      },
      {
        # Triggers (event source mappings), e.g. events stream -> points-engine.
        # Their IDs are random, so writes are scoped by the function they call.
        Sid       = "FunctionTriggers"
        Effect    = "Allow"
        Action    = ["lambda:CreateEventSourceMapping", "lambda:UpdateEventSourceMapping", "lambda:DeleteEventSourceMapping"]
        Resource  = local.event_mappings
        Condition = { StringLike = { "lambda:FunctionArn" = local.project_functions } }
      },
      {
        Sid      = "FunctionTriggersReadAndTag"
        Effect   = "Allow"
        Action   = ["lambda:GetEventSourceMapping", "lambda:ListTags", "lambda:TagResource", "lambda:UntagResource"]
        Resource = local.event_mappings
      },
      {
        # Has no resource to scope to.
        Sid      = "ListFunctionTriggers"
        Effect   = "Allow"
        Action   = "lambda:ListEventSourceMappings"
        Resource = "*"
      },
      {
        Sid    = "FunctionRoles"
        Effect = "Allow"
        Action = [
          "iam:GetRole",
          "iam:GetRolePolicy",
          "iam:ListRolePolicies",
          "iam:ListAttachedRolePolicies",
          "iam:ListInstanceProfilesForRole",
          "iam:ListRoleTags",
          "iam:CreateRole",
          "iam:UpdateRole",
          "iam:UpdateRoleDescription",
          "iam:UpdateAssumeRolePolicy",
          "iam:DeleteRole",
          "iam:PutRolePolicy",
          "iam:DeleteRolePolicy",
          "iam:TagRole",
          "iam:UntagRole",
        ]
        Resource = local.project_roles
      },
      {
        # Only the AWS logging policy may be attached, never e.g. AdministratorAccess.
        Sid       = "FunctionRolesLoggingOnly"
        Effect    = "Allow"
        Action    = ["iam:AttachRolePolicy", "iam:DetachRolePolicy"]
        Resource  = local.project_roles
        Condition = { ArnEquals = { "iam:PolicyARN" = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" } }
      },
      {
        Sid       = "PassRolesToLambdaOnly"
        Effect    = "Allow"
        Action    = "iam:PassRole"
        Resource  = local.project_roles
        Condition = { StringEquals = { "iam:PassedToService" = "lambda.amazonaws.com" } }
      },
      {
        # The project's SQS queues (e.g. tracking's follow-up writes and their
        # dead-letter queue), named ${var.name_prefix}-*; never anyone else's.
        Sid    = "ProjectQueues"
        Effect = "Allow"
        Action = [
          "sqs:CreateQueue",
          "sqs:DeleteQueue",
          "sqs:GetQueueAttributes",
          "sqs:SetQueueAttributes",
          "sqs:GetQueueUrl",
          "sqs:ListQueueTags",
          "sqs:TagQueue",
          "sqs:UntagQueue",
        ]
        Resource = "arn:aws:sqs:${local.region}:${local.account_id}:${var.name_prefix}-*"
      },
      {
        # Schedules (EventBridge rules), e.g. every minute -> campaign-scheduler.
        Sid    = "Schedules"
        Effect = "Allow"
        Action = [
          "events:DescribeRule",
          "events:PutRule",
          "events:DeleteRule",
          "events:EnableRule",
          "events:DisableRule",
          "events:ListTargetsByRule",
          "events:PutTargets",
          "events:RemoveTargets",
          "events:ListTagsForResource",
          "events:TagResource",
          "events:UntagResource",
        ]
        Resource = local.project_rules
      },
      {
        # The announcement feedback topic (announcement_feedback.tf) and its
        # Lambda subscription.
        Sid    = "FeedbackTopics"
        Effect = "Allow"
        Action = [
          "sns:CreateTopic",
          "sns:DeleteTopic",
          "sns:GetTopicAttributes",
          "sns:SetTopicAttributes",
          "sns:ListTagsForResource",
          "sns:TagResource",
          "sns:UntagResource",
          "sns:Subscribe",
          "sns:Unsubscribe",
          "sns:GetSubscriptionAttributes",
          "sns:SetSubscriptionAttributes",
          "sns:ListSubscriptionsByTopic",
        ]
        Resource = local.project_topics
      },
      {
        # The announcements SES configuration set and its event destination.
        Sid    = "SesConfigurationSets"
        Effect = "Allow"
        Action = [
          "ses:CreateConfigurationSet",
          "ses:DeleteConfigurationSet",
          "ses:CreateConfigurationSetEventDestination",
          "ses:UpdateConfigurationSetEventDestination",
          "ses:DeleteConfigurationSetEventDestination",
        ]
        Resource = local.project_ses_sets
      },
      {
        # ses:DescribeConfigurationSet is the one action of the six that IAM
        # does not support resource-level permissions for: scoped to a
        # configuration-set ARN the statement never matches, and every plan
        # fails refreshing aws_ses_configuration_set.announcements with
        # AccessDenied. It has to be granted on "*".
        #
        # Verified with iam:SimulatePrincipalPolicy against this role: the
        # other five are "allowed" on the project ARN, this one is
        # "implicitDeny" on the very same ARN in the very same statement.
        #
        # Widening is read-only and limited to this one call; writes stay
        # scoped to ${var.name_prefix}-* above.
        Sid      = "SesDescribeConfigurationSet"
        Effect   = "Allow"
        Action   = ["ses:DescribeConfigurationSet"]
        Resource = "*"
      },
      {
        # Read itself so plans can refresh this file; never write itself.
        Sid      = "ReadOwnRole"
        Effect   = "Allow"
        Action   = ["iam:GetRole", "iam:GetRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:ListRoleTags"]
        Resource = aws_iam_role.github_terraform.arn
      },
      {
        # Read (never write) the hand-made role deploy-lambda.yml assumes, so a
        # plan from the workflow can refresh the inline policy Terraform keeps on
        # it (github_actions_lambda_deploy.tf). Its policy is changed from a terminal.
        Sid      = "ReadLambdaDeployRole"
        Effect   = "Allow"
        Action   = ["iam:GetRole", "iam:GetRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies", "iam:ListRoleTags"]
        Resource = "arn:aws:iam::${local.account_id}:role/GitHubActionsLambdaDeployRole"
      },
      {
        # Read GitHub's sign-in, which a new account keeps in Terraform
        # (github_oidc.tf); changed only from a terminal.
        Sid      = "ReadGitHubSignIn"
        Effect   = "Allow"
        Action   = ["iam:GetOpenIDConnectProvider", "iam:ListOpenIDConnectProviderTags"]
        Resource = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com"
      },
      {
        Sid      = "Api"
        Effect   = "Allow"
        Action   = ["apigateway:GET", "apigateway:POST", "apigateway:PUT", "apigateway:PATCH", "apigateway:DELETE"]
        Resource = ["${local.api_arn}/*", "arn:aws:apigateway:${local.region}::/tags/*"]
      },
      {
        Sid      = "ApiItself"
        Effect   = "Allow"
        Action   = ["apigateway:GET", "apigateway:PATCH", "apigateway:PUT"]
        Resource = local.api_arn
      },
      {
        # The app's CDN (scorm_cdn.tf): training packages and the API. Distributions and origin
        # access controls have no names to scope by at create time; deleting a
        # distribution is left to a person.
        Sid    = "ScormCdn"
        Effect = "Allow"
        Action = [
          "cloudfront:CreateDistribution",
          "cloudfront:UpdateDistribution",
          "cloudfront:GetDistribution",
          "cloudfront:GetDistributionConfig",
          "cloudfront:ListDistributions",
          "cloudfront:ListTagsForResource",
          "cloudfront:TagResource",
          "cloudfront:UntagResource",
          "cloudfront:CreateOriginAccessControl",
          "cloudfront:GetOriginAccessControl",
          "cloudfront:GetOriginAccessControlConfig",
          "cloudfront:UpdateOriginAccessControl",
          "cloudfront:ListOriginAccessControls",
          "cloudfront:GetCachePolicy",
          "cloudfront:GetCachePolicyConfig",
          "cloudfront:ListCachePolicies",
          "cloudfront:CreateCachePolicy",
          "cloudfront:UpdateCachePolicy",
          "cloudfront:GetOriginRequestPolicy",
          "cloudfront:GetResponseHeadersPolicy",
        ]
        Resource = "*"
      },
      {
        Sid    = "ScormCdnFunction"
        Effect = "Allow"
        Action = [
          "cloudfront:CreateFunction",
          "cloudfront:UpdateFunction",
          "cloudfront:PublishFunction",
          "cloudfront:DescribeFunction",
          "cloudfront:GetFunction",
        ]
        Resource = "arn:aws:cloudfront::${local.account_id}:function/${var.name_prefix}-*"
      },
      {
        # The bucket policy that lets only that distribution read training-content/.
        Sid      = "AssetsBucketPolicy"
        Effect   = "Allow"
        Action   = ["s3:PutBucketPolicy"]
        Resource = aws_s3_bucket.assets.arn
      },
      {
        # Data can only be destroyed by a person, whatever the plan says.
        Sid    = "NeverDeleteData"
        Effect = "Deny"
        Action = ["s3:DeleteBucket", "dynamodb:DeleteTable", "apigateway:DELETE"]
        Resource = [
          aws_s3_bucket.assets.arn,
          local.project_tables,
          local.api_arn,
        ]
      },
    ]
  })
}

output "github_terraform_role_arn" {
  description = "Role the Terraform GitHub Actions workflow assumes"
  value       = aws_iam_role.github_terraform.arn
}
