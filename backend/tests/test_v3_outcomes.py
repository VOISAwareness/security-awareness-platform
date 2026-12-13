"""Campaign results on the V3 campaign-outcome table (CAMPAIGNS_MODEL=v3,
decision M34): email-sender (the request, the fan-out, send-worker and the
inline path) and campaigns-api's results.

The parity test sends the same campaigns in both modes and compares the
campaign row, every result row and the results page. moto's in-memory
DynamoDB, S3 and SQS and a fake SES; nothing leaves the process.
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
from tests.test_send_queue import BODY, FakeSes, ctx

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
# lower-cased, as recipient-ingest writes list members (V3 keys results by the
# lower-cased email, M34)
PEOPLE = ["p0@example.com", "p1@example.com", "p2@example.com", "p3@example.com", "bad@example.com"]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_copy_and_the_lambdas_map_a_result_the_same_way():
    row = {"campaignId": "CMP-1", "recipientId": "REC-1", "recipientEmail": "Ana@X.example", "sendStatus": "SENT",
           "sentAt": "2026-12-01T09:00:00Z", "clickedAt": "2026-12-01T09:05:00Z", "trackingToken": "t"}
    assert cc.campaign_outcome_v3(row) == vo.to_v3(row)
    copied = cc.outcome_outs(row, "2026-12-11T09:00:00.000Z")[0].item
    assert vo.to_legacy(copied) == {**row, "recipientEmail": "ana@x.example"}


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    for name, value in {"AWS_DEFAULT_REGION": REGION, "CAMPAIGNS_TABLE": "t-campaigns", "RECIPIENTS_TABLE": "t-recipients",
                        "USER_LIST_MEMBERS_TABLE": "t-members", "SES_REGION": REGION,
                        "SES_SENDER_EMAIL": "sender@example.com", "SES_RECIPIENT_EMAIL": "smoke@example.com",
                        "API_BASE_URL": "https://abc.execute-api.ap-south-1.amazonaws.com", "TABLE_PREFIX": "t",
                        "V3_TABLE_PREFIX": "t-v3", "CONTENT_BUCKET": "assets"}.items():
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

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
        make("t-campaigns", [("campaignId", "HASH")])
        make("t-v3-campaigns", [("campaignId", "HASH")])
        make("t-recipients", [("campaignId", "HASH"), ("recipientId", "RANGE")])
        make("t-v3-campaign-outcome", [("campaignId", "HASH"), ("recipientEmail", "RANGE")],
             [("trackingToken-index", "trackingToken", None)])
        make("t-members", [("userListId", "HASH"), ("email", "RANGE")])
        make("t-users", [("UserID", "HASH")], [("email-index", "UserEMailID", None)])
        make("t-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")])
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        sqs = boto3.client("sqs", region_name=REGION)
        queue = sqs.create_queue(QueueName="t-send-chunks")["QueueUrl"]
        for email in PEOPLE:
            db.Table("t-members").put_item(Item={"userListId": "L1", "email": email, "userName": email.split("@")[0]})
        sender = load("email_sender_outcomes", BACKEND / "email-sender" / "lambda_function.py")
        api = load("campaigns_api_outcomes", BACKEND / "campaigns-api" / "lambda_function.py")
        invoked, ses = [], FakeSes()
        ses.reject = {"bad@example.com"}
        for name, value in (("campaigns_table", db.Table("t-campaigns")), ("recipients_table", db.Table("t-recipients")),
                            ("members_table", db.Table("t-members")), ("dynamodb", db), ("sqs_client", sqs),
                            ("ses_client", ses), ("SEND_QUEUE_URL", queue), ("SEND_CHUNK_SIZE", 2),
                            ("SEND_RATE_PER_SECOND", 1000.0),
                            ("lambda_client", SimpleNamespace(invoke=lambda **kw: invoked.append(json.loads(kw["Payload"]))))):
            monkeypatch.setattr(sender, name, value)
        for name, value in (("campaigns", db.Table("t-campaigns")), ("recipients_table", db.Table("t-recipients")),
                            ("users_table", db.Table("t-users")), ("assignments_table", db.Table("t-training-assignments")),
                            ("dynamodb", db)):
            monkeypatch.setattr(api, name, value)
        yield SimpleNamespace(db=db, sqs=sqs, queue=queue, sender=sender, api=api, invoked=invoked, ses=ses)


def chunks(env):
    out = []
    while True:
        got = env.sqs.receive_message(QueueUrl=env.queue, MaxNumberOfMessages=10).get("Messages", [])
        if not got:
            return sorted(out, key=lambda m: m["chunk"])
        for m in got:
            out.append(json.loads(m["Body"]))
            env.sqs.delete_message(QueueUrl=env.queue, ReceiptHandle=m["ReceiptHandle"])


def results(env, cid):
    """The campaign's result rows in today's shape, wherever this mode keeps them."""
    if env.sender.campaigns_v3():
        items = env.db.Table("t-v3-campaign-outcome").query(KeyConditionExpression=Key("campaignId").eq(cid))["Items"]
        items = [vo.to_legacy(i) for i in items]
    else:
        items = env.db.Table("t-recipients").query(KeyConditionExpression=Key("campaignId").eq(cid))["Items"]
    return sorted(items, key=lambda r: r["recipientEmail"].lower())


def script(env):
    sender, out = env.sender, []
    env.invoked.clear()
    env.ses.sent.clear()
    for cid in ("CMP-Q", "CMP-I"):
        sender.campaigns_tbl().put_item(Item={"campaignId": cid, "status": "APPROVED", "emailBody": BODY,
                                              "emailSubject": "Hi @UserName", "selectedListId": "L1",
                                              "createdAt": "2026-12-01T09:00:00Z"})
    # through the queue: the request, the fan-out, each chunk (one twice)
    out.append(("send", sender.lambda_handler({"pathParameters": {"campaignId": "CMP-Q"}}, ctx())))
    out.append(("fan-out", sender.lambda_handler(env.invoked[0], ctx())))
    jobs = chunks(env)
    for job in jobs + jobs[:1]:
        out.append(("chunk", sender.send_worker_handler(
            {"Records": [{"messageId": f"m{job['chunk']}", "body": json.dumps(job)}]}, ctx())))
    # inline (no queue): the older path, one by one
    sender.SEND_QUEUE_URL = ""
    out.append(("inline send", sender.lambda_handler({"pathParameters": {"campaignId": "CMP-I"}}, ctx())))
    sender.SEND_QUEUE_URL = env.queue
    for cid in ("CMP-Q", "CMP-I"):
        out.append((f"campaign {cid}", sender.campaigns_tbl().get_item(Key={"campaignId": cid})["Item"]))
        out.append((f"results {cid}", results(env, cid)))
        res = env.api.lambda_handler({"routeKey": "GET /campaigns/{campaignId}/results",
                                      "pathParameters": {"campaignId": cid}}, None)
        out.append((f"results page {cid}", res["statusCode"], json.loads(res["body"])))
    out.append(("emails", sorted((m["to"], m["message"]["Subject"]["Data"]) for m in env.ses.sent)))
    return out


def normalised(answers):
    """Tracking links, message IDs, the clock and the inline path's random IDs
    differ by design; everything else must be equal."""
    text = json.dumps(answers, sort_keys=True, default=str)
    text = re.sub(r'"(trackingToken|trackingUrl|tokenFingerprint|sesMessageId)": "[^"]*"', r'"\1": "<x>"', text)
    text = re.sub(r"REC-[0-9a-f]{32}", "REC-<id>", text)
    text = re.sub(r"20\d\d-\d\d-\d\dT[\d:.]+(Z|\+00:00)", lambda m: m.group(0) if m.group(0).startswith("2026-12-01T09:00")
                  else "<now>", text)
    text = re.sub(r'"(claimUntil)": "?\d+"?', r'"\1": 0', text)
    return json.loads(text)


def test_v3_sends_and_records_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("CAMPAIGNS_MODEL", raising=False)
    today = script(env)
    # V3 must not lean on today's rows (the campaign IDs are the same): clear them
    for name, keys in (("t-recipients", ("campaignId", "recipientId")), ("t-campaigns", ("campaignId",))):
        tbl = env.db.Table(name)
        for item in tbl.scan()["Items"]:
            tbl.delete_item(Key={k: item[k] for k in keys})
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    v3 = script(env)
    got = {a[0]: a[1:] for a in today}
    assert got["campaign CMP-Q"][0]["status"] == "SENT" and len(got["results CMP-Q"][0]) == 5
    assert {r["sendStatus"] for r in got["results CMP-Q"][0]} == {"SENT", "SEND_FAILED"}
    assert len(got["emails"][0]) == 8  # four of five, twice (the rejected one is never delivered)
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a, a[0]


def test_v3_rows_are_keyed_by_email_and_today_s_table_is_untouched(env, monkeypatch):
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    script(env)
    row = env.db.Table("t-v3-campaign-outcome").get_item(Key={"campaignId": "CMP-Q", "recipientEmail": "p1@example.com"})["Item"]
    assert row["recipientId"] == env.sender.recipient_id_for("CMP-Q", "P1@Example.com")
    assert row["sendStatus"] == "SENT" and row["version"] >= 2  # put, then marked sent
    assert env.db.Table("t-recipients").scan()["Count"] == 0
    assert env.db.Table("t-campaigns").scan()["Count"] == 0


def test_a_result_is_named_by_its_lower_cased_email_in_v3(env, monkeypatch):
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    assert env.sender.result_key("C", "REC-1", " P1@Example.com ") == {"campaignId": "C", "recipientEmail": "p1@example.com"}
    monkeypatch.delenv("CAMPAIGNS_MODEL")
    assert env.sender.result_key("C", "REC-1", "P1@Example.com") == {"campaignId": "C", "recipientId": "REC-1"}


def test_v3_a_person_already_emailed_is_found_by_email_and_not_emailed_again(env, monkeypatch):
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    content = {"templateHtml": None, "emailBody": BODY, "rawSubject": "Hi"}
    person = {"email": "p0@example.com", "name": "p0"}
    first = env.sender.deliver("CMP-D", content, "sender@example.com", person, lambda: None)
    second = env.sender.deliver("CMP-D", content, "sender@example.com", person, lambda: None)
    assert first[0] == "sent" and second == first and len(env.ses.sent) == 1
    assert env.db.Table("t-recipients").scan()["Count"] == 0
