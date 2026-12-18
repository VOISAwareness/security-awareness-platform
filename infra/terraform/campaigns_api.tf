# campaigns-api: campaign lifecycle CRUD + list. The wizard draft is a campaign
# row with status = DRAFT; submit/approve/reject stay on the approval Lambda.

data "archive_file" "campaigns_api" {
  type        = "zip"
  output_path = "${path.module}/build/campaigns-api.zip"
  source {
    content  = file("${path.module}/../../backend/campaigns-api/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 people (used only with PEOPLE_MODEL=v3, decision M28).
  source {
    content  = file("${path.module}/../../backend/shared/v3_people.py")
    filename = "v3_people.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  # V3 campaign rows (used only with CAMPAIGNS_MODEL=v3, decision M33).
  source {
    content  = file("${path.module}/../../backend/shared/v3_campaigns.py")
    filename = "v3_campaigns.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_outcomes.py")
    filename = "v3_outcomes.py"
  }
  # a new campaign's own copy of the points (V3 rules row, M32)
  source {
    content  = file("${path.module}/../../backend/shared/v3_progress.py")
    filename = "v3_progress.py"
  }
  # Same bytes on every machine (Codespace, GitHub Actions…), so the code hash
  # only changes when the code does.
  output_file_mode = "0644"
}

resource "aws_iam_role" "campaigns_api" {
  name = "${var.name_prefix}-campaigns-api-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "campaigns_api_logs" {
  role       = aws_iam_role.campaigns_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "campaigns_api" {
  name = "campaigns-api-dynamo"
  role = aws_iam_role.campaigns_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([{
      Effect = "Allow"
      Action = [
        "dynamodb:GetItem",
        "dynamodb:Scan",
        "dynamodb:Query",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
      ]
      Resource = [
        aws_dynamodb_table.campaigns.arn,
        "${aws_dynamodb_table.campaigns.arn}/index/*",
      ]
      },
      # GET /campaigns/{id}/results: the campaign's recipients, the people
      # directory for rows sent before they carried a department, and whether
      # the training each click led to was completed. Reads only.
      {
        Effect = "Allow"
        Action = ["dynamodb:Query", "dynamodb:BatchGetItem"]
        Resource = [
          aws_dynamodb_table.recipients.arn,
          aws_dynamodb_table.users.arn,
          "${aws_dynamodb_table.users.arn}/index/email-index",
          aws_dynamodb_table.training_assignments.arn,
        ]
        },
      # a new campaign's own copy of the Gamification Engine's points
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan", "dynamodb:GetItem"]
        Resource = [aws_dynamodb_table.gamification_rules.arn]
        }], [for s in [
        {
          # V3 (PEOPLE_MODEL=v3): a person, found by their email (the key)
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "master-user-database", "")
        },
        {
          # V3 (PROGRESS_MODEL=v3): whether each click's training was completed
          Effect   = "Allow"
          Action   = "dynamodb:BatchGetItem"
          Resource = lookup(local.v3_table_arns, "training-assignments", "")
        },
        {
          # V3 (PROGRESS_MODEL=v3): a new campaign's own copy of the points (the DEFAULT row)
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "gamification-rules", "")
        },
        {
          # V3 (CAMPAIGNS_MODEL=v3): the campaign rows, and their status list
          Effect = "Allow"
          Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem",
          "dynamodb:Query", "dynamodb:Scan"]
          Resource = [
            lookup(local.v3_table_arns, "campaigns", ""),
            "${lookup(local.v3_table_arns, "campaigns", "")}/index/status-createdAt-index",
          ]
        },
        {
          # each campaign's email, browser page and landing page HTML (D1, M33)
          Effect   = "Allow"
          Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
          Resource = "${aws_s3_bucket.assets.arn}/campaign-media/*"
        },
        {
          # a campaign's results page (M34)
          Effect   = "Allow"
          Action   = "dynamodb:Query"
          Resource = lookup(local.v3_table_arns, "campaign-outcome", "")
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "campaigns_api" {
  function_name    = "${var.name_prefix}-campaigns-api"
  role             = aws_iam_role.campaigns_api.arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: pure Python, 20% cheaper per ms
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.campaigns_api.output_path
  source_code_hash = data.archive_file.campaigns_api.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 10
  memory_size      = 1024 # ~0.6 vCPU (256 MB is ~0.15): starts and answers several times faster

  environment {
    variables = merge(local.table_env["campaigns-api"], {
      TABLE_PREFIX = var.name_prefix
    }, local.people_v3_env, local.progress_v3_env, local.campaigns_v3_env) # V3 people (M28), assignments (M31), campaigns (M33, M34)
  }
}

resource "aws_lambda_permission" "campaigns_api" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.campaigns_api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*"
}

resource "aws_apigatewayv2_integration" "campaigns_api" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.live["campaigns-api"].invoke_arn # the live alias (lambda_aliases.tf)
  payload_format_version = "2.0"
  depends_on             = [aws_lambda_permission.api_live["campaigns-api"]]
}

locals {
  campaign_routes = [
    "GET /campaigns",
    "POST /campaigns",
    "PUT /campaigns/{campaignId}",
    "DELETE /campaigns/{campaignId}",
    "GET /campaigns/{campaignId}/results",
    # Home: counts for several campaigns in one read (static, so it wins over
    # GET /campaigns/{campaignId})
    "GET /campaigns/tallies",
    "POST /campaigns/{campaignId}/cancel",
    "POST /campaigns/{campaignId}/reinvoke",
    # Scheduled campaigns: off the schedule (APPROVED -> ON_HOLD) and back with
    # new dates (ON_HOLD -> APPROVED)
    "POST /campaigns/{campaignId}/hold",
    "POST /campaigns/{campaignId}/resume",
    # the campaign's own points, until it is approved or rejected
    "PUT /campaigns/{campaignId}/points",
  ]
}

resource "aws_apigatewayv2_route" "campaigns" {
  for_each  = toset(local.campaign_routes)
  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.campaigns_api.id}"
}

# This route already existed (click-ops) pointing at the legacy campaign-reader,
# whose response also carried S3 template-validation data. Nothing in the
# frontend consumed it, so it is imported and repointed at campaigns-api for a
# consistent {data} envelope. campaign-reader stays deployed but unrouted.
resource "aws_apigatewayv2_route" "campaign_get_by_id" {
  api_id    = aws_apigatewayv2_api.main.id
  route_key = "GET /campaigns/{campaignId}"
  target    = "integrations/${aws_apigatewayv2_integration.campaigns_api.id}"
}

import {
  to = aws_apigatewayv2_route.campaign_get_by_id
  id = "1ldu4adn0l/rpo5vbu"
}
