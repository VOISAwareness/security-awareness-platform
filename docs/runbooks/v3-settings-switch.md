# Switching the Insights targets, the bell's read state and report-pull's place to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for the last rows of `settings`
and for `notification-reads` (decisions M30, M37). Tracked in
`docs/v3-wiring-status.md`.

## What the flip changes

With `settings_model = "v3"`:

- reference-api reads and saves the **Insights targets** (Insights → targets)
  in V3 `settings`, and **what each person has read in the bell** in V3
  `notification-reads`;
- report-pull keeps **its place** (how far it has read the SharePoint list)
  in V3 `settings`.

The rows are the same: the copy moved them unchanged. Each Lambda **answers
in today's shape**, so the frontend doesn't change and needs no rebuild.

What stays: the ID counters (`counter#SC`, `LP`, `ANC`, `ANR`, `SP`) move with
their own content switches (M9), never with this one.

## Before the flip

1. Merge the settings switch PR. With the setting off, the Terraform plan
   shows reference-api's and report-pull's code and report-pull's policy
   changing, and **0 to destroy**. No environment changes.
2. **Quiet period for the few minutes of the switch:** no one changing the
   Insights targets, and report-pull not running (it is off until the
   SharePoint settings arrive; if it is on, flip between its runs). Someone
   marking a notification read in that time would only see it unread once
   more.
3. Re-run the copy for the sandbox (with or without `--resume`; these rows are
   copied unchanged):
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show `settings` and `notification-reads` with no failed
   rows.

## The flip

1. A small PR: `settings_model = "v3"` in
   `infra/terraform/environments/free.tfvars`.
2. Actions → Terraform → **plan**. Expect two Lambdas' environments changing
   (`SETTINGS_MODEL`, `V3_TABLE_PREFIX`): reference-api and report-pull.
   Expect **0 to destroy**. Anything else: stop.
3. **Apply.** CloudFront may answer the targets from its cache for up to five
   minutes (`GET /insights-targets`), so a reload can show the old ones until then.

## Check after the flip (about 5 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Insights | open the targets | the same targets as before |
| Insights | change one target and save | saved; reopening shows it |
| The bell | open it | what you had read is still read |
| The bell | mark one read, then mark all read | both stay so after a reload |

If a step fails, note it with the time and send it to Claude. CloudWatch logs
have one line per step, with IDs and no content.

## Back out (minutes)

Set `settings_model = ""`, merge, plan (the variables go, 0 to destroy),
apply. The two Lambdas use today's tables again.

**Caveat:** a target saved, or a notification marked read, while V3 was on is
only in V3. Today's tables never saw it, so the targets would step back and a
few notifications would show unread once. In the sandbox that's acceptable.
