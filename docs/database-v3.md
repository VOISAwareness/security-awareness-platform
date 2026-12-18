# Database V3: V2, simplified and hardened

**What this document is for.** It records the changes agreed after the review
of `docs/database-v2.md`. It adds a few safeguards found while planning the
build, and sets out the order in which the new model is implemented.

**How to read it.** V3 is V2 plus the changes below. Anything this document
doesn't mention (column lists, value formats, the data flows in V2 §2) stays
exactly as V2 describes it. Where the two disagree, **V3 wins.**

| | |
|---|---|
| Status | **Design, proposed 5 Dec 2026. Not built.** |
| Builds on | `docs/database-v2.md` (Abhay, agreed 3–4 Dec 2026) |
| Review input | Vineet's three points: ID limit, drafts tables, S3 media tag |
| Store count | **19 DynamoDB tables** (V2: 24) and **13 S3 folders** (unchanged) |
| Out of scope | The same as V2: `settings`, `notification-reads`, access control, the audit trail and reporting data |

---

## 0. Summary of changes

| # | V2 said | V3 says | Why |
|---|---|---|---|
| 1 | IDs are exactly 5 digits (`SC-00000`), and a draft takes its ID on **Create new** | IDs are **at least** 5 digits, with no ceiling. A record takes its ID on its **first save** | No hard limit at 99,999. Editors opened and abandoned don't use up numbers |
| 2 | 5 separate `*-drafts` tables; publishing copies the row across and deletes it | **No drafts tables.** A draft is a row in the main table with `status = DRAFT`; publishing is a single conditional update | Fewer tables, one schema per record, and publish can't fail halfway |
| 3 | `isDeleted` (BOOL) marks a soft delete | `status = DELETED` on content tables, with `deletedAt` and `deletedBy` kept | One status column instead of two flags that could contradict each other |
| 4 | S3 objects carry a `mediaState=draft|published` tag; publishing changes the tag | **No tag.** The table row's `mediaKeys` is the only record of what a row uses; a weekly sweep removes unreferenced files | The tag protected nothing (media is public through CloudFront) and was a second source of truth |
| 5 | Landing pages can be edited in place, with a draft copy beside the live row | Landing pages are **clone-only**, like scenarios and announcement templates | The edit-beside-live case was the only thing that needed two rows per record |
| 6 | (not stated) | Safeguards in §5: reads always use an index, every write is conditional, large HTML spills to S3, and others | Make sure no part of the model can take the app down or leave records half-written |

---

## 1. IDs (replaces V2 §0.2 rules 1–2)

- **Format:** prefix, a hyphen, and the counter value zero-padded to **at least
  5 digits**: `SC-00001` … `SC-99999`, then `SC-100000`. No ceiling.
- **Same counter as V2:** an atomic `UpdateItem ADD` on `counter#<prefix>` in
  `settings`. Two writers can never get the same number, so neither UUIDs nor
  letters are needed.
- **When an ID is drawn:** on the **first save** of a new record, not when the
  author opens the editor. The editor works without an ID until the first
  autosave, which draws the ID and creates the row. Gaps are still possible
  (a draft saved once, then deleted). An ID is never reused.
- **Sorting:** IDs past 5 digits don't sort correctly as text (`SC-100000`
  comes before `SC-99999`). **Lists never sort by ID;** they sort by
  `createdAt` or `modifiedAt`, which the indexes in §2 provide.
- **People** keep their lower-cased email as their key, as in V2.

---

## 2. One table per record, with a status (replaces V2 §0.5)

### 2.1 The rule

Every record lives in **one** table from its first save to its deletion. What
stage it is at is the `status` column:

| Table group | `status` values |
|---|---|
| Content: `scenarios`, `landing-page-catalogue`, `announcement-templates` | `DRAFT` → `PUBLISHED` → `DELETED` |
| `campaigns`, `announcement-rollout` | `DRAFT`, then V2's list: `PENDING｜REJECTED｜NOTIFIED｜EXPIRED｜SCHEDULED｜CANCELLED｜ON_HOLD｜ONGOING｜COMPLETED` |
| Training content: `training-paths`, `-videos`, `-packages`, `-quizzes`, `-certificates` | `PUBLISHED` → `DELETED` (no drafts today; `DRAFT` is allowed if added later) |
| `master-user-database`, `userlists-data`, `sender-identities` | keep V2's own columns (`isActive`, `lastSyncStatus`, `status`); soft delete becomes `status = DELETED`, or `recordStatus` where `status` is already taken |

- `isDeleted` is removed everywhere. `deletedAt` and `deletedBy` stay (Block D).
- A **draft** is deleted outright (no `DELETED` state), as in V2. Its media
  folder is deleted with it (§3).
- `activeStep` (which wizard step to reopen) stays, and is removed on publish
  or submit.
- **Draft privacy:** a draft row carries `draftOwner` (the author's email).
  Only the owner can read or change a row while it has `draftOwner`; the API
  enforces this. The column is removed when the row is published or submitted.

### 2.2 Indexes that make this as fast as separate tables

Lists are **always a `Query` on an index**, never a `Scan` with a filter.
That makes reading published rows exactly as fast as reading a table that holds
only published rows, whatever the number of drafts.

| Index | Keys | On tables | Serves |
|---|---|---|---|
| `status-modifiedAt-index` | `status` + `modifiedAt` | scenarios, landing pages, templates, training content | Galleries and catalogues (`status = PUBLISHED`, newest first) |
| `status-startAt-index` | `status` + `startAt` | campaigns, roll-outs (already in V2) | Scheduler and status tabs. Drafts have no `startAt`, so they aren't in it |
| `draftOwner-modifiedAt-index` | `draftOwner` + `modifiedAt` | the five tables that have drafts | "My drafts". **Sparse:** only rows with `draftOwner` appear, so it holds drafts and nothing else |

This replaces the drafts tables' `createdBy-modifiedAt-index`.

### 2.3 Publish and submit: one conditional write

Publishing is a single `UpdateItem` on one row:

```
SET status = :published, modifiedAt = :now, modifiedBy = :me, version = version + 1
REMOVE draftOwner, activeStep
CONDITION status = :draft AND draftOwner = :me AND version = :readVersion
          AND attribute_exists(scenarioName) AND attribute_exists(emailBodyHtml) …
```

- **The required fields are checked twice:** first by the Lambda, for a clear
  error message, then by the condition, so a race can't publish an incomplete
  row.
- It either happens completely or not at all. There is no copy, no delete, no
  cross-table transaction and no S3 step.
- **Submitting a campaign or roll-out** is the same write, with
  `status = PENDING` and the Block P submission columns.
- A repeated click is safe: the second write fails its condition
  (`status` is no longer `DRAFT`), and the API returns the published row.

### 2.4 Clone (scenarios, templates, landing pages)

As in V2: a new ID from the counter, a new row with `status = DRAFT`,
`draftOwner` = the person cloning, `copyOf` = the original's ID, and its
pictures copied into its own media folder. The original is never changed.

### 2.5 Landing pages are clone-only

V2 let a published landing page be edited while the live version stayed up,
which needed a second row beside the live one. V3 drops this. To change a
landing page, clone it, edit the clone, publish it and point new scenarios at
it. Campaigns already launched keep the page they used, which matches how
scenarios and templates work.

---

## 3. Media in S3 (replaces V2 §0.6, first bullet)

- **No object tags.** The row's `mediaKeys` list is the only record of which
  files a record uses. Publishing never touches S3.
- **Key pattern unchanged:** `<folder>/<record ID>/<uuid>-<file name>`. The
  random UUID is what keeps a draft's pictures private: the address can't be
  guessed. Email pictures must be public through CloudFront, because mail
  clients can't sign requests.
- **An upload's ID:** the editor uploads only after the first save, so every
  file sits under a real record ID (§1).
- **Deleting a draft** deletes `<folder>/<id>/`.
- **Weekly media sweep** (new Lambda, §4.3): for each media folder, it deletes
  any object older than 7 days that no row's `mediaKeys` lists, plus any
  folder whose record ID doesn't exist. It logs one line per folder (objects
  checked, deleted). It runs with `dryRun = true` for its first two weeks.
- Everything else in V2 §0.6 stands: covers are catalogue IDs, clones copy
  their pictures, and campaigns and roll-outs freeze their content at launch.

---

## 4. Table list (replaces V2 §1.0)

**19 tables.** The column lists in V2 §1.2–§1.24 apply, with the §2 changes.
The five drafts sections (V2 §1.1, §1.3, §1.5, §1.8, §1.10) are removed.

| # | Table | Key | Indexes | Status column |
|---|---|---|---|---|
| **Scenarios & landing pages** | | | | |
| 1 | `scenarios` | `scenarioId` | status-modifiedAt, draftOwner-modifiedAt | DRAFT · PUBLISHED · DELETED |
| 2 | `landing-page-catalogue` | `landingPageId` | status-modifiedAt, draftOwner-modifiedAt | DRAFT · PUBLISHED · DELETED |
| **Campaigns** | | | | |
| 3 | `campaigns` | `campaignId` | status-startAt, draftOwner-modifiedAt | DRAFT + V2 list |
| 4 | `campaign-outcome` | `campaignId` + `recipientEmail` | trackingToken, recipientEmail-sentAt | (outcome columns) |
| **Announcements** | | | | |
| 5 | `announcement-templates` | `templateId` | status-modifiedAt, draftOwner-modifiedAt | DRAFT · PUBLISHED · DELETED |
| 6 | `announcement-rollout` | `rolloutId` | status-startAt, draftOwner-modifiedAt | DRAFT + V2 list |
| 7 | `announcement-outcome` | `rolloutId` + `recipientEmail` | trackingToken, recipientEmail-sentAt | (outcome columns) |
| **Training** | | | | |
| 8 | `training-paths` | `trainingPathId` | status-modifiedAt | PUBLISHED · DELETED |
| 9 | `training-videos` | `trainingVideoId` | status-modifiedAt | PUBLISHED · DELETED |
| 10 | `training-packages` | `packageId` | status-modifiedAt | PUBLISHED · DELETED (+ `contentStatus`) |
| 11 | `training-quizzes` | `trainingQuizId` | status-modifiedAt | PUBLISHED · DELETED |
| 12 | `training-certificates` | `trainingCertificateId` | status-modifiedAt | PUBLISHED · DELETED |
| 13 | `training-assignments` | `userEmail` + `assignmentId` | source, path-assignedAt | `trainingStatus`, `evaluationStatus` |
| **People & audiences** | | | | |
| 14 | `master-user-database` | `userEmail` | department | `isActive`; `recordStatus` for delete |
| 15 | `userlists-data` | `userListId` | (none) | `recordStatus` for delete |
| 16 | `userlists-recipient-wise` | `userListId` + `email` | email | (link rows) |
| 17 | `sender-identities` | `senderIdentityId` | email | `status` (V2) plus `DELETED` |
| **Gamification** | | | | |
| 18 | `gamification-rules` | `scopeId` | (none) | `isLocked` |
| 19 | `points-ledger` | `userEmail` + `entryId` | source | (append-only) |

**One campaign, one set of points.** Every campaign carries its own copy of
what each action is worth, `pointsRules` (`{"Clicked": -30, "Reported": 80, ...}`),
taken from the Gamification Engine (the `DEFAULT` row of `gamification-rules`)
when campaigns-api creates it. points-engine scores the campaign with that
copy, so an edit in the Gamification Engine, or to another campaign, never
reaches it.

- The copy changes only through `PUT /campaigns/{id}/points`
  (`{points, pointsVersion, actor, role}`): by the campaign's creator, an Admin
  or a Campaign Manager, while it is `DRAFT`, `PENDING_APPROVAL` or sent back
  for changes. Once it is approved or rejected, the points are fixed.
- `pointsVersion` moves on with each change, and a change made against an
  older version is refused (409 `POINTS_CHANGED`, with the points as they are
  now), so two people never overwrite each other unseen. An approver's approve
  carries the `pointsVersion` they saw; if the points changed since, it is
  refused and they review them again.
- The Gamification Engine works the same way: `GET /gamification-rules` says
  the `DEFAULT` row's `version`, a change sends it back, and a change against
  an older version is refused (409 `RULES_CHANGED`, with the rules as they are
  now).
- A campaign made before this has no copy: the approval Lambda gives it one at
  submit (or approve). One that still has none is scored with the live rules,
  as before.
- Clients never set `pointsRules` or `pointsVersion` with the rest of a
  campaign (campaigns-api drops them from that input).
- A new account starts with the platform's starting points
  (`infra/cloudformation/seed_points.py`, run once).

---

## 5. Additional safeguards (new in V3)

These make the "never breaks, no loopholes" goal concrete. Each is small, and
each closes a specific way the data or the app could fail.

### 5.1 One data-access layer

All table reads and writes go through one shared module (`vshield_data`,
shipped as a Lambda layer), never `boto3` calls scattered through handlers.

- `list_published(table)`, `list_my_drafts(table, email)`, `get(table, id,
  viewer)`, `save_draft`, `publish`, `clone`, `soft_delete`.
- It always adds the status condition and the draft-owner check, so a handler
  can't forget them and leak drafts into a gallery.
- It always adds the `version` condition and Block A fields on writes.
- It refuses `Scan` on any table outside admin maintenance jobs.

### 5.2 Every write is conditional

- **Create:** `attribute_not_exists(<pk>)`, so a new row never overwrites an
  existing one.
- **Update:** `version = :read` (optimistic lock), plus the status the update
  expects.
- **Outcome and ledger rows:** keep V2's "only from `NO` to `YES`" and unique
  `entryId` rules, so retries and replayed files never double-count.
- A failed condition returns **409 Conflict** with the current row, never a 500.

### 5.3 Item size guard (DynamoDB's 400 KB limit)

`emailBodyHtml`, `browserPageHtml`, `landingPageHtml` and `certificateHtml`
can grow large. If a row would pass **300 KB**, the HTML is written to
`<media folder>/<id>/body-<version>.html` and the row stores `bodyKey`
instead of the HTML. The data-access layer does this automatically on write
and reads it back on get, so handlers never see the difference. A save can
never fail because a body is too big.

### 5.4 Batch writes are idempotent and resumable

The send, report-ingest and user-list ingest Lambdas write many rows.

- Each row write is idempotent (conditional, §5.2), so a retried batch is safe.
- Progress is checkpointed (the last recipient written) on the campaign or
  list row, so a Lambda timeout resumes from the checkpoint instead of
  starting again.
- Rows that fail after retries go to the existing SQS dead-letter queue, with
  an alarm on it.

### 5.5 Caches are rebuilt, never trusted

V2 already marks `stats`, `memberCount`, `totalPoints` and the user scores as
caches. V3 adds a nightly rebuild job that recomputes them from their source
tables and logs any difference it corrects. A missed update then self-heals
within a day.

### 5.6 Retention

`campaign-outcome` and `announcement-outcome` get a DynamoDB TTL attribute
(`expiresAt`). The period is still to be set by compliance (V2 §4). The column
exists from day one, so retention can be switched on without a migration.

### 5.7 Protection, backups and alarms

- Point-in-time recovery and deletion protection on every table: already in
  Terraform (`var.table_backups`, `var.table_deletion_protection`), applied to
  the new tables too.
- S3 versioning on the bucket, with old versions expiring after 30 days, so a
  bad sweep or overwrite can be undone.
- New CloudWatch alarms: DynamoDB throttled requests and system errors on the
  busiest tables, failed conditional writes above a threshold (a sign of a bug
  or a race), and dead-letter queue depth.

### 5.8 Contract tests

A test suite runs every data-access function against DynamoDB Local in CI
(the load-test harness already uses it). It checks that drafts never appear
in published lists, that a non-owner can't read a draft, that publish rejects
incomplete rows, and that concurrent saves produce a 409.

---

## 6. Implementation plan

Small PRs, one concern each (AGENTS.md rule 6). Each phase is deployable on
its own, and nothing user-facing switches until phase 5.

### Phase 0: agree this document

- Review by Abhay and Vineet, then merge.
- Product to confirm: landing pages clone-only (§2.5), and the campaign status
  list (V2 §4).

### Phase 1: foundations

| PR | Area | What |
|---|---|---|
| 1a | Backend | `vshield_data` layer (§5.1): status rules, draft owner, version checks, size guard (§5.3), ID formatter "at least 5 digits" |
| 1b | Backend | Contract tests on DynamoDB Local (§5.8) |
| 1c | CI | Run the contract tests in `ci.yml` |

### Phase 2: infrastructure (Terraform)

| PR | Area | What |
|---|---|---|
| 2a | Terraform | The 19 V3 tables, created alongside today's tables with a `v3-` name segment, with the §2.2 and V2 indexes, PITR, deletion protection and TTL attributes. `terraform plan` must show **0 to destroy**. Done in `infra/terraform/v3_tables.tf`: the 19, plus the 6 kept tables (events, settings, notification-reads, insights-summaries, stats-daily, people-snapshots) and `audit-log`, so a V3 environment is complete (26). Off until `v3_tables = true`; it is also the reference for building them by hand in the Vodafone account |
| 2b | Terraform | S3 versioning and the 30-day non-current expiry (§5.7); remove any `mediaState` lifecycle rule if one was added |
| 2c | Terraform | Media sweep Lambda and its weekly EventBridge schedule (§3); the new alarms (§5.7) |

### Phase 3: Lambdas on V3

| PR | Area | What |
|---|---|---|
| 3a | reference-api | Scenarios, landing pages and templates on V3: save draft, publish, clone, soft delete, "My drafts", galleries |
| 3b | campaigns-api, approval | Campaigns and roll-outs: drafts in the main table, submit as a conditional write, approval unchanged |
| 3c | email-sender, announcement-sender | Write `campaign-outcome` and `announcement-outcome`; checkpointed sending (§5.4) |
| 3d | tracking, report-pull, recipient-ingest, points-engine | Outcome, ledger and list writes through the data layer |
| 3e | training endpoints | Assignments, and the same-transaction outcome update (V2 §1.7) |
| 3f | insights-builder | Read the V3 tables; nightly cache rebuild (§5.5) |

Each Lambda reads its table names from environment variables (AGENTS.md §5),
so it can point at V3 tables in a test environment before production.

### Phase 4: API Gateway

| Change | Routes |
|---|---|
| New | `POST /<entity>/{id}/publish`, `POST /<entity>/{id}/clone`, `POST /campaigns/{id}/submit`, `POST /rollouts/{id}/submit` |
| Changed | `GET /<entity>?status=PUBLISHED|DRAFT` (drafts return only the caller's); `PUT /<entity>/{id}` requires `version` and returns 409 on conflict |
| Removed | Any `/drafts/...` route and any "move draft to main table" call |
| Frontend | `services/api.js` mapping updated for the new routes and the 409 response ("someone else changed this, reload"); no UI redesign |

### Phase 5: data migration and switch-over

1. **Freeze authoring briefly** (announce a short window). Sending, tracking
   and reporting keep running.
2. **Run the migration script** (one-off, idempotent, re-runnable):
   - copy today's rows into the V3 tables, renaming columns to V2/V3 names;
   - convert flags (`isDeleted` → `status`), statuses and numbers;
   - move the cover catalogue to `cover-image-catalogue/` with
     `CovImg-00001` IDs (V2 §1.25);
   - set every counter past the highest migrated ID.
3. **Verify:** row counts and a checksum of key fields per table, old versus
   new, plus a sample of records compared field by field. The script prints a
   report; any mismatch stops the switch.
4. **Switch:** change the Lambdas' table environment variables to the V3
   tables through Terraform (`plan`, then `apply`).
5. **Watch:** alarms and logs for 48 hours. **Rollback** is pointing the
   environment variables back at today's tables, which stay untouched and
   read-only.

### Phase 6: clean up (after 2 weeks)

- Final backup export of today's tables, then remove them from Terraform
  (an intended destroy, ticked explicitly per AGENTS.md §6).
- Turn the media sweep's `dryRun` off.
- Update `docs/database.md` to describe V3 as what exists.

### Order and dependencies

```
Phase 0 → 1 → 2 → 3 (3a–3f in parallel once 1a is merged) → 4 → 5 → 6
```

---

## 7. Still to decide

V2 §4 still applies (campaign status list, outcome retention period,
`riskScore` formula, badge rules, opened data), except "cleanup rule for
draft media", which §3 now answers. New items:

| Item | Why it matters | Owner |
|---|---|---|
| Landing pages clone-only (§2.5) | Changes how authors update a page | product |
| Authoring freeze window for the migration | Authors can't save during the switch | product + team |
| Media sweep age (7 days) | How long an unreferenced picture survives | team |
