# V3 wiring status

What runs on the V3 tables today, and what is still on today's tables. Update
it in the same PR as each move: tick the row, add the PR number. The plan is
in `docs/database-v3-migration.md` (§3 order, §4 table by table) and
`docs/runbooks/v3-rehearsal.md`. Decisions are in
`docs/database-v3-migration-decisions.md`.

**Last checked:** 12 Dec 2026, against `main` at #453 (#454, M23, open).

## Summary

- **Tables:** the 26 V3 tables exist in the sandbox (#445) and hold the copied
  data (#449–#451). Nothing in the app reads them yet.
- **Lambdas:** 1 of 15 has V3 code (reference-api, scenarios and landing pages
  only), and it is switched off (`content_model = ""`).
- **Frontend:** scenarios and landing pages are ready behind
  `VITE_CONTENT_MODEL=v3`. Nothing else is.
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
| settings | settings | Yes | **ID counters only.** The Insights targets row is not copied (open, below) |
| notification-reads | notification-reads | Yes | **No** (open, below) |
| insights-summaries, stats-daily, people-snapshots | same names | Yes | No: rebuilt by the builders (M12) |
| scenario-drafts | stays | — | No: the editors' autosave stays here (M15, M23) |
| campaigns-catalog | dropped | — | No (D6) |
| — | audit-log | New | — |

## Lambdas

Status: ⬜ on today's tables · 🟨 V3 code merged, not switched on · ✅ on V3.

| Lambda | Today's tables | V3 tables | Status | PR |
|---|---|---|---|---|
| reference-api: scenarios, landing pages | scenarios, landing-pages | scenarios, landing-page-catalogue, settings (counters), audit-log | 🟨 off | #446, #448, #452 |
| reference-api: editors' autosave | scenario-drafts | stays on scenario-drafts (M23) | ✅ stays | #454 |
| reference-api: training content (Training screens, My Training's paths and packages, the bell's path notes) | training-paths, -videos, -quizzes, -certificates, -packages | the same names in V3; certificate pages in S3 (M26, M27) | 🟨 code, no switch yet | training (a) |
| reference-api: everything else (announcements, training content, senders, users, lists, gamification, leaderboard, notifications, Insights targets, My Training) | about 20 | most V3 tables | ⬜ | |
| campaigns-api | campaigns, recipients, users, training-assignments | campaigns, campaign-outcome, master-user-database, training-assignments | ⬜ | |
| email-sender (and send-worker) | campaigns, recipients, user-list-members | campaigns, campaign-outcome, userlists-recipient-wise | ⬜ | |
| tracking (and tracking-worker) | campaigns, recipients, events, users, training-assignments, announcements, landing-pages | campaigns, campaign-outcome, announcement-outcome, events, master-user-database, training-assignments, announcement-rollout, landing-page-catalogue | ⬜ | |
| campaign-reader | campaigns | campaigns | ⬜ | |
| approval | campaigns, user-lists | campaigns, userlists-data | ⬜ | |
| campaign-scheduler | campaigns, announcements | campaigns, announcement-rollout | ⬜ | |
| announcement-sender | announcements, recipients, user-list-members | announcement-templates, announcement-rollout, announcement-outcome, userlists-recipient-wise | ⬜ | |
| announcement-feedback | recipients | announcement-outcome | ⬜ | |
| report-event | events, recipients | events, campaign-outcome | ⬜ | |
| report-pull | recipients, events, settings | campaign-outcome, events, settings | ⬜ | |
| points-engine | points-ledger, gamification-rules, announcements, campaigns, recipients | points-ledger, gamification-rules, announcement-rollout, campaigns, campaign-outcome | ⬜ | |
| insights-api, insights-builder, insights-summarise | campaigns, recipients, users, training-assignments, training-paths, points-ledger, gamification-rules, insights-summaries | the V3 counterparts; summaries rebuilt (M12) | ⬜ | |
| recipient-ingest | user-lists, user-list-members | userlists-data, userlists-recipient-wise | ⬜ | |
| package-extract | training-packages | training-packages | ⬜ | |

## Infrastructure tied to a table

| Item | Today | V3 | Status |
|---|---|---|---|
| points-engine trigger | stream of `events` | stream of V3 `events` (a new trigger, not a variable) | ⬜ |
| insights-summarise trigger | stream of `recipients` | stream of `campaign-outcome` (and `announcement-outcome` if needed) | ⬜ |
| IAM | 16 Terraform files grant specific old table ARNs | each Lambda's policy names its V3 tables when it moves | ⬜ (reference-api's policy already covers `<prefix>-*`) |
| S3 for V3 HTML | — | `scenario-media/`, `landing-page-media/` for reference-api (#446); `certificate-media/` (training (a)). The other media folders when their Lambdas move | 🟨 |
| API Gateway | — | The same paths. New: `POST /landing-pages/{id}/preview-upload` (#448). The Entra ID authorizer later (Phase 7) | 🟨 |
| CloudFront | — | No change | ✅ |
| Frontend | — | Scenarios and landing pages behind `VITE_CONTENT_MODEL=v3` (#447, #448, #453). Every other screen when its Lambda moves | 🟨 |

## Before the scenarios and landing pages flip

- [x] #453 merged: screens read the full record before showing, copying or editing its HTML.
- [ ] #454 merged (M23): the editors' autosave keeps working in V3 mode.
- [ ] The flip, per `docs/runbooks/v3-content-switch.md`.

## Open

- **Insights targets.** The copy moves only the ID counters out of `settings`.
  The `insights-targets` row (and any other setting) must be copied before
  report-pull or reference-api's targets read V3 `settings`.
- **Notification read state.** `notification-reads` is not copied. Copy it
  before reference-api's notifications move, or everyone's notifications show
  as unread once.
- **Stream triggers.** Moving points-engine and insights-summarise means new
  triggers on the V3 streams, and a moment where both old and new may fire.
  Plan it with the double write (rehearsal runbook, phase 4).
- **Order.** Campaigns, outcomes and events move together: email-sender,
  tracking, report-event, report-pull, points-engine and insights all share
  them.

## At the end: names, then the infrastructure sanity check

DynamoDB can't rename a table. "Renaming" means creating tables with the
final names and copying again, and in the sandbox the final names are
today's names, which would first have to be deleted.

- **Sandbox:** keep the `-v3-` names. The code finds tables only through
  variables, so the names are cosmetic. No second copy and no gap.
- **Vodafone account:** built fresh, so its tables get their final names from
  the start (make the `-v3-` part of the name a setting, empty there).

Then, once every row above is ✅ and today's tables are retired (rehearsal
runbook, phase 5), the infrastructure sanity check:

- [ ] Every Lambda's environment names only V3 tables (or a table V3 keeps).
- [ ] No IAM policy grants a retired table.
- [ ] Stream triggers on V3 tables only.
- [ ] API Gateway routes: each served, none pointing at removed code.
- [ ] `terraform plan` clean, 0 to destroy.
- [ ] A browser pass through every screen.
