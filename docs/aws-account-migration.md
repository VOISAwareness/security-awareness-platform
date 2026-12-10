# Moving VShield to the Vodafone development AWS account

**What this document is for.** It is the roadmap for moving the whole
platform from the **sandbox AWS account** to the **Vodafone development AWS
account**:
infrastructure, backend, data and frontend. It sets the expectations on time,
lists what other Vodafone teams must provide, and gives the build, data copy,
test, cut-over and rollback steps. It also shows how the move fits with the two
other pieces of work in flight: the security hardening
(`docs/database-v3-migration.md` §11) and the V3 database
(`docs/database-v3.md`, runbook in `docs/database-v3-migration.md`).

| | |
|---|---|
| Status | **Plan for team review, 10 Dec 2026** |
| From | Sandbox AWS account (where the platform runs today) |
| To | **Vodafone development AWS account.** A Vodafone production account comes later, as a separate move (§8) |
| Region | `ap-south-1`, unless Vodafone's cloud team requires another (to confirm, §2) |
| Method | **Built by hand** in the AWS console: Terraform can't be used in the Vodafone account for now. The Terraform in this repo is used as the exact specification of what to build |
| Duration | **2–3 weeks for the move itself**, once the prerequisites in §2 are in place (§0) |

---

In the rest of this document, **"the Vodafone account" means the Vodafone
development account.**

## 0. Expectations in one page

**What the 2–3 weeks cover.** Rebuilding today's platform in the Vodafone
account, with the security baseline built in from the start. Then copying the
data, testing everything end to end, switching users over, and watching the
first days.

**What they don't cover.** The V3 database redesign and Microsoft Entra ID
sign-in. Both need code that isn't written yet. They follow the move, in the
Vodafone account (§1, §8).

**Why it takes 2–3 weeks and not a few days:**

- **About 300 settings across 30 kinds of resource, built by hand:**
  - 19 Lambda functions;
  - 24 DynamoDB tables with their indexes;
  - about 100 API routes;
  - 15 IAM roles with 26 policies;
  - CloudFront, queues, schedules, alarms and SES.

  Each one is entered in the console, then checked by a second person. Without
  Terraform there is no "apply and compare", so care replaces automation.
- **Other teams' lead times are outside our control:**
  - SES set-up for the new account;
  - DNS records for the domain and email authentication;
  - certificates;
  - service quota increases;
  - allow-listing the simulation emails with Vodafone's email security;
  - security review of the setup.
- **The data copy is rehearsed** before the real cut-over, and the whole
  platform is tested end to end in the new account before any user moves.

**What can move the date.** The plan assumes the §2 prerequisites are
requested in week 0 and arrive by the end of week 1. **Each week of delay on
DNS, email allow-listing or quotas moves go-live by about the same.**
Anything that changes the architecture, such as a rule that Lambdas must run
inside a VPC, adds at least a week (§6, R4).

| Week | Focus | Exit criterion |
|---|---|---|
| **0** (now) | Request every prerequisite; prepare the build sheet; agree the cut-over date | All §2 requests raised, with owners and dates |
| **1** | Build the foundations: access, IAM, S3, DynamoDB, queues, schedules (switched off), SES, Lambdas | Every row of the build sheet done and checked by a second person |
| **2** | API, CloudFront, WAF, frontend; data copy rehearsal; end-to-end and security testing | The §5.4 test checklist all green; rollback rehearsed |
| **3** | Go/no-go, cut-over, then watching the first days | 5 working days without a severity-1 issue |

**After the move** (estimates, to be revisited at the end of week 2): Entra
sign-in and the security code items by week 7, database V3 by week 14, and the
production account from week 14. The full timeline is in §0a.

---

## 0a. Overall timeline: the move, security, sign-in, V3 and production

Week 0 starts once this plan is approved. If the first weeks fall over the
year-end holidays, other teams' lead times are likely to add about a week.
Dates after week 3 are estimates, to be revisited at the end of week 2. The
same timeline is published as `docs/migration-timeline.pdf`.

| When | Track | Work | Done when |
|---|---|---|---|
| Week 0 | Move to the Vodafone development account | Prerequisites and build sheet | Every request raised, with an owner and a date |
| Week 1 | Move to the Vodafone development account | Build the foundations | Every build-sheet row entered and checked by a second person |
| Week 2 | Move to the Vodafone development account | API, CloudFront, WAF, frontend; data rehearsal; tests | Test checklist and copy report all green |
| Week 3 | Move to the Vodafone development account | Cut-over and the first days | 5 working days without a severity-1 issue |
| Weeks 3–7 | Move to the Vodafone development account | Sandbox kept read-only, then its data deleted | Sandbox emptied and closed |
| Weeks 1–2 | Security hardening | Security baseline, built into the move | Security checks in the test checklist pass |
| Week 1 | Security hardening | Security checks in CI | CI fails on a high or critical finding |
| Weeks 1–4 | Security hardening | Data-access module: server-side permissions, audit log | Contract and permission tests pass in CI |
| Weeks 4–7 | Security hardening | Author HTML made safe, CSP, security tests | Security test suite green |
| Weeks 8–13 | Security hardening | Security approval pack and review | Security sign-off |
| Week 0 | Sign-in with Entra ID | Entra app registration requested | App registration and roles created in Vodafone's tenant |
| Weeks 4–6 | Sign-in with Entra ID | Entra sign-in and token check on the API | Only signed-in people with a role can call protected routes |
| Weeks 1–4 | Database V3 | Groundwork: settings per table, contract tests, dry-run report | Dry-run report reviewed by the team |
| Week 5 | Database V3 | Step 1: landing pages | Copy report green; screens checked |
| Week 6 | Database V3 | Step 2: scenarios | 0 rows left in the old shape |
| Week 7 | Database V3 | Step 3: announcements split | Counts and counters match |
| Week 8 | Database V3 | Step 4: training content | Copy report green |
| Week 9 | Database V3 | Step 5: people and lists | Copy report green |
| Weeks 10–11 | Database V3 | Step 6: campaigns, results, events | Copy report green; 48 hours watched |
| Week 12 | Database V3 | Step 7: assignments, points, rules | Copy report green |
| Weeks 13–14 | Database V3 | Steps 8 and 9: insights, clean-up | Only V3 tables remain |
| Weeks 14–16 | Vodafone production account | Move to the production account | Production live (date to be agreed) |

**Milestones**

| When | Milestone |
|---|---|
| End of week 3 | **M1** Platform running in the Vodafone development account |
| End of week 6 | **M2** Entra sign-in live |
| End of week 7 | **M3** Security code items done |
| End of week 13 | **M4** Security sign-off |
| End of week 14 | **M5** Database V3 complete |
| End of week 16 | **M6** Production account live (indicative) |

---

## 1. How the move fits with the security and V3 work

Three changes are in flight at once: a new account, a hardened setup and a
new data model. Doing all three in one step would make any failure hard to
trace, and V3's code doesn't exist yet. The plan therefore separates them:

| Option | What | Verdict |
|---|---|---|
| A | **Move today's design, with the security baseline built in from day one.** V3 and Entra follow in the Vodafone account | **Recommended.** It fits the 2–3 weeks; there is one change of account and nothing else at the same time. Building the hardened settings now costs no more than building the old ones |
| B | Move today's design exactly as it is, harden later | Builds every resource twice by hand. Not recommended |
| C | Build V3 directly in the new account and convert the data during the move | V3's code isn't written. Two big changes in one cut-over. Months, not weeks. Not recommended |

**Why the full security set is built here, although this is a development account.** Building it now means:

- this account already looks like the future production account, so the production move (§8) is a copy, not a new design;
- the security reviewers can check a working setup, not a plan;
- the security tests (S15) run against the real controls.

**What Option A takes from the other two plans:**

| From | Included in the move | Left for later |
|---|---|---|
| Security (§11) | S1 rate limits; S2 S3 hardening (§11.9); S3 log retention and API access logs; S6 WAF with the full rule set (core rules, known bad inputs, IP reputation, rate rules); GuardDuty malware scanning of uploads; S3 access logs; 90-day log retention; S9 least-privilege roles (written fresh for the new account); S12 real CORS origin; S13 DKIM, SPF and DMARC (needed for the new account anyway); the S14 encryption choice made at creation (customer-managed KMS keys if security prefers them) | S4 and S5 (identity from Entra: code and Phase 7), S7 (HTML sanitising: code), S8 CSP enforcement (after report-only), S10 audit log (code, with G3), S11 CI checks (repo only, can go in at any time), S15 tests |
| V3 database | `campaigns-catalog` is **not** created (D6). Tables are created with point-in-time recovery, deletion protection and the TTL column ready. IDs and the ID counters are copied unchanged (P1) | Everything else in the runbook's steps 1–9, done after the move |

---

## 2. What other teams must provide (start in week 0)

These have the longest lead times. Raise them all on the first day.

| # | Item | From | Blocks | Notes |
|---|---|---|---|---|
| P1 | Console access for the team (through Vodafone SSO), with rights to create the services below | Cloud platform team | Everything | Ask which actions are blocked by organisation policies (SCPs) |
| P2 | Confirmation that these services are allowed: Lambda, API Gateway (HTTP API), DynamoDB, S3, CloudFront, WAF, SES, SQS, SNS, EventBridge, CloudWatch, IAM roles, an IAM OIDC provider for GitHub | Cloud platform team | Week 1 | A blocked service changes the design |
| P3 | Region; naming standard; mandatory tags; cost centre and a cost alarm | Cloud platform team | Week 1, day 1 | The repo's `prod.tfvars` already lists these values as CHANGE-ME; the same list applies to this development account |
| P4 | Encryption policy: are customer-managed KMS keys required? | Security | Week 1, day 2 | Decides S14 before the tables and bucket are created |
| P5 | Network policy: must Lambdas run inside a VPC? | Cloud platform / network | Week 1 | If yes: VPC endpoints for DynamoDB and S3 (free), and for SQS, SES and others (paid), and about one extra week (§6, R4) |
| P6 | Domains for the app and for the tracking and landing pages; DNS records | DNS team | Week 2 | The tracking domain is chosen with security, so public pages don't give the exercises away |
| P7 | TLS certificates in ACM (`us-east-1` for CloudFront) | Cloud platform / DNS | Week 2 | DNS validation needs P6 |
| P8 | **SES sending limits.** A new account starts in the SES sandbox: 200 emails a day, only to verified addresses. That suits a development account, which must never email real employees (AGENTS.md rule 4). Production access is requested only if Vodafone decides that pilot campaigns to real people run from this account (§10) | AWS support request, raised by us, approved by the account owner | Pilots to real people, if any | Test inboxes are added as verified identities |
| P9 | SES domain verification, DKIM, SPF and DMARC records | DNS + email team | Real sends | Without them, simulations land in spam or fail |
| P10 | **Allow-listing the simulation emails** with Vodafone's email security (gateway and Defender rules), so they reach inboxes and links aren't pre-clicked by scanners | Email / messaging security | Real campaigns | Pre-clicks would mark people as caught when they weren't |
| P11 | Service quotas: Lambda concurrent executions (new accounts can start very low), provisioned concurrency, SES rate | Cloud platform (quota request) | Load and go-live | Ask for at least today's limits |
| P12 | Deploying code from GitHub: approval for the GitHub OIDC trust and a deploy role | Cloud platform + security | Automated deploys | If refused, code is uploaded by hand (§4.5) |
| P13 | SharePoint report pull: an app registration or credentials for the new account | Entra / M365 team | Report pull | See `docs/runbooks/sharepoint-report-pull.md` |
| P14 | Security review of the setup (the §11.5 pack) | Security | Go-live | Start early with the architecture diagram |
| P15 | Where the frontend is hosted in the Vodafone account | Cloud platform | Week 2 | Today's hosting isn't in Terraform (runbook F15) |

---

## 3. What gets rebuilt

From the Terraform in this repo (`infra/terraform/`), which describes the
sandbox exactly. Each line becomes a group of rows in the build sheet (§4.1).

| Resource | Count | Notes for the new account |
|---|---|---|
| Lambda functions | 19 | reference-api, campaigns-api, campaign-scheduler, campaign-reader, approval, email-sender, send-worker, announcement-sender, announcement-feedback, tracking, tracking-worker, report-event, report-pull, recipient-ingest, package-extract, points-engine, insights-api, insights-builder, insights-summarise. Python 3.14, same memory and timeouts, environment variables pointing at the new names |
| Lambda aliases, provisioned concurrency | 3, 1 | `live` aliases; provisioned concurrency needs the quota (P11) |
| Lambda permissions, event source mappings | 21, 4 | API Gateway, EventBridge, SNS and S3 invoke rights; the SQS mappings are created **disabled** until cut-over |
| DynamoDB tables | **24** (25 today, without `campaigns-catalog`) | Same keys and indexes; point-in-time recovery and deletion protection on; encryption per P4 |
| API Gateway HTTP API | 1 API, `$default` stage, about 100 routes, 7 integrations | Throttling (§11.8.1) and CORS set to the real origin |
| S3 | the assets bucket, plus a new log bucket | Names are global, so new names; hardened per §11.9 from the start |
| CloudFront | 1 distribution, origin access control, 2 functions, cache policy, response-headers policy | New domain and certificate (P6, P7); WAF attached (S6) |
| SQS | 4 queues (send chunks and tracking follow-ups, each with a dead-letter queue) | Same settings |
| SNS | 2 topics, 2 subscriptions | Alarm emails go to the team's distribution list |
| EventBridge | 4 rules: scheduler every minute, keep-warm every 5 minutes, insights builder, report pull | Created **disabled** until cut-over, so the new account doesn't send or pull early |
| SES | identities, a configuration set, an event destination | Domain identity with DKIM (P9); verified test inboxes; production access only if pilots run here (P8) |
| IAM | 15 roles, 26 inline policies, 13 attachments, 1 OIDC provider | Written for the new account's ARNs, least privilege (S9) |
| CloudWatch | 13 alarms, 1 dashboard, a log group per Lambda | Log retention set (90 days); API access logs on |
| WAF | 1 web ACL (new) | §11.8.1 rules; `us-east-1`, because it protects CloudFront |
| Frontend | the built app | Hosting per P15; built with the new API address |

---

## 4. The build, step by step

### 4.1 The build sheet (week 0)

Without Terraform, the build sheet is what keeps the console work exact.

- **One spreadsheet, one row per setting.** Each row has: resource, setting,
  value, source (the Terraform file and line), done by, checked by, date.
- **Values come from the Terraform in this repo,** with the account ID, names
  and ARNs swapped for the new account's. A small script turns the Terraform
  values into the sheet, so nothing is retyped from memory.
- **Every row is entered by one person and checked by another,** in the
  console, before it is ticked.
- **When the build is done,** a read-only comparison script (if the cloud team
  allows CLI read access) lists the new account's settings next to the
  sandbox's, and every difference is explained or fixed.
- **No changes in the sandbox during the move** except urgent fixes, so the
  thing being copied doesn't move. Each fix is added to the sheet.

### 4.2 Week 1: foundations

| Day | Work | Check |
|---|---|---|
| 1 | Access and roles for the team (P1). Region, tags, cost alarm (P3). IAM roles and policies for the 19 Lambdas, least privilege, written for the new ARNs | Each role lists only its own tables, folders and actions |
| 2 | S3: the assets and log buckets with all §11.9 controls. DynamoDB: 24 tables with keys, indexes, point-in-time recovery, deletion protection, encryption (P4) | Bucket "block public access" on; IAM Access Analyzer shows no public or shared resource; table keys and indexes match the sheet |
| 3 | SQS queues and dead-letter queues; SNS topics; EventBridge rules (**disabled**); SES domain identity, configuration set and event destination | Schedules show "disabled"; SES identity "pending" until the DNS records exist |
| 4–5 | Lambdas: create the 19 functions, set environment variables, upload the code (§4.5), create aliases, provisioned concurrency, permissions; SQS mappings (**disabled**) | Each function runs a harmless test event (a GET, or a "dry run") and logs one structured line |

### 4.3 Week 2: API, edge, data and tests

| Day | Work | Check |
|---|---|---|
| 6 | API Gateway: the API, about 100 routes, 7 integrations, the stage, throttling, CORS, access logs. CloudFront: the distribution, origin access control, functions, headers, certificate, WAF | Every route in the sheet answers (expected status); the direct `execute-api` address is closed or useless (S6) |
| 7 | Frontend built with the new API address and hosted (P15) | The app loads over HTTPS on the new domain; security headers present |
| 8 | **Data copy rehearsal** (§5) into the new account | The copy report is all green |
| 9–10 | **End-to-end and security tests** (§5.4) | Checklist all green; rollback rehearsed once |

### 4.4 Week 3: cut-over and the first days

| Day | Work |
|---|---|
| 11 | **Go/no-go meeting** (§7). Announce the freeze window to authors and approvers. Confirm that no campaign or roll-out is sending or scheduled during the window |
| 12 | **Cut-over** (about half a day): (1) pause authoring in the sandbox (banner); (2) disable the sandbox schedules; (3) final copy of everything changed since the rehearsal; (4) check the copy report; (5) switch users to the new address (DNS or link); (6) enable the schedules and SQS mappings in the Vodafone account; (7) smoke test; (8) open for use |
| 13–15 | Watching: alarms, SES bounces and complaints, Lambda errors, throttling, WAF blocks. Daily check-in. The sandbox stays as it is, read-only, for rollback (§7) |

### 4.5 Getting code into the new account

- **Preferred:** `deploy-lambda.yml` deploys to the Vodafone account through a
  GitHub OIDC role (P12), from `main` only, as today.
- **If that isn't allowed:** each Lambda is uploaded by hand from a zip built
  by the same workflow (as an artefact), always from a named commit on `main`.
  The commit is recorded in the build sheet. Two people check the function's
  code hash after each upload.
- **The workflows that point at the sandbox must not deploy to the wrong
  place.** `deploy-lambda.yml` and `terraform.yml` are changed in the same week
  as the cut-over: the deploy targets the Vodafone account, and the Terraform
  workflow is limited to the sandbox until the sandbox is closed (§7).

---

## 5. Data

### 5.1 DynamoDB

- **A copy script with a cross-account role:** read each table in the sandbox,
  write it to the same table in the Vodafone account.
  - Idempotent: a re-run skips rows that are already the same.
  - Resumable: if it stops, it carries on from the table and row it reached.
  - It writes a report (§5.3).
  - The data is small enough for this to take minutes.
- **The same script does the final copy at cut-over:** only rows changed since
  the rehearsal (`modifiedAt` and the tracking timestamps).
- **A safety copy first:** a point-in-time export of every sandbox table to S3,
  kept for 30 days.
- **IDs and counters are copied unchanged** (runbook P1), so new records carry
  on from the last number.
- **The insights snapshots** are rebuilt by insights-builder in the new account
  rather than copied.
- **The SES suppression list** (addresses that bounced) can't be copied. It is
  exported and re-added in the new account.

### 5.2 S3

- **Every object is copied with its key unchanged** (`aws s3 sync`, with a
  bucket policy allowing the copy role). Keys stored in rows therefore stay
  valid.
- **Stored full addresses must be rewritten.** When a picture is uploaded, its
  full CloudFront address is written into the email or page HTML, and some rows
  store cover and media addresses. These all contain the sandbox's CloudFront
  domain.
  - The copy script replaces the old domain with the new one in those fields.
  - Before that, the dry-run report (runbook G5) lists every field that
    contains it.
- **Tracking links in emails already sent** point at the sandbox's address.
  They are handled in §7.

### 5.3 The copy report (must be all green)

| Check | Pass when |
|---|---|
| Rows per table | sandbox = Vodafone |
| Key checksum per table | sandbox = Vodafone |
| Objects per S3 folder, total bytes | sandbox = Vodafone |
| Old CloudFront domain left in any row | 0 |
| Sample of 20 rows per table | identical except the rewritten addresses |
| Failed rows | 0 |

Personal data stays inside AWS: copies go account to account, never through a
laptop. The exports are deleted once the 30 days are up.

### 5.4 Test checklist before go/no-go

**Functional (in the Vodafone account, sending only to verified test
addresses):**

- Sign-in and each role's screens load.
- Scenario, landing page and template: create, draft, publish, clone, delete.
- Campaign: create, submit, approve, schedule, send (to test inboxes), hold
  and resume.
- Tracking: open, click, the landing page, compromise (nothing typed is
  stored), report.
- Roll-out: send, acknowledge, feedback.
- Training: assign, play a SCORM package, quiz, certificate.
- Uploads: image, CSV list, package (with the size limits and scanning).
- Points, leaderboard, My Space.
- Insights: totals match the copied data.
- Report pull from SharePoint (P13).
- Schedules: the scheduler starts a test campaign on time.

**Security:**

- The bucket can't be read directly (only through CloudFront).
- HTTP (not HTTPS) is refused.
- Rate limits return 429.
- WAF rules block a test pattern.
- No log line holds a token or submitted field.
- Each Lambda role can't reach another Lambda's table (a spot check).
- Access Analyzer is clean.

**Rollback:** rehearsed once: users pointed back at the sandbox, and the
reverse copy run on test rows.

---

## 6. What could go wrong

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | A test campaign reaches a real employee from the development account | Breaks AGENTS.md rule 4 and trust in the programme | The account stays in the SES sandbox (verified test inboxes only) unless pilots are explicitly agreed (§10); the email-sender's test-recipient guard stays on |
| R2 | Simulation emails are quarantined, or links pre-clicked by scanners | False results; people wrongly marked as caught | P10 allow-listing before the first real campaign; one pilot campaign to a small group first |
| R3 | Lambda concurrency quota too low in the new account | Throttling under load | P11 quota request in week 0; the load test from the scale audit repeated in week 2 |
| R4 | Organisation policies (SCPs) block a service, or Lambdas must run in a VPC | Part of the design must change | Ask in week 0 (P2, P5). A VPC rule adds about a week and some cost (interface endpoints) |
| R5 | A setting is mistyped in the console | Hard-to-find errors after go-live | Build sheet with two-person checks; the comparison script; the full test checklist |
| R6 | Stored addresses still point at the sandbox | Broken pictures in emails and pages | The dry-run report lists them; the copy rewrites them; the report check "old domain left = 0" |
| R7 | Tracking links in emails already sent point at the sandbox | Late clicks and reports recorded in the wrong account | Cut over when no campaign is live; keep the sandbox's tracking running for 30 days, and copy its late events across weekly, then once at the end |
| R8 | A deploy workflow still points at the sandbox, or the other way round | Code deployed to the wrong account | §4.5: workflows changed in the cut-over week; the account ID is checked in the workflow before each deploy |
| R9 | V3 or security PRs merged during the move change what is being copied | The copy or the build sheet goes stale | **Change freeze on infra and data-shape changes during weeks 1–3.** Feature PRs can merge but deploy only to the sandbox; anything that changes tables, routes or environment variables waits |
| R10 | The SharePoint report pull fails in the new account | Outlook report data stops coming in | P13 early; test in week 2 |
| R11 | Costs differ from the sandbox (no free tier, and the full security set is on) | A higher monthly bill than `docs/cost-estimate.md` | Re-estimate with the WAF, GuardDuty and logging costs (runbook §11.10); a cost alarm from day 1 |
| R12 | The people who built the sandbox aren't available during the move | Slow answers when something differs | The build sheet records the reason for each value; questions logged and answered daily |
| R13 | Manual infrastructure drifts from the repo afterwards | The next change (V3, security) starts from an unknown state | Every later change goes through the build sheet; ask for Terraform or IaC access in the Vodafone account (strongly recommended before V3, §8) |

---

## 7. Go/no-go and rollback

**Go only when all of these hold:**

- the build sheet is complete and checked;
- the §5.4 test checklist is green;
- the rehearsal copy report is green;
- SES and DNS records are verified;
- quotas are raised;
- no campaign or roll-out is sending or scheduled during the window;
- the rollback was rehearsed;
- security has signed off the setup (P14), or has accepted a dated list of what
  is still open.

**Rollback:**

- **Before users are switched,** nothing has changed for them; stop and fix.
- **After the switch:**
  1. Point users back at the sandbox.
  2. Re-enable the sandbox schedules.
  3. Run the reverse copy for rows written in the Vodafone account since the
     switch.
- The sandbox is kept unchanged and read-only for **30 days** after the
  cut-over. Its tracking stays on for the links in old emails (R7).
- After 30 days, **all company data is deleted from the sandbox** and its
  resources are shut down. It is not a Vodafone account, so it must not keep
  Vodafone data. The Vodafone development account takes over as the place
  where V3 and the security work are built and rehearsed.

---

## 8. After the move: what changes for the V3 and security plans

- **Where they run.** The V3 runbook and the security plan carry on unchanged
  in substance, but run in the Vodafone development account, which is where
  each step is built and rehearsed. The sandbox is closed after 30 days (§7).
- **The Vodafone production account comes later.** It is a second move, from
  development to production, following the same build sheet, data rules and
  checks as this document. Development must never email real employees, so
  the first real company-wide campaigns run from production.
- **Terraform.** V3 adds new tables, indexes and routes, and the security plan
  adds WAF rules, logging and IAM changes. Doing all of it by hand would repeat
  §4 again and again. The recommendation is to ask for Terraform (or another
  infrastructure-as-code tool the cloud team supports) in the Vodafone account
  before V3 starts. The existing Terraform can then import what was built by
  hand, so nothing is rebuilt.
- **Where V3 starts.** With the groundwork PRs (runbook §2: G2 one environment
  variable per table, G3 the data-access module, G4 contract tests), which are
  code and can be written during the move without deploying.
- **Entra ID (Phase 7)** needs an app registration in Vodafone's tenant. It
  can be requested in week 0 alongside P13, so it is ready when the move ends.

---

## 9. Who does what

| Team | Responsible for |
|---|---|
| VShield team | Build sheet, console build, code deploys, copy scripts, tests, cut-over, the first days afterwards |
| Cloud platform team | Account access, allowed services, quotas, network policy, frontend hosting, GitHub deploy role |
| DNS team | Domains, DNS records, certificate validation |
| Email / messaging security | SES DNS records with DNS, allow-listing simulation emails |
| Security | Encryption policy, review of the setup, sign-off |
| Entra / M365 team | SharePoint report-pull access; later the Entra app registration |
| Product owner | Cut-over date, freeze window, communication to authors and approvers |

## 10. Decisions needed now

| Decision | Owner |
|---|---|
| Option A (move today's design with the security baseline; V3 and Entra afterwards) | team |
| Cut-over date and freeze window (needs no live campaign in the window) | product |
| Change freeze on infra and data-shape changes during weeks 1–3 (R9) | team |
| Ask for Terraform or IaC access in the Vodafone account before V3 | team + cloud platform |
| Raise the §2 requests on day 1, with an owner each | team |
| Whether any pilot campaigns to real people run from the development account (needs SES production access, P8), or only from the future production account | product + security |
| When the Vodafone production account is planned (§8) | product + cloud platform |
