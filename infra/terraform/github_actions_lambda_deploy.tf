# The Lambda deploy role (GitHubActionsLambdaDeployRole): deploy-lambda.yml
# assumes it to ship the code of the five functions in legacy_lambdas.tf.
# In the free account it was made by hand and stays that way
# (var.create_lambda_deploy_role = false); a new account gets it below, with
# the one permission the hand-made one had for this (UpdateFunctionCode).
# Either way Terraform keeps one inline policy on it so each deploy can also
# publish a numbered version and point the function's "live" alias at it
# (phase 4b-3; docs/runbooks/rollback.md).
#
# Like changes to the Terraform role, this is applied from a terminal: the
# Terraform role may only change roles named after this project.
#   cd infra/terraform && AWS_PROFILE=vshield terraform plan / apply

locals {
  legacy_deploy_functions = [
    for name in keys(local.legacy_lambdas) :
    "arn:aws:lambda:${local.region}:${local.account_id}:function:${var.name_prefix}-${name}"
  ]
}

resource "aws_iam_role" "lambda_deploy" {
  count                = var.create_lambda_deploy_role ? 1 : 0
  name                 = "GitHubActionsLambdaDeployRole"
  description          = "Lambda code deploys from the GitHub Actions workflow on main"
  max_session_duration = 3600
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = "arn:aws:iam::${local.account_id}:oidc-provider/token.actions.githubusercontent.com" }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = [
            "repo:${local.github_repository}:ref:refs/heads/main",
            "repo:${local.github_owner}@*/${local.github_repo_name}@*:ref:refs/heads/main",
          ]
        }
      }
    }]
  })
  depends_on = [aws_iam_openid_connect_provider.github]
}

resource "aws_iam_role_policy" "lambda_deploy_code" {
  count = var.create_lambda_deploy_role ? 1 : 0
  name  = "deploy-code"
  role  = aws_iam_role.lambda_deploy[0].name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:UpdateFunctionCode"
      Resource = local.legacy_deploy_functions
    }]
  })
}

resource "aws_iam_role_policy" "lambda_deploy_versions" {
  name = "publish-versions-and-move-live"
  # the role, made here or by hand
  role = var.create_lambda_deploy_role ? aws_iam_role.lambda_deploy[0].name : "GitHubActionsLambdaDeployRole"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid    = "PublishAndMoveLive"
      Effect = "Allow"
      Action = [
        "lambda:GetFunction",
        "lambda:GetFunctionConfiguration",
        "lambda:PublishVersion",
        "lambda:GetAlias",
        "lambda:UpdateAlias",
      ]
      # the five functions, their versions and their aliases
      Resource = concat(local.legacy_deploy_functions, [for arn in local.legacy_deploy_functions : "${arn}:*"])
    }]
  })
}
