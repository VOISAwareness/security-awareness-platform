"""Unit tests for reference-api pure helpers (no AWS calls).

Only module-level helpers are exercised. lambda_handler is never called, so
nothing here touches DynamoDB or S3 -- CI has no AWS credentials or region.
"""
import importlib.util
import os
from pathlib import Path

import pytest

MODULE_PATH = Path(__file__).resolve().parents[1] / "reference-api" / "lambda_function.py"


@pytest.fixture(scope="module")
def mod():
    # Set before exec: the module reads TABLE_PREFIX and builds boto3 clients at
    # import time, so both must exist or the import itself raises.
    os.environ.setdefault("TABLE_PREFIX", "t")
    os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
    spec = importlib.util.spec_from_file_location("reference_api", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- next_sequence_id ---------------------------------------------------


def test_next_sequence_id_starts_at_one_when_empty(mod):
    assert mod.next_sequence_id([], "scenarioId", "SC") == "SC-001"


def test_next_sequence_id_continues_from_highest(mod):
    rows = [{"scenarioId": "SC-001"}, {"scenarioId": "SC-006"}, {"scenarioId": "SC-003"}]
    assert mod.next_sequence_id(rows, "scenarioId", "SC") == "SC-007"


def test_next_sequence_id_fills_past_gaps_not_into_them(mod):
    """A deleted SC-002 must not be reused -- ids stay monotonic."""
    rows = [{"scenarioId": "SC-001"}, {"scenarioId": "SC-003"}]
    assert mod.next_sequence_id(rows, "scenarioId", "SC") == "SC-004"


def test_next_sequence_id_ignores_rows_that_do_not_match(mod):
    """Hand-authored ids must not break the sequence or crash on int()."""
    rows = [
        {"scenarioId": "SC-002"},
        {"scenarioId": "custom-scenario"},
        {"scenarioId": ""},
        {},
        {"scenarioId": "SC-01a"},
        {"scenarioId": "LP-009"},
    ]
    assert mod.next_sequence_id(rows, "scenarioId", "SC") == "SC-003"


def test_next_sequence_id_pads_to_three_but_does_not_truncate(mod):
    assert mod.next_sequence_id([{"x": "SC-008"}], "x", "SC") == "SC-009"
    assert mod.next_sequence_id([{"x": "SC-1204"}], "x", "SC") == "SC-1205"


def test_next_sequence_id_is_shared_by_landing_pages(mod):
    """The landing-pages POST relies on the same helper with its own prefix."""
    rows = [{"LandingPageID": "LP-002"}, {"LandingPageID": "SC-099"}]
    assert mod.next_sequence_id(rows, "LandingPageID", "LP") == "LP-003"


# --- safe_name / cover_image_key ---------------------------------------


def test_cover_image_key_cannot_escape_its_prefix(mod):
    """The scenario id is typed by the author, so it must never shape the key.
    Separators are stripped, which is what confines the object -- dots survive
    but are inert in an S3 key, which is an opaque string, not a path."""
    key = mod.cover_image_key("../../etc", "../../../passwd")
    assert key.startswith("uploads/scenario-covers/")
    assert key.count("/") == 3, "user input must not introduce path segments"


def test_cover_image_key_replaces_unsafe_characters(mod):
    key = mod.cover_image_key("SC-001", "my cover (final).png")
    assert key == "uploads/scenario-covers/SC-001/my_cover__final_.png"


def test_cover_image_key_keeps_the_extension(mod):
    assert mod.cover_image_key("SC-1", "a.jpeg").endswith(".jpeg")


def test_safe_name_handles_non_strings(mod):
    assert mod.safe_name(42) == "42"


# --- size guard ---------------------------------------------------------


def test_too_large_allows_a_normal_scenario(mod):
    assert mod.too_large({"scenarioId": "SC-001", "emailBody": "<p>hi</p>"}) == 0


def test_too_large_reports_size_when_over_the_cap(mod):
    oversize = mod.too_large({"emailBody": "x" * (mod.MAX_ITEM_BYTES + 1)})
    assert oversize > mod.MAX_ITEM_BYTES


def test_too_large_leaves_headroom_under_dynamodb_limit(mod):
    """The cap must sit below DynamoDB's hard 400 KB, not at it."""
    assert mod.MAX_ITEM_BYTES < 400 * 1024


# --- cover content types ------------------------------------------------


def test_cover_content_types_are_images_only(mod):
    assert "text/html" not in mod.COVER_CONTENT_TYPES
    assert "application/octet-stream" not in mod.COVER_CONTENT_TYPES
    assert "image/png" in mod.COVER_CONTENT_TYPES


# --- parse_points (PUT /gamification-rules/{id}) -------------------------


@pytest.mark.parametrize("value, expected", [(80, 80), (-30, -30), ("45", 45), (" -50 ", -50), (0, 0), (30.0, 30)])
def test_parse_points_accepts_whole_numbers(mod, value, expected):
    assert mod.parse_points(value) == (expected, None)


@pytest.mark.parametrize("value", [None, "", "ten", 12.5, True, "NaN", "Infinity", [], {}])
def test_parse_points_rejects_non_whole_numbers(mod, value):
    points, problem = mod.parse_points(value)
    assert points is None
    assert "whole number" in problem


def test_parse_points_enforces_the_limit(mod):
    assert mod.parse_points(mod.POINTS_LIMIT) == (mod.POINTS_LIMIT, None)
    points, problem = mod.parse_points(mod.POINTS_LIMIT + 1)
    assert points is None and "between" in problem


def _call(mod, monkeypatch, fake, rule, body):
    import json
    from types import SimpleNamespace

    monkeypatch.setattr(mod, "table", lambda name: fake)
    event = {
        "routeKey": "PUT /gamification-rules/{id}",
        "pathParameters": {"id": rule},
        "body": json.dumps(body),
    }
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"])


class _FakeRules:
    def __init__(self, existing):
        self.existing = existing
        self.calls = []

    def update_item(self, **kwargs):
        from botocore.exceptions import ClientError

        self.calls.append(kwargs)
        if kwargs["Key"]["EventOperation"] not in self.existing:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        values = kwargs["ExpressionAttributeValues"]
        return {
            "Attributes": {
                "EventOperation": kwargs["Key"]["EventOperation"],
                "PointsAssigned": values[":points"],
                "ModifiedBy": values[":by"],
                "LastModifiedOn": values[":on"],
            }
        }


def test_update_rule_saves_points_and_who_changed_them(mod, monkeypatch):
    fake = _FakeRules({"Clicked"})
    status, body = _call(mod, monkeypatch, fake, "Clicked", {"PointsAssigned": -40, "ModifiedBy": "a@x.com"})
    assert status == 200
    assert body["data"]["PointsAssigned"] == -40
    assert body["data"]["ModifiedBy"] == "a@x.com"
    assert fake.calls[0]["ConditionExpression"] == "attribute_exists(EventOperation)"


def test_update_unknown_rule_is_404_not_a_new_rule(mod, monkeypatch):
    status, body = _call(mod, monkeypatch, _FakeRules({"Clicked"}), "Bogus", {"PointsAssigned": 5})
    assert status == 404
    assert "Bogus" in body["error"]["message"]


def test_update_rejects_bad_points_before_writing(mod, monkeypatch):
    fake = _FakeRules({"Clicked"})
    status, _ = _call(mod, monkeypatch, fake, "Clicked", {"PointsAssigned": "lots"})
    assert status == 400
    assert fake.calls == []


# --- Insights targets (GET/PUT /insights-targets) -------------------------


def test_parse_targets_keeps_valid_edges_as_decimals(mod):
    from decimal import Decimal

    targets, problem = mod.parse_targets(
        {"hookRate": {"target": 0.05, "atRisk": 0.1}, "reportRate": {"target": "0.5", "atRisk": 0.3}, "riskScore": {"target": 20, "atRisk": 35}}
    )
    assert problem is None
    assert targets["hookRate"] == {"target": Decimal("0.05"), "atRisk": Decimal("0.1")}
    assert targets["reportRate"] == {"target": Decimal("0.5"), "atRisk": Decimal("0.3")}
    assert targets["riskScore"]["atRisk"] == Decimal("35")


@pytest.mark.parametrize(
    "raw, says",
    [
        (None, "at least one"),
        ({}, "at least one"),
        ([], "at least one"),
        ({"openRate": {"target": 0.1, "atRisk": 0.2}}, "not a measure"),
        ({"hookRate": 0.05}, "needs a target"),
        ({"hookRate": {"target": 0.05}}, "numbers from"),
        ({"hookRate": {"target": True, "atRisk": 0.1}}, "numbers from"),
        ({"hookRate": {"target": "NaN", "atRisk": 0.1}}, "numbers from"),
        ({"hookRate": {"target": 5, "atRisk": 10}}, "numbers from"),  # rates are fractions
        ({"riskScore": {"target": -1, "atRisk": 35}}, "numbers from"),
        ({"hookRate": {"target": 0.1, "atRisk": 0.05}}, "below the at-risk edge"),
        ({"hookRate": {"target": 0.1, "atRisk": 0.1}}, "below the at-risk edge"),
        ({"reportRate": {"target": 0.3, "atRisk": 0.5}}, "above the at-risk edge"),
    ],
)
def test_parse_targets_refuses_what_cannot_be_a_target(mod, raw, says):
    targets, problem = mod.parse_targets(raw)
    assert targets is None
    assert says in problem


class _FakeSettings:
    def __init__(self, item=None, fail=None):
        self.item = item
        self.fail = fail
        self.puts = []

    def get_item(self, **kwargs):
        assert kwargs["Key"] == {"settingId": "insights-targets"}
        return {"Item": self.item} if self.item else {}

    def put_item(self, **kwargs):
        from botocore.exceptions import ClientError

        self.puts.append(kwargs)
        if self.fail:
            raise ClientError({"Error": {"Code": self.fail}}, "PutItem")
        self.item = kwargs["Item"]


def _targets(mod, monkeypatch, fake, method, body=None):
    import json
    from types import SimpleNamespace

    monkeypatch.setattr(mod, "table", lambda name: fake if name == "settings" else None)
    event = {"routeKey": f"{method} /insights-targets", "body": json.dumps(body) if body is not None else None}
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"])


ADMIN_PUT = {"role": "Admin", "modifiedBy": "a@x.com", "version": 0, "targets": {"hookRate": {"target": 0.04, "atRisk": 0.08}}}


def test_get_targets_before_any_are_set(mod, monkeypatch):
    status, body = _targets(mod, monkeypatch, _FakeSettings(), "GET")
    assert status == 200
    assert body["data"] == {"targets": {}, "version": 0, "modifiedBy": None, "modifiedAt": None}


def test_get_targets_returns_what_is_stored_as_numbers(mod, monkeypatch):
    from decimal import Decimal

    item = {"settingId": "insights-targets", "version": 3, "modifiedBy": "a@x.com", "modifiedAt": "2026-10-30T10:00:00+00:00",
            "targets": {"riskScore": {"target": Decimal("18"), "atRisk": Decimal("30")}, "hookRate": {"target": Decimal("0.04"), "atRisk": Decimal("0.08")}}}
    status, body = _targets(mod, monkeypatch, _FakeSettings(item), "GET")
    assert status == 200
    assert body["data"]["version"] == 3
    assert body["data"]["targets"] == {"riskScore": {"target": 18, "atRisk": 30}, "hookRate": {"target": 0.04, "atRisk": 0.08}}


def test_only_an_admin_can_change_the_targets(mod, monkeypatch):
    fake = _FakeSettings()
    for role in (None, "User", "admin"):
        status, body = _targets(mod, monkeypatch, fake, "PUT", {**ADMIN_PUT, "role": role})
        assert status == 403
    assert fake.puts == []


def test_bad_targets_or_version_are_refused_before_writing(mod, monkeypatch):
    fake = _FakeSettings()
    status, _ = _targets(mod, monkeypatch, fake, "PUT", {**ADMIN_PUT, "targets": {"hookRate": {"target": 0.2, "atRisk": 0.1}}})
    assert status == 400
    for version in (None, -1, "1", True, 1.5):
        status, body = _targets(mod, monkeypatch, fake, "PUT", {**ADMIN_PUT, "version": version})
        assert status == 400 and "version" in body["error"]["message"]
    assert fake.puts == []


def test_a_body_that_is_not_an_object_is_400(mod, monkeypatch):
    import json
    from types import SimpleNamespace

    fake = _FakeSettings()
    monkeypatch.setattr(mod, "table", lambda name: fake)
    for raw in ("not json", "[]", '"Admin"'):
        resp = mod.lambda_handler({"routeKey": "PUT /insights-targets", "body": raw}, SimpleNamespace(aws_request_id="t"))
        assert resp["statusCode"] == 400, raw
        assert "JSON object" in json.loads(resp["body"])["error"]["message"]
    assert fake.puts == []


def test_first_change_creates_version_one_only_if_none_exists(mod, monkeypatch):
    fake = _FakeSettings()
    status, body = _targets(mod, monkeypatch, fake, "PUT", ADMIN_PUT)
    assert status == 200
    assert body["data"]["version"] == 1
    assert body["data"]["targets"] == {"hookRate": {"target": 0.04, "atRisk": 0.08}}
    assert body["data"]["modifiedBy"] == "a@x.com"
    assert fake.puts[0]["ConditionExpression"] == "attribute_not_exists(settingId)"
    assert fake.puts[0]["Item"]["settingId"] == "insights-targets"


def test_a_later_change_must_name_the_version_it_read(mod, monkeypatch):
    fake = _FakeSettings({"settingId": "insights-targets", "version": 4, "targets": {}})
    status, body = _targets(mod, monkeypatch, fake, "PUT", {**ADMIN_PUT, "version": 4})
    assert status == 200 and body["data"]["version"] == 5
    assert fake.puts[0]["ConditionExpression"] == "#v = :v"
    assert fake.puts[0]["ExpressionAttributeNames"] == {"#v": "version"}
    assert fake.puts[0]["ExpressionAttributeValues"] == {":v": 4}


def test_a_stale_change_is_409_not_a_silent_overwrite(mod, monkeypatch):
    fake = _FakeSettings(fail="ConditionalCheckFailedException")
    status, body = _targets(mod, monkeypatch, fake, "PUT", {**ADMIN_PUT, "version": 2})
    assert status == 409
    assert body["error"]["code"] == "STALE"


def test_a_throttled_settings_table_is_503(mod, monkeypatch):
    fake = _FakeSettings(fail="ProvisionedThroughputExceededException")
    status, body = _targets(mod, monkeypatch, fake, "PUT", ADMIN_PUT)
    assert status == 503
    assert body["error"]["code"] == "BUSY"


def test_targets_round_trip_on_dynamodb_with_its_conditions(mod, monkeypatch):
    """moto's in-memory DynamoDB: the conditions and number types behave as on AWS."""
    import boto3
    from moto import mock_aws

    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        db.create_table(
            TableName=f"{mod.TABLE_PREFIX}-settings",
            KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}],
            ProvisionedThroughput={"ReadCapacityUnits": 1, "WriteCapacityUnits": 1},
        )
        monkeypatch.setattr(mod, "dynamodb", db)

        def put(body):
            return _targets_on_db(mod, "PUT", body)


        assert _targets_on_db(mod, "GET")[1]["data"]["version"] == 0
        assert put(ADMIN_PUT)[0] == 200
        # a second first change (version 0) would overwrite the first: refused
        assert put(ADMIN_PUT)[0] == 409
        status, body = put({**ADMIN_PUT, "version": 1, "targets": {"riskScore": {"target": 18, "atRisk": 30}}})
        assert status == 200 and body["data"]["version"] == 2
        # a change from version 1 again is stale now
        assert put({**ADMIN_PUT, "version": 1})[0] == 409
        status, body = _targets_on_db(mod, "GET")
        assert body["data"]["version"] == 2
        assert body["data"]["targets"] == {"riskScore": {"target": 18, "atRisk": 30}}
        assert body["data"]["modifiedBy"] == "a@x.com"


def _targets_on_db(mod, method, body=None):
    import json
    from types import SimpleNamespace

    event = {"routeKey": f"{method} /insights-targets", "body": json.dumps(body) if body is not None else None}
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"])


# --- training packages ----------------------------------------------------


def test_package_keys_are_only_the_ones_the_api_makes(mod):
    good = mod.package_key("0" * 32, "Green Fleet (v2).zip")
    assert good == f"uploads/training-packages/{'0' * 32}/Green_Fleet__v2_.zip"
    assert mod.is_package_key(good)
    for bad in (
        None,
        42,
        "uploads/scenario-covers/x/a.zip",
        f"uploads/training-packages/{'0' * 32}/a.html",
        "uploads/training-packages/short/a.zip",
        f"uploads/training-packages/{'0' * 32}/../a.zip",
        f"uploads/training-packages/{'0' * 32}/a/b.zip",
    ):
        assert not mod.is_package_key(bad), bad


def test_package_size_and_date_read_as_the_screen_shows_them(mod):
    from datetime import datetime

    assert mod.package_size_text(14_889_779) == "14.2 MB"
    assert mod.package_date(datetime(2026, 10, 6)) == "06-Oct-2026"


@pytest.mark.parametrize(
    "body,says",
    [
        (None, "JSON object"),
        ({}, "PackageName is required"),
        ({"PackageName": "   "}, "PackageName is required"),
        ({"PackageName": 5}, "must be text"),
        ({"PackageName": "x" * 121}, "at most 120"),
        ({"PackageName": "A", "Duration": -1}, "whole minutes"),
        ({"PackageName": "A", "Duration": 2.5}, "whole minutes"),
        ({"PackageName": "A", "Duration": True}, "whole minutes"),
        ({"PackageName": "A", "Duration": 601}, "whole minutes"),
    ],
)
def test_clean_package_refuses_what_cannot_be_saved(mod, body, says):
    fields, problem = mod.clean_package(body)
    assert fields is None and says in problem


def test_clean_package_keeps_trimmed_fields_only(mod):
    fields, problem = mod.clean_package(
        {"PackageName": " Green Fleet ", "Description": "", "Difficulty": "Intermediate", "Duration": 20, "PackageID": "SP-999", "Size": "1 MB"}
    )
    assert problem is None
    assert fields == {"PackageName": "Green Fleet", "Difficulty": "Intermediate", "Duration": 20}


def _packages(mod, method, path="/training/packages", body=None, pid=None):
    import json
    from types import SimpleNamespace

    event = {
        "routeKey": f"{method} {path}",
        "pathParameters": {"id": pid} if pid else None,
        "body": json.dumps(body) if body is not None else None,
    }
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"])


def test_training_packages_round_trip_on_s3_and_dynamodb(mod, monkeypatch):
    """moto's in-memory S3 and DynamoDB: upload link, the browser's PUT, the
    row, the list's download link, the size cap and the delete."""
    import boto3
    from moto import mock_aws

    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        region = "ap-south-1"
        s3 = boto3.client("s3", region_name=region)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": region})
        db = boto3.resource("dynamodb", region_name=region)
        db.create_table(
            TableName=f"{mod.TABLE_PREFIX}-training-packages",
            KeySchema=[{"AttributeName": "PackageID", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "PackageID", "AttributeType": "S"}],
            ProvisionedThroughput={"ReadCapacityUnits": 1, "WriteCapacityUnits": 1},
        )
        db.create_table(
            TableName=f"{mod.TABLE_PREFIX}-settings",
            KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )  # the id counters (draw_id)
        monkeypatch.setattr(mod, "dynamodb", db)
        monkeypatch.setattr(mod, "s3_client", s3)
        monkeypatch.setattr(mod, "UPLOAD_BUCKET", "assets")

        # only a .zip gets an upload link
        assert _packages(mod, "POST", "/training/packages/upload", {"fileName": "course.html"})[0] == 400
        status, body = _packages(mod, "POST", "/training/packages/upload", {"fileName": "Green Fleet.ZIP"})
        assert status == 201
        key = body["data"]["packageKey"]
        assert mod.is_package_key(key) and key.endswith("/Green_Fleet.zip")
        assert "X-Amz-Signature" in body["data"]["uploadUrl"]

        # no row before the zip is there, and none for a key the API did not make
        assert _packages(mod, "POST", body={"PackageName": "Green Fleet", "PackageKey": key})[0] == 400
        assert _packages(mod, "POST", body={"PackageName": "Green Fleet", "PackageKey": "uploads/recipients/x/a.zip"})[0] == 400

        s3.put_object(Bucket="assets", Key=key, Body=b"PK" + b"0" * 2048, ContentType="application/zip")
        status, body = _packages(mod, "POST", body={"PackageName": "Green Fleet", "Description": "SCORM", "Duration": 20, "PackageKey": key})
        assert status == 201
        row = body["data"]
        assert row["PackageID"] == "SP-001"
        assert row["FileName"] == "Green_Fleet.zip"
        assert row["SizeBytes"] == 2050 and row["Size"] == "0.0 MB"
        assert "X-Amz-Signature" in row["PackageURL"]

        # a second one takes the next number
        _, up = _packages(mod, "POST", "/training/packages/upload", {"fileName": "b.zip"})
        s3.put_object(Bucket="assets", Key=up["data"]["packageKey"], Body=b"PK")
        status, body = _packages(mod, "POST", body={"PackageName": "B", "PackageKey": up["data"]["packageKey"]})
        assert status == 201 and body["data"]["PackageID"] == "SP-002"

        status, body = _packages(mod, "GET")
        assert status == 200 and [r["PackageID"] for r in body["data"]] == ["SP-002", "SP-001"]
        assert all("PackageURL" in r for r in body["data"])

        # over the cap: refused, and the zip is removed
        monkeypatch.setattr(mod, "MAX_PACKAGE_BYTES", 1024)
        _, up = _packages(mod, "POST", "/training/packages/upload", {"fileName": "big.zip"})
        big = up["data"]["packageKey"]
        s3.put_object(Bucket="assets", Key=big, Body=b"0" * 4096)
        status, body = _packages(mod, "POST", body={"PackageName": "Big", "PackageKey": big})
        assert status == 413 and "limit" in body["error"]["message"]
        assert s3.list_objects_v2(Bucket="assets", Prefix=big).get("KeyCount") == 0

        # delete takes the row and its zip; deleting again is fine
        assert _packages(mod, "DELETE", "/training/packages/{id}", pid="SP-001")[0] == 204
        assert s3.list_objects_v2(Bucket="assets", Prefix=key).get("KeyCount") == 0
        assert [r["PackageID"] for r in _packages(mod, "GET")[1]["data"]] == ["SP-002"]
        assert _packages(mod, "DELETE", "/training/packages/{id}", pid="SP-001")[0] == 204


def test_a_throttled_packages_table_is_503(mod, monkeypatch):
    from botocore.exceptions import ClientError

    class Throttled:
        def get_item(self, **kwargs):
            raise ClientError({"Error": {"Code": "ProvisionedThroughputExceededException"}}, "GetItem")

    monkeypatch.setattr(mod, "UPLOAD_BUCKET", "assets")
    monkeypatch.setattr(mod, "table", lambda name: Throttled())
    status, body = _packages(mod, "DELETE", "/training/packages/{id}", pid="SP-001")
    assert status == 503 and body["error"]["code"] == "BUSY"


def test_packages_need_the_upload_bucket(mod, monkeypatch):
    monkeypatch.setattr(mod, "UPLOAD_BUCKET", None)
    assert _packages(mod, "GET")[0] == 500


# --- Email IDs & Domains: SES verification ---------------------------------


@pytest.mark.parametrize(
    "value, expected",
    [
        (" Name.Last@vodafone.com ", "Name.Last@vodafone.com"),
        ("a+b@mail.example.co.uk", "a+b@mail.example.co.uk"),
        ("Spirit_VOIS@domain", None),  # the seeded placeholders: no real domain
        ("no-at-sign.vodafone.com", None),
        ("two@@vodafone.com", None),
        ("", None),
        (None, None),
    ],
)
def test_clean_email_only_passes_addresses_ses_can_verify(mod, value, expected):
    assert mod.clean_email(value) == expected


class _FakeSES:
    def __init__(self, statuses=None, fail=None):
        self.statuses = dict(statuses or {})
        self.fail = fail
        self.sent = []

    def _maybe_fail(self):
        if self.fail:
            from botocore.exceptions import ClientError

            raise ClientError({"Error": {"Code": self.fail, "Message": "no"}}, "SES")

    def get_identity_verification_attributes(self, Identities):
        self._maybe_fail()
        assert len(Identities) <= 100
        return {"VerificationAttributes": {i: {"VerificationStatus": self.statuses[i]} for i in Identities if i in self.statuses}}

    def verify_email_identity(self, EmailAddress):
        self._maybe_fail()
        self.sent.append(EmailAddress)
        self.statuses[EmailAddress] = "Pending"


def test_statuses_in_the_page_words_and_in_batches_of_100(mod, monkeypatch):
    ses = _FakeSES({"a@x.com": "Success", "b@x.com": "Pending", "c@x.com": "TemporaryFailure"})
    monkeypatch.setattr(mod, "ses_client", ses)
    many = ["a@x.com", "b@x.com", "c@x.com", "d@x.com"] + [f"u{i}@x.com" for i in range(150)]
    got = mod.verification_statuses(many)
    assert [got[e] for e in ("a@x.com", "b@x.com", "c@x.com", "d@x.com")] == ["Verified", "Pending", "Failed", "Not verified"]
    assert len(got) == 154


def test_statuses_say_unknown_when_ses_cannot_be_asked(mod, monkeypatch):
    monkeypatch.setattr(mod, "ses_client", _FakeSES(fail="AccessDenied"))
    assert mod.verification_statuses(["a@x.com"]) == {"a@x.com": "Unknown"}


def _senders(mod, method, path="/sender-identities", body=None, sid=None):
    import json
    from types import SimpleNamespace

    event = {
        "routeKey": f"{method} {path}",
        "pathParameters": {"id": sid} if sid else None,
        "body": json.dumps(body) if body is not None else None,
    }
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"])


@pytest.fixture
def sender_db(mod, monkeypatch):
    import boto3
    from moto import mock_aws

    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        db.create_table(
            TableName=f"{mod.TABLE_PREFIX}-sender-identities",
            KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        monkeypatch.setattr(mod, "dynamodb", db)
        yield db


def test_saving_an_address_asks_ses_to_verify_it(mod, monkeypatch, sender_db):
    ses = _FakeSES()
    monkeypatch.setattr(mod, "ses_client", ses)
    status, body = _senders(mod, "POST", body={"email": " it.alerts@vodafone.com ", "description": "IT"})
    assert status == 201
    row = body["data"]
    assert row["email"] == "it.alerts@vodafone.com" and row["id"].startswith("em-")
    assert row["verificationStatus"] == "Pending" and row["verificationEmailSent"] is True
    assert ses.sent == ["it.alerts@vodafone.com"]
    # the list reads the state live: still pending, then verified once clicked
    assert _senders(mod, "GET")[1]["data"][0]["verificationStatus"] == "Pending"
    ses.statuses["it.alerts@vodafone.com"] = "Success"
    assert _senders(mod, "GET")[1]["data"][0]["verificationStatus"] == "Verified"
    # the status is never stored
    stored = sender_db.Table(f"{mod.TABLE_PREFIX}-sender-identities").scan()["Items"][0]
    assert "verificationStatus" not in stored and "verificationEmailSent" not in stored


def test_an_address_ses_already_verified_gets_no_email(mod, monkeypatch, sender_db):
    ses = _FakeSES({"ok@vodafone.com": "Success"})
    monkeypatch.setattr(mod, "ses_client", ses)
    status, body = _senders(mod, "POST", body={"email": "ok@vodafone.com"})
    assert status == 201 and body["data"]["verificationStatus"] == "Verified"
    assert ses.sent == []


def test_bad_or_duplicate_addresses_are_refused(mod, monkeypatch, sender_db):
    ses = _FakeSES()
    monkeypatch.setattr(mod, "ses_client", ses)
    assert _senders(mod, "POST", body={"email": "Spirit_VOIS@domain"})[0] == 400
    assert _senders(mod, "POST", body=["not", "an", "object"])[0] == 400
    assert _senders(mod, "POST", body={"email": "a@vodafone.com"})[0] == 201
    status, body = _senders(mod, "POST", body={"email": "A@Vodafone.com"})
    assert status == 409 and "already" in body["error"]["message"]
    assert ses.sent == ["a@vodafone.com"]


def test_the_row_is_saved_even_when_ses_will_not_send(mod, monkeypatch, sender_db):
    monkeypatch.setattr(mod, "ses_client", _FakeSES(fail="AccessDenied"))
    status, body = _senders(mod, "POST", body={"email": "a@vodafone.com"})
    assert status == 201
    assert body["data"]["verificationEmailSent"] is False
    assert "AccessDenied" in body["data"]["verificationError"]
    assert body["data"]["verificationStatus"] == "Unknown"


def test_resend_and_edit(mod, monkeypatch, sender_db):
    ses = _FakeSES()
    monkeypatch.setattr(mod, "ses_client", ses)
    sid = _senders(mod, "POST", body={"email": "a@vodafone.com", "description": "x"})[1]["data"]["id"]
    # resend while pending
    status, body = _senders(mod, "POST", "/sender-identities/{id}/verify", sid=sid)
    assert status == 200 and body["data"]["verificationEmailSent"] is True
    assert ses.sent == ["a@vodafone.com", "a@vodafone.com"]
    # no resend once verified
    ses.statuses["a@vodafone.com"] = "Success"
    assert _senders(mod, "POST", "/sender-identities/{id}/verify", sid=sid)[1]["data"]["verificationEmailSent"] is False
    # editing the description alone sends nothing
    status, body = _senders(mod, "PUT", "/sender-identities/{id}", {"email": "a@vodafone.com", "description": "y"}, sid)
    assert status == 200 and body["data"]["description"] == "y" and len(ses.sent) == 2
    # changing the address verifies the new one
    status, body = _senders(mod, "PUT", "/sender-identities/{id}", {"email": "b@vodafone.com"}, sid)
    assert status == 200 and body["data"]["verificationStatus"] == "Pending"
    assert ses.sent[-1] == "b@vodafone.com"
    assert _senders(mod, "POST", "/sender-identities/{id}/verify", sid="em-none")[0] == 404


def test_a_seeded_placeholder_can_still_have_its_description_edited(mod, monkeypatch, sender_db):
    monkeypatch.setattr(mod, "ses_client", _FakeSES())
    sender_db.Table(f"{mod.TABLE_PREFIX}-sender-identities").put_item(Item={"id": "em-002", "email": "Spirit_VOIS@domain", "description": "old"})
    status, body = _senders(mod, "PUT", "/sender-identities/{id}", {"email": "Spirit_VOIS@domain", "description": "new"}, "em-002")
    assert status == 200 and body["data"]["description"] == "new"
    assert body["data"]["verificationStatus"] == "Not verified"
    assert _senders(mod, "DELETE", "/sender-identities/{id}", sid="em-002")[0] == 204


def test_saving_a_package_starts_its_unpacking_and_delete_removes_it(mod, monkeypatch):
    """With EXTRACT_FUNCTION set, a saved package is PENDING and package-extract
    is started without waiting; deleting it also removes the unpacked files."""
    import boto3
    from moto import mock_aws

    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    invoked = []

    class FakeLambda:
        def invoke(self, **kwargs):
            invoked.append(kwargs)
            return {"StatusCode": 202}

    with mock_aws():
        region = "ap-south-1"
        s3 = boto3.client("s3", region_name=region)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": region})
        db = boto3.resource("dynamodb", region_name=region)
        db.create_table(
            TableName=f"{mod.TABLE_PREFIX}-training-packages",
            KeySchema=[{"AttributeName": "PackageID", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "PackageID", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        db.create_table(
            TableName=f"{mod.TABLE_PREFIX}-settings",
            KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}],
            BillingMode="PAY_PER_REQUEST",
        )
        monkeypatch.setattr(mod, "dynamodb", db)
        monkeypatch.setattr(mod, "s3_client", s3)
        monkeypatch.setattr(mod, "lambda_client", FakeLambda())
        monkeypatch.setattr(mod, "UPLOAD_BUCKET", "assets")
        monkeypatch.setattr(mod, "EXTRACT_FUNCTION", "extract-fn")

        _, up = _packages(mod, "POST", "/training/packages/upload", {"fileName": "c.zip"})
        key = up["data"]["packageKey"]
        s3.put_object(Bucket="assets", Key=key, Body=b"PK")
        status, body = _packages(mod, "POST", body={"PackageName": "C", "PackageKey": key})
        assert status == 201 and body["data"]["ContentStatus"] == "PENDING"
        assert invoked == [{"FunctionName": "extract-fn", "InvocationType": "Event", "Payload": b'{"packageId": "SP-001"}'}]

        # unpack again: FAILED -> PENDING and started; not while one is running
        db.Table(f"{mod.TABLE_PREFIX}-training-packages").update_item(
            Key={"PackageID": "SP-001"}, UpdateExpression="SET ContentStatus = :f, ContentError = :e",
            ExpressionAttributeValues={":f": "FAILED", ":e": "The zip is empty"})
        status, body = _packages(mod, "POST", "/training/packages/{id}/extract", pid="SP-001")
        assert status == 200 and body["data"]["ContentStatus"] == "PENDING" and "ContentError" not in body["data"]
        assert len(invoked) == 2 and invoked[-1]["Payload"] == b'{"packageId": "SP-001"}'
        db.Table(f"{mod.TABLE_PREFIX}-training-packages").update_item(
            Key={"PackageID": "SP-001"}, UpdateExpression="SET ContentStatus = :x", ExpressionAttributeValues={":x": "EXTRACTING"})
        assert _packages(mod, "POST", "/training/packages/{id}/extract", pid="SP-001")[0] == 409
        assert _packages(mod, "POST", "/training/packages/{id}/extract", pid="SP-404")[0] == 404
        assert len(invoked) == 2

        unpacked = mod.content_folder(key)
        assert unpacked == "training-content/" + key.split("/")[2] + "/"
        s3.put_object(Bucket="assets", Key=unpacked + "index.html", Body=b"x")
        assert _packages(mod, "DELETE", "/training/packages/{id}", pid="SP-001")[0] == 204
        assert s3.list_objects_v2(Bucket="assets", Prefix=unpacked).get("KeyCount") == 0


def test_launch_url_only_for_unpacked_packages(mod):
    prefix = f"training-content/{'b' * 32}/"
    ready = {"ContentStatus": "READY", "ContentPrefix": prefix, "LaunchPath": "My Course/index_lms.html?lang=en"}
    assert mod.launch_url(ready) == f"/scorm/{'b' * 32}/My%20Course/index_lms.html?lang=en"
    assert mod.launch_url({**ready, "LaunchPath": "story.html"}) == f"/scorm/{'b' * 32}/story.html"
    assert mod.launch_url({**ready, "ContentStatus": "PENDING"}) is None
    assert mod.launch_url({**ready, "ContentPrefix": "uploads/recipients/x/"}) is None
    assert mod.launch_url({**ready, "LaunchPath": ""}) is None
    assert mod.launch_url(None) is None


def test_only_shared_slow_reads_may_be_kept_by_a_shared_cache(mod):
    ok = {"statusCode": 200, "headers": {"Content-Type": "application/json"}, "body": "{}"}
    assert mod.cache_headers("GET /training/paths", ok)["headers"] == {
        "Content-Type": "application/json", "Cache-Control": "public, max-age=0, s-maxage=60"}
    assert mod.cache_headers("GET /users", ok)["headers"]["Cache-Control"].endswith("s-maxage=300")
    # personal, fast-moving and written: never stored
    for route in ("GET /my-training", "GET /standing", "GET /training/packages", "GET /scenario-drafts",
                  "GET /announcements", "POST /training/paths", "PUT /training/paths/{id}"):
        assert mod.cache_headers(route, ok)["headers"]["Cache-Control"] == "no-store", route
    # an error is never stored, even for a shared read
    assert mod.cache_headers("GET /users", {**ok, "statusCode": 503})["headers"]["Cache-Control"] == "no-store"
    # every GET the API routes is either listed or no-store; listed ones are real routes
    tf = (Path(__file__).resolve().parents[2] / "infra" / "terraform" / "reference_api.tf").read_text()
    for route in mod.SHARED_CACHE_SECONDS:
        assert f'"{route}"' in tf, route


def test_the_handler_adds_cache_headers(mod, monkeypatch):
    monkeypatch.setattr(mod, "handle", lambda event, context: {"statusCode": 200, "headers": {}, "body": "{}"})
    assert mod.lambda_handler({"routeKey": "GET /levels"}, None)["headers"]["Cache-Control"].endswith("s-maxage=600")
    assert mod.lambda_handler({"routeKey": "GET /my-training"}, None)["headers"]["Cache-Control"] == "no-store"


def test_warm_pings_return_at_once_and_clients_wait_for_first_use(mod, monkeypatch):
    def boom(event, context):
        raise AssertionError("a warm ping must not be routed")

    monkeypatch.setattr(mod, "handle", boom)
    assert mod.lambda_handler({"warm": True}, None) == {"warm": True}
    assert mod.is_warm_ping({"warm": True, "routeKey": "GET /users"}) is False  # a real request
    made = []
    monkeypatch.setattr(mod.boto3, "client", lambda service: made.append(service) or type("C", (), {"ping": lambda self: "pong"})())
    lazy = mod.LazyClient("ses")
    assert made == []
    assert lazy.ping() == "pong" and lazy.ping() == "pong"
    assert made == ["ses"]


def test_a_warm_ping_holds_its_copy_only_as_asked_and_never_long(mod, monkeypatch):
    slept = []
    monkeypatch.setattr(mod.time, "sleep", slept.append)
    assert mod.lambda_handler({"warm": True, "holdMs": 300}, None) == {"warm": True}
    assert mod.lambda_handler({"warm": True, "holdMs": 60_000}, None) == {"warm": True}  # capped
    for odd in (0, -5, "300", True, None, 1.5):
        assert mod.lambda_handler({"warm": True, "holdMs": odd}, None) == {"warm": True}
    assert slept == [0.3, 1.0]


# --- landing-pages POST / PUT ---------------------------------------------


class _FakeLandingPages:
    """Stands in for the landing-pages table: conditional puts fail on a taken id."""

    def __init__(self, rows=()):
        self.rows = {r["LandingPageID"]: r for r in rows}

    def scan(self, **kwargs):
        return {"Items": list(self.rows.values())}

    def get_item(self, Key):
        row = self.rows.get(Key["LandingPageID"])
        return {"Item": row} if row else {}

    def put_item(self, Item, ConditionExpression=None):
        from botocore.exceptions import ClientError

        if ConditionExpression and Item["LandingPageID"] in self.rows:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.rows[Item["LandingPageID"]] = dict(Item)


class _FakeCounters:
    """The settings table as draw_id uses it: ADD on an existing counter, a
    conditional put to start one."""
    def __init__(self):
        self.rows = {}

    def update_item(self, Key, **kwargs):
        from botocore.exceptions import ClientError
        row = self.rows.get(Key["settingId"])
        if row is None:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        row["n"] += 1
        return {"Attributes": {"n": row["n"]}}

    def put_item(self, Item, **kwargs):
        from botocore.exceptions import ClientError
        if Item["settingId"] in self.rows:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.rows[Item["settingId"]] = dict(Item)


def _landing(mod, monkeypatch, fake, route, body, page_id=None, counters=None):
    import json
    from types import SimpleNamespace

    counters = counters if counters is not None else _FakeCounters()
    monkeypatch.setattr(mod, "table", lambda name: counters if name == "settings" else fake)
    event = {"routeKey": route, "body": json.dumps(body)}
    if page_id:
        event["pathParameters"] = {"id": page_id}
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"]) if resp.get("body") else None


def test_landing_page_create_takes_the_next_free_id(mod, monkeypatch):
    fake = _FakeLandingPages([{"LandingPageID": "LP-001"}])
    status, body = _landing(mod, monkeypatch, fake, "POST /landing-pages", {"LandingPageName": "A"})
    assert status == 201 and body["data"]["LandingPageID"] == "LP-002"


def test_landing_page_create_never_overwrites_a_page_taken_in_a_race(mod, monkeypatch):
    fake = _FakeLandingPages([{"LandingPageID": "LP-001"}])
    real_scan = fake.scan
    calls = {"n": 0}

    def stale_scan(**kwargs):
        # The first scan misses LP-002, which someone else has just written.
        calls["n"] += 1
        if calls["n"] == 1:
            return {"Items": [{"LandingPageID": "LP-001"}]}
        return real_scan(**kwargs)

    fake.rows["LP-002"] = {"LandingPageID": "LP-002", "LandingPageName": "Theirs"}
    fake.scan = stale_scan
    status, body = _landing(mod, monkeypatch, fake, "POST /landing-pages", {"LandingPageName": "Mine"})
    assert status == 201 and body["data"]["LandingPageID"] == "LP-003"
    assert fake.rows["LP-002"]["LandingPageName"] == "Theirs"


def test_landing_page_over_the_served_size_is_refused(mod, monkeypatch):
    fake = _FakeLandingPages([{"LandingPageID": "LP-001", "LandingPageName": "A", "createdBy": "alice@example.test"}])
    big = "x" * (mod.MAX_LANDING_BYTES + 1)
    status, body = _landing(mod, monkeypatch, fake, "POST /landing-pages", {"LandingPageName": "B", "LandingPageContent": big})
    assert status == 413 and "too large" in body["error"]["message"].lower()
    status, _ = _landing(
        mod, monkeypatch, fake, "PUT /landing-pages/{id}",
        {"LandingPageContent": big, "actor": "alice@example.test"}, "LP-001",
    )
    assert status == 413 and "LandingPageContent" not in fake.rows["LP-001"]


def test_ids_come_from_a_counter_started_past_the_highest(mod, monkeypatch):
    """The first create starts the counter from the table (one read); later
    creates never read the table again, and two creates never draw the same."""
    fake = _FakeLandingPages([{"LandingPageID": "LP-007"}, {"LandingPageID": "OLD-1"}])
    counters = _FakeCounters()
    reads = {"n": 0}
    real_scan = fake.scan

    def counted_scan(**kwargs):
        reads["n"] += 1
        return real_scan(**kwargs)
    fake.scan = counted_scan
    got = [_landing(mod, monkeypatch, fake, "POST /landing-pages", {"LandingPageName": f"P{i}"}, counters=counters)[1]["data"]["LandingPageID"]
           for i in range(3)]
    assert got == ["LP-008", "LP-009", "LP-010"] and reads["n"] == 1
    assert counters.rows["counter#LP"]["n"] == 10


def test_a_typed_id_ahead_of_the_counter_is_skipped_never_overwritten(mod, monkeypatch):
    fake = _FakeLandingPages([{"LandingPageID": "LP-001"}])
    counters = _FakeCounters()
    _landing(mod, monkeypatch, fake, "POST /landing-pages", {"LandingPageName": "A"}, counters=counters)  # LP-002
    fake.rows["LP-003"] = {"LandingPageID": "LP-003", "LandingPageName": "Typed by hand"}
    status, body = _landing(mod, monkeypatch, fake, "POST /landing-pages", {"LandingPageName": "B"}, counters=counters)
    assert status == 201 and body["data"]["LandingPageID"] == "LP-004"
    assert fake.rows["LP-003"]["LandingPageName"] == "Typed by hand"


# --- recipient lists: the ingest starts without waiting -----------------------------

def _user_lists_world(mod, monkeypatch, members=0):
    """moto tables for user-lists and its members; a fake Lambda client."""
    import boto3
    from moto import mock_aws

    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    m = mock_aws()
    m.start()
    db = boto3.resource("dynamodb", region_name="ap-south-1")
    lists = db.create_table(TableName=f"{mod.TABLE_PREFIX}-user-lists", BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": "userListId", "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": "userListId", "AttributeType": "S"}])
    mem = db.create_table(TableName=f"{mod.TABLE_PREFIX}-user-list-members", BillingMode="PAY_PER_REQUEST",
                          KeySchema=[{"AttributeName": "userListId", "KeyType": "HASH"}, {"AttributeName": "email", "KeyType": "RANGE"}],
                          AttributeDefinitions=[{"AttributeName": "userListId", "AttributeType": "S"}, {"AttributeName": "email", "AttributeType": "S"}])
    with mem.batch_writer() as b:
        for i in range(members):
            b.put_item(Item={"userListId": "ul-1", "email": f"p{i:05d}@x.example", "pad": "x" * 400})
    invoked = []

    class FakeLambda:
        def invoke(self, **kw):
            invoked.append(kw)
            return {"StatusCode": 202}
    monkeypatch.setattr(mod, "dynamodb", db)
    monkeypatch.setattr(mod, "lambda_client", FakeLambda())
    monkeypatch.setattr(mod, "INGEST_FUNCTION", "t-recipient-ingest")
    monkeypatch.setattr(mod, "UPLOAD_BUCKET", None)
    return m, lists, mem, invoked


def _list_call(mod, route, list_id):
    import json
    from types import SimpleNamespace

    resp = mod.lambda_handler({"routeKey": route, "pathParameters": {"id": list_id}}, SimpleNamespace(aws_request_id="t"))
    return resp["statusCode"], json.loads(resp["body"]) if resp.get("body") else None


def test_the_ingest_starts_without_waiting_and_the_list_can_be_read(mod, monkeypatch):
    import json

    m, lists, _, invoked = _user_lists_world(mod, monkeypatch)
    try:
        lists.put_item(Item={"userListId": "ul-1", "status": "UPLOADING", "s3Key": "uploads/recipients/ul-1/a.csv", "s3Bucket": "assets"})
        status, body = _list_call(mod, "POST /user-lists/{id}/ingest", "ul-1")
        assert status == 202 and body["data"]["status"] == "PROCESSING"
        [call] = invoked
        assert call["InvocationType"] == "Event"  # not waited for
        job = json.loads(call["Payload"])["ingest"]
        assert job == {"listId": "ul-1", "bucket": "assets", "key": "uploads/recipients/ul-1/a.csv",
                       "run": body["data"]["ingestRun"], "phase": "write", "start": 0}
        status, got = _list_call(mod, "GET /user-lists/{id}", "ul-1")
        assert status == 200 and got["data"]["status"] == "PROCESSING"
        assert _list_call(mod, "GET /user-lists/{id}", "ul-none")[0] == 404
    finally:
        m.stop()


def test_deleting_a_large_list_removes_every_member(mod, monkeypatch):
    from boto3.dynamodb.conditions import Key

    m, lists, mem, _ = _user_lists_world(mod, monkeypatch, members=3000)  # ~1.3 MB: more than one query page
    try:
        lists.put_item(Item={"userListId": "ul-1", "status": "READY"})
        assert "LastEvaluatedKey" in mem.query(KeyConditionExpression=Key("userListId").eq("ul-1"))
        assert _list_call(mod, "DELETE /user-lists/{id}", "ul-1")[0] == 204
        assert mem.query(KeyConditionExpression=Key("userListId").eq("ul-1"))["Items"] == []
    finally:
        m.stop()


def _members_call(mod, list_id, **query):
    import json
    from types import SimpleNamespace

    resp = mod.lambda_handler({"routeKey": "GET /user-lists/{id}/members", "pathParameters": {"id": list_id},
                               "queryStringParameters": {k: str(v) for k, v in query.items()} or None},
                              SimpleNamespace(aws_request_id="t"))
    return json.loads(resp["body"])


def test_a_large_lists_members_come_a_page_at_a_time(mod, monkeypatch):
    m, _, _, _ = _user_lists_world(mod, monkeypatch, members=2500)  # over 1 MB: several DynamoDB pages
    try:
        seen, after, pages = [], None, 0
        while True:
            body = _members_call(mod, "ul-1", size=1000, **({"after": after} if after else {}))
            seen += [r["email"] for r in body["data"]]
            pages += 1
            after = body["next"]
            if not after:
                break
        assert pages == 3 and len(seen) == 2500 and seen == sorted(set(seen))  # each once, A to Z
        small = _members_call(mod, "ul-1", size=7)
        assert len(small["data"]) == 7 and small["next"] == "p00006@x.example"
        assert _members_call(mod, "ul-1", size=5000)["count"] == 1000  # a page is at most 1,000
    finally:
        m.stop()


def test_without_a_size_the_members_come_whole_up_to_a_limit(mod, monkeypatch):
    m, _, _, _ = _user_lists_world(mod, monkeypatch, members=2500)
    try:
        body = _members_call(mod, "ul-1")  # the screens from before paging
        assert body["count"] == 2500 and body["next"] is None  # all of them, past DynamoDB's 1 MB page
        monkeypatch.setattr(mod, "MEMBERS_ALL_MAX", 2000)
        body = _members_call(mod, "ul-1")
        assert body["count"] == 2000 and body["next"] == "p01999@x.example"
    finally:
        m.stop()


def test_members_can_be_searched_by_address_or_name(mod, monkeypatch):
    m, _, mem, _ = _user_lists_world(mod, monkeypatch, members=1200)
    try:
        mem.put_item(Item={"userListId": "ul-1", "email": "zara.khan@x.example", "userName": "Zara Khan"})
        assert [r["email"] for r in _members_call(mod, "ul-1", size=50, q="ZARA")["data"]] == ["zara.khan@x.example"]
        assert [r["email"] for r in _members_call(mod, "ul-1", size=50, q="Khan")["data"]] == ["zara.khan@x.example"]
        hits = _members_call(mod, "ul-1", size=5, q="p0011")
        assert [r["email"] for r in hits["data"]] == [f"p0011{i}@x.example" for i in range(5)] and hits["next"]
        monkeypatch.setattr(mod, "MEMBERS_SEARCH_BUDGET", 300)  # reads stop at the budget, with a way on
        partial = _members_call(mod, "ul-1", size=50, q="zara")
        assert partial["data"] == [] and partial["next"]
    finally:
        m.stop()
