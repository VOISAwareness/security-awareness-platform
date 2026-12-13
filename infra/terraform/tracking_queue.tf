# Phase 2b: a phishing button press (tracking) is answered as soon as its
# token is found; what it changes (the click or compromise, the training) is
# one message on this queue, applied by tracking-worker. A message that fails
# is retried, then lands on the dead-letter queue (alarmed), so a slow or
# throttled write never loses a click. Every write is safe to repeat.
#
# - tracking-worker runs the same code as tracking (its worker_handler), so
#   Terraform deploys it from backend/tracking/lambda_function.py, while the
#   tracking function itself keeps shipping through deploy-lambda.yml.
# - The tracking code falls back to writing a press straight away when it has
#   no queue (TRACKING_QUEUE_URL unset) or the queue can't be reached.

resource "aws_sqs_queue" "tracking_followups_dlq" {
  name                      = "${var.name_prefix}-tracking-followups-dlq"
  message_retention_seconds = 1209600 # 14 days to look at what failed and send it again
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "tracking_followups" {
  name                       = "${var.name_prefix}-tracking-followups"
  visibility_timeout_seconds = 60 # 6x the worker's timeout, as AWS advises for a Lambda trigger
  message_retention_seconds  = 345600
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.tracking_followups_dlq.arn
    maxReceiveCount     = 5
  })
}

# The shared role the tracking function runs as (legacy_lambdas.tf) may put
# messages on this queue, and only this one.
resource "aws_iam_role_policy" "tracking_send_followups" {
  name = "tracking-send-followups"
  role = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "sqs:SendMessage"
      Resource = aws_sqs_queue.tracking_followups.arn
    }]
  })
}

data "archive_file" "tracking_worker" {
  type        = "zip"
  output_path = "${path.module}/build/tracking-worker.zip"
  source {
    content  = file("${path.module}/../../backend/tracking/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 people (used only with PEOPLE_MODEL=v3, decision M28).
  source {
    content  = file("${path.module}/../../backend/shared/v3_people.py")
    filename = "v3_people.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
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
  # V3 assignments (used only with PROGRESS_MODEL=v3, decision M31).
  source {
    content  = file("${path.module}/../../backend/shared/v3_progress.py")
    filename = "v3_progress.py"
  }
  output_file_mode = "0644"
}

resource "aws_iam_role" "tracking_worker" {
  name = "${var.name_prefix}-tracking-worker-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "tracking_worker_logs" {
  role       = aws_iam_role.tracking_worker.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "tracking_worker" {
  name = "tracking-worker"
  role = aws_iam_role.tracking_worker.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        # the click or compromise: the recipient's summary and the event
        Effect   = "Allow"
        Action   = ["dynamodb:UpdateItem", "dynamodb:PutItem"]
        Resource = [aws_dynamodb_table.recipients.arn, aws_dynamodb_table.events.arn]
      },
      {
        # the training: the campaign's path, the person's assignments, their department
        Effect = "Allow"
        Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem"]
        Resource = [
          aws_dynamodb_table.campaigns.arn,
          aws_dynamodb_table.training_assignments.arn,
          aws_dynamodb_table.users.arn,
          "${aws_dynamodb_table.users.arn}/index/email-index",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
        Resource = aws_sqs_queue.tracking_followups.arn
      },
      ], [for s in [
        {
          # V3 (PEOPLE_MODEL=v3): the person's department and country, by email
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "master-user-database", "")
        },
        {
          # V3 (CAMPAIGNS_MODEL=v3): the person's result, the press as an
          # event, and the campaign's training path (M33-M35)
          Effect   = "Allow"
          Action   = "dynamodb:UpdateItem"
          Resource = lookup(local.v3_table_arns, "campaign-outcome", "")
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:PutItem"
          Resource = lookup(local.v3_table_arns, "events", "")
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "campaigns", "")
        },
        {
          Effect   = "Allow"
          Action   = "s3:GetObject"
          Resource = "${aws_s3_bucket.assets.arn}/campaign-media/*"
        },
        {
          # V3 (PROGRESS_MODEL=v3): the person's assignments, and a new one
          Effect   = "Allow"
          Action   = ["dynamodb:Query", "dynamodb:PutItem"]
          Resource = lookup(local.v3_table_arns, "training-assignments", "")
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "tracking_worker" {
  function_name    = "${var.name_prefix}-tracking-worker"
  role             = aws_iam_role.tracking_worker.arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = "lambda_function.worker_handler"
  filename         = data.archive_file.tracking_worker.output_path
  source_code_hash = data.archive_file.tracking_worker.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 10
  memory_size      = 256

  environment {
    variables = merge({
      RECIPIENTS_TABLE     = aws_dynamodb_table.recipients.name
      EVENTS_TABLE         = aws_dynamodb_table.events.name
      TRACKING_TOKEN_INDEX = "trackingToken-index"
    }, local.people_v3_env, local.progress_v3_env, local.campaigns_v3_env) # V3 people (M28), assignments (M31), campaigns (M33-M35)
  }
}

resource "aws_lambda_event_source_mapping" "tracking_worker" {
  event_source_arn                   = aws_sqs_queue.tracking_followups.arn
  function_name                      = aws_lambda_alias.live["tracking-worker"].arn
  batch_size                         = 10
  maximum_batching_window_in_seconds = 1
  function_response_types            = ["ReportBatchItemFailures"]
  # Lambda checks the role can read the queue when the trigger is created.
  depends_on = [aws_iam_role_policy.tracking_worker]
}

# Presses that failed five times. Each one is a click or compromise not yet
# counted: look at the worker's logs, fix, then redrive the queue.
resource "aws_cloudwatch_metric_alarm" "tracking_followups_dead" {
  alarm_name          = "${var.name_prefix}-tracking-followups-dead"
  alarm_description   = "Button presses whose writes failed five times are waiting on the dead-letter queue. Fix the cause, then redrive them."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.tracking_followups_dlq.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}
