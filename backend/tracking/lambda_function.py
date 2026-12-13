import html
import json
import os
import re
import uuid
from datetime import UTC, datetime
from urllib.parse import quote, urlencode

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

RECIPIENTS_TABLE = os.environ["RECIPIENTS_TABLE"]
EVENTS_TABLE = os.environ["EVENTS_TABLE"]
TRACKING_TOKEN_INDEX = os.environ["TRACKING_TOKEN_INDEX"]


def _sibling_table(name):
    """Default table name next to the recipients table (same prefix)."""
    prefix = RECIPIENTS_TABLE.rsplit("-", 1)[0] if "-" in RECIPIENTS_TABLE else RECIPIENTS_TABLE
    return f"{prefix}-{name}"


# The clicked campaign and the landing page chosen for it in the wizard.
CAMPAIGNS_TABLE = os.environ.get("CAMPAIGNS_TABLE") or _sibling_table("campaigns")
LANDING_PAGES_TABLE = os.environ.get("LANDING_PAGES_TABLE") or _sibling_table("landing-pages")
# A click assigns the campaign's training path to the person who clicked.
ASSIGNMENTS_TABLE = os.environ.get("ASSIGNMENTS_TABLE") or _sibling_table("training-assignments")
USERS_TABLE = os.environ.get("USERS_TABLE") or _sibling_table("users")
# An acknowledgement is counted on its roll-out's row (acknowledgedYes).
ANNOUNCEMENTS_TABLE = os.environ.get("ANNOUNCEMENTS_TABLE") or _sibling_table("announcements")
TRAINING_DUE_DAYS = 14
MAX_LANDING_BYTES = 350 * 1024
# Where the app runs (e.g. https://vshield.example.com), so the landing page's
# "My Training" link can leave the API's domain. Optional: a campaign saved
# from the app carries its own (appBaseUrl), used when this is not set.
APP_BASE_URL = os.environ.get("APP_BASE_URL", "")
# Phase 2b: a button press is answered straight away and its writes (the
# click or compromise, the training) go onto this queue for tracking-worker
# (worker_handler), retried there and dead-lettered if they keep failing.
# Unset, or unreachable: the writes are made here, as before.
TRACKING_QUEUE_URL = os.environ.get("TRACKING_QUEUE_URL", "")

dynamodb = boto3.resource("dynamodb")
sqs = boto3.client("sqs")

recipients_table = dynamodb.Table(RECIPIENTS_TABLE)
events_table = dynamodb.Table(EVENTS_TABLE)
campaigns_table = dynamodb.Table(CAMPAIGNS_TABLE)
landing_pages_table = dynamodb.Table(LANDING_PAGES_TABLE)
assignments_table = dynamodb.Table(ASSIGNMENTS_TABLE)
users_table = dynamodb.Table(USERS_TABLE)
announcements_table = dynamodb.Table(ANNOUNCEMENTS_TABLE)


def outcomes_mod():
    """shared/v3_outcomes.py and v3_campaigns.py (CAMPAIGNS_MODEL=v3, M33-M35)."""
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_campaigns
        import v3_outcomes
    except ImportError:  # running from the repository (tests)
        from shared import v3_campaigns, v3_outcomes
    return v3_outcomes, v3_campaigns


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def campaigns_tbl():
    """The campaigns table: today's, or V3's behind today's call shapes (M33)."""
    return outcomes_mod()[1].V3Campaigns(dynamodb=dynamodb) if campaigns_v3() else campaigns_table


def results_tbl():
    """A campaign's results: today's recipients, or V3's campaign-outcome (M34).
    An announcement's rows stay with ANNOUNCEMENTS_MODEL (v3() below)."""
    return outcomes_mod()[0].V3Outcomes(dynamodb) if campaigns_v3() else recipients_table


def result_key(campaign_id, recipient_id, email):
    """A campaign result's key: by email in V3, by recipientId today."""
    return outcomes_mod()[0].key_for(campaigns_v3(), campaign_id, recipient_id, email) if campaigns_v3() \
        else {"campaignId": campaign_id, "recipientId": recipient_id}


def events_tbl():
    """The events table: V3's with CAMPAIGNS_MODEL=v3 (M35)."""
    return outcomes_mod()[0].events_tbl(events_table, dynamodb) if campaigns_v3() else events_table


def as_event(item, email):
    """An event as written: in V3 it names the person by email too (M35)."""
    return outcomes_mod()[0].event_item(item, email) if campaigns_v3() else item


def progress_v3():
    return os.environ.get("PROGRESS_MODEL", "").strip().lower() == "v3"


def v3_progress():
    """(shared/v3_progress.py, the V3 table name rule), for PROGRESS_MODEL=v3 (M31, M32)."""
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_progress
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import v3_progress, vshield_data
    return v3_progress, vshield_data


def assignments_of(email):
    """The person's training assignments, as today's rows."""
    if not progress_v3():
        return assignments_table.query(KeyConditionExpression=Key("owner").eq(email)).get("Items", [])
    vp, data = v3_progress()
    tbl = dynamodb.Table(data.table_name("training-assignments"))
    rows = tbl.query(KeyConditionExpression=Key("userEmail").eq(email)).get("Items", [])
    return [vp.to_legacy("training-assignments", r) for r in rows]


def put_assignment_row(row, **kwargs):
    """Today's assignment row written where PROGRESS_MODEL says (V3: keys
    renamed, version 1)."""
    if not progress_v3():
        return assignments_table.put_item(Item=row, **kwargs)
    vp, data = v3_progress()
    return dynamodb.Table(data.table_name("training-assignments")).put_item(
        Item={**vp.to_v3("training-assignments", row), "version": 1}, **kwargs)


_v3_people = None


def person_by_email(email):
    """The users row for this email (today's columns), or {}. With
    PEOPLE_MODEL=v3, from the V3 table through shared/v3_people.py (M28)."""
    global _v3_people
    if os.environ.get("PEOPLE_MODEL", "").strip().lower() == "v3":
        if _v3_people is None:
            try:  # in the Lambda zip, the module sits next to this file
                import v3_people
            except ImportError:  # running from the repository (tests)
                from shared import v3_people
            _v3_people = v3_people.V3People(dynamodb=dynamodb)
        return _v3_people.get(email) or {}
    rows = users_table.query(
        IndexName="email-index", KeyConditionExpression=Key("UserEMailID").eq(email), Limit=1
    ).get("Items", [])
    return rows[0] if rows else {}

_v3 = None


def v3():
    """With ANNOUNCEMENTS_MODEL=v3 an announcement's people and roll-outs are
    in the V3 tables (announcement-outcome, announcement-rollout), through
    shared/v3_rollouts.py in today's shape; the logic is the same either way
    (decision M24). Phishing campaigns stay on today's tables. Else None."""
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


html_escape = html.escape


def utc_timestamp():
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(UTC).isoformat()


def json_response(status_code, body):
    """Return a JSON API Gateway response."""
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps(body)
    }


def html_response(status_code, html, form_action="'none'"):
    """Return an HTML API Gateway response. `form_action` is the CSP
    form-action source: 'none' for every page except the browser page,
    whose one form may post only back to this API ('self')."""
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff",
            # Landing pages are authored HTML: styles, images and fonts
            # load, but no script runs and no form can submit anywhere, so
            # nothing a phished person types is ever sent.
            "Content-Security-Policy": (
                "default-src 'none'; "
                "style-src 'unsafe-inline' https:; "
                "img-src https: data:; "
                "font-src https: data:; "
                f"form-action {form_action}; "
                "base-uri 'none'; "
                "frame-ancestors 'none'"
            ),
            "Referrer-Policy": "no-referrer"
        },
        "body": html,
        "isBase64Encoded": False
    }


def get_tracking_token(event):
    """
    Read the tracking token from API Gateway path parameters
    or from a direct Lambda test event.
    """
    path_parameters = event.get("pathParameters") or {}

    return (
        path_parameters.get("trackingToken")
        or event.get("trackingToken")
    )


def build_invalid_link_page():
    """Build the invalid-token HTML page."""
    return """
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta
        name="viewport"
        content="width=device-width, initial-scale=1.0"
    >
    <title>Invalid Security Awareness Link</title>

    <style>
        * {
            box-sizing: border-box;
        }

        body {
            margin: 0;
            padding: 24px;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            background-color: #f4f4f4;
            color: #333333;
            font-family: Arial, Helvetica, sans-serif;
        }

        .container {
            width: 100%;
            max-width: 600px;
            padding: 32px;
            background-color: #ffffff;
            border-radius: 8px;
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
        }

        h1 {
            margin: 0 0 16px;
            color: #e60000;
            font-size: 28px;
            line-height: 36px;
        }

        p {
            margin: 0;
            color: #555555;
            font-size: 15px;
            line-height: 24px;
        }
    </style>
</head>

<body>
    <main class="container">
        <h1>Invalid Link</h1>

        <p>
            This security-awareness link is invalid or unavailable.
        </p>
    </main>
</body>
</html>
"""


def build_success_page(campaign_id, training_url=None):
    """
    Build the successful click-tracking page. With `training_url` (the
    app's My Training page) its button links there.

    This is deliberately a normal string rather than an f-string.
    A placeholder is replaced afterward so CSS braces remain unchanged.
    """
    html = """
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">

    <meta
        name="viewport"
        content="width=device-width, initial-scale=1.0"
    >

    <title>Security Awareness Training</title>

    <style>
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            background-color: #0d5db8;
            background-image: linear-gradient(
                180deg,
                #0f64c6 0%,
                #0a4f9e 100%
            );
            color: #ffffff;
            font-family: "Segoe UI", Arial, Helvetica, sans-serif;
            text-align: center;
            -webkit-font-smoothing: antialiased;
        }

        .container {
            width: 100%;
            max-width: 900px;
            margin: 0 auto;
            padding: 40px 20px;
        }

        .main-heading {
            margin-bottom: 24px;
            color: #ffffff;
            font-size: 56px;
            font-weight: 700;
            line-height: 1.15;
            letter-spacing: -0.5px;
        }

        .sub-heading {
            margin-bottom: 8px;
            color: #ffffff;
            font-size: 32px;
            font-weight: 600;
            line-height: 1.3;
        }

        .simulation-tag {
            margin-bottom: 22px;
            color: #e3effd;
            font-size: 15px;
            font-weight: 700;
            letter-spacing: 0.5px;
            text-transform: uppercase;
        }

        .description-text {
            max-width: 820px;
            margin: 0 auto 14px;
            color: #e1edfc;
            font-size: 15px;
            line-height: 1.6;
        }

        .instructions-text {
            margin-bottom: 32px;
            color: #ffffff;
            font-size: 15px;
            font-weight: 500;
            line-height: 1.5;
        }

        .training-button {
            display: inline-block;
            padding: 13px 34px;
            background-color: #ffffff;
            border: 2px solid #ffffff;
            border-radius: 6px;
            color: #0d5db8;
            font-family: inherit;
            font-size: 16px;
            font-weight: 600;
            line-height: 22px;
            text-decoration: none;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.15);
        }

        .training-button:hover {
            background-color: #f0f6ff;
            color: #09478f;
        }

        .campaign-meta {
            margin-top: 48px;
            color: rgba(255, 255, 255, 0.7);
            font-family: Consolas, Monaco, monospace;
            font-size: 12px;
            line-height: 18px;
        }

        .privacy-note {
            max-width: 700px;
            margin: 24px auto 0;
            color: #dbeafd;
            font-size: 12px;
            line-height: 19px;
        }

        @media only screen and (max-width: 768px) {
            body {
                padding: 18px;
            }

            .container {
                padding: 28px 10px;
            }

            .main-heading {
                font-size: 38px;
            }

            .sub-heading {
                font-size: 24px;
            }

            .description-text,
            .instructions-text {
                font-size: 14px;
            }

            .training-button {
                width: 100%;
                max-width: 320px;
                padding: 14px 20px;
            }
        }
    </style>
</head>

<body>
    <main class="container">
        <h1 class="main-heading">
            Security Awareness<br>
            Simulation
        </h1>

        <h2 class="sub-heading">
            This was a controlled test
        </h2>

        <p class="simulation-tag">
            Security awareness simulation
        </p>

        <p class="description-text">
            This interaction was part of an authorized security-awareness
            proof of concept. The purpose is to help users recognize
            suspicious email characteristics and use approved reporting
            procedures.
        </p>

        <p class="instructions-text">
            Review the available security-awareness guidance to learn how
            to identify and report suspicious messages.
        </p>

        <div>
            __TRAINING__
        </div>

        <p class="privacy-note">
            This page does not request or collect passwords,
            authentication codes, payment details, or other authentication
            secrets.
        </p>

        <p class="campaign-meta">
            Campaign reference: __CAMPAIGN_ID__
        </p>
    </main>
</body>
</html>
"""

    training = (
        '<a class="training-button" target="_top" href="'
        + html_escape(training_url)
        + '">Start your security training</a>'
        if training_url
        else '<span class="training-button">Your security training has been assigned</span>'
    )
    return html.replace(
        "__CAMPAIGN_ID__",
        html_escape(campaign_id)
    ).replace("__TRAINING__", training)


# The landing page editor's dynamic fields, both spellings it has used
# ("@UserName" chips and "{{userName}}" codes). Fields the click cannot know
# are blanked so no raw placeholder ever reaches the page.
LANDING_PLACEHOLDERS = (
    (("@UserEmailID", "{{email}}", "{{userEmail}}"), "recipientEmail"),
    (("@UserDepartment", "{{department}}"), "department"),
    (("@UserCountry", "{{country}}"), "country"),
    (("@UserName", "@userName", "{{userName}}", "{{USER_NAME}}", "{{UserName}}"), "recipientName"),
    (("@ManagerName", "{{managerName}}"), None),
    (("@EmployeeID", "{{employeeId}}"), None),
)
LANDING_DATE_PLACEHOLDERS = ("@CurrentDate", "{{currentDate}}")


def personalize_landing(content, recipient):
    """Fill the landing page's dynamic fields from the clicked recipient,
    HTML-escaped so a name can never become markup."""
    recipient = recipient or {}
    for placeholders, field in LANDING_PLACEHOLDERS:
        value = html.escape(str(recipient.get(field) or "")) if field else ""
        for placeholder in placeholders:
            content = content.replace(placeholder, value)
    today = datetime.now(UTC).strftime("%d %b %Y")
    for placeholder in LANDING_DATE_PLACEHOLDERS:
        content = content.replace(placeholder, today)
    return content


def read_campaign(campaign_id):
    """The clicked campaign's row, or None when it cannot be read."""
    try:
        return campaigns_tbl().get_item(Key={"campaignId": campaign_id}).get("Item") or {}
    except ClientError as error:
        print(json.dumps({
            "message": "Campaign unavailable; showing the standard page",
            "campaignId": campaign_id,
            "errorCode": error.response.get("Error", {}).get("Code", ""),
        }))
        return None


_ORIGIN = re.compile(r"^https?://[A-Za-z0-9.-]+(?::\d{1,5})?$")


def training_url(campaign):
    """The app's My Training page: APP_BASE_URL, else the origin the campaign
    was saved from. None when neither is a plain http(s) origin."""
    for base in (APP_BASE_URL, (campaign or {}).get("appBaseUrl")):
        base = str(base or "").strip().rstrip("/")
        if _ORIGIN.match(base):
            return base + MY_TRAINING_PATH
    return None


MY_TRAINING_PATH = "/my-training"
# The landing page editor links its training button to /my-training (or a
# bare "#training"), which on the API's own domain would be a dead link.
_TRAINING_HREF = re.compile(
    r"""href\s*=\s*(["'])\s*(?:/my-training|#training|\{\{\s*trainingLink\s*\}\})\s*\1""",
    re.IGNORECASE,
)


def link_training(content, url):
    """Point the page's training links at the app's My Training page."""
    if not url:
        return content
    return _TRAINING_HREF.sub(lambda m: 'href="' + html_escape(url) + '"', content)


_s3 = None


def s3_client():
    global _s3
    if _s3 is None:
        _s3 = boto3.client("s3")
    return _s3


def content_v3():
    return os.environ.get("CONTENT_MODEL", "").strip().lower() == "v3"


def catalogue_page(page_id):
    """The HTML of the catalogue landing page `page_id`, or None. Today's
    landing-pages row (LandingPageContent); with CONTENT_MODEL=v3 the V3
    landing-page-catalogue row under the same id, its HTML from S3
    (landingPageKey). A page deleted in V3 is kept with status DELETED: it
    reads as gone, as a page removed from today's table does (M38)."""
    if not content_v3():
        page = landing_pages_table.get_item(Key={"LandingPageID": str(page_id)}).get("Item") or {}
        return page.get("LandingPageContent")
    try:  # in the Lambda zip, the module sits next to this file
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import vshield_data
    entity = vshield_data.LANDING_PAGES
    row = dynamodb.Table(vshield_data.table_name(entity.table)).get_item(
        Key={entity.key: str(page_id)}).get("Item") or {}
    key = row.get(dict(entity.html_fields)["landingPageHtml"])
    if row.get("status") == vshield_data.DELETED or not key:
        return None
    bucket = os.environ.get("CONTENT_BUCKET") or os.environ.get("UPLOAD_BUCKET")
    return s3_client().get_object(Bucket=bucket, Key=key)["Body"].read().decode("utf-8")


def landing_html(campaign_id, recipient=None, campaign=None):
    """
    The landing page chosen for the campaign: its own edited copy
    (landingPageContent) when it has one, else the catalogue page it names
    (landingPageId). None when there is none, or it cannot be read; the
    caller then shows the standard awareness page.
    """
    if campaign is None:
        campaign = read_campaign(campaign_id)
    if campaign is None:
        return None
    try:
        content = campaign.get("landingPageContent")
        if not (isinstance(content, str) and content.strip()):
            page_id = campaign.get("landingPageId")
            if not page_id:
                return None
            content = catalogue_page(page_id)
    except ClientError as error:
        print(json.dumps({
            "message": "Landing page unavailable; showing the standard page",
            "campaignId": campaign_id,
            "errorCode": error.response.get("Error", {}).get("Code", ""),
        }))
        return None
    if not (isinstance(content, str) and content.strip()):
        return None
    if len(content.encode("utf-8")) > MAX_LANDING_BYTES:
        print(json.dumps({
            "message": "Landing page too large; showing the standard page",
            "campaignId": campaign_id,
            "bytes": len(content.encode("utf-8")),
        }))
        return None
    content = link_training(personalize_landing(content, recipient), training_url(campaign))
    return build_landing_page(content)


def oops_page(campaign_id, recipient, campaign):
    """The campaign's landing page, else the standard awareness page."""
    page = landing_html(campaign_id, recipient, campaign) if campaign is not None else None
    return page or build_success_page(campaign_id, training_url(campaign))


# --- the browser page (stage 2) ---------------------------------------------
#
# A scenario can carry a second page, `browserPageHtml`: a fake sign-in or
# code screen. An email link to it (the phishing link with ?next=browser)
# records the click and shows that page instead of the landing page. Any
# button or link on it, or Enter in a field, posts the page's one form back to
# POST /track/{token}/compromise, which marks the person compromised and
# shows the landing page. Nothing typed is ever sent: the fields lose their
# names (an unnamed field is never part of a form's submission), the page can
# run no script, and the compromise handler never reads the request body.

BROWSER_NEXT = "browser"
_SCRIPT_BLOCK = re.compile(r"<script\b[^>]*>.*?</script\s*>", re.IGNORECASE | re.DOTALL)
_FORM_TAG = re.compile(r"</?form\b[^>]*>", re.IGNORECASE)
# A form control is read attribute by attribute (a quoted value is one unit),
# so `<input type="text"/name="x">` or a tab or newline before `name` cannot
# slip past, and a value that merely contains "/name=" is left alone.
_CONTROL_TAG = re.compile(r"<(input|select|textarea|button)\b([^>]*)>", re.IGNORECASE)
_ANY_ATTR = re.compile(r"""([^\s"'<>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`=]+))?""")
_UNSENDABLE_ATTRS = frozenset({"name", "form", "formaction", "formmethod", "formenctype", "formtarget"})


def _strip_unsendable(match):
    kept = [
        a.group(0)
        for a in _ANY_ATTR.finditer(match.group(2))
        if a.group(1).lower() not in _UNSENDABLE_ATTRS
    ]
    return "<" + match.group(1) + ("".join(" " + k for k in kept)) + ">"


_EDITABLE_ATTR = re.compile(r"""\s+contenteditable\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""", re.IGNORECASE)
_EVENT_ATTR = re.compile(r"""\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)""", re.IGNORECASE)
_ANCHOR = re.compile(r"<a\b([^>]*)>(.*?)</a\s*>", re.IGNORECASE | re.DOTALL)
_ATTR = re.compile(r"""([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*')""")
_BUTTON_RESET = (
    "border:none;background:none;padding:0;margin:0;font:inherit;color:inherit;"
    "text-align:inherit;cursor:pointer;"
)


def _anchor_to_submit(match):
    """A link on the browser page becomes a submit button with its look."""
    attrs = {k.lower(): v[1:-1] for k, v in _ATTR.findall(match.group(1))}
    own = attrs.get("style", "")
    # A block link fills its row; a button only does when told to.
    block = "display:block" in own.replace(" ", "").lower()
    style = _BUTTON_RESET + ("width:100%;" if block else "") + own
    keep = "".join(
        f' {k}="{html_escape(html.unescape(attrs[k]))}"'
        for k in ("class", "id", "title", "data-action")
        if k in attrs
    )
    return f'<button type="submit"{keep} style="{html_escape(html.unescape(style))}">{match.group(2)}</button>'


def browser_page_content(content):
    """The authored page with every way to send data taken out, and every
    link turned into a button that submits the (empty) form."""
    content = _SCRIPT_BLOCK.sub("", content)
    content = _FORM_TAG.sub("", content)
    content = _EVENT_ATTR.sub("", content)
    # The editor's own marks: nothing on the served page is editable or draggable.
    content = _EDITABLE_ATTR.sub("", content)
    content = re.sub(r"cursor\s*:\s*move", "cursor:default", content, flags=re.IGNORECASE)
    content = _CONTROL_TAG.sub(_strip_unsendable, content)
    return _ANCHOR.sub(_anchor_to_submit, content)


def browser_html(campaign, recipient, tracking_token):
    """The campaign's browser page as a whole document, or None when it has none."""
    content = (campaign or {}).get("browserPageHtml")
    if not (isinstance(content, str) and content.strip()):
        return None
    if len(content.encode("utf-8")) > MAX_LANDING_BYTES:
        print(json.dumps({
            "message": "Browser page too large; showing the landing page",
            "campaignId": (campaign or {}).get("campaignId", ""),
            "bytes": len(content.encode("utf-8")),
        }))
        return None
    content = browser_page_content(personalize_landing(content, recipient))
    # Relative to /track/{token}, so it holds whatever stage or domain serves it.
    action = quote(str(tracking_token), safe="") + "/compromise"
    title = html_escape(str((campaign or {}).get("browserPageTitle") or "Sign in"))
    return (
        "<!DOCTYPE html>\n"
        '<html lang="en"><head><meta charset="UTF-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
        '<meta name="robots" content="noindex, nofollow">'
        f"<title>{title}</title>"
        "<style>html,body{margin:0;padding:0;}"
        "body{min-height:100vh;font-family:'Segoe UI',Arial,sans-serif;background:#f3f4f6;}"
        "form{margin:0;min-height:100vh;}</style>"
        "</head><body>"
        f'<form method="post" action="{html_escape(action)}" autocomplete="off" novalidate>'
        + content
        + "</form></body></html>"
    )


def build_landing_page(content):
    """A whole page around a landing page's HTML fragment."""
    return (
        "<!DOCTYPE html>\n"
        '<html lang="en"><head><meta charset="UTF-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
        '<meta name="robots" content="noindex, nofollow">'
        "<title>Security Awareness</title>"
        "<style>html,body{margin:0;padding:0;}"
        "body{min-height:100vh;display:flex;flex-direction:column;}"
        "body>*{flex:1 0 auto;}</style>"
        "</head><body>"
        + content
        + "</body></html>"
    )


def assign_training(campaign_id, recipient, clicked_at):
    """
    Give the person who clicked the campaign's training path (source
    ASSIGNED), once: not if they already have that path and haven't passed
    it. Best effort: a failure is logged and the click still counts.
    Returns the assignment id, or None.

    Two presses by the same person can be handled at the same moment (two
    workers, or two copies of the tracking Lambda): both would find no
    assignment and each write one. So the person's campaign row is claimed
    first (trainingAssignmentId, written only if it is unset or already this
    press's id) and only the press that wins writes the assignment. A
    redelivered message has the same id, so it can finish what it started.
    """
    email = str(recipient.get("recipientEmail") or recipient.get("email") or "").strip().lower()
    if not email or recipient.get("trainingAssignmentId"):
        return None
    try:
        campaign = campaigns_tbl().get_item(Key={"campaignId": campaign_id}).get("Item") or {}
        path_id = campaign.get("trainingId")
        if not path_id or campaign.get("isTestCampaign") is True:
            return None
        mine = assignments_of(email)
        if any(a.get("TrainingPathID") == path_id and not a.get("quizPassed") for a in mine):
            return None
        person = person_by_email(email)
        due = datetime.fromisoformat(clicked_at.replace("Z", "+00:00")).timestamp() + TRAINING_DUE_DAYS * 86400
        assignment_id = f"A#{clicked_at}#{path_id}"
        try:
            results_tbl().update_item(
                Key=result_key(campaign_id, recipient["recipientId"], email),
                UpdateExpression="SET trainingAssignmentId = :a",
                ConditionExpression="attribute_not_exists(trainingAssignmentId) OR trainingAssignmentId = :a",
                ExpressionAttributeValues={":a": assignment_id},
            )
        except ClientError as error:
            if not conditional_failed(error):
                raise
            return None  # another press by this person has the training in hand
        try:
            put_assignment(email, assignment_id, path_id, campaign_id, recipient, person, clicked_at, due)
        except ClientError:
            release_training_claim(campaign_id, recipient["recipientId"], assignment_id, email)
            raise
        return assignment_id
    except ClientError as error:
        print(json.dumps({
            "message": "Training not assigned; the click is recorded",
            "campaignId": campaign_id,
            "errorCode": error.response.get("Error", {}).get("Code", ""),
        }))
        return None


def put_assignment(email, assignment_id, path_id, campaign_id, recipient, person, clicked_at, due):
    """The assignment row, once (a repeat finds it there and leaves it)."""
    try:
        put_assignment_row(
            {
                "owner": email,
                "assignmentId": assignment_id,
                "TrainingPathID": path_id,
                "source": "ASSIGNED",
                "campaignId": campaign_id,
                "recipientId": recipient["recipientId"],
                "department": person.get("Department", ""),
                "country": person.get("Country", ""),
                "assignedAt": clicked_at,
                "dueAt": datetime.fromtimestamp(due, UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "status": "ASSIGNED",
                "videosWatched": [],
                "attemptCount": 0,
            },
            ConditionExpression="attribute_not_exists(assignmentId)",
        )
    except ClientError as error:
        if not conditional_failed(error):
            raise


def release_training_claim(campaign_id, recipient_id, assignment_id, email=None):
    """Undo this press's claim when its assignment couldn't be written, so a
    later press can assign the training. Best effort."""
    try:
        results_tbl().update_item(
            Key=result_key(campaign_id, recipient_id, email),
            UpdateExpression="REMOVE trainingAssignmentId",
            ConditionExpression="trainingAssignmentId = :a",
            ExpressionAttributeValues={":a": assignment_id},
        )
    except ClientError:
        pass


# --- the lure page (phase 2a: count real people only) ------------------------
#
# Mail security (e.g. Microsoft Defender Safe Links) opens every link in an
# email when it arrives. So opening the link records nothing: it shows a page
# that looks like a shared document, and only pressing its "View document"
# button counts as phished. The button submits a plain form (a POST, no
# script needed) to POST /track/{token}/open, which records the click, assigns
# the training and shows the awareness page (or, when the email asked for it,
# the browser page whose submission marks the person compromised). Scanners
# fetch links; they do not press buttons or submit forms. As a safety net, a
# button press from a known scanner (SCANNER_USER_AGENTS, words in its
# browser signature) is not counted.

DEFAULT_SCANNERS = "bingpreview,safelinks,microsoft office protection,proofpoint,mimecast,barracuda,headlesschrome,python-requests,curl/,wget/"
SCANNER_USER_AGENTS = tuple(
    w.strip().lower() for w in os.environ.get("SCANNER_USER_AGENTS", DEFAULT_SCANNERS).split(",") if w.strip()
)


def user_agent(event):
    return str((event.get("headers") or {}).get("user-agent") or "")[:200]


def is_scanner(event):
    agent = user_agent(event).lower()
    return bool(agent) and any(word in agent for word in SCANNER_USER_AGENTS)


def is_open(event):
    """POST /track/{trackingToken}/open: the lure page's button was pressed."""
    route = str(event.get("routeKey") or "")
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method", "")
    return route.endswith("/open") or (method == "POST" and str(event.get("rawPath", "")).endswith("/open"))


def lure_page(campaign, tracking_token, browser=False):
    """The page an opened link shows: a shared document and its button. Its
    one form posts back to this API; it carries nothing but the press."""
    c = campaign or {}
    document = str(c.get("lureDocumentName") or c.get("emailSubject") or c.get("subject") or "Shared document").strip()
    sender = str(c.get("senderName") or "A colleague").strip()
    action = quote(str(tracking_token), safe="") + "/open" + (f"?next={BROWSER_NEXT}" if browser else "")
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow"><title>{html_escape(document)}</title>
<style>
body {{ margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
  box-sizing: border-box; background: #f3f4f6; color: #1f2937; font-family: 'Segoe UI', Arial, sans-serif; }}
main {{ width: 100%; max-width: 440px; background: #fff; border-radius: 12px; box-shadow: 0 8px 24px rgba(15,23,42,.10);
  padding: 32px; text-align: center; }}
.doc {{ width: 56px; height: 68px; margin: 0 auto 18px; border-radius: 6px; background: #e8eefc; position: relative; }}
.doc::before {{ content: ""; position: absolute; left: 12px; right: 12px; top: 18px; height: 4px; background: #9db4ee;
  box-shadow: 0 10px 0 #9db4ee, 0 20px 0 #9db4ee, 0 30px 0 #c9d6f6; border-radius: 2px; }}
h1 {{ margin: 0 0 6px; font-size: 18px; font-weight: 600; word-break: break-word; }}
p {{ margin: 0 0 24px; font-size: 14px; color: #6b7280; }}
button {{ border: none; border-radius: 8px; background: #2563eb; color: #fff; font: inherit; font-size: 15px;
  font-weight: 600; padding: 12px 28px; cursor: pointer; }}
form {{ margin: 0; }}
</style></head>
<body><main><div class="doc" aria-hidden="true"></div>
<h1>{html_escape(document)}</h1><p>{html_escape(sender)} shared a document with you</p>
<form method="post" action="{html_escape(action)}"><button type="submit">View document</button></form>
</main></body></html>"""


def is_compromise(event):
    """POST /track/{trackingToken}/compromise: the browser page was submitted."""
    route = str(event.get("routeKey") or "")
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method", "")
    return route.endswith("/compromise") or (method == "POST" and str(event.get("rawPath", "")).endswith("/compromise"))


def wants_browser_page(event):
    """The email link asked for the browser page (?next=browser)."""
    query = event.get("queryStringParameters") or {}
    return str(query.get("next") or "").strip().lower() == BROWSER_NEXT


def conditional_failed(error):
    return error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException"


def record_click(campaign_id, recipient_id, tracking_token, event_timestamp, stage, context, agent="", event_id=None,
                 email=None):
    """One CLICK event and the recipient's click summary. `agent` (the
    browser's signature, cut short) is kept on the event, so a batch of
    presses from an unknown scanner can be spotted and its signature added
    to SCANNER_USER_AGENTS.

    Safe to repeat with the same `event_id` (a queue redelivers, in any
    order): the summary counts each press once (clickEventIds, the presses
    it has counted; lastClickEventId for rows from before that) and the
    event is written once."""
    event_id = event_id or f"EVT-{uuid.uuid4().hex}"
    try:
        results_tbl().update_item(
            Key=result_key(campaign_id, recipient_id, email),
            UpdateExpression=(
                "SET clickedAt = if_not_exists(clickedAt, :clickedAt), lastClickedAt = :clickedAt, "
                "updatedAt = :clickedAt, lastClickEventId = :id ADD clickCount :increment, clickEventIds :ids"
            ),
            ConditionExpression=(
                "(attribute_not_exists(clickEventIds) OR NOT contains(clickEventIds, :id)) "
                "AND (attribute_not_exists(lastClickEventId) OR lastClickEventId <> :id)"
            ),
            ExpressionAttributeValues={":clickedAt": event_timestamp, ":increment": 1, ":id": event_id,
                                       ":ids": {event_id}},
        )
    except ClientError as error:
        if not conditional_failed(error):
            raise
    item = {
        "campaignId": campaign_id,
        "eventId": event_id,
        "recipientId": recipient_id,
        "eventType": "CLICK",
        "eventTimestamp": event_timestamp,
        "eventSource": "LURE_PAGE_BUTTON",
        "stage": stage,
        "trackingToken": tracking_token
    }
    if agent:
        item["userAgent"] = agent
    try:
        events_tbl().put_item(Item=as_event(item, email), ConditionExpression="attribute_not_exists(eventId)")
    except ClientError as error:
        if not conditional_failed(error):
            raise
    print(json.dumps({
        "message": "Click event recorded",
        "campaignId": campaign_id,
        "recipientId": recipient_id,
        "eventId": event_id,
        "stage": stage,
        "requestId": context.aws_request_id
    }))


def record_compromise(campaign_id, recipient_id, tracking_token, event_timestamp, context, event_id=None, email=None):
    """
    One COMPROMISE event and the recipient's compromise summary. Only that
    the browser page was submitted is stored: never anything typed into it.
    A compromise is also a click, so clickedAt is set if it is missing.
    Safe to repeat with the same `event_id`, as record_click.
    """
    event_id = event_id or f"EVT-{uuid.uuid4().hex}"
    try:
        results_tbl().update_item(
            Key=result_key(campaign_id, recipient_id, email),
            UpdateExpression=(
                "SET compromisedAt = if_not_exists(compromisedAt, :at), clickedAt = if_not_exists(clickedAt, :at), "
                "lastCompromisedAt = :at, updatedAt = :at, lastCompromiseEventId = :id "
                "ADD compromiseCount :increment, compromiseEventIds :ids"
            ),
            ConditionExpression=(
                "(attribute_not_exists(compromiseEventIds) OR NOT contains(compromiseEventIds, :id)) "
                "AND (attribute_not_exists(lastCompromiseEventId) OR lastCompromiseEventId <> :id)"
            ),
            ExpressionAttributeValues={":at": event_timestamp, ":increment": 1, ":id": event_id,
                                       ":ids": {event_id}},
        )
    except ClientError as error:
        if not conditional_failed(error):
            raise
    try:
        events_tbl().put_item(
            Item=as_event({
                "campaignId": campaign_id,
                "eventId": event_id,
                "recipientId": recipient_id,
                "eventType": "COMPROMISE",
                "eventTimestamp": event_timestamp,
                "eventSource": "BROWSER_PAGE",
                "trackingToken": tracking_token
            }, email),
            ConditionExpression="attribute_not_exists(eventId)",
        )
    except ClientError as error:
        if not conditional_failed(error):
            raise
    print(json.dumps({
        "message": "Compromise event recorded",
        "campaignId": campaign_id,
        "recipientId": recipient_id,
        "eventId": event_id,
        "requestId": getattr(context, "aws_request_id", None)
    }))


# --- the follow-up writes (phase 2b) -------------------------------------------
#
# A press is answered as soon as its token is found; what it changes is one
# message on TRACKING_QUEUE_URL, applied by tracking-worker (worker_handler):
# the click or compromise and the training. Every write is safe to repeat
# (the event id travels with the message), so a redelivered message changes
# nothing twice; a message that keeps failing lands on the dead-letter queue.
# Without a queue, or when the queue can't be reached, the writes are made
# straight away, as before: a press is never lost.

def follow_up(kind, recipient, tracking_token, event_timestamp, stage, agent, context):
    message = {
        "kind": kind,  # "click" or "compromise"
        "eventId": f"EVT-{uuid.uuid4().hex}",
        "recipient": {k: recipient[k] for k in ("campaignId", "recipientId", "recipientEmail", "email",
                                                 "trainingAssignmentId") if recipient.get(k)},
        "token": tracking_token,
        "at": event_timestamp,
        "stage": stage,
        "agent": agent,
    }
    if TRACKING_QUEUE_URL:
        try:
            sqs.send_message(QueueUrl=TRACKING_QUEUE_URL, MessageBody=json.dumps(message))
            return "queued"
        except Exception as error:  # noqa: BLE001 - never lose the press: write it here instead
            print(json.dumps({"message": "Queue unavailable; writing the press directly",
                              "error": type(error).__name__, "requestId": getattr(context, "aws_request_id", None)}))
    apply_follow_up(message, context)
    return "written"


def apply_follow_up(message, context):
    """The writes a press makes (record_click / record_compromise + the training)."""
    recipient, at = message["recipient"], message["at"]
    campaign_id, recipient_id = recipient["campaignId"], recipient["recipientId"]
    email = recipient.get("recipientEmail") or recipient.get("email")
    if message["kind"] == "compromise":
        record_compromise(campaign_id, recipient_id, message["token"], at, context, event_id=message["eventId"],
                          email=email)
    else:
        record_click(campaign_id, recipient_id, message["token"], at, message.get("stage") or "LANDING_PAGE",
                     context, message.get("agent") or "", event_id=message["eventId"], email=email)
    assign_training(campaign_id, recipient, at)


def worker_handler(event, context):
    """tracking-worker: the queue's messages, each applied; the ones that
    failed are handed back (ReportBatchItemFailures) to be retried."""
    failed = []
    for record in (event or {}).get("Records", []):
        try:
            apply_follow_up(json.loads(record["body"]), context)
        except Exception as error:  # noqa: BLE001 - retried by the queue, then dead-lettered
            print(json.dumps({"message": "Follow-up failed; will retry", "error": type(error).__name__,
                              "messageId": record.get("messageId"), "requestId": getattr(context, "aws_request_id", None)}))
            failed.append({"itemIdentifier": record.get("messageId")})
    return {"batchItemFailures": failed}


def is_acknowledge(event):
    """/ack/{token}: the "I've read this" link in an announcement email (GET
    shows the button; its POST records the read)."""
    route = str(event.get("routeKey") or "")
    return " /ack/" in route or str(event.get("rawPath", "")).startswith("/ack/")


def is_post(event):
    route = str(event.get("routeKey") or "")
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method", "")
    return route.startswith("POST ") or method == "POST"


def build_acknowledge_page(tracking_token, then="", path_id=""):
    """What the announcement's link opens: the "I've read this" button. Only
    pressing it records the read (mail scanners open links, they don't press).
    The button posts back the On-Click (then, path) so the press does what the
    email's link said."""
    action = quote(str(tracking_token), safe="")
    if then:
        action += "?" + urlencode({"then": then, **({"path": path_id} if path_id else {})})
    action = html_escape(action)
    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow"><title>Confirm you've read it</title>
<style>
body {{ margin: 0; padding: 24px; min-height: 100vh; display: flex; align-items: center; justify-content: center;
  background: #f4f4f4; color: #333; font-family: Arial, Helvetica, sans-serif; box-sizing: border-box; }}
main {{ width: 100%; max-width: 520px; padding: 32px; background: #fff; border-radius: 12px;
  box-shadow: 0 6px 20px rgba(0,0,0,.12); text-align: center; }}
h1 {{ margin: 0 0 10px; font-size: 22px; color: #111; }}
p {{ margin: 0 0 22px; font-size: 15px; line-height: 24px; color: #555; }}
button {{ border: none; border-radius: 8px; background: #e60000; color: #fff; font: inherit; font-weight: bold;
  font-size: 15px; padding: 12px 28px; cursor: pointer; }}
form {{ margin: 0; }}
</style></head>
<body><main><h1>Have you read the announcement?</h1>
<p>Press the button to confirm you've read it.</p>
<form method="post" action="{action}"><button type="submit">I've read this</button></form></main></body>
</html>"""


def is_announcement(recipient):
    """A row announcement-sender wrote (a roll-out's person), not a phishing campaign's."""
    return recipient.get("kind") == "ANNOUNCEMENT"


# What an announcement's On-Click does after noting the acknowledgement. The
# editor writes it on the link: {{ackLink}}?then=<action> (frontend
# services/announcementActions.js). Anything else is a plain acknowledgement.
# "path" assigns the roll-out's own path (the row's ackTrainingPath, from the
# wizard's Attach Training Path step); links saved before that step carry
# their path (&path=<TrainingPathID>), and "package" is such an older link.
ACK_THEN_PACKAGE = "package"  # assign the link's path, open its player (older links)
ACK_THEN_PATH = "path"  # assign the path, open My Training
ACK_THEN_MY_SPACE = "myspace"  # open My Space
ACK_THEN_COURSES = "courses"  # open My Space at its courses (the Explore section)
MY_SPACE_PATH = "/my-space"
MY_SPACE_COURSES_PATH = "/my-space#courses"  # MySpace.jsx scrolls to it


def ack_request(event):
    """(then, TrainingPathID) the acknowledgement link asked for."""
    query = event.get("queryStringParameters") or {}
    then = str(query.get("then") or "").strip().lower()
    path_id = str(query.get("path") or "").strip()
    if then not in (ACK_THEN_PACKAGE, ACK_THEN_PATH, ACK_THEN_MY_SPACE, ACK_THEN_COURSES):
        return "", ""
    return then, path_id if then in (ACK_THEN_PACKAGE, ACK_THEN_PATH) else ""


def ack_closed(recipient, event_timestamp):
    """The roll-out has ended (its end, stamped on the row when it was sent),
    so an acknowledgement no longer counts: the person's answer is No."""
    closes = str(recipient.get("ackClosesAt") or "").strip()
    if not closes:
        return False
    try:
        end = datetime.fromisoformat(closes.replace("Z", "+00:00"))
        now = datetime.fromisoformat(event_timestamp.replace("Z", "+00:00"))
    except ValueError:
        return False
    return now > end


def record_acknowledgement(recipient, event_timestamp, context):
    """
    The person has read the announcement: acknowledged = Yes and
    acknowledgedAt on their row, one ACKNOWLEDGED event, and one more on the
    roll-out's count (acknowledgedYes), all only the first time. Only that and
    when is kept. True the first time, False when it was already acknowledged.
    """
    campaign_id, recipient_id = recipient["campaignId"], recipient["recipientId"]
    if v3():
        if not v3().acknowledge(campaign_id, recipient["recipientEmail"], event_timestamp):
            return False
    else:
        try:
            recipients_table.update_item(
                Key={"campaignId": campaign_id, "recipientId": recipient_id},
                UpdateExpression="SET acknowledgedAt = :at, acknowledged = :yes, updatedAt = :at",
                ConditionExpression="attribute_not_exists(acknowledgedAt)",
                ExpressionAttributeValues={":at": event_timestamp, ":yes": "Yes"},
            )
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
            return False
    item = {
        "campaignId": campaign_id,
        "eventId": f"EVT-{uuid.uuid4().hex}",
        "recipientId": recipient_id,
        "eventType": "ACKNOWLEDGED",
        "eventTimestamp": event_timestamp,
        "eventSource": "ANNOUNCEMENT_EMAIL",
    }
    if recipient.get("expiresAt") is not None:
        item["expiresAt"] = recipient["expiresAt"]  # the roll-out's retention
    events_tbl().put_item(Item=as_event(item, recipient.get("recipientEmail")))
    try:
        # The roll-out's running count. Best effort: the person's own row is
        # the record, and the outcome is worked out from those rows.
        if v3():
            v3().add_count(campaign_id, "acknowledgedYes")
        else:
            announcements_table.update_item(
                Key={"announcementId": campaign_id},
                UpdateExpression="ADD acknowledgedYes :one",
                ConditionExpression="attribute_exists(announcementId)",
                ExpressionAttributeValues={":one": 1},
            )
    except ClientError as error:
        print(json.dumps({"message": "Acknowledgement not counted on the roll-out", "campaignId": campaign_id,
                          "errorCode": error.response.get("Error", {}).get("Code", ""),
                          "requestId": context.aws_request_id}))
    print(json.dumps({"message": "Announcement acknowledged", "campaignId": campaign_id,
                      "recipientId": recipient_id, "requestId": context.aws_request_id}))
    return True


def training_due(recipient, path_id, acknowledged):
    """When the assigned path is due: for the roll-out's own path its expiry
    (a date, or days after acknowledging), else TRAINING_DUE_DAYS."""
    own = path_id == recipient.get("ackTrainingPath")
    if own and recipient.get("ackTrainingExpiresAt"):
        try:
            return datetime.fromisoformat(str(recipient["ackTrainingExpiresAt"]).replace("Z", "+00:00")).astimezone(UTC)
        except ValueError:
            pass
    days = TRAINING_DUE_DAYS
    if own and recipient.get("ackTrainingDays") is not None:
        try:
            days = max(1, int(recipient["ackTrainingDays"]))
        except (TypeError, ValueError):
            days = TRAINING_DUE_DAYS
    return datetime.fromtimestamp(acknowledged.timestamp() + days * 86400, UTC)


def assign_announcement_path(recipient, path_id, acknowledged_at):
    """
    Give the person the training path the announcement's On-Click assigns
    (source ASSIGNED, due when the roll-out says: training_due), unless they
    already have it and haven't passed it. The roll-out's Mandatory goes on
    the assignment (My Training labels it). Only a path the sender put on the
    row (ackPaths) is ever assigned, so editing the link can't hand out
    another. Best effort: True when they have it (new or already).
    """
    email = str(recipient.get("recipientEmail") or "").strip().lower()
    if not email or not path_id or path_id not in (recipient.get("ackPaths") or []):
        return False
    try:
        mine = assignments_of(email)
        if any(a.get("TrainingPathID") == path_id and not a.get("quizPassed") for a in mine):
            return True
        person = person_by_email(email)
        at = datetime.fromisoformat(acknowledged_at.replace("Z", "+00:00"))
        due = training_due(recipient, path_id, at)
        stamp = at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        put_assignment_row(
            {
                "owner": email,
                "assignmentId": f"A#{stamp}#{path_id}",
                "TrainingPathID": path_id,
                "source": "ASSIGNED",
                "announcementId": recipient["campaignId"],
                "recipientId": recipient["recipientId"],
                "department": person.get("Department", ""),
                "country": person.get("Country", ""),
                "assignedAt": stamp,
                "dueAt": due.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "status": "ASSIGNED",
                "videosWatched": [],
                "attemptCount": 0,
                "mandatory": path_id == recipient.get("ackTrainingPath") and recipient.get("ackTrainingMandatory") is True,
            },
            ConditionExpression="attribute_not_exists(assignmentId)",
        )
        return True
    except ClientError as error:
        print(json.dumps({
            "message": "Announcement training not assigned; the acknowledgement is recorded",
            "campaignId": recipient["campaignId"],
            "errorCode": error.response.get("Error", {}).get("Code", ""),
        }))
        return False


def app_url(path):
    """The app's address for `path`, or "" when APP_BASE_URL isn't an https address."""
    base = APP_BASE_URL.rstrip("/")
    return base + path if base.startswith("https://") else ""


def redirect_response(location):
    """302 to the app (never anywhere else: `location` is built on APP_BASE_URL)."""
    return {
        "statusCode": 302,
        "headers": {"Location": location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
        "body": "",
    }


def acknowledge_page(event, recipient, tracking_token, context):
    """GET /ack/{token}[?then=...]: the button (records nothing), or, after the
    roll-out has ended, the page that says so."""
    if ack_closed(recipient, utc_timestamp()):
        return html_response(200, build_acknowledged_page("closed"))
    then, path_id = ack_request(event)
    return html_response(200, build_acknowledge_page(tracking_token, then, path_id), form_action="'self'")


def acknowledge(event, recipient, context):
    """POST /ack/{token}[?then=...]: note it (until the roll-out ends), then do
    what the On-Click asked: a thank-you, the path's player, My Training,
    My Space, or My Space's courses."""
    now = utc_timestamp()
    if ack_closed(recipient, now):
        print(json.dumps({"message": "Acknowledgement after the roll-out ended", "campaignId": recipient["campaignId"],
                          "recipientId": recipient["recipientId"], "requestId": context.aws_request_id}))
        return html_response(200, build_acknowledged_page("closed"))
    first = record_acknowledgement(recipient, now, context)
    then, path_id = ack_request(event)
    if then == ACK_THEN_PATH and not path_id:
        path_id = str(recipient.get("ackTrainingPath") or "")  # the roll-out's own path
    target = ""
    if then == ACK_THEN_MY_SPACE:
        target = app_url(MY_SPACE_PATH)
    elif then == ACK_THEN_COURSES:
        target = app_url(MY_SPACE_COURSES_PATH)
    elif then in (ACK_THEN_PACKAGE, ACK_THEN_PATH) and assign_announcement_path(recipient, path_id, now):
        target = app_url(
            f"{MY_TRAINING_PATH}/details/{quote(path_id, safe='')}" if then == ACK_THEN_PACKAGE else MY_TRAINING_PATH
        )
    if target:
        return redirect_response(target)
    return html_response(200, build_acknowledged_page("first" if first else "again"))


def build_acknowledged_page(state):
    """The page an acknowledgement opens: a thank-you ("first"), already noted
    ("again"), or the announcement has ended ("closed"); and the way to the app."""
    heading, line = {
        "first": ("Thanks for reading",
                  "We've noted that you've read this announcement. You can close this page."),
        "again": ("Already noted",
                  "You'd already told us you've read this announcement. You can close this page."),
        "closed": ("This announcement has ended",
                   "It is no longer taking acknowledgements. You can close this page."),
    }.get(state, ("Thanks for reading", "You can close this page."))
    tick = "&#10003;" if state != "closed" else "&#8226;"
    app = html.escape(app_url(MY_SPACE_PATH))
    link = f'<p style="margin-top:20px"><a href="{app}" style="color:#e60000;font-weight:bold">Go to VOIS Shield</a></p>' if app else ""
    return f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{heading}</title>
<style>
body {{ margin: 0; padding: 24px; min-height: 100vh; display: flex; align-items: center; justify-content: center;
  background: #f4f4f4; color: #333; font-family: Arial, Helvetica, sans-serif; box-sizing: border-box; }}
main {{ width: 100%; max-width: 520px; padding: 32px; background: #fff; border-radius: 12px;
  box-shadow: 0 6px 20px rgba(0,0,0,.12); text-align: center; }}
.tick {{ width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 50%; background: #e5f7eb; color: #2f9e57;
  font-size: 30px; line-height: 56px; }}
h1 {{ margin: 0 0 10px; font-size: 24px; color: #111; }}
p {{ margin: 0; font-size: 15px; line-height: 24px; color: #555; }}
</style></head>
<body><main><div class="tick">{tick}</div><h1>{heading}</h1><p>{line}</p>{link}</main></body>
</html>"""


def lambda_handler(event, context):
    """
    GET  /track/{token}[?next=browser]       the lure page (records nothing)
    POST /track/{token}/open[?next=browser]  its button: record the click, assign
                                             the training, show the landing page
                                             (or the browser page)
    POST /track/{token}/compromise           record a compromise, show the landing page
    GET  /ack/{token}[?then=...]             an announcement's On-Click: the
                                             "I've read this" button (records nothing)
    POST /ack/{token}[?then=...]             it was pressed: record it, then a
                                             thank-you or the app (the On-Click)

    A token works only on its own kind of route: an announcement's token is
    never a phishing click, and a phishing token never acknowledges.
    """
    tracking_token = get_tracking_token(event)

    if not tracking_token:
        return json_response(
            400,
            {
                "message": "trackingToken is required"
            }
        )

    try:
        if v3() and is_acknowledge(event):
            # an announcement's person: in the V3 table (M24)
            found = v3().by_token(tracking_token)
            recipients = [found] if found else []
        elif campaigns_v3():
            # a campaign's person in V3; an announcement's still in today's
            # table until its own switch (v3_outcomes.find)
            recipients, _ = outcomes_mod()[0].find(recipients_table, TRACKING_TOKEN_INDEX, "trackingToken",
                                                    tracking_token, dynamodb)
        else:
            recipient_response = recipients_table.query(
                IndexName=TRACKING_TOKEN_INDEX,
                KeyConditionExpression=(
                    Key("trackingToken").eq(tracking_token)
                ),
                Limit=1
            )

            recipients = recipient_response.get(
                "Items",
                []
            )

        if not recipients:
            return html_response(
                404,
                build_invalid_link_page()
            )

        recipient = recipients[0]

        if is_acknowledge(event) or is_announcement(recipient):
            if not (is_acknowledge(event) and is_announcement(recipient)):
                return html_response(404, build_invalid_link_page())
            if not is_post(event):
                return acknowledge_page(event, recipient, tracking_token, context)
            if is_scanner(event):
                print(json.dumps({"message": "Scanner press not counted", "requestId": context.aws_request_id}))
                return html_response(200, build_acknowledged_page("first"))
            return acknowledge(event, recipient, context)

        campaign_id = recipient["campaignId"]
        event_timestamp = utc_timestamp()

        if is_compromise(event):
            # The request body (whatever the form carried) is never read.
            follow_up("compromise", recipient, tracking_token, event_timestamp, "BROWSER_PAGE", "", context)
            return html_response(200, oops_page(campaign_id, recipient, read_campaign(campaign_id)))

        browser = wants_browser_page(event)
        campaign = read_campaign(campaign_id)
        if not is_open(event):
            # The link was opened (by a person, or a mail scanner): the lure
            # page, and nothing recorded until its button is pressed.
            return html_response(200, lure_page(campaign, tracking_token, browser), form_action="'self'")

        if is_scanner(event):
            print(json.dumps({"message": "Scanner press not counted", "campaignId": campaign_id,
                              "requestId": context.aws_request_id}))
        else:
            follow_up("click", recipient, tracking_token, event_timestamp,
                      "BROWSER_PAGE" if browser else "LANDING_PAGE", user_agent(event), context)

        # The click is recorded; now the browser page when the link asked for
        # it, else the page the campaign chose for people who click, or the
        # standard awareness page.
        if browser:
            page = browser_html(campaign, recipient, tracking_token)
            if page:
                return html_response(200, page, form_action="'self'")
        return html_response(200, oops_page(campaign_id, recipient, campaign))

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

        print(
            json.dumps(
                {
                    "message": "Tracking operation failed",
                    "errorCode": error_code,
                    "errorDetail": error_message,
                    "requestId": context.aws_request_id
                }
            )
        )

        return json_response(
            500,
            {
                "message": "Unable to record tracking event",
                "errorCode": error_code,
                "requestId": context.aws_request_id
            }
        )

    except Exception as error:
        print(
            json.dumps(
                {
                    "message": "Unexpected tracking error",
                    "errorType": type(error).__name__,
                    "errorDetail": str(error)[:300],
                    "requestId": context.aws_request_id
                }
            )
        )

        return json_response(
            500,
            {
                "message": "An unexpected error occurred",
                "errorType": type(error).__name__,
                "requestId": context.aws_request_id
            }
        )
