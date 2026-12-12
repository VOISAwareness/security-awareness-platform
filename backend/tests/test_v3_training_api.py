"""Training content on the V3 tables, through reference-api (TRAINING_MODEL=v3,
reference-api/v3_train.py).

The parity test runs the same training requests against today's tables and
against the V3 tables and compares the answers field by field: same fields,
same logic (docs/v3-wiring-status.md). moto's in-memory DynamoDB, S3 and
Lambda; nothing leaves the process.
"""
import importlib.util
import json
import re
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
BUCKET = "t-assets"
ZIP_KEY = "uploads/training-packages/" + "a" * 32 + "/course.zip"
CERT = "<div>Well done, {{name}}</div>"
TABLES = {"training-paths": "TrainingPathID", "training-videos": "TrainingVideoID",
          "training-quizzes": "TrainingQuizID", "training-certificates": "TrainingCertificateID",
          "training-packages": "PackageID"}
V3_KEYS = {"training-paths": "trainingPathId", "training-videos": "trainingVideoId",
           "training-quizzes": "trainingQuizId", "training-certificates": "trainingCertificateId",
           "training-packages": "packageId"}


def upload_zip():
    boto3.client("s3", region_name=REGION).put_object(
        Bucket=BUCKET, Key=ZIP_KEY, Body=b"PK\x05\x06" + b"\0" * 18, ContentType="application/zip")


@pytest.fixture
def api(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    monkeypatch.setenv("UPLOAD_BUCKET", BUCKET)
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("EXTRACT_FUNCTION", "t-package-extract")  # not there: the ask fails and is logged
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)

        def make(name, key):
            db.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}])
        for name, key in TABLES.items():
            make(f"t-{name}", key)
            make(f"t-v3-{name}", V3_KEYS[name])
        make("t-settings", "settingId")
        make("t-v3-settings", "settingId")
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
        upload_zip()
        spec = importlib.util.spec_from_file_location("reference_api_v3_training", BACKEND / "reference-api" / "lambda_function.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module._v3_training = None
        yield module


def call(mod, route, body=None, row_id=None, query=None):
    event = {"routeKey": route, "pathParameters": {"id": row_id} if row_id else None,
             "queryStringParameters": query, "body": json.dumps(body) if body is not None else None}
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"]) if resp.get("body") else None


def set_busy(mod, package_id):
    """package-extract at work on the package (it writes there in either mode)."""
    if mod.training_v3():
        mod.dynamodb.Table("t-v3-training-packages").update_item(
            Key={"packageId": package_id}, UpdateExpression="SET contentStatus = :x, legacyColumns.contentStatus = :n",
            ExpressionAttributeValues={":x": "EXTRACTING", ":n": "ContentStatus"})
    else:
        mod.dynamodb.Table("t-training-packages").update_item(
            Key={"PackageID": package_id}, UpdateExpression="SET ContentStatus = :x",
            ExpressionAttributeValues={":x": "EXTRACTING"})


QUIZ = {"TrainingQuizName": "Phishing basics", "PassMark": 80,
        "QuizData": {"q1": {"Question": "Is this real?", "Options": ["Yes", "No"], "Answer": "No"}}}
PATH = {"TrainingPathName": "Basics", "status": "Pending", "createdBy": "ana@x.example",
        "Thumbnail(CoverImage)": "cover-1", "TrainingVideoAttached": ["TV-1"], "TrainingQuizAttached": ["TQ-1"],
        "TrainingCertificateAttached": ["TC-1"], "CreatedOn": "02/01/2026"}


def script(mod):
    """The same requests in either mode -> every answer."""
    out = []
    put = lambda kind, row_id, body: out.append((f"put {kind} {row_id}", *call(  # noqa: E731
        mod, f"PUT /training/{kind}/{{id}}", body, row_id)))
    put("videos", "TV-1", {"TrainingVideoName": "Intro", "TrainingVideo": "https://example.test/v.mp4", "Duration(min)": 4})
    put("quizzes", "TQ-1", QUIZ)
    put("certificates", "TC-1", {"TrainingCertificateName": "Cert", "Certificate(html)": CERT})
    put("paths", "TP-1", PATH)
    put("paths", "TP-2", {"TrainingPathName": "Zip path", "isZipPath": True, "attachedZipID": "SP-PKG", "status": "Published"})
    out.append(("create package", *call(mod, "POST /training/packages",
                                        {"PackageName": "Course", "PackageKey": ZIP_KEY, "Duration": 15})))
    package = out[-1][2]["data"]["PackageID"]
    # the zip path plays the package just made
    put("paths", "TP-2", {"TrainingPathName": "Zip path", "isZipPath": True, "attachedZipID": package, "status": "Published"})
    put("paths", "TP-1", {**PATH, "status": "Published"})  # approved
    put("certificates", "TC-1", {"TrainingCertificateName": "Cert v2", "Certificate(html)": CERT + "<p>v2</p>"})
    out.append(("a certificate", mod.training_store().get("training-certificates", "TC-1")))
    out.append(("no such path", mod.training_store().get("training-paths", "TP-404")))
    for kind in ("paths", "videos", "certificates"):
        out.append((f"list {kind}", *call(mod, f"GET /training/{kind}")))
    out.append(("list quizzes (learner)", *call(mod, "GET /training/quizzes")))
    out.append(("list quizzes (editor)", *call(mod, "GET /training/quizzes", query={"role": "Admin"})))
    out.append(("list packages", *call(mod, "GET /training/packages")))
    out.append(("re-extract", *call(mod, "POST /training/packages/{id}/extract", row_id=package)))
    set_busy(mod, package)
    out.append(("re-extract while busy", *call(mod, "POST /training/packages/{id}/extract", row_id=package)))
    out.append(("re-extract missing", *call(mod, "POST /training/packages/{id}/extract", row_id="SP-404")))
    out.append(("quiz of a path", mod.path_quiz(mod.training_store().get("training-paths", "TP-1"))))
    out.append(("a learner's rows", mod.enrich_assignments([
        {"TrainingPathID": "TP-1", "assignmentId": "A-1"}, {"TrainingPathID": "TP-2", "assignmentId": "A-2"},
        {"TrainingPathID": "TP-404", "assignmentId": "A-3"}])))
    out.append(("paths for the bell", sorted(mod.training_path_rows(), key=lambda r: r["TrainingPathID"])))
    put("paths", "TP-3", {"TrainingPathName": ""})  # refused, as today
    out.append(("delete certificate", *call(mod, "DELETE /training/certificates/{id}", row_id="TC-1")))
    out.append(("delete missing", *call(mod, "DELETE /training/videos/{id}", row_id="TV-404")))
    out.append(("delete package", *call(mod, "DELETE /training/packages/{id}", row_id=package)))
    for kind in ("certificates", "packages"):
        out.append((f"list {kind} after", *call(mod, f"GET /training/{kind}")))
    return out


def normalised(answers):
    """IDs, times and presigned URLs differ by design (V3 numbers with five
    digits; the clock; a signature); everything else must be equal."""
    text = json.dumps(answers, sort_keys=True, default=str)
    ids = {}
    for found in re.findall(r"SP-\d+", text):
        ids.setdefault(found, f"SP#{len(ids) + 1}")
    for old, new in ids.items():
        text = re.sub(rf"\b{re.escape(old)}\b", new, text)
    text = re.sub(r'"(ModifiedAt|statusChangedAt|CreatedOn|PackageURL|LaunchURL)": "[^"]*"', r'"\1": "<x>"', text)
    return json.loads(text)


def run(mod, monkeypatch, mode):
    if mode:
        monkeypatch.setenv("TRAINING_MODEL", mode)
    else:
        monkeypatch.delenv("TRAINING_MODEL", raising=False)
    mod._notify_cache.clear()
    upload_zip()  # the last run's delete removed it
    return script(mod)


def test_v3_answers_exactly_as_today(api, monkeypatch):
    today = run(api, monkeypatch, "")
    v3 = run(api, monkeypatch, "v3")
    assert [a[:2] for a in today][:6] == [(f"put {k}", 200) for k in
                                          ("videos TV-1", "quizzes TQ-1", "certificates TC-1", "paths TP-1", "paths TP-2")] + \
        [("create package", 201)]
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a


def test_v3_rows_are_camel_case_with_the_way_back(api, monkeypatch):
    run(api, monkeypatch, "v3")
    paths = api.dynamodb.Table("t-v3-training-paths")
    tp1 = paths.get_item(Key={"trainingPathId": "TP-1"})["Item"]
    assert tp1["trainingPathName"] == "Basics" and tp1["coverImageId"] == "cover-1"
    assert tp1["approvalStatus"] == "Published" and tp1["status"] == "PUBLISHED"
    assert tp1["legacyColumns"]["coverImageId"] == "Thumbnail(CoverImage)" and "TrainingPathID" not in tp1
    assert tp1["version"] == 2 and tp1["modifiedAt"] and tp1["createdAt"]
    # a path waiting for approval is PENDING_APPROVAL in V3's galleries
    call(api, "PUT /training/paths/{id}", {"TrainingPathName": "New", "status": "Pending"}, "TP-9")
    assert paths.get_item(Key={"trainingPathId": "TP-9"})["Item"]["status"] == "PENDING_APPROVAL"


def test_v3_keeps_the_certificate_page_in_s3_and_only_the_latest(api, monkeypatch):
    monkeypatch.setenv("TRAINING_MODEL", "v3")
    s3 = boto3.client("s3", region_name=REGION)
    certs = api.dynamodb.Table("t-v3-training-certificates")
    call(api, "PUT /training/certificates/{id}", {"TrainingCertificateName": "Cert", "Certificate(html)": CERT}, "TC-1")
    first = certs.get_item(Key={"trainingCertificateId": "TC-1"})["Item"]["certificateKey"]
    assert first.startswith("certificate-media/TC-1/") and "Certificate(html)" not in str(
        certs.get_item(Key={"trainingCertificateId": "TC-1"})["Item"])
    call(api, "PUT /training/certificates/{id}", {"TrainingCertificateName": "Cert", "Certificate(html)": CERT + "!"}, "TC-1")
    keys = [o["Key"] for o in s3.list_objects_v2(Bucket=BUCKET, Prefix="certificate-media/").get("Contents", [])]
    assert len(keys) == 1 and keys[0] != first
    assert s3.get_object(Bucket=BUCKET, Key=keys[0])["Body"].read().decode() == CERT + "!"
    call(api, "DELETE /training/certificates/{id}", row_id="TC-1")
    assert s3.list_objects_v2(Bucket=BUCKET, Prefix="certificate-media/").get("KeyCount") == 0


def test_v3_numbers_packages_with_five_digits_past_the_copied_ones(api, monkeypatch):
    monkeypatch.setenv("TRAINING_MODEL", "v3")
    # the copy keeps SP-003 and sets the counter past it
    api.dynamodb.Table("t-v3-training-packages").put_item(Item={
        "packageId": "SP-003", "packageName": "Old", "status": "PUBLISHED",
        "legacyColumns": {"packageName": "PackageName"}})
    api.dynamodb.Table("t-v3-settings").put_item(Item={"settingId": "counter#SP", "n": 3})
    s, b = call(api, "POST /training/packages", {"PackageName": "Course", "PackageKey": ZIP_KEY})
    assert s == 201 and b["data"]["PackageID"] == "SP-00004"
    s, b = call(api, "GET /training/packages")
    assert [r["PackageID"] for r in b["data"]] == ["SP-00004", "SP-003"]  # newest first, by number


def test_package_order_is_by_number(api):
    rows = [{"PackageID": "SP-003"}, {"PackageID": "SP-00012"}, {"PackageID": "SP-1000"}, {"PackageID": "X"}]
    assert [r["PackageID"] for r in sorted(rows, key=api.package_order, reverse=True)] == \
        ["SP-1000", "SP-00012", "SP-003", "X"]
