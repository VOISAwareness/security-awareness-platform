"""package-extract on the V3 training-packages table (TRAINING_MODEL=v3).

The same packages are unpacked against today's table and the V3 one; the
row read back in today's shape must be the same. moto's in-memory S3 and
DynamoDB; nothing leaves the process.
"""
import importlib.util
import io
import json
import re
import zipfile
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from shared import v3_training as vt

MODULE_PATH = Path(__file__).resolve().parents[1] / "package-extract" / "lambda_function.py"
REGION = "ap-south-1"
UPLOAD = "b" * 32
KEY = f"uploads/training-packages/{UPLOAD}/course.zip"
MANIFEST = """<?xml version="1.0"?>
<manifest identifier="m" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="o"><organization identifier="o"><item identifier="i" identifierref="r"/></organization></organizations>
  <resources><resource identifier="r" adlcp:scormtype="sco" href="index_lms.html"/></resources>
</manifest>"""


def make_zip(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, body in files.items():
            zf.writestr(name, body)
    return buf.getvalue()


@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("UPLOAD_BUCKET", "assets")
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    with mock_aws():
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        db = boto3.resource("dynamodb", region_name=REGION)
        for name, key in (("t-training-packages", "PackageID"), ("t-v3-training-packages", "packageId")):
            db.create_table(TableName=name, KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                            BillingMode="PAY_PER_REQUEST")
        spec = importlib.util.spec_from_file_location("package_extract_v3", MODULE_PATH)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        mod.s3, mod.dynamodb = s3, db
        yield mod, s3, db


def seed(env, row):
    """Today's row, where this mode keeps it (the V3 one as the copy makes it)."""
    mod, _, db = env
    if mod.training_v3():
        item, _ = vt.to_v3("training-packages", row)
        db.Table("t-v3-training-packages").put_item(Item=item)
    else:
        db.Table("t-training-packages").put_item(Item=row)


ROW = {"PackageID": "SP-001", "PackageName": "Course", "PackageKey": KEY, "ContentStatus": "PENDING",
       "Size": "1 KB", "CreatedOn": "02/01/2026"}


def script(env):
    """The same packages in either mode -> what extract returned and the row after each."""
    mod, s3, _ = env
    out = []
    zips = [
        ("scorm", {"imsmanifest.xml": MANIFEST, "index_lms.html": "<p>1</p>"}, {}),
        ("plain html after scorm", {"index.html": "<p>2</p>"}, {}),
        ("refused", {"readme.txt": "nothing to open"}, {}),
        ("good after a failure", {"index.html": "<p>3</p>"}, {}),
        ("a failure recorded earlier", {"index.html": "<p>4</p>"}, {"ContentStatus": "FAILED", "ContentError": "old"}),
    ]
    seed(env, ROW)
    for label, files, extra in zips:
        if extra:
            seed(env, {**ROW, **extra, "ScormVersion": "1.2"})
        s3.put_object(Bucket="assets", Key=KEY, Body=make_zip(files))
        out.append((label, mod.extract("SP-001"), mod.get_row("SP-001")))
    out.append(("missing", mod.extract("SP-404"), mod.get_row("SP-404")))
    seed(env, {**ROW, "PackageID": "SP-002", "PackageKey": "uploads/recipients/x/list.zip"})
    out.append(("foreign key", mod.extract("SP-002"), mod.get_row("SP-002")))
    # replaced meanwhile: the row now holds another zip, so it is left as it is
    real = mod.upload_all

    def upload_then_replace(*args):
        real(*args)
        seed(env, {**ROW, "PackageKey": KEY.replace("course", "other")})
    mod.upload_all = upload_then_replace
    out.append(("replaced meanwhile", mod.extract("SP-001"), mod.get_row("SP-001")))
    mod.upload_all = real
    return out


def normalised(answers):
    text = json.dumps(answers, sort_keys=True, default=str)
    return json.loads(re.sub(r'"ExtractedAt": "[^"]*"', '"ExtractedAt": "<t>"', text))


def test_v3_records_exactly_what_today_does(env, monkeypatch):
    monkeypatch.delenv("TRAINING_MODEL", raising=False)
    today = script(env)
    monkeypatch.setenv("TRAINING_MODEL", "v3")
    v3 = script(env)
    assert today[0][1]["ContentStatus"] == "READY" and today[2][1]["ContentStatus"] == "FAILED"
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a


def test_v3_row_stays_camel_case_with_its_column_names(env, monkeypatch):
    monkeypatch.setenv("TRAINING_MODEL", "v3")
    mod, s3, db = env
    seed(env, {**ROW, "ContentError": "old"})
    s3.put_object(Bucket="assets", Key=KEY, Body=make_zip({"imsmanifest.xml": MANIFEST, "index_lms.html": "x"}))
    mod.extract("SP-001")
    item = db.Table("t-v3-training-packages").get_item(Key={"packageId": "SP-001"})["Item"]
    assert item["contentStatus"] == "READY" and item["launchPath"] == "index_lms.html" and item["scormVersion"] == "1.2"
    assert "ContentStatus" not in item and "contentError" not in item and item["modifiedAt"]
    assert item["legacyColumns"]["launchPath"] == "LaunchPath" and "contentError" not in item["legacyColumns"]
    assert not db.Table("t-training-packages").scan()["Items"]  # today's table untouched
