"""
recipient-ingest: turns an uploaded recipient list (a CSV in S3, columns User
Name, Email ID, Department, Location as the bulk-upload template has them)
into the list's member rows (user-list-members) and marks the list READY.

Started by reference-api (POST /user-lists/{id}/ingest) without waiting, so
a list of any size is taken in pieces:

- write: the rows from `start` on, in batches, until the run nears its time
  limit; then it starts itself again from where it stopped (a new run, the
  same upload). Rows are written whole, so a repeated piece changes nothing.
- finish: reads the list's member rows back, deletes the ones a previous
  upload left that this one no longer has (a re-upload replaces the list),
  and counts the rest: totalUsers and the department and location
  breakdowns are the people really on the list (each address once), so the
  screens never have to read every member to draw them.

Each upload has its own `ingestRun`; the list row carries it, and its status
goes UPLOADING -> PROCESSING -> READY (or FAILED, with the reason), with
`processedRows` as it goes, so the screen can wait for it. A piece started
for an older upload (the list was uploaded again meanwhile) stops at once.
Addresses are kept in lower case, so the same person is one member however
the file spells them. Nothing is logged but counts and ids.

With LISTS_MODEL=v3 the list and its members are on the V3 tables
(userlists-data, userlists-recipient-wise) through shared/v3_lists_store.py
(decision M29); what is written is the same.
"""
import csv
import io
import json
import os
from datetime import UTC, datetime
from urllib.parse import unquote_plus

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

TABLE_PREFIX = os.environ.get("TABLE_PREFIX", "")


def table_name(name):
    """The DynamoDB table called `name` ("landing-pages"): its own variable
    when one is set (LANDING_PAGES_TABLE), else <TABLE_PREFIX>-<name>. One
    variable per table lets a single table move or be renamed on its own
    (docs/database-v3-migration.md, G2)."""
    variable = name.upper().replace("-", "_") + "_TABLE"
    own = os.environ.get(variable)
    if own:
        return own
    if not TABLE_PREFIX:
        raise KeyError(f"Set {variable} or TABLE_PREFIX")
    return f"{TABLE_PREFIX}-{name}"
dynamodb = boto3.resource("dynamodb")
s3 = boto3.client("s3")
lambda_client = boto3.client("lambda")

lists_table = dynamodb.Table(table_name("user-lists"))
members_table = dynamodb.Table(table_name("user-list-members"))
_v3 = None


def lists_v3():
    return os.environ.get("LISTS_MODEL", "").strip().lower() == "v3"


def v3_store():
    global _v3
    if _v3 is None:
        try:  # in the Lambda zip, the module sits next to this file
            import v3_lists_store
        except ImportError:  # running from the repository (tests)
            from shared import v3_lists_store
        _v3 = v3_lists_store.V3Lists(dynamodb=dynamodb)
    return _v3


def members():
    """The members table: today's, or V3's (same keys and column names)."""
    return v3_store().table("user-list-members") if lists_v3() else members_table


def get_list(list_id):
    if lists_v3():
        return v3_store().get("user-lists", list_id)
    return lists_table.get_item(Key={"userListId": list_id}).get("Item")

# Start the next piece when less than this much time is left in a run.
RESERVE_MS = int(os.environ.get("INGEST_RESERVE_MS", "15000"))
# Rows written between checks of the time left (about 20 batch writes).
CHECK_EVERY = 500
# An upload of more rows than this is refused (FAILED), not half taken.
MAX_ROWS = int(os.environ.get("INGEST_MAX_ROWS", "250000"))

# Accept the frontend header names (and a few tolerant aliases).
HEADER_ALIASES = {
    "user name": "userName",
    "name": "userName",
    "email id": "email",
    "email": "email",
    "department": "department",
    "location": "location",
}


def log(context, message, **fields):
    print(json.dumps({"message": message, "requestId": getattr(context, "aws_request_id", None), **fields}))


def _norm_row(raw):
    out = {}
    for key, value in raw.items():
        if key is None:
            continue
        canon = HEADER_ALIASES.get(key.strip().lower())
        if canon and value is not None:
            out[canon] = value.strip()
    return out


def _list_id_from_key(key):
    # uploads/recipients/<listId>/<file>.csv
    parts = key.split("/")
    return parts[2] if len(parts) >= 4 and parts[0] == "uploads" else None


def member_of(list_id, run, sr_no, raw):
    """One CSV row as its member row, or None for a row without an address."""
    row = _norm_row(raw)
    email = row.get("email", "").lower()
    if "@" not in email:
        return None
    return {
        "userListId": list_id,
        "email": email,
        "srNo": sr_no,
        "userName": row.get("userName", ""),
        "department": row.get("department", ""),
        "location": row.get("location", ""),
        "ingestRun": run,
    }


def time_left(context):
    getter = getattr(context, "get_remaining_time_in_millis", None)
    return getter() if getter else 10**9


def set_list(list_id, run, **fields):
    """Update the list row for this upload only (a newer upload owns it otherwise).
    False when the list has moved on to another upload."""
    names = {f"#{k}": k for k in fields}
    values = {f":{k}": v for k, v in fields.items()}
    try:
        if lists_v3():
            v3_store().update_list(list_id, fields, expect={"ingestRun": run})
            return True
        lists_table.update_item(
            Key={"userListId": list_id},
            UpdateExpression="SET " + ", ".join(f"#{k} = :{k}" for k in fields),
            ConditionExpression="ingestRun = :run",
            ExpressionAttributeNames=names,
            ExpressionAttributeValues={**values, ":run": run},
        )
        return True
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise


def start_next(job, context):
    """The next piece of this upload, in a new run (not waited for)."""
    lambda_client.invoke(
        # as invoked (its "live" alias), so a rolled-back release stays rolled back
        FunctionName=(getattr(context, "invoked_function_arn", None) or getattr(context, "function_name", None)
                      or os.environ["AWS_LAMBDA_FUNCTION_NAME"]),
        InvocationType="Event",
        Payload=json.dumps({"ingest": job}).encode(),
    )
    log(context, "ingest continues", listId=job["listId"], phase=job["phase"], start=job.get("start"))


def write_rows(job, context):
    """Write the CSV's rows from job['start'] on. True when all are written."""
    body = s3.get_object(Bucket=job["bucket"], Key=job["key"])["Body"].read().decode("utf-8-sig")
    rows = csv.DictReader(io.StringIO(body))
    start, skipped, n = job.get("start", 0), job.get("skipped", 0), 0
    with members().batch_writer(overwrite_by_pkeys=["userListId", "email"]) as batch:
        for idx, raw in enumerate(rows):
            if idx >= MAX_ROWS:
                set_list(job["listId"], job["run"], status="FAILED",
                         error=f"The list has more than {MAX_ROWS:,} rows; split it into smaller lists.")
                return None
            if idx < start:
                continue
            item = member_of(job["listId"], job["run"], idx + 1, raw)
            if item is None:
                skipped += 1
            else:
                batch.put_item(Item=item)
            n += 1
            if n % CHECK_EVERY == 0 and time_left(context) < RESERVE_MS:
                job.update(start=idx + 1, skipped=skipped)
                break
        else:
            job.update(start=start + n, skipped=skipped)
            return True
    if not set_list(job["listId"], job["run"], processedRows=job["start"]):
        return None  # uploaded again meanwhile: that upload takes over
    start_next(job, context)
    return False


def finish(job, context):
    """Delete members an earlier upload left, count the rest, mark READY.
    True when done; False when it went on in a new run."""
    total, depts, places = job.get("total", 0), dict(job.get("depts", {})), dict(job.get("places", {}))
    kwargs = {"KeyConditionExpression": Key("userListId").eq(job["listId"]),
              "ProjectionExpression": "email, department, #loc, ingestRun",
              "ExpressionAttributeNames": {"#loc": "location"}}
    if job.get("after"):
        kwargs["ExclusiveStartKey"] = job["after"]
    while True:
        page = members().query(**kwargs)
        with members().batch_writer() as batch:
            for m in page.get("Items", []):
                if m.get("ingestRun") != job["run"]:
                    batch.delete_item(Key={"userListId": job["listId"], "email": m["email"]})
                    continue
                total += 1
                dept = m.get("department") or "Unspecified"
                depts[dept] = depts.get(dept, 0) + 1
                place = m.get("location") or "Unspecified"
                places[place] = places.get(place, 0) + 1
        if not page.get("LastEvaluatedKey"):
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        if time_left(context) < RESERVE_MS:
            job.update(phase="finish", after=page["LastEvaluatedKey"], total=total, depts=depts, places=places)
            start_next(job, context)
            return False
    breakdown = [{"dept": d, "count": c} for d, c in sorted(depts.items())]
    by_location = [{"location": p, "count": c} for p, c in sorted(places.items())]
    set_list(job["listId"], job["run"], status="READY", totalUsers=total, departmentBreakdown=breakdown,
             locationBreakdown=by_location,
             processedRows=job.get("start", 0), skippedRows=job.get("skipped", 0),
             updatedAt=datetime.now(UTC).isoformat())
    log(context, "ingested recipient list", listId=job["listId"], members=total,
        rows=job.get("start", 0), skipped=job.get("skipped", 0))
    return True


def run_job(job, context):
    lst = get_list(job["listId"])
    if not lst or lst.get("ingestRun") != job["run"]:
        log(context, "ingest superseded", listId=job["listId"])
        return {"done": False, "superseded": True}
    try:
        if job["phase"] == "write":
            written = write_rows(job, context)
            if not written:
                return {"done": False}
            job.update(phase="finish")
        return {"done": finish(job, context)}
    except Exception as e:
        set_list(job["listId"], job["run"], status="FAILED", error="The list could not be read. Check it is a CSV with an Email ID column.")
        log(context, "ingest failed", listId=job["listId"], error=type(e).__name__)
        raise


def lambda_handler(event, context):
    # a piece of an upload: from reference-api, or the previous piece
    if isinstance(event, dict) and "ingest" in event:
        return run_job(event["ingest"], context)
    # an S3-shaped event (older callers): start an upload of that file
    for record in (event or {}).get("Records", []):
        bucket = record["s3"]["bucket"]["name"]
        key = unquote_plus(record["s3"]["object"]["key"])
        list_id = _list_id_from_key(key)
        if not list_id:
            log(context, "Skipping unrecognised key")
            continue
        run = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
        if lists_v3():
            # V3: only a list that exists (nothing starts an upload this way
            # now; reference-api invokes with "ingest")
            try:
                v3_store().update_list(list_id, {"status": "PROCESSING", "ingestRun": run, "processedRows": 0,
                                                 "s3Key": key, "s3Bucket": bucket}, removes=("error",))
            except ClientError as e:
                if e.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
                log(None, "Skipping a file for a list that does not exist")
                continue
            run_job({"listId": list_id, "bucket": bucket, "key": key, "run": run, "phase": "write", "start": 0}, context)
            continue
        lists_table.update_item(
            Key={"userListId": list_id},
            UpdateExpression="SET #s = :p, ingestRun = :run, processedRows = :z, s3Key = :k, s3Bucket = :b REMOVE #e",
            ExpressionAttributeNames={"#s": "status", "#e": "error"},
            ExpressionAttributeValues={":p": "PROCESSING", ":run": run, ":z": 0, ":k": key, ":b": bucket},
        )
        run_job({"listId": list_id, "bucket": bucket, "key": key, "run": run, "phase": "write", "start": 0}, context)
    return {"statusCode": 200}
