# The email-sender Lambda predates Terraform (click-ops); its code ships
# through deploy-lambda.yml and its SES config lives in click-ops env vars.
# Its new trigger route is declared here, so the API is no longer changed by
# hand. The function itself is managed in legacy_lambdas.tf (code still ships
# through deploy-lambda.yml; its SES addresses stay as set in AWS).
#
# Safety: the Lambda sends only to its SES_RECIPIENT_EMAIL env var, never to a
# campaign's real audience. In the SES sandbox that recipient must be a
# verified identity, which keeps non-prod sends off real employees.

resource "aws_lambda_permission" "email_sender_tf_routes" {
  statement_id  = "AllowAPIGatewayInvokeEmailSender"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.legacy["email-sender"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*"
}

resource "aws_apigatewayv2_integration" "email_sender" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.legacy_live["email-sender"].invoke_arn # the live alias (lambda_aliases.tf)
  payload_format_version = "2.0"
  depends_on             = [aws_lambda_permission.legacy_api_live["email-sender"]]
}

# Trigger a send for an APPROVED campaign. The Lambda itself performs the
# APPROVED -> SENDING -> SENT transition with a conditional write.
resource "aws_apigatewayv2_route" "campaign_send" {
  api_id    = aws_apigatewayv2_api.main.id
  route_key = "POST /campaigns/{campaignId}/send"
  target    = "integrations/${aws_apigatewayv2_integration.email_sender.id}"
}
