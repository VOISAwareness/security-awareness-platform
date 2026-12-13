# Insights' slim copy of every phishing recipient row (docs/insights-totals.md,
# phase 1b-2), so the insights-builder's full rebuild reads a small table
# instead of the whole recipients table.
#
# - The recipients table's stream (dynamodb.tf) triggers insights-summarise,
#   which mirrors each change: the fields Insights reads, never the tracking
#   token, the name or anything typed on a landing page. Announcement
#   roll-out rows are not kept.
# - seed-data/backfill_insights_summaries.py fills it once for the rows that
#   existed before the stream, then writes the "#backfill" marker. Until the
#   marker exists the builder reads the recipients table as before.
# - A batch that keeps failing is retried (split in halves), then its stream
#   position is sent to the alarm topic; the backfill can be re-run.
# - A DynamoDB stream serves two Lambda triggers at most: this is the
#   recipients stream's first.

resource "aws_dynamodb_table" "insights_summaries" {
  name         = "${var.name_prefix}-insights-summaries"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "k" # campaignId#recipientId, or "#backfill"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "k"
    type = "S"
  }
}

resource "aws_lambda_function" "insights_summarise" {
  function_name    = "${var.name_prefix}-insights-summarise"
  role             = aws_iam_role.insights_api.arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = "lambda_function.summarise_handler"
  filename         = data.archive_file.insights_api.output_path
  source_code_hash = data.archive_file.insights_api.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 60
  memory_size      = 256

  environment {
    variables = merge(local.table_env["insights"], {
      TABLE_PREFIX    = var.name_prefix
      SUMMARIES_TABLE = aws_dynamodb_table.insights_summaries.name
    }, local.training_v3_env, local.people_v3_env, local.progress_v3_env, local.campaigns_v3_env) # same code as insights-api (M26, M28, M31, M33-M36)
  }
}

resource "aws_lambda_event_source_mapping" "insights_summarise" {
  event_source_arn  = aws_dynamodb_table.recipients.stream_arn
  function_name     = aws_lambda_alias.live["insights-summarise"].arn
  starting_position = "LATEST"
  # Up to 100 changes, or what arrived in 10 s, per run: a send of 100k
  # emails is about 1,000 short runs, not 100k.
  batch_size                         = 100
  maximum_batching_window_in_seconds = 10
  bisect_batch_on_function_error     = true
  maximum_retry_attempts             = 5
  maximum_record_age_in_seconds      = 86400

  destination_config {
    on_failure {
      destination_arn = aws_sns_topic.alarms.arn
    }
  }

  # Lambda checks the role can read the stream when the trigger is created.
  depends_on = [aws_iam_role_policy.insights_api]
}

# The V3 campaign-outcome stream, beside today's (var.campaigns_v3_streams,
# M36): added before campaigns_model, LATEST, so the copied rows come from the
# backfill (--v3) rather than the stream. With CAMPAIGNS_MODEL=v3 the Lambda
# keys summaries by email and leaves today's stream's records alone.
resource "aws_lambda_event_source_mapping" "insights_summarise_v3" {
  count                              = var.campaigns_v3_streams ? 1 : 0
  event_source_arn                   = aws_dynamodb_table.v3["campaign-outcome"].stream_arn
  function_name                      = aws_lambda_alias.live["insights-summarise"].arn
  starting_position                  = "LATEST"
  batch_size                         = 100
  maximum_batching_window_in_seconds = 10
  bisect_batch_on_function_error     = true
  maximum_retry_attempts             = 5
  maximum_record_age_in_seconds      = 86400

  destination_config {
    on_failure {
      destination_arn = aws_sns_topic.alarms.arn
    }
  }

  depends_on = [aws_iam_role_policy.insights_api]
}

# The summaries falling behind the recipients table (a stuck or failing
# batch holds back everything after it on its shard).
resource "aws_cloudwatch_metric_alarm" "insights_summarise_behind" {
  alarm_name          = "${var.name_prefix}-insights-summarise-behind"
  alarm_description   = "insights-summarise is more than 15 minutes behind the recipients table. Insights' campaign numbers lag until it catches up."
  namespace           = "AWS/Lambda"
  metric_name         = "IteratorAge"
  dimensions          = { FunctionName = aws_lambda_function.insights_summarise.function_name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 3
  threshold           = 900000 # ms
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}
