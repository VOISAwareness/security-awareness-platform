"""The V3 dry-run report (backend/migration/dry_run_report.py, G5).

DynamoDB is moto's in-memory fake; nothing leaves the process.
"""
import json

import boto3
import pytest
from moto import mock_aws

from migration import dry_run_report as dr

PREFIX = "t"
CF = "https://d36tp8wb28b0en.cloudfront.net/media/abc/pic.png"
HTML = "<!DOCTYPE html><html><body><p>Please review the attached invoice before Friday.</p></body></html>"


def make(client, short, rows):
    keys = dr.TABLES[short]["key"]
    client.create_table(
        TableName=f"{PREFIX}-{short}", BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": k, "KeyType": "HASH" if i == 0 else "RANGE"} for i, k in enumerate(keys)],
        AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in keys],
    )
    t = boto3.resource("dynamodb", region_name="ap-south-1").Table(f"{PREFIX}-{short}")
    for r in rows:
        t.put_item(Item=r)


@pytest.fixture
def client(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        yield boto3.client("dynamodb", region_name="ap-south-1")


def seed(client):
    make(client, "scenarios", [
        {"scenarioId": "SC-045", "scenarioName": "Payroll", "emailBody": HTML, "landingPageId": "LP-001"},
        {"scenarioId": "SC-046", "scenarioName": "Prize", "emailBody": f'<p>See <img src="{CF}"></p>' * 3,
         "landingPageId": "LP-404"},
        {"scenarioId": "custom-1", "scenarioName": ""},
    ])
    make(client, "landing-pages", [{"LandingPageID": "LP-001", "LandingPageName": "Alert", "LandingPageContent": HTML}])
    make(client, "settings", [{"settingId": "counter#SC", "n": 40}])
    make(client, "campaigns", [{"campaignId": "CMP-abc", "campaignName": "Q4", "scenarioId": "SC-045"}])
    make(client, "announcements", [
        {"announcementId": "ANC-001", "kind": "TEMPLATE"},
        {"announcementId": "ANC-002", "kind": "ROLLOUT"},
    ])
    make(client, "recipients", [
        {"campaignId": "CMP-abc", "recipientId": "REC-1", "recipientEmail": "Alice@Example.test"},
        {"campaignId": "CMP-abc", "recipientId": "REC-2", "recipientEmail": "alice@example.test"},
        {"campaignId": "CMP-gone", "recipientId": "REC-3", "recipientEmail": "bob@example.test"},
    ])
    make(client, "users", [
        {"UserID": "U-1", "UserEMailID": "carol@example.test"},
        {"UserID": "U-2", "UserEMailID": "Carol@Example.test"},
        {"UserID": "U-3"},
    ])
    make(client, "scenario-drafts", [
        {"owner": "alice@example.test", "draftId": "SD-a"}, {"owner": "bob@example.test", "draftId": "LD-b"},
    ])
    make(client, "campaigns-catalog", [{"campaignId": "CMP-1"}])


def by_check(report, table, check):
    return [f for f in report["findings"] if f["table"] == table and f["check"] == check]


def test_it_finds_what_would_not_convert(client):
    seed(client)
    report = dr.build_report(dr.read_tables(client, PREFIX), old_domain="d36tp8wb28b0en.cloudfront.net")
    counters = {f["message"].split()[0] if f["level"] == "blocker" else f["message"].split()[3].rstrip(";"): f
                for f in by_check(report, "settings", "counter")}
    assert counters["counter#SC"]["level"] == "blocker" and "behind the highest ID 46" in counters["counter#SC"]["message"]
    assert counters["ANC"]["level"] == "fix"  # no counter yet: the copy must create it
    (odd,) = by_check(report, "scenarios", "odd_ids")
    assert odd["ids"] == ["custom-1"]
    (name,) = by_check(report, "scenarios", "required")
    assert name["ids"] == ["custom-1"] and name["level"] == "fix"
    (ref,) = by_check(report, "scenarios", "reference")
    assert ref["ids"] == ["SC-046"]
    (addr,) = by_check(report, "scenarios", "old_address")
    assert addr["ids"] == ["SC-046"]
    assert {f["message"].split()[1] for f in by_check(report, "scenarios", "html_to_s3")} == {"emailBody"}
    assert "LandingPageContent" in by_check(report, "landing-pages", "pascal_case")[0]["message"]
    (kind,) = by_check(report, "announcements", "kind")
    assert kind["ids"] == ["ANC-002"]


def test_it_finds_collisions_and_orphans(client):
    seed(client)
    report = dr.build_report(dr.read_tables(client, PREFIX))
    (people,) = by_check(report, "users", "collision")
    assert people["level"] == "blocker" and people["ids"] == ["U-1", "U-2"]
    (results,) = by_check(report, "recipients", "collision")
    # results the copy merges or skips on purpose (M1-M3) are "fix", not blockers
    assert results["level"] == "fix" and results["ids"] == ["CMP-abc"] and "furthest" in results["message"]
    (orphan,) = by_check(report, "recipients", "reference")
    assert orphan["level"] == "fix" and orphan["ids"] == ["CMP-gone/REC-3"] and "skips" in orphan["message"]
    (no_email,) = by_check(report, "users", "required")
    assert no_email["level"] == "blocker" and no_email["ids"] == ["U-3"]


def test_it_reports_drafts_and_dropped_tables(client):
    seed(client)
    report = dr.build_report(dr.read_tables(client, PREFIX))
    (drafts,) = by_check(report, "scenario-drafts", "drafts")
    assert "1 scenario and 1 landing page drafts from 2 people" in drafts["message"]
    assert by_check(report, "campaigns-catalog", "dropped")
    assert not by_check(report, "campaigns-catalog", "pascal_case")


def test_a_clean_table_has_no_findings_beyond_its_count(client):
    make(client, "scenarios", [{"scenarioId": "SC-00001", "scenarioName": "Fine"}])
    make(client, "settings", [{"settingId": "counter#SC", "n": 1}])
    report = dr.build_report(dr.read_tables(client, PREFIX))
    assert [(f["table"], f["check"]) for f in report["findings"]] == [("scenarios", "rows"), ("settings", "rows")]
    assert report["totals"] == {"info": 2}


def test_the_report_never_holds_an_email_or_content(client, tmp_path):
    seed(client)
    out = tmp_path / "report"
    code = dr.main(["--table-prefix", PREFIX, "--region", "ap-south-1", "--out", str(out)])
    assert code == 1  # blockers found
    for path in (f"{out}.json", f"{out}.md"):
        text = open(path).read().lower()
        assert "@example.test" not in text and "invoice" not in text and "payroll" not in text
    assert json.load(open(f"{out}.json"))["totals"]["blocker"] >= 3


def test_it_only_reads():
    source = open(dr.__file__).read()
    for write in ("put_item", "update_item", "delete_item", "batch_write", "transact_write", "delete_table",
                  "create_table", "update_table"):
        assert write not in source, write


def test_ids_of_tables_keyed_by_email_are_masked():
    # points-ledger and scenario-drafts are keyed by owner, user-list-members
    # by email: the example IDs must not carry an address.
    tables = {
        "user-lists": [{"userListId": "UL-1"}],
        "user-list-members": [{"userListId": "UL-GONE", "email": "jane.doe@example.com"}],
        "points-ledger": [{"owner": "jane.doe@example.com", "entryId": "e1", "note": "d" * 120000}],
        "scenario-drafts": [{"owner": "bob@example.com", "draftId": "XX-1"}],
    }
    report = dr.build_report(tables)
    text = json.dumps(report) + dr.markdown(report)
    assert "@" not in text
    assert "example.com" not in text
    ids = [i for f in report["findings"] for i in f.get("ids", [])]
    assert ids and all(i.startswith(("email#", "UL-GONE/email#")) or "email#" in i for i in ids)
    # the same address always gives the same hash
    assert dr.mask("jane.doe@example.com/e1").split("/")[0] == dr.mask("Jane.Doe@example.com").split("/")[0]


def test_a_binary_column_does_not_break_the_size_check():
    from boto3.dynamodb.types import Binary

    row = {"scenarioId": "SC-1", "scenarioName": "x", "thumb": Binary(b"\x00\x01" * 500), "raw": b"abc",
           "tags": {"a", "b"}}
    assert dr.size_of(row) > 1000
    report = dr.build_report({"scenarios": [row]})
    assert report["tables"] == {"scenarios": 1}


def test_a_campaign_with_a_campaignTitle_is_not_missing_its_title(client):
    # the app writes campaignTitle; an earlier version of this check only knew the older spellings
    make(client, "campaigns", [{"campaignId": "CMP-1", "campaignTitle": "Q4 payroll"}])
    make(client, "settings", [{"settingId": "counter#SC", "n": 1}])
    report = dr.build_report(dr.read_tables(client, PREFIX))
    assert not by_check(report, "campaigns", "required")
