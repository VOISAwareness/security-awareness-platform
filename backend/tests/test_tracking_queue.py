"""tracking, phase 2b: a button press is answered at once and its writes go
onto a queue for tracking-worker; a redelivered message changes nothing twice
(moto's in-memory DynamoDB; nothing leaves the process)."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from moto import mock_aws

MODULE_PATH = Path(__file__).resolve().parents[1] / "tracking" / "lambda_function.py"
REGION = "ap-south-1"
CTX = SimpleNamespace(aws_request_id="t")
PRESS = {"routeKey": "POST /track/{trackingToken}/open", "requestContext": {"http": {"method": "POST"}},
         "pathParameters": {"trackingToken": "tok-1"}, "headers": {"user-agent": "Mozilla/5.0 Edg/120"}}
COMPROMISE = {"routeKey": "POST /track/{trackingToken}/compromise", "requestContext": {"http": {"method": "POST"}},
              "pathParameters": {"trackingToken": "tok-1"}, "body": "pw=hunter2"}


def _table(db, name, keys, gsi=None):
    attrs = {k for k, _ in keys} | ({k for k, _ in gsi[1]} if gsi else set())
    spec = {"TableName": name, "BillingMode": "PAY_PER_REQUEST",
            "KeySchema": [{"AttributeName": k, "KeyType": t} for k, t in keys],
            "AttributeDefinitions": [{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)]}
    if gsi:
        spec["GlobalSecondaryIndexes"] = [{"IndexName": gsi[0], "KeySchema": [{"AttributeName": k, "KeyType": t} for k, t in gsi[1]],
                                           "Projection": {"ProjectionType": "ALL"}}]
    return db.create_table(**spec)


@pytest.fixture
def world(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    monkeypatch.setenv("RECIPIENTS_TABLE", "p-recipients")
    monkeypatch.setenv("EVENTS_TABLE", "p-events")
    monkeypatch.setenv("TRACKING_TOKEN_INDEX", "trackingToken-index")
    for name in ("CAMPAIGNS_TABLE", "LANDING_PAGES_TABLE", "ASSIGNMENTS_TABLE", "USERS_TABLE", "TRACKING_QUEUE_URL"):
        monkeypatch.delenv(name, raising=False)  # other tests' names: these tables sit next to p-recipients
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        rec = _table(db, "p-recipients", [("campaignId", "HASH"), ("recipientId", "RANGE")], ("trackingToken-index", [("trackingToken", "HASH")]))
        ev = _table(db, "p-events", [("campaignId", "HASH"), ("eventId", "RANGE")])
        camps = _table(db, "p-campaigns", [("campaignId", "HASH")])
        _table(db, "p-landing-pages", [("LandingPageID", "HASH")])
        asg = _table(db, "p-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")])
        users = _table(db, "p-users", [("UserID", "HASH")], ("email-index", [("UserEMailID", "HASH")]))
        rec.put_item(Item={"campaignId": "CMP-1", "recipientId": "R-1", "trackingToken": "tok-1", "recipientEmail": "ana@x.example"})
        camps.put_item(Item={"campaignId": "CMP-1", "trainingId": "TP-00001"})
        users.put_item(Item={"UserID": "U1", "UserEMailID": "ana@x.example", "Department": "Sales", "Country": "IN"})
        spec = importlib.util.spec_from_file_location("tracking_queue", MODULE_PATH)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        sent = []
        monkeypatch.setattr(mod, "sqs", SimpleNamespace(send_message=lambda **kw: sent.append(json.loads(kw["MessageBody"])) or {"MessageId": "m"}))
        yield SimpleNamespace(mod=mod, rec=rec, ev=ev, asg=asg, sent=sent)


def row(w):
    return w.rec.get_item(Key={"campaignId": "CMP-1", "recipientId": "R-1"})["Item"]


def events(w):
    return w.ev.query(KeyConditionExpression=Key("campaignId").eq("CMP-1"))["Items"]


def assignments(w):
    return w.asg.query(KeyConditionExpression=Key("owner").eq("ana@x.example"))["Items"]


def test_a_press_is_answered_at_once_and_its_writes_are_queued(world, monkeypatch):
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "https://sqs.example/q")
    res = world.mod.lambda_handler(PRESS, CTX)
    assert res["statusCode"] == 200
    assert "clickedAt" not in row(world) and events(world) == [] and assignments(world) == []  # nothing written yet
    [msg] = world.sent
    assert msg["kind"] == "click" and msg["recipient"] == {"campaignId": "CMP-1", "recipientId": "R-1", "recipientEmail": "ana@x.example"}
    assert msg["stage"] == "LANDING_PAGE" and msg["agent"].startswith("Mozilla") and msg["eventId"].startswith("EVT-")


def test_the_worker_applies_a_message_once_however_often_it_is_delivered(world, monkeypatch):
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "https://sqs.example/q")
    world.mod.lambda_handler(PRESS, CTX)
    record = {"messageId": "m-1", "body": json.dumps(world.sent[0])}
    for _ in range(3):  # the queue delivers it again (a timeout, a retry)
        assert world.mod.worker_handler({"Records": [record]}, CTX) == {"batchItemFailures": []}
    r = row(world)
    assert r["clickedAt"] and int(r["clickCount"]) == 1
    [click] = events(world)
    assert click["eventType"] == "CLICK" and click["eventId"] == world.sent[0]["eventId"]
    [a] = assignments(world)
    assert a["TrainingPathID"] == "TP-00001" and r["trainingAssignmentId"] == a["assignmentId"]


def test_a_second_press_is_a_second_click(world, monkeypatch):
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "https://sqs.example/q")
    world.mod.lambda_handler(PRESS, CTX)
    world.mod.lambda_handler(PRESS, CTX)
    world.mod.worker_handler({"Records": [{"messageId": f"m-{i}", "body": json.dumps(m)} for i, m in enumerate(world.sent)]}, CTX)
    assert int(row(world)["clickCount"]) == 2 and len(events(world)) == 2
    assert len(assignments(world)) == 1  # training once


def test_a_press_redelivered_after_a_later_one_still_counts_once(world, monkeypatch):
    # The queue hands press A out again after press B was applied: the row
    # must recognise A, not just the last press it counted (found by the
    # load test, loadtest/local).
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "https://sqs.example/q")
    world.mod.lambda_handler(PRESS, CTX)
    world.mod.lambda_handler(PRESS, CTX)
    a, b = ({"messageId": f"m-{i}", "body": json.dumps(m)} for i, m in enumerate(world.sent))
    for record in (a, b, a, b):
        world.mod.worker_handler({"Records": [record]}, CTX)
    assert int(row(world)["clickCount"]) == 2 and len(events(world)) == 2
    world.mod.lambda_handler(COMPROMISE, CTX)
    c = {"messageId": "m-c", "body": json.dumps(world.sent[-1])}
    world.mod.lambda_handler(COMPROMISE, CTX)
    d = {"messageId": "m-d", "body": json.dumps(world.sent[-1])}
    for record in (c, d, c):
        world.mod.worker_handler({"Records": [record]}, CTX)
    assert int(row(world)["compromiseCount"]) == 2


def test_a_compromise_goes_through_the_queue_and_nothing_typed_travels(world, monkeypatch):
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "https://sqs.example/q")
    world.mod.lambda_handler(COMPROMISE, CTX)
    [msg] = world.sent
    assert msg["kind"] == "compromise" and "hunter2" not in json.dumps(msg)
    world.mod.worker_handler({"Records": [{"messageId": "m", "body": json.dumps(msg)}]}, CTX)
    r = row(world)
    assert r["compromisedAt"] and r["clickedAt"] and int(r["compromiseCount"]) == 1
    assert [e["eventType"] for e in events(world)] == ["COMPROMISE"]


def test_without_a_reachable_queue_the_press_is_written_straight_away(world, monkeypatch):
    def down(**kw):
        raise RuntimeError("queue down")
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "https://sqs.example/q")
    monkeypatch.setattr(world.mod, "sqs", SimpleNamespace(send_message=down))
    assert world.mod.lambda_handler(PRESS, CTX)["statusCode"] == 200
    assert row(world)["clickedAt"] and len(events(world)) == 1 and len(assignments(world)) == 1
    monkeypatch.setattr(world.mod, "TRACKING_QUEUE_URL", "")  # no queue configured: the same
    world.mod.lambda_handler(PRESS, CTX)
    assert int(row(world)["clickCount"]) == 2


def test_a_message_that_fails_is_handed_back_to_be_retried(world, monkeypatch):
    bad = {"messageId": "m-bad", "body": json.dumps({"kind": "click", "recipient": {}, "at": "x"})}
    good = {"messageId": "m-good", "body": json.dumps({"kind": "click", "eventId": "EVT-1", "token": "tok-1", "at": "2026-12-02T09:00:00Z",
                                                       "stage": "LANDING_PAGE", "agent": "",
                                                       "recipient": {"campaignId": "CMP-1", "recipientId": "R-1", "recipientEmail": "ana@x.example"}})}
    out = world.mod.worker_handler({"Records": [bad, good]}, CTX)
    assert out == {"batchItemFailures": [{"itemIdentifier": "m-bad"}]}
    assert row(world)["clickedAt"]  # the good one still applied
