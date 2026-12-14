# The free rehearsal account (798299234472, ap-south-1).
#
# Every value here equals the variable's default in variables.tf, except
# v3_tables (below), so a plan with or without this file is the same apart
# from that. It is written out to set side by side with prod.tfvars: the same
# keys, the values each account needs.
# Use:  terraform plan -var-file=environments/free.tfvars
# Never put personal addresses or secrets here (git); see README.md.

environment        = "poc"
name_prefix        = "security-awareness-poc"
aws_region         = "ap-south-1"
assets_bucket_name = "security-awareness-poc-satyajit-2026"
owner_tag          = "Satyajit"

# Who may call the API from a browser
cors_allowed_origins   = ["http://localhost:5173", "http://localhost:5174"]
upload_allowed_origins = ["https://*.app.github.dev"]

# Email: the SES sandbox, 1 email a second to verified addresses only
ses_max_send_rate            = 1
send_workers                 = 2
send_chunk_size              = 50
announcement_sending_enabled = false
announcement_max_per_second  = 1

# Speed: keep-warm pings, no provisioned concurrency (10 concurrent Lambdas here)
keep_warm_enabled           = true
api_provisioned_concurrency = {}
insights_builder_memory_mb  = 1536

# Insights rebuilds
insights_full_rebuild_schedule      = "rate(3 hours)"
insights_campaigns_refresh_schedule = "rate(15 minutes)"
insights_stale_after_hours          = 7 # the stale-snapshot alarm: two missed 3-hourly rebuilds

# Alarms (10 free; thresholds for 10 concurrent Lambdas)
alarm_email                  = ""
alarm_api_5xx_per_5min       = 5
alarm_api_p95_latency_ms     = 1000
alarm_lambda_errors_per_5min = 5
alarm_lambda_concurrency     = 8

# Data
table_deletion_protection = true
table_backups             = false

# The V3 rehearsal (docs/runbooks/v3-rehearsal.md): create the 26 empty V3
# tables beside today's. On-demand, so an empty table costs nothing. They have
# deletion protection, and the Terraform role can't delete tables, so turning
# this back off does not remove them.
v3_tables = true

# Scenarios and landing pages from the V3 tables. Stays "" (today's tables) until
# the flip in docs/runbooks/v3-content-switch.md, which also needs the frontend
# built with VITE_CONTENT_MODEL=v3. Then: content_model = "v3" and
# allow_request_identity = true (the sandbox has no sign-in yet).
content_model          = "v3"
allow_request_identity = true

# Announcements from the V3 tables (decision M24): the whole group of six
# Lambdas at once, in today's shape, so no screen changes. Stays "" until the
# flip in docs/runbooks/v3-announcements-switch.md.
announcements_model = "v3"

# Training content from the V3 tables (decisions M26, M27): reference-api,
# package-extract and the Insights Lambdas at once, in today's shape. Stays ""
# until the flip in docs/runbooks/v3-training-switch.md.
training_model = "v3"

# People from the V3 table (decision M28): every Lambda that reads people at
# once, in today's shape. Stays "" until the flip in
# docs/runbooks/v3-people-switch.md.
people_model = "v3"

# Lists, their members and sender addresses from the V3 tables (decision M29):
# reference-api, recipient-ingest, approval, email-sender and
# announcement-sender at once, in today's shape. Stays "" until the flip in
# docs/runbooks/v3-lists-switch.md.
lists_model = "v3"

# Training assignments, the points ledger and the gamification rules from the
# V3 tables (decisions M31, M32): every Lambda that uses them at once, in
# today's shape. Stays "" until the flip in docs/runbooks/v3-progress-switch.md.
progress_model = "v3"

# Campaigns, their results and events from the V3 tables (decisions M33-M36):
# every Lambda that uses them at once, in today's shape. The V3 stream
# triggers go on first, in their own apply after the final copy. Both stay as
# they are until docs/runbooks/v3-campaigns-switch.md.
campaigns_v3_streams = true
campaigns_model      = "v3"

# The Insights targets, the bell's read state and report-pull's place from the
# V3 tables (decision M37): reference-api and report-pull at once. Stays ""
# until the flip in docs/runbooks/v3-settings-switch.md.
settings_model = "v3"

# Reported emails from SharePoint: off until the SharePoint team's settings arrive
report_pull_enabled  = false
report_pull_schedule = "rate(3 hours)"

# What already exists here because it was made by hand before Terraform:
# Terraform adopts it rather than creating it.
adopt_existing              = true
existing_api_id             = "1ldu4adn0l"
create_github_oidc_provider = false
create_lambda_deploy_role   = false
github_repository           = "VOISAwareness/security-awareness-platform"
# email-sender's addresses stay as set in AWS (never in git)
email_sender_from            = "set-in-aws"
email_sender_smoke_recipient = "set-in-aws"
