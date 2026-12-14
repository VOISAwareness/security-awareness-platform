# Switching scenarios and landing pages to the V3 tables (sandbox)

Phase 4 of `docs/runbooks/v3-rehearsal.md`, for the first two content types.
Two parts: the wiring (this change, nothing visible) and the flip (one more
small PR). Read this before the flip.

## What the flip changes

With `content_model = "v3"` tracking shows a campaign's catalogue landing
page (the one it names by `landingPageId`, when it has no copy of its own)
from V3 `landing-page-catalogue`, its HTML from S3 (M38). And reference-api
serves `/scenarios` and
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

## Before the flip: what must be merged first

V3 list rows carry no HTML (D1), so every screen that shows, copies or edits a
scenario's email or a landing page reads the full record first:

- [x] **Screens read the full record** (`src/services/fullRecord.js`). This
  covers:
  - Start New Campaign: copying a scenario into a campaign, the scenario
    details, the landing page step and its picker;
  - the Scenarios page: details and Clone;
  - the scenario editor, when it opens an existing scenario.

  Without it, a campaign would get an empty email, and the editor would open
  a scenario empty and could save over it.
- [x] **Draft autosave on V3.** The editors keep autosaving to
  `/scenario-drafts` and `/landing-page-drafts` (M23, #454). With the switch on
  they are served from V3's `scenario-drafts`, copied unchanged (M39), so a
  person's autosaves are still there after the flip. The table is created by
  the `terraform apply` after the drafts PR merges, and filled by the copy.

**A campaign's landing page.** The tracking Lambda serves the campaign's own
copy of the page (`landingPageContent`) first. Only without one does it look
the page up by ID: in today's `landing-pages`, or with the switch on in V3
`landing-page-catalogue` (M38), so a page made or changed after the flip is
the one shown. A page deleted in V3 shows the standard awareness page, as a
page removed from today's table does. In V3 the landing page step also:

- always puts the page's HTML into the campaign;
- refuses to go on with a page it could not read.

Campaigns created before the flip keep working as they are.

## The flip (separate PR, when you are ready)

The frontend has no hosting yet: everyone runs it locally (`npm run dev` in
`frontend/VShield`). "The V3 frontend" means that same app started with
`VITE_CONTENT_MODEL=v3`.

1. Merge the flip PR: `content_model = "v3"` and `allow_request_identity = true`
   in `infra/terraform/environments/free.tfvars`. (`allow_request_identity`
   takes who is calling from the picked profile, because the sandbox has no
   sign-in yet. Never in the Vodafone account.) Merging changes nothing until
   the apply.
2. Ask people to stop editing scenarios and landing pages, and to close the
   app, until step 5. Then re-run the copy (with or without `--resume`), so
   the newest autosaves are in V3's `scenario-drafts`:
   `python3 copy_convert.py --source-prefix security-awareness-poc --target-prefix security-awareness-poc-v3 --target-bucket <bucket> --out v3-copy`
   The report must show `scenario-drafts`, `scenarios` and `landing-pages`
   with no failed rows. An autosave made after this and before the apply
   stays on today's table only; that is what the pause is for.
3. Actions → Terraform → **plan**. Expect **0 to add, 4 to change, 0 to
   destroy**: two Lambdas, reference-api (`CONTENT_MODEL`, `V3_TABLE_PREFIX`,
   `ALLOW_REQUEST_IDENTITY`) and tracking (`CONTENT_MODEL`, `V3_TABLE_PREFIX`,
   `CONTENT_BUCKET`), and each one's "live" alias, which moves to the new
   version. Anything else: stop.
4. **Apply.**
5. Start the app with V3 on, straight away:
   `cd frontend/VShield && VITE_CONTENT_MODEL=v3 npm run dev`
   Everyone else who uses the sandbox app does the same. The old app against
   the V3 API shows broken scenario and landing page screens.
6. List responses are cached for 60 seconds: wait a minute, or reload twice.

## Check after the flip (about 10 minutes, as a person in the browser)

| Screen | Do | Expect |
|---|---|---|
| Scenarios | open the list | the copied scenarios, with their pictures; the 3 odd-ID test entries are not there (M3) |
| Scenarios | open one | the email body and browser page show |
| Scenarios | create, edit, save, publish | it gets the next ID (SC-139 or later); publish works |
| Scenarios | copy one; start a revision of your own | a draft appears in your drafts only |
| Scenarios | delete your draft | it is gone; a published one needs the confirm |
| Landing pages | the same six steps | the same; cards show each page's preview picture once the page is saved in V3 (copied pages have none until then) |
| Start New Campaign | steps 3 and 4 | scenarios and landing pages load and can be picked |
| Two tabs | save the same draft in both | the second gets "someone else changed this, reload" |
| Scenario editor | open the Drafts tab | the autosaves from before the flip are listed; open one, change it, wait for the autosave, reload: the change is there |
| A campaign created before the flip, with a catalogue landing page and no copy of its own | click its test email | the landing page shows; after editing that page in V3, a new click shows the edit |

If a step fails, note which and the message on screen; send it to Claude with
the time. CloudWatch logs for `security-awareness-poc-reference-api` have a
`v3 content` line per request with the route and status, and no content.

## Back out (minutes)

1. Set `content_model = ""` and `allow_request_identity = false`, merge, plan
   (reference-api's three variables and tracking's three disappear, 0 to
   destroy), apply.
2. Start the app without `VITE_CONTENT_MODEL` again (`npm run dev`).

Today's tables were never changed, so they carry on as they were. Anything
created in V3 mode stays in the V3 tables only; in the sandbox that is fine.
The V3 tables themselves stay (deletion protection, and the Terraform role
can't delete tables).

## Not part of this switch

Campaign launch and the other Lambdas (apart from tracking's catalogue page)
still read today's tables. Announcement
templates, campaigns, results and the rest move in later, separate PRs.
