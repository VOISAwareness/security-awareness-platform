# tracking was created by hand (click-ops) and is now managed in
# legacy_lambdas.tf; its shared role is not managed here.
# Terraform only attaches this one inline policy: it reads the clicked
# campaign and its landing page, so the phishing link opens the landing page
# chosen in the wizard, and assigns the campaign's training path. An
# announcement's acknowledgement is counted on its roll-out, and its On-Click
# may assign a training path too.

locals {
  # role ARNs end in the role's name (after any path)
  tracking_role_name = regex("[^/]+$", aws_lambda_function.legacy["tracking"].role)
}

resource "aws_iam_role_policy" "tracking_landing_page" {
  name = "tracking-read-campaign-landing-page"
  role = local.tracking_role_name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Effect   = "Allow"
        Action   = "dynamodb:GetItem"
        Resource = [aws_dynamodb_table.campaigns.arn, aws_dynamodb_table.landing_pages.arn]
      },
      {
        # A click assigns the campaign's training path: the person's existing
        # assignments, their department from the users table, then one new row.
        Effect   = "Allow"
        Action   = ["dynamodb:Query", "dynamodb:PutItem"]
        Resource = [aws_dynamodb_table.training_assignments.arn]
      },
      {
        Effect   = "Allow"
        Action   = "dynamodb:Query"
        Resource = ["${aws_dynamodb_table.users.arn}/index/email-index"]
      },
      {
        # An announcement's acknowledgement (GET /ack/{token}) adds one to its
        # roll-out's count (acknowledgedYes). The person's own row, in
        # recipients, is the record; their On-Click may also assign a path
        # (training_assignments, above).
        Effect   = "Allow"
        Action   = "dynamodb:UpdateItem"
        Resource = [aws_dynamodb_table.announcements.arn]
      },
      ], [for s in [
        {
          # V3 (ANNOUNCEMENTS_MODEL=v3): the person found by their token and
          # marked, and the count on the roll-out.
          Effect = "Allow"
          Action = ["dynamodb:Query", "dynamodb:UpdateItem"]
          Resource = [
            lookup(local.v3_table_arns, "announcement-outcome", ""),
            "${lookup(local.v3_table_arns, "announcement-outcome", "")}/index/trackingToken-index",
          ]
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:UpdateItem"
          Resource = lookup(local.v3_table_arns, "announcement-rollout", "")
        },
        {
          # V3 (PEOPLE_MODEL=v3): the person's department and country, by email
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "master-user-database", "")
        },
        {
          # V3 (PROGRESS_MODEL=v3): the person's assignments, and a new one
          Effect   = "Allow"
          Action   = ["dynamodb:Query", "dynamodb:PutItem"]
          Resource = lookup(local.v3_table_arns, "training-assignments", "")
        },
    ] : s if var.v3_tables])
  })
}
