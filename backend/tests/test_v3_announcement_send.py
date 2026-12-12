"""announcement-sender and campaign-scheduler on the V3 tables
(ANNOUNCEMENTS_MODEL=v3, shared/v3_rollouts.py): the same roll-out sent, or
scheduled, from today's tables and from the V3 tables gives the same result
in today's shape (decision M24). moto's in-memory DynamoDB, S3 and SES;
nothing leaves the process.
"""
import importlib.util
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from moto import mock_aws

from shared import v3_announcements as va

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
BUCKET = "t-assets"
SENDER = "security@x.example"
ROLLOUT = {"announcementId": "ANR-001", "kind": "ROLLOUT", "status": "APPROVED", "selectedListId": "UL-1",
           "announcementCampaignTitle": "Wave 1", "announcementSenderEmailId": SENDER,
           "announcementSenderName": "Security Team", "announcementEmailSubject": "Hi {{USER_NAME}}",
           "announcementEmailBody": "<p>Hello {{USER_NAME}}</p>", "expiresAt": 2_000_000_000,
           "announcementStartTime": "2026-11-05T08:50", "startAt": "2026-11-05T08:50:00Z",
           "announcementEndTime": "2026-11-12T17:00", "endAt": "2026-11-12T17:00:00Z",
           "createdBy": "ana@x.example", "createdAt": "2026-11-01T00:00:00Z", "updatedAt": "2026-11-01T00:00:00Z"}


class Ctx(SimpleNamespace):
    def get_remaining_time_in_millis(self):
        return self.left


def load(name, path, env):
    for k, v in env.items():
        os.environ.setdefault(k, v)
    spec = importlib.util.spec_from_file_location(name, BACKEND / path / "lambda_function.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def aws(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("UPLOAD_BUCKET", BUCKET)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

        def make(name, keys, gsis=()):
            attrs = set(keys) | {a for _, h, r in gsis for a in (h, r) if a}
            db.create_table(
                TableName=name, BillingMode="PAY_PER_REQUEST",
                KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"), strict=False)],
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
                **({"GlobalSecondaryIndexes": [{"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                                                "KeySchema": [{"AttributeName": h, "KeyType": "HASH"},
                                                              *([{"AttributeName": r, "KeyType": "RANGE"}] if r else [])]}
                                               for n, h, r in gsis]} if gsis else {}))
        make("t-announcements", ["announcementId"], [("status-index", "status", None)])
        make("t-recipients", ["campaignId", "recipientId"])
        make("t-user-list-members", ["userListId", "email"])
        make("t-v3-announcement-rollout", ["rolloutId"], [("status-startAt-index", "status", "startAt")])
        make("t-v3-announcement-outcome", ["rolloutId", "recipientEmail"],
             [("trackingToken-index", "trackingToken", None), ("sesMessageId-index", "sesMessageId", None),
              ("recipientEmail-sentAt-index", "recipientEmail", "sentAt")])
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
        ses = boto3.client("ses", region_name=REGION)
        ses.verify_email_identity(EmailAddress=SENDER)
        for email, name in (("ana@x.example", "Ana"), ("ben@x.example", "Ben"), ("cy@elsewhere.example", "Cy")):
            db.Table("t-user-list-members").put_item(Item={"userListId": "UL-1", "email": email, "userName": name})
        yield SimpleNamespace(db=db, s3=s3, ses=ses)


def put_rollout(aws, v3, **extra):
    """The same roll-out, where this mode keeps it."""
    row = {**ROLLOUT, **extra}
    if not v3:
        aws.db.Table("t-announcements").put_item(Item=row)
        return
    _, _, item, body = va.to_v3(row)
    key = "announcement-rollout-media/ANR-001/email-body-x.html"
    aws.s3.put_object(Bucket=BUCKET, Key=key, Body=body.encode())
    aws.db.Table("t-v3-announcement-rollout").put_item(Item={**item, "emailBodyKey": key, "version": 1})


def rollout_now(aws, v3):
    if not v3:
        return aws.db.Table("t-announcements").get_item(Key={"announcementId": "ANR-001"})["Item"]
    item = aws.db.Table("t-v3-announcement-rollout").get_item(Key={"rolloutId": "ANR-001"})["Item"]
    return va.to_legacy(va.ROLLOUTS, item, ROLLOUT["announcementEmailBody"])


def people_now(aws, v3):
    if not v3:
        return aws.db.Table("t-recipients").query(KeyConditionExpression=Key("campaignId").eq("ANR-001"))["Items"]
    items = aws.db.Table("t-v3-announcement-outcome").query(KeyConditionExpression=Key("rolloutId").eq("ANR-001"))["Items"]
    return [va.outcome_to_legacy(i) for i in items]


VARYING = ("recipientId", "trackingToken", "tokenFingerprint", "sesMessageId", "createdAt", "updatedAt",
           "sentAt", "failedAt", "sendStartedAt")


def same_shape(row):
    return {k: ("<varies>" if k in VARYING else v) for k, v in row.items()}


def sender(monkeypatch, aws):
    mod = load("announcement_sender_v3", "announcement-sender", {
        "ANNOUNCEMENTS_TABLE": "t-announcements", "RECIPIENTS_TABLE": "t-recipients",
        "USER_LIST_MEMBERS_TABLE": "t-user-list-members"})
    for name, value in {"announcements_table": aws.db.Table("t-announcements"), "recipients_table": aws.db.Table("t-recipients"),
                        "members_table": aws.db.Table("t-user-list-members"), "ses_client": aws.ses,
                        "SENDING_ENABLED": True, "ALLOWED_DOMAINS": frozenset({"x.example"}), "FALLBACK_SENDER": "",
                        "TEST_RECIPIENT": "", "MAX_PER_SECOND": 10_000.0}.items():
        monkeypatch.setattr(mod, name, value)
    return mod


def send(aws, monkeypatch, v3, event=None, left=10**9, **extra):
    if v3:
        monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
    else:
        monkeypatch.delenv("ANNOUNCEMENTS_MODEL", raising=False)
    put_rollout(aws, v3, **extra)
    mod = sender(monkeypatch, aws)
    invoked = []
    monkeypatch.setattr(mod, "lambda_client", SimpleNamespace(invoke=lambda **k: invoked.append(k)))
    out = mod.lambda_handler(event or {"announcementId": "ANR-001"}, Ctx(aws_request_id="t", function_name="s", left=left))
    return out, invoked


def test_a_send_from_v3_gives_today_s_result(aws, monkeypatch):
    today, _ = send(aws, monkeypatch, v3=False)
    today_rollout, today_people = rollout_now(aws, False), people_now(aws, False)
    v3, _ = send(aws, monkeypatch, v3=True)
    assert v3 == today == {"announcementId": "ANR-001", "sent": 2, "failed": 1}
    assert same_shape(rollout_now(aws, True)) == same_shape(today_rollout)
    by_email = lambda rows: sorted((same_shape(r) for r in rows), key=lambda r: r["recipientEmail"])  # noqa: E731
    assert by_email(people_now(aws, True)) == by_email(today_people)
    assert aws.db.Table("t-recipients").scan()["Count"] == 3  # today's rows only from the first run


def test_v3_rows_are_found_by_token_and_by_ses_message(aws, monkeypatch):
    send(aws, monkeypatch, v3=True)
    from shared import v3_rollouts
    store = v3_rollouts.V3Rollouts()
    rows = {r["recipientEmail"]: r for r in people_now(aws, True)}
    ana = rows["ana@x.example"]
    assert store.by_token(ana["trackingToken"])["recipientEmail"] == "ana@x.example"
    assert store.by_message(ana["sesMessageId"])["recipientId"] == ana["recipientId"]
    assert "sesMessageId" not in aws.db.Table("t-v3-announcement-outcome").get_item(
        Key={"rolloutId": "ANR-001", "recipientEmail": "cy@elsewhere.example"})["Item"]  # failed: never sent, no NULL key
    assert re.fullmatch(r"[0-9a-f-]{36}", ana["recipientId"])  # the SES tag stays an ID, never the email


def test_v3_a_resumed_run_skips_people_who_have_a_row(aws, monkeypatch):
    out, invoked = send(aws, monkeypatch, v3=True, left=1)  # out of time at once: carries on in a new run
    assert out["continued"] and invoked and rollout_now(aws, True)["sentSoFar"] == 0
    from shared import v3_rollouts
    store = v3_rollouts.V3Rollouts()
    store.person_put({"campaignId": "ANR-001", "recipientId": "R-1", "kind": "ANNOUNCEMENT",
                      "recipientEmail": "ana@x.example", "sendStatus": "SENT"})
    mod = sender(monkeypatch, aws)
    monkeypatch.setattr(mod, "lambda_client", SimpleNamespace(invoke=lambda **k: None))
    out = mod.lambda_handler({"announcementId": "ANR-001", "resume": True}, Ctx(aws_request_id="t", function_name="s", left=10**9))
    assert out == {"announcementId": "ANR-001", "sent": 1, "failed": 1}  # Ben sent, Cy refused; Ana not again
    assert len(people_now(aws, True)) == 3 and rollout_now(aws, True)["status"] == "SENT"


def test_v3_a_cancelled_roll_out_is_not_sent(aws, monkeypatch):
    out, _ = send(aws, monkeypatch, v3=True, status="CANCELLED")
    assert out["skipped"] == "not approved" and people_now(aws, True) == []


# --- the scheduler ------------------------------------------------------------------

def schedule(aws, monkeypatch, v3, now, **extra):
    if v3:
        monkeypatch.setenv("ANNOUNCEMENTS_MODEL", "v3")
    else:
        monkeypatch.delenv("ANNOUNCEMENTS_MODEL", raising=False)
    put_rollout(aws, v3, **extra)
    mod = load("campaign_scheduler_v3", "campaign-scheduler", {
        "CAMPAIGNS_TABLE": "t-campaigns", "EMAIL_SENDER_FUNCTION": "t-email-sender"})
    invoked = []
    monkeypatch.setattr(mod, "campaigns_table", SimpleNamespace(query=lambda **k: {"Items": []}))
    monkeypatch.setattr(mod, "announcements_table", aws.db.Table("t-announcements"))
    monkeypatch.setattr(mod, "ANNOUNCEMENT_SENDER_FUNCTION", "t-announcement-sender")
    monkeypatch.setattr(mod, "ANNOUNCEMENT_SENDING_ENABLED", True)
    monkeypatch.setattr(mod, "STATUS_INDEX", "status-index")
    monkeypatch.setattr(mod, "lambda_client", SimpleNamespace(invoke=lambda **k: invoked.append(k)))
    monkeypatch.setattr(mod, "utc_now", lambda: now)
    return mod.lambda_handler({}, SimpleNamespace(aws_request_id="t"))["announcements"], invoked


@pytest.mark.parametrize("now, expect", [
    (datetime(2026, 11, 5, 9, 0, tzinfo=UTC), "sent"),      # 10 minutes after its start
    (datetime(2026, 11, 5, 8, 0, tzinfo=UTC), "waiting"),   # before it
    (datetime(2026, 11, 5, 12, 0, tzinfo=UTC), "missed"),   # over an hour late
])
def test_the_scheduler_decides_the_same_from_v3(aws, monkeypatch, now, expect):
    today, today_invoked = schedule(aws, monkeypatch, False, now)
    today_row = rollout_now(aws, False)
    v3, v3_invoked = schedule(aws, monkeypatch, True, now)
    assert v3 == today and len(v3_invoked) == len(today_invoked)
    assert (today[expect] == ["ANR-001"]) if expect != "waiting" else today["waiting"] == 1
    v3_row = rollout_now(aws, True)
    assert (v3_row["status"], v3_row.get("failureReason")) == (today_row["status"], today_row.get("failureReason"))
