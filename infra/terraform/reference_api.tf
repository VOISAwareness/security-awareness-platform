# reference-api: single HTTP API Lambda serving reads for all reference tables
# plus sender-identities CRUD. NEW function -> fully Terraform-managed (code via
# archive_file), unlike the 5 legacy POC functions that deploy via GitHub Actions.

data "archive_file" "reference_api" {
  type        = "zip"
  output_path = "${path.module}/build/reference-api.zip"

  source {
    content  = file("${path.module}/../../backend/reference-api/lambda_function.py")
    filename = "lambda_function.py"
  }
  # V3 scenarios and landing pages (used only with CONTENT_MODEL=v3) and the
  # data-access module they go through, bundled rather than a layer
  # (docs/database-v3-migration.md, G3).
  source {
    content  = file("${path.module}/../../backend/reference-api/v3_content.py")
    filename = "v3_content.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/vshield_data.py")
    filename = "vshield_data.py"
  }
  # V3 announcements (used only with ANNOUNCEMENTS_MODEL=v3): the store and
  # the today's-shape mapping it shares with the other announcement Lambdas.
  source {
    content  = file("${path.module}/../../backend/reference-api/v3_announce.py")
    filename = "v3_announce.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_announcements.py")
    filename = "v3_announcements.py"
  }
  # V3 training content (used only with TRAINING_MODEL=v3): the store and the
  # today's-shape mapping it shares with the copy and package-extract.
  source {
    content  = file("${path.module}/../../backend/reference-api/v3_train.py")
    filename = "v3_train.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_training.py")
    filename = "v3_training.py"
  }
  # V3 assignments, ledger and rules (used only with PROGRESS_MODEL=v3, M31, M32).
  source {
    content  = file("${path.module}/../../backend/shared/v3_progress.py")
    filename = "v3_progress.py"
  }
  # V3 people (used only with PEOPLE_MODEL=v3, decision M28).
  source {
    content  = file("${path.module}/../../backend/shared/v3_people.py")
    filename = "v3_people.py"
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
  # V3 campaigns, results and events (used only with CAMPAIGNS_MODEL=v3, M33-M35).
  source {
    content  = file("${path.module}/../../backend/shared/v3_campaigns.py")
    filename = "v3_campaigns.py"
  }
  source {
    content  = file("${path.module}/../../backend/shared/v3_outcomes.py")
    filename = "v3_outcomes.py"
  }
  # Same bytes on every machine (Codespace, GitHub Actions…), so the code hash
  # only changes when the code does.
  output_file_mode = "0644"
}

resource "aws_iam_role" "reference_api" {
  name = "${var.name_prefix}-reference-api-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "reference_api_logs" {
  role       = aws_iam_role.reference_api.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "reference_api_dynamo" {
  name = "reference-api-dynamo"
  role = aws_iam_role.reference_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "dynamodb:GetItem",
        "dynamodb:Scan",
        "dynamodb:Query",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:BatchWriteItem",
        "dynamodb:BatchGetItem",
      ]
      Resource = [
        "arn:aws:dynamodb:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:table/${var.name_prefix}-*",
        "arn:aws:dynamodb:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:table/${var.name_prefix}-*/index/*",
      ]
    }]
  })
}

resource "aws_lambda_function" "reference_api" {
  function_name    = "${var.name_prefix}-reference-api"
  role             = aws_iam_role.reference_api.arn
  runtime          = "python3.12"
  architectures    = ["arm64"] # Graviton: pure Python, 20% cheaper per ms
  handler          = "lambda_function.lambda_handler"
  filename         = data.archive_file.reference_api.output_path
  source_code_hash = data.archive_file.reference_api.output_base64sha256
  publish          = true # a numbered version per change; callers use the "live" alias (lambda_aliases.tf)
  timeout          = 10
  memory_size      = 1024 # ~0.6 vCPU (256 MB is ~0.15): starts and answers several times faster

  environment {
    variables = merge(local.table_env["reference-api"], {
      TABLE_PREFIX     = var.name_prefix
      UPLOAD_BUCKET    = aws_s3_bucket.assets.bucket
      INGEST_FUNCTION  = aws_lambda_alias.callee["recipient-ingest"].arn
      EXTRACT_FUNCTION = aws_lambda_alias.callee["package-extract"].arn
      # Hosted pictures for emails and browser pages (scorm_cdn.tf: /media/*).
      MEDIA_BASE_URL = "https://${aws_cloudfront_distribution.scorm.domain_name}/media"
      # The ready-made scenario covers (scorm_cdn.tf: /covers/*). GET
      # /cover-images hands these URLs to the picker.
      COVER_BASE_URL = "https://${aws_cloudfront_distribution.scorm.domain_name}/covers"
      },
      # V3 mode for scenarios and landing pages (backend/reference-api/v3_content.py).
      # Nothing is added while content_model is "": the Lambda is exactly as before.
      # V3_TABLE_PREFIX names the V3 tables as a set, apart from SETTINGS_TABLE and the
      # others above, which stay today's for the routes still served from them.
      var.content_model == "v3" ? {
        CONTENT_MODEL          = "v3"
        V3_TABLE_PREFIX        = local.v3_table_prefix
        ALLOW_REQUEST_IDENTITY = tostring(var.allow_request_identity)
      } : {},
      # V3 announcements (v3_announce.py, decision M24), with the rest of the group
      local.announcements_v3_env,
      # V3 training content (v3_train.py, decisions M26 and M27)
      local.training_v3_env,
      # V3 people (shared/v3_people.py, decision M28)
      local.people_v3_env,
      # V3 assignments, ledger and rules (shared/v3_progress.py, M31, M32)
      local.progress_v3_env,
      # V3 lists, members and senders (shared/v3_lists_store.py, decision M29)
      local.lists_v3_env,
      # V3 campaigns and events (shared/v3_campaigns.py, v3_outcomes.py, M33, M35)
      local.campaigns_v3_env,
      # V3 Insights targets and the bell's read state (M37)
      local.settings_v3_env,
    )
  }

  lifecycle {
    precondition {
      condition     = var.content_model != "v3" || var.v3_tables
      error_message = "content_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.announcements_model != "v3" || var.v3_tables
      error_message = "announcements_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.training_model != "v3" || var.v3_tables
      error_message = "training_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.progress_model != "v3" || var.v3_tables
      error_message = "progress_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.people_model != "v3" || var.v3_tables
      error_message = "people_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.lists_model != "v3" || var.v3_tables
      error_message = "lists_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.campaigns_model != "v3" || var.v3_tables
      error_message = "campaigns_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = var.campaigns_model != "v3" || var.campaigns_v3_streams
      error_message = "campaigns_model = \"v3\" needs campaigns_v3_streams = true, applied first: the V3 stream triggers must be in place before anything writes V3 events or results (M36)."
    }
    precondition {
      condition     = var.settings_model != "v3" || var.v3_tables
      error_message = "settings_model = \"v3\" needs v3_tables = true: the V3 tables must exist first."
    }
    precondition {
      condition     = !var.campaigns_v3_streams || var.v3_tables
      error_message = "campaigns_v3_streams = true needs v3_tables = true: the V3 tables must exist first."
    }
  }
}

# Allow reference-api to presign uploads and to invoke the ingest Lambda.
resource "aws_iam_role_policy" "reference_api_s3" {
  name = "reference-api-s3-and-invoke"
  role = aws_iam_role.reference_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = ["s3:PutObject", "s3:DeleteObject"]
        Resource = [
          "${aws_s3_bucket.assets.arn}/uploads/recipients/*",
          "${aws_s3_bucket.assets.arn}/uploads/scenario-covers/*",
          "${aws_s3_bucket.assets.arn}/uploads/training-packages/*",
          "${aws_s3_bucket.assets.arn}/uploads/training-media/*",
          # Pictures for emails and browser pages: presigned POSTs only
          # (POST /media/images/upload); CloudFront serves them.
          "${aws_s3_bucket.assets.arn}/public-media/*",
        ]
      },
      {
        # Scenario covers and training packages only. The bucket is private,
        # so the browser cannot fetch a bare S3 URL and the API hands out
        # presigned GETs instead (and reads a package's size before saving
        # its row). Recipient uploads stay write-and-delete only: they hold
        # PII, and nothing in this API should be able to read them back.
        Effect = "Allow"
        Action = ["s3:GetObject"]
        Resource = [
          "${aws_s3_bucket.assets.arn}/uploads/scenario-covers/*",
          "${aws_s3_bucket.assets.arn}/uploads/training-packages/*",
          "${aws_s3_bucket.assets.arn}/uploads/training-media/*",
          # The cover catalogue's manifest, for GET /cover-images. The images
          # themselves are read by CloudFront, not by this role.
          "${aws_s3_bucket.assets.arn}/cover-catalogue/index.json",
        ]
      },
      {
        # Needed to enumerate a list's or a scenario's files before deleting them.
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = aws_s3_bucket.assets.arn
        Condition = {
          StringLike = {
            "s3:prefix" = [
              "uploads/recipients/*",
              "uploads/scenario-covers/*",
              "uploads/training-packages/*",
              "uploads/training-media/*",
              "training-content/*",
            ]
          }
        }
      },
      {
        Effect   = "Allow"
        Action   = ["lambda:InvokeFunction"]
        Resource = [aws_lambda_alias.callee["recipient-ingest"].arn, aws_lambda_alias.callee["package-extract"].arn]
      },
      {
        # V3 (CONTENT_MODEL=v3): each scenario's and landing page's HTML is
        # an object in its own folder, written on save, read when one record
        # is opened, removed with a deleted draft (vshield_data).
        Effect = "Allow"
        Action = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
        Resource = [
          "${aws_s3_bucket.assets.arn}/scenario-media/*",
          "${aws_s3_bucket.assets.arn}/landing-page-media/*",
          # V3 announcements (ANNOUNCEMENTS_MODEL=v3): each email body
          "${aws_s3_bucket.assets.arn}/announcement-template-media/*",
          "${aws_s3_bucket.assets.arn}/announcement-rollout-media/*",
          # V3 training (TRAINING_MODEL=v3): each certificate's page
          "${aws_s3_bucket.assets.arn}/certificate-media/*",
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = aws_s3_bucket.assets.arn
        Condition = {
          StringLike = { "s3:prefix" = ["scenario-media/*", "landing-page-media/*", "announcement-template-media/*", "announcement-rollout-media/*"] }
        }
      },
      {
        # Deleting a package also removes the files package-extract unpacked.
        Effect   = "Allow"
        Action   = ["s3:DeleteObject"]
        Resource = "${aws_s3_bucket.assets.arn}/training-content/*"
      },
    ]
  })
}

# Email IDs & Domains: saving an address asks SES to email it a verification
# link, and the list reads each address's verification state from SES. Nothing
# here can send mail or delete an identity.
resource "aws_iam_role_policy" "reference_api_ses" {
  name = "reference-api-ses-verify"
  role = aws_iam_role.reference_api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ses:VerifyEmailIdentity", "ses:GetIdentityVerificationAttributes"]
      Resource = "*"
      Condition = {
        StringEquals = { "aws:RequestedRegion" = data.aws_region.current.region }
      }
    }]
  })
}

resource "aws_lambda_permission" "reference_api" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.reference_api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.main.execution_arn}/*/*"
}

resource "aws_apigatewayv2_integration" "reference_api" {
  api_id                 = aws_apigatewayv2_api.main.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_alias.live["reference-api"].invoke_arn # the live alias (lambda_aliases.tf)
  payload_format_version = "2.0"
  depends_on             = [aws_lambda_permission.api_live["reference-api"]]
}

locals {
  reference_routes = [
    "GET /sender-identities",
    "GET /sender-identities/{id}",
    "POST /sender-identities",
    "PUT /sender-identities/{id}",
    "DELETE /sender-identities/{id}",
    # Ask SES to send the address its verification email again.
    "POST /sender-identities/{id}/verify",
    "GET /users",
    "POST /users/lookup",
    "GET /users/{id}",
    "GET /scenarios",
    "GET /scenarios/{id}",
    "POST /scenarios",
    "PUT /scenarios/{id}",
    "DELETE /scenarios/{id}",
    # The creator shares their draft with everyone, or puts their pending
    # changes onto their published scenario.
    "POST /scenarios/{id}/publish",
    # Static path, so it never collides with POST /scenarios.
    "POST /scenarios/cover-upload",
    "GET /landing-pages",
    "GET /landing-pages/{id}",
    "POST /landing-pages",
    "PUT /landing-pages/{id}",
    "DELETE /landing-pages/{id}",
    "POST /landing-pages/{id}/publish",
    # V3 only (CONTENT_MODEL=v3): a presigned POST for a draft's preview
    # picture; without V3 the function answers 404.
    "POST /landing-pages/{id}/preview-upload",
    "GET /user-lists",
    "GET /user-lists/{id}/members",
    "GET /user-lists/{id}",
    "POST /user-lists/bulk-upload",
    "POST /user-lists/{id}/ingest",
    "PUT /user-lists/{id}",
    "DELETE /user-lists/{id}",
    "GET /gamification-rules",
    "PUT /gamification-rules/{id}",
    "GET /training/paths",
    "GET /training/videos",
    "GET /training/quizzes",
    "GET /training/certificates",
    # The Training screen saves its paths, videos, quizzes and certificates;
    # videos and certificate images go to S3 (uploads/training-media/).
    "PUT /training/paths/{id}",
    "DELETE /training/paths/{id}",
    "PUT /training/videos/{id}",
    "DELETE /training/videos/{id}",
    "PUT /training/quizzes/{id}",
    "DELETE /training/quizzes/{id}",
    "PUT /training/certificates/{id}",
    "DELETE /training/certificates/{id}",
    "POST /training/media/upload",
    # Pictures for emails and browser pages, served by CloudFront at /media/*.
    "POST /media/images/upload",
    # My Training and the Training report (tables.tf / schema_tables.tf:
    # training_assignments).
    "GET /my-training",
    "POST /my-training/enrol",
    "POST /my-training/progress",
    "POST /my-training/check",
    "POST /my-training/quiz",
    "POST /my-training/package",
    "GET /training/assignments",
    "GET /training/report",
    # Announcements: templates and roll-outs (schema_tables.tf: announcements).
    "GET /announcements",
    "POST /announcements",
    "PUT /announcements/{id}",
    "DELETE /announcements/{id}",
    "POST /announcements/{id}/decision",
    "POST /announcements/{id}/cancel",
    "GET /announcements/{id}/outcome",
    # Training packages: zips in S3, a row each (tables.tf: training_packages).
    # The upload path is static, so it never collides with POST /training/packages.
    "GET /training/packages",
    "POST /training/packages/upload",
    "POST /training/packages",
    "DELETE /training/packages/{id}",
    "POST /training/packages/{id}/extract",
    "GET /campaigns-catalog",
    # The scenario editor's drafts (tables.tf: scenario_drafts).
    "GET /scenario-drafts",
    "GET /scenario-drafts/{id}",
    "PUT /scenario-drafts/{id}",
    "DELETE /scenario-drafts/{id}",
    # The landing page designer's drafts: the same table, ids "LD-".
    "GET /landing-page-drafts",
    "GET /landing-page-drafts/{id}",
    "PUT /landing-page-drafts/{id}",
    "DELETE /landing-page-drafts/{id}",
    # Levels and points (tables.tf: points_ledger; points_engine.tf writes it).
    "GET /standing",
    "GET /levels",
    "GET /leaderboard",
    # Insights' targets, set by an admin (tables.tf: settings).
    "GET /insights-targets",
    "PUT /insights-targets",
    # The ready-made scenario covers (s3.tf: cover-catalogue/, docs 1.27).
    "GET /cover-images",
    # The notification bell (tables.tf: notification_reads keeps what was read).
    "GET /notifications",
    "POST /notifications/read",
  ]
}

resource "aws_apigatewayv2_route" "reference" {
  for_each  = toset(local.reference_routes)
  api_id    = aws_apigatewayv2_api.main.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.reference_api.id}"
}
