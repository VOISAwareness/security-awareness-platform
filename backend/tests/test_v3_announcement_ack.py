"""tracking (the "I've read this" link), announcement-feedback (SES events) and
points-engine (points for acknowledging) on the V3 tables
(ANNOUNCEMENTS_MODEL=v3, shared/v3_rollouts.py): the same people and
roll-outs, kept in today's tables or in the V3 tables, give the same pages,
rows, events and points (decision M24). moto's in-memory DynamoDB; nothing
leaves the process.
"""
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer
from moto import mock_aws

from shared import v3_announcements as va

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
CTX = SimpleNamespace(aws_request_id="test")
ROLLOUT = {"announcementId": "ANR-001", "kind": "ROLLOUT", "status": "SENT", "announcementCampaignTitle": "VPN change",
           "announcementAcknowledged": 25, "createdBy": "ana@x.example"}
PEOPLE = [
    {"recipientId": "R1", "trackingToken": "ann-token", "recipientEmail": "ana@x.example", "sendStatus": "SENT",
     "expiresAt": 2_000_000_000, "sesMessageId": "msg-1", "sentAt": "2026-11-05T09:00:00Z"},
    {"recipientId": "R3", "trackingToken": "act-token", "recipientEmail": "cy@x.example", "sendStatus": "SENT",
     "acknowledged": "Not Yet", "ackClosesAt": "2999-01-01T00:00:00Z", "ackPaths": ["TP-7"],
     "sesMessageId": "msg-3", "sentAt": "2026-11-05T09:00:00Z"},
    {"recipientId": "R4", "trackingToken": "late-token", "recipientEmail": "di@x.example", "sendStatus": "SENT",
     "acknowledged": "Not Yet", "ackClosesAt": "2020-01-01T00:00:00Z", "sesMessageId": "msg-4",
     "sentAt": "2026-11-05T09:00:00Z"},
]


def make(db, name, keys, gsis=()):
    attrs = set(keys) | {a for _, h in gsis for a in (h,)}
    db.create_table(
        TableName=name, BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"), strict=False)],
        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
        **({"GlobalSecondaryIndexes": [{"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                                        "KeySchema": [{"AttributeName": h, "KeyType": "HASH"}]} for n, h in gsis]}
           if gsis else {}))


@pytest.fixture
def aws(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("TABLE_PREFIX", "t")
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        make(db, "t-recipients", ["campaignId", "recipientId"], [("trackingToken-index", "trackingToken")])
        make(db, "t-events", ["campaignId", "eventId"])
        make(db, "t-announcements", ["announcementId"])
        make(db, "t-training-assignments", ["owner", "assignmentId"])
        make(db, "t-users", ["UserID"], [("email-index", "UserEMailID")])
        make(db, "t-points-ledger", ["owner", "entryId"])
        make(db, "t-campaigns", ["campaignId"])
        make(db, "t-gamification-rules", ["EventOperation"])
        make(db, "t-v3-announcement-rollout", ["rolloutId"])
        make(db, "t-v3-announcement-outcome", ["rolloutId", "recipientEmail"],
             [("trackingToken-index", "trackingToken"), ("sesMessageId-index", "sesMessageId")])
        # a phishing campaign's person: on today's tables either way
        db.Table("t-recipients").put_item(Item={"campaignId": "CMP-001", "recipientId": "R2", "trackingToken": "phish-token",
                                                "recipientEmail": "ben@x.example", "sendStatus": "SENT"})
        yield db


def clear(db, table):
    tbl = db.Table(table)
    names = [k["AttributeName"] for k in tbl.key_schema]
    for item in tbl.scan()["Items"]:
        if item.get("kind") == "ANNOUNCEMENT" or table != "t-recipients":
            tbl.delete_item(Key={k: item[k] for k in names})


def setup(db, monkeypatch, v3):
    """The roll-out and its people, where this mode keeps them, and nowhere
    else: a run can't pass by finding the other mode's rows."""
    for table in ("t-announcements", "t-v3-announcement-rollout", "t-v3-announcement-outcome", "t-recipients"):
        clear(db, table)
    if v3:
        monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
        _, _, item, _ = va.to_v3(ROLLOUT)
        db.Table("t-v3-announcement-rollout").put_item(Item=item)
        for p in PEOPLE:
            db.Table("t-v3-announcement-outcome").put_item(
                Item=va.outcome_from_legacy({"campaignId": "ANR-001", "kind": "ANNOUNCEMENT", **p}))
    else:
        monkeypatch.delenv("ANNOUNCEMENTS_MODEL", raising=False)
        db.Table("t-announcements").put_item(Item=ROLLOUT)
        for p in PEOPLE:
            db.Table("t-recipients").put_item(Item={"campaignId": "ANR-001", "kind": "ANNOUNCEMENT", **p})


def person(db, v3, email):
    if v3:
        item = db.Table("t-v3-announcement-outcome").get_item(Key={"rolloutId": "ANR-001", "recipientEmail": email})["Item"]
        return va.outcome_to_legacy(item)
    rid = next(p["recipientId"] for p in PEOPLE if p["recipientEmail"] == email)
    return db.Table("t-recipients").get_item(Key={"campaignId": "ANR-001", "recipientId": rid})["Item"]


def rollout(db, v3):
    if v3:
        return va.to_legacy(va.ROLLOUTS, db.Table("t-v3-announcement-rollout").get_item(Key={"rolloutId": "ANR-001"})["Item"])
    return db.Table("t-announcements").get_item(Key={"announcementId": "ANR-001"})["Item"]


def load(name, path, env):
    for k, v in env.items():
        os.environ.setdefault(k, v)
    spec = importlib.util.spec_from_file_location(name, BACKEND / path / "lambda_function.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- tracking ---------------------------------------------------------------------

def tracking(db, monkeypatch):
    mod = load("tracking_v3", "tracking", {"RECIPIENTS_TABLE": "t-recipients", "EVENTS_TABLE": "t-events",
                                           "TRACKING_TOKEN_INDEX": "trackingToken-index"})
    for name, table in (("announcements_table", "t-announcements"), ("assignments_table", "t-training-assignments"),
                        ("users_table", "t-users"), ("recipients_table", "t-recipients"), ("events_table", "t-events")):
        monkeypatch.setattr(mod, name, db.Table(table))
    monkeypatch.setattr(mod, "APP_BASE_URL", "https://vshield.example.com")
    return mod


def hit(mod, route, token, query=None):
    path = route.split(" ", 1)[1].replace("{trackingToken}", token)
    res = mod.lambda_handler({"routeKey": route, "rawPath": path, "pathParameters": {"trackingToken": token},
                              "queryStringParameters": query,
                              "requestContext": {"http": {"method": route.split(" ")[0]}}}, CTX)
    return res["statusCode"], res.get("body"), (res.get("headers") or {}).get("Location")


def ack_story(db, monkeypatch, v3):
    setup(db, monkeypatch, v3)
    mod = tracking(db, monkeypatch)
    answers = [
        hit(mod, "GET /ack/{trackingToken}", "ann-token"),
        hit(mod, "POST /ack/{trackingToken}", "ann-token"),
        hit(mod, "POST /ack/{trackingToken}", "ann-token"),        # again: counted once
        hit(mod, "POST /ack/{trackingToken}", "phish-token"),      # a phishing token never acknowledges
        hit(mod, "GET /track/{trackingToken}", "ann-token"),       # nor is an announcement a click
        hit(mod, "POST /ack/{trackingToken}", "late-token"),       # after the roll-out ended
        hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "path"}),  # with its training
        hit(mod, "POST /ack/{trackingToken}", "no-such-token"),
    ]
    events = db.Table("t-events").query(KeyConditionExpression=Key("campaignId").eq("ANR-001"))["Items"]
    assignments = db.Table("t-training-assignments").scan()["Items"]
    state = {
        "ana": {k: person(db, v3, "ana@x.example").get(k) for k in ("acknowledged", "acknowledgedAt")},
        "di": {k: person(db, v3, "di@x.example").get(k) for k in ("acknowledged", "acknowledgedAt")},
        "cy": person(db, v3, "cy@x.example").get("acknowledged"),
        "count": rollout(db, v3).get("acknowledgedYes"),
        "events": sorted((e["recipientId"], e["eventType"]) for e in events),
        "assignments": sorted((a["owner"], a.get("TrainingPathID")) for a in assignments),
    }
    for table in ("t-events", "t-training-assignments"):  # the next run starts clean
        for item in db.Table(table).scan()["Items"]:
            key = {k["AttributeName"]: item[k["AttributeName"]] for k in db.Table(table).key_schema}
            db.Table(table).delete_item(Key=key)
    return answers, state


def test_acknowledging_from_v3_is_exactly_as_today(aws, monkeypatch):
    today = ack_story(aws, monkeypatch, v3=False)
    v3 = ack_story(aws, monkeypatch, v3=True)

    def comparable(story):
        answers, state = story
        state = {**state, "ana": {**state["ana"], "acknowledgedAt": bool(state["ana"]["acknowledgedAt"])}}
        return answers, state
    assert comparable(v3) == comparable(today)
    assert today[1]["count"] == 2 and today[1]["ana"]["acknowledged"] == "Yes"  # and today's is what we expect


# --- announcement-feedback -------------------------------------------------------------

def sns(kind, message_id, announcement_id="ANR-001", recipient_id="R1", **detail):
    mail = {"messageId": message_id, "tags": {"announcementId": [announcement_id], "recipientId": [recipient_id]}}
    return {"Sns": {"Message": json.dumps({"eventType": kind, "mail": mail, **detail})}}


def feedback_story(db, monkeypatch, v3):
    setup(db, monkeypatch, v3)
    mod = load("announcement_feedback_v3", "announcement-feedback", {"RECIPIENTS_TABLE": "t-recipients"})
    monkeypatch.setattr(mod, "recipients_table", db.Table("t-recipients"))
    out = mod.lambda_handler({"Records": [
        sns("Delivery", "msg-1", delivery={"timestamp": "2026-11-05T09:01:00Z"}),
        sns("Bounce", "msg-3", recipient_id="R3", bounce={"bounceType": "Permanent", "bounceSubType": "General",
                                                          "timestamp": "2026-11-05T09:02:00Z"}),
        sns("Complaint", "msg-4", recipient_id="R4", complaint={"timestamp": "2026-11-05T09:03:00Z"}),
        sns("Delivery", "msg-9", recipient_id="R9"),            # nobody: skipped
        sns("Open", "msg-1"),                                   # not a kind that is kept
    ]}, CTX)
    rows = {p["recipientEmail"]: {k: v for k, v in person(db, v3, p["recipientEmail"]).items()
                                  if k in ("deliveredAt", "bouncedAt", "bounceType", "bounceSubType", "complainedAt")}
            for p in PEOPLE}
    return out, rows


def test_ses_feedback_on_v3_is_exactly_as_today(aws, monkeypatch):
    today = feedback_story(aws, monkeypatch, v3=False)
    v3 = feedback_story(aws, monkeypatch, v3=True)
    assert v3 == today
    assert today[0] == {"applied": 3, "skipped": 2}


# --- points-engine ----------------------------------------------------------------------

_ser = TypeSerializer()


def points_story(db, monkeypatch, v3):
    setup(db, monkeypatch, v3)
    mod = load("points_engine_v3", "points-engine", {})
    monkeypatch.setattr(mod, "dynamodb", db)
    monkeypatch.setattr(mod, "client", db.meta.client)
    monkeypatch.setattr(mod, "_rules", {"at": 0.0, "points": {}})
    records = [{"eventName": "INSERT", "dynamodb": {"SequenceNumber": str(i), "NewImage": {k: _ser.serialize(v) for k, v in {
        "campaignId": "ANR-001", "eventId": f"EVT-{i}", "recipientId": rid, "eventType": "ACKNOWLEDGED",
        "eventTimestamp": "2026-11-05T10:00:00Z"}.items()}}} for i, rid in enumerate(("R1", "R1", "R3"), start=1)]
    out = mod.lambda_handler({"Records": records}, CTX)
    ledger = sorted((r["owner"], r["entryId"], r.get("delta"), r.get("points")) for r in db.Table("t-points-ledger").scan()["Items"])
    for item in db.Table("t-points-ledger").scan()["Items"]:
        db.Table("t-points-ledger").delete_item(Key={"owner": item["owner"], "entryId": item["entryId"]})
    return out, ledger


def test_points_for_acknowledging_from_v3_are_exactly_as_today(aws, monkeypatch):
    today = points_story(aws, monkeypatch, v3=False)
    v3 = points_story(aws, monkeypatch, v3=True)
    assert v3 == today
    assert ("ana@x.example", "E#ANR-001#Acknowledged", 25, None) in today[1]


def test_a_person_is_found_by_the_id_the_copy_kept(aws, monkeypatch):
    setup(aws, monkeypatch, v3=True)
    aws.Table("t-v3-announcement-outcome").put_item(
        Item={"rolloutId": "ANR-001", "recipientEmail": "eve@x.example", "legacyRecipientId": "R-OLD"})
    from shared import v3_rollouts
    assert v3_rollouts.V3Rollouts().person_by_id("ANR-001", "R-OLD")["recipientEmail"] == "eve@x.example"
    assert v3_rollouts.V3Rollouts().person_by_id("ANR-001", "R-NONE") is None


def test_v3_feedback_only_changes_the_row_the_message_went_to(aws, monkeypatch):
    """Today the email's tags alone pick the row; V3 finds it by the SES message
    and skips it if the tags name someone else (never the case for a real
    SES event: both come from the same email). Stricter, never looser."""
    setup(aws, monkeypatch, v3=True)
    mod = load("announcement_feedback_v3", "announcement-feedback", {"RECIPIENTS_TABLE": "t-recipients"})
    out = mod.lambda_handler({"Records": [sns("Delivery", "msg-1", recipient_id="R4")]}, CTX)
    assert out == {"applied": 0, "skipped": 1}
    assert "deliveredAt" not in person(aws, True, "di@x.example") and "deliveredAt" not in person(aws, True, "ana@x.example")
