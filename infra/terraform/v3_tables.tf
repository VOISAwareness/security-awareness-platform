# V3 tables (docs/database-v3.md §4 and docs/database-v3-migration.md).
#
# Created alongside today's tables, never in place of them: every name has a
# "v3-" segment, <name_prefix>-v3-<table>, so the Lambdas and the migration
# scripts reach them with TABLE_PREFIX=<name_prefix>-v3 (the G2 rule in
# table_env.tf). The same prefix keeps them inside the Terraform role's
# table permissions and its NeverDeleteData deny.
#
# Off by default (var.v3_tables): with it off, the plan is unchanged. Turn it
# on for the sandbox rehearsal; the plan must then show 26 to add and
# 0 to destroy. No Lambda reads or writes these tables yet: each Lambda gets
# their names and IAM permissions in the PR that moves it onto V3.
#
# All on-demand: no traffic until the copy runs, and nothing to tune for the
# load after the switch. Point-in-time recovery and deletion protection follow
# the same variables as today's tables.

locals {
  # Index shapes used by more than one table (docs/database-v3.md §2.2).
  v3_status_modified = { name = "status-modifiedAt-index", hash = "status", range = "modifiedAt" }
  v3_status_start    = { name = "status-startAt-index", hash = "status", range = "startAt" }
  # Sparse: only drafts carry draftOwner, so this holds drafts and nothing else.
  v3_drafts   = { name = "draftOwner-modifiedAt-index", hash = "draftOwner", range = "modifiedAt" }
  v3_tracking = { name = "trackingToken-index", hash = "trackingToken", range = null }
  v3_sent     = { name = "recipientEmail-sentAt-index", hash = "recipientEmail", range = "sentAt" }
  v3_ses      = { name = "sesMessageId-index", hash = "sesMessageId", range = null }
  v3_source   = { name = "source-index", hash = "sourceId", range = "userEmail" }

  # table => keys, indexes, and the extras. Every key attribute is a string
  # except the leaderboard's points.
  v3_table_specs = {
    # --- scenarios, landing pages, templates: drafts and published in one table
    "scenarios"              = { hash = "scenarioId", gsis = [local.v3_status_modified, local.v3_drafts] }
    "landing-page-catalogue" = { hash = "landingPageId", gsis = [local.v3_status_modified, local.v3_drafts] }
    "announcement-templates" = { hash = "templateId", gsis = [local.v3_status_modified, local.v3_drafts] }

    # --- training content
    "training-paths"        = { hash = "trainingPathId", gsis = [local.v3_status_modified] }
    "training-videos"       = { hash = "trainingVideoId", gsis = [local.v3_status_modified] }
    "training-packages"     = { hash = "packageId", gsis = [local.v3_status_modified] }
    "training-quizzes"      = { hash = "trainingQuizId", gsis = [local.v3_status_modified] }
    "training-certificates" = { hash = "trainingCertificateId", gsis = [local.v3_status_modified] }
    "training-assignments" = {
      hash  = "userEmail"
      range = "assignmentId"
      gsis = [
        local.v3_source,
        { name = "path-assignedAt-index", hash = "trainingPathId", range = "assignedAt" },
      ]
    }

    # --- campaigns and announcement roll-outs, and one outcome row per person
    "campaigns" = {
      hash = "campaignId"
      gsis = [
        local.v3_status_start, local.v3_drafts,
        # today's status-index (status, createdAt): a draft often has no
        # startAt yet, so the hub and approval queue read this one (M33)
        { name = "status-createdAt-index", hash = "status", range = "createdAt" },
      ]
    }
    "announcement-rollout" = { hash = "rolloutId", gsis = [local.v3_status_start, local.v3_drafts], ttl = true }
    "campaign-outcome" = {
      hash   = "campaignId"
      range  = "recipientEmail"
      gsis   = [local.v3_tracking, local.v3_sent, local.v3_ses]
      ttl    = true
      stream = true
    }
    "announcement-outcome" = {
      hash   = "rolloutId"
      range  = "recipientEmail"
      gsis   = [local.v3_tracking, local.v3_sent, local.v3_ses]
      ttl    = true
      stream = true
    }
    "events" = { hash = "campaignId", range = "eventId", ttl = true, stream = true }

    # --- people and audiences
    "master-user-database" = {
      hash = "userEmail"
      gsis = [
        { name = "department-index", hash = "department", range = "userEmail" },
        # The people directory, A to Z (decision M28): directory = "ALL" on
        # every row, nameKey = lower-case name + "#" + email. Only what the
        # directory shows, as today's users directory-index.
        {
          name    = "directory-index"
          hash    = "directory"
          range   = "nameKey"
          include = ["userName", "department", "country", "role", "active", "hookRate", "reportRate", "searchText", "legacyUserId"]
        },
      ]
    }
    "userlists-data" = { hash = "userListId" }
    "userlists-recipient-wise" = {
      hash  = "userListId"
      range = "email"
      gsis  = [{ name = "email-index", hash = "email", range = "userListId" }]
    }
    "sender-identities" = {
      hash = "senderIdentityId"
      gsis = [{ name = "email-index", hash = "email", range = null }]
    }

    # --- gamification
    "gamification-rules" = { hash = "scopeId" }
    "points-ledger" = {
      hash  = "userEmail"
      range = "entryId"
      gsis = [
        local.v3_source,
        # The leaderboard: only TOTAL rows carry `board`, already sorted by points.
        { name = "board-points-index", hash = "board", range = "points", include = ["updatedAt"] },
      ]
    }

    # --- kept as they are today (same keys), so the V3 set is complete
    "settings"           = { hash = "settingId" }
    "notification-reads" = { hash = "owner" }
    "insights-summaries" = { hash = "k" }
    "stats-daily"        = { hash = "scope", range = "day" }
    "people-snapshots"   = { hash = "snapshotDay", range = "owner" }
    # the editors' autosave, as today's: same keys, same small fixed capacity
    # (tables.tf, scenario_drafts), copied unchanged (M39)
    "scenario-drafts" = { hash = "owner", range = "draftId", capacity = 5 }

    # --- new: who did what, written in the same transaction as the change
    "audit-log" = { hash = "day", range = "entryId", ttl = true }
  }

  v3_number_attributes = ["points"]

  # The same specs with every optional field filled in, so all entries have
  # one shape, plus each table's key attributes (its own keys and every
  # index key).
  v3_tables = {
    for name, t in local.v3_table_specs : name => {
      hash   = t.hash
      range  = try(t.range, null)
      stream = try(t.stream, false)
      ttl    = try(t.ttl, false)
      # read and write units for a PROVISIONED table; null = on demand
      capacity = try(t.capacity, null)
      gsis = [for g in try(t.gsis, []) : {
        name    = g.name
        hash    = g.hash
        range   = g.range
        include = try(tolist(g.include), null)
      }]
      attributes = distinct(compact(concat(
        [t.hash, try(t.range, "")],
        flatten([for g in try(t.gsis, []) : [g.hash, g.range == null ? "" : g.range]]),
      )))
    }
  }
}

resource "aws_dynamodb_table" "v3" {
  for_each = { for name, t in local.v3_tables : name => t if var.v3_tables }

  name           = "${var.name_prefix}-v3-${each.key}"
  billing_mode   = each.value.capacity == null ? "PAY_PER_REQUEST" : "PROVISIONED"
  read_capacity  = each.value.capacity
  write_capacity = each.value.capacity
  hash_key       = each.value.hash
  range_key      = each.value.range

  stream_enabled   = each.value.stream
  stream_view_type = each.value.stream ? "NEW_IMAGE" : null

  deletion_protection_enabled = var.table_deletion_protection

  point_in_time_recovery {
    enabled = var.table_backups
  }

  dynamic "attribute" {
    for_each = each.value.attributes
    content {
      name = attribute.value
      type = contains(local.v3_number_attributes, attribute.value) ? "N" : "S"
    }
  }

  dynamic "global_secondary_index" {
    for_each = each.value.gsis
    content {
      name               = global_secondary_index.value.name
      hash_key           = global_secondary_index.value.hash
      range_key          = global_secondary_index.value.range
      projection_type    = global_secondary_index.value.include == null ? "ALL" : "INCLUDE"
      non_key_attributes = global_secondary_index.value.include
    }
  }

  # The outcome period is still to be set by compliance; rows without
  # expiresAt never expire.
  dynamic "ttl" {
    for_each = each.value.ttl ? [1] : []
    content {
      attribute_name = "expiresAt"
      enabled        = true
    }
  }
}

locals {
  # Each V3 table's ARN (empty while var.v3_tables is off): what a Lambda's
  # policy grants once it can run on V3 (e.g. ANNOUNCEMENTS_MODEL=v3).
  v3_table_arns = { for name, t in aws_dynamodb_table.v3 : name => t.arn }

  v3_table_prefix = var.v3_tables ? "${var.name_prefix}-v3" : ""

  # The announcement Lambdas' V3 switch (var.announcements_model): nothing is
  # added while it is "", so each Lambda's settings are exactly as before.
  announcements_v3_env = var.announcements_model == "v3" ? {
    ANNOUNCEMENTS_MODEL = "v3"
    V3_TABLE_PREFIX     = local.v3_table_prefix
  } : {}

  # The assignments, ledger and rules Lambdas' V3 switch (var.progress_model).
  progress_v3_env = var.progress_model == "v3" ? {
    PROGRESS_MODEL  = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
  } : {}

  # tracking's part of the content switch (var.content_model, M38): the
  # catalogue landing page a campaign names. reference-api sets its own.
  content_v3_env = var.content_model == "v3" ? {
    CONTENT_MODEL   = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
    CONTENT_BUCKET  = aws_s3_bucket.assets.id
  } : {}

  # The campaign Lambdas' V3 switch (var.campaigns_model), the same way, plus
  # the bucket that holds a V3 campaign's HTML (M33).
  campaigns_v3_env = var.campaigns_model == "v3" ? {
    CAMPAIGNS_MODEL = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
    CONTENT_BUCKET  = aws_s3_bucket.assets.id
  } : {}

  # The Insights targets, the bell's read state and report-pull's place
  # (var.settings_model), the same way.
  settings_v3_env = var.settings_model == "v3" ? {
    SETTINGS_MODEL  = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
  } : {}

  # The list Lambdas' V3 switch (var.lists_model), the same way.
  lists_v3_env = var.lists_model == "v3" ? {
    LISTS_MODEL     = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
  } : {}

  # The people readers' V3 switch (var.people_model), the same way.
  people_v3_env = var.people_model == "v3" ? {
    PEOPLE_MODEL    = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
  } : {}

  # The training Lambdas' V3 switch (var.training_model), the same way.
  training_v3_env = var.training_model == "v3" ? {
    TRAINING_MODEL  = "v3"
    V3_TABLE_PREFIX = local.v3_table_prefix
  } : {}
}

output "v3_table_prefix" {
  description = "TABLE_PREFIX for the V3 tables (empty while var.v3_tables is off)."
  value       = local.v3_table_prefix
}
