"""tracking's catalogue landing page from V3 landing-page-catalogue, its HTML
in S3 (CONTENT_MODEL=v3, decision M38), and the wiring that puts tracking on
the content switch.

Today's landing-pages table is filled, the copy script itself fills V3, then
the same page is shown in both modes and compared. moto's in-memory DynamoDB
and S3; nothing leaves the process. The wiring tests read the .tf text.
"""
import importlib.util
import re
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc

BACKEND = Path(__file__).resolve().parents[1]
TF = BACKEND.parent / "infra" / "terraform"
REGION = "ap-south-1"
PAGE = {"LandingPageID": "LP-001", "LandingPageName": "Oops", "LandingPageContent":
        "<div><h1>Oops, {{userName}}!</h1><p>That was a test.</p><a href=\"#training\">Learn more</a></div>"}
CAMPAIGN = {"campaignId": "CMP-1", "landingPageId": "LP-001", "trainingId": "TP-1", "appBaseUrl": "https://app.example"}
PERSON = {"campaignId": "CMP-1", "recipientId": "R-ana", "recipientEmail": "ana@x.example", "recipientName": "Ana"}


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    for name in ("AWS_PROFILE", "CONTENT_MODEL", "LANDING_PAGES_TABLE", "LANDING_PAGE_CATALOGUE_TABLE",
                 "V3_LANDING_PAGE_CATALOGUE_TABLE"):
        monkeypatch.delenv(name, raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("CONTENT_BUCKET", "assets"), ("RECIPIENTS_TABLE", "t-recipients"),
                        ("EVENTS_TABLE", "t-events"), ("TRACKING_TOKEN_INDEX", "trackingToken-index")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        for name, key in (("t-landing-pages", "LandingPageID"), ("t-v3-landing-page-catalogue", "landingPageId"),
                          ("t-settings", "settingId"), ("t-v3-settings", "settingId")):
            db.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}])
        db.Table("t-landing-pages").put_item(Item=PAGE)
        report = cc.Copier(boto3.client("dynamodb", region_name=REGION), db, s3, source_prefix="t",
                           target_prefix="t-v3", bucket="assets", clock=lambda: "2026-12-11T09:00:00.000Z").run()
        assert not any(t["failed"] for t in report["tables"])
        tracking = load("tracking_landing_page", BACKEND / "tracking" / "lambda_function.py")
        tracking.dynamodb, tracking.landing_pages_table, tracking._s3 = db, db.Table("t-landing-pages"), s3
        yield tracking, db, s3, monkeypatch


def page(tracking, campaign=CAMPAIGN):
    return tracking.landing_html("CMP-1", PERSON, campaign)


def v3_row(db):
    return db.Table("t-v3-landing-page-catalogue").get_item(Key={"landingPageId": "LP-001"})["Item"]


def test_the_same_page_from_v3(env):
    tracking, db, _, monkeypatch = env
    today = page(tracking)
    assert "Oops, Ana!" in today and "https://app.example" in today
    db.Table("t-landing-pages").delete_item(Key={"LandingPageID": "LP-001"})  # V3 can't lean on it
    monkeypatch.setenv("CONTENT_MODEL", "v3")
    assert page(tracking) == today


def test_a_page_edited_in_v3_shows_the_new_version(env):
    tracking, db, s3, monkeypatch = env
    s3.put_object(Bucket="assets", Key="landing-page-media/LP-001/new.html", Body=b"<div>Edited for {{userName}}</div>")
    db.Table("t-v3-landing-page-catalogue").update_item(
        Key={"landingPageId": "LP-001"}, UpdateExpression="SET landingPageKey = :k",
        ExpressionAttributeValues={":k": "landing-page-media/LP-001/new.html"})
    assert "Oops, Ana!" in page(tracking)  # switch off: today's page, V3 untouched
    monkeypatch.setenv("CONTENT_MODEL", "v3")
    shown = page(tracking)
    assert "Edited for Ana" in shown and "Oops" not in shown


def test_a_deleted_page_or_a_lost_object_shows_the_standard_page(env, capsys):
    tracking, db, s3, monkeypatch = env
    monkeypatch.setenv("CONTENT_MODEL", "v3")
    row = v3_row(db)
    # deleted in V3 (kept, with status DELETED), its HTML still there
    db.Table("t-v3-landing-page-catalogue").put_item(Item={**row, "status": "DELETED"})
    assert page(tracking) is None
    assert "Oops" not in tracking.oops_page("CMP-1", PERSON, CAMPAIGN)  # the standard awareness page
    # not deleted, but its HTML object is gone
    db.Table("t-v3-landing-page-catalogue").put_item(Item=row)
    assert "Oops, Ana!" in page(tracking)
    s3.delete_object(Bucket="assets", Key=row["landingPageKey"])
    assert page(tracking) is None
    assert "Landing page unavailable" in capsys.readouterr().out


def test_no_row_no_id_and_the_campaigns_own_copy(env):
    tracking, db, _, monkeypatch = env
    monkeypatch.setenv("CONTENT_MODEL", "v3")
    assert page(tracking, {**CAMPAIGN, "landingPageId": "LP-999"}) is None
    assert page(tracking, {k: v for k, v in CAMPAIGN.items() if k != "landingPageId"}) is None
    own = page(tracking, {**CAMPAIGN, "landingPageContent": "<div>Own copy, {{userName}}</div>"})
    assert "Own copy, Ana" in own  # the campaign's own copy comes first, as today


def test_tracking_is_on_the_content_switch():
    legacy = (TF / "legacy_lambdas.tf").read_text()
    tracking = re.search(r"\n    tracking = \{(.*?)\n    \}\n", legacy, re.S).group(1)
    assert "local.content_v3_env" in tracking and legacy.count("local.content_v3_env") == 1
    block = re.search(r"content_v3_env = var.content_model == \"v3\" \? \{(.*?)\} : \{\}",
                      (TF / "v3_tables.tf").read_text(), re.S).group(1)
    assert re.findall(r"(\w+)\s+=", block) == ["CONTENT_MODEL", "V3_TABLE_PREFIX", "CONTENT_BUCKET"]
    role = (TF / "lambda_role.tf").read_text()
    policy = re.search(r'resource "aws_iam_role_policy" "legacy_lambda_v3_content" \{(.*?)\n\}', role, re.S).group(1)
    assert "count = var.v3_tables ? 1 : 0" in policy
    assert 'Action   = "dynamodb:GetItem"' in policy and 'lookup(local.v3_table_arns, "landing-page-catalogue", "")' in policy
    assert 'Action   = "s3:GetObject"' in policy and '/landing-page-media/*"' in policy
    workflow = (BACKEND.parent / ".github" / "workflows" / "deploy-lambda.yml").read_text()
    zipped = re.search(r'if \[ "\$fn" = tracking \]; then\s+(zip -q -j .*?)\n\s+fi', workflow, re.S).group(1)
    assert "backend/shared/vshield_data.py" in zipped
