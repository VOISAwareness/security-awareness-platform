"""seed-data/seed_cover_catalogue.py: the real covers, one PNG each, and the
CloudFront clear (moto's in-memory S3 and CloudFront; nothing leaves the process)."""
import importlib.util
import json
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

PATH = Path(__file__).resolve().parents[1] / "seed-data" / "seed_cover_catalogue.py"
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 16
REGION = "ap-south-1"


@pytest.fixture
def seed():
    spec = importlib.util.spec_from_file_location("seed_cover_catalogue", PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sheet(tmp_path, ids):
    path = tmp_path / "covers.csv"
    lines = ["CoverImageID,CoverImageName,CoverImageTags"]
    lines += [f'{i},Cover {i},"a, b"' for i in ids]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def folder(tmp_path, names, body=PNG):
    d = tmp_path / "covers"
    d.mkdir()
    for n in names:
        (d / n).write_bytes(body + n.encode())
    return d


def test_every_entry_gets_its_own_png_and_extras_are_named(seed, tmp_path):
    entries = seed.normalise(seed.read_metadata(sheet(tmp_path, ["CovImg-001", "CovImg-002"])))
    d = folder(tmp_path, ["CovImg-001.png", "CovImg-002.png", "CovImg-099.png"])
    sources, extra = seed.match_images(entries, d)
    assert sources == {"CovImg-001": d / "CovImg-001.png", "CovImg-002": d / "CovImg-002.png"}
    assert extra == ["CovImg-099.png"]


def test_a_missing_file_or_a_non_png_stops_it(seed, tmp_path):
    entries = seed.normalise(seed.read_metadata(sheet(tmp_path, ["CovImg-001", "CovImg-002", "CovImg-003"])))
    d = folder(tmp_path, ["CovImg-001.png"])
    (d / "CovImg-002.png").write_bytes(b"\xff\xd8\xff" + b"jpeg")  # a JPEG renamed
    with pytest.raises(SystemExit) as stop:
        seed.match_images(entries, d)
    assert "CovImg-002.png is not a PNG" in str(stop.value)
    assert "CovImg-003: no CovImg-003.png" in str(stop.value)


def test_a_dry_run_uploads_nothing(seed, tmp_path, capsys):
    ids = ["CovImg-001", "CovImg-002"]
    args = ["--images-dir", str(folder(tmp_path, [f"{i}.png" for i in ids])), "--metadata", str(sheet(tmp_path, ids))]
    assert seed.main(args) == 0
    assert "Dry run" in capsys.readouterr().out


def test_images_dir_needs_the_sheet(seed, tmp_path):
    with pytest.raises(SystemExit):
        seed.main(["--images-dir", str(folder(tmp_path, ["CovImg-001.png"]))])


@pytest.fixture
def aws(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        yield


def test_write_uploads_each_cover_then_the_index(seed, tmp_path, aws):
    s3 = boto3.client("s3", region_name=REGION)
    s3.create_bucket(Bucket=seed.BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
    ids = ["CovImg-001", "CovImg-002"]
    d = folder(tmp_path, [f"{i}.png" for i in ids])
    entries = seed.normalise(seed.read_metadata(sheet(tmp_path, ids)))
    sources, _ = seed.match_images(entries, d)
    seed.upload_each(s3, entries, sources)
    seed.put_index(s3, entries)
    for i in ids:
        got = s3.get_object(Bucket=seed.BUCKET, Key=f"cover-catalogue/{i}.png")
        assert got["Body"].read() == (d / f"{i}.png").read_bytes()  # its own bytes, not a copy
        assert got["ContentType"] == "image/png"
    index = json.loads(s3.get_object(Bucket=seed.BUCKET, Key=seed.INDEX_KEY)["Body"].read())
    assert [e["CoverImageID"] for e in index] == ids
    assert set(index[0]) == {"CoverImageID", "CoverImageName", "CoverImageTags", "key"}


def test_invalidate_finds_the_bucket_distribution(seed, aws):
    cf = boto3.client("cloudfront", region_name="us-east-1")
    origin = f"{seed.BUCKET}.s3.{REGION}.amazonaws.com"
    dist = cf.create_distribution(DistributionConfig={
        "CallerReference": "t", "Comment": "", "Enabled": True,
        "Origins": {"Quantity": 1, "Items": [{"Id": "s3", "DomainName": origin, "S3OriginConfig": {"OriginAccessIdentity": ""}}]},
        "DefaultCacheBehavior": {"TargetOriginId": "s3", "ViewerProtocolPolicy": "allow-all",
                                 "ForwardedValues": {"QueryString": False, "Cookies": {"Forward": "none"}},
                                 "MinTTL": 0},
    })["Distribution"]["Id"]
    assert seed.find_distribution(cf) == dist
    seed.invalidate(cf, dist)
    items = cf.list_invalidations(DistributionId=dist)["InvalidationList"]["Items"]
    assert len(items) == 1
