# campaign-scheduler: sends approved campaigns at their scheduled start. An
# EventBridge rule runs it every minute; it invokes email-sender (managed in
# legacy_lambdas.tf) for each APPROVED campaign whose start has come, and
# announcement-sender (announcement_sender.tf) for each due announcement
# roll-out. See
# backend/campaign-scheduler/lambda_function.py. Code is packaged here, as
# for points-engine.

data "archive_file" "campaign_scheduler" {
  type        = "zip"
  output_path = "${path.module}/build/campaign-scheduler.zip"

  source {
    content  = file("${path.module}/../../backend/campaign-scheduler/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 announcements (used only with ANNOUNCEMENTS_MODEL=v3, decision M24):
  # the roll-out store and the mapping and data module it uses.
  source {
    content  = file("${path.module}/../../backend/shared/v3_rollouts.py")
    filename = "v3_rollouts.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_announcements.py")
    filename = "v3_announcements.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  # V3 campaign rows (used only with CAMPAIGNS_MODEL=v3, decision M33).
  source {
    content  = file("${path.module}/../../backend/shared/v3_campaigns.py")
    filename = "v3_campaigns.py"
  }
  output_file_mode = "0644"
}

resource "aws_iam_role" "campaign_scheduler" {
  name = "${var.name_prefix}-campaign-scheduler-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "campaign_scheduler_logs" {
  role       = aws_iam_role.campaign_scheduler.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "campaign_scheduler" {
  name = "campaign-scheduler"
  role = aws_iam_role.campaign_scheduler.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        # Read the APPROVED campaigns from the status index; nothing else.
        Effect   = "Allow"
        Action   = "dynamodb:Query"
        Resource = "${aws_dynamodb_table.campaigns.arn}/index/status-index"
      },
      {
        # Mark a campaign it can no longer send (start missed by over an hour,
        # or no readable start) SEND_FAILED, only while it is APPROVED.
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.campaigns.arn
      },
      {
        # Start a send. email-sender owns the APPROVED -> SENDING -> SENT change.
        Effect   = "Allow"
        Action   = "lambda:InvokeFunction"
        Resource = aws_lambda_alias.legacy_live["email-sender"].arn
      },
      {
        # Announcement roll-outs: read the APPROVED ones; mark one it can no
        # longer send FAILED (only while APPROVED); start announcement-sender.
        Effect   = "Allow"
        Action   = "dynamodb:Query"
        Resource = "${aws_dynamodb_table.announcements.arn}/index/status-index"
      },
      {
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = aws_dynamodb_table.announcements.arn
      },
      {
        Effect   = "Allow"
        Action   = "lambda:InvokeFunction"
        Resource = aws_lambda_alias.callee["announcement-sender"].arn
      },
      ], [for s in [
        {
          # V3 (ANNOUNCEMENTS_MODEL=v3): the same on the roll-out table.
          Effect   = "Allow"
          Action   = "dynamodb:Query"
          Resource = "${lookup(local.v3_table_arns, "announcement-rollout", "")}/index/status-startAt-index"
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:UpdateItem"
          Resource = lookup(local.v3_table_arns, "announcement-rollout", "")
        },
        {
          # V3 (CAMPAIGNS_MODEL=v3): the APPROVED campaigns, and a missed one
          # marked failed. The scheduler never reads a campaign's HTML.
          Effect = "Allow"
          Action = ["dynamodb:Query", "dynamodb:UpdateItem"]
          Resource = [
            lookup(local.v3_table_arns, "campaigns", ""),
            "${lookup(local.v3_table_arns, "campaigns", "")}/index/status-createdAt-index",
          ]
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "campaign_scheduler" {
  function_name    = "${var.name_prefix}-campaign-scheduler"
  role             = aws_iam_role.campaign_scheduler.arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: pure Python, 20% cheaper per ms
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.campaign_scheduler.output_path
  source_code_hash = data.archive_file.campaign_scheduler.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 30
  memory_size      = 128

  environment {
    variables = merge({
      CAMPAIGNS_TABLE       = aws_dynamodb_table.campaigns.name
      EMAIL_SENDER_FUNCTION = aws_lambda_alias.legacy_live["email-sender"].arn
      STATUS_INDEX          = "status-index"
      # Campaigns saved before startAt existed: their local startTime is IST.
      DEFAULT_UTC_OFFSET_MINUTES = "330"
      # A start more than an hour past is logged as missed, never sent late.
      MAX_LATENESS_MINUTES = "60"
      # Announcement roll-outs (announcement_sender.tf); while sending is off
      # due ones are only logged and stay APPROVED.
      ANNOUNCEMENTS_TABLE          = aws_dynamodb_table.announcements.name
      ANNOUNCEMENT_SENDER_FUNCTION = aws_lambda_alias.callee["announcement-sender"].arn
      ANNOUNCEMENT_SENDING_ENABLED = tostring(var.announcement_sending_enabled)
    }, local.announcements_v3_env, local.campaigns_v3_env) # V3 roll-outs (M24), campaigns (M33)
  }
}

# Every minute: about 43,800 runs a month, inside the Lambda free tier.
resource "aws_cloudwatch_event_rule" "campaign_scheduler" {
  name                = "${var.name_prefix}-campaign-scheduler"
  description         = "Sends approved campaigns at their scheduled start"
  schedule_expression = "rate(1 minute)"
}

resource "aws_cloudwatch_event_target" "campaign_scheduler" {
  rule = aws_cloudwatch_event_rule.campaign_scheduler.name
  arn  = aws_lambda_alias.live["campaign-scheduler"].arn
  # the alias may be invoked by this rule first (lambda_aliases.tf)
  depends_on = [aws_lambda_permission.events_live["campaign-scheduler"]]
}

resource "aws_lambda_permission" "campaign_scheduler_events" {
  statement_id  = "AllowEventBridgeInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.campaign_scheduler.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.campaign_scheduler.arn
}
