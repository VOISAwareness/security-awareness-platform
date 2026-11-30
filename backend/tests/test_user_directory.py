"""reference-api: the paged people directory (GET /users?limit=), search, the
login picker by role, POST /users/lookup, and the directory backfill.

DynamoDB is moto's in-memory fake (mock_aws); nothing leaves the process.
"""
import base64
import importlib.util
import json
import os
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
DEPARTMENTS = ["Finance", "Legal", "Sales", "IT"]
FIRST = ["Ana", "Ben", "Chen", "Dara", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jo", "Kai", "Lea"]
LAST = ["Lopez", "Khan", "Morris", "Nakamura", "Okafor", "Patel", "Quinn", "Rossi", "Silva", "Tan"]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def mod():
    os.environ.setdefault("TABLE_PREFIX", "t")
    os.environ.setdefault("AWS_DEFAULT_REGION", REGION)
    return load("reference_api_directory", BACKEND / "reference-api" / "lambda_function.py")


@pytest.fixture(scope="module")
def backfill():
    return load("backfill_user_directory", BACKEND / "seed-data" / "backfill_user_directory.py")


def people():
    """120 people: every first x last name, departments and roles spread."""
    rows, i = [], 0
    for first in FIRST:
        for last in LAST:
            i += 1
            role = "Campaign Creator" if i % 10 == 0 else ("Admin" if i % 37 == 0 else "Regular User")
            rows.append({
                "UserID": f"U{i:03d}", "UserName": f"{first} {last}",
                "UserEMailID": f"{first}.{last}@x.example".lower(),
                "Department": DEPARTMENTS[i % 4], "Country": "IN", "role": role,
                "active": i % 25 != 0,  # a few people have left
                "HookRate%": 10, "ReportRate%": 50,
                "managerEmail": "boss@x.example",  # never leaves the server
            })
    return rows


@pytest.fixture
def db(mod, backfill, monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        res = boto3.resource("dynamodb", region_name=REGION)
        users = res.create_table(
            TableName=f"{mod.TABLE_PREFIX}-users", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "UserID", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ("UserID", "UserEMailID", "directory", "nameKey")],
            GlobalSecondaryIndexes=[
                {"IndexName": "email-index", "KeySchema": [{"AttributeName": "UserEMailID", "KeyType": "HASH"}],
                 "Projection": {"ProjectionType": "ALL"}},
                {"IndexName": "directory-index",
                 "KeySchema": [{"AttributeName": "directory", "KeyType": "HASH"}, {"AttributeName": "nameKey", "KeyType": "RANGE"}],
                 "Projection": {"ProjectionType": "INCLUDE", "NonKeyAttributes": [
                     "UserName", "UserEMailID", "Department", "Country", "role", "active", "HookRate%", "ReportRate%", "searchText"]}},
            ],
        )
        for row in people():
            users.put_item(Item={**row, **backfill.directory_attrs(row)})
        monkeypatch.setattr(mod, "dynamodb", res)
        mod._users_cache.update(at=0.0, rows=None)
        yield users


def get(mod, **qs):
    return mod.lambda_handler({"routeKey": "GET /users", "queryStringParameters": qs or None}, None)


def body(res):
    return json.loads(res["body"])


def walk(mod, **qs):
    """Every page of a directory read, following `next`; (rows, pages)."""
    rows, pages, token = [], 0, None
    while True:
        res = get(mod, **qs, **({"next": token} if token else {}))
        assert res["statusCode"] == 200, res["body"]
        b = body(res)
        rows += b["data"]
        pages += 1
        token = b["next"]
        if not token:
            return rows, pages
        assert pages < 50  # never loops


def test_pages_cover_everyone_once_a_to_z(mod, db):
    first = body(get(mod, limit="50"))
    assert len(first["data"]) == 50 and first["next"]
    rows, pages = walk(mod, limit="50")
    assert pages == 3 and len(rows) == 120
    assert len({r["UserID"] for r in rows}) == 120  # no one twice
    names = [r["UserName"].lower() for r in rows]
    assert names == sorted(names)
    # only the directory's fields: nothing index-only, nothing private
    assert set(rows[0]) <= set(mod.USER_FIELDS)
    assert not any("managerEmail" in r or "nameKey" in r or "searchText" in r for r in rows)


def test_search_matches_name_email_or_department_ignoring_case(mod, db):
    rows, _ = walk(mod, limit="50", q="  NAKAMURA ")
    assert len(rows) == 12 and all("Nakamura" in r["UserName"] for r in rows)
    rows, _ = walk(mod, limit="200", q="legal")
    assert rows and all(r["Department"] == "Legal" for r in rows)
    rows, _ = walk(mod, limit="200", q="hana.tan@")
    assert [r["UserName"] for r in rows] == ["Hana Tan"]
    assert walk(mod, limit="10", q="nobody-matches-this")[0] == []


def test_login_picker_by_role_reads_active_people_only(mod, db):
    creators, _ = walk(mod, limit="50", role="Campaign Creator")
    assert creators and all(r["role"] == "Campaign Creator" for r in creators)
    assert set(creators[0]) <= set(mod.LOGIN_FIELDS)  # no rates in the picker
    everyone, _ = walk(mod, limit="200", role="Regular User")
    assert len(everyone) == 120 - 4  # the four who left are not offered
    assert not any(r["UserID"] in {"U025", "U050", "U075", "U100"} for r in everyone)


def test_a_sparse_search_stops_at_its_read_budget_and_carries_on(mod, db, monkeypatch):
    """Small pages + a budget of two: the request returns what it found so far
    and a token; following it finds the rest, with nothing lost or repeated."""
    real_table = mod.table

    class SmallPages:
        def __init__(self, t):
            self.t = t

        def query(self, **kw):
            return self.t.query(**kw, Limit=10)

    monkeypatch.setattr(mod, "table", lambda name: SmallPages(real_table(name)))
    monkeypatch.setattr(mod, "DIRECTORY_READ_PAGES", 2)
    first = body(get(mod, limit="50", q="tan"))
    assert first["next"] and len(first["data"]) < 12  # budget spent before 12 were found
    rows, pages = walk(mod, limit="50", q="tan")
    assert pages > 1 and len(rows) == 12 and len({r["UserID"] for r in rows}) == 12


def test_bad_paging_input_is_a_400(mod, db):
    for qs in ({"limit": "0"}, {"limit": "500"}, {"limit": "ten"}, {"next": "not-a-token"},
               {"next": base64.urlsafe_b64encode(b'{"n": 5}').decode()}):
        res = get(mod, **qs)
        assert res["statusCode"] == 400, qs
        assert "error" in body(res)


def test_lookup_finds_people_by_email_ignoring_case(mod, db):
    res = mod.lambda_handler({"routeKey": "POST /users/lookup", "body": json.dumps(
        {"emails": ["ANA.LOPEZ@x.example", "ana.lopez@x.example", "ghost@x.example", "  ben.khan@X.example ", 7]})}, None)
    assert res["statusCode"] == 200
    found = body(res)["data"]
    assert sorted(p["UserName"] for p in found) == ["Ana Lopez", "Ben Khan"]
    assert not any("managerEmail" in p for p in found)
    too_many = {"emails": [f"p{i}@x.example" for i in range(mod.LOOKUP_MAX + 1)]}
    assert mod.lambda_handler({"routeKey": "POST /users/lookup", "body": json.dumps(too_many)}, None)["statusCode"] == 400
    assert mod.lambda_handler({"routeKey": "POST /users/lookup", "body": json.dumps({"emails": "a@x"})}, None)["statusCode"] == 400


def test_the_whole_list_still_answers_but_never_past_its_cap(mod, db, monkeypatch):
    b = body(get(mod))
    assert b["count"] == 120 and b["truncated"] is False
    monkeypatch.setattr(mod, "USERS_UNPAGED_MAX", 10)
    mod._users_cache.update(at=0.0, rows=None)
    b = body(get(mod))
    assert len(b["data"]) == 10 and b["count"] == 10 and b["truncated"] is True


def test_backfill_writes_only_missing_or_stale_rows(backfill):
    fresh = {"UserID": "U1", "UserName": " Ana  Lopez ", "UserEMailID": "Ana.Lopez@X.example", "Department": "Finance"}
    attrs = backfill.directory_attrs(fresh)
    assert attrs == {"directory": "ALL", "nameKey": "ana lopez#U1", "searchText": "ana lopez ana.lopez@x.example finance"}
    assert backfill.changes([{**fresh, **attrs}]) == []  # already right: not written again
    assert backfill.changes([fresh]) == [("U1", attrs)]
    renamed = {**fresh, **attrs, "UserName": "Ana Silva"}
    assert backfill.changes([renamed])[0][1]["nameKey"] == "ana silva#U1"
    no_name = backfill.directory_attrs({"UserID": "U2", "UserEMailID": "x@y.example"})
    assert no_name["nameKey"] == "x@y.example#U2"  # sorts by email when there is no name
    assert backfill.changes([{"UserName": "No id"}]) == []


def test_seeded_people_carry_the_same_directory_attributes(backfill):
    import datetime as dt
    seed = load("seed_company_directory", BACKEND / "seed-data" / "seed_company.py")
    users = seed.build(dt.date(2026, 11, 10), people_count=40)["users"]
    for u in users:
        assert {k: u[k] for k in ("directory", "nameKey", "searchText")} == backfill.directory_attrs(u)
