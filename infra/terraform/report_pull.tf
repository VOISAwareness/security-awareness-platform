# report-pull (phase 2c): reads reported emails from the SharePoint list the
# Outlook team's flow fills, through Microsoft Graph, every
# var.report_pull_schedule, and records each one that is a reply to one of our
# phishing emails on its recipient row (reportedAt) with one REPORT event,
# which points-engine scores as "Reported". backend/report-pull explains how.
#
# - Off until the SharePoint team's settings arrive: the schedule stays
#   disabled (var.report_pull_enabled) and every SharePoint name is
#   "PLACEHOLDER" (var.report_pull_sharepoint). A run then only logs that it
#   is not configured. To switch on: fill the variable in, create the secret
#   parameter by hand, set report_pull_enabled = true, plan and apply.
# - The client secret is read at run time from an SSM SecureString
#   (var.report_pull_secret_parameter), never in git or Terraform state. The
#   AWS-managed aws/ssm key decrypts it for the role; no KMS grant needed.
# - Matching uses the recipients table's sesMessageId-index (dynamodb.tf).
# - What each run read is kept in the assets bucket under report-pull/, for
#   audit (private: CloudFront reads other prefixes only).
# - Terraform-deployed (archive_file), like the other new functions; the
#   watermark lives in the settings table (settingId "report-pull#state").

locals {
  report_pull_audit_prefix = "report-pull/"
  report_pull_secret_arn   = "arn:aws:ssm:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:parameter/${trimprefix(var.report_pull_secret_parameter, "/")}"
}

data "archive_file" "report_pull" {
  type        = "zip"
  output_path = "${path.module}/build/report-pull.zip"
  source {
    content  = file("${path.module}/../../backend/report-pull/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 results and events (used only with CAMPAIGNS_MODEL=v3, M34, M35).
  source {
    content  = file("${path.module}/../../backend/shared/v3_outcomes.py")
    filename = "v3_outcomes.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_campaigns.py")
    filename = "v3_campaigns.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  output_file_mode = "0644"
}

resource "aws_iam_role" "report_pull" {
  name = "${var.name_prefix}-report-pull-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "report_pull_logs" {
  role       = aws_iam_role.report_pull.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "report_pull" {
  name = "report-pull"
  role = aws_iam_role.report_pull.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Sid      = "FindTheRecipient"
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = ["${aws_dynamodb_table.recipients.arn}/index/sesMessageId-index"]
      },
      {
        Sid      = "RecordTheReport"
        Effect   = "Allow"
        Action   = ["dynamodb:UpdateItem"]
        Resource = [aws_dynamodb_table.recipients.arn]
      },
      {
        Sid      = "RecordTheEvent"
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem"]
        Resource = [aws_dynamodb_table.events.arn]
      },
      {
        Sid      = "Watermark"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem"]
        Resource = [aws_dynamodb_table.settings.arn]
        Condition = {
          "ForAllValues:StringEquals" = { "dynamodb:LeadingKeys" = ["report-pull#state"] }
        }
      },
      {
        Sid      = "ClientSecret"
        Effect   = "Allow"
        Action   = ["ssm:GetParameter"]
        Resource = [local.report_pull_secret_arn]
      },
      {
        Sid      = "AuditCopy"
        Effect   = "Allow"
        Action   = ["s3:PutObject"]
        Resource = ["${aws_s3_bucket.assets.arn}/${local.report_pull_audit_prefix}*"]
      },
      ], [for s in [
        {
          # V3 (CAMPAIGNS_MODEL=v3): the same, on campaign-outcome and V3's events (M34, M35)
          Effect = "Allow"
          Action = ["dynamodb:Query", "dynamodb:UpdateItem"]
          Resource = [
            lookup(local.v3_table_arns, "campaign-outcome", ""),
            "${lookup(local.v3_table_arns, "campaign-outcome", "")}/index/sesMessageId-index",
          ]
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:PutItem"
          Resource = lookup(local.v3_table_arns, "events", "")
        },
        {
          # V3 (SETTINGS_MODEL=v3): its own row in V3 settings only (M37)
          Effect    = "Allow"
          Action    = ["dynamodb:GetItem", "dynamodb:PutItem"]
          Resource  = lookup(local.v3_table_arns, "settings", "")
          Condition = { "ForAllValues:StringEquals" = { "dynamodb:LeadingKeys" = ["report-pull#state"] } }
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "report_pull" {
  function_name    = "${var.name_prefix}-report-pull"
  role             = aws_iam_role.report_pull.arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.report_pull.output_path
  source_code_hash = data.archive_file.report_pull.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)

  # A run reads a few hundred reports at most; Graph's retries are inside it.
  timeout     = 300
  memory_size = 256

  environment {
    variables = merge(local.table_env["report-pull"], {
      TABLE_PREFIX           = var.name_prefix
      SP_TENANT_ID           = var.report_pull_sharepoint.tenant_id
      SP_CLIENT_ID           = var.report_pull_sharepoint.client_id
      SP_SITE_ID             = var.report_pull_sharepoint.site_id
      SP_LIST_ID             = var.report_pull_sharepoint.list_id
      SP_FIELD_MESSAGE_ID    = var.report_pull_sharepoint.message_id_field
      SP_FIELD_REPORTED_AT   = var.report_pull_sharepoint.reported_at_field
      SP_FIELD_MODIFIED      = var.report_pull_sharepoint.modified_field
      SP_CLIENT_SECRET_PARAM = var.report_pull_secret_parameter
      AUDIT_BUCKET           = aws_s3_bucket.assets.id
      AUDIT_PREFIX           = local.report_pull_audit_prefix
    }, local.campaigns_v3_env, local.settings_v3_env) # V3 results and events (M34, M35), its place (M37)
  }
}

resource "aws_cloudwatch_event_rule" "report_pull" {
  name                = "${var.name_prefix}-report-pull"
  description         = "Reads reported emails from the SharePoint list"
  schedule_expression = var.report_pull_schedule
  state               = var.report_pull_enabled ? "ENABLED" : "DISABLED"
}

resource "aws_cloudwatch_event_target" "report_pull" {
  rule = aws_cloudwatch_event_rule.report_pull.name
  arn  = aws_lambda_alias.live["report-pull"].arn
  # the alias may be invoked by this rule first (lambda_aliases.tf)
  depends_on = [aws_lambda_permission.events_live["report-pull"]]
  # The next scheduled run reads everything since the watermark anyway, and
  # a run repeated by Lambda's own retry changes nothing (reports count once).
  retry_policy {
    maximum_retry_attempts       = 0
    maximum_event_age_in_seconds = 900
  }
}

resource "aws_lambda_permission" "report_pull_events" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.report_pull.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.report_pull.arn
}
