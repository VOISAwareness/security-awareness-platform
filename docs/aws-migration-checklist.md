# Checklist: everything that moves to the Vodafone development account

**What this document is for.** Terraform can't be used in the Vodafone
account, so everything is moved by hand. This is the list of every item to
move, with who does it, who checks it, how risky it is and on which day (days
as in `docs/aws-account-migration.md` §1). It was taken from the Terraform in
this repo and from the code; item A1 lists what is actually running in the
sandbox to catch anything made by hand.

The same list is in `docs/aws-migration-checklist.csv`, to import as the
build sheet.

**Who does what.**

- **The lead** does every item that can break sending, tracking, data,
  security or access.
- **Members 2–4** take items that are easy, mechanical, or can be checked by
  reading, and the lead checks where it matters:
  - Member 2: frontend;
  - Member 3: testing;
  - Member 4: CI, documentation, coordination and second checks.
- **Share of the items, weighted by risk:** lead about 81%, Member 4 about 10%, Member 3 about 5%, Member 2 about 4%. Claude drafts the code inside the lead's items for the lead to review, so the lead's share of the time is about 70%.

**Placeholders.** `<prefix>` is the naming prefix agreed with the cloud
platform team (B2); the sandbox uses `security-awareness-poc`.

## 1. Every item

### Discovery

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| A1 | List everything running in the sandbox account | Read-only listing of every Lambda, table, API route, queue, rule, role, bucket, distribution, SES identity, SSM parameter and secret in the sandbox. Compare with this checklist and add anything that is missing. Some resources were made by hand and are not in Terraform (for example email-sender's role and the SharePoint SSM parameter). | Lead |  | High | 1 |
| A2 | Record the sandbox values that are not in Git | Every Lambda environment variable value (sender addresses, allowed domains, test recipient, SharePoint IDs, rates), schedule values, alarm thresholds. Kept in the build sheet only. Never paste secrets into chat, tickets or Git. | Lead |  | High | 1 |
| A3 | Raise the requests to other Vodafone teams | P1–P15 in docs/aws-account-migration.md §3, each with its due day. | Lead |  | High | 1 |
| A4 | Track and chase those requests daily | A tracker with owner, due day and status; a daily chase; escalate anything late to the lead. | Member 4 | Lead | Low | 1–10 |
| A5 | Turn this CSV into the build sheet | Import docs/aws-migration-checklist.csv into a shared spreadsheet; add columns: value in the Vodafone account, done by, checked by, date. | Member 4 | Lead | Low | 1 |
| A6 | Freeze changes in the sandbox | No new resources or settings in the sandbox except urgent fixes; each fix is added to the build sheet. | Lead |  | Medium | 1 |

### Account

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| B1 | Team access through Vodafone SSO | With the cloud platform team (P1). | Lead |  | High | 2 |
| B2 | Region, naming prefix, mandatory tags | Agreed with the cloud platform team (P3); written at the top of the build sheet. | Lead | Member 4 | Medium | 2 |
| B3 | Cost alarm | A monthly cost alarm on the account, emailing the team list. | Member 4 | Lead | Low | 2 |
| B4 | IAM Access Analyzer | Turned on for the account, with an alarm on findings. | Member 4 | Lead | Low | 2 |

### IAM

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| C1 | One role per Lambda (18 roles) | Least privilege: each role lists only its own tables and indexes, S3 folders, queues and actions; no Scan except named maintenance jobs; SES send limited to the verified identities. The sandbox has 13 Lambda roles plus a shared legacy role (<prefix>-lambda-role) used by approval, campaign-reader, email-sender, report-event and tracking; in the Vodafone account each of those gets its own role. | Lead | Member 4 | High | 2–3 |
| C2 | GitHub OIDC provider and deploy role | Only if P8 is approved: trust limited to this repository's main branch; the role can update function code only. | Lead |  | High | 6 |
| C3 | Data-copy role | A role the copy script uses: read-only on the sandbox tables and bucket (cross-account), write on the Vodafone tables and bucket. Deleted after the sandbox closes. | Lead |  | High | 5 |

### S3

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| D1 | Assets bucket | New name (S3 names are global). Holds email templates, covers, media, SCORM content, packages, report-pull audit files, insights snapshots, and the HTML bodies V3 moves out of the tables. | Lead | Member 4 | High | 2 |
| D2 | Block all public access; ACLs off | Bucket and account level; object ownership 'bucket owner enforced'. | Lead | Member 4 | High | 2 |
| D3 | Encryption | Default encryption on; customer-managed KMS key with a bucket key if security requires it (P5). | Lead | Member 4 | High | 3 |
| D4 | Bucket policy | Deny non-TLS; reads only through the CloudFront distribution (origin access control) and named Lambda roles; writes and deletes only by named roles. | Lead |  | High | 2–3 |
| D5 | Versioning and lifecycle | Versioning on; old versions expire after 30 days; abort incomplete multipart uploads after 1 day; clear leftovers in incoming/ after 1 day. | Lead | Member 4 | Medium | 3 |
| D6 | CORS | Only the app's origin, only POST for uploads. | Lead | Member 4 | Medium | 3 |
| D7 | Upload quarantine and malware scanning | incoming/ folder; GuardDuty Malware Protection for S3 on it. | Lead |  | Medium | 3 |
| D8 | Log bucket | Separate bucket for S3 access logs, readable only by security, 90-day lifecycle. | Member 4 | Lead | Low | 3 |

### DynamoDB

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| E1 | 26 tables in the V3 shape | See the tables section below: keys, indexes, streams, TTL. | Lead | Member 4 | High | 3–5 |
| E2 | Point-in-time recovery and deletion protection | On for every table. | Lead | Member 4 | High | 3–5 |
| E3 | Streams | On (new image) for campaign-outcome, announcement-outcome and events. insights-summarise reads the outcome streams and points-engine reads the events stream; without them, points and insights silently stop updating. | Lead |  | High | 3–5 |
| E4 | TTL | expiresAt on campaign-outcome, announcement-outcome, events, announcement-rollout and audit-log (empty until compliance sets the periods). | Lead | Member 4 | Medium | 3–5 |

### SQS

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| F1 | <prefix>-send-chunks and its dead-letter queue | Visibility timeout 1800 s (longer than send-worker's 300 s timeout × retries), retention 4 days; DLQ retention 14 days; maxReceiveCount 1. | Lead | Member 4 | High | 4 |
| F2 | <prefix>-tracking-followups and its dead-letter queue | Visibility timeout 60 s, retention 4 days; DLQ retention 14 days. | Lead | Member 4 | High | 4 |

### SNS

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| F3 | <prefix>-alarms topic and email subscription | Subscription to the team's distribution list; confirm the subscription email. | Member 4 | Lead | Low | 4 |
| F4 | <prefix>-announcement-feedback topic | Receives SES events from the configuration set; triggers announcement-feedback. | Lead |  | High | 4 |

### EventBridge

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| F5 | 6 rules, all created DISABLED | campaign-scheduler rate(1 minute); keep-warm rate(5 minutes) for reference-api, campaigns-api, insights-api; insights-full rate(3 hours); insights-campaigns rate(15 minutes); report-pull rate(3 hours). Turned on only at cut-over. | Lead | Member 4 | High | 4–5 |

### SES

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| G1 | Domain identity with DKIM | DNS records from P10; SPF and DMARC published. | Lead |  | High | 4, 8 |
| G2 | Configuration set and event destination | Event destination to the announcement-feedback SNS topic (bounces, complaints, deliveries as today). | Lead |  | High | 4 |
| G3 | Verified test inboxes | The account stays in the SES sandbox; only these inboxes can receive. Each inbox owner clicks the verification link. | Member 3 | Lead | Low | 4–5 |
| G4 | Suppression list | Export the sandbox's suppressed addresses and add them in the Vodafone account. | Member 4 | Lead | Low | 9 |

### SSM

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| H1 | SharePoint client secret (SecureString) | Parameter /security-awareness/sharepoint/report-pull-client-secret, value from the M365 team (P11), entered directly in the console. Never in chat, tickets or Git. | Lead |  | High | 8 |

### Lambda

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| I1 | Build the code zips from main | One zip per source folder from a named commit on main (15 folders, 18 functions; campaign-reader is not moved); a list of each zip's SHA-256. | Member 4 | Lead | Medium | 5–8 |
| I2 | Create the 18 functions | See the Lambda section below: handler, runtime, memory, timeout, role, environment variable names. Upload the zips; check each code hash against I1. | Lead | Member 4 | High | 6–7 |
| I3 | Environment variable values | From A2, with the Vodafone account's table names, bucket, queue URLs, API address and CloudFront domain. V3 adds one variable per table. | Lead | Member 4 | High | 6–7 |
| I4 | 'live' aliases | For reference-api, campaigns-api, insights-api, insights-builder, insights-summarise, points-engine, campaign-scheduler, report-pull, send-worker, tracking-worker, and the five older functions (approval, campaign-reader, email-sender, report-event, tracking). API Gateway, EventBridge and the event source mappings call the aliases. | Lead |  | High | 7 |
| I5 | Provisioned concurrency | As in the sandbox (one alias); needs the quota (P12). | Lead |  | Medium | 7 |
| I6 | 4 event source mappings, created DISABLED | campaign-outcome and announcement-outcome streams → insights-summarise (batch 100); events stream → points-engine (batch 25); send-chunks → send-worker (batch 1); tracking-followups → tracking-worker (batch 10). | Lead |  | High | 7 |
| I7 | Invoke permissions (21 today) | API Gateway for the API functions, EventBridge for the scheduled ones, SNS for announcement-feedback; scheduler and reference-api may invoke email-sender, announcement-sender, package-extract and recipient-ingest. | Lead | Member 4 | High | 7 |
| I8 | Log groups with 90-day retention | One per function. | Member 4 | Lead | Low | 5 |

### API Gateway

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| J1 | HTTP API and $default stage | Auto-deploy on; throttling (default burst 200 / rate 100; tracking routes 100 / 50; upload and send routes 10 / 5); access logs (route, status, latency, request ID only). | Lead |  | High | 6 |
| J2 | CORS | Only the app's origin; methods GET, POST, PUT, DELETE, OPTIONS; headers authorization, content-type. | Lead | Member 4 | Medium | 6 |
| J3 | Entra JWT authorizer | Issuer = Vodafone's tenant, audience = the app registration (P6); attached to every route except the public ones. | Lead |  | High | 6–7 |
| J4 | 7 integrations | To the 'live' aliases of reference-api, campaigns-api, insights-api, email-sender, approval, report-event, tracking. | Lead |  | High | 6 |
| J5 | Enter the routes from the routes section | About 110 routes today, adjusted for V3 (drafts routes removed; publish, clone and submit added). Entered from the build sheet, route by route. | Member 4 | Lead | Medium | 6–7 |
| J6 | Route check | A script calls every route and compares the status with the expected one (401 without a token, 200/4xx with). Any wrong route is fixed by the lead. | Member 3 | Lead | Medium | 7 |
| K6 | Close the direct API address | Custom domain with the execute-api endpoint turned off, or rely on the token check so it is useless without one. | Lead |  | Medium | 8 |

### CloudFront

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| K1 | Distribution | Origins: the assets bucket (origin access control) and the API. Behaviours: /api/* to the API (api_path function), /scorm/*, /media/*, /covers/* to S3 (scorm_path function). | Lead |  | High | 8 |
| K2 | Two CloudFront functions | api_path.js and scorm_path.js from infra/terraform/functions/, copied exactly. | Lead | Member 4 | Medium | 8 |
| K3 | Cache and response-headers policies | Cache policy as in the sandbox; security headers: HSTS, X-Frame-Options DENY, Referrer-Policy, X-Content-Type-Options, CSP in report-only mode. | Lead | Member 4 | Medium | 8 |
| K4 | Domain and certificate | ACM certificate in us-east-1 (P9); alternate domain name; DNS record. | Lead |  | High | 8 |

### WAF

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| K5 | Web ACL in us-east-1 | Core rules, known bad inputs, IP reputation, per-IP rate rules (runbook §11.8.1); attached to the distribution. | Lead |  | High | 8 |

### Frontend

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| L1 | Change the hard-coded sandbox addresses | frontend/VShield/src/services/api.js (default API address), vite.config.js (proxy targets), .env, .env.built, .env.development (VITE_API_BASE_URL, VITE_COVERS_BASE_URL) all point at the sandbox's API and CloudFront domain. | Member 2 | Lead | Medium | 6 |
| L2 | Entra settings in the app | Client ID, tenant ID and redirect URI from P6, through Vite environment variables (no secrets in the frontend). | Member 2 | Lead | Medium | 6 |
| L3 | Build and publish the app | Build from main with the Vodafone settings; upload to the hosting from P13. | Member 2 | Lead | Medium | 8 |
| L4 | Hosting set-up | Whatever P13 gives (bucket behind CloudFront, or the platform team's hosting), with HTTPS only. | Lead |  | High | 8 |

### CloudWatch

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| M1 | 13 alarms | insights-snapshot-stale, insights-summarise-behind, api-5xx, api-latency-p95, lambda-errors, lambda-throttles, lambda-concurrency, outcome write throttles (was recipients-write-throttles), events-write-throttles, ses-bounce-rate, ses-complaint-rate, send-chunks-dead, tracking-followups-dead; thresholds from A2; action: the alarms topic. | Member 4 | Lead | Medium | 5 |
| M2 | New alarms from the security plan | WAF blocks spike, failed conditional writes, Access Analyzer findings. | Lead | Member 4 | Medium | 8 |
| M3 | Dashboard | Recreated from the sandbox's dashboard JSON with the new names. | Member 4 | Lead | Low | 9 |

### GitHub

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| N1 | Repoint the deploy workflow | .github/workflows/deploy-lambda.yml falls back to the sandbox role ARN (account 798299234472) and NAME_PREFIX security-awareness-poc. Set the repository variables AWS_DEPLOY_ROLE_ARN, AWS_REGION and NAME_PREFIX for the Vodafone account, and remove the sandbox defaults. | Lead |  | High | 6 |
| N2 | Account-ID guard in the deploy workflow | Stop the deploy if the assumed account is not the Vodafone account. | Lead |  | High | 6 |
| N3 | Terraform workflow | terraform.yml also falls back to the sandbox role. Limit it to the sandbox until the sandbox closes, then disable it until Terraform is allowed in the Vodafone account. | Lead |  | Medium | 6 |
| N4 | CI security checks | pip-audit, npm audit, gitleaks, bandit, CodeQL, Dependabot, actions pinned to commit SHAs. | Member 4 | Lead | Low | 1–2 |

### Code

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| N5 | V3 code changes | Data-access module, every Lambda on V3, frontend mapping and drafts (docs/aws-account-migration.md §1). Claude drafts; the lead reviews and merges; Member 2 owns the frontend part. | Lead |  | High | 1–8 |

### Data

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| O1 | Safety copy of the sandbox | Point-in-time export of every sandbox table to S3, kept 30 days. | Lead |  | High | 5 |
| O2 | Copy-and-convert script; dry run | Sandbox → V3 shapes, with the copy report (docs/aws-account-migration.md §5). | Lead |  | High | 3–5 |
| O3 | Copy the S3 objects | Every object with its key unchanged: email-templates/security-awareness-v1.html, covers, media, SCORM content, packages, report-pull audit files. Insights snapshots are rebuilt, not copied. | Lead | Member 4 | High | 8, 11, 13 |
| O4 | Rewrite old CloudFront addresses | In stored HTML and URLs; report check 'old domain left = 0'. | Lead |  | High | 8, 11, 13 |
| O5 | Carry over the ID counters | In settings, so new IDs continue after the highest existing one. | Lead |  | High | 8, 11, 13 |
| O6 | Rebuild insights | Run insights-builder once after each copy. | Lead |  | Medium | 8, 11, 13 |
| O7 | Review the dry-run and copy reports | Read the reports, list every red line for the lead. | Member 4 | Lead | Low | 4, 8, 11 |

### Testing

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| P1 | Test data, test accounts, test inboxes | A safe set of records, accounts in each role, verified inboxes. | Member 3 | Lead | Low | 1–3 |
| P2 | End-to-end checklist and security matrix | docs/aws-account-migration.md §6, automated where possible. | Member 3 | Lead | Medium | 3–7 |
| P3 | Run them in both rehearsals | Record results; log every failure with steps to reproduce. | Member 3 | Lead | Medium | 8, 11 |
| P4 | Frontend fixes from the rehearsals |  | Member 2 | Lead | Medium | 9–12 |

### Cut-over

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| Q1 | Freeze notice to authors and approvers | Window, what to expect, the new address. | Member 4 | Lead | Low | 12 |
| Q2 | Go/no-go | Against docs/aws-account-migration.md §8. | Lead |  | High | 12 |
| Q3 | Run the cut-over | Pause authoring in the sandbox; disable its schedules; final copy; check the report; switch users; enable the Vodafone rules and event source mappings; smoke test. | Lead |  | High | 13 |
| Q4 | Smoke test | Sign-in, a gallery, a campaign to a test inbox, a click, a report. | Member 3 | Lead | Medium | 13 |

### After

| ID | Item | Details | Owner | Checked by | Risk | Day |
|---|---|---|---|---|---|---|
| R1 | Keep the sandbox's tracking running 30 days | Copy its late clicks and reports across at the end. | Lead |  | Medium | 13+30 days |
| R2 | Delete all company data from the sandbox and shut it down | After 30 days; delete the safety exports too. | Lead | Member 4 | High | 13+30 days |
| R3 | Enforce the CSP | One week after cut-over, once report-only shows no false alarms. | Member 2 | Lead | Low | 13+5 |
| R4 | Security approval pack | Members draft (diagrams, data classification, access model, logging, backups); the lead reviews and hands it over. | Member 4 | Lead | Low | 6–15 |

## 2. Lambda functions (18 to move, from 15 source folders; 19 in the sandbox)

Each is created by the lead (I2) from the zip Member 4 builds (I1). The
environment variable names are today's; V3 adds one variable per table,
and every value comes from A2 with the Vodafone account's names.

| Function | Source folder | Handler | Runtime | Memory MB | Timeout s | Triggered by | Environment variables (today) |
|---|---|---|---|---|---|---|---|
| reference-api | reference-api | lambda_function.lambda_handler | python3.12 | 1024 | 10 | API (82 routes); keep-warm | COVER_BASE_URL, EXTRACT_FUNCTION, INGEST_FUNCTION, MEDIA_BASE_URL, TABLE_PREFIX, UPLOAD_BUCKET |
| campaigns-api | campaigns-api | lambda_function.lambda_handler | python3.12 | 1024 | 10 | API (11 routes); keep-warm | TABLE_PREFIX |
| insights-api | insights-api | lambda_function.lambda_handler | python3.12 | 1024 | 28 | API (6 routes); keep-warm | CACHE_SECONDS, SNAPSHOT_BUCKET, SNAPSHOT_PREFIX, SUMMARIES_TABLE, TABLE_PREFIX |
| insights-builder | insights-api | lambda_function.build_handler | python3.12 | 1536 | 900 | EventBridge: insights-full, insights-campaigns | SNAPSHOT_BUCKET, SNAPSHOT_PREFIX, SUMMARIES_TABLE, TABLE_PREFIX |
| insights-summarise | insights-api | lambda_function.summarise_handler | python3.12 | 256 | 60 | DynamoDB stream: outcomes | SUMMARIES_TABLE, TABLE_PREFIX |
| campaign-scheduler | campaign-scheduler | lambda_function.lambda_handler | python3.12 | 128 | 30 | EventBridge: every minute | ANNOUNCEMENTS_TABLE, ANNOUNCEMENT_SENDER_FUNCTION, ANNOUNCEMENT_SENDING_ENABLED, CAMPAIGNS_TABLE, DEFAULT_UTC_OFFSET_MINUTES, EMAIL_SENDER_FUNCTION, MAX_LATENESS_MINUTES, STATUS_INDEX |
| email-sender | email-sender | lambda_function.lambda_handler | python3.14 | 256 | 900 | API: POST /campaigns/{campaignId}/send; scheduler | API_BASE_URL, CAMPAIGNS_TABLE, RECIPIENTS_TABLE, SEND_CHUNK_SIZE, SEND_QUEUE_URL, SES_RECIPIENT_EMAIL, SES_REGION, SES_SENDER_EMAIL, TEMPLATE_BUCKET, TEMPLATE_KEY, USER_LIST_MEMBERS_TABLE |
| send-worker | email-sender | lambda_function.send_worker_handler | python3.12 | 256 | 300 | SQS: send-chunks | API_BASE_URL, CAMPAIGNS_TABLE, RECIPIENTS_TABLE, SEND_RATE_PER_SECOND, SES_REGION |
| announcement-sender | announcement-sender | lambda_function.lambda_handler | python3.12 | 256 | 900 | scheduler; reference-api | ANNOUNCEMENTS_TABLE, ANNOUNCEMENT_ALLOWED_DOMAINS, ANNOUNCEMENT_CONFIGURATION_SET, ANNOUNCEMENT_MAX_PER_SECOND, ANNOUNCEMENT_SENDER_EMAIL, ANNOUNCEMENT_SENDING_ENABLED, ANNOUNCEMENT_TEST_RECIPIENT, API_BASE_URL, RECIPIENTS_TABLE, SES_REGION, USER_LIST_MEMBERS_TABLE |
| announcement-feedback | announcement-feedback | lambda_function.lambda_handler | python3.12 | 128 | 30 | SNS: announcement-feedback | RECIPIENTS_TABLE |
| tracking | tracking | lambda_function.lambda_handler | python3.14 | 512 | 10 | API: /track, /ack, landing page (public) | EVENTS_TABLE, RECIPIENTS_TABLE, TRACKING_QUEUE_URL, TRACKING_TOKEN_INDEX; the code also reads ANNOUNCEMENTS_TABLE, ASSIGNMENTS_TABLE, CAMPAIGNS_TABLE, LANDING_PAGES_TABLE, USERS_TABLE with built-in defaults: set them explicitly |
| tracking-worker | tracking | lambda_function.worker_handler | python3.12 | 256 | 10 | SQS: tracking-followups | EVENTS_TABLE, RECIPIENTS_TABLE, TRACKING_TOKEN_INDEX |
| report-event | report-event | lambda_function.lambda_handler | python3.14 | 128 | 3 | API: POST /report/{trackingToken} (public) | EVENTS_TABLE, RECIPIENTS_TABLE, TRACKING_TOKEN_INDEX |
| report-pull | report-pull | lambda_function.lambda_handler | python3.12 | 256 | 300 | EventBridge: every 3 hours | AUDIT_BUCKET, AUDIT_PREFIX, SP_CLIENT_ID, SP_CLIENT_SECRET_PARAM, SP_FIELD_MESSAGE_ID, SP_FIELD_MODIFIED, SP_FIELD_REPORTED_AT, SP_LIST_ID, SP_SITE_ID, SP_TENANT_ID, TABLE_PREFIX |
| approval | approval | lambda_function.lambda_handler | python3.14 | 128 | 3 | API: submit, approve, reject, withdraw | CAMPAIGNS_TABLE; the code also reads USER_LISTS_TABLE with a built-in default: set it explicitly |
| campaign-reader (not moved) | campaign-reader | lambda_function.lambda_handler | python3.14 | 128 | 3 | None: unrouted since campaigns-api took over GET /campaigns/{campaignId}. Not recreated unless A1 finds a caller | CAMPAIGNS_TABLE, TEMPLATE_BUCKET, TEMPLATE_KEY |
| recipient-ingest | recipient-ingest | lambda_function.lambda_handler | python3.12 | 512 | 300 | reference-api (list upload) | TABLE_PREFIX |
| package-extract | package-extract | lambda_function.lambda_handler | python3.12 | 1024 | 600 | reference-api (package upload) | TABLE_PREFIX, UPLOAD_BUCKET |
| points-engine | points-engine | lambda_function.lambda_handler | python3.12 | 256 | 30 | DynamoDB stream: events | TABLE_PREFIX |

## 3. DynamoDB tables (26, in the V3 shape)

Created by the lead (E1). Every table has point-in-time recovery and
deletion protection on.

| Table | Key | Indexes | Stream / TTL | Filled from (sandbox) |
|---|---|---|---|---|
| scenarios | scenarioId | status-modifiedAt, draftOwner-modifiedAt |  | scenarios + SD- rows of scenario-drafts |
| landing-page-catalogue | landingPageId | status-modifiedAt, draftOwner-modifiedAt |  | landing-pages + LD- rows of scenario-drafts |
| campaigns | campaignId | status-startAt, draftOwner-modifiedAt |  | campaigns |
| campaign-outcome | campaignId + recipientEmail | trackingToken, recipientEmail-sentAt, sesMessageId | stream; TTL expiresAt | recipients (campaign rows) |
| announcement-templates | templateId | status-modifiedAt, draftOwner-modifiedAt |  | announcements (TEMPLATE) |
| announcement-rollout | rolloutId | status-startAt, draftOwner-modifiedAt | TTL expiresAt | announcements (ROLLOUT) |
| announcement-outcome | rolloutId + recipientEmail | trackingToken, recipientEmail-sentAt, sesMessageId | stream; TTL expiresAt | recipients (roll-out rows) |
| training-paths | trainingPathId | status-modifiedAt |  | training-paths |
| training-videos | trainingVideoId | status-modifiedAt |  | training-videos |
| training-packages | packageId | status-modifiedAt |  | training-packages |
| training-quizzes | trainingQuizId | status-modifiedAt |  | training-quizzes |
| training-certificates | trainingCertificateId | status-modifiedAt |  | training-certificates |
| training-assignments | userEmail + assignmentId | source, path-assignedAt |  | training-assignments |
| master-user-database | userEmail | department |  | users |
| userlists-data | userListId |  |  | user-lists |
| userlists-recipient-wise | userListId + email | email |  | user-list-members |
| sender-identities | senderIdentityId | email |  | sender-identities |
| gamification-rules | scopeId |  |  | gamification-rules |
| points-ledger | userEmail + entryId | source (and the leaderboard index, board-points, kept) |  | points-ledger |
| events | campaignId + eventId |  | stream; TTL expiresAt | events (unchanged) |
| settings | settingId |  |  | settings (counters carried over) |
| notification-reads | owner |  |  | notification-reads |
| insights-summaries | k |  |  | rebuilt, not copied |
| stats-daily | scope + day |  |  | rebuilt, not copied |
| people-snapshots | snapshotDay + owner |  |  | rebuilt, not copied |
| audit-log | per the data-access module design (G3) |  | TTL expiresAt | new |

## 4. API routes

### Today (110 routes)

| Function | Routes |
|---|---|
| reference-api (82) | GET/POST /sender-identities; GET/PUT/DELETE /sender-identities/{id}; POST /sender-identities/{id}/verify; GET /users; POST /users/lookup; GET /users/{id}; GET/POST /scenarios; GET/PUT/DELETE /scenarios/{id}; POST /scenarios/{id}/publish; POST /scenarios/cover-upload; GET/POST /landing-pages; GET/PUT/DELETE /landing-pages/{id}; POST /landing-pages/{id}/publish; GET /user-lists; GET /user-lists/{id}/members; GET/PUT/DELETE /user-lists/{id}; POST /user-lists/bulk-upload; POST /user-lists/{id}/ingest; GET /gamification-rules; PUT /gamification-rules/{id}; GET /training/paths｜videos｜quizzes｜certificates; PUT/DELETE /training/paths｜videos｜quizzes｜certificates/{id}; POST /training/media/upload; POST /media/images/upload; GET /my-training; POST /my-training/enrol｜progress｜check｜quiz｜package; GET /training/assignments; GET /training/report; GET/POST /announcements; PUT/DELETE /announcements/{id}; POST /announcements/{id}/decision｜cancel; GET /announcements/{id}/outcome; GET/POST /training/packages; POST /training/packages/upload; DELETE /training/packages/{id}; POST /training/packages/{id}/extract; GET /campaigns-catalog; GET /scenario-drafts; GET/PUT/DELETE /scenario-drafts/{id}; GET /landing-page-drafts; GET/PUT/DELETE /landing-page-drafts/{id}; GET /standing; GET /levels; GET /leaderboard; GET/PUT /insights-targets; GET /cover-images; GET /notifications; POST /notifications/read |
| campaigns-api (11) | GET/POST /campaigns; GET/PUT/DELETE /campaigns/{campaignId}; GET /campaigns/{campaignId}/results; GET /campaigns/tallies; POST /campaigns/{campaignId}/cancel｜reinvoke｜hold｜resume |
| insights-api (6) | GET /insights; GET /insights/people; GET /insights/campaigns; GET /insights/picture; GET /insights/picture/people; GET /insights/board |
| approval (4) | POST /campaigns/{campaignId}/submit｜approve｜reject｜withdraw |
| email-sender (1) | POST /campaigns/{campaignId}/send |
| report-event (1, public) | POST /report/{trackingToken} |
| tracking (5, public) | GET /track/{trackingToken}; POST /track/{trackingToken}/open; POST /track/{trackingToken}/compromise; GET/POST /ack/{trackingToken} |

### Changes for V3 and the token check

| Change | Routes |
|---|---|
| Removed | GET /campaigns-catalog; /scenario-drafts and /landing-page-drafts (8 routes): drafts are read with ?status=DRAFT |
| Added | POST /scenarios/{id}/clone; POST /landing-pages/{id}/clone; POST /rollouts/{id}/submit; the existing POST /campaigns/{campaignId}/submit stays |
| Changed | GET lists take ?status=; PUT needs version and can return 409; every non-public route requires the Entra token |
| Public (no token) | GET /track/{trackingToken}; POST /track/{trackingToken}/open; POST /track/{trackingToken}/compromise; GET/POST /ack/{trackingToken}; POST /report/{trackingToken} |

## 5. Not in Terraform, but must move

- **email-sender's role,** made by hand in the sandbox (in the Vodafone
  account it gets its own least-privilege role, C1).
- **The SharePoint client secret** in SSM Parameter Store (H1).
- **The sandbox environment variable values,** recorded in A2.
- **SES identities and the suppression list** (G1, G4).
- **The frontend hosting** (L4).
- **Anything else A1 finds.**

## 6. Sandbox addresses written into the repository

These must change in the move (L1, N1, N3):

- `frontend/VShield/src/services/api.js`: default API address (the
  sandbox's execute-api URL);
- `frontend/VShield/vite.config.js`: proxy targets (the sandbox's
  CloudFront domain);
- `frontend/VShield/.env`, `.env.built`, `.env.development`:
  `VITE_API_BASE_URL`, `VITE_COVERS_BASE_URL`;
- `.github/workflows/deploy-lambda.yml` and `terraform.yml`: default role
  ARNs in the sandbox account, and the default name prefix.
