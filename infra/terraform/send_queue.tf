# Phase 3: campaigns are sent in chunks through a queue, so a send of any
# size finishes, at the rate SES allows, and survives throttling and restarts
# (scale audit R3). email-sender's code explains the flow ("Sending through
# the queue"); in short:
#
# - POST /campaigns/{id}/send (or campaign-scheduler) locks the campaign
#   APPROVED -> SENDING and answers 202; email-sender then puts the audience
#   on this queue in chunks of var.send_chunk_size.
# - send-worker (the same code, its send_worker_handler; Terraform deploys it
#   from backend/email-sender/lambda_function.py while email-sender itself
#   keeps shipping through deploy-lambda.yml) emails one chunk per run. At
#   most var.send_workers run at once, each at ses_max_send_rate / workers.
# - A chunk SES throttles, or that runs out of time, goes back on the queue
#   and is tried again; who it already emailed is skipped. After 10 tries it
#   lands on the dead-letter queue (alarmed) and the campaign stays SENDING
#   until it is redriven.
# - With no SEND_QUEUE_URL the code sends inline as before, so merging the
#   code before this is applied changes nothing.
#
# Sandbox safety is unchanged: SES delivers only to verified identities.

resource "aws_sqs_queue" "send_chunks_dlq" {
  name                      = "${var.name_prefix}-send-chunks-dlq"
  message_retention_seconds = 1209600 # 14 days to find the cause and redrive
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "send_chunks" {
  name                       = "${var.name_prefix}-send-chunks"
  visibility_timeout_seconds = 1800 # 6x the worker's timeout, as AWS advises for a Lambda trigger
  message_retention_seconds  = 345600
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.send_chunks_dlq.arn
    # throttled chunks come back; 10 tries is 5 hours of retrying
    maxReceiveCount = 10
  })
}

# The shared role email-sender runs as (legacy_lambdas.tf) may queue chunks
# and start its own fan-out run, nothing more.
resource "aws_iam_role_policy" "email_sender_queue" {
  name = "email-sender-send-queue"
  role = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "sqs:SendMessage"
        Resource = aws_sqs_queue.send_chunks.arn
      },
      {
        Effect = "Allow"
        Action = "lambda:InvokeFunction"
        # itself, as invoked: the live alias, or the bare function for a run started by hand
        Resource = [aws_lambda_function.legacy["email-sender"].arn, aws_lambda_alias.legacy_live["email-sender"].arn]
      },
    ]
  })
}

data "archive_file" "send_worker" {
  type        = "zip"
  output_path = "${path.module}/build/send-worker.zip"
  source {
    content  = file("${path.module}/../../backend/email-sender/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 campaign rows and results (used only with CAMPAIGNS_MODEL=v3, M33, M34).
  source {
    content  = file("${path.module}/../../backend/shared/v3_campaigns.py")
    filename = "v3_campaigns.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_outcomes.py")
    filename = "v3_outcomes.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  output_file_mode = "0644"
}

resource "aws_iam_role" "send_worker" {
  name = "${var.name_prefix}-send-worker-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "send_worker_logs" {
  role       = aws_iam_role.send_worker.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "send_worker" {
  name = "send-worker"
  role = aws_iam_role.send_worker.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        # the campaign: read it, count each chunk, mark it SENT
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:UpdateItem"]
        Resource = aws_dynamodb_table.campaigns.arn
      },
      {
        # one row per person: written before the email, marked after
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]
        Resource = aws_dynamodb_table.recipients.arn
      },
      {
        # older campaigns' email templates
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.assets.arn}/email-templates/*"
      },
      {
        # only from this account's verified identities
        Effect   = "Allow"
        Action   = "ses:SendEmail"
        Resource = "arn:aws:ses:${var.aws_region}:${data.aws_caller_identity.current.account_id}:identity/*"
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
        Resource = aws_sqs_queue.send_chunks.arn
      },
      ], [for s in [
        {
          # V3 (CAMPAIGNS_MODEL=v3): the campaign, one row per person, and the
          # campaign's email HTML (M33, M34)
          Effect   = "Allow"
          Action   = ["dynamodb:GetItem", "dynamodb:UpdateItem"]
          Resource = lookup(local.v3_table_arns, "campaigns", "")
        },
        {
          Effect   = "Allow"
          Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]
          Resource = lookup(local.v3_table_arns, "campaign-outcome", "")
        },
        {
          Effect   = "Allow"
          Action   = "s3:GetObject"
          Resource = "${aws_s3_bucket.assets.arn}/campaign-media/*"
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "send_worker" {
  function_name    = "${var.name_prefix}-send-worker"
  role             = aws_iam_role.send_worker.arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = "lambda_function.send_worker_handler"
  filename         = data.archive_file.send_worker.output_path
  source_code_hash = data.archive_file.send_worker.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 300
  memory_size      = 256

  environment {
    variables = merge({
      CAMPAIGNS_TABLE      = aws_dynamodb_table.campaigns.name
      RECIPIENTS_TABLE     = aws_dynamodb_table.recipients.name
      SES_REGION           = var.aws_region
      API_BASE_URL         = aws_apigatewayv2_api.main.api_endpoint
      SEND_RATE_PER_SECOND = tostring(var.ses_max_send_rate / var.send_workers)
    }, local.campaigns_v3_env) # V3 campaigns and results (M33, M34)
  }
}

resource "aws_lambda_event_source_mapping" "send_worker" {
  event_source_arn        = aws_sqs_queue.send_chunks.arn
  function_name           = aws_lambda_alias.live["send-worker"].arn
  batch_size              = 1 # a chunk per run keeps the rate exact
  function_response_types = ["ReportBatchItemFailures"]
  scaling_config {
    maximum_concurrency = var.send_workers
  }
  # Lambda checks the role can read the queue when the trigger is created.
  depends_on = [aws_iam_role_policy.send_worker]
}

# Chunks that failed ten times: those people were not emailed and the
# campaign is still SENDING. Read send-worker's logs, fix the cause, redrive.
resource "aws_cloudwatch_metric_alarm" "send_chunks_dead" {
  alarm_name          = "${var.name_prefix}-send-chunks-dead"
  alarm_description   = "Campaign chunks that failed ten times are waiting on the dead-letter queue; their campaign stays SENDING. Fix the cause, then redrive them."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.send_chunks_dlq.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}
