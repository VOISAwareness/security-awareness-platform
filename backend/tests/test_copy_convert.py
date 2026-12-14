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
            "campaigns": table(db, "src-campaigns", [("campaignId", "HASH")]),
            "announcements": table(db, "src-announcements", [("announcementId", "HASH")]),
            "recipients": table(db, "src-recipients", [("campaignId", "HASH"), ("recipientId", "RANGE")]),
            "events": table(db, "src-events", [("campaignId", "HASH"), ("eventId", "RANGE")]),
            **{t: table(db, f"src-{t}", [(k, "HASH")]) for t, k in (
                ("users", "UserID"), ("user-lists", "userListId"), ("sender-identities", "id"),
                ("training-paths", "TrainingPathID"), ("training-videos", "TrainingVideoID"),
                ("training-quizzes", "TrainingQuizID"), ("training-certificates", "TrainingCertificateID"),
                ("training-packages", "PackageID"), ("gamification-rules", "EventOperation"))},
            "user-list-members": table(db, "src-user-list-members", [("userListId", "HASH"), ("email", "RANGE")]),
            "training-assignments": table(db, "src-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")]),
            "points-ledger": table(db, "src-points-ledger", [("owner", "HASH"), ("entryId", "RANGE")]),
            "notification-reads": table(db, "src-notification-reads", [("owner", "HASH")]),
        }
        dst = {
            "scenarios": table(db, "dst-scenarios", [("scenarioId", "HASH")], V3_INDEXES),
            "landing-page-catalogue": table(db, "dst-landing-page-catalogue", [("landingPageId", "HASH")], V3_INDEXES),
            "settings": table(db, "dst-settings", [("settingId", "HASH")]),
            "audit-log": table(db, "dst-audit-log", [("day", "HASH"), ("entryId", "RANGE")]),
            "campaigns": table(db, "dst-campaigns", [("campaignId", "HASH")]),
            "announcement-templates": table(db, "dst-announcement-templates", [("templateId", "HASH")]),
            "announcement-rollout": table(db, "dst-announcement-rollout", [("rolloutId", "HASH")]),
            "campaign-outcome": table(db, "dst-campaign-outcome", [("campaignId", "HASH"), ("recipientEmail", "RANGE")]),
            "announcement-outcome": table(db, "dst-announcement-outcome",
                                          [("rolloutId", "HASH"), ("recipientEmail", "RANGE")]),
            "events": table(db, "dst-events", [("campaignId", "HASH"), ("eventId", "RANGE")]),
            **{t: table(db, f"dst-{t}", [(k, "HASH")]) for t, k in (
                ("master-user-database", "userEmail"), ("userlists-data", "userListId"),
                ("sender-identities", "senderIdentityId"), ("training-paths", "trainingPathId"),
                ("training-videos", "trainingVideoId"), ("training-quizzes", "trainingQuizId"),
                ("training-certificates", "trainingCertificateId"), ("training-packages", "packageId"),
                ("gamification-rules", "scopeId"))},
            "userlists-recipient-wise": table(db, "dst-userlists-recipient-wise", [("userListId", "HASH"), ("email", "RANGE")]),
            "training-assignments": table(db, "dst-training-assignments", [("userEmail", "HASH"), ("assignmentId", "RANGE")]),
            "points-ledger": table(db, "dst-points-ledger", [("userEmail", "HASH"), ("entryId", "RANGE")]),
            "notification-reads": table(db, "dst-notification-reads", [("owner", "HASH")]),
            "scenario-drafts": table(db, "dst-scenario-drafts", [("owner", "HASH"), ("draftId", "RANGE")]),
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


def test_drafts_move_unchanged_and_a_rerun_keeps_what_the_app_wrote(env):
    """The editors' autosave moves as it is (M39): same keys, the owner
    lower-cased, marked copiedAt; a re-run leaves a draft the app rewrote."""
    seed(env)
    env["src"]["scenario-drafts"].put_item(Item={"owner": "Carol@Example.test", "draftId": "SD-z", "rev": 3,
                                                 "body": b"\x78\x9c packed", "version": 2})
    report = copier(env).run()
    assert "not_converted_yet" not in report
    table = next(t for t in report["tables"] if t["source"] == "scenario-drafts")
    assert table["written"] == 3 and not table["failed"]
    carol = env["dst"]["scenario-drafts"].get_item(Key={"owner": "carol@example.test", "draftId": "SD-z"})["Item"]
    assert carol["rev"] == 3 and bytes(carol["body"]) == b"\x78\x9c packed" and carol["version"] == 2
    assert carol["copiedAt"]
    # the app saves it in V3: the whole row, without copiedAt
    env["dst"]["scenario-drafts"].put_item(Item={"owner": "carol@example.test", "draftId": "SD-z", "rev": 4})
    copier(env).run()
    assert env["dst"]["scenario-drafts"].get_item(
        Key={"owner": "carol@example.test", "draftId": "SD-z"})["Item"] == {"owner": "carol@example.test",
                                                                            "draftId": "SD-z", "rev": 4}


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



# --- part 2: campaigns, announcements, results, events -----------------------------

def seed_campaigns(env):
    c = env["src"]["campaigns"]
    c.put_item(Item={"campaignId": "CMP-3f9a", "CampaignTitle": "Q4 payroll", "ScenarioID": "SC-046",
                     "status": "SENT", "createdBy": ALICE, "createdAt": "2026-11-01T09:00:00Z",
                     "updatedAt": "2026-11-02T09:00:00Z", "emailBody": HTML, "landingPageContent": "<div>caught</div>",
                     "TestCampaign": False})
    c.put_item(Item={"campaignId": "CMP-77aa", "campaignName": "Draft one", "status": "DRAFT", "createdBy": ALICE})
    c.put_item(Item={"campaignId": "CMP-0ld", "CampaignTitle": "Legacy", "CampaignStatus": "COMPLETED"})
    a = env["src"]["announcements"]
    a.put_item(Item={"announcementId": "ANC-001", "kind": "TEMPLATE", "announcementScenarioName": "Kickoff",
                     "announcementTrainingPathId": "TP-002", "announcementEmailBody": "<p>Hello</p>"})
    a.put_item(Item={"announcementId": "ANR-001", "kind": "ROLLOUT", "announcementCampaignTitle": "Wave 1",
                     "selectedListId": "UL-1", "announcementStartTime": "2026-12-01T09:00", "startAt": "2026-12-01T09:00:00Z", "status": "ONGOING",
                     "createdBy": ALICE, "announcementEmailBody": "<p>Ack please</p>", "trainingPathAttached": "TP-002"})
    a.put_item(Item={"announcementId": "ANR-002", "kind": "ROLLOUT", "status": "DRAFT", "createdBy": ALICE})
    a.put_item(Item={"announcementId": "XYZ-1"})
    r = env["src"]["recipients"]
    r.put_item(Item={"campaignId": "CMP-3f9a", "recipientId": "REC-1", "recipientEmail": "Carol@Example.test",
                     "sentAt": "2026-11-01T09:01:00Z", "clickedAt": "2026-11-01T10:00:00Z", "trackingToken": "tok-1"})
    r.put_item(Item={"campaignId": "CMP-3f9a", "recipientId": "REC-2", "recipientEmail": "carol@example.test",
                     "sentAt": "2026-11-01T09:01:00Z"})
    r.put_item(Item={"campaignId": "CMP-3f9a", "recipientId": "REC-3", "recipientEmail": "dan@example.test",
                     "sendStatus": "FAILED"})
    r.put_item(Item={"campaignId": "ANR-001", "recipientId": "u-9", "recipientEmail": "erin@example.test",
                     "kind": "ANNOUNCEMENT", "sentAt": "2026-12-01T09:01:00Z", "acknowledged": True})
    env["src"]["events"].put_item(Item={"campaignId": "CMP-3f9a", "eventId": "EVT-1", "eventType": "CLICK",
                                        "url": f"https://{OLD}/api/track/x"})


def test_campaigns_keep_their_columns_and_html_in_s3(env):
    # M33: today's column names kept (renaming them only broke today's code), HTML in S3
    seed_campaigns(env)
    report = copier(env).run()
    c = got(env, "campaigns", "campaignId", "CMP-3f9a")
    assert c["CampaignTitle"] == "Q4 payroll" and c["ScenarioID"] == "SC-046" and c["TestCampaign"] is False
    assert c["status"] == "SENT" and "draftOwner" not in c  # status kept as it is
    assert c["updatedAt"] == "2026-11-02T09:00:00Z" and c["createdBy"] == ALICE and "modifiedAt" not in c
    assert c["emailBodyKey"].startswith("campaign-media/CMP-3f9a/") and NEW in body(env, c["emailBodyKey"])
    assert body(env, c["landingPageKey"]) == "<div>caught</div>"
    assert c["legacyHtml"] == {"emailBodyKey": "emailBody", "landingPageKey": "landingPageContent"}
    assert c["version"] == cc.COPY_VERSION and not {"emailBody", "landingPageContent"} & set(c)
    draft = got(env, "campaigns", "campaignId", "CMP-77aa")
    assert draft["campaignName"] == "Draft one" and "draftOwner" not in draft
    legacy = got(env, "campaigns", "campaignId", "CMP-0ld")
    assert legacy["status"] == "COMPLETED" and legacy["CampaignStatus"] == "COMPLETED"  # the status index needs one
    assert legacy["statusAdded"] is True and "statusAdded" not in c
    (camp,) = (t for t in report["tables"] if t["source"] == "campaigns")
    assert camp["by_status"] == {"SENT": 1, "DRAFT": 1, "COMPLETED": 1}


def test_announcements_split_into_templates_and_rollouts(env):
    seed_campaigns(env)
    report = copier(env).run()
    t = got(env, "announcement-templates", "templateId", "ANC-001")
    assert t["templateName"] == "Kickoff" and t["suggestedTrainingPathId"] == "TP-002" and t["status"] == "PUBLISHED"
    assert t["createdBy"] == cc.TEMPLATE_AUTHOR and "kind" not in t and "announcementId" not in t
    assert body(env, t["emailBodyKey"]) == "<p>Hello</p>" and t["emailBodyKey"].startswith("announcement-template-media/")
    ro = got(env, "announcement-rollout", "rolloutId", "ANR-001")
    assert ro["rolloutTitle"] == "Wave 1" and ro["userListId"] == "UL-1" and ro["startAt"] == "2026-12-01T09:00:00Z"
    assert ro["startLocalTime"] == "2026-12-01T09:00"  # the wizard's wall-clock time, kept beside the instant
    assert ro["trainingPathId"] == "TP-002" and ro["status"] == "ONGOING" and "draftOwner" not in ro
    assert got(env, "announcement-rollout", "rolloutId", "ANR-002")["draftOwner"] == ALICE
    (ann,) = (t for t in report["tables"] if t["source"] == "announcements")
    assert ann["failed"] == ["XYZ-1"] and ann["by_target"] == {"announcement-templates": 1, "announcement-rollout": 2}
    assert report["ok"] is False  # a failed row fails the run


def test_results_split_and_keep_their_fields(env):
    # M34: a campaign result keeps every column under its own name (recipientId
    # too), keyed by the lower-cased email; no YES/NO flags, no who-and-when block
    seed_campaigns(env)
    copier(env).run()
    carol = env["dst"]["campaign-outcome"].get_item(
        Key={"campaignId": "CMP-3f9a", "recipientEmail": "carol@example.test"})["Item"]
    assert carol["recipientId"] == "REC-1" and carol["trackingToken"] == "tok-1" and carol["clickedAt"]
    assert not {"successfullySent", "clicked", "opened", "legacyRecipientId", "modifiedAt"} & set(carol)
    assert carol["version"] == cc.COPY_VERSION
    dan = env["dst"]["campaign-outcome"].get_item(
        Key={"campaignId": "CMP-3f9a", "recipientEmail": "dan@example.test"})["Item"]
    assert dan["recipientId"] == "REC-3"
    erin = env["dst"]["announcement-outcome"].get_item(
        Key={"rolloutId": "ANR-001", "recipientEmail": "erin@example.test"})["Item"]
    assert erin["acknowledged"] is True and "kind" not in erin and "campaignId" not in erin


def test_the_same_person_twice_becomes_one_row_and_is_reported(env):
    seed_campaigns(env)
    report = copier(env).run()
    (rec,) = (t for t in report["tables"] if t["source"] == "recipients")
    assert rec["collisions"] == ["CMP-3f9a/REC-2"]  # REC-1 got further (it clicked)
    assert rec["written"] == 3 and rec["source_keys_checksum"] == rec["written_keys_checksum"]
    assert env["dst"]["campaign-outcome"].scan()["Count"] == 2


def test_events_are_copied_with_the_new_domain(env):
    seed_campaigns(env)
    copier(env).run()
    e = env["dst"]["events"].get_item(Key={"campaignId": "CMP-3f9a", "eventId": "EVT-1"})["Item"]
    assert e["url"] == f"https://{NEW}/api/track/x" and e["eventType"] == "CLICK"


def test_part_two_reruns_the_same(env):
    seed_campaigns(env)
    first = copier(env).run()
    second = copier(env).run()
    assert first["tables"] == second["tables"]
    text = json.dumps(second, default=str) + cc.markdown(second)
    assert "@" not in text and "Q4 payroll" not in text


def test_report_ids_never_carry_an_email():
    from migration import copy_convert as cc

    assert "@" not in cc.mask("CMP-1/jane.doe@example.com")
    assert cc.mask("CMP-1/rec-9") == "CMP-1/rec-9"
    assert cc.mask("CMP-1/Jane.Doe@example.com") == cc.mask("CMP-1/jane.doe@example.com")



# --- part 3: people, lists, senders, training, assignments, points, rules ------------

def seed_people(env):
    src = env["src"]
    src["users"].put_item(Item={"UserID": "U-1", "UserEMailID": "Carol@Example.test", "UserName": "Carol",
                                "Department": "Finance", "HookRate%": 5, "CurrentBadge": "Level1",
                                "GamificationPoint": 120, "modifiedAt": "2026-11-01T00:00:00Z"})
    src["users"].put_item(Item={"UserID": "U-2", "UserEMailID": "carol@example.test", "UserName": "Carol R",
                                "modifiedAt": "2026-12-01T00:00:00Z"})
    src["users"].put_item(Item={"UserID": "U-3"})
    src["user-lists"].put_item(Item={"userListId": "UL-1", "userListName": "Finance"})
    src["user-lists"].put_item(Item={"userListId": "UL-2", "userListName": "Old", "deletedAt": "2026-10-01T00:00:00Z"})
    src["user-list-members"].put_item(Item={"userListId": "UL-1", "email": "Dan@Example.test"})
    src["user-list-members"].put_item(Item={"userListId": "UL-1", "email": "dan@example.test"})
    src["sender-identities"].put_item(Item={"id": "em-1a2b", "email": "No-Reply@Example.test", "status": "ACTIVE"})
    src["training-paths"].put_item(Item={"TrainingPathID": "TP-001", "TrainingPathName": "Basics",
                                         "Thumbnail(CoverImage)": "cover-1", "TrainingVideoAttached": "TV-001"})
    src["training-certificates"].put_item(Item={"TrainingCertificateID": "TC-001", "TrainingCertificateName": "Cert",
                                                "Certificate(html)": "<div>Well done</div>"})
    src["training-videos"].put_item(Item={"TrainingVideoID": "TV-009", "deletedAt": "2026-10-01T00:00:00Z"})
    src["training-assignments"].put_item(Item={"owner": "Erin@Example.test", "assignmentId": "A-1",
                                               "TrainingPathID": "TP-001", "trainingStatus": "COMPLETED"})
    src["points-ledger"].put_item(Item={"owner": "erin@example.test", "entryId": "CMP-1#REPORTED", "points": 80})
    src["points-ledger"].put_item(Item={"owner": "erin@example.test", "entryId": "TOTAL", "points": 80, "board": "GLOBAL"})
    for event, points in (("Opened", 0), ("Clicked", -30), ("Compromised", -50), ("Reported", 80)):
        src["gamification-rules"].put_item(Item={"EventOperation": event, "PointsAssigned": points,
                                                 "LastModifiedOn": f"2026-11-0{abs(points) % 9 + 1}T00:00:00Z",
                                                 "ModifiedBy": "admin@example.test"})


def report_of(report, source):
    return next(t for t in report["tables"] if t["source"] == source)


def test_people_are_keyed_by_email_and_merged(env):
    seed_people(env)
    report = copier(env).run()
    carol = got(env, "master-user-database", "userEmail", "carol@example.test")
    assert carol["legacyUserId"] == "U-2" and carol["userName"] == "Carol R"  # the most recently changed
    users = report_of(report, "users")
    assert users["collisions"] == ["U-1"] and users["failed"] == ["U-3"]  # U-3 has no email
    assert users["written"] == 1  # U-1 merged into U-2, U-3 failed: nothing lost silently
    env["src"]["users"].delete_item(Key={"UserID": "U-2"})
    env["dst"]["master-user-database"].delete_item(Key={"userEmail": "carol@example.test"})
    copier(env).run()
    carol = got(env, "master-user-database", "userEmail", "carol@example.test")
    assert carol["hookRate"] == 5 and carol["currentBadgeId"] == "Level1" and carol["totalPoints"] == 120
    assert carol["department"] == "Finance" and carol["isActive"] is True
    assert not {"UserEMailID", "UserID", "HookRate%", "GamificationPoint"} & set(carol)


def test_lists_members_and_senders(env):
    seed_people(env)
    report = copier(env).run()
    assert got(env, "userlists-data", "userListId", "UL-1")["recordStatus"] == "ACTIVE"
    assert got(env, "userlists-data", "userListId", "UL-2")["recordStatus"] == "DELETED"
    members = env["dst"]["userlists-recipient-wise"].scan()["Items"]
    assert [m["email"] for m in members] == ["dan@example.test"]
    assert len(report_of(report, "user-list-members")["collisions"]) == 1
    sender = got(env, "sender-identities", "senderIdentityId", "em-1a2b")
    # as typed: SES knows the address that way (M29); legacyColumns keeps the way back
    assert sender["email"] == "No-Reply@Example.test" and sender["status"] == "ACTIVE" and "id" not in sender
    assert sender["legacyColumns"] == {"email": "email", "status": "status"}
    assert got(env, "userlists-data", "userListId", "UL-1")["legacyColumns"] == {"userListName": "userListName"}


def test_training_gets_camel_case_and_the_certificate_html_in_s3(env):
    seed_people(env)
    copier(env).run()
    path = got(env, "training-paths", "trainingPathId", "TP-001")
    assert path["trainingPathName"] == "Basics" and path["coverImageId"] == "cover-1"
    assert path["trainingVideoAttached"] == "TV-001" and path["status"] == "PUBLISHED"
    assert not {"TrainingPathID", "Thumbnail(CoverImage)"} & set(path)
    cert = got(env, "training-certificates", "trainingCertificateId", "TC-001")
    assert cert["certificateKey"].startswith("certificate-media/TC-001/") and body(env, cert["certificateKey"]) == \
        "<div>Well done</div>"
    assert "Certificate(html)" not in cert and "certificateHtml" not in cert
    assert got(env, "training-videos", "trainingVideoId", "TV-009")["status"] == "DELETED"


def test_assignments_and_points_belong_to_the_email(env):
    seed_people(env)
    copier(env).run()
    a = env["dst"]["training-assignments"].get_item(Key={"userEmail": "erin@example.test", "assignmentId": "A-1"})["Item"]
    assert a["trainingPathId"] == "TP-001" and a["trainingStatus"] == "COMPLETED" and "owner" not in a
    total = env["dst"]["points-ledger"].get_item(Key={"userEmail": "erin@example.test", "entryId": "TOTAL"})["Item"]
    assert total["points"] == 80 and total["board"] == "GLOBAL"
    assert env["dst"]["points-ledger"].scan()["Count"] == 2


def test_rules_become_one_default_row(env):
    seed_people(env)
    report = copier(env).run()
    rule = got(env, "gamification-rules", "scopeId", "DEFAULT")
    assert (rule["opened"], rule["clicked"], rule["compromised"], rule["reported"]) == (0, -30, -50, 80)
    assert rule["scopeType"] == "DEFAULT" and rule["modifiedBy"] == "admin@example.test"
    assert report_of(report, "gamification-rules")["failed"] == []


def test_part_three_reruns_the_same_and_reports_no_emails(env):
    seed_people(env)
    first = copier(env).run()
    second = copier(env).run()
    assert first["tables"] == second["tables"]
    text = json.dumps(second, default=str) + cc.markdown(second)
    assert "@" not in text and "carol" not in text.lower() and "erin" not in text.lower()


# --- skip rules (decisions M1-M3) -------------------------------------------

def seed_leftovers(env):
    seed(env)
    seed_campaigns(env)
    env["src"]["announcements"].delete_item(Key={"announcementId": "XYZ-1"})  # that one fails on purpose elsewhere
    r = env["src"]["recipients"]
    r.put_item(Item={"campaignId": "CMP-gone", "recipientId": "REC-9", "recipientEmail": "ghost@example.test"})
    r.put_item(Item={"campaignId": "CMP-3f9a", "recipientId": "REC-10"})  # names nobody
    r.put_item(Item={"campaignId": "CMP-3f9a", "recipientId": "REC-11", "recipientEmail": "  "})
    env["src"]["scenarios"].put_item(Item={"scenarioId": "fwf", "scenarioName": "test", "createdBy": ALICE})
    env["src"]["landing-pages"].put_item(Item={"LandingPageID": "nmnm", "LandingPageName": "x"})


def table_report(report, source):
    (t,) = (t for t in report["tables"] if t["source"] == source)
    return t


def test_leftovers_are_skipped_and_listed_not_failed(env):
    seed_leftovers(env)
    report = copier(env).run()
    results = table_report(report, "recipients")
    assert results["skipped"] == {
        "no_email": ["CMP-3f9a/REC-10", "CMP-3f9a/REC-11"],
        "orphan_result": ["CMP-gone/REC-9"],
    }
    assert results["failed"] == [] and report["ok"] is True
    assert table_report(report, "scenarios")["skipped"] == {"odd_id": ["fwf"]}
    assert table_report(report, "landing-pages")["skipped"] == {"odd_id": ["nmnm"]}
    assert got(env, "scenarios", "scenarioId", "fwf") is None
    # nothing for the orphan reached the target; the real results did
    assert env["dst"]["campaign-outcome"].get_item(
        Key={"campaignId": "CMP-gone", "recipientEmail": "ghost@example.test"}).get("Item") is None
    assert got_outcome(env, "CMP-3f9a", "dan@example.test")


def got_outcome(env, campaign, email):
    return env["dst"]["campaign-outcome"].get_item(Key={"campaignId": campaign, "recipientEmail": email}).get("Item")


def test_every_source_row_is_accounted_for(env):
    # skipped rows count in the key checksum, so "Keys match" still proves nothing was lost silently
    seed_leftovers(env)
    for t in copier(env).run()["tables"]:
        assert t["source_keys_checksum"] == t["written_keys_checksum"], t["source"]


def test_the_report_lists_skips_without_emails(env):
    seed_leftovers(env)
    report = copier(env).run()
    text = json.dumps(report) + cc.markdown(report)
    assert "@" not in text
    assert "orphan_result 1" in cc.markdown(report)


def test_strict_turns_the_skip_rules_off(env):
    seed_leftovers(env)
    report = copier(env, strict=True).run()
    results = table_report(report, "recipients")
    assert results["skipped"] == {}
    assert len(results["failed"]) == 2          # the two without an email now fail, as before
    assert report["ok"] is False
    assert got(env, "scenarios", "scenarioId", "fwf")  # copied like any other row


def test_too_many_skips_fails_the_table_and_writes_nothing_from_it(env):
    seed_leftovers(env)
    r = env["src"]["recipients"]
    for i in range(5):
        r.put_item(Item={"campaignId": f"CMP-gone-{i}", "recipientId": "REC-1", "recipientEmail": f"x{i}@example.test"})
    report = copier(env, max_skipped=4).run()
    results = table_report(report, "recipients")
    assert report["ok"] is False
    assert any("more than the 4 allowed" in f for f in results["failed"])
    assert results["written"] == 0
    assert got_outcome(env, "CMP-3f9a", "dan@example.test") is None


def test_a_missing_campaigns_table_does_not_turn_every_result_into_an_orphan(env):
    # the guard against a systemic mistake: with no campaigns read, 3+ results would all look orphaned
    seed_campaigns(env)
    env["src"]["campaigns"].delete_item(Key={"campaignId": "CMP-3f9a"})
    report = copier(env, max_skipped=2).run()
    assert report["ok"] is False


# --- a faster, resumable run -------------------------------------------------


def comparable(report):
    """A report without the one field that tells a resumed run apart."""
    return [{k: v for k, v in t.items() if k not in ("written", "already_there")} for t in report["tables"]]


def test_several_workers_make_the_same_target_as_one(env):
    seed_people(env)
    one = copier(env).run()
    again = copier(env, workers=4).run()
    assert one["tables"] == again["tables"]


def test_resume_leaves_rows_already_there_and_writes_only_the_missing(env):
    seed_people(env)
    seed_campaigns(env)
    full = copier(env).run()
    env["dst"]["points-ledger"].delete_item(Key={"userEmail": "erin@example.test", "entryId": "CMP-1#REPORTED"})
    resumed = copier(env, resume=True, workers=4).run()
    ledger = table_report(resumed, "points-ledger")
    assert ledger["written"] == 1 and ledger["already_there"] == 1
    assert env["dst"]["points-ledger"].get_item(
        Key={"userEmail": "erin@example.test", "entryId": "CMP-1#REPORTED"}).get("Item")
    # every other table is just "already there", and the report still adds up
    for t in resumed["tables"]:
        if t["source"] not in ("points-ledger", "gamification-rules"):
            assert t["written"] == 0
        if not t["failed"]:
            assert t["source_keys_checksum"] == t["written_keys_checksum"]
    assert comparable(resumed) == comparable(full)


def test_resume_does_not_write_or_upload_rows_that_are_there(env, monkeypatch):
    seed(env)
    copier(env).run()
    writes = []
    original = env["db"].meta.client.put_item
    monkeypatch.setattr(env["db"].meta.client, "put_item", lambda **kw: writes.append(kw) or original(**kw))
    uploads = []
    original_put = env["s3"].put_object
    monkeypatch.setattr(env["s3"], "put_object", lambda **kw: uploads.append(kw) or original_put(**kw))
    copier(env, resume=True).run()
    assert writes == [] and uploads == []


def test_without_resume_a_changed_source_still_refreshes_an_unedited_row(env):
    seed(env)
    copier(env).run()
    env["src"]["scenarios"].update_item(Key={"scenarioId": "SC-046"}, UpdateExpression="SET scenarioName = :n",
                                        ExpressionAttributeValues={":n": "Renamed at the source"})
    copier(env).run()
    assert got(env, "scenarios", "scenarioId", "SC-046")["scenarioName"] == "Renamed at the source"
    env["src"]["scenarios"].update_item(Key={"scenarioId": "SC-046"}, UpdateExpression="SET scenarioName = :n",
                                        ExpressionAttributeValues={":n": "Renamed again"})
    copier(env, resume=True).run()
    assert got(env, "scenarios", "scenarioId", "SC-046")["scenarioName"] == "Renamed at the source"


def test_the_report_shows_the_already_there_column_only_when_resuming(env):
    seed(env)
    assert "Already there" not in cc.markdown(copier(env).run())
    text = cc.markdown(copier(env, resume=True).run())
    assert "Already there" in text
    header, divider = text.splitlines()[4:6]
    assert header.count("|") == divider.count("|")


def test_a_credentials_hiccup_is_retried_and_a_lasting_one_fails_the_row_not_the_run(env, monkeypatch):
    from botocore.exceptions import CredentialRetrievalError
    seed(env)
    monkeypatch.setattr(cc.time, "sleep", lambda s: None)
    client = env["db"].meta.client
    original = client.put_item
    calls = {"n": 0}

    def flaky(**kw):
        calls["n"] += 1
        if calls["n"] <= 2:
            raise CredentialRetrievalError(provider="container-role", error_msg="500")
        return original(**kw)

    monkeypatch.setattr(client, "put_item", flaky)
    report = copier(env).run()
    assert report["ok"] is True and calls["n"] > 2

    def broken(**kw):
        raise CredentialRetrievalError(provider="container-role", error_msg="500")

    monkeypatch.setattr(client, "put_item", broken)
    report = copier(env).run()
    assert report["ok"] is False and any(t["failed"] for t in report["tables"])


def test_progress_is_reported_every_so_many_rows(env, monkeypatch):
    seed_campaigns(env)
    monkeypatch.setattr(cc, "PROGRESS_EVERY", 1)
    seen = []
    copier(env, progress=lambda table, done, total: seen.append((table, done, total))).run()
    assert ("recipients", 1, 3) in seen


def test_a_refused_write_is_reported_with_the_services_reason_and_no_row_content(env, monkeypatch):
    from botocore.exceptions import ClientError
    seed_campaigns(env)
    client = env["db"].meta.client
    original = client.put_item

    def refuse(**kw):
        if kw["TableName"] == "dst-campaigns":
            raise ClientError({"Error": {"Code": "ValidationException",
                                         "Message": "One or more parameter values are not valid."}}, "PutItem")
        return original(**kw)

    monkeypatch.setattr(client, "put_item", refuse)
    report = copier(env).run()
    campaigns = table_report(report, "campaigns")
    assert campaigns["failed"]
    assert sum(campaigns["failed_reasons"].values()) == len(campaigns["failed"])
    assert any(r.startswith("ValidationException") for r in campaigns["failed_reasons"])
    text = cc.markdown(report)
    assert "Why campaigns rows failed:" in text and "ValidationException" in text
    assert "@" not in text


def test_a_null_column_is_left_out_so_an_index_key_is_never_null(env):
    # 10 sandbox campaigns had StartTime = NULL; the real table's status-startAt index refused them
    seed_campaigns(env)
    env["src"]["campaigns"].put_item(Item={"campaignId": "CMP-nostart", "CampaignTitle": "No start", "StartTime": None,
                                           "status": "DRAFT", "createdBy": ALICE})
    report = copier(env).run()
    assert table_report(report, "campaigns")["failed"] == []
    row = env["dst"]["campaigns"].get_item(Key={"campaignId": "CMP-nostart"})["Item"]
    assert "startAt" not in row and row["status"] == "DRAFT"
    assert env["dst"]["campaigns"].get_item(Key={"campaignId": "CMP-3f9a"})["Item"]["status"]


# --- rows copied unchanged: settings and notification-reads (M30) ----------------

TARGETS = {"settingId": "insights-targets", "targets": {"clickRate": 10}, "version": 3,
           "modifiedBy": "admin@example.test", "modifiedAt": "2026-11-01T00:00:00+00:00"}


def seed_settings(env):
    env["src"]["settings"].put_item(Item={"settingId": "counter#SC", "n": 40})
    env["src"]["settings"].put_item(Item=TARGETS)
    env["src"]["settings"].put_item(Item={"settingId": "report-pull#state", "lastPulledAt": "2026-12-01T00:00:00Z"})
    env["src"]["notification-reads"].put_item(Item={"owner": "Erin@Example.test", "readIds": {"camp:CMP-1", "ann:ANR-2"},
                                                    "readAllAt": "2026-12-01T00:00:00Z"})


def test_settings_and_read_state_are_copied_unchanged(env):
    seed_settings(env)
    report = copier(env).run()
    targets = got(env, "settings", "settingId", "insights-targets")
    assert {k: v for k, v in targets.items() if k != "copiedAt"} == TARGETS  # its own version kept: the lock
    assert targets["copiedAt"] == "2026-12-11T09:00:00.000Z"
    assert got(env, "settings", "settingId", "report-pull#state")["lastPulledAt"] == "2026-12-01T00:00:00Z"
    assert got(env, "settings", "settingId", "counter#SC")["n"] == 40  # set by the counters step, not copied
    settings = report_of(report, "settings")
    assert settings["skipped"] == {"counter": ["counter#SC"]} and settings["written"] == 2
    reads = got(env, "notification-reads", "owner", "erin@example.test")
    assert reads["readIds"] == {"camp:CMP-1", "ann:ANR-2"} and reads["readAllAt"] == "2026-12-01T00:00:00Z"
    for t in report["tables"]:
        assert t["source_keys_checksum"] == t["written_keys_checksum"], t["source"]


def test_a_re_run_refreshes_the_copy_s_rows_but_never_the_app_s(env):
    seed_settings(env)
    copier(env).run()
    # today's targets change before the flip: a re-run brings the change
    env["src"]["settings"].put_item(Item={**TARGETS, "targets": {"clickRate": 8}, "version": 4})
    copier(env).run()
    assert got(env, "settings", "settingId", "insights-targets")["version"] == 4
    # after the flip the app saves the targets in V3 (no copiedAt): a re-run leaves them
    env["dst"]["settings"].put_item(Item={**TARGETS, "targets": {"clickRate": 5}, "version": 5})
    report = copier(env).run()
    assert got(env, "settings", "settingId", "insights-targets")["targets"] == {"clickRate": 5}
    assert report_of(report, "settings")["kept_changed_in_target"]
