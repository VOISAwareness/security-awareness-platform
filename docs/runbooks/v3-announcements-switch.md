# Switching announcements to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for announcements (decision M24).
Tracked in `docs/v3-wiring-status.md`.

## What the flip changes

With `announcements_model = "v3"`, these six Lambdas read and write the V3
tables `announcement-templates`, `announcement-rollout` and
`announcement-outcome`, instead of `announcements` and the announcement rows
in `recipients`:

- reference-api: the announcement screens and the notifications;
- campaign-scheduler;
- announcement-sender;
- announcement-feedback;
- tracking: the "I've read this" link;
- points-engine: acknowledgements.

Each one **answers in today's shape**: the same routes, fields and logic. So
the frontend doesn't change and needs no rebuild. That's the difference from
the scenarios and landing pages switch.

What stays on today's tables:

- **List members** (`user-list-members`) and **events** (`events`, which
  points-engine reads from its stream): they move with lists and campaigns
  later.
- **Phishing campaigns** and everything else.

Email bodies are kept in S3 (`announcement-template-media/`,
`announcement-rollout-media/`). New IDs have five digits (ANC-00012, P1).
Existing IDs stay as they are.

## Before the flip

1. Merge #457, #458 and the switch PR. With the setting off, the Terraform
   plan shows the six Lambdas' code and policies changing, and **0 to
   destroy**. The environments change only for the sender (`CONTENT_BUCKET`).
2. Re-run the copy for the sandbox **without `--resume`** (M25), so copied
   roll-outs keep both their wall-clock times and their instants:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show announcements, roll-outs and announcement results with
   no failed rows.
3. **Pause announcement authoring** for the few minutes of the switch: no new
   templates or roll-outs, and no approvals. Nothing should be sending at that
   moment. Check the Announcements screen for SENDING roll-outs first.

## The flip

1. A small PR: `announcements_model = "v3"` in
   `infra/terraform/environments/free.tfvars`.
2. Re-run the copy just before the apply, while authoring is paused (the
   command in "Before the flip"); Result: OK, no failed rows.
3. Actions → Terraform → **plan**. Expect **0 to add, 11 to change, 0 to
   destroy**: the six Lambdas' environments (`ANNOUNCEMENTS_MODEL`, and
   `V3_TABLE_PREFIX` where it is new: announcement-sender, campaign-scheduler,
   announcement-feedback) and the "live" alias of five of them, which moves to
   the new version (announcement-feedback has no alias). The six:
   reference-api, campaign-scheduler, announcement-sender,
   announcement-feedback, tracking and points-engine. Anything else: stop.
4. **Apply.** The list responses are cached for up to a minute.

## Check after the flip (about 15 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Announcements → templates | open the list | the copied templates, with their emails |
| Announcements → templates | create one | it gets the next ID (ANC-000NN); it lists |
| Roll out | create a test roll-out to yourself, request approval | it is pending |
| Approvals | approve it as someone else | approved |
| (at its start time) | wait for the scheduler | with sending on: the email arrives and the roll-out shows SENT. With sending off (`announcement_sending_enabled = false`, the sandbox today): it stays APPROVED, as before the flip |
| The email | press "I've read this" | sending on only: the thank-you page; the outcome shows acknowledged; points arrive |
| History | open its outcome | sending on only: sent, delivered, acknowledged |
| Bell | as the recipient | sending on only: the new announcement notice |
| A roll-out sent before the flip | press its "I've read this" | still works (the copied row has its token); only if one was ever sent |

While sending is off, the rows marked "sending on only" can't be checked; they
are checked the first time sending is turned on.

If a step fails, note it with the time and send it to Claude. CloudWatch logs
for each Lambda have one line per step, with IDs and no content.

## Back out (minutes)

Set `announcements_model = ""`, merge, plan (the variables go, 0 to destroy),
apply. The Lambdas use today's tables again.

**Caveat:** anything created or sent while V3 was on exists only in the V3
tables. That includes new templates, roll-outs, recipients' rows and
acknowledgements. Today's tables never saw them. In the sandbox that's
acceptable. Before doing this anywhere that matters, decide whether those
rows need copying back.
