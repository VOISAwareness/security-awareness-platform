# CloudFormation: plan for the Vodafone account

The Vodafone accounts are built with **AWS CloudFormation**, not Terraform.
This is the plan: what was converted, how it is laid out, what must be true
before the first deploy, and the steps from an empty account to a working
platform.

| | |
|---|---|
| Status | **Templates written and checked, 15 Dec 2026. Not deployed anywhere yet** |
| Code | `infra/cloudformation/` (see its `README.md` for the commands) |
| Converted from | `infra/terraform/` on `main` at #482 |
| Related | `docs/sanity-check-and-cleanup.md` (its §3.1 archive and §3.2 V3-only fixes are prerequisites), `docs/aws-account-migration.md` |

## 1. Decision and scope

- **Vodafone's account uses CloudFormation.** It is treated as the final
  production environment (`parameters/vodafone.json`), and it holds only this
  platform.
- **Final names, no prefix.** No `poc`, `dev`, `prod` or `v3` in any name:
  tables are `scenarios`, `campaigns`, `master-user-database`; Lambdas are
  `reference-api`, `email-sender`; roles are `reference-api-role` (under the
  IAM path `/awareness/`); queues `send-chunks`; topic `alarms`. Two
  exceptions, because S3 bucket names are unique across all of AWS:
  `awareness-assets-<account id>` (the app's files) and
  `awareness-cfn-artifacts-<account id>` (packaged code). The stacks are
  `awareness` and `awareness-ci`. One environment per account follows from
  this: a second environment means a second account.
- **V3 only.** A fresh account has no data from before the migration, so the
  templates create only the 27 V3 tables. The 25 old tables, the
  `*_model` switches' "off" side and the two old stream triggers are not in
  the templates.
- **The sandbox stays on Terraform** until it is retired. The two are never
  pointed at the same account: CloudFormation would try to create resources
  that Terraform already owns.
- **Same application.** The Lambda code, the routes, the screens and the
  frontend's API calls are unchanged. Only the tool that creates the AWS
  resources changes.

## 2. Layout

One root stack (`main.yaml`) with five nested stacks, in dependency order,
plus a CI stack deployed once by an administrator:

| Stack | Template | What it holds | From Terraform |
|---|---|---|---|
| `awareness-ci` | `ci.yaml` | GitHub's OIDC sign-in (optional, one per account), the artifacts bucket for packaged code, the role CloudFormation acts as, the role GitHub Actions assumes | `github_oidc.tf`, `github_actions_terraform.tf`, `github_actions_lambda_deploy.tf` |
| Data | `templates/data.yaml` | The assets bucket (encryption, public access block, CORS), the 27 V3 tables, the two SQS queues and their dead-letter queues, the alarms SNS topic, the SES configuration set and its feedback topic | `s3.tf`, `s3_cors.tf`, `v3_tables.tf`, `send_queue.tf`, `tracking_queue.tf`, `monitoring.tf` (topic), `announcement_feedback.tf` (SES) |
| Edge | `templates/edge.yaml` | The HTTP API and its `$default` stage, CloudFront (SCORM and assets), its functions, cache policy, origin access control and the bucket policy | `apigateway.tf`, `api_stage.tf`, `scorm_cdn.tf`, `functions/*.js` |
| Functions | `templates/functions.yaml` (SAM) | The 19 Lambdas, each with its own role, a `live` alias, its schedules and its queue / stream / SNS triggers; keep-warm; provisioned concurrency where set | the Lambda files, `lambda_role.tf`, `legacy_lambdas.tf`, `lambda_aliases.tf`, `keep_warm.tf`, `provisioned_concurrency.tf`, `table_env.tf` |
| Routes | `templates/routes.yaml` | The 7 API integrations (to the `live` aliases), their invoke permissions, the 112 routes | `api_original_routes.tf`, `send_routes.tf`, `approval_routes.tf`, `tracking_*_route.tf`, the route parts of each Lambda file |
| Monitoring | `templates/monitoring.yaml` | 13 alarms and the dashboard | `monitoring.tf` |

Edge comes before Functions because reference-api needs CloudFront's domain
in its environment. Routes come after Functions because each integration
targets a Lambda alias.

**Code packaging:** `build_functions.py` copies each Lambda's directory and the
shared modules it needs (`vshield_data`, `shared/*.py`) into
`infra/cloudformation/build/<package>`, the same files the Terraform archives
and `deploy-lambda.yml` zip today (a test checks the lists match).
`aws cloudformation package` uploads them to the artifacts bucket.

## 3. Design choices

| Choice | Why |
|---|---|
| **Nested stacks**, not one template | Once SAM expands the functions (role, version, alias, permissions, schedules per Lambda) and the 112 routes are added, one template would be close to CloudFormation's 500-resource limit. Each nested stack can also be read and changed on its own |
| **SAM** (`AWS::Serverless-2016-10-31`) for the functions | `AutoPublishAlias: live` gives the same published version + alias as Terraform's `lambda_aliases.tf`, with far less YAML |
| **`AWS::LanguageExtensions`** for routes | `Fn::ForEach` writes the 112 routes as five loops over lists of paths, one per integration |
| **`DeletionPolicy: Retain`** and **`UpdateReplacePolicy: Retain`** on every table, the bucket and the Data stack | Deleting a stack never deletes data |
| **The execution role denies `DeleteTable` and `DeleteBucket`** | As Terraform's `NeverDeleteData`: even a change set that would replace a table can't remove the old one |
| **Change set first** (`deploy.sh` without `--execute`) | The same habit as `terraform plan` before `apply` |
| **Every `*_MODEL=v3`** in the functions' global environment, and `V3_TABLE_NAMES=bare` | The code reads V3 names through `vshield_data.table_name`, which returns the bare name (`scenarios`) in this mode |
| **Old names point at `retired-*`** (`TABLE_PREFIX=retired`, and each old `<NAME>_TABLE`) | A leftover read of an old table fails loudly instead of finding a table by accident. No such table exists and no role grants it |
| **The execution role is limited to exact names** | Without a prefix there is no `name-*` pattern to scope by, so `ci.yaml` lists the 27 tables, 19 functions, 4 queues, 2 topics and 5 schedules by name, and the function roles by their `/awareness/` path. A test keeps the lists equal to the templates |
| **One role per Lambda**, including the five that shared `lambda-role` in Terraform | Least privilege: each role grants only the V3 tables, queues and folders that Lambda uses |
| **No secrets or addresses in git** | `EmailSenderFrom`, `EmailSenderSmokeRecipient` and `AlarmEmail` are passed to `deploy.sh` as `Key=Value`. The report-pull secret stays in SSM Parameter Store; the template only grants reading it |

**Intentional differences from the sandbox:**

- V3 tables only, with final names and no prefix.
- No old stream triggers, no `campaigns_v3_streams` switch (always on).
- The five Lambdas Terraform imported from the original POC
  (`legacy_lambdas.tf`) are ordinary SAM functions with their own roles.
- Until Entra ID, the app is behind one shared password, and behind it the
  sign-in screen's user picker works as in the sandbox (`AllowRequestIdentity`
  `true` in `vodafone.json`, which `main.yaml`'s `Rules` allow only with the
  password set; see "The shared password" below).

## 4. What was checked (no AWS account used)

- **cfn-lint** passes on every template (`main.yaml` with W3002, the local
  `TemplateURL` warning that `aws cloudformation package` resolves).
- **`backend/tests/test_cloudformation.py`**, run in CI with the
  rest of the backend tests:
  - each table's keys and indexes match `v3_tables.tf` (via
    `test_v3_tables.py`'s specs);
  - every table and the bucket keep `Retain`; the execution role denies
    deleting them;
  - the 112 routes match Terraform's exactly, method and path;
  - integrations and permissions target the `live` aliases;
  - the CloudFront function code is identical to `infra/terraform/functions/`;
  - each package holds every file Terraform's archive and the deploy workflow
    hold (the only addition: `send-worker` gets `shared/v3_lists.py`, which it
    imports);
  - each package imports cleanly on its own (`python -I`, flat layout, as in
    Lambda), with its template environment;
  - no function environment or IAM statement names an old table, except the
    `retired` names;
  - every nested stack gets every parameter it requires;
  - the parameter files turn on `AllowRequestIdentity` only with the shared
    password, keep its hash out of git, and contain no email addresses;
  - the password's CloudFront functions, run under node: asked for, wrong,
    right, the tracking paths left open;
  - cfn-lint itself, when installed.
- **`backend/tests/test_cloudformation_deploy_safety.py`**, written after the
  first deploys failed one permission at a time (`iam:PassRole` on itself,
  `ses:TagResource`):
  - the execution role holds every permission CloudFormation's resource
    handlers list for each resource type the templates create (from the
    schemas cfn-lint ships; SAM's function expanded), except a short,
    explained list for features the templates do not use (KMS keys, VPCs,
    container images, CodeDeploy, replicas, ...) and the deliberate deny on
    deleting tables and buckets;
  - `preflight.py` and `clean-failed-create.sh` behave as described in §6,
    against a fake AWS CLI;
  - both buckets refuse plain HTTP.
- **Breaking the templates on purpose** (a route removed or changed, an index
  renamed, a table's `DeletionPolicy` removed, a package file missing, an old
  table name added, CloudFront code changed, a nested parameter missing):
  8 of 8 were caught by the tests.

What can only be checked in an account: the change set itself, SES identity
verification, CloudFront propagation, and the end-to-end run in §7.

## 5. Before the first deploy

| # | Gate | Who |
|---|---|---|
| G1 | **V3-only code:** done for this account with `LEGACY_TABLES=off` (set in `templates/functions.yaml`; `docs/sanity-check-and-cleanup.md` §2, L1–L4, `tests/test_legacy_tables_off.py`). The sandbox keeps its fallbacks until its own clean-up | Done |
| G2 | **Tracking's announcement roll-out grant.** It has `UpdateItem` only in Terraform; check in the rehearsal that it never needs `GetItem` | Code review / rehearsal |
| G3 | **Parameters filled:** `EmailSenderFrom`, `EmailSenderSmokeRecipient` and `AnnouncementSenderEmail` (the `CHANGE-ME`s in `parameters/vodafone.json`, passed on the command line). `deploy.sh` refuses while one is left | Team |
| G4 | **SES in Frankfurt:** production access (out of the SES sandbox) holds per region, so check it in `eu-central-1` (SES console, Account dashboard), and note the maximum send rate: `SendRatePerSecond` (7) must not exceed it. The sending addresses' domain is verified as an SES identity in this account and region (its DKIM records go into that domain's DNS). Delivery into Outlook (allowlisting) is set up by Vodafone's mail team | Account admin, mail team |
| G9 | **Block public access is Vodafone's, not ours.** A service control policy denies `s3:PutBucketPublicAccessBlock` to everyone (the first `awareness-ci` deploy failed on it), so the templates set no public-access block on either bucket. Ask the admin team to confirm that Block Public Access is on for the whole account (S3 → Block Public Access settings for this account), and for the policy text, to see what else it denies on S3 (bucket ownership controls, encryption, CORS, lifecycle and bucket policy are the other settings the templates apply) | Account admin |
| G8 | **Lambda concurrency quota in Frankfurt:** a new account can start far below the usual 1,000. The parameters reserve 7 provisioned instances and alarm at 800; check Service Quotas, AWS Lambda, Concurrent executions, and request 1,000 if it is lower | Account admin |
| G5 | **SSM parameter** for the report-pull secret created by hand (`ReportPullSecretParameter`, a `/`-path) if report pull will be on | Account admin |
| G6 | **CI stack** deployed once by someone with IAM rights (§6 step 1), and the deployer given the two permissions in §6 step 1 | Team lead (IAM) |
| G10 | **What else Vodafone's guardrails demand.** Ask the admin team for the service control policies and tag policies on this account. The ones that would stop a deploy: a required permissions boundary on new IAM roles (the 17 function roles have none), required tags beyond `Project`, `ManagedBy`, `Env`, or a deny on a service the stack uses (SES, SQS, SNS, EventBridge, CloudFront, API Gateway). Also check that CloudFront is open in the account: a new account can need AWS Support to enable it before the first distribution | Account admin |
| G7 | **Region:** Frankfurt, `eu-central-1` (employee data stays in the EU). Sign in there before deploying; the templates are region-neutral and CloudFront uses its default `*.cloudfront.net` certificate | Team |

## 6. Deploy steps

From a terminal signed in to the target account (`aws sso login`), at the
repository root:

1. **CI stack, once per account** (someone with IAM rights):

   ```
   aws cloudformation deploy \
     --template-file infra/cloudformation/ci.yaml \
     --stack-name awareness-ci \
     --capabilities CAPABILITY_NAMED_IAM \
     --parameter-overrides GitHubRepository=<vodafone-org>/<repo> \
       GitHubOwnerId=<organisation ID> GitHubRepositoryId=<repository ID> \
       CreateGitHubOidcProvider=true
   ```

   Vodafone's GitHub is an enterprise: its tokens come from
   `https://token.actions.githubusercontent.com/vodafone-group` (the provider
   and the role's trust rule use that address) and the subject carries the
   numeric IDs, `repo:<org>@<org ID>/<repo>@<repo ID>:ref:refs/heads/main`.
   Run the **Test AWS sign-in** workflow once: its "Show the token's claims"
   step prints the `sub` claim, from which both IDs are read.

   `CreateGitHubOidcProvider=false` if the account already has GitHub's
   sign-in. Then give whoever runs `deploy.sh` (if it is not the same person)
   these two permissions, and nothing else from IAM:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": "iam:PassRole",
         "Resource": "arn:aws:iam::<account id>:role/cloudformation-execution",
         "Condition": { "StringEquals": { "iam:PassedToService": "cloudformation.amazonaws.com" } } },
       { "Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject", "s3:ListBucket"],
         "Resource": ["arn:aws:s3:::awareness-cfn-artifacts-<account id>",
                      "arn:aws:s3:::awareness-cfn-artifacts-<account id>/*"] }
     ]
   }
   ```

2. **Change set** (the "plan"):

   ```
   infra/cloudformation/deploy.sh vodafone \
     EmailSenderFrom=<sender address> \
     EmailSenderSmokeRecipient=<team inbox> \
     AnnouncementSenderEmail=<sender address> \
     AlarmEmail=<team inbox>
   ```

   Review it in the console (stack `awareness`, Change sets). On a first
   deploy everything is "Add". On later deploys: **nothing may "Remove" or
   "Replace" a table or the bucket**.

3. **Apply:** the same command with `--execute`.

   **From GitHub instead of a terminal:** Actions → **Deploy to AWS
   (CloudFormation)** → Run workflow on `main` with `change-set`, read the list
   it prints (nothing may be Removed or Replaced among the tables and the
   bucket), then run it again with `execute`. It signs in with OIDC as
   `GitHubActionsCloudFormationRole` and runs the same `deploy.sh`. It needs the
   repository variables `AWS_DEPLOY_ROLE_ARN`, `EMAIL_SENDER_FROM`,
   `EMAIL_SMOKE_RECIPIENT`, `ANNOUNCEMENT_SENDER_EMAIL` and optionally
   `ALARM_EMAIL`. The sandbox's `deploy-lambda.yml` runs only in the sandbox's
   repository.

4. **Outputs:** the root stack's outputs give `ApiEndpoint` (the HTTP API
   itself), `ApiCdnBaseUrl` (the API through CloudFront) and `CdnDomainName`.
   In the frontend's `.env`: `VITE_API_BASE_URL` = `ApiCdnBaseUrl` (the
   sandbox uses the CloudFront address the same way), `VITE_COVERS_BASE_URL`
   on the new CloudFront domain, and `VITE_CONTENT_MODEL=v3`.

5. **Data** (§7), then the **sanity check** (§8).

### When a deploy fails

1. Open the failed nested stack (`awareness-Data-…`, `awareness-Functions-…`)
   and its **Events** tab. The root stack only says which nested stack failed.
   The red message at the top gives the reason.
2. A missing permission is fixed in `ci.yaml`, and then an administrator
   updates `awareness-ci`:

   ```
   aws cloudformation update-stack --stack-name awareness-ci \
     --template-body file://ci.yaml --capabilities CAPABILITY_NAMED_IAM \
     --parameters ParameterKey=GitHubRepository,UsePreviousValue=true \
       ParameterKey=GitHubOwnerId,UsePreviousValue=true \
       ParameterKey=GitHubRepositoryId,UsePreviousValue=true \
       ParameterKey=CreateGitHubOidcProvider,UsePreviousValue=true
   ```

   `UsePreviousValue` keeps `CreateGitHubOidcProvider` as it was. Changing it
   to `false` would delete GitHub's sign-in.
3. **A failed first create leaves things behind.** The tables, the bucket and
   the Data stack are `Retain`, so they stay, empty, under the same fixed
   names, and the next create fails with "already exists". An administrator
   uploads `infra/cloudformation/clean-failed-create.sh` to CloudShell in the
   account and region and runs `bash clean-failed-create.sh` (a dry run that
   lists what it would delete), then `bash clean-failed-create.sh --delete`. It
   deletes the `ROLLBACK_COMPLETE` root stack and the left-over nested stacks.
   It deletes a table or the bucket only when it is empty and tagged
   `Project=security-awareness-platform`; anything else is kept and listed. It
   refuses to run while a working `awareness` stack exists.
4. Run the workflow again: `change-set`, then `execute`. `deploy.sh` first
   runs `preflight.py`, which stops in seconds, with what to do, when:
   - the stack is `ROLLBACK_COMPLETE` or in progress;
   - a first create would meet left-overs;
   - the account's Lambda concurrency cannot hold the provisioned
     concurrency (G8).

**Later changes** follow the same two steps: change set, review, `--execute`.
Changing a table's key (or its name) replaces the table in CloudFormation,
which the deny refuses: such a change is a new table plus a copy, as in the
V3 move. Adding or removing an index is an in-place update.

### The app (frontend hosting)

The built frontend is served by the same CloudFront distribution, at its root
(`AppUrl` in the stack's outputs):

- The deploy workflow's `execute` (and `app-only`, for a frontend change alone)
  builds `frontend/VShield` with `VITE_API_BASE_URL=/api` and
  `VITE_COVERS_BASE_URL=/covers`, so the app calls the API on its own address
  (no CORS), and publishes `dist/` to the assets bucket's `app/` folder. Hashed
  files are cached for a year, `index.html` is not, and CloudFront is
  invalidated after each publish.
- CloudFront's default behaviour runs `app-path`: a path with a file extension is
  that file under `app/`, any other path is a page of the app (React Router), so
  it gets `app/index.html`. `/scorm/*`, `/media/*` and `/covers/*` keep the
  `scorm-path` function, unchanged, and `/api/*` goes to the API.
- Uploads go straight to S3 from the browser, so `CorsAllowedOrigins` in
  `parameters/vodafone.json` lists the CloudFront address first.
- The deploy role may write only the bucket's `app/` folder and invalidate the
  distribution (`ci.yaml`: `PublishTheApp`, `ListTheApp`, `RefreshTheApp`), so
  `awareness-ci` is updated once before the first publish.

### The shared password (until Entra ID)

The app has no real sign-in yet: its sign-in screen picks a person from the
directory, and the API takes that choice at its word. On an open address that
would let anyone act as anyone, so until Entra ID the whole address is behind
one shared username and password:

- The browser asks for it once (HTTP Basic) and sends it with every request
  to that address, the app's `/api` calls included. `app-path` checks it for
  the app; `api-path-gated` checks it for `/api/*`, then rewrites the path as
  Terraform's `api-path` does, and does not pass the password on to the API.
- Left open on purpose: `/api/track/*`, `/api/ack/*`, `/api/report/*` (what
  emails and reports reach without the app), a browser's `OPTIONS` preflight,
  and `/scorm/*`, `/media/*`, `/covers/*` (training content and pictures).
- The password lives only in the repository secrets `SITE_USER` and
  `SITE_PASSWORD` (at least 16 characters). The deploy workflow passes only
  its sha256 (`SiteGateHash`, `NoEcho`) to CloudFormation; it is never in git
  or in the app's code. Changing it: change the secret, run `execute`.
- `AllowRequestIdentity=true` (the picker) is refused by `main.yaml`'s `Rules`
  unless `SiteGateHash` is set.
- Not covered: the API's own address (`ApiEndpoint`, execute-api), which the
  links in emails use today. It answers as before. Closing it, with a
  company IP allow-list on CloudFront, is the next step ("Option A"); Entra ID
  then replaces the password and the picker.
- The picker lists people from `GET /users`, so it shows no one until the
  directory is loaded (section 7).

## 7. Moving the data

Only if the development account should start with the sandbox's data (test
content, not people's real data; production starts empty or from the
company's directory import):

1. In the sandbox: run the archive script (`docs/sanity-check-and-cleanup.md`
   §3.1) on the V3 tables, `--write` and `--verify`.
2. Copy the archive and the content folders to the new account's bucket
   (`aws s3 sync`, with a role that can read the sandbox bucket and write the
   new one; or download and upload).
3. In the new account, after the deploy (the tables exist and are empty):
   load each table from the archive into its final name (`scenarios`, ...). This needs a `--load-into-existing` mode in the archive script,
   which refuses a table that already holds items; it is added in the same
   PR as the script. (`--restore` creates a new table, which would then
   belong to no stack.)
4. Run the Insights backfill and builders once, so summaries and snapshots are
   rebuilt for the new account.
5. The ID counters in `settings` come with the copy, so new IDs continue after
   the copied ones.

## 8. After the deploy: the checks

The same checklist as `docs/sanity-check-and-cleanup.md` §4, against the new
account: the automated script (with the new prefix) and the browser pass.
Email only to verified identities while SES is in its sandbox.

## 9. CI/CD (next PRs, after the first manual deploy works)

| Today (Terraform) | CloudFormation |
|---|---|
| `terraform.yml`: plan / apply button | `cloudformation.yml`: a manual workflow on `main` that runs `deploy.sh` as `GitHubActionsCloudFormationRole`: "change set" by default, "execute" when ticked, refusing a change set that removes or replaces a table or the bucket |
| `deploy-lambda.yml`: zip and `update-function-code` | Not needed for CloudFormation accounts: code ships with the stack (`AutoPublishAlias` publishes and moves `live`). Kept for the sandbox until it is retired |
| `ci.yml` | Unchanged; it already runs the CloudFormation tests and cfn-lint |

## 10. Open items

- **Frontend hosting.** The app runs locally today (`npm run dev`). Hosting
  (S3 + CloudFront, or Vodafone's own) is a separate decision and a separate
  stack.
- **Entra ID.** The authorizer is designed-for but not built; it will be a JWT
  authorizer on the HTTP API in `edge.yaml`, attached in `routes.yaml`.
- **Announcement sending** is on in `vodafone.json` (SES there is out of its
  sandbox).
- **Report pull** stays off (`ReportPullEnabled=false`) until its secret and
  mailbox exist.
- **Retiring the sandbox.** After the development account is checked, the
  sandbox's Terraform state and resources are retired by a person, following
  the archive-first rule.
