# Switching training content to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for training content (decisions
M26 and M27). Tracked in `docs/v3-wiring-status.md`.

## What the flip changes

With `training_model = "v3"`, these Lambdas read and write the V3 tables
`training-paths`, `training-videos`, `training-quizzes`,
`training-certificates` and `training-packages`, instead of today's tables
of the same names:

- reference-api: the Training screens (paths, videos, quizzes, certificates,
  packages), My Training's paths and packages, the path checks when someone
  enrols or an announcement attaches a path, and the bell's path notes;
- package-extract: unpacking a package, and what it records on the row;
- insights-api, insights-builder and insights-summarise (one code package):
  the training paths' names.

Each one **answers in today's shape**: the same routes, fields and logic. So
the frontend doesn't change and needs no rebuild.

What stays on today's tables:

- **Training assignments** (`training-assignments`): who was given which path,
  and how far they got. They move with the people and campaigns later.
- Everything else.

A certificate's HTML page is kept in S3 (`certificate-media/`). The uploaded
videos, certificate images and package zips stay where they are
(`uploads/...`, `training-content/`). New packages get five-digit IDs
(SP-00004, P1). Existing IDs, and the IDs the screens choose for paths,
videos, quizzes and certificates, stay as they are.

## Before the flip

1. Merge training (a) (#461) and the switch PR. With the setting off, the
   Terraform plan shows reference-api, package-extract and the three Insights
   Lambdas' code and policies changing, and **0 to destroy**. No environment
   changes.
2. Re-run the copy for the sandbox **without `--resume`** (M26, M27), so
   learning paths keep their approval, and every training row has
   `legacyColumns`:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show the five training tables with no failed rows, and
   the counters line must include `SP` if there are packages.
3. **Unpack any unfinished packages first.** `backend/seed-data/extract_training_packages.py`
   reads today's table only. Run it (`--write`) before the flip if any package
   is PENDING or FAILED. After the flip, use the package's re-extract button
   on the Training screen instead.
4. **Pause training authoring** for the few minutes of the switch: no saves on
   the Training screens, no package uploads, and no path approvals.

## The flip

1. A small PR: `training_model = "v3"` in
   `infra/terraform/environments/free.tfvars`.
2. Actions → Terraform → **plan**. Expect five Lambdas' environments
   changing (`TRAINING_MODEL`, `V3_TABLE_PREFIX`), and **0 to destroy**.
   Anything else: stop.
3. **Apply.** The bell's path list is cached for up to a minute.

## Check after the flip (about 15 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Training → paths, videos, quizzes, certificates | open each list | the copied rows, with the same names, covers and attachments |
| Training → paths | open a path that was waiting for approval | still pending, not published |
| Training → certificates | open a copied certificate, then edit and save it | the same page; the edit shows after a reload |
| Training → packages | upload a small zip | it gets the next ID (SP-000NN), lists first, and shows READY within a minute |
| Training → packages | play it | it opens |
| Training → paths | create a path with a video and a quiz, send it for approval, approve it as someone else | pending, then published; the bell shows both |
| My Training | as a learner with an assigned path | the path's name, videos, quiz and certificate |
| My Training | take the quiz | the questions come without answers; passing it completes the path |
| Insights | open a campaign with training | the path names as before |

If a step fails, note it with the time and send it to Claude. CloudWatch logs
for each Lambda have one line per step, with IDs and no content.

## Back out (minutes)

Set `training_model = ""`, merge, plan (the variables go, 0 to destroy),
apply. The Lambdas use today's tables again.

**Caveat:** anything saved while V3 was on exists only in the V3 tables. That
includes new or edited paths, videos, quizzes, certificates, packages and
approvals. Today's tables never saw them. In the sandbox that's acceptable.
Before doing this anywhere that matters, decide whether those rows need
copying back.
