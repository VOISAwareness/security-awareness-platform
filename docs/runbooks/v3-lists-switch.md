# Switching lists, members and senders to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for user lists, their members and
the sender addresses (decision M29). Tracked in `docs/v3-wiring-status.md`.

## What the flip changes

With `lists_model = "v3"`, these five Lambdas use the V3 tables
`userlists-data`, `userlists-recipient-wise` and `sender-identities` instead
of `user-lists`, `user-list-members` and today's `sender-identities`:

- reference-api: the Recipients screens (lists, uploads, members, edit,
  delete) and Email IDs & Domains (the sender addresses);
- recipient-ingest: taking an uploaded list in;
- approval: whether a campaign's chosen list is ready;
- email-sender: who a campaign goes to;
- announcement-sender: who a roll-out goes to.

Each one **answers in today's shape**: the same routes, fields and logic. So
the frontend doesn't change and needs no rebuild. The uploaded CSV files stay
where they are (`uploads/recipients/`).

What stays on today's tables: campaigns and their results, and everything
else not listed above.

## Before the flip

1. Merge lists (b) (#464) and lists (c). With the setting off, the Terraform
   plan shows:
   - the five Lambdas' code and policies changing;
   - a new policy on the legacy functions' role (`v3-lists-read`);
   - **0 to destroy**.

   No environment changes.
2. Deploy: approval and email-sender ship through `deploy-lambda.yml`. Check
   that its run after the merge is green, so their zips carry `v3_lists.py`
   and `vshield_data.py`.
3. Re-run the copy for the sandbox **without `--resume`** (M29), so every
   list and sender has `legacyColumns` and every sender's email is as typed:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show `user-lists`, `user-list-members` and
   `sender-identities` with no failed rows. Members merged because two rows
   had one address in different case are expected (M6).
4. **Pause list work** for the few minutes of the switch. That means no
   uploads, no list edits and no sender changes. Also, nothing should be
   sending: check the Campaigns and Announcements screens for SENDING ones
   first.

## The flip

1. A small PR: `lists_model = "v3"` in
   `infra/terraform/environments/free.tfvars`.
2. Actions → Terraform → **plan**. Expect five Lambdas' environments
   changing (`LISTS_MODEL`, `V3_TABLE_PREFIX`): reference-api,
   recipient-ingest, approval, email-sender and announcement-sender. Expect
   **0 to destroy**. Anything else: stop.
3. **Apply.**

## Check after the flip (about 15 minutes, in the browser)

| Screen | Do | Expect |
|---|---|---|
| Recipients | open the list of lists | the copied lists, with their counts and breakdowns |
| Recipients | open a list's members, page through, search | the same people as before |
| Recipients | upload a small CSV as a new list | it goes UPLOADING → PROCESSING → READY; its members show |
| Recipients | upload it again with one person removed | READY; that person is gone |
| Recipients | rename the list, then delete it | renamed; then gone, with its members |
| Email IDs & Domains | open the list | the copied addresses, as typed, with their SES status |
| Email IDs & Domains | add an address, then delete it | added (SES emails its link); then gone |
| Start Campaign | pick a list, submit, approve as someone else | approval passes for a READY list; refuses an empty one |
| A test campaign to a list of yourself | let it send | the email arrives |
| A test roll-out to that list | let it send | the announcement arrives |

If a step fails, note it with the time and send it to Claude. CloudWatch logs
for each Lambda have one line per step, with IDs and no content.

## Back out (minutes)

Set `lists_model = ""`, merge, plan (the variables go, 0 to destroy), apply.
The Lambdas use today's tables again.

**Caveat:** anything created or changed while V3 was on exists only in the V3
tables. That includes new lists and their members, edits, deletions and
sender changes. Today's tables never saw them. In the sandbox that's
acceptable. Before doing this anywhere that matters, decide whether those
rows need copying back.
