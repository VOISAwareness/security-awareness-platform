# Switching people to the V3 table (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for people (decision M28).
Tracked in `docs/v3-wiring-status.md`.

## What the flip changes

With `people_model = "v3"`, every Lambda that reads people reads the V3
`master-user-database` instead of today's `users` table:

- reference-api: the people directory and its search, the recipient pickers,
  the login picker, `POST /users/lookup`, and the names and departments on
  the bell, the Leaderboard and My Training;
- campaigns-api: a recipient's department and country in a campaign's results;
- tracking and tracking-worker: a person's department and country on the
  training a click or an acknowledgement assigns;
- insights-api, insights-builder and insights-summarise: names and
  departments.

Each one **answers in today's shape**: the same routes, fields and logic. So
the frontend doesn't change and needs no rebuild. Nothing in the app writes
people, so there is nothing to pause, and backing out loses nothing.

What stays on today's tables: everything else, including user lists and
their members (they move with the lists switch).

## Before the flip

1. Merge the people PR. With the setting off, the Terraform plan shows:
   - the V3 `master-user-database` **updated in place**, adding
     `directory-index`;
   - the readers' code and policies changing;
   - **0 to destroy**.

   Apply it. DynamoDB builds the new index in the background. The table's
   index list in the AWS console shows it as *Active* when it is done.
2. Re-run the copy for the sandbox **without `--resume`** (M28), so every
   person has `directory`, `nameKey` and `searchText`:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show `users` with no failed rows other than people
   without an email (M2).
3. If anyone has run `backfill_user_directory.py` or a seed script since the
   copy, run the copy again: those scripts write today's table only.

## The flip

1. A small PR: `people_model = "v3"` in
   `infra/terraform/environments/free.tfvars`.
2. Actions → Terraform → **plan**. Expect seven Lambdas' environments
   changing (`PEOPLE_MODEL`, `V3_TABLE_PREFIX`): reference-api,
   campaigns-api, tracking, tracking-worker, insights-api, insights-builder
   and insights-summarise. Expect **0 to destroy**. Anything else: stop.
3. **Apply.** reference-api keeps its list of people for up to five minutes.

## Check after the flip (about 10 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Login | open the profile picker for each role | the same people as before |
| People directory | scroll to the end | everyone, A to Z, no repeats |
| People directory | search for part of a name, an email, a department | the same matches as before |
| Start Campaign → recipients | pick people by search | found; their departments show |
| A campaign's results | open one sent earlier | departments and countries as before |
| Leaderboard, Insights | open them | names and departments as before |
| Bell, My Training | as a learner | names as before |
| A phishing test to yourself | click it | the training is assigned, with your department |

If a step fails, note it with the time and send it to Claude. CloudWatch logs
for each Lambda have one line per step, with IDs and no content.

## Back out (minutes)

Set `people_model = ""`, merge, plan (the variables go, 0 to destroy),
apply. The Lambdas read today's users table again. Nothing is lost: the app
writes no people.
