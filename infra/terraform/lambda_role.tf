# The shared role the five legacy functions run as (legacy_lambdas.tf). It
# was made by hand in the free account; there Terraform adopts it as it is
# (adopt_existing: imports below), and a new account creates the same.
#
# Its permissions are AWS's logging policy, the two policies first written by
# hand (reproduced here word for word, so adopting them changes nothing), and
# the ones Terraform added later in the files that needed them:
# approval_routes.tf, email_sender_ses_status.tf, send_queue.tf,
# tracking_landing_page.tf and tracking_queue.tf.

resource "aws_iam_role" "legacy_lambda" {
  name = "${var.name_prefix}-lambda-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "legacy_lambda_logs" {
  role       = aws_iam_role.legacy_lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# email-sender reads a recipient list's members.
resource "aws_iam_role_policy" "legacy_lambda_list_members" {
  name = "LambdaSendMailPolicy"
  role = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "EmailSenderReadRecipientMembers"
      Effect   = "Allow"
      Action   = ["dynamodb:Query", "dynamodb:GetItem"]
      Resource = aws_dynamodb_table.user_list_members.arn
    }]
  })
}

# V3 (LISTS_MODEL=v3, decision M29): approval reads the chosen list and
# email-sender its members from the V3 tables. Only with the V3 tables (a
# policy can't be empty, so the whole policy goes when they do).
resource "aws_iam_role_policy" "legacy_lambda_v3_lists" {
  count = var.v3_tables ? 1 : 0
  name  = "v3-lists-read"
  role  = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "dynamodb:GetItem"
        Resource = lookup(local.v3_table_arns, "userlists-data", "")
      },
      {
        Effect   = "Allow"
        Action   = "dynamodb:Query"
        Resource = lookup(local.v3_table_arns, "userlists-recipient-wise", "")
      },
    ]
  })
}

# V3 (CAMPAIGNS_MODEL=v3, decisions M33, M34): approval reads and moves a
# campaign, campaign-reader reads one, each with its HTML from S3; email-sender
# also writes its results. Only with the V3
# tables, as above.
resource "aws_iam_role_policy" "legacy_lambda_v3_campaigns" {
  count = var.v3_tables ? 1 : 0
  name  = "v3-campaigns"
  role  = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:UpdateItem"]
        Resource = lookup(local.v3_table_arns, "campaigns", "")
      },
      {
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.assets.arn}/campaign-media/*"
      },
      {
        # approval: the points a campaign keeps from its submit (pointsRules, M32's DEFAULT row)
        Effect   = "Allow"
        Action   = "dynamodb:GetItem"
        Resource = lookup(local.v3_table_arns, "gamification-rules", "")
      },
      {
        # email-sender: one row per person, written before the email; tracking
        # and report-event: a press found by its token and marked (M34)
        Effect = "Allow"
        Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
        Resource = [
          lookup(local.v3_table_arns, "campaign-outcome", ""),
          "${lookup(local.v3_table_arns, "campaign-outcome", "")}/index/trackingToken-index",
        ]
      },
      {
        # tracking and report-event: each press as an event (M35)
        Effect   = "Allow"
        Action   = "dynamodb:PutItem"
        Resource = lookup(local.v3_table_arns, "events", "")
      },
    ]
  })
}

# V3 (CONTENT_MODEL=v3, decision M38): tracking shows a campaign's catalogue
# landing page from V3 landing-page-catalogue, its HTML from S3. Read only.
resource "aws_iam_role_policy" "legacy_lambda_v3_content" {
  count = var.v3_tables ? 1 : 0
  name  = "v3-content"
  role  = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "dynamodb:GetItem"
        Resource = lookup(local.v3_table_arns, "landing-page-catalogue", "")
      },
      {
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.assets.arn}/landing-page-media/*"
      },
    ]
  })
}

# The original POC's access: the email template, campaigns, sending,
# recipients (and the tracking-token index) and events.
resource "aws_iam_role_policy" "legacy_lambda_app" {
  name = "SecurityAwarenessPOCApplicationAccess"
  role = aws_iam_role.legacy_lambda.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadFixedEmailTemplate"
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = ["${aws_s3_bucket.assets.arn}/email-templates/security-awareness-v1.html"]
      },
      {
        Sid      = "CampaignTableAccess"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:Scan"]
        Resource = [aws_dynamodb_table.campaigns.arn]
      },
      {
        # approval: the points a campaign keeps from its submit (pointsRules), today's rules table
        Sid      = "ReadGamificationRules"
        Effect   = "Allow"
        Action   = ["dynamodb:Scan"]
        Resource = [aws_dynamodb_table.gamification_rules.arn]
      },
      {
        Sid      = "SendEmailThroughSES"
        Effect   = "Allow"
        Action   = ["ses:SendEmail"]
        Resource = "*"
      },
      {
        Sid      = "RecipientsTableAccess"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
        Resource = [aws_dynamodb_table.recipients.arn, "${aws_dynamodb_table.recipients.arn}/index/trackingToken-index"]
      },
      {
        Sid      = "EventsTableAccess"
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"]
        Resource = [aws_dynamodb_table.events.arn]
      },
    ]
  })
}

import {
  for_each = local.adopt
  to       = aws_iam_role.legacy_lambda
  id       = "${var.name_prefix}-lambda-role"
}

import {
  for_each = local.adopt
  to       = aws_iam_role_policy_attachment.legacy_lambda_logs
  id       = "${var.name_prefix}-lambda-role/arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

import {
  for_each = local.adopt
  to       = aws_iam_role_policy.legacy_lambda_list_members
  id       = "${var.name_prefix}-lambda-role:LambdaSendMailPolicy"
}

import {
  for_each = local.adopt
  to       = aws_iam_role_policy.legacy_lambda_app
  id       = "${var.name_prefix}-lambda-role:SecurityAwarenessPOCApplicationAccess"
}
