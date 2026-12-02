# Versioned releases (phase 4b): every Terraform-deployed function publishes
# a numbered version on each change of code or settings (publish = true), and
# a "live" alias points at the newest one. Everything that calls a function
# calls its alias: the API's integrations, the schedules and keep-warm pings,
# the queue and stream triggers, and the functions that start one another.
#
# Undo a bad release in seconds, without a deploy:
#   aws lambda list-versions-by-function --function-name <name>   # find the one before
#   aws lambda update-alias --function-name <name> --name live --function-version <N>
# The next terraform apply points "live" at the newest version again, so
# merge the fix (or the revert) before then. docs/runbooks/rollback.md.
#
# - announcement-feedback stays on the bare function: its SNS subscription
#   would have to be replaced (destroyed and created) to call an alias.
# - The five functions deployed by deploy-lambda.yml (legacy_lambdas.tf) get
#   theirs with the workflow change (4b-2).
# - The permissions each function already had (for the bare function) stay;
#   these add the same for the alias, which is a separate resource to Lambda.

locals {
  # Functions that OTHER functions' settings point at (reference-api holds the
  # ingest and extract aliases, campaign-scheduler the announcement sender's).
  # They get their own alias resource, apart from live_functions: Terraform
  # finds dependency loops per resource, and one alias resource for every
  # function would depend on reference-api and campaign-scheduler while they
  # depend on it ("Error: Cycle").
  callee_functions = {
    recipient-ingest    = aws_lambda_function.recipient_ingest
    package-extract     = aws_lambda_function.package_extract
    announcement-sender = aws_lambda_function.announcement_sender
  }
  live_functions = {
    reference-api      = aws_lambda_function.reference_api
    campaigns-api      = aws_lambda_function.campaigns_api
    insights-api       = aws_lambda_function.insights_api
    insights-builder   = aws_lambda_function.insights_builder
    insights-summarise = aws_lambda_function.insights_summarise
    points-engine      = aws_lambda_function.points_engine
    campaign-scheduler = aws_lambda_function.campaign_scheduler
    report-pull        = aws_lambda_function.report_pull
    send-worker        = aws_lambda_function.send_worker
    tracking-worker    = aws_lambda_function.tracking_worker
  }
  live_api_functions = toset(["reference-api", "campaigns-api", "insights-api"])
  live_scheduled = {
    campaign-scheduler = aws_cloudwatch_event_rule.campaign_scheduler.arn
    report-pull        = aws_cloudwatch_event_rule.report_pull.arn
  }
}

# The "live" alias of the functions other functions call (see callee_functions).
resource "aws_lambda_alias" "callee" {
  for_each         = local.callee_functions
  name             = "live"
  description      = "What callers run; point it at an earlier version to undo a release"
  function_name    = each.value.function_name
  function_version = each.value.version
}

resource "aws_lambda_alias" "live" {
  for_each         = local.live_functions
  name             = "live"
  description      = "What callers run; point it at an earlier version to undo a release"
  function_name    = each.value.function_name
  function_version = each.value.version
}

# The API's three integrations call the alias.
resource "aws_lambda_permission" "api_live" {
  for_each      = local.live_api_functions
  statement_id  = "AllowAPIGatewayInvokeLive"
  action        = "lambda:InvokeFunction"
  function_name = local.live_functions[each.key].function_name
  qualifier     = aws_lambda_alias.live[each.key].name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*"
}

# Schedules that call the alias.
resource "aws_lambda_permission" "events_live" {
  for_each      = local.live_scheduled
  statement_id  = "AllowEventBridgeLive"
  action        = "lambda:InvokeFunction"
  function_name = local.live_functions[each.key].function_name
  qualifier     = aws_lambda_alias.live[each.key].name
  principal     = "events.amazonaws.com"
  source_arn    = each.value
}

resource "aws_lambda_permission" "insights_builder_live" {
  for_each      = local.insights_builds
  statement_id  = "AllowEventBridgeLive-${each.key}"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.insights_builder.function_name
  qualifier     = aws_lambda_alias.live["insights-builder"].name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.insights_builder[each.key].arn
}

resource "aws_lambda_permission" "keep_warm_live" {
  for_each      = local.keep_warm
  statement_id  = "AllowKeepWarmScheduleLive"
  action        = "lambda:InvokeFunction"
  function_name = each.value.function_name
  qualifier     = aws_lambda_alias.live[each.key].name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.keep_warm.arn
}
