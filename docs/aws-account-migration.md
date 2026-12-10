# Moving VShield to the Vodafone development AWS account

**What this document is for.** It is the plan for moving the whole platform
from the **sandbox AWS account** to the **Vodafone development AWS account**:
infrastructure, backend, data and frontend. The security hardening
(`docs/database-v3-migration.md` §11) and the V3 database (`docs/database-v3.md`)
are done in the same move, so the platform arrives in the Vodafone account
already hardened and already on V3.

The plan covers:

- the timeline;
- who does what;
- what other Vodafone teams must provide, and by when;
- the build;
- the data copy and conversion;
- the tests, the cut-over and the rollback.

The same timeline is published as `docs/migration-timeline.pdf`.

| | |
|---|---|
| Status | **Plan for team review, 10 Dec 2026** |
| From | Sandbox AWS account (where the platform runs today) |
| To | **Vodafone development AWS account.** A Vodafone production account comes later, as a separate move (§9) |
| Region | `ap-south-1`, unless Vodafone's cloud team requires another (§3) |
| Duration | **3 weeks** (15 working days), plus **one contingency week only if needed**. The code moves to two repositories in Vodafone's GitHub, and GitHub Actions deploy it. The lead does about 70% of the work (everything in AWS and the critical path); three members take the rest |
| Method | Infrastructure **built by hand** in the console: Terraform can't be used in the Vodafone account for now, so the Terraform in this repo is the exact specification of what to build. The data is copied and converted by a script |

In the rest of this document, **"the Vodafone account" means the Vodafone
development account.**

---

## 0. The plan in one page

**One cut-over instead of many.** The V3 runbook moves tables one at a time,
inside a live system, which takes months. Moving to a new account gives a
natural point to change everything at once:

- **The V3 tables are built directly in the Vodafone account.** Today's tables
  are not rebuilt there.
- **The copy script converts the data on the way in:** new keys, the status
  column, HTML moved to S3, announcements and results split, drafts moved into
  the main tables, `campaigns-catalog` dropped.
- **Every Lambda moves to V3 and to the hardened security model before the
  cut-over,** and is tested in the Vodafone account.
- **The copy is rehearsed twice,** each time followed by the full test
  checklist and, the second time, a rollback test.
- **The sandbox stays untouched for 30 days,** so going back is always possible.

This replaces the step-by-step order in the V3 runbook (`docs/database-v3-migration.md`
§3–4) and its "one table at a time" decision (D7). The target model (V3), the
decisions D1–D6 and P1–P3, and the security plan (§11) all stand.

**Who does what.** The lead owns everything in AWS and the critical path, about
70% of the work. The other three members take work that needs no AWS depth.

| Who | Share | Workstream |
|---|---|---|
| Lead | about 70% | **AWS and the critical path:** requests to other teams, the build sheet, the whole console build, the data-access module, the copy-and-convert script, every Lambda on V3, the Entra side of sign-in, both rehearsals, the cut-over and the rollback. Reviews and merges every PR |
| Member 2 | about 12% | **Frontend:** the API mapping and drafts, the Entra sign-in screens, sealed previews and CSP fixes |
| Member 3 | about 10% | **Testing:** test data, test accounts and inboxes, the test checklist and the security test matrix, running them in both rehearsals, the smoke test at cut-over |
| Member 4 | about 8% | **CI, documentation and coordination:** chasing other teams' answers, the CI security checks, the second check of every build-sheet row, drafts of the security approval pack, the freeze notice |

**How the lead's share fits.** Claude drafts the code: the data-access module,
the copy script, the Lambda changes, and help on the frontend and tests. The
lead reviews it, so the console build and the code move forward together. The
lead is the one person on the critical path, which is why the plan keeps a
contingency week.

**Timing:** 3 weeks planned, with go-live on day 13 and two rounds of fixes,
plus **one contingency week (days 16–20), used only if needed** for late
answers from other teams, larger fixes from the rehearsals, or Entra sign-in
waiting for its registration.

**What it needs:**

1. **The lead full time on this,** the three members on their parts, and a
   15-minute stand-up every morning.
2. **Other teams answering by the days in §3.** Each late answer moves the
   cut-over by about the same number of days.
3. **A feature freeze for the 3 weeks:** only this work is merged.
4. **Script (CLI) access to the Vodafone account** for the data copy.
5. **Agreement to one cut-over** into the new account.

**What is not inside the 3 weeks:**

- **The security review and penetration test.** They run on the security
  team's schedule. We hand over a finished setup and the approval pack in
  week 3.
- **The Vodafone production account.** It is built after security sign-off
  (§9).
- **Follow-ons:**
  - the CSP moves from report-only to enforced one week after the cut-over;
  - the sandbox is emptied 30 days after the cut-over.

---

## 1. Timeline, day by day

Days are working days. Day 1 starts once the plan is approved; if it falls over
the year-end holidays, expect slower answers from other teams. IDs in brackets
are items in `docs/aws-migration-checklist.md`. The same timeline, with a chart
by person, is in `docs/migration-timeline.pdf`; a three-page summary for
sharing is in `docs/migration-summary.pdf`.

| Day | Lead | Member 2 (frontend) | Member 3 (testing) | Member 4 (GitHub, CI, coordination) |
|---|---|---|---|---|
| 1 | Raise the requests to other teams (A3). List everything running in the sandbox (A1). Record the values not in Git: environment variables, schedules, thresholds (A2). Freeze sandbox changes (A6). Start reviewing the data-access module (N5). | Start the API mapping to the V3 fields and routes. | Prepare the test data set. | Split the current repository into two Vodafone GitHub repositories with history: backend (with docs) and frontend. Build sheet from the checklist CSV (A5). Start the request tracker (A4). |
| 2 | Region, prefix and tags (B2). IAM: GitHub sign-in (OIDC provider) and the deploy roles, limited to the two repositories' main branch (C2). Branch protection and repository variables in both repositories. | API mapping; drafts read from the main tables. | Test accounts in each role (needs the Entra registration, else placeholders). | CI in both repositories: tests, lint, security scans (N4). Cost alarm, Access Analyzer (B3, B4). Second checks of the IAM entries. |
| 3 | IAM: one least-privilege role per Lambda (C1). S3: assets bucket with every control: public access blocked, TLS only, policy, encryption, versioning, lifecycle, CORS, quarantine folder and scanning (D1–D7). Start the 26 tables (E1). | Messages for 409 and 429; temporary draft key. | Verify the test inboxes in SES (G3). Start the test checklist. | Log bucket (D8). Second checks of IAM and S3. Chase answers due on day 2. |
| 4 | Finish the 26 tables: keys, indexes, streams, TTL, backups, deletion protection (E1–E4). SQS queues with their dead-letter queues (F1, F2). SNS feedback topic (F4). Review the copy-and-convert script. | Finish the API mapping; start Entra sign-in screens. | Test checklist; security matrix (route × role). | SNS alarms topic (F3). Second checks of tables and queues. |
| 5 | EventBridge rules, all disabled (F5). SES domain identity, configuration set, event destination (G1, G2). SharePoint secret in SSM (H1). Data-copy role (C3). Safety export of the sandbox (O1). Dry-run review of the copy script. | Entra sign-in screens; replace the sandbox addresses in api.js, vite.config.js and the .env files (L1, L2). | Security matrix; first automated checks. | Log groups with 90-day retention (I8). The 13 alarms (M1). Code zips with their hashes, if the deploy workflow is not ready (I1). Review the dry-run report (O7). |
| 6 | Create the 18 Lambda functions with their settings and environment variables (I2, I3). API Gateway: API, stage, rate limits, access logs, CORS (J1, J2). Deploy workflow for the backend, with the account-ID check (N1, N2). | Entra sign-in screens. | Route check script (J6). | Enter the API routes from the sheet (J5). Second checks of the Lambda settings. Approval pack: diagrams and data classification. |
| 7 | Aliases, provisioned concurrency, event source mappings (disabled), permissions (I4–I7). The 7 integrations and the Entra token check (J3, J4). First automatic deploy of the backend from GitHub. | Sealed previews; frontend deploy workflow. | Run the route check; report wrong routes to the lead. | Finish entering the routes. Second checks of the API. |
| 8 | CloudFront: distribution, functions, policies, certificate (K1–K4). WAF (K5). Close the direct API address (K6). Frontend hosting (L4). Rehearsal 1: copy and convert, S3 copy, address rewrite, counters, insights rebuild (O2–O6). | First automatic frontend deploy (L3). CSP fixes. | Rehearsal 1: run the whole checklist (P3). | Second checks of CloudFront and WAF. Read the copy report (O7). |
| 9 | Fixes from rehearsal 1. Settings comparison against the build sheet. | Frontend fixes (P4). | Re-test the fixes. | Dashboard (M3). SES suppression list (G4). |
| 10 | Fixes. Prepare rehearsal 2. | Frontend fixes. | Re-test the fixes. | Chase anything still open. Approval pack drafts. |
| 11 | Rehearsal 2: full copy, security tests, rollback test. | Fix what rehearsal 2 finds on screens. | Rehearsal 2: the checklist and the security matrix. | Read the copy report. Approval pack drafts. |
| 12 | Go/no-go (Q2). Last fixes. | Last fixes. | Final re-test. | Freeze notice to authors and approvers (Q1). |
| 13 | Go-live (Q3): pause authoring in the sandbox, turn off its schedules, final copy, check the report, switch users, turn on the schedules and triggers, smoke test. | On hand for screen issues. | Smoke test (Q4). | Tell users the platform is live at the new address. |
| 14 | Monitoring and fixes. | Fixes. | Daily check of the main journeys. | Approval pack: final draft for the lead. |
| 15 | Monitoring and fixes. Review and hand over the security approval pack. | Fixes. | Daily check. | Hand over the documentation. |
| 16–20 | Days 16–20, only if needed: absorbs late answers from other teams (each late day moves go-live by about a day), larger fixes from the rehearsals, or Entra sign-in if the registration arrives late. | | | |

**Needed from other Vodafone teams:**

| By | What |
|---|---|
| Day 2 | Access to Vodafone's GitHub (create repositories) and to the Vodafone AWS account; the services we use allowed; network rules (VPC or not) |
| Day 3 | Encryption policy (customer-managed keys or not) |
| Day 5 | Microsoft Entra app registration with the app roles and test accounts |
| Day 8 | Domain names, DNS records, certificates; SES DNS records; SharePoint access; Lambda quota |
| Day 10 | Email allow-listing for the test inboxes |

**Milestones:** Repositories in Vodafone's GitHub (day 3); Platform built; rehearsal 1 (day 8); Live in the Vodafone account (day 13); Handover (day 15).

---

## 2. What arrives in the Vodafone account

**Data model: V3** (`docs/database-v3.md`), with the decisions in
`docs/database-v3-migration.md` §0:

- all HTML in S3;
- readable IDs, with existing ones kept;
- `events` kept;
- announcements split into templates and roll-outs;
- `campaigns-catalog` and `scenario-drafts` not created.

Since every table is new here, each one takes its V3 name.

**Tables: 26.**

- the 19 V3 tables;
- the 6 that stay as they are: `events`, `settings`, `notification-reads`,
  `insights-summaries`, `stats-daily`, `people-snapshots`;
- the new `audit-log`.

**Identity: Entra ID sign-in.**

- API Gateway checks the token on every protected route, using route groups
  and scopes.
- The code checks roles and record-level rules (runbook §11.8).
- If the Entra app registration is late, see §7, R2.

**Security: everything in runbook §11.3 that can be built now.**

- rate limits (S1);
- S3 hardening (S2, §11.9);
- access logs and log retention (S3);
- server-side identity and permissions (S4);
- the token check (S5);
- WAF with core rules, known bad inputs, IP reputation and per-IP rate rules
  (S6);
- safe HTML (S7);
- CSP in report-only mode (S8);
- least-privilege roles (S9);
- the audit log (S10);
- CI security checks (S11);
- the real CORS origin (S12);
- DKIM, SPF and DMARC (S13);
- the encryption choice (S14);
- the security tests (S15).

**Email: the account stays in the SES sandbox.**

- It sends only to verified test inboxes, because a development account must
  never email real employees (AGENTS.md rule 4).
- Production access is requested only if Vodafone decides that pilots to real
  people run from this account (§10).

---

## 3. What other teams must provide, and by when

Raise them all on day 1.

| # | Item | From | Needed by |
|---|---|---|---|
| P1 | Console access for the team (through Vodafone SSO), with rights to create the services below. Which actions are blocked by organisation policies (SCPs)? | Cloud platform team | **Day 2** |
| P2 | Confirmation that these services are allowed: Lambda, API Gateway (HTTP API), DynamoDB, S3, CloudFront, WAF, SES, SQS, SNS, EventBridge, CloudWatch, GuardDuty, IAM roles, an IAM OIDC provider for GitHub | Cloud platform team | **Day 2** |
| P3 | Region; naming standard; mandatory tags; cost centre and a cost alarm | Cloud platform team | **Day 2** |
| P4 | Network policy: must Lambdas run inside a VPC? | Cloud platform / network | **Day 2** |
| P5 | Encryption policy: are customer-managed KMS keys required? | Security | **Day 3** |
| P6 | **Entra app registration** in Vodafone's tenant, with the app roles (Admin, Campaign Manager, Campaign Creator, Approver, Employee), "assignment required", and test accounts in each role | Entra / identity team | **Day 5** |
| P7 | Script (CLI) access for the data copy, and a cross-account role to read the sandbox | Cloud platform team | **Day 5** |
| P8 | Deploying code from GitHub: approval for the GitHub OIDC trust and a deploy role (else code is uploaded by hand, §4.4) | Cloud platform + security | **Day 6** |
| P9 | Domains for the app and for the tracking and landing pages; DNS records; TLS certificates in ACM (`us-east-1` for CloudFront) | DNS team | **Day 8** |
| P10 | SES domain verification, DKIM, SPF and DMARC records | DNS + email team | **Day 8** |
| P11 | SharePoint report pull: an app registration or credentials for the new account (`docs/runbooks/sharepoint-report-pull.md`) | Entra / M365 team | **Day 8** |
| P12 | Service quotas: Lambda concurrent executions (new accounts can start very low), provisioned concurrency | Cloud platform | **Day 8** |
| P13 | Where the frontend is hosted in the Vodafone account | Cloud platform | **Day 8** |
| P14 | **Allow-listing the simulation emails** for the test inboxes with Vodafone's email security, so they arrive and links aren't pre-clicked by scanners | Email / messaging security | **Day 10** |
| P15 | Security review of the setup (the runbook §11.5 pack) | Security | Booked for after week 3 |

---

## 4. The build

### 4.1 The build sheet (day 1)

Every item to move, with its owner, checker, risk and day, is listed in
`docs/aws-migration-checklist.md` (and `.csv`, to import as the build sheet).

- **One spreadsheet, one row per setting.** Each row has: resource, setting,
  value, source, done by, checked by.
- **Where the values come from:**
  - the repo's Terraform, for everything that exists today;
  - `docs/database-v3.md` §4, for the tables and their indexes;
  - runbook §11, for the security settings.
- **Account details are swapped in:** account ID, names and ARNs are replaced
  with the new account's. A small script turns the Terraform values into the
  sheet, so nothing is retyped from memory.
- **Every row is entered by the lead and checked by Member 4** (reading the
  value in the console against the sheet) before it is ticked.
- **When the build is done,** a read-only comparison lists the new account's
  settings next to the sheet, and every difference is explained or fixed.

### 4.2 What gets built

| Resource | Count | Notes |
|---|---|---|
| Lambda functions | 18 | reference-api, campaigns-api, campaign-scheduler, approval, email-sender, send-worker, announcement-sender, announcement-feedback, tracking, tracking-worker, report-event, report-pull, recipient-ingest, package-extract, points-engine, insights-api, insights-builder, insights-summarise. Same runtimes as today (Python 3.12, and 3.14 for the five older functions), V3 code, one environment variable per table. campaign-reader is not moved: nothing calls it |
| Lambda aliases, provisioned concurrency, permissions, event source mappings | 3, 1, 21, 4 | SQS mappings created **disabled** until cut-over |
| DynamoDB tables | 26 | §2; point-in-time recovery, deletion protection, TTL column on outcomes and the audit log, encryption per P5 |
| API Gateway HTTP API | 1 API, `$default` stage, about 100 routes | V3 routes (`?status=`, `version` on PUT, publish, clone, submit); no drafts routes; JWT authorizer; throttling; access logs; CORS to the real origin |
| S3 | assets bucket, log bucket | Every §11.9 control from the start; `incoming/` folder with GuardDuty scanning |
| CloudFront | 1 distribution, origin access control, 2 functions, cache policy, response-headers policy | New domain and certificate; CSP report-only; WAF attached |
| WAF | 1 web ACL (`us-east-1`) | Runbook §11.8.1 rules |
| SQS, SNS, EventBridge | 4 queues, 2 topics, 4 rules | Rules created **disabled** until cut-over |
| SES | domain identity, configuration set, event destination, test inboxes | Stays in the SES sandbox (§2) |
| IAM | 18 Lambda roles (one each), deploy role, OIDC provider, data-copy role | Least privilege: each role lists only its own tables, indexes, folders and actions |
| CloudWatch | alarms, dashboard, log groups | 90-day retention; alarms from runbook §5.7 and §11 |
| Frontend | the built app | Hosting per P13; built with the new API address and Entra settings |

### 4.3 Order of the console build (lead)

| Days | Work | Check |
|---|---|---|
| 1 | Requests to other teams; build sheet | Every request raised |
| 2–3 | Access, IAM roles, hardened S3, encryption | Access Analyzer clean |
| 3–5 | 26 tables; queues, SNS, schedules (off), SES, log groups, alarms | Keys and indexes match the sheet; schedules disabled |
| 6–7 | Lambda functions, API routes, the token check | Every route answers as expected |
| 8 | CloudFront, WAF, certificates, frontend hosting | App loads over HTTPS; direct API address closed or useless without a token |
| 9–15 | Settings comparison; the infrastructure side of the rehearsals and the cut-over | Every difference explained |

### 4.4 Getting code into the new account

- **Preferred:** `deploy-lambda.yml` deploys to the Vodafone account through a
  GitHub OIDC role (P8), from `main` only.
- **Fallback:** each Lambda is uploaded by hand from a zip built by the same
  workflow, from a named commit on `main`. The commit and the code hash are
  recorded in the build sheet.
- **During the 3 weeks:** V3 code is merged to `main` behind the per-table
  settings and deployed only to the Vodafone account. The sandbox keeps
  running the current code until it is closed.
- **The deploy workflow checks the account ID** before every deploy, so code
  never lands in the wrong account.

---

## 5. Data: copy and convert

### 5.1 The copy-and-convert script (lead; Claude drafts it)

The script reads every sandbox table through a cross-account role and writes
the V3 shape in the Vodafone account.

| From (sandbox) | To (Vodafone account, V3) | Conversion |
|---|---|---|
| `scenarios` + `SD-` rows in `scenario-drafts` | `scenarios` | `status` from today's ownership columns; drafts become `DRAFT` rows with new `SC-` IDs and `draftOwner`; email body and browser page HTML written to S3 |
| `landing-pages` + `LD-` rows in `scenario-drafts` | `landing-page-catalogue` | Key `LandingPageID` → `landingPageId`; `status`; page HTML to S3; drafts as above |
| `announcements` | `announcement-templates` and `announcement-rollout` | Split by `kind`; body HTML to S3 |
| `campaigns` | `campaigns` | `status`, `draftOwner` where a draft; HTML frozen at launch moved to S3 |
| `recipients` | `campaign-outcome` and `announcement-outcome` | Split by campaign or roll-out; key becomes ID + recipient email; `expiresAt` column added (empty until compliance sets the period) |
| `events` | `events` | Unchanged |
| `users` | `master-user-database` | Key becomes the lower-cased email |
| `user-lists`, `user-list-members` | `userlists-data`, `userlists-recipient-wise` | `recordStatus` added |
| `sender-identities` | `sender-identities` | Key `id` → `senderIdentityId` |
| `training-*` (5 tables), `training-assignments` | the V3 training tables | PascalCase keys → camelCase; `status`; certificate HTML to S3; assignments keyed by `userEmail` |
| `gamification-rules`, `points-ledger` | the V3 tables | `EventOperation` → `scopeId`; `owner` → `userEmail` |
| `settings`, `notification-reads` | the same | Copied; ID counters carried over, so new IDs continue |
| `insights-summaries`, `stats-daily`, `people-snapshots` | the same | Rebuilt by insights-builder after the copy, not copied |
| `campaigns-catalog` | (none) | Not copied (D6) |

**How the script behaves:**

- **Existing IDs are kept** (runbook P1).
- **Old addresses are rewritten:** every old CloudFront address in HTML or
  stored URLs is replaced with the new domain.
- **It is safe to re-run:** a row that is already identical is skipped, and a
  stopped run carries on where it reached.
- **Before the real copy:** a dry run on sandbox data on days 3–4 lists every
  row that would not convert. Each one is fixed or explained before
  rehearsal 1.

### 5.2 S3

- **Every object is copied with its key unchanged,** so keys stored in rows
  stay valid.
- **HTML that moves out of the rows** is written to the folders V3 defines
  (`<folder>/<id>/body-v<version>.html`).

### 5.3 The copy report (must be all green)

| Check | Pass when |
|---|---|
| Rows | sandbox rows = Vodafone rows, per target table, accounting for splits and merges |
| Keys | every sandbox key has exactly one converted row |
| HTML | every S3 key exists, and the hash of its content = the hash of the old inline HTML (after the domain rewrite) |
| Old CloudFront domain left anywhere | 0 |
| References | every ID a row points at exists |
| Sample | 20 random rows per table, old and new side by side |
| Failed rows | 0 |

Personal data stays inside AWS: copies go account to account, never through a
laptop. A point-in-time export of every sandbox table is kept for 30 days as a
safety copy, then deleted.

### 5.4 The final copy at cut-over

- **Authoring is paused in the sandbox and its schedules turned off.** The
  script then copies everything changed since rehearsal 2.
- **No campaign or roll-out may be sending or scheduled** during the
  cut-over window.

---

## 6. Tests before go/no-go

These are run in rehearsal 1 (day 8) and rehearsal 2 (day 11), in the
Vodafone account, sending only to verified test inboxes. Member 3 owns the
checklist and automates what it can.

**Functional:**

- Entra sign-in works for each role, and each role sees only its own screens.
- Scenario, landing page and template: create, autosave a draft, resume,
  publish, clone, revise, delete.
- Campaign: create, submit, approve, schedule, send (to test inboxes), hold
  and resume.
- Tracking: open, click, the landing page, compromise (nothing typed is
  stored), report.
- Roll-out: send, acknowledge, feedback.
- Training: assign, play a SCORM package, quiz, certificate.
- Uploads: image, CSV list, package (size limits, scanning, safe unzipping).
- Points, leaderboard, My Space, Insights (totals match the copied data).
- Report pull from SharePoint.
- The scheduler starts a test campaign on time.

**Security (the S15 matrix):**

- **Who can call what:**
  - a protected route without a token gives `401`;
  - the wrong role gives `403`;
  - a forged actor or role parameter is ignored;
  - someone else's draft is unreadable.
- **Edge protection:**
  - rate limits return `429`;
  - WAF blocks a test pattern;
  - HTTP is refused.
- **Storage:**
  - the bucket can't be read except through CloudFront;
  - Access Analyzer is clean;
  - each Lambda role can't reach another Lambda's table (spot checks).
- **Logs and records:**
  - no log line holds a token or a submitted field;
  - admin actions appear in the audit log.

**Rollback (rehearsal 2):** users are pointed back at the sandbox and back
again, on test data.

---

## 7. What could go wrong

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | An answer from another team arrives late | The cut-over moves | All requests raised on day 1, each with a due day and an owner; a daily check on what is outstanding |
| R2 | Entra app registration not ready by day 5 | Sign-in can't be finished | Cut over with the token check off **in this development account only**, limited to the corporate network by WAF, and with the sandbox-style sign-in behind its flag; switch the token check on as soon as the registration arrives |
| R3 | One cut-over, with every table and Lambda changing at once | More can go wrong at the same moment | Two full rehearsals with the whole checklist; the copy report must be green; the sandbox stays untouched for rollback |
| R4 | Lambdas must run in a VPC (P4) | VPC endpoints and network set-up | About 3–5 extra days; known by day 2 |
| R5 | A setting is mistyped in the console | Hard-to-find errors | Build sheet with two-person checks; the settings comparison; both rehearsals |
| R6 | Old CloudFront addresses left in stored HTML | Broken pictures | The copy rewrites them; the report check "old domain left = 0" |
| R7 | Tracking links in emails already sent point at the sandbox | Late clicks recorded in the wrong account | Cut over when no campaign is live; keep the sandbox's tracking running for 30 days and copy its late events across at the end |
| R8 | A test campaign reaches a real employee | Breaks AGENTS.md rule 4 | The account stays in the SES sandbox; only verified test inboxes |
| R9 | Code deployed to the wrong account | Either account broken | The account-ID check in the deploy workflow (§4.4) |
| R10 | Work outside this plan is merged during the 3 weeks | The copy or the build goes stale | Feature freeze; only this work is merged |
| R11 | Rehearsal 1 or 2 finds more than a few days of fixes | Go-live moves | The contingency week (days 16–20); if rehearsal 2 still fails, go-live waits |
| R12 | Costs differ from the sandbox (no free tier, full security set) | A higher monthly bill than `docs/cost-estimate.md` | Re-estimate with the WAF, GuardDuty and logging costs (runbook §11.10); a cost alarm from day 1 |
| R13 | The lead is the only person on the critical path | Illness or other work stops the build | A daily handover note keeps the build sheet, open issues and next steps current; Member 4 knows the build sheet from the second checks; the contingency week |

---

## 8. Go/no-go and rollback

**Go only when all of these hold:**

- the build sheet is complete and checked;
- rehearsal 2's checklist and copy report are green;
- the rollback was rehearsed;
- DNS, SES and certificates are verified;
- quotas are raised;
- no campaign or roll-out is sending or scheduled in the window;
- the security approval pack is ready to hand over.

**Rollback:**

- **Before users are switched,** nothing has changed for them; stop and fix.
- **After the switch:**
  1. Point users back at the sandbox.
  2. Turn its schedules back on.
  3. Re-enter any work done in the Vodafone account since the switch. A small
     reverse script handles the common records; the window is short by design.
- The sandbox is kept unchanged for **30 days.** Its tracking stays on for
  links in old emails (R7).
- Then **all company data is deleted from the sandbox** and its resources are
  shut down: it is not a Vodafone account, so it must not keep Vodafone data.

---

## 9. After the 3 weeks

- **Security review and penetration test,** on the security team's schedule,
  from the pack handed over in week 3.
- **CSP enforced** one week after the cut-over, once the report-only phase
  shows no false alarms.
- **The sandbox emptied and closed** 30 days after the cut-over.
- **The Vodafone production account,** about 1–2 weeks after security
  sign-off. It is a copy of the finished development account, using the same
  build sheet, data rules and checks. The first real company-wide campaigns
  run from there.
- **Terraform:** asking for Terraform (or another infrastructure-as-code tool)
  in the Vodafone accounts is strongly recommended before the production move.
  The existing Terraform can then import what was built by hand, and
  production becomes an apply instead of a second manual build.

---

## 10. Decisions needed now

| Decision | Owner |
|---|---|
| Approve the one-cut-over plan in 3 weeks, replacing the table-by-table order in the V3 runbook | team |
| Free the lead full time and name members 2–4 for their parts; daily stand-up | team lead |
| Feature freeze for the 3 weeks | team + product |
| Cut-over window (no campaign live) and the date of day 1 | product |
| Raise the §3 requests on day 1, each with an owner | lead (Member 4 chases them) |
| Whether any pilot campaigns to real people run from the development account (needs SES production access), or only from production | product + security |
| Ask for Terraform or IaC access in the Vodafone accounts before the production move | team + cloud platform |
