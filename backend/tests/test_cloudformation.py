"""The CloudFormation form of the infrastructure (infra/cloudformation) matches
Terraform's (infra/terraform) where it must, and keeps its own promises.

- the 27 V3 tables: names, keys, indexes, streams, TTL, capacity;
- every API route key, character for character, and which function it calls;
- the CloudFront functions, word for word;
- each function's package: at least the files Terraform's archive (or
  deploy-lambda.yml) gives it, and every package imports as Lambda would;
- V3 only: no setting names one of today's tables except a "retired-" one;
- nothing deletes data: tables and the bucket are retained, and the role
  CloudFormation acts as is denied DeleteTable and DeleteBucket;
- the root stack passes each nested stack exactly the parameters it takes.

The templates are read as YAML (CI has no AWS). cfn-lint runs when installed.
"""
import importlib.util
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
CFN = ROOT / "infra" / "cloudformation"
TF = ROOT / "infra" / "terraform"
TEMPLATES = {p.stem: p for p in (CFN / "templates").glob("*.yaml")}


class CfnLoader(yaml.SafeLoader):
    """YAML with CloudFormation's short tags (!Ref, !Sub, ...) kept as {tag: value}."""


def _tag(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        value = loader.construct_scalar(node)
    elif isinstance(node, yaml.SequenceNode):
        value = loader.construct_sequence(node, deep=True)
    else:
        value = loader.construct_mapping(node, deep=True)
    return {suffix: value}


CfnLoader.add_multi_constructor("!", _tag)


def load(path):
    return yaml.load(Path(path).read_text(), Loader=CfnLoader)


def resources(name):
    return load(TEMPLATES[name])["Resources"]


def execution_statements():
    """Every statement the execution role gets: from the managed policies it
    lists (one role policy may not exceed 10,240 characters, a managed policy
    6,144, so the role carries several)."""
    ci = load(CFN / "ci.yaml")["Resources"]
    refs = [m["Ref"] for m in ci["CloudFormationExecutionRole"]["Properties"]["ManagedPolicyArns"]]
    assert len(refs) >= 2 and "Policies" not in ci["CloudFormationExecutionRole"]["Properties"]
    return [st for ref in refs for st in ci[ref]["Properties"]["PolicyDocument"]["Statement"]]


def build_module():
    spec = importlib.util.spec_from_file_location("build_functions", CFN / "build_functions.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- tables ---------------------------------------------------------------------------

sys.path.insert(0, str(ROOT / "backend"))
from tests import test_v3_tables as tf_tables  # noqa: E402  (Terraform's V3 specs, read as text)


def cfn_tables():
    out = {}
    for res in resources("data").values():
        if res["Type"] == "AWS::DynamoDB::Table":
            name = res["Properties"]["TableName"]  # the final name, no prefix
            out[name] = res
    return out


def test_the_27_v3_tables_under_their_final_names():
    tables = cfn_tables()
    assert sorted(tables) == sorted(tf_tables.SPECS)
    assert len(tables) == 27


@pytest.mark.parametrize("name", sorted(tf_tables.SPECS))
def test_each_table_has_terraform_s_keys_and_indexes(name):
    props = cfn_tables()[name]["Properties"]
    keys = tuple(k["AttributeName"] for k in props["KeySchema"])
    assert keys == tf_tables.keys(name)
    assert {g["IndexName"] for g in props.get("GlobalSecondaryIndexes", [])} == tf_tables.indexes(name)
    spec = tf_tables.SPECS[name]
    assert ("StreamSpecification" in props) == bool(re.search(r"\bstream\s*=\s*true", spec))
    assert ("TimeToLiveSpecification" in props) == bool(re.search(r"\bttl\s*=\s*true", spec))
    assert (props["BillingMode"] == "PROVISIONED") == bool(re.search(r"\bcapacity\s*=", spec))
    types = {a["AttributeName"]: a["AttributeType"] for a in props["AttributeDefinitions"]}
    assert all(t == ("N" if a == "points" else "S") for a, t in types.items())


def test_data_is_never_deleted_by_cloudformation():
    for lid, res in resources("data").items():
        if res["Type"] in ("AWS::DynamoDB::Table", "AWS::S3::Bucket"):
            assert res.get("DeletionPolicy") == "Retain" and res.get("UpdateReplacePolicy") == "Retain", lid
        if res["Type"] == "AWS::DynamoDB::Table":
            assert res["Properties"]["DeletionProtectionEnabled"] == {"Ref": "TableDeletionProtection"}, lid
    main = load(CFN / "main.yaml")["Resources"]
    assert main["Data"]["DeletionPolicy"] == "Retain"
    deny = [s for s in execution_statements() if s["Effect"] == "Deny"]
    assert deny and set(deny[0]["Action"]) == {"dynamodb:DeleteTable", "s3:DeleteBucket"}


def test_the_execution_role_can_check_and_delete_the_function_roles_by_plain_name():
    """IAM checks a role that does not exist by its plain name, without the path:
    CloudFormation's GetRole before creating one, and a rollback's deletes. The first
    full deploy failed on iam:GetRole for every function role without this."""
    names = set(re.findall(r"RoleName: ([a-z-]+)", TEMPLATES["functions"].read_text()))
    (statement,) = (s for s in execution_statements() if s.get("Sid") == "FunctionRolesByPlainName")
    plain = {r["Sub"].rsplit(":role/", 1)[1] for r in statement["Resource"]}
    assert plain == names and len(names) == 17
    assert {"iam:GetRole", "iam:DeleteRole", "iam:DeleteRolePolicy"} <= set(statement["Action"])
    assert "iam:CreateRole" not in statement["Action"] and "iam:PassRole" not in statement["Action"]


def test_the_execution_role_can_tag_the_api_stage_as_it_creates_it():
    """deploy.sh tags the stack, so CloudFormation tags the HTTP API's stage as it
    creates it, which API Gateway authorises as apigateway:TagResource (the first
    deploy's Edge stack failed on HttpApiStage without it)."""
    allowed = {a for s in execution_statements() if s["Effect"] == "Allow"
               for a in (s["Action"] if isinstance(s["Action"], list) else [s["Action"]])}
    assert {"apigateway:TagResource", "apigateway:UntagResource"} <= allowed


def test_the_execution_role_can_tag_and_can_remove_what_the_stack_makes():
    """deploy.sh tags the stack, and CloudFormation passes the tags on: nested
    stacks need cloudformation:TagResource, and a tagged distribution is
    created with CreateDistribution + TagResource. The role must also be able
    to delete the distribution when the stack goes (it is not data)."""
    allowed = {a for s in execution_statements() if s["Effect"] == "Allow"
               for a in (s["Action"] if isinstance(s["Action"], list) else [s["Action"]])}
    assert "--tags" in (CFN / "deploy.sh").read_text()
    needed = {"cloudfront:CreateDistribution", "cloudfront:TagResource", "cloudfront:DeleteDistribution",
              "cloudformation:TagResource", "cloudformation:UntagResource",
              "ses:CreateConfigurationSet", "ses:TagResource", "ses:UntagResource"}
    assert needed <= allowed, sorted(needed - allowed)


def test_the_execution_role_can_pass_itself_to_nested_stacks_and_only_to_cloudformation():
    """The root stack creates each nested stack with the same service role, so
    the role needs iam:PassRole on itself (first deploy failed without it)."""
    ci = load(CFN / "ci.yaml")["Resources"]
    role_name = ci["CloudFormationExecutionRole"]["Properties"]["RoleName"]
    passes = [s for s in execution_statements()
              if s["Effect"] == "Allow" and s["Action"] == "iam:PassRole"
              and s["Resource"]["Sub"].endswith(f":role/{role_name}")]
    assert len(passes) == 1, passes
    assert passes[0]["Condition"] == {"StringEquals": {"iam:PassedToService": "cloudformation.amazonaws.com"}}


# --- routes ---------------------------------------------------------------------------

def tf_route_list(file, local):
    text = (TF / file).read_text()
    block = text[text.index(f"{local} = ["):]
    block = block[:block.index("]")]
    return re.findall(r'"((?:GET|POST|PUT|DELETE) [^"]+)"', block)


def tf_routes():
    """route key -> the function it calls, from Terraform."""
    out = {}
    for key in tf_route_list("reference_api.tf", "reference_routes"):
        out[key] = "ReferenceApi"
    for key in tf_route_list("campaigns_api.tf", "campaign_routes") + ["GET /campaigns/{campaignId}"]:
        out[key] = "CampaignsApi"
    insights = (TF / "insights_api.tf").read_text()
    for key in re.findall(r'"(GET /insights[^"]*)"', insights[insights.index('resource "aws_apigatewayv2_route" "insights"'):]):
        out[key] = "InsightsApi"
    original = (TF / "api_original_routes.tf").read_text()
    for key, integration in re.findall(r'"((?:GET|POST) /[^"]+)"\s*=\s*aws_apigatewayv2_integration\.(\w+)\.id', original):
        out[key] = {"tracking": "Tracking", "report_event": "ReportEvent", "approval": "Approval"}[integration]
    for file, integration in (("approval_routes.tf", "Approval"), ("send_routes.tf", "EmailSender"),
                              ("tracking_ack_route.tf", "Tracking"), ("tracking_compromise_route.tf", "Tracking")):
        for key in re.findall(r'route_key\s*=\s*"([^"]+)"', (TF / file).read_text()):
            out[key] = integration
    return out


def cfn_routes():
    out = {}
    for name, loop in resources("routes").items():
        if not name.startswith("Fn::ForEach::"):
            continue
        _, keys, body = loop
        (route,) = body.values()
        target = route["Properties"]["Target"]["Sub"]
        integration = re.fullmatch(r"integrations/\$\{(\w+)Integration\}", target).group(1)
        for key in keys:
            assert key not in out, key
            out[key] = integration
    return out


def test_every_route_key_calls_the_same_function():
    tf, cfn = tf_routes(), cfn_routes()
    assert len(tf) == 112
    assert cfn == tf


def test_each_integration_calls_a_live_alias():
    for lid, res in resources("routes").items():
        if lid.startswith("Fn::"):
            continue
        if res["Type"] == "AWS::ApiGatewayV2::Integration":
            assert res["Properties"]["IntegrationUri"]["Ref"].endswith("AliasArn"), lid
        if res["Type"] == "AWS::Lambda::Permission":
            assert res["Properties"]["FunctionName"]["Ref"].endswith("AliasArn"), lid


# --- CloudFront -----------------------------------------------------------------------

@pytest.mark.parametrize("lid,file", [("ApiPathFunction", "api_path.js"), ("ScormPathFunction", "scorm_path.js")])
def test_the_cloudfront_functions_are_terraform_s_word_for_word(lid, file):
    code = resources("edge")[lid]["Properties"]["FunctionCode"]
    assert code == (TF / "functions" / file).read_text()


# --- function packages ----------------------------------------------------------------

TF_ARCHIVES = {
    "reference_api": "reference-api", "campaigns_api": "campaigns-api", "insights_api": "insights-api",
    "points_engine": "points-engine", "campaign_scheduler": "campaign-scheduler", "report_pull": "report-pull",
    "send_worker": "send-worker", "tracking_worker": "tracking-worker", "recipient_ingest": "recipient-ingest",
    "package_extract": "package-extract", "announcement_sender": "announcement-sender",
    "announcement_feedback": "announcement-feedback",
}


def tf_archive_files():
    out = {}
    for path in TF.glob("*.tf"):
        for name, body in re.findall(r'data "archive_file" "(\w+)" \{(.*?)\n\}', path.read_text(), re.S):
            if name in TF_ARCHIVES:
                out[TF_ARCHIVES[name]] = set(re.findall(r"backend/([\w./-]+\.py)", body))
    return out


def workflow_files():
    """The five first made by hand: lambda_function.py and what deploy-lambda.yml adds."""
    text = (ROOT / ".github" / "workflows" / "deploy-lambda.yml").read_text().replace("\\\n", " ")
    out = {fn: {f"{fn}/lambda_function.py"} for fn in ("campaign-reader", "email-sender", "tracking", "report-event", "approval")}
    for condition, files in re.findall(r'if (\[.*?);\s*then\s+zip -q -j "backend/\$fn/lambda.zip"([^\n]+)', text):
        for fn in re.findall(r'"\$fn" = ([\w-]+)', condition):
            out[fn] |= set(re.findall(r"backend/([\w./-]+\.py)", files))
    return out


def test_each_package_has_at_least_what_it_ships_with_today():
    manifest = {fn: set(build_module().files_of(fn)) for fn in build_module().PACKAGES}
    expected = {**tf_archive_files(), **workflow_files()}
    assert set(expected) == set(manifest)
    extra = {fn: sorted(manifest[fn] - expected[fn]) for fn in manifest if manifest[fn] - expected[fn]}
    missing = {fn: sorted(expected[fn] - manifest[fn]) for fn in manifest if expected[fn] - manifest[fn]}
    assert missing == {}
    assert extra == {"send-worker": ["shared/v3_lists.py"]}  # LISTS_MODEL is on everywhere in V3 only


def functions_yaml():
    return resources("functions")


def function_settings():
    """function name -> (package, handler, its environment, globals merged)."""
    template = load(TEMPLATES["functions"])
    glob = template["Globals"]["Function"]
    out = {}
    for res in template["Resources"].values():
        if res["Type"] != "AWS::Serverless::Function":
            continue
        props = res["Properties"]
        name = props["FunctionName"]  # no prefix
        env = {**glob["Environment"]["Variables"], **props.get("Environment", {}).get("Variables", {})}
        out[name] = (props["CodeUri"].removeprefix("../build/"), props.get("Handler", glob["Handler"]), env)
    return out


def test_every_function_runs_a_built_package():
    settings = function_settings()
    assert len(settings) == 19  # Terraform's 14 resources and the five first made by hand
    assert {pkg for pkg, _, _ in settings.values()} == set(build_module().PACKAGES)


def flat(value, params):
    """A template value as a plain string for an import check: a parameter's
    default where it has one, else a stand-in."""
    if isinstance(value, dict):
        (tag, inner), = value.items()
        if tag == "Sub":
            return re.sub(r"\$\{[^}]+\}", "x", inner if isinstance(inner, str) else inner[0])
        if tag == "Ref" and "Default" in params.get(inner, {}):
            return str(params[inner]["Default"])
        if tag == "If":
            return flat(inner[1], params)
        return "x"
    return str(value)


@pytest.mark.parametrize("function", sorted(function_settings()))
def test_each_package_imports_as_lambda_would(function, tmp_path):
    """Built flat, run with -I (nothing from the repository on the path): the
    handler exists, so every module it imports at start-up is in the package."""
    package, handler, env = function_settings()[function]
    built = build_module().build(tmp_path / "build")
    module, attr = handler.rsplit(".", 1)
    params = load(TEMPLATES["functions"])["Parameters"]
    run_env = {k: flat(v, params) for k, v in env.items()}
    run_env.update(AWS_DEFAULT_REGION="ap-south-1", AWS_ACCESS_KEY_ID="x", AWS_SECRET_ACCESS_KEY="x",
                   AWS_LAMBDA_FUNCTION_NAME=f"x-{function}", PATH=os.environ.get("PATH", ""))
    code = f"import sys; sys.path.insert(0, '.'); import {module} as m; assert callable(m.{attr}), '{attr}'"
    result = subprocess.run([sys.executable, "-I", "-c", code], cwd=built / package, env=run_env,
                            capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-2000:]


# --- V3 only ----------------------------------------------------------------------------

OLD_ONLY = ("recipients", "landing-pages", "users", "user-lists", "user-list-members", "announcements",
            "campaigns-catalog")


def test_no_setting_names_one_of_today_s_tables_but_retired_ones():
    for name, path in [*TEMPLATES.items(), ("main", CFN / "main.yaml"), ("ci", CFN / "ci.yaml")]:
        text = path.read_text()
        for old in OLD_ONLY:  # no permission on one of today's tables
            assert not re.search(rf"table/{old}\b", text), (name, old)
    for function, (_, _, env) in function_settings().items():
        for key, value in env.items():
            text = str(value)
            for old in OLD_ONLY:
                if re.search(rf"(^|[^a-z-])([a-z-]*-)?{old}\b", text) and key.endswith("_TABLE"):
                    assert text.startswith("retired-"), (function, key, text)
    env = function_settings()["tracking"][2]
    assert env["TABLE_PREFIX"] == "retired" and env["V3_TABLE_NAMES"] == "bare" and "V3_TABLE_PREFIX" not in env
    assert env["LEGACY_TABLES"] == "off"  # the fallbacks to today's tables are skipped
    models = ("CONTENT", "ANNOUNCEMENTS", "TRAINING", "PEOPLE", "LISTS", "PROGRESS", "CAMPAIGNS", "SETTINGS")
    assert all(env[f"{m}_MODEL"] == "v3" for m in models)


# --- names: no prefix, and the execution role's exact scope ----------------------------

def named(template, rtype, prop):
    return {r["Properties"][prop] for r in resources(template).values() if r["Type"] == rtype}


def execution_role_scope(sid):
    (statement,) = (st for st in execution_statements() if st["Sid"] == sid)
    found = statement["Resource"]
    found = found if isinstance(found, list) else [found]
    return [r["Sub"] if isinstance(r, dict) else r for r in found]


def last_part(arns, sep):
    return {arn.rsplit(sep, 1)[1] for arn in arns}


def test_names_have_no_prefix():
    for path in [*TEMPLATES.values(), CFN / "main.yaml", CFN / "ci.yaml"]:
        text = path.read_text()
        assert "${Prefix}" not in text and "!Ref Prefix" not in text, path.name
        assert not re.search(r"(vshield|security-awareness)-(poc|dev|prod)|-poc-|-v3-", text), path.name
    assert "scenarios" in cfn_tables() and "reference-api" in function_settings()


def test_the_buckets_are_awareness_and_the_account():
    root = load(CFN / "main.yaml")["Resources"]["Data"]["Properties"]["Parameters"]
    assert root["AssetsBucketName"] == {"Sub": "awareness-assets-${AWS::AccountId}"}
    ci = load(CFN / "ci.yaml")["Resources"]
    assert ci["ArtifactsBucket"]["Properties"]["BucketName"] == {"Sub": "awareness-cfn-artifacts-${AWS::AccountId}"}
    assert any(r.endswith(":s3:::awareness-assets-${AWS::AccountId}") for r in execution_role_scope("Buckets"))


def test_the_execution_role_reaches_exactly_the_template_s_tables_and_functions():
    tables = execution_role_scope("Tables")
    assert {a.split(":table/")[1] for a in tables if not a.endswith("/*")} == set(cfn_tables())
    assert {a.split(":table/")[1][:-2] for a in tables if a.endswith("/*")} == set(cfn_tables())
    functions = execution_role_scope("Functions")
    assert {a.split(":function:")[1] for a in functions if not a.endswith(":*")} == set(function_settings())
    assert {a.split(":function:")[1][:-2] for a in functions if a.endswith(":*")} == set(function_settings())


def test_the_execution_role_reaches_exactly_the_template_s_queues_topics_and_schedules():
    assert last_part(execution_role_scope("Queues"), ":") == named("data", "AWS::SQS::Queue", "QueueName")
    assert last_part(execution_role_scope("Topics"), ":") == named("data", "AWS::SNS::Topic", "TopicName")
    schedules = {r["Properties"]["Name"] for r in functions_yaml().values() if r["Type"] == "AWS::Events::Rule"}
    for res in functions_yaml().values():
        for event in res.get("Properties", {}).get("Events", {}).values():
            if event["Type"] == "Schedule":
                schedules.add(event["Properties"]["Name"])
    assert last_part(execution_role_scope("Schedules"), "rule/") == schedules


def test_every_function_role_is_under_the_awareness_path():
    roles = [r["Properties"] for r in functions_yaml().values() if r["Type"] == "AWS::IAM::Role"]
    assert len(roles) == 17 and all(r["Path"] == "/awareness/" for r in roles)
    for sid in ("FunctionRoles", "FunctionRolesLoggingOnly", "PassRolesToLambdaOnly"):
        assert all(r.endswith(":role/awareness/*") for r in execution_role_scope(sid)), sid


def test_the_snapshot_alarm_listens_to_the_project_the_insights_lambdas_report():
    alarm = resources("monitoring")["InsightsSnapshotStaleAlarm"]["Properties"]
    (dimension,) = alarm["Dimensions"]
    for function in ("insights-api", "insights-builder"):
        assert function_settings()[function][2]["METRICS_PROJECT"] == dimension["Value"] == "awareness"


def test_the_iam_policies_fit_the_limits_iam_enforces():
    """Resolved the way IAM counts them (no whitespace): a managed policy may
    hold 6,144 characters, the role's own policies 10,240 in all. The first
    deploy failed on one 12,973-character role policy."""
    import json
    sub = {"AWS::Partition": "aws", "AWS::Region": "eu-central-1", "AWS::AccountId": "123456789012"}

    def resolve(x):
        if isinstance(x, dict) and len(x) == 1:
            (tag, value), = x.items()
            if tag == "Sub":
                return re.sub(r"\$\{([^}]+)\}", lambda m: sub.get(m.group(1), "X" * 40),
                              value if isinstance(value, str) else value[0])
            if tag in ("GetAtt", "Ref"):
                return "X" * 60
        if isinstance(x, dict):
            return {k: resolve(v) for k, v in x.items()}
        if isinstance(x, list):
            return [resolve(v) for v in x]
        return x

    def size(doc):
        return len(re.sub(r"\s", "", json.dumps(resolve(doc))))

    for name, res in load(CFN / "ci.yaml")["Resources"].items():
        if res["Type"] == "AWS::IAM::ManagedPolicy":
            assert size(res["Properties"]["PolicyDocument"]) <= 6144, name
        if res["Type"] == "AWS::IAM::Role":
            inline = sum(size(p["PolicyDocument"]) for p in res["Properties"].get("Policies", []))
            assert inline <= 10240, name
    for res in functions_yaml().values():  # each Lambda role, too
        if res["Type"] == "AWS::IAM::Role":
            assert sum(size(p["PolicyDocument"]) for p in res["Properties"].get("Policies", [])) <= 10240


def test_no_bucket_sets_its_public_access_block():
    """A Vodafone service control policy denies s3:PutBucketPublicAccessBlock
    to everyone (the first awareness-ci deploy failed on it); the account blocks
    public access itself."""
    for path in [*TEMPLATES.values(), CFN / "ci.yaml"]:
        assert "PublicAccessBlockConfiguration" not in path.read_text().replace("# No PublicAccessBlockConfiguration", ""), path.name


def test_github_s_sign_in_matches_vodafone_s_enterprise_tokens():
    """The first sign-in test failed ("web identity token could not be
    validated"): Vodafone's GitHub issues tokens under .../vodafone-group with
    owner@ID/repo@ID in the subject. The provider, the role's principal and its
    condition keys must all name that issuer, and the subject must carry the IDs."""
    template = load(CFN / "ci.yaml")
    issuer = "token.actions.githubusercontent.com/vodafone-group"
    assert template["Resources"]["GitHubOidcProvider"]["Properties"]["Url"] == f"https://{issuer}"
    assert {"GitHubOwnerId", "GitHubRepositoryId"} <= set(template["Parameters"])
    trust = template["Resources"]["GitHubDeployRole"]["Properties"]["AssumeRolePolicyDocument"]["Statement"][0]
    _, if_provider, if_account = trust["Principal"]["Federated"]["If"]
    assert if_provider == {"Ref": "GitHubOidcProvider"}  # the provider exists before the role
    assert if_account["Sub"].endswith(f"oidc-provider/{issuer}")
    keys = trust["Condition"]["StringEquals"]
    assert set(keys) == {f"{issuer}:aud", f"{issuer}:sub"}
    subject = keys[f"{issuer}:sub"]["Sub"][0]
    assert subject == "repo:${Owner}@${GitHubOwnerId}/${Name}@${GitHubRepositoryId}:ref:refs/heads/main"


# --- the Deploy workflow ---------------------------------------------------------------

WORKFLOWS = ROOT / ".github" / "workflows"


def workflow(name):
    return yaml.safe_load((WORKFLOWS / name).read_text())


def test_the_deploy_workflow_hands_deploy_sh_every_value_the_parameter_file_leaves_open():
    import json
    wf = workflow("deploy-cloudformation.yml")
    assert wf[True]["workflow_dispatch"]["inputs"]["mode"]["options"] == ["change-set", "execute", "app-only"]
    job = wf["jobs"]["deploy"]
    assert "refs/heads/main" in job["if"] and "AWS_DEPLOY_ROLE_ARN" in job["if"]  # main only, and where the role is set
    steps = {st.get("name", ""): st for st in job["steps"]}
    run = next(st["run"] for name, st in steps.items() if name.startswith("Build, package"))
    assert "infra/cloudformation/deploy.sh" in run and "--execute" in run
    values = json.loads((CFN / "parameters" / "vodafone.json").read_text())
    open_ones = {k for k, v in values.items() if "CHANGE-ME" in str(v)}
    root = set(load(CFN / "main.yaml")["Parameters"])
    given = set(re.findall(r'"(\w+)=\$', run))
    assert open_ones <= given <= root, (open_ones - given, given - root)
    # the repository variables it names are the ones its own header documents
    header = (WORKFLOWS / "deploy-cloudformation.yml").read_text().split("\non:")[0]
    for var in re.findall(r"vars\.([A-Z_]+)", (WORKFLOWS / "deploy-cloudformation.yml").read_text()):
        assert var in header, var


def test_cloudfront_serves_the_app_at_the_root_and_the_rest_as_before():
    edge = resources("edge")
    config = edge["Distribution"]["Properties"]["DistributionConfig"]
    default = config["DefaultCacheBehavior"]["FunctionAssociations"][0]["FunctionARN"]
    assert default == {"GetAtt": "AppPathFunction.FunctionARN"}
    by_path = {b["PathPattern"]: b for b in config["CacheBehaviors"]}
    for path in ("/scorm/*", "/media/*", "/covers/*"):  # the old function, unchanged, on its three paths
        assert by_path[path]["FunctionAssociations"][0]["FunctionARN"] == {"GetAtt": "ScormPathFunction.FunctionARN"}
        assert by_path[path]["TargetOriginId"] == "training-content"
    assert by_path["/api/*"]["TargetOriginId"] == "http-api"
    assert by_path["/api/*"]["FunctionAssociations"][0]["FunctionARN"] == {
        "If": ["SiteGated", {"GetAtt": "ApiGatedPathFunction.FunctionARN"}, {"GetAtt": "ApiPathFunction.FunctionARN"}]}
    reads = [st["Resource"]["Sub"] for st in edge["AssetsBucketPolicy"]["Properties"]["PolicyDocument"]["Statement"]
             if st.get("Action") == "s3:GetObject"]
    assert any(r.endswith("/app/*") for r in reads)
    code = edge["AppPathFunction"]["Properties"]["FunctionCode"]["Sub"]
    assert "'/app/index.html'" in code and "'/app' + uri" in code and "404" in code


# --- the shared password (until Entra ID) ---------------------------------------------

def _gate_hash(user, password):
    import base64
    import hashlib
    header = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
    return hashlib.sha256(header.encode()).hexdigest(), header


def _run_function(lid, gate, request):
    """Runs a CloudFront function's code under node, its ${SiteGateHash} filled in."""
    import json
    code = resources("edge")[lid]["Properties"]["FunctionCode"]["Sub"].replace("${SiteGateHash}", gate)
    assert "${" not in code
    script = code + "\nconsole.log(JSON.stringify(handler(" + json.dumps({"request": request}) + ")));"
    out = subprocess.run(["node", "-e", script], capture_output=True, text=True, timeout=30, check=True)
    return json.loads(out.stdout)


def _request(uri, header=None, method="GET"):
    headers = {"host": {"value": "example.cloudfront.net"}}
    if header is not None:
        headers["authorization"] = {"value": header}
    return {"method": method, "uri": uri, "headers": headers, "querystring": {}, "cookies": {}}


def test_the_password_is_only_a_hash_and_request_identity_needs_it():
    main = load(CFN / "main.yaml")
    for template in (main, load(TEMPLATES["edge"])):
        param = template["Parameters"]["SiteGateHash"]
        assert param["NoEcho"] is True and param["Default"] == "" and param["AllowedPattern"] == "^([0-9a-f]{64})?$"
    rule = main["Rules"]["RequestIdentityOnlyBehindThePassword"]
    assert rule["RuleCondition"] == {"Equals": [{"Ref": "AllowRequestIdentity"}, "true"]}
    assert rule["Assertions"][0]["Assert"] == {"Not": [{"Equals": [{"Ref": "SiteGateHash"}, ""]}]}
    assert main["Resources"]["Edge"]["Properties"]["Parameters"]["SiteGateHash"] == {"Ref": "SiteGateHash"}
    assert resources("edge")["ApiGatedPathFunction"]["Condition"] == "SiteGated"


def test_the_gated_api_function_rewrites_as_terraform_does():
    rewrite = (TF / "functions" / "api_path.js").read_text()
    line = next(x.strip() for x in rewrite.splitlines() if "request.uri =" in x)
    assert line in resources("edge")["ApiGatedPathFunction"]["Properties"]["FunctionCode"]["Sub"]


def test_the_deploy_workflow_passes_only_the_hash_of_the_secrets():
    text = (WORKFLOWS / "deploy-cloudformation.yml").read_text()
    header = text.split("\non:")[0]
    for secret in set(re.findall(r"secrets\.([A-Z_]+)", text)):
        assert secret in header, secret
    assert {"SITE_USER", "SITE_PASSWORD"} <= set(re.findall(r"secrets\.([A-Z_]+)", text))
    run = workflow("deploy-cloudformation.yml")["jobs"]["deploy"]["steps"]
    deploy = next(st for st in run if st.get("name") == "Build, package and ${{ inputs.mode }}")["run"]
    assert "sha256sum" in deploy and "::add-mask::$gate" in deploy and '"SiteGateHash=$gate"' in deploy
    assert "SITE_PASSWORD=" not in deploy and "SiteGateHash=$SITE" not in deploy  # never the password itself


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_app_asks_for_the_password_and_then_serves_as_before():
    gate, header = _gate_hash("awareness", "a-long-test-password")
    asked = _run_function("AppPathFunction", gate, _request("/campaigns"))
    assert asked["statusCode"] == 401 and asked["headers"]["www-authenticate"]["value"].startswith("Basic ")
    wrong = _run_function("AppPathFunction", gate, _request("/", _gate_hash("awareness", "wrong")[1]))
    assert wrong["statusCode"] == 401
    page = _run_function("AppPathFunction", gate, _request("/campaigns/CMP-00001", header))
    assert page["uri"] == "/app/index.html"
    asset = _run_function("AppPathFunction", gate, _request("/assets/index-abc.js", header))
    assert asset["uri"] == "/app/assets/index-abc.js"
    assert _run_function("AppPathFunction", gate, _request("/%2e%2e/x.js", header))["statusCode"] == 404
    # no password set: no gate, as before
    assert _run_function("AppPathFunction", "", _request("/assets/a.js"))["uri"] == "/app/assets/a.js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_api_asks_for_the_password_except_what_emails_reach():
    gate, header = _gate_hash("awareness", "a-long-test-password")
    assert _run_function("ApiGatedPathFunction", gate, _request("/api/campaigns"))["statusCode"] == 401
    passed = _run_function("ApiGatedPathFunction", gate, _request("/api/campaigns", header))
    assert passed["uri"] == "/campaigns" and "authorization" not in passed["headers"]  # not passed on
    for uri in ("/api/track/open", "/api/ack/abc", "/api/report/x"):
        assert _run_function("ApiGatedPathFunction", gate, _request(uri))["uri"] == uri[4:]
    assert _run_function("ApiGatedPathFunction", gate, _request("/api/tracker"))["statusCode"] == 401
    assert _run_function("ApiGatedPathFunction", gate, _request("/api/users", method="OPTIONS"))["uri"] == "/users"
    bearer = _run_function("ApiGatedPathFunction", gate, _request("/api/track/x", "Bearer abc"))
    assert bearer["headers"]["authorization"]["value"] == "Bearer abc"  # a sign-in token is passed on


def test_the_deploy_workflow_builds_the_app_for_this_address_and_publishes_it():
    wf = workflow("deploy-cloudformation.yml")
    steps = {st.get("name", ""): st for st in wf["jobs"]["deploy"]["steps"]}
    build = steps["Build the app"]
    assert build["env"]["VITE_API_BASE_URL"] == "/api" and build["env"]["VITE_COVERS_BASE_URL"] == "/covers"
    publish = steps["Publish the app"]["run"]
    assert '/app' in publish and "create-invalidation" in publish and 'index.html" --cache-control "no-cache"' in publish
    assert steps["Build, package and ${{ inputs.mode }}"]["if"] == "inputs.mode != 'app-only'"
    statements = load(CFN / "ci.yaml")["Resources"]["GitHubDeployRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    sids = {st["Sid"]: st for st in statements}
    assert sids["PublishTheApp"]["Resource"]["Sub"].endswith("/app/*")  # the app's folder only
    assert "cloudfront:CreateInvalidation" in sids["RefreshTheApp"]["Action"]


def test_uploads_from_the_app_are_allowed_by_the_bucket():
    import json
    values = json.loads((CFN / "parameters" / "vodafone.json").read_text())
    origins = values["CorsAllowedOrigins"].split(",")
    assert any(o.startswith("https://") and o.endswith(".cloudfront.net") for o in origins)


def test_the_deploy_role_can_do_what_deploy_sh_does():
    ci = load(CFN / "ci.yaml")["Resources"]["GitHubDeployRole"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    allowed = {a for st in ci for a in (st["Action"] if isinstance(st["Action"], list) else [st["Action"]])}
    needed = {"cloudformation:CreateChangeSet", "cloudformation:DescribeChangeSet", "cloudformation:ExecuteChangeSet",
              "cloudformation:ListChangeSets", "cloudformation:DescribeStacks", "cloudformation:TagResource",
              "s3:PutObject", "s3:GetObject", "iam:PassRole",  # --tags needs TagResource; the workflow lists change sets
              # preflight.py, read only
              "cloudformation:ListStacks", "dynamodb:ListTables", "lambda:GetAccountSettings", "s3:ListBucket"}
    assert needed <= allowed, sorted(needed - allowed)


def test_the_sandbox_deploy_does_not_run_in_the_vodafone_repository():
    guard = workflow("deploy-lambda.yml")["jobs"]["deploy"]["if"]
    assert "github.repository" in guard and "VOISAwareness" in guard


# --- the root stack ------------------------------------------------------------------

def test_the_root_passes_each_nested_stack_exactly_its_parameters():
    main = load(CFN / "main.yaml")["Resources"]
    for lid, res in main.items():
        child = load(CFN / res["Properties"]["TemplateURL"])
        params = child.get("Parameters", {})
        given = set(res["Properties"].get("Parameters", {}))
        required = {k for k, v in params.items() if "Default" not in v}
        assert given <= set(params), (lid, given - set(params))
        assert required <= given, (lid, required - given)


def test_the_parameter_files_name_only_the_root_s_parameters():
    import json
    params = load(CFN / "main.yaml")["Parameters"]
    for path in (CFN / "parameters").glob("*.json"):
        values = {k: v for k, v in json.loads(path.read_text()).items() if not k.startswith("_")}
        assert set(values) <= set(params), (path.name, set(values) - set(params))
        # the user picked on the sign-in screen only behind the shared password (main.yaml's Rules),
        # and the password's hash is never in git
        if values["AllowRequestIdentity"] == "true":
            assert values.get("SiteGateHash") == "CHANGE-ME", path.name
        assert "@" not in json.dumps(values), path.name  # no addresses in git


@pytest.mark.skipif(importlib.util.find_spec("cfnlint") is None, reason="cfn-lint is not installed")
def test_cfn_lint_finds_nothing():
    files = ["main.yaml", "ci.yaml", *(f"templates/{p.name}" for p in (CFN / "templates").glob("*.yaml"))]
    # the same Python as the tests, so a venv's cfn-lint is found without PATH
    cmd = [sys.executable, "-c", "import sys; from cfnlint.runner import main; sys.exit(main())", *files]
    result = subprocess.run(cmd, cwd=CFN, capture_output=True, text=True, timeout=600)
    assert result.returncode == 0, result.stdout[-3000:]
