# Production only (var.api_provisioned_concurrency, empty here): keep a set
# number of copies of the API Lambdas started on their "live" alias, so no
# request waits for one to start, even at a Monday-morning burst. It replaces
# the keep-warm pings (var.keep_warm_enabled = false there).
#
# Billed while configured: about $0.015 per GB-hour, so 2 copies of a 1 GB
# function are roughly $22 a month. A free account's concurrency limit (10)
# can't hold any. Requests beyond these copies still run, on demand, as now.

resource "aws_lambda_provisioned_concurrency_config" "api" {
  for_each                          = var.api_provisioned_concurrency
  function_name                     = aws_lambda_alias.live[each.key].function_name
  qualifier                         = aws_lambda_alias.live[each.key].name
  provisioned_concurrent_executions = each.value
}
