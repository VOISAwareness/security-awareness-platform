"""
Phase 6a: the concurrency proof. The real Lambda code, many copies at once,
against DynamoDB Local (real conditional writes), checking afterwards that
nothing was lost and nothing counted twice.

Each scenario runs the code the way production does, in separate processes
(one per "Lambda copy"), with the awkward parts production has: people
pressing a button several times, queue messages delivered twice and out of
order, SES throttling part of a send, two copies of a chunk running at once.

  clicks  POST /track/{token}/open and /compromise -> the tracking queue ->
          tracking-worker. Every press is one CLICK/COMPROMISE event and one
          on the person's count; each clicker gets the training once.
  acks    POST /ack/{token}, pressed 1-3 times per person: one
          acknowledgement each, and the roll-out's count equals the people.
  sends   POST /campaigns/{id}/send -> fan-out -> send-worker, with duplicate
          and throttled chunks: everyone emailed exactly once, the campaign
          SENT with the right count.

SQS, SES and Lambda-to-Lambda calls are stand-ins that keep what they were
given in DynamoDB Local (so every process sees them); nothing leaves the
machine. Run it with run_local.sh, or point --endpoint at a DynamoDB Local
you started yourself. Exit code 0 only when every check passes.
"""
import argparse
import importlib.util
import json
import os
import random
import sys
import time
import uuid
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from types import SimpleNamespace

BACKEND = Path(__file__).resolve().parents[2] / "backend"
PREFIX = "lt"
API_BASE = "https://loadtest.execute-api.ap-south-1.amazonaws.com"

# Key layouts as in infra/terraform (only the indexes this code reads).
TABLES = {
    "campaigns": ("campaignId", None, []),
    "recipients": ("campaignId", "recipientId", [("trackingToken-index", "trackingToken")]),
    "events": ("campaignId", "eventId", []),
    "training-assignments": ("owner", "assignmentId", []),
    "users": ("UserID", None, [("email-index", "UserEMailID")]),
    "landing-pages": ("LandingPageID", None, []),
    "announcements": ("announcementId", None, []),
    "user-list-members": ("userListId", "email", []),
    # the stand-ins' records
    "queue": ("queue", "messageId", []),
    "ses-log": ("to", "messageId", []),
}


def table_name(name):
    return f"{PREFIX}-{name}"


def set_env(endpoint, send_rate=20.0):
    os.environ.update({
        "AWS_ACCESS_KEY_ID": "loadtest", "AWS_SECRET_ACCESS_KEY": "loadtest", "AWS_DEFAULT_REGION": "ap-south-1",
        "AWS_ENDPOINT_URL_DYNAMODB": endpoint,
        # tracking
        "RECIPIENTS_TABLE": table_name("recipients"), "EVENTS_TABLE": table_name("events"),
        "TRACKING_TOKEN_INDEX": "trackingToken-index", "CAMPAIGNS_TABLE": table_name("campaigns"),
        "LANDING_PAGES_TABLE": table_name("landing-pages"), "ASSIGNMENTS_TABLE": table_name("training-assignments"),
        "USERS_TABLE": table_name("users"), "ANNOUNCEMENTS_TABLE": table_name("announcements"),
        "TRACKING_QUEUE_URL": "loadtest://tracking",
        # email-sender
        "USER_LIST_MEMBERS_TABLE": table_name("user-list-members"), "SES_REGION": "ap-south-1",
        "SES_SENDER_EMAIL": "sender@loadtest.invalid", "SES_RECIPIENT_EMAIL": "smoke@loadtest.invalid",
        "API_BASE_URL": API_BASE, "SEND_QUEUE_URL": "loadtest://send", "SEND_CHUNK_SIZE": "25",
        # each send-worker's pace, as production's (ses rate / workers); the
        # wait sits between writing a person's row and emailing them
        "SEND_RATE_PER_SECOND": str(send_rate),
    })
    os.environ.pop("AWS_PROFILE", None)


def load(name, folder):
    spec = importlib.util.spec_from_file_location(name, BACKEND / folder / "lambda_function.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def ddb():
    import boto3
    return boto3.resource("dynamodb")


# --- stand-ins for SQS, SES and Lambda (records kept in DynamoDB Local) ------

class FakeSqs:
    def __init__(self, queue):
        self.table = ddb().Table(table_name("queue"))
        self.queue = queue

    def send_message(self, QueueUrl, MessageBody):
        self.table.put_item(Item={"queue": self.queue, "messageId": uuid.uuid4().hex, "body": MessageBody})
        return {"MessageId": "x"}

    def send_message_batch(self, QueueUrl, Entries):
        for entry in Entries:
            self.send_message(QueueUrl, entry["MessageBody"])
        return {"Successful": [{"Id": e["Id"]} for e in Entries], "Failed": []}


class FakeSes:
    """Records every email; refuses a share of them with SES's Throttling."""

    def __init__(self, throttle):
        self.table = ddb().Table(table_name("ses-log"))
        self.throttle = throttle

    def send_email(self, Source, Destination, Message):
        from botocore.exceptions import ClientError
        if random.random() < self.throttle:
            raise ClientError({"Error": {"Code": "Throttling", "Message": "Maximum sending rate exceeded."}}, "SendEmail")
        message_id = f"0109-{uuid.uuid4().hex}"
        self.table.put_item(Item={"to": Destination["ToAddresses"][0], "messageId": message_id})
        return {"MessageId": message_id}

    def get_identity_verification_attributes(self, Identities):
        return {"VerificationAttributes": {}}


class FakeLambda:
    """Keeps the fan-out job the send request hands off."""

    def __init__(self):
        self.calls = []

    def invoke(self, **kw):
        self.calls.append(json.loads(kw["Payload"]))
        return {"StatusCode": 202}


def context(name):
    return SimpleNamespace(aws_request_id=uuid.uuid4().hex, function_name=f"{PREFIX}-{name}",
                           invoked_function_arn=f"arn:aws:lambda:ap-south-1:000000000000:function:{PREFIX}-{name}:live",
                           get_remaining_time_in_millis=lambda: 300000)


# --- one "Lambda copy" per process ---------------------------------------------

MODULES = {}


def init_worker(endpoint, throttle, seed, send_rate):
    set_env(endpoint, send_rate)
    random.seed(seed + os.getpid())
    tracking = load("tracking", "tracking")
    tracking.sqs = FakeSqs("tracking")
    sender = load("email_sender", "email-sender")
    sender.sqs_client = FakeSqs("send")
    sender.ses_client = FakeSes(throttle)
    sender.lambda_client = FakeLambda()
    MODULES.update(tracking=tracking, sender=sender)


def api_event(method, route, token):
    path = route.replace("{trackingToken}", token)
    return {"routeKey": f"{method} {route}", "rawPath": path, "pathParameters": {"trackingToken": token},
            "requestContext": {"http": {"method": method}},
            "headers": {"user-agent": "Mozilla/5.0 (Windows NT 10.0) loadtest"}}


def do_press(kind, token):
    route = "/track/{trackingToken}/open" if kind == "open" else "/track/{trackingToken}/compromise"
    return MODULES["tracking"].lambda_handler(api_event("POST", route, token), context("tracking"))["statusCode"]


def do_ack(token):
    return MODULES["tracking"].lambda_handler(api_event("POST", "/ack/{trackingToken}", token), context("tracking"))["statusCode"]


def do_tracking_message(message_id, body):
    out = MODULES["tracking"].worker_handler({"Records": [{"messageId": message_id, "body": body}]}, context("tracking-worker"))
    return [f["itemIdentifier"] for f in out["batchItemFailures"]]


def do_send_chunk(message_id, body):
    out = MODULES["sender"].send_worker_handler({"Records": [{"messageId": message_id, "body": body}]}, context("send-worker"))
    return [f["itemIdentifier"] for f in out["batchItemFailures"]]


# --- set-up and checks (main process) -------------------------------------------

def reset_tables():
    db = ddb()
    client = db.meta.client
    for name in TABLES:
        try:
            client.delete_table(TableName=table_name(name))
            client.get_waiter("table_not_exists").wait(TableName=table_name(name))
        except client.exceptions.ResourceNotFoundException:
            pass
    for name, (hash_key, range_key, indexes) in TABLES.items():
        attrs = {hash_key} | ({range_key} if range_key else set()) | {k for _, k in indexes}
        kwargs = {
            "TableName": table_name(name), "BillingMode": "PAY_PER_REQUEST",
            "KeySchema": [{"AttributeName": hash_key, "KeyType": "HASH"}]
                         + ([{"AttributeName": range_key, "KeyType": "RANGE"}] if range_key else []),
            "AttributeDefinitions": [{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
        }
        if indexes:
            kwargs["GlobalSecondaryIndexes"] = [
                {"IndexName": index, "KeySchema": [{"AttributeName": key, "KeyType": "HASH"}],
                 "Projection": {"ProjectionType": "ALL"}} for index, key in indexes]
        client.create_table(**kwargs)
    for name in TABLES:
        client.get_waiter("table_exists").wait(TableName=table_name(name))


def scan(name, **kw):
    table, items, kwargs = ddb().Table(table_name(name)), [], dict(kw)
    while True:
        page = table.scan(ConsistentRead=True, **kwargs)
        items += page.get("Items", [])
        if "LastEvaluatedKey" not in page:
            return items
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def take_queue(queue):
    """Every message on a stand-in queue, removed from it."""
    from boto3.dynamodb.conditions import Key
    table = ddb().Table(table_name("queue"))
    items = table.query(KeyConditionExpression=Key("queue").eq(queue), ConsistentRead=True).get("Items", [])
    for item in items:
        table.delete_item(Key={"queue": queue, "messageId": item["messageId"]})
    return items


def deliver(pool, fn, messages, duplicate_share, rng, label):
    """Hand every message to a worker at least once, some twice at the same
    moment, in shuffled order; a failed one goes back on the 'queue' and is
    delivered again (as SQS does after the visibility timeout)."""
    pending, rounds, deliveries = list(messages), 0, 0
    while pending:
        rounds += 1
        if rounds > 30:
            raise RuntimeError(f"{label}: {len(pending)} messages still failing after 30 rounds")
        batch = []
        for m in pending:
            batch.append(m)
            if rng.random() < duplicate_share:
                batch.append(m)  # a second copy, next to the first, so both run at once
        # keep each duplicate pair adjacent while shuffling the pairs
        pairs, i = [], 0
        while i < len(batch):
            if i + 1 < len(batch) and batch[i + 1] is batch[i]:
                pairs.append([batch[i], batch[i + 1]])
                i += 2
            else:
                pairs.append([batch[i]])
                i += 1
        rng.shuffle(pairs)
        flat = [m for pair in pairs for m in pair]
        futures = [pool.submit(fn, m["messageId"], m["body"]) for m in flat]
        deliveries += len(futures)
        failed_ids = {mid for f in futures for mid in f.result()}
        pending = [m for m in pending if m["messageId"] in failed_ids]
    return rounds, deliveries


class Checks:
    def __init__(self):
        self.rows = []

    def expect(self, scenario, what, got, want):
        self.rows.append((scenario, what, got, want, got == want))

    def report(self):
        width = max(len(r[1]) for r in self.rows)
        for scenario, what, got, want, ok in self.rows:
            print(f"  {'PASS' if ok else 'FAIL'}  {scenario:<6} {what:<{width}}  got {got}, expected {want}")
        return all(r[4] for r in self.rows)


def scenario_clicks(pool, rng, people, checks):
    db = ddb()
    db.Table(table_name("campaigns")).put_item(Item={
        "campaignId": "CMP-LT-CLICKS", "status": "SENT", "trainingId": "TP-LT", "isTestCampaign": False,
        "emailBody": "<p>x</p>"})
    plan, recipients = [], db.Table(table_name("recipients"))
    expected = {}
    with recipients.batch_writer() as batch:
        for i in range(people):
            token, rid, email = f"tok-c-{i}-{uuid.uuid4().hex}", f"REC-C-{i:05d}", f"person{i}@loadtest.invalid"
            batch.put_item(Item={"campaignId": "CMP-LT-CLICKS", "recipientId": rid, "recipientEmail": email,
                                 "trackingToken": token, "sendStatus": "SENT"})
            opens = rng.choice([0, 1, 1, 2, 3])
            compromises = 1 if opens and rng.random() < 0.3 else 0
            expected[rid] = (opens, compromises, email)
            plan += [("open", token)] * opens + [("compromise", token)] * compromises
    rng.shuffle(plan)
    started = time.time()
    statuses = Counter(f.result() for f in [pool.submit(do_press, k, t) for k, t in plan])
    press_seconds = time.time() - started
    messages = take_queue("tracking")
    rounds, deliveries = deliver(pool, do_tracking_message, messages, 0.4, rng, "clicks")

    rows = {r["recipientId"]: r for r in scan("recipients") if r["campaignId"] == "CMP-LT-CLICKS"}
    events = [e for e in scan("events") if e["campaignId"] == "CMP-LT-CLICKS"]
    assignments = scan("training-assignments")
    per_owner = Counter(a["owner"] for a in assignments)
    clickers = {email for opens, comp, email in expected.values() if opens or comp}
    checks.expect("clicks", "presses answered 200", statuses.get(200, 0), len(plan))
    checks.expect("clicks", "queue messages (one per press)", len(messages), len(plan))
    checks.expect("clicks", "CLICK events", sum(1 for e in events if e["eventType"] == "CLICK"),
                  sum(o for o, _, _ in expected.values()))
    checks.expect("clicks", "COMPROMISE events", sum(1 for e in events if e["eventType"] == "COMPROMISE"),
                  sum(c for _, c, _ in expected.values()))
    checks.expect("clicks", "people whose clickCount is wrong",
                  sum(1 for rid, (o, _, _) in expected.items() if int(rows[rid].get("clickCount", 0)) != o), 0)
    checks.expect("clicks", "people whose compromiseCount is wrong",
                  sum(1 for rid, (_, c, _) in expected.items() if int(rows[rid].get("compromiseCount", 0)) != c), 0)
    checks.expect("clicks", "clickers without clickedAt",
                  sum(1 for rid, (o, c, _) in expected.items() if (o or c) and not rows[rid].get("clickedAt")), 0)
    checks.expect("clicks", "clickers without the training", len(clickers - set(per_owner)), 0)
    checks.expect("clicks", "people given the training twice", sum(1 for n in per_owner.values() if n > 1), 0)
    return {"presses": len(plan), "pressSeconds": round(press_seconds, 1), "deliveries": deliveries, "rounds": rounds}


def scenario_acks(pool, rng, people, checks):
    db = ddb()
    db.Table(table_name("announcements")).put_item(Item={"announcementId": "ANN-LT", "status": "SENT"})
    plan, tokens = [], []
    with db.Table(table_name("recipients")).batch_writer() as batch:
        for i in range(people):
            token = f"tok-a-{i}-{uuid.uuid4().hex}"
            batch.put_item(Item={"campaignId": "ANN-LT", "recipientId": f"REC-A-{i:05d}", "kind": "ANNOUNCEMENT",
                                 "recipientEmail": f"reader{i}@loadtest.invalid", "trackingToken": token,
                                 "sendStatus": "SENT"})
            plan += [token] * rng.choice([1, 1, 2, 3])
            tokens.append(token)
    rng.shuffle(plan)
    statuses = Counter(f.result() for f in [pool.submit(do_ack, t) for t in plan])
    rows = [r for r in scan("recipients") if r["campaignId"] == "ANN-LT"]
    events = [e for e in scan("events") if e["campaignId"] == "ANN-LT" and e["eventType"] == "ACKNOWLEDGED"]
    count = db.Table(table_name("announcements")).get_item(Key={"announcementId": "ANN-LT"}, ConsistentRead=True)["Item"]
    checks.expect("acks", "presses answered 200", statuses.get(200, 0), len(plan))
    checks.expect("acks", "people acknowledged", sum(1 for r in rows if r.get("acknowledged") == "Yes"), people)
    checks.expect("acks", "ACKNOWLEDGED events", len(events), people)
    checks.expect("acks", "roll-out's acknowledgedYes", int(count.get("acknowledgedYes", 0)), people)
    return {"presses": len(plan)}


def scenario_sends(pool, rng, people, checks, endpoint, throttle, seed, send_rate):
    db = ddb()
    with db.Table(table_name("user-list-members")).batch_writer() as batch:
        for i in range(people):
            batch.put_item(Item={"userListId": "L-LT", "email": f"member{i}@loadtest.invalid", "userName": f"Member {i}"})
    db.Table(table_name("campaigns")).put_item(Item={
        "campaignId": "CMP-LT-SEND", "status": "APPROVED", "selectedListId": "L-LT", "emailSubject": "Hello @UserName",
        "emailBody": '<p>Hi {{userName}}</p><a href="{{phishLink}}">Open</a>'})
    # the request and the fan-out run in this process, as one copy each would
    init_worker(endpoint, 0.0, seed, send_rate)
    sender = MODULES["sender"]
    answer = sender.lambda_handler({"pathParameters": {"campaignId": "CMP-LT-SEND"}}, context("email-sender"))
    second = sender.lambda_handler({"pathParameters": {"campaignId": "CMP-LT-SEND"}}, context("email-sender"))
    [job] = sender.lambda_client.calls
    sender.lambda_handler(job, context("email-sender"))
    sender.lambda_handler(job, context("email-sender"))  # a retried fan-out queues the same chunks again
    chunks = take_queue("send")
    rounds, deliveries = deliver(pool, do_send_chunk, chunks, 0.3, rng, "sends")

    sent = Counter(e["to"] for e in scan("ses-log"))
    campaign = db.Table(table_name("campaigns")).get_item(Key={"campaignId": "CMP-LT-SEND"}, ConsistentRead=True)["Item"]
    rows = [r for r in scan("recipients") if r["campaignId"] == "CMP-LT-SEND"]
    checks.expect("sends", "the send request's answer", answer["statusCode"], 202)
    checks.expect("sends", "a second send request's answer", second["statusCode"], 409)
    checks.expect("sends", "people emailed", len(sent), people)
    checks.expect("sends", "people emailed more than once", sum(1 for n in sent.values() if n > 1), 0)
    checks.expect("sends", "campaign status", campaign.get("status"), "SENT")
    checks.expect("sends", "campaign recipientCount", int(campaign.get("recipientCount", 0)), people)
    checks.expect("sends", "rows marked SENT", sum(1 for r in rows if r.get("sendStatus") == "SENT"), people)
    return {"chunks": len(chunks), "deliveries": deliveries, "rounds": rounds,
            "emails": sum(sent.values())}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--endpoint", default=os.environ.get("DDB_ENDPOINT", "http://localhost:8000"))
    parser.add_argument("--people", type=int, default=300, help="people per scenario")
    parser.add_argument("--processes", type=int, default=16, help="Lambda copies running at once")
    parser.add_argument("--throttle", type=float, default=0.1, help="share of emails SES refuses with Throttling")
    parser.add_argument("--send-rate", type=float, default=20.0,
                        help="emails a second per send-worker (production: SES rate / workers)")
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--only", choices=["clicks", "acks", "sends"], action="append")
    args = parser.parse_args(argv)
    set_env(args.endpoint, args.send_rate)
    rng = random.Random(args.seed)
    print(f"Load test (local): {args.people} people per scenario, {args.processes} copies at once, "
          f"{args.throttle:.0%} of emails throttled, seed {args.seed}")
    reset_tables()
    checks, stats = Checks(), {}
    with ProcessPoolExecutor(args.processes, initializer=init_worker,
                             initargs=(args.endpoint, args.throttle, args.seed, args.send_rate)) as pool:
        wanted = args.only or ["clicks", "acks", "sends"]
        if "clicks" in wanted:
            stats["clicks"] = scenario_clicks(pool, rng, args.people, checks)
        if "acks" in wanted:
            stats["acks"] = scenario_acks(pool, rng, args.people, checks)
        if "sends" in wanted:
            stats["sends"] = scenario_sends(pool, rng, args.people, checks, args.endpoint, args.throttle, args.seed,
                                            args.send_rate)
    for name, s in stats.items():
        print(f"  {name}: " + ", ".join(f"{k} {v}" for k, v in s.items()))
    ok = checks.report()
    print("RESULT: " + ("every check passed" if ok else "FAILED"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
