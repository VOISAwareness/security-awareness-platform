# Backend scale audit (phase 0a)

Read-only review of every Lambda under `backend/` against the production target:
about 100 campaign managers, 200–300 campaign creators, 100 leaders and
100,000 end users, with no visible lag and no single point of failure.

- **Code reviewed:** `main` at the time of writing (30 Nov 2026).
- **Account limits:** from the AWS CLI in the free rehearsal account (below).
- **Where production runs:** Vodafone's AWS account, with the same code and
  Terraform; only IDs and settings differ. This account is the rehearsal.
- **Out of scope here:** sign-in / SSO (phase 7, deferred to the Entra ID team).

The fixes are tracked as PRs in the one-pager plan; each risk below names its PR.

## 1. Account limits (free rehearsal account, 30 Nov 2026)

| Limit | Value | Consequence |
| --- | --- | --- |
| Lambda concurrent executions | **10** (adjustable) | Roughly 50–100 requests/s across all 14 functions. No reserved concurrency possible. Keep-warm pings, schedules and queue consumers share the 10. |
| Lambda throttles, 16–30 Nov | 0 every day | The limit is not hurting users today. |
| SES | Sandbox: 200 emails/day, 1/s | Sending must default to 1/s here; production needs SES production access. |
| API Gateway `$default` stage | No stage throttles (account default ~10,000/s, burst 5,000) | Not a constraint. Per-route throttles are available to protect busy routes. Detailed (per-route) metrics are off. |
| DynamoDB | 40,000 read/write units per table, 80,000 per account | Far above the need. All tables are on-demand. |
| CloudWatch alarms | 0 in use | All 10 free alarms are available for 0c. |

**For the Vodafone account:** Lambda concurrency of 1,000 or more and SES
production access are required before go-live. Throughput targets are proven
there; this account proves correctness.

## 2. Per-Lambda summary

Counts are from the code; "paged" means the code follows `LastEvaluatedKey`.

| Lambda | Timeout / memory | Scans | Queries | Notable loops and writes | Hot keys | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| insights-api | 28 s / 1024 MB | **5 full-table** (users, paths, assignments, campaigns, recipients) | 1 (board index, paged) | Builds everything in memory | Reads board `GLOBAL` | **Breaks at scale** (R1) |
| reference-api | 10 s / 1024 MB | **21** (users, scenarios, packages, assignments, announcements, landing pages, catalogue lists) | 9, paged | `next_sequence_id` scans for the highest ID | Reads board `GLOBAL` | **Breaks at scale** (R2, R5) |
| email-sender | **3 s / 128 MB** | 0 | 1, paged | **One run loops every recipient**, one `send_email` + 1–2 writes each | — | **Breaks at scale** (R3) |
| tracking | **3 s / 128 MB** | 0 | 3, single-item | **5–7 sequential calls per click** (campaign, landing page, assignments, users, assignment put, recipient update, event put) | events PK `campaignId` | Correctness + latency risk (R4, R6) |
| points-engine | 30 s / 256 MB | 1 (gamification rules, small) | 0 | Writes person totals | **Writes board `GLOBAL`** (one index key) | Hot key (R7) |
| campaigns-api | 10 s / 1024 MB | 1 (`GET /campaigns` with no status) | 2, paged | Summary strips HTML **after** reading it | — | Slow growth (R9) |
| recipient-ingest | 60 s / 256 MB | 0 | 0 | Whole CSV in memory; `batch_writer` for every row | — | Large lists may time out (R8) |
| announcement-sender | 900 s / 256 MB | 0 | 2, paged | Chains to a new run before the timeout | — | OK; pattern to reuse for email-sender |
| campaign-scheduler | 30 s / 128 MB | 0 | 2, paged (status index) | Invokes senders async | — | OK |
| announcement-feedback | 30 s / 128 MB | 0 | 0 | One conditional update per SES event | — | OK |
| approval | 3 s / 128 MB | 0 | 0 | 1 conditional update | — | OK |
| campaign-reader | 3 s / 128 MB | 0 | 0 | 1 get | — | OK |
| report-event | 3 s / 128 MB | 0 | 1, single-item | 1 update + 1 put | — | To retire: reports come from SharePoint (2c) |
| package-extract | 600 s / 1024 MB | 0 | 0 | Unzips one package | — | OK (admin-only, rare) |

The five click-ops Lambdas run with AWS's defaults (read 30 Nov 2026):
python3.14, x86_64, **3 s timeout, 128 MB**, the shared `lambda-role`. 0b
imports them into Terraform unchanged; right-sizing them is its own change.

## 3. Ranked risks

| # | Risk | Where | Effect at 100k users | Fix (PR) |
| --- | --- | --- | --- | --- |
| R0 | email-sender and tracking run with a 3 s timeout and 128 MB | email-sender, tracking (AWS defaults) | email-sender is cut off after ~2–3 emails at the sandbox's 1/s (any rate in production: ~3 s of work per run); a slow click on 128 MB (~0.07 vCPU) can time out | Right-size now (email-sender up to 900 s until fan-out; tracking 10 s / 512 MB), then fan-out (3) |
| R1 | Insights is built from full scans of five tables every 5 minutes | `insights-api/lambda_function.py:492-509` | About 2.5M recipient rows after a year: minutes per build, over the 30 s API limit and ~$26–51/day in reads (1–2 KB rows; see `insights-totals.md` §4) | Pre-computed totals + a roll-up job (1b) |
| R2 | `GET /users` (and the leaderboard and assignments lists, which join on it) scans every user and returns everyone | `reference-api/lambda_function.py:1245`, `:1261`, `:2350` | ~20 MB response: over Lambda's 6 MB limit, so the people directory and role picker fail | Paged lists with server-side search; role index (1a, 1c) |
| R3 | One email-sender run loops every recipient | `email-sender/lambda_function.py:841` | 100k at a typical approved SES rate (~14/s) needs ~2 h; a Lambda stops at 15 min, so sends never finish | Chunks on SQS, rate-limited workers, resumable (3) |
| R4 | A single page load (GET) records a click, assigns training and acknowledges announcements | `tracking/lambda_function.py:642-716`, `GET /ack` | Mail scanners (e.g. Defender Safe Links) open every link on delivery: everyone looks phished, everyone gets training, every announcement looks read | Record only after a real action; filter scanners (2a) |
| R5 | New ids come from scanning for the highest number | `reference-api/lambda_function.py` (`next_sequence_id`) | Every create reads the whole table, slower as it grows. Duplicates never overwrite (each write is conditional and retried), but a scenario losing a race got a 409 | Atomic counters in the settings table (`draw_id`), 1c |
| R6 | Each click waits on 5–7 database calls | `tracking/lambda_function.py:642-750` | Latency adds up at peaks; a slow or throttled write fails the click | Answer after the token lookup; follow-up writes via SQS + DLQ (2b) |
| R7 | Every person's points total sits under one index key (`board = "GLOBAL"`) | `points-engine/lambda_function.py:46` | All points writes land on one index partition; the leaderboard reads up to 100k totals per refresh | Sharded board key or a scheduled leaderboard snapshot (2b) |
| R8 | Recipient lists are ingested in one run that holds the whole CSV, started by an API request that waits for it | `recipient-ingest/lambda_function.py`, `POST /user-lists/{id}/ingest` | A 100k-row list outlasts the API's 10 s and the Lambda's 60 s; a re-upload kept members the new file dropped; delete removed only the first page of members | Ingest started without waiting, in resumable pieces, replacing the members (1c) |
| R9 | `GET /campaigns` (no status) scans the table and strips the email HTML after reading it | `campaigns-api/lambda_function.py:586` | Campaigns grow slowly (hundreds a year), so this is fine for a long time; reads cost more than needed | `ProjectionExpression` for the summary; paging (1c) |
| R10 | No alarms, no dashboard | — | Problems are found by users | Alarms + dashboard (0c) |
| R11 | Five Lambdas are configured by hand | approval, campaign-reader, email-sender, report-event, tracking | Settings drift; no aliases, triggers or env changes through review | Import into Terraform (0b) |

Already safe: DynamoDB, Lambda and API Gateway run across several availability
zones in ap-south-1; tables are on-demand; CloudFront caches shared reads; the
scheduler, announcement sender and feedback paths are paged and idempotent.

## 4. Estimated peak traffic at 100k users

Assumptions are stated so they can be checked against real usage later.

| Path | Peak driver | Estimate | Notes |
| --- | --- | --- | --- |
| Tracking clicks | Mail scanners on delivery, then people over hours | ≈ the send rate (14–100/s); people < 10/s | Bounded by how fast emails are delivered |
| `/ack` | An all-staff announcement | 20–50/s in the first 15 min | Also bounded by delivery |
| Compromise form (`POST`) | People who clicked and submitted | < 5/s | Never stores what was typed |
| Reports | SharePoint pull every 3 h | One batch, not real time | Off the request path entirely (2c) |
| Sign-in and first page calls | Monday 9 am | ~110/s average, bursts 300–500/s | Standing, notifications, My Training |
| Training progress | A mandatory-training deadline | 170–330/s | Depends on how often SCORM saves |
| Campaign reads (~400 staff) | Managers and creators | < 20/s | Mostly answered by CloudFront's cache |

At 500/s and ~100 ms per request that is about **50 concurrent Lambdas**:
comfortable at 1,000, impossible at 10.

## 5. What this account cannot prove

- **Throughput above ~50–100/s:** the 10-concurrency limit throttles first.
  Load tests here prove correctness (no lost events, idempotency, retries);
  the 500/s target is proven in the Vodafone account.
- **Real email volume:** the SES sandbox allows 200/day at 1/s to verified
  addresses only. Sending is tested with dry-run and verified test inboxes.
- **Link-scanner behaviour:** needs Vodafone's real mail filtering to confirm
  which scanner user agents and timings to filter.
- **Graph / SharePoint access:** waits on the SharePoint and Entra details
  (site, list, column names, app registration with `Sites.Selected`).
