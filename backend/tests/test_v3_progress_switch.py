"""Progress (b): tracking, tracking-worker and points-engine on the V3
assignments, ledger and rules (PROGRESS_MODEL=v3, decisions M31, M32), and the
progress_model switch's wiring.

The parity tests make the same writes in both modes and read the results back
in today's shape. moto's in-memory DynamoDB; nothing leaves the process. The
wiring tests read the .tf text.
"""
import importlib.util
import re
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from boto3.dynamodb.types import TypeSerializer
from moto import mock_aws

from shared import v3_progress as vp

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
TF = ROOT / "infra" / "terraform"
WORKFLOW = (ROOT / ".github" / "workflows" / "deploy-lambda.yml").read_text()
REGION = "ap-south-1"
ANA, BEN = "ana@x.example", "ben@x.example"
RULES = [{"EventOperation": e, "PointsAssigned": p, "LastModifiedOn": "1-Dec-26", "ModifiedBy": "admin@x.example"}
         for e, p in (("Opened", 0), ("Clicked", -25), ("Compromised", -50), ("Reported", 90))]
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
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("RECIPIENTS_TABLE", "t-recipients"), ("EVENTS_TABLE", "t-events"),
                        ("TRACKING_TOKEN_INDEX", "trackingToken-index")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

        def make(name, *keys):
            db.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"), strict=False)],
                            AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in keys])
        make("t-points-ledger", "owner", "entryId")
        make("t-v3-points-ledger", "userEmail", "entryId")
        make("t-training-assignments", "owner", "assignmentId")
        make("t-v3-training-assignments", "userEmail", "assignmentId")
        make("t-gamification-rules", "EventOperation")
        make("t-v3-gamification-rules", "scopeId")
        make("t-recipients", "campaignId", "recipientId")
        make("t-campaigns", "campaignId")
        make("t-announcements", "announcementId")
        db.create_table(TableName="t-users", BillingMode="PAY_PER_REQUEST",
                        KeySchema=[{"AttributeName": "UserID", "KeyType": "HASH"}],
                        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ("UserID", "UserEMailID")],
                        GlobalSecondaryIndexes=[{"IndexName": "email-index", "Projection": {"ProjectionType": "ALL"},
                                                 "KeySchema": [{"AttributeName": "UserEMailID", "KeyType": "HASH"}]}])
        for row in RULES:
            db.Table("t-gamification-rules").put_item(Item=row)
        points, legacy = vp.rules_to_v3(RULES)
        db.Table("t-v3-gamification-rules").put_item(Item={"scopeId": "DEFAULT", **points, "legacyRules": legacy,
                                                           "version": 1})
        db.Table("t-campaigns").put_item(Item={"campaignId": "CMP-1", "campaignTitle": "Invoice"})
        db.Table("t-campaigns").put_item(Item={"campaignId": "CMP-T", "campaignTitle": "Dry", "isTestCampaign": True})
        for cid in ("CMP-1", "CMP-T"):
            db.Table("t-recipients").put_item(Item={"campaignId": cid, "recipientId": "R-ana", "recipientEmail": "Ana@X.example"})
            db.Table("t-recipients").put_item(Item={"campaignId": cid, "recipientId": "R-ben", "recipientEmail": BEN})
        engine = load("points_engine_progress", BACKEND / "points-engine" / "lambda_function.py")
        tracking = load("tracking_progress", BACKEND / "tracking" / "lambda_function.py")
        engine.dynamodb, engine.client = db, db.meta.client
        tracking.dynamodb = db
        tracking.assignments_table = db.Table("t-training-assignments")
        tracking.users_table = db.Table("t-users")
        yield SimpleNamespace(db=db, engine=engine, tracking=tracking)


_seq = iter(range(1, 10_000))


def record(event_type, campaign="CMP-1", recipient="R-ana", at="2026-12-01T09:00:00Z"):
    image = {"campaignId": campaign, "eventId": f"EVT-{next(_seq)}", "recipientId": recipient,
             "eventType": event_type, "eventTimestamp": at}
    return {"eventName": "INSERT", "dynamodb": {"SequenceNumber": str(next(_seq)),
                                                "NewImage": {k: _ser.serialize(v) for k, v in image.items()}}}


def ledger(env, owner):
    """A person's ledger rows in today's shape, wherever this mode keeps them."""
    if env.engine.progress_v3():
        items = env.db.Table("t-v3-points-ledger").query(KeyConditionExpression=Key("userEmail").eq(owner))["Items"]
        items = [vp.to_legacy("points-ledger", i) for i in items]
    else:
        items = env.db.Table("t-points-ledger").query(KeyConditionExpression=Key("owner").eq(owner))["Items"]
    return {i["entryId"]: {k: v for k, v in i.items() if k not in ("createdAt", "updatedAt", "sourceEventId")} for i in items}


def engine_script(env):
    env.engine._rules.update(at=0.0, points={})
    out = []
    for label, records in (("click", [record("CLICK")]), ("click again", [record("CLICK")]),
                           ("report", [record("REPORT")]), ("ben clicks", [record("CLICK", recipient="R-ben")]),
                           ("test campaign", [record("CLICK", campaign="CMP-T")]), ("not scored", [record("DELIVERY")])):
        out.append((label, env.engine.lambda_handler({"Records": records}, SimpleNamespace(aws_request_id="t"))))
    out.append(("ana", ledger(env, ANA)))
    out.append(("ben", ledger(env, BEN)))
    out.append(("rules", env.engine.rule_points(force=True)))
    return out


def test_points_engine_scores_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("PROGRESS_MODEL", raising=False)
    today = engine_script(env)
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    v3 = engine_script(env)
    got = dict(today)
    assert got["ana"]["TOTAL"]["points"] == 65 and got["ben"]["TOTAL"]["points"] == -25 and got["rules"]["Reported"] == 90
    assert v3 == today


def test_points_engine_v3_moves_the_version_on_and_reads_the_v3_rules(env, monkeypatch):
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    env.db.Table("t-v3-gamification-rules").update_item(Key={"scopeId": "DEFAULT"},
                                                        UpdateExpression="SET clicked = :p", ExpressionAttributeValues={":p": -5})
    env.engine._rules.update(at=0.0, points={})
    env.engine.lambda_handler({"Records": [record("CLICK"), record("REPORT")]}, SimpleNamespace(aws_request_id="t"))
    total = env.db.Table("t-v3-points-ledger").get_item(Key={"userEmail": ANA, "entryId": "TOTAL"})["Item"]
    assert total["points"] == 85 and total["version"] == 2 and total["board"] == "GLOBAL" and "owner" not in total
    entry = env.db.Table("t-v3-points-ledger").get_item(Key={"userEmail": ANA, "entryId": "E#CMP-1#Clicked"})["Item"]
    assert entry["version"] == 1 and entry["delta"] == -5
    assert env.db.Table("t-points-ledger").scan()["Count"] == 0  # today's ledger untouched


def tracking_script(env):
    t, out = env.tracking, []
    t.put_assignment(ANA, "A#2026-12-01T09:00:00Z#TP-1", "TP-1", "CMP-1", {"recipientId": "R-ana"},
                     {"Department": "Finance", "Country": "IN"}, "2026-12-01T09:00:00Z", 1765184400)
    t.put_assignment(ANA, "A#2026-12-01T09:00:00Z#TP-1", "TP-9", "CMP-1", {"recipientId": "R-ana"}, {},
                     "2026-12-01T09:00:00Z", 1765184400)  # a repeat finds it there and leaves it
    t.put_assignment_row({"owner": BEN, "assignmentId": "A#x#TP-2", "TrainingPathID": "TP-2", "source": "ASSIGNED",
                          "announcementId": "ANR-1", "mandatory": True, "videosWatched": [], "attemptCount": 0})
    out.append(("ana", t.assignments_of(ANA)))
    out.append(("ben", t.assignments_of(BEN)))
    out.append(("nobody", t.assignments_of("nobody@x.example")))
    return out


def test_tracking_assigns_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("PROGRESS_MODEL", raising=False)
    today = tracking_script(env)
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    v3 = tracking_script(env)
    assert dict(today)["ana"][0]["TrainingPathID"] == "TP-1" and dict(today)["ben"][0]["mandatory"] is True
    assert v3 == today
    row = env.db.Table("t-v3-training-assignments").get_item(
        Key={"userEmail": ANA, "assignmentId": "A#2026-12-01T09:00:00Z#TP-1"})["Item"]
    assert row["trainingPathId"] == "TP-1" and row["version"] == 1 and "owner" not in row


# --- the switch's wiring ------------------------------------------------------------------

GROUP = {
    "reference-api": ("reference_api.tf", "reference-api"),
    "campaigns-api": ("campaigns_api.tf", "campaigns-api"),
    "tracking": ("legacy_lambdas.tf", "tracking"),
    "tracking-worker": ("tracking_queue.tf", "tracking"),
    "points-engine": ("points_engine.tf", "points-engine"),
    "insights-api": ("insights_api.tf", "insights-api"),
    "insights-builder": ("insights_builder.tf", "insights-api"),
    "insights-summarise": ("insights_summaries.tf", "insights-api"),
}


def tf(name):
    return (TF / name).read_text()


def test_the_switch_adds_the_v3_environment_only_when_on():
    tables = tf("v3_tables.tf")
    block = tables[tables.index("progress_v3_env = "):].split("} : {}")[0]
    assert 'var.progress_model == "v3" ? {' in block and re.search(r'PROGRESS_MODEL\s*=\s*"v3"', block)


def test_every_lambda_of_the_group_gets_the_switch_and_reads_it():
    for fn, (name, code) in GROUP.items():
        assert "local.progress_v3_env" in tf(name), fn
        assert "PROGRESS_MODEL" in (BACKEND / code / "lambda_function.py").read_text(), fn


def test_every_lambda_ships_the_modules_its_v3_code_imports():
    for name in ("reference_api.tf", "insights_api.tf", "points_engine.tf", "tracking_queue.tf"):
        text = tf(name)
        assert 'filename = "v3_progress.py"' in text and 'filename = "vshield_data.py"' in text, name
    assert 'filename = "vshield_data.py"' in tf("campaigns_api.tf")  # campaigns-api needs only the table names
    block = WORKFLOW[WORKFLOW.index('if [ "$fn" = tracking ]'):]
    block = block[:block.index("fi")]
    assert "backend/shared/v3_progress.py" in block


def test_the_switch_needs_the_tables_and_defaults_to_off():
    assert re.search(r'var\.progress_model != "v3" \|\| var\.v3_tables', tf("reference_api.tf"))
    variables = tf("variables.tf")
    block = variables[variables.index('variable "progress_model"'):]
    block = block[:block.index("\n}\n")]
    assert 'default     = ""' in block and 'contains(["", "v3"], var.progress_model)' in block
    assert re.search(r'^progress_model\s*=\s*"(v3|)"', (TF / "environments" / "free.tfvars").read_text(), re.M)


def test_v3_grants_exist_only_with_the_tables():
    for name, table in (("points_engine.tf", "points-ledger"), ("tracking_landing_page.tf", "training-assignments"),
                        ("tracking_queue.tf", "training-assignments"), ("campaigns_api.tf", "training-assignments"),
                        ("insights_api.tf", "gamification-rules")):
        text = tf(name)
        assert "s if var.v3_tables]" in text and f'lookup(local.v3_table_arns, "{table}", "")' in text, name


def click_script(env):
    """A click on a campaign with training: assigned once; not again while the
    person has that path unfinished; a test campaign assigns nothing."""
    t, db, out = env.tracking, env.db, []
    db.Table("t-campaigns").put_item(Item={"campaignId": "CMP-P", "campaignTitle": "With training", "trainingId": "TP-1"})
    for rid in ("R-1", "R-2"):
        db.Table("t-recipients").put_item(Item={"campaignId": "CMP-P", "recipientId": rid, "recipientEmail": BEN})
    out.append(("first click", t.assign_training("CMP-P", {"recipientId": "R-1", "recipientEmail": BEN},
                                                 "2026-12-02T09:00:00Z")))
    out.append(("second row, path unfinished", t.assign_training("CMP-P", {"recipientId": "R-2", "recipientEmail": BEN},
                                                                 "2026-12-02T10:00:00Z")))
    out.append(("ben", [{k: v for k, v in a.items() if k != "dueAt"} for a in t.assignments_of(BEN)]))
    return out


def test_a_click_assigns_training_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("PROGRESS_MODEL", raising=False)
    today = click_script(env)
    for rid in ("R-1", "R-2"):  # the claims on the recipient rows go, so V3 starts the same
        env.db.Table("t-recipients").update_item(Key={"campaignId": "CMP-P", "recipientId": rid},
                                                 UpdateExpression="REMOVE trainingAssignmentId")
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    v3 = click_script(env)
    got = dict(today)
    assert got["first click"] and got["second row, path unfinished"] is None and len(got["ben"]) == 1
    assert v3 == today
