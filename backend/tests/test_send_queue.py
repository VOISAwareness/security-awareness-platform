"""email-sender through the queue (phase 3): the request locks the campaign
and hands off, the fan-out puts the audience on SQS in chunks, send-worker
emails each chunk once and the last one marks the campaign SENT. moto's
in-memory DynamoDB and SQS and a fake SES; nothing leaves the process."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
BODY = '<p>Hi {{userName}}</p><a href="{{phishLink}}">Open</a>'


class FakeSes:
    def __init__(self):
        self.sent, self.throttle_after, self.reject = [], None, set()

    def send_email(self, Source, Destination, Message):
        to = Destination["ToAddresses"][0]
        if self.throttle_after is not None and len(self.sent) >= self.throttle_after:
            raise ClientError({"Error": {"Code": "Throttling", "Message": "Maximum sending rate exceeded."}}, "SendEmail")
        if to in self.reject:
            raise ClientError({"Error": {"Code": "MessageRejected", "Message": "not verified"}}, "SendEmail")
        self.sent.append({"to": to, "from": Source, "message": Message})
        return {"MessageId": f"0109-{len(self.sent):04d}"}

    def get_identity_verification_attributes(self, Identities):
        return {"VerificationAttributes": {}}


def ctx(left=10**9):
    return SimpleNamespace(aws_request_id="t", function_name="t-email-sender",
                           get_remaining_time_in_millis=lambda: left)


@pytest.fixture
def t(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    env = {"AWS_DEFAULT_REGION": REGION, "CAMPAIGNS_TABLE": "t-campaigns", "RECIPIENTS_TABLE": "t-recipients",
           "USER_LIST_MEMBERS_TABLE": "t-members", "SES_REGION": REGION, "SES_SENDER_EMAIL": "sender@example.com",
           "SES_RECIPIENT_EMAIL": "smoke@example.com", "API_BASE_URL": "https://abc.execute-api.ap-south-1.amazonaws.com"}
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    with mock_aws():
        spec = importlib.util.spec_from_file_location("email_sender_queue", BACKEND / "email-sender" / "lambda_function.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        db = boto3.resource("dynamodb", region_name=REGION)
        campaigns = db.create_table(TableName="t-campaigns", BillingMode="PAY_PER_REQUEST",
                                    KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}],
                                    AttributeDefinitions=[{"AttributeName": "campaignId", "AttributeType": "S"}])
        recipients = db.create_table(TableName="t-recipients", BillingMode="PAY_PER_REQUEST",
                                     KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"},
                                                {"AttributeName": "recipientId", "KeyType": "RANGE"}],
                                     AttributeDefinitions=[{"AttributeName": "campaignId", "AttributeType": "S"},
                                                           {"AttributeName": "recipientId", "AttributeType": "S"}])
        members = db.create_table(TableName="t-members", BillingMode="PAY_PER_REQUEST",
                                  KeySchema=[{"AttributeName": "userListId", "KeyType": "HASH"},
                                             {"AttributeName": "email", "KeyType": "RANGE"}],
                                  AttributeDefinitions=[{"AttributeName": "userListId", "AttributeType": "S"},
                                                        {"AttributeName": "email", "AttributeType": "S"}])
        sqs = boto3.client("sqs", region_name=REGION)
        queue = sqs.create_queue(QueueName="t-send-chunks")["QueueUrl"]
        invoked, ses = [], FakeSes()
        for name, value in (("campaigns_table", campaigns), ("recipients_table", recipients), ("members_table", members),
                            ("sqs_client", sqs), ("ses_client", ses), ("SEND_QUEUE_URL", queue), ("SEND_CHUNK_SIZE", 2),
                            ("SEND_RATE_PER_SECOND", 1000.0),
                            ("lambda_client", SimpleNamespace(invoke=lambda **kw: invoked.append(json.loads(kw["Payload"]))))):
            monkeypatch.setattr(mod, name, value)
        yield SimpleNamespace(mod=mod, campaigns=campaigns, recipients=recipients, members=members, sqs=sqs,
                              queue=queue, invoked=invoked, ses=ses)


def campaign(t, cid="CMP-1", people=5, status="APPROVED", **extra):
    for i in range(people):
        t.members.put_item(Item={"userListId": "L1", "email": f"p{i}@example.com", "userName": f"Person {i}"})
    t.campaigns.put_item(Item={"campaignId": cid, "status": status, "emailBody": BODY, "emailSubject": "Hi @UserName",
                               "selectedListId": "L1", **extra})
    return cid


def chunks(t):
    out = []
    while True:
        got = t.sqs.receive_message(QueueUrl=t.queue, MaxNumberOfMessages=10).get("Messages", [])
        if not got:
            return sorted(out, key=lambda m: m["chunk"])
        for m in got:
            out.append(json.loads(m["Body"]))
            t.sqs.delete_message(QueueUrl=t.queue, ReceiptHandle=m["ReceiptHandle"])


def get(t, cid="CMP-1"):
    return t.campaigns.get_item(Key={"campaignId": cid})["Item"]


def rows(t, cid="CMP-1"):
    return t.recipients.query(KeyConditionExpression=Key("campaignId").eq(cid))["Items"]


def send(t, cid="CMP-1"):
    return t.mod.lambda_handler({"pathParameters": {"campaignId": cid}}, ctx())


def test_a_send_locks_the_campaign_and_hands_off(t):
    campaign(t)
    out = send(t)
    assert out["statusCode"] == 202
    assert json.loads(out["body"])["campaignStatus"] == "SENDING"
    c = get(t)
    assert c["status"] == "SENDING" and c["sendMode"] == "QUEUE"
    assert (c["sentCount"], c["failedCount"], c["chunksDone"]) == (0, 0, 0)
    assert t.invoked == [{"fanout": {"campaignId": "CMP-1"}}]
    assert t.ses.sent == [] and rows(t) == []  # nobody emailed by the request itself


def test_a_campaign_with_nobody_to_send_to_is_refused(t):
    t.campaigns.put_item(Item={"campaignId": "CMP-0", "status": "APPROVED", "emailBody": BODY, "selectedListId": "EMPTY"})
    out = send(t, "CMP-0")
    assert out["statusCode"] == 400
    assert get(t, "CMP-0")["status"] == "SEND_FAILED" and t.invoked == []


def test_a_second_send_is_refused(t):
    campaign(t)
    send(t)
    assert send(t)["statusCode"] == 409


def test_the_fan_out_puts_the_audience_on_the_queue_in_numbered_chunks(t):
    campaign(t)
    send(t)
    out = t.mod.lambda_handler(t.invoked[0], ctx())
    assert out == {"chunks": 3, "recipients": 5}
    got = chunks(t)
    assert [c["chunk"] for c in got] == [0, 1, 2]
    assert [len(c["recipients"]) for c in got] == [2, 2, 1]
    assert got[0]["recipients"][0] == {"email": "p0@example.com", "name": "Person 0"}
    assert {c["source"] for c in got} == {"sender@example.com"}
    assert get(t)["sendChunks"] == 3 and get(t)["status"] == "SENDING"


def worker(t, jobs, left=10**9):
    event = {"Records": [{"messageId": f"m{j['chunk']}", "body": json.dumps(j)} for j in jobs]}
    return t.mod.send_worker_handler(event, ctx(left))


def test_every_chunk_is_emailed_and_the_last_one_marks_the_campaign_sent(t):
    campaign(t)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    for job in chunks(t):
        assert worker(t, [job]) == {"batchItemFailures": []}
    assert sorted(m["to"] for m in t.ses.sent) == [f"p{i}@example.com" for i in range(5)]
    first = next(m for m in t.ses.sent if m["to"] == "p0@example.com")
    assert first["message"]["Subject"]["Data"] == "Hi Person 0"
    c = get(t)
    assert c["status"] == "SENT" and c["recipientCount"] == 5 and c["failedCount"] == 0
    assert c["sesMessageId"].startswith("0109-") and "doneChunks" not in c
    r = rows(t)
    assert len(r) == 5 and {x["sendStatus"] for x in r} == {"SENT"}
    row = next(x for x in r if x["recipientEmail"] == "p0@example.com")
    assert row["recipientId"] == t.mod.recipient_id_for("CMP-1", "P0@Example.com")
    assert row["trackingUrl"] in first["message"]["Body"]["Html"]["Data"]


def test_a_chunk_delivered_twice_emails_nobody_twice_and_counts_once(t):
    campaign(t, people=4)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    jobs = chunks(t)
    worker(t, [jobs[0]])
    worker(t, [jobs[0]])  # SQS may hand a message out again
    assert len(t.ses.sent) == 2
    c = get(t)
    assert c["chunksDone"] == 1 and c["sentCount"] == 2 and c["status"] == "SENDING"
    worker(t, [jobs[1]])
    assert get(t)["status"] == "SENT" and get(t)["recipientCount"] == 4


def test_ses_throttling_hands_the_chunk_back_and_the_retry_sends_only_the_rest(t):
    campaign(t, people=2)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    [job] = chunks(t)
    t.ses.throttle_after = 1
    assert worker(t, [job]) == {"batchItemFailures": [{"itemIdentifier": "m0"}]}
    assert get(t)["chunksDone"] == 0
    t.ses.throttle_after = None
    assert worker(t, [job]) == {"batchItemFailures": []}
    assert [m["to"] for m in t.ses.sent] == ["p0@example.com", "p1@example.com"]
    assert get(t)["status"] == "SENT" and get(t)["recipientCount"] == 2


def test_a_half_sent_person_is_sent_again_with_the_same_link(t):
    campaign(t, people=1)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    [job] = chunks(t)
    rid = t.mod.recipient_id_for("CMP-1", "p0@example.com")
    t.recipients.put_item(Item={"campaignId": "CMP-1", "recipientId": rid, "recipientEmail": "p0@example.com",
                                "trackingToken": "tok", "trackingUrl": "https://abc.execute-api.ap-south-1.amazonaws.com/track/tok",
                                "sendStatus": "PENDING"})
    worker(t, [job])
    [sent] = t.ses.sent
    assert "/track/tok" in sent["message"]["Body"]["Html"]["Data"]
    assert t.recipients.get_item(Key={"campaignId": "CMP-1", "recipientId": rid})["Item"]["trackingToken"] == "tok"


def test_a_worker_near_its_time_limit_hands_the_chunk_back(t):
    campaign(t, people=2)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    [job] = chunks(t)
    assert worker(t, [job], left=1000) == {"batchItemFailures": [{"itemIdentifier": "m0"}]}
    assert t.ses.sent == []


def test_rejected_addresses_count_as_failed_and_nobody_sent_is_send_failed(t):
    campaign(t, people=2)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    [job] = chunks(t)
    t.ses.reject = {"p0@example.com", "p1@example.com"}
    worker(t, [job])
    c = get(t)
    assert c["status"] == "SEND_FAILED" and c["failureReason"] == "MessageRejected"
    assert {r["sendStatus"] for r in rows(t)} == {"SEND_FAILED"}


def test_chunks_finishing_before_the_fan_out_records_its_count_still_complete(t):
    campaign(t, people=2)
    send(t)
    job = {"campaignId": "CMP-1", "chunk": 0, "source": "sender@example.com",
           "recipients": [{"email": "p0@example.com", "name": "A"}, {"email": "p1@example.com", "name": "B"}]}
    worker(t, [job])
    assert get(t)["status"] == "SENDING"  # the fan-out hasn't said how many chunks yet
    t.mod.lambda_handler(t.invoked[0], ctx())
    assert get(t)["status"] == "SENT" and get(t)["recipientCount"] == 2


def test_a_chunk_for_a_campaign_no_longer_sending_is_dropped(t):
    campaign(t, people=1, status="SENT")
    job = {"campaignId": "CMP-1", "chunk": 0, "source": "s@example.com", "recipients": [{"email": "p0@example.com"}]}
    assert worker(t, [job]) == {"batchItemFailures": []}
    assert t.ses.sent == []


def test_a_test_campaign_goes_only_to_its_own_addresses(t):
    campaign(t, people=3, isTestCampaign=True, testRecipientEmails=["qa@example.com", "QA@example.com", "dev@example.com"])
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    got = chunks(t)
    assert [r["email"] for c in got for r in c["recipients"]] == ["qa@example.com", "dev@example.com"]


def test_without_a_queue_the_old_path_sends_in_the_request(t, monkeypatch):
    monkeypatch.setattr(t.mod, "SEND_QUEUE_URL", "")
    campaign(t, people=2)
    out = send(t)
    assert out["statusCode"] == 200 and t.invoked == []
    assert get(t)["status"] == "SENT" and len(t.ses.sent) == 2


def pending_row(t, email="p0@example.com", claim_until=None):
    rid = t.mod.recipient_id_for("CMP-1", email)
    item = {"campaignId": "CMP-1", "recipientId": rid, "recipientEmail": email, "trackingToken": "tok",
            "trackingUrl": "https://abc.execute-api.ap-south-1.amazonaws.com/track/tok", "sendStatus": "PENDING"}
    if claim_until is not None:
        item["claimUntil"] = claim_until
    t.recipients.put_item(Item=item)
    return rid


def test_a_person_another_worker_is_emailing_is_not_emailed_again(t):
    import time as _time
    campaign(t, people=1)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    [job] = chunks(t)
    pending_row(t, claim_until=int(_time.time()) + 60)  # a live claim: someone is sending right now
    assert worker(t, [job]) == {"batchItemFailures": [{"itemIdentifier": "m0"}]}  # handed back
    assert t.ses.sent == []


def test_a_claim_that_ran_out_is_taken_over_and_sends_once_with_the_same_link(t):
    import time as _time
    campaign(t, people=1)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    [job] = chunks(t)
    rid = pending_row(t, claim_until=int(_time.time()) - 5)  # the worker that held it died
    assert worker(t, [job]) == {"batchItemFailures": []}
    [sent] = t.ses.sent
    assert "/track/tok" in sent["message"]["Body"]["Html"]["Data"]
    row = t.recipients.get_item(Key={"campaignId": "CMP-1", "recipientId": rid})["Item"]
    assert row["sendStatus"] == "SENT" and "claimUntil" not in row


def test_one_chunk_handed_to_two_workers_at_once_emails_everyone_once(t):
    import threading
    import time as _time
    from collections import Counter
    campaign(t, people=4)
    send(t)
    t.mod.lambda_handler(t.invoked[0], ctx())
    jobs = chunks(t)
    real = t.ses.send_email

    def slow(**kw):
        _time.sleep(0.05)  # widen the window between claiming a person and marking them SENT
        return real(**kw)
    t.ses.send_email = slow
    results = []
    run = lambda: results.append(worker(t, [jobs[0]]))  # noqa: E731
    threads = [threading.Thread(target=run) for _ in range(2)]
    [x.start() for x in threads]
    [x.join() for x in threads]
    worker(t, [jobs[0]])  # the queue hands back whatever one of them could not finish
    for job in jobs[1:]:
        worker(t, [job])
    per = Counter(m["to"] for m in t.ses.sent)
    assert per and all(n == 1 for n in per.values()), dict(per)
    assert sorted(per) == [f"p{i}@example.com" for i in range(4)]
    assert get(t)["status"] == "SENT" and int(get(t)["recipientCount"]) == 4


def test_the_fan_out_is_started_under_the_alias_the_request_ran_under(t, monkeypatch):
    calls = []
    monkeypatch.setattr(t.mod, "lambda_client", SimpleNamespace(invoke=lambda **kw: calls.append(kw)))
    campaign(t)
    arn = "arn:aws:lambda:ap-south-1:123456789012:function:t-email-sender:live"
    c = SimpleNamespace(aws_request_id="t", function_name="t-email-sender", invoked_function_arn=arn)
    t.mod.lambda_handler({"pathParameters": {"campaignId": "CMP-1"}}, c)
    assert calls[0]["FunctionName"] == arn
