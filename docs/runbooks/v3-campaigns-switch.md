# Switching campaigns, their results and events to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for phishing campaigns, their
results and their events (decisions M33-M36). Tracked in
`docs/v3-wiring-status.md`. This is the largest switch: almost every Lambda
reads campaigns, so they all move in one apply.

## What the flip changes

With `campaigns_model = "v3"`, these Lambdas use the V3 tables `campaigns`
(HTML in S3, under `campaign-media/`), `campaign-outcome` and `events`
instead of today's `campaigns`, `recipients` and `events`:

- campaigns-api: the Campaign Hub, the wizard, approval actions, hold,
  resume, cancel, reinvoke, delete, and a campaign's results;
- approval, campaign-reader and campaign-scheduler: submitting, approving
  and rejecting, the email preview, and starting a campaign on time;
- email-sender and send-worker: sending, and each person's result;
- tracking and tracking-worker: opens, clicks, the landing page, compromises
  (never what was typed, as today) and acknowledgements' events;
- report-event and report-pull: reported emails;
- points-engine: the campaign and the person behind each scored action;
- insights-api, insights-builder and insights-summarise: every campaign
  figure;
- reference-api: the scenarios campaigns use, a campaign's title in My
  Training, the bell's campaign notes, and the TRAINED / EVALUATED events.

Each one **answers in today's shape**: the same routes, fields and logic. So
the frontend doesn't change and needs no rebuild.

What stays on today's tables: an announcement's people (`recipients` rows of
kind ANNOUNCEMENT) until the announcements switch, and everything else that
has not moved yet. Today's stream triggers stay too, to drain (below).

## The two streams (M36)

points-engine scores from the events stream; insights-summarise keeps
Insights' summaries from the results stream. Both move to V3's streams:

- A **second trigger** on each V3 stream (`campaigns_v3_streams = true`), in
  its **own apply before the flip**, starting at LATEST. The copy is done by
  then, so no copied event is scored again, and the trigger is in place
  before anything writes a new V3 event or result.
- Today's triggers **stay**, so anything written just before the flip still
  scores. An event without `recipientEmail` (written before the flip) is
  scored from today's row by recipientId.
- The summaries are **rebuilt** keyed by email (V3's key), by the backfill
  with `--v3`. Until its marker is back, Insights reads `campaign-outcome`
  directly.

## Before the flip

1. Merge campaigns (a) to (d). With both settings off the Terraform plan
   shows code, policies and bundled files changing, and **0 to destroy**.
   No environment changes.
2. Deploy: approval, campaign-reader, email-sender, report-event and
   tracking ship through `deploy-lambda.yml`. Check that its run after the
   merge is green, so their zips carry `v3_campaigns.py`, `v3_outcomes.py`
   and `vshield_data.py`.
3. `terraform apply` with the settings still off: V3 `campaigns` gets its
   `status-createdAt-index` (built in the background; wait for ACTIVE in
   the DynamoDB console).
4. **Quiet period, from here to the end of the flip:**
   - no campaign sending or scheduled to start, and no one clicking a test
     email or reporting one;
   - the send and tracking queues empty (SQS console: 0 messages available
     and in flight);
   - no campaign being created or edited.

   A result or event written to today's tables between the copy and the
   flip would stay there.
5. Re-run the copy for the sandbox **without `--resume`** (M33, M34), so
   campaigns keep their columns with HTML in S3 and results keep
   `recipientId`:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show `campaigns`, `recipients` and `events` with no
   failed rows.
6. A small PR: `campaigns_v3_streams = true` in
   `infra/terraform/environments/free.tfvars`. Merge it, then plan: **2 to
   add** (the two V3 triggers: `points_engine_v3`, `insights_summarise_v3`),
   **0 to change, 0 to destroy**. Apply.
7. Delete the summaries' `#backfill` row (DynamoDB console,
   `security-awareness-poc-insights-summaries`, key `#backfill`). Insights
   now reads results directly until the rebuild below.

## The flip

1. A small PR: `campaigns_model = "v3"` in the same tfvars.
2. Actions → Terraform → **plan**. Expect **0 to add, 30 to change, 0 to
   destroy**: fifteen Lambdas' environments (`CAMPAIGNS_MODEL`, and
   `V3_TABLE_PREFIX` and `CONTENT_BUCKET` where they are new), and each one's
   "live" alias moving to the new version. The fifteen: approval,
   campaign-reader, email-sender, report-event, tracking, campaigns-api,
   send-worker, campaign-scheduler, tracking-worker, report-pull,
   points-engine, insights-api, insights-builder, insights-summarise and
   reference-api. Anything else: stop.
3. **Apply.**
4. Rebuild the summaries from V3, from the repository root, signed in to AWS
   the same way as for the copy:
   ```
   python3 backend/seed-data/backfill_insights_summaries.py --v3 \
     --recipients-table security-awareness-poc-v3-campaign-outcome
   ```
   That is a dry run: it prints how many summaries it would prune and
   create. Then the same with `--write` at the end. It refuses while the
   `#backfill` row is there (step 7 above), and writes that row back when it
   is done.

## Check after the flip (about 20 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Campaign Hub | open it | the same campaigns, statuses and counts as before |
| A sent campaign | open its results | the same people and what each did |
| Campaign wizard | create a test campaign to yourself, save a draft, edit it | saved; the email and landing page as you wrote them |
| Approvals | submit it, approve it as another role | approved; the notes in the bell |
| The test campaign | send it (or let the scheduler start it) | the email arrives, from the preview's HTML |
| The email | open it, click it, type something on the landing page | the landing page shows; nothing typed is stored |
| Report button | report the email | its result shows it reported |
| Leaderboard | after the click and report | your total moved by the rules' points |
| My Training | after the click | the training assigned, with the campaign's title |
| Insights | open it, then the campaign's report | the same figures as before, plus the new campaign |
| Hold, resume, cancel, delete | on a draft or scheduled test campaign | as before |

If a step fails, note it with the time and send it to Claude. CloudWatch logs
for each Lambda have one line per step, with IDs and no content.

## Back out (minutes)

Set `campaigns_model = ""`, merge, plan (the variables go, 0 to destroy),
apply. Leave `campaigns_v3_streams` on (nothing writes V3 any more). Put
the summaries back with today's backfill: delete every summary row, then
`backfill_insights_summaries.py --write` without `--v3`.

**Caveat:** anything written while V3 was on exists only in the V3 tables:
campaigns created or changed, results, clicks, reports and their events.
Today's tables never saw them. In the sandbox that's acceptable. Before doing
this anywhere that matters, decide whether those rows need copying back.

## Later

Today's two triggers are removed when today's tables are retired, once
their iterator age has stayed at zero (nothing left to drain).
