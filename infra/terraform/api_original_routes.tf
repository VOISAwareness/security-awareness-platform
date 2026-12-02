# The five routes that were made by hand before Terraform. The free account's
# are adopted (imports below; each import needs the route's id); a new
# account creates them. All five call their function's "live" alias, so a
# rollback (docs/runbooks/rollback.md) reaches them too.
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
  for_each  = local.original_routes
  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.key
  target    = "integrations/${each.value}"
  # the alias permissions are in place before a route calls the alias
  depends_on = [aws_lambda_permission.tracking_lure_live, aws_lambda_permission.report_event_live, aws_lambda_permission.legacy_api_live]

  lifecycle {
    # Where adopting, a route without its id would be created a second time
    # (and refused by API Gateway): stop at plan instead.
    precondition {
      condition     = !var.adopt_existing || contains(keys(var.existing_route_ids), each.key)
      error_message = "adopt_existing is on but existing_route_ids has no id for this route; add it (see the variable's description)."
    }
  }
}

import {
  for_each = var.adopt_existing ? var.existing_route_ids : {}
  to       = aws_apigatewayv2_route.original[each.key]
  id       = "${var.existing_api_id}/${each.value}"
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
