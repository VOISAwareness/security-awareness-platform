# recipient-ingest: turns an uploaded recipient CSV into the list's
# user-list-members rows and marks the list READY. reference-api starts it
# without waiting (POST /user-lists/{id}/ingest); a large list is taken in
# pieces, each run starting the next before its time is up, and a re-upload
# replaces the list's members. Terraform-managed.

data "archive_file" "recipient_ingest" {
  type        = "zip"
  output_path = "${path.module}/build/recipient-ingest.zip"
  source {
    content  = file("${path.module}/../../backend/recipient-ingest/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 lists and members (used only with LISTS_MODEL=v3, decision M29).
  source {
    content  = file("${path.module}/../../backend/shared/v3_lists_store.py")
    filename = "v3_lists_store.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_lists.py")
    filename = "v3_lists.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  # Same bytes on every machine (Codespace, GitHub Actions…), so the code hash
  # only changes when the code does.
  output_file_mode = "0644"
}

resource "aws_iam_role" "recipient_ingest" {
  name = "${var.name_prefix}-recipient-ingest-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "recipient_ingest_logs" {
  role       = aws_iam_role.recipient_ingest.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "recipient_ingest" {
  name = "recipient-ingest"
  role = aws_iam_role.recipient_ingest.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = "${aws_s3_bucket.assets.arn}/uploads/recipients/*"
      },
      {
        Effect = "Allow"
        Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"]
        Resource = [
          aws_dynamodb_table.user_lists.arn,
          aws_dynamodb_table.user_list_members.arn,
        ]
      },
      {
        # the next piece of a large list: itself, not waited for
        Effect = "Allow"
        Action = "lambda:InvokeFunction"
        # as invoked: the live alias, or the bare function for a run started by hand
        Resource = [
          "arn:aws:lambda:${var.aws_region}:${local.account_id}:function:${var.name_prefix}-recipient-ingest",
          "arn:aws:lambda:${var.aws_region}:${local.account_id}:function:${var.name_prefix}-recipient-ingest:live",
        ]
      },
      ], [for s in [
        {
          # V3 (LISTS_MODEL=v3): the same list and member rows in the V3 tables
          Effect = "Allow"
          Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:DeleteItem", "dynamodb:BatchWriteItem"]
          Resource = [
            lookup(local.v3_table_arns, "userlists-data", ""),
            lookup(local.v3_table_arns, "userlists-recipient-wise", ""),
          ]
        },
    ] : s if var.v3_tables])
  })
}

resource "aws_lambda_function" "recipient_ingest" {
  function_name    = "${var.name_prefix}-recipient-ingest"
  role             = aws_iam_role.recipient_ingest.arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: pure Python, 20% cheaper per ms
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.recipient_ingest.output_path
  source_code_hash = data.archive_file.recipient_ingest.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  # Each run takes as many rows as it can and hands the rest to the next run
  # 15 s before its limit; 300 s means a 100k-row list is a few runs.
  timeout     = 300
  memory_size = 512

  environment {
    variables = merge(local.table_env["recipient-ingest"], {
      TABLE_PREFIX = var.name_prefix
    }, local.lists_v3_env) # V3 lists and members (decision M29)
  }
}

