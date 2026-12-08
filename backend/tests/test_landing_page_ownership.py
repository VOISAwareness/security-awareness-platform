"""Landing pages follow the scenario rules: templates, a person's private
pages, published pages, copies (Clone) and revisions. DynamoDB is moto's
in-memory fake, so condition expressions behave as on AWS; nothing leaves the
process."""
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

REPO = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO / "backend" / "reference-api" / "lambda_function.py"
ALICE = "alice@example.test"
BOB = "bob@example.test"


@pytest.fixture(scope="module")
def mod():
    os.environ.setdefault("TABLE_PREFIX", "t")
    os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
    spec = importlib.util.spec_from_file_location("reference_api_landing", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def api(mod, monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        for table_name, key in (("landing-pages", "LandingPageID"), ("settings", "settingId")):
            db.create_table(
                TableName=f"{mod.TABLE_PREFIX}-{table_name}",
                KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                BillingMode="PAY_PER_REQUEST",
            )
        monkeypatch.setattr(mod, "dynamodb", db)
        monkeypatch.setattr(mod, "table", lambda name: db.Table(f"{mod.TABLE_PREFIX}-{name}"))
        # the seeded catalogue: no createdBy, so a template
        db.Table(f"{mod.TABLE_PREFIX}-landing-pages").put_item(
            Item={"LandingPageID": "LP-001", "LandingPageName": "Blue alert", "LandingPageContent": "<p>t</p>"}
        )
        yield mod


def call(mod, route, *, page_id=None, body=None, query=None):
    event = {"routeKey": route}
    if page_id:
        event["pathParameters"] = {"id": page_id}
    if body is not None:
        event["body"] = json.dumps(body)
    if query:
        event["queryStringParameters"] = query
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"]) if resp.get("body") else None


def listed(mod, viewer):
    _, body = call(mod, "GET /landing-pages", query={"viewer": viewer})
    return {row["LandingPageID"]: row["ownership"] for row in body["data"]}


def create(mod, by, name="Mine", **extra):
    status, body = call(mod, "POST /landing-pages", body={"LandingPageName": name, "createdBy": by, **extra})
    assert status == 201, body
    return body["data"]["LandingPageID"]


def test_a_new_page_is_private_until_published(api):
    pid = create(api, ALICE)
    assert listed(api, ALICE) == {"LP-001": "template", pid: "mine"}
    assert listed(api, BOB) == {"LP-001": "template"}
    status, body = call(api, "POST /landing-pages/{id}/publish", page_id=pid, body={"actor": ALICE})
    assert status == 200 and body["data"]["isShared"] is True
    assert listed(api, BOB) == {"LP-001": "template", pid: "shared"}


def test_templates_are_cloned_never_edited_or_deleted(api):
    status, _ = call(api, "PUT /landing-pages/{id}", page_id="LP-001", body={"LandingPageName": "x", "actor": ALICE})
    assert status == 403
    status, _ = call(api, "DELETE /landing-pages/{id}", page_id="LP-001", query={"actor": ALICE})
    assert status == 403
    copy = create(api, ALICE, name="Blue alert (copy)", copyOf="LP-001")
    assert copy != "LP-001"
    assert listed(api, ALICE) == {"LP-001": "template", copy: "myCopy"}


def test_only_the_creator_edits_and_a_published_page_needs_a_revision(api):
    pid = create(api, ALICE)
    status, _ = call(api, "PUT /landing-pages/{id}", page_id=pid, body={"LandingPageName": "Hers", "actor": BOB})
    assert status == 403
    status, _ = call(api, "PUT /landing-pages/{id}", page_id=pid, body={"LandingPageName": "Better", "actor": ALICE})
    assert status == 200
    call(api, "POST /landing-pages/{id}/publish", page_id=pid, body={"actor": ALICE})
    status, _ = call(api, "PUT /landing-pages/{id}", page_id=pid, body={"LandingPageName": "Again", "actor": ALICE})
    assert status == 409
    rev = create(api, ALICE, name="Better v2", revisionOf=pid, LandingPageContent="<p>v2</p>")
    assert listed(api, ALICE)[rev] == "myRevision" and pid not in listed(api, ALICE)
    assert listed(api, BOB)[pid] == "shared"  # others still see the live page
    status, body = call(api, "POST /landing-pages/{id}/publish", page_id=rev, body={"actor": ALICE})
    assert status == 200 and body["data"]["LandingPageID"] == pid
    assert body["data"]["LandingPageContent"] == "<p>v2</p>"


def test_deleting_a_published_page_keeps_it_for_the_scenarios_using_it(api):
    pid = create(api, ALICE)
    call(api, "POST /landing-pages/{id}/publish", page_id=pid, body={"actor": ALICE})
    status, _ = call(api, "DELETE /landing-pages/{id}", page_id=pid, query={"actor": ALICE})
    assert status == 204
    assert pid not in listed(api, BOB)
    status, body = call(api, "GET /landing-pages/{id}", page_id=pid)
    assert status == 200 and body["data"]["deletedAt"]


def test_a_private_page_is_removed_outright(api):
    pid = create(api, ALICE)
    status, _ = call(api, "DELETE /landing-pages/{id}", page_id=pid, query={"actor": ALICE})
    assert status == 204
    status, _ = call(api, "GET /landing-pages/{id}", page_id=pid)
    assert status == 404


def test_without_a_viewer_the_list_is_every_page_but_deleted_ones(api):
    pid = create(api, ALICE)
    _, body = call(api, "GET /landing-pages")
    assert {r["LandingPageID"] for r in body["data"]} == {"LP-001", pid}


def test_the_publish_route_is_wired_in_terraform():
    tf = (REPO / "infra" / "terraform" / "reference_api.tf").read_text()
    assert '"POST /landing-pages/{id}/publish"' in tf
