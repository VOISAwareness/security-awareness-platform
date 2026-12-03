# Adoption of the free account's hand-made (click-ops) resources into
# Terraform. Only where var.adopt_existing is on (the free account): a new
# account (production, adopt_existing = false) has nothing to adopt, and
# Terraform creates these instead. Once imported, an import block changes
# nothing, so it is safe to keep.

locals {
  # one import per block where adopting, none otherwise
  adopt = var.adopt_existing ? toset(["existing"]) : toset([])
}

import {
  for_each = local.adopt
  to       = aws_dynamodb_table.campaigns
  id       = "${var.name_prefix}-campaigns"
}

import {
  for_each = local.adopt
  to       = aws_dynamodb_table.recipients
  id       = "${var.name_prefix}-recipients"
}

import {
  for_each = local.adopt
  to       = aws_dynamodb_table.events
  id       = "${var.name_prefix}-events"
}

import {
  for_each = local.adopt
  to       = aws_s3_bucket.assets
  id       = var.assets_bucket_name
}

import {
  for_each = local.adopt
  to       = aws_s3_bucket_server_side_encryption_configuration.assets
  id       = var.assets_bucket_name
}

import {
  for_each = local.adopt
  to       = aws_apigatewayv2_api.main
  id       = var.existing_api_id
}
