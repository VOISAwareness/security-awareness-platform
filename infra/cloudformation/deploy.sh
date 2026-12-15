#!/usr/bin/env bash
# Builds, packages and deploys the VShield root stack (main.yaml) for one
# environment. Plan before apply, as with Terraform: by default it only
# creates a change set and prints what would change; --execute applies it.
#
#   infra/cloudformation/deploy.sh <environment> [--execute] [Key=Value ...]
#
#   <environment>  a file in parameters/ (vodafone-dev, prod)
#   Key=Value      overrides, for what never goes in git (EmailSenderFrom,
#                  EmailSenderSmokeRecipient, AlarmEmail, ...)
#
# Needs: AWS CLI v2 signed in to the target account, Python 3, and the CI
# stack (ci.yaml, "<Prefix>-ci") deployed once by an administrator: its
# artifacts bucket and execution role are read from it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
env_name="${1:?usage: deploy.sh <environment> [--execute] [Key=Value ...]}"
shift
execute=false
overrides=()
for arg in "$@"; do
  case "$arg" in
    --execute) execute=true ;;
    *=*) overrides+=("$arg") ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

params_file="$here/parameters/$env_name.json"
[ -f "$params_file" ] || { echo "no parameters/$env_name.json" >&2; exit 2; }
# {"Key": "Value"} -> Key=Value lines; refuses a CHANGE-ME left unset
mapfile -t params < <(python3 - "$params_file" "${overrides[@]}" <<'PY'
import json, sys
values = {k: str(v) for k, v in json.load(open(sys.argv[1])).items() if not k.startswith("_")}
for item in sys.argv[2:]:
    key, _, value = item.partition("=")
    values[key] = value
left = sorted(k for k, v in values.items() if "CHANGE-ME" in v)
if left:
    sys.exit("still CHANGE-ME (set them in the file or as Key=Value): " + ", ".join(left))
for key, value in values.items():
    print(f"{key}={value}")
PY
)
prefix="$(printf '%s\n' "${params[@]}" | sed -n 's/^Prefix=//p')"
[ -n "$prefix" ] || { echo "parameters/$env_name.json has no Prefix" >&2; exit 2; }

ci_output() {
  aws cloudformation describe-stacks --stack-name "$prefix-ci" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
artifacts="$(ci_output ArtifactsBucketName)"
role="$(ci_output CloudFormationExecutionRoleArn)"

python3 "$here/build_functions.py"
aws cloudformation package \
  --template-file "$here/main.yaml" \
  --s3-bucket "$artifacts" --s3-prefix "$prefix" \
  --output-template-file "$here/build/packaged.yaml"

deploy_args=(
  --template-file "$here/build/packaged.yaml"
  --stack-name "$prefix"
  --role-arn "$role"
  --capabilities CAPABILITY_NAMED_IAM CAPABILITY_AUTO_EXPAND
  --parameter-overrides "${params[@]}"
  --tags "Project=security-awareness-platform" "ManagedBy=cloudformation" "Env=$env_name"
)
if [ "$execute" = true ]; then
  aws cloudformation deploy "${deploy_args[@]}"
else
  aws cloudformation deploy "${deploy_args[@]}" --no-execute-changeset
  echo
  echo "Review the change set above (CloudFormation console: stack $prefix, Change sets)."
  echo "Nothing to delete or replace among the tables and the bucket? Run again with --execute."
fi
