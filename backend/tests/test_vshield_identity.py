"""Who is calling and what they may do (vshield_data, G3c).

Pure functions: no AWS. The audit log, which needs DynamoDB, is tested in
test_vshield_data.py.
"""
import base64
import json

import pytest

from shared import vshield_data as vd


def token_event(claims, request_id="req-1", **extra):
    return {"requestContext": {"requestId": request_id, "authorizer": {"jwt": {"claims": claims}}}, **extra}


# --- from the sign-in token -----------------------------------------------------

def test_the_caller_comes_from_the_token():
    c = vd.caller(token_event({"preferred_username": "Alice@Example.test", "roles": "[CampaignCreator Approver]"}))
    assert c.email == "alice@example.test"
    assert c.roles == {vd.CAMPAIGN_CREATOR, vd.APPROVER}
    assert c.request_id == "req-1" and c.source == "token"


def test_email_claim_order():
    c = vd.caller(token_event({"email": "e@x.test", "preferred_username": "p@x.test", "upn": "u@x.test"}))
    assert c.email == "e@x.test"
    assert vd.caller(token_event({"upn": "u@x.test"})).email == "u@x.test"


def test_a_token_without_an_email_is_refused():
    with pytest.raises(vd.Unauthenticated):
        vd.caller(token_event({"roles": "[Admin]"}))


def test_the_token_wins_over_anything_the_request_says():
    event = token_event({"email": "alice@x.test", "roles": "[User]"},
                        queryStringParameters={"actor": "admin@x.test", "role": "Admin"})
    c = vd.caller(event, allow_request_identity=True)
    assert c.email == "alice@x.test" and c.roles == {vd.USER}


@pytest.mark.parametrize("value", [
    "[Admin CampaignManager]",
    '["Admin", "Campaign Manager"]',
    ["admin", "campaign-manager"],
    "Admin, campaign_manager",
])
def test_role_formats(value):
    assert vd.parse_roles(value) == {vd.ADMIN, vd.CAMPAIGN_MANAGER}


def test_unknown_roles_are_dropped():
    assert vd.parse_roles("[Admin SuperUser]") == {vd.ADMIN}
    assert vd.parse_roles(None) == frozenset()
    assert vd.parse_roles("Employee") == {vd.USER}


# --- without a token: the sandbox only ------------------------------------------

def test_no_token_is_refused_unless_the_sandbox_allows_it(monkeypatch):
    monkeypatch.delenv("ALLOW_REQUEST_IDENTITY", raising=False)
    event = {"queryStringParameters": {"actor": "alice@x.test", "role": "Admin"}}
    with pytest.raises(vd.Unauthenticated):
        vd.caller(event)
    monkeypatch.setenv("ALLOW_REQUEST_IDENTITY", "true")
    c = vd.caller(event)
    assert c.email == "alice@x.test" and c.roles == {vd.ADMIN} and c.source == "request"


def test_the_sandbox_reads_viewer_and_the_body_too():
    c = vd.caller({"queryStringParameters": {"viewer": " Bob@X.test "}}, allow_request_identity=True)
    assert c.email == "bob@x.test" and c.roles == frozenset()
    body = base64.b64encode(json.dumps({"actor": "carol@x.test", "role": "Campaign Creator"}).encode()).decode()
    c = vd.caller({"body": body, "isBase64Encoded": True}, allow_request_identity=True)
    assert c.email == "carol@x.test" and c.roles == {vd.CAMPAIGN_CREATOR}


def test_the_sandbox_still_needs_someone():
    with pytest.raises(vd.Unauthenticated):
        vd.caller({"queryStringParameters": {}}, allow_request_identity=True)


# --- the permission table -------------------------------------------------------

def person(*roles):
    return vd.Caller("p@x.test", frozenset(roles))


def test_everyone_can_read():
    for role in vd.ROLES:
        assert person(role).can("read")


def test_who_can_author():
    assert person(vd.CAMPAIGN_CREATOR).can("save") and person(vd.CAMPAIGN_MANAGER).can("publish")
    assert not person(vd.USER).can("save") and not person(vd.APPROVER).can("publish")


def test_who_can_approve():
    assert person(vd.APPROVER).can("approve") and person(vd.CAMPAIGN_MANAGER).can("reject")
    assert not person(vd.CAMPAIGN_CREATOR).can("approve") and not person(vd.USER).can("approve")


def test_admin_only_actions():
    for action in ("delete_any", "manage_users", "manage_lists", "manage_senders", "manage_gamification", "read_audit"):
        assert person(vd.ADMIN).can(action)
        assert not person(vd.CAMPAIGN_MANAGER).can(action), action


def test_no_roles_can_do_nothing_and_unknown_actions_are_refused():
    assert not vd.Caller("p@x.test").can("read")
    assert not person(vd.ADMIN).can("launch_rockets")


def test_every_permission_names_real_roles():
    for action, roles in vd.PERMISSIONS.items():
        assert roles and roles <= set(vd.ROLES), action


def test_require_raises_forbidden_and_trusts_internal_callers():
    with pytest.raises(vd.Forbidden):
        vd.require(person(vd.USER), "save")
    vd.require(person(vd.ADMIN), "save")
    vd.require("copy-script", "delete_any")  # a plain email: a trusted internal job


# --- audit rows hold IDs, never content ------------------------------------------

def test_audit_details_must_be_short_ids():
    vd.audit_row("approve", person(vd.APPROVER), "campaigns", "CMP-00001", "2026-12-10T10:00:00.000Z", decision="APPROVED")
    with pytest.raises(ValueError):
        vd.audit_row("approve", person(vd.APPROVER), "campaigns", "CMP-00001", "2026-12-10T10:00:00.000Z",
                     note="x" * 201)
    with pytest.raises(ValueError):
        vd.audit_row("approve", person(vd.APPROVER), "campaigns", "CMP-00001", "2026-12-10T10:00:00.000Z",
                     body={"html": "<p>"})


def test_an_audit_row_says_who_and_how():
    row = vd.audit_row("publish", vd.Caller("a@x.test", frozenset({vd.ADMIN}), "req-9"), "scenarios", "SC-00001",
                       "2026-12-10T10:00:00.000Z")
    assert row["day"] == "2026-12-10" and row["by"] == "a@x.test" and row["roles"] == [vd.ADMIN]
    assert row["requestId"] == "req-9" and row["source"] == "token" and row["entryId"].startswith("2026-12-10T10")
    assert vd.audit_row("publish", "copy-script", "scenarios", "SC-1", "2026-12-10T10:00:00.000Z")["source"] == "internal"


def test_a_role_name_with_a_space_is_one_role():
    assert vd.parse_roles("Campaign Creator") == {vd.CAMPAIGN_CREATOR}
    assert vd.parse_roles("Campaign Manager, Approver") == {vd.CAMPAIGN_MANAGER, vd.APPROVER}
