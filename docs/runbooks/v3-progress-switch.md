# Switching assignments, points and rules to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for training assignments, the
points ledger and the gamification rules (decisions M31, M32). Tracked in
`docs/v3-wiring-status.md`.

## What the flip changes

With `progress_model = "v3"`, these Lambdas use the V3 tables
`training-assignments`, `points-ledger` and `gamification-rules` instead of
today's tables of the same names:

- reference-api: My Training (enrol, progress, packages, the quiz), the
  training report and a path's assignments, the Leaderboard and a person's
  standing, the Gamification screen, and the bell's achievements and path
  notes;
- campaigns-api: whether each click's training was completed;
- tracking and tracking-worker: the training a click or an acknowledgement
  assigns;
- points-engine: each scored action's ledger entry and total, and the
  points each action is worth;
- insights-api, insights-builder and insights-summarise: assignments, the
  ledger's totals and the rules.

Each one **answers in today's shape**: the same routes, fields and logic. So
the frontend doesn't change and needs no rebuild.

What stays on today's tables: the `events` table (points-engine's trigger
stays on today's events stream; events move with campaigns), and everything
else.

## Before the flip

1. Merge progress (a) (#467) and progress (b). With the setting off, the
   Terraform plan shows the Lambdas' code and policies changing, and
   **0 to destroy**. No environment changes.
2. Deploy: tracking ships through `deploy-lambda.yml`. Check that its run
   after the merge is green, so its zip carries `v3_progress.py`.
3. Re-run the copy for the sandbox **without `--resume`** (M31, M32), so
   assignments and ledger rows keep their own fields and the rules row has
   `legacyRules`:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show `training-assignments`, `points-ledger` and
   `gamification-rules` with no failed rows.
4. **Quiet period for the few minutes of the switch:**
   - no campaign or roll-out sending, and no one clicking a test email;
   - no training being taken;
   - no Gamification edits.

   A point scored, or a quiz passed, between the copy and the flip would
   stay on today's tables only.

## The flip

1. A small PR: `progress_model = "v3"` in
   `infra/terraform/environments/free.tfvars`.
2. Actions → Terraform → **plan**. Expect eight Lambdas' environments
   changing (`PROGRESS_MODEL`, `V3_TABLE_PREFIX`): reference-api,
   campaigns-api, tracking, tracking-worker, points-engine, insights-api,
   insights-builder and insights-summarise. Expect **0 to destroy**.
   Anything else: stop.
3. **Apply.** The Leaderboard is cached for up to a minute, points-engine's
   rules for a few minutes, and the training report briefly.

## Check after the flip (about 15 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Gamification Engine | open it | the same points, with who changed each and when |
| Gamification Engine | change one rule's points | saved; your name and today's date on it |
| Leaderboard | open it, and your own standing | the same totals and ranks as before |
| My Training | as a learner with assignments | the same paths, progress and results |
| My Training | enrol in a path, watch its video, take the quiz | enrolled; progress saved; the result shown and the path completed |
| Training report | open it, and one path's assignments | everyone's, as before, plus the new one |
| A test campaign with training to yourself | click it | the training is assigned; the click costs the rule's points |
| Leaderboard | after the click | your total moved by those points |
| A campaign's results | open it | "trained" as before |
| Insights | open it | the training and points figures as before |

If a step fails, note it with the time and send it to Claude. CloudWatch logs
for each Lambda have one line per step, with IDs and no content.

## Back out (minutes)

Set `progress_model = ""`, merge, plan (the variables go, 0 to destroy),
apply. The Lambdas use today's tables again.

**Caveat:** anything written while V3 was on exists only in the V3 tables.
That includes enrolments, progress, quiz results, assignments from clicks,
points and rule edits. Today's tables never saw them, so people's totals and
training would step back to the moment of the flip. In the sandbox that's
acceptable. Before doing this anywhere that matters, decide whether those
rows need copying back.
