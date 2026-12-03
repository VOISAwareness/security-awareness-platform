# Settings per account (phase 5)

The same Terraform builds every account. What differs between them lives
here, one pair of files per account:

| File | What it holds |
| --- | --- |
| `free.tfvars` / `free.backend.hcl` | The free rehearsal account (today's values; they equal the defaults in `variables.tf`, so plans with or without the file match) |
| `prod.tfvars` / `prod.backend.hcl` | Vodafone's production account (`CHANGE-ME` marks what to fill in) |

## Running it

```sh
cd infra/terraform
terraform init -reconfigure -backend-config=environments/free.backend.hcl
terraform plan -var-file=environments/free.tfvars
```

For production, use the `prod` files with that account's credentials.

The **Terraform** workflow (Actions -> Terraform) does the same, and
**Deploy Lambdas** ships code to the same account. They read these
repository variables (Settings -> Secrets and variables -> Actions ->
Variables):

| Variable | Here (unset) | In Vodafone's repository |
| --- | --- | --- |
| `TF_ENVIRONMENT` | `free` | `prod` |
| `AWS_TERRAFORM_ROLE_ARN` | this account's `GitHubActionsTerraformRole` | the same role in Vodafone's account |
| `AWS_REGION` | `ap-south-1` | production's region |
| `AWS_DEPLOY_ROLE_ARN` | this account's `GitHubActionsLambdaDeployRole` | the Lambda deploy role in Vodafone's account (used by Deploy Lambdas) |
| `NAME_PREFIX` | `security-awareness-poc` | `name_prefix` from `prod.tfvars` (used by Deploy Lambdas) |

The workflow refuses to plan while the chosen files still say `CHANGE-ME` on
any line that isn't a comment. When you fill a value in, delete its
`# CHANGE-ME` note too.

## What differs, and why

| Setting | Free | Production | Why |
| --- | --- | --- | --- |
| `ses_max_send_rate` | 1 | the approved rate (e.g. 14) | SES sandbox vs production access |
| `keep_warm_enabled` / `api_provisioned_concurrency` | pings / none | off / 4, 2, 1 | 10 concurrent Lambdas here; started copies need the 1,000 limit |
| `insights_full_rebuild_schedule` | 3 hours | 1 hour | fresher Insights at full scale |
| `insights_builder_memory_mb` | 1536 | 3008 | a 100k-person rebuild has more to read |
| `alarm_*` | 5 errors, concurrency 8 | 25 errors, concurrency 800 | thresholds scale with traffic and limits |
| `table_backups` | off | on | point-in-time recovery costs money |
| `announcement_*` | sending off, domain-restricted | on, unrestricted | non-prod never emails real staff |
| `cors_allowed_origins` | localhost | the production site | who may call the API |
| names (`name_prefix`, `assets_bucket_name`, state bucket) | `security-awareness-poc…` | `vshield-prod…` | S3 names are global; one set per account |

## Rules

- **No secrets and no personal addresses** in these files: they are in git.
  - The SharePoint client secret is an SSM parameter.
  - email-sender's SES addresses are set in AWS.
  - `alarm_email` takes a team mailbox, never a person's address.
- **A new setting** that differs per account goes in `variables.tf` with the
  free value as its default, and in both files.
- **Building a brand-new account** (phase 5b):
  - Done: `adopt_existing = false` turns off every import of the free
    account's hand-made resources, so Terraform creates them instead.
    `create_github_oidc_provider` and `create_lambda_deploy_role` create
    GitHub's sign-in and the code-deploy role. `github_repository` names the
    repository that may deploy.
  - Still to come (5b-2): the shared Lambda role, the API's stage, and the API
    routes that were made by hand.
