"""Lists (c): approval, email-sender and announcement-sender on the V3 list
tables (LISTS_MODEL=v3, decision M29), and the lists_model switch's wiring.

The parity tests ask each Lambda the same questions with today's tables and
with the V3 ones filled by the copy script's own conversion. moto's in-memory
DynamoDB; nothing leaves the process. The wiring tests read the .tf text.
"""
import importlib.util
import re
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
TF = ROOT / "infra" / "terraform"
WORKFLOW = (ROOT / ".github" / "workflows" / "deploy-lambda.yml").read_text()
REGION = "ap-south-1"
AT = "2026-12-01T00:00:00.000Z"
LISTS = [
    {"userListId": "ul-ready", "name": "Finance", "status": "READY", "totalUsers": 3},
    {"userListId": "ul-busy", "name": "Legal", "status": "PROCESSING", "totalUsers": 0},
    {"userListId": "ul-empty", "name": "Empty", "status": "READY", "totalUsers": 0},
    {"userListId": "ul-old", "name": "Older list", "totalUsers": 2},  # saved before lists had a status
    {"userListId": "ul-failed", "status": "FAILED", "error": "bad file"},
]
MEMBERS = [{"userListId": "ul-ready", "email": e, "srNo": i, "userName": n, "department": d, "location": "Pune",
            "ingestRun": "R1"}
           for i, (e, n, d) in enumerate((("ana@x.example", "Ana", "Finance"), ("ben@x.example", "", "Legal"),
                                          ("chen@x.example", "Chen", "")), 1)]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("CAMPAIGNS_TABLE", "t-campaigns"), ("RECIPIENTS_TABLE", "t-recipients"),
                        ("ANNOUNCEMENTS_TABLE", "t-announcements"), ("USER_LIST_MEMBERS_TABLE", "t-user-list-members"),
                        ("SES_REGION", REGION), ("SES_SENDER_EMAIL", "sender@x.example"),
                        ("SES_RECIPIENT_EMAIL", "smoke@x.example"), ("API_BASE_URL", "https://api.example")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        for name, keys in (("t-user-lists", ("userListId",)), ("t-user-list-members", ("userListId", "email")),
                           ("t-v3-userlists-data", ("userListId",)),
                           ("t-v3-userlists-recipient-wise", ("userListId", "email"))):
            db.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"), strict=False)],
                            AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in keys])
        for row in LISTS:
            db.Table("t-user-lists").put_item(Item=row)
            db.Table("t-v3-userlists-data").put_item(Item=cc.list_outs(row, AT)[0].item)
        for row in MEMBERS:
            db.Table("t-user-list-members").put_item(Item=row)
            db.Table("t-v3-userlists-recipient-wise").put_item(Item=cc.member_outs(row, AT)[0].item)
        mods = {
            "approval": load("approval_lists", BACKEND / "approval" / "lambda_function.py"),
            "email-sender": load("email_sender_lists", BACKEND / "email-sender" / "lambda_function.py"),
            "announcement-sender": load("announcement_sender_lists", BACKEND / "announcement-sender" / "lambda_function.py"),
        }
        for m in mods.values():
            m.dynamodb = db
        yield mods


def answers(mods):
    approval, sender, announce = mods["approval"], mods["email-sender"], mods["announcement-sender"]
    out = {"list problems": {lid: approval.recipient_list_problem(lid) for lid in
                             [r["userListId"] for r in LISTS] + ["ul-missing"]}}
    out["campaign recipients"] = sender.query_list_members("ul-ready")
    out["has recipients"] = [sender.has_recipients({"selectedListId": lid}) for lid in ("ul-ready", "ul-empty")]
    out["recipients of a campaign"] = list(sender.iter_recipients({"selectedListId": "ul-ready"}))
    out["announcement recipients"] = announce.list_members("ul-ready")
    out["no members"] = announce.list_members("ul-missing")
    return out


def test_v3_answers_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("LISTS_MODEL", raising=False)
    today = answers(env)
    monkeypatch.setenv("LISTS_MODEL", "v3")
    v3 = answers(env)
    assert today["list problems"]["ul-ready"] is None and today["list problems"]["ul-busy"]
    assert len(today["campaign recipients"]) == 3 and today["has recipients"] == [True, False]
    for key in today:
        assert v3[key] == today[key], key


def test_v3_reads_only_the_v3_tables(env, monkeypatch):
    monkeypatch.setenv("LISTS_MODEL", "v3")
    for name in ("t-user-lists", "t-user-list-members"):
        tbl = env["approval"].dynamodb.Table(name)
        for item in tbl.scan()["Items"]:
            tbl.delete_item(Key={k: item[k] for k in ("userListId", "email") if k in item})
    assert env["approval"].recipient_list_problem("ul-ready") is None
    assert len(env["email-sender"].query_list_members("ul-ready")) == 3
    assert len(env["announcement-sender"].list_members("ul-ready")) == 3


# --- the switch's wiring ------------------------------------------------------------------

GROUP = {
    "reference-api": ("reference_api.tf", "reference-api"),
    "recipient-ingest": ("recipient_ingest.tf", "recipient-ingest"),
    "approval": ("legacy_lambdas.tf", "approval"),
    "email-sender": ("legacy_lambdas.tf", "email-sender"),
    "announcement-sender": ("announcement_sender.tf", "announcement-sender"),
}


def tf(name):
    return (TF / name).read_text()


def test_the_switch_adds_the_v3_environment_only_when_on():
    tables = tf("v3_tables.tf")
    block = tables[tables.index("lists_v3_env = "):].split("} : {}")[0]
    assert 'var.lists_model == "v3" ? {' in block and re.search(r'LISTS_MODEL\s*=\s*"v3"', block)


def test_every_lambda_of_the_group_gets_the_switch_and_reads_it():
    legacy = tf("legacy_lambdas.tf")
    for fn, (name, code) in GROUP.items():
        text = tf(name)
        if name == "legacy_lambdas.tf":
            text = legacy[legacy.index(f"    {fn} = {{"):]
            text = text[:text.index("\n    }\n")]
        assert "local.lists_v3_env" in text, fn
        assert "LISTS_MODEL" in (BACKEND / code / "lambda_function.py").read_text(), fn


def test_every_lambda_ships_the_modules_its_v3_code_imports():
    for name, modules in (("reference_api.tf", ("v3_lists.py", "v3_lists_store.py", "vshield_data.py")),
                          ("recipient_ingest.tf", ("v3_lists.py", "v3_lists_store.py", "vshield_data.py")),
                          ("announcement_sender.tf", ("vshield_data.py",))):
        for module in modules:
            assert f'filename = "{module}"' in tf(name), (name, module)
    block = WORKFLOW[WORKFLOW.index('if [ "$fn" = approval ] || [ "$fn" = email-sender ]'):]
    block = block[:block.index("fi")]
    assert "backend/shared/v3_lists.py" in block and "backend/shared/vshield_data.py" in block


def test_the_switch_needs_the_tables_and_defaults_to_off():
    assert re.search(r'var\.lists_model != "v3" \|\| var\.v3_tables', tf("reference_api.tf"))
    variables = tf("variables.tf")
    block = variables[variables.index('variable "lists_model"'):]
    block = block[:block.index("\n}\n")]
    assert 'default     = ""' in block and 'contains(["", "v3"], var.lists_model)' in block
    assert re.search(r'^lists_model\s*=\s*"(v3|)"', (TF / "environments" / "free.tfvars").read_text(), re.M)


def test_v3_grants_exist_only_with_the_tables():
    role = tf("lambda_role.tf")
    block = role[role.index('resource "aws_iam_role_policy" "legacy_lambda_v3_lists"'):]
    block = block[:block.index("\n}\n")]
    assert re.search(r"count\s*=\s*var\.v3_tables \? 1 : 0", block)
    for table in ("userlists-data", "userlists-recipient-wise"):
        assert f'lookup(local.v3_table_arns, "{table}", "")' in block
    for name, table in (("announcement_sender.tf", "userlists-recipient-wise"),
                        ("recipient_ingest.tf", "userlists-recipient-wise")):
        text = tf(name)
        assert "s if var.v3_tables]" in text and f'lookup(local.v3_table_arns, "{table}", "")' in text, name
