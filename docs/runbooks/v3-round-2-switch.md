# Round 2: training, people, lists, progress and settings on the V3 tables (sandbox)

Five switches flipped together, with one pause, one copy and one apply. Each
has its own runbook, which still holds for what it changes and how to back
it out:

- `docs/runbooks/v3-training-switch.md` (`training_model`)
- `docs/runbooks/v3-people-switch.md` (`people_model`)
- `docs/runbooks/v3-lists-switch.md` (`lists_model`)
- `docs/runbooks/v3-progress-switch.md` (`progress_model`)
- `docs/runbooks/v3-settings-switch.md` (`settings_model`)

None of them changes what the browser receives: every Lambda answers in
today's shape, so the app needs no new setting or restart for this round.
Content (round 1) is already on V3.

## Already done

- Every PR for the five is merged and deployed, and the people
  `directory-index` exists.
- The sandbox has no training packages, so there is nothing to unpack first.

## The flip

1. Merge the round 2 PR (five settings in `free.tfvars`). Merging changes
   nothing until the apply.
2. **Pause, until the checks start.** Ask people to stop:
   - Training authoring (saves, package uploads, path approvals) and taking
     training;
   - Gamification edits and Insights target changes;
   - list uploads, list edits and sender changes;
   - sending: check the Campaigns and Announcements screens for SENDING ones
     first, and don't click test emails.

   Anything done between the copy and the apply stays on today's tables only.
3. Re-run the copy, **without `--resume`**:
   ```
   cd backend/migration
   python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 \
     --target-bucket security-awareness-poc-satyajit-2026 --out v3-copy
   ```
   The report must say **Result: OK**, with no failed rows for the training
   tables, `users`, `user-lists`, `user-list-members`, `sender-identities`,
   `training-assignments`, `points-ledger`, `gamification-rules`, `settings`
   and `notification-reads`.
4. Actions → Terraform → **plan**. Expect **0 to add, 28 to change, 0 to
   destroy**: 14 Lambdas changing their environment, and each one's "live"
   alias moving to the new version. Nothing else:

   | Lambda | New variables |
   |---|---|
   | reference-api | `TRAINING_MODEL`, `PEOPLE_MODEL`, `LISTS_MODEL`, `PROGRESS_MODEL`, `SETTINGS_MODEL` (it already has `V3_TABLE_PREFIX`) |
   | tracking | `PEOPLE_MODEL`, `PROGRESS_MODEL` (it already has `V3_TABLE_PREFIX`) |
   | insights-api, insights-builder, insights-summarise | `TRAINING_MODEL`, `PEOPLE_MODEL`, `PROGRESS_MODEL`, `V3_TABLE_PREFIX` |
   | package-extract | `TRAINING_MODEL`, `V3_TABLE_PREFIX` |
   | campaigns-api, tracking-worker | `PEOPLE_MODEL`, `PROGRESS_MODEL`, `V3_TABLE_PREFIX` |
   | approval, email-sender, announcement-sender, recipient-ingest | `LISTS_MODEL`, `V3_TABLE_PREFIX` |
   | points-engine | `PROGRESS_MODEL`, `V3_TABLE_PREFIX` |
   | report-pull | `SETTINGS_MODEL`, `V3_TABLE_PREFIX` |

   Anything else: stop and send the plan to Claude.
5. **Apply.** Lists and the Leaderboard are cached for about a minute,
   points-engine's rules for a few minutes, CloudFront's copy of the
   Insights targets for up to five. Wait a minute, or reload twice.

## Check after the flip (about 30 minutes, in the browser)

| Area | Do | Expect |
|---|---|---|
| Login | open the profile picker for each role | the same people as before |
| People directory | scroll to the end; search a name, an email, a department | everyone, A to Z, no repeats; the same matches |
| Training | open paths, videos, quizzes, certificates | the same rows, names, covers and attachments; a pending path still pending |
| Training | create a path with a video and a quiz, send it for approval, approve it as someone else | pending, then published; the bell shows both |
| Training | edit and save a certificate | the edit shows after a reload |
| My Training | as a learner: open a path, enrol in one, watch its video, take the quiz | the same paths and progress; quiz questions without answers; passing completes the path |
| Training report | open it, and one path's assignments | everyone's, as before, plus the new one |
| Gamification Engine | open it; change one rule's points | the same points, who changed each and when; then your name and today's date |
| Leaderboard | open it, and your own standing | the same totals and ranks |
| Recipients | open the lists; page and search a list's members | the same lists, counts and people |
| Recipients | upload a small CSV as a new list; upload it again with one person removed; rename it; delete it | UPLOADING → PROCESSING → READY; the person gone; renamed; gone |
| Email IDs & Domains | open the list; add an address, then delete it | the same addresses as typed, with their SES status; added, then gone |
| Start Campaign | pick people by search, and a list; submit; approve as someone else | found, with departments; approval passes for a READY list |
| A test campaign with training, to a list of yourself | let it send; click it | the email arrives; the training is assigned with your department; the click costs the rule's points |
| Leaderboard | after the click | your total moved by those points |
| A test roll-out to that list | let it send | the announcement arrives |
| A campaign's results | open one sent earlier, and the new one | departments, countries and "trained" as before |
| Insights | open it; open the targets, change one and save | the same figures and path names; the target saved after a reload |
| The bell | open it; mark one read, then mark all read | what you had read is still read; both stay after a reload |

If a check fails, note the screen, the message and the time, and send them to
Claude. CloudWatch has one log line per step for each Lambda, with IDs and no
content.

## Back out

Per switch, as each runbook says: set its setting back to `""`, merge, plan
(only its variables go, 0 to destroy), apply. They can be backed out one at a
time. Anything written while a switch was on exists only in V3.
