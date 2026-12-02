"""report-pull: reported emails read from the SharePoint list (a fake Graph,
moto's in-memory DynamoDB, S3 and SSM; nothing leaves the process)."""
import importlib.util
import io
import json
import urllib.error
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
SP = {"SP_TENANT_ID": "tenant", "SP_CLIENT_ID": "client", "SP_CLIENT_SECRET_PARAM": "/t/sp-secret",
      "SP_SITE_ID": "contoso.sharepoint.com,1111,2222", "SP_LIST_ID": "list-guid", "SP_FIELD_MESSAGE_ID": "MsgId"}
CTX = SimpleNamespace(aws_request_id="t")


def load(monkeypatch, **env):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    for name in (*SP, "SP_FIELD_REPORTED_AT", "SP_FIELD_MODIFIED", "AUDIT_BUCKET"):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    spec = importlib.util.spec_from_file_location("report_pull", BACKEND / "report-pull" / "lambda_function.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class FakeGraph:
    """Pages of list items; records each request's URL."""

    def __init__(self, pages):
        self.pages, self.urls, self.fail_after = list(pages), [], None

    def __call__(self, url, data=None, headers=None, attempts=4):
        if "login.microsoftonline.com" in url:
            assert data["client_secret"] == "s3cret" and data["grant_type"] == "client_credentials"
            return {"access_token": "tok"}
        assert headers["Authorization"] == "Bearer tok"
        self.urls.append(url)
        if self.fail_after is not None and len(self.urls) > self.fail_after:
            raise urllib.error.HTTPError(url, 403, "Forbidden", {}, io.BytesIO(b""))
        page = self.pages.pop(0)
        return {"value": page, **({"@odata.nextLink": f"https://graph.microsoft.com/next/{len(self.urls)}"} if self.pages else {})}


@pytest.fixture
def pull(monkeypatch):
    with mock_aws():
        mod = load(monkeypatch, **SP, AUDIT_BUCKET="assets")
        db = boto3.resource("dynamodb", region_name=REGION)
        recipients = db.create_table(
            TableName="t-recipients", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}, {"AttributeName": "recipientId", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("campaignId", "recipientId", "sesMessageId")],
            GlobalSecondaryIndexes=[{"IndexName": "sesMessageId-index", "KeySchema": [{"AttributeName": "sesMessageId", "KeyType": "HASH"}],
                                     "Projection": {"ProjectionType": "INCLUDE", "NonKeyAttributes": ["kind"]}}])
        events = db.create_table(
            TableName="t-events", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}, {"AttributeName": "eventId", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("campaignId", "eventId")])
        settings = db.create_table(
            TableName="t-settings", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "settingId", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "settingId", "AttributeType": "S"}])
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        ssm = boto3.client("ssm", region_name=REGION)
        ssm.put_parameter(Name="/t/sp-secret", Value="s3cret", Type="SecureString")
        for name, value in (("recipients_table", recipients), ("events_table", events), ("settings_table", settings),
                            ("s3", s3), ("ssm", ssm)):
            monkeypatch.setattr(mod, name, value)
        recipients.put_item(Item={"campaignId": "CMP-1", "recipientId": "r1", "sesMessageId": "0109-aaa", "sendStatus": "SENT"})
        recipients.put_item(Item={"campaignId": "CMP-1", "recipientId": "r2", "sesMessageId": "0109-bbb", "sendStatus": "SENT"})
        recipients.put_item(Item={"campaignId": "ANN-1", "recipientId": "a1", "sesMessageId": "0109-ann", "kind": "ANNOUNCEMENT"})
        yield SimpleNamespace(mod=mod, recipients=recipients, events=events, settings=settings, s3=s3)


def item(item_id, message_id, created="2026-12-02T10:00:00Z", modified=None):
    fields = {"Created": created, "Modified": modified or created}
    if message_id is not None:
        fields["MsgId"] = message_id
    return {"id": str(item_id), "fields": fields}


def run(t, monkeypatch, pages):
    graph = FakeGraph(pages)
    monkeypatch.setattr(t.mod, "http_json", graph)
    return t.mod.run(CTX, now=NOW), graph


def events_of(t, campaign):
    return t.events.query(KeyConditionExpression=Key("campaignId").eq(campaign))["Items"]


def test_not_configured_reads_nothing(monkeypatch):
    with mock_aws():
        mod = load(monkeypatch)
        monkeypatch.setattr(mod, "run", lambda *a, **k: pytest.fail("must not run"))
        out = mod.lambda_handler({}, CTX)
    assert out["configured"] is False
    assert set(out["missing"]) == set(SP)


def test_ses_id_takes_the_local_part_of_an_ses_message_id(pull):
    ses_id = pull.mod.ses_id
    assert ses_id("<0109019abc-def-000000@ap-south-1.amazonses.com>") == "0109019abc-def-000000"
    assert ses_id(" 0109-x@email.amazonses.com ") == "0109-x"
    assert ses_id("<CAF123@mail.gmail.com>") is None  # not ours: a real phish
    assert ses_id("no-at-sign") is None
    assert ses_id(None) is None


def test_a_report_is_recorded_once_on_the_row_and_as_an_event(pull, monkeypatch):
    pages = [[item(1, "<0109-aaa@ap-south-1.amazonses.com>", "2026-12-02T09:00:00Z"),
              item(2, "<CAF999@mail.gmail.com>"),
              item(3, "<0109-ann@ap-south-1.amazonses.com>"),
              item(4, None)]]
    counts, graph = run(pull, monkeypatch, pages)
    assert counts == {"read": 4, "matched": 1, "new": 1, "unmatched": 2, "noMessageId": 1}

    row = pull.recipients.get_item(Key={"campaignId": "CMP-1", "recipientId": "r1"})["Item"]
    assert row["reportedAt"] == "2026-12-02T09:00:00Z" and row["reportSource"] == "SHAREPOINT"
    assert "reportedAt" not in pull.recipients.get_item(Key={"campaignId": "ANN-1", "recipientId": "a1"})["Item"]
    [event] = events_of(pull, "CMP-1")
    assert event == {"campaignId": "CMP-1", "eventId": "EVT-SP-1", "recipientId": "r1", "eventType": "REPORT",
                     "eventTimestamp": "2026-12-02T09:00:00Z", "eventSource": "SHAREPOINT_LIST", "sharepointItemId": "1"}
    assert events_of(pull, "ANN-1") == []

    # the request: changes since 30 days ago less the hour's overlap, only the three columns
    url = graph.urls[0]
    assert url.startswith("https://graph.microsoft.com/v1.0/sites/contoso.sharepoint.com,1111,2222/lists/list-guid/items?")
    assert "2026-11-02T11%3A00%3A00Z" in url and "MsgId%2CCreated%2CModified" in url

    [obj] = pull.s3.list_objects_v2(Bucket="assets", Prefix="report-pull/")["Contents"]
    assert obj["Key"] == "report-pull/2026/12/02/120000.jsonl"
    lines = [json.loads(x) for x in pull.s3.get_object(Bucket="assets", Key=obj["Key"])["Body"].read().decode().splitlines()]
    assert [x["itemId"] for x in lines] == ["1", "2", "3"]
    assert lines[0]["recipientId"] == "r1" and "recipientId" not in lines[1]

    state = pull.settings.get_item(Key={"settingId": "report-pull#state"})["Item"]
    assert state["since"] == "2026-12-02T10:00:00Z" and state["lastRunAt"] == "2026-12-02T12:00:00Z"


def test_reading_the_same_items_again_changes_nothing(pull, monkeypatch):
    page = [item(1, "<0109-aaa@ap-south-1.amazonses.com>", "2026-12-02T09:00:00Z")]
    run(pull, monkeypatch, [list(page)])
    before = pull.recipients.get_item(Key={"campaignId": "CMP-1", "recipientId": "r1"})["Item"]
    counts, _ = run(pull, monkeypatch, [list(page)])
    assert counts["matched"] == 1 and counts["new"] == 0
    assert pull.recipients.get_item(Key={"campaignId": "CMP-1", "recipientId": "r1"})["Item"] == before
    assert len(events_of(pull, "CMP-1")) == 1


def test_the_earliest_report_is_the_rows_time(pull, monkeypatch):
    run(pull, monkeypatch, [[item(5, "<0109-bbb@x.amazonses.com>", "2026-12-02T11:00:00Z")]])
    run(pull, monkeypatch, [[item(6, "<0109-bbb@x.amazonses.com>", "2026-12-02T08:00:00Z"),
                             item(7, "<0109-bbb@x.amazonses.com>", "2026-12-02T11:30:00Z")]])
    row = pull.recipients.get_item(Key={"campaignId": "CMP-1", "recipientId": "r2"})["Item"]
    assert row["reportedAt"] == "2026-12-02T08:00:00Z"
    assert sorted(e["eventId"] for e in events_of(pull, "CMP-1")) == ["EVT-SP-5", "EVT-SP-6", "EVT-SP-7"]


def test_pages_are_followed_and_the_watermark_moves_to_the_newest_change(pull, monkeypatch):
    pull.settings.put_item(Item={"settingId": "report-pull#state", "since": "2026-12-02T06:00:00Z"})
    pages = [[item(1, "<0109-aaa@a.amazonses.com>", "2026-12-02T07:00:00Z")],
             [item(2, "<0109-bbb@a.amazonses.com>", "2026-12-02T08:00:00Z", modified="2026-12-02T11:15:00Z")]]
    counts, graph = run(pull, monkeypatch, pages)
    assert counts["read"] == 2 and counts["new"] == 2
    assert "2026-12-02T05%3A00%3A00Z" in graph.urls[0] and graph.urls[1] == "https://graph.microsoft.com/next/1"
    state = pull.settings.get_item(Key={"settingId": "report-pull#state"})["Item"]
    assert state["since"] == "2026-12-02T11:15:00Z"


def test_a_run_that_fails_part_way_leaves_the_watermark(pull, monkeypatch):
    pull.settings.put_item(Item={"settingId": "report-pull#state", "since": "2026-12-02T06:00:00Z"})
    graph = FakeGraph([[item(1, "<0109-aaa@a.amazonses.com>", "2026-12-02T07:00:00Z")], [item(2, "x")]])
    graph.fail_after = 1
    monkeypatch.setattr(pull.mod, "http_json", graph)
    with pytest.raises(urllib.error.HTTPError):
        pull.mod.run(CTX, now=NOW)
    state = pull.settings.get_item(Key={"settingId": "report-pull#state"})["Item"]
    assert state["since"] == "2026-12-02T06:00:00Z"  # the next run reads it all again (item 1 counts once)


def test_graph_throttling_is_retried(pull, monkeypatch):
    calls = []

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout):
        calls.append(req.full_url)
        if len(calls) == 1:
            raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {"Retry-After": "0"}, io.BytesIO(b""))
        return Resp(b'{"value": []}')

    monkeypatch.setattr(pull.mod.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(pull.mod.time, "sleep", lambda s: None)
    assert pull.mod.http_json("https://graph.microsoft.com/v1.0/x") == {"value": []}
    assert len(calls) == 2


def test_the_handler_runs_once_configured(pull, monkeypatch):
    graph = FakeGraph([[]])
    monkeypatch.setattr(pull.mod, "http_json", graph)
    out = pull.mod.lambda_handler({}, CTX)
    assert out["configured"] is True and out["read"] == 0
