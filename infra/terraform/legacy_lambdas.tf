# The five Lambdas that were first set up by hand (click-ops), now managed by
# Terraform so their settings change only through review.
#
# - Imported as they ran (30 Nov 2026: python3.14, x86_64, 3 s, 128 MB, the
#   shared ${var.name_prefix}-lambda-role). AWS's default 3 s / 128 MB stays for
#   the three small ones; email-sender and tracking are sized for their work
#   (scale audit R0, below).
# - Their CODE still ships through .github/workflows/deploy-lambda.yml
#   (AGENTS.md: Terraform owns infra, Actions owns Lambda code): Terraform
#   ignores the code it holds, so an apply never overwrites a deploy.
# - email-sender's sender and recipient addresses stay out of git: Terraform
#   leaves those two settings as they are in AWS. Its sandbox safety is
#   unchanged: it sends only to SES_RECIPIENT_EMAIL, a verified identity.
# - They share one role, lambda_role.tf (adopted in the free account).

locals {
  legacy_lambda_role = aws_iam_role.legacy_lambda.arn # lambda_role.tf

  legacy_lambdas = {
    approval = {
      timeout = 3
      memory  = 128
      env = merge({
        CAMPAIGNS_TABLE = aws_dynamodb_table.campaigns.name
        # the points frozen on a campaign at submit (pointsRules); the V3 row with progress_v3_env
        GAMIFICATION_RULES_TABLE = aws_dynamodb_table.gamification_rules.name
      }, local.lists_v3_env, local.campaigns_v3_env, local.progress_v3_env) # V3 lists (M29), campaigns (M33), rules (M32)
    }
    campaign-reader = {
      timeout = 3
      memory  = 128
      env = merge({
        CAMPAIGNS_TABLE = aws_dynamodb_table.campaigns.name
        TEMPLATE_BUCKET = aws_s3_bucket.assets.id
        TEMPLATE_KEY    = "email-templates/security-awareness-v1.html"
      }, local.campaigns_v3_env) # V3 campaigns (M33)
    }
    email-sender = {
      # With SEND_QUEUE_URL (send_queue.tf) a request only locks the campaign
      # and a second run puts its audience on the queue in chunks (about 15 s
      # for 100k people); send-worker emails them. 900 s stays for the inline
      # path the code keeps when it has no queue.
      timeout = 900
      memory  = 256
      env = merge({
        API_BASE_URL            = aws_apigatewayv2_api.main.api_endpoint
        CAMPAIGNS_TABLE         = aws_dynamodb_table.campaigns.name
        RECIPIENTS_TABLE        = aws_dynamodb_table.recipients.name
        USER_LIST_MEMBERS_TABLE = aws_dynamodb_table.user_list_members.name
        SES_REGION              = var.aws_region
        TEMPLATE_BUCKET         = aws_s3_bucket.assets.id
        TEMPLATE_KEY            = "email-templates/security-awareness-v1.html"
        # campaigns are sent in chunks through this queue (send_queue.tf)
        SEND_QUEUE_URL  = aws_sqs_queue.send_chunks.url
        SEND_CHUNK_SIZE = tostring(var.send_chunk_size)
        # Kept as they are in AWS (ignore_changes below), never in git.
        # A new account starts with these (team addresses, from its tfvars);
        # after that Terraform leaves them as set in AWS.
        SES_SENDER_EMAIL    = var.email_sender_from
        SES_RECIPIENT_EMAIL = var.email_sender_smoke_recipient
      }, local.lists_v3_env, local.campaigns_v3_env) # V3 list members (M29), campaigns and results (M33, M34)
    }
    report-event = {
      timeout = 3
      memory  = 128
      env = merge({
        RECIPIENTS_TABLE     = aws_dynamodb_table.recipients.name
        EVENTS_TABLE         = aws_dynamodb_table.events.name
        TRACKING_TOKEN_INDEX = "trackingToken-index"
      }, local.campaigns_v3_env) # V3 results and events (M34, M35)
    }
    tracking = {
      # A click makes 5-7 database calls and renders the landing page; 128 MB
      # (~0.07 vCPU) and 3 s left a slow click timing out. 512 MB is ~0.3 vCPU.
      timeout = 10
      memory  = 512
      env = merge({
        RECIPIENTS_TABLE     = aws_dynamodb_table.recipients.name
        EVENTS_TABLE         = aws_dynamodb_table.events.name
        TRACKING_TOKEN_INDEX = "trackingToken-index"
        # a button press's writes go onto this queue (tracking_queue.tf)
        TRACKING_QUEUE_URL = aws_sqs_queue.tracking_followups.url
      }, local.announcements_v3_env, local.people_v3_env, local.progress_v3_env, local.campaigns_v3_env, local.content_v3_env) # V3 acks (M24), people (M28), assignments (M31), campaigns (M33-M35), catalogue landing pages (M38)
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
  # A numbered version for each change Terraform makes to the settings (it
  # snapshots the deployed code); deploy-lambda.yml publishes one for each code
  # deploy. Both point the "live" alias at the newest (lambda_aliases.tf).
  publish     = true
  timeout     = each.value.timeout
  memory_size = each.value.memory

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

# Adoption of the five hand-made functions (free account only: adopt_existing;
# a new account creates them, with this repository's code). Only the NAMES drive it:
# an import's for_each must be fully known at plan time, and the values in
# local.legacy_lambdas can include things that do not exist until apply (the
# tracking queue's URL), which made `terraform plan` fail with "Invalid
# for_each argument". Once every environment has imported these functions this
# block can be deleted (a fresh account creates them instead of importing).
import {
  for_each = var.adopt_existing ? toset(keys(local.legacy_lambdas)) : toset([])
  to       = aws_lambda_function.legacy[each.key]
  id       = "${var.name_prefix}-${each.key}"
}
