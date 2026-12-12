"""
announcement-sender: emails an approved announcement roll-out to its people.

campaign-scheduler invokes it (asynchronously, {"announcementId": ...}) when
an APPROVED roll-out's start has come. It:

1. moves the roll-out APPROVED -> SENDING with a conditional write, so it is
   sent once however many times it is invoked;
2. works out who gets it: a test announcement goes only to its one chosen
   person (selectedSingleUserEmail) or to ANNOUNCEMENT_TEST_RECIPIENT, never
   to a list; otherwise the members of its recipient list (user-list-members
   by selectedListId), or its one chosen person;
3. for each person, stores a row in recipients (campaignId = the roll-out's
   id, a random token for its "I've read this" button, which opens
   GET /ack/{token} on the tracking Lambda), sends the email through SES, and
   marks the row SENT or FAILED with the SES error code. The button is the
   body's own On-Click links ({{ackLink}}, set in the editor), each made this
   person's address; a body saved before those existed gets a fixed one. The
   row starts acknowledged = "Not Yet", with the roll-out's end (ackClosesAt)
   and the training paths its links may assign (ackPaths). When the roll-out
   attaches a training path (training = "Yes"), the row also carries it
   (ackTrainingPath), whether it is Mandatory (ackTrainingMandatory) and when
   it expires: a date (ackTrainingExpiresAt) or days after acknowledging
   (ackTrainingDays). Tracking reads these when the person acknowledges;
4. ends the roll-out SENT (something went out) or FAILED (nothing did).

Safety:
- Nothing is sent unless ANNOUNCEMENT_SENDING_ENABLED is "true".
- When ANNOUNCEMENT_ALLOWED_DOMAINS is set (non-prod), any address outside
  those domains is never handed to SES; its row is FAILED "NotAllowedDomain".
- From is the roll-out's chosen sender only when SES has it verified, else
  ANNOUNCEMENT_SENDER_EMAIL; with neither the roll-out fails, unsent.
- In the SES sandbox only verified addresses receive anything; others fail
  one by one and are recorded, as for campaigns.
- Logs carry counts and token fingerprints, never addresses or tokens.

With ANNOUNCEMENTS_MODEL=v3 the roll-out and the people's rows are in the V3
tables (announcement-rollout, announcement-outcome) through shared/
v3_rollouts.py, in today's shape: the logic below is the same either way
(decision M24). List members are still read from user-list-members.

A cancel while sending (reference-api, SENDING -> CANCELLED) is seen between
batches and stops the send. A run that nears its time limit invokes itself
to carry on ({"resume": true}); people who already have a row are skipped, so
nobody gets it twice.
"""
import hashlib
import json
import os
import re
import secrets
import time
import uuid
from datetime import UTC, datetime
from email.utils import formataddr
from html import escape, unescape
from urllib.parse import unquote

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import BotoCoreError, ClientError

ANNOUNCEMENTS_TABLE = os.environ["ANNOUNCEMENTS_TABLE"]
RECIPIENTS_TABLE = os.environ["RECIPIENTS_TABLE"]
USER_LIST_MEMBERS_TABLE = os.environ["USER_LIST_MEMBERS_TABLE"]
SES_REGION = os.environ.get("SES_REGION") or os.environ.get("AWS_REGION") or "ap-south-1"
SENDING_ENABLED = os.environ.get("ANNOUNCEMENT_SENDING_ENABLED", "false").strip().lower() == "true"
FALLBACK_SENDER = os.environ.get("ANNOUNCEMENT_SENDER_EMAIL", "").strip()
TEST_RECIPIENT = os.environ.get("ANNOUNCEMENT_TEST_RECIPIENT", "").strip()
ALLOWED_DOMAINS = frozenset(
    d.strip().lower().lstrip("@") for d in os.environ.get("ANNOUNCEMENT_ALLOWED_DOMAINS", "").split(",") if d.strip()
)
# SES's sending rate: 1 a second in the sandbox; raise it with production access.
MAX_PER_SECOND = max(1.0, float(os.environ.get("ANNOUNCEMENT_MAX_PER_SECOND", "1")))
# The API's public address: each email's "I've read this" button opens
# {API_BASE_URL}/ack/{token} (the tracking Lambda). Blank: no button.
API_BASE_URL = os.environ.get("API_BASE_URL", "").strip().rstrip("/")
# The SES configuration set whose Delivery, Bounce and Complaint events reach
# announcement-feedback; each email is tagged with its roll-out and person so
# the event finds their row. Blank: sent without one (no feedback).
CONFIGURATION_SET = os.environ.get("ANNOUNCEMENT_CONFIGURATION_SET", "").strip()
CHECK_EVERY = 25  # people between looks at the roll-out (a cancel stops the send)
RESUME_MARGIN_MS = 30_000  # carry on in a new run when less than this is left
MAX_REASON = 300

dynamodb = boto3.resource("dynamodb")
announcements_table = dynamodb.Table(ANNOUNCEMENTS_TABLE)
recipients_table = dynamodb.Table(RECIPIENTS_TABLE)
members_table = dynamodb.Table(USER_LIST_MEMBERS_TABLE)
ses_client = boto3.client("ses", region_name=SES_REGION)
lambda_client = boto3.client("lambda")

_v3 = None


def v3():
    """The V3 store (ANNOUNCEMENTS_MODEL=v3), else None: today's tables."""
    global _v3
    if os.environ.get("ANNOUNCEMENTS_MODEL", "").strip().lower() != "v3":
        return None
    if _v3 is None:
        try:  # in the Lambda zip, the module sits next to this file
            import v3_rollouts
        except ImportError:  # running from the repository (tests)
            from shared import v3_rollouts
        _v3 = v3_rollouts.V3Rollouts()
    return _v3


DEFAULT_NAME = "Colleague"
USER_NAME = "{{USER_NAME}}"


def now_iso():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def log(context, message, **fields):
    print(json.dumps({"message": message, "requestId": getattr(context, "aws_request_id", None), **fields}))


def fingerprint(token):
    return hashlib.sha256(token.encode()).hexdigest()[:12]


# ---------------------------------------------------------------- the roll-out

def load(announcement_id):
    if v3():
        return v3().load(announcement_id)
    return announcements_table.get_item(Key={"announcementId": announcement_id}).get("Item")


def move(announcement_id, from_status, to_status, **fields):
    """from_status -> to_status (with fields), only while it is from_status; False when it changed."""
    if v3():
        return v3().move(announcement_id, from_status, to_status, fields, now=now_iso())
    names = {"#s": "status"}
    values = {":from": from_status, ":to": to_status, ":now": now_iso()}
    sets = ["#s = :to", "updatedAt = :now"]
    for i, (key, value) in enumerate(fields.items()):
        names[f"#f{i}"] = key
        values[f":v{i}"] = value
        sets.append(f"#f{i} = :v{i}")
    try:
        announcements_table.update_item(
            Key={"announcementId": announcement_id},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression="#s = :from",
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
        )
        return True
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        return False


def truthy(value):
    return value is True or (isinstance(value, str) and value.strip().lower() == "true")


# ------------------------------------------------------------------ who gets it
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



def list_members(list_id):
    out, kwargs = [], {"KeyConditionExpression": Key("userListId").eq(list_id)}
    while True:
        page = (v3_members_table() if lists_v3() else members_table).query(**kwargs)
        for item in page.get("Items", []):
            if item.get("email"):
                out.append({
                    "email": item["email"],
                    "name": item.get("userName") or DEFAULT_NAME,
                    "department": item.get("department") or "",
                    "location": item.get("location") or "",
                })
        if "LastEvaluatedKey" not in page:
            return out
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def recipients_of(rollout):
    """[{email, name}], repeats dropped. A test announcement never goes to a list."""
    single = str(rollout.get("selectedSingleUserEmail") or "").strip()
    if truthy(rollout.get("isAnnouncementTestCampaign")):
        people = [{"email": single or TEST_RECIPIENT, "name": DEFAULT_NAME}] if (single or TEST_RECIPIENT) else []
    elif rollout.get("selectedListId"):
        people = list_members(str(rollout["selectedListId"]))
    elif single:
        people = [{"email": single, "name": DEFAULT_NAME}]
    else:
        people = []
    seen, out = set(), []
    for p in people:
        email = str(p["email"]).strip()
        if "@" in email and email.lower() not in seen:
            seen.add(email.lower())
            out.append({**p, "email": email})
    return out


def allowed(email):
    return not ALLOWED_DOMAINS or email.rsplit("@", 1)[-1].lower() in ALLOWED_DOMAINS


def already_have(announcement_id):
    """Addresses that already have a row for this roll-out (a resumed run skips them)."""
    if v3():
        return v3().emails(announcement_id)
    out, kwargs = set(), {"KeyConditionExpression": Key("campaignId").eq(announcement_id),
                          "ProjectionExpression": "recipientEmail"}
    while True:
        page = recipients_table.query(**kwargs)
        out.update(str(i.get("recipientEmail", "")).lower() for i in page.get("Items", []))
        if "LastEvaluatedKey" not in page:
            return out
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


# ------------------------------------------------------------------ the email

def ses_verified(address):
    try:
        attrs = ses_client.get_identity_verification_attributes(Identities=[address])
    except (BotoCoreError, ClientError):
        return False
    return attrs.get("VerificationAttributes", {}).get(address, {}).get("VerificationStatus") == "Success"


def sender_of(rollout):
    """The From address, or None when there is no usable one."""
    chosen = str(rollout.get("announcementSenderEmailId") or "").strip()
    if chosen and ses_verified(chosen):
        name = str(rollout.get("announcementSenderName") or "").strip()
        return formataddr((name, chosen)) if name else chosen
    return FALLBACK_SENDER or None


# The editor's fx field (@UserName) and the other spellings the app has used.
USER_NAME_ALIASES = ("{{UserName}}", "{{userName}}", "@UserName")

# The other fx the subject offers (the same as a scenario's: frontend
# services/simulationPages.js PERSONAL_FX), each with the member field that
# fills it. A recipient list keeps name, email, department and location
# (recipient-ingest); manager and employee ID are never recorded, so those
# become blank rather than reaching the inbox as "@ManagerName".
PERSON_FX = (
    (("{{email}}", "{{userEmail}}", "@UserEmailID"), "email"),
    (("{{department}}", "@UserDepartment"), "department"),
    (("{{country}}", "{{location}}", "@UserCountry"), "location"),
    (("{{managerName}}", "@ManagerName"), None),
    (("{{employeeId}}", "@EmployeeID"), None),
)
DATE_FX = ("{{currentDate}}", "@CurrentDate")


def render(text, name, html=False, person=None, today=None):
    """The text with {{USER_NAME}} (or @UserName) and the other fx filled in
    from `person` ({email, department, location}) and today's date. For HTML
    every value is escaped, so nothing from an uploaded list can ever become
    markup (a link, an image)."""
    person = person or {}

    def safe(value):
        value = str(value or "")
        return escape(value, quote=True) if html else value

    out = str(text or "")
    for placeholder in (USER_NAME, *USER_NAME_ALIASES):
        out = out.replace(placeholder, safe(name))
    for placeholders, field in PERSON_FX:
        for placeholder in placeholders:
            out = out.replace(placeholder, safe(person.get(field) if field else ""))
    date = safe(today or datetime.now(UTC).strftime("%d %b %Y"))
    for placeholder in DATE_FX:
        out = out.replace(placeholder, date)
    return out


ACK_BUTTON = (
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 8px"><tr>'
    '<td style="border-radius:8px;background:#e60000">'
    '<a href="{url}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;'
    'font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">'
    "I&#8217;ve read this</a></td></tr></table>"
)


def ack_url(token):
    return f"{API_BASE_URL}/ack/{token}" if API_BASE_URL.startswith("https://") else ""


# The announcement editor's On-Click links (frontend
# services/announcementActions.js): {{ackLink}} plus what happens next,
#   {{ackLink}}                          acknowledge only
#   {{ackLink}}?then=path                ... and assign the roll-out's path (My Training)
#   {{ackLink}}?then=myspace             ... and open My Space
#   {{ackLink}}?then=courses             ... and open My Space at its courses
# and, saved before the path moved to the roll-out's own step,
#   {{ackLink}}?then=package&path=<id>   ... and open the path's player
#   {{ackLink}}?then=path&path=<id>      ... and assign that path
# Each becomes this person's own GET /ack/{token} address.
ACK_LINK = re.compile(r"\{\{\s*ackLink\s*\}\}", re.IGNORECASE)
ACK_PATH = re.compile(r"\{\{\s*ackLink\s*\}\}[^\"'\s<>]*?[?&](?:amp;)?path=([^&\"'\s<>]+)", re.IGNORECASE)


def has_ack_link(html):
    """The body carries at least one acknowledgement On-Click."""
    return bool(ACK_LINK.search(str(html or "")))


def ack_paths(html):
    """The training paths the body's On-Clicks may assign (only these are
    ever assigned on a click: tracking checks the row's ackPaths)."""
    found = []
    for match in ACK_PATH.finditer(str(html or "")):
        value = unquote(unescape(match.group(1))).strip()
        if value and len(value) <= 128 and value not in found:
            found.append(value)
    return found


def training_of(rollout):
    """The row fields for the roll-out's attached training ({} without any)."""
    path = str(rollout.get("trainingPathAttached") or "").strip()
    if rollout.get("training") != "Yes" or not path:
        return {}
    fields = {"ackTrainingPath": path, "ackTrainingMandatory": rollout.get("mandatory") == "Yes"}
    if rollout.get("trainingExpireType") == "DATE" and rollout.get("trainingExpiresAt"):
        fields["ackTrainingExpiresAt"] = str(rollout["trainingExpiresAt"])
    elif rollout.get("trainingExpireType") == "DAYS":
        try:
            fields["ackTrainingDays"] = int(rollout.get("trainingExpireDate"))
        except (TypeError, ValueError):
            pass  # tracking falls back to its default
    return fields


def with_ack_links(html, url):
    """The body with every {{ackLink}} made this person's address ('#' when
    there is no address, so a link never points at a placeholder)."""
    return ACK_LINK.sub(url or "#", str(html or ""))


def with_ack_button(html, url):
    """The body with the fixed "I've read this" button at the end (inside
    </body> when there is one): only for a body with no On-Click of its own,
    i.e. one saved before the editor had them."""
    if not url or has_ack_link(html):
        return html
    button = ACK_BUTTON.format(url=url)
    at = html.lower().rfind("</body>")
    return html[:at] + button + html[at:] if at >= 0 else html + button


def plain_text(html):
    """A readable text part from the HTML body."""
    text = re.sub(r"(?is)<(script|style).*?</\1>", "", html)
    text = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</h\d>", "\n", text)
    text = unescape(re.sub(r"<[^>]+>", "", text))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def send_one(rollout, person, source):
    """Store the person's row, send, mark it; returns 'sent' or 'failed'."""
    announcement_id = rollout["announcementId"]
    recipient_id = str(uuid.uuid4())
    token = secrets.token_urlsafe(32)
    stamp = now_iso()
    row = {
        "campaignId": announcement_id,
        "recipientId": recipient_id,
        "kind": "ANNOUNCEMENT",
        "recipientEmail": person["email"],
        "recipientName": person["name"],
        "trackingToken": token,
        "tokenFingerprint": fingerprint(token),
        "sendStatus": "PENDING",
        # Not Yet until they acknowledge (Yes); once the roll-out ends
        # (ackClosesAt) an unanswered one is No.
        "acknowledged": "Not Yet",
        "createdAt": stamp,
        "updatedAt": stamp,
    }
    if rollout.get("expiresAt") is not None:
        row["expiresAt"] = rollout["expiresAt"]  # the roll-out's retention
    if rollout.get("endAt"):
        row["ackClosesAt"] = str(rollout["endAt"])
    training = training_of(rollout)
    paths = ack_paths(rollout.get("announcementEmailBody"))
    if training and training["ackTrainingPath"] not in paths:
        paths.append(training["ackTrainingPath"])
    if paths:
        row["ackPaths"] = paths
    row.update(training)
    if v3():
        v3().person_put(row)
    else:
        recipients_table.put_item(Item=row, ConditionExpression="attribute_not_exists(recipientId)")

    def mark(fields):
        """Fields set on this person's row."""
        if v3():
            v3().person_update(announcement_id, person["email"], fields)
            return
        names = {f"#f{i}": k for i, k in enumerate(fields)}
        values = {f":f{i}": v for i, v in enumerate(fields.values())}
        recipients_table.update_item(
            Key={"campaignId": announcement_id, "recipientId": recipient_id},
            UpdateExpression="SET " + ", ".join(f"#f{i} = :f{i}" for i in range(len(fields))),
            ExpressionAttributeNames=names, ExpressionAttributeValues=values,
        )

    def fail(reason):
        stamp = now_iso()
        mark({"sendStatus": "FAILED", "failureReason": reason[:MAX_REASON], "failedAt": stamp, "updatedAt": stamp})
        return "failed"

    if not allowed(person["email"]):
        return fail("NotAllowedDomain")
    url = ack_url(token)
    body = render(rollout.get("announcementEmailBody"), person["name"], html=True, person=person)
    html = with_ack_links(with_ack_button(body, url), url)
    text = plain_text(body) + (f"\n\nI've read this: {url}" if url else "")
    subject = render(
        rollout.get("announcementEmailSubject") or rollout.get("announcementCampaignTitle"),
        person["name"],
        person=person,
    )
    try:
        feedback = {}
        if CONFIGURATION_SET:
            feedback = {"ConfigurationSetName": CONFIGURATION_SET,
                        "Tags": [{"Name": "announcementId", "Value": announcement_id},
                                 {"Name": "recipientId", "Value": recipient_id}]}
        response = ses_client.send_email(
            Source=source,
            Destination={"ToAddresses": [person["email"]]},
            Message={
                "Subject": {"Data": subject[:998], "Charset": "UTF-8"},
                "Body": {"Html": {"Data": html, "Charset": "UTF-8"},
                         "Text": {"Data": text, "Charset": "UTF-8"}},
            },
            **feedback,
        )
    except ClientError as error:
        return fail(error.response.get("Error", {}).get("Code", "AWSClientError"))
    except BotoCoreError as error:
        return fail(type(error).__name__)
    sent_at = now_iso()
    mark({"sendStatus": "SENT", "sentAt": sent_at, "sesMessageId": response["MessageId"], "updatedAt": sent_at})
    return "sent"


# ------------------------------------------------------------------ the handler

def time_left_ms(context):
    getter = getattr(context, "get_remaining_time_in_millis", None)
    return getter() if callable(getter) else 10**9


def finish(announcement_id, context, totals):
    """SENDING -> SENT (something went out) or FAILED (nothing did); a cancel meanwhile stays."""
    done = now_iso()
    if totals["sent"]:
        moved = move(announcement_id, "SENDING", "SENT", sentAt=done, sentCount=totals["sent"], failedCount=totals["failed"])
    else:
        moved = move(announcement_id, "SENDING", "FAILED", failedAt=done, sentCount=0, failedCount=totals["failed"],
                     failureReason="No one could be sent the announcement; see its recipients for why.")
    log(context, "Announcement send finished", announcementId=announcement_id, moved=moved, **totals)
    return {"announcementId": announcement_id, **totals}


def lambda_handler(event, context):
    announcement_id = str((event or {}).get("announcementId") or "").strip()
    if not announcement_id:
        return {"error": "announcementId is required"}
    if not SENDING_ENABLED:
        log(context, "Announcement sending is off; not sent", announcementId=announcement_id)
        return {"announcementId": announcement_id, "skipped": "sending is off"}

    rollout = load(announcement_id)
    if not rollout or rollout.get("kind") != "ROLLOUT":
        return {"error": "No roll-out with that id"}
    resume = bool((event or {}).get("resume"))
    if not resume:
        source = sender_of(rollout)
        people = recipients_of(rollout)
        why = None if source else "No sender: its sender is not verified in SES and no fallback is set."
        why = why or (None if people else "It has no recipients.")
        if why:
            move(announcement_id, "APPROVED", "FAILED", failureReason=why, failedAt=now_iso())
            log(context, "Announcement cannot be sent", announcementId=announcement_id, reason=why)
            return {"announcementId": announcement_id, "failed": why}
        if not move(announcement_id, "APPROVED", "SENDING", sendStartedAt=now_iso(), recipientCount=len(people)):
            log(context, "Announcement is no longer approved; not sent", announcementId=announcement_id)
            return {"announcementId": announcement_id, "skipped": "not approved"}
    else:
        if rollout.get("status") != "SENDING":
            return {"announcementId": announcement_id, "skipped": "not sending"}
        source, people = sender_of(rollout), recipients_of(rollout)
        if not source:
            source = FALLBACK_SENDER

    done = already_have(announcement_id) if resume else set()
    totals = {"sent": int(rollout.get("sentSoFar") or 0) if resume else 0,
              "failed": int(rollout.get("failedSoFar") or 0) if resume else 0}
    gap = 1.0 / MAX_PER_SECOND
    for i, person in enumerate(p for p in people if p["email"].lower() not in done):
        if i and i % CHECK_EVERY == 0 and (load(announcement_id) or {}).get("status") != "SENDING":
            log(context, "Announcement send stopped (cancelled)", announcementId=announcement_id, **totals)
            return {"announcementId": announcement_id, "stopped": True, **totals}
        if time_left_ms(context) < RESUME_MARGIN_MS:
            if v3():
                v3().set_fields(announcement_id, {"sentSoFar": totals["sent"], "failedSoFar": totals["failed"]})
            else:
                announcements_table.update_item(
                    Key={"announcementId": announcement_id},
                    UpdateExpression="SET sentSoFar = :s, failedSoFar = :f",
                    ExpressionAttributeValues={":s": totals["sent"], ":f": totals["failed"]},
                )
            # as invoked (its "live" alias), so a rolled-back release stays rolled back
            lambda_client.invoke(FunctionName=getattr(context, "invoked_function_arn", None) or context.function_name,
                                 InvocationType="Event",
                                 Payload=json.dumps({"announcementId": announcement_id, "resume": True}).encode())
            log(context, "Announcement send continues in a new run", announcementId=announcement_id, **totals)
            return {"announcementId": announcement_id, "continued": True, **totals}
        started = time.monotonic()
        totals[send_one(rollout, person, source)] += 1
        wait = gap - (time.monotonic() - started)
        if wait > 0:
            time.sleep(wait)
    return finish(announcement_id, context, totals)
