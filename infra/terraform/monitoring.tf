# Alarms and a dashboard, so a problem reaches the team before users notice it.
#
# Nine alarms, inside CloudWatch's free tier of ten alarm metrics; later phases
# add queue alarms (dead-letter queue depth, oldest message age), each about
# $0.10 a month beyond the tenth. One dashboard (three are free).
#
# Every threshold is a variable (variables.tf, "Monitoring"): the defaults suit
# this free rehearsal account; production sets its own values. Alarms notify
# the SNS topic below; set alarm_email to have them emailed (the address must
# confirm the subscription AWS sends it). Missing data never alarms: a quiet
# night with no traffic is not an outage.

locals {
  # The API Lambdas shown on the dashboard, busiest first.
  dashboard_functions = [
    "${var.name_prefix}-reference-api",
    "${var.name_prefix}-campaigns-api",
    "${var.name_prefix}-insights-api",
    "${var.name_prefix}-tracking",
    "${var.name_prefix}-email-sender",
  ]
  # Tables that take writes at campaign scale.
  dashboard_tables = [
    aws_dynamodb_table.recipients.name,
    aws_dynamodb_table.events.name,
    aws_dynamodb_table.points_ledger.name,
  ]
  alarm_actions = [aws_sns_topic.alarms.arn]
}

resource "aws_sns_topic" "alarms" {
  name = "${var.name_prefix}-alarms"
}

resource "aws_sns_topic_subscription" "alarm_email" {
  count     = var.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

# --- API ---------------------------------------------------------------------

resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${var.name_prefix}-api-5xx"
  alarm_description   = "The API answered with server errors (5xx). Check the Lambda errors and logs on the dashboard."
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.main.id }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.alarm_api_5xx_per_5min
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "api_latency_p95" {
  alarm_name          = "${var.name_prefix}-api-latency-p95"
  alarm_description   = "95% of API requests are slower than the threshold for 15 minutes."
  namespace           = "AWS/ApiGateway"
  metric_name         = "Latency"
  dimensions          = { ApiId = aws_apigatewayv2_api.main.id }
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 3
  threshold           = var.alarm_api_p95_latency_ms
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# --- Lambda (all functions together: no dimensions) --------------------------

resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  alarm_name          = "${var.name_prefix}-lambda-errors"
  alarm_description   = "Lambda functions failed. The dashboard shows which function."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.alarm_lambda_errors_per_5min
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "lambda_throttles" {
  alarm_name          = "${var.name_prefix}-lambda-throttles"
  alarm_description   = "Requests were turned away because the account's Lambda concurrency limit was reached."
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "lambda_concurrency" {
  alarm_name          = "${var.name_prefix}-lambda-concurrency"
  alarm_description   = "Concurrent Lambda executions are near the account limit; throttling is next."
  namespace           = "AWS/Lambda"
  metric_name         = "ConcurrentExecutions"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = var.alarm_lambda_concurrency
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# --- DynamoDB (the tables written at campaign scale) -------------------------

resource "aws_cloudwatch_metric_alarm" "recipients_write_throttles" {
  alarm_name          = "${var.name_prefix}-recipients-write-throttles"
  alarm_description   = "Writes to the recipients table were throttled (a hot key or a burst beyond on-demand capacity)."
  namespace           = "AWS/DynamoDB"
  metric_name         = "WriteThrottleEvents"
  dimensions          = { TableName = aws_dynamodb_table.recipients.name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "events_write_throttles" {
  alarm_name          = "${var.name_prefix}-events-write-throttles"
  alarm_description   = "Writes to the events table were throttled (a hot key or a burst beyond on-demand capacity)."
  namespace           = "AWS/DynamoDB"
  metric_name         = "WriteThrottleEvents"
  dimensions          = { TableName = aws_dynamodb_table.events.name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# --- SES sending reputation (account-wide; published once mail is sent) ------

resource "aws_cloudwatch_metric_alarm" "ses_bounce_rate" {
  alarm_name          = "${var.name_prefix}-ses-bounce-rate"
  alarm_description   = "SES bounce rate is high: SES reviews an account at 5% and may pause sending at 10%."
  namespace           = "AWS/SES"
  metric_name         = "Reputation.BounceRate"
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = var.alarm_ses_bounce_rate
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "ses_complaint_rate" {
  alarm_name          = "${var.name_prefix}-ses-complaint-rate"
  alarm_description   = "SES complaint rate is high: SES reviews an account at 0.1%."
  namespace           = "AWS/SES"
  metric_name         = "Reputation.ComplaintRate"
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = var.alarm_ses_complaint_rate
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# --- Dashboard ---------------------------------------------------------------

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "${var.name_prefix}-overview"
  dashboard_body = jsonencode({
    widgets = [
      {
        type = "text", x = 0, y = 0, width = 24, height = 2
        properties = {
          markdown = "## ${var.name_prefix}: is the app up and fast?\nAPI requests and errors, latency, Lambda health and DynamoDB throttles. Alarms: see CloudWatch > Alarms (${var.name_prefix}-*)."
        }
      },
      {
        type = "metric", x = 0, y = 2, width = 12, height = 6
        properties = {
          title  = "API requests and errors (per 5 min)"
          region = var.aws_region
          stat   = "Sum"
          period = 300
          metrics = [
            ["AWS/ApiGateway", "Count", "ApiId", aws_apigatewayv2_api.main.id, { label = "Requests" }],
            ["AWS/ApiGateway", "4xx", "ApiId", aws_apigatewayv2_api.main.id, { label = "4xx" }],
            ["AWS/ApiGateway", "5xx", "ApiId", aws_apigatewayv2_api.main.id, { label = "5xx" }],
          ]
        }
      },
      {
        type = "metric", x = 12, y = 2, width = 12, height = 6
        properties = {
          title  = "API latency (ms)"
          region = var.aws_region
          period = 300
          metrics = [
            ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.main.id, { stat = "p50", label = "p50" }],
            ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.main.id, { stat = "p95", label = "p95" }],
            ["AWS/ApiGateway", "Latency", "ApiId", aws_apigatewayv2_api.main.id, { stat = "p99", label = "p99" }],
          ]
          annotations = { horizontal = [{ label = "p95 alarm", value = var.alarm_api_p95_latency_ms }] }
        }
      },
      {
        type = "metric", x = 0, y = 8, width = 8, height = 6
        properties = {
          title   = "Lambda errors by function"
          region  = var.aws_region
          stat    = "Sum"
          period  = 300
          metrics = [for f in local.dashboard_functions : ["AWS/Lambda", "Errors", "FunctionName", f]]
        }
      },
      {
        type = "metric", x = 8, y = 8, width = 8, height = 6
        properties = {
          title   = "Lambda p95 duration by function (ms)"
          region  = var.aws_region
          stat    = "p95"
          period  = 300
          metrics = [for f in local.dashboard_functions : ["AWS/Lambda", "Duration", "FunctionName", f]]
        }
      },
      {
        type = "metric", x = 16, y = 8, width = 8, height = 6
        properties = {
          title  = "Lambda concurrency and throttles (all functions)"
          region = var.aws_region
          period = 60
          metrics = [
            ["AWS/Lambda", "ConcurrentExecutions", { stat = "Maximum", label = "Concurrent executions" }],
            ["AWS/Lambda", "Throttles", { stat = "Sum", label = "Throttles" }],
          ]
          annotations = { horizontal = [{ label = "Concurrency alarm", value = var.alarm_lambda_concurrency }] }
        }
      },
      {
        type = "metric", x = 0, y = 14, width = 12, height = 6
        properties = {
          title   = "DynamoDB write throttles"
          region  = var.aws_region
          stat    = "Sum"
          period  = 300
          metrics = [for t in local.dashboard_tables : ["AWS/DynamoDB", "WriteThrottleEvents", "TableName", t]]
        }
      },
      {
        type = "metric", x = 12, y = 14, width = 12, height = 6
        properties = {
          title   = "DynamoDB consumed write units"
          region  = var.aws_region
          stat    = "Sum"
          period  = 300
          metrics = [for t in local.dashboard_tables : ["AWS/DynamoDB", "ConsumedWriteCapacityUnits", "TableName", t]]
        }
      },
    ]
  })
}

output "alarm_topic_arn" {
  description = "SNS topic the alarms notify (subscribe more addresses or a chat integration to it)"
  value       = aws_sns_topic.alarms.arn
}
