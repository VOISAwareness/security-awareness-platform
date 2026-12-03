# Vodafone's production account.
#
# CHANGE-ME marks a value to fill in before the first plan (from the teams
# named in the migration plan). Everything else is the intended production
# setting; each differs from free.tfvars only where production needs it.
# Use:  terraform init -backend-config=environments/prod.backend.hcl
#       terraform plan -var-file=environments/prod.tfvars
# Never put personal addresses or secrets here (git); see README.md.

environment        = "prod"
name_prefix        = "vshield-prod"        # CHANGE-ME if Vodafone's naming standard differs
aws_region         = "ap-south-1"          # CHANGE-ME if production lives in another region
assets_bucket_name = "vshield-prod-assets" # CHANGE-ME: S3 names are global; add an account suffix if taken
owner_tag          = "CHANGE-ME-team-name"

# Who may call the API from a browser: the production site only
cors_allowed_origins   = ["https://CHANGE-ME.example.com"]
upload_allowed_origins = ["https://CHANGE-ME.example.com"]

# Email: SES production access. ses_max_send_rate is the account's approved
# "maximum send rate" (SES console, Account dashboard); 100k emails take
# about 2 h at 14/s, 30 min at 50/s.
ses_max_send_rate            = 14 # CHANGE-ME to the approved rate
send_workers                 = 2  # raise only if one worker can't keep its share (rate / workers)
send_chunk_size              = 50
announcement_sending_enabled = true
announcement_max_per_second  = 10 # CHANGE-ME: within ses_max_send_rate, leaving room for campaigns
announcement_allowed_domains = "" # no domain restriction in production
announcement_sender_email    = "" # CHANGE-ME: a verified sender identity (no personal address)
announcement_test_recipient  = ""

# Speed: started copies of the API instead of pings (about $22 a month per
# 1 GB copy; provisioned_concurrency.tf). Needs the account's Lambda
# concurrency raised to 1,000 or more before go-live.
keep_warm_enabled = false
api_provisioned_concurrency = {
  "reference-api" = 4
  "campaigns-api" = 2
  "insights-api"  = 1
}
insights_builder_memory_mb = 3008

# Insights rebuilds: hourly at full scale (docs/insights-totals.md)
insights_full_rebuild_schedule      = "rate(1 hour)"
insights_campaigns_refresh_schedule = "rate(15 minutes)"
insights_stale_after_hours          = 3 # the stale-snapshot alarm: two missed hourly rebuilds

# Alarms: thresholds for 1,000 concurrent Lambdas and real traffic
alarm_email                  = "" # CHANGE-ME: a team mailbox (it must confirm the subscription)
alarm_api_5xx_per_5min       = 25
alarm_api_p95_latency_ms     = 1000
alarm_lambda_errors_per_5min = 25
alarm_lambda_concurrency     = 800

# Data: point-in-time backups on (about $0.20 per GB-month)
table_deletion_protection = true
table_backups             = true

# Reported emails from SharePoint: fill in report_pull_sharepoint from the
# SharePoint team, create the secret parameter (docs/runbooks/sharepoint-report-pull.md),
# then turn this on.
report_pull_enabled  = false
report_pull_schedule = "rate(3 hours)"
# report_pull_sharepoint = {
#   tenant_id         = "CHANGE-ME"
#   client_id         = "CHANGE-ME"
#   site_id           = "CHANGE-ME"
#   list_id           = "CHANGE-ME"
#   message_id_field  = "CHANGE-ME"
#   reported_at_field = "Created"
#   modified_field    = "Modified"
# }

# A new account: Terraform creates everything, nothing is adopted.
adopt_existing              = false
create_github_oidc_provider = true # unless Vodafone's account already has GitHub's sign-in
create_lambda_deploy_role   = true
github_repository           = "CHANGE-ME-org/security-awareness-platform" # the repository in Vodafone's GitHub
# email-sender's starting addresses: a verified team sender and a team test mailbox
email_sender_from            = "CHANGE-ME@example.com"
email_sender_smoke_recipient = "CHANGE-ME@example.com"
