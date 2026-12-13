variable "aws_region" {
  description = "AWS region for all resources"
  type        = string
  default     = "ap-south-1"
}

variable "environment" {
  description = "Deployment environment name"
  type        = string
  default     = "poc"
}

variable "name_prefix" {
  description = "Prefix for existing POC resources"
  type        = string
  default     = "security-awareness-poc"
}

variable "cors_allowed_origins" {
  description = "Origins allowed to call the HTTP API from a browser"
  type        = list(string)
  default     = ["http://localhost:5173", "http://localhost:5174"]
}

# S3 CORS takes one wildcard per origin (the HTTP API's CORS does not), so
# dev servers in GitHub Codespaces can upload straight to S3: the Codespaces
# port forwarding refuses large request bodies, so routing them through the
# dev server failed for big files (413).
variable "upload_allowed_origins" {
  description = "Extra origins allowed to PUT presigned uploads to the assets bucket"
  type        = list(string)
  default     = ["https://*.app.github.dev"]
}

# ---------------------------------------------------------- announcement sending
# announcement-sender (announcement_sender.tf). Off until announcement emails
# are wanted; while off, campaign-scheduler leaves due roll-outs APPROVED.
variable "announcement_sending_enabled" {
  description = "Send approved announcement roll-outs by email at their start (SES)"
  type        = bool
  default     = false
}

variable "announcement_sender_email" {
  description = "From address when a roll-out's chosen sender is not verified in SES (blank: such roll-outs fail, unsent)"
  type        = string
  default     = ""
}

variable "announcement_test_recipient" {
  description = "Where a test announcement goes when it names no one (a verified address)"
  type        = string
  default     = ""
}

variable "announcement_allowed_domains" {
  description = "Comma-separated email domains announcements may go to (blank: any). Set it outside production."
  type        = string
  default     = ""
}

variable "announcement_max_per_second" {
  description = "Announcement emails per second: SES's rate (1 in the sandbox)"
  type        = number
  default     = 1
}

# --- Monitoring (monitoring.tf). Defaults suit the free rehearsal account; ---
# --- production sets its own values (e.g. concurrency 800 of 1,000).       ---

variable "alarm_email" {
  description = "Email address that receives alarm notifications (blank: alarms show in CloudWatch only). The address must confirm the SNS subscription."
  type        = string
  default     = ""
}

variable "alarm_api_5xx_per_5min" {
  description = "API 5xx responses in 5 minutes that raise the alarm"
  type        = number
  default     = 5
}

variable "alarm_api_p95_latency_ms" {
  description = "API p95 latency (ms, API Gateway's own measure) that raises the alarm when exceeded for 3 periods of 5 minutes"
  type        = number
  default     = 1000
}

variable "alarm_lambda_errors_per_5min" {
  description = "Lambda errors in 5 minutes, all functions together, that raise the alarm"
  type        = number
  default     = 5
}

variable "alarm_lambda_concurrency" {
  description = "Concurrent Lambda executions that raise the alarm (80% of the account limit: 8 of 10 here, 800 of 1,000 in production)"
  type        = number
  default     = 8
}

variable "alarm_ses_bounce_rate" {
  description = "SES bounce rate (fraction) that raises the alarm; SES reviews an account at 5% and may pause sending at 10%"
  type        = number
  default     = 0.05
}

variable "alarm_ses_complaint_rate" {
  description = "SES complaint rate (fraction) that raises the alarm; SES reviews an account at 0.1%"
  type        = number
  default     = 0.001
}

variable "insights_full_rebuild_schedule" {
  description = "How often the insights-builder works Insights and the board out again from every table (docs/insights-totals.md: hourly in production, every 3 hours in the free account)."
  type        = string
  default     = "rate(3 hours)"
}

variable "insights_campaigns_refresh_schedule" {
  description = "How often the insights-builder refreshes the campaign reports while a campaign is live (sending, or sent in the last 7 days). Skipped, reading almost nothing, otherwise."
  type        = string
  default     = "rate(15 minutes)"
}

variable "insights_builder_memory_mb" {
  description = "Memory for the insights-builder (CPU scales with it). Raise it if a build nears its 15-minute limit."
  type        = number
  default     = 1536
}

variable "report_pull_enabled" {
  description = "Whether report-pull's schedule runs. Off until the SharePoint settings below are filled in (report_pull.tf); a run before that only logs that it is not configured."
  type        = bool
  default     = false
}

variable "report_pull_schedule" {
  description = "How often report-pull reads new reports from the SharePoint list."
  type        = string
  default     = "rate(3 hours)"
}

variable "report_pull_sharepoint" {
  description = <<-EOT
    Where the Outlook team's flow writes reported emails, from the SharePoint and
    Entra teams. "PLACEHOLDER" until they arrive. Ids, not secrets: the app's
    client secret is an SSM SecureString (report_pull_secret_parameter), never here.
    - tenant_id, client_id: the Entra tenant and the app registration (Graph Sites.Selected on the site)
    - site_id: the Graph site id ("host,site-guid,web-guid"); list_id: the list's id (guid)
    - message_id_field: the column holding the reported email's Message-ID header
    - reported_at_field: the column with when it was reported (Created if the flow writes at once)
    - modified_field: the column report-pull reads changes by (Modified; ask for it to be indexed)
    Column names are the internal names Graph returns under `fields`.
  EOT
  type = object({
    tenant_id         = string
    client_id         = string
    site_id           = string
    list_id           = string
    message_id_field  = string
    reported_at_field = string
    modified_field    = string
  })
  default = {
    tenant_id         = "PLACEHOLDER"
    client_id         = "PLACEHOLDER"
    site_id           = "PLACEHOLDER"
    list_id           = "PLACEHOLDER"
    message_id_field  = "PLACEHOLDER"
    reported_at_field = "Created"
    modified_field    = "Modified"
  }
}

variable "report_pull_secret_parameter" {
  description = "Name of the SSM SecureString holding the app registration's client secret. Created by hand (aws ssm put-parameter --type SecureString), so the secret is never in git or Terraform state."
  type        = string
  default     = "/security-awareness/sharepoint/report-pull-client-secret"
}

variable "ses_max_send_rate" {
  description = "Emails a second SES lets this account send (its 'maximum send rate': 1 in the sandbox, 14 or more once production access is granted). Campaign sending (send_queue.tf) stays at or under it."
  type        = number
  default     = 1
}

variable "send_workers" {
  description = "How many send-worker runs may email at once (2 is the least SQS allows). Each sends at ses_max_send_rate / send_workers."
  type        = number
  default     = 2
  validation {
    condition     = var.send_workers >= 2 && var.send_workers <= 1000
    error_message = "send_workers must be between 2 and 1000."
  }
}

variable "send_chunk_size" {
  description = "People per queued chunk. One worker run emails a chunk; at ses_max_send_rate / send_workers a second it must finish well inside the worker's 300 s (50 at 0.5/s is 100 s)."
  type        = number
  default     = 50
}

variable "table_deletion_protection" {
  description = <<-EOT
    DynamoDB deletion protection on every table: a table can't be deleted (by
    anyone, from the console, the CLI or a Terraform destroy) until this is
    turned off first. Free. Turn it off only to delete an environment on purpose.
  EOT
  type        = bool
  default     = true
}

variable "table_backups" {
  description = <<-EOT
    Point-in-time recovery on every table: restore any table to any second of
    the last 35 days, into a new table. Costs about $0.20 per GB-month of table
    data, so off in the free rehearsal account and on in production.
  EOT
  type        = bool
  default     = false
}

variable "assets_bucket_name" {
  description = "The private S3 bucket for templates, uploads, training content, snapshots and audit copies (S3 names are global, so each account has its own)."
  type        = string
  default     = "security-awareness-poc-satyajit-2026"
}

variable "owner_tag" {
  description = "The Owner tag on every resource: who to ask about it."
  type        = string
  default     = "Satyajit"
}

variable "keep_warm_enabled" {
  description = "Ping the API Lambdas every 5 minutes so a started copy is always there (keep_warm.tf). Free; production uses provisioned concurrency instead."
  type        = bool
  default     = true
}

variable "api_provisioned_concurrency" {
  description = <<-EOT
    Started copies to keep of each API Lambda's live alias, e.g.
    { "reference-api" = 4, "campaigns-api" = 2, "insights-api" = 1 }. Keys are
    reference-api, campaigns-api and insights-api. Billed by the hour
    (provisioned_concurrency.tf); empty in the free account.
  EOT
  type        = map(number)
  default     = {}
  validation {
    condition     = alltrue([for k in keys(var.api_provisioned_concurrency) : contains(["reference-api", "campaigns-api", "insights-api"], k)])
    error_message = "api_provisioned_concurrency keys must be reference-api, campaigns-api or insights-api."
  }
}

variable "adopt_existing" {
  description = <<-EOT
    The free account only: adopt the resources that were made by hand before
    Terraform (imports.tf, the five legacy functions). Off in a new account,
    where Terraform creates them.
  EOT
  type        = bool
  default     = true
}

variable "existing_api_id" {
  description = "With adopt_existing: the id of the hand-made HTTP API to adopt."
  type        = string
  default     = "1ldu4adn0l"
}

variable "github_repository" {
  description = "owner/name of the GitHub repository whose workflows on main may deploy to this account."
  type        = string
  default     = "VOISAwareness/security-awareness-platform"
  validation {
    condition     = length(split("/", var.github_repository)) == 2
    error_message = "github_repository must be owner/name."
  }
}

variable "create_github_oidc_provider" {
  description = "Create GitHub's sign-in to AWS (github_oidc.tf). Off in the free account, where it was made by hand."
  type        = bool
  default     = false
}

variable "create_lambda_deploy_role" {
  description = "Create the role deploy-lambda.yml assumes (github_actions_lambda_deploy.tf). Off in the free account, where it was made by hand."
  type        = bool
  default     = false
}

variable "email_sender_from" {
  description = <<-EOT
    email-sender's default From address (SES_SENDER_EMAIL), used when a new
    account creates the function: a verified team or system identity, never a
    person's. After that Terraform leaves it as set in AWS, as it always has in
    the free account (whose value stays out of git).
  EOT
  type        = string
  default     = "set-in-aws"
}

variable "email_sender_smoke_recipient" {
  description = "email-sender's recipient for a campaign with no audience (SES_RECIPIENT_EMAIL), when a new account creates the function: a team test mailbox. Left as set in AWS afterwards."
  type        = string
  default     = "set-in-aws"
}

variable "existing_route_ids" {
  description = <<-EOT
    With adopt_existing: the ids of the routes made by hand that Terraform
    should adopt (api_original_routes.tf), route key -> route id. A route
    left out stays as it was made by hand. From
    aws apigatewayv2 get-routes --api-id <api> --query 'Items[].[RouteKey,RouteId]'.
  EOT
  type        = map(string)
  default     = {}
}

variable "insights_stale_after_hours" {
  description = "Hours without a saved Insights snapshot before the stale-snapshot alarm fires (insights_builder.tf): about two full rebuilds' worth (free: 7 with a 3-hourly rebuild; production: 3 with an hourly one). At most 24."
  type        = number
  default     = 7
  validation {
    condition     = var.insights_stale_after_hours >= 1 && var.insights_stale_after_hours <= 24
    error_message = "insights_stale_after_hours must be 1 to 24."
  }
}

variable "v3_tables" {
  description = <<-EOT
    Create the 26 V3 tables (<name_prefix>-v3-<table>) alongside today's. Off
    until the V3 rehearsal: no Lambda uses them yet.
  EOT
  type        = bool
  default     = false
}

variable "content_model" {
  description = <<-EOT
    Which tables serve scenarios and landing pages. "" is today's tables (the
    default). "v3" is the V3 tables, through reference-api's V3 mode: it needs
    var.v3_tables, and the frontend built with VITE_CONTENT_MODEL=v3, because the
    rows have a different shape. Flip both together (docs/runbooks/v3-content-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.content_model)
    error_message = "content_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "announcements_model" {
  description = <<-EOT
    Which tables serve announcements. "" is today's tables (the default). "v3"
    is the V3 tables (announcement-templates, announcement-rollout,
    announcement-outcome) for the whole group at once: reference-api,
    campaign-scheduler, announcement-sender, announcement-feedback, tracking and
    points-engine. Each answers in today's shape, so no screen changes
    (decision M24). Needs var.v3_tables (docs/runbooks/v3-announcements-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.announcements_model)
    error_message = "announcements_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "people_model" {
  description = <<-EOT
    Which table serves people (the directory, the login picker, a person's
    department and country). "" is today's users table (the default). "v3" is
    the V3 master-user-database for every Lambda that reads people at once:
    reference-api, campaigns-api, tracking, tracking-worker and the Insights
    Lambdas. Each answers in today's shape, so no screen changes (decision
    M28). Needs var.v3_tables (docs/runbooks/v3-people-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.people_model)
    error_message = "people_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "progress_model" {
  description = <<-EOT
    Which tables serve training assignments, the points ledger and the
    gamification rules. "" is today's tables (the default). "v3" is the V3
    tables for every Lambda that uses them at once: reference-api,
    campaigns-api, tracking, tracking-worker, points-engine and the Insights
    Lambdas. Each answers in today's shape, so no screen changes (decisions
    M31, M32). Needs var.v3_tables (docs/runbooks/v3-progress-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.progress_model)
    error_message = "progress_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "campaigns_model" {
  description = <<-EOT
    Which tables serve phishing campaigns, their results and their events.
    "" is today's tables (the default). "v3" is the V3 campaigns (HTML in S3),
    campaign-outcome and events tables for every Lambda that uses them at
    once: campaigns-api, approval, campaign-reader, campaign-scheduler,
    email-sender, send-worker, tracking, tracking-worker, report-event,
    report-pull, points-engine, reference-api and the Insights Lambdas. Each
    answers in today's shape, so no screen changes (decisions M33-M36).
    Needs var.v3_tables and var.campaigns_v3_streams
    (docs/runbooks/v3-campaigns-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.campaigns_model)
    error_message = "campaigns_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "settings_model" {
  description = <<-EOT
    Which tables keep the Insights targets, the bell's read state and
    report-pull's place. "" is today's settings and notification-reads (the
    default). "v3" is the V3 tables of the same names, for reference-api and
    report-pull at once; the rows are the same (decisions M30, M37). The ID
    counters are not part of this: each moves with its content switch (M9).
    Needs var.v3_tables (docs/runbooks/v3-settings-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.settings_model)
    error_message = "settings_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "campaigns_v3_streams" {
  description = <<-EOT
    Adds the V3 stream triggers: V3 events -> points-engine and V3
    campaign-outcome -> insights-summarise, beside today's (which stay, to
    drain). Turned on in its own apply after the final copy and before
    campaigns_model, so no V3 row written after the switch is missed and no
    copied row is scored (decision M36). Needs var.v3_tables.
  EOT
  type        = bool
  default     = false
}

variable "lists_model" {
  description = <<-EOT
    Which tables serve user lists, their members and the sender addresses.
    "" is today's tables (the default). "v3" is the V3 tables
    (userlists-data, userlists-recipient-wise, sender-identities) for every
    Lambda that uses them at once: reference-api, recipient-ingest, approval,
    email-sender and announcement-sender. Each answers in today's shape, so no
    screen changes (decision M29). Needs var.v3_tables
    (docs/runbooks/v3-lists-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.lists_model)
    error_message = "lists_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "training_model" {
  description = <<-EOT
    Which tables serve training content (paths, videos, quizzes, certificates,
    packages). "" is today's tables (the default). "v3" is the V3 tables for
    every Lambda that reads them at once: reference-api, package-extract and
    the Insights Lambdas. Each answers in today's shape, so no screen changes
    (decisions M26, M27). Needs var.v3_tables (docs/runbooks/v3-training-switch.md).
  EOT
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "v3"], var.training_model)
    error_message = "training_model must be \"\" (today's tables) or \"v3\"."
  }
}

variable "allow_request_identity" {
  description = <<-EOT
    V3 mode: take who is calling from the request (the picked profile) instead of
    the sign-in token. For the sandbox only, until Entra ID sign-in is in; never
    in the Vodafone account.
  EOT
  type        = bool
  default     = false
}
