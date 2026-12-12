"""People on the V3 master-user-database (PEOPLE_MODEL=v3, decision M28).

The parity tests ask reference-api, campaigns-api, tracking and insights-api
the same questions about people with today's users table and with the V3
table filled by the copy script's own conversion, and compare the answers
field by field. moto's in-memory DynamoDB; nothing leaves the process.
"""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc
from shared import v3_people as vp

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
DEPARTMENTS = ["Finance", "Legal", "Sales", "IT"]
FIRST = ["Ana", "Ben", "Chen", "Dara", "Eli", "Fay", "Gus", "Hana"]
LAST = ["Lopez", "Khan", "Morris", "Nakamura", "Okafor", "Patel"]
LEGACY_INCLUDE = ["UserName", "UserEMailID", "Department", "Country", "role", "active", "HookRate%", "ReportRate%",
                  "searchText"]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def people():
    """48 people with distinct names (so both indexes sort them alike)."""
    rows, i = [], 0
    for first in FIRST:
        for last in LAST:
            i += 1
            role = "Campaign Creator" if i % 10 == 0 else ("Admin" if i % 17 == 0 else "Regular User")
            row = {"UserID": f"U{i:03d}", "UserName": f"{first} {last}", "UserEMailID": f"{first}.{last}@x.example".lower(),
                   "Department": DEPARTMENTS[i % 4], "Country": "IN", "role": role, "HookRate%": 10 + i,
                   "ReportRate%": 50, "managerEmail": "boss@x.example", "CurrentBadge": "Level1"}
            if i % 9 == 0:
                row["active"] = False  # a few people have left
            rows.append(row)
    return rows


# --- the mapping ------------------------------------------------------------------------

def test_the_copy_and_the_lambdas_build_the_directory_alike():
    for name, email, dept in (("Ana  Lopez", "Ana.Lopez@X.example", "Finance "), ("", "x@y.example", ""), (None, "a@b", None)):
        assert cc.user_directory(name, email, dept) == vp.directory_attrs(name, email, dept)


def test_the_copy_keeps_the_directory_index_attributes():
    row = {**people()[0], "directory": "ALL", "nameKey": "ana lopez#U001", "searchText": "old"}
    item = cc.user_outs(row, "2026-12-01T00:00:00.000Z")[0].item
    assert item["directory"] == "ALL" and item["nameKey"] == "ana lopez#ana.lopez@x.example"
    assert item["searchText"] == "ana lopez ana.lopez@x.example legal"
    assert "directorySource" not in item
    assert set(vp.DIRECTORY_INCLUDE) - {"active"} <= set(item)  # active: only where today's row has it


def test_a_v3_person_comes_back_with_today_s_names():
    row = people()[8]
    item = cc.user_outs(row, "2026-12-01T00:00:00.000Z")[0].item
    back = vp.to_legacy(item)
    assert back == {k: row[k] for k in ("UserID", "UserName", "UserEMailID", "Department", "Country", "role",
                                         "active", "HookRate%", "ReportRate%")}
    assert vp.to_legacy({"userEmail": "new@x.example"})["UserID"] == "new@x.example"


# --- the Lambdas, both ways -------------------------------------------------------------

@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    backfill = load("backfill_user_directory_v3", BACKEND / "seed-data" / "backfill_user_directory.py")
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        users = db.create_table(
            TableName="t-users", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "UserID", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ("UserID", "UserEMailID", "directory", "nameKey")],
            GlobalSecondaryIndexes=[
                {"IndexName": "email-index", "KeySchema": [{"AttributeName": "UserEMailID", "KeyType": "HASH"}],
                 "Projection": {"ProjectionType": "ALL"}},
                {"IndexName": "directory-index",
                 "KeySchema": [{"AttributeName": "directory", "KeyType": "HASH"}, {"AttributeName": "nameKey", "KeyType": "RANGE"}],
                 "Projection": {"ProjectionType": "INCLUDE", "NonKeyAttributes": LEGACY_INCLUDE}},
            ])
        v3 = db.create_table(
            TableName="t-v3-master-user-database", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "userEmail", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ("userEmail", "directory", "nameKey")],
            GlobalSecondaryIndexes=[
                {"IndexName": "directory-index",
                 "KeySchema": [{"AttributeName": "directory", "KeyType": "HASH"}, {"AttributeName": "nameKey", "KeyType": "RANGE"}],
                 "Projection": {"ProjectionType": "INCLUDE", "NonKeyAttributes": list(vp.DIRECTORY_INCLUDE)}},
            ])
        for row in people():
            users.put_item(Item={**row, **backfill.directory_attrs(row)})
            v3.put_item(Item=cc.user_outs({**row, **backfill.directory_attrs(row)}, "2026-12-01T00:00:00.000Z")[0].item)
        yield db


def mode(monkeypatch, on):
    if on:
        monkeypatch.setenv("PEOPLE_MODEL", "v3")
    else:
        monkeypatch.delenv("PEOPLE_MODEL", raising=False)


@pytest.fixture
def ref(env):
    mod = load("reference_api_people", BACKEND / "reference-api" / "lambda_function.py")
    mod.dynamodb = env
    return mod


def get(mod, route="GET /users", row_id=None, body=None, **qs):
    res = mod.lambda_handler({"routeKey": route, "queryStringParameters": qs or None,
                              "pathParameters": {"id": row_id} if row_id else None,
                              "body": json.dumps(body) if body is not None else None},
                             SimpleNamespace(aws_request_id="t"))
    return res["statusCode"], json.loads(res["body"])


def walk(mod, **qs):
    rows, token, pages = [], None, 0
    while True:
        status, b = get(mod, **qs, **({"next": token} if token else {}))
        assert status == 200, b
        rows += b["data"]
        token, pages = b["next"], pages + 1
        if not token:
            return rows, pages
        assert pages < 60


def by_id(rows):
    return sorted(rows, key=lambda r: r["UserID"])


def ref_script(mod):
    """reference-api's people answers (cleared caches between modes)."""
    mod._users_cache.update(at=0.0, rows=None)
    mod._people_cache.update(at=0.0, people=None)
    mod._v3_people = None
    out = {}
    for label, qs in (("all", {}), ("admins", {"role": "Admin"}), ("everyone who may sign in", {"role": "Regular User"})):
        status, b = get(mod, **qs)
        out[label] = (status, by_id(b["data"]), b.get("count"))
    out["pages"] = walk(mod, limit="7")
    out["search pages"] = walk(mod, limit="3", q="pa")
    out["creators pages"] = walk(mod, limit="2", role="Campaign Creator")
    out["search by department"] = walk(mod, limit="50", q="legal")
    out["bad token"] = get(mod, limit="5", next="not-a-token")
    out["lookup"] = get(mod, "POST /users/lookup", body={"emails": ["ben.khan@x.example", " Chen.Morris@X.example ",
                                                                       "nobody@x.example"]})
    out["person"] = [mod.person_of("dara.patel@x.example"), mod.person_of("nobody@x.example")]
    out["people for the bell"] = sorted(mod.people_by_email().items())
    status, b = get(mod, "GET /users/{id}", row_id="U007")
    out["one person"] = (status, {k: b["data"][k] for k in mod.USER_FIELDS if k in b["data"]})
    out["no such person"] = get(mod, "GET /users/{id}", row_id="U999")
    return out


def test_reference_api_answers_exactly_as_today(ref, monkeypatch):
    mode(monkeypatch, False)
    today = ref_script(ref)
    mode(monkeypatch, True)
    v3 = ref_script(ref)
    assert today["pages"][1] == 7 and len(today["pages"][0]) == 48 and today["lookup"][1]["data"]
    for key in today:
        assert v3[key] == today[key], key


def test_v3_finds_a_person_whatever_the_case_of_the_email(ref, env, monkeypatch):
    mode(monkeypatch, True)
    env.Table("t-v3-master-user-database").put_item(Item=cc.user_outs(
        {"UserID": "U900", "UserEMailID": "Mixed.Case@X.example", "UserName": "Mixed Case"}, "2026-12-01T00:00:00.000Z")[0].item)
    status, b = get(ref, "POST /users/lookup", body={"emails": ["MIXED.case@x.example"]})
    assert status == 200 and b["data"][0]["UserID"] == "U900" and b["data"][0]["UserEMailID"] == "mixed.case@x.example"


def test_the_other_readers_answer_as_today(env, monkeypatch):
    monkeypatch.setenv("RECIPIENTS_TABLE", "t-recipients")
    monkeypatch.setenv("EVENTS_TABLE", "t-events")
    monkeypatch.setenv("TRACKING_TOKEN_INDEX", "trackingToken-index")
    campaigns = load("campaigns_api_people", BACKEND / "campaigns-api" / "lambda_function.py")
    tracking = load("tracking_people", BACKEND / "tracking" / "lambda_function.py")
    insights = load("insights_api_people", BACKEND / "insights-api" / "lambda_function.py")
    for m in (campaigns, tracking):
        m.dynamodb, m.users_table = env, env.Table("t-users")
    insights.dynamodb, insights.users_table = env, env.Table("t-users")
    emails = {"ana.lopez@x.example", "hana.patel@x.example", "nobody@x.example"}

    def answers():
        for m in (campaigns, tracking):
            m._v3_people = None
        return (campaigns.people_by_email(emails),
                [tracking.person_by_email(e) for e in sorted(emails)],
                sorted(insights.load_people().items()))

    mode(monkeypatch, False)
    today = answers()
    mode(monkeypatch, True)
    v3 = answers()
    assert today[0] and today[2]
    assert v3[0] == today[0] and v3[2] == today[2]
    # tracking reads a person's department and country
    pick = lambda rows: [{k: r.get(k) for k in ("Department", "Country")} for r in rows]  # noqa: E731
    assert pick(v3[1]) == pick(today[1])


def test_v3_people_get_ignores_the_case_and_spaces_of_the_email(env):
    people_v3 = vp.V3People(dynamodb=env, table_name="t-v3-master-user-database")
    assert people_v3.get("  ANA.Lopez@X.example ")["UserID"] == "U001"
    assert people_v3.get("") is None and people_v3.get(None) is None
    assert people_v3.by_user_id("U002")["UserEMailID"] == "ana.khan@x.example"
    assert people_v3.by_user_id("ana.khan@x.example")["UserID"] == "U002"
    assert people_v3.by_user_id("U999") is None
