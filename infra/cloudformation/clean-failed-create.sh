#!/usr/bin/env bash
# Cleans up after a FAILED FIRST create of the "awareness" stack, so the next
# create does not fail with "already exists".
#
# Why it is needed: the tables, the assets bucket and the Data stack are
# DeletionPolicy Retain (data is never deleted by CloudFormation), so when a
# first create rolls back they stay behind, empty, under the same fixed names.
#
# For an administrator (the deploy roles cannot delete tables or buckets), in
# CloudShell in the target account and region, with this one file uploaded:
#
#   bash clean-failed-create.sh            # dry run: prints what it would do
#   bash clean-failed-create.sh --delete   # does it
#
# It refuses to run while a working "awareness" stack exists, and it only
# deletes a table or the bucket that is EMPTY and tagged
# Project=security-awareness-platform (what deploy.sh tags). Anything else is
# reported and kept. backend/tests/test_cloudformation.py keeps the lists below
# equal to the templates'.
set -euo pipefail
export AWS_REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-eu-central-1}}"
delete=false
case "${1:-}" in
  --delete) delete=true ;;
  "") ;;
  *) echo "usage: $0 [--delete]" >&2; exit 2 ;;
esac
stack=awareness
project=security-awareness-platform
nested=(Data Edge Functions Routes Monitoring)
tables=(scenarios landing-page-catalogue announcement-templates training-paths training-videos
        training-packages training-quizzes training-certificates training-assignments campaigns
        announcement-rollout campaign-outcome announcement-outcome events master-user-database
        userlists-data userlists-recipient-wise sender-identities gamification-rules points-ledger
        settings notification-reads insights-summaries stats-daily people-snapshots scenario-drafts
        audit-log)
config_set=announcements

account="$(aws sts get-caller-identity --query Account --output text)"
bucket="awareness-assets-$account"
echo "Account $account, region $AWS_REGION. $([ "$delete" = true ] && echo DELETING || echo 'Dry run (--delete to act)')."
did() { if [ "$delete" = true ]; then echo "  delete: $*"; else echo "  would delete: $*"; fi; }

# lookup <aws args>: prints the output; returns 3 when the thing does not
# exist; on any other error (AccessDenied above all) says so and returns 2, so
# the caller stops. A lookup that cannot be made is never read as "not there".
errfile="$(mktemp)"
trap 'rm -f "$errfile"' EXIT
lookup() {
  if aws "$@" 2>"$errfile"; then return 0; fi
  if grep -qE "ResourceNotFoundException|NotFoundException|does not exist|\(404\)|Not Found" "$errfile"; then
    return 3
  fi
  { echo; echo "STOP: cannot check (aws $*):"; cat "$errfile"
    echo "Whoever runs this needs read and delete rights on the project's tables, the bucket and the stacks."; } >&2
  return 2
}

# 1. The root stack: only a failed first create is removed: ROLLBACK_COMPLETE, or
#    ROLLBACK_FAILED when the rollback itself could not delete something.
status="$(lookup cloudformation describe-stacks --stack-name "$stack" \
  --query 'Stacks[0].StackStatus' --output text)" && rc=0 || rc=$?
case $rc in 0) ;; 3) status=GONE ;; *) exit 1 ;; esac
case "$status" in
  GONE) echo "Stack $stack: none." ;;
  ROLLBACK_COMPLETE|ROLLBACK_FAILED)
    did "stack $stack ($status)"
    if [ "$delete" = true ]; then
      aws cloudformation delete-stack --stack-name "$stack"
      aws cloudformation wait stack-delete-complete --stack-name "$stack"
    fi ;;
  *) echo "STOP: stack $stack is $status. This is for a failed first create only; nothing done." >&2; exit 1 ;;
esac

# 2. Nested stacks kept when the root rolled back (Data is Retain).
pattern="^$stack-($(IFS='|'; echo "${nested[*]}"))-"
listed="$(lookup cloudformation list-stacks \
  --query 'StackSummaries[?StackStatus!=`DELETE_COMPLETE`].StackName' --output text)" || exit 1
for s in $(tr '\t' '\n' <<<"$listed" | grep -E "$pattern" || true); do
  did "stack $s (left over; its tables and bucket are kept and handled below)"
  if [ "$delete" = true ]; then
    { aws cloudformation delete-stack --stack-name "$s" &&
      aws cloudformation wait stack-delete-complete --stack-name "$s"; } ||
      echo "  WARNING: $s did not delete cleanly; see its Events tab" >&2
  fi
done

ours() { # $1 = tags as "Key=Value" lines
  grep -qx "Project=$project" <<<"$1"
}

# 3. Tables: empty and ours only. Deletion protection is switched off first.
kept=0
for t in "${tables[@]}"; do
  arn="$(lookup dynamodb describe-table --table-name "$t" --query Table.TableArn --output text)" && rc=0 || rc=$?
  case $rc in 0) ;; 3) continue ;; *) exit 1 ;; esac
  tags="$(aws dynamodb list-tags-of-resource --resource-arn "$arn" \
    --query 'Tags[].[Key,Value]' --output text | tr '\t' '=')"
  count="$(aws dynamodb scan --table-name "$t" --limit 1 --select COUNT --query Count --output text)"
  if ! ours "$tags"; then echo "  KEEP table $t: not tagged Project=$project"; kept=$((kept+1)); continue; fi
  if [ "$count" != 0 ]; then echo "  KEEP table $t: it has items"; kept=$((kept+1)); continue; fi
  did "table $t (empty)"
  if [ "$delete" = true ]; then
    aws dynamodb update-table --table-name "$t" --no-deletion-protection-enabled >/dev/null
    aws dynamodb delete-table --table-name "$t" >/dev/null
  fi
done

# 4. The assets bucket: empty (no versions either) and ours only.
lookup s3api head-bucket --bucket "$bucket" >/dev/null && rc=0 || rc=$?
case $rc in 0|3) ;; *) exit 1 ;; esac
if [ "$rc" = 0 ]; then
  tags="$(aws s3api get-bucket-tagging --bucket "$bucket" --query 'TagSet[].[Key,Value]' \
    --output text 2>/dev/null | tr '\t' '=' || true)"
  objects="$(aws s3api list-object-versions --bucket "$bucket" --max-items 1 \
    --query 'length([Versions || `[]`, DeleteMarkers || `[]`][])' --output text)"
  if ! ours "$tags"; then echo "  KEEP bucket $bucket: not tagged Project=$project"; kept=$((kept+1))
  elif [ "$objects" != 0 ]; then echo "  KEEP bucket $bucket: it has objects"; kept=$((kept+1))
  else
    did "bucket $bucket (empty)"
    if [ "$delete" = true ]; then aws s3api delete-bucket --bucket "$bucket"; fi
  fi
fi

# 5. The SES configuration set (not data; normally removed by the rollback).
lookup sesv2 get-configuration-set --configuration-set-name "$config_set" >/dev/null && rc=0 || rc=$?
case $rc in 0|3) ;; *) exit 1 ;; esac
if [ "$rc" = 0 ]; then
  did "SES configuration set $config_set"
  if [ "$delete" = true ]; then aws sesv2 delete-configuration-set --configuration-set-name "$config_set"; fi
fi

echo
if [ "$kept" -gt 0 ]; then
  echo "$kept kept (see KEEP above): the next create fails on those names until they are dealt with by hand."
fi
if [ "$delete" = true ]; then echo "Done. Run the deploy workflow again (change-set, then execute)."
else echo "Dry run only. Run again with --delete to do the above."; fi
