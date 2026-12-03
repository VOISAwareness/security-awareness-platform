"""recipient-ingest: a recipient CSV in S3 becomes the list's members, in
pieces for a large list, replacing an earlier upload's members (moto's
in-memory S3 and DynamoDB; nothing leaves the process)."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError
from moto import mock_aws

BACKEND = Path(__file__).resolve().parents[1]
REGION = "ap-south-1"


@pytest.fixture
def ingest(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    with mock_aws():
        spec = importlib.util.spec_from_file_location("recipient_ingest", BACKEND / "recipient-ingest" / "lambda_function.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        db = boto3.resource("dynamodb", region_name=REGION)
        lists = db.create_table(TableName="t-user-lists", BillingMode="PAY_PER_REQUEST",
                                KeySchema=[{"AttributeName": "userListId", "KeyType": "HASH"}],
                                AttributeDefinitions=[{"AttributeName": "userListId", "AttributeType": "S"}])
        members = db.create_table(TableName="t-user-list-members", BillingMode="PAY_PER_REQUEST",
                                  KeySchema=[{"AttributeName": "userListId", "KeyType": "HASH"},
                                             {"AttributeName": "email", "KeyType": "RANGE"}],
                                  AttributeDefinitions=[{"AttributeName": "userListId", "AttributeType": "S"},
                                                        {"AttributeName": "email", "AttributeType": "S"}])
        s3 = boto3.client("s3", region_name=REGION)
        s3.create_bucket(Bucket="assets", CreateBucketConfiguration={"LocationConstraint": REGION})
        invoked = []
        monkeypatch.setattr(mod, "lambda_client", SimpleNamespace(invoke=lambda **kw: invoked.append(json.loads(kw["Payload"])) or {"StatusCode": 202}))
        monkeypatch.setattr(mod, "lists_table", lists)
        monkeypatch.setattr(mod, "members_table", members)
        monkeypatch.setattr(mod, "s3", s3)
        yield SimpleNamespace(mod=mod, lists=lists, members=members, s3=s3, invoked=invoked)


def ctx(left=10**9):
    """A Lambda context whose time left is `left` ms, or a list of values in turn."""
    seq = list(left) if isinstance(left, list) else None
    return SimpleNamespace(aws_request_id="t", function_name="t-recipient-ingest",
                           get_remaining_time_in_millis=lambda: seq.pop(0) if seq else (left if not isinstance(left, list) else 10**9))


def csv_of(rows):
    return "User Name,Email ID,Department,Location\n" + "\n".join(",".join(r) for r in rows)


def upload(t, list_id, rows, run="run-1"):
    key = f"uploads/recipients/{list_id}/list.csv"
    t.s3.put_object(Bucket="assets", Key=key, Body=csv_of(rows).encode())
    t.lists.put_item(Item={"userListId": list_id, "status": "PROCESSING", "ingestRun": run})
    return {"listId": list_id, "bucket": "assets", "key": key, "run": run, "phase": "write", "start": 0}


def members_of(t, list_id):
    return {m["email"]: m for m in t.members.query(KeyConditionExpression=Key("userListId").eq(list_id))["Items"]}


def test_a_list_becomes_its_members_each_address_once(ingest):
    job = upload(ingest, "ul-1", [["Ana", "Ana@X.example", "Sales", "IN"], ["Ben", "ben@x.example", "", "IN"],
                                  ["Ana again", "ana@x.example", "Sales", "IN"], ["No address", "", "HR", "IN"],
                                  ["Bad", "not-an-address", "HR", "IN"]])
    assert ingest.mod.run_job(job, ctx()) == {"done": True}
    lst = ingest.lists.get_item(Key={"userListId": "ul-1"})["Item"]
    assert lst["status"] == "READY" and lst["totalUsers"] == 2 and lst["skippedRows"] == 2 and lst["processedRows"] == 5
    assert sorted((d["dept"], d["count"]) for d in lst["departmentBreakdown"]) == [("Sales", 1), ("Unspecified", 1)]
    assert lst["locationBreakdown"] == [{"location": "IN", "count": 2}]  # each person once, as the departments
    got = members_of(ingest, "ul-1")
    assert set(got) == {"ana@x.example", "ben@x.example"}  # lower case, once each
    assert got["ana@x.example"]["userName"] == "Ana again" and ingest.invoked == []


def test_a_large_list_is_taken_in_pieces(ingest, monkeypatch):
    monkeypatch.setattr(ingest.mod, "CHECK_EVERY", 3)
    rows = [[f"P{i}", f"p{i}@x.example", "Sales", "IN"] for i in range(10)]
    job = upload(ingest, "ul-2", rows)
    # the first run is nearly out of time at its first check: it hands on
    assert ingest.mod.run_job(job, ctx(1000)) == {"done": False}
    [nxt] = ingest.invoked
    assert nxt["ingest"]["start"] == 3 and nxt["ingest"]["phase"] == "write"
    lst = ingest.lists.get_item(Key={"userListId": "ul-2"})["Item"]
    assert lst["status"] == "PROCESSING" and lst["processedRows"] == 3
    # the next run, with time to spare, finishes the list
    assert ingest.mod.lambda_handler(nxt, ctx()) == {"done": True}
    assert len(members_of(ingest, "ul-2")) == 10
    assert ingest.lists.get_item(Key={"userListId": "ul-2"})["Item"]["totalUsers"] == 10


def test_a_reupload_replaces_the_members(ingest):
    first = upload(ingest, "ul-3", [["A", "a@x.example", "Sales", ""], ["B", "b@x.example", "HR", ""]], run="run-1")
    ingest.mod.run_job(first, ctx())
    second = upload(ingest, "ul-3", [["B", "b@x.example", "HR", ""], ["C", "c@x.example", "HR", ""]], run="run-2")
    ingest.mod.run_job(second, ctx())
    assert set(members_of(ingest, "ul-3")) == {"b@x.example", "c@x.example"}  # a@ left with the old file
    lst = ingest.lists.get_item(Key={"userListId": "ul-3"})["Item"]
    assert lst["totalUsers"] == 2 and lst["departmentBreakdown"] == [{"dept": "HR", "count": 2}]
    assert lst["locationBreakdown"] == [{"location": "Unspecified", "count": 2}]


def test_a_piece_of_an_older_upload_stops(ingest):
    job = upload(ingest, "ul-4", [["A", "a@x.example", "", ""]], run="run-old")
    ingest.lists.update_item(Key={"userListId": "ul-4"}, UpdateExpression="SET ingestRun = :r",
                             ExpressionAttributeValues={":r": "run-new"})
    assert ingest.mod.run_job(job, ctx())["superseded"] is True
    assert members_of(ingest, "ul-4") == {}


def test_too_many_rows_fails_with_a_reason(ingest, monkeypatch):
    monkeypatch.setattr(ingest.mod, "MAX_ROWS", 2)
    job = upload(ingest, "ul-5", [[f"P{i}", f"p{i}@x.example", "", ""] for i in range(3)])
    ingest.mod.run_job(job, ctx())
    lst = ingest.lists.get_item(Key={"userListId": "ul-5"})["Item"]
    assert lst["status"] == "FAILED" and "more than 2 rows" in lst["error"]


def test_a_file_that_cannot_be_read_fails_and_says_so(ingest):
    job = upload(ingest, "ul-6", [["A", "a@x.example", "", ""]])
    job["key"] = "uploads/recipients/ul-6/missing.csv"
    with pytest.raises(ClientError):
        ingest.mod.run_job(job, ctx())
    lst = ingest.lists.get_item(Key={"userListId": "ul-6"})["Item"]
    assert lst["status"] == "FAILED" and "CSV" in lst["error"]


def test_an_s3_shaped_event_still_starts_an_upload(ingest):
    key = "uploads/recipients/ul-7/list.csv"
    ingest.s3.put_object(Bucket="assets", Key=key, Body=csv_of([["A", "a@x.example", "Sales", ""]]).encode())
    ingest.lists.put_item(Item={"userListId": "ul-7", "status": "UPLOADING"})
    ingest.mod.lambda_handler({"Records": [{"s3": {"bucket": {"name": "assets"}, "object": {"key": key}}}]}, ctx())
    lst = ingest.lists.get_item(Key={"userListId": "ul-7"})["Item"]
    assert lst["status"] == "READY" and lst["totalUsers"] == 1


def test_the_next_piece_runs_under_the_alias_this_one_ran_under(ingest, monkeypatch):
    calls = []
    monkeypatch.setattr(ingest.mod, "lambda_client", SimpleNamespace(invoke=lambda **kw: calls.append(kw)))
    arn = "arn:aws:lambda:ap-south-1:123456789012:function:t-recipient-ingest:live"
    c = SimpleNamespace(aws_request_id="t", function_name="t-recipient-ingest", invoked_function_arn=arn)
    ingest.mod.start_next({"listId": "L1", "phase": "write", "start": 5}, c)
    assert calls[0]["FunctionName"] == arn
