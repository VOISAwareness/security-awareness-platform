# Running the V3 dry-run report

`backend/migration/dry_run_report.py` reads every table in an account and
reports what would not convert cleanly to V3
(`docs/database-v3-migration.md`, G5). It **only reads**: it lists the tables
and scans them, and never writes.

## When

Before the copy-and-convert script is finished, and again just before each
rehearsal, so data problems are fixed in good time and not during the
cut-over.

## How (from AWS CloudShell in the sandbox account)

1. **Use a role that can only read the tables:** `dynamodb:ListTables`,
   `dynamodb:Scan` and `dynamodb:DescribeTable` on `<prefix>-*`.
2. **Get the script** (from a clone of the repository) and install boto3 if
   CloudShell lacks it:
   ```sh
   pip install --user boto3
   ```
3. **Run it:**
   ```sh
   python3 backend/migration/dry_run_report.py \
     --table-prefix security-awareness-poc \
     --old-domain <the sandbox's CloudFront domain> \
     --out v3-dry-run
   ```
   It prints the summary and writes `v3-dry-run.md` and `v3-dry-run.json`.
   The exit code is 1 when there are blockers.

## Reading it

| Level | Meaning | What to do |
|---|---|---|
| blocker | The copy would fail, or two *people* would become one: people sharing an email, a user without an email, rows without their key, an ID counter behind its highest ID | Fix in the sandbox, or agree a rule, before the copy |
| fix | The copy has a rule for it: PascalCase columns, HTML to move to S3, old CloudFront addresses to rewrite, missing names; or it skips or merges the row on purpose: results for a campaign that doesn't exist, results without an email, scenarios with odd IDs, the same person twice in a campaign | Read the message: it says what the copy does. The copy report lists every skipped row (decisions M1-M6) |
| info | Row counts, drafts to move, tables dropped (`campaigns-catalog`) | Nothing |

## Handling the report

The report holds table and column names, record IDs and counts: never an
email address or any content.

It is still the company's data, so **share it with the team directly and
don't commit it to git.** Delete it once the findings are handled.

Why the levels and the skip rules are what they are: `docs/database-v3-migration-decisions.md`.
