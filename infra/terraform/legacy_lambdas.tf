# The five Lambdas that were first set up by hand (click-ops), now managed by
# Terraform so their settings change only through review.
#
# - Imported exactly as they run (30 Nov 2026: python3.14, x86_64, 3 s,
#   128 MB, the shared ${var.name_prefix}-lambda-role), so this import plans no
#   change. Sizing them properly is a separate change.
# - Their CODE still ships through .github/workflows/deploy-lambda.yml
#   (AGENTS.md: Terraform owns infra, Actions owns Lambda code): Terraform
#   ignores the code it holds, so an apply never overwrites a deploy.
# - email-sender's sender and recipient addresses stay out of git: Terraform
#   leaves those two settings as they are in AWS. Its sandbox safety is
#   unchanged: it sends only to SES_RECIPIENT_EMAIL, a verified identity.
# - The shared role stays as it is for now (not managed here).

locals {
  legacy_lambda_role = "arn:aws:iam::${local.account_id}:role/${var.name_prefix}-lambda-role"

  legacy_lambdas = {
    approval = {
      timeout = 3
      memory  = 128
      env = {
        CAMPAIGNS_TABLE = aws_dynamodb_table.campaigns.name
      }
    }
    campaign-reader = {
      timeout = 3
      memory  = 128
      env = {
        CAMPAIGNS_TABLE = aws_dynamodb_table.campaigns.name
        TEMPLATE_BUCKET = aws_s3_bucket.assets.id
        TEMPLATE_KEY    = "email-templates/security-awareness-v1.html"
      }
    }
    email-sender = {
      timeout = 3
      memory  = 128
      env = {
        API_BASE_URL            = aws_apigatewayv2_api.main.api_endpoint
        CAMPAIGNS_TABLE         = aws_dynamodb_table.campaigns.name
        RECIPIENTS_TABLE        = aws_dynamodb_table.recipients.name
        USER_LIST_MEMBERS_TABLE = aws_dynamodb_table.user_list_members.name
        SES_REGION              = var.aws_region
        TEMPLATE_BUCKET         = aws_s3_bucket.assets.id
        TEMPLATE_KEY            = "email-templates/security-awareness-v1.html"
        # Kept as they are in AWS (ignore_changes below), never in git.
        SES_SENDER_EMAIL    = "set-in-aws"
        SES_RECIPIENT_EMAIL = "set-in-aws"
      }
    }
    report-event = {
      timeout = 3
      memory  = 128
      env = {
        RECIPIENTS_TABLE     = aws_dynamodb_table.recipients.name
        EVENTS_TABLE         = aws_dynamodb_table.events.name
        TRACKING_TOKEN_INDEX = "trackingToken-index"
      }
    }
    tracking = {
      timeout = 3
      memory  = 128
      env = {
        RECIPIENTS_TABLE     = aws_dynamodb_table.recipients.name
        EVENTS_TABLE         = aws_dynamodb_table.events.name
        TRACKING_TOKEN_INDEX = "trackingToken-index"
      }
    }
  }
}

# A stand-in package for each function: Terraform needs one to describe the
# function, but ignores it (deploy-lambda.yml ships the real code).
data "archive_file" "legacy" {
  for_each    = local.legacy_lambdas
  type        = "zip"
  source_file = "${path.module}/../../backend/${each.key}/lambda_function.py"
  output_path = "${path.module}/build/legacy-${each.key}.zip"
}

resource "aws_lambda_function" "legacy" {
  for_each      = local.legacy_lambdas
  function_name = "${var.name_prefix}-${each.key}"
  role          = local.legacy_lambda_role
  runtime       = "python3.14"
  architectures = ["x86_64"]
  handler       = "lambda_function.lambda_handler"
  filename      = data.archive_file.legacy[each.key].output_path
  timeout       = each.value.timeout
  memory_size   = each.value.memory

  environment {
    variables = each.value.env
  }

  lifecycle {
    ignore_changes = [
      # code: shipped by deploy-lambda.yml, never by Terraform
      filename,
      source_code_hash,
      # email-sender's addresses: kept as set in AWS, out of git
      environment[0].variables["SES_SENDER_EMAIL"],
      environment[0].variables["SES_RECIPIENT_EMAIL"],
    ]
  }
}

import {
  for_each = local.legacy_lambdas
  to       = aws_lambda_function.legacy[each.key]
  id       = "${var.name_prefix}-${each.key}"
}
