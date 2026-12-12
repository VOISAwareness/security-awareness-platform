"""Announcements on the V3 tables, in today's shape (shared/v3_announcements.py,
reference-api/v3_announce.py, ANNOUNCEMENTS_MODEL=v3).

The parity test runs the same announcement requests against today's tables
and against the V3 tables and compares the answers field by field: same
fields, same logic (docs/v3-wiring-status.md). moto's in-memory DynamoDB and
S3; nothing leaves the process.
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
from shared import v3_announcements as va

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
BUCKET = "t-assets"
ANA, BEN, CAT = "ana@x.example", "ben@x.example", "cat@x.example"
TIMES = {"announcementStartTime": "2999-01-01T09:00", "announcementEndTime": "2999-01-08T17:00"}


# --- the mapping ------------------------------------------------------------------------

def test_the_renames_are_the_copy_script_s():
    assert va.ANNOUNCEMENT_COMMON == cc.ANNOUNCEMENT_COMMON
    assert va.TEMPLATE_RENAMES == cc.TEMPLATE_RENAMES
    assert va.ROLLOUT_RENAMES == cc.ROLLOUT_RENAMES


def test_a_roll_out_keeps_both_its_wall_clock_times_and_its_instants():
    row = {"announcementId": "ANR-004", "kind": "ROLLOUT", "status": "APPROVED", "announcementCampaignTitle": "Wave 1",
           "announcementStartTime": "2026-12-01T09:00", "startAt": "2026-12-01T09:00:00Z",
           "announcementEndTime": "2026-12-08T17:00", "endAt": "2026-12-08T17:00:00Z",
           "trainingPathAttached": "TP-1", "announcementTrainingPathId": "TP-1", "selectedListId": "UL-1",
           "announcementEmailBody": "<p>Hi</p>", "createdBy": ANA, "createdAt": "2026-11-01T00:00:00Z",
           "updatedAt": "2026-11-02T00:00:00Z"}
    table, key, item, body = va.to_v3(row)
    assert (table, key, body) == (va.ROLLOUTS, "rolloutId", "<p>Hi</p>")
    assert item["startLocalTime"] == "2026-12-01T09:00" and item["startAt"] == "2026-12-01T09:00:00Z"
    assert item["rolloutTitle"] == "Wave 1" and item["userListId"] == "UL-1" and item["trainingPathId"] == "TP-1"
    assert "announcementEmailBody" not in item and "kind" not in item and "updatedAt" not in item
    assert va.to_legacy(table, {**item, "emailBodyKey": "k", "version": 3}, body) == row  # and back, exactly


def test_a_template_is_published_in_v3_and_active_today():
    row = {"announcementId": "ANC-007", "kind": "TEMPLATE", "status": "ACTIVE", "announcementScenarioId": "ANC-007",
           "announcementScenarioName": "Password policy", "announcementTrainingPathId": "TP-2"}
    table, _, item, body = va.to_v3(row)
    assert table == va.TEMPLATES and item["status"] == "PUBLISHED" and item["templateName"] == "Password policy"
    assert item["suggestedTrainingPathId"] == "TP-2" and body is None
    assert va.to_legacy(table, item) == row


def test_a_person_s_row_both_ways():
    row = {"campaignId": "ANR-004", "recipientId": "R-1", "kind": "ANNOUNCEMENT", "recipientEmail": "Cat@X.example",
           "sendStatus": "SENT", "sentAt": "2026-12-01T09:01:00Z", "acknowledgedAt": "2026-12-01T10:00:00Z"}
    item = va.outcome_from_legacy(row)
    assert (item["rolloutId"], item["recipientEmail"]) == ("ANR-004", "cat@x.example")
    back = va.outcome_to_legacy({**item, "successfullySent": "YES", "opened": "NO", "version": 2})
    assert back == {**row, "recipientEmail": "cat@x.example"}
    copied = va.outcome_to_legacy({"rolloutId": "ANR-1", "recipientEmail": CAT, "legacyRecipientId": "R-9"})
    assert copied["recipientId"] == "R-9" and copied["campaignId"] == "ANR-1"
    new = va.outcome_to_legacy({"rolloutId": "ANR-1", "recipientEmail": CAT})
    assert new["recipientId"].startswith("r-") and CAT not in new["recipientId"]


def test_an_id_that_is_neither_kind_is_refused():
    with pytest.raises(ValueError):
        va.to_v3({"announcementId": "XYZ-1", "kind": "TEMPLATE"})
    with pytest.raises(ValueError):
        va.to_v3({"announcementId": "ANR-1", "kind": "TEMPLATE"})


# --- reference-api, today's tables and the V3 tables --------------------------------------

@pytest.fixture
def api(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    monkeypatch.setenv("UPLOAD_BUCKET", BUCKET)
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

        def make(name, *keys, gsis=()):
            attrs = {k for k in keys} | {k for _, h, r in gsis for k in (h, r) if k}
            db.create_table(
                TableName=name, BillingMode="PAY_PER_REQUEST",
                KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"), strict=False)],
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
                **({"GlobalSecondaryIndexes": [
                    {"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                     "KeySchema": [{"AttributeName": h, "KeyType": "HASH"},
                                   *([{"AttributeName": r, "KeyType": "RANGE"}] if r else [])]}
                    for n, h, r in gsis]} if gsis else {}),
            )
        make("t-announcements", "announcementId")
        make("t-settings", "settingId")
        make("t-recipients", "campaignId", "recipientId", gsis=[("recipientEmail-index", "recipientEmail", None)])
        make("t-v3-announcement-templates", "templateId")
        make("t-v3-announcement-rollout", "rolloutId")
        make("t-v3-announcement-outcome", "rolloutId", "recipientEmail",
             gsis=[("recipientEmail-sentAt-index", "recipientEmail", "sentAt")])
        make("t-v3-settings", "settingId")
        boto3.client("s3", region_name=REGION).create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
        spec = importlib.util.spec_from_file_location("reference_api_v3_anc", BACKEND / "reference-api" / "lambda_function.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module._v3_announce = None
        yield module


def call(mod, route, body=None, row_id=None, query=None):
    event = {"routeKey": route, "pathParameters": {"id": row_id} if row_id else None,
             "queryStringParameters": query, "body": json.dumps(body) if body is not None else None}
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"]) if resp.get("body") else None


def add_people(mod, rollout_id, people):
    """The roll-out's recipients, where this mode keeps them."""
    for p in people:
        row = {"campaignId": rollout_id, "kind": "ANNOUNCEMENT", **p}
        if mod.announcements_v3():
            mod.dynamodb.Table("t-v3-announcement-outcome").put_item(Item=va.outcome_from_legacy(row))
        else:
            mod.dynamodb.Table("t-recipients").put_item(Item=row)


PEOPLE = [
    {"recipientId": "R-1", "recipientEmail": BEN, "recipientName": "Ben", "sendStatus": "SENT",
     "sentAt": "2999-01-01T09:01:00Z", "deliveredAt": "2999-01-01T09:02:00Z", "acknowledgedAt": "2999-01-01T10:00:00Z"},
    {"recipientId": "R-2", "recipientEmail": CAT, "recipientName": "Cat", "sendStatus": "SENT",
     "sentAt": "2999-01-01T09:01:00Z", "bouncedAt": "2999-01-01T09:03:00Z", "bounceType": "Permanent"},
]


def script(mod):
    """The same requests in either mode -> every answer."""
    out = []
    s, b = call(mod, "POST /announcements", {"kind": "TEMPLATE", "actor": ANA, "announcementScenarioName": "Password policy",
                                             "announcementEmailSubject": "New rules", "announcementEmailBody": "<p>Hi {{name}}</p>"})
    out.append(("create template", s, b))
    template = b["data"]["announcementId"]
    s, b = call(mod, "POST /announcements", {"kind": "ROLLOUT", "actor": ANA, "submit": "request", **TIMES,
                                             "announcementCampaignTitle": "Wave 1", "announcementScenarioId": template,
                                             "announcementEmailBody": "<p>Please read</p>", "selectedListId": "UL-1",
                                             "selectedListName": "Everyone"})
    out.append(("create roll-out", s, b))
    rollout = b["data"]["announcementId"]
    out.append(("list", *call(mod, "GET /announcements")))
    out.append(("list roll-outs", *call(mod, "GET /announcements", query={"kind": "ROLLOUT"})))
    out.append(("edit", *call(mod, "PUT /announcements/{id}", {"actor": ANA, "announcementCampaignTitle": "Wave 1b"}, rollout)))
    out.append(("own approval refused", *call(mod, "POST /announcements/{id}/decision",
                                              {"actor": ANA, "role": "Admin", "decision": "approve"}, rollout)))
    out.append(("approve", *call(mod, "POST /announcements/{id}/decision",
                                 {"actor": BEN, "role": "Admin", "decision": "approve", "comments": "ok"}, rollout)))
    out.append(("approve again refused", *call(mod, "POST /announcements/{id}/decision",
                                               {"actor": BEN, "role": "Admin", "decision": "approve"}, rollout)))
    add_people(mod, rollout, PEOPLE)
    out.append(("outcome", *call(mod, "GET /announcements/{id}/outcome", row_id=rollout, query={"actor": ANA})))
    out.append(("cancel", *call(mod, "POST /announcements/{id}/cancel", {"actor": ANA, "reason": "wrong list"}, rollout)))
    out.append(("cancel again refused", *call(mod, "POST /announcements/{id}/cancel", {"actor": ANA, "reason": "again"}, rollout)))
    out.append(("delete template", *call(mod, "DELETE /announcements/{id}", row_id=template, query={"actor": ANA})))
    out.append(("list after", *call(mod, "GET /announcements")))
    return out


def normalised(answers):
    """IDs and times differ by design (V3 numbers with five digits; the clock);
    everything else must be equal."""
    text = json.dumps(answers, sort_keys=True)
    ids = {}
    for found in re.findall(r"AN[CR]-\d+", text):
        ids.setdefault(found, f"{found[:3]}#{len(ids) + 1}")
    for old, new in ids.items():
        text = re.sub(rf"\b{re.escape(old)}\b", new, text)
    text = re.sub(r'"(createdAt|updatedAt|approvedAt|rejectedAt|cancelledAt|refreshedAt)": "[^"]*"', r'"\1": "<t>"', text)
    return json.loads(text)


def test_v3_answers_exactly_as_today(api, monkeypatch):
    monkeypatch.delenv("ANNOUNCEMENTS_MODEL", raising=False)
    today = script(api)
    monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
    v3 = script(api)
    for (label, s1, b1), (_, s2, b2) in zip(normalised(today), normalised(v3), strict=True):
        if label in ("list", "list roll-outs", "list after"):
            b1 = {k: v for k, v in b1.items() if k != "nextIds"}  # numbered differently (P1), checked below
            b2 = {k: v for k, v in b2.items() if k != "nextIds"}
        assert (label, s2, b2) == (label, s1, b1)


def test_v3_keeps_bodies_in_s3_and_numbers_with_five_digits(api, monkeypatch):
    monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
    s, b = call(api, "POST /announcements", {"kind": "TEMPLATE", "actor": ANA, "announcementScenarioName": "P",
                                             "announcementEmailBody": "<p>Body</p>"})
    assert s == 201 and b["data"]["announcementId"] == "ANC-00001"
    item = api.dynamodb.Table("t-v3-announcement-templates").get_item(Key={"templateId": "ANC-00001"})["Item"]
    assert "announcementEmailBody" not in item and item["emailBodyKey"].startswith("announcement-template-media/ANC-00001/")
    assert item["templateName"] == "P" and item["status"] == "PUBLISHED"
    assert call(api, "GET /announcements")[1]["nextIds"] == {"TEMPLATE": "ANC-00002", "ROLLOUT": "ANR-00001"}
    assert api.dynamodb.Table("t-announcements").scan()["Items"] == []  # today's table untouched
    call(api, "DELETE /announcements/{id}", row_id="ANC-00001", query={"actor": ANA})
    listed = boto3.client("s3", region_name=REGION).list_objects_v2(Bucket=BUCKET, Prefix="announcement-template-media/")
    assert listed.get("KeyCount", 0) == 0  # its folder goes with it


def test_v3_a_person_s_received_roll_outs(api, monkeypatch):
    monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
    add_people(api, "ANR-00007", PEOPLE)
    rows = api.announcement_store().received(BEN)
    assert [(r["campaignId"], r["kind"], r["recipientId"]) for r in rows] == [("ANR-00007", "ANNOUNCEMENT", "R-1")]


def test_v3_a_template_the_copy_marked_deleted_is_not_listed_or_found(api, monkeypatch):
    monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
    api.dynamodb.Table("t-v3-announcement-templates").put_item(
        Item={"templateId": "ANC-003", "templateName": "Old", "status": "DELETED", "createdBy": ANA})
    assert call(api, "GET /announcements")[1]["count"] == 0
    assert call(api, "PUT /announcements/{id}", {"actor": ANA, "announcementScenarioName": "x"}, "ANC-003")[0] == 404
