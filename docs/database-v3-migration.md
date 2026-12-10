# Database V3: migration runbook

**What this document is for.** It lists every step for moving from today's
tables to the V3 model, table by table. For each table it covers:

- what changes in DynamoDB, Terraform, the Lambdas, API Gateway and the
  frontend;
- how the data is copied and checked;
- how the switch happens and how it is undone.

No code changes until this runbook is agreed. After that, each step below
becomes one or more small PRs.

| | |
|---|---|
| Status | **Draft for team review, 10 Dec 2026** |
| Builds on | `docs/database-v3.md` (the target model) and `docs/database-v2.md` (column lists) |
| Today's layout | `docs/database.md`, `infra/terraform/tables.tf`, `dynamodb.tf`, `schema_tables.tf` |
| Where they differ | This runbook records decisions taken after V3 was written (§0). Where it disagrees with V3, **this runbook wins** until V3 is updated to match |

---

## 0. Decisions taken on 10 Dec 2026

| # | Decision | Changes V3 |
|---|---|---|
| D1 | **All HTML lives in S3**, whatever its size. The row stores only the file's key (`bodyKey`, `pageKey`, …). Every save writes a new file (`<folder>/<id>/body-v<version>.html`) and never overwrites one, so a row can never point at a half-written file | Replaces §5.3 (spill only above 300 KB) |
| D2 | **Readable IDs are the primary keys**: `SC-00001`, `LP-00001`, `CMP-00001` and so on, drawn from the atomic counter on first save. No UUID primary keys | Confirms §1 |
| D3 | **Random values only where they must be unguessable or nobody reads them:** tracking tokens in email links, S3 file names for uploads, event IDs (`EVT-…`), and draft-sync save IDs. All four exist today | New |
| D4 | **`events` stays** as the event trail (click, compromise, report, acknowledge). It is not merged into the outcome tables | New (V2 left it out of scope) |
| D5 | **`announcements` is split** into `announcement-templates` and `announcement-rollout` | Confirms V2/V3 |
| D6 | **`campaigns-catalog` is deleted.** Only the seed script fills it, and no screen reads it | New |
| D7 | **One table at a time**: change the table, then its Lambdas, switch, check, then move on to the next | Replaces V3 §6 phase 5 (one big switch) |

### Proposed, to confirm in review

| # | Proposal | Why |
|---|---|---|
| P1 | **Existing IDs are kept as they are.** `SC-001` stays `SC-001` and a random `CMP-3f9a…` stays as it is. Only new records get the new format; the counter starts after the highest existing number, so the next scenario after `SC-045` is `SC-00046` | An ID is copied into other tables, S3 paths, emails already sent and insights snapshots. Renumbering means rewriting all of them at once, with no gain: lists sort by date, never by ID |
| P2 | **A table changed in place keeps its current name.** For example, `user-lists` is not renamed to `userlists-data` | DynamoDB can't rename a table. Renaming for the name alone would force a full copy |
| P3 | **Revisions stay** for scenarios and landing pages. A revision is a `DRAFT` row with `revisionOf`. Publishing it is one DynamoDB transaction that updates the original and deletes the revision | Authors use revisions today (since #417 for landing pages). V3 §2.5 "clone-only" would take that away |

---

## 1. Two ways a table changes

**DynamoDB fixes a table's primary key and name when the table is created.**
Columns and indexes can be added to a live table; the key and the name can't be
changed. Each table therefore follows one of two paths:

### Path A: changed in place (the key stays the same)

Used when the key column and its values stay as they are. The pattern is
"expand, migrate, contract": at every moment, the deployed code can read every
row in the table.

1. **Expand (Terraform):** add the new indexes (e.g. `status-modifiedAt-index`).
   `terraform plan` shows only "update in-place" on that table, and 0 to destroy.
2. **Expand (Lambda):** deploy code that **reads both shapes** (old columns or
   new; inline HTML or `bodyKey`) and **writes the new shape only**.
3. **Migrate (script):** a backfill script rewrites old rows into the new shape.
   For example: it adds `status`, moves HTML to S3, renames PascalCase columns
   and removes `isDeleted`. The script is idempotent and can be re-run, and it
   prints a report.
4. **Check:** the report shows 0 rows left in the old shape; the screens are
   checked by hand.
5. **Contract (after 2 weeks):** remove the "read the old shape" code and drop
   any index that is no longer used.

**Rollback:** redeploy the previous Lambda version. Rows already rewritten keep
working, because the old columns are removed only in step 5. One exception is
HTML that has already moved to S3: the step-2 code must stay deployed until
step 5, and rollback goes back to that code, never further back.

### Path B: a new table (the key or the table changes)

Used when the key column is renamed (`LandingPageID` → `landingPageId`), the
key itself changes (`UserID` → `userEmail`), or one table becomes two.

1. **Terraform:** create the new table beside the old one, with its indexes,
   point-in-time recovery, deletion protection and TTL. The plan shows additions
   only, and 0 to destroy. The Lambda role gets access to the new table.
2. **Lambda:** update the code to the new shape. It reads its table from an
   environment variable (§2, G2), which still points at the **old** table, so
   this deploy changes nothing yet. Contract tests run the new code against the
   new shape.
3. **Live writes during the copy.** Rows written while the copy runs must not
   be lost. Which method depends on how often the table is written:
   - **Rarely written** (landing pages, training content, sender identities,
     gamification rules): **pause authoring of that one table** for the few
     minutes the copy takes. A banner on that screen says so. Nothing else stops.
   - **Written all the time** (outcomes, users, points, assignments):
     **write to both tables** for the switch window. The Lambda writes to the
     old and the new table; the copy fills in everything older; then reads
     move over.
4. **Copy (script):** copy every row, converting columns, statuses and HTML
   (D1). The script is idempotent: it can be re-run, and a row already copied
   with the same `version` is skipped.
5. **Check:** the copy report (§8) must show matching counts and checksums, and
   0 failed rows. Any mismatch stops the switch.
6. **Switch (Terraform):** point the table's environment variable at the new
   table (`plan`, then `apply`). Then check the screens.
7. **Watch for 48 hours:** alarms and logs.
8. **Delete the old table (after 2 weeks):** take a final backup export first.
   This is an intended destroy, ticked explicitly per AGENTS.md §6.

**Rollback:** point the environment variable back at the old table. The old
table is read-only but still complete up to the switch. A reverse copy script
brings back any rows written to the new table since the switch. For tables
written all the time, writing to both tables continues for the 48-hour watch,
so the old table stays current and rollback loses nothing.

---

## 2. Groundwork, before any table moves

| PR | What | Affects |
|---|---|---|
| **G1** | This runbook | Docs only |
| **G2** | **One environment variable per table, in every Lambda.** Seven Lambdas build table names from `TABLE_PREFIX` plus a fixed name (campaigns-api, insights-api, package-extract, points-engine, recipient-ingest, reference-api, report-pull), so one table can't be switched on its own. Each table gets its own variable (`SCENARIOS_TABLE`, `LANDING_PAGES_TABLE`, …). The prefix stays as a fallback, so this PR changes no behaviour | Lambdas and Terraform environment blocks. Plan: Lambda configuration updates only |
| **G3** | **`vshield_data` data-access module.** IDs (counter, at least 5 digits, drawn on first save, existing IDs kept per P1), status rules, the draft-owner check, `version` conditions (409 on conflict), HTML to S3 and back (D1), refusing table scans outside maintenance jobs, revisions as one transaction (P3). Bundled into each Lambda's zip at deploy time, not shipped as a Lambda layer. Tested with moto | Backend code only; nothing uses it yet |
| **G4** | **Contract tests on DynamoDB Local in CI.** They check that drafts never show in published lists, that someone else can't read your draft, that publishing an incomplete row is refused, that two saves at once give a 409, and that HTML round-trips through S3 | `ci.yml` |
| **G5** | **Dry-run report script** (read-only). It reads every table today and reports rows that wouldn't convert: missing required fields, unexpected IDs, PascalCase leftovers, oversized items, and references to records that don't exist. Run against prod with a read-only role; the output goes to the team, not to git | Script plus a short doc. No writes |
| **G6** | **S3 versioning**, with non-current versions expiring after 30 days (V3 §5.7). Media sweep Lambda in `dryRun` mode (V3 §3) | Terraform |
| **G7** | **Alarms:** throttling, system errors, failed conditional writes, dead-letter queue depth (V3 §5.7) | Terraform (stays within the free alarm allowance) |

G2, G3 and G4 must be merged before step 1. G5 runs before step 1, and its
findings may add rows to §9.

---

## 3. Order of the steps

Tables that nothing else depends on go first; the busiest live tables go last.

| Step | Table(s) | Path | Live writes |
|---|---|---|---|
| 1 | landing pages | B | rare: pause authoring |
| 2 | scenarios (and their drafts from `scenario-drafts`) | A | rare |
| 3 | announcements → templates + roll-outs | B (split) | roll-out counters: write to both |
| 4 | training paths, videos, quizzes, certificates, packages | B | rare: pause authoring |
| 5 | users, user lists, list members, sender identities | B / A | users: write to both |
| 6 | campaigns, recipients → outcomes, events; delete campaigns-catalog | A / B | constant: write to both |
| 7 | training assignments, points ledger, gamification rules | B | constant: write to both |
| 8 | insights reading the new tables; nightly cache rebuild | — | — |
| 9 | clean-up: old tables, `scenario-drafts`, the drafts routes | — | — |

Each step finishes (switched and watched for 48 hours) before the next starts.
Step 6 is the only one where authors may notice anything, and even then only a
banner.

---

## 4. Table by table

Abbreviations: **RA** reference-api, **CA** campaigns-api, **ES**
email-sender, **AS** announcement-sender, **TR** tracking, **RE**
report-event, **RP** report-pull, **AF** announcement-feedback, **PE**
points-engine, **RI** recipient-ingest, **PX** package-extract, **IA**
insights-api / insights-builder, **AP** approval, **CS** campaign-scheduler,
**CR** campaign-reader.

### Step 1: landing pages

| | Today | V3 |
|---|---|---|
| Table | `landing-pages` | `landing-page-catalogue` (new) |
| Key | `LandingPageID` | `landingPageId` (same values, P1) |
| HTML | `LandingPageContent` inline | `pageKey` → S3 (D1) |
| Ownership | `createdBy`, `isShared`, deleted mark (#417) | `status` DRAFT · PUBLISHED · DELETED, `draftOwner`, `revisionOf` (P3) |
| Drafts | `LD-…` rows in `scenario-drafts` | `DRAFT` rows in this table; the ID is drawn on first save |
| Indexes | none | `status-modifiedAt`, `draftOwner-modifiedAt` |
| Lambdas | RA, TR (serves the page after a click) | the same |

- **Routes:**
  - `GET/POST/PUT/DELETE /landing-pages…` keep their paths.
  - `GET` takes `?status=`; `PUT` needs `version` (409 on conflict).
  - `/landing-pages/{id}/publish` stays; `/clone` is added.
  - `/landing-page-drafts/*` is removed in step 9.
- **Frontend:**
  - `api.js` maps `landingPageId` ⇄ `LandingPageID`.
  - The draft kit reads drafts from `GET /landing-pages?status=DRAFT` instead of
    `/landing-page-drafts`. The browser keeps its temporary key until the first
    save returns the real `LP-` ID.
  - A 409 shows "someone else changed this, reload".
- **Tracking:** a campaign launched before the switch already holds its own copy
  of the page (frozen at launch), which tracking serves first. That copy moves to
  S3 in step 6; until then TR reads inline or `pageKey`, whichever the row has.
- **Copy:** convert ownership columns to `status`; write each page's HTML to S3;
  turn `LD-` drafts into `DRAFT` rows with new `LP-` IDs (the draft's owner
  becomes `draftOwner`).
- **Checks:** row counts per status; every `pageKey` exists in S3 and its
  content's hash matches the old inline HTML; drafts per owner match.
- **PRs:** 1a Terraform table · 1b RA + TR on `vshield_data` · 1c frontend
  drafts and 409 · 1d copy script · 1e switch (environment variable).

### Step 2: scenarios (path A, in place)

| | Today | V3 |
|---|---|---|
| Table | `scenarios` | `scenarios` (same, P2) |
| Key | `scenarioId` | the same (P1) |
| HTML | `emailBody`, `browserPageHtml` inline | `emailBodyKey`, `browserPageKey` → S3 |
| Ownership | `createdBy`, `isShared`, `sharedAt`, deleted mark, revisions | `status`, `draftOwner`, `revisionOf`; `isDeleted` removed |
| Drafts | `SD-…` rows in `scenario-drafts` | `DRAFT` rows in this table |
| Indexes | none | add `status-modifiedAt`, `draftOwner-modifiedAt` |
| Lambdas | RA | the same |

- **Routes:** as in step 1, for `/scenarios`. `/scenario-drafts/*` is removed in
  step 9, once both step 1 and step 2 are done.
- **Frontend:** the draft kit reads `GET /scenarios?status=DRAFT`. The wizard's
  first autosave returns the real `SC-` ID; until then the browser keeps its
  temporary key. "Continue your scenario?" and the Drafts tab work as today.
- **Backfill:** add `status`, `modifiedAt` and `version` to every row; move both
  HTML columns to S3; turn `SD-` drafts into rows with new `SC-` IDs.
- **Checks:** 0 rows without `status`; 0 rows with inline HTML; hashes match;
  drafts per owner match.
- **PRs:** 2a Terraform indexes · 2b RA reads both shapes and writes the new
  one · 2c frontend drafts · 2d backfill · 2e contract (after 2 weeks).

### Step 3: announcements → templates and roll-outs

| | Today | V3 |
|---|---|---|
| Table | `announcements` (`kind` = TEMPLATE / ROLLOUT) | `announcement-templates` + `announcement-rollout` (new) |
| Key | `announcementId` (`ANC-…` / `ANR-…`) | `templateId` / `rolloutId` (same values) |
| HTML | announcement body inline | `bodyKey` → S3 |
| Indexes | `status-index` (status, createdAt) | templates: `status-modifiedAt`, `draftOwner-modifiedAt`; roll-outs: `status-startAt`, `draftOwner-modifiedAt` |
| Lambdas | RA, AS, CS, TR (acknowledged counters), PE, RP | the same |

- **Routes:** `/announcements?kind=…` is kept for the frontend, with RA choosing
  the table by `kind`. Add `POST /rollouts/{id}/submit`.
- **Live writes:** TR updates roll-out counters on every acknowledgement. Write
  to both tables during the switch window.
- **Checks:** templates plus roll-outs equals today's row count; counters match.
- **PRs:** 3a Terraform tables · 3b RA, AS, CS, TR, PE, RP · 3c copy script ·
  3d switch.

### Step 4: training content (five tables)

| Today (key) | V3 (key) | HTML |
|---|---|---|
| `training-paths` (`TrainingPathID`) | `training-paths-v3` (`trainingPathId`) | — |
| `training-videos` (`TrainingVideoID`) | `training-videos-v3` (`trainingVideoId`) | — |
| `training-quizzes` (`TrainingQuizID`) | `training-quizzes-v3` (`trainingQuizId`) | — |
| `training-certificates` (`TrainingCertificateID`) | `training-certificates-v3` (`trainingCertificateId`) | certificate HTML → S3 |
| `training-packages` (`PackageID`) | `training-packages-v3` (`packageId`) | — (files already in S3) |

- **Status:** PUBLISHED · DELETED (no drafts today). Index: `status-modifiedAt`.
- **Lambdas:** RA, PX (packages), IA (paths).
- **Table names:** a new table can't reuse the old name while the old one
  exists. The `-v3` suffix is dropped only if the team wants the old names back
  later, which would need one more copy. The suggestion is to keep `-v3`.
- **PRs:** 4a Terraform · 4b RA, PX, IA · 4c copy · 4d switch (one table at a
  time, or all five in one window; they are small).

### Step 5: people and audiences

| Today (key) | V3 | Path |
|---|---|---|
| `users` (`UserID`; indexes on email and directory) | `master-user-database` (`userEmail`, lower-cased) | B: the key changes |
| `user-lists` (`userListId`) | the same table (P2); add `recordStatus` | A |
| `user-list-members` (`userListId` + `email`) | the same table; add an `email` index if missing | A |
| `sender-identities` (`id`) | `sender-identities-v3` (`senderIdentityId`) | B |

- **Lambdas:**
  - users: RA, CA, IA, TR.
  - lists: RA, RI, AP, ES, AS.
  - senders: RA, ES.
- **Live writes:** the people directory writes to `users` as people are added and edited; write to
  both tables during the switch window.
- **References:** other tables point at a person by email already, so nothing
  else changes when the key moves from `UserID` to the email.
- **PRs:** 5a Terraform · 5b Lambdas · 5c copy and backfill · 5d switch.

### Step 6: campaigns, outcomes and events (the busiest step)

| Today (key) | V3 | Path |
|---|---|---|
| `campaigns` (`campaignId`; `status-index` on status + createdAt) | the same table; add `status-startAt`, `draftOwner-modifiedAt`; frozen HTML → S3 | A |
| `recipients` (`campaignId` + `recipientId`; indexes on trackingToken, recipientEmail, sesMessageId) | `campaign-outcome` (`campaignId` + `recipientEmail`) and `announcement-outcome` (`rolloutId` + `recipientEmail`), with trackingToken, recipientEmail-sentAt and sesMessageId indexes, and an `expiresAt` TTL column | B (split) |
| `events` (`campaignId` + `eventId`) | the same table (D4); no change except the `expiresAt` TTL column | A |
| `campaigns-catalog` | deleted (D6) | — |

- **Lambdas:**
  - campaigns: CA, AP, CS, CR, ES, TR, PE, IA, RA.
  - recipients: ES, AS, TR, RE, RP, AF, CA, PE, IA, RA.
  - events: TR, RE, RP, PE, IA, RA, AS, AF.
- **Live writes:** sending, clicks, reports and SES status updates never stop.
  The outcome split uses writing to both tables. The order is:
  1. Deploy code that writes to old and new tables (reads still old).
  2. Copy the older rows.
  3. Check.
  4. Switch reads.
  5. Stop writing to the old table after 48 hours.

  A campaign in the middle of sending keeps sending throughout.
- **Tracking links** carry the tracking token, not an ID, so links in emails
  already sent keep working.
- **Checkpointed sending (V3 §5.4)** comes in with this step: the sender records
  the last recipient written on the campaign row and resumes from it after a
  timeout.
- **campaigns-catalog:** remove `GET /campaigns-catalog`, the `api.js` entry and
  the seed entry; delete the table in step 9.
- **PRs:** 6a Terraform · 6b CA, AP, CS, CR (campaigns in place) · 6c senders
  writing to both tables plus checkpoints · 6d TR, RE, RP, AF, PE writing to
  both · 6e copy and backfill · 6f switch reads · 6g stop the old writes.

### Step 7: assignments, points, gamification

| Today (key) | V3 (key) |
|---|---|
| `training-assignments` (`owner` + `assignmentId`) | `training-assignments-v3` (`userEmail` + `assignmentId`) |
| `points-ledger` (`owner` + `entryId`) | `points-ledger-v3` (`userEmail` + `entryId`, unique `<sourceId>#<event>`) |
| `gamification-rules` (`EventOperation`) | `gamification-rules-v3` (`scopeId`) |

- **Lambdas:**
  - assignments: TR, CA, RA, IA.
  - points: PE, RA, IA.
  - rules: PE, RA, IA.
- **Live writes:** points and assignments are written on every click and
  completion; write to both tables during the switch window. Rules are rarely
  written: pause authoring.

### Step 8: insights

- **IA reads the new tables.** `insights-summaries`, `stats-daily` and
  `people-snapshots` stay as caches, rebuilt from the new tables.
- **Nightly cache rebuild (V3 §5.5):** recomputes the totals from the source
  tables and logs any difference it corrects.

### Step 9: clean-up

- Delete each old table two weeks after its own switch, with a final backup
  export each time. This is an intended destroy, ticked per AGENTS.md §6.
- Delete `scenario-drafts` and `campaigns-catalog`.
- Remove the routes `/scenario-drafts/*`, `/landing-page-drafts/*` and
  `GET /campaigns-catalog`.
- Turn off the media sweep's `dryRun`.
- Update `docs/database.md` to describe what exists.

### Not changing

- `settings`, which holds the ID counters: each counter is set past the highest
  existing number before its step.
- `notification-reads`.

---

## 5. API Gateway, all changes in one place

| Change | Routes | Step |
|---|---|---|
| New | `POST /scenarios/{id}/clone`, `POST /landing-pages/{id}/clone` | 1, 2 |
| New | `POST /rollouts/{id}/submit`, `POST /campaigns/{id}/submit` | 3, 6 |
| Changed | `GET /<entity>?status=PUBLISHED｜DRAFT` (DRAFT returns only the caller's) | 1–4 |
| Changed | `PUT /<entity>/{id}` requires `version`; returns 409 with the current row on conflict | 1–7 |
| Kept | `POST /scenarios/{id}/publish`, `POST /landing-pages/{id}/publish` | — |
| Removed | `/scenario-drafts/*`, `/landing-page-drafts/*`, `GET /campaigns-catalog` | 9 |

Route paths stay the same wherever possible, so the frontend change stays inside
`services/api.js`.

## 6. Lambdas, by step

| Lambda | Steps that change it |
|---|---|
| reference-api | G2, 1, 2, 3, 4, 5, 6, 7 |
| tracking | 1, 3, 5, 6, 7 |
| campaigns-api | G2, 2, 5, 6, 7 |
| email-sender | 5, 6 |
| announcement-sender | 3, 5, 6 |
| campaign-scheduler | 3, 6 |
| approval, campaign-reader | 5 (approval), 6 |
| report-event, report-pull, announcement-feedback | G2 (report-pull), 3 (report-pull), 6 |
| points-engine | G2, 3, 6, 7 |
| recipient-ingest | G2, 5 |
| package-extract | G2, 4 |
| insights-api / insights-builder | G2, 4, 5, 6, 7, 8 |
| media sweep (new) | G6, 9 |

## 7. Frontend

- `services/api.js` mapping for every renamed column and key, so screens keep
  their field names (AGENTS.md §7).
- The draft kit moves from the drafts routes to `?status=DRAFT` (steps 1, 2).
  The browser copy, "Continue …?" and conflict handling stay.
- A 409 shows one message: "Someone else changed this. Reload to see their
  version."
- A banner while a table's authoring is paused.
- No redesign.

## 8. Checks used at every switch

The copy or backfill script prints one report per table. **Any red line stops
the switch.**

| Check | Pass when |
|---|---|
| Row count | old = new (per status, where status exists) |
| Key checksum | a hash of all keys, old = new |
| Field checksum | a hash of the important fields per row (name, status, dates, owner), old = new |
| HTML | every S3 key exists, and the hash of the S3 content = the hash of the old inline HTML |
| References | every ID a row points at exists (scenario → landing page, campaign → scenario, …) |
| Sample | 20 random rows compared field by field, printed side by side |
| Failed rows | 0 |

The report goes to the PR or the team channel, never to git if it holds names
or emails.

## 9. Still open

| Item | Owner |
|---|---|
| P1 keep existing IDs, P2 keep table names, P3 keep revisions | team |
| Pause-authoring windows: when, and how they are announced | product + team |
| Campaign drafts: where they live today (the browser only, or `campaigns` rows) | to check in G5 |
| Which HTML columns campaigns and roll-outs freeze at launch | to check in G5 |
| Outcome retention period (`expiresAt`), from V2 §4 | compliance |
| Media sweep age (7 days), from V3 §7 | team |

## 10. How each PR is checked

- `ruff` and `pytest` pass, the contract tests pass, and the frontend build passes.
- Terraform: `plan` before `apply`, 0 to destroy (except the intended deletes in
  step 9).
- Every step is rehearsed on the `free` environment first: copy, checks, switch
  and rollback. Only then is it run on `prod`.
- No real emails from non-prod (AGENTS.md rule 4). Tracking and `/compromise`
  never store submitted secrets (rule 5), and the migration scripts copy no such
  field because none exists.
