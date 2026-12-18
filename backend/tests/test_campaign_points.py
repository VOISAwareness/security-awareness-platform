"""One campaign, one set of points.

A campaign gets its own copy of the Gamification Engine's points when it is
created (campaigns-api), which its creator, an Admin or a Campaign Manager may
change until it is approved or rejected (PUT /campaigns/{id}/points, with a
version so two people never overwrite each other). The Gamification Engine
itself refuses a change made against an older version (reference-api). DynamoDB
is moto's in-memory fake: nothing leaves the process.
"""
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from shared import v3_progress as vp  # noqa: E402

REGION = "eu-central-1"
CTX = SimpleNamespace(aws_request_id="t")
CREATOR, OTHER, ADMIN = "cara@x.example", "otto@x.example", "ada@x.example"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def env(monkeypatch):
    for name, value in (("AWS_ACCESS_KEY_ID", "testing"), ("AWS_SECRET_ACCESS_KEY", "testing"),
                        ("AWS_DEFAULT_REGION", REGION), ("TABLE_PREFIX", "t"), ("PROGRESS_MODEL", "v3"),
                        ("V3_TABLE_NAMES", "bare")):
        monkeypatch.setenv(name, value)
    for name in ("AWS_PROFILE", "AWS_SESSION_TOKEN", "CAMPAIGNS_MODEL"):
        monkeypatch.delenv(name, raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        for name, key in (("t-campaigns", "campaignId"), ("gamification-rules", "scopeId")):
            db.create_table(TableName=name, KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                            BillingMode="PAY_PER_REQUEST")
        db.Table("gamification-rules").put_item(Item=vp.starting_rules_item("seed", "2026-12-18T00:00:00Z"))
        api = load("campaigns_api_points", BACKEND / "campaigns-api" / "lambda_function.py")
        api.dynamodb, api.campaigns = db, db.Table("t-campaigns")
        ref = load("reference_api_points", BACKEND / "reference-api" / "lambda_function.py")
        ref.dynamodb = db
        yield SimpleNamespace(db=db, api=api, ref=ref)


def call(mod, route, body=None, path=None):
    res = mod.lambda_handler({"routeKey": route, "pathParameters": path, "queryStringParameters": None,
                              "body": json.dumps(body) if body is not None else None}, CTX)
    return res["statusCode"], json.loads(res["body"]) if res.get("body") else None


def create(env, **extra):
    status, body = call(env.api, "POST /campaigns", {"campaignTitle": "A", "createdBy": CREATOR, "actor": CREATOR,
                                                     **extra})
    assert status == 201
    return body["data"]


def set_points(env, cid, points, version, actor=CREATOR, role="Campaign Creator"):
    return call(env.api, "PUT /campaigns/{campaignId}/points",
                {"points": points, "pointsVersion": version, "actor": actor, "role": role}, {"campaignId": cid})


def with_status(env, cid, **fields):
    row = env.db.Table("t-campaigns").get_item(Key={"campaignId": cid})["Item"]
    env.db.Table("t-campaigns").put_item(Item={**row, **fields})


MINE = {"Opened": 5, "Clicked": -10, "Compromised": -20, "Reported": 100, "Trained": 40, "Evaluated": 40}


def test_a_new_campaign_gets_its_own_copy_of_the_engine_s_points(env):
    campaign = create(env, pointsRules={"Clicked": 999}, pointsVersion=7)  # a client's are ignored
    assert campaign["pointsRules"] == vp.STARTING_POINTS
    assert campaign["pointsVersion"] == 1 and campaign["pointsModifiedBy"] == CREATOR


def test_an_engine_edit_later_never_reaches_an_existing_campaign(env):
    campaign = create(env)
    status, _ = call(env.ref, "PUT /gamification-rules/{id}", {"PointsAssigned": -100, "ModifiedBy": ADMIN},
                     {"id": "Clicked"})
    assert status == 200
    row = env.db.Table("t-campaigns").get_item(Key={"campaignId": campaign["campaignId"]})["Item"]
    assert row["pointsRules"]["Clicked"] == -30
    assert create(env)["pointsRules"]["Clicked"] == -100  # a campaign made after it takes the new value


def test_without_an_engine_a_campaign_starts_without_its_own_points(env):
    env.db.Table("gamification-rules").delete_item(Key={"scopeId": "DEFAULT"})
    campaign = create(env)
    assert "pointsRules" not in campaign  # approval gives it a copy at submit


def test_the_creator_changes_their_campaign_s_points(env):
    cid = create(env)["campaignId"]
    status, body = set_points(env, cid, MINE, 1)
    assert status == 200
    assert body["data"]["pointsRules"] == MINE and body["data"]["pointsVersion"] == 2


@pytest.mark.parametrize("actor, role, expected", [
    (OTHER, "Campaign Creator", 403),  # someone else's campaign
    (OTHER, "Gamification Engine Manager", 403),  # a role that is going away
    (ADMIN, "Admin", 200),
    (OTHER, "Campaign Manager", 200),
])
def test_who_may_change_a_campaign_s_points(env, actor, role, expected):
    cid = create(env)["campaignId"]
    assert set_points(env, cid, MINE, 1, actor=actor, role=role)[0] == expected


def test_two_people_never_overwrite_each_other(env):
    cid = create(env)["campaignId"]
    assert set_points(env, cid, MINE, 1)[0] == 200
    later = {**MINE, "Clicked": -99}
    status, body = set_points(env, cid, later, 1, actor=ADMIN, role="Admin")  # read version 1, now 2
    assert status == 409 and body["error"]["code"] == "POINTS_CHANGED"
    assert body["data"]["pointsRules"] == MINE and body["data"]["pointsVersion"] == 2  # what is there now
    assert set_points(env, cid, later, 2, actor=ADMIN, role="Admin")[0] == 200


@pytest.mark.parametrize("fields, expected", [
    ({"status": "PENDING_APPROVAL"}, 200),  # waiting in the approval queue: still open
    ({"status": "REJECTED", "changesRequested": True}, 200),  # sent back for changes
    ({"status": "REJECTED"}, 409),  # rejected for good
    ({"status": "APPROVED"}, 409),  # fixed from approval on
    ({"status": "SENT"}, 409),
])
def test_the_points_are_open_until_approved_or_rejected(env, fields, expected):
    cid = create(env)["campaignId"]
    with_status(env, cid, **fields)
    assert set_points(env, cid, MINE, 1)[0] == expected


@pytest.mark.parametrize("points", [
    {"Clicked": -10},  # every action is named
    {**MINE, "Shared": 5},
    {**MINE, "Clicked": 2.5},
    {**MINE, "Clicked": True},
    {**MINE, "Clicked": 5000},
    "lots",
])
def test_points_that_are_not_whole_numbers_for_each_action_are_refused(env, points):
    cid = create(env)["campaignId"]
    assert set_points(env, cid, points, 1)[0] == 400


def test_the_campaign_s_points_never_change_with_the_rest_of_it(env):
    cid = create(env)["campaignId"]
    status, body = call(env.api, "PUT /campaigns/{campaignId}", {"campaignTitle": "B", "pointsRules": {"Clicked": 1},
                                                                 "pointsVersion": 9}, {"campaignId": cid})
    assert status == 200
    assert body["data"]["pointsRules"] == vp.STARTING_POINTS and body["data"]["pointsVersion"] == 1


def test_the_engine_refuses_a_change_made_against_an_older_version(env):
    status, body = call(env.ref, "GET /gamification-rules")
    assert status == 200 and body["version"] == 1
    first = call(env.ref, "PUT /gamification-rules/{id}", {"PointsAssigned": -40, "ModifiedBy": ADMIN, "version": 1},
                 {"id": "Clicked"})
    assert first[0] == 200 and first[1]["version"] == 2
    status, body = call(env.ref, "PUT /gamification-rules/{id}",
                        {"PointsAssigned": 90, "ModifiedBy": OTHER, "version": 1}, {"id": "Reported"})
    assert status == 409 and body["error"]["code"] == "RULES_CHANGED"
    assert body["version"] == 2 and {r["EventOperation"]: r["PointsAssigned"] for r in body["data"]}["Clicked"] == -40
    rule = env.db.Table("gamification-rules").get_item(Key={"scopeId": "DEFAULT"})["Item"]
    assert rule["reported"] == 80  # the refused change wrote nothing


def test_starting_rules_read_back_as_the_platform_s_starting_points():
    item = vp.starting_rules_item("seed", "2026-12-18T00:00:00Z")
    assert vp.points_of(vp.rules_to_legacy(item)) == vp.STARTING_POINTS
    assert set(vp.STARTING_POINTS) == set(vp.POINT_EVENTS)


def test_the_seed_script_writes_the_same_starting_row():
    seed = load("seed_points", BACKEND.parent / "infra" / "cloudformation" / "seed_points.py")
    assert seed.starting_item("by", "at") == vp.starting_rules_item("by", "at")
    assert seed.STARTING_POINTS == vp.STARTING_POINTS
    assert seed.main([]) == 0  # a dry run writes nothing


def test_a_draft_save_racing_a_points_change_never_undoes_it(env, monkeypatch):
    """The wizard's autosave reads the campaign, then writes it whole. Someone
    changes the points in between: the save merges into the new row instead."""
    cid = create(env)["campaignId"]
    real_get, raced = env.api.get_campaign, []

    def get_then_race(campaign_id):
        row = real_get(campaign_id)
        if not raced:  # between this read and the save's write
            raced.append(None)
            raced[0] = set_points(env, cid, MINE, 1, actor=ADMIN, role="Admin")
        return row

    monkeypatch.setattr(env.api, "get_campaign", get_then_race)
    status, body = call(env.api, "PUT /campaigns/{campaignId}", {"campaignTitle": "B"}, {"campaignId": cid})
    assert raced[0][0] == 200 and status == 200
    row = env.db.Table("t-campaigns").get_item(Key={"campaignId": cid})["Item"]
    assert row["campaignTitle"] == "B" and row["pointsRules"] == MINE and row["pointsVersion"] == 2


def test_a_draft_save_racing_a_submit_never_reopens_it(env, monkeypatch):
    cid = create(env)["campaignId"]
    real_get, raced = env.api.get_campaign, []

    def get_then_submit(campaign_id):
        row = real_get(campaign_id)
        if not raced:
            raced.append(True)
            with_status(env, cid, status="PENDING_APPROVAL")
        return row

    monkeypatch.setattr(env.api, "get_campaign", get_then_submit)
    status, _ = call(env.api, "PUT /campaigns/{campaignId}", {"campaignTitle": "B"}, {"campaignId": cid})
    assert status == 409  # read again: it is waiting for approval now, not editable
    row = env.db.Table("t-campaigns").get_item(Key={"campaignId": cid})["Item"]
    assert row["status"] == "PENDING_APPROVAL" and row["campaignTitle"] == "A"
