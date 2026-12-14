"""reference-api in V3 mode (CONTENT_MODEL=v3): scenarios and landing pages
through vshield_data (backend/reference-api/v3_content.py).

The handler runs end to end against moto's DynamoDB and S3, with the V3
indexes, so nothing leaves the process (CI has no AWS credentials). Identity
comes from the request (ALLOW_REQUEST_IDENTITY=true, the sandbox form), or
from a token's claims where a test says so.
"""
import base64
import importlib.util
import json
import os
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from shared import vshield_data as vd

MODULE_PATH = Path(__file__).resolve().parents[1] / "reference-api" / "lambda_function.py"
BUCKET = "t-assets"
ALICE = "alice@example.test"
BOB = "bob@example.test"
CREATOR = "Campaign Creator"
BODY_HTML = "<p>Please review the attached invoice before Friday.</p>"

ENV = {
    "TABLE_PREFIX": "t",
    "AWS_DEFAULT_REGION": "ap-south-1",
    "AWS_ACCESS_KEY_ID": "testing",
    "AWS_SECRET_ACCESS_KEY": "testing",
    "UPLOAD_BUCKET": BUCKET,
    "CONTENT_MODEL": "v3",
    "ALLOW_REQUEST_IDENTITY": "true",
}


def content_table(db, name, key):
    db.create_table(
        TableName=name, BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"}
                              for a in (key, "status", "modifiedAt", "draftOwner")],
        GlobalSecondaryIndexes=[
            {"IndexName": index, "Projection": {"ProjectionType": "ALL"},
             "KeySchema": [{"AttributeName": hash_, "KeyType": "HASH"},
                           {"AttributeName": "modifiedAt", "KeyType": "RANGE"}]}
            for index, hash_ in ((vd.STATUS_INDEX, "status"), (vd.DRAFTS_INDEX, "draftOwner"))
        ],
    )


@pytest.fixture
def api(monkeypatch):
    for k, v in ENV.items():
        monkeypatch.setenv(k, v)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        content_table(db, "t-scenarios", "scenarioId")
        content_table(db, "t-landing-page-catalogue", "landingPageId")
        db.create_table(TableName="t-settings", BillingMode="PAY_PER_REQUEST",
                        KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
                        AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}])
        db.create_table(TableName="t-audit-log", BillingMode="PAY_PER_REQUEST",
                        KeySchema=[{"AttributeName": "day", "KeyType": "HASH"},
                                   {"AttributeName": "entryId", "KeyType": "RANGE"}],
                        AttributeDefinitions=[{"AttributeName": "day", "AttributeType": "S"},
                                              {"AttributeName": "entryId", "AttributeType": "S"}])
        boto3.client("s3", region_name="ap-south-1").create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        spec = importlib.util.spec_from_file_location("reference_api_v3", MODULE_PATH)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.v3()._data = None  # a fresh Data inside this mock
        yield module


def call(api, route, who=ALICE, role=CREATOR, id=None, body=None, query=None, claims=None):
    q = dict(query or {})
    if who and not claims:
        q.update({"actor": who, "role": role})
    event = {
        "routeKey": route,
        "pathParameters": {"id": id} if id else None,
        "queryStringParameters": q or None,
        "body": json.dumps(body) if body is not None else None,
        "requestContext": {"requestId": "req-1",
                           **({"authorizer": {"jwt": {"claims": claims}}} if claims else {})},
    }
    out = api.lambda_handler(event, None)
    payload = json.loads(out["body"]) if out.get("body") else None
    return out["statusCode"], payload, out["headers"]


def new_scenario(api, who=ALICE, **fields):
    status, out, _ = call(api, "POST /scenarios", who=who,
                          body={"scenarioName": "Invoice", "emailBodyHtml": BODY_HTML, **fields})
    assert status == 201, out
    return out["data"]


def s3_keys():
    resp = boto3.client("s3", region_name="ap-south-1").list_objects_v2(Bucket=BUCKET)
    return [o["Key"] for o in resp.get("Contents", [])]


# --- drafts -------------------------------------------------------------------


def test_first_save_draws_an_id_and_keeps_html_in_s3(api):
    row = new_scenario(api)
    assert row["scenarioId"] == "SC-00001"
    assert row["status"] == "DRAFT" and row["draftOwner"] == ALICE and row["version"] == 1
    assert "emailBodyHtml" not in row
    assert row["emailBodyKey"] in s3_keys() and row["emailBodyKey"].startswith("scenario-media/SC-00001/")


def test_a_draft_is_its_owner_s_alone(api):
    row = new_scenario(api)
    status, out, _ = call(api, "GET /scenarios/{id}", id=row["scenarioId"])
    assert status == 200 and out["data"]["emailBodyHtml"] == BODY_HTML
    status, _, _ = call(api, "GET /scenarios/{id}", who=BOB, id=row["scenarioId"])
    assert status == 404
    status, out, _ = call(api, "GET /scenarios", who=BOB, query={"status": "DRAFT"})
    assert status == 200 and out["data"] == []
    status, _, _ = call(api, "PUT /scenarios/{id}", who=BOB, id=row["scenarioId"],
                        body={"version": 1, "scenarioName": "Mine now"})
    assert status == 404


def test_my_drafts_are_listed_and_never_cached(api):
    new_scenario(api)
    status, out, headers = call(api, "GET /scenarios", query={"status": "DRAFT"})
    assert status == 200 and [r["scenarioId"] for r in out["data"]] == ["SC-00001"]
    assert headers["Cache-Control"] == "no-store"
    status, out, headers = call(api, "GET /scenarios")
    assert status == 200 and out["data"] == []  # not published yet
    assert headers["Cache-Control"].startswith("public")


def test_saving_needs_the_version_read_and_a_stale_one_is_a_409_with_the_row(api):
    row = new_scenario(api)
    status, out, _ = call(api, "PUT /scenarios/{id}", id=row["scenarioId"],
                          body={"version": 1, "scenarioName": "Invoice v2", "activeStep": 2})
    assert status == 200 and out["data"]["version"] == 2 and out["data"]["activeStep"] == 2
    status, out, _ = call(api, "PUT /scenarios/{id}", id=row["scenarioId"],
                          body={"version": 1, "scenarioName": "Lost update"})
    assert status == 409
    assert out["error"]["current"]["scenarioName"] == "Invoice v2"
    status, out, _ = call(api, "PUT /scenarios/{id}", id=row["scenarioId"], body={"scenarioName": "x"})
    assert status == 400 and "version" in out["error"]["message"]


def test_system_fields_in_a_request_are_ignored(api):
    row = new_scenario(api, status="PUBLISHED", draftOwner=BOB, createdBy=BOB, emailBodyKey="other/file.html")
    assert row["status"] == "DRAFT" and row["draftOwner"] == ALICE and row["createdBy"] == ALICE
    assert row["emailBodyKey"].startswith("scenario-media/SC-00001/")
    row = new_scenario(api, actor=ALICE, viewer=ALICE, role=CREATOR)
    assert not {"actor", "viewer", "role"} & set(row)  # steer the call, never stored


# --- publish, clone, revise, delete ------------------------------------------------


def test_publish_lists_it_for_everyone(api):
    row = new_scenario(api)
    status, out, _ = call(api, "POST /scenarios/{id}/publish", id=row["scenarioId"], body={"version": 1})
    assert status == 200 and out["data"]["status"] == "PUBLISHED" and "draftOwner" not in out["data"]
    status, out, _ = call(api, "GET /scenarios", who=BOB, role="User")
    assert [r["scenarioId"] for r in out["data"]] == [row["scenarioId"]]
    assert all("emailBodyHtml" not in r for r in out["data"])  # lists never read HTML
    audit = boto3.resource("dynamodb", region_name="ap-south-1").Table("t-audit-log").scan()["Items"]
    assert [(a["action"], a["recordId"], a["by"]) for a in audit] == [("publish", row["scenarioId"], ALICE)]


def test_publishing_an_incomplete_draft_is_refused(api):
    status, out, _ = call(api, "POST /scenarios", body={"emailBodyHtml": BODY_HTML})
    assert status == 201
    status, out, _ = call(api, "POST /scenarios/{id}/publish", id=out["data"]["scenarioId"], body={"version": 1})
    assert status == 400 and "scenarioName" in out["error"]["message"]


def test_clone_and_revision(api):
    row = new_scenario(api)
    call(api, "POST /scenarios/{id}/publish", id=row["scenarioId"], body={"version": 1})
    status, out, _ = call(api, "POST /scenarios", who=BOB, body={"copyOf": row["scenarioId"]})
    assert status == 201 and out["data"]["copyOf"] == row["scenarioId"] and out["data"]["draftOwner"] == BOB
    status, out, _ = call(api, "POST /scenarios", who=BOB, body={"revisionOf": row["scenarioId"]})
    assert status == 403  # only the author revises; others clone
    status, out, _ = call(api, "POST /scenarios", body={"revisionOf": row["scenarioId"]})
    assert status == 201
    revision = out["data"]
    call(api, "PUT /scenarios/{id}", id=revision["scenarioId"], body={"version": 1, "scenarioName": "Invoice (new)"})
    status, out, _ = call(api, "POST /scenarios/{id}/publish", id=revision["scenarioId"], body={"version": 2})
    assert status == 200 and out["data"]["scenarioId"] == row["scenarioId"]
    assert out["data"]["scenarioName"] == "Invoice (new)"
    status, _, _ = call(api, "GET /scenarios/{id}", id=revision["scenarioId"])
    assert status == 404  # the revision is gone once published


def test_delete(api):
    draft = new_scenario(api)
    status, _, _ = call(api, "DELETE /scenarios/{id}", id=draft["scenarioId"])
    assert status == 400  # needs the version
    status, out, _ = call(api, "DELETE /scenarios/{id}", id=draft["scenarioId"], query={"version": "1"})
    assert status == 200 and out["data"] is None
    assert not any(k.startswith(f"scenario-media/{draft['scenarioId']}/") for k in s3_keys())

    row = new_scenario(api)
    call(api, "POST /scenarios/{id}/publish", id=row["scenarioId"], body={"version": 1})
    status, _, _ = call(api, "DELETE /scenarios/{id}", who=BOB, id=row["scenarioId"], query={"version": "2"})
    assert status == 403  # someone else's published record: Admin only
    status, out, _ = call(api, "DELETE /scenarios/{id}", id=row["scenarioId"], query={"version": "2"})
    assert status == 200 and out["data"]["status"] == "DELETED"
    status, _, _ = call(api, "GET /scenarios/{id}", id=row["scenarioId"])
    assert status == 404


# --- who may call -----------------------------------------------------------------


def test_roles_and_identity(api, monkeypatch):
    status, _, _ = call(api, "POST /scenarios", role="User", body={"scenarioName": "x"})
    assert status == 403
    status, _, _ = call(api, "GET /scenarios", who=None)
    assert status == 401
    monkeypatch.setenv("ALLOW_REQUEST_IDENTITY", "false")
    status, _, _ = call(api, "GET /scenarios")
    assert status == 401  # outside the sandbox the request can't say who it is
    status, out, _ = call(api, "POST /scenarios", claims={"email": "Alice@Example.test", "roles": "[CampaignCreator]"},
                          body={"scenarioName": "From a token"})
    assert status == 201 and out["data"]["draftOwner"] == ALICE


# --- paging -----------------------------------------------------------------------


def test_paging_and_page_tokens(api):
    for _ in range(3):
        new_scenario(api)
    seen, token = [], None
    while True:
        query = {"status": "DRAFT", "limit": "2", **({"next": token} if token else {})}
        status, out, _ = call(api, "GET /scenarios", query=query)
        assert status == 200
        seen += [r["scenarioId"] for r in out["data"]]
        token = out["next"]
        if not token:
            break
    assert sorted(seen) == ["SC-00001", "SC-00002", "SC-00003"]

    # a token for someone else's drafts, or for another list, is refused
    _, out, _ = call(api, "GET /scenarios", query={"status": "DRAFT", "limit": "1"})
    status, _, _ = call(api, "GET /scenarios", who=BOB, query={"status": "DRAFT", "next": out["next"]})
    assert status == 400
    status, _, _ = call(api, "GET /scenarios", query={"next": out["next"]})
    assert status == 400
    forged = base64.urlsafe_b64encode(b'{"x": 1}').decode()
    for bad in (forged, "!!!", "e30"):
        status, _, _ = call(api, "GET /scenarios", query={"next": bad})
        assert status == 400
    for bad in ("0", "201", "ten"):
        status, _, _ = call(api, "GET /scenarios", query={"limit": bad})
        assert status == 400
    status, _, _ = call(api, "GET /scenarios", query={"status": "DELETED"})
    assert status == 400


# --- landing pages, covers, retired routes, mode off ------------------------------


def test_landing_pages(api):
    status, out, _ = call(api, "POST /landing-pages", body={"landingPageName": "Login", "landingPageHtml": "<h1>Hi</h1>"})
    assert status == 201
    page = out["data"]
    assert page["landingPageId"] == "LP-00001" and page["landingPageKey"].startswith("landing-page-media/LP-00001/")
    status, out, _ = call(api, "POST /landing-pages/{id}/publish", id=page["landingPageId"], body={"version": 1})
    assert status == 200
    status, out, _ = call(api, "GET /landing-pages/{id}", who=BOB, role="User", id=page["landingPageId"])
    assert status == 200 and out["data"]["landingPageHtml"] == "<h1>Hi</h1>"


def test_uploaded_cover_is_presigned_and_saved_back_as_its_key(api):
    key = "uploads/scenario-covers/SC-00001/cover.png"
    row = new_scenario(api, coverImageId=key)
    assert row["coverImageKey"] == key and row["coverImageId"].startswith("https://")
    status, out, _ = call(api, "PUT /scenarios/{id}", id=row["scenarioId"],
                          body={"version": 1, "coverImageId": row["coverImageId"], "coverImageKey": key})
    assert status == 200
    stored = boto3.resource("dynamodb", region_name="ap-south-1").Table("t-scenarios").get_item(
        Key={"scenarioId": row["scenarioId"]})["Item"]
    assert stored["coverImageId"] == key and "coverImageKey" not in stored


def test_bad_bodies(api):
    status, _, _ = call(api, "POST /scenarios", body=["not", "an", "object"])
    assert status == 400
    status, _, _ = call(api, "POST /scenarios", body={"scenarioName": "x", "activeStep": "two"})
    assert status == 400
    status, _, _ = call(api, "POST /scenarios", body={"copyOf": "SC-00001", "revisionOf": "SC-00001"})
    assert status == 400


@pytest.mark.parametrize("route", ["GET /scenario-drafts", "GET /scenario-drafts/{id}", "PUT /scenario-drafts/{id}",
                                   "DELETE /landing-page-drafts/{id}", "PUT /landing-page-drafts/{id}"])
def test_editor_autosave_stays_on_today_s_drafts_table(api, route, monkeypatch):
    # M23: the drafts routes are served as today in V3 mode, not by V3 code.
    calls = []
    monkeypatch.setattr(api, "scenario_drafts", lambda r, *a: calls.append(r) or api.ok([]))
    monkeypatch.setattr(api, "v3_content_route", lambda *a: pytest.fail("autosave went to V3 code"))
    status, _, _ = call(api, route, id="SD-1")
    assert status == 200 and calls == [route]


def test_autosave_uses_v3_s_drafts_table_with_v3_on(api, monkeypatch):
    # M39: the same routes and code, on V3's scenario-drafts (copied unchanged)
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("SCENARIO_DRAFTS_TABLE", "t-scenario-drafts")
    assert api.drafts_table().name == "t-v3-scenario-drafts"
    monkeypatch.delenv("CONTENT_MODEL")
    assert api.drafts_table().name == "t-scenario-drafts"


def test_a_conflict_never_returns_someone_else_s_draft(api):
    v3 = api.v3()
    bob = vd.Caller(BOB, frozenset({CREATOR}))
    assert v3.visible({"status": "DRAFT", "draftOwner": ALICE}, bob) is None
    assert v3.visible({"status": "PUBLISHED"}, bob) == {"status": "PUBLISHED"}


def test_mode_off_serves_today_s_routes(api, monkeypatch):
    monkeypatch.delenv("CONTENT_MODEL")
    calls = []
    monkeypatch.setattr(api, "scenario_drafts", lambda *a: calls.append(a) or api.ok([]))
    status, _, _ = call(api, "GET /scenario-drafts")
    assert status == 200 and calls
    monkeypatch.setattr(api, "v3_content_route", lambda *a: pytest.fail("V3 used while off"))
    monkeypatch.setattr(api, "scan_all", lambda name, **k: [])
    status, out, _ = call(api, "GET /scenarios")
    assert status == 200 and out["data"] == []


def test_environment_is_untouched():
    assert os.environ.get("CONTENT_MODEL") is None


def test_preview_upload_and_the_gallery_s_picture(api):
    status, out, _ = call(api, "POST /landing-pages", body={"landingPageName": "Login", "landingPageHtml": "<h1>Hi</h1>"})
    page = out["data"]
    pid = page["landingPageId"]
    status, out, _ = call(api, "POST /landing-pages/{id}/preview-upload", id=pid, body={"contentType": "image/jpeg"})
    assert status == 201
    key = out["data"]["key"]
    assert key.startswith(f"landing-page-media/{pid}/") and out["data"]["url"] and out["data"]["fields"]
    status, _, _ = call(api, "POST /landing-pages/{id}/preview-upload", who=BOB, id=pid, body={"contentType": "image/jpeg"})
    assert status == 404
    status, _, _ = call(api, "POST /landing-pages/{id}/preview-upload", id=pid, body={"contentType": "text/html"})
    assert status == 400

    boto3.client("s3", region_name="ap-south-1").put_object(Bucket=BUCKET, Key=key, Body=b"\xff\xd8")
    status, out, _ = call(api, "PUT /landing-pages/{id}", id=pid,
                          body={"version": 1, "previewImageKey": key, "previewImageUrl": "https://old.example/x"})
    assert status == 200 and out["data"]["previewImageUrl"].startswith("https://")
    call(api, "POST /landing-pages/{id}/publish", id=pid, body={"version": 2})
    status, out, _ = call(api, "GET /landing-pages", who=BOB, role="User")
    assert [r["landingPageId"] for r in out["data"]] == [pid]
    assert out["data"][0]["previewImageUrl"].startswith("https://") and "landingPageHtml" not in out["data"][0]
    stored = boto3.resource("dynamodb", region_name="ap-south-1").Table("t-landing-page-catalogue").get_item(
        Key={"landingPageId": pid})["Item"]
    assert "previewImageUrl" not in stored  # response only


def test_preview_upload_is_v3_only(api, monkeypatch):
    monkeypatch.delenv("CONTENT_MODEL")
    status, _, _ = call(api, "POST /landing-pages/{id}/preview-upload", id="LP-00001", body={"contentType": "image/jpeg"})
    assert status == 404
