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
| Status | **Draft for team review, 10 Dec 2026.** §11 (security hardening) added 10 Dec 2026; §11.7–11.10 (decisions, role-based access, rate limits, S3, costs) added the same day |
| Builds on | `docs/database-v3.md` (the target model) and `docs/database-v2.md` (column lists) |
| Today's layout | `docs/database.md`, `infra/terraform/tables.tf`, `dynamodb.tf`, `schema_tables.tf` |
| Decisions about moving the data | `docs/database-v3-migration-decisions.md` (the dry run and the copy script: what is skipped or merged, and why) |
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

### 2.1 reference-api in V3 mode (scenarios and landing pages)

`backend/reference-api/v3_content.py` serves the scenario and landing page
routes from the V3 tables through `vshield_data` when the function has
`CONTENT_MODEL=v3`. Without it, reference-api behaves exactly as before. In
V3 mode:

- the paths stay the same. `GET` lists published records, `?status=DRAFT`
  lists the caller's own drafts (never cached), and `?limit=` and `?next=` page.
  `POST` takes `copyOf` or `revisionOf`. `PUT`, `publish` and `DELETE` need the
  `version` that was read: a stale one is a 409 carrying the current row;
- fields are V3's: `scenarioId`, `emailBodyHtml`, `browserPageHtml`,
  `landingPageId`, `landingPageName`, `landingPageHtml`, `coverImageId`.
  The HTML goes to S3 (`scenario-media/`, `landing-page-media/`);
- `/scenario-drafts` and `/landing-page-drafts` (the editors' autosave) are
  served by today's code, from V3's `scenario-drafts` table, copied unchanged
  (decisions M23, M39);
- the caller comes from the sign-in token, or from the request's
  `actor`/`viewer` and `role` only where `ALLOW_REQUEST_IDENTITY=true`.

To turn it on, the function needs:

- `CONTENT_MODEL=v3`;
- `SCENARIOS_TABLE`, `LANDING_PAGE_CATALOGUE_TABLE` and `AUDIT_LOG_TABLE` set to
  the V3 tables. The ID counters stay in `settings`.

Turn it on only together with the frontend change (step 1c): today's screens
use the old field names and drafts routes.

**Landing page previews (decision: a picture made at save).** V3 lists carry
no HTML, so the landing page catalogue shows a picture of each page instead:

- **Drawing it.** When a page is saved with its HTML, the browser draws its top
  as a 480 px JPEG (`src/services/landingPreview.js`, in a frame that runs no
  scripts).
- **Upload.** It asks `POST /landing-pages/{id}/preview-upload` for a presigned
  upload into the page's own folder, `landing-page-media/<id>/`, up to 512 KB,
  JPEG, PNG or WebP. It then saves the key as `previewImageKey` with the same
  save.
- **Showing it.** Every list returns `previewImageUrl`, a presigned link, so a
  card shows the picture.
- **Copies.** Clones, revisions and published revisions get their own copy of
  the picture (`vshield_data`).
- **Rules.** `previewImageKey` must name a file in the record's own folder.
- **Best effort.** A page whose pictures can't be read (another site's,
  without CORS) gets no preview and shows a plain card. A failed preview
  never stops a save.
- **Opening in full.** The preview modal and the designer read the page in
  full first, and Clone asks the server to copy it.

---

## 3. Order of the steps

> **Superseded on 10 Dec 2026.** The platform moves to the Vodafone development
> account in 2–3 weeks, and V3 is built directly there, with the data converted
> during the copy, in one cut-over (`docs/aws-account-migration.md`). The
> step-by-step order below, and D7, are kept for reference: they apply only if
> V3 ever has to be done inside a live account instead.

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
| 9 | clean-up: old tables (today's `scenario-drafts` among them; its routes stay, on V3's, M39) | — | — |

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
- Delete `campaigns-catalog` and remove `GET /campaigns-catalog`. Today's
  `scenario-drafts` goes with the other old tables; the routes
  `/scenario-drafts/*` and `/landing-page-drafts/*` stay, on V3's table (M39).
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

---

## 11. Security hardening, alongside the migration

**Why it is here.** The platform must pass security approval before it is used
by the whole company. The migration rewrites every table, every Lambda's data
access and most API routes anyway, so the hardening is done in the same pass
rather than as a second rewrite later.

This section records:

- what was found in the code and Terraform on 10 Dec 2026 (§11.1);
- the target (§11.2);
- the work, as PRs (§11.3);
- how it fits the migration steps (§11.4);
- what the security reviewers will ask for (§11.5).

### 11.1 Findings today

Severity: **Critical** blocks approval; **High** must be fixed before go-live;
**Medium** should be fixed before go-live; **Low** is good practice.

| # | Area | Today | Risk | Severity |
|---|---|---|---|---|
| F1 | **Who is calling** | The browser keeps the signed-in user in `localStorage` and sends `actor`, `viewer` and `role` as query or body parameters (e.g. `reference-api` `parse_identity(query.get("actor"))`, `role = query.get("role")`). The API believes them | Anyone who can reach the API can claim to be any person, or an Admin: read other people's drafts, approve or delete campaigns, change sender identities | **Critical** |
| F2 | **API authentication** | No authorizer on any route of the HTTP API | Same as F1: nothing proves who sent a request | **Critical** |
| F3 | **Rate limits** | The `$default` stage has no throttling settings; no per-route limits | One script can run up Lambda, DynamoDB and SES costs, or slow the app for everyone (the tracking routes are public by design) | **High** |
| F4 | **WAF** | No AWS WAF anywhere | No protection against common attack patterns, bad IP reputation or floods | **High** |
| F5 | **Direct API address** | CloudFront serves the API at `/api`, but the `execute-api` address is also reachable directly | Anything put on CloudFront (WAF, headers) can be bypassed | **High** |
| F6 | **CORS in prod** | `prod.tfvars` still has `https://CHANGE-ME.example.com` | Not a security control on its own (CORS doesn't stop scripts or curl), but a wrong value breaks the app or is set to `*` in a hurry | **Medium** |
| F7 | **Stored HTML shown in the app** | Email bodies, landing pages and announcements are HTML written by authors. The admin app renders HTML in 57 places with `dangerouslySetInnerHTML`; sanitising is partial (`landingHtml.js`, `certificateExport.js`). Some previews are sealed iframes (#416), others are not | An author (or anyone, given F1) can save a script that runs in an approver's or Admin's browser. Once real sign-in exists, that script could act as them | **High** |
| F8 | **Least privilege** | Each Lambda has its own role (good), but several grant `dynamodb:Scan`, and some statements use `Resource = "*"` (SES send, CloudWatch metrics, a few others) | A bug or a compromised function can read or change more than it needs | **Medium** |
| F9 | **Table scans** | Lists and lookups use `Scan` in several Lambdas | Slow and costly as data grows; a scan with a forgotten filter can return other people's rows | **Medium** (fixed by the data-access module, G3) |
| F10 | **S3 public access** | The assets bucket has a policy that allows only CloudFront (OAC), but there is no `aws_s3_bucket_public_access_block` in Terraform, and no policy denying non-TLS requests | One wrong policy or ACL change could make the bucket public | **High** (to confirm at account level) |
| F11 | **Uploads** | Image uploads use a presigned POST with a size limit (good). Package (`.zip`) and CSV uploads use a presigned PUT with a fixed content type and no size limit. `package-extract` unzips uploaded packages | Very large uploads; a crafted zip could try to write outside its folder (zip-slip) or expand to a huge size (zip bomb) | **Medium** |
| F12 | **Logs** | No API access logs. Lambda log groups have no retention set (kept forever) | No record of who called what. Old logs pile up, and any PII in them is kept forever | **Medium** |
| F13 | **Audit trail** | No record of admin actions (who approved, deleted, sent, changed a sender) beyond `modifiedBy` on rows | Approval will ask "who did this, when"; today it can't be answered after a second change | **High** |
| F14 | **Encryption at rest** | DynamoDB uses the default AWS-owned key; S3 has default encryption | Meets the basic bar. Some approvals ask for customer-managed keys (KMS) on tables holding personal data, so access can be audited and revoked | **Low** (decide with the reviewers) |
| F15 | **Frontend headers** | The training-content distribution has a security response-headers policy. Where and how the app itself is served (CSP, HSTS, frame options) is not in Terraform | Clickjacking, mixed content, script injection without CSP | **Medium** (to confirm) |
| F16 | **Supply chain** | CI runs lint, tests and the build. No dependency audit (`pip-audit`, `npm audit`), no secret scanning, no static analysis; GitHub Actions are referenced by tag, not commit | A vulnerable or hijacked dependency or action reaches `main` unnoticed | **Medium** |
| F17 | **Email authentication** | SES sending is in place; DKIM, SPF and DMARC for the sending domain are not recorded in this repo | Mail marked as spoofed or spam; others can spoof the domain | **Medium** (to confirm) |

**Already in place (keep):**

- Per-Lambda IAM roles.
- GitHub deploy roles trusted only from `main` through OIDC (no stored AWS keys).
- Tracking tokens of 32 random bytes.
- `/compromise` stores only that a page was submitted, never what was typed.
- Media served only through CloudFront (OAC).
- Point-in-time recovery and deletion protection on prod tables.
- The deploy role can never delete tables, the bucket or the API.

### 11.2 Target

1. **Every request proves who sent it.**
   - The API validates a Microsoft Entra ID token on every non-public route,
     using API Gateway's built-in **JWT authorizer** (no extra Lambda, no extra
     cost).
   - Lambdas take the caller's email and role **only from the token's claims**
     (`requestContext.authorizer.jwt.claims`). They ignore any `actor`,
     `viewer` or `role` sent in the request.
   - Roles come from Entra app roles (or security groups) mapped to the app's
     roles.
2. **Permissions are checked on the server, for every action.** One table in
   the data-access module says which role may do what (§11.3, S4). The
   frontend only hides buttons; it never decides.
3. **Public routes are few, listed and limited.** Public means:
   - tracking (`/track/*`, `/ack/*`, `/compromise`);
   - the landing page served after a click;
   - legal pages.

   Each is rate-limited, takes only its unguessable token, returns nothing
   personal, and never stores submitted secrets (AGENTS.md rule 5).
4. **Defence in depth at the edge:**
   - WAF on the CloudFront distribution;
   - throttling on the API stage;
   - the direct API address closed or made useless without a token.
5. **Least privilege everywhere:**
   - each Lambda can touch only its own tables, indexes, S3 folders and actions;
   - no `Scan` outside named maintenance jobs.
6. **Content written by authors can't run in the app.** It is sanitised on save
   and shown only in sandboxed frames; the app sends a strict CSP.
7. **Everything important is recorded:**
   - an append-only audit log of admin actions;
   - API access logs;
   - Lambda logs with a fixed retention and no secrets, tokens or unnecessary
     PII.
8. **Data is protected at rest and in transit:**
   - TLS only;
   - encrypted tables and bucket;
   - backups;
   - retention by TTL once compliance sets the period.
9. **The pipeline is checked:** dependency audits, secret scanning, static
   analysis and pinned actions.

### 11.3 The work, as PRs

| PR | What | Fixes | Cost |
|---|---|---|---|
| **S1** | **Rate limiting** at two levels, in full in §11.8.1: API Gateway throttling (stage and per route) and per-caller limits in WAF | F3 | Free (the WAF part is in S6) |
| **S2** | **S3 hardening**, in full in §11.9: public access blocked, ACLs off, TLS only, reads only through CloudFront, per-folder Lambda permissions, short-lived presigned POST uploads with size and type limits, versioning, lifecycle rules, access logging, malware scanning of uploads, and safe unpacking in `package-extract` | F10, F11 | Mostly free; logging and scanning are small (§11.10) |
| **S3** | **Logging:** API access logs with route, status, latency and request ID only. No full path, because tracking paths contain the token, and no query string. Lambda log retention set (90 days suggested). A test asserts that no log line contains a token, password field or full email body | F12 | Small (CloudWatch storage) |
| **S4** | **Server-side identity and permissions in the data-access module (G3).** `viewer` and `role` come from one function, `caller(event)`, which reads token claims. A permission table (role × action) is checked on every write and every draft read. In the sandbox (`free`), `caller(event)` may still read the current parameters, **only when an environment flag allows it; the flag is off in prod** (D9) | F1 (code side), F9 | Free |
| **S5** | **Entra ID JWT authorizer** on every non-public route; the frontend signs in with MSAL and sends the token; `actor` / `role` parameters are removed from `api.js`. This is Phase 7 (Entra ID SSO), currently on hold. **Security approval can't pass without it**, so the proposal is to restart it as part of this work | F1, F2 | Free (Entra licences already in place) |
| **S6** | **WAF** on the app's CloudFront distribution (the WAF ACL must live in `us-east-1`): AWS managed core rules, known bad inputs, IP reputation, and a rate-based rule. Close the direct address: either turn off the `execute-api` endpoint behind a custom domain, or rely on S5 so it is useless without a token. Admin routes optionally limited to corporate IP ranges | F4, F5 | About US$5 per month for the ACL plus about US$1 per rule per month and a small per-request fee (not free tier) |
| **S7** | **Author HTML can't run in the app:** sanitise on save on the server (an allow-list of tags and attributes, no scripts or event handlers) for content shown in the admin app; every preview rendered in a sandboxed iframe without `allow-scripts` (finishing what #416 started); the 57 `dangerouslySetInnerHTML` uses reviewed and moved to the sandboxed preview or a sanitiser | F7 | Free |
| **S8** | **Frontend security headers** through a CloudFront response-headers policy for the app: CSP, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `X-Content-Type-Options`. The CSP starts in report-only mode for a week, then is enforced | F15 | Free |
| **S9** | **Least-privilege IAM pass:** after each table moves, its Lambdas' policies list only the new table and the indexes they use; `Scan` removed except for named maintenance jobs; SES send limited to the verified identities; `Resource = "*"` kept only where AWS allows nothing narrower, each with a comment | F8 | Free |
| **S10** | **Audit log:** an append-only `audit-log` table, written by the data-access module for approve, reject, submit, publish, delete, send, cancel, role changes and sender-identity changes. It records who (from the token), what, when, the record ID and the request ID. No content and no secrets. It has a TTL set by compliance. Admins can read it; nobody can edit it | F13 | Small |
| **S11** | **Pipeline checks** in `ci.yml`: `pip-audit` and `npm audit` (high and critical fail the build); secret scanning (`gitleaks`); static analysis (`bandit` for Python, CodeQL for JS); Dependabot for weekly updates; actions pinned to commit SHAs | F16 | Free |
| **S12** | **Prod CORS** set to the real app origin only, never `*` | F6 | Free |
| **S13** | **Email authentication:** DKIM, SPF and DMARC for the sending domain (DMARC starting at `p=none` with reports, then `quarantine`); an SES configuration set for bounce and complaint tracking | F17 | Free |
| **S14** | **Encryption decision:** keep AWS-owned keys, or use a customer-managed KMS key for the tables holding personal data (`master-user-database`, the outcome tables, `audit-log`) | F14 | About US$1 per key per month plus request fees, if chosen |
| **S15** | **Security tests:** a route × role matrix (each role allowed or refused on every route); forged `actor` / `role` ignored; someone else's draft unreadable; throttling triggers; public routes return nothing personal; uploads over the limit refused. These run in CI next to the contract tests (G4) | All | Free |

### 11.4 How it fits the migration

| When | Security PRs | Why then |
|---|---|---|
| Now, before step 1 (with G2–G7) | S1, S2, S3, S11, S12 | Independent of the tables; they reduce risk at once and cost nothing |
| With G3 (data-access module) | S4, S10 | The module is the one place every read and write goes through, so identity, permissions and the audit log belong in it from the start |
| With each table step (1–7) | S7 (for that table's HTML), S9 (for that table's Lambdas) | HTML moves to S3 and the Lambdas are rewritten in that step anyway |
| In parallel, as soon as Phase 7 restarts | S5, then S6 and S8 | S5 needs the Entra app registration; S6 and S8 are best enabled once the app sends real tokens |
| Before go-live | S13, S14 decision, S15 complete, §11.5 pack | Approval evidence |

The whole migration can run without S5. **Going live company-wide can't:**
until S5 is in, prod stays limited to test users, and S6 limits the API to
corporate IP ranges.

### 11.5 What the security approval will ask for

To be prepared as `docs/security/` alongside the PRs:

- **Architecture and data-flow diagram:** what talks to what, where personal data
  goes (the V2 §2 diagrams, updated).
- **Data classification:** each table and S3 folder marked as public, internal or
  personal; where personal data lives; retention for each.
- **Threat model:** the F-list above, kept up to date, with the fix and its PR for
  each.
- **Access model:** roles, what each may do (the S4 table), how roles are granted
  in Entra, and who can reach AWS.
- **Logging and audit:** what is logged, where, for how long, who can read it.
- **Backups and recovery:** PITR, deletion protection, S3 versioning, and the
  rollback for each migration step (§1).
- **Incident response:** who is told, how a campaign is stopped, how a tracking
  token or a sender identity is revoked.
- **Test evidence:** the S15 results, and a penetration test by the security
  team before go-live.

### 11.6 Still open (security)

| Item | Owner |
|---|---|
| Restart Phase 7 (Entra ID) now, as part of this work (D8: identity and roles from Entra, in prod) | product + team |
| WAF agreed (D10); whether admin routes are limited to corporate IPs in prod (they are in the sandbox, D9) | team + security |
| Customer-managed KMS keys or AWS-owned keys (S14) | security |
| Audit log and outcome retention periods | compliance |
| Where the app's frontend is hosted today, and its headers (F15) | to check |
| Account-level S3 public access block (F10) and the sending domain's DKIM/SPF/DMARC (F17) | to check in the AWS console |

### 11.7 Decisions taken (security)

| # | Decision |
|---|---|
| D8 | **Identity and roles come from the company directory (Microsoft Entra ID).** Role-based access is managed there: people are given app roles (or security groups) in Entra, and the app trusts only what the signed-in token says |
| D9 | **That applies to prod.** The sandbox (`free`) keeps today's sign-in for testing, behind an environment flag that is off in prod. The sandbox holds only test data and test users, and the WAF limits it to corporate IP ranges |
| D10 | **API authentication with a JWT authorizer**, rate limiting, WAF and S3 hardening are agreed, together with the rest of §11.3 |

### 11.8 Role-based access at the API

**Can the API itself allow or refuse a route based on the person's role?** Yes.
It can be done at three levels, and the recommendation is to use the first two
together.

| Level | How | What it gives | Cost |
|---|---|---|---|
| **1. Who can get a token at all** | In Entra, the app's enterprise application is set to "assignment required", and only people or groups given an app role (Admin, Campaign Manager, Campaign Creator, Approver, Employee …) can sign in to it | Someone with no role never gets a token, so they can't call any protected route | Free |
| **2. The gateway checks the token on every protected route** | API Gateway's built-in **JWT authorizer** checks the token's signature, issuer (our Entra tenant), audience (our app) and expiry before the Lambda runs. Each route can also require a **scope**; the JWT authorizer compares route scopes with the token's `scp` claim. Routes are grouped (read, author, approve, admin) and each group gets one scope | No valid token means a `401` from the gateway, and the Lambda never runs. The wrong scope means a `403` | Free |
| **3. The Lambda checks the role for the exact action** | The data-access module reads the `roles` claim and checks the permission table (S4) for this action on this record, e.g. "an Approver can approve, but not their own campaign" or "only the owner can read this draft" | Rules that depend on the record, which the gateway can't know | Free |

**Why not roles only at the gateway?** Entra puts app roles in the `roles`
claim, while the JWT authorizer only matches route requirements against scopes
(`scp`). There are two ways to do it purely at the gateway:

- define one scope per role group, or
- add a small Lambda authorizer that reads `roles` and decides per route. Its
  answer can be cached for a few minutes. It costs one extra Lambda call per
  uncached request and a few milliseconds.

Neither can check record-level rules (owner, own campaign), so level 3 is
needed anyway. The recommendation is levels 1 and 2 at the gateway, level 3
in the code.

**The route groups** (exact list to be fixed in the S5 PR):

| Group | Examples | Roles |
|---|---|---|
| Public (no token) | `/track/*`, `/ack/*`, `/compromise`, the landing page after a click, legal pages | anyone, rate-limited (§11.8.1) |
| Read | galleries, catalogues, My Space, leaderboard | every signed-in role |
| Author | create, save, publish and clone scenarios, landing pages and templates; create campaigns | Campaign Creator, Campaign Manager, Admin |
| Approve | approve or reject campaigns and roll-outs | Approver, Campaign Manager, Admin |
| Admin | users, user lists, sender identities, gamification rules, audit log | Admin |

#### 11.8.1 Rate limits

API Gateway throttling applies to the whole stage or route, for all callers
together; it protects the backend. Limits **per caller** (one IP or one user)
come from WAF rate-based rules. Both are used. The starting values below are
to be tuned from two weeks of real traffic.

| Where | Limit (starting value) | Applies to |
|---|---|---|
| API stage default | burst 200, steady 100 requests per second | every route not listed below |
| Tracking routes (`/track/*`, `/ack/*`, `/compromise`) | burst 100, steady 50 per second | all callers together; sized for a campaign's click peak |
| Upload-URL and send routes | burst 10, steady 5 per second | all callers together |
| WAF, per IP, all routes | 2,000 requests per 5 minutes | each source IP; over the limit is blocked for the rest of the window |
| WAF, per IP, tracking routes | 300 requests per 5 minutes | each source IP; stops scripted clicking from one address |
| WAF, per IP, sign-in and admin routes | 300 requests per 5 minutes | each source IP |

A caller over a gateway limit gets `429 Too Many Requests`; the frontend
already retries reads, and shows "Too many requests, try again in a minute"
for writes. Corporate proxies can put many people behind one IP; if that shows
up in the WAF logs, the corporate ranges get a higher limit.

### 11.9 S3 hardening

This applies to every bucket: the assets bucket, the upload bucket and the
Terraform state bucket.

| # | Control | How |
|---|---|---|
| 1 | **Block all public access** | `aws_s3_bucket_public_access_block` on every bucket (all four settings on), and the same at account level |
| 2 | **No ACLs** | Object ownership "bucket owner enforced", so access is decided only by policies |
| 3 | **TLS only** | The bucket policy denies any request where `aws:SecureTransport` is false |
| 4 | **Reads only through CloudFront** | The bucket policy allows `GetObject` only to the app's CloudFront distribution (OAC, already in place) and to the Lambdas that need it. CloudFront serves only the listed paths (`/media/*`, `/covers/*`, `/scorm/*`) |
| 5 | **Writes and deletes only by named roles** | The bucket policy denies `PutObject` and `DeleteObject` to every principal except the Lambda roles that write each folder, and the sweep (§3) |
| 6 | **Per-folder Lambda permissions** | Each Lambda's IAM policy lists only its own folders (e.g. reference-api: `media/*`, `covers/*`; package-extract: `scorm/*`, `packages/*`), never the whole bucket |
| 7 | **Encryption at rest** | Default encryption stays on (SSE-S3), with a customer-managed KMS key and an S3 bucket key if S14 chooses KMS |
| 8 | **Uploads only through short-lived presigned POST** | Expires in 5 minutes. The server fixes the key prefix, so a client can't choose where a file goes. Conditions: `content-length-range` (images 5 MB, CSV 10 MB, packages 500 MB, to confirm) and an exact `Content-Type`. The presigned PUTs used today for packages and CSVs are replaced |
| 9 | **Uploads land in a quarantine folder** | Uploads go to `incoming/`, are checked (type, size, malware scan, safe unpacking), and only then are moved to their real folder. A file that fails is deleted and the event is logged |
| 10 | **Malware scanning** | Amazon GuardDuty Malware Protection for S3 on `incoming/` (cost per GB scanned, §11.10) |
| 11 | **Safe unpacking** (`package-extract`) | Reject entries with absolute paths or `..` (zip-slip); cap the total unpacked size and number of files (zip bomb); allow only the file types a SCORM or HTML5 package needs |
| 12 | **Versioning and recovery** | Versioning on; old versions expire after 30 days (G6), so a bad overwrite or sweep can be undone within that time |
| 13 | **Lifecycle tidy-up** | Abort incomplete multipart uploads after 1 day; delete leftovers in `incoming/` after 1 day; report files expire per the retention set by compliance |
| 14 | **CORS on the bucket** | Only the app's origin, only `POST` for uploads, and nothing else |
| 15 | **Access logging** | S3 server access logs to a separate log bucket that only security can read, with 90-day retention |
| 16 | **Watch for mistakes** | IAM Access Analyzer (free) flags any bucket that becomes public or shared outside the account; an alarm on it |
| 17 | **Terraform state bucket** | The same controls, plus readable and writable only by the Terraform roles; state never holds secrets (none are stored today) |

### 11.10 Cost summary

These are approximate monthly figures for today's scale, to be confirmed
against AWS pricing for `ap-south-1` (CloudFront and WAF are billed globally)
before approval. Everything not listed here is free or within the free tier.

| Item | Basis | About per month |
|---|---|---|
| WAF web ACL | US$5 per ACL | US$5 |
| WAF rules | about US$1 per rule or managed rule group (core, known bad inputs, IP reputation, 3 rate rules) | US$6 |
| WAF requests | US$0.60 per million requests | under US$1 |
| CloudWatch logs (API access logs, longer Lambda retention) | about US$0.50–0.70 per GB ingested, plus storage | US$1–3 |
| S3 access logs and old versions (30 days) | storage | under US$1 |
| GuardDuty malware scanning of uploads | per GB scanned (packages are the bulk) | US$1–2 |
| Audit-log table | on-demand DynamoDB | under US$1 |
| **Subtotal (agreed items)** | | **about US$15–20** |
| KMS customer-managed keys, if S14 chooses them | US$1 per key, plus US$0.03 per 10,000 requests | US$3–5 extra |
| Lambda authorizer, only if gateway-only role checks are chosen (§11.8) | per uncached request | under US$1 extra |

The free items: JWT authorizer, API throttling, Entra app roles, IAM changes,
public access blocks, bucket policies, Access Analyzer, the CI checks
(GitHub-hosted), and the security tests.
