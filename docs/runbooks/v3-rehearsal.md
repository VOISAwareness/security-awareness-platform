# V3 rehearsal in the sandbox: create, copy, switch, retire

How today's tables are replaced by the V3 ones **without the app noticing**.
The plan and the reasons are in `docs/database-v3-migration.md` (§1 Path B, §3,
§8) and `docs/database-v3-migration-decisions.md` (M1-M21). This page is the
order to do things in, who does each one, and when it is safe to go on.

**Why there is a copy at all.** DynamoDB can't rename a table or change its
key, and Terraform can't either. "Replace" therefore always means: create the
new table, copy, switch, and only then retire the old one. Nothing here
deletes data automatically.

| | Phase | Who | Users affected? | Reversible? |
|---|---|---|---|---|
| 1 | Create the 26 empty V3 tables | you (Terraform workflow) | No | Not by Terraform (deletion protection, M20) |
| 2 | Copy and convert today's data into them | you (CloudShell) | No: the copy only reads today's tables | Yes: re-run any time |
| 3 | Check the copy | you and Claude | No | n/a |
| 4 | Switch one table at a time | one PR per table, reviewed | Only that table's screens, during the switch | Yes: point the variable back |
| 5 | Retire today's tables, about 2 weeks later | you, from a terminal | No, if phase 4 was watched | **No.** Final export first |

Phases 1 to 3 are the rehearsal. After them nothing is switched and the app
behaves exactly as today.

---

## Phase 1: create the V3 tables

1. Merge the PR that sets `v3_tables = true` in `infra/terraform/environments/free.tfvars`.
2. Actions → **Terraform** → Run workflow on `main`, `plan`.
3. The plan must say **`Plan: 26 to add, 0 to change, 0 to destroy`**, and every
   added resource must be an `aws_dynamodb_table.v3[...]` named
   `security-awareness-poc-v3-<table>` (plus the `v3_table_prefix` output).
   Anything else: stop and ask.
4. Run the workflow with `apply`. It re-plans and refuses a destroy.

Cost: the tables are on-demand and empty, so nothing is billed for them until
data arrives (M21).

## Phase 2: copy and convert

In **AWS CloudShell, sandbox account (798299234472), ap-south-1.** The script
only needs boto3, which CloudShell has.

1. Upload `backend/migration/copy_convert.py` (Actions → Upload file).
2. **Dry run first.** It reads and converts, writes nothing:
   ```bash
   python3 copy_convert.py --source-prefix security-awareness-poc \
     --target-prefix security-awareness-poc-v3 \
     --target-bucket security-awareness-poc-satyajit-2026 \
     --dry-run --out v3-copy-dry
   ```
3. Read `v3-copy-dry.md`. Expect:
   - **Failed: 0** for every table, and **Keys match: yes** for every table;
   - skips as decided in M1-M3: 14 results with no campaign, 2 results with no
     email, 3 scenarios with odd IDs (`fwf`, `hhgh`, `nmnm2`);
   - merges as decided in M6: 3 duplicate results in `CMP-POC-001`.
4. **Then the real copy**, the same command without `--dry-run` and with
   `--out v3-copy`. No domain rewrite is needed here: the sandbox keeps the same
   CloudFront domain.
5. Download `v3-copy.md` and send it to Claude. Don't commit it to git.

**A long run: use `nohup`, and `--resume` if it is cut off.** The real copy
writes about 30,000 rows. Run it in the background, with a log, and watch the log:

```bash
nohup python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket security-awareness-poc-satyajit-2026 --out v3-copy > v3-copy.log 2>&1 &
tail -n 5 v3-copy.log
```

The log gets a progress line every 500 rows (`<table>: <done>/<total>`); the
report follows at the end. It writes 8 rows at once (`--workers`), retries a
credentials or connection failure, and times out a dead connection. If
CloudShell closes anyway, run the same command again **with `--resume`**: a row
already in the V3 table is left alone, without a write, and the run carries on
with what is missing. (Without `--resume` a repeat walks every row again, one
conditional write each, and refreshes unedited copied rows from the source: the
right thing for the top-up just before a switch, slow for a restart. With
`--resume` the report has an "Already there" column.)

The copy is safe to repeat. A row someone changed in a V3 table afterwards is
kept, not overwritten (M8). `scenario-drafts` are not converted yet (M15), and
`insights-summaries`, `stats-daily` and `people-snapshots` are rebuilt (M12).
`settings` (other than the counters) and `notification-reads` are copied
unchanged (M30).

## Phase 3: check

- Every row count in the report matches the dry run.
- Spot check: open a copied scenario and a campaign in the AWS console and
  compare with the old row.
- If a table shows failed rows, fix the cause and re-run. Do not go to phase 4
  with failures.

## Phase 4: switch, one table at a time (separate PRs)

Track each move in `docs/v3-wiring-status.md`: which Lambdas, streams and
policies still use today's tables. Only `events`, `settings` and
`notification-reads` keep their row shape, so for every other table the
Lambda's code changes first and the variable second.

Each switch is its own small PR, reviewed and merged on its own (decision D7).
The order is §3 of the migration runbook. Each PR must:

1. **Change the Lambda code, not the screens.** The API keeps its current
   response shape, so the frontend needs no change. A contract test against the
   old response shape is part of the PR.
2. **Deploy the code still pointed at the old table** (the `<NAME>_TABLE`
   variable from G2). Nothing changes for users yet.
3. **Top up the copy** just before the switch (re-run phase 2). It is idempotent.
4. **Rows written while it runs must not be lost.** Rarely written tables
   (landing pages, training content, senders, gamification rules): pause
   authoring of that one table for the few minutes the switch takes, with a
   banner. Always written tables (results, users, points, assignments): the
   Lambda writes to **both** tables for the switch window.
5. **Switch:** change that table's variable in Terraform (plan, then apply).
   Check the screens.
6. **Watch for 48 hours:** alarms and logs. For always-written tables the double
   write continues for the whole watch, so rolling back loses nothing.

**Rollback at any point in phase 4:** point the variable back at the old table
(plan, then apply). The old table is still complete.

## Phase 5: retire today's tables (not before 2 weeks of a clean watch)

This is the only irreversible step.

1. Export the old table to S3 as a final backup.
2. Remove it from Terraform with `allow_destroy` ticked, per `AGENTS.md` §6.
3. The Terraform role can never delete tables (`NeverDeleteData`), and the
   tables have deletion protection, so the deletion itself is a deliberate
   step from a terminal with an admin role. That is intended.

One table at a time, and only after the export is checked.
