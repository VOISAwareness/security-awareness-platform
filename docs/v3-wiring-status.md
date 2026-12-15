# V3 wiring status

What runs on the V3 tables today, and what is still on today's tables. Update
it in the same PR as each move: tick the row, add the PR number. The plan is
in `docs/database-v3-migration.md` (§3 order, §4 table by table) and
`docs/runbooks/v3-rehearsal.md`. Decisions are in
`docs/database-v3-migration-decisions.md`.

**Last checked:** 12 Dec 2026, against `main` at #465 (the copy-gaps PR open).

## Summary

- **Tables:** the 27 V3 tables exist in the sandbox and hold the copied data
  (last copy 14 Dec 2026).
- **On V3 in the sandbox (applied and checked, 14 Dec 2026):**
  - round 1: `content_model` (scenarios and landing pages, #477; the app's
    `.env` has `VITE_CONTENT_MODEL=v3`, #478);
  - round 2 (#479): `training_model`, `people_model`, `lists_model`,
    `progress_model`, `settings_model`;
  - round 3 (#480): `announcements_model` (its email checks wait for
    announcement sending, which is off in the sandbox).
- **Still off:**
  - round 4: `campaigns_v3_streams`, then `campaigns_model`.

  Each has a runbook in `docs/runbooks/`.
- **Still on today's tables, with no V3 code yet:** nothing. Every table has
  its V3 code; what is left is the switches, then the clean-up.
- **Frontend:** scenarios and landing pages are ready behind
  `VITE_CONTENT_MODEL=v3`. Every other move keeps today's shape in the
  Lambdas, so the screens don't change.
- **Why most moves need code, not just a variable:** only `events`,
  `settings` and `notification-reads` keep the same row shape in V3. Every
  other table changed its key, its column names, or where its HTML lives (D1),
  so a Lambda can't simply be pointed at the V3 table. The rehearsal runbook's
  "change the variable" step comes after the code change.

## Tables: today's → V3

| Today's table | V3 table(s) | Same shape? | Copied? |
|---|---|---|---|
| scenarios | scenarios | No: status, HTML in S3 | Yes |
| landing-pages | landing-page-catalogue | No: key, names, HTML in S3 | Yes |
| campaigns | campaigns | No: names, HTML in S3 | Yes |
| recipients | campaign-outcome, announcement-outcome | No: keyed by email, YES/NO flags | Yes (M1, M2, M6) |
| events | events | Yes | Yes, unchanged |
| announcements | announcement-templates, announcement-rollout | No: split in two | Yes |
| users | master-user-database | No: keyed by email | Yes (M7) |
| user-lists | userlists-data | No: names | Yes |
| user-list-members | userlists-recipient-wise | No: names | Yes |
| sender-identities | sender-identities | No: key `senderIdentityId` | Yes |
| training-paths, -videos, -quizzes, -certificates, -packages | same names | No: camelCase keys, certificate HTML in S3 | Yes |
| training-assignments | training-assignments | No: `owner` → `userEmail` | Yes |
| points-ledger | points-ledger | No: `owner` → `userEmail` | Yes, `TOTAL` rows too (M13) |
| gamification-rules | gamification-rules | No: one `DEFAULT` row (M14) | Yes |
| settings | settings | Yes | Yes: the ID counters set past the highest ID (M9); every other row unchanged (M30) |
| notification-reads | notification-reads | Yes | Yes, unchanged (M30) |
| insights-summaries, stats-daily, people-snapshots | same names | Yes | No: rebuilt by the builders (M12) |
| scenario-drafts | scenario-drafts | Yes | Yes, unchanged (M39) |
| campaigns-catalog | dropped | — | No (D6) |
| — | audit-log | New | — |

## Lambdas

Status: ⬜ on today's tables · 🟨 V3 code merged, not switched on · ✅ on V3.

| Lambda | Today's tables | V3 tables | Status | PR |
|---|---|---|---|---|
| reference-api: scenarios, landing pages | scenarios, landing-pages | scenarios, landing-page-catalogue, settings (counters), audit-log | 🟨 off | #446, #448, #452 |
| reference-api: editors' autosave | scenario-drafts | scenario-drafts, copied unchanged (with `content_model`, M23, M39) | 🟨 off | #454, drafts PR |
| reference-api: announcements and their notifications | announcements, recipients | announcement-templates, announcement-rollout, announcement-outcome, settings (counters) | 🟨 off | #457 |
| reference-api: training content (Training screens, My Training's paths and packages, the bell's path notes) | training-paths, -videos, -quizzes, -certificates, -packages | the same names in V3; certificate pages in S3 (M26, M27) | 🟨 off | #461 |
| reference-api: people (directory, login picker, lookup, names for the bell and My Training) | users | master-user-database (directory-index, M28) | 🟨 off | #463 |
| reference-api: lists, their members, sender addresses | user-lists, user-list-members, sender-identities | userlists-data, userlists-recipient-wise, sender-identities (M29) | 🟨 off | #464, lists (c) |
| reference-api: assignments, the ledger and the rules (My Training, the training report, the Leaderboard and standing, the Gamification screen, the bell's achievements) | training-assignments, points-ledger, gamification-rules | the same names in V3 (M31, M32) | 🟨 off | #467, progress (b) |
| reference-api: campaigns (the scenarios they use, My Training's campaign titles, the bell's campaign notes) and TRAINED / EVALUATED events | campaigns, events | campaigns (no HTML read), events with the person's email (M33, M35) | 🟨 off | campaigns (d) |
| reference-api: the Insights targets and the bell's read state | settings, notification-reads | the same names in V3, copied unchanged (M30, M37) | 🟨 off | settings switch |
| campaigns-api: a recipient's department and country | users | master-user-database | 🟨 off | #463 |
| campaigns-api: whether a click's training was completed | training-assignments | training-assignments (M31) | 🟨 off | #467, progress (b) |
| campaigns-api: campaign rows (create, edit, list, hold, resume, cancel, reinvoke, delete) | campaigns | campaigns, HTML in S3 (M33) | 🟨 off | #469, campaigns (d) |
| campaigns-api: results | recipients | campaign-outcome (M34) | 🟨 off | campaigns (b), (d) |
| email-sender: a campaign's list members | user-list-members | userlists-recipient-wise (M29) | 🟨 off | lists (c) |
| email-sender (and send-worker): the campaign and its results | campaigns, recipients | campaigns, campaign-outcome (M33, M34) | 🟨 off | campaigns (b), (d) |
| tracking: an announcement's "I've read this" link | recipients, announcements | announcement-outcome, announcement-rollout (events stay on today's table) | 🟨 off | switch PR |
| tracking (and tracking-worker): a person's department and country | users | master-user-database | 🟨 off | #463 |
| tracking (and tracking-worker): the training a click or an acknowledgement assigns | training-assignments | training-assignments (M31) | 🟨 off | progress (b) |
| tracking: phishing clicks (and tracking-worker) | campaigns, recipients, events | campaigns, campaign-outcome, events (M33-M35) | 🟨 off | campaigns (c), (d) |
| tracking: a campaign's catalogue landing page | landing-pages | landing-page-catalogue, its HTML in S3 (with `content_model`, M38) | 🟨 off | content switch |
| campaign-reader | campaigns | campaigns (M33) | 🟨 off | #469, campaigns (d) |
| approval: is the chosen list ready | user-lists | userlists-data (M29) | 🟨 off | lists (c) |
| approval: a campaign's submit, approve, reject, withdraw | campaigns | campaigns (M33) | 🟨 off | #469, campaigns (d) |
| campaign-scheduler: roll-outs | announcements | announcement-rollout | 🟨 off | #458 |
| campaign-scheduler: campaigns | campaigns | campaigns (M33) | 🟨 off | #469, campaigns (d) |
| announcement-sender | announcements, recipients, user-list-members | announcement-rollout, announcement-outcome; list members in userlists-recipient-wise with `lists_model` (M29) | 🟨 off | #458, lists (c) |
| announcement-feedback | recipients | announcement-outcome (found by SES message) | 🟨 off | switch PR |
| report-event | events, recipients | events, campaign-outcome (M34, M35) | 🟨 off | campaigns (c), (d) |
| report-pull: the report on the result, and its event | recipients, events | campaign-outcome, events (M34, M35) | 🟨 off | campaigns (c), (d) |
| report-pull: its place (settings) | settings | settings (copied unchanged, M30, M37) | 🟨 off | settings switch |
| points-engine: acknowledgements | announcements, recipients | announcement-rollout, announcement-outcome | 🟨 off | switch PR |
| points-engine: the ledger and the rules | points-ledger, gamification-rules | the same names in V3 (M31, M32) | 🟨 off | progress (b) |
| points-engine: the campaign and the person (and its trigger) | campaigns, recipients, the events stream | campaigns, campaign-outcome by the event's email, the V3 events stream (M36) | 🟨 off | campaigns (d) |
| insights-api, insights-builder, insights-summarise: training paths' names | training-paths | training-paths | 🟨 off | #462 |
| insights-api, insights-builder, insights-summarise: people | users | master-user-database | 🟨 off | #463 |
| insights-api, insights-builder, insights-summarise: assignments, the ledger's totals and the rules | training-assignments, points-ledger, gamification-rules | the same names in V3 (M31, M32) | 🟨 off | #467, progress (b) |
| insights-api, insights-builder, insights-summarise: campaigns, results and the summaries | campaigns, recipients, insights-summaries | campaigns, campaign-outcome; summaries keyed by email, rebuilt (M12, M36) | 🟨 off | campaigns (d) |
| recipient-ingest | user-lists, user-list-members | userlists-data, userlists-recipient-wise | 🟨 off | #464, lists (c) |
| package-extract | training-packages | training-packages | 🟨 off | #462 |

## Infrastructure tied to a table

| Item | Today | V3 | Status |
|---|---|---|---|
| points-engine trigger | stream of `events` | a second trigger on V3 `events` (`campaigns_v3_streams`, M36); today's drains until retirement | 🟨 off |
| insights-summarise trigger | stream of `recipients` | a second trigger on `campaign-outcome` (`campaigns_v3_streams`, M36); announcement rows are never summarised | 🟨 off |
| IAM | 16 Terraform files grant specific old table ARNs | each Lambda's policy names its V3 tables when it moves | ⬜ (reference-api's policy already covers `<prefix>-*`) |
| S3 for V3 HTML | — | `scenario-media/`, `landing-page-media/` for reference-api (#446); `certificate-media/` (#461). The other media folders when their Lambdas move | 🟨 |
| API Gateway | — | The same paths. New: `POST /landing-pages/{id}/preview-upload` (#448). The Entra ID authorizer later (Phase 7) | 🟨 |
| CloudFront | — | No change | ✅ |
| Frontend | — | Scenarios and landing pages behind `VITE_CONTENT_MODEL=v3` (#447, #448, #453). Every other screen when its Lambda moves | 🟨 |

## Before the scenarios and landing pages flip

- [x] #453 merged: screens read the full record before showing, copying or editing its HTML.
- [x] #454 merged (M23): the editors' autosave keeps working in V3 mode.
- [x] #475 merged (M38): tracking shows a catalogue landing page from V3.
- [x] #476 merged (M39): the autosave table moves to V3; created by the apply after it.
- [x] The flip (#477), applied and checked on 14 Dec 2026; the app's `.env` sets `VITE_CONTENT_MODEL=v3` (#478).

## Before the announcements flip

- [x] #457 merged: the shared mapping, and reference-api's announcements and notifications.
- [x] #458 merged: the scheduler and the sender.
- [x] #460 merged: feedback, tracking, points-engine and `announcements_model`.
- [x] The sandbox copy re-run without `--resume`, so roll-outs keep both their times (M25): 14 Dec 2026.
- [x] The flip, in round 3 (#480), applied and checked on 14 Dec 2026. The checks that need an email wait until announcement sending is turned on.

## Before the training flip

- [x] #461 merged: the shared mapping, the copy fix (M26, M27), and reference-api's training content.
- [x] #462 merged: package-extract, the Insights path names and `training_model`.
- [x] The sandbox copy re-run without `--resume`, so paths keep their approval and every row has `legacyColumns`: 14 Dec 2026.
- [x] Unfinished packages unpacked before the flip: the sandbox has no packages.
- [x] The flip, in round 2 (#479), applied and checked on 14 Dec 2026.

## Before the people flip

- [x] #463 merged: the directory-index on V3, the copy fix (M28), every reader and `people_model`.
- [x] `terraform apply` with the setting off: the V3 table gets its directory-index.
- [x] The sandbox copy re-run without `--resume`, so every person has the directory attributes: 14 Dec 2026.
- [x] The flip, in round 2 (#479), applied and checked on 14 Dec 2026.

## Before the lists flip

- [x] #464 merged: the mapping and copy fix (M29), reference-api and recipient-ingest.
- [x] #465 merged: approval, email-sender, announcement-sender and `lists_model`.
- [x] The sandbox copy re-run without `--resume`, so lists and senders have `legacyColumns`: 14 Dec 2026.
- [x] The flip, in round 2 (#479), applied and checked on 14 Dec 2026.

## Before the progress flip

- [x] #467 merged: the mapping and copy fixes (M31, M32), reference-api, campaigns-api and Insights.
- [x] #468 merged: tracking, tracking-worker, points-engine and `progress_model`.
- [x] The sandbox copy re-run without `--resume`: 14 Dec 2026.
- [x] The flip, in round 2 (#479), applied and checked on 14 Dec 2026.

## Before the campaigns flip

- [x] #469 merged: campaign rows (M33), campaigns-api, approval, campaign-reader, campaign-scheduler.
- [x] #470 merged: email-sender, send-worker and campaigns-api's results (M34).
- [x] #471 merged: tracking, tracking-worker, report-event, report-pull and events (M35).
- [x] #472 merged: points-engine, Insights, reference-api, the triggers (M36) and `campaigns_model`.
- [x] `terraform apply` with the settings off: V3 campaigns gets its `status-createdAt-index`.
- [ ] The sandbox copy re-run without `--resume`, in the quiet period (the last copy).
- [ ] Round 4a: `campaigns_v3_streams = true` applied (2 to add); the summaries' `#backfill` row deleted.
- [ ] Round 4b: the flip (`campaigns_model`, 30 to change), then the summaries rebuilt with `--v3`, per `docs/runbooks/v3-campaigns-switch.md`.

## Before the settings flip

- [x] #474 merged: reference-api, report-pull and `settings_model` (M37).
- [x] The flip, in round 2 (#479), applied and checked on 14 Dec 2026.

## Open

- **Order.** Campaigns, results and events move together in one apply
  (`campaigns_model`): every Lambda that shares them is on the switch.

## At the end: names, then the infrastructure sanity check

DynamoDB can't rename a table. "Renaming" means creating tables with the
final names and copying again, and in the sandbox the final names are
today's names, which would first have to be deleted.

- **Sandbox:** keep the `-v3-` names. The code finds tables only through
  variables, so the names are cosmetic. No second copy and no gap.
- **Vodafone account:** built fresh, so its tables get their final names from
  the start (make the `-v3-` part of the name a setting, empty there).

Then, once every row above is ✅ and today's tables are retired (rehearsal
runbook, phase 5), the infrastructure sanity check. The full plan (archive
to S3 first, the code that still reads today's tables, retirement, the
checks) is in `docs/sanity-check-and-cleanup.md`; the Vodafone account is
built with CloudFormation, `docs/cloudformation-migration-plan.md`:

- [ ] Every Lambda's environment names only V3 tables (or a table V3 keeps).
- [ ] No IAM policy grants a retired table.
- [ ] Stream triggers on V3 tables only.
- [ ] API Gateway routes: each served, none pointing at removed code.
- [ ] `terraform plan` clean, 0 to destroy.
- [ ] A browser pass through every screen.
