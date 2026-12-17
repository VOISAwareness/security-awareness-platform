"""deploy.sh's pre-flight: stops a deploy that is bound to fail, before
CloudFormation spends ten minutes finding out.

    python3 preflight.py <stack> Key=Value ...   (the resolved parameters)

1. The stack is not half-way through something, and not ROLLBACK_COMPLETE
   (a failed first create: it can only be deleted). REVIEW_IN_PROGRESS (a
   first create's change set from an earlier change-set run) is a first create.
2. On a first create, nothing is left over from an earlier failed one. The
   tables, the bucket and the Data stack are DeletionPolicy Retain, so a
   rolled-back create leaves them behind under the same fixed names and the
   next create fails with "already exists". clean-failed-create.sh removes them.
3. The account's Lambda concurrency leaves room for the provisioned
   concurrency (a new account can start at 10; Lambda keeps 100 unreserved).

Read-only, through the AWS CLI (no boto3 on the runner). Exit 1 with what to
do when a check fails; a check the role may not run yet is skipped with a
warning (awareness-ci not yet updated).
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NESTED = ("Data", "Edge", "Functions", "Routes", "Monitoring")
LIVE = {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE", "IMPORT_COMPLETE",
        "IMPORT_ROLLBACK_COMPLETE"}


class Denied(Exception):
    pass


def aws(*args):
    """The CLI's JSON output ({} when it prints nothing, as head-bucket can),
    None for "does not exist"; Denied on AccessDenied."""
    run = subprocess.run(["aws", *args, "--output", "json"], capture_output=True, text=True)
    if run.returncode == 0:
        return json.loads(run.stdout) if run.stdout.strip() else {}
    err = run.stderr
    if "AccessDenied" in err or "not authorized" in err or "(403)" in err:
        raise Denied(err.strip().splitlines()[-1] if err.strip() else "access denied")
    if "does not exist" in err or "(404)" in err or "Not Found" in err:
        return None
    sys.exit(f"pre-flight: aws {' '.join(args)} failed:\n{err}")


def table_names():
    text = (HERE / "templates" / "data.yaml").read_text()
    return re.findall(r"^\s+TableName:\s*([A-Za-z0-9_.-]+)\s*$", text, re.M)


def check_stack(stack):
    found = aws("cloudformation", "describe-stacks", "--stack-name", stack)
    if not found:
        return None
    status = found["Stacks"][0]["StackStatus"]
    if status == "REVIEW_IN_PROGRESS":
        # A first create's change set, made by an earlier change-set run and not
        # executed: the stack holds no resources yet. `aws cloudformation deploy`
        # treats it as "no stack" and creates, so this is a first create too.
        print(f"pre-flight: stack {stack} is REVIEW_IN_PROGRESS (a first create's change set, "
              "not executed yet): first create")
        return None
    if status == "ROLLBACK_COMPLETE":
        return [f"Stack {stack} is ROLLBACK_COMPLETE (a failed first create); it can only be deleted. "
                "An administrator runs infra/cloudformation/clean-failed-create.sh (a dry run, then "
                "--delete): it deletes the stack and what the failed create left behind."]
    if status.endswith("_IN_PROGRESS"):
        return [f"Stack {stack} is {status}: wait for it to finish."]
    if status not in LIVE:
        return [f"Stack {stack} is {status}: look at its Events tab before deploying again."]
    return []


def check_leftovers(stack, account):
    problems = []
    statuses = ["CREATE_IN_PROGRESS", "CREATE_FAILED", "CREATE_COMPLETE", "ROLLBACK_IN_PROGRESS",
                "ROLLBACK_FAILED", "ROLLBACK_COMPLETE", "DELETE_IN_PROGRESS", "DELETE_FAILED",
                "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE", "UPDATE_ROLLBACK_FAILED"]
    listed = aws("cloudformation", "list-stacks", "--stack-status-filter", *statuses) or {}
    pattern = re.compile(rf"^{re.escape(stack)}-({'|'.join(NESTED)})-")
    stacks = sorted(s["StackName"] for s in listed.get("StackSummaries", []) if pattern.match(s["StackName"]))
    if stacks:
        problems.append("left-over nested stacks: " + ", ".join(stacks))
    existing = set((aws("dynamodb", "list-tables") or {}).get("TableNames", []))
    tables = sorted(existing & set(table_names()))
    if tables:
        problems.append(f"{len(tables)} of the template's tables already exist: " + ", ".join(tables))
    bucket = f"awareness-assets-{account}"
    if aws("s3api", "head-bucket", "--bucket", bucket) is not None:
        problems.append(f"bucket {bucket} already exists")
    if problems:
        return ["First create, but an earlier failed create left things behind (DeletionPolicy Retain "
                "keeps them), so this one would fail with \"already exists\": " + "; ".join(problems) + ". "
                "An administrator runs infra/cloudformation/clean-failed-create.sh (a dry run, then "
                "--delete; it only deletes what is empty and tagged as this project's), then deploy again."]
    return []


def check_concurrency(params):
    settings = aws("lambda", "get-account-settings")
    limit = settings["AccountLimit"]["ConcurrentExecutions"]
    provisioned = sum(int(v or 0) for k, v in params.items() if k.endswith("ProvisionedConcurrency"))
    keep = min(100, limit)  # Lambda keeps this much unreserved
    if provisioned and limit - provisioned < keep:
        return [f"The account's Lambda concurrency is {limit}; {provisioned} provisioned instances would "
                f"leave less than the {keep} Lambda keeps unreserved, and the Functions stack would fail. "
                "Ask for 1000 (Service Quotas, AWS Lambda, Concurrent executions; gate G8), or set the "
                "*ProvisionedConcurrency values to 0 in parameters/vodafone.json until it is raised."]
    print(f"pre-flight: Lambda concurrency {limit}, provisioned {provisioned}: fits")
    return []


def main():
    stack, params = sys.argv[1], dict(a.partition("=")[::2] for a in sys.argv[2:])
    account = aws("sts", "get-caller-identity")["Account"]
    problems, checks = [], []
    try:
        state = check_stack(stack)
    except Denied as e:
        print(f"pre-flight: WARNING, cannot read stack {stack} ({e}); skipped")
        state = []
    if state is None:
        print(f"pre-flight: stack {stack}: first create")
        checks = [("left-overs", lambda: check_leftovers(stack, account))]
    else:
        problems += state
    checks.append(("concurrency", lambda: check_concurrency(params)))
    for name, check in checks:
        try:
            problems += check()
        except Denied as e:
            print(f"pre-flight: WARNING, {name} check skipped, the deploy role may not run it yet ({e}). "
                  "Update the awareness-ci stack with the current ci.yaml.")
    if problems:
        print("\npre-flight: STOP, this deploy would fail:", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        sys.exit(1)
    print("pre-flight: OK")


if __name__ == "__main__":
    main()
