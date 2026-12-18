# One environment variable per table, for the Lambdas that used to build every
# table name from TABLE_PREFIX (docs/database-v3-migration.md, G2). With them a
# single table can be moved or renamed by changing one variable, and the
# Vodafone account's tables can be named however its standard requires.
#
# The code reads <NAME>_TABLE for the table "<name>" (LANDING_PAGES_TABLE for
# "landing-pages") and falls back to <TABLE_PREFIX>-<name>, so adding these
# changes nothing: each variable holds the name the fallback already gives.
# backend/tests/test_table_env.py checks that every table a function's code
# names has its variable here.

locals {
  # Short name (as the code names it) -> the table.
  table_names = {
    "announcements"         = aws_dynamodb_table.announcements.name
    "campaigns"             = aws_dynamodb_table.campaigns.name
    "campaigns-catalog"     = aws_dynamodb_table.campaigns_catalog.name
    "events"                = aws_dynamodb_table.events.name
    "gamification-rules"    = aws_dynamodb_table.gamification_rules.name
    "landing-pages"         = aws_dynamodb_table.landing_pages.name
    "notification-reads"    = aws_dynamodb_table.notification_reads.name
    "points-ledger"         = aws_dynamodb_table.points_ledger.name
    "recipients"            = aws_dynamodb_table.recipients.name
    "scenario-drafts"       = aws_dynamodb_table.scenario_drafts.name
    "scenarios"             = aws_dynamodb_table.scenarios.name
    "sender-identities"     = aws_dynamodb_table.sender_identities.name
    "settings"              = aws_dynamodb_table.settings.name
    "training-assignments"  = aws_dynamodb_table.training_assignments.name
    "training-certificates" = aws_dynamodb_table.training_certificates.name
    "training-packages"     = aws_dynamodb_table.training_packages.name
    "training-paths"        = aws_dynamodb_table.training_paths.name
    "training-quizzes"      = aws_dynamodb_table.training_quizzes.name
    "training-videos"       = aws_dynamodb_table.training_videos.name
    "user-list-members"     = aws_dynamodb_table.user_list_members.name
    "user-lists"            = aws_dynamodb_table.user_lists.name
    "users"                 = aws_dynamodb_table.users.name
  }

  # Which tables each function's code names.
  tables_used = {
    "campaigns-api"    = ["campaigns", "recipients", "users", "training-assignments", "gamification-rules"]
    "insights"         = ["campaigns", "recipients", "users", "training-assignments", "training-paths", "points-ledger", "gamification-rules"]
    "package-extract"  = ["training-packages"]
    "points-engine"    = ["points-ledger", "gamification-rules", "announcements", "campaigns", "recipients"]
    "recipient-ingest" = ["user-lists", "user-list-members"]
    "reference-api" = [
      "announcements", "campaigns", "campaigns-catalog", "events", "gamification-rules",
      "landing-pages", "notification-reads", "points-ledger", "recipients", "scenario-drafts",
      "scenarios", "sender-identities", "settings", "training-assignments", "training-certificates",
      "training-packages", "training-paths", "training-quizzes", "training-videos",
      "user-list-members", "user-lists", "users",
    ]
    "report-pull" = ["recipients", "events", "settings"]
  }

  # function -> { CAMPAIGNS_TABLE = "<prefix>-campaigns", ... }
  table_env = {
    for fn, tables in local.tables_used : fn => {
      for t in tables : "${upper(replace(t, "-", "_"))}_TABLE" => local.table_names[t]
    }
  }
}
