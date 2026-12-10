"""Copy-and-convert into V3 (backend/migration/copy_convert.py).

Source and target tables, and the S3 bucket, are moto's in-memory fakes;
nothing leaves the process.
"""
import json

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc
from shared import vshield_data as vd

OLD = "d36tp8wb28b0en.cloudfront.net"
NEW = "dnew1234.cloudfront.net"
BUCKET = "dst-assets"
HTML = f'<html><body><p>Review the invoice</p><img src="https://{OLD}/media/ab/logo.png"></body></html>'
ALICE = "alice@example.test"


def table(db, name, keys, gsis=()):
    attrs = {k for k, _ in keys} | {a for _, h, r in gsis for a in (h, r)}
    db.create_table(
        TableName=name, BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in keys],
        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
        **({"GlobalSecondaryIndexes": [
            {"IndexName": n, "Projection": {"ProjectionType": "ALL"},
             "KeySchema": [{"AttributeName": h, "KeyType": "HASH"}, {"AttributeName": r, "KeyType": "RANGE"}]}
            for n, h, r in gsis]} if gsis else {}))
    return db.Table(name)


V3_INDEXES = [(vd.STATUS_INDEX, "status", "modifiedAt"), (vd.DRAFTS_INDEX, "draftOwner", "modifiedAt")]


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        s3 = boto3.client("s3", region_name="ap-south-1")
        s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        src = {
            "scenarios": table(db, "src-scenarios", [("scenarioId", "HASH")]),
            "landing-pages": table(db, "src-landing-pages", [("LandingPageID", "HASH")]),
            "settings": table(db, "src-settings", [("settingId", "HASH")]),
            "scenario-drafts": table(db, "src-scenario-drafts", [("owner", "HASH"), ("draftId", "RANGE")]),
        }
        dst = {
            "scenarios": table(db, "dst-scenarios", [("scenarioId", "HASH")], V3_INDEXES),
            "landing-page-catalogue": table(db, "dst-landing-page-catalogue", [("landingPageId", "HASH")], V3_INDEXES),
            "settings": table(db, "dst-settings", [("settingId", "HASH")]),
            "audit-log": table(db, "dst-audit-log", [("day", "HASH"), ("entryId", "RANGE")]),
        }
        yield {"db": db, "s3": s3, "src": src, "dst": dst}


def copier(env, **kw):
    return cc.Copier(boto3.client("dynamodb", region_name="ap-south-1"), env["db"], env["s3"], source_prefix="src", target_prefix="dst",
                     bucket=BUCKET, old_domain=OLD, new_domain=NEW, clock=lambda: "2026-12-11T09:00:00.000Z", **kw)


def seed(env):
    s = env["src"]["scenarios"]
    s.put_item(Item={"scenarioId": "SC-001", "scenarioName": "Template lure", "emailBody": HTML,
                     "CoverImageID": "cover-3", "trainingId": "TP-001", "CreatedOn": "02/01/2026 10:00 AM"})
    s.put_item(Item={"scenarioId": "SC-045", "scenarioName": "Private", "createdBy": "Alice@Example.test",
                     "browserPageHtml": "<div>page</div>", "isShared": False, "ownership": "mine"})
    s.put_item(Item={"scenarioId": "SC-046", "scenarioName": "Shared", "createdBy": ALICE,
                     "sharedAt": "2026-12-01T10:00:00Z", "sharedBy": ALICE, "emailBody": HTML,
                     "logoUrl": f"https://{OLD}/covers/x.png"})
    s.put_item(Item={"scenarioId": "SC-047", "scenarioName": "Gone", "createdBy": ALICE,
                     "sharedAt": "2026-12-01T10:00:00Z", "deletedAt": "2026-12-05T10:00:00Z"})
    s.put_item(Item={"scenarioId": "SC-048", "scenarioName": "Shared v2", "createdBy": ALICE,
                     "revisionOf": "SC-046", "emailBody": "<p>v2</p>"})
    env["src"]["landing-pages"].put_item(Item={
        "LandingPageID": "LP-001", "LandingPageName": "Alert", "LandingPageDescription": "Blue",
        "LandingPageContent": HTML, "CreatedDate": "07/12/2026 09:10 AM"})
    env["src"]["settings"].put_item(Item={"settingId": "counter#SC", "n": 40})
    env["src"]["scenario-drafts"].put_item(Item={"owner": ALICE, "draftId": "SD-x"})
    env["src"]["scenario-drafts"].put_item(Item={"owner": ALICE, "draftId": "LD-y"})


def got(env, short, key, value):
    return env["dst"][short].get_item(Key={key: value}).get("Item")


def body(env, key):
    return env["s3"].get_object(Bucket=BUCKET, Key=key)["Body"].read().decode()


def test_status_comes_from_todays_ownership(env):
    seed(env)
    copier(env).run()
    rows = {i: got(env, "scenarios", "scenarioId", i) for i in ("SC-001", "SC-045", "SC-046", "SC-047", "SC-048")}
    assert rows["SC-001"]["status"] == "PUBLISHED" and rows["SC-001"]["createdBy"] == cc.TEMPLATE_AUTHOR
    assert rows["SC-045"]["status"] == "DRAFT" and rows["SC-045"]["draftOwner"] == ALICE
    assert rows["SC-046"]["status"] == "PUBLISHED" and "draftOwner" not in rows["SC-046"]
    assert rows["SC-047"]["status"] == "DELETED" and rows["SC-047"]["deletedBy"] == ALICE
    assert rows["SC-048"]["status"] == "DRAFT" and rows["SC-048"]["revisionOf"] == "SC-046"
    assert rows["SC-048"]["revisionOfVersion"] == 1


def test_columns_are_renamed_and_annotations_dropped(env):
    seed(env)
    copier(env).run()
    sc = got(env, "scenarios", "scenarioId", "SC-001")
    assert sc["coverImageId"] == "cover-3" and sc["trainingPathId"] == "TP-001"
    assert sc["createdAt"] == "2026-01-02T10:00:00.000Z" and sc["schemaVersion"] == 3 and sc["version"] == 1
    assert not {"CoverImageID", "trainingId", "CreatedOn", "emailBody"} & set(sc)
    private = got(env, "scenarios", "scenarioId", "SC-045")
    assert not {"isShared", "ownership", "sharedAt", "sharedBy"} & set(private)
    lp = got(env, "landing-page-catalogue", "landingPageId", "LP-001")
    assert lp["landingPageName"] == "Alert" and lp["description"] == "Blue"
    assert lp["createdAt"] == "2026-12-07T09:10:00.000Z"
    assert not {"LandingPageID", "LandingPageName", "LandingPageContent"} & set(lp)


def test_html_moves_to_s3_with_the_new_domain(env):
    seed(env)
    copier(env).run()
    sc = got(env, "scenarios", "scenarioId", "SC-001")
    key = sc["emailBodyKey"]
    assert key.startswith("scenario-media/SC-001/email-body-v1-m") and key.endswith(".html")
    assert NEW in body(env, key) and OLD not in body(env, key)
    assert body(env, got(env, "scenarios", "scenarioId", "SC-045")["browserPageKey"]) == "<div>page</div>"
    assert got(env, "landing-page-catalogue", "landingPageId", "LP-001")["landingPageKey"].startswith(
        "landing-page-media/LP-001/")
    assert got(env, "scenarios", "scenarioId", "SC-046")["logoUrl"] == f"https://{NEW}/covers/x.png"


def test_a_rerun_writes_the_same_result(env):
    seed(env)
    first = copier(env).run()
    keys = sorted(o["Key"] for o in env["s3"].list_objects_v2(Bucket=BUCKET)["Contents"])
    before = got(env, "scenarios", "scenarioId", "SC-046")
    second = copier(env).run()
    assert sorted(o["Key"] for o in env["s3"].list_objects_v2(Bucket=BUCKET)["Contents"]) == keys
    assert got(env, "scenarios", "scenarioId", "SC-046") == before
    assert first["tables"] == second["tables"]


def test_a_row_changed_in_the_target_is_kept(env):
    seed(env)
    copier(env).run()
    env["dst"]["scenarios"].update_item(
        Key={"scenarioId": "SC-046"}, UpdateExpression="SET version = :v, scenarioName = :n",
        ExpressionAttributeValues={":v": 2, ":n": "Edited after the copy"})
    report = copier(env).run()
    assert got(env, "scenarios", "scenarioId", "SC-046")["scenarioName"] == "Edited after the copy"
    (scen,) = (t for t in report["tables"] if t["source"] == "scenarios")
    assert scen["kept_changed_in_target"] == ["SC-046"] and scen["failed"] == []
    assert scen["source_keys_checksum"] == scen["written_keys_checksum"]


def test_counters_move_forward_only(env):
    seed(env)
    report = copier(env).run()
    assert report["counters"]["SC"] == 48 and report["counters"]["LP"] == 1
    assert got(env, "settings", "settingId", "counter#SC")["n"] == 48
    env["dst"]["settings"].put_item(Item={"settingId": "counter#SC", "n": 60})
    copier(env).run()
    assert got(env, "settings", "settingId", "counter#SC")["n"] == 60


def test_drafts_are_counted_not_converted_yet(env):
    seed(env)
    report = copier(env).run()
    assert report["not_converted_yet"] == {"scenario-drafts": {"SD-": 1, "LD-": 1}}


def test_a_dry_run_writes_nothing(env):
    seed(env)
    report = copier(env, dry_run=True).run()
    assert report["tables"][0]["written"] == 5
    assert env["dst"]["scenarios"].scan()["Count"] == 0
    assert "Contents" not in env["s3"].list_objects_v2(Bucket=BUCKET)


def test_the_report_holds_no_emails_or_content(env, tmp_path, monkeypatch):
    seed(env)
    report = copier(env).run()
    text = json.dumps(report, default=str) + cc.markdown(report)
    assert "@" not in text and "invoice" not in text.lower() and "Template lure" not in text
    assert report["ok"] is True


def test_the_data_module_can_work_with_copied_rows(env, monkeypatch):
    """The point of the copy: V3 code can publish a copied draft and revise a
    copied published record."""
    seed(env)
    copier(env).run()
    monkeypatch.setenv("TABLE_PREFIX", "dst")
    data = vd.Data(env["db"], s3=env["s3"], bucket=BUCKET)
    alice = vd.Caller(ALICE, frozenset({vd.CAMPAIGN_CREATOR}))
    opened = data.get(vd.SCENARIOS, "SC-045", alice, with_html=True)
    assert opened["browserPageHtml"] == "<div>page</div>"
    published = data.publish(vd.SCENARIOS, "SC-045", alice, opened["version"])
    assert published["status"] == "PUBLISHED"
    revised = data.publish(vd.SCENARIOS, "SC-048", alice, 1)  # the copied pending revision of SC-046
    assert revised["scenarioId"] == "SC-046" and data.get(vd.SCENARIOS, "SC-046", alice, with_html=True)[
        "emailBodyHtml"] == "<p>v2</p>"
    rows, _ = data.list_published(vd.SCENARIOS, who=alice)
    assert {r["scenarioId"] for r in rows} == {"SC-001", "SC-045", "SC-046"}


def test_main_refuses_to_copy_onto_the_source():
    with pytest.raises(SystemExit):
        cc.main(["--source-prefix", "same", "--target-prefix", "same", "--target-bucket", "b"])


def test_dates_in_todays_forms():
    assert cc.to_iso("02/01/2026 10:00 AM") == "2026-01-02T10:00:00.000Z"
    assert cc.to_iso("2026-12-01T10:00:00Z") == "2026-12-01T10:00:00Z"
    assert cc.to_iso("2026-12-01") == "2026-12-01T00:00:00.000Z"
    assert cc.to_iso("someday") is None and cc.to_iso(None) is None
