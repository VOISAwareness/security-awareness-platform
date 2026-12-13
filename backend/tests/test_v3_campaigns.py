"""Campaign rows on the V3 campaigns table (CAMPAIGNS_MODEL=v3, decision M33):
campaigns-api, approval, campaign-scheduler and campaign-reader.

The parity test fills today's campaigns table, runs the copy script itself into
the V3 one, then makes the same requests in both modes and compares every
answer. moto's in-memory DynamoDB and S3; nothing leaves the process.
"""
import importlib.util
import json
import re
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

from migration import copy_convert as cc
from shared import v3_campaigns as vc

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"
BUCKET = "assets"
ANA, BEN = "ana@x.example", "ben@x.example"
BODY = '<p>Dear {{name}}, please <a href="{{phishLink}}">review</a></p>'
READY = {"campaignTitle": "Q4 payroll", "campaignDescription": "d", "startTime": "2999-01-01T09:00",
         "startAt": "2999-01-01T09:00:00Z", "endTime": "2999-01-02T09:00", "endAt": "2999-01-02T09:00:00Z",
         "senderEmailId": "it@x.example", "emailSubject": "Payroll", "selectedListId": "UL-1", "trainingId": "TP-1",
         "landingPageId": "LP-001", "emailBody": BODY, "campaignType": "Click"}
COPIED = [
    {"campaignId": "CMP-sent", "status": "SENT", "createdAt": "2026-11-01T09:00:00Z", "createdBy": ANA,
     "campaignTitle": "Sent one", "emailBody": BODY, "landingPageContent": "<div>caught</div>",
     "browserPageHtml": "<form>sign in</form>", "trainingId": "TP-1", "updatedAt": "2026-11-02T09:00:00Z"},
    {"campaignId": "CMP-due", "status": "APPROVED", "createdAt": "2026-11-03T09:00:00Z", "createdBy": ANA,
     "campaignTitle": "Due", "startTime": "2026-11-03T09:00", "startAt": "2000-01-01T00:00:00Z", "emailBody": BODY},
    {"campaignId": "CMP-draft", "status": "DRAFT", "createdAt": "2026-11-04T09:00:00Z", "createdBy": BEN,
     "campaignTitle": "No dates yet"},  # a draft with no startAt: the status-createdAt index finds it
    {"campaignId": "CMP-poc", "CampaignTitle": "Old POC row", "CampaignStatus": "COMPLETED",
     "createdAt": "2026-01-01T00:00:00Z", "EmailBody": "<p>old</p>"},
]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- the mapping ------------------------------------------------------------------------

@pytest.mark.parametrize("row", COPIED + [{"campaignId": "CMP-x", **READY}])
def test_the_copy_and_the_lambdas_split_a_row_the_same_way(row):
    assert cc.CAMPAIGN_HTML_KEYS == vc.HTML_KEYS
    item, html = cc.campaign_v3(row)
    rest, pages = vc.split_html(row)
    assert {k: v for k, v in item.items() if k != "legacyHtml"} == rest
    assert html == {k: body for k, (_, body) in pages.items()}
    assert item.get("legacyHtml", {}) == {k: column for k, (column, _) in pages.items()}
    # the way back: today's row exactly, from the V3 item and its pages
    v3 = {**item, **{k: f"key-{k}" for k in html}, "version": 1, "migratedAt": "x", "schemaVersion": 3}
    if not row.get("status"):  # as campaign_outs gives an old POC row one
        v3.update(status="COMPLETED", statusAdded=True)
    assert vc.to_legacy(v3, html) == row
    assert vc.to_legacy(v3) == {k: v for k, v in row.items() if k not in vc.HTML_KEYS}  # a summary


@pytest.mark.parametrize("expr,want", [
    ("SET a = :a", "SET a = :a ADD version :vOne"),
    ("SET a = :a ADD b :b", "SET a = :a ADD b :b, version :vOne"),
    ("SET a = :a ADD b :b REMOVE c", "SET a = :a ADD b :b, version :vOne REMOVE c"),
    ("ADD b :b SET a = :a", "ADD b :b, version :vOne SET a = :a"),
    ("SET a = :a REMOVE x ADD n :one", "SET a = :a REMOVE x ADD n :one, version :vOne"),
    ("REMOVE x", "REMOVE x ADD version :vOne"),
])
def test_version_goes_into_the_add_clause_wherever_it_is(expr, want):
    assert vc.with_version(expr) == want


# --- the Lambdas, both ways -------------------------------------------------------------

@pytest.fixture
def env(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    for name, value in (("TABLE_PREFIX", "t"), ("V3_TABLE_PREFIX", "t-v3"), ("AWS_DEFAULT_REGION", REGION),
                        ("CONTENT_BUCKET", BUCKET), ("CAMPAIGNS_TABLE", "t-campaigns"),
                        ("EMAIL_SENDER_FUNCTION", "t-email-sender"), ("TEMPLATE_BUCKET", BUCKET),
                        ("TEMPLATE_KEY", "email-templates/t.html")):
        monkeypatch.setenv(name, value)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
        s3.put_object(Bucket=BUCKET, Key="email-templates/t.html", Body=b"<p>{{name}}</p>")

        def make(name, keys, gsis=()):
            attrs = {k for k, _ in keys} | {a for g in gsis for a in g[1:]}
            db.create_table(
                TableName=name, BillingMode="PAY_PER_REQUEST",
                KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in keys],
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
                **({"GlobalSecondaryIndexes": [
                    {"IndexName": n, "Projection": {"ProjectionType": "ALL"},
                     "KeySchema": [{"AttributeName": h, "KeyType": "HASH"}, {"AttributeName": r, "KeyType": "RANGE"}]}
                    for n, h, r in gsis]} if gsis else {}))
        make("t-campaigns", [("campaignId", "HASH")], [("status-index", "status", "createdAt")])
        make("t-v3-campaigns", [("campaignId", "HASH")], [("status-createdAt-index", "status", "createdAt"),
                                                          ("status-startAt-index", "status", "startAt")])
        make("t-user-lists", [("userListId", "HASH")])
        db.Table("t-user-lists").put_item(Item={"userListId": "UL-1", "name": "Finance", "status": "READY", "totalUsers": 3})
        for row in COPIED:
            db.Table("t-campaigns").put_item(Item=row)
        cc.Copier(boto3.client("dynamodb", region_name=REGION), db, s3, source_prefix="t", target_prefix="t-v3",
                  bucket=BUCKET, clock=lambda: "2026-12-11T09:00:00.000Z").run()
        mods = SimpleNamespace(
            api=load("campaigns_api_c", BACKEND / "campaigns-api" / "lambda_function.py"),
            approval=load("approval_c", BACKEND / "approval" / "lambda_function.py"),
            scheduler=load("scheduler_c", BACKEND / "campaign-scheduler" / "lambda_function.py"),
            reader=load("reader_c", BACKEND / "campaign-reader" / "lambda_function.py"),
        )
        invoked = []
        mods.scheduler.lambda_client = SimpleNamespace(invoke=lambda **kw: invoked.append(json.loads(kw["Payload"])))
        for m in vars(mods).values():
            m.dynamodb = db
        mods.api.campaigns = db.Table("t-campaigns")
        mods.approval.campaigns_table = db.Table("t-campaigns")
        mods.approval.user_lists_table = db.Table("t-user-lists")
        mods.scheduler.campaigns_table = db.Table("t-campaigns")
        mods.reader.campaigns_table = db.Table("t-campaigns")
        mods.reader.s3_client = s3
        yield SimpleNamespace(db=db, s3=s3, mods=mods, invoked=invoked)


def api(env, route, body=None, cid=None, **qs):
    res = env.mods.api.lambda_handler({"routeKey": route, "queryStringParameters": qs or None,
                                       "pathParameters": {"campaignId": cid} if cid else None,
                                       "body": json.dumps(body) if body is not None else None},
                                      SimpleNamespace(aws_request_id="t"))
    return res["statusCode"], json.loads(res["body"]) if res.get("body") else None


def approve(env, cid, action, actor):
    res = env.mods.approval.lambda_handler({"routeKey": f"POST /campaigns/{{campaignId}}/{action}",
                                            "pathParameters": {"campaignId": cid},
                                            "body": json.dumps({"actor": actor, "comments": "ok"})}, SimpleNamespace(aws_request_id="t"))
    return res["statusCode"], json.loads(res["body"])


def script(env):
    out = []
    status, made = api(env, "POST /campaigns", {**READY, "createdBy": ANA})
    out.append(("create", status, made))
    cid = made["data"]["campaignId"]
    out.append(("one", api(env, "GET /campaigns/{campaignId}", cid=cid)))
    out.append(("copied, with its pages", api(env, "GET /campaigns/{campaignId}", cid="CMP-sent")))
    out.append(("old POC row", api(env, "GET /campaigns/{campaignId}", cid="CMP-poc")))
    out.append(("missing", api(env, "GET /campaigns/{campaignId}", cid="CMP-404")))
    out.append(("edit", api(env, "PUT /campaigns/{campaignId}", {"emailSubject": "Payroll v2",
                                                                 "emailBody": BODY + "<p>v2</p>"}, cid)))
    out.append(("drafts", api(env, "GET /campaigns", status="DRAFT")))
    out.append(("all, summary", api(env, "GET /campaigns", view="summary")))
    out.append(("submit", approve(env, cid, "submit", ANA)))
    out.append(("edit while pending", api(env, "PUT /campaigns/{campaignId}", {"emailSubject": "x"}, cid)))
    out.append(("approve", approve(env, cid, "approve", BEN)))
    out.append(("hold", api(env, "POST /campaigns/{campaignId}/hold", {"actor": ANA, "reason": "wait"}, cid)))
    out.append(("resume", api(env, "POST /campaigns/{campaignId}/resume",
                              {"actor": ANA, "startTime": "2999-02-01T09:00", "startAt": "2999-02-01T09:00:00Z",
                               "endTime": "2999-02-02T09:00", "endAt": "2999-02-02T09:00:00Z"}, cid)))
    out.append(("scheduler", env.mods.scheduler.lambda_handler({}, SimpleNamespace(aws_request_id="t"))))
    out.append(("cancel", api(env, "POST /campaigns/{campaignId}/cancel", {"actor": ANA, "reason": "no"}, cid)))
    out.append(("reinvoke", api(env, "POST /campaigns/{campaignId}/reinvoke", {"actor": ANA}, cid)))
    out.append(("approved list", api(env, "GET /campaigns", status="APPROVED")))
    res = env.mods.reader.lambda_handler({"pathParameters": {"campaignId": "CMP-sent"}},
                                         SimpleNamespace(aws_request_id="t"))
    out.append(("reader", res["statusCode"], json.loads(res["body"])))
    out.append(("delete sent refused", api(env, "DELETE /campaigns/{campaignId}", cid="CMP-sent")))
    out.append(("delete", api(env, "DELETE /campaigns/{campaignId}", cid=cid)))
    out.append(("after delete", api(env, "GET /campaigns/{campaignId}", cid=cid)))
    return out


def normalised(answers):
    """The new campaign's ID and the clock differ by design; everything else must be equal."""
    text = json.dumps(answers, sort_keys=True, default=str)
    for i, found in enumerate(dict.fromkeys(re.findall(r"CMP-[0-9a-f]{10}", text))):
        text = text.replace(found, f"CMP-new{i}")
    text = re.sub(r"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)", lambda m: m.group(0)
                  if m.group(0).startswith(("2999", "2000", "2026-11", "2026-01")) else "<now>", text)
    return json.loads(text)


def run(env, monkeypatch, v3):
    if v3:
        monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    else:
        monkeypatch.delenv("CAMPAIGNS_MODEL", raising=False)
    # the copied APPROVED campaign is due again in each mode
    env.invoked.clear()
    return script(env)


def test_v3_answers_exactly_as_today(env, monkeypatch):
    today = run(env, monkeypatch, False)
    v3 = run(env, monkeypatch, True)
    got = {a[0]: a[1:] for a in today}
    assert got["create"][0] == 201 and got["submit"][0][0] == 200
    assert got["copied, with its pages"][0][1]["data"]["emailBody"] == BODY
    assert got["scheduler"][0]["missed"] == ["CMP-due"] and got["scheduler"][0]["waiting"] == 1
    for a, b in zip(normalised(today), normalised(v3), strict=True):
        assert b == a, a[0]


def test_v3_keeps_html_in_s3_moves_the_version_on_and_leaves_today_s_table_alone(env, monkeypatch):
    monkeypatch.setenv("CAMPAIGNS_MODEL", "v3")
    _, made = api(env, "POST /campaigns", {**READY, "createdBy": ANA})
    cid = made["data"]["campaignId"]
    tbl = env.db.Table("t-v3-campaigns")
    first = tbl.get_item(Key={"campaignId": cid})["Item"]
    assert "emailBody" not in first and first["emailBodyKey"].startswith(f"campaign-media/{cid}/emailBody-")
    assert first["legacyHtml"] == {"emailBodyKey": "emailBody"} and first["version"] == 1
    api(env, "PUT /campaigns/{campaignId}", {"emailBody": BODY + "!"}, cid)
    second = tbl.get_item(Key={"campaignId": cid})["Item"]
    assert second["emailBodyKey"] != first["emailBodyKey"] and second["version"] == 2
    keys = [o["Key"] for o in env.s3.list_objects_v2(Bucket=BUCKET, Prefix=f"campaign-media/{cid}/").get("Contents", [])]
    assert keys == [second["emailBodyKey"]]  # the old page is gone
    approve(env, cid, "submit", ANA)
    assert tbl.get_item(Key={"campaignId": cid})["Item"]["version"] == 3
    # every reader goes to V3: with today's row gone, the copied campaign still reads
    env.db.Table("t-campaigns").delete_item(Key={"campaignId": "CMP-sent"})
    res = env.mods.reader.lambda_handler({"pathParameters": {"campaignId": "CMP-sent"}}, SimpleNamespace(aws_request_id="t"))
    assert res["statusCode"] == 200 and json.loads(res["body"])["campaign"]["browserPageHtml"] == "<form>sign in</form>"
    status, b = approve(env, "CMP-sent", "submit", ANA)
    assert status == 409  # found in V3, and SENT is not submittable
    api(env, "DELETE /campaigns/{campaignId}", cid=cid)
    assert not env.s3.list_objects_v2(Bucket=BUCKET, Prefix=f"campaign-media/{cid}/").get("Contents")
    assert env.db.Table("t-campaigns").get_item(Key={"campaignId": cid}).get("Item") is None
