"""Training assignments, the points ledger and the gamification rules on the
V3 tables (PROGRESS_MODEL=v3, decisions M31, M32): reference-api,
campaigns-api and insights-api.

The parity test fills today's tables, runs the copy script itself into the V3
tables, then asks the same questions (and makes the same changes) in both
modes and compares every answer. moto's in-memory DynamoDB; nothing leaves
the process.
"""
import importlib.util
import json
import re
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc
from shared import v3_progress as vp

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
ANA, BEN, CAT = "ana@x.example", "ben@x.example", "cat@x.example"
RULES = [{"EventOperation": e, "PointsAssigned": p, "LastModifiedOn": "1-Dec-26", "ModifiedBy": "admin@x.example"}
         for e, p in (("Opened", 0), ("Clicked", -30), ("Compromised", -50), ("Reported", 90), ("Acknowledged", 10),
                      ("Trained", 20))]
LEDGER = [
    {"owner": ANA, "entryId": "TOTAL", "points": 80, "entries": 1, "updatedAt": "2026-12-01T10:00:00Z", "board": "GLOBAL"},
    {"owner": ANA, "entryId": "E#CMP-1#REPORTED", "rule": "Reported", "delta": 80, "campaignId": "CMP-1",
     "campaignName": "Invoice", "recipientId": "R-1", "sourceEventId": "EV-1", "at": "2026-12-01T10:00:00Z",
     "createdAt": "2026-12-01T10:00:01Z"},
    {"owner": BEN, "entryId": "TOTAL", "points": -30, "entries": 1, "updatedAt": "2026-12-01T11:00:00Z", "board": "GLOBAL"},
    {"owner": BEN, "entryId": "E#CMP-1#CLICKED", "rule": "Clicked", "delta": -30, "campaignId": "CMP-1",
     "campaignName": "Invoice", "recipientId": "R-2", "sourceEventId": "EV-2", "at": "2026-12-01T11:00:00Z",
     "createdAt": "2026-12-01T11:00:01Z"},
]
ASSIGNMENTS = [
    {"owner": BEN, "assignmentId": "A#2026-12-01T11:00:00Z#TP-1", "TrainingPathID": "TP-1", "source": "ASSIGNED",
     "campaignId": "CMP-1", "recipientId": "R-2", "department": "Legal", "country": "IN",
     "assignedAt": "2026-12-01T11:00:00Z", "dueAt": "2026-12-15T11:00:00Z", "status": "COMPLETED",
     "videosWatched": ["TV-1"], "attemptCount": 1, "quizPassed": True, "quizScore": 100,
     "completedAt": "2026-12-02T09:00:00Z"},
    {"owner": CAT, "assignmentId": "A#2026-12-01T12:00:00Z#TP-1", "TrainingPathID": "TP-1", "source": "VOLUNTARY",
     "assignedAt": "2026-12-01T12:00:00Z", "status": "IN_PROGRESS", "videosWatched": [], "attemptCount": 0},
]
PATH = {"TrainingPathID": "TP-1", "TrainingPathName": "Basics", "status": "Published",
        "TrainingVideoAttached": ["TV-1"], "TrainingQuizAttached": ["TQ-1"]}
QUIZ = {"TrainingQuizID": "TQ-1", "TrainingQuizName": "Q", "TrainingCompletionThreshold": 50,
        "QuizData": {"q1": {"Question": "Real?", "option1": "Yes", "option2": "No", "Answer": "option2"}}}


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- the mapping ------------------------------------------------------------------------

@pytest.mark.parametrize("table,row", [("training-assignments", r) for r in ASSIGNMENTS] +
                         [("points-ledger", r) for r in LEDGER])
def test_the_copy_and_the_lambdas_map_a_row_the_same_way(table, row):
    assert cc.OWNED_RENAMES == vp.RENAMES
    assert cc.owned_v3(table, row) == vp.to_v3(table, row)
    copied = cc.owned_outs(table, vp.SECOND_KEY[table])(row, "2026-12-11T09:00:00.000Z")[0].item
    assert vp.to_legacy(table, copied) == row  # every field of today's row, nothing of V3's
    assert copied["version"] == cc.COPY_VERSION and "modifiedAt" not in copied and "createdBy" not in copied
    assert "owner" not in copied and copied["userEmail"] == row["owner"]


def test_rules_come_back_as_today_s_rows():
    points, legacy = vp.rules_to_v3(RULES + [{"EventOperation": "Junk", "PointsAssigned": "x"}])
    item = {"scopeId": "DEFAULT", **points, vp.LEGACY_RULES: legacy}
    assert vp.rules_to_legacy(item) == RULES
    assert vp.rule_column(item, "Clicked") == "clicked" and vp.rule_column(item, "Nope") is None


# --- the Lambdas, both ways -------------------------------------------------------------

@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("UPLOAD_BUCKET", "assets")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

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
        make("t-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")],
             [("path-assignedAt-index", "TrainingPathID", "assignedAt")])
        make("t-v3-training-assignments", [("userEmail", "HASH"), ("assignmentId", "RANGE")],
             [("path-assignedAt-index", "trainingPathId", "assignedAt")])
        make("t-points-ledger", [("owner", "HASH"), ("entryId", "RANGE")], [("board-points-index", "board", "points")])
        make("t-v3-points-ledger", [("userEmail", "HASH"), ("entryId", "RANGE")], [("board-points-index", "board", "points")])
        make("t-gamification-rules", [("EventOperation", "HASH")])
        make("t-v3-gamification-rules", [("scopeId", "HASH")])
        make("t-v3-settings", [("settingId", "HASH")])
        make("t-users", [("UserID", "HASH")], [("email-index", "UserEMailID", None)])
        for name, key in (("t-training-paths", "TrainingPathID"), ("t-training-quizzes", "TrainingQuizID"),
                          ("t-training-packages", "PackageID"), ("t-campaigns", "campaignId"), ("t-settings", "settingId")):
            make(name, [(key, "HASH")])
        make("t-events", [("campaignId", "HASH"), ("eventId", "RANGE")])
        for row in RULES:
            db.Table("t-gamification-rules").put_item(Item=row)
        for row in LEDGER:
            db.Table("t-points-ledger").put_item(Item=row)
        for row in ASSIGNMENTS:
            db.Table("t-training-assignments").put_item(Item=row)
        for i, (email, name, dept) in enumerate(((ANA, "Ana", "Finance"), (BEN, "Ben", "Legal"), (CAT, "Cat", "IT"))):
            db.Table("t-users").put_item(Item={"UserID": f"U{i}", "UserEMailID": email, "UserName": name,
                                               "Department": dept, "Country": "IN"})
        db.Table("t-training-paths").put_item(Item=PATH)
        db.Table("t-training-quizzes").put_item(Item=QUIZ)
        db.Table("t-campaigns").put_item(Item={"campaignId": "CMP-1", "campaignTitle": "Invoice"})
        # the V3 tables as the copy script fills them
        report = cc.Copier(boto3.client("dynamodb", region_name=REGION), db, boto3.client("s3", region_name=REGION),
                           source_prefix="t", target_prefix="t-v3", bucket="assets",
                           clock=lambda: "2026-12-11T09:00:00.000Z").run()
        copied = {t["source"]: t for t in report["tables"]}
        assert {k: copied[k]["failed"] for k in ("training-assignments", "points-ledger", "gamification-rules")} == \
            {"training-assignments": [], "points-ledger": [], "gamification-rules": []}
        ref = load("reference_api_progress", BACKEND / "reference-api" / "lambda_function.py")
        ref.dynamodb = db
        yield SimpleNamespace(db=db, ref=ref)


def call(mod, route, body=None, row_id=None, **qs):
    res = mod.lambda_handler({"routeKey": route, "queryStringParameters": qs or None,
                              "pathParameters": {"id": row_id} if row_id else None,
                              "body": json.dumps(body) if body is not None else None},
                             SimpleNamespace(aws_request_id="t"))
    return res["statusCode"], json.loads(res["body"]) if res.get("body") else None


def script(env):
    ref, out = env.ref, []
    ref._board_cache.update(at=0.0, totals=None)
    ref._report_cache.update(at=0.0, records=None)
    ref._people_cache.update(at=0.0, people=None)
    ref._users_cache.update(at=0.0, rows=None)
    out.append(("rules", call(ref, "GET /gamification-rules")))
    out.append(("rule edit", call(ref, "PUT /gamification-rules/{id}", {"PointsAssigned": -20, "ModifiedBy": ANA},
                                  "Clicked")))
    out.append(("rule unknown", call(ref, "PUT /gamification-rules/{id}", {"PointsAssigned": 5}, "Nope")))
    out.append(("rules after", call(ref, "GET /gamification-rules")))
    out.append(("leaderboard", call(ref, "GET /leaderboard", viewer=ANA)))
    out.append(("leaderboard page", call(ref, "GET /leaderboard", viewer=BEN, size="1", page="1")))
    out.append(("standing", call(ref, "GET /standing", viewer=ANA)))
    out.append(("standing of nobody", call(ref, "GET /standing", viewer="nobody@x.example")))
    out.append(("ledger for the bell", ref.owned_query("points-ledger", owner=BEN)))
    out.append(("ben's training", call(ref, "GET /my-training", viewer=BEN)))
    out.append(("enrol", call(ref, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})))
    out.append(("enrol again", call(ref, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})))
    out.append(("quiz too early", call(ref, "POST /my-training/quiz", {"viewer": ANA, "TrainingPathID": "TP-1"})))
    out.append(("watched", call(ref, "POST /my-training/progress", {"viewer": ANA, "TrainingPathID": "TP-1",
                                                                    "videoId": "TV-1"})))
    out.append(("check", call(ref, "POST /my-training/check", {"viewer": ANA, "TrainingPathID": "TP-1",
                                                               "questionId": "q1", "option": "option2"})))
    out.append(("check again", call(ref, "POST /my-training/check", {"viewer": ANA, "TrainingPathID": "TP-1",
                                                                     "questionId": "q1", "option": "option1"})))
    out.append(("quiz", call(ref, "POST /my-training/quiz", {"viewer": ANA, "TrainingPathID": "TP-1"})))
    out.append(("ana's training", call(ref, "GET /my-training", viewer=ANA)))
    out.append(("path assignments", call(ref, "GET /training/assignments", role="Admin", path="TP-1")))
    out.append(("report", call(ref, "GET /training/report", role="Admin", size="10")))
    return out


def normalised(answers):
    """The enrolment's time (in its ID too) differs by design; everything else must be equal."""
    text = json.dumps(answers, sort_keys=True, default=str)
    for stamp in sorted(set(re.findall(r"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z", text))):
        if not stamp.startswith("2026-12-0"):
            text = text.replace(stamp, "<now>")
    text = re.sub(r'"(lastModified|LastModifiedOn|dueAt|startDate|completionDate)": "[^"]*"', r'"\1": "<t>"', text)
    return json.loads(text)


def test_reference_api_answers_exactly_as_today(env, monkeypatch):
    monkeypatch.delenv("PROGRESS_MODEL", raising=False)
    today = script(env)
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    v3 = script(env)
    labels = {a[0]: a[1] for a in today}
    assert labels["rule unknown"][0] == 404 and labels["quiz"][1]["result"]["passed"] is True
    # V3 adds one thing: the rules' version, which the Gamification Engine sends
    # back with a change (two people never overwrite each other); the rest is equal
    versions = {a[0]: a[1][1].pop("version") for a in v3 if isinstance(a[1][1], dict) and "version" in a[1][1]}
    assert versions == {"rules": 1, "rule edit": 2, "rules after": 2}, versions
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a, a[0]


def test_v3_rows_keep_today_s_fields_and_writes_move_the_version_on(env, monkeypatch):
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    script(env)
    db = env.db
    mine = db.Table("t-v3-training-assignments").query(
        KeyConditionExpression=boto3.dynamodb.conditions.Key("userEmail").eq(ANA))["Items"]
    assert len(mine) == 1 and mine[0]["trainingPathId"] == "TP-1" and "owner" not in mine[0]
    assert mine[0]["status"] == "COMPLETED" and mine[0]["version"] >= 4  # enrol 1, then each write moves it on
    rule = db.Table("t-v3-gamification-rules").get_item(Key={"scopeId": "DEFAULT"})["Item"]
    assert rule["clicked"] == -20 and rule["legacyRules"]["clicked"]["ModifiedBy"] == ANA and rule["version"] == 2
    total = db.Table("t-v3-points-ledger").get_item(Key={"userEmail": ANA, "entryId": "TOTAL"})["Item"]
    assert total["updatedAt"] == "2026-12-01T10:00:00Z" and "owner" not in total  # the copy keeps it (M31)
    # today's assignments are untouched by V3's enrolment
    assert db.Table("t-training-assignments").scan()["Count"] == 2


def test_campaigns_api_and_insights_read_the_same(env, monkeypatch):
    for name, value in (("CAMPAIGNS_TABLE", "t-campaigns"), ("RECIPIENTS_TABLE", "t-recipients")):
        monkeypatch.setenv(name, value)
    campaigns = load("campaigns_api_progress", BACKEND / "campaigns-api" / "lambda_function.py")
    insights = load("insights_api_progress", BACKEND / "insights-api" / "lambda_function.py")
    campaigns.dynamodb = insights.dynamodb = env.db
    campaigns.assignments_table = env.db.Table("t-training-assignments")
    insights.assignments_table = env.db.Table("t-training-assignments")
    insights.ledger_table = env.db.Table("t-points-ledger")
    insights.rules_table = env.db.Table("t-gamification-rules")
    rows = [{"recipientEmail": BEN, "trainingAssignmentId": ASSIGNMENTS[0]["assignmentId"]},
            {"recipientEmail": CAT, "trainingAssignmentId": ASSIGNMENTS[1]["assignmentId"]}]

    def answers():
        return (campaigns.completed_trainings(rows),
                sorted((r["owner"], r["assignmentId"]) for r in insights.progress_rows("training-assignments")),
                sorted(insights.training_view(a)["path"] for a in insights.progress_rows("training-assignments")),
                insights.ledger_totals(), insights.current_points())

    monkeypatch.delenv("PROGRESS_MODEL", raising=False)
    today = answers()
    # V3 must not lean on today's tables: empty them first
    for name, keys in (("t-training-assignments", ("owner", "assignmentId")), ("t-points-ledger", ("owner", "entryId")),
                       ("t-gamification-rules", ("EventOperation",))):
        tbl = env.db.Table(name)
        for item in tbl.scan()["Items"]:
            tbl.delete_item(Key={k: item[k] for k in keys})
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    v3 = answers()
    assert today[0] == {(BEN, ASSIGNMENTS[0]["assignmentId"])} and today[3] == {ANA: 80, BEN: -30}
    assert today[4] == (90, -30, -50)  # Reported is not the default (80)
    assert v3 == today
