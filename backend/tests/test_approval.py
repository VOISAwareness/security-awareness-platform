"""Unit tests for the approval workflow Lambda (in-memory table, no AWS calls)."""
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

MODULE_PATH = Path(__file__).resolve().parents[1] / "approval" / "lambda_function.py"
CONTEXT = SimpleNamespace(aws_request_id="test-request")


class ConditionalCheckFailed(Exception):
    pass


class FakeTable:
    """Just enough of a boto3 Table for the handler: get_item and update_item."""

    def __init__(self, item):
        self.item = item
        self.updates = []
        self.meta = SimpleNamespace(
            client=SimpleNamespace(
                exceptions=SimpleNamespace(
                    ConditionalCheckFailedException=ConditionalCheckFailed
                )
            )
        )

    def get_item(self, Key):
        if self.item and self.item["campaignId"] == Key["campaignId"]:
            return {"Item": dict(self.item)}
        return {}

    def update_item(self, **kwargs):
        self.updates.append(kwargs)
        values = kwargs["ExpressionAttributeValues"]
        # DynamoDB rejects values the expression never references.
        for placeholder in values:
            assert placeholder in kwargs["UpdateExpression"] or placeholder in kwargs[
                "ConditionExpression"
            ], f"unused value {placeholder}"
        return {"Attributes": {**self.item, "status": values[":newStatus"]}}


@pytest.fixture(scope="module")
def mod():
    os.environ.setdefault("CAMPAIGNS_TABLE", "t-campaigns")
    os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
    spec = importlib.util.spec_from_file_location("approval", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.user_lists_table = FakeLists(LISTS)
    return module


# Recipient lists the checks read (user-lists table).
LISTS = {
    "UL-1": {"userListId": "UL-1", "name": "Finance", "status": "READY", "totalUsers": 12},
    "UL-UP": {"userListId": "UL-UP", "name": "Half uploaded", "status": "UPLOADING", "totalUsers": 0},
    "UL-0": {"userListId": "UL-0", "name": "Empty", "status": "READY", "totalUsers": 0},
    "UL-OLD": {"userListId": "UL-OLD", "name": "Older list", "totalUsers": 40},
}


class FakeLists:
    def __init__(self, rows, error=None):
        self.rows, self.error = rows, error

    def get_item(self, Key):
        if self.error:
            raise self.error
        row = self.rows.get(Key["userListId"])
        return {"Item": dict(row)} if row else {}


def call(mod, monkeypatch, item, action, body):
    table = FakeTable(item)
    monkeypatch.setattr(mod, "campaigns_table", table)
    event = {
        "routeKey": f"POST /campaigns/{{campaignId}}/{action}",
        "pathParameters": {"campaignId": "CMP-1"},
        "body": json.dumps(body),
    }
    response = mod.lambda_handler(event, CONTEXT)
    return response["statusCode"], json.loads(response["body"]), table


def pending(**extra):
    # a request ready to approve (READY is defined below; read at call time)
    return {"campaignId": "CMP-1", "status": "PENDING_APPROVAL", **READY, "selectedListId": "UL-1", **extra}


def test_identify_action_covers_every_route(mod):
    for action in ("submit", "approve", "reject", "withdraw"):
        event = {"routeKey": f"POST /campaigns/{{campaignId}}/{action}"}
        assert mod.identify_action(event) == action.upper()


def test_plain_reject_needs_a_reason(mod, monkeypatch):
    status, body, table = call(mod, monkeypatch, pending(), "reject", {"actor": "m@x.com"})
    assert status == 400
    assert "reason" in body["message"]
    assert table.updates == []


def test_plain_reject_with_a_reason(mod, monkeypatch):
    status, _, table = call(
        mod, monkeypatch, pending(), "reject", {"actor": "m@x.com", "comments": "Not this quarter"}
    )
    assert status == 200
    values = table.updates[0]["ExpressionAttributeValues"]
    assert values[":newStatus"] == "REJECTED"
    assert values[":notify"] is False
    assert values[":comments"] == "Not this quarter"


def test_reject_with_notification_requires_message(mod, monkeypatch):
    status, body, table = call(
        mod, monkeypatch, pending(), "reject", {"actor": "m@x.com", "notify": True}
    )
    assert status == 400
    assert "notification" in body["message"]
    assert table.updates == []


def test_reject_with_notification_flags_changes_requested(mod, monkeypatch):
    status, _, table = call(
        mod,
        monkeypatch,
        pending(),
        "reject",
        {"actor": "m@x.com", "notify": True, "comments": "Fix the subject line"},
    )
    assert status == 200
    values = table.updates[0]["ExpressionAttributeValues"]
    assert values[":notify"] is True
    assert values[":comments"] == "Fix the subject line"


def test_notify_must_be_a_real_boolean(mod, monkeypatch):
    """A stray truthy string must not silently turn a plain reject into a notify."""
    status, _, table = call(
        mod, monkeypatch, pending(), "reject", {"actor": "m@x.com", "notify": "yes", "comments": "No"}
    )
    assert status == 200
    assert table.updates[0]["ExpressionAttributeValues"][":notify"] is False


def test_creator_can_withdraw_to_draft(mod, monkeypatch):
    status, body, table = call(
        mod,
        monkeypatch,
        pending(createdBy="Sarah.Jenkins@x.com"),
        "withdraw",
        {"actor": "sarah.jenkins@x.com"},
    )
    assert status == 200
    assert body["currentStatus"] == "DRAFT"
    assert "withdrawnBy" in table.updates[0]["UpdateExpression"]


def test_only_the_creator_can_withdraw(mod, monkeypatch):
    status, _, table = call(
        mod,
        monkeypatch,
        pending(createdBy="sarah.jenkins@x.com"),
        "withdraw",
        {"actor": "manager@x.com"},
    )
    assert status == 403
    assert table.updates == []


def test_withdraw_requires_a_pending_campaign(mod, monkeypatch):
    status, _, _ = call(
        mod,
        monkeypatch,
        {"campaignId": "CMP-1", "status": "APPROVED"},
        "withdraw",
        {"actor": "sarah.jenkins@x.com"},
    )
    assert status == 409


def test_approve_still_works(mod, monkeypatch):
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    status, body, _ = call(mod, monkeypatch, pending(), "approve", {"actor": "m@x.com"})
    assert status == 200
    assert body["currentStatus"] == "APPROVED"


# --- submit checks: a test campaign has its own email IDs, not a list --------

READY = {
    "campaignTitle": "T",
    "campaignDescription": "D",
    "startTime": "2026-11-02T10:00",
    "senderEmailId": "it@example.com",
    "emailSubject": "S",
    "trainingId": "TP-1",
    "autoEndPostSending": True,
    "landingPageId": "LP-1",
    "emailBody": "<p>Please check {{phishLink}}</p>",
}


def test_regular_campaign_still_needs_a_recipient_list(mod):
    assert mod.validate_for_submit(dict(READY)) == ["Recipient List is required"]
    assert mod.validate_for_submit({**READY, "selectedListId": "UL-1"}) == []


def test_test_campaign_needs_its_email_ids_not_a_list(mod):
    test = {**READY, "isTestCampaign": True, "testRecipientEmails": []}
    assert mod.validate_for_submit(test) == ["Test email IDs are required for a test campaign"]
    assert mod.validate_for_submit({**test, "selectedListId": "UL-1"}) == [
        "Test email IDs are required for a test campaign"
    ]
    assert mod.validate_for_submit({**test, "testRecipientEmails": ["", "x"]}) == [
        "Test email IDs are required for a test campaign"
    ]
    assert mod.validate_for_submit({**test, "testRecipientEmails": ["me@example.com"]}) == []
    assert mod.validate_for_submit({**test, "isTestCampaign": "true", "testRecipientEmails": ["me@example.com"]}) == []


def test_test_campaign_is_capped(mod):
    emails = [f"u{i}@example.com" for i in range(mod.MAX_TEST_RECIPIENTS + 1)]
    problems = mod.validate_for_submit({**READY, "isTestCampaign": True, "testRecipientEmails": emails})
    assert problems == [f"A test campaign can have at most {mod.MAX_TEST_RECIPIENTS} test email IDs"]
    # Repeats count once.
    same = ["me@example.com"] * (mod.MAX_TEST_RECIPIENTS + 5)
    assert mod.validate_for_submit({**READY, "isTestCampaign": True, "testRecipientEmails": same}) == []


def test_test_campaign_saved_before_test_emails_keeps_list_rules(mod):
    old = {**READY, "isTestCampaign": True}
    assert mod.validate_for_submit(old) == ["Recipient List is required"]
    assert mod.validate_for_submit({**old, "selectedListId": "UL-1"}) == []


# --- a plain reject is final; only "changes requested" goes back for review --

def test_a_rejected_campaign_is_closed(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-1", "campaignId": "CMP-1", "status": "REJECTED"}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    status, body, table = call(mod, monkeypatch, item, "submit", {"actor": "c@x.com"})
    assert status == 409
    assert body["code"] == "REJECTED_FINAL"
    assert table.updates == []


def test_changes_requested_can_be_resubmitted(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-1", "campaignId": "CMP-1", "status": "REJECTED", "changesRequested": True}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    status, body, _ = call(mod, monkeypatch, item, "submit", {"actor": "c@x.com"})
    assert status == 200
    assert body["currentStatus"] == "PENDING_APPROVAL"


# --- one campaign, one set of points ------------------------------------------
# A campaign gets its own copy when it is created (campaigns-api); approval only
# gives one to a campaign made before that, and checks the approver saw the
# points as they are.

def test_submit_keeps_the_campaign_s_own_points(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-1", "campaignId": "CMP-1", "status": "DRAFT",
            "pointsRules": {"Clicked": -10}, "pointsVersion": 3}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    monkeypatch.setattr(mod, "current_points", lambda: {"Clicked": -999})  # the engine, edited since
    status, _, table = call(mod, monkeypatch, item, "submit", {"actor": "c@x.com"})
    assert status == 200
    assert "pointsRules" not in table.updates[0]["UpdateExpression"]


def test_a_campaign_without_its_own_points_gets_them_at_submit(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-1", "campaignId": "CMP-1", "status": "DRAFT"}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    monkeypatch.setattr(mod, "current_points", lambda: {"Clicked": -30, "Reported": 80})
    status, _, table = call(mod, monkeypatch, item, "submit", {"actor": "c@x.com"})
    assert status == 200
    update = table.updates[0]
    assert "pointsRules = :points, pointsVersion = :pointsOne" in update["UpdateExpression"]
    assert update["ExpressionAttributeValues"][":points"] == {"Clicked": -30, "Reported": 80}


def test_approving_points_that_changed_since_is_refused(mod, monkeypatch):
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    item = pending(pointsRules={"Clicked": -50}, pointsVersion=4)
    status, body, table = call(mod, monkeypatch, item, "approve", {"actor": "m@x.com", "pointsVersion": 3})
    assert status == 409 and body["code"] == "POINTS_CHANGED"
    assert table.updates == []


def test_approving_the_points_seen_holds_them_to_that_version(mod, monkeypatch):
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    item = pending(pointsRules={"Clicked": -50}, pointsVersion=4)
    status, _, table = call(mod, monkeypatch, item, "approve", {"actor": "m@x.com", "pointsVersion": 4})
    assert status == 200
    update = table.updates[0]
    assert update["ConditionExpression"].endswith(" AND pointsVersion = :seenPoints")
    assert update["ExpressionAttributeValues"][":seenPoints"] == 4
    assert "pointsRules" not in update["UpdateExpression"]  # its own points stand


def test_points_it_may_not_read_never_block_a_submit(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-1", "campaignId": "CMP-1", "status": "DRAFT"}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))

    def denied():
        raise mod.ClientError({"Error": {"Code": "AccessDeniedException"}}, "GetItem")

    monkeypatch.setattr(mod, "current_points", denied)
    status, body, table = call(mod, monkeypatch, item, "submit", {"actor": "c@x.com"})
    assert status == 200 and body["currentStatus"] == "PENDING_APPROVAL"
    assert "pointsRules" not in table.updates[0]["UpdateExpression"]  # scored with the live rules, as before


def test_current_points_reads_the_v3_default_row(mod, monkeypatch):
    class Rules:
        def get_item(self, Key):
            assert Key == {"scopeId": "DEFAULT"}
            return {"Item": {"scopeId": "DEFAULT", "clicked": -30, "reported": 80, "junk": "x",
                             "legacyRules": {"clicked": {"EventOperation": "Clicked"},
                                             "reported": {"EventOperation": "Reported"},
                                             "junk": {"EventOperation": "Junk"}}}}

    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    monkeypatch.setenv("V3_TABLE_NAMES", "bare")
    names = []
    monkeypatch.setattr(mod.dynamodb, "Table", lambda name: names.append(name) or Rules())
    assert mod.current_points() == {"Clicked": -30, "Reported": 80}
    assert names == ["gamification-rules"]


# --- nothing is approved or submitted to start in the past -------------------

def test_start_instant_prefers_the_utc_instant(mod):
    assert mod.start_instant({"startAt": "2026-11-05T09:00:00.000Z", "startTime": "2026-11-05T14:30"}) == mod.datetime(
        2026, 11, 5, 9, 0, tzinfo=mod.UTC
    )
    # no instant: the local time is read at the default offset (IST, +5:30)
    assert mod.start_instant({"startTime": "2026-11-05T14:30"}) == mod.datetime(2026, 11, 5, 9, 0, tzinfo=mod.UTC)
    assert mod.start_instant({"startTime": "soon"}) is None
    assert mod.start_instant({}) is None


def test_an_expired_request_cannot_be_approved(mod, monkeypatch):
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 11, 5, 9, 1, tzinfo=mod.UTC))
    status, body, table = call(
        mod, monkeypatch, pending(startAt="2026-11-05T09:00:00Z"), "approve", {"actor": "m@x.com"}
    )
    assert status == 409
    assert body["code"] == "START_PASSED"
    assert table.updates == []


def test_a_request_starting_later_is_approved(mod, monkeypatch):
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 11, 5, 8, 59, tzinfo=mod.UTC))
    status, body, _ = call(mod, monkeypatch, pending(startAt="2026-11-05T09:00:00Z"), "approve", {"actor": "m@x.com"})
    assert status == 200
    assert body["currentStatus"] == "APPROVED"


def test_cannot_submit_to_start_in_the_past(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-1", "campaignId": "CMP-1", "status": "DRAFT"}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 11, 4, tzinfo=mod.UTC))
    status, body, _ = call(mod, monkeypatch, item, "submit", {"actor": "c@x.com"})
    assert status == 409
    assert body["code"] == "START_PASSED"


# --- what the sender needs is checked before a campaign can be submitted or approved

def test_the_email_needs_a_body_with_the_phishing_link(mod):
    ready = {**READY, "selectedListId": "UL-1"}
    assert mod.validate_for_submit(ready) == []
    assert mod.validate_for_submit({**ready, "emailBody": " "}) == ["Email body is required"]
    no_link = mod.validate_for_submit({**ready, "emailBody": "<p>Hello</p>"})
    assert len(no_link) == 1 and "{{phishLink}}" in no_link[0]
    assert mod.validate_for_submit({**ready, "emailBody": "<a href='{{TRACKING_URL}}'>x</a>"}) == []
    # a legacy S3 template stands in for the body
    assert mod.validate_for_submit({**ready, "emailBody": "", "templateBucket": "b", "templateKey": "k"}) == []


def test_approve_checks_again_and_says_what_is_missing(mod, monkeypatch):
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    item = pending(selectedListId="", emailBody="<p>no link</p>")
    status, body, table = call(mod, monkeypatch, item, "approve", {"actor": "m@x.com"})
    assert status == 400 and body["message"] == "Campaign is not ready to approve"
    assert "Recipient List is required" in body["problems"]
    assert any("{{phishLink}}" in p for p in body["problems"])
    assert table.updates == []


def test_the_recipient_list_must_have_people_to_send_to(mod):
    ready = {**READY}
    assert mod.validate_for_submit({**ready, "selectedListId": "UL-1"}) == []
    assert mod.validate_for_submit({**ready, "selectedListId": "UL-OLD"}) == []  # no status: its count decides
    (gone,) = mod.validate_for_submit({**ready, "selectedListId": "UL-NOPE"})
    assert "no longer exists" in gone
    (half,) = mod.validate_for_submit({**ready, "selectedListId": "UL-UP"})
    assert "not ready (uploading)" in half and "Half uploaded" in half
    (empty,) = mod.validate_for_submit({**ready, "selectedListId": "UL-0"})
    assert "has no people" in empty


def test_a_list_that_cannot_be_read_does_not_block(mod, monkeypatch):
    from botocore.exceptions import ClientError

    denied = ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "GetItem")
    monkeypatch.setattr(mod, "user_lists_table", FakeLists(LISTS, error=denied))
    assert mod.validate_for_submit({**READY, "selectedListId": "UL-0"}) == []


def test_submit_with_an_unfinished_list_never_reaches_approval(mod, monkeypatch):
    item = {**READY, "selectedListId": "UL-UP", "campaignId": "CMP-1", "status": "DRAFT"}
    monkeypatch.setattr(mod, "utc_now", lambda: mod.datetime(2026, 1, 1, tzinfo=mod.UTC))
    status, body, table = call(mod, monkeypatch, item, "submit", {"actor": "elena.weber@x.com"})
    assert status == 400 and body["message"] == "Campaign is not ready to submit"
    assert any("not ready (uploading)" in p for p in body["problems"])
    assert table.updates == []  # still a draft
