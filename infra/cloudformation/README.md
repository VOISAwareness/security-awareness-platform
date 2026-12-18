# infra/cloudformation

The VShield platform as CloudFormation, for Vodafone's AWS account, treated
as the final production environment. V3 tables only, with final names and no
prefix: `scenarios`, `reference-api`, `send-chunks`. The only exceptions are
the buckets, whose names must be unique across AWS:
`awareness-assets-<account id>` and `awareness-cfn-artifacts-<account id>`.
The stacks are `awareness` and `awareness-ci`. The sandbox stays on
`infra/terraform/` until it is retired.

The plan, the design choices and the gates before a first deploy are in
`docs/cloudformation-migration-plan.md`. Read it before deploying.

## Files

| File | What |
|---|---|
| `ci.yaml` | Once per account, by someone with IAM rights: GitHub's OIDC sign-in, the artifacts bucket, the CloudFormation execution role (`cloudformation-execution`: only the templates' exact names, cannot delete tables or buckets), the GitHub Actions role |
| `main.yaml` | Root stack: wires the five nested stacks below |
| `templates/data.yaml` | Assets bucket, the 27 V3 tables, SQS queues, alarms topic, SES configuration set |
| `templates/edge.yaml` | HTTP API, CloudFront and its functions, bucket policy |
| `templates/functions.yaml` | The 19 Lambdas (SAM), their roles, `live` aliases, schedules and triggers |
| `templates/routes.yaml` | The 7 integrations, their permissions and the 112 routes |
| `templates/monitoring.yaml` | 13 alarms and the dashboard |
| `parameters/vodafone.json` | The account's settings. No secrets, no addresses |
| `build_functions.py` | Builds each Lambda package into `build/` (git-ignored) |
| `deploy.sh` | Build, package, then a change set (default) or `--execute` |
| `.cfnlintrc` | cfn-lint settings (W3002: local template paths, resolved by `package`) |

## Deploy

Signed in to the target account (`aws sso login`), from the repository root.

```sh
# once per account (someone with IAM rights)
aws cloudformation deploy --template-file infra/cloudformation/ci.yaml \
  --stack-name awareness-ci --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides GitHubRepository=<vodafone-org>/<repo> \
    GitHubOwnerId=<organisation ID> GitHubRepositoryId=<repository ID>
# (the IDs are in the sub claim the "Test AWS sign-in" workflow prints:
#  repo:<org>@<org ID>/<repo>@<repo ID>:ref:refs/heads/main)

# the "plan": builds, packages and creates a change set; changes nothing
infra/cloudformation/deploy.sh vodafone \
  EmailSenderFrom=<sender> EmailSenderSmokeRecipient=<team inbox> \
  AnnouncementSenderEmail=<sender> AlarmEmail=<team inbox>

# review the change set in the console, then apply
infra/cloudformation/deploy.sh vodafone --execute EmailSenderFrom=... ...
```

`deploy.sh` refuses while any parameter is still `CHANGE-ME`. A change set
must never remove or replace a table or the bucket; the execution role refuses
those deletes anyway, and every table and the bucket have
`DeletionPolicy: Retain`.

Without IAM rights you can still run `deploy.sh`, once whoever deployed
`ci.yaml` gives you `iam:PassRole` on `cloudformation-execution` and upload
rights on the artifacts bucket (the policy is in
`docs/cloudformation-migration-plan.md`, §6 step 1). CloudFormation then
creates the Lambda roles itself, as that role.

## Check locally

```sh
pip install -r backend/requirements-dev.txt   # PyYAML, cfn-lint
cd backend && python -m pytest tests/test_cloudformation.py -q
cfn-lint infra/cloudformation/templates/*.yaml infra/cloudformation/ci.yaml
cfn-lint --ignore-checks W3002 infra/cloudformation/main.yaml
```

The tests compare the templates with `infra/terraform/` (tables, routes,
CloudFront code, package contents) and fail on any old table name, so a change
in Terraform that isn't carried here shows up in CI.

## When you change something

- **A new route:** add it to `infra/terraform/` for the sandbox and to the
  matching list in `templates/routes.yaml`; the route test compares both.
- **A new Lambda or a new shared module:** `templates/functions.yaml` and the
  `PACKAGES` manifest in `build_functions.py`; the package test compares it
  with Terraform's archives and `deploy-lambda.yml`.
- **A new table, function, queue, topic or schedule:** also add its exact
  name to the execution role's list in `ci.yaml` (a test fails until you do),
  and redeploy `awareness-ci` before the main stack.
- **A new table:** `v3_tables.tf` and `templates/data.yaml`, then the roles
  that use it.
- **A new environment variable:** the function's `Environment` in
  `templates/functions.yaml`, and a parameter in `main.yaml` plus the
  parameter files if it differs per environment.
