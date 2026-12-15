"""An account that never had today's tables (LEGACY_TABLES=off, set by
infra/cloudformation): the four places that still looked in them when V3 had
no answer must answer without touching them.

Each test deletes today's table first, so a read of it fails (as in the new
account, where the name leads nowhere), then checks the answer and that the
default (the variable unset, the sandbox) is as it was. moto's in-memory
DynamoDB; nothing leaves the process.
"""
import pytest

from shared import v3_outcomes as vo
from tests.test_v3_campaigns_switch import (
    ANA,
    CTX,
    engine_of,
    ledger,
    record,
    ref_of,
)
from tests.test_v3_campaigns_switch import (
    env as campaigns_env,  # noqa: F401  (the fixture, found by its name)
)


@pytest.fixture
def env(campaigns_env):  # noqa: F811  (a fixture takes the imported one by name)
    """Today's tables and V3's, filled and copied, as the campaigns switch tests have them."""
    return campaigns_env


def drop_todays_recipients(env):
    env.db.Table("t-recipients").delete()


def test_the_switch_reads_off_in_any_case(monkeypatch):
    monkeypatch.delenv("LEGACY_TABLES", raising=False)
    assert vo.legacy_tables() is True
    for value, expected in (("off", False), (" OFF ", False), ("on", True), ("", True)):
        monkeypatch.setenv("LEGACY_TABLES", value)
        assert vo.legacy_tables() is expected


def test_an_unknown_tracking_token_is_just_not_found(env):
    """find() looked in today's table after V3 said no: in the new account that
    is a missing table, so a bad link would have been an error, not a 404."""
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    env.monkeypatch.setenv("LEGACY_TABLES", "off")
    drop_todays_recipients(env)
    legacy = env.db.Table("t-recipients")
    assert vo.find(legacy, "trackingToken-index", "trackingToken", "no-such-token", env.db) == ([], False)
    rows, in_v3 = vo.find(legacy, "trackingToken-index", "trackingToken", "tok-ana", env.db)
    assert in_v3 and [r["recipientEmail"] for r in rows] == [ANA]  # V3's own rows still answer


def test_without_the_switch_an_unknown_token_still_looks_in_todays_table(env):
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    env.monkeypatch.delenv("LEGACY_TABLES", raising=False)
    legacy = env.db.Table("t-recipients")
    rows, in_v3 = vo.find(legacy, "trackingToken-index", "trackingToken", "tok-ann", env.db)
    assert not in_v3 and [r["campaignId"] for r in rows] == ["ANR-1"]  # an announcement still in today's table


def test_points_engine_skips_an_event_without_an_email(env):
    """No such event exists in a new account; if one came, it is skipped, not a
    read of a table that is not there (which would retry the batch)."""
    engine = engine_of(env)
    env.monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    env.monkeypatch.setenv("LEGACY_TABLES", "off")
    drop_todays_recipients(env)
    # a read of the missing table would come back as a failed item, retried by the stream for ever
    assert engine.lambda_handler({"Records": [record("CLICK")]}, CTX) == {"batchItemFailures": []}
    assert ledger(env) == []
    engine.lambda_handler({"Records": [record("CLICK", email=ANA)]}, CTX)  # with its email, scored as ever
    assert [(r["owner"], r["entryId"]) for r in ledger(env) if r["entryId"] != "TOTAL"] == [(ANA, "E#CMP-1#Clicked")]


def test_the_campaigns_catalogue_is_empty_not_an_error(env):
    ref = ref_of(env)
    env.monkeypatch.setenv("LEGACY_TABLES", "off")
    answer = ref.lambda_handler({"routeKey": "GET /campaigns-catalog", "requestContext": {"requestId": "t"}}, CTX)
    assert answer["statusCode"] == 200 and '"count": 0' in answer["body"]
