# announcement-sender: emails an approved announcement roll-out to its people
# through SES, at its start (campaign-scheduler invokes it). See
# backend/announcement-sender/lambda_function.py. Code is packaged here, as
# for campaign-scheduler.
#
# Safety: nothing is sent while var.announcement_sending_enabled is false
# (the default). Outside production set var.announcement_allowed_domains so
# only those domains are ever handed to SES; in the SES sandbox only verified
# addresses receive anything at all.

data "archive_file" "announcement_sender" {
  type        = "zip"
  output_path = "${path.module}/build/announcement-sender.zip"

  source {
    content  = file("${path.module}/../../backend/announcement-sender/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 announcements (used only with ANNOUNCEMENTS_MODEL=v3, decision M24):
  # the roll-out store and the mapping and data module it uses.
  source {
    content  = file("${path.module}/../../backend/shared/v3_rollouts.py")
    filename = "v3_rollouts.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_announcements.py")
    filename = "v3_announcements.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  output_file_mode = "0644"
}

resource "aws_iam_role" "announcement_sender" {
  name = "${var.name_prefix}-announcement-sender-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "announcement_sender_logs" {
  role       = aws_iam_role.announcement_sender.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "announcement_sender" {
  name = "announcement-sender"
  role = aws_iam_role.announcement_sender.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        # Read the roll-out; move it APPROVED -> SENDING -> SENT/FAILED.
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:UpdateItem"]
        Resource = aws_dynamodb_table.announcements.arn
      },
      {
        # One row per person (campaignId = the roll-out's id); a resumed run
        # reads which people already have one.
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
        Resource = aws_dynamodb_table.recipients.arn
      },
      {
        # The roll-out's recipient list.
        Effect   = "Allow"
        Action   = "dynamodb:Query"
        Resource = aws_dynamodb_table.user_list_members.arn
      },
      {
        # Send, and check that the chosen sender is verified.
        Effect    = "Allow"
        Action    = ["ses:SendEmail", "ses:GetIdentityVerificationAttributes"]
        Resource  = "*"
        Condition = { StringEquals = { "aws:RequestedRegion" = data.aws_region.current.region } }
      },
      ], [for s in [
        {
          # V3 (ANNOUNCEMENTS_MODEL=v3): the same, on the roll-out and outcome
          # tables, and the roll-out's email body in S3.
          Effect   = "Allow"
          Action   = ["dynamodb:GetItem", "dynamodb:UpdateItem"]
          Resource = lookup(local.v3_table_arns, "announcement-rollout", "")
        },
        {
          Effect   = "Allow"
          Action   = ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
          Resource = lookup(local.v3_table_arns, "announcement-outcome", "")
        },
        {
          Effect   = "Allow"
          Action   = "s3:GetObject"
          Resource = "${aws_s3_bucket.assets.arn}/announcement-rollout-media/*"
        },
        {
          # V3 (LISTS_MODEL=v3): the roll-out's recipient list
          Effect   = "Allow"
          Action   = "dynamodb:Query"
          Resource = lookup(local.v3_table_arns, "userlists-recipient-wise", "")
        },
    ] : s if var.v3_tables])
  })
}

# Carry a long send on in a new run of itself (kept apart from the policy
# above so the role does not depend on the function).
resource "aws_iam_role_policy" "announcement_sender_resume" {
  name = "announcement-sender-resume"
  role = aws_iam_role.announcement_sender.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = "lambda:InvokeFunction"
      # itself, as invoked: the live alias, or the bare function for a run started by hand
      Resource = [aws_lambda_function.announcement_sender.arn, "${aws_lambda_function.announcement_sender.arn}:live"]
    }]
  })
}

resource "aws_lambda_function" "announcement_sender" {
  function_name    = "${var.name_prefix}-announcement-sender"
  role             = aws_iam_role.announcement_sender.arn
  runtime          = "python3.12"
  architectures    = ["arm64"]
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.announcement_sender.output_path
  source_code_hash = data.archive_file.announcement_sender.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 900  # a long list carries on in a new run before this
  memory_size      = 256

  environment {
    variables = merge({
      ANNOUNCEMENTS_TABLE = aws_dynamodb_table.announcements.name
      RECIPIENTS_TABLE    = aws_dynamodb_table.recipients.name
      # where a V3 roll-out's email body is (read only with ANNOUNCEMENTS_MODEL=v3)
      CONTENT_BUCKET               = aws_s3_bucket.assets.bucket
      USER_LIST_MEMBERS_TABLE      = aws_dynamodb_table.user_list_members.name
      SES_REGION                   = data.aws_region.current.region
      ANNOUNCEMENT_SENDING_ENABLED = tostring(var.announcement_sending_enabled)
      ANNOUNCEMENT_SENDER_EMAIL    = var.announcement_sender_email
      ANNOUNCEMENT_TEST_RECIPIENT  = var.announcement_test_recipient
      ANNOUNCEMENT_ALLOWED_DOMAINS = var.announcement_allowed_domains
      ANNOUNCEMENT_MAX_PER_SECOND  = tostring(var.announcement_max_per_second)
      # each email's "I've read this" button: {API_BASE_URL}/ack/{token}
      # (tracking_ack_route.tf)
      API_BASE_URL = aws_apigatewayv2_api.main.api_endpoint
      # Delivery, bounce and complaint events (announcement_feedback.tf)
      ANNOUNCEMENT_CONFIGURATION_SET = aws_ses_configuration_set.announcements.name
    }, local.announcements_v3_env, local.lists_v3_env) # V3 roll-outs (M24) and list members (M29)
  }
}
