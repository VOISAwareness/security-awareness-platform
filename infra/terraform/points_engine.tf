# points-engine: turns tracked campaign events into points. The events table's
# stream (new rows only) triggers it; it writes the points ledger
# (tables.tf: points_ledger). See backend/points-engine/lambda_function.py.

data "archive_file" "points_engine" {
  type        = "zip"
  output_path = "${path.module}/build/points-engine.zip"

  source {
    content  = file("${path.module}/../../backend/points-engine/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 announcements (used only with ANNOUNCEMENTS_MODEL=v3, decision M24).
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
  # V3 ledger and rules (used only with PROGRESS_MODEL=v3, decisions M31, M32).
  source {
    content  = file("${path.module}/../../backend/shared/v3_progress.py")
    filename = "v3_progress.py"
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

resource "aws_iam_role" "points_engine" {
  name = "${var.name_prefix}-points-engine-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "points_engine_logs" {
  role       = aws_iam_role.points_engine.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "points_engine" {
  name = "points-engine-dynamo"
  role = aws_iam_role.points_engine.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        # Reading the events stream: this table's only, where the AWS managed
        # AWSLambdaDynamoDBExecutionRole would allow every stream.
        Effect   = "Allow"
        Action   = ["dynamodb:DescribeStream", "dynamodb:GetRecords", "dynamodb:GetShardIterator"]
        Resource = "${aws_dynamodb_table.events.arn}/stream/*"
      },
      {
        # Only lists stream ARNs; it can't be scoped to a table.
        Effect   = "Allow"
        Action   = "dynamodb:ListStreams"
        Resource = "*"
      },
      {
        # Who the event was for, whether the campaign was a test, what the
        # action is worth.
        Effect = "Allow"
        Action = ["dynamodb:GetItem", "dynamodb:Scan"]
        Resource = [
          aws_dynamodb_table.recipients.arn,
          aws_dynamodb_table.campaigns.arn,
          aws_dynamodb_table.gamification_rules.arn,
        ]
      },
      {
        # An announcement's acknowledgement: its roll-out says what it is
        # worth (announcementAcknowledged) and whether it was a test.
        Effect   = "Allow"
        Action   = "dynamodb:GetItem"
        Resource = aws_dynamodb_table.announcements.arn
      },
      {
        # The entry and the total, written together in one transaction.
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"]
        Resource = aws_dynamodb_table.points_ledger.arn
      },
      ], [for s in [
        {
          # V3 (ANNOUNCEMENTS_MODEL=v3): the roll-out, and who acknowledged.
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "announcement-rollout", "")
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:Query"
          Resource = lookup(local.v3_table_arns, "announcement-outcome", "")
        },
        {
          # V3 (CAMPAIGNS_MODEL=v3): the campaign, and the person's result by
          # the email the event carries (M33-M35)
          Effect = "Allow"
          Action = "dynamodb:GetItem"
          Resource = [
            lookup(local.v3_table_arns, "campaigns", ""),
            lookup(local.v3_table_arns, "campaign-outcome", ""),
          ]
        },
        {
          # the V3 events stream (campaigns_v3_streams, M36)
          Effect   = "Allow"
          Action   = ["dynamodb:DescribeStream", "dynamodb:GetRecords", "dynamodb:GetShardIterator"]
          Resource = "${lookup(local.v3_table_arns, "events", "")}/stream/*"
        },
        {
          # V3 (PROGRESS_MODEL=v3): the entry and the total, in one transaction,
          # and the rules row
          Effect   = "Allow"
          Action   = ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"]
          Resource = lookup(local.v3_table_arns, "points-ledger", "")
        },
        {
          Effect   = "Allow"
          Action   = "dynamodb:GetItem"
          Resource = lookup(local.v3_table_arns, "gamification-rules", "")
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "points_engine" {
  function_name    = "${var.name_prefix}-points-engine"
  role             = aws_iam_role.points_engine.arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: pure Python, 20% cheaper per ms
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.points_engine.output_path
  source_code_hash = data.archive_file.points_engine.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 30
  memory_size      = 256

  environment {
    variables = merge(local.table_env["points-engine"], {
      TABLE_PREFIX = var.name_prefix
    }, local.announcements_v3_env, local.progress_v3_env, local.campaigns_v3_env) # V3 roll-outs (M24), ledger and rules (M31, M32), campaigns (M33-M35)
  }
}

resource "aws_lambda_event_source_mapping" "points_engine" {
  event_source_arn  = aws_dynamodb_table.events.stream_arn
  function_name     = aws_lambda_alias.live["points-engine"].arn
  starting_position = "LATEST"
  batch_size        = 25

  # Only new event rows wake the Lambda.
  filter_criteria {
    filter {
      pattern = jsonencode({ eventName = ["INSERT"] })
    }
  }

  # A record that fails (DynamoDB busy) is retried on its own; one that can
  # never score is skipped in code, so retries never block the stream for long.
  function_response_types        = ["ReportBatchItemFailures"]
  bisect_batch_on_function_error = true
  maximum_retry_attempts         = 10
  maximum_record_age_in_seconds  = 86400

  # Lambda checks the role can read the stream when the trigger is created.
  depends_on = [aws_iam_role_policy.points_engine]
}

# The V3 events stream, beside today's (var.campaigns_v3_streams, M36). Added in
# its own apply after the final copy and before campaigns_model: LATEST, so the
# copied events are never scored, and in place before anything writes a new
# V3 event. Today's trigger stays to drain the events written before the
# switch; it goes when today's tables are retired.
resource "aws_lambda_event_source_mapping" "points_engine_v3" {
  count             = var.campaigns_v3_streams ? 1 : 0
  event_source_arn  = aws_dynamodb_table.v3["events"].stream_arn
  function_name     = aws_lambda_alias.live["points-engine"].arn
  starting_position = "LATEST"
  batch_size        = 25

  filter_criteria {
    filter {
      pattern = jsonencode({ eventName = ["INSERT"] })
    }
  }

  function_response_types        = ["ReportBatchItemFailures"]
  bisect_batch_on_function_error = true
  maximum_retry_attempts         = 10
  maximum_record_age_in_seconds  = 86400

  depends_on = [aws_iam_role_policy.points_engine]
}
