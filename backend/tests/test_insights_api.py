"""Tests for insights-api: Insights' payload from the fake company's rows (no AWS calls)."""
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
TODAY = dt.date(2026, 11, 10)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FakeTable:
    def __init__(self, rows, key=None):
        self.rows = rows
        self.key = key  # the summaries table's key ("k"), for get_item

    def scan(self, FilterExpression=None, **_):
        if FilterExpression is None:
            return {"Items": self.rows}
        attr, value = (v for v in FilterExpression.get_expression()["values"])
        return {"Items": [r for r in self.rows if r.get(attr.name) == value]}

    def get_item(self, Key):
        found = next((r for r in self.rows if self.key and r.get(self.key) == Key[self.key]), None)
        return {"Item": found} if found else {}

    def query(self, **kwargs):
        if "IndexName" not in kwargs:  # recipients by campaign (the 15-minute refresh)
            cid = kwargs["KeyConditionExpression"].get_expression()["values"][1]
            return {"Items": [r for r in self.rows if r.get("campaignId") == cid]}
        if kwargs["IndexName"] == "status-index":  # campaigns_live
            status = kwargs["KeyConditionExpression"].get_expression()["values"][1]
            return {"Items": [r for r in self.rows if r.get("status") == status]}
        assert kwargs["IndexName"] == "board-points-index"
        return {"Items": [r for r in self.rows if r.get("board") == "GLOBAL"]}


class FakeCloudWatch:
    def __init__(self):
        self.points, self.fail = [], False

    def put_metric_data(self, Namespace, MetricData):
        if self.fail:
            from botocore.exceptions import ClientError
            raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "PutMetricData")
        self.points.append((Namespace, MetricData))


@pytest.fixture(scope="module")
def company():
    seed = load("seed_company_for_insights", BACKEND / "seed-data" / "seed_company.py")
    return seed.build(TODAY, people_count=160)


@pytest.fixture(scope="module")
def mod(company):
    os.environ.setdefault("TABLE_PREFIX", "t")
    os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
    m = load("insights_api", BACKEND / "insights-api" / "lambda_function.py")
    m.cloudwatch = FakeCloudWatch()  # the saved-snapshot data points, kept here
    m.users_table = FakeTable(company["users"])
    m.campaigns_table = FakeTable(company["campaigns"] + [
        {"campaignId": "CAMP-TEST", "status": "SENT", "isTestCampaign": True, "campaignTitle": "Test send"}])
    m.recipients_table = FakeTable(company["recipients"] + [
        {"campaignId": "CAMP-TEST", "recipientId": "R1", "recipientEmail": company["users"][0]["UserEMailID"],
         "sendStatus": "SENT", "sentAt": "2026-11-09T09:00:00Z", "clickedAt": "2026-11-09T09:01:00Z"}])
    m.assignments_table = FakeTable(company["training-assignments"])
    m.paths_table = FakeTable([{"TrainingPathID": "TP-00001", "TrainingPathName": "Anti-Phishing Path"}])
    m.ledger_table = FakeTable(company["points-ledger"])
    m.summaries_table = FakeTable([], key="k")  # no backfill yet: builds read recipients
    m.rules_table = FakeTable([])  # no Gamification rules: the default points
    return m


@pytest.fixture(scope="module")
def data(mod):
    return mod.build(dt.datetime(2026, 11, 10, 18, 0, tzinfo=dt.UTC))


def test_role_gate(mod):
    res = mod.lambda_handler({"routeKey": "GET /insights", "queryStringParameters": {"role": "Regular User"}}, None)
    assert res["statusCode"] == 403


def test_reports_match_the_recipient_rows(data, company):
    sent = [c for c in company["campaigns"] if c["status"] == "SENT"]
    assert len(data["items"]) == len(sent)  # the test campaign is left out
    by_id = {c["campaignId"]: c for c in sent}
    for x in data["items"]:
        r, counts = x["report"], by_id[x["campaign"]["id"]]["counts"]
        for key in ("sent", "delivered", "opened", "clicked", "compromised", "reported"):
            assert r[key] == counts.get(key, 0), key
        # the department rows add up to the report
        for key in ("delivered", "clicked", "reported", "compromised"):
            assert sum(d[key] for d in r["departments"]) == r[key]
        assert r["trained"] <= r["clicked"]
        assert x["campaign"]["type"] in {"Data Entry", "Click"}  # the seed's lures, as the new types
        if r["reported"]:
            t = r["timing"]
            assert 0 <= t["firstReport"] <= t["medianReport"]


def test_nothing_identifying_or_typed_leaves(data):
    text = json.dumps(data, default=str)
    at = text.find("@")
    assert at == -1, text[max(0, at - 80):at + 40]  # no email addresses
    keys = set()

    def walk(v):
        if isinstance(v, dict):
            keys.update(v)
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
    walk(data)
    assert not keys & {"trackingToken", "tokenFingerprint", "recipientEmail", "email", "UserEMailID", "password"}


def test_org_steps(data):
    org = data["org"]
    assert len(org) == 24
    assert [s["to"] for s in org] == sorted(s["to"] for s in org)
    assert org[-1]["to"] == data["asOf"]
    for s in org:
        assert sum(s["tiers"].values()) == s["people"] == 160
        c = s["cohorts"]
        assert c["trained"] + c["untrained"] == s["people"]
        assert c["assigned"] + c["voluntary"] == c["trained"]
        assert c["assignedClicks"] + c["voluntaryClicks"] == c["trainedClicks"]
        assert [d["index"] for d in s["departments"]] == list(range(len(s["departments"])))
        assert sum(d["people"] for d in s["departments"]) == s["people"]
        t = s["training"]
        assert t["passed"] == t["completed"] <= t["started"] <= t["assigned"]
    # the newest step has seen campaigns, so not everyone is moderate
    assert org[-1]["tiers"]["low"] > 0
    assert any(s["training"]["assigned"] for s in org)


def test_people_rows(data):
    people = data["people"]
    assert len(people["rows"]) == 160 and len(people["months"]) == 6
    assert people["months"][-1]["to"] == data["asOf"]
    newest = data["org"][-1]
    for level in ("Low", "Moderate", "High", "Critical"):
        assert sum(r["level"] == level for r in people["rows"]) == newest["tiers"][level.lower()]
    row = people["rows"][0]
    assert set(row) >= {"id", "name", "initials", "department", "levels", "level", "records", "emails",
                        "clicked", "reported", "gave", "step", "programme", "overdue", "quizFails", "drivers"}
    assert row["step"] in ("Not started", "Started", "Completed", "Passed")
    trained = newest["cohorts"]
    assert sum(r["trained"] == "Assigned" for r in people["rows"]) == trained["assigned"]
    assert sum(r["trained"] == "None" for r in people["rows"]) == trained["untrained"]
    names = {x["campaign"]["name"] for x in data["items"]}
    for r in people["rows"]:
        assert r["emails"] == len(r["records"])
        for i, *flags in r["records"]:
            assert people["campaigns"][i]["name"] in names
            assert all(f in (0, 1) for f in flags)


def test_programmes(data):
    names = [p["program"] for p in data["programmes"]]
    assert "Anti-Phishing Path" in names  # named from training-paths, else by id
    for p in data["programmes"]:
        assert 0 <= p["completion"] <= 100
        assert p["pass"] is None or 0 <= p["pass"] <= 100


def board_call(mod, role="Campaign Manager", viewer=""):
    return mod.lambda_handler({"routeKey": "GET /insights/board",
                               "queryStringParameters": {"role": role, "viewer": viewer}}, None)


def test_board(mod, company):
    assert board_call(mod, role="Regular User")["statusCode"] == 403
    viewer = company["users"][5]["UserEMailID"]
    res = board_call(mod, viewer=viewer.upper())
    assert res["statusCode"] == 200
    board = json.loads(res["body"])["data"]
    assert "@" not in res["body"]  # no email addresses
    assert board["you"] == company["users"][5]["UserID"]
    sent = [c for c in company["campaigns"] if c["status"] == "SENT"]
    assert len(board["campaigns"]) == len(sent) and all(c["endsAt"] for c in board["campaigns"])
    totals = {r["owner"]: r["points"] for r in company["points-ledger"] if r["entryId"] == "TOTAL"}
    by_key = {u["UserID"]: u["UserEMailID"] for u in company["users"]}
    for p in board["people"]:
        assert p["points"] == totals.get(by_key[p["key"]], 0)
    # every delivered email is one event; clicks match the reports
    events = [e for p in board["people"] for e in p["events"]]
    for i, c in enumerate(board["campaigns"]):
        mine = [e for e in events if e[0] == i]
        counts = next(x["counts"] for x in sent if x["campaignId"] == c["id"])
        assert len(mine) == counts["delivered"]
        assert sum(e[2] for e in mine) == counts.get("clicked", 0)
        assert sum(e[3] for e in mine) == counts.get("reported", 0)


def test_without_a_bucket_every_request_builds(mod):
    """A laptop or a test: no snapshot, so each request works it out."""
    q = {"routeKey": "GET /insights", "queryStringParameters": {"role": "Admin"}}
    first = mod.lambda_handler(q, None)
    assert first["statusCode"] == 200 and json.loads(first["body"])["data"]["items"]


def test_insights_may_be_kept_by_a_shared_cache_but_not_a_forced_rebuild(mod):
    res = mod.lambda_handler({"routeKey": "GET /insights", "queryStringParameters": {"role": "Admin"}}, None)
    assert res["headers"]["Cache-Control"] == f"public, max-age=0, s-maxage={mod.CACHE_SECONDS}"
    forced = mod.lambda_handler({"routeKey": "GET /insights", "queryStringParameters": {"role": "Admin", "fresh": "1"}}, None)
    assert forced["headers"]["Cache-Control"] == "no-store"
    refused = mod.lambda_handler({"routeKey": "GET /insights", "queryStringParameters": {"role": "Regular User"}}, None)
    assert refused["statusCode"] == 403 and refused["headers"]["Cache-Control"] == "no-store"


class Clock:
    def __init__(self, now):
        self.now = now

    def time(self):
        return self.now


INSIGHTS = {"routeKey": "GET /insights", "queryStringParameters": {"role": "Admin"}}
BOARD = {"routeKey": "GET /insights/board", "queryStringParameters": {"role": "Admin", "viewer": "x@x.example"}}


@pytest.fixture
def bucket(mod, monkeypatch):
    """moto's in-memory S3 with the snapshot bucket, a clock the test moves,
    and a count of table reads (load) and S3 reads (get_object)."""
    from moto import mock_aws
    with mock_aws():
        import boto3
        client = boto3.client("s3", region_name="ap-south-1")
        client.create_bucket(Bucket="snap", CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        clock, reads, gets, real_load, real_get = Clock(1_000_000.0), [], [], mod.load, client.get_object

        def get_object(**kwargs):
            gets.append(kwargs)
            return real_get(**kwargs)
        client.get_object = get_object
        monkeypatch.setattr(mod, "s3", client)
        monkeypatch.setattr(mod, "SNAPSHOT_BUCKET", "snap")
        monkeypatch.setattr(mod, "_snapshots", {})
        monkeypatch.setattr(mod, "time", clock)
        monkeypatch.setattr(mod, "load", lambda: reads.append(clock.now) or real_load())
        yield client, clock, reads, gets


def saved(client, name):
    return client.get_object(Bucket="snap", Key=f"insights-snapshots/{name}.json")["Body"].read().decode()


def test_the_builder_saves_insights_and_the_board(mod, bucket, company):
    client, _, reads, _ = bucket
    assert mod.build_handler({"build": "full"}, None) == {"built": True, "mode": "full"}
    assert len(reads) == 1  # one pass over the tables for both
    insights = json.loads(saved(client, "insights"))["data"]
    assert insights["items"] and insights["people"]
    board = saved(client, "board")
    assert "@" not in board  # no addresses in the saved board, only hashes
    people = json.loads(board)["people"]
    assert all(len(p["h"]) == 24 and "email" not in p for p in people)


def test_requests_serve_the_snapshot_without_reading_tables(mod, bucket):
    client, clock, reads, gets = bucket
    mod.build_handler({"build": "full"}, None)
    mod._snapshots.clear()  # a different (cold) insights-api container
    reads.clear()
    res = mod.lambda_handler(INSIGHTS, None)
    assert res["statusCode"] == 200 and res["body"] == saved(client, "insights") and reads == []
    # within SNAPSHOT_CHECK_SECONDS: from memory, S3 not asked again
    n = len(gets)
    clock.now += mod.SNAPSHOT_CHECK_SECONDS - 1
    assert mod.lambda_handler(INSIGHTS, None)["body"] == res["body"] and len(gets) == n
    # after it: asks S3 with the ETag; unchanged (304) keeps the copy in memory
    clock.now += 2
    assert mod.lambda_handler(INSIGHTS, None)["body"] == res["body"] and len(gets) == n + 1
    assert gets[-1].get("IfNoneMatch") and reads == []


def test_a_new_snapshot_reaches_a_warm_container_within_a_minute(mod, bucket):
    client, clock, _, _ = bucket
    mod.lambda_handler(INSIGHTS, None)  # no snapshot yet: built and saved by the request
    client.put_object(Bucket="snap", Key="insights-snapshots/insights.json", Body=b'{"data":{"items":["new"]}}')
    assert json.loads(mod.lambda_handler(INSIGHTS, None)["body"])["data"]["items"] != ["new"]  # still in memory
    clock.now += mod.SNAPSHOT_CHECK_SECONDS + 1
    assert json.loads(mod.lambda_handler(INSIGHTS, None)["body"])["data"]["items"] == ["new"]


def test_with_no_snapshot_yet_the_first_request_builds_and_saves_it(mod, bucket):
    client, _, reads, _ = bucket
    res = mod.lambda_handler(INSIGHTS, None)
    assert res["statusCode"] == 200 and len(reads) == 1
    assert saved(client, "insights") == res["body"] and saved(client, "board")
    mod._snapshots.clear()
    assert mod.lambda_handler(BOARD, None)["statusCode"] == 200 and len(reads) == 1  # board saved too


def test_a_missing_snapshot_that_s3_reports_as_access_denied_is_built_not_a_500(mod, bucket):
    # Without s3:ListBucket, S3 answers a key that is not there with AccessDenied
    # (403), not NoSuchKey, and moto does not enforce IAM, so simulate it.
    from botocore.exceptions import ClientError
    client, _, reads, _ = bucket
    real_get = client.get_object

    def get_object(**kwargs):
        try:
            return real_get(**kwargs)
        except ClientError as e:
            if e.response["Error"]["Code"] == "NoSuchKey":
                raise ClientError({"Error": {"Code": "AccessDenied", "Message": "Access Denied"}}, "GetObject") from e
            raise
    client.get_object = get_object
    res = mod.lambda_handler(INSIGHTS, None)
    assert res["statusCode"] == 200 and len(reads) == 1
    assert saved(client, "insights") == res["body"] and saved(client, "board")
    mod._snapshots.clear()
    assert mod.lambda_handler(BOARD, None)["statusCode"] == 200 and len(reads) == 1  # now served from the snapshot


def test_only_an_admin_can_force_a_fresh_build(mod, bucket):
    _, _, reads, _ = bucket
    mod.build_handler({"build": "full"}, None)
    forced = {"routeKey": "GET /insights", "queryStringParameters": {"role": "Campaign Manager", "fresh": "1"}}
    mod.lambda_handler(forced, None)
    assert len(reads) == 1  # not an admin: the snapshot
    forced["queryStringParameters"]["role"] = "Admin"
    mod.lambda_handler(forced, None)
    mod.lambda_handler({**BOARD, "queryStringParameters": {**BOARD["queryStringParameters"], "fresh": "1"}}, None)
    assert len(reads) == 3


def test_the_board_names_the_viewer_by_hash_and_returns_no_addresses(mod, bucket, company):
    mod.build_handler({"build": "full"}, None)
    viewer = company["users"][5]["UserEMailID"]
    res = board_call(mod, viewer=f"  {viewer.upper()} ")
    body = json.loads(res["body"])["data"]
    assert body["you"] == company["users"][5]["UserID"]
    assert "@" not in res["body"] and all("h" not in p and "email" not in p for p in body["people"])
    assert board_call(mod, viewer="")["statusCode"] == 200
    assert json.loads(board_call(mod, viewer="")["body"])["data"]["you"] is None


def test_the_campaign_refresh_runs_only_while_a_campaign_is_live(mod, bucket, monkeypatch):
    _, _, reads, _ = bucket
    real = mod.campaigns_table
    monkeypatch.setattr(mod, "campaigns_table", FakeTable([
        {"campaignId": "C1", "status": "SENT", "sentAt": "2026-01-01T09:00:00Z"},
        {"campaignId": "C2", "status": "SENT", "isTestCampaign": True, "sentAt": dt.datetime.now(dt.UTC).isoformat()}]))
    assert mod.build_handler({"build": "campaigns"}, None) == {"built": False, "mode": "campaigns"} and reads == []
    monkeypatch.setattr(mod, "campaigns_table", FakeTable([{"campaignId": "C3", "status": "SENDING"}]))
    assert mod.campaigns_live()
    monkeypatch.setattr(mod, "campaigns_table", FakeTable([
        {"campaignId": "C4", "status": "SENT", "sentAt": (dt.datetime.now(dt.UTC) - dt.timedelta(days=2)).isoformat()}]))
    assert mod.campaigns_live()
    monkeypatch.setattr(mod, "campaigns_table", real)
    assert mod.build_handler({"build": "full"}, None)["built"] and len(reads) == 1


def test_a_warm_ping_reads_nothing(mod, bucket):
    _, _, reads, gets = bucket
    assert mod.lambda_handler({"warm": True}, None) == {"warm": True}
    assert reads == [] and gets == []


# --- the stale-snapshot alarm's data points --------------------------------------------

def test_each_saved_snapshot_is_reported_to_cloudwatch(mod, bucket, monkeypatch):
    monkeypatch.setattr(mod, "cloudwatch", FakeCloudWatch())
    mod.build_handler({"build": "full"}, None)
    [(namespace, [point])] = mod.cloudwatch.points  # one build, one data point
    assert namespace == "VShield" and point["MetricName"] == "InsightsSnapshotSaved" and point["Value"] == 1
    assert point["Dimensions"] == [{"Name": "Project", "Value": mod.TABLE_PREFIX}]


def test_a_failed_report_never_fails_the_build(mod, bucket, monkeypatch, caplog):
    monkeypatch.setattr(mod, "cloudwatch", FakeCloudWatch())
    mod.cloudwatch.fail = True
    assert mod.build_handler({"build": "full"}, None)["built"] is True
    assert "not reported to CloudWatch" in caplog.text


def test_nothing_is_reported_without_a_bucket(mod, monkeypatch):
    monkeypatch.setattr(mod, "cloudwatch", FakeCloudWatch())
    monkeypatch.setattr(mod, "SNAPSHOT_BUCKET", None)
    mod.build_and_save(None)
    assert mod.cloudwatch.points == []


def test_board_lists_recipients_who_are_not_users(mod):
    """A campaign sent to an address that isn't in the users table still ranks it."""
    sent_at = dt.datetime(2026, 11, 23, 9, tzinfo=dt.UTC)
    row = {"email": "jane.doe-smith@example.com", "department": "Finance", "sentAt": sent_at, "delivered": True,
           "clickedAt": None, "reportedAt": sent_at, "gaveAt": None, "campaignId": "CMP-1"}
    ctx = {"now": sent_at, "sent": [{"campaignId": "CMP-1", "status": "SENT"}],
           "items": [{"campaign": {"id": "CMP-1", "name": "Demo", "type": "Data Entry", "started": "2026-11-23", "total": 1}}],
           "people": {}, "received": {row["email"]: [row]}}
    board = mod.board_of(ctx, {row["email"]: 80})
    [p] = board["people"]
    assert p["name"] == "Jane Doe Smith" and p["dept"] == "Finance" and p["points"] == 80
    assert p["key"].startswith("R") and "@" not in p["key"] and p["key"] == mod.recipient_key(row["email"])
    assert p["events"] == [[0, int(sent_at.timestamp() * 1000), 0, 1, 0]]
    assert "@" not in json.dumps(mod.board_for(board, row["email"]))
    assert mod.board_for(board, row["email"])["you"] == p["key"]


# --- phase 1b-2: summaries and the 15-minute patch ---------------------------------

def test_a_summary_keeps_only_what_insights_reads(mod, company):
    row = {**company["recipients"][0], "trackingToken": "secret-token", "recipientName": "Someone",
           "submittedFields": ["password"]}
    item = mod.summary_of(row)
    assert item["k"] == f'{row["campaignId"]}#{row["recipientId"]}'
    assert set(item) <= set(mod.SUMMARY_FIELDS) | {"k"}
    assert "trackingToken" not in item and "recipientName" not in item and "submittedFields" not in item
    assert mod.summary_of({**row, "kind": "ANNOUNCEMENT"}) is None  # roll-out rows
    assert mod.summary_of({**row, "expiresAt": 1}) is None
    assert mod.summary_of({k: v for k, v in row.items() if k != "recipientEmail"}) is None


def test_a_build_from_summaries_is_the_same_build(mod, company, monkeypatch):
    now = dt.datetime(2026, 11, 10, 18, 0, tzinfo=dt.UTC)
    from_rows = mod.build(now)
    summaries = [s for s in map(mod.summary_of, mod.recipients_table.rows) if s]
    monkeypatch.setattr(mod, "summaries_table", FakeTable(summaries + [{"k": mod.SUMMARIES_READY_KEY}], key="k"))
    monkeypatch.setattr(mod, "recipients_table", FakeTable([]))  # proves it reads only the summaries
    assert mod.build(now) == from_rows


def stream_record(mod, name, row=None, keys=None):
    from boto3.dynamodb.types import TypeSerializer
    ser = TypeSerializer().serialize
    keys = keys or {"campaignId": row["campaignId"], "recipientId": row["recipientId"]}
    data = {"Keys": {k: ser(v) for k, v in keys.items()}}
    if row is not None:
        data["NewImage"] = {k: ser(v) for k, v in row.items() if v is not None}
    return {"eventName": name, "dynamodb": data}


def test_the_stream_is_mirrored_into_the_summaries(mod, company, monkeypatch):
    from moto import mock_aws
    with mock_aws():
        import boto3
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        table = db.create_table(TableName="summaries", KeySchema=[{"AttributeName": "k", "KeyType": "HASH"}],
                                AttributeDefinitions=[{"AttributeName": "k", "AttributeType": "S"}],
                                BillingMode="PAY_PER_REQUEST")
        monkeypatch.setattr(mod, "summaries_table", table)
        a, b, c = (dict(r) for r in company["recipients"][:3])
        clicked = {**a, "clickedAt": "2025-11-18T10:00:00Z"}
        out = mod.summarise_handler({"Records": [
            stream_record(mod, "INSERT", a), stream_record(mod, "MODIFY", clicked),  # newest wins
            stream_record(mod, "INSERT", b), stream_record(mod, "INSERT", c),
            stream_record(mod, "INSERT", {**dict(c), "recipientId": "ANN-1", "kind": "ANNOUNCEMENT"}),
        ]}, None)
        assert out == {"put": 3, "deleted": 1}  # the roll-out row is deleted (never kept), not put
        assert table.get_item(Key={"k": f'{a["campaignId"]}#{a["recipientId"]}'})["Item"]["clickedAt"] == clicked["clickedAt"]
        mod.summarise_handler({"Records": [stream_record(mod, "REMOVE", keys={"campaignId": b["campaignId"],
                                                                             "recipientId": b["recipientId"]})]}, None)
        mod.summarise_handler({"Records": [stream_record(mod, "INSERT", a)]}, None)  # a repeat is harmless
        keys = sorted(i["k"] for i in table.scan()["Items"])
        assert keys == sorted(f'{r["campaignId"]}#{r["recipientId"]}' for r in (a, c))


def live_setup(mod, company, monkeypatch):
    """A copy of the recipient rows and ledger the test may change, and the
    newest sent campaign, as the one still live."""
    import copy
    recipients = copy.deepcopy(mod.recipients_table.rows)
    ledger = copy.deepcopy(company["points-ledger"])
    monkeypatch.setattr(mod, "recipients_table", FakeTable(recipients))
    monkeypatch.setattr(mod, "ledger_table", FakeTable(ledger))
    campaign_id = json.loads(mod.lambda_handler(INSIGHTS, None)["body"])["data"]["items"][0]["campaign"]["id"]
    campaign = next(c for c in mod.campaigns_table.rows if c["campaignId"] == campaign_id)
    return recipients, ledger, campaign


def comparable(mod, client):
    insights = json.loads(saved(client, "insights"))["data"]
    board = json.loads(saved(client, "board"))
    return insights["items"], board["campaigns"], board["people"]


def test_the_15_minute_patch_matches_a_full_build(mod, bucket, company, monkeypatch):
    client, _, _, _ = bucket
    recipients, ledger, campaign = live_setup(mod, company, monkeypatch)
    mod.build_handler({"build": "full"}, None)
    rows = [r for r in recipients if r["campaignId"] == campaign["campaignId"] and r.get("sendStatus") == "SENT"]
    quiet = [r for r in rows if not r.get("clickedAt") and not r.get("reportedAt")]
    assert len(quiet) >= 2
    quiet[0]["clickedAt"] = quiet[0]["sentAt"].replace("09:", "11:", 1)  # someone clicks
    quiet[1]["reportedAt"] = quiet[1]["sentAt"].replace("09:", "10:", 1)  # someone reports
    total = next(r for r in ledger if r["entryId"] == "TOTAL")
    total["points"] = int(total["points"]) + 25  # and points move

    reads = []
    monkeypatch.setattr(mod, "recipient_rows", lambda: reads.append(1) or [])
    assert mod.refresh_campaigns(None, [campaign]) is True
    assert reads == []  # the patch never reads every recipient row
    # the default Big Picture views are worked out again for the patched board
    assert json.loads(saved(client, "picture"))["asOf"] == json.loads(saved(client, "board"))["asOf"]
    patched = comparable(mod, client)
    monkeypatch.undo()  # back to the full build's readers
    monkeypatch.setattr(mod, "recipients_table", FakeTable(recipients))
    monkeypatch.setattr(mod, "ledger_table", FakeTable(ledger))
    monkeypatch.setattr(mod, "s3", client)
    monkeypatch.setattr(mod, "SNAPSHOT_BUCKET", "snap")
    mod.build_handler({"build": "full"}, None)
    assert patched == comparable(mod, client)


def test_the_patch_gives_way_to_a_full_build_when_a_campaign_joins(mod, bucket, company, monkeypatch):
    _, _, reads, _ = bucket
    recipients, _, campaign = live_setup(mod, company, monkeypatch)
    mod.build_handler({"build": "full"}, None)
    new = {**campaign, "campaignId": "CAMP-NEW", "campaignTitle": "Brand new", "status": "SENDING"}
    recipients.append({**recipients[0], "campaignId": "CAMP-NEW", "recipientId": "R-NEW"})
    assert mod.refresh_campaigns(None, [new]) is False
    monkeypatch.setattr(mod, "live_campaigns", lambda: [new])
    n = len(reads)
    assert mod.build_handler({"build": "campaigns"}, None) == {"built": True, "mode": "campaigns"}
    assert len(reads) == n + 1  # a full build ran instead


def test_backfill_creates_missing_summaries_and_marks_them_ready(mod, company):
    from moto import mock_aws
    backfill = load("backfill_insights_summaries", BACKEND / "seed-data" / "backfill_insights_summaries.py")
    with mock_aws():
        import boto3
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        recipients = db.create_table(
            TableName="r", BillingMode="PAY_PER_REQUEST",
            KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}, {"AttributeName": "recipientId", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": "campaignId", "AttributeType": "S"},
                                  {"AttributeName": "recipientId", "AttributeType": "S"}])
        summaries = db.create_table(TableName="s", BillingMode="PAY_PER_REQUEST",
                                    KeySchema=[{"AttributeName": "k", "KeyType": "HASH"}],
                                    AttributeDefinitions=[{"AttributeName": "k", "AttributeType": "S"}])
        rows = company["recipients"][:30]
        with recipients.batch_writer() as w:
            for r in rows:
                w.put_item(Item=r)
        newer = {**mod.summary_of(rows[0]), "clickedAt": "2026-01-01T00:00:00Z"}  # the stream got there first
        summaries.put_item(Item=newer)
        assert backfill.run(recipients, summaries, write=False) == {"rows": 30, "created": 0, "kept": 0}
        assert "Item" not in summaries.get_item(Key={"k": backfill.READY_KEY})
        assert backfill.run(recipients, summaries, write=True) == {"rows": 30, "created": 29, "kept": 1}
        assert summaries.get_item(Key={"k": newer["k"]})["Item"]["clickedAt"] == "2026-01-01T00:00:00Z"
        assert summaries.get_item(Key={"k": backfill.READY_KEY})["Item"]["rows"] == 30
        assert backfill.READY_KEY == mod.SUMMARIES_READY_KEY and backfill.FIELDS == mod.SUMMARY_FIELDS


def test_backfill_names_a_missing_table_before_writing_anything():
    from moto import mock_aws
    backfill = load("backfill_insights_summaries", BACKEND / "seed-data" / "backfill_insights_summaries.py")
    with mock_aws():
        import boto3
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        there = db.create_table(TableName="r", BillingMode="PAY_PER_REQUEST",
                                KeySchema=[{"AttributeName": "campaignId", "KeyType": "HASH"}],
                                AttributeDefinitions=[{"AttributeName": "campaignId", "AttributeType": "S"}])
        assert backfill.missing(there, db.Table("not-yet")) == ["not-yet"]
        assert backfill.missing(there) == []


# --- phase 1b-3: the people list a page at a time -----------------------------------

def people_call(mod, f=None, q="", page=0, size=8, role="Admin"):
    qs = {"role": role, "q": q, "page": str(page), "size": str(size)}
    if f is not None:
        qs["f"] = f if isinstance(f, str) else json.dumps(f)
    return mod.lambda_handler({"routeKey": "GET /insights/people", "queryStringParameters": qs}, None)


def test_the_snapshot_keeps_the_people_out_of_insights(mod, bucket):
    client, _, _, _ = bucket
    mod.build_handler({"build": "full"}, None)
    summary = json.loads(saved(client, "insights"))["data"]["people"]
    table = json.loads(saved(client, "people"))
    assert "rows" not in summary and summary["total"] == len(table["rows"]) > 0
    assert set(summary["departments"]) == {x["department"] for x in table["rows"]}
    dept = next(iter(summary["departments"].values()))
    assert set(dept) == {"byMonth", "drivers", "lures"} and len(dept["byMonth"]) == len(table["months"])
    assert "@" not in saved(client, "people")


def test_the_people_list_comes_a_page_at_a_time(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    res = people_call(mod)
    assert res["statusCode"] == 200 and "@" not in res["body"]
    first = json.loads(res["body"])["data"]
    assert len(first["rows"]) == 8 and first["page"] == 0 and first["pages"] == -(-first["total"] // 8)
    assert set(first["rows"][0]) == set(mod.PEOPLE_ROW_FIELDS)
    assert set(first["counts"]) == {"department", "campaign", "level"}
    clicks = [r["clicked"] for r in first["rows"]]
    assert clicks == sorted(clicks, reverse=True)  # most clicks first
    second = json.loads(people_call(mod, page=1)["body"])["data"]
    assert not {r["id"] for r in first["rows"]} & {r["id"] for r in second["rows"]}
    last = json.loads(people_call(mod, page=10_000)["body"])["data"]  # past the end: the last page
    assert last["page"] == first["pages"] - 1
    everyone = json.loads(people_call(mod, size=10_000)["body"])["data"]
    assert everyone["size"] == mod.PEOPLE_PAGE_MAX and len(everyone["rows"]) == min(first["total"], mod.PEOPLE_PAGE_MAX)


def test_the_people_list_filters_and_finds(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    all_rows = json.loads(people_call(mod, size=2000)["body"])["data"]
    dept = all_rows["counts"]["department"][0]
    narrowed = json.loads(people_call(mod, {"department": [dept["value"]]}, size=2000)["body"])["data"]
    assert narrowed["total"] == dept["count"] and {r["department"] for r in narrowed["rows"]} == {dept["value"]}
    # a filter's own counts ignore that filter, so its other values stay on offer
    assert narrowed["counts"]["department"] == all_rows["counts"]["department"]
    high = json.loads(people_call(mod, {"level": ["High", "Critical"], "did": "clicked"}, size=2000)["body"])["data"]
    assert all(r["level"] in ("High", "Critical") and r["clicked"] > 0 for r in high["rows"])
    name = all_rows["rows"][0]["name"]
    found = json.loads(people_call(mod, q=name.upper())["body"])["data"]
    assert any(r["name"] == name for r in found["rows"])


def test_the_people_list_refuses_bad_filters_and_other_roles(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    assert people_call(mod, role="Regular User")["statusCode"] == 403
    assert people_call(mod, role="Gamification Engine Manager")["statusCode"] == 403
    assert people_call(mod, "not json")["statusCode"] == 400
    assert people_call(mod, {"month": "2"})["statusCode"] == 400
    assert people_call(mod, {"did": "typed"})["statusCode"] == 400
    assert people_call(mod, {"step": "Halfway"})["statusCode"] == 400
    assert people_call(mod, page="x")["statusCode"] == 400
    assert people_call(mod, {"secret": 1})["statusCode"] == 200  # unknown keys are dropped


# --- phase 1b-3b: My Campaigns ranked on the server ----------------------------------

def campaigns_call(mod, role="Campaign Manager", **qs):
    return mod.lambda_handler({"routeKey": "GET /insights/campaigns",
                               "queryStringParameters": {"role": role, **{k: str(v) for k, v in qs.items()}}}, None)


def test_my_campaigns_ranks_one_campaign_a_page_at_a_time(mod, bucket, company):
    mod.build_handler({"build": "full"}, None)
    viewer = company["users"][7]["UserEMailID"]
    res = campaigns_call(mod, viewer=viewer, size=5)
    assert res["statusCode"] == 200 and "@" not in res["body"]
    view = json.loads(res["body"])["data"]
    board, campaigns = view["board"], view["campaigns"]
    assert campaigns and board["campaign"] == campaigns[0]["id"]  # nothing open: the latest
    assert len(board["podium"]) == 3 and len(board["rows"]) == 5 and board["rows"][0]["rank"] == 4
    ranked = board["podium"] + board["rows"]
    assert [r["points"] for r in ranked] == sorted((r["points"] for r in ranked), reverse=True)
    assert board["pages"] == -(-(board["total"] - 3) // 5)
    # every recipient once, across the pages
    keys = [r["key"] for r in board["podium"]]
    for page in range(board["pages"]):
        keys += [r["key"] for r in json.loads(campaigns_call(mod, viewer=viewer, size=5, page=page)["body"])["data"]["board"]["rows"]]
    assert len(keys) == len(set(keys)) == board["total"]
    # the viewer's own row and the one above it, on whatever page they are
    if board["youRank"]:
        assert board["you"]["you"] and board["you"]["rank"] == board["youRank"]
        if board["youRank"] > 1:
            assert board["above"]["rank"] == board["youRank"] - 1
    assert sum(d["n"] for d in board["depts"]) == board["total"]


def test_my_campaigns_takes_the_live_rules_and_a_chosen_campaign(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    campaigns = json.loads(campaigns_call(mod)["body"])["data"]["campaigns"]
    other = campaigns[1]["id"]
    view = json.loads(campaigns_call(mod, campaign=other, pts="1,0,0")["body"])["data"]
    assert view["board"]["campaign"] == other
    assert {r["points"] for r in view["board"]["podium"] + view["board"]["rows"]} <= {0, 1}
    unknown = json.loads(campaigns_call(mod, campaign="CAMP-NOPE")["body"])["data"]
    assert unknown["board"]["campaign"] == campaigns[0]["id"]


def test_my_campaigns_refuses_bad_input_and_other_roles(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    assert campaigns_call(mod, role="Regular User")["statusCode"] == 403
    assert campaigns_call(mod, pts="80,-30")["statusCode"] == 400
    assert campaigns_call(mod, pts="a,b,c")["statusCode"] == 400
    assert campaigns_call(mod, page="x")["statusCode"] == 400


def test_department_averages_round_halves_up_as_the_page_did(mod):
    assert [mod.js_round(x) for x in (2.5, -2.5, 0.5, -0.5, 1.49)] == [3, -2, 1, 0, 1]


# --- phase 1b-3c: the Big Picture worked out on the server ---------------------------

def picture_call(mod, path="", role="Admin", **qs):
    return mod.lambda_handler({"routeKey": f"GET /insights/picture{path}",
                               "queryStringParameters": {"role": role, **{k: str(v) for k, v in qs.items()}}}, None)


def test_the_big_picture_comes_without_the_people(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    res = picture_call(mod, role="Campaign Manager", days=90)
    assert res["statusCode"] == 200 and "@" not in res["body"]
    r = json.loads(res["body"])["data"]
    assert "people" not in r and "history" not in r
    assert r["peopleCount"] > 0 and r["basis"]["days"] == 90 and r["campaign"] is None and r["campaigns"]
    found = r["story"]["wrong"] + r["story"]["right"] + r["story"]["next"]
    assert found and set(r["breakdowns"]) == {f["id"] for f in found}
    assert set(r["progress"]) == {"word", "change", "from", "to", "earned", "lost"}
    one = json.loads(picture_call(mod, campaign=r["campaigns"][0]["id"])["body"])["data"]
    assert one["campaign"] == r["campaigns"][0]["id"] and one["basis"]["days"] is None
    assert one["peopleCount"] <= r["peopleCount"]


def test_the_big_picture_people_are_for_admins_a_page_at_a_time(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    assert picture_call(mod, "/people", role="Campaign Manager")["statusCode"] == 403
    total = json.loads(picture_call(mod)["body"])["data"]["peopleCount"]
    first = json.loads(picture_call(mod, "/people", size=10)["body"])["data"]
    assert first["total"] == total and len(first["rows"]) == 10 and first["pages"] == -(-total // 10)
    ranks = [x["rank"] for x in first["rows"]]
    assert ranks == sorted(ranks, reverse=True)  # bottom of the board first
    assert set(first["rows"][0]) == set(mod.PICTURE_PERSON_FIELDS) and all(x["email"] == "" for x in first["rows"])
    below = json.loads(picture_call(mod, "/people", view=json.dumps({"show": "belowZero"}), size=2000)["body"])["data"]
    assert all(x["belowZero"] for x in below["rows"])


def test_a_findings_people_match_its_count(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    r = json.loads(picture_call(mod)["body"])["data"]
    for f in r["story"]["wrong"] + r["story"]["right"] + r["story"]["next"]:
        page = json.loads(picture_call(mod, "/people", finding=f["id"], size=2000)["body"])["data"]
        assert page["total"] == r["breakdowns"][f["id"]]["count"]
        for d in r["breakdowns"][f["id"]]["departments"][:2]:
            in_dept = json.loads(picture_call(mod, "/people", finding=f["id"], view=json.dumps({"dept": d["name"]}), size=2000)["body"])["data"]
            assert all(x["dept"] == d["name"] for x in in_dept["rows"])


def test_the_big_picture_refuses_bad_input_and_keeps_what_it_worked_out(mod, bucket):
    mod.build_handler({"build": "full"}, None)
    assert picture_call(mod, role="Regular User")["statusCode"] == 403
    assert picture_call(mod, days=0)["statusCode"] == 400
    assert picture_call(mod, days="x")["statusCode"] == 400
    assert picture_call(mod, pts="1,2")["statusCode"] == 400
    assert picture_call(mod, "/people", view="not json")["statusCode"] == 400
    assert picture_call(mod, "/people", view="[1]")["statusCode"] == 400
    mod._pictures.clear()
    picture_call(mod, days=60)
    picture_call(mod, "/people", days=60, page=3)
    assert len(mod._pictures) == 1  # the list's pages reuse the picture


def test_share_and_count_read_as_the_page_writes_them(mod):
    assert [mod.fmt_share(n, 1000) for n in (0, 3, 38, 420)] == ["0%", "<1%", "3.8%", "42%"]
    assert [mod.fmt_count(n) for n in (940, 4213, 12400, 30000)] == ["940", "4,213", "12.4k", "30k"]
    assert [mod.fmt_signed(n) for n in (12, -1234, 0)] == ["+12", "−1,234", "0"]


# --- the default Big Picture views, worked out by the builder -------------------------

def _no_work_out(mod, monkeypatch):
    calls = []
    real = mod.picture_for

    def counted(*a, **kw):
        calls.append(a[1:])
        return real(*a, **kw)
    monkeypatch.setattr(mod, "picture_for", counted)
    return calls


def test_the_builder_saves_the_default_views_beside_the_board(mod, bucket):
    client, _, _, _ = bucket
    mod.build_handler({"build": "full"}, None)
    picture, board = json.loads(saved(client, "picture")), json.loads(saved(client, "board"))
    assert picture["asOf"] == board["asOf"] and picture["points"] == list(mod.DEFAULT_POINTS)
    assert sorted(picture["views"]) == ["30", "60", "90"]
    assert "@" not in saved(client, "picture")  # no addresses, as the board
    assert picture["views"]["90"]["basis"]["days"] == 90


def test_a_default_view_is_served_as_saved_and_others_are_worked_out(mod, bucket, monkeypatch):
    mod.build_handler({"build": "full"}, None)
    calls = _no_work_out(mod, monkeypatch)
    pts = ",".join(str(p) for p in mod.DEFAULT_POINTS)
    served = json.loads(picture_call(mod, days=60, pts=pts)["body"])["data"]
    assert calls == []  # nothing worked out on request
    board = mod.board_snapshot(None)
    worked_out = json.loads(json.dumps(mod.picture_summary(mod.big_picture(
        board["campaigns"], mod.picture_people(board, None), days=60,
        pts=dict(zip(mod.POINT_RULES, mod.DEFAULT_POINTS, strict=True)), now=board["asOf"])), cls=mod.DecimalEncoder))
    assert {k: v for k, v in served.items() if k not in ("campaign", "campaigns", "asOf")} == worked_out
    assert served["campaign"] is None and served["asOf"] == board["asOf"]
    picture_call(mod, days=45)  # not a default period
    picture_call(mod, days=30, pts="100,-30,-50")  # not the rules' points
    picture_call(mod, campaign=board["campaigns"][0]["id"])  # a campaign
    assert [c[:2] for c in calls] == [("", 45), ("", 30), (board["campaigns"][0]["id"], 30)]


def test_the_default_views_use_the_gamification_rules_points(mod, bucket, monkeypatch):
    monkeypatch.setattr(mod, "rules_table", FakeTable([{"EventOperation": "Clicked", "PointsAssigned": -40},
                                                       {"EventOperation": "Other", "PointsAssigned": "junk"}]))
    assert mod.current_points() == (80, -40, -50)  # missing rules take their defaults
    mod.build_handler({"build": "full"}, None)
    calls = _no_work_out(mod, monkeypatch)
    picture_call(mod, days=30, pts="80,-40,-50")
    assert calls == []
    picture_call(mod, days=30, pts="80,-30,-50")
    assert len(calls) == 1


def test_a_saved_view_of_an_older_board_is_not_served(mod, bucket, monkeypatch):
    client, _, _, _ = bucket
    mod.build_handler({"build": "full"}, None)
    picture = json.loads(saved(client, "picture"))
    picture["asOf"] -= 1  # as if the board had been saved again without it
    client.put_object(Bucket="snap", Key="insights-snapshots/picture.json", Body=json.dumps(picture).encode())
    monkeypatch.setattr(mod, "_snapshots", {})
    calls = _no_work_out(mod, monkeypatch)
    pts = ",".join(str(p) for p in mod.DEFAULT_POINTS)
    assert picture_call(mod, days=30, pts=pts)["statusCode"] == 200
    assert len(calls) == 1  # worked out afresh, never an older board's picture
