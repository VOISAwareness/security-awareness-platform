"""The Insights targets, the bell's read state and report-pull's place on the
V3 `settings` and `notification-reads` tables (SETTINGS_MODEL=v3, decisions
M30, M37), and the settings_model switch's wiring.

Today's tables are filled, the copy script itself fills V3, then the same
requests run in both modes and every answer is compared. Before the V3 run
today's rows are deleted, so V3 can't lean on them. moto's in-memory
DynamoDB; nothing leaves the process. The wiring tests read the .tf text.
"""
import importlib.util
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc

BACKEND = Path(__file__).resolve().parents[1]
TF = BACKEND.parent / "infra" / "terraform"
REGION = "ap-south-1"
CTX = SimpleNamespace(aws_request_id="t")
ANA, BEN = "ana@x.example", "ben@x.example"
TARGETS = {"settingId": "insights-targets", "targets": {"reportRate": {"target": "0.6", "atRisk": "0.3"}}, "version": 7,
           "modifiedBy": ANA, "modifiedAt": "2026-12-01T09:00:00+00:00"}
STATE = {"settingId": "report-pull#state", "watermark": "2026-12-01T09:00:00Z", "lastRunAt": "2026-12-01T09:05:00Z"}
CMP1_AT = int(datetime(2026, 12, 1, 9, tzinfo=UTC).timestamp())
READS = [{"owner": ANA, "readIds": {f"campaign.sent:CMP-1:{CMP1_AT}"}},
         {"owner": BEN, "readAllAt": "2026-12-01T09:00:00Z"}]
COUNTER = {"settingId": "counter#SC", "n": 12}
NOTES = [("campaign.sent", "CMP-1", "2026-12-01T09:00:00Z"), ("campaign.sent", "CMP-2", "2026-12-02T09:00:00Z"),
         ("campaign.sent", "CMP-3", "2026-12-03T09:00:00Z")]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    for name in ("AWS_PROFILE", "SETTINGS_MODEL", "SETTINGS_TABLE", "NOTIFICATION_READS_TABLE"):
        monkeypatch.delenv(name, raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("UPLOAD_BUCKET", "assets")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        for name, key in (("t-settings", "settingId"), ("t-v3-settings", "settingId"),
                          ("t-notification-reads", "owner"), ("t-v3-notification-reads", "owner")):
            db.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}])
        for row in (TARGETS, STATE, COUNTER):
            db.Table("t-settings").put_item(Item=row)
        for row in READS:
            db.Table("t-notification-reads").put_item(Item=row)
        copy = lambda: cc.Copier(boto3.client("dynamodb", region_name=REGION), db, s3,  # noqa: E731
                                 source_prefix="t", target_prefix="t-v3", bucket="assets",
                                 clock=lambda: "2026-12-11T09:00:00.000Z").run()
        report = copy()
        assert not any(t["failed"] for t in report["tables"])
        ref = load("reference_api_settings", BACKEND / "reference-api" / "lambda_function.py")
        ref.dynamodb = db
        # the bell's other sources: a fixed set of notes, nothing else read
        for name in ("people_by_email", "board_totals"):
            monkeypatch.setattr(ref, name, lambda *a: {})
        for name in ("training_path_rows", "owned_query", "query_all", "owner_assignments", "campaign_rows",
                     "announcement_rows", "training_notes", "path_notes", "announcement_notes", "achievement_notes"):
            monkeypatch.setattr(ref, name, lambda *a, **k: [])
        monkeypatch.setattr(ref, "rank_of", lambda *a: (None, None))
        monkeypatch.setattr(ref, "campaign_notes", lambda *a: [ref.note(t, r, at, f"Campaign {r}") for t, r, at in NOTES])
        monkeypatch.setattr(ref.time, "time", lambda: datetime(2026, 12, 6, tzinfo=UTC).timestamp())
        pull = load("report_pull_settings", BACKEND / "report-pull" / "lambda_function.py")
        pull.dynamodb, pull.settings_table = db, db.Table("t-settings")
        yield SimpleNamespace(db=db, ref=ref, pull=pull, copy=copy, monkeypatch=monkeypatch)


def call(ref, route, body=None, **qs):
    res = ref.lambda_handler({"routeKey": route, "queryStringParameters": qs or None,
                              "body": json.dumps(body) if body is not None else None}, CTX)
    data = json.loads(res["body"]) if res.get("body") else None
    if isinstance(data, dict) and isinstance(data.get("data"), dict):
        data["data"].pop("modifiedAt", None)
    return res["statusCode"], data


def bell(ref, viewer):
    status, body = call(ref, "GET /notifications", viewer=viewer, role="Admin")
    return status, [(n["id"].split(":")[1], n["read"]) for n in body["data"]["items"]], body["data"]["unread"]


def script(env):
    ref, pull, out = env.ref, env.pull, []
    out.append(("targets", call(ref, "GET /insights-targets")))
    out.append(("not an admin", call(ref, "PUT /insights-targets", {"targets": {"reportRate": {"target": 0.7, "atRisk": 0.3}}, "version": 7, "role": "Learner"})))
    out.append(("stale", call(ref, "PUT /insights-targets", {"targets": {"reportRate": {"target": 0.7, "atRisk": 0.3}}, "version": 6, "role": "Admin"})))
    out.append(("save", call(ref, "PUT /insights-targets", {"targets": {"reportRate": {"target": 0.7, "atRisk": 0.3}}, "version": 7, "role": "Admin",
                                                            "modifiedBy": BEN})))
    out.append(("save again from the old page", call(ref, "PUT /insights-targets",
                                                     {"targets": {"reportRate": {"target": 0.75, "atRisk": 0.3}}, "version": 7, "role": "Admin"})))
    out.append(("targets after", call(ref, "GET /insights-targets")))
    out.append(("ana's bell", bell(ref, ANA)))
    out.append(("ben's bell", bell(ref, BEN)))
    out.append(("ana reads one", call(ref, "POST /notifications/read", {"viewer": "Ana@X.example",
                                                                         "ids": [ref.note(*NOTES[1][:3], "x")["id"]]})))
    out.append(("ana's bell after", bell(ref, ANA)))
    out.append(("cat reads all", call(ref, "POST /notifications/read", {"viewer": "cat@x.example", "ids": "all"})))
    out.append(("cat's bell", bell(ref, "cat@x.example")))
    out.append(("ben reads all", call(ref, "POST /notifications/read", {"viewer": BEN, "ids": "all"})))
    out.append(("ben's bell after", bell(ref, BEN)))
    out.append(("report-pull's place", pull.load_state()))
    pull.save_state(watermark="2026-12-05T10:00:00Z", lastRunAt="2026-12-05T10:01:00Z")
    out.append(("report-pull's place after", pull.load_state()))
    return out


def clear_today(env):
    for row in (TARGETS, STATE):
        env.db.Table("t-settings").delete_item(Key={"settingId": row["settingId"]})
    for row in env.db.Table("t-notification-reads").scan()["Items"]:
        env.db.Table("t-notification-reads").delete_item(Key={"owner": row["owner"]})


def test_the_same_answers_from_v3(env):
    today = script(env)
    clear_today(env)
    env.monkeypatch.setenv("SETTINGS_MODEL", "v3")
    v3 = script(env)
    answers = dict(today)
    assert answers["targets"][1]["data"]["version"] == 7
    assert answers["stale"][0] == 409 and answers["save"][0] == 200 and answers["not an admin"][0] == 403
    assert answers["save again from the old page"][0] == 409
    assert answers["ana's bell"][1] == [("CMP-3", False), ("CMP-2", False), ("CMP-1", True)]
    assert answers["ana's bell after"][2] == 1 and answers["ben's bell"][2] == 2 and answers["ben's bell after"][2] == 0
    assert answers["report-pull's place"]["watermark"] == STATE["watermark"]
    assert v3 == today
    # nothing was written to today's tables in V3 mode
    assert env.db.Table("t-notification-reads").scan()["Items"] == []
    assert [r["settingId"] for r in env.db.Table("t-settings").scan()["Items"]] == ["counter#SC"]


def test_a_copy_rerun_after_the_flip_leaves_what_v3_wrote(env):
    env.monkeypatch.setenv("SETTINGS_MODEL", "v3")
    ref = env.ref
    call(ref, "POST /notifications/read", {"viewer": ANA, "ids": [ref.note(*NOTES[2][:3], "x")["id"]]})
    call(ref, "POST /notifications/read", {"viewer": BEN, "ids": "all"})
    call(ref, "PUT /insights-targets", {"targets": {"hookRate": {"target": 0.1, "atRisk": 0.3}}, "version": 7, "role": "Admin"})
    env.pull.save_state(watermark="2026-12-06T00:00:00Z")
    reads = {r["owner"]: r for r in env.db.Table("t-v3-notification-reads").scan()["Items"]}
    assert all("copiedAt" not in r for r in reads.values())
    before = (sorted(map(str, reads.values())), env.db.Table("t-v3-settings").scan()["Items"])
    env.copy()  # today's rows are all still there: a re-run must not bring them back
    reads = {r["owner"]: r for r in env.db.Table("t-v3-notification-reads").scan()["Items"]}
    assert (sorted(map(str, reads.values())), env.db.Table("t-v3-settings").scan()["Items"]) == before
    assert len(reads[ANA]["readIds"]) == 2 and reads[BEN]["readAllAt"] != READS[1]["readAllAt"]


def test_the_id_counters_stay_where_they_are(env):
    """reference-api's own draw_id keeps today's counter: each counter moves
    with its content switch (M9), never with this one."""
    env.monkeypatch.setenv("SETTINGS_MODEL", "v3")
    assert env.ref.peek_id("SC", lambda: []) == "SC-013"
    env.db.Table("t-settings").update_item(Key={"settingId": "counter#SC"}, UpdateExpression="SET n = :n",
                                           ExpressionAttributeValues={":n": 40})
    assert env.ref.peek_id("SC", lambda: []) == "SC-041"


def test_read_state_updates_drop_the_copy_mark_only_in_v3(env):
    ref = env.ref
    assert ref.read_state_update("ADD readIds :ids") == "ADD readIds :ids"
    env.monkeypatch.setenv("SETTINGS_MODEL", "v3")
    assert ref.read_state_update("ADD readIds :ids") == "ADD readIds :ids REMOVE copiedAt"
    assert ref.read_state_update("SET readAllAt = :now REMOVE readIds") == \
        "SET readAllAt = :now REMOVE copiedAt, readIds"


# --- the switch's wiring ------------------------------------------------------------

def test_the_switch_reaches_both_lambdas_and_only_them():
    for name in ("reference_api.tf", "report_pull.tf"):
        assert (TF / name).read_text().count("local.settings_v3_env") == 1, name
    others = [p.name for p in TF.glob("*.tf") if p.name not in ("reference_api.tf", "report_pull.tf", "v3_tables.tf")
              and "local.settings_v3_env" in p.read_text()]
    assert others == []
    block = re.search(r"settings_v3_env = var.settings_model == \"v3\" \? \{(.*?)\} : \{\}",
                      (TF / "v3_tables.tf").read_text(), re.S).group(1)
    assert re.findall(r"(\w+)\s+=", block) == ["SETTINGS_MODEL", "V3_TABLE_PREFIX"]
    assert 'var.settings_model != "v3" || var.v3_tables' in (TF / "reference_api.tf").read_text()
    pull = (TF / "report_pull.tf").read_text()
    assert re.search(r'lookup\(local.v3_table_arns, "settings", ""\)\s*\n\s*Condition = \{ "ForAllValues:StringEquals" = '
                     r'\{ "dynamodb:LeadingKeys" = \["report-pull#state"\] \} \}', pull)
    assert 'filename = "vshield_data.py"' in pull
    assert re.search(r'^settings_model\s*=\s*"(v3|)"', (TF / "environments" / "free.tfvars").read_text(), re.M)
