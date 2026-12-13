"""
report-pull: reported phishing emails, read from the SharePoint list the
Outlook team's flow fills (phase 2c), every few hours.

1. Signs in to Microsoft Graph as the app registration (client credentials;
   the secret is an SSM SecureString, never in code or Terraform state).
2. Reads the list's items changed since the last run (with an hour's overlap),
   page by page: GET /sites/{site}/lists/{list}/items?$expand=fields...
3. Each item's message id is the reported email's Message-ID header
   (<ses-message-id@region.amazonses.com>): the recipient row that email was
   sent to is found through the recipients table's sesMessageId-index.
4. Records the report on that row (reportedAt: the earliest report) and one
   REPORT event per SharePoint item (points-engine scores it as "Reported").
   Reading an item again changes nothing: a report is counted once. Reports of emails that aren't ours (real phishing) and of
   announcements are counted as unmatched and left alone.
5. Keeps a copy of what it read and matched in S3 (report-pull/), for audit,
   and moves the watermark on only when the whole run succeeded.

Every SharePoint name is a setting (SP_*). Until they are filled in (any
still "PLACEHOLDER"), a run only logs that it is not configured.
Nothing typed by anyone is read; only ids and times are kept or logged.
"""
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime, timedelta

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
PLACEHOLDER = "PLACEHOLDER"

# Graph and the SharePoint list (from the SharePoint and Entra teams)
SP_TENANT_ID = os.environ.get("SP_TENANT_ID", PLACEHOLDER)
SP_CLIENT_ID = os.environ.get("SP_CLIENT_ID", PLACEHOLDER)
SP_CLIENT_SECRET_PARAM = os.environ.get("SP_CLIENT_SECRET_PARAM", PLACEHOLDER)
SP_SITE_ID = os.environ.get("SP_SITE_ID", PLACEHOLDER)
SP_LIST_ID = os.environ.get("SP_LIST_ID", PLACEHOLDER)
# the list's column names (internal names, as Graph returns them under `fields`)
SP_FIELD_MESSAGE_ID = os.environ.get("SP_FIELD_MESSAGE_ID", PLACEHOLDER)
SP_FIELD_REPORTED_AT = os.environ.get("SP_FIELD_REPORTED_AT", "Created")
SP_FIELD_MODIFIED = os.environ.get("SP_FIELD_MODIFIED", "Modified")

AUDIT_BUCKET = os.environ.get("AUDIT_BUCKET", "")
AUDIT_PREFIX = os.environ.get("AUDIT_PREFIX", "report-pull/")
MESSAGE_INDEX = os.environ.get("MESSAGE_INDEX", "sesMessageId-index")
OVERLAP = timedelta(hours=1)  # items changed during the last run are read again (safe: counted once)
FIRST_RUN_DAYS = int(os.environ.get("FIRST_RUN_DAYS", "30"))
PAGE_SIZE = 500
GRAPH = "https://graph.microsoft.com/v1.0"
STATE_KEY = "report-pull#state"

dynamodb = boto3.resource("dynamodb")
recipients_table = dynamodb.Table(table_name("recipients"))
events_table = dynamodb.Table(table_name("events"))


def outcomes_mod():
    """shared/v3_outcomes.py, for CAMPAIGNS_MODEL=v3 (decisions M34, M35)."""
    try:  # in the Lambda zip, the module sits next to this file
        import v3_outcomes
    except ImportError:  # running from the repository (tests)
        from shared import v3_outcomes
    return v3_outcomes


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"
settings_table = dynamodb.Table(table_name("settings"))
ssm = boto3.client("ssm")
s3 = boto3.client("s3")


def log(context, message, **fields):
    print(json.dumps({"message": message, "requestId": getattr(context, "aws_request_id", None), **fields}))


def configured():
    """The settings still holding the placeholder (none = ready to run)."""
    names = {"SP_TENANT_ID": SP_TENANT_ID, "SP_CLIENT_ID": SP_CLIENT_ID, "SP_CLIENT_SECRET_PARAM": SP_CLIENT_SECRET_PARAM,
             "SP_SITE_ID": SP_SITE_ID, "SP_LIST_ID": SP_LIST_ID, "SP_FIELD_MESSAGE_ID": SP_FIELD_MESSAGE_ID}
    return [k for k, v in names.items() if not v or v == PLACEHOLDER]


# --- Microsoft Graph -----------------------------------------------------------

def http_json(url, data=None, headers=None, attempts=4):
    """A JSON request, retried on throttling (429) and brief outages (5xx)."""
    body = urllib.parse.urlencode(data).encode() if isinstance(data, dict) else data
    for attempt in range(attempts):
        req = urllib.request.Request(url, data=body, headers=headers or {}, method="POST" if body else "GET")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 - fixed https Graph/login hosts
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < attempts - 1:
                time.sleep(min(int(e.headers.get("Retry-After") or 2 ** attempt), 30))
                continue
            raise


def graph_token():
    secret = ssm.get_parameter(Name=SP_CLIENT_SECRET_PARAM, WithDecryption=True)["Parameter"]["Value"]
    got = http_json(
        f"https://login.microsoftonline.com/{urllib.parse.quote(SP_TENANT_ID)}/oauth2/v2.0/token",
        data={"client_id": SP_CLIENT_ID, "client_secret": secret, "grant_type": "client_credentials",
              "scope": "https://graph.microsoft.com/.default"},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    return got["access_token"]


def list_items(token, since):
    """The list's items changed since `since`, page by page (each: id + fields)."""
    fields = ",".join(dict.fromkeys([SP_FIELD_MESSAGE_ID, SP_FIELD_REPORTED_AT, SP_FIELD_MODIFIED]))
    query = urllib.parse.urlencode({
        "$expand": f"fields($select={fields})",
        "$filter": f"fields/{SP_FIELD_MODIFIED} ge '{since.strftime('%Y-%m-%dT%H:%M:%SZ')}'",
        "$top": str(PAGE_SIZE),
    })
    url = f"{GRAPH}/sites/{urllib.parse.quote(SP_SITE_ID, safe=',')}/lists/{urllib.parse.quote(SP_LIST_ID)}/items?{query}"
    # A filter on a list column needs it indexed in a large list; this header
    # lets a small one be read meanwhile (ask the SharePoint team to index Modified).
    headers = {"Authorization": f"Bearer {token}", "Prefer": "HonorNonIndexedQueriesWarningMayFailRandomly"}
    while url:
        page = http_json(url, headers=headers)
        yield from page.get("value", [])
        url = page.get("@odata.nextLink")


# --- matching and recording ------------------------------------------------------

def ses_id(message_id):
    """'<0109019...-000000@ap-south-1.amazonses.com>' -> '0109019...-000000' (None if not SES's)."""
    text = str(message_id or "").strip().strip("<>").strip()
    if "@" not in text:
        return None
    local, domain = text.split("@", 1)
    return local if domain.lower().endswith("amazonses.com") and local else None


def parse_time(value):
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def iso(moment):
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def recipient_for(message_id):
    """The phishing recipient row an SES message id was sent to, or None."""
    key = ses_id(message_id)
    if not key:
        return None
    if campaigns_v3():
        # a campaign's results are in V3 with the switch (M34); only those count here
        rows = outcomes_mod().V3Outcomes(dynamodb).query(
            IndexName=MESSAGE_INDEX, KeyConditionExpression=Key("sesMessageId").eq(key), Limit=2).get("Items", [])
    else:
        rows = recipients_table.query(IndexName=MESSAGE_INDEX, KeyConditionExpression=Key("sesMessageId").eq(key),
                                      Limit=2).get("Items", [])
    rows = [r for r in rows if r.get("kind") != "ANNOUNCEMENT"]
    return rows[0] if rows else None


def record_report(row, item_id, reported_at):
    """The report on the recipient's row (its earliest time) and one REPORT
    event per SharePoint item. Reading an item again changes neither.
    True when the event was new."""
    event_id = f"EVT-SP-{item_id}"
    try:
        v3 = campaigns_v3()
        (outcomes_mod().V3Outcomes(dynamodb) if v3 else recipients_table).update_item(
            Key=(outcomes_mod().key(row["campaignId"], row["recipientEmail"]) if v3
                 else {"campaignId": row["campaignId"], "recipientId": row["recipientId"]}),
            UpdateExpression="SET reportedAt = :at, reportSource = :src, updatedAt = :now",
            ConditionExpression="attribute_exists(recipientId) AND (attribute_not_exists(reportedAt) OR reportedAt > :at)",
            ExpressionAttributeValues={":at": reported_at, ":now": iso(datetime.now(UTC)), ":src": "SHAREPOINT"},
        )
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
    try:
        item = {"campaignId": row["campaignId"], "eventId": event_id, "recipientId": row["recipientId"],
                "eventType": "REPORT", "eventTimestamp": reported_at, "eventSource": "SHAREPOINT_LIST",
                "sharepointItemId": str(item_id)}
        if campaigns_v3():  # V3's events, naming the person by email (M35)
            v3 = outcomes_mod()
            table, item = v3.events_tbl(events_table, dynamodb), v3.event_item(item, row.get("recipientEmail"))
        else:
            table = events_table
        table.put_item(Item=item, ConditionExpression="attribute_not_exists(eventId)")
        return True
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        return False


def state_table():
    """Where the run's place is kept: today's settings, or V3's with
    SETTINGS_MODEL=v3 (the same row, copied unchanged, M30, M37)."""
    if os.environ.get("SETTINGS_MODEL", "").strip().lower() != "v3":
        return settings_table
    try:  # in the Lambda zip, the module sits next to this file
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import vshield_data
    return dynamodb.Table(vshield_data.table_name("settings"))


def load_state():
    """The row in today's shape: without the copy's copiedAt mark (M30)."""
    row = state_table().get_item(Key={"settingId": STATE_KEY}).get("Item") or {}
    return {k: v for k, v in row.items() if k != "copiedAt"}


def save_state(**fields):
    # the whole row is written again: the copy's copiedAt mark goes with it
    state_table().put_item(Item={"settingId": STATE_KEY, **fields})


def run(context, now=None):
    now = now or datetime.now(UTC)
    state = load_state()
    since = parse_time(state.get("since")) or now - timedelta(days=FIRST_RUN_DAYS)
    token = graph_token()
    counts = {"read": 0, "matched": 0, "new": 0, "unmatched": 0, "noMessageId": 0}
    audit, newest = [], since
    for item in list_items(token, since - OVERLAP):
        counts["read"] += 1
        f = item.get("fields") or {}
        modified = parse_time(f.get(SP_FIELD_MODIFIED)) or now
        newest = max(newest, modified)
        message_id = f.get(SP_FIELD_MESSAGE_ID)
        if not message_id:
            counts["noMessageId"] += 1
            continue
        row = recipient_for(message_id)
        reported_at = iso(parse_time(f.get(SP_FIELD_REPORTED_AT)) or modified)
        entry = {"itemId": str(item.get("id")), "messageId": str(message_id)[:300], "reportedAt": reported_at}
        if row is None:
            counts["unmatched"] += 1
        else:
            counts["matched"] += 1
            counts["new"] += record_report(row, item.get("id"), reported_at)
            entry.update(campaignId=row["campaignId"], recipientId=row["recipientId"])
        audit.append(entry)
    if AUDIT_BUCKET and audit:
        s3.put_object(Bucket=AUDIT_BUCKET, Key=f"{AUDIT_PREFIX}{now.strftime('%Y/%m/%d')}/{now.strftime('%H%M%S')}.jsonl",
                      Body="\n".join(json.dumps(a) for a in audit).encode(), ContentType="application/x-ndjson")
    # only now: a run that failed part-way leaves the watermark, and the next run reads it all again
    save_state(since=iso(min(newest, now)), lastRunAt=iso(now), lastCounts=counts)
    log(context, "reports pulled", since=iso(since), **counts)
    return counts


def lambda_handler(event, context):
    missing = configured()
    if missing:
        log(context, "report-pull is not configured yet; nothing read", missing=missing)
        return {"configured": False, "missing": missing}
    return {"configured": True, **run(context)}
