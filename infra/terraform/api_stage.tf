# The API's one stage, "$default": it serves the API at its base URL (no
# stage name in the path) and puts each route change live by itself. Made by
# hand in the free account (adopted below), created in a new one.

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.main.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    detailed_metrics_enabled = false
  }
}

import {
  for_each = local.adopt
  to       = aws_apigatewayv2_stage.default
  id       = "${var.existing_api_id}/$default"
}
