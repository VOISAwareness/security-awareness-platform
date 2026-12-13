"""Campaigns (d): points-engine, the Insights Lambdas and reference-api on the
V3 campaigns, campaign-outcome and events tables (CAMPAIGNS_MODEL=v3,
decisions M33-M36), the summaries on V3's stream, and the campaigns_model
switch's wiring.

The parity tests fill today's tables, run the copy script itself into V3,
answer the same questions in both modes and compare. Before the V3 run
today's campaign rows are deleted, so V3 cannot lean on them. moto's
in-memory DynamoDB and S3; nothing leaves the process. The wiring tests read
the .tf text.
"""
import importlib.util
import re
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer
from moto import mock_aws

from migration import copy_convert as cc
from shared import v3_campaigns as vc
from shared import v3_outcomes as vo

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
TF = ROOT / "infra" / "terraform"
REGION = "ap-south-1"
CTX = SimpleNamespace(aws_request_id="t")
ANA, BEN = "ana@x.example", "ben@x.example"
NOW = datetime(2026, 12, 5, 12, 0, tzinfo=UTC)
CAMPAIGNS = [
    {"campaignId": "CMP-1", "status": "SENT", "createdAt": "2026-12-01T09:00:00Z", "sentAt": "2026-12-01T09:05:00Z",
     "campaignTitle": "Payroll", "scenarioId": "SC-1", "createdBy": ANA, "approvedAt": "2026-12-01T08:00:00Z",
     "approvedBy": BEN, "landingPageContent": "<div>Oops</div>", "emailBody": "<p>Pay</p>", "trainingId": "TP-1"},
    {"campaignId": "CMP-T", "status": "SENT", "createdAt": "2026-12-02T09:00:00Z", "sentAt": "2026-12-02T09:05:00Z",
     "campaignTitle": "Dry run", "isTestCampaign": True, "scenarioId": "SC-2"},
    {"campaignId": "CMP-D", "status": "DRAFT", "createdAt": "2026-12-03T09:00:00Z", "campaignTitle": "Later",
     "createdBy": ANA, "ScenarioID": "SC-3"},
    # an old POC row: CampaignStatus only (the copy adds `status`, M33), PascalCase HTML
    {"campaignId": "CMP-OLD", "CampaignStatus": "Completed", "createdAt": "2026-10-01T09:00:00Z",
     "campaignName": "Mailbox quota", "EmailBody": "<p>Quota</p>", "createdBy": ANA},
]
RESULTS = [
    {"campaignId": "CMP-1", "recipientId": "R-ana", "recipientEmail": ANA, "department": "Finance",
     "sentAt": "2026-12-01T09:06:00Z", "sendStatus": "SENT", "clickedAt": "2026-12-01T10:00:00Z",
     "trackingToken": "tok-ana", "createdAt": "2026-12-01T09:05:30Z"},
    {"campaignId": "CMP-1", "recipientId": "R-ben", "recipientEmail": BEN, "department": "Legal",
     "sentAt": "2026-12-01T09:06:00Z", "sendStatus": "SENT", "reportedAt": "2026-12-01T09:30:00Z",
     "trackingToken": "tok-ben", "createdAt": "2026-12-01T09:05:30Z"},
    {"campaignId": "CMP-T", "recipientId": "R-ana", "recipientEmail": ANA, "sentAt": "2026-12-02T09:06:00Z",
     "sendStatus": "SENT", "trackingToken": "tok-t", "createdAt": "2026-12-02T09:05:30Z"},
    {"campaignId": "CMP-OLD", "recipientId": "R-ben", "recipientEmail": BEN, "sentAt": "2026-10-01T09:06:00Z",
     "sendStatus": "SENT", "trackingToken": "tok-old", "createdAt": "2026-10-01T09:05:30Z"},
]
ANNOUNCEMENT_ROW = {"campaignId": "ANR-1", "recipientId": "u-1", "recipientEmail": ANA, "kind": "ANNOUNCEMENT",
                    "sentAt": "2026-12-01T09:06:00Z", "trackingToken": "tok-ann", "createdAt": "2026-12-01T09:05:30Z"}
RULES = {"Opened": 0, "Clicked": -30, "Compromised": -50, "Reported": 80, "Trained": 30, "Evaluated": 30}
_ser = TypeSerializer()


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    for name in ("AWS_PROFILE", "CAMPAIGNS_MODEL", "PROGRESS_MODEL", "PEOPLE_MODEL", "TRAINING_MODEL",
                 "ANNOUNCEMENTS_MODEL"):
        monkeypatch.delenv(name, raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("CONTENT_BUCKET", "assets"), ("UPLOAD_BUCKET", "assets"),
                        ("SUMMARIES_TABLE", "t-insights-summaries"),
                        # other test files leave their own names behind
                        ("CAMPAIGNS_TABLE", "t-campaigns"), ("RECIPIENTS_TABLE", "t-recipients"),
                        ("EVENTS_TABLE", "t-events")):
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
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "N" if a == "points" else "S"}
                                      for a in sorted(attrs)],
                **({"GlobalSecondaryIndexes": [
                    {"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                     "KeySchema": [{"AttributeName": h, "KeyType": "HASH"},
                                   *([{"AttributeName": r, "KeyType": "RANGE"}] if r else [])]}
                    for n, h, r in gsis]} if gsis else {}))
        tokens = [("trackingToken-index", "trackingToken", None), ("sesMessageId-index", "sesMessageId", None)]
        make("t-campaigns", [("campaignId", "HASH")], [("status-index", "status", "createdAt")])
        make("t-v3-campaigns", [("campaignId", "HASH")], [("status-createdAt-index", "status", "createdAt")])
        make("t-recipients", [("campaignId", "HASH"), ("recipientId", "RANGE")],
             tokens + [("recipientEmail-index", "recipientEmail", None)])
        make("t-v3-campaign-outcome", [("campaignId", "HASH"), ("recipientEmail", "RANGE")],
             tokens + [("recipientEmail-sentAt-index", "recipientEmail", "sentAt")])
        make("t-events", [("campaignId", "HASH"), ("eventId", "RANGE")])
        make("t-v3-events", [("campaignId", "HASH"), ("eventId", "RANGE")])
        make("t-announcements", [("announcementId", "HASH")])
        make("t-points-ledger", [("owner", "HASH"), ("entryId", "RANGE")], [("board-points-index", "board", "points")])
        make("t-gamification-rules", [("EventOperation", "HASH")])
        make("t-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")])
        make("t-users", [("UserID", "HASH")], [("email-index", "UserEMailID", None)])
        make("t-insights-summaries", [("k", "HASH")])
        # where the copy puts the other tables this fixture fills
        make("t-v3-gamification-rules", [("scopeId", "HASH")])
        make("t-v3-points-ledger", [("userEmail", "HASH"), ("entryId", "RANGE")])
        make("t-v3-training-assignments", [("userEmail", "HASH"), ("assignmentId", "RANGE")])
        make("t-v3-master-user-database", [("userEmail", "HASH")])
        make("t-v3-training-paths", [("trainingPathId", "HASH")])
        make("t-v3-training-packages", [("packageId", "HASH")])
        make("t-v3-announcement-rollout", [("rolloutId", "HASH")])
        make("t-v3-announcement-outcome", [("rolloutId", "HASH"), ("recipientEmail", "RANGE")])
        for name, key in (("t-training-paths", "TrainingPathID"), ("t-training-packages", "PackageID"),
                          ("t-settings", "settingId"), ("t-v3-settings", "settingId")):
            make(name, [(key, "HASH")])
        for row in CAMPAIGNS:
            db.Table("t-campaigns").put_item(Item=row)
        for row in RESULTS + [ANNOUNCEMENT_ROW]:
            db.Table("t-recipients").put_item(Item=row)
        db.Table("t-announcements").put_item(Item={"announcementId": "ANR-1", "kind": "ROLLOUT",
                                                    "announcementAcknowledged": 25, "announcementCampaignTitle": "VPN"})
        for op, pts in RULES.items():
            db.Table("t-gamification-rules").put_item(Item={"EventOperation": op, "PointsAssigned": pts})
        for i, (email, name, dept) in enumerate(((ANA, "Ana", "Finance"), (BEN, "Ben", "Legal"))):
            db.Table("t-users").put_item(Item={"UserID": f"U{i}", "UserEMailID": email, "UserName": name,
                                               "Department": dept, "Country": "IN"})
        db.Table("t-training-paths").put_item(Item={"TrainingPathID": "TP-1", "TrainingPathName": "Phishing 101"})
        report = cc.Copier(boto3.client("dynamodb", region_name=REGION), db, s3, source_prefix="t",
                           target_prefix="t-v3", bucket="assets", clock=lambda: "2026-12-11T09:00:00.000Z").run()
        copied = {t["source"]: t for t in report["tables"]}
        assert {k: copied[k]["failed"] for k in ("campaigns", "recipients")} == {"campaigns": [], "recipients": []}
        yield SimpleNamespace(db=db, s3=s3, monkeypatch=monkeypatch)


def clear_today(env):
    """Today's campaign rows and their results gone (an announcement's row
    stays: it moves with its own switch), so V3 can't lean on them."""
    for row in CAMPAIGNS:
        env.db.Table("t-campaigns").delete_item(Key={"campaignId": row["campaignId"]})
    for row in RESULTS:
        env.db.Table("t-recipients").delete_item(Key={"campaignId": row["campaignId"], "recipientId": row["recipientId"]})


def empty(env, name, *keys):
    tbl = env.db.Table(name)
    for item in tbl.scan()["Items"]:
        tbl.delete_item(Key={k: item[k] for k in keys})


# --- the adapter: what read-only callers get ---------------------------------------

def test_a_projection_brings_status_added_and_html_none_never_reads_s3(env):
    class NoS3:
        def __getattr__(self, name):
            raise AssertionError(f"S3 was called: {name}")

    store = vc.V3Campaigns(dynamodb=env.db, s3=NoS3(), html="none")
    old = store.get_item(Key={"campaignId": "CMP-OLD"})["Item"]
    assert "status" not in old and "EmailBody" not in old and old["campaignName"] == "Mailbox quota"
    names = {"#s": "status", "#t": "campaignTitle", "#n": "campaignName", "#c": "campaignId"}
    rows = {r["campaignId"]: r for r in store.scan(ProjectionExpression="#c, #s, #t, #n",
                                                   ExpressionAttributeNames=names)["Items"]}
    assert "status" not in rows["CMP-OLD"] and rows["CMP-1"]["status"] == "SENT"
    assert all(vc.STATUS_ADDED not in r for r in rows.values())
    # the raw V3 row does have the status the copy gave it
    assert env.db.Table("t-v3-campaigns").get_item(Key={"campaignId": "CMP-OLD"})["Item"]["status"]
    page = store.query(IndexName="status-index", KeyConditionExpression=Key("status").eq("SENT"))["Items"]
    assert {r["campaignId"] for r in page} == {"CMP-1", "CMP-T"} and all("emailBody" not in r for r in page)


# --- points-engine ------------------------------------------------------------------

_seq = iter(range(1, 100_000))


def record(event_type, campaign="CMP-1", recipient="R-ana", email=None):
    image = {"campaignId": campaign, "eventId": f"EVT-{next(_seq)}", "recipientId": recipient,
             "eventType": event_type, "eventTimestamp": "2026-12-01T10:00:00Z"}
    if email:
        image["recipientEmail"] = email
    return {"eventName": "INSERT", "dynamodb": {"SequenceNumber": str(next(_seq)),
                                                "NewImage": {k: _ser.serialize(v) for k, v in image.items()}}}


def engine_of(env):
    engine = load("points_engine_campaigns", BACKEND / "points-engine" / "lambda_function.py")
    engine.dynamodb, engine.client = env.db, env.db.meta.client
    return engine


def ledger(env):
    rows = env.db.Table("t-points-ledger").scan()["Items"]
    return sorted(({k: v for k, v in r.items() if k not in ("createdAt", "updatedAt", "sourceEventId")} for r in rows),
                  key=lambda r: (r["owner"], r["entryId"]))


def engine_script(env, engine, v3):
    """The same presses; in V3 each event names its person by email, as every
    V3 writer does (M35)."""
    engine._rules.update(at=0.0, points={})
    mail = (lambda e: e) if v3 else (lambda e: None)
    out = []
    for label, rec in (("ana clicks", record("CLICK", email=mail(ANA))),
                       ("ana clicks again", record("CLICK", email=mail(ANA))),
                       ("ben reports", record("REPORT", recipient="R-ben", email=mail("Ben@X.example"))),
                       ("old POC campaign", record("CLICK", campaign="CMP-OLD", recipient="R-ben", email=mail(BEN))),
                       ("test campaign", record("CLICK", campaign="CMP-T", email=mail(ANA))),
                       ("no such campaign", record("CLICK", campaign="CMP-GONE", email=mail(ANA))),
                       ("nobody", record("CLICK", recipient="R-nobody", email=mail("nobody@x.example"))),
                       ("acknowledged", record("ACKNOWLEDGED", campaign="ANR-1", recipient="u-1", email=mail(ANA)))):
        out.append((label, engine.lambda_handler({"Records": [rec]}, CTX)))
    out.append(("ledger", ledger(env)))
    return out


def test_points_engine_scores_the_same_from_v3(env):
    engine = engine_of(env)
    today = engine_script(env, engine, v3=False)
    empty(env, "t-points-ledger", "owner", "entryId")
    clear_today(env)
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    v3 = engine_script(env, engine, v3=True)
    entries = {(r["owner"], r["entryId"]): r["delta"] for r in today[-1][1] if r["entryId"] != "TOTAL"}
    assert entries[(ANA, "E#CMP-1#Clicked")] == -30 and entries[(BEN, "E#CMP-1#Reported")] == 80
    assert entries[(BEN, "E#CMP-OLD#Clicked")] == -30 and entries[(ANA, "E#ANR-1#Acknowledged")] == 25
    assert not any(k[1].startswith("E#CMP-T") for k in entries)
    assert v3 == today


def test_points_engine_v3_drains_an_event_written_before_the_switch(env):
    """Today's stream, drained after the flip: no email on the event, so the
    person comes from today's row by recipientId (it is still there)."""
    engine = engine_of(env)
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    engine.lambda_handler({"Records": [record("CLICK")]}, CTX)
    assert [(r["owner"], r["entryId"]) for r in ledger(env) if r["entryId"] != "TOTAL"] == [(ANA, "E#CMP-1#Clicked")]


def test_points_engine_v3_skips_an_event_whose_email_and_id_disagree(env):
    engine = engine_of(env)
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    engine.lambda_handler({"Records": [record("CLICK", recipient="R-ben", email=ANA)]}, CTX)
    assert ledger(env) == []


# --- Insights ------------------------------------------------------------------------

def insights_of(env):
    insights = load("insights_api_campaigns", BACKEND / "insights-api" / "lambda_function.py")
    insights.dynamodb = env.db
    return insights


def insights_answers(insights):
    data = insights.load(now=NOW)
    # V3's rows come without HTML (html="none"): nothing in Insights reads it
    sent = [{k: v for k, v in c.items() if k not in vc.HTML_KEYS} for c in data["sent"]]
    return (data["items"], sent, {k: sorted(v, key=lambda x: x["campaignId"]) for k, v in data["received"].items()},
            sorted(c["campaignId"] for c in insights.live_campaigns(NOW)),
            insights.campaign_outcomes("CMP-1", set()))


def test_insights_reads_the_same_from_v3(env):
    insights = insights_of(env)
    today = insights_answers(insights)
    clear_today(env)
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    v3 = insights_answers(insights)
    assert [x["campaign"]["id"] for x in today[0]] == ["CMP-1"] and today[3] == ["CMP-1"]
    assert {x["email"] for x in today[4]} == {ANA, BEN}
    assert v3 == today
    # without the backfill marker the builder reads the results table: V3's now
    assert sorted((r["campaignId"], r["recipientEmail"]) for r in insights.recipient_rows()) == \
        sorted((r["campaignId"], r["recipientEmail"]) for r in RESULTS)


def stream(name, keys, image=None):
    data = {"Keys": {k: _ser.serialize(v) for k, v in keys.items()}}
    if image is not None:
        data["NewImage"] = {k: _ser.serialize(v) for k, v in image.items()}
    return {"eventName": name, "dynamodb": data}


def test_summaries_on_the_v3_stream_are_keyed_by_email(env):
    insights = insights_of(env)
    summaries = env.db.Table("t-insights-summaries")
    row = {**RESULTS[0], "recipientEmail": ANA, "version": 3, "migratedAt": "x"}
    v3_keys = {"campaignId": "CMP-1", "recipientEmail": ANA}
    today_keys = {"campaignId": "CMP-1", "recipientId": "R-ana"}

    # today's mode: a V3 record is left alone
    assert insights.summarise_handler({"Records": [stream("INSERT", v3_keys, row)]}, CTX) == {"put": 0, "deleted": 0}
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    # V3: today's stream draining is left alone; V3's own records are mirrored
    assert insights.summarise_handler({"Records": [stream("MODIFY", today_keys, RESULTS[0])]}, CTX) == \
        {"put": 0, "deleted": 0}
    assert summaries.scan()["Items"] == []
    insights.summarise_handler({"Records": [stream("INSERT", v3_keys, row)]}, CTX)
    item = summaries.get_item(Key={"k": f"CMP-1#{ANA}"})["Item"]
    assert item["recipientId"] == "R-ana" and item["clickedAt"] == RESULTS[0]["clickedAt"]
    assert "trackingToken" not in item and "version" not in item
    # a REMOVE on V3's stream carries the keys only (NEW_IMAGE): enough to find it
    assert insights.summarise_handler({"Records": [stream("REMOVE", v3_keys)]}, CTX) == {"put": 0, "deleted": 1}
    assert summaries.scan()["Items"] == []


def test_backfill_v3_rebuilds_the_summaries_by_email(env):
    insights = insights_of(env)
    backfill = load("backfill_insights_summaries", BACKEND / "seed-data" / "backfill_insights_summaries.py")
    summaries, outcomes = env.db.Table("t-insights-summaries"), env.db.Table("t-v3-campaign-outcome")
    for row in RESULTS:  # what today's backfill and stream left
        summaries.put_item(Item=insights.summary_of(row))
    summaries.put_item(Item={"k": backfill.READY_KEY, "at": "x", "rows": 4})
    with pytest.raises(SystemExit, match="marker"):
        backfill.run(outcomes, summaries, write=True, v3=True)
    assert len(summaries.scan()["Items"]) == 5  # nothing touched
    assert backfill.run(outcomes, summaries, write=False, v3=True)["pruned"] == 4  # the dry run counts
    summaries.delete_item(Key={"k": backfill.READY_KEY})
    assert backfill.run(outcomes, summaries, write=True, v3=True) == {"rows": 4, "created": 4, "kept": 0, "pruned": 4}
    keys = sorted(i["k"] for i in summaries.scan()["Items"])
    assert keys == sorted([backfill.READY_KEY] + [f"{r['campaignId']}#{r['recipientEmail']}" for r in RESULTS])
    # the same key the Lambda uses in V3
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    assert insights.summary_of({**RESULTS[0], "recipientEmail": "Ana@X.example"})["k"] == backfill.key_of(RESULTS[0], v3=True)
    # Insights built from V3's summaries is Insights built from V3's results
    built_from_summaries = insights.load(now=NOW)["items"]
    summaries.delete_item(Key={"k": backfill.READY_KEY})
    assert insights.load(now=NOW)["items"] == built_from_summaries


def test_backfill_v3_run_again_keeps_what_the_stream_wrote(env):
    backfill = load("backfill_insights_summaries", BACKEND / "seed-data" / "backfill_insights_summaries.py")
    summaries, outcomes = env.db.Table("t-insights-summaries"), env.db.Table("t-v3-campaign-outcome")
    newer = {**backfill.summary_of(RESULTS[1], v3=True), "clickedAt": "2026-12-04T00:00:00Z"}
    summaries.put_item(Item=newer)
    assert backfill.run(outcomes, summaries, write=True, v3=True) == {"rows": 4, "created": 3, "kept": 1, "pruned": 0}
    assert summaries.get_item(Key={"k": newer["k"]})["Item"]["clickedAt"] == "2026-12-04T00:00:00Z"


# --- reference-api ------------------------------------------------------------------

def ref_of(env):
    ref = load("reference_api_campaigns", BACKEND / "reference-api" / "lambda_function.py")
    ref.dynamodb = env.db
    return ref


def ref_answers(ref):
    ref._notify_cache.clear()
    rows = [{"owner": ANA, "assignmentId": "A-1", "TrainingPathID": "TP-1", "campaignId": "CMP-1"},
            {"owner": BEN, "assignmentId": "A-2", "TrainingPathID": "TP-1", "campaignId": "CMP-OLD"},
            {"owner": BEN, "assignmentId": "A-3", "TrainingPathID": "TP-1"}]
    return (ref.load_campaign_refs(),
            [r["campaignTitle"] for r in ref.enrich_assignments(rows)],
            sorted(ref.campaign_rows(), key=lambda r: r["campaignId"]),
            ref.campaign_notes(ref.campaign_rows(), ANA, "Admin", NOW.timestamp(), {}))


def test_reference_api_reads_the_same_from_v3(env):
    ref = ref_of(env)
    today = ref_answers(ref)
    clear_today(env)
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    v3 = ref_answers(ref)
    assert today[1] == ["Payroll", "Mailbox quota", ""]
    assert {r["campaignId"] for r in today[2]} == {c["campaignId"] for c in CAMPAIGNS}
    assert "status" not in next(r for r in today[2] if r["campaignId"] == "CMP-OLD")
    assert today[3]
    assert v3 == today


def test_reference_api_training_events_name_the_person_in_v3(env):
    ref = ref_of(env)
    row = {"owner": ANA, "campaignId": "CMP-1", "recipientId": "R-ana", "assignmentId": "A-1"}
    ref.record_training_event(row, "TRAINED", "2026-12-04T10:00:00Z")
    today = env.db.Table("t-events").scan()["Items"]
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    ref.record_training_event(row, "TRAINED", "2026-12-04T10:00:00Z")
    ref.record_training_event(row, "TRAINED", "2026-12-04T11:00:00Z")  # once only
    v3 = env.db.Table("t-v3-events").scan()["Items"]
    assert [e["recipientEmail"] for e in v3] == [ANA]
    assert [{k: v for k, v in e.items() if k != "recipientEmail"} for e in v3] == today
    assert len(env.db.Table("t-events").scan()["Items"]) == 1  # today's table untouched in V3


def test_a_training_event_from_v3_scores_in_points_engine(env):
    """reference-api's TRAINED event, on V3's stream, finds the person by the
    email it carries."""
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    clear_today(env)
    ref, engine = ref_of(env), engine_of(env)
    ref.record_training_event({"owner": ANA, "campaignId": "CMP-1", "recipientId": "R-ana"}, "TRAINED", "2026-12-04T10:00:00Z")
    event = env.db.Table("t-v3-events").scan()["Items"][0]
    engine.lambda_handler({"Records": [{"eventName": "INSERT", "dynamodb": {
        "NewImage": {k: _ser.serialize(v) for k, v in event.items()}}}]}, CTX)
    assert [(r["owner"], r["entryId"], r["delta"]) for r in ledger(env) if r["entryId"] != "TOTAL"] == \
        [(ANA, "E#CMP-1#Trained", 30)]


# --- the switch's wiring ------------------------------------------------------------

LAMBDAS_ON_THE_SWITCH = {
    "legacy_lambdas.tf": 5,  # approval, campaign-reader, email-sender, report-event, tracking
    "campaigns_api.tf": 1, "send_queue.tf": 1, "campaign_scheduler.tf": 1, "tracking_queue.tf": 1,
    "report_pull.tf": 1, "points_engine.tf": 1, "insights_api.tf": 1, "insights_builder.tf": 1,
    "insights_summaries.tf": 1, "reference_api.tf": 1,
}


def test_every_campaign_lambda_is_on_the_switch():
    for name, count in LAMBDAS_ON_THE_SWITCH.items():
        assert (TF / name).read_text().count("local.campaigns_v3_env") == count, name
    tables = (TF / "v3_tables.tf").read_text()
    block = re.search(r"campaigns_v3_env = var.campaigns_model == \"v3\" \? \{(.*?)\} : \{\}", tables, re.S).group(1)
    assert re.findall(r"(\w+)\s+=", block) == ["CAMPAIGNS_MODEL", "V3_TABLE_PREFIX", "CONTENT_BUCKET"]
    ref = (TF / "reference_api.tf").read_text()
    assert 'var.campaigns_model != "v3" || var.v3_tables' in ref
    assert 'var.campaigns_model != "v3" || var.campaigns_v3_streams' in ref
    assert "!var.campaigns_v3_streams || var.v3_tables" in ref


def test_the_v3_triggers_sit_beside_todays_and_start_at_latest():
    for name, resource, table in (("points_engine.tf", "points_engine_v3", "events"),
                                  ("insights_summaries.tf", "insights_summarise_v3", "campaign-outcome")):
        text = (TF / name).read_text()
        block = re.search(rf'resource "aws_lambda_event_source_mapping" "{resource}" \{{(.*?)\n\}}', text, re.S).group(1)
        assert "count             = var.campaigns_v3_streams ? 1 : 0" in block or \
            "count                              = var.campaigns_v3_streams ? 1 : 0" in block
        assert f'aws_dynamodb_table.v3["{table}"].stream_arn' in block
        assert 'starting_position                  = "LATEST"' in block or 'starting_position = "LATEST"' in block
        # today's trigger is still there, to drain
        old = resource.removesuffix("_v3")
        assert f'resource "aws_lambda_event_source_mapping" "{old}"' in text
        grants = (TF / ("insights_api.tf" if table == "campaign-outcome" else name)).read_text()
        assert f'lookup(local.v3_table_arns, "{table}", "")}}/stream/*' in grants


def test_the_modules_are_bundled_where_the_switch_needs_them():
    for name in ("points_engine.tf", "insights_api.tf", "reference_api.tf"):
        text = (TF / name).read_text()
        for module in ("v3_campaigns.py", "v3_outcomes.py", "vshield_data.py"):
            assert f'filename = "{module}"' in text, (name, module)


def test_the_v3_reads_are_granted():
    engine = (TF / "points_engine.tf").read_text()
    assert 'lookup(local.v3_table_arns, "campaigns", "")' in engine
    assert 'lookup(local.v3_table_arns, "campaign-outcome", "")' in engine
    insights = (TF / "insights_api.tf").read_text()
    assert '"${lookup(local.v3_table_arns, "campaigns", "")}/index/status-createdAt-index"' in insights
    assert 'lookup(local.v3_table_arns, "campaign-outcome", "")' in insights


def test_outcomes_key_lower_cases_like_the_copy():
    assert vo.key("CMP-1", " Ana@X.example ") == {"campaignId": "CMP-1", "recipientEmail": ANA}


def test_reference_api_never_reads_a_campaigns_html(env):
    """It shows a title and a status, never HTML: no S3 read per campaign."""
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    ref = ref_of(env)
    assert ref.table("campaigns").html == "none"
    assert ref.table("events").name == "t-v3-events"
    assert ref.table("recipients").name == "t-recipients"  # announcements' rows stay with their own switch
