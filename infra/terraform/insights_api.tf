# insights-api: GET /insights (what Insights reads) and GET /insights/board
# (the Leaderboard's campaign boards and Big Picture), worked out from the
# campaigns, recipients, training-assignments, training-paths and users
# tables and the points ledger's totals. Reads only; nothing typed on a
# landing page is ever in these rows.
#
# The insights-builder Lambda (insights_builder.tf) runs the same code on a
# schedule and saves both answers to S3; this function serves the saved copy
# (docs/insights-totals.md). Both share this role.

data "archive_file" "insights_api" {
  type        = "zip"
  output_path = "${path.module}/build/insights-api.zip"

  source {
    content  = file("${path.module}/../../backend/insights-api/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 training paths' names (used only with TRAINING_MODEL=v3, decision M26).
  source {
    content  = file("${path.module}/../../backend/shared/v3_training.py")
    filename = "v3_training.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_people.py")
    filename = "v3_people.py"
  }
  # V3 assignments, ledger and rules (used only with PROGRESS_MODEL=v3, M31, M32).
  source {
    content  = file("${path.module}/../../backend/shared/v3_progress.py")
    filename = "v3_progress.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  # V3 campaigns, results and events (used only with CAMPAIGNS_MODEL=v3, M33-M35).
  source {
    content  = file("${path.module}/../../backend/shared/v3_campaigns.py")
    filename = "v3_campaigns.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_outcomes.py")
    filename = "v3_outcomes.py"
  }
  output_file_mode = "0644"
}

resource "aws_iam_role" "insights_api" {
  name = "${var.name_prefix}-insights-api-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "insights_api_logs" {
  role       = aws_iam_role.insights_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "insights_api" {
  name = "insights-api-read"
  role = aws_iam_role.insights_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      # the builder's pass over the tables (and a request's, while no
      # snapshot has been saved yet)
      {
        Effect = "Allow"
        Action = ["dynamodb:Scan"]
        Resource = [
          aws_dynamodb_table.campaigns.arn,
          aws_dynamodb_table.recipients.arn,
          aws_dynamodb_table.training_assignments.arn,
          aws_dynamodb_table.training_paths.arn,
          aws_dynamodb_table.users.arn,
        ]
      },
      # GET /insights/board: everyone's points today, from the ledger's TOTAL
      # rows only (the sparse board index), never a scan of the ledger.
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = ["${aws_dynamodb_table.points_ledger.arn}/index/board-points-index"]
      },
      # the 15-minute refresh: is any campaign sending, or sent this week?
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = ["${aws_dynamodb_table.campaigns.arn}/index/status-index"]
      },
      # the summaries (insights_summaries.tf): the builder reads them, the
      # summarise Lambda and the backfill marker check write and read them
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"]
        Resource = [aws_dynamodb_table.insights_summaries.arn]
      },
      # the default Big Picture views use the points the Gamification rules
      # give (a few rows, read once per build)
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan"]
        Resource = [aws_dynamodb_table.gamification_rules.arn]
      },
      # the 15-minute refresh: a live campaign's own recipient rows
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = [aws_dynamodb_table.recipients.arn]
      },
      # insights-summarise: the recipients stream only
      {
        Effect   = "Allow"
        Action   = ["dynamodb:DescribeStream", "dynamodb:GetRecords", "dynamodb:GetShardIterator"]
        Resource = "${aws_dynamodb_table.recipients.arn}/stream/*"
      },
      {
        # Only lists stream ARNs; it can't be scoped to a table.
        Effect   = "Allow"
        Action   = "dynamodb:ListStreams"
        Resource = "*"
      },
      # a batch that still fails after its retries: its stream position (no
      # row data) goes to the alarm topic
      {
        Effect   = "Allow"
        Action   = "sns:Publish"
        Resource = aws_sns_topic.alarms.arn
      },
      # the saved snapshot: read and written under its own prefix only
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = ["${aws_s3_bucket.assets.arn}/${local.insights_snapshot_prefix}*"]
      },
      ], [for s in [
        {
          # V3 (TRAINING_MODEL=v3): the training paths' names
          Effect   = "Allow"
          Action   = ["dynamodb:Scan"]
          Resource = lookup(local.v3_table_arns, "training-paths", "")
        },
        {
          # V3 (PEOPLE_MODEL=v3): everyone, for names and departments
          Effect   = "Allow"
          Action   = ["dynamodb:Scan"]
          Resource = lookup(local.v3_table_arns, "master-user-database", "")
        },
        {
          # V3 (PROGRESS_MODEL=v3): every assignment, the rules row, and the
          # ledger's TOTAL rows through the board index only (M31, M32)
          Effect = "Allow"
          Action = ["dynamodb:Scan", "dynamodb:GetItem", "dynamodb:Query"]
          Resource = [
            lookup(local.v3_table_arns, "training-assignments", ""),
            lookup(local.v3_table_arns, "gamification-rules", ""),
            "${lookup(local.v3_table_arns, "points-ledger", "")}/index/board-points-index",
          ]
        },
        {
          # V3 (CAMPAIGNS_MODEL=v3): every campaign and result for the
          # builder, the live campaigns through the status index, and a live
          # campaign's own results (M33, M34)
          Effect = "Allow"
          Action = ["dynamodb:Scan", "dynamodb:Query"]
          Resource = [
            lookup(local.v3_table_arns, "campaigns", ""),
            "${lookup(local.v3_table_arns, "campaigns", "")}/index/status-createdAt-index",
            lookup(local.v3_table_arns, "campaign-outcome", ""),
          ]
        },
        {
          # insights-summarise: the V3 campaign-outcome stream
          # (campaigns_v3_streams, M36)
          Effect   = "Allow"
          Action   = ["dynamodb:DescribeStream", "dynamodb:GetRecords", "dynamodb:GetShardIterator"]
          Resource = "${lookup(local.v3_table_arns, "campaign-outcome", "")}/stream/*"
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "insights_api" {
  function_name    = "${var.name_prefix}-insights-api"
  role             = aws_iam_role.insights_api.arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: pure Python, 20% cheaper per ms
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.insights_api.output_path
  source_code_hash = data.archive_file.insights_api.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)

  # Serving the snapshot takes milliseconds; 28 s (HTTP APIs wait up to 30)
  # is for the one request that builds it when none has been saved yet.
  timeout     = 28
  memory_size = 1024

  environment {
    variables = merge(local.table_env["insights"], {
      TABLE_PREFIX    = var.name_prefix
      CACHE_SECONDS   = "300"
      SNAPSHOT_BUCKET = aws_s3_bucket.assets.id
      SNAPSHOT_PREFIX = local.insights_snapshot_prefix
      SUMMARIES_TABLE = aws_dynamodb_table.insights_summaries.name
    }, local.training_v3_env, local.people_v3_env, local.progress_v3_env, local.campaigns_v3_env) # V3 training paths, people, progress, campaigns (M26, M28, M31, M33, M34)
  }
}

resource "aws_lambda_permission" "insights_api" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.insights_api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*"
}

resource "aws_apigatewayv2_integration" "insights_api" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.live["insights-api"].invoke_arn # the live alias (lambda_aliases.tf)
  payload_format_version = "2.0"
  depends_on             = [aws_lambda_permission.api_live["insights-api"]]
}

resource "aws_apigatewayv2_route" "insights" {
  for_each  = toset(["GET /insights", "GET /insights/people", "GET /insights/campaigns", "GET /insights/picture", "GET /insights/picture/people", "GET /insights/board"])
  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.insights_api.id}"
}
