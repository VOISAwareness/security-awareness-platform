"""reference-api: GET /cover-images, the ready-made scenario cover catalogue
(docs/database.md 1.27). moto's in-memory S3; nothing leaves the process."""
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

MODULE_PATH = Path(__file__).resolve().parents[1] / "reference-api" / "lambda_function.py"
REGION = "ap-south-1"
ROUTE = "GET /cover-images"
BASE = "https://cdn.example.net/covers"
INDEX_KEY = "cover-catalogue/index.json"


@pytest.fixture
def mod():
    """A fresh module per test: the catalogue is cached in module scope, so a
    shared one would leak the first test's answer into the rest."""
    os.environ.setdefault("TABLE_PREFIX", "t")
    os.environ.setdefault("AWS_DEFAULT_REGION", REGION)
    spec = importlib.util.spec_from_file_location("reference_api_covers", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def s3(mod, monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        client = boto3.client("s3", region_name=REGION)
        client.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        monkeypatch.setattr(mod, "s3_client", client)
        monkeypatch.setattr(mod, "UPLOAD_BUCKET", "assets")
        monkeypatch.setattr(mod, "COVER_BASE_URL", BASE)
        yield client


def put_index(s3, rows):
    s3.put_object(Bucket="assets", Key=INDEX_KEY, Body=json.dumps(rows).encode())


def call(mod):
    resp = mod.lambda_handler({"routeKey": ROUTE}, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"]), resp.get("headers") or {}


ROW = {
    "CoverImageID": "CovImg-001",
    "CoverImageName": "Email Phishing",
    "CoverImageTags": "Phishing, Email, Threats",
    "key": "cover-catalogue/CovImg-001.png",
}


# --- cover_entry: the pure shaping helper -------------------------------


def test_entry_carries_the_cdn_url(mod, monkeypatch):
    monkeypatch.setattr(mod, "COVER_BASE_URL", BASE)
    assert mod.cover_entry(ROW) == {
        "CoverImageID": "CovImg-001",
        "CoverImageName": "Email Phishing",
        "CoverImageTags": "Phishing, Email, Threats",
        "url": f"{BASE}/CovImg-001.png",
    }


def test_entry_drops_the_stored_key(mod, monkeypatch):
    """index.json carries `key`; the browser gets a URL, not a bucket path."""
    monkeypatch.setattr(mod, "COVER_BASE_URL", BASE)
    assert "key" not in mod.cover_entry(ROW)


@pytest.mark.parametrize(
    "cover_id",
    ["CovImg-1", "CovImg-0001", "covimg-001", "", "../../uploads/recipients/x", "CovImg-001.png"],
)
def test_entry_rejects_an_id_cloudfront_would_not_serve(mod, cover_id):
    """The URL is built from the id, and /covers/* serves only CovImg-NNN.png,
    so an id of another shape could only produce a link that 404s."""
    assert mod.cover_entry({**ROW, "CoverImageID": cover_id}) is None


def test_entry_falls_back_to_the_id_when_unnamed(mod, monkeypatch):
    monkeypatch.setattr(mod, "COVER_BASE_URL", BASE)
    assert mod.cover_entry({**ROW, "CoverImageName": ""})["CoverImageName"] == "CovImg-001"


@pytest.mark.parametrize("row", [None, "a string", 42, []])
def test_entry_rejects_a_non_object_row(mod, row):
    assert mod.cover_entry(row) is None


# --- the route ----------------------------------------------------------


def test_returns_every_entry_with_its_url(mod, s3):
    put_index(s3, [{**ROW, "CoverImageID": f"CovImg-{n:03d}"} for n in range(1, 51)])
    status, payload, _ = call(mod)
    assert status == 200
    assert payload["count"] == 50
    assert payload["data"][0]["url"] == f"{BASE}/CovImg-001.png"
    assert payload["data"][-1]["url"] == f"{BASE}/CovImg-050.png"


def test_skips_rows_that_are_not_ours(mod, s3):
    put_index(s3, [ROW, {"CoverImageID": "nope"}, "junk", {**ROW, "CoverImageID": "CovImg-002"}])
    status, payload, _ = call(mod)
    assert status == 200
    assert [e["CoverImageID"] for e in payload["data"]] == ["CovImg-001", "CovImg-002"]


def test_is_kept_by_the_shared_cache(mod, s3):
    """A hand-reseeded catalogue is worth keeping at the edge (scorm_cdn.tf)."""
    put_index(s3, [ROW])
    _, _, headers = call(mod)
    assert headers["Cache-Control"] == "public, max-age=0, s-maxage=600"


def test_reads_s3_once_and_then_answers_from_memory(mod, s3):
    put_index(s3, [ROW])
    assert call(mod)[1]["count"] == 1
    # The catalogue changing underneath a warm copy must not be picked up
    # mid-life: that is what makes the second answer free.
    s3.delete_object(Bucket="assets", Key=INDEX_KEY)
    status, payload, _ = call(mod)
    assert status == 200
    assert payload["count"] == 1


def test_a_reseed_shows_once_the_warm_copy_expires(mod, s3, monkeypatch):
    put_index(s3, [ROW])
    assert call(mod)[1]["count"] == 1
    put_index(s3, [ROW, {**ROW, "CoverImageID": "CovImg-055"}])
    assert call(mod)[1]["count"] == 1  # still the warm copy
    clock = mod.time.time() + mod.COVER_CATALOGUE_TTL + 1
    monkeypatch.setattr(mod.time, "time", lambda: clock)
    assert call(mod)[1]["count"] == 2


def test_says_so_when_the_catalogue_has_not_been_seeded(mod, s3):
    status, payload, _ = call(mod)
    assert status == 503
    assert "not been uploaded" in payload["error"]["message"]


def test_says_so_when_the_manifest_is_corrupt(mod, s3):
    s3.put_object(Bucket="assets", Key=INDEX_KEY, Body=b"{ not json")
    status, payload, _ = call(mod)
    assert status == 502


def test_an_empty_catalogue_is_not_an_error(mod, s3):
    put_index(s3, [])
    status, payload, _ = call(mod)
    assert status == 200
    assert payload["data"] == []


def test_says_so_when_the_cdn_is_not_configured(mod, s3, monkeypatch):
    """Without COVER_BASE_URL every url would be a bare '/CovImg-001.png'."""
    monkeypatch.setattr(mod, "COVER_BASE_URL", "")
    status, payload, _ = call(mod)
    assert status == 503
    assert "not configured" in payload["error"]["message"]
