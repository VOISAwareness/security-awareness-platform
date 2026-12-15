# Sanity check and clean-up after the V3 switch

What is left to do in the sandbox now that every switch is on, how we keep a
copy of everything before deleting anything, and the checks that say the
platform is healthy on V3 alone.

| | |
|---|---|
| Status | **Proposal, 15 Dec 2026.** Nothing here is built or run yet |
| Builds on | `docs/v3-wiring-status.md` (what moved, and the end-of-migration checklist), `docs/database-v3-migration.md` (§3 step 9: clean-up), `docs/runbooks/v3-rehearsal.md` (phase 5: retire today's tables) |
| Related | `docs/cloudformation-migration-plan.md`: the Vodafone account is built with CloudFormation, V3 only. Step 2 below is a gate for that deploy |
| Who deletes data | **A person, never a script or a pipeline.** Everything automated here is read-only or writes copies |

## 1. Where we are (14 Dec 2026)

- All four switch rounds are applied and checked in the sandbox:
  - round 1, content (#477, `.env` #478);
  - round 2, training, people, lists, progress, settings (#479);
  - round 3, announcements (#480);
  - round 4a, the V3 stream triggers (#481);
  - round 4b, campaigns, results and events (#482).
- The Insights summaries were rebuilt with the backfill script (`--write`).
- The 27 V3 tables (`security-awareness-poc-v3-*`) hold the live data.
- Today's 25 tables still exist. They are no longer written by any screen,
  but some code can still **read** them (§2).
- Point-in-time recovery is off in the sandbox (`table_backups = false`), so
  DynamoDB's own export to S3 is not available. The copy in §3.1 is a script
  that reads each table.
- Deletion protection is on for every table, and the Terraform role can't
  delete a table or the bucket (its `NeverDeleteData` deny). That stays.

## 2. What still touches today's tables with every switch on

Found by reading the code on `main` at #482. Each one is fixed by a code PR
before any table is retired.

| # | Where | What it does | Fix |
|---|---|---|---|
| L1 | `backend/points-engine/lambda_function.py`, `campaign_result()` | An event without an email (written before the switch) looks up the result in today's `recipients` table by `recipientId` | Remove once the old `events` stream trigger has drained (§3.3): no event without an email arrives after that |
| L2 | `backend/shared/v3_outcomes.py`, `find()` | If the token isn't in `campaign-outcome`, it queries today's `recipients` table for an **announcement** row. Used by tracking (the "I've read this" link) and announcement-feedback (SES events) | Look in `announcement-outcome` instead of today's table. Announcements are on V3 since round 3, so new rows are already there; only links in emails sent before round 3 would miss, and they are sandbox tests |
| L3 | `infra/terraform/insights_api.tf`, `insights_builder.tf`, `insights_summaries.tf` | `SUMMARIES_TABLE` is set to today's `insights-summaries` table, so the Insights summaries are read and written there, not in V3's | Point `SUMMARIES_TABLE` at `v3-insights-summaries` (or drop it and let `table_name("insights-summaries")` with `V3_TABLE_PREFIX` pick the V3 table); run the backfill once more with `--write` against the V3 table |
| L4 | `backend/reference-api/lambda_function.py`, `GET /campaigns-catalog` | Reads today's `campaigns-catalog`. No screen calls it (D6: the table is dropped) | Remove the route, its cache entry and its API Gateway route |
| L5 | The two old stream triggers: `aws_lambda_event_source_mapping.points_engine` (today's `events`) and `.insights_summarise` (today's `recipients`) | Left on so anything written just before the switch is processed | Remove them in Terraform after the drain check (§3.3) |
| L6 | Environment variables and IAM | Every Lambda still has its old `<NAME>_TABLE` variables and grants on today's table ARNs, as the fallback when a switch is off | Remove in the retirement PR (§3.4), after which the switches can only be "v3" |

**Update, 15 Dec 2026 (CloudFormation account).** The new account has none of today's
tables, so its templates set `LEGACY_TABLES=off` and the code that only exists to
read them is skipped: L1 (points-engine skips an event without an email), L2
(`find()` answers "not found" for an unknown token instead of querying a missing
table: without this a bad tracking link was an error, not a 404) and L4
(`GET /campaigns-catalog` answers an empty list). L3 is already V3's table in the
templates (`SUMMARIES_TABLE: insights-summaries`), and L5 and L6 do not exist there.
Tests: `tests/test_legacy_tables_off.py`. In the sandbox the variable is unset, so
nothing changes until §3.2 and §3.4 remove the fallbacks for good.

The `*_model` switches themselves stay in the code until §3.4. Removing them is
a separate tidy-up once today's tables are gone, so a revert stays one variable
until then.

## 3. The proposed system

Five steps, in order. Each step is its own PR (or its own console action) and
can be stopped or reverted on its own.

### 3.1 Archive: a copy of every table in S3, with a restore

A new read-only script, `backend/seed-data/archive_tables.py`.

**What it copies:** all 52 tables, today's 25 and V3's 27, so whatever we
delete later, and whatever state V3 is in today, can be brought back.

**Where:** the assets bucket, under a folder of its own:

```
archive/<YYYY-MM-DD>/<table-name>.jsonl.gz      one DynamoDB-typed JSON item per line
archive/<YYYY-MM-DD>/<table-name>.schema.json   keys, indexes, billing, stream setting
archive/<YYYY-MM-DD>/manifest.json              per table: item count, bytes, SHA-256 of the file, start and end time
```

- **DynamoDB-typed JSON** (`{"S": "..."}`, `{"N": "..."}`), as `boto3`'s
  low-level client returns it, so numbers, sets and binary values come back
  exactly.
- **Schema file**, so a table can be recreated even after it is deleted.
- **Manifest**, written last: an archive without one is incomplete. The
  counts are what the person checks before deleting a table (§3.4).

**How it reads:** `Scan` with pagination, `ConsistentRead`, at a modest
page size so it doesn't throttle the live tables. It never writes to a table.
It refuses to overwrite an existing `archive/<date>/` folder.

**Options:**

| Flag | What |
|---|---|
| `--prefix security-awareness-poc` | Which tables: every table whose name starts with it |
| `--bucket <assets bucket>` | Where to write |
| `--only <table>[,<table>]` | A subset, for a re-run |
| `--dry-run` (default) | List the tables and their approximate item counts; write nothing |
| `--write` | Write the archive |
| `--verify <date>` | Re-read each file, check its SHA-256 and line count against the manifest |
| `--restore <date> --table <name> --into <new table name>` | Create a **new** table from the schema file and load the items with `BatchWriteItem`. Refuses an existing table name: a restore never overwrites |
| `--load-into-existing <date> --table <name> --into <table>` | Load the items into a table that already exists **and is empty** (a table created by CloudFormation in a new account). Refuses a table that holds any item |

**What it needs:** the person's own signed-in session (`aws sso login`), with
`dynamodb:Scan`, `DescribeTable` and `s3:PutObject` on `archive/*`. No new
IAM role and no change to the Lambdas.

**How long we keep it:** the archive folder stays until the Vodafone move is
done and checked. S3 versioning is on (G6), so a file deleted by mistake is
still recoverable for 30 days.

**Tests:** moto, as for the other seed scripts: archive → verify → restore into
a new table gives the same items; a missing manifest or a changed file fails
`--verify`; `--restore` refuses an existing table; nothing is written without
`--write`.

**Also copied:** the S3 content itself is already versioned. The archive
script prints the object count and size per top-level folder in the manifest,
so the restore check can compare.

### 3.2 V3 only: prove nothing needs today's tables

1. **A new test**, `backend/tests/test_v3_only.py`: with every `*_MODEL=v3`
   and every old `<NAME>_TABLE` variable pointing at a name that doesn't
   exist, import each Lambda and run its main paths with moto. Any read of
   today's tables fails the test. It is the same check the CloudFormation
   templates make by setting old names to `<prefix>-retired-*`.
2. **Code PR** for L1 (after §3.3), L2, L3 and L4.
3. **Terraform** for L3's variable. Plan: a few Lambda configuration
   changes, 0 to destroy.

This step is also the gate for the CloudFormation deploy: the Vodafone
account has no old tables at all.

### 3.3 Drain and remove the old stream triggers

1. **Check they are idle.** In CloudWatch, for points-engine and
   insights-summarise, the old mappings' `IteratorAge` is 0 and no invocation
   came from them for 24 hours. Today's `events` and `recipients` tables get
   no new writes (their `ConsumedWriteCapacityUnits` stays at 0).
2. **Terraform PR** removing `aws_lambda_event_source_mapping.points_engine`
   and `.insights_summarise` (and the `campaigns_v3_streams` switch becomes
   always on). Plan: 2 to destroy, the two mappings only. This is one of the
   rare plans where a destroy is intended: check that the two lines are the
   only ones.
3. Then L1's fallback can be removed (in the §3.2 code PR or right after it).

### 3.4 Retire today's tables

1. **Run the archive** (§3.1) with `--write`, then `--verify`. Keep the
   manifest open.
2. **Terraform PR:**
   - a `removed { from = aws_dynamodb_table.<name>  lifecycle { destroy = false } }`
     block for each of today's 25 tables, so Terraform forgets them without
     deleting them;
   - remove the old `<NAME>_TABLE` variables and the IAM grants on today's
     ARNs (L6);
   - remove the `*_model` fallbacks from `table_env.tf`: every Lambda gets only
     V3 names.

   Plan: 0 to add, N to change (Lambda configuration and IAM policies),
   **0 to destroy**. The tables stay in AWS, untouched.
3. **Run the full sanity check** (§4) against V3 alone, with today's tables
   still in AWS but no longer reachable by the Lambdas (no grant).
4. **Wait a week** of normal use.
5. **Delete the tables, by a person, in the console**, one at a time:
   - check the archive manifest's item count matches the table's item count
     on the console;
   - turn off deletion protection on that table;
   - delete it, with "Create a backup before deleting" left off (the archive
     is the copy).

**Today's tables and what happens to each:**

| Today's table | V3 table | Action |
|---|---|---|
| scenarios | v3-scenarios | Archive, retire, delete |
| landing-pages | v3-landing-page-catalogue | Archive, retire, delete |
| scenario-drafts | v3-scenario-drafts | Archive, retire, delete |
| announcements | v3-announcement-templates, v3-announcement-rollout | Archive, retire, delete |
| training-paths, -videos, -quizzes, -certificates, -packages | v3- same names | Archive, retire, delete (5 tables) |
| training-assignments | v3-training-assignments | Archive, retire, delete |
| users | v3-master-user-database | Archive, retire, delete |
| user-lists | v3-userlists-data | Archive, retire, delete |
| user-list-members | v3-userlists-recipient-wise | Archive, retire, delete |
| sender-identities | v3-sender-identities | Archive, retire, delete |
| points-ledger | v3-points-ledger | Archive, retire, delete |
| gamification-rules | v3-gamification-rules | Archive, retire, delete |
| settings | v3-settings | Archive, retire, delete |
| notification-reads | v3-notification-reads | Archive, retire, delete |
| campaigns | v3-campaigns | Archive, retire, delete |
| recipients | v3-campaign-outcome, v3-announcement-outcome | Archive, retire, delete (after §3.3) |
| events | v3-events | Archive, retire, delete (after §3.3) |
| insights-summaries | v3-insights-summaries | After L3 and the backfill on V3: archive, retire, delete |
| stats-daily, people-snapshots | v3- same names | Rebuilt by the builders on V3; archive, retire, delete |
| campaigns-catalog | dropped (D6) | After L4: archive, retire, delete |

That is 25 tables.

### 3.5 Sandbox clean-up beyond the tables

Each item is listed first, then removed in a PR (or by a person, for data):

- **S3:** objects under the old HTML locations that V3 replaced (inline HTML
  is in the old rows, so there may be none); the `#backfill` marker and
  similar one-off rows; old migration dry-run reports if any were saved in the
  bucket. List with `aws s3 ls --recursive --summarize` per folder first.
- **Lambda versions:** each publish keeps a numbered version; the `live`
  alias points at one. Old versions only clutter the console.
  Leave them, or prune with a script that never
  touches the alias's version.
- **CloudWatch log groups:** set a retention (for example 30 days) on any
  group without one, in Terraform.
- **IAM:** after §3.4, check that no policy names a retired table
  (`aws iam get-role-policy` for each Lambda role; the sanity script does it).
- **Seed and migration scripts:** keep `backend/migration/copy_convert.py` until
  the Vodafone move is done (it moves the data there, §6 of the
  CloudFormation plan); then archive the one-off scripts.
- **Docs:** `docs/v3-wiring-status.md` gets every row ✅ and a pointer here.

## 4. The sanity check

Two parts: a script anyone can run, and a browser pass.

### 4.1 Automated: `backend/seed-data/sanity_check.py` (read-only)

Signed in with the person's own session. It prints one PASS / FAIL line per
check and exits non-zero on any FAIL.

| Area | Check |
|---|---|
| Tables | Every V3 table exists, is ACTIVE, has deletion protection on, and has the indexes in `v3_tables.tf` |
| Tables | No item count is 0 where data is expected (scenarios, campaigns, master-user-database, settings) |
| Lambdas | Every function's environment names only V3 tables (`-v3-` names or tables V3 keeps), and every `*_MODEL` is `v3` |
| Lambdas | The `live` alias exists and points at the latest published version |
| IAM | No Lambda role policy grants a table that isn't V3 |
| Streams | Event source mappings exist only on V3 streams, all Enabled, `IteratorAge` near 0 |
| Queues | `send-chunks` and `tracking-followups` dead-letter queues are empty |
| API Gateway | Every route has an integration whose target alias exists; no route points at removed code; the route count matches Terraform |
| API | `GET` on a fixed list of read routes (scenarios, landing pages, campaigns, users, lists, training paths, insights totals, settings) returns 200 and a non-empty body. GET only: it never creates, sends or changes anything |
| CloudFront | The SCORM and assets paths return 200 for a known object |
| SES | Still in the sandbox (`GetAccount` shows `ProductionAccessEnabled: false`), configuration set present |
| Alarms | No alarm in ALARM state |
| Terraform | `terraform plan` (run by the person, not the script): no changes, 0 to destroy |

### 4.2 Browser pass

The app runs locally (`npm run dev`, `.env` with `VITE_CONTENT_MODEL=v3`).
Write actions are fine in the sandbox, against test data only; sends go only to
verified SES identities.

- [ ] Scenarios: list, open, edit and save (autosave draft appears), publish a
  revision.
- [ ] Landing pages: list, open, edit, preview upload.
- [ ] Announcements: create a template, schedule a roll-out to a test list;
  "I've read this" link marks it read (sending is off in the sandbox: check
  the roll-out row instead of the email).
- [ ] Training: paths, videos, quizzes, certificate view, a package upload.
- [ ] People: directory paging and search, login picker, a person's lookup.
- [ ] Lists: create a list from a CSV, its members page, sender addresses.
- [ ] Campaigns: create, submit, approve, send a `testCampaign` to a verified
  address, open the email, click, submit the landing page (nothing typed is
  stored), report it, hold, resume, cancel.
- [ ] Results: the campaign's results page shows the click and the report.
- [ ] Points: the Leaderboard and My Space show the points for the click and
  the report; Gamification rules load and save.
- [ ] Insights: Big Picture loads from the snapshot, campaign drill-down,
  people view, the summaries.
- [ ] Notifications: the bell shows new items; marking read persists.
- [ ] Settings: Insights targets save and reload.

## 5. Risks and rollback

| Risk | Guard | Rollback |
|---|---|---|
| A Lambda still reads a retired table | §3.2 test; §3.4 step 3 runs with the grants removed but the tables still present | Re-add the grant in Terraform (the table is still there) |
| The archive is incomplete | Manifest written last; `--verify`; the person compares counts before each delete | Re-run with `--only` |
| A table is deleted by mistake | Deletion protection, per-table manual delete, the Terraform deny | `--restore` from the archive into a new table, then point its variable at it |
| An old stream still had records | §3.3 drain check | Re-add the mapping (one Terraform block) |
| A V3 row is wrong and today's row had it right | The archive keeps both; today's tables are only deleted a week after the retirement PR | Restore today's row with `--restore` into a scratch table and copy the item |

## 6. Order of PRs

1. `archive_tables.py` with tests (read-only).
2. The person runs the archive with `--write` and `--verify`.
3. V3-only test plus L2, L3 (code and Terraform), L4.
4. Drain check, then the Terraform PR removing the old triggers, plus L1.
5. Retirement PR (`removed` blocks, variables, IAM; 0 to destroy).
6. `sanity_check.py` with tests; the person runs it and the browser pass.
7. A week later, the person deletes today's tables in the console.
8. Sandbox clean-up items (§3.5).

Steps 1 and 3 are also what the CloudFormation deploy needs before it can
run in the Vodafone account.
