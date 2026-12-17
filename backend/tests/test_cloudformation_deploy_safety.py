"""What keeps a CloudFormation deploy into a new account from failing half-way.

- The execution role holds every permission CloudFormation's own resource
  handlers ask for (cfn-lint ships each resource type's schema, handlers
  included), except a short, explained list for features the templates do not
  use. The first deploys failed one missing permission at a time
  (iam:PassRole, ses:TagResource); this finds the next one in CI instead.
- deploy.sh's pre-flight (preflight.py) stops a deploy that is bound to fail:
  left-overs of a failed first create, too little Lambda concurrency.
- clean-failed-create.sh removes those left-overs, and only empty, tagged ones.
- Both buckets refuse plain HTTP.

No AWS: the CLI is a fake on PATH that answers from a table.
"""

import fnmatch
import importlib.util
import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import pytest

from tests.test_cloudformation import CFN, execution_statements, load

# --- the execution role covers CloudFormation's handlers ------------------------------

# What AWS::Serverless::Function (SAM) turns into for functions.yaml: explicit
# roles, aliases (AutoPublishAlias), SQS/DynamoDB event source mappings,
# Schedule events (EventBridge rules and permissions), an SNS subscription.
SAM_FUNCTION_MAKES = ("AWS::Lambda::Function", "AWS::Lambda::Version", "AWS::Lambda::Alias",
                      "AWS::Lambda::EventSourceMapping", "AWS::Lambda::Permission", "AWS::Events::Rule",
                      "AWS::SNS::Subscription")

# Permissions a handler lists that this platform never needs, and why.
NOT_NEEDED = {
    "*": {
        "kms:*",  # no customer-managed keys: AWS-owned / SQS-managed encryption
        "ec2:*", "elasticfilesystem:*", "s3files:*",  # no VPC, no file systems on functions
        "ecr:*",  # zip packages, not container images
        "kinesis:*", "s3tables:*",  # no Kinesis streaming, no S3 tables
        "iam:CreateServiceLinkedRole",  # only for table replicas and contributor insights
    },
    # data is only ever deleted by a person (the Deny in ci.yaml)
    "AWS::DynamoDB::Table": {"dynamodb:DeleteTable", "dynamodb:*ContributorInsights", "dynamodb:*Kinesis*",
                             "dynamodb:ImportTable", "dynamodb:*ResourcePolicy", "dynamodb:*TableReplica",
                             # item actions and logs: only for ImportSourceSpecification
                             "dynamodb:Scan", "dynamodb:Query", "dynamodb:*Item", "logs:*",
                             "s3:GetObjectMetadata"},
    "AWS::S3::Bucket": {"s3:DeleteBucket", "s3:Put*Configuration", "s3:*BucketMetadata*", "s3:PutObjectAcl",
                        "s3:DeleteObject", "s3:DeleteBucket?*"},  # the Delete* are not IAM actions (PutBucket* is)
    # native to CloudFormation, no registry handler runs; no stack policy or termination protection
    "AWS::CloudFormation::Stack": {"cloudformation:*StackPolicy", "cloudformation:UpdateTerminationProtection"},
    # not IAM actions: CloudFront authorises CreateDistribution + TagResource,
    # API Gateway tags with POST/DELETE on /tags/*; no connection groups, VPC origins, staging
    "AWS::CloudFront::Distribution": {"cloudfront:CreateDistributionWithTags", "cloudfront:*ConnectionGroup",
                                      "cloudfront:GetVpcOrigin", "cloudfront:UpdateDistributionWithStagingConfig"},
    "AWS::ApiGatewayV2::Stage": {"apigateway:TagResource", "apigateway:UntagResource"},
    "AWS::IAM::Role": {"iam:*RolePermissionsBoundary"},  # no boundary is set (and removing one is not ours)
    "AWS::Lambda::Alias": {"codedeploy:*"},  # no DeploymentPreference
    "AWS::Lambda::Function": {"lambda:PutFunctionConcurrency", "lambda:PutFunctionRecursionConfig",
                              "lambda:PutFunctionScalingConfig", "lambda:PassCapacityProvider",
                              "lambda:AssociateRuntimeAlias", "lambda:*FunctionCodeSigningConfig"},
    "AWS::Lambda::Version": {"lambda:PutFunctionScalingConfig"},
    "AWS::SES::ConfigurationSet": {"ses:PutConfigurationSetArchivingOptions"},
    "AWS::SNS::Topic": {"sns:PutDataProtectionPolicy"},
}


def _schemas():
    import cfnlint
    root = Path(cfnlint.__file__).parent / "data" / "schemas"
    providers = json.loads((root / "providers" / "eu-central-1.json").read_text())

    def schema(rtype):
        ref = providers.get(rtype)
        return json.loads((root / "resources" / f"{ref}.json").read_text()) if isinstance(ref, str) else None
    return schema


def resource_types():
    found = defaultdict(set)
    for path in [CFN / "main.yaml", *sorted((CFN / "templates").glob("*.yaml"))]:
        for lid, res in load(path)["Resources"].items():
            for r in (res[2].values() if lid.startswith("Fn::ForEach") else [res]):
                if r["Type"] == "AWS::Serverless::Function":
                    for t in SAM_FUNCTION_MAKES:
                        found[t].add(f"{path.stem}:{lid}")
                else:
                    found[r["Type"]].add(f"{path.stem}:{lid}")
    return found


@pytest.mark.skipif(importlib.util.find_spec("cfnlint") is None, reason="cfn-lint is not installed")
def test_the_execution_role_has_what_cloudformation_s_handlers_ask_for():
    schema = _schemas()
    allowed = [a.lower() for s in execution_statements() if s["Effect"] == "Allow"
               for a in (s["Action"] if isinstance(s["Action"], list) else [s["Action"]])]

    def covered(action, rtype):
        skip = NOT_NEEDED["*"] | NOT_NEEDED.get(rtype, set())
        return (any(fnmatch.fnmatchcase(action.lower(), p) for p in allowed)
                or any(fnmatch.fnmatchcase(action, p) for p in skip))

    missing = {}
    for rtype in sorted(resource_types()):
        handlers = (schema(rtype) or {}).get("handlers", {})
        gaps = sorted({p for h in ("create", "read", "update", "delete")
                       for p in handlers.get(h, {}).get("permissions", []) if not covered(p, rtype)})
        if gaps:
            missing[rtype] = gaps
    assert not missing, json.dumps(missing, indent=1)


def test_every_resource_type_the_templates_use_has_a_schema():
    pytest.importorskip("cfnlint")
    schema = _schemas()
    assert [t for t in resource_types() if schema(t) is None] == []


# --- HTTPS only ---------------------------------------------------------------------------

def _denies_plain_http(statements):
    return any(s["Effect"] == "Deny" and s["Principal"] == "*" and s["Action"] == "s3:*"
               and s["Condition"] == {"Bool": {"aws:SecureTransport": "false"}} for s in statements)


def test_both_buckets_refuse_plain_http():
    edge = load(CFN / "templates" / "edge.yaml")["Resources"]
    ci = load(CFN / "ci.yaml")["Resources"]
    for res in (edge, ci):
        policies = [r for r in res.values() if r["Type"] == "AWS::S3::BucketPolicy"]
        assert len(policies) == 1
        assert _denies_plain_http(policies[0]["Properties"]["PolicyDocument"]["Statement"])


# --- the fake AWS CLI ------------------------------------------------------------------------

FAKE = '''#!{python}
import json, os, re, sys
line = " ".join(sys.argv[1:])
with open(os.environ["FAKE_AWS_LOG"], "a") as log:
    log.write(line + "\\n")
for pattern, out, rc, err in json.loads(os.environ["FAKE_AWS"]):
    if re.search(pattern, line):
        sys.stdout.write(out); sys.stderr.write(err); sys.exit(rc)
sys.stderr.write("fake aws: nothing for " + line); sys.exit(255)
'''

GONE = ["", 254, "An error occurred (ValidationError): Stack with id awareness does not exist"]
DENIED = ["", 254, "An error occurred (AccessDenied): User is not authorized to perform: x"]


def run_with_fake_aws(tmp_path, answers, cmd):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    fake = bin_dir / "aws"
    fake.write_text(FAKE.format(python=sys.executable))
    fake.chmod(0o755)
    log = tmp_path / "calls.log"
    log.write_text("")
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
           "FAKE_AWS": json.dumps(answers), "FAKE_AWS_LOG": str(log), "AWS_REGION": "eu-central-1"}
    result = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=60)
    return result, log.read_text().splitlines()


# --- preflight.py ----------------------------------------------------------------------------

ACCOUNT = ["sts get-caller-identity", '{"Account": "111122223333"}', 0, ""]
PARAMS = ["ReferenceApiProvisionedConcurrency=4", "CampaignsApiProvisionedConcurrency=2",
          "InsightsApiProvisionedConcurrency=1", "SendWorkers=2"]


def preflight(tmp_path, answers, params=PARAMS):
    return run_with_fake_aws(tmp_path, [ACCOUNT, *answers],
                             [sys.executable, str(CFN / "preflight.py"), "awareness", *params])


def concurrency(limit):
    return ["lambda get-account-settings", json.dumps({"AccountLimit": {"ConcurrentExecutions": limit}}), 0, ""]


def nothing_left():
    return [["cloudformation describe-stacks", *GONE],
            ["cloudformation list-stacks", '{"StackSummaries": [{"StackName": "awareness-ci"}]}', 0, ""],
            ["dynamodb list-tables", '{"TableNames": ["someone-elses"]}', 0, ""],
            ["s3api head-bucket", "", 254, "An error occurred (404) when calling the HeadBucket operation: Not Found"]]


def test_preflight_passes_a_clean_first_create(tmp_path):
    result, calls = preflight(tmp_path, [*nothing_left(), concurrency(1000)])
    assert result.returncode == 0, result.stderr
    assert "first create" in result.stdout and "pre-flight: OK" in result.stdout
    assert any("head-bucket --bucket awareness-assets-111122223333" in c for c in calls)


def test_preflight_stops_on_what_a_failed_create_left_behind(tmp_path):
    left = [["cloudformation describe-stacks", *GONE],
            ["cloudformation list-stacks",
             '{"StackSummaries": [{"StackName": "awareness-ci"}, {"StackName": "awareness-Data-LMLSWDW4WG1"}]}', 0, ""],
            ["dynamodb list-tables", '{"TableNames": ["campaigns", "events", "someone-elses"]}', 0, ""],
            ["s3api head-bucket", '{"BucketRegion": "eu-central-1"}', 0, ""],
            concurrency(1000)]
    result, _ = preflight(tmp_path, left)
    assert result.returncode == 1
    for word in ("awareness-Data-LMLSWDW4WG1", "campaigns", "events", "awareness-assets-111122223333",
                 "clean-failed-create.sh"):
        assert word in result.stderr
    assert "someone-elses" not in result.stderr and "awareness-ci," not in result.stderr


def test_preflight_lets_execute_follow_a_first_change_set(tmp_path):
    """A first deploy's change-set run leaves the stack REVIEW_IN_PROGRESS (empty, its
    change set waiting). The execute run that follows must pass: it is a first create,
    so the left-overs are still checked."""
    review = ["cloudformation describe-stacks", '{"Stacks": [{"StackStatus": "REVIEW_IN_PROGRESS"}]}', 0, ""]
    result, calls = preflight(tmp_path, [review, *nothing_left()[1:], concurrency(1000)])
    assert result.returncode == 0, result.stderr
    assert "first create" in result.stdout and "pre-flight: OK" in result.stdout
    assert any("list-tables" in c for c in calls)  # left-overs looked for, as on any first create


def test_preflight_still_stops_a_change_set_run_that_meets_left_overs(tmp_path):
    review = ["cloudformation describe-stacks", '{"Stacks": [{"StackStatus": "REVIEW_IN_PROGRESS"}]}', 0, ""]
    left = [review, ["cloudformation list-stacks", '{"StackSummaries": []}', 0, ""],
            ["dynamodb list-tables", '{"TableNames": ["campaigns"]}', 0, ""],
            ["s3api head-bucket", "", 254, "An error occurred (404) when calling the HeadBucket operation: Not Found"],
            concurrency(1000)]
    result, _ = preflight(tmp_path, left)
    assert result.returncode == 1 and "campaigns" in result.stderr


def test_preflight_stops_on_a_rolled_back_stack(tmp_path):
    rolled = ["cloudformation describe-stacks", '{"Stacks": [{"StackStatus": "ROLLBACK_COMPLETE"}]}', 0, ""]
    result, calls = preflight(tmp_path, [rolled, concurrency(1000)])
    assert result.returncode == 1 and "ROLLBACK_COMPLETE" in result.stderr
    assert not any("list-tables" in c for c in calls)  # an existing stack is not a first create


def test_preflight_lets_an_update_through_without_looking_for_left_overs(tmp_path):
    live = ["cloudformation describe-stacks", '{"Stacks": [{"StackStatus": "UPDATE_COMPLETE"}]}', 0, ""]
    result, calls = preflight(tmp_path, [live, concurrency(1000)])
    assert result.returncode == 0, result.stderr
    assert not any("list-tables" in c or "list-stacks" in c for c in calls)


@pytest.mark.parametrize("limit, ok", [(10, False), (106, False), (107, True), (1000, True)])
def test_preflight_checks_the_provisioned_concurrency_fits(tmp_path, limit, ok):
    result, _ = preflight(tmp_path, [*nothing_left(), concurrency(limit)])
    assert (result.returncode == 0) is ok, result.stderr
    if not ok:
        assert "Concurrent executions" in result.stderr and "ProvisionedConcurrency" in result.stderr


def test_preflight_skips_with_a_warning_what_the_role_may_not_do_yet(tmp_path):
    answers = [["cloudformation describe-stacks", *GONE], ["cloudformation list-stacks", *DENIED],
               ["lambda get-account-settings", *DENIED]]
    result, _ = preflight(tmp_path, answers)
    assert result.returncode == 0, result.stderr
    assert result.stdout.count("WARNING") == 2 and "awareness-ci" in result.stdout


def test_deploy_sh_runs_the_preflight_before_packaging():
    text = (CFN / "deploy.sh").read_text()
    assert text.index("preflight.py") < text.index("aws cloudformation package")


# --- clean-failed-create.sh -----------------------------------------------------------------

def test_the_cleanup_lists_match_the_templates():
    text = (CFN / "clean-failed-create.sh").read_text()
    tables = re.search(r"tables=\(([^)]*)\)", text).group(1).split()
    data = load(CFN / "templates" / "data.yaml")["Resources"]
    assert sorted(tables) == sorted(r["Properties"]["TableName"] for r in data.values()
                                    if r["Type"] == "AWS::DynamoDB::Table")
    nested = re.search(r"nested=\(([^)]*)\)", text).group(1).split()
    main = load(CFN / "main.yaml")["Resources"]
    assert sorted(nested) == sorted(k for k, r in main.items() if r["Type"] == "AWS::CloudFormation::Stack")
    in_preflight = re.search(r"^NESTED = \(([^)]*)\)", (CFN / "preflight.py").read_text(), re.M).group(1)
    assert sorted(re.findall(r'"(\w+)"', in_preflight)) == sorted(nested)
    sets = [r["Properties"]["Name"] for r in data.values() if r["Type"] == "AWS::SES::ConfigurationSet"]
    assert re.search(r"^config_set=(\S+)$", text, re.M).group(1) == sets[0]
    assert "project=security-awareness-platform" in text
    assert '"Project=security-awareness-platform"' in (CFN / "deploy.sh").read_text()


TAGGED = "Project\tsecurity-awareness-platform\nEnv\tvodafone\n"
WRITES = re.compile(r"^(cloudformation delete-stack|dynamodb (update|delete)-table|s3api delete-bucket|sesv2 delete)")


def cleanup(tmp_path, *args, stack=GONE, first=()):
    """campaigns: ours and empty; events: ours, with items; settings: empty but
    not tagged as ours; the other 24 tables do not exist."""
    arn = "arn:aws:dynamodb:eu-central-1:111122223333:table/"
    answers = [
        *first,
        ["sts get-caller-identity", "111122223333\n", 0, ""],
        ["cloudformation describe-stacks", *stack],
        ["cloudformation (delete-stack|wait)", "", 0, ""],
        ["cloudformation list-stacks", "awareness-ci\tawareness-Data-LMLSWDW4WG1\tother-app\n", 0, ""],
        *[[f"describe-table --table-name {t} ", f"{arn}{t}\n", 0, ""] for t in ("campaigns", "events", "settings")],
        ["describe-table", "", 254, "ResourceNotFoundException"],
        [f"list-tags-of-resource --resource-arn {arn}settings ", "", 0, ""],
        ["list-tags-of-resource", TAGGED, 0, ""],
        ["scan --table-name events ", "1\n", 0, ""],
        ["scan --table-name", "0\n", 0, ""],
        ["dynamodb (update|delete)-table", "", 0, ""],
        ["s3api head-bucket", "", 0, ""],
        ["s3api get-bucket-tagging", TAGGED, 0, ""],
        ["s3api list-object-versions", "0\n", 0, ""],
        ["s3api delete-bucket", "", 0, ""],
        ["sesv2 get-configuration-set", "", 254, "NotFoundException"],
    ]
    return run_with_fake_aws(tmp_path, answers, ["bash", str(CFN / "clean-failed-create.sh"), *args])


def test_the_cleanup_dry_run_deletes_nothing_and_says_what_it_would(tmp_path):
    result, calls = cleanup(tmp_path)
    assert result.returncode == 0, result.stderr
    out = result.stdout
    assert "would delete: stack awareness-Data-LMLSWDW4WG1" in out
    assert "would delete: table campaigns (empty)" in out
    assert "KEEP table events: it has items" in out
    assert "KEEP table settings: not tagged" in out
    assert "would delete: bucket awareness-assets-111122223333 (empty)" in out
    assert "other-app" not in out and "stack awareness-ci" not in out
    assert not [c for c in calls if WRITES.match(c)]


def test_the_cleanup_deletes_only_empty_tagged_tables_and_switches_protection_off_first(tmp_path):
    result, calls = cleanup(tmp_path, "--delete")
    assert result.returncode == 0, result.stderr
    assert [c for c in calls if WRITES.match(c)] == [
        "cloudformation delete-stack --stack-name awareness-Data-LMLSWDW4WG1",
        "dynamodb update-table --table-name campaigns --no-deletion-protection-enabled",
        "dynamodb delete-table --table-name campaigns",
        "s3api delete-bucket --bucket awareness-assets-111122223333",
    ]
    assert "2 kept" in result.stdout


def test_the_cleanup_refuses_a_working_stack(tmp_path):
    result, calls = cleanup(tmp_path, "--delete", stack=["UPDATE_COMPLETE\n", 0, ""])
    assert result.returncode == 1 and "STOP" in result.stderr
    assert not [c for c in calls if WRITES.match(c) or "list-stacks" in c]


def test_the_cleanup_removes_a_rolled_back_root_stack_first(tmp_path):
    result, calls = cleanup(tmp_path, "--delete", stack=["ROLLBACK_COMPLETE\n", 0, ""])
    assert result.returncode == 0, result.stderr
    first = calls.index("cloudformation delete-stack --stack-name awareness")
    assert first < min(i for i, c in enumerate(calls) if "list-stacks" in c)


def test_the_cleanup_also_removes_a_root_whose_rollback_failed(tmp_path):
    """A first create whose rollback could not delete something (ROLLBACK_FAILED) is
    still a failed first create: removed the same way."""
    result, calls = cleanup(tmp_path, "--delete", stack=["ROLLBACK_FAILED\n", 0, ""])
    assert result.returncode == 0, result.stderr
    assert "cloudformation delete-stack --stack-name awareness" in calls


def test_the_cleanup_stops_when_it_cannot_look_a_table_up(tmp_path):
    """An administrator without DynamoDB rights got "Done." with the 27 tables
    still there: a denied lookup was read as "no such table"."""
    denied = ["describe-table", "", 254,
              "An error occurred (AccessDeniedException) when calling the DescribeTable operation: "
              "User is not authorized to perform: dynamodb:DescribeTable"]
    result, calls = cleanup(tmp_path, "--delete", first=[denied])
    assert result.returncode == 1
    assert "STOP: cannot check" in result.stderr and "AccessDeniedException" in result.stderr
    assert "Done." not in result.stdout
    assert not [c for c in calls if c.startswith(("dynamodb update-table", "dynamodb delete-table", "s3api delete"))]


@pytest.mark.parametrize("call", ["cloudformation describe-stacks", "cloudformation list-stacks",
                                  "s3api head-bucket", "sesv2 get-configuration-set"])
def test_the_cleanup_stops_on_any_lookup_it_may_not_make(tmp_path, call):
    denied = [call, "", 254, "An error occurred (AccessDenied) when calling the X operation: denied"]
    result, _ = cleanup(tmp_path, first=[denied])
    assert result.returncode == 1 and "STOP: cannot check" in result.stderr
