import hashlib
import json
import os
import secrets
import time
import uuid
from datetime import UTC, datetime
from email.utils import formataddr
from html import escape
from urllib.parse import quote, urlparse

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import BotoCoreError, ClientError

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

CAMPAIGNS_TABLE = os.environ["CAMPAIGNS_TABLE"]
RECIPIENTS_TABLE = os.environ["RECIPIENTS_TABLE"]
SES_REGION = os.environ["SES_REGION"]
# The default From address and the smoke-test recipient. Only the starting run
# needs them; send-worker (which gets its From address in each chunk) has none.
SES_SENDER_EMAIL = os.environ.get("SES_SENDER_EMAIL", "")
# The addresses a campaign may send from: SES identities verified (whitelisted)
# in this account, comma-separated. A campaign's chosen sender (senderEmailId,
# picked from Email IDs & Domains) is used only when it is one of them;
# otherwise, or when this is unset, every email comes from SES_SENDER_EMAIL.
SES_ALLOWED_SENDERS = frozenset(
    a.strip().lower() for a in os.environ.get("SES_ALLOWED_SENDERS", "").split(",") if a.strip()
)
SES_RECIPIENT_EMAIL = os.environ.get("SES_RECIPIENT_EMAIL", "")
API_BASE_URL = os.environ["API_BASE_URL"].rstrip("/")

# Phase 3: with a queue, a campaign is sent in chunks by send-worker (see
# "Sending through the queue" below). Without one, this run sends it all.
SEND_QUEUE_URL = os.environ.get("SEND_QUEUE_URL", "").strip()
SEND_CHUNK_SIZE = max(1, int(os.environ.get("SEND_CHUNK_SIZE", "50")))
# Emails a second for ONE send-worker (SES's rate shared by the workers).
SEND_RATE_PER_SECOND = max(0.1, float(os.environ.get("SEND_RATE_PER_SECOND", "1")))
# How long a worker owns the person it is about to email. A second worker that
# is handed the same chunk (a queue can deliver one twice) waits instead of
# emailing the same person; a claim that runs out (a worker that died) is taken over.
CLAIM_SECONDS = max(30, int(os.environ.get("SEND_CLAIM_SECONDS", "120")))


# ---------------------------------------------------------------------------
# AWS clients and tables
# ---------------------------------------------------------------------------

dynamodb = boto3.resource("dynamodb")
s3_client = boto3.client("s3")
ses_client = boto3.client(
    "ses",
    region_name=SES_REGION
)

sqs_client = boto3.client("sqs")
lambda_client = boto3.client("lambda")

campaigns_table = dynamodb.Table(CAMPAIGNS_TABLE)
recipients_table = dynamodb.Table(RECIPIENTS_TABLE)


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def campaigns_tbl():
    """The campaigns table: today's, or the V3 one behind today's call shapes
    (CAMPAIGNS_MODEL=v3, shared/v3_campaigns.py, decision M33)."""
    if not campaigns_v3():
        return campaigns_table
    try:  # in the Lambda zip, the module sits next to this file
        import v3_campaigns
    except ImportError:  # running from the repository (tests)
        from shared import v3_campaigns
    return v3_campaigns.V3Campaigns(dynamodb=dynamodb)


def outcomes_tbl():
    """Where a campaign's results are: today's recipients, or V3's
    campaign-outcome (CAMPAIGNS_MODEL=v3, shared/v3_outcomes.py, decision M34)."""
    if not campaigns_v3():
        return recipients_table
    try:
        import v3_outcomes
    except ImportError:
        from shared import v3_outcomes
    return v3_outcomes.V3Outcomes(dynamodb=dynamodb)


def result_key(campaign_id, recipient_id, email):
    """One person's result row: by recipientId today, by email in V3 (M34)."""
    if campaigns_v3():
        return {"campaignId": campaign_id, "recipientEmail": str(email or "").strip().lower()}
    return {"campaignId": campaign_id, "recipientId": recipient_id}

# The recipient list (ingested from the uploaded DL) lives in this table, keyed
# by userListId (hash) + email (range). Optional: when unset, a campaign with a
# selectedListId cannot be resolved and the send returns 400. Set it in the
# Lambda's click-ops env config (e.g. security-awareness-poc-user-list-members).
USER_LIST_MEMBERS_TABLE = os.environ.get("USER_LIST_MEMBERS_TABLE")

members_table = (
    dynamodb.Table(USER_LIST_MEMBERS_TABLE)
    if USER_LIST_MEMBERS_TABLE
    else None
)


def lists_v3():
    return os.environ.get("LISTS_MODEL", "").strip().lower() == "v3"


def v3_members_table():
    """The V3 members table (LISTS_MODEL=v3, decision M29): the same keys and
    column names as today's, so only the table changes."""
    try:  # in the Lambda zip, the module sits next to this file
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import vshield_data
    return dynamodb.Table(vshield_data.table_name("userlists-recipient-wise"))


def list_members_table():
    """Where a list's members are: V3's table, or today's (None when unset)."""
    return v3_members_table() if lists_v3() else members_table


# ---------------------------------------------------------------------------
# Template contract
# ---------------------------------------------------------------------------

USER_NAME_PLACEHOLDER = "{{USER_NAME}}"
CAMPAIGN_ID_PLACEHOLDER = "{{CAMPAIGN_ID}}"
TRACKING_URL_PLACEHOLDER = "{{TRACKING_URL}}"

REQUIRED_PLACEHOLDERS = [
    USER_NAME_PLACEHOLDER,
    CAMPAIGN_ID_PLACEHOLDER,
    TRACKING_URL_PLACEHOLDER
]


# ---------------------------------------------------------------------------
# General helpers
# ---------------------------------------------------------------------------

def utc_timestamp():
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(UTC).isoformat()


def build_response(status_code, body):
    """Build an API Gateway-compatible JSON response."""
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps(body, default=str)
    }


def get_campaign_id(event):
    """
    Read campaignId from API Gateway path parameters
    or a direct Lambda test event.
    """
    path_parameters = event.get("pathParameters") or {}

    return (
        path_parameters.get("campaignId")
        or event.get("campaignId")
    )


def create_token_fingerprint(token):
    """
    Create a non-reversible token fingerprint for logging.
    """
    return hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()[:12]


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

def validate_api_base_url():
    """Validate the configured API Gateway base URL."""
    parsed_url = urlparse(API_BASE_URL)

    if parsed_url.scheme != "https":
        raise ValueError(
            "API_BASE_URL must use HTTPS"
        )

    if not parsed_url.netloc:
        raise ValueError(
            "API_BASE_URL must contain a valid hostname"
        )

    if parsed_url.query:
        raise ValueError(
            "API_BASE_URL must not contain a query string"
        )

    if parsed_url.fragment:
        raise ValueError(
            "API_BASE_URL must not contain a URL fragment"
        )


def validate_tracking_url(tracking_url):
    """Validate the generated tracking URL."""
    parsed_url = urlparse(tracking_url)

    if parsed_url.scheme != "https":
        raise ValueError(
            "Generated tracking URL must use HTTPS"
        )

    if not parsed_url.netloc:
        raise ValueError(
            "Generated tracking URL has no hostname"
        )

    if not parsed_url.path.startswith("/track/"):
        raise ValueError(
            "Generated tracking URL must use the /track/ path"
        )


def validate_template(template_html):
    """
    Validate the fixed HTML template.

    Expected link structure:

        {{TRACKING_URL}}Link text</a>

    Lambda replaces {{TRACKING_URL}} with a complete opening anchor.
    """
    missing_placeholders = [
        placeholder
        for placeholder in REQUIRED_PLACEHOLDERS
        if placeholder not in template_html
    ]

    if missing_placeholders:
        raise ValueError(
            "Missing placeholders: "
            + ", ".join(missing_placeholders)
        )

    tracking_count = template_html.count(
        TRACKING_URL_PLACEHOLDER
    )

    closing_anchor_count = template_html.lower().count(
        "</a>"
    )

    if tracking_count < 1:
        raise ValueError(
            "The template must contain at least one "
            "{{TRACKING_URL}} placeholder"
        )

    if closing_anchor_count < tracking_count:
        raise ValueError(
            "Each {{TRACKING_URL}} placeholder must be "
            "followed by a corresponding closing </a> tag"
        )


def build_tracking_anchor(tracking_url):
    """
    Build the complete opening anchor tag.

    String concatenation is used to make the generated HTML explicit.
    """
    safe_url = escape(
        tracking_url,
        quote=True
    )

    return (
        "<"
        + 'a href="'
        + safe_url
        + '"'
        + ' target="_blank"'
        + ' rel="noopener noreferrer"'
        + ' style="'
        + "display:inline-block;"
        + "padding:13px 22px;"
        + "color:#ffffff;"
        + "font-family:Arial,Helvetica,sans-serif;"
        + "font-size:14px;"
        + "font-weight:700;"
        + "line-height:18px;"
        + "text-decoration:none;"
        + '"'
        + ">"
    )


def personalize_template(
    template_html,
    user_name,
    campaign_id,
    tracking_url
):
    """
    Replace template placeholders with safe values.

    {{TRACKING_URL}} becomes the complete opening anchor tag.
    """
    safe_user_name = escape(
        user_name,
        quote=True
    )

    safe_campaign_id = escape(
        campaign_id,
        quote=True
    )

    tracking_anchor = build_tracking_anchor(
        tracking_url
    )

    personalized_html = (
        template_html
        .replace(
            USER_NAME_PLACEHOLDER,
            safe_user_name
        )
        .replace(
            CAMPAIGN_ID_PLACEHOLDER,
            safe_campaign_id
        )
        .replace(
            TRACKING_URL_PLACEHOLDER,
            tracking_anchor
        )
    )

    unresolved_placeholders = [
        placeholder
        for placeholder in REQUIRED_PLACEHOLDERS
        if placeholder in personalized_html
    ]

    if unresolved_placeholders:
        raise ValueError(
            "Unresolved placeholders: "
            + ", ".join(unresolved_placeholders)
        )

    safe_tracking_url = escape(
        tracking_url,
        quote=True
    )

    expected_href = (
        'href="' + safe_tracking_url + '"'
    )

    if expected_href not in personalized_html:
        raise ValueError(
            "Generated tracking href is missing "
            "from the personalized HTML"
        )

    opening_anchor_count = (
        personalized_html.lower().count("<a ")
    )

    closing_anchor_count = (
        personalized_html.lower().count("</a>")
    )

    if opening_anchor_count != closing_anchor_count:
        raise ValueError(
            "Personalized HTML has unmatched anchor tags. "
            f"Opening anchors: {opening_anchor_count}; "
            f"closing anchors: {closing_anchor_count}"
        )

    return personalized_html


# ---------------------------------------------------------------------------
# Inline email body (how the app saves campaigns)
# ---------------------------------------------------------------------------
#
# Campaigns created through the wizard store their HTML inline on the campaign
# record as `emailBody`, with a ready-made anchor whose href is a link
# placeholder. Unlike the legacy S3 template, the anchor is already present, so
# the phishing link placeholder is replaced with the tracking URL in place — no
# anchor is injected. The recipient-name placeholder is substituted too.

INLINE_LINK_PLACEHOLDERS = (
    "{{phishLink}}",
    "{{PHISH_LINK}}",
    "{{phishingLink}}",
    "{{trackingUrl}}",
    "{{TRACKING_URL}}",
)

INLINE_NAME_PLACEHOLDERS = (
    "{{userName}}",
    "{{USER_NAME}}",
    "{{UserName}}",
    "@UserName",
    "@userName",
)


def _replace_all(text, placeholders, value):
    """Replace every placeholder in `placeholders` with `value`."""
    for placeholder in placeholders:
        text = text.replace(placeholder, value)
    return text


def inline_link_present(email_body):
    """True if the inline body carries a link placeholder to track."""
    return isinstance(email_body, str) and any(
        placeholder in email_body
        for placeholder in INLINE_LINK_PLACEHOLDERS
    )


def render_inline_body(email_body, user_name, tracking_url):
    """
    Render an inline campaign `emailBody` for sending.

    The body must contain at least one link placeholder; it is replaced with
    the tracking URL (HTML-escaped for an href context). The recipient-name
    placeholder, if present, is replaced with the escaped name. No anchor tag
    is injected — the body already carries its own anchor.
    """
    if not isinstance(email_body, str) or not email_body.strip():
        raise ValueError("Campaign emailBody is empty")

    if not inline_link_present(email_body):
        raise ValueError(
            "Email body has no link placeholder; expected one of: "
            + ", ".join(INLINE_LINK_PLACEHOLDERS)
        )

    safe_url = escape(tracking_url, quote=True)
    safe_user_name = escape(user_name, quote=True)

    rendered_html = _replace_all(
        email_body,
        INLINE_LINK_PLACEHOLDERS,
        safe_url
    )

    rendered_html = _replace_all(
        rendered_html,
        INLINE_NAME_PLACEHOLDERS,
        safe_user_name
    )

    if safe_url not in rendered_html:
        raise ValueError(
            "Tracking URL is missing from the rendered email body"
        )

    return rendered_html


def render_subject(subject, user_name):
    """
    Substitute the recipient-name placeholder in a plain-text subject line.

    The subject is not HTML, so the raw name is used (no escaping).
    """
    if not isinstance(subject, str) or not subject.strip():
        return "Security Awareness Notification"

    return _replace_all(subject, INLINE_NAME_PLACEHOLDERS, user_name)


# ---------------------------------------------------------------------------
# Recipient resolution
# ---------------------------------------------------------------------------
#
# A campaign is sent to the members of its selected recipient list — the DL the
# user uploaded, which recipient-ingest parsed from S3 into the members table.
# A single chosen user, or (for a bare smoke test) the configured verified
# recipient, are the fallbacks. In the SES sandbox only verified addresses are
# actually delivered to; unverified ones are rejected per-recipient and recorded
# as failures, so uploading a real DL cannot blast real employees.

DEFAULT_RECIPIENT_NAME = "POC User"


def is_test_campaign(campaign):
    """The wizard's "test campaign" tick (a real boolean, or "true" as text)."""
    value = campaign.get("isTestCampaign")
    if isinstance(value, str):
        return value.strip().lower() == "true"
    return value is True


def uses_test_recipients(campaign):
    """
    A test campaign with its own email IDs (testRecipientEmails, written by the
    wizard's email step). Test campaigns saved before that field existed have
    none and keep going to their recipient list.
    """
    return is_test_campaign(campaign) and isinstance(
        campaign.get("testRecipientEmails"), list | tuple
    )


def recipients_for_test_campaign(campaign):
    """
    [{email, name}] for the addresses a test campaign's author added one by one
    (testRecipientEmails), blanks and repeats dropped.
    """
    raw = campaign.get("testRecipientEmails")
    if not isinstance(raw, list | tuple):
        return []
    recipients = []
    seen = set()
    for value in raw:
        email = str(value or "").strip()
        if "@" not in email or email.lower() in seen:
            continue
        seen.add(email.lower())
        recipients.append({"email": email, "name": DEFAULT_RECIPIENT_NAME})
    return recipients


def iter_list_members(list_id, limit=None):
    """{email, name} for each member of a recipient list, page by page (in
    the table's order, the same every time)."""
    query_kwargs = {"KeyConditionExpression": Key("userListId").eq(list_id)}
    if limit:
        query_kwargs["Limit"] = limit

    while True:
        response = list_members_table().query(**query_kwargs)
        for item in response.get("Items", []):
            email = item.get("email")
            if email:
                yield {
                    "email": email,
                    "name": item.get("userName") or DEFAULT_RECIPIENT_NAME,
                }
        last_key = response.get("LastEvaluatedKey")
        if not last_key or limit:
            break
        query_kwargs["ExclusiveStartKey"] = last_key


def query_list_members(list_id):
    """Return [{email, name}] for every member of a recipient list."""
    return list(iter_list_members(list_id))


def resolve_recipients(campaign):
    """
    Decide who a campaign is sent to.

    A test campaign goes only to the email IDs added to it one by one, never
    to a recipient list or the fallbacks below (none added: no recipients);
    one saved before it had its own email IDs keeps its list.
    Otherwise, priority: the selected recipient list's members -> a single
    chosen user -> the configured verified recipient (a bare smoke test with
    no audience).
    Raises ValueError when a list is selected but the members table is not
    configured, so the caller returns 400 before locking the campaign.
    """
    if uses_test_recipients(campaign):
        return recipients_for_test_campaign(campaign)

    list_id = campaign.get("selectedListId")
    single_email = campaign.get("selectedSingleUserEmail")

    if list_id:
        if list_members_table() is None:
            raise ValueError(
                "USER_LIST_MEMBERS_TABLE is not configured; "
                "cannot resolve the recipient list"
            )
        return query_list_members(list_id)

    if single_email:
        return [{"email": single_email, "name": DEFAULT_RECIPIENT_NAME}]

    return [{"email": SES_RECIPIENT_EMAIL, "name": DEFAULT_RECIPIENT_NAME}]


def iter_recipients(campaign):
    """resolve_recipients, without holding a whole list in memory."""
    list_id = campaign.get("selectedListId")
    if list_id and not uses_test_recipients(campaign):
        if list_members_table() is None:
            raise ValueError(
                "USER_LIST_MEMBERS_TABLE is not configured; "
                "cannot resolve the recipient list"
            )
        return iter_list_members(list_id)
    return iter(resolve_recipients(campaign))


def has_recipients(campaign):
    """True when the campaign has anyone to send to (reads one member of a list)."""
    list_id = campaign.get("selectedListId")
    if list_id and not uses_test_recipients(campaign):
        if list_members_table() is None:
            raise ValueError(
                "USER_LIST_MEMBERS_TABLE is not configured; "
                "cannot resolve the recipient list"
            )
        return any(True for _ in iter_list_members(list_id, limit=1))
    return bool(resolve_recipients(campaign))


# ---------------------------------------------------------------------------
# Failure-state helpers
# ---------------------------------------------------------------------------

def mark_campaign_failed(campaign_id, reason):
    """Mark the campaign as SEND_FAILED."""
    failed_at = utc_timestamp()

    try:
        campaigns_tbl().update_item(
            Key={
                "campaignId": campaign_id
            },
            UpdateExpression=(
                "SET #status = :failed, "
                "failureReason = :reason, "
                "failedAt = :failedAt, "
                "updatedAt = :failedAt"
            ),
            ExpressionAttributeNames={
                "#status": "status"
            },
            ExpressionAttributeValues={
                ":failed": "SEND_FAILED",
                ":reason": reason[:500],
                ":failedAt": failed_at
            }
        )

    except Exception as update_error:
        print(
            json.dumps(
                {
                    "message": (
                        "Unable to record campaign failure"
                    ),
                    "campaignId": campaign_id,
                    "errorType": (
                        type(update_error).__name__
                    )
                }
            )
        )


def mark_recipient_failed(
    campaign_id,
    recipient_id,
    reason,
    email=None
):
    """Mark a recipient as SEND_FAILED."""
    failed_at = utc_timestamp()

    try:
        outcomes_tbl().update_item(
            Key=result_key(campaign_id, recipient_id, email),
            UpdateExpression=(
                "SET sendStatus = :failed, "
                "failureReason = :reason, "
                "failedAt = :failedAt, "
                "updatedAt = :failedAt"
            ),
            ExpressionAttributeValues={
                ":failed": "SEND_FAILED",
                ":reason": reason[:500],
                ":failedAt": failed_at
            }
        )

    except Exception as update_error:
        print(
            json.dumps(
                {
                    "message": (
                        "Unable to record recipient failure"
                    ),
                    "campaignId": campaign_id,
                    "recipientId": recipient_id,
                    "errorType": (
                        type(update_error).__name__
                    )
                }
            )
        )


# ---------------------------------------------------------------------------
# Composing one email (both ways of sending)
# ---------------------------------------------------------------------------

def compose(content, campaign_id, recipient_name, tracking_url):
    """The SES Message for one person. `content` is {templateHtml | emailBody,
    rawSubject}. Raises ValueError for a body that can't be sent."""
    if content.get("templateHtml") is not None:
        html = personalize_template(
            template_html=content["templateHtml"],
            user_name=recipient_name,
            campaign_id=campaign_id,
            tracking_url=tracking_url,
        )
    else:
        html = render_inline_body(
            email_body=content["emailBody"],
            user_name=recipient_name,
            tracking_url=tracking_url,
        )
    text = (
        "Security Awareness POC notification.\n\n"
        f"Hello {recipient_name},\n\n"
        f"Campaign reference: {campaign_id}\n\n"
        "Open the security notice:\n"
        f"{tracking_url}"
    )
    return {
        "Subject": {"Data": render_subject(content["rawSubject"], recipient_name), "Charset": "UTF-8"},
        "Body": {
            "Html": {"Data": html, "Charset": "UTF-8"},
            "Text": {"Data": text, "Charset": "UTF-8"},
        },
    }


def raw_subject_of(campaign):
    return campaign.get("emailSubject") or campaign.get("subject") or "Security Awareness Notification"


def new_tracking_link():
    """(token, its fingerprint, the tracking URL) for one person."""
    token = secrets.token_urlsafe(32)
    url = f"{API_BASE_URL}/track/{quote(token, safe='')}"
    validate_tracking_url(url)
    return token, create_token_fingerprint(token), url


# ---------------------------------------------------------------------------
# Sending through the queue (phase 3)
# ---------------------------------------------------------------------------
#
# 1. The request (POST /campaigns/{id}/send, or campaign-scheduler) checks the
#    campaign as before, locks it APPROVED -> SENDING with zeroed counters and
#    hands a `fanout` job to this function (a new run, not waited for): the
#    answer is 202 at once, whatever the list's size.
# 2. The fan-out run reads the audience page by page and puts it on the queue
#    in numbered chunks of SEND_CHUNK_SIZE, then records how many (sendChunks).
#    A retried fan-out puts the same chunks again; that is harmless (3).
# 3. send-worker (this code's send_worker_handler, a Lambda per chunk, at most
#    a few at once) emails each person at SEND_RATE_PER_SECOND. A person's
#    recipientId comes from the campaign and their address, so a chunk that
#    is retried (SES throttling, a time-out) skips who it already emailed and
#    re-sends a half-done one with the same link. Each chunk is counted on
#    the campaign once (doneChunks).
# 4. Whichever finishes last (the fan-out or a chunk) marks the campaign SENT
#    (anyone emailed) or SEND_FAILED (nobody), only while it is SENDING.

# SES answers that mean "not now": the chunk is tried again later.
RETRY_LATER_CODES = frozenset({
    "Throttling", "ThrottlingException", "TooManyRequestsException",
    "ServiceUnavailable", "InternalFailure", "RequestTimeout",
})
# Leave this much of a worker's run to record what it did.
WORKER_RESERVE_MS = 20000


class RetryLater(Exception):
    """This chunk can't be finished now; SQS hands it out again later."""


def log(context, message, **fields):
    print(json.dumps({"message": message, "requestId": getattr(context, "aws_request_id", None), **fields}))


def recipient_id_for(campaign_id, email):
    """The same id for the same person in the same campaign, every time."""
    digest = hashlib.sha256(f"{campaign_id}|{email.strip().lower()}".encode()).hexdigest()
    return f"REC-{digest[:32]}"


def start_queued_send(campaign_id, campaign, context):
    """Lock the campaign and hand the fan-out to a new run. 202."""
    if not has_recipients(campaign):
        return refuse_send(
            campaign_id,
            "Campaign has no recipients. Attach a recipient list or a single user "
            "(for a test campaign, add test email IDs) before sending.",
        )
    now = utc_timestamp()
    # A concurrent change raises ConditionalCheckFailedException: 409 (outer handler).
    campaigns_tbl().update_item(
        Key={"campaignId": campaign_id},
        UpdateExpression=(
            "SET #status = :sending, sendingStartedAt = :now, updatedAt = :now, sendMode = :queue, "
            "sentCount = :zero, failedCount = :zero, chunksDone = :zero "
            "REMOVE sendChunks, doneChunks, firstFailureReason, lastSesMessageId"
        ),
        ConditionExpression="#status = :approved",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":sending": "SENDING", ":approved": "APPROVED", ":now": now,
                                   ":queue": "QUEUE", ":zero": 0},
    )
    try:
        lambda_client.invoke(
            # as invoked (its alias, once it has one), so a rollback holds for the fan-out
            FunctionName=(getattr(context, "invoked_function_arn", None) or getattr(context, "function_name", None)
                          or os.environ["AWS_LAMBDA_FUNCTION_NAME"]),
            InvocationType="Event",
            Payload=json.dumps({"fanout": {"campaignId": campaign_id}}).encode(),
        )
    except Exception as error:
        mark_campaign_failed(campaign_id, f"The send could not be started: {type(error).__name__}")
        raise
    log(context, "Campaign send queued", campaignId=campaign_id)
    return build_response(202, {
        "message": "Campaign send started",
        "campaignId": campaign_id,
        "campaignStatus": "SENDING",
    })


def put_chunks(entries):
    """Up to 10 chunks on the queue; any SQS refuses are tried once more."""
    response = sqs_client.send_message_batch(QueueUrl=SEND_QUEUE_URL, Entries=entries)
    failed = {f["Id"] for f in response.get("Failed", [])}
    if failed:
        retry = [e for e in entries if e["Id"] in failed]
        response = sqs_client.send_message_batch(QueueUrl=SEND_QUEUE_URL, Entries=retry)
        if response.get("Failed"):
            raise RuntimeError(f"{len(response['Failed'])} chunks could not be queued")


def fan_out(campaign_id, context):
    """Put the campaign's audience on the queue in numbered chunks."""
    campaign = campaigns_tbl().get_item(Key={"campaignId": campaign_id}).get("Item")
    if not campaign or campaign.get("status") != "SENDING":
        log(context, "Fan-out skipped: campaign is not sending", campaignId=campaign_id)
        return {"chunks": 0, "skipped": True}
    source = sender_for(campaign)
    chunks, people, chunk, entries = 0, 0, [], []

    def close_chunk():
        nonlocal chunks, chunk
        body = {"campaignId": campaign_id, "chunk": chunks, "source": source, "recipients": chunk}
        entries.append({"Id": str(chunks), "MessageBody": json.dumps(body)})
        chunks += 1
        chunk = []
        if len(entries) == 10:
            put_chunks(entries)
            entries.clear()

    for recipient in iter_recipients(campaign):
        chunk.append({"email": recipient["email"], "name": recipient.get("name") or DEFAULT_RECIPIENT_NAME})
        people += 1
        if len(chunk) == SEND_CHUNK_SIZE:
            close_chunk()
    if chunk:
        close_chunk()
    if entries:
        put_chunks(entries)

    updated = campaigns_tbl().update_item(
        Key={"campaignId": campaign_id},
        UpdateExpression="SET sendChunks = :n, updatedAt = :now",
        ConditionExpression="#status = :sending",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":n": chunks, ":now": utc_timestamp(), ":sending": "SENDING"},
        ReturnValues="ALL_NEW",
    )["Attributes"]
    log(context, "Campaign fanned out", campaignId=campaign_id, chunks=chunks, recipients=people)
    finish_if_done(updated, context)
    return {"chunks": chunks, "recipients": people}


def content_of(campaign):
    """What every email of the campaign is made from (validated once)."""
    bucket, key = campaign.get("templateBucket"), campaign.get("templateKey")
    if bucket and key:
        html = s3_client.get_object(Bucket=bucket, Key=key)["Body"].read().decode("utf-8")
        validate_template(html)
        return {"templateHtml": html, "rawSubject": raw_subject_of(campaign)}
    body = campaign.get("emailBody")
    if not (isinstance(body, str) and body.strip()) or not inline_link_present(body):
        raise ValueError("Campaign has no email body with a link placeholder")
    return {"templateHtml": None, "emailBody": body, "rawSubject": raw_subject_of(campaign)}


def release_claim(campaign_id, recipient_id, email=None):
    """Give the person back (SES said not now): the retry may email them at once.
    Best effort: if this fails, the claim simply runs out by itself."""
    try:
        outcomes_tbl().update_item(
            Key=result_key(campaign_id, recipient_id, email),
            UpdateExpression="SET claimUntil = :zero",
            ConditionExpression="sendStatus = :pending",
            ExpressionAttributeValues={":zero": 0, ":pending": "PENDING"},
        )
    except ClientError:
        pass


def deliver(campaign_id, content, source, recipient, pace):
    """Email one person once. ("sent", sesMessageId) or ("failed", reason).
    Raises RetryLater when SES says not now."""
    email = recipient["email"]
    name = recipient.get("name") or DEFAULT_RECIPIENT_NAME
    recipient_id = recipient_id_for(campaign_id, email)
    token, fingerprint, tracking_url = new_tracking_link()
    created_at = utc_timestamp()
    try:
        outcomes_tbl().put_item(
            Item={
                "campaignId": campaign_id,
                "recipientId": recipient_id,
                "recipientName": name,
                "recipientEmail": email,
                "trackingToken": token,
                "trackingUrl": tracking_url,
                "tokenFingerprint": fingerprint,
                "sendStatus": "PENDING",
                "claimUntil": int(time.time()) + CLAIM_SECONDS,
                "createdAt": created_at,
                "updatedAt": created_at,
            },
            ConditionExpression="attribute_not_exists(recipientId)",
        )
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        # an earlier try of this chunk got here first
        row = outcomes_tbl().get_item(Key=result_key(campaign_id, recipient_id, email),
                                      ConsistentRead=True)["Item"]
        if row.get("sendStatus") == "SENT":
            return "sent", row.get("sesMessageId")
        if row.get("sendStatus") == "SEND_FAILED":
            return "failed", row.get("failureReason") or "SEND_FAILED"
        # PENDING: another worker may be emailing this very person right now (a
        # queue can hand one chunk to two workers). Take the row over only when
        # its claim has run out (that worker died); otherwise hand the chunk back,
        # and the retry finds the person SENT.
        now = int(time.time())
        try:
            outcomes_tbl().update_item(
                Key=result_key(campaign_id, recipient_id, email),
                UpdateExpression="SET claimUntil = :until",
                ConditionExpression="sendStatus = :pending AND (attribute_not_exists(claimUntil) OR claimUntil < :now)",
                ExpressionAttributeValues={":until": now + CLAIM_SECONDS, ":now": now, ":pending": "PENDING"},
            )
        except ClientError as claim_error:
            if claim_error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
            raise RetryLater("claimed") from claim_error
        tracking_url = row["trackingUrl"]  # it is ours now: send it, with the link it already has

    try:
        message = compose(content, campaign_id, name, tracking_url)
    except ValueError as error:
        mark_recipient_failed(campaign_id, recipient_id, str(error), email)
        return "failed", str(error)[:200]

    pace()
    try:
        response = ses_client.send_email(Source=source, Destination={"ToAddresses": [email]}, Message=message)
    except ClientError as error:
        code = error.response.get("Error", {}).get("Code", "AWSClientError")
        if code in RETRY_LATER_CODES:
            release_claim(campaign_id, recipient_id, email)
            raise RetryLater(code) from error
        mark_recipient_failed(campaign_id, recipient_id, code, email)
        return "failed", code
    except BotoCoreError as error:
        release_claim(campaign_id, recipient_id, email)
        raise RetryLater(type(error).__name__) from error

    message_id = response["MessageId"]
    sent_at = utc_timestamp()
    outcomes_tbl().update_item(
        Key=result_key(campaign_id, recipient_id, email),
        UpdateExpression=("SET sendStatus = :sent, sentAt = :sentAt, sesMessageId = :messageId, "
                          "updatedAt = :sentAt REMOVE failureReason, failedAt, claimUntil"),
        ExpressionAttributeValues={":sent": "SENT", ":sentAt": sent_at, ":messageId": message_id},
    )
    return "sent", message_id


def pacer(rate):
    """A function that waits so calls come at most `rate` a second."""
    gap, last = 1.0 / rate, [0.0]

    def pace():
        wait = last[0] + gap - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        last[0] = time.monotonic()
    return pace


def time_left(context):
    getter = getattr(context, "get_remaining_time_in_millis", None)
    return getter() if getter else 10**9


def send_chunk(job, context):
    """Email one chunk and count it on the campaign (once)."""
    campaign_id, number = job["campaignId"], int(job["chunk"])
    campaign = campaigns_tbl().get_item(Key={"campaignId": campaign_id}).get("Item")
    if not campaign or campaign.get("status") != "SENDING":
        log(context, "Chunk dropped: campaign is not sending", campaignId=campaign_id, chunk=number)
        return
    content = content_of(campaign)
    pace = pacer(SEND_RATE_PER_SECOND)
    sent = failed = 0
    last_message_id = first_failure = None
    for recipient in job["recipients"]:
        if time_left(context) < WORKER_RESERVE_MS:
            raise RetryLater("time")  # the rest next time; who was emailed is skipped then
        outcome, detail = deliver(campaign_id, content, job["source"], recipient, pace)
        if outcome == "sent":
            sent += 1
            last_message_id = detail or last_message_id
        else:
            failed += 1
            first_failure = first_failure or detail

    sets = ["updatedAt = :now"]
    values = {":s": sent, ":f": failed, ":one": 1, ":cs": {str(number)}, ":c": str(number),
              ":now": utc_timestamp(), ":sending": "SENDING"}
    if last_message_id:
        sets.append("lastSesMessageId = :m")
        values[":m"] = last_message_id
    if first_failure:
        sets.append("firstFailureReason = if_not_exists(firstFailureReason, :r)")
        values[":r"] = str(first_failure)[:500]
    try:
        updated = campaigns_tbl().update_item(
            Key={"campaignId": campaign_id},
            UpdateExpression="ADD sentCount :s, failedCount :f, chunksDone :one, doneChunks :cs SET " + ", ".join(sets),
            ConditionExpression="#status = :sending AND (attribute_not_exists(doneChunks) OR NOT contains(doneChunks, :c))",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        log(context, "Chunk already counted", campaignId=campaign_id, chunk=number)
        return
    log(context, "Chunk sent", campaignId=campaign_id, chunk=number, sentCount=sent, failedCount=failed)
    finish_if_done(updated, context)


def finish_if_done(campaign, context):
    """SENT (anyone emailed) or SEND_FAILED (nobody) once every chunk is in."""
    if campaign.get("status") != "SENDING" or campaign.get("sendChunks") is None:
        return
    if int(campaign.get("chunksDone") or 0) < int(campaign["sendChunks"]):
        return
    campaign_id, now = campaign["campaignId"], utc_timestamp()
    sent, failed = int(campaign.get("sentCount") or 0), int(campaign.get("failedCount") or 0)
    if sent:
        update = ("SET #status = :done, sentAt = :now, recipientCount = :sent, updatedAt = :now"
                  + (", sesMessageId = :m" if campaign.get("lastSesMessageId") else "")
                  + " REMOVE doneChunks, failureReason, failedAt")
        values = {":done": "SENT", ":now": now, ":sent": sent, ":sending": "SENDING"}
        if campaign.get("lastSesMessageId"):
            values[":m"] = campaign["lastSesMessageId"]
    else:
        update = ("SET #status = :done, failureReason = :reason, failedAt = :now, updatedAt = :now "
                  "REMOVE doneChunks")
        values = {":done": "SEND_FAILED", ":now": now, ":sending": "SENDING",
                  ":reason": str(campaign.get("firstFailureReason") or "No recipients could be emailed")[:500]}
    try:
        campaigns_tbl().update_item(
            Key={"campaignId": campaign_id},
            UpdateExpression=update,
            ConditionExpression="#status = :sending",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues=values,
        )
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        return  # the other finisher got there first
    log(context, "Campaign send complete", campaignId=campaign_id, campaignStatus=values[":done"],
        sentCount=sent, failedCount=failed)


def send_worker_handler(event, context):
    """send-worker: one chunk per message (SQS); a chunk that can't finish
    now is handed back to the queue and tried again later."""
    failures = []
    for record in event.get("Records", []):
        try:
            send_chunk(json.loads(record["body"]), context)
        except RetryLater as why:
            log(context, "Chunk will be retried", reason=str(why))
            failures.append({"itemIdentifier": record["messageId"]})
        except Exception as error:
            log(context, "Chunk failed", errorType=type(error).__name__)
            failures.append({"itemIdentifier": record["messageId"]})
    return {"batchItemFailures": failures}


# ---------------------------------------------------------------------------
# Main Lambda handler
# ---------------------------------------------------------------------------

def ses_verified(address):
    """True when SES has `address` as a verified identity. Any failure to
    ask (e.g. the role lacks ses:GetIdentityVerificationAttributes) is False,
    so the send falls back to SES_SENDER_EMAIL rather than failing."""
    try:
        attrs = ses_client.get_identity_verification_attributes(Identities=[address])
    except (BotoCoreError, ClientError):
        return False
    status = attrs.get("VerificationAttributes", {}).get(address, {}).get("VerificationStatus")
    return status == "Success"


def sender_for(campaign):
    """
    The From address for a campaign: its chosen sender (with its display name)
    when that address is in SES_ALLOWED_SENDERS or is verified in SES (Email
    IDs & Domains asks SES to verify each address added there), else
    SES_SENDER_EMAIL.
    """
    chosen = str(campaign.get("senderEmailId") or "").strip()
    if not chosen:
        return SES_SENDER_EMAIL
    if chosen.lower() not in SES_ALLOWED_SENDERS and not ses_verified(chosen):
        return SES_SENDER_EMAIL
    name = str(campaign.get("senderName") or "").strip()
    return formataddr((name, chosen)) if name else chosen



def refuse_send(campaign_id, message):
    """
    The campaign can't be sent as it is (no email body, no link placeholder,
    no recipients). Mark it SEND_FAILED with the reason, only while it is
    still APPROVED, and answer 400. Leaving it APPROVED made it look scheduled
    for ever once its start passed, with nothing able to move it; as
    SEND_FAILED its author sees why and can reinvoke it to a draft and fix it.
    """
    failed_at = utc_timestamp()
    try:
        campaigns_tbl().update_item(
            Key={"campaignId": campaign_id},
            UpdateExpression=(
                "SET #status = :failed, failureReason = :reason, "
                "failedAt = :failedAt, updatedAt = :failedAt"
            ),
            ConditionExpression="#status = :approved",
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":failed": "SEND_FAILED",
                ":approved": "APPROVED",
                ":reason": message[:500],
                ":failedAt": failed_at,
            },
        )
        status = "SEND_FAILED"
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        status = None  # changed meanwhile (cancelled, sent): left as it is
    print(json.dumps({"message": "Campaign cannot be sent", "campaignId": campaign_id, "reason": message[:200]}))
    body = {"message": message, "campaignId": campaign_id}
    if status:
        body["campaignStatus"] = status
    return build_response(400, body)


def lambda_handler(event, context):
    """Send one recipient-specific tracked POC email."""
    # the second half of a queued send: put the audience on the queue
    if isinstance(event, dict) and "fanout" in event:
        return fan_out(event["fanout"]["campaignId"], context)

    campaign_id = get_campaign_id(event)

    recipient_id = None
    recipient_email = None
    send_started = False

    if not campaign_id:
        return build_response(
            400,
            {
                "message": "campaignId is required"
            }
        )

    try:
        validate_api_base_url()

        # Load campaign.
        campaign_response = campaigns_tbl().get_item(
            Key={
                "campaignId": campaign_id
            }
        )

        campaign = campaign_response.get("Item")

        if campaign is None:
            return build_response(
                404,
                {
                    "message": "Campaign not found",
                    "campaignId": campaign_id
                }
            )

        current_status = campaign.get("status")

        if current_status != "APPROVED":
            return build_response(
                409,
                {
                    "message": (
                        "Only APPROVED campaigns can be sent"
                    ),
                    "campaignId": campaign_id,
                    "currentStatus": current_status
                }
            )

        email_body = campaign.get("emailBody")

        template_bucket = campaign.get(
            "templateBucket"
        )

        template_key = campaign.get(
            "templateKey"
        )

        # A send needs either the inline emailBody (how the wizard saves
        # campaigns) or a legacy S3 template. Inline bodies are preferred;
        # the S3 path stays for templates created before inline bodies.
        has_s3_template = bool(template_bucket and template_key)

        has_inline_body = (
            isinstance(email_body, str)
            and email_body.strip() != ""
        )

        if not has_s3_template and not has_inline_body:
            return refuse_send(campaign_id, "Campaign has no email body or template to send")

        template_html = None

        if has_s3_template:
            # Load and validate the template BEFORE locking the campaign.
            template_response = s3_client.get_object(
                Bucket=template_bucket,
                Key=template_key
            )

            template_html = (
                template_response["Body"]
                .read()
                .decode("utf-8")
            )

            validate_template(template_html)

        # Pre-validate the inline body once, before locking, so a malformed
        # body fails with 400 rather than leaving the campaign stuck in SENDING.
        if has_inline_body and not inline_link_present(email_body):
            return refuse_send(
                campaign_id,
                "Email body has no link placeholder; expected one of: " + ", ".join(INLINE_LINK_PLACEHOLDERS),
            )

        # Resolve who to send to: a test campaign's own email IDs, else the
        # selected recipient list's members (the uploaded DL), a single chosen
        # user, or the configured verified recipient. A missing members table
        # for a list-based campaign raises ValueError -> 400 below, before
        # anything is locked.
        if SEND_QUEUE_URL:
            return start_queued_send(campaign_id, campaign, context)

        recipients = resolve_recipients(campaign)
        source_address = sender_for(campaign)

        if not recipients:
            return refuse_send(
                campaign_id,
                "Campaign has no recipients. Attach a recipient list or a single user "
                "(for a test campaign, add test email IDs) before sending.",
            )

        raw_subject = (
            campaign.get("emailSubject")
            or campaign.get("subject")
            or "Security Awareness Notification"
        )

        # Lock the campaign once, before any send (optimistic APPROVED ->
        # SENDING). A concurrent change raises ConditionalCheckFailedException,
        # handled as a 409 by the outer ClientError branch.
        sending_at = utc_timestamp()

        campaigns_tbl().update_item(
            Key={
                "campaignId": campaign_id
            },
            UpdateExpression=(
                "SET #status = :sending, "
                "sendingStartedAt = :sendingAt, "
                "updatedAt = :sendingAt"
            ),
            ConditionExpression="#status = :approved",
            ExpressionAttributeNames={
                "#status": "status"
            },
            ExpressionAttributeValues={
                ":approved": "APPROVED",
                ":sending": "SENDING",
                ":sendingAt": sending_at
            }
        )

        send_started = True

        sent = []
        failed = []

        for recipient in recipients:
            recipient_email = recipient["email"]
            recipient_name = recipient.get("name") or "POC User"

            # Fresh recipient id + tracking token per recipient.
            recipient_id = f"REC-{uuid.uuid4().hex}"
            tracking_token = secrets.token_urlsafe(32)
            token_fingerprint = create_token_fingerprint(tracking_token)
            encoded_tracking_token = quote(tracking_token, safe="")
            tracking_url = (
                f"{API_BASE_URL}/track/{encoded_tracking_token}"
            )

            try:
                validate_tracking_url(tracking_url)

                if has_s3_template:
                    personalized_html = personalize_template(
                        template_html=template_html,
                        user_name=recipient_name,
                        campaign_id=campaign_id,
                        tracking_url=tracking_url
                    )
                else:
                    personalized_html = render_inline_body(
                        email_body=email_body,
                        user_name=recipient_name,
                        tracking_url=tracking_url
                    )

                subject = render_subject(raw_subject, recipient_name)
                created_at = utc_timestamp()

                # Store the recipient before sending.
                outcomes_tbl().put_item(
                    Item={
                        "campaignId": campaign_id,
                        "recipientId": recipient_id,
                        "recipientName": recipient_name,
                        "recipientEmail": recipient_email,
                        "trackingToken": tracking_token,
                        "trackingUrl": tracking_url,
                        "tokenFingerprint": token_fingerprint,
                        "sendStatus": "PENDING",
                        "createdAt": created_at,
                        "updatedAt": created_at
                    },
                    ConditionExpression=(
                        "attribute_not_exists(campaignId) "
                        "AND attribute_not_exists(recipientId)"
                    )
                )

                print(
                    json.dumps(
                        {
                            "message": "Prepared tracked email",
                            "campaignId": campaign_id,
                            "recipientId": recipient_id,
                            "tokenFingerprint": token_fingerprint,
                            "trackingUrlPresentInHtml": (
                                tracking_url in personalized_html
                            ),
                            "requestId": context.aws_request_id
                        }
                    )
                )

                # Send the email through SES.
                ses_response = ses_client.send_email(
                    Source=source_address,
                    Destination={
                        "ToAddresses": [recipient_email]
                    },
                    Message={
                        "Subject": {
                            "Data": subject,
                            "Charset": "UTF-8"
                        },
                        "Body": {
                            "Html": {
                                "Data": personalized_html,
                                "Charset": "UTF-8"
                            },
                            "Text": {
                                "Data": (
                                    "Security Awareness POC "
                                    "notification.\n\n"
                                    f"Hello {recipient_name},\n\n"
                                    f"Campaign reference: "
                                    f"{campaign_id}\n\n"
                                    "Open the security notice:\n"
                                    f"{tracking_url}"
                                ),
                                "Charset": "UTF-8"
                            }
                        }
                    }
                )

                message_id = ses_response["MessageId"]
                sent_at = utc_timestamp()

                # Mark the recipient as SENT.
                outcomes_tbl().update_item(
                    Key=result_key(campaign_id, recipient_id, recipient_email),
                    UpdateExpression=(
                        "SET sendStatus = :sent, "
                        "sentAt = :sentAt, "
                        "sesMessageId = :messageId, "
                        "updatedAt = :sentAt "
                        "REMOVE failureReason, failedAt"
                    ),
                    ExpressionAttributeValues={
                        ":sent": "SENT",
                        ":sentAt": sent_at,
                        ":messageId": message_id
                    }
                )

                sent.append(
                    {
                        "recipientId": recipient_id,
                        "email": recipient_email,
                        "sesMessageId": message_id
                    }
                )

                print(
                    json.dumps(
                        {
                            "message": "Tracked campaign email sent",
                            "campaignId": campaign_id,
                            "recipientId": recipient_id,
                            "tokenFingerprint": token_fingerprint,
                            "sesMessageId": message_id,
                            "requestId": context.aws_request_id
                        }
                    )
                )

            except ClientError as recipient_error:
                # One recipient failing (e.g. the SES sandbox rejecting an
                # unverified address) must not abort the whole campaign.
                error_code = recipient_error.response.get(
                    "Error", {}
                ).get("Code", "AWSClientError")

                # The recipient row may not exist if the put itself failed.
                mark_recipient_failed(campaign_id, recipient_id, error_code, recipient_email)
                failed.append(
                    {
                        "recipientId": recipient_id,
                        "email": recipient_email,
                        "reason": error_code
                    }
                )

                print(
                    json.dumps(
                        {
                            "message": "Recipient send failed",
                            "campaignId": campaign_id,
                            "recipientId": recipient_id,
                            "errorCode": error_code,
                            "requestId": context.aws_request_id
                        }
                    )
                )

            except ValueError as recipient_error:
                reason = str(recipient_error)
                mark_recipient_failed(campaign_id, recipient_id, reason, recipient_email)
                failed.append(
                    {
                        "recipientId": recipient_id,
                        "email": recipient_email,
                        "reason": reason
                    }
                )

        sent_count = len(sent)
        failed_count = len(failed)
        completed_at = utc_timestamp()

        if sent_count > 0:
            # At least one delivered -> the campaign counts as SENT.
            last_message_id = sent[-1]["sesMessageId"]

            campaigns_tbl().update_item(
                Key={
                    "campaignId": campaign_id
                },
                UpdateExpression=(
                    "SET #status = :sent, "
                    "sentAt = :sentAt, "
                    "sesMessageId = :messageId, "
                    "recipientCount = :recipientCount, "
                    "failedCount = :failedCount, "
                    "updatedAt = :sentAt "
                    "REMOVE failureReason, failedAt"
                ),
                ConditionExpression="#status = :sending",
                ExpressionAttributeNames={
                    "#status": "status"
                },
                ExpressionAttributeValues={
                    ":sending": "SENDING",
                    ":sent": "SENT",
                    ":sentAt": completed_at,
                    ":messageId": last_message_id,
                    ":recipientCount": sent_count,
                    ":failedCount": failed_count
                }
            )

            status_label = "SENT"
            http_status = 200
        else:
            # Nobody could be emailed (e.g. every address unverified in the
            # sandbox). Record the campaign as failed with the first reason.
            reason = (
                failed[0]["reason"]
                if failed
                else "No recipients could be emailed"
            )
            mark_campaign_failed(campaign_id, reason)
            status_label = "FAILED"
            http_status = 502

        print(
            json.dumps(
                {
                    "message": "Campaign send complete",
                    "campaignId": campaign_id,
                    "sentCount": sent_count,
                    "failedCount": failed_count,
                    "campaignStatus": status_label,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            http_status,
            {
                "message": (
                    f"Campaign send complete: {sent_count} sent, "
                    f"{failed_count} failed"
                ),
                "campaignId": campaign_id,
                "campaignStatus": status_label,
                "sentCount": sent_count,
                "failedCount": failed_count,
                "sent": sent,
                "failed": failed
            }
        )

    except ValueError as error:
        failure_reason = str(error)

        if recipient_id and send_started:
            mark_recipient_failed(
                campaign_id,
                recipient_id,
                failure_reason,
                recipient_email
            )

        if send_started:
            mark_campaign_failed(
                campaign_id,
                failure_reason
            )

        print(
            json.dumps(
                {
                    "message": "Email validation failed",
                    "campaignId": campaign_id,
                    "failureReason": failure_reason,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            400,
            {
                "message": failure_reason,
                "campaignId": campaign_id
            }
        )

    except ClientError as error:
        error_details = error.response.get(
            "Error",
            {}
        )

        error_code = error_details.get(
            "Code",
            "AWSClientError"
        )

        error_message = error_details.get(
            "Message",
            "AWS service operation failed"
        )

        if error_code == "ConditionalCheckFailedException":
            return build_response(
                409,
                {
                    "message": (
                        "Campaign is no longer "
                        "available for sending"
                    ),
                    "campaignId": campaign_id
                }
            )

        failure_reason = (
            f"{error_code}: {error_message}"
        )

        if recipient_id and send_started:
            mark_recipient_failed(
                campaign_id,
                recipient_id,
                failure_reason,
                recipient_email
            )

        if send_started:
            mark_campaign_failed(
                campaign_id,
                failure_reason
            )

        print(
            json.dumps(
                {
                    "message": (
                        "Tracked email operation failed"
                    ),
                    "campaignId": campaign_id,
                    "errorCode": error_code,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            500,
            {
                "message": (
                    "Unable to send tracked campaign email"
                ),
                "campaignId": campaign_id,
                "errorCode": error_code,
                "requestId": context.aws_request_id
            }
        )

    except Exception as error:
        failure_reason = (
            f"Unexpected error: "
            f"{type(error).__name__}"
        )

        if recipient_id and send_started:
            mark_recipient_failed(
                campaign_id,
                recipient_id,
                failure_reason,
                recipient_email
            )

        if send_started:
            mark_campaign_failed(
                campaign_id,
                failure_reason
            )

        print(
            json.dumps(
                {
                    "message": (
                        "Unexpected tracked sender error"
                    ),
                    "campaignId": campaign_id,
                    "errorType": (
                        type(error).__name__
                    ),
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            500,
            {
                "message": (
                    "An unexpected error occurred"
                ),
                "campaignId": campaign_id,
                "requestId": context.aws_request_id
            }
        )
