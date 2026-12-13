# insights-builder: works Insights and the Leaderboard's boards out on a
# schedule and saves both to S3 (docs/insights-totals.md, phase 1b-1), so no
# viewer ever waits for the tables to be read. insights-api serves the saved
# copy and picks up a new one within a minute.
#
# - Same code package and role as insights-api (insights_api.tf), another
#   handler: lambda_function.build_handler.
# - Two schedules (decided 1 Dec 2026, option A):
#   * a full rebuild every var.insights_full_rebuild_schedule;
#   * the campaign refresh every var.insights_campaigns_refresh_schedule,
#     which only runs while a campaign is live (two small index queries
#     otherwise) and patches just those campaigns into the saved snapshot.
# - Recipient rows come from the insights-summaries table once its backfill
#   has finished (insights_summaries.tf).
# - A failed build leaves the last snapshot in place; the account-wide
#   lambda-errors alarm (monitoring.tf) reports it.
# - Beside the board it saves the Big Picture's default views (the
#   organisation over 30, 60 and 90 days, at the Gamification rules' points),
#   so the first view of the Big Picture never waits for them.
# - The snapshot sits in the private assets bucket under its own prefix.
#   CloudFront may read only the training-content/, public-media/ and
#   cover-catalogue/ prefixes (scorm_cdn.tf's bucket policy), never this one. The board in it holds a one-way hash of each
#   address (to name the viewer's own row), never the address.

locals {
  insights_snapshot_prefix = "insights-snapshots/"
  insights_builds = {
    full      = var.insights_full_rebuild_schedule
    campaigns = var.insights_campaigns_refresh_schedule
  }
}

resource "aws_lambda_function" "insights_builder" {
  function_name    = "${var.name_prefix}-insights-builder"
  role             = aws_iam_role.insights_api.arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = "lambda_function.build_handler"
  filename         = data.archive_file.insights_api.output_path
  source_code_hash = data.archive_file.insights_api.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)

  # A Lambda's limit. Today's data builds in a few seconds; at 100k people a
  # full pass is minutes, which is what phase 1b-2's compact totals remove.
  timeout     = 900
  memory_size = var.insights_builder_memory_mb

  environment {
    variables = merge(local.table_env["insights"], {
      TABLE_PREFIX    = var.name_prefix
      SNAPSHOT_BUCKET = aws_s3_bucket.assets.id
      SNAPSHOT_PREFIX = local.insights_snapshot_prefix
      SUMMARIES_TABLE = aws_dynamodb_table.insights_summaries.name
    }, local.training_v3_env, local.people_v3_env, local.progress_v3_env, local.campaigns_v3_env) # V3 training paths, people, progress, campaigns (M26, M28, M31, M33, M34)
  }
}

resource "aws_cloudwatch_event_rule" "insights_builder" {
  for_each            = local.insights_builds
  name                = "${var.name_prefix}-insights-${each.key}"
  description         = each.key == "full" ? "Rebuilds Insights and the boards from every table" : "Refreshes Insights' campaign reports while a campaign is live"
  schedule_expression = each.value
}

resource "aws_cloudwatch_event_target" "insights_builder" {
  for_each = local.insights_builds
  rule     = aws_cloudwatch_event_rule.insights_builder[each.key].name
  arn      = aws_lambda_alias.live["insights-builder"].arn
  # the alias may be invoked by these rules first (lambda_aliases.tf)
  depends_on = [aws_lambda_permission.insights_builder_live]
  input      = jsonencode({ build = each.key })
  # EventBridge hands the run to Lambda once (Lambda itself retries a failed
  # build up to twice); a run more than 15 minutes late is dropped, as the
  # next scheduled one replaces it.
  retry_policy {
    maximum_retry_attempts       = 0
    maximum_event_age_in_seconds = 900
  }
}

resource "aws_lambda_permission" "insights_builder_events" {
  for_each      = local.insights_builds
  statement_id  = "AllowEventBridge-${each.key}"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.insights_builder.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.insights_builder[each.key].arn
}

# --- the stale-snapshot alarm ---------------------------------------------------
#
# Each saved snapshot sends one data point (InsightsSnapshotSaved, namespace
# VShield). With none for var.insights_stale_after_hours, Insights, the
# Leaderboard and the Big Picture are showing old figures: builds failing,
# the schedule off, or the builder unable to save. No data at all counts as
# stale too. One custom metric (inside CloudWatch's free 10).

resource "aws_iam_role_policy" "insights_snapshot_metric" {
  name = "insights-snapshot-saved-metric"
  role = aws_iam_role.insights_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "cloudwatch:PutMetricData"
      Resource  = "*" # PutMetricData takes no resource; the namespace condition narrows it
      Condition = { StringEquals = { "cloudwatch:namespace" = "VShield" } }
    }]
  })
}

resource "aws_cloudwatch_metric_alarm" "insights_snapshot_stale" {
  alarm_name          = "${var.name_prefix}-insights-snapshot-stale"
  alarm_description   = "No Insights snapshot saved for ${var.insights_stale_after_hours} hours: Insights, the Leaderboard and the Big Picture show old figures. Check the insights-builder's logs and its schedule (insights_builder.tf)."
  namespace           = "VShield"
  metric_name         = "InsightsSnapshotSaved"
  dimensions          = { Project = var.name_prefix }
  statistic           = "Sum"
  period              = min(var.insights_stale_after_hours * 3600, 86400)
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching" # no data point at all is the stale case
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}
