"""Tests for backend/shared/vshield_data.py, the V3 data-access module (G3).

DynamoDB and S3 are moto's in-memory fakes, with the V3 indexes, so key conditions,
condition expressions and transactions behave as on AWS while nothing leaves
the process -- CI has no AWS credentials or region.
"""
import logging

import boto3
import pytest
from moto import mock_aws

from shared import vshield_data as vd

ALICE = "alice@example.test"
BOB = "bob@example.test"
SCENARIOS = vd.SCENARIOS
BUCKET = "t-assets"
BODY = "<p>Please review the attached invoice before Friday.</p>"


def make_tables(db):
    for name, key in (("t-scenarios", "scenarioId"), ("t-landing-page-catalogue", "landingPageId")):
        db.create_table(
            TableName=name, BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"}
                                  for a in (key, "status", "modifiedAt", "draftOwner")],
            GlobalSecondaryIndexes=[
                {"IndexName": vd.STATUS_INDEX, "Projection": {"ProjectionType": "ALL"},
                 "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"},
                               {"AttributeName": "modifiedAt", "KeyType": "RANGE"}]},
                {"IndexName": vd.DRAFTS_INDEX, "Projection": {"ProjectionType": "ALL"},
                 "KeySchema": [{"AttributeName": "draftOwner", "KeyType": "HASH"},
                               {"AttributeName": "modifiedAt", "KeyType": "RANGE"}]},
            ],
        )
    db.create_table(
        TableName="t-audit-log", BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": "day", "KeyType": "HASH"}, {"AttributeName": "entryId", "KeyType": "RANGE"}],
        AttributeDefinitions=[{"AttributeName": "day", "AttributeType": "S"},
                              {"AttributeName": "entryId", "AttributeType": "S"}],
    )
    db.create_table(
        TableName="t-settings", BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
        AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}],
    )


class Clock:
    """A clock that moves one second per call, so modifiedAt orders writes."""

    def __init__(self):
        self.n = 0

    def __call__(self):
        self.n += 1
        return f"2026-12-10T10:{self.n // 60:02d}:{self.n % 60:02d}.000Z"


@pytest.fixture
def data(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-south-1")
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        make_tables(db)
        s3 = boto3.client("s3", region_name="ap-south-1")
        s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        yield vd.Data(db, clock=Clock(), s3=s3, bucket=BUCKET)


def draft(data, who=ALICE, **fields):
    return data.save_draft(SCENARIOS, {"scenarioName": "Benefits lure", "emailSubject": "Act now", **fields}, who)


def published(data, who=ALICE, **fields):
    row = draft(data, who, **fields)
    return data.publish(SCENARIOS, row["scenarioId"], who, row["version"])


# --- IDs ---------------------------------------------------------------------

def test_ids_are_at_least_five_digits_with_no_ceiling():
    assert vd.format_id("SC", 42) == "SC-00042"
    assert vd.format_id("SC", 100000) == "SC-100000"
    assert vd.id_number("SC-045", "SC") == 45
    assert vd.id_number("SC-100000", "SC") == 100000
    assert vd.id_number("LP-00001", "SC") is None


def test_a_new_prefix_starts_at_one(data):
    assert data.next_id("SC") == "SC-00001"
    assert data.next_id("SC") == "SC-00002"


def test_ids_continue_from_an_existing_counter(data):
    # The sandbox's counter after SC-045 holds 45; existing IDs are kept (P1).
    data.table("settings").put_item(Item={"settingId": "counter#SC", "n": 45})
    assert data.next_id("SC") == "SC-00046"


def test_the_id_is_drawn_on_the_first_save(data):
    row = draft(data)
    assert row["scenarioId"] == "SC-00001"
    assert row["status"] == vd.DRAFT and row["draftOwner"] == ALICE and row["version"] == 1
    assert row["createdBy"] == ALICE and row["createdAt"] and row["modifiedAt"]


def test_a_create_never_overwrites_a_row(data):
    data.table(SCENARIOS).put_item(Item={"scenarioId": "SC-00001", "scenarioName": "Typed by hand",
                                         "status": vd.PUBLISHED, "createdBy": BOB})
    row = draft(data)
    assert row["scenarioId"] == "SC-00002"
    assert data.table(SCENARIOS).get_item(Key={"scenarioId": "SC-00001"})["Item"]["scenarioName"] == "Typed by hand"


def test_callers_cannot_set_system_fields(data):
    row = draft(data, status=vd.PUBLISHED, draftOwner=BOB, version=99, createdBy=BOB, scenarioId="SC-99999")
    assert row["status"] == vd.DRAFT and row["draftOwner"] == ALICE
    assert row["version"] == 1 and row["createdBy"] == ALICE and row["scenarioId"] == "SC-00001"


# --- drafts ------------------------------------------------------------------

def test_saving_changes_needs_the_version_read(data):
    row = draft(data)
    with pytest.raises(vd.Invalid):
        data.save_draft(SCENARIOS, {"emailSubject": "x"}, ALICE, row["scenarioId"])
    saved = data.save_draft(SCENARIOS, {"emailSubject": "Updated"}, ALICE, row["scenarioId"], row["version"])
    assert saved["emailSubject"] == "Updated" and saved["version"] == 2 and saved["modifiedBy"] == ALICE


def test_two_saves_from_the_same_version_conflict(data):
    row = draft(data)
    data.save_draft(SCENARIOS, {"emailSubject": "First"}, ALICE, row["scenarioId"], 1)
    with pytest.raises(vd.Conflict) as e:
        data.save_draft(SCENARIOS, {"emailSubject": "Second"}, ALICE, row["scenarioId"], 1)
    assert e.value.status == 409 and e.value.current["emailSubject"] == "First"


def test_someone_elses_draft_reads_as_not_found(data):
    row = draft(data)
    assert data.get(SCENARIOS, row["scenarioId"], ALICE)["scenarioName"] == "Benefits lure"
    with pytest.raises(vd.NotFound):
        data.get(SCENARIOS, row["scenarioId"], BOB)
    with pytest.raises(vd.NotFound):
        data.save_draft(SCENARIOS, {"emailSubject": "Mine now"}, BOB, row["scenarioId"], 1)


def test_the_active_step_is_kept_on_a_draft_and_removed_on_publish(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "x"}, ALICE, active_step=2)
    assert row["activeStep"] == 2
    out = data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert "activeStep" not in out and "draftOwner" not in out


# --- lists -------------------------------------------------------------------

def test_galleries_list_only_published_newest_first(data):
    first = published(data, scenarioName="First")
    draft(data, scenarioName="Still a draft")
    second = published(data, BOB, scenarioName="Second")
    rows, more = data.list_published(SCENARIOS)
    assert [r["scenarioId"] for r in rows] == [second["scenarioId"], first["scenarioId"]]
    assert more is None


def test_my_drafts_lists_only_my_drafts(data):
    mine = draft(data, scenarioName="Mine")
    draft(data, BOB, scenarioName="Bob's")
    published(data, scenarioName="Published")
    rows, _ = data.list_my_drafts(SCENARIOS, ALICE)
    assert [r["scenarioId"] for r in rows] == [mine["scenarioId"]]
    with pytest.raises(vd.Forbidden):
        data.list_my_drafts(SCENARIOS, "")


def test_lists_page(data):
    for i in range(3):
        published(data, scenarioName=f"S{i}")
    page, start = data.list_published(SCENARIOS, limit=2)
    rest, end = data.list_published(SCENARIOS, limit=2, start=start)
    assert len(page) == 2 and len(rest) == 1 and end is None


def test_the_module_has_no_scan():
    source = open(vd.__file__).read()
    assert ".scan(" not in source


# --- publish -----------------------------------------------------------------

def test_publish_needs_the_required_fields(data):
    row = data.save_draft(SCENARIOS, {"emailSubject": "No name yet"}, ALICE)
    with pytest.raises(vd.Invalid, match="scenarioName"):
        data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert data.get(SCENARIOS, row["scenarioId"], ALICE)["status"] == vd.DRAFT


def test_publish_is_one_conditional_update(data):
    row = draft(data)
    out = data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert out["status"] == vd.PUBLISHED and out["version"] == 2 and "draftOwner" not in out
    assert data.get(SCENARIOS, row["scenarioId"], BOB)["status"] == vd.PUBLISHED


def test_a_repeated_publish_click_returns_the_published_row(data):
    row = draft(data)
    first = data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    again = data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert again["version"] == first["version"] == 2


def test_publish_from_a_stale_version_conflicts(data):
    row = draft(data)
    data.save_draft(SCENARIOS, {"emailSubject": "Changed in another tab"}, ALICE, row["scenarioId"], 1)
    with pytest.raises(vd.Conflict):
        data.publish(SCENARIOS, row["scenarioId"], ALICE, 1)


def test_nobody_else_can_publish_my_draft(data):
    row = draft(data)
    with pytest.raises(vd.NotFound):
        data.publish(SCENARIOS, row["scenarioId"], BOB, row["version"])


# --- clone and revisions ------------------------------------------------------

def test_clone_makes_a_new_draft_and_leaves_the_original(data):
    original = published(data, BOB, emailSubject="Bob's subject")
    copy = data.clone(SCENARIOS, original["scenarioId"], ALICE)
    assert copy["scenarioId"] != original["scenarioId"]
    assert copy["status"] == vd.DRAFT and copy["draftOwner"] == ALICE and copy["copyOf"] == original["scenarioId"]
    assert copy["emailSubject"] == "Bob's subject" and copy["createdBy"] == ALICE
    assert data.get(SCENARIOS, original["scenarioId"], BOB)["version"] == original["version"]


def test_nobody_can_clone_someone_elses_draft(data):
    row = draft(data, BOB)
    with pytest.raises(vd.NotFound):
        data.clone(SCENARIOS, row["scenarioId"], ALICE)


def test_only_the_author_can_revise(data):
    original = published(data, BOB)
    with pytest.raises(vd.Forbidden):
        data.start_revision(SCENARIOS, original["scenarioId"], ALICE)


def test_publishing_a_revision_replaces_the_original_in_one_step(data):
    original = published(data, emailSubject="Old subject", extraNote="dropped in the revision")
    rev = data.start_revision(SCENARIOS, original["scenarioId"], ALICE)
    assert rev["revisionOf"] == original["scenarioId"] and rev["status"] == vd.DRAFT
    data.table(SCENARIOS).update_item(  # the author removes a field in the revision
        Key={"scenarioId": rev["scenarioId"]}, UpdateExpression="REMOVE extraNote")
    rev = data.save_draft(SCENARIOS, {"emailSubject": "New subject"}, ALICE, rev["scenarioId"], rev["version"])
    out = data.publish(SCENARIOS, rev["scenarioId"], ALICE, rev["version"])
    assert out["scenarioId"] == original["scenarioId"] and out["emailSubject"] == "New subject"
    assert "extraNote" not in out and out["version"] == original["version"] + 1
    assert data.table(SCENARIOS).get_item(Key={"scenarioId": rev["scenarioId"]}).get("Item") is None


def test_a_revision_of_a_changed_original_changes_nothing(data):
    original = published(data, emailSubject="Old subject")
    rev = data.start_revision(SCENARIOS, original["scenarioId"], ALICE)
    data.table(SCENARIOS).update_item(  # the original moved on meanwhile
        Key={"scenarioId": original["scenarioId"]},
        UpdateExpression="SET version = version + :one", ExpressionAttributeValues={":one": 1})
    with pytest.raises(vd.Conflict):
        data.publish(SCENARIOS, rev["scenarioId"], ALICE, rev["version"])
    assert data.table(SCENARIOS).get_item(Key={"scenarioId": rev["scenarioId"]})["Item"]["status"] == vd.DRAFT
    assert data.get(SCENARIOS, original["scenarioId"], ALICE)["emailSubject"] == "Old subject"


# --- delete ------------------------------------------------------------------

def test_deleting_a_draft_removes_it(data):
    row = draft(data)
    with pytest.raises(vd.NotFound):
        data.delete(SCENARIOS, row["scenarioId"], BOB, row["version"])
    assert data.delete(SCENARIOS, row["scenarioId"], ALICE, row["version"]) is None
    assert data.table(SCENARIOS).get_item(Key={"scenarioId": row["scenarioId"]}).get("Item") is None


def test_deleting_a_published_record_marks_it(data):
    row = published(data)
    with pytest.raises(vd.Forbidden):
        data.delete(SCENARIOS, row["scenarioId"], BOB, row["version"])
    out = data.delete(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert out["status"] == vd.DELETED and out["deletedBy"] == ALICE and out["deletedAt"]
    with pytest.raises(vd.NotFound):
        data.get(SCENARIOS, row["scenarioId"], ALICE)
    assert data.list_published(SCENARIOS)[0] == []


def test_deleting_from_a_stale_version_conflicts(data):
    row = published(data)
    with pytest.raises(vd.Conflict):
        data.delete(SCENARIOS, row["scenarioId"], ALICE, row["version"] - 1)


# --- tables and logs ------------------------------------------------------------

def test_table_names_follow_the_per_table_variables(monkeypatch):
    monkeypatch.setenv("TABLE_PREFIX", "p")
    monkeypatch.setenv("LANDING_PAGE_CATALOGUE_TABLE", "vf-dev-landing-pages")
    assert vd.table_name("landing-page-catalogue") == "vf-dev-landing-pages"
    assert vd.table_name("scenarios") == "p-scenarios"
    monkeypatch.delenv("TABLE_PREFIX")
    with pytest.raises(KeyError, match="SCENARIOS_TABLE or TABLE_PREFIX"):
        vd.table_name("scenarios")


def test_the_v3_tables_are_named_apart_from_the_variables_of_todays_tables(monkeypatch):
    # reference-api keeps SCENARIOS_TABLE / SETTINGS_TABLE pointing at today's tables for its other routes
    monkeypatch.setenv("TABLE_PREFIX", "p")
    monkeypatch.setenv("SCENARIOS_TABLE", "p-scenarios")
    monkeypatch.setenv("SETTINGS_TABLE", "p-settings")
    monkeypatch.setenv("V3_TABLE_PREFIX", "p-v3")
    assert vd.table_name("scenarios") == "p-v3-scenarios"
    assert vd.table_name("settings") == "p-v3-settings"
    assert vd.table_name("audit-log") == "p-v3-audit-log"
    monkeypatch.setenv("V3_LANDING_PAGE_CATALOGUE_TABLE", "vf-landing")
    assert vd.table_name("landing-page-catalogue") == "vf-landing"
    monkeypatch.delenv("V3_TABLE_PREFIX")
    monkeypatch.delenv("V3_LANDING_PAGE_CATALOGUE_TABLE")
    assert vd.table_name("scenarios") == "p-scenarios"


def test_bare_table_names_for_an_account_of_its_own(monkeypatch):
    # infra/cloudformation: "scenarios", no prefix; today's names still lead to retired ones
    monkeypatch.setenv("TABLE_PREFIX", "retired")
    monkeypatch.setenv("V3_TABLE_PREFIX", "p-v3")
    monkeypatch.setenv("V3_TABLE_NAMES", "bare")
    assert vd.table_name("scenarios") == "scenarios"
    assert vd.table_name("campaign-outcome") == "campaign-outcome"
    monkeypatch.setenv("V3_SCENARIOS_TABLE", "one-off")
    assert vd.table_name("scenarios") == "one-off"  # a table's own variable still wins
    monkeypatch.setenv("V3_TABLE_NAMES", "")
    assert vd.table_name("settings") == "p-v3-settings"


def test_logs_carry_ids_never_content(data, caplog):
    caplog.set_level(logging.INFO, logger="vshield_data")
    row = draft(data, emailSubject="Secret quarterly bonus")
    data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    text = caplog.text
    assert row["scenarioId"] in text and "Secret quarterly bonus" not in text and "Benefits lure" not in text


def test_nothing_touches_aws_at_import():
    assert vd.Data()._dynamodb is None


# --- HTML in S3 (G3b) -----------------------------------------------------------

def objects(data, prefix=""):
    resp = data.s3.list_objects_v2(Bucket=BUCKET, Prefix=prefix)
    return sorted(o["Key"] for o in resp.get("Contents", []))


def body(data, key):
    return data.s3.get_object(Bucket=BUCKET, Key=key)["Body"].read().decode()


def test_html_goes_to_s3_and_the_row_keeps_its_key(data):
    row = draft(data, emailBodyHtml=BODY)
    assert "emailBodyHtml" not in row
    key = row["emailBodyKey"]
    assert key.startswith(f"scenario-media/{row['scenarioId']}/email-body-html-v1-") and key.endswith(".html")
    assert body(data, key) == BODY
    stored = data.table(SCENARIOS).get_item(Key={"scenarioId": row["scenarioId"]})["Item"]
    assert "emailBodyHtml" not in stored and BODY not in str(stored)


def test_opening_a_record_reads_its_html_back_and_lists_do_not(data):
    row = draft(data, emailBodyHtml=BODY, browserPageHtml="<div>page</div>")
    opened = data.get(SCENARIOS, row["scenarioId"], ALICE, with_html=True)
    assert opened["emailBodyHtml"] == BODY and opened["browserPageHtml"] == "<div>page</div>"
    listed, _ = data.list_my_drafts(SCENARIOS, ALICE)
    assert "emailBodyHtml" not in listed[0] and listed[0]["emailBodyKey"] == row["emailBodyKey"]


def test_every_save_writes_a_new_object_and_never_overwrites(data):
    row = draft(data, emailBodyHtml=BODY)
    saved = data.save_draft(SCENARIOS, {"emailBodyHtml": "<p>v2</p>"}, ALICE, row["scenarioId"], row["version"])
    assert saved["emailBodyKey"] != row["emailBodyKey"] and "-v2-" in saved["emailBodyKey"]
    assert body(data, row["emailBodyKey"]) == BODY and body(data, saved["emailBodyKey"]) == "<p>v2</p>"


def test_a_save_without_html_keeps_the_html(data):
    row = draft(data, emailBodyHtml=BODY)
    saved = data.save_draft(SCENARIOS, {"emailSubject": "New subject"}, ALICE, row["scenarioId"], row["version"])
    assert saved["emailBodyKey"] == row["emailBodyKey"]


def test_a_failed_save_removes_what_it_wrote(data):
    row = draft(data, emailBodyHtml=BODY)
    data.save_draft(SCENARIOS, {"emailSubject": "First"}, ALICE, row["scenarioId"], 1)
    before = objects(data)
    with pytest.raises(vd.Conflict):
        data.save_draft(SCENARIOS, {"emailBodyHtml": "<p>lost</p>"}, ALICE, row["scenarioId"], 1)
    assert objects(data) == before


def test_callers_cannot_point_a_record_at_another_file(data):
    other = draft(data, BOB, emailBodyHtml="<p>Bob's</p>")
    row = draft(data, emailBodyKey=other["emailBodyKey"])
    assert "emailBodyKey" not in row


def test_a_clone_gets_its_own_copy_of_the_html(data):
    original = published(data, BOB, emailBodyHtml=BODY)
    copy = data.clone(SCENARIOS, original["scenarioId"], ALICE)
    assert copy["emailBodyKey"].startswith(f"scenario-media/{copy['scenarioId']}/")
    assert body(data, copy["emailBodyKey"]) == BODY
    assert body(data, original["emailBodyKey"]) == BODY


def test_a_published_revision_keeps_the_original_in_its_own_folder(data):
    original = published(data, emailBodyHtml=BODY)
    rev = data.start_revision(SCENARIOS, original["scenarioId"], ALICE)
    rev = data.save_draft(SCENARIOS, {"emailBodyHtml": "<p>Revised</p>"}, ALICE, rev["scenarioId"], rev["version"])
    out = data.publish(SCENARIOS, rev["scenarioId"], ALICE, rev["version"])
    assert out["emailBodyKey"].startswith(f"scenario-media/{original['scenarioId']}/")
    assert body(data, out["emailBodyKey"]) == "<p>Revised</p>"
    assert objects(data, f"scenario-media/{rev['scenarioId']}/") == []  # the revision's folder is gone


def test_deleting_a_draft_removes_its_folder(data):
    row = draft(data, emailBodyHtml=BODY)
    data.delete(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert objects(data, f"scenario-media/{row['scenarioId']}/") == []


def test_deleting_a_published_record_keeps_its_files(data):
    row = published(data, emailBodyHtml=BODY)
    data.delete(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert body(data, row["emailBodyKey"]) == BODY  # campaigns that used it still resolve it


def test_clearing_the_html_clears_the_key(data):
    row = draft(data, emailBodyHtml=BODY)
    saved = data.save_draft(SCENARIOS, {"emailBodyHtml": ""}, ALICE, row["scenarioId"], row["version"])
    assert saved["emailBodyKey"] is None
    assert "emailBodyHtml" not in data.get(SCENARIOS, row["scenarioId"], ALICE, with_html=True)


def test_html_is_never_logged(data, caplog):
    caplog.set_level(logging.INFO, logger="vshield_data")
    row = draft(data, emailBodyHtml=BODY)
    data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    assert "invoice" not in caplog.text


def test_a_required_html_field_counts_as_filled_once_stored(data):
    needs_body = vd.Entity("scenarios", "scenarioId", "SC", ("emailBodyHtml",), "scenario",
                           media_folder="scenario-media", html_fields=SCENARIOS.html_fields)
    empty = data.save_draft(needs_body, {"scenarioName": "No body"}, ALICE)
    with pytest.raises(vd.Invalid, match="emailBodyHtml"):
        data.publish(needs_body, empty["scenarioId"], ALICE, empty["version"])
    full = data.save_draft(needs_body, {"scenarioName": "With body", "emailBodyHtml": BODY}, ALICE)
    assert data.publish(needs_body, full["scenarioId"], ALICE, full["version"])["status"] == vd.PUBLISHED


# --- roles and the audit log (G3c) -------------------------------------------------

CREATOR = vd.Caller(ALICE, frozenset({vd.CAMPAIGN_CREATOR}), "req-alice")
OTHER_CREATOR = vd.Caller(BOB, frozenset({vd.CAMPAIGN_CREATOR}), "req-bob")
ADMIN = vd.Caller("admin@example.test", frozenset({vd.ADMIN}), "req-admin")
EMPLOYEE = vd.Caller("emp@example.test", frozenset({vd.USER}), "req-emp")


def audit_rows(data):
    day = data.clock()[:10]
    return data.table("audit-log").query(
        KeyConditionExpression=vd.Key("day").eq(day))["Items"]


def test_an_employee_can_read_but_not_author(data):
    row = published(data)
    assert data.get(SCENARIOS, row["scenarioId"], EMPLOYEE)["status"] == vd.PUBLISHED
    with pytest.raises(vd.Forbidden):
        data.save_draft(SCENARIOS, {"scenarioName": "x"}, EMPLOYEE)
    with pytest.raises(vd.Forbidden):
        data.clone(SCENARIOS, row["scenarioId"], EMPLOYEE)


def test_publishing_is_audited_in_the_same_step(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Lure", "emailBodyHtml": BODY}, CREATOR)
    data.publish(SCENARIOS, row["scenarioId"], CREATOR, row["version"])
    (entry,) = audit_rows(data)
    assert entry["action"] == "publish" and entry["recordId"] == row["scenarioId"] and entry["by"] == ALICE
    assert entry["roles"] == [vd.CAMPAIGN_CREATOR] and entry["requestId"] == "req-alice" and entry["source"] == "token"
    assert "invoice" not in str(entry) and "Lure" not in str(entry)


def test_a_failed_publish_leaves_no_audit_row(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Lure"}, CREATOR)
    data.save_draft(SCENARIOS, {"emailSubject": "moved on"}, CREATOR, row["scenarioId"], 1)
    with pytest.raises(vd.Conflict):
        data.publish(SCENARIOS, row["scenarioId"], CREATOR, 1)
    assert audit_rows(data) == []


def test_an_admin_can_delete_anyones_published_record_and_it_is_audited(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Lure"}, CREATOR)
    row = data.publish(SCENARIOS, row["scenarioId"], CREATOR, row["version"])
    with pytest.raises(vd.Forbidden):
        data.delete(SCENARIOS, row["scenarioId"], OTHER_CREATOR, row["version"])
    out = data.delete(SCENARIOS, row["scenarioId"], ADMIN, row["version"])
    assert out["status"] == vd.DELETED and out["deletedBy"] == ADMIN.email
    actions = sorted(e["action"] for e in audit_rows(data))
    assert actions == ["delete", "publish"]


def test_a_published_revision_is_audited_with_its_revision_id(data):
    row = data.save_draft(SCENARIOS, {"scenarioName": "Lure"}, CREATOR)
    row = data.publish(SCENARIOS, row["scenarioId"], CREATOR, row["version"])
    rev = data.start_revision(SCENARIOS, row["scenarioId"], CREATOR)
    data.publish(SCENARIOS, rev["scenarioId"], CREATOR, rev["version"])
    entry = next(e for e in audit_rows(data) if e["action"] == "publish_revision")
    assert entry["recordId"] == row["scenarioId"] and entry["revisionId"] == rev["scenarioId"]


def test_only_admins_read_the_audit_log(data):
    data.audit("approve", vd.Caller("ap@example.test", frozenset({vd.APPROVER})), "campaigns", "CMP-00001",
               decision="APPROVED")
    with pytest.raises(vd.Forbidden):
        data.list_audit(data.clock()[:10], CREATOR)
    rows, _ = data.list_audit(data.clock()[:10], ADMIN)
    assert [r["action"] for r in rows] == ["approve"] and rows[0]["decision"] == "APPROVED"


def test_internal_jobs_are_audited_as_internal(data):
    row = draft(data)  # a plain email: a trusted internal caller
    data.publish(SCENARIOS, row["scenarioId"], ALICE, row["version"])
    (entry,) = audit_rows(data)
    assert entry["source"] == "internal" and entry["roles"] == []


# --- files the browser uploads (a landing page's preview picture) ---------------

PAGES = vd.LANDING_PAGES


def page_draft(data, who=ALICE, **fields):
    return data.save_draft(PAGES, {"landingPageName": "Login", "landingPageHtml": "<h1>Hi</h1>", **fields}, who)


def put_preview(data, page_id, name="preview-image-abc.jpg"):
    key = f"landing-page-media/{page_id}/{name}"
    data.s3.put_object(Bucket=BUCKET, Key=key, Body=b"\xff\xd8jpeg")
    return key


def test_a_preview_upload_is_for_the_owner_s_draft_in_its_own_folder(data):
    row = page_draft(data)
    up = data.file_upload(PAGES, row["landingPageId"], ALICE, "previewImageKey", "image/jpeg")
    assert up["key"].startswith(f"landing-page-media/{row['landingPageId']}/preview-image-") and up["key"].endswith(".jpg")
    assert up["fields"]["Content-Type"] == "image/jpeg" and up["maxBytes"] == vd.FILE_MAX_BYTES
    with pytest.raises(vd.NotFound):  # someone else's draft does not exist for them
        data.file_upload(PAGES, row["landingPageId"], BOB, "previewImageKey", "image/jpeg")
    with pytest.raises(vd.Invalid):
        data.file_upload(PAGES, row["landingPageId"], ALICE, "previewImageKey", "image/svg+xml")
    with pytest.raises(vd.Invalid):
        data.file_upload(PAGES, row["landingPageId"], ALICE, "landingPageKey", "image/jpeg")
    pub = data.publish(PAGES, row["landingPageId"], ALICE, row["version"])
    with pytest.raises(vd.Conflict):
        data.file_upload(PAGES, pub["landingPageId"], ALICE, "previewImageKey", "image/jpeg")


def test_a_saved_preview_must_be_in_the_record_s_folder(data):
    row = page_draft(data)
    other = page_draft(data, BOB)
    good = put_preview(data, row["landingPageId"])
    saved = data.save_draft(PAGES, {"previewImageKey": good}, ALICE, row["landingPageId"], row["version"])
    assert saved["previewImageKey"] == good
    for bad in (put_preview(data, other["landingPageId"]), f"landing-page-media/{row['landingPageId']}/../x.jpg",
                "scenario-media/SC-1/preview.jpg", 42):
        with pytest.raises(vd.Invalid):
            data.save_draft(PAGES, {"previewImageKey": bad}, ALICE, row["landingPageId"], saved["version"])
    cleared = data.save_draft(PAGES, {"previewImageKey": ""}, ALICE, row["landingPageId"], saved["version"])
    assert cleared.get("previewImageKey") is None
    # a first save has no folder yet, so a preview can't come with it
    assert "previewImageKey" not in page_draft(data, previewImageKey=good)


def test_clones_and_revisions_get_their_own_copy_of_the_preview(data):
    row = page_draft(data)
    key = put_preview(data, row["landingPageId"])
    row = data.save_draft(PAGES, {"previewImageKey": key}, ALICE, row["landingPageId"], row["version"])
    pub = data.publish(PAGES, row["landingPageId"], ALICE, row["version"])

    copy = data.clone(PAGES, pub["landingPageId"], BOB)
    assert copy["previewImageKey"].startswith(f"landing-page-media/{copy['landingPageId']}/preview-image-")

    rev = data.start_revision(PAGES, pub["landingPageId"], ALICE)
    assert rev["previewImageKey"].startswith(f"landing-page-media/{rev['landingPageId']}/")
    out = data.publish(PAGES, rev["landingPageId"], ALICE, rev["version"])
    assert out["previewImageKey"].startswith(f"landing-page-media/{pub['landingPageId']}/")
    assert out["previewImageKey"] != key
    assert out["previewImageKey"] in objects(data, f"landing-page-media/{pub['landingPageId']}/")
    assert objects(data, f"landing-page-media/{rev['landingPageId']}/") == []
