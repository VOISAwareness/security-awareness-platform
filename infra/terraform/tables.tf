# Reference-data tables backing the frontend's dummy data.
# Field names are preserved EXACTLY as the frontend JSON uses them (so the
# existing UI keeps working); only key attributes are declared here.
# All PAY_PER_REQUEST (free-tier friendly), same prefix as the POC tables.

# users  (MasterUserData.json) — PK UserID; GSI on email for lookups/joins.
#
# directory-index lists everyone A to Z by name, so the people directory, the
# recipient pickers and the login picker read one page at a time (GET
# /users?limit=) instead of the whole table: every row carries
# directory = "ALL", nameKey = lower-case name + "#" + UserID and searchText
# (lower-case name, email, department) for search. Rows without them are left
# out of the index, so after this index is added, run
# backend/seed-data/backfill_user_directory.py --write once; anything that adds
# users later (a seed, the Entra/HR sync) sets the same three attributes.
resource "aws_dynamodb_table" "users" {
  name         = "${var.name_prefix}-users"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "UserID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "UserID"
    type = "S"
  }
  attribute {
    name = "UserEMailID"
    type = "S"
  }
  attribute {
    name = "directory"
    type = "S"
  }
  attribute {
    name = "nameKey"
    type = "S"
  }

  global_secondary_index {
    name            = "email-index"
    hash_key        = "UserEMailID"
    projection_type = "ALL"
  }

  # Only what the directory shows, so a page of 50 people is a few KB.
  global_secondary_index {
    name               = "directory-index"
    hash_key           = "directory"
    range_key          = "nameKey"
    projection_type    = "INCLUDE"
    non_key_attributes = ["UserName", "UserEMailID", "Department", "Country", "role", "active", "HookRate%", "ReportRate%", "searchText"]
  }
}

# sender-identities (EmailIDsAndDomains.json) — PK id; GSI on email
# (scenarios/campaigns reference the sender by the email string).
resource "aws_dynamodb_table" "sender_identities" {
  name         = "${var.name_prefix}-sender-identities"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "id"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "id"
    type = "S"
  }
  attribute {
    name = "email"
    type = "S"
  }

  global_secondary_index {
    name            = "email-index"
    hash_key        = "email"
    projection_type = "ALL"
  }
}

# scenarios (ScenariosData.json) — PK scenarioId.
resource "aws_dynamodb_table" "scenarios" {
  name         = "${var.name_prefix}-scenarios"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "scenarioId"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "scenarioId"
    type = "S"
  }
}

# landing-pages (LandingPageCatalogues.json) — PK LandingPageID.
resource "aws_dynamodb_table" "landing_pages" {
  name         = "${var.name_prefix}-landing-pages"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LandingPageID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "LandingPageID"
    type = "S"
  }
}

# user-lists (UserDLsData.json metadata) — PK userListId (synthesized on seed
# from id/dlId; a listType attribute distinguishes SAVED vs SYNCED).
resource "aws_dynamodb_table" "user_lists" {
  name         = "${var.name_prefix}-user-lists"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userListId"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "userListId"
    type = "S"
  }
}

# user-list-members (UserDLsData.json users[]/members[]) — PK userListId, SK email.
resource "aws_dynamodb_table" "user_list_members" {
  name         = "${var.name_prefix}-user-list-members"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "userListId"
  range_key    = "email"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "userListId"
    type = "S"
  }
  attribute {
    name = "email"
    type = "S"
  }
}

# gamification-rules (GamificationData.json) — PK EventOperation.
resource "aws_dynamodb_table" "gamification_rules" {
  name         = "${var.name_prefix}-gamification-rules"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "EventOperation"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "EventOperation"
    type = "S"
  }
}

# --- Training catalogue (TrainingPath/Videos/Quiz/Certificate.json) ---
# Field names preserved exactly (incl. "Thumbnail(CoverImage)"), list-all +
# PK lookups only, so no GSIs.

resource "aws_dynamodb_table" "training_paths" {
  name         = "${var.name_prefix}-training-paths"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "TrainingPathID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "TrainingPathID"
    type = "S"
  }
}

resource "aws_dynamodb_table" "training_videos" {
  name         = "${var.name_prefix}-training-videos"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "TrainingVideoID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "TrainingVideoID"
    type = "S"
  }
}

resource "aws_dynamodb_table" "training_quizzes" {
  name         = "${var.name_prefix}-training-quizzes"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "TrainingQuizID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "TrainingQuizID"
    type = "S"
  }
}

resource "aws_dynamodb_table" "training_certificates" {
  name         = "${var.name_prefix}-training-certificates"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "TrainingCertificateID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "TrainingCertificateID"
    type = "S"
  }
}

# training-packages — the Training screen's SCORM / HTML5 packages, one row
# each, PK PackageID (SP-00N). The zip itself is in the assets bucket under
# uploads/training-packages/ (reference-api presigns the upload and the
# download); the row keeps its name, size and S3 key.
#
# PROVISIONED 1 + 1 like settings: inside DynamoDB's always-free 25 + 25
# (this brings the project to 17 + 17). Packages are read when the Training
# screen opens and written when someone uploads one; a burst beyond a unit is
# answered 503 and retried.
resource "aws_dynamodb_table" "training_packages" {
  name           = "${var.name_prefix}-training-packages"
  billing_mode   = "PROVISIONED"
  read_capacity  = 1
  write_capacity = 1
  hash_key       = "PackageID"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "PackageID"
    type = "S"
  }
}

# --- Campaigns catalogue (CampaignsData.json) — dummy history for the hub. ---
# Separate from the live "campaigns" table that backs the wizard/approval spine.
resource "aws_dynamodb_table" "campaigns_catalog" {
  name         = "${var.name_prefix}-campaigns-catalog"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "campaignId"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "campaignId"
    type = "S"
  }
  attribute {
    name = "campaignStatus"
    type = "S"
  }

  global_secondary_index {
    name            = "status-index"
    hash_key        = "campaignStatus"
    range_key       = "campaignId"
    projection_type = "ALL"
  }
}

# scenario-drafts — each person's unpublished scenarios (the scenario editor's
# autosave), so a draft follows them to any browser. PK owner (their email),
# SK draftId; reference-api serves it.
#
# PROVISIONED, unlike the tables above: DynamoDB's always-free allowance is 25
# provisioned read and 25 write units, and none of this project's tables use
# any of it, so 5 + 5 costs nothing where on-demand would bill every autosave. The Lambda
# stores the form compressed, which keeps a save to a few write units, and
# answers 503 (the browser keeps its copy and retries) if this is ever
# outgrown. No autoscaling, no point-in-time recovery: both cost money.
resource "aws_dynamodb_table" "scenario_drafts" {
  name           = "${var.name_prefix}-scenario-drafts"
  billing_mode   = "PROVISIONED"
  read_capacity  = 5
  write_capacity = 5
  hash_key       = "owner"
  range_key      = "draftId"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "owner"
    type = "S"
  }
  attribute {
    name = "draftId"
    type = "S"
  }
}

# points-ledger — every person's points: one row per action per campaign
# ("E#<campaignId>#<rule>", written once, so an action counts once) and a
# running total ("TOTAL"). PK owner (their email), SK entryId. The
# points-engine Lambda writes it from the events stream; reference-api reads it
# (GET /standing). Levels are worked out from the total on read, never stored.
#
# PROVISIONED 5 + 5 for the same reason as scenario-drafts: inside DynamoDB's
# always-free 25 + 25 (with the leaderboard index below, 15 + 15 in all). A score is one
# small transaction (about 4 write units), so a burst beyond 5/s is throttled
# and the stream retries it a moment later; nothing is lost or counted twice.
resource "aws_dynamodb_table" "points_ledger" {
  name           = "${var.name_prefix}-points-ledger"
  billing_mode   = "PROVISIONED"
  read_capacity  = 5
  write_capacity = 5
  hash_key       = "owner"
  range_key      = "entryId"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "owner"
    type = "S"
  }
  attribute {
    name = "entryId"
    type = "S"
  }
  attribute {
    name = "board"
    type = "S"
  }
  attribute {
    name = "points"
    type = "N"
  }

  # The global leaderboard: only TOTAL rows carry `board`, so this lists every
  # person's total, already sorted by points (reference-api GET /leaderboard).
  # Its own 5 + 5 units bring this project to 15 + 15 of the free 25 + 25.
  global_secondary_index {
    name               = "board-points-index"
    hash_key           = "board"
    range_key          = "points"
    projection_type    = "INCLUDE"
    non_key_attributes = ["updatedAt"]
    read_capacity      = 5
    write_capacity     = 5
  }
}

# settings — the admin's settings, one row each, PK settingId. The first is
# "insights-targets": where each measure on Insights should be, which
# reference-api serves (GET/PUT /insights-targets) with a version for
# optimistic locking.
#
# PROVISIONED 1 + 1 for the same reason as scenario-drafts: inside DynamoDB's
# always-free 25 + 25 (this brings the project to 16 + 16). A read is one
# small item when Insights opens, and a write is an admin saving the targets,
# so one unit each is ample; a burst beyond it is answered 503 and retried.
resource "aws_dynamodb_table" "settings" {
  name           = "${var.name_prefix}-settings"
  billing_mode   = "PROVISIONED"
  read_capacity  = 1
  write_capacity = 1
  hash_key       = "settingId"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "settingId"
    type = "S"
  }
}

# notification-reads — what each person has read in the notification bell:
# one row per person (PK owner, their email) with the ids marked read
# (readIds, a string set) and readAllAt ("Mark all read": everything up to
# then). reference-api reads it on GET /notifications and writes it on
# POST /notifications/read; the notifications themselves are worked out from
# the other tables on read, never stored.
#
# PROVISIONED 2 + 1 like settings: inside DynamoDB's always-free 25 + 25 (this
# brings the project to 19 + 18). The bell reads one small row about once a
# minute per open app (2 units serve about four reads a second); a write is
# someone opening a notification or marking all read. A burst beyond it is
# answered 503 and the bell keeps what it showed.
resource "aws_dynamodb_table" "notification_reads" {
  name           = "${var.name_prefix}-notification-reads"
  billing_mode   = "PROVISIONED"
  read_capacity  = 2
  write_capacity = 1
  hash_key       = "owner"

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  attribute {
    name = "owner"
    type = "S"
  }
}
