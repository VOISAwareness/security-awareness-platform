# Switching scenarios and landing pages to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for the first two content types.
Two parts: the wiring (this change, nothing visible) and the flip (one more
small PR). Read this before the flip.

## What the flip changes

With `content_model = "v3"` reference-api serves `/scenarios` and
`/landing-pages` from the V3 tables (`security-awareness-poc-v3-scenarios`,
`...-v3-landing-page-catalogue`, with audit rows in `...-v3-audit-log` and ID
counters in `...-v3-settings`). Every other route stays on today's tables, and
so do today's `settings` (measure targets and the other counters).

The rows have a **different shape** (`landingPageId`, `emailBodyHtml`, a
`version` on every save, drafts as rows with `?status=DRAFT`). The frontend
translates that when it is built with `VITE_CONTENT_MODEL=v3` (#447). So **the
API and the frontend switch together**. The old frontend against the V3 API
shows broken scenario and landing page screens; the V3 frontend against the
old API does the same.

## Wiring (merged first, changes nothing)

- `V3_TABLE_PREFIX`, `CONTENT_MODEL` and `ALLOW_REQUEST_IDENTITY` reach the Lambda
  **only** when `content_model = "v3"`. Off, the Terraform plan for this change
  shows no change to the Lambda's settings, and the Lambda's code is the only
  difference (it ships the V3 modules, which nothing calls).
- The V3 modules name their tables with `V3_TABLE_PREFIX`, ahead of
  `SETTINGS_TABLE` and the rest, so they never read today's tables by accident.
- A plan with `content_model = "v3"` and `v3_tables = false` is refused.

## The flip (separate PR, when you are ready)

1. Merge the flip PR: `content_model = "v3"` and `allow_request_identity = true`
   in `infra/terraform/environments/free.tfvars`. (`allow_request_identity`
   takes who is calling from the picked profile, because the sandbox has no
   sign-in yet. Never in the Vodafone account.)
2. Actions → Terraform → **plan**. Expect the reference-api Lambda changing
   (three new environment variables), **0 to destroy**. Anything else: stop.
3. Build the frontend with `VITE_CONTENT_MODEL=v3` and have it ready.
4. **Apply**, then deploy that frontend straight away, the way the frontend is
   deployed today. The two are minutes apart at most.
5. List responses are cached for 60 seconds: wait a minute, or reload twice.

## Check after the flip (about 10 minutes, as a person in the browser)

| Screen | Do | Expect |
|---|---|---|
| Scenarios | open the list | the copied scenarios, with their pictures; the 3 odd-ID test entries are not there (M3) |
| Scenarios | open one | the email body and browser page show |
| Scenarios | create, edit, save, publish | it gets the next ID (SC-139 or later); publish works |
| Scenarios | copy one; start a revision of your own | a draft appears in your drafts only |
| Scenarios | delete your draft | it is gone; a published one needs the confirm |
| Landing pages | the same six steps | the same; catalogue cards show (previews come with #448) |
| Start New Campaign | steps 3 and 4 | scenarios and landing pages load and can be picked |
| Two tabs | save the same draft in both | the second gets "someone else changed this, reload" |

If a step fails, note which and the message on screen; send it to Claude with
the time. CloudWatch logs for `security-awareness-poc-reference-api` have a
`v3 content` line per request with the route and status, and no content.

## Back out (minutes)

1. Set `content_model = ""` and `allow_request_identity = false`, merge, plan
   (the three variables disappear, 0 to destroy), apply.
2. Deploy the frontend built without `VITE_CONTENT_MODEL`.

Today's tables were never changed, so they carry on as they were. Anything
created in V3 mode stays in the V3 tables only; in the sandbox that is fine.
The V3 tables themselves stay (deletion protection, and the Terraform role
can't delete tables).

## Not part of this switch

Campaign launch and the other Lambdas still read today's tables. Announcement
templates, campaigns, results and the rest move in later, separate PRs.
