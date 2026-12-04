"""tracking: GET/POST /ack/{token}, the "I've read this" button in an announcement
email (moto's in-memory DynamoDB; nothing leaves the process)."""
import importlib.util
import os
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
CTX = SimpleNamespace(aws_request_id="test")


@pytest.fixture(scope="module")
def mod():
    os.environ.setdefault("RECIPIENTS_TABLE", "t-recipients")
    os.environ.setdefault("EVENTS_TABLE", "t-events")
    os.environ.setdefault("TRACKING_TOKEN_INDEX", "trackingToken-index")
    os.environ.setdefault("AWS_DEFAULT_REGION", REGION)
    spec = importlib.util.spec_from_file_location("tracking_ack", BACKEND / "tracking" / "lambda_function.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def db(mod, monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        res = boto3.resource("dynamodb", region_name=REGION)
        rec = res.create_table(
            TableName="t-recipients", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}, {"AttributeName": "recipientId", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("campaignId", "recipientId", "trackingToken")],
            GlobalSecondaryIndexes=[{"IndexName": "trackingToken-index", "KeySchema": [{"AttributeName": "trackingToken", "KeyType": "HASH"}],
                                      "Projection": {"ProjectionType": "ALL"}}],
        )
        ev = res.create_table(
            TableName="t-events", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}, {"AttributeName": "eventId", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("campaignId", "eventId")],
        )
        ann = res.create_table(
            TableName="t-announcements", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "announcementId", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "announcementId", "AttributeType": "S"}],
        )
        asg = res.create_table(
            TableName="t-training-assignments", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "owner", "KeyType": "HASH"}, {"AttributeName": "assignmentId", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("owner", "assignmentId")],
        )
        users = res.create_table(
            TableName="t-users", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "UserID", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("UserID", "UserEMailID")],
            GlobalSecondaryIndexes=[{"IndexName": "email-index", "KeySchema": [{"AttributeName": "UserEMailID", "KeyType": "HASH"}],
                                      "Projection": {"ProjectionType": "ALL"}}],
        )
        ann.put_item(Item={"announcementId": "ANR-001", "kind": "ROLLOUT"})
        monkeypatch.setattr(mod, "announcements_table", ann)
        monkeypatch.setattr(mod, "assignments_table", asg)
        monkeypatch.setattr(mod, "users_table", users)
        monkeypatch.setattr(mod, "recipients_table", rec)
        monkeypatch.setattr(mod, "events_table", ev)
        monkeypatch.setattr(mod, "APP_BASE_URL", "https://vshield.example.com")
        rec.put_item(Item={"campaignId": "ANR-001", "recipientId": "R1", "kind": "ANNOUNCEMENT", "trackingToken": "ann-token",
                            "recipientEmail": "ana@x.example", "sendStatus": "SENT", "expiresAt": 2_000_000_000})
        rec.put_item(Item={"campaignId": "CMP-001", "recipientId": "R2", "trackingToken": "phish-token",
                            "recipientEmail": "ben@x.example", "sendStatus": "SENT"})
        rec.put_item(Item={"campaignId": "ANR-001", "recipientId": "R3", "kind": "ANNOUNCEMENT", "trackingToken": "act-token",
                            "recipientEmail": "Cy@x.example", "sendStatus": "SENT", "acknowledged": "Not Yet",
                            "ackClosesAt": "2999-01-01T00:00:00Z", "ackPaths": ["TP-7"]})
        rec.put_item(Item={"campaignId": "ANR-001", "recipientId": "R4", "kind": "ANNOUNCEMENT", "trackingToken": "late-token",
                            "recipientEmail": "di@x.example", "sendStatus": "SENT", "acknowledged": "Not Yet",
                            "ackClosesAt": "2020-01-01T00:00:00Z", "ackPaths": ["TP-7"]})
        yield SimpleNamespace(rec=rec, ev=ev, ann=ann, asg=asg)


def hit(mod, route, token, query=None):
    path = route.split(" ", 1)[1].replace("{trackingToken}", token)
    return mod.lambda_handler({"routeKey": route, "rawPath": path, "pathParameters": {"trackingToken": token},
                                "queryStringParameters": query,
                                "requestContext": {"http": {"method": route.split(" ")[0]}}}, CTX)


def row(db, rid):
    return db.rec.get_item(Key={"campaignId": "ANR-001", "recipientId": rid})["Item"]


def assignments(db, owner):
    return db.asg.query(KeyConditionExpression=Key("owner").eq(owner))["Items"]


def events(db, cid):
    return db.ev.query(KeyConditionExpression=Key("campaignId").eq(cid))["Items"]


def test_opening_the_link_shows_the_button_and_records_nothing(mod, db):
    res = hit(mod, "GET /ack/{trackingToken}", "ann-token")
    assert res["statusCode"] == 200 and "I've read this" in res["body"]
    assert '<form method="post" action="ann-token">' in res["body"]
    assert "form-action 'self'" in res["headers"]["Content-Security-Policy"]
    assert "acknowledgedAt" not in db.rec.get_item(Key={"campaignId": "ANR-001", "recipientId": "R1"})["Item"]
    assert events(db, "ANR-001") == []


def test_reading_it_is_noted_once_with_a_thank_you(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "ann-token")
    assert res["statusCode"] == 200 and "Thanks for reading" in res["body"]
    assert "https://vshield.example.com/my-space" in res["body"]
    assert "default-src 'none'" in res["headers"]["Content-Security-Policy"]  # no script runs on it
    row = db.rec.get_item(Key={"campaignId": "ANR-001", "recipientId": "R1"})["Item"]
    first = row["acknowledgedAt"]
    [event] = events(db, "ANR-001")
    assert event["eventType"] == "ACKNOWLEDGED" and event["recipientId"] == "R1"
    assert event["expiresAt"] == 2_000_000_000 and "trackingToken" not in event  # the token is not kept again
    # pressed again: told it's already noted; nothing changes
    res = hit(mod, "POST /ack/{trackingToken}", "ann-token")
    assert res["statusCode"] == 200 and "Already noted" in res["body"]
    assert db.rec.get_item(Key={"campaignId": "ANR-001", "recipientId": "R1"})["Item"]["acknowledgedAt"] == first
    assert len(events(db, "ANR-001")) == 1


def test_a_token_works_only_on_its_own_kind_of_link(mod, db):
    # an announcement's token is never a phishing click (no click, no training)
    res = hit(mod, "GET /track/{trackingToken}", "ann-token")
    assert res["statusCode"] == 404 and "Invalid Link" in res["body"]
    row = db.rec.get_item(Key={"campaignId": "ANR-001", "recipientId": "R1"})["Item"]
    assert "clickedAt" not in row and events(db, "ANR-001") == []
    assert hit(mod, "POST /track/{trackingToken}/compromise", "ann-token")["statusCode"] == 404
    # a phishing token never acknowledges
    res = hit(mod, "GET /ack/{trackingToken}", "phish-token")
    assert res["statusCode"] == 404
    assert "acknowledgedAt" not in db.rec.get_item(Key={"campaignId": "CMP-001", "recipientId": "R2"})["Item"]
    # an unknown token
    assert hit(mod, "GET /ack/{trackingToken}", "nope")["statusCode"] == 404


def test_no_app_link_without_an_https_app_address(mod, db, monkeypatch):
    monkeypatch.setattr(mod, "APP_BASE_URL", "")
    assert "Go to VOIS Shield" not in hit(mod, "POST /ack/{trackingToken}", "ann-token")["body"]


def test_a_scanner_pressing_the_button_is_not_counted(mod, db):
    res = mod.lambda_handler({"routeKey": "POST /ack/{trackingToken}", "rawPath": "/ack/ann-token",
                              "pathParameters": {"trackingToken": "ann-token"}, "headers": {"user-agent": "SafeLinks/1.0"},
                              "requestContext": {"http": {"method": "POST"}}}, CTX)
    assert res["statusCode"] == 200
    assert "acknowledgedAt" not in db.rec.get_item(Key={"campaignId": "ANR-001", "recipientId": "R1"})["Item"]


def test_acknowledging_marks_yes_and_counts_it_on_the_rollout_once(mod, db):
    hit(mod, "POST /ack/{trackingToken}", "act-token")
    hit(mod, "POST /ack/{trackingToken}", "act-token")
    assert row(db, "R3")["acknowledged"] == "Yes" and row(db, "R3")["acknowledgedAt"]
    assert db.ann.get_item(Key={"announcementId": "ANR-001"})["Item"]["acknowledgedYes"] == 1


def test_attach_training_path_assigns_it_and_opens_my_training(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "path", "path": "TP-7"})
    assert res["statusCode"] == 302 and res["headers"]["Location"] == "https://vshield.example.com/my-training"
    [a] = assignments(db, "cy@x.example")
    assert a["TrainingPathID"] == "TP-7" and a["source"] == "ASSIGNED" and a["announcementId"] == "ANR-001"
    assert a["status"] == "ASSIGNED" and a["dueAt"] > a["assignedAt"]
    # again: still one assignment, still taken to My Training
    assert hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "path", "path": "TP-7"})["statusCode"] == 302
    assert len(assignments(db, "cy@x.example")) == 1


def _rollout_person(db, rid, **training):
    db.rec.put_item(Item={"campaignId": "ANR-001", "recipientId": rid, "kind": "ANNOUNCEMENT", "trackingToken": f"{rid}-token",
                          "recipientEmail": f"{rid.lower()}@x.example", "sendStatus": "SENT", "acknowledged": "Not Yet",
                          "ackClosesAt": "2999-01-01T00:00:00Z", "ackPaths": ["TP-00001"], "ackTrainingPath": "TP-00001",
                          **training})


def test_the_rollouts_own_path_is_assigned_mandatory_until_its_date(mod, db):
    _rollout_person(db, "R5", ackTrainingMandatory=True, ackTrainingExpiresAt="2026-12-31T23:59:59Z")
    res = hit(mod, "POST /ack/{trackingToken}", "R5-token", {"then": "path"})  # no path on the link
    assert res["statusCode"] == 302 and res["headers"]["Location"].endswith("/my-training")
    [a] = assignments(db, "r5@x.example")
    assert (a["TrainingPathID"], a["mandatory"], a["dueAt"]) == ("TP-00001", True, "2026-12-31T23:59:59Z")


def test_the_rollouts_own_path_is_due_days_after_acknowledging(mod, db):
    _rollout_person(db, "R6", ackTrainingMandatory=False, ackTrainingDays=3)
    hit(mod, "POST /ack/{trackingToken}", "R6-token", {"then": "path"})
    [a] = assignments(db, "r6@x.example")
    acked = datetime.fromisoformat(a["assignedAt"].replace("Z", "+00:00"))
    due = datetime.fromisoformat(a["dueAt"].replace("Z", "+00:00"))
    assert a["mandatory"] is False and (due - acked).days == 3


def test_without_a_path_on_the_link_or_the_row_nothing_is_assigned(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "path"})
    assert res["statusCode"] == 200 and "Thanks for reading" in res["body"]
    assert assignments(db, "cy@x.example") == []


def test_launch_training_package_opens_the_paths_player(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "package", "path": "TP-7"})
    assert res["headers"]["Location"] == "https://vshield.example.com/my-training/details/TP-7"
    assert len(assignments(db, "cy@x.example")) == 1


def test_a_path_the_email_did_not_name_is_never_assigned(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "path", "path": "TP-OTHER"})
    assert res["statusCode"] == 200 and "Thanks for reading" in res["body"]
    assert assignments(db, "cy@x.example") == [] and row(db, "R3")["acknowledged"] == "Yes"


def test_my_space_redirect_and_nothing_but_the_app(mod, db, monkeypatch):
    res = hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "myspace"})
    assert res["statusCode"] == 302 and res["headers"]["Location"] == "https://vshield.example.com/my-space"
    # an unknown action is a plain acknowledgement; no app address: no redirect
    assert hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "https://evil.example"})["statusCode"] == 200
    monkeypatch.setattr(mod, "APP_BASE_URL", "")
    assert hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "myspace"})["statusCode"] == 200


def test_courses_redirect_opens_my_space_at_its_courses(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "act-token", {"then": "courses"})
    assert res["statusCode"] == 302 and res["headers"]["Location"] == "https://vshield.example.com/my-space#courses"
    assert row(db, "R3")["acknowledged"] == "Yes" and assignments(db, "cy@x.example") == []


def test_after_the_rollout_ends_a_click_no_longer_counts(mod, db):
    res = hit(mod, "POST /ack/{trackingToken}", "late-token", {"then": "path", "path": "TP-7"})
    assert res["statusCode"] == 200 and "has ended" in res["body"]
    assert row(db, "R4")["acknowledged"] == "Not Yet" and "acknowledgedAt" not in row(db, "R4")
    assert assignments(db, "di@x.example") == [] and events(db, "ANR-001") == []


@pytest.mark.parametrize("query", [None, {"then": "path"}, {"then": "myspace"}, {"then": "courses"}, {"then": "package", "path": "TP-7"}])
def test_after_the_end_no_on_click_captures_anything(mod, db, query):
    # the roll-out's own path too: a late press never assigns it
    _rollout_person(db, "R9", ackClosesAt="2020-01-01T00:00:00Z", ackTrainingMandatory=True, ackTrainingDays=3)
    res = hit(mod, "POST /ack/{trackingToken}", "R9-token", query)
    assert res["statusCode"] == 200 and "has ended" in res["body"] and "Location" not in res.get("headers", {})
    late = row(db, "R9")
    assert late["acknowledged"] == "Not Yet" and "acknowledgedAt" not in late  # reads No on the outcome
    assert events(db, "ANR-001") == [] and assignments(db, "r9@x.example") == []  # no points, no training
    assert "acknowledgedYes" not in db.ann.get_item(Key={"announcementId": "ANR-001"})["Item"]  # not counted


def test_the_button_posts_back_the_on_click_and_opening_it_records_nothing(mod, db):
    res = hit(mod, "GET /ack/{trackingToken}", "act-token", {"then": "package", "path": "TP-7"})
    assert res["statusCode"] == 200
    assert '<form method="post" action="act-token?then=package&amp;path=TP-7">' in res["body"]
    assert row(db, "R3")["acknowledged"] == "Not Yet" and assignments(db, "cy@x.example") == []
    # an unknown action posts back a plain acknowledgement
    res = hit(mod, "GET /ack/{trackingToken}", "act-token", {"then": "https://evil.example"})
    assert '<form method="post" action="act-token">' in res["body"]


def test_after_the_rollout_ends_the_link_says_so(mod, db):
    res = hit(mod, "GET /ack/{trackingToken}", "late-token")
    assert res["statusCode"] == 200 and "has ended" in res["body"] and "<form" not in res["body"]
