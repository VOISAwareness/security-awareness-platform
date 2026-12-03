# The five routes that were made by hand before Terraform. A new account
# creates them. In the free account Terraform adopts each one whose id is in
# var.existing_route_ids (imports below) and leaves the others exactly as
# they were made by hand. A route Terraform manages calls its function's
# "live" alias, so a rollback (docs/runbooks/rollback.md) reaches it too.
#
# - GET /track/{token}: the link in a phishing email (the lure page).
# - POST /report/{token}: the original POC report button (report-event;
#   reports now come from SharePoint, report_pull.tf, so this can retire).
# - submit, approve, reject: the approval Lambda's original routes.

locals {
  original_routes = {
    "GET /track/{trackingToken}"           = aws_apigatewayv2_integration.tracking.id
    "POST /report/{trackingToken}"         = aws_apigatewayv2_integration.report_event.id
    "POST /campaigns/{campaignId}/submit"  = aws_apigatewayv2_integration.approval.id
    "POST /campaigns/{campaignId}/approve" = aws_apigatewayv2_integration.approval.id
    "POST /campaigns/{campaignId}/reject"  = aws_apigatewayv2_integration.approval.id
  }
}

resource "aws_apigatewayv2_route" "original" {
  # every route in a new account; in the free account only those with an id
  for_each = {
    for key, integration in local.original_routes : key => integration
    if !var.adopt_existing || contains(keys(var.existing_route_ids), key)
  }
  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.key
  target    = "integrations/${each.value}"
  # the alias permissions are in place before a route calls the alias
  depends_on = [aws_lambda_permission.tracking_lure_live, aws_lambda_permission.report_event_live, aws_lambda_permission.legacy_api_live]
}

import {
  for_each = {
    for key, id in(var.adopt_existing ? var.existing_route_ids : {}) : key => id
    if contains(keys(local.original_routes), key)
  }
  to = aws_apigatewayv2_route.original[each.key]
  id = "${var.existing_api_id}/${each.value}"
}

resource "aws_apigatewayv2_integration" "report_event" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.legacy_live["report-event"].invoke_arn
  payload_format_version = "2.0"
  depends_on             = [aws_lambda_permission.report_event_live]
}

resource "aws_lambda_permission" "report_event_live" {
  statement_id  = "AllowAPIGatewayInvokeReportLive"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.legacy["report-event"].function_name
  qualifier     = aws_lambda_alias.legacy_live["report-event"].name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/POST/report/*"
}

# GET /track/{token} on tracking's alias (its other routes: lambda_aliases.tf).
resource "aws_lambda_permission" "tracking_lure_live" {
  statement_id  = "AllowAPIGatewayInvokeTrackingLureLive"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.legacy["tracking"].function_name
  qualifier     = aws_lambda_alias.legacy_live["tracking"].name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/GET/track/*"
}
