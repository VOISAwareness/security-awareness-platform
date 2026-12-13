"""Clicks, compromises, reports and acknowledgements on the V3 tables
(CAMPAIGNS_MODEL=v3, decisions M34, M35): tracking (and tracking-worker's
apply_follow_up), report-event and report-pull.

The parity test fills today's tables, runs the copy script itself into V3,
then makes the same presses in both modes and compares every page, result
row and event (read back in today's shape). An announcement's person stays
in today's table while ANNOUNCEMENTS_MODEL is off, in either mode. moto's
in-memory DynamoDB and S3; nothing leaves the process.
"""
import importlib.util
import json
import re
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from moto import mock_aws

from migration import copy_convert as cc
from shared import v3_outcomes as vo

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
CTX = SimpleNamespace(aws_request_id="t")
BROWSER = "<form><input name=user><input name=pass type=password><button>Sign in</button></form>"
CAMPAIGN = {"campaignId": "CMP-1", "status": "SENT", "createdAt": "2026-12-01T09:00:00Z", "campaignTitle": "Payroll",
            "landingPageContent": "<div>Oops! You have been phished, {{name}}</div>", "browserPageHtml": BROWSER,
            "trainingId": "TP-1"}
PEOPLE = [
    {"campaignId": "CMP-1", "recipientId": "REC-ana", "recipientEmail": "ana@x.example", "recipientName": "Ana",
     "trackingToken": "tok-ana", "sendStatus": "SENT", "sentAt": "2026-12-01T09:01:00Z", "sesMessageId": "0109-ana",
     "createdAt": "2026-12-01T09:00:30Z"},
    {"campaignId": "CMP-1", "recipientId": "REC-ben", "recipientEmail": "ben@x.example", "recipientName": "Ben",
     "trackingToken": "tok-ben", "sendStatus": "SENT", "sentAt": "2026-12-01T09:01:00Z", "sesMessageId": "0109-ben",
     "createdAt": "2026-12-01T09:00:30Z"},
    {"campaignId": "ANR-00001", "recipientId": "u-9", "recipientEmail": "cat@x.example", "kind": "ANNOUNCEMENT",
     "trackingToken": "tok-cat", "sendStatus": "SENT", "sentAt": "2026-12-01T09:01:00Z", "createdAt": "2026-12-01T09:00:30Z"},
]
OPEN = {"routeKey": "POST /track/{trackingToken}/open", "requestContext": {"http": {"method": "POST"}}}
COMPROMISE = {"routeKey": "POST /track/{trackingToken}/compromise", "requestContext": {"http": {"method": "POST"}},
              "body": "user=ana%40x.example&pass=hunter2"}
ACK = {"routeKey": "POST /ack/{trackingToken}", "requestContext": {"http": {"method": "POST"}}}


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
                        ("CONTENT_BUCKET", "assets"), ("RECIPIENTS_TABLE", "t-recipients"), ("EVENTS_TABLE", "t-events"),
                        ("TRACKING_TOKEN_INDEX", "trackingToken-index")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})

        def make(name, keys, gsis=()):
            attrs = {k for k, _ in keys} | {a for g in gsis for a in g[1:] if a}
            db.create_table(
                TableName=name, BillingMode="PAY_PER_REQUEST",
                KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in keys],
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
                **({"GlobalSecondaryIndexes": [
                    {"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                     "KeySchema": [{"AttributeName": h, "KeyType": "HASH"},
                                   *([{"AttributeName": r, "KeyType": "RANGE"}] if r else [])]}
                    for n, h, r in gsis]} if gsis else {}))
        tokens = [("trackingToken-index", "trackingToken", None), ("sesMessageId-index", "sesMessageId", None)]
        make("t-campaigns", [("campaignId", "HASH")])
        make("t-v3-campaigns", [("campaignId", "HASH")])
        make("t-recipients", [("campaignId", "HASH"), ("recipientId", "RANGE")], tokens)
        make("t-v3-campaign-outcome", [("campaignId", "HASH"), ("recipientEmail", "RANGE")], tokens)
        make("t-v3-announcement-outcome", [("rolloutId", "HASH"), ("recipientEmail", "RANGE")])
        make("t-announcements", [("announcementId", "HASH")])
        make("t-v3-announcement-rollout", [("rolloutId", "HASH")])
        make("t-events", [("campaignId", "HASH"), ("eventId", "RANGE")])
        make("t-v3-events", [("campaignId", "HASH"), ("eventId", "RANGE")])
        make("t-v3-settings", [("settingId", "HASH")])
        make("t-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")])
        make("t-users", [("UserID", "HASH")], [("email-index", "UserEMailID", None)])
        make("t-landing-pages", [("LandingPageID", "HASH")])
        make("t-settings", [("settingId", "HASH")])
        db.Table("t-campaigns").put_item(Item=CAMPAIGN)
        db.Table("t-announcements").put_item(Item={"announcementId": "ANR-00001", "kind": "ROLLOUT", "status": "ONGOING",
                                                    "announcementAcknowledged": 10})
        for row in PEOPLE:
            db.Table("t-recipients").put_item(Item=row)
        db.Table("t-recipients").update_item(Key={"campaignId": "ANR-00001", "recipientId": "u-9"},
                                             UpdateExpression="SET ackPaths = :p", ExpressionAttributeValues={":p": []})
        report = cc.Copier(boto3.client("dynamodb", region_name=REGION), db, s3, source_prefix="t", target_prefix="t-v3",
                           bucket="assets", clock=lambda: "2026-12-11T09:00:00.000Z").run()
        assert not any(t["failed"] for t in report["tables"]), [t for t in report["tables"] if t["failed"]]
        tracking = load("tracking_clicks", BACKEND / "tracking" / "lambda_function.py")
        report_event = load("report_event_clicks", BACKEND / "report-event" / "lambda_function.py")
        pull = load("report_pull_clicks", BACKEND / "report-pull" / "lambda_function.py")
        for m in (tracking, report_event, pull):
            m.dynamodb = db
        tracking.recipients_table, tracking.events_table = db.Table("t-recipients"), db.Table("t-events")
        tracking.campaigns_table, tracking.assignments_table = db.Table("t-campaigns"), db.Table("t-training-assignments")
        tracking.users_table, tracking.landing_pages_table = db.Table("t-users"), db.Table("t-landing-pages")
        tracking.announcements_table = db.Table("t-announcements")
        tracking.TRACKING_QUEUE_URL = ""
        report_event.recipients_table, report_event.events_table = db.Table("t-recipients"), db.Table("t-events")
        pull.recipients_table, pull.events_table = db.Table("t-recipients"), db.Table("t-events")
        yield SimpleNamespace(db=db, tracking=tracking, report_event=report_event, pull=pull)


def press(env, token, extra):
    res = env.tracking.lambda_handler({"pathParameters": {"trackingToken": token}, **extra}, CTX)
    return res["statusCode"], re.sub(r"EVT-[0-9a-f]+", "EVT", res.get("body") or "")[:400]


def state(env):
    """Every result row and event, in today's shape, wherever this mode keeps them."""
    v3 = vo.campaigns_v3()
    if v3:
        rows = [vo.to_legacy(i) for i in env.db.Table("t-v3-campaign-outcome").scan()["Items"]]
        events = [{k: v for k, v in e.items() if k not in ("recipientEmail", "version", "migratedAt")}
                  for e in env.db.Table("t-v3-events").scan()["Items"]]
    else:
        rows = [r for r in env.db.Table("t-recipients").scan()["Items"] if r.get("kind") != "ANNOUNCEMENT"]
        events = env.db.Table("t-events").scan()["Items"]
    announcement = env.db.Table("t-recipients").get_item(Key={"campaignId": "ANR-00001", "recipientId": "u-9"})["Item"]
    assignments = env.db.Table("t-training-assignments").scan()["Items"]
    return (sorted(rows, key=lambda r: r["recipientId"]),
            sorted(events, key=lambda e: (e["eventType"], e.get("recipientId", ""), e.get("eventSource", ""))),
            announcement, sorted(a["TrainingPathID"] for a in assignments))


def script(env):
    out = []
    out.append(("landing page", press(env, "tok-ana", {})))
    out.append(("press", press(env, "tok-ana", OPEN)))
    out.append(("browser page", press(env, "tok-ana", {"queryStringParameters": {"next": "browser"}})))
    out.append(("compromise", press(env, "tok-ana", COMPROMISE)))
    out.append(("unknown token", press(env, "tok-none", OPEN)))
    out.append(("announcement token as a click", press(env, "tok-cat", OPEN)))
    out.append(("acknowledge", press(env, "tok-cat", ACK)))
    message = {"kind": "click", "eventId": "EVT-fixed", "token": "tok-ben", "at": "2026-12-02T10:00:00Z",
               "stage": "LANDING_PAGE", "agent": "",
               "recipient": {"campaignId": "CMP-1", "recipientId": "REC-ben", "recipientEmail": "ben@x.example"}}
    env.tracking.apply_follow_up(message, CTX)
    env.tracking.apply_follow_up(message, CTX)  # a redelivered message changes nothing twice
    res = env.report_event.lambda_handler({"pathParameters": {"trackingToken": "tok-ben"}}, CTX)
    out.append(("report", res["statusCode"]))
    out.append(("report an announcement", env.report_event.lambda_handler(
        {"pathParameters": {"trackingToken": "tok-cat"}}, CTX)["statusCode"]))
    row = env.pull.recipient_for("<0109-ana@ap-south-1.amazonses.com>")
    out.append(("pull finds", {k: row[k] for k in ("campaignId", "recipientId", "recipientEmail")}))
    out.append(("pull records", env.pull.record_report(row, 42, "2026-12-03T10:00:00Z")))
    out.append(("pull again", env.pull.record_report(row, 42, "2026-12-03T10:00:00Z")))
    out.append(("pull: an announcement's message", env.pull.recipient_for("0109-cat")))
    out.append(("state", state(env)))
    return out


def normalised(answers):
    text = json.dumps(answers, sort_keys=True, default=str)
    text = re.sub(r"EVT-[0-9a-f]{32}", "EVT-<id>", text)
    text = re.sub(r"20\d\d-\d\d-\d\dT[\d:.]+(Z|\+00:00)",
                  lambda m: m.group(0) if m.group(0).startswith(("2026-12-0",)) else "<now>", text)
    return json.loads(text)


def test_v3_records_every_press_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("CAMPAIGNS_MODEL", raising=False)
    today = script(env)
    # V3 must not lean on today's campaign rows: only the announcement's stays
    for item in env.db.Table("t-recipients").scan()["Items"]:
        if item.get("kind") != "ANNOUNCEMENT":
            env.db.Table("t-recipients").delete_item(Key={"campaignId": item["campaignId"], "recipientId": item["recipientId"]})
    env.db.Table("t-campaigns").delete_item(Key={"campaignId": "CMP-1"})
    for e in env.db.Table("t-events").scan()["Items"]:
        env.db.Table("t-events").delete_item(Key={"campaignId": e["campaignId"], "eventId": e["eventId"]})
    for a in env.db.Table("t-training-assignments").scan()["Items"]:
        env.db.Table("t-training-assignments").delete_item(Key={"owner": a["owner"], "assignmentId": a["assignmentId"]})
    env.db.Table("t-recipients").update_item(Key={"campaignId": "ANR-00001", "recipientId": "u-9"},
                                             UpdateExpression="REMOVE acknowledgedAt, acknowledged, reportedAt, "
                                             "lastReportedAt, reportCount, updatedAt")
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    v3 = script(env)
    got = {a[0]: a[1:] for a in today}
    rows, events, announcement, paths = got["state"][0]
    assert got["press"][0][0] == 200 and got["compromise"][0][0] == 200 and got["unknown token"][0][0] == 404
    assert {e["eventType"] for e in events} >= {"CLICK", "COMPROMISE", "REPORT", "ACKNOWLEDGED"}
    assert announcement["acknowledged"] == "Yes" and paths == ["TP-1", "TP-1"]
    assert got["pull records"][0] is True and got["pull again"][0] is False
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a, a[0]


def test_v3_events_name_the_person_by_email(env, monkeypatch):
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    press(env, "tok-ana", OPEN)
    env.report_event.lambda_handler({"pathParameters": {"trackingToken": "tok-ben"}}, CTX)
    events = env.db.Table("t-v3-events").query(KeyConditionExpression=Key("campaignId").eq("CMP-1"))["Items"]
    assert {(e["eventType"], e["recipientEmail"]) for e in events} >= {("CLICK", "ana@x.example"), ("REPORT", "ben@x.example")}
    assert env.db.Table("t-events").scan()["Count"] == 0
    ana = env.db.Table("t-v3-campaign-outcome").get_item(Key={"campaignId": "CMP-1", "recipientEmail": "ana@x.example"})["Item"]
    assert ana["clickedAt"] and ana["version"] >= 2 and ana["trainingAssignmentId"]
