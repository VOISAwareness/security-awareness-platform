"""User lists, their members and the sender addresses on the V3 tables
(LISTS_MODEL=v3, decision M29): reference-api and recipient-ingest.

The parity test runs the same requests (an upload taken in by recipient-ingest
included) against today's tables and the V3 ones, each filled the way it is
today (the V3 ones by the copy script's own conversion), and compares every
answer. moto's in-memory DynamoDB, S3 and SES; nothing leaves the process.
"""
import importlib.util
import json
import re
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc
from shared import v3_lists as vl

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
BUCKET = "assets"
AT = "2026-12-01T00:00:00.000Z"
CSV = "User Name,Email ID,Department,Location\nAna Lopez,Ana.Lopez@x.example,Finance,Pune\n" \
      "Ben Khan,ben.khan@x.example,Legal,Leeds\nno address,,,\nChen Morris,chen.morris@x.example,Finance,Pune\n"
COPIED_LISTS = [
    {"userListId": "ul-old1", "id": "ul-old1", "name": "Everyone", "type": "Bulk Upload", "listType": "SAVED",
     "status": "READY", "totalUsers": 2, "createdDate": "2026-10-01T09:00:00+00:00", "updatedAt": "2026-10-01T09:05:00+00:00",
     "departmentBreakdown": [{"dept": "Finance", "count": 2}], "Owner Notes": "keep", "ingestRun": "R0"},
    {"userListId": "ul-gone", "name": "Old", "deletedAt": "2026-10-02T00:00:00Z"},
]
COPIED_MEMBERS = [
    {"userListId": "ul-old1", "email": "dara.patel@x.example", "srNo": 1, "userName": "Dara Patel",
     "department": "Finance", "location": "Pune", "ingestRun": "R0"},
    {"userListId": "ul-old1", "email": "eli.tan@x.example", "srNo": 2, "userName": "Eli Tan",
     "department": "Finance", "location": "Pune", "ingestRun": "R0"},
]
COPIED_SENDERS = [{"id": "em-1a2b", "email": "No-Reply@X.example", "status": "Active", "usageCount": 3,
                   "createdDate": "01 Oct 2026", "displayName": "Security Team"}]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- the mapping ------------------------------------------------------------------------

@pytest.mark.parametrize("table,row", [("user-lists", r) for r in COPIED_LISTS] + [("sender-identities", r) for r in COPIED_SENDERS])
def test_the_copy_and_the_lambdas_map_a_row_the_same_way(table, row):
    assert cc.list_v3(table, row) == vl.to_v3(table, row)
    assert cc.LIST_KINDS == vl.KINDS and cc.NEVER_STORED == vl.NEVER_STORED
    assert all(cc.camel(n) == vl.camel(n) for n in row)
    assert vl.to_legacy(table, vl.to_v3(table, row)) == {k: v for k, v in row.items() if k not in vl.NEVER_STORED}


def test_the_copy_keeps_today_s_columns_and_the_sender_s_email_as_typed():
    item = cc.list_outs(COPIED_LISTS[0], AT)[0].item
    assert item["updatedAt"] == "2026-10-01T09:05:00+00:00" and item["recordStatus"] == "ACTIVE"
    assert item["ownerNotes"] == "keep" and item["legacyColumns"]["ownerNotes"] == "Owner Notes"
    assert vl.to_legacy("user-lists", item) == COPIED_LISTS[0]
    assert cc.list_outs(COPIED_LISTS[1], AT)[0].item["recordStatus"] == "DELETED"
    sender = cc.sender_outs(COPIED_SENDERS[0], AT)[0].item
    assert sender["email"] == "No-Reply@X.example" and sender["senderIdentityId"] == "em-1a2b"
    assert vl.to_legacy("sender-identities", sender) == COPIED_SENDERS[0]
    member = cc.member_outs(COPIED_MEMBERS[0], AT)[0].item
    assert vl.member_to_legacy(member) == COPIED_MEMBERS[0]


# --- the Lambdas, both ways -------------------------------------------------------------

@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("UPLOAD_BUCKET", BUCKET), ("INGEST_FUNCTION", "t-recipient-ingest")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

        def make(name, *keys, gsis=()):
            attrs = set(keys) | {g[1] for g in gsis}
            db.create_table(
                TableName=name, BillingMode="PAY_PER_REQUEST",
                KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"), strict=False)],
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
                **({"GlobalSecondaryIndexes": [{"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                                                "KeySchema": [{"AttributeName": h, "KeyType": "HASH"}]}
                                               for n, h in gsis]} if gsis else {}))
        make("t-user-lists", "userListId")
        make("t-user-list-members", "userListId", "email")
        make("t-sender-identities", "id", gsis=[("email-index", "email")])
        make("t-v3-userlists-data", "userListId")
        make("t-v3-userlists-recipient-wise", "userListId", "email", gsis=[("email-index", "email")])
        make("t-v3-sender-identities", "senderIdentityId", gsis=[("email-index", "email")])
        boto3.client("s3", region_name=REGION).create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
        ref = load("reference_api_lists", BACKEND / "reference-api" / "lambda_function.py")
        ingest = load("recipient_ingest_lists", BACKEND / "recipient-ingest" / "lambda_function.py")
        started = []
        ref.lambda_client = SimpleNamespace(invoke=lambda **kw: started.append(json.loads(kw["Payload"])["ingest"]))
        ingest.lambda_client = SimpleNamespace(invoke=lambda **kw: None)
        ref.dynamodb = ingest.dynamodb = db
        yield SimpleNamespace(db=db, ref=ref, ingest=ingest, started=started)


def seed(env, v3):
    """Today's rows, where this mode keeps them (V3's as the copy makes them)."""
    if v3:
        for row in COPIED_LISTS:
            env.db.Table("t-v3-userlists-data").put_item(Item=cc.list_outs(row, AT)[0].item)
        for row in COPIED_MEMBERS:
            env.db.Table("t-v3-userlists-recipient-wise").put_item(Item=cc.member_outs(row, AT)[0].item)
        for row in COPIED_SENDERS:
            env.db.Table("t-v3-sender-identities").put_item(Item=cc.sender_outs(row, AT)[0].item)
    else:
        for name, rows in (("t-user-lists", COPIED_LISTS), ("t-user-list-members", COPIED_MEMBERS),
                           ("t-sender-identities", COPIED_SENDERS)):
            for row in rows:
                env.db.Table(name).put_item(Item=row)


def call(mod, route, body=None, row_id=None, **qs):
    res = mod.lambda_handler({"routeKey": route, "queryStringParameters": qs or None,
                              "pathParameters": {"id": row_id} if row_id else None,
                              "body": json.dumps(body) if body is not None else None},
                             SimpleNamespace(aws_request_id="t"))
    return res["statusCode"], json.loads(res["body"]) if res.get("body") else None


def sorted_data(answer, key):
    status, body = answer
    return status, sorted(body["data"], key=lambda r: str(r.get(key)))


def script(env):
    ref, out = env.ref, []
    out.append(("lists", sorted_data(call(ref, "GET /user-lists"), "userListId")))
    out.append(("one list", call(ref, "GET /user-lists/{id}", row_id="ul-old1")))
    out.append(("no list", call(ref, "GET /user-lists/{id}", row_id="ul-404")))
    out.append(("members", call(ref, "GET /user-lists/{id}/members", row_id="ul-old1", size="1")))
    out.append(("members after", call(ref, "GET /user-lists/{id}/members", row_id="ul-old1", size="1",
                                      after="dara.patel@x.example")))
    # a new list, uploaded and taken in
    status, made = call(ref, "POST /user-lists/bulk-upload", {"name": "Finance", "description": "d",
                                                              "listId": "ul-new1", "fileName": "f.csv"})
    out.append(("upload made", status, {k: v for k, v in made["data"].items() if k != "uploadUrl"}))
    boto3.client("s3", region_name=REGION).put_object(Bucket=BUCKET, Key=made["data"]["s3Key"], Body=CSV.encode())
    out.append(("ingest started", call(ref, "POST /user-lists/{id}/ingest", row_id="ul-new1")))
    out.append(("ingest of nothing", call(ref, "POST /user-lists/{id}/ingest", row_id="ul-404")))
    job = env.started.pop()
    out.append(("ingest stale run", env.ingest.run_job({**job, "run": "older"}, SimpleNamespace())))
    out.append(("ingest", env.ingest.run_job(job, SimpleNamespace())))
    out.append(("list after ingest", call(ref, "GET /user-lists/{id}", row_id="ul-new1")))
    out.append(("new members", call(ref, "GET /user-lists/{id}/members", row_id="ul-new1")))
    out.append(("member search", call(ref, "GET /user-lists/{id}/members", row_id="ul-new1", q="ben")))
    # uploaded again with one person fewer: the left-over member goes
    boto3.client("s3", region_name=REGION).put_object(Bucket=BUCKET, Key=made["data"]["s3Key"],
                                                      Body="\n".join(CSV.split("\n")[:3]).encode())
    call(ref, "POST /user-lists/{id}/ingest", row_id="ul-new1")
    env.ingest.run_job(env.started.pop(), SimpleNamespace())
    out.append(("after re-upload", call(ref, "GET /user-lists/{id}", row_id="ul-new1")))
    out.append(("members after re-upload", call(ref, "GET /user-lists/{id}/members", row_id="ul-new1")))
    out.append(("edit", call(ref, "PUT /user-lists/{id}", {"name": "Finance team", "Colour": "blue"}, "ul-new1")))
    out.append(("edit missing", call(ref, "PUT /user-lists/{id}", {"name": "x"}, "ul-404")))
    out.append(("delete", call(ref, "DELETE /user-lists/{id}", row_id="ul-new1")))
    out.append(("members after delete", call(ref, "GET /user-lists/{id}/members", row_id="ul-new1")))
    out.append(("lists after", sorted_data(call(ref, "GET /user-lists"), "userListId")))
    # sender addresses
    out.append(("senders", call(ref, "GET /sender-identities")))
    out.append(("one sender", call(ref, "GET /sender-identities/{id}", row_id="em-1a2b")))
    status, made = call(ref, "POST /sender-identities", {"email": "alerts@x.example", "displayName": "Alerts"})
    out.append(("sender made", status, made))
    new_id = made["data"]["id"]
    out.append(("duplicate", call(ref, "POST /sender-identities", {"email": "no-reply@x.EXAMPLE"})))
    out.append(("sender edit", call(ref, "PUT /sender-identities/{id}", {"displayName": "Alerts team"}, new_id)))
    out.append(("verify", call(ref, "POST /sender-identities/{id}/verify", row_id="em-1a2b")))
    out.append(("senders after", sorted_data(call(ref, "GET /sender-identities"), "email")))
    out.append(("sender delete", call(ref, "DELETE /sender-identities/{id}", row_id=new_id)))
    out.append(("senders at the end", call(ref, "GET /sender-identities")))
    return out


def normalised(answers):
    """Times, upload runs and new IDs differ by design; everything else must be equal."""
    text = json.dumps(answers, sort_keys=True, default=str)
    for pattern in (r"em-[0-9a-f]{8}", r"\d{8}T\d{6}\d+Z"):
        found = {}
        for m in re.findall(pattern, text):
            found.setdefault(m, f"<{len(found)}>")
        for old, new in found.items():
            text = text.replace(old, new)
    text = re.sub(r'"(createdDate|updatedAt)": "[^"]*"', r'"\1": "<t>"', text)
    return json.loads(text)


def run(env, monkeypatch, v3):
    if v3:
        monkeypatch.setenv("LISTS_MODEL", "v3")
    else:
        monkeypatch.delenv("LISTS_MODEL", raising=False)
    ses = boto3.client("ses", region_name=REGION)  # each run starts with SES knowing nothing
    for identity in ses.list_identities()["Identities"]:
        ses.delete_identity(Identity=identity)
    seed(env, v3)
    return script(env)


def test_v3_answers_exactly_as_today(env, monkeypatch):
    today = run(env, monkeypatch, False)
    v3 = run(env, monkeypatch, True)
    labels = dict((a[0], a[1:]) for a in today)
    assert labels["ingest"][0] == {"done": True} and labels["new members"][0][1]["count"] == 3
    assert labels["duplicate"][0][0] == 409 and labels["edit missing"][0][0] == 404
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a


def test_v3_rows_keep_their_names_and_today_s_tables_are_untouched(env, monkeypatch):
    run(env, monkeypatch, True)
    lists = {i["userListId"]: i for i in env.db.Table("t-v3-userlists-data").scan()["Items"]}
    assert lists["ul-old1"]["ownerNotes"] == "keep" and lists["ul-old1"]["recordStatus"] == "ACTIVE"
    assert lists["ul-gone"]["recordStatus"] == "DELETED" and "ul-new1" not in lists
    sender = env.db.Table("t-v3-sender-identities").get_item(Key={"senderIdentityId": "em-1a2b"})["Item"]
    assert sender["email"] == "No-Reply@X.example"
    for name in ("t-user-lists", "t-user-list-members", "t-sender-identities"):
        assert env.db.Table(name).scan()["Count"] == 0, name


def test_an_upload_keeps_the_list_s_column_names_in_v3(env, monkeypatch):
    monkeypatch.setenv("LISTS_MODEL", "v3")
    call(env.ref, "POST /user-lists/bulk-upload", {"name": "L", "listId": "ul-x"})
    call(env.ref, "POST /user-lists/{id}/ingest", row_id="ul-x")
    item = env.db.Table("t-v3-userlists-data").get_item(Key={"userListId": "ul-x"})["Item"]
    assert item["status"] == "UPLOADING" or item["status"] == "PROCESSING"
    assert item["legacyColumns"]["ingestRun"] == "ingestRun" and "error" not in item["legacyColumns"]
    assert item["recordStatus"] == "ACTIVE" and item["version"] == 2 and item["modifiedAt"]


def test_v3_an_older_upload_cannot_touch_the_list_and_a_failure_is_cleared(env, monkeypatch):
    monkeypatch.setenv("LISTS_MODEL", "v3")
    lists = env.db.Table("t-v3-userlists-data")
    call(env.ref, "POST /user-lists/bulk-upload", {"name": "L", "listId": "ul-y"})
    created = lists.get_item(Key={"userListId": "ul-y"})["Item"]["createdAt"]
    call(env.ref, "POST /user-lists/{id}/ingest", row_id="ul-y")
    run = env.started.pop()["run"]
    assert env.ingest.set_list("ul-y", "older", status="READY") is False
    assert env.ingest.set_list("ul-y", run, status="FAILED", error="bad file") is True
    item = lists.get_item(Key={"userListId": "ul-y"})["Item"]
    assert item["status"] == "FAILED" and item["legacyColumns"]["error"] == "error"
    call(env.ref, "POST /user-lists/{id}/ingest", row_id="ul-y")  # tried again: the reason goes
    item = lists.get_item(Key={"userListId": "ul-y"})["Item"]
    assert "error" not in item and "error" not in item["legacyColumns"] and item["status"] == "PROCESSING"
    call(env.ref, "PUT /user-lists/{id}", {"name": "M"}, "ul-y")
    assert lists.get_item(Key={"userListId": "ul-y"})["Item"]["createdAt"] == created
