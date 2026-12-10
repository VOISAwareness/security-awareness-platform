"""Contract tests: the V3 data-access module against DynamoDB Local
(docs/database-v3-migration.md, G4; docs/database-v3.md §5.8).

The unit tests (test_vshield_data.py) run on moto, a Python imitation. These
run the same rules on Amazon's own DynamoDB engine, with real concurrency,
so condition expressions, transactions and indexes behave as on AWS:

- drafts never appear in published lists;
- someone else can't read, save, publish or clone a draft;
- publish refuses an incomplete row, even if the Lambda's own check is
  bypassed (the condition expression is the second check);
- concurrent saves from the same version: exactly one wins, the rest get a
  409;
- concurrent publish clicks: one publish, one audit row;
- a change and its audit row happen together or not at all;
- concurrent ID draws never repeat.

They run only when DYNAMODB_ENDPOINT is set (CI's "Contract tests" job starts
DynamoDB Local with tests/contract/dynamodb_local.sh); otherwise they skip.
No S3: HTML in S3 is covered by the unit tests.
"""
import os
import threading
import uuid

import boto3
import pytest

from shared import vshield_data as vd

ENDPOINT = os.environ.get("DYNAMODB_ENDPOINT")
pytestmark = pytest.mark.skipif(not ENDPOINT, reason="needs DynamoDB Local (set DYNAMODB_ENDPOINT)")

SCENARIOS = vd.Entity("scenarios", "scenarioId", "SC", ("scenarioName",), "scenario")
CREATOR = vd.Caller("alice@example.test", frozenset({vd.CAMPAIGN_CREATOR}), "req-a")
OTHER = vd.Caller("bob@example.test", frozenset({vd.CAMPAIGN_CREATOR}), "req-b")
ADMIN = vd.Caller("admin@example.test", frozenset({vd.ADMIN}), "req-admin")


def resource():
    return boto3.resource("dynamodb", endpoint_url=ENDPOINT, region_name="ap-south-1",
                          aws_access_key_id="local", aws_secret_access_key="local")


def create_tables(db, prefix):
    def table(name, keys, attrs, gsis=()):
        db.create_table(
            TableName=f"{prefix}-{name}", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": a, "KeyType": t} for a, t in keys],
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in attrs],
            **({"GlobalSecondaryIndexes": [
                {"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                 "KeySchema": [{"AttributeName": h, "KeyType": "HASH"}, {"AttributeName": r, "KeyType": "RANGE"}]}
                for n, h, r in gsis]} if gsis else {}),
        )
    table("scenarios", [("scenarioId", "HASH")], ["scenarioId", "status", "modifiedAt", "draftOwner"],
          [(vd.STATUS_INDEX, "status", "modifiedAt"), (vd.DRAFTS_INDEX, "draftOwner", "modifiedAt")])
    table("settings", [("settingId", "HASH")], ["settingId"])
    table("audit-log", [("day", "HASH"), ("entryId", "RANGE")], ["day", "entryId"])


@pytest.fixture
def data(monkeypatch):
    # A fresh set of tables per test, so tests never see each other's rows.
    prefix = f"c{uuid.uuid4().hex[:10]}"
    monkeypatch.setenv("TABLE_PREFIX", prefix)
    db = resource()
    create_tables(db, prefix)
    yield vd.Data(db)
    for t in db.meta.client.list_tables()["TableNames"]:
        if t.startswith(prefix + "-"):
            db.meta.client.delete_table(TableName=t)


def audit_rows(data):
    day = data.clock()[:10]
    return data.table("audit-log").query(KeyConditionExpression=vd.Key("day").eq(day))["Items"]


def in_parallel(n, fn):
    """Run fn(i) on n threads started together. -> list of results or errors."""
    out, start = [None] * n, threading.Barrier(n)

    def run(i):
        start.wait()
        try:
            out[i] = fn(i)
        except Exception as e:  # noqa: BLE001 - collected for the test to inspect
            out[i] = e
    threads = [threading.Thread(target=run, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return out


def test_drafts_never_appear_in_published_lists(data):
    data.save_draft(SCENARIOS, {"scenarioName": "Still a draft"}, CREATOR)
    pub = data.save_draft(SCENARIOS, {"scenarioName": "Live"}, CREATOR)
    data.publish(SCENARIOS, pub["scenarioId"], CREATOR, pub["version"])
    rows, _ = data.list_published(SCENARIOS, who=OTHER)
    assert [r["scenarioId"] for r in rows] == [pub["scenarioId"]]
    mine, _ = data.list_my_drafts(SCENARIOS, OTHER)
    assert mine == []


def test_someone_else_cannot_touch_a_draft(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Alice's"}, CREATOR)
    for attempt in (
        lambda: data.get(SCENARIOS, row["scenarioId"], OTHER),
        lambda: data.save_draft(SCENARIOS, {"scenarioName": "Mine"}, OTHER, row["scenarioId"], row["version"]),
        lambda: data.publish(SCENARIOS, row["scenarioId"], OTHER, row["version"]),
        lambda: data.clone(SCENARIOS, row["scenarioId"], OTHER),
        lambda: data.delete(SCENARIOS, row["scenarioId"], OTHER, row["version"]),
    ):
        with pytest.raises(vd.NotFound):
            attempt()
    assert data.get(SCENARIOS, row["scenarioId"], CREATOR)["scenarioName"] == "Alice's"


def test_publish_refuses_an_incomplete_row_even_past_the_lambda_check(data):
    row = data.save_draft(SCENARIOS, {"emailSubject": "No name"}, CREATOR)
    # Make the Lambda-side check see a complete row, as if the name were
    # removed between the read and the write: the condition must refuse it.
    real_get = data._get
    data._get = lambda e, i, consistent=True: {**(real_get(e, i) or {}), "scenarioName": "x"}
    try:
        with pytest.raises(vd.Conflict):
            data.publish(SCENARIOS, row["scenarioId"], CREATOR, row["version"])
    finally:
        del data._get
    assert data.get(SCENARIOS, row["scenarioId"], CREATOR)["status"] == vd.DRAFT
    assert audit_rows(data) == []


def test_concurrent_saves_from_one_version_let_exactly_one_win(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Start"}, CREATOR)
    results = in_parallel(8, lambda i: data.save_draft(
        SCENARIOS, {"emailSubject": f"tab {i}"}, CREATOR, row["scenarioId"], row["version"]))
    wins = [r for r in results if isinstance(r, dict)]
    conflicts = [r for r in results if isinstance(r, vd.Conflict)]
    assert len(wins) == 1 and len(conflicts) == 7, results
    assert all(c.status == 409 and c.current["version"] == 2 for c in conflicts)
    assert data.get(SCENARIOS, row["scenarioId"], CREATOR)["emailSubject"] == wins[0]["emailSubject"]


def test_concurrent_publish_clicks_publish_once(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Lure"}, CREATOR)
    results = in_parallel(5, lambda i: data.publish(SCENARIOS, row["scenarioId"], CREATOR, row["version"]))
    assert all(isinstance(r, dict) and r["status"] == vd.PUBLISHED for r in results), results
    assert {r["version"] for r in results} == {2}
    assert [e["action"] for e in audit_rows(data)] == ["publish"]


def test_a_change_and_its_audit_row_happen_together(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Lure"}, CREATOR)
    row = data.publish(SCENARIOS, row["scenarioId"], CREATOR, row["version"])
    rev = data.start_revision(SCENARIOS, row["scenarioId"], CREATOR)
    data.table(SCENARIOS).update_item(  # the original moves on: the revision must fail
        Key={"scenarioId": row["scenarioId"]},
        UpdateExpression="SET version = version + :one", ExpressionAttributeValues={":one": 1})
    with pytest.raises(vd.Conflict):
        data.publish(SCENARIOS, rev["scenarioId"], CREATOR, rev["version"])
    assert [e["action"] for e in audit_rows(data)] == ["publish"]  # no revision row audited
    assert data.get(SCENARIOS, rev["scenarioId"], CREATOR)["status"] == vd.DRAFT
    out = data.delete(SCENARIOS, row["scenarioId"], ADMIN, row["version"] + 1)
    assert out["status"] == vd.DELETED
    assert sorted(e["action"] for e in audit_rows(data)) == ["delete", "publish"]


def test_concurrent_id_draws_never_repeat(data):
    ids = in_parallel(20, lambda i: data.next_id("SC"))
    assert len(set(ids)) == 20 and all(isinstance(i, str) for i in ids)


def test_a_create_never_overwrites_under_concurrency(data):
    data.table(SCENARIOS).put_item(Item={"scenarioId": "SC-00001", "scenarioName": "Typed by hand",
                                         "status": vd.PUBLISHED, "createdBy": "x@example.test"})
    rows = in_parallel(6, lambda i: data.save_draft(SCENARIOS, {"scenarioName": f"New {i}"}, CREATOR))
    assert len({r["scenarioId"] for r in rows}) == 6 and "SC-00001" not in {r["scenarioId"] for r in rows}
    hand = data.table(SCENARIOS).get_item(Key={"scenarioId": "SC-00001"})["Item"]
    assert hand["scenarioName"] == "Typed by hand"
