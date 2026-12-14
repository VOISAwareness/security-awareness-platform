"""The editors' autosave (/scenario-drafts, /landing-page-drafts) on V3's
scenario-drafts table with CONTENT_MODEL=v3 (decision M39).

Today's table is filled through the routes, the copy script itself copies it
into V3, then the same requests run in both modes and every answer is
compared. Before the V3 run today's rows are deleted, so V3 can't lean on
them. moto's in-memory DynamoDB; nothing leaves the process.
"""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
ALICE, BOB = "alice@example.test", "bob@example.test"
KEYS = [{"AttributeName": "owner", "KeyType": "HASH"}, {"AttributeName": "draftId", "KeyType": "RANGE"}]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def body(owner, base_rev, save_id, name, form=None):
    return {"owner": owner, "baseRev": base_rev, "saveId": save_id, "summary": {"name": name, "step": 1},
            "draft": {"version": 1, "savedAt": "2026-12-10T10:00:00.000Z", "activeTab": 0,
                      "formData": form or {"scenarioName": name, "emailBody": "<p>Pay now</p>" * 50}}}


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    for name in ("AWS_PROFILE", "CONTENT_MODEL", "SCENARIO_DRAFTS_TABLE", "V3_SCENARIO_DRAFTS_TABLE"):
        monkeypatch.delenv(name, raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("UPLOAD_BUCKET", "assets")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        for name in ("t-scenario-drafts", "t-v3-scenario-drafts"):
            db.create_table(TableName=name, KeySchema=KEYS,
                            AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in ("owner", "draftId")],
                            ProvisionedThroughput={"ReadCapacityUnits": 5, "WriteCapacityUnits": 5})
        db.create_table(TableName="t-v3-settings", BillingMode="PAY_PER_REQUEST",
                        KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
                        AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}])
        ref = load("reference_api_v3_drafts", BACKEND / "reference-api" / "lambda_function.py")
        ref._drafts_dynamodb = None  # built inside the mock
        api = SimpleNamespace(db=db, ref=ref, monkeypatch=monkeypatch)
        # what people have today: a scenario and a landing page draft each
        for owner, sid, lid in ((ALICE, "SD-a1", "LD-a1"), (BOB, "SD-b1", "LD-b1")):
            assert call(api, "PUT /scenario-drafts/{id}", sid, body=body(owner, 0, "s0", f"Invoice {owner[:3]}"))[0] == 200
            assert call(api, "PUT /landing-page-drafts/{id}", lid,
                        body=body(owner, 0, "l0", "Oops page", {"html": "<div>Oops</div>"}))[0] == 200
        api.copy = lambda: cc.Copier(boto3.client("dynamodb", region_name=REGION), db, s3, source_prefix="t",  # noqa: E731
                                     target_prefix="t-v3", bucket="assets",
                                     clock=lambda: "2026-12-11T09:00:00.000Z").run()
        report = api.copy()
        assert not any(t["failed"] for t in report["tables"])
        yield api


def call(api, route, draft_id=None, owner=None, body=None):
    event = {"routeKey": route}
    if draft_id:
        event["pathParameters"] = {"id": draft_id}
    if owner:
        event["queryStringParameters"] = {"owner": owner}
    if body is not None:
        event["body"] = json.dumps(body)
    res = api.ref.lambda_handler(event, SimpleNamespace(aws_request_id="t"))
    return res["statusCode"], json.loads(res["body"])


def without_times(value):
    """The answer without the server's clock (updatedAt is when the save ran)."""
    if isinstance(value, dict):
        return {k: without_times(v) for k, v in value.items() if k != "updatedAt"}
    if isinstance(value, list | tuple):
        return type(value)(without_times(v) for v in value)
    return value


def script(api):
    out = []
    for label, args in (
        ("alice's scenarios", ("GET /scenario-drafts", None, ALICE)),
        ("alice's landing pages", ("GET /landing-page-drafts", None, "Alice@Example.test")),
        ("open alice's scenario", ("GET /scenario-drafts/{id}", "SD-a1", ALICE)),
        ("bob can't open it", ("GET /scenario-drafts/{id}", "SD-a1", BOB)),
        ("save on top", ("PUT /scenario-drafts/{id}", "SD-a1", None, body(ALICE, 1, "s1", "Invoice v2"))),
        ("a stale save", ("PUT /scenario-drafts/{id}", "SD-a1", None, body(ALICE, 1, "s2", "Invoice old tab"))),
        ("a new draft", ("PUT /scenario-drafts/{id}", "SD-a2", None, body(ALICE, 0, "s3", "Payroll"))),
        ("the same id again", ("PUT /scenario-drafts/{id}", "SD-a2", None, body(ALICE, 0, "s4", "Payroll again"))),
        ("reopen", ("GET /scenario-drafts/{id}", "SD-a1", ALICE)),
        ("delete the landing page", ("DELETE /landing-page-drafts/{id}", "LD-a1", ALICE)),
        ("delete it again", ("DELETE /landing-page-drafts/{id}", "LD-a1", ALICE)),
        ("alice's scenarios after", ("GET /scenario-drafts", None, ALICE)),
        ("alice's landing pages after", ("GET /landing-page-drafts", None, ALICE)),
        ("bob's untouched", ("GET /scenario-drafts", None, BOB)),
    ):
        route, draft_id, owner, *rest = args
        out.append((label, without_times(call(api, route, draft_id, owner, rest[0] if rest else None))))
    return out


def test_the_same_answers_from_v3(env):
    today = script(env)
    for row in env.db.Table("t-scenario-drafts").scan()["Items"]:
        env.db.Table("t-scenario-drafts").delete_item(Key={"owner": row["owner"], "draftId": row["draftId"]})
    env.monkeypatch.setenv("CONTENT_MODEL", "v3")
    v3 = script(env)
    answers = dict(today)
    assert answers["a stale save"][0] == 409 and answers["the same id again"][0] == 409
    assert answers["bob can't open it"][0] == 404
    assert answers["reopen"][1]["data"]["formData"]["scenarioName"] == "Invoice v2"
    assert [d["draftId"] for d in answers["alice's scenarios after"][1]["data"]] == ["SD-a2", "SD-a1"]
    assert answers["alice's landing pages after"][1]["data"] == []
    assert v3 == today
    assert env.db.Table("t-scenario-drafts").scan()["Count"] == 0  # nothing written to today's in V3 mode


def test_a_copy_rerun_after_the_flip_keeps_what_was_saved_in_v3(env):
    env.monkeypatch.setenv("CONTENT_MODEL", "v3")
    assert call(env, "PUT /scenario-drafts/{id}", "SD-a1", body=body(ALICE, 1, "s1", "Saved in V3"))[0] == 200
    saved = env.db.Table("t-v3-scenario-drafts").get_item(Key={"owner": ALICE, "draftId": "SD-a1"})["Item"]
    assert "copiedAt" not in saved and saved["rev"] == 2
    env.copy()  # today's SD-a1 (rev 1) is still there
    assert env.db.Table("t-v3-scenario-drafts").get_item(Key={"owner": ALICE, "draftId": "SD-a1"})["Item"] == saved
    status, out = call(env, "GET /scenario-drafts/{id}", "SD-a1", ALICE)
    assert status == 200 and out["data"]["formData"]["scenarioName"] == "Saved in V3"
    # a draft nobody touched since the copy is copied again (still the copy's own)
    untouched = env.db.Table("t-v3-scenario-drafts").get_item(Key={"owner": BOB, "draftId": "SD-b1"})["Item"]
    assert untouched["copiedAt"] == "2026-12-11T09:00:00.000Z"
