# infra/cloudformation

The VShield platform as CloudFormation, for new AWS accounts (the Vodafone
development account first, then production). V3 tables only, with their final
names. The sandbox stays on `infra/terraform/` until it is retired.

The plan, the design choices and the gates before a first deploy are in
`docs/cloudformation-migration-plan.md`. Read it before deploying.

## Files

| File | What |
|---|---|
| `ci.yaml` | Once per account, by an administrator: GitHub's OIDC sign-in, the artifacts bucket, the CloudFormation execution role (cannot delete tables or buckets), the GitHub Actions role |
| `main.yaml` | Root stack: wires the five nested stacks below |
| `templates/data.yaml` | Assets bucket, the 27 V3 tables, SQS queues, alarms topic, SES configuration set |
| `templates/edge.yaml` | HTTP API, CloudFront and its functions, bucket policy |
| `templates/functions.yaml` | The 19 Lambdas (SAM), their roles, `live` aliases, schedules and triggers |
| `templates/routes.yaml` | The 7 integrations, their permissions and the 111 routes |
| `templates/monitoring.yaml` | 13 alarms and the dashboard |
| `parameters/<env>.json` | Settings per environment. No secrets, no addresses |
| `build_functions.py` | Builds each Lambda package into `build/` (git-ignored) |
| `deploy.sh` | Build, package, then a change set (default) or `--execute` |
| `.cfnlintrc` | cfn-lint settings (W3002: local template paths, resolved by `package`) |

## Deploy

Signed in to the target account (`aws sso login`), from the repository root.

```sh
# once per account (administrator)
aws cloudformation deploy --template-file infra/cloudformation/ci.yaml \
  --stack-name vshield-dev-ci --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides Prefix=vshield-dev GitHubRepository=<owner>/<repo> \
    AssetsBucketName=<bucket from parameters/vodafone-dev.json>

# the "plan": builds, packages and creates a change set; changes nothing
infra/cloudformation/deploy.sh vodafone-dev \
  EmailSenderFrom=<verified sender> EmailSenderSmokeRecipient=<verified inbox> \
  AlarmEmail=<team inbox>

# review the change set in the console, then apply
infra/cloudformation/deploy.sh vodafone-dev --execute EmailSenderFrom=... ...
```

`deploy.sh` refuses while any parameter is still `CHANGE-ME`. A change set
must never remove or replace a table or the bucket; the execution role refuses
those deletes anyway, and every table and the bucket have
`DeletionPolicy: Retain`.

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
- **A new table:** `v3_tables.tf` and `templates/data.yaml`, then the roles
  that use it.
- **A new environment variable:** the function's `Environment` in
  `templates/functions.yaml`, and a parameter in `main.yaml` plus the
  parameter files if it differs per environment.
