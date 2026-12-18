"""
reference-api: read access to the reference-data tables (and full CRUD for
sender-identities, which is the first screen wired to the backend).

One HTTP API (v2) Lambda, routed by `routeKey`. Each table name comes from its
own <NAME>_TABLE env var, or else from TABLE_PREFIX (see table_name).
Responses are JSON with a {data,...}/{error} envelope; DynamoDB numbers are serialized as JSON numbers. CORS is handled at
the API-Gateway level, so responses carry no Access-Control headers themselves.
"""
import decimal
import importlib.util
import json
import math
import os
import re
import time
import uuid
import zlib
from base64 import urlsafe_b64decode, urlsafe_b64encode
from datetime import UTC, datetime
from html import escape as html_escape
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.config import Config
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
UPLOAD_BUCKET = os.environ.get("UPLOAD_BUCKET")
INGEST_FUNCTION = os.environ.get("INGEST_FUNCTION")
EXTRACT_FUNCTION = os.environ.get("EXTRACT_FUNCTION")


class LazyClient:
    """A boto3 client made on first use. Most requests only need DynamoDB, so
    S3, Lambda and SES clients are not built while the Lambda starts (each
    costs CPU time on a cold start)."""

    def __init__(self, service):
        self._service = service
        self._client = None

    def __getattr__(self, name):
        if self._client is None:
            self._client = boto3.client(self._service)
        return getattr(self._client, name)


dynamodb = boto3.resource("dynamodb")
s3_client = LazyClient("s3")
lambda_client = LazyClient("lambda")
ses_client = LazyClient("ses")


def table(name):
    if name in CAMPAIGN_TABLES and campaigns_v3():
        return campaigns_v3_table(name)
    return dynamodb.Table(table_name(name))


# --- campaigns and their events, with CAMPAIGNS_MODEL=v3 -------------------------
# This Lambda only reads campaigns (the scenarios they use, a title, the bell's
# notes), never their HTML, and writes TRAINED / EVALUATED events (M33, M35).
# A campaign's results are not read here: the bell's `received` rows serve only
# announcements, which stay with ANNOUNCEMENTS_MODEL.
CAMPAIGN_TABLES = frozenset({"campaigns", "events"})


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def v3_campaigns():
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_campaigns as campaigns
        import v3_outcomes as outcomes
    except ImportError:  # running from the repository (tests)
        from shared import v3_campaigns as campaigns
        from shared import v3_outcomes as outcomes
    return campaigns, outcomes


def campaigns_v3_table(name):
    campaigns, outcomes = v3_campaigns()
    if name == "campaigns":
        return campaigns.V3Campaigns(dynamodb=dynamodb, html="none")
    return outcomes.events_tbl(None, dynamodb)


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, decimal.Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def respond(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, cls=DecimalEncoder),
    }


def ok(data, **extra):
    return respond(200, {"data": data, **extra})


def err(status, message, **extra):
    return respond(status, {"error": {"message": message, **extra}})


def log(context, message, **fields):
    """One structured log line. Never pass emails, bodies or tokens."""
    print(
        json.dumps(
            {"message": message, "requestId": getattr(context, "aws_request_id", None), **fields}
        )
    )


def conditional_failed(e):
    return e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException"


def scan_all(name, **scan_kwargs):
    """Return every item in a (small) table, following pagination."""
    tbl = table(name)
    items, kwargs = [], dict(scan_kwargs)
    while True:
        resp = tbl.scan(**kwargs)
        items.extend(resp.get("Items", []))
        lek = resp.get("LastEvaluatedKey")
        if not lek:
            return items
        kwargs["ExclusiveStartKey"] = lek


def get_one(name, key):
    item = table(name).get_item(Key=key).get("Item")
    return item


def parse_body(event):
    raw = event.get("body")
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    return json.loads(raw)


# DynamoDB's hard limit is 400 KB per item; leave headroom for what we add.
MAX_ITEM_BYTES = 380 * 1024

# Cover images the browser may upload. Anything else is refused before signing,
# so an arbitrary file type can never reach the bucket through a presigned PUT.
COVER_CONTENT_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}


def too_large(item):
    """Return the offending size in bytes if the item exceeds the DynamoDB cap."""
    size = len(json.dumps(item, cls=DecimalEncoder).encode("utf-8"))
    return size if size > MAX_ITEM_BYTES else 0


# The tracking page refuses a landing page larger than this (it shows the
# standard page instead), so a bigger one must never be saved.
MAX_LANDING_BYTES = 350 * 1024


def landing_too_large(content):
    """Return the offending size in bytes if a landing page's HTML is over the cap."""
    size = len(str(content or "").encode("utf-8"))
    return size if size > MAX_LANDING_BYTES else 0


def landing_size_error(size):
    return err(
        413,
        (
            f"Landing page is too large to save ({size // 1024} KB; limit "
            f"{MAX_LANDING_BYTES // 1024} KB). This usually means images were "
            "embedded in the page. Use smaller images, or link to them instead."
        ),
    )


def size_error(size):
    return err(
        413,
        (
            f"Scenario is too large to save ({size // 1024} KB; limit "
            f"{MAX_ITEM_BYTES // 1024} KB). This usually means images were pasted "
            "into the email or landing page as embedded data. Link to images "
            "instead of embedding them."
        ),
    )


# Points one gamification rule may award (positive) or deduct (negative).
POINTS_LIMIT = 1000


def parse_points(value):
    """Return (points, None) for a whole number within +/-POINTS_LIMIT, else
    (None, message). Booleans are refused: JSON true would otherwise read as 1."""
    if isinstance(value, bool):
        return None, "PointsAssigned must be a whole number"
    try:
        number = decimal.Decimal(str(value).strip())
    except (decimal.InvalidOperation, ValueError):
        return None, "PointsAssigned must be a whole number"
    if not number.is_finite() or number != number.to_integral_value():
        return None, "PointsAssigned must be a whole number"
    if abs(number) > POINTS_LIMIT:
        return None, f"PointsAssigned must be between -{POINTS_LIMIT} and {POINTS_LIMIT}"
    return int(number), None


def next_sequence_id(rows, key_attr, prefix):
    """Continue a PREFIX-00N sequence, ignoring rows that don't match the shape."""
    nums = []
    pattern = rf"^{re.escape(prefix)}-(\d+)$"
    for row in rows:
        m = re.match(pattern, str(row.get(key_attr, "")))
        if m:
            nums.append(int(m.group(1)))
    return f"{prefix}-{(max(nums) + 1) if nums else 1:03d}"


# New ids (SC-, LP-, SP-, announcement prefixes) come from an atomic counter
# in the settings table, one row per prefix (settingId "counter#<prefix>"),
# so a create no longer reads the whole table to find the highest number and
# two creates at once never draw the same one. The first time a prefix is
# used, its counter starts from the highest id already in the table (one
# read, ever). Every create still writes only when its id is free, so an id
# someone typed by hand is never overwritten: the create draws the next one.
COUNTER_PREFIX = "counter#"
ID_ATTEMPTS = 5


def draw_id(prefix, existing):
    """The next PREFIX-00N id from the counter. `existing` is called (once,
    the first time this prefix is drawn) for the rows whose ids it must start
    past, as next_sequence_id reads them ([{"id": ...}])."""
    tbl, key = table("settings"), {"settingId": f"{COUNTER_PREFIX}{prefix}"}
    for _ in range(2):
        try:
            got = tbl.update_item(
                Key=key, UpdateExpression="ADD #n :one", ConditionExpression="attribute_exists(settingId)",
                ExpressionAttributeNames={"#n": "n"}, ExpressionAttributeValues={":one": 1},
                ReturnValues="UPDATED_NEW",
            )
            return f"{prefix}-{int(got['Attributes']['n']):03d}"
        except ClientError as e:
            if not conditional_failed(e):
                raise
        # no counter yet: start it past the highest id there is (another
        # create may have started it meanwhile: then theirs stands)
        last = next_sequence_id(existing(), "id", prefix)
        try:
            tbl.put_item(Item={**key, "n": int(last.rsplit("-", 1)[1]) - 1, "createdAt": iso_now()},
                         ConditionExpression="attribute_not_exists(settingId)")
        except ClientError as e:
            if not conditional_failed(e):
                raise
    raise RuntimeError(f"could not draw an id for {prefix}")


def peek_id(prefix, existing):
    """The id draw_id would give next, without drawing it (for showing it on
    a screen; someone else may still take it first). `existing` as draw_id's."""
    row = table("settings").get_item(Key={"settingId": f"{COUNTER_PREFIX}{prefix}"}).get("Item")
    if row:
        return f"{prefix}-{int(row['n']) + 1:03d}"
    return next_sequence_id(existing(), "id", prefix)


def ids_of(name, attr):
    """[{"id": ...}] of a table's ids, for starting a counter."""
    return [{"id": r.get(attr)} for r in scan_all(name, ProjectionExpression="#k", ExpressionAttributeNames={"#k": attr})]


def safe_name(name):
    return re.sub(r"[^A-Za-z0-9._-]", "_", str(name))


def cover_image_key(scenario_id, file_name):
    """S3 key for a scenario cover. Both segments are sanitized because the
    scenario id is typed by the user in the wizard, not generated."""
    return f"uploads/scenario-covers/{safe_name(scenario_id)}/{safe_name(file_name)}"


def delete_s3_prefix(bucket, prefix):
    """Remove every object under a prefix (re-uploads leave earlier versions
    behind). Best effort: a failure is logged and swallowed so it can never
    block the DynamoDB delete it accompanies."""
    try:
        paginator = s3_client.get_paginator("list_objects_v2")
        to_delete = [
            {"Key": obj["Key"]}
            for page in paginator.paginate(Bucket=bucket, Prefix=prefix)
            for obj in page.get("Contents", [])
        ]
        for i in range(0, len(to_delete), 1000):
            s3_client.delete_objects(
                Bucket=bucket, Delete={"Objects": to_delete[i : i + 1000]}
            )
    except ClientError as e:
        print(json.dumps({"message": "S3 cleanup failed", "prefix": prefix, "error": str(e)}))


def sign_cover(item):
    """Uploaded covers live in a private bucket, so a bare URL would 403. Swap
    the stored key for a presigned GET. CoverImageID stays a string, so the
    response shape is unchanged and the UI's existing resolver handles it.
    The stored key rides along as coverImageKey (response only), so an editor
    can save the row back without persisting a URL that expires in an hour."""
    key = (item or {}).get("CoverImageID", "")
    if not UPLOAD_BUCKET or not str(key).startswith("uploads/"):
        return item
    signed = dict(item)
    signed["CoverImageID"] = s3_client.generate_presigned_url(
        "get_object",
        Params={"Bucket": UPLOAD_BUCKET, "Key": key},
        ExpiresIn=3600,
    )
    signed["coverImageKey"] = key
    return signed


def cover_key_from_url(value):
    """Undo sign_cover for a cover sent back by the browser: a presigned
    uploads/ URL becomes its S3 key again, so a saved row never holds a link
    that stops working an hour later. Anything else (keys, catalogue names,
    plain links) passes through untouched."""
    if not isinstance(value, str):
        return value
    parts = urlsplit(value.strip())
    if parts.scheme not in ("http", "https") or "X-Amz-" not in parts.query:
        return value
    path = unquote(parts.path)
    start = path.find("/uploads/")
    return path[start + 1 :] if start >= 0 else value


# --- scenario ownership -------------------------------------------------
# Identity is CLIENT-ASSERTED until sign-in (Entra ID) exists: the browser
# names the viewer (GET ?viewer=), the author (POST createdBy) and the actor
# (PUT body / DELETE ?actor=). These rules keep honest users out of each
# other's way; they are NOT a security boundary -- anyone can claim any address.
#
# Row kinds (scenario_kind):
#   template  no createdBy: the fixed seed scenarios, visible to everyone.
#   own       a user's scenario. A draft (private) until its creator publishes
#             it (POST /scenarios/{id}/publish: sharedAt, sharedBy); then
#             shared with everyone and frozen -- edits go through a revision,
#             which the creator publishes onto it. Using a scenario in a
#             campaign, even a sent one, never publishes it: campaigns keep
#             their own copy of the content.
#   copy      copyOf=X: its owner's private edited version of template / shared X,
#             a scenario of its own: X stays as it is and is still listed, and
#             one person may make any number of versions of X.
#   revision  revisionOf=S: its owner's pending edit of their own shared S,
#             published onto S when its owner publishes it (and only then).
# The handler only does I/O; every rule lives in the pure helpers below.

# Landing pages follow the same rules (a template, someone's draft, their
# published page, a copy, a revision); the helpers below take the entity.
SCENARIO_ENTITY = {"table": "scenarios", "id": "scenarioId", "noun": "scenario"}
LANDING_ENTITY = {"table": "landing-pages", "id": "LandingPageID", "noun": "landing page"}

# Kept from the original when a revision's content is published onto it.
PUBLISH_KEPT_FIELDS = frozenset(
    {
        "scenarioId",
        "LandingPageID",
        "createdBy",
        "CreatedOn",
        "copyOf",
        "revisionOf",
        "publishedAt",
        "sharedAt",
        "sharedBy",
        "deletedAt",
        "deletedBy",
    }
)
# Set only by POST /scenarios/{id}/publish (see publish_scenario).
SHARE_MARK_FIELDS = frozenset({"sharedAt", "sharedBy"})
# A PUT can't change who owns a row, where it came from, or whether it was deleted.
PUT_LOCKED_FIELDS = frozenset(
    {"scenarioId", "LandingPageID", "createdBy", "copyOf", "revisionOf", "publishedAt", "deletedAt", "deletedBy"}
    | SHARE_MARK_FIELDS
)
# Set only by DELETE of a shared scenario (see deleted_scenario).
DELETE_MARK_FIELDS = frozenset({"deletedAt", "deletedBy"})
# Response-only annotations (and PUT's actor): dropped from every body.
NEVER_STORED_FIELDS = frozenset({"ownership", "isShared", "replaces", "coverImageKey", "actor"})


def parse_identity(value):
    """A client-asserted email (viewer, actor, createdBy) in comparable form:
    trimmed and lower-cased; '' when absent or not a string."""
    return value.strip().lower() if isinstance(value, str) else ""


def campaign_scenario_refs(campaign_rows):
    """Ids of the scenarios any campaign references, in any status (legacy
    rows too: ScenarioID). Such an id is never handed out again."""
    referenced = set()
    for row in campaign_rows:
        referenced |= {str(row[attr]) for attr in ("scenarioId", "ScenarioID") if row.get(attr)}
    return referenced


def draw_scenario_id(rows, referenced_ids):
    """The next SC-00N from the counter (draw_id), past every id a row or a
    campaign has used; an id some campaign still names is never drawn."""
    seed = lambda: [*({"id": r.get("scenarioId")} for r in rows), *({"id": x} for x in referenced_ids)]  # noqa: E731
    for _ in range(ID_ATTEMPTS):
        sid = draw_id("SC", seed)
        if sid not in referenced_ids:
            return sid
    raise RuntimeError("could not draw a scenario id")


def next_scenario_id(rows, referenced_ids):
    """The next SC-00N id, past every id a row OR a campaign has ever used.
    Campaigns name their scenario by id, so a reissued id would attach an old
    campaign's history to a new scenario. So an id stays retired after its
    row is deleted if any campaign used it."""
    used = [*rows, *({"scenarioId": sid} for sid in referenced_ids)]
    return next_sequence_id(used, "scenarioId", "SC")


def sequence_order(scenario_id):
    """Sort key putting SC-999 before SC-1000 (API ids grow with age)."""
    m = re.match(r"^SC-(\d+)$", str(scenario_id))
    return (0, int(m.group(1)), "") if m else (1, 0, str(scenario_id))


def scenario_kind(row):
    if row.get("copyOf"):
        return "copy"
    if row.get("revisionOf"):
        return "revision"
    return "own" if parse_identity(row.get("createdBy")) else "template"


def is_deleted(row):
    """A shared scenario its owner deleted: kept so the campaigns that used it
    still resolve, but gone from every list."""
    return bool((row or {}).get("deletedAt"))


def is_shared(row):
    """A user's own scenario is shared once its creator has published it."""
    return scenario_kind(row) == "own" and bool(row.get("sharedAt"))


def visible_scenarios(rows, viewer, entity=SCENARIO_ENTITY):
    """The rows `viewer` may see, each annotated (response only) with
    ownership, isShared and replaces. The viewer's pending revision stands in
    for their own shared scenario -- for them alone. Their copies are listed
    beside what they copy: a template (or someone else's shared scenario) is
    never hidden. Published revisions are hidden, and so are deleted scenarios
    and the pending revisions of one."""
    viewer = parse_identity(viewer)
    idk = entity["id"]
    deleted = {str(r.get(idk)) for r in rows if is_deleted(r)}
    rows = [
        r
        for r in rows
        if not is_deleted(r) and not (scenario_kind(r) == "revision" and str(r["revisionOf"]) in deleted)
    ]

    def mine(row):
        return bool(viewer) and parse_identity(row.get("createdBy")) == viewer

    revised = {
        str(row["revisionOf"])
        for row in rows
        if mine(row) and not row.get("publishedAt") and scenario_kind(row) == "revision"
    }

    visible = []
    for row in rows:
        kind, sid = scenario_kind(row), str(row.get(idk))
        shared, replaces = is_shared(row), None
        if kind == "template":
            ownership = "template"
        elif kind == "own" and mine(row):
            if sid in revised:
                continue
            ownership = "mine"
        elif kind == "own":
            if not shared:
                continue
            ownership = "shared"
        elif kind == "copy":
            # Listed beside the scenario it copies, which it never replaces.
            if not mine(row):
                continue
            ownership = "myCopy"
        else:
            if not mine(row) or row.get("publishedAt"):
                continue
            ownership = "myRevision"
            replaces = str(row["revisionOf"])
        visible.append({**row, "ownership": ownership, "isShared": shared, "replaces": replaces})
    return visible


def merged_revision(rev, original):
    """The original with the revision's content but its own identity fields."""
    content = {
        k: v for k, v in rev.items() if k not in PUBLISH_KEPT_FIELDS and k not in NEVER_STORED_FIELDS
    }
    return {**original, **content}


def clean_scenario_input(body, entity=SCENARIO_ENTITY):
    """A POST body as it may be stored: response-only fields, publishedAt, the
    published mark and the deleted mark dropped (only the publishes / DELETE
    set them; a duplicate of a published scenario starts as a draft),
    createdBy lower-cased, copyOf/revisionOf as plain ids, a presigned cover
    URL back to its key. A copy never keeps the copied row's own id (an older
    editor sent it along): the API names that copy instead."""
    item = {
        k: v
        for k, v in body.items()
        if k not in NEVER_STORED_FIELDS
        and k != "publishedAt"
        and k not in DELETE_MARK_FIELDS
        and k not in SHARE_MARK_FIELDS
    }
    author = parse_identity(item.pop("createdBy", None))
    if author:
        item["createdBy"] = author
    for attr in ("copyOf", "revisionOf"):
        ref = item.pop(attr, None)
        ref = "" if ref is None else str(ref).strip()
        if ref:
            item[attr] = ref
    idk = entity["id"]
    if item.get("copyOf") and str(item.get(idk) or "").strip() == item["copyOf"]:
        del item[idk]
    if "CoverImageID" in item:
        item["CoverImageID"] = cover_key_from_url(item["CoverImageID"])
    return item


def scenario_update(existing, body):
    """The row a PUT stores: the body merged over the existing row, minus
    actor, response-only annotations and the fields that fix ownership."""
    updates = {
        k: v
        for k, v in body.items()
        if k not in NEVER_STORED_FIELDS and k not in PUT_LOCKED_FIELDS
    }
    if "CoverImageID" in updates:
        updates["CoverImageID"] = cover_key_from_url(updates["CoverImageID"])
    return {**existing, **updates}


def create_refusal(item, rows, referenced_ids, entity=SCENARIO_ENTITY):
    """Why a POST of `item` (already cleaned) can't go ahead, as an error
    response, or None."""
    idk, noun = entity["id"], entity["noun"]
    copy_of, revision_of = item.get("copyOf"), item.get("revisionOf")
    if copy_of and revision_of:
        return err(400, f"A {noun} can be a copy or a revision, not both")
    if not revision_of:
        # A typed id (a new scenario's, or the one the editor gave a copy) that
        # an old campaign used would inherit its history (see
        # next_scenario_id). A revision's id is the API's, so it never gets here.
        if str(item.get(idk) or "") in referenced_ids:
            return err(409, f"That {noun} ID was used by an earlier campaign; choose another")
        if not copy_of:
            return None
    author = item.get("createdBy")
    if not author:
        return err(400, "createdBy is required for a copy or a revision")
    target_id = copy_of or revision_of
    target = next(
        (r for r in rows if str(r.get(idk)) == target_id and not is_deleted(r)), None
    )
    shared = bool(target) and is_shared(target)
    owner = parse_identity((target or {}).get("createdBy"))
    if copy_of:
        if not target or not (
            scenario_kind(target) == "template" or (shared and owner != author)
        ):
            return err(400, f"copyOf must be a template or someone else's shared {noun}")
        # Each edit of a template is a version of its own: no limit per person.
        return None
    if not shared or owner != author:
        return err(400, f"revisionOf must be one of your own shared {noun}s")
    # One pending revision per scenario and person.
    existing = next(
        (
            r
            for r in rows
            if scenario_kind(r) == "revision"
            and str(r.get("revisionOf")) == target_id
            and parse_identity(r.get("createdBy")) == author
            and not r.get("publishedAt")
        ),
        None,
    )
    if existing:
        return err(
            409,
            f"You already have a pending revision of {target_id}",
            existingId=existing.get(idk),
        )
    return None


def modify_refusal(row, actor, action, entity=SCENARIO_ENTITY):
    """Why `actor` can't PUT (action "edit") or DELETE ("delete") this row, as
    an error response, or None when they can. A draft or copy a campaign used
    may still be deleted: campaigns keep their own copy of the content, and
    next_scenario_id / create_refusal never hand the id out again. The owner
    may delete a published scenario too (see deleted_scenario): others can no
    longer pick it, and the campaigns that used it keep their own copy."""
    noun = entity["noun"]
    actor = parse_identity(actor)
    if not actor:
        return err(400, "actor is required")
    if is_deleted(row):
        return err(404, f"{noun.capitalize()} not found")
    kind = scenario_kind(row)
    if kind == "template":
        if action == "edit":
            return err(403, "Templates can't be edited. Make a copy instead.")
        return err(403, "Templates can't be deleted")
    if parse_identity(row.get("createdBy")) != actor:
        return err(403, f"Only the {noun}'s creator can {action} it")
    # A published revision backs its original's content.
    if kind == "revision" and row.get("publishedAt"):
        return err(409, "Published revisions are kept for campaign history")
    if action == "edit" and is_shared(row):
        return err(
            409,
            f"This {noun} is published, so editing it creates a revision instead",
        )
    return None


def cover_in_use(rows, prefix):
    """Whether a row still shows a cover under `prefix` (a deleted scenario's
    cover folder): a duplicate keeps the cover of the scenario it was made
    from, so that folder must outlive the original."""
    return any(str(r.get("CoverImageID") or "").startswith(prefix) for r in rows)


def deleted_scenario(row, actor, now):
    """The row a DELETE of a shared scenario stores: marked deleted, not
    removed, so the campaigns that used it still resolve its id."""
    return {**row, "deletedAt": now, "deletedBy": parse_identity(actor)}


def revisions_to_discard(rows, scenario_id):
    """When a shared scenario is deleted, its owner's pending revisions go with it."""
    return [
        r
        for r in rows
        if scenario_kind(r) == "revision"
        and str(r["revisionOf"]) == str(scenario_id)
        and not r.get("publishedAt")
    ]


def load_campaign_refs():
    """One projected scan of the campaigns table: the scenario ids they reference."""
    return campaign_scenario_refs(scan_all("campaigns", ProjectionExpression="scenarioId, ScenarioID"))


def write_revision(tbl, revision, original, merged, context=None, entity=SCENARIO_ENTITY):
    """Write a revision's content onto its original, then stamp the revision
    with publishedAt. Returns the stamp, or None when the original changed
    hands, was deleted, or a write failed (the revision stays pending).
    Stamped last, so a failure in between can simply be published again."""
    idk = entity["id"]
    rev_id, orig_id = revision[idk], original[idk]
    try:
        # Only onto the original as read: still there, same owner.
        tbl.put_item(
            Item=merged,
            ConditionExpression=(
                f"attribute_exists({idk}) AND createdBy = :by AND attribute_not_exists(deletedAt)"
            ),
            ExpressionAttributeValues={":by": original["createdBy"]},
        )
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code")
        log(context, "Revision publish skipped", revisionId=rev_id, scenarioId=orig_id, code=code)
        return None
    published_at = datetime.now(UTC).isoformat()
    try:
        tbl.update_item(
            Key={idk: rev_id},
            UpdateExpression="SET publishedAt = :at",
            ConditionExpression=f"attribute_exists({idk}) AND attribute_not_exists(publishedAt)",
            ExpressionAttributeValues={":at": published_at},
        )
    except ClientError as e:
        # A conditional failure means another request stamped it first:
        # published either way.
        if not conditional_failed(e):
            code = e.response.get("Error", {}).get("Code")
            log(context, "Revision stamp failed", revisionId=rev_id, scenarioId=orig_id, code=code)
            return None
    log(context, f"{entity['noun'].capitalize()} revision published", revisionId=rev_id, recordId=orig_id)
    return published_at


def publish_refusal(row, actor, rows, entity=SCENARIO_ENTITY):
    """Why `actor` can't publish this row (POST /scenarios/{id}/publish), as
    an error response, or None. Only a row's creator publishes it: their
    draft, their old-style copy (which becomes a scenario of its own), or
    their pending revision of their own published scenario."""
    idk, noun = entity["id"], entity["noun"]
    actor = parse_identity(actor)
    if not actor:
        return err(400, "actor is required")
    if not row or is_deleted(row):
        return err(404, f"{noun.capitalize()} not found")
    kind = scenario_kind(row)
    if kind == "template":
        return err(409, "Templates are already visible to everyone")
    if parse_identity(row.get("createdBy")) != actor:
        return err(403, f"Only the {noun}'s creator can publish it")
    if kind != "revision":
        return None
    if row.get("publishedAt"):
        return err(409, "These changes are already published")
    original = next((r for r in rows if str(r.get(idk)) == str(row["revisionOf"])), None)
    if (
        not original
        or is_deleted(original)
        or scenario_kind(original) != "own"
        or parse_identity(original.get("createdBy")) != actor
    ):
        return err(409, f"The {noun} these changes were made to is no longer yours to publish")
    return None


def publish_scenario(row, actor, rows, context=None, entity=SCENARIO_ENTITY):
    """Publish a row publish_refusal allowed. A draft or copy is marked
    shared (sharedAt, sharedBy; a copy also stops being one); a revision's
    content goes onto its original now. Returns (status, response body)."""
    idk, noun = entity["id"], entity["noun"]
    tbl = table(entity["table"])
    actor = parse_identity(actor)
    if scenario_kind(row) == "revision":
        original = next(r for r in rows if str(r.get(idk)) == str(row["revisionOf"]))
        merged = merged_revision(row, original)
        if not write_revision(tbl, row, original, merged, context, entity):
            return err(409, f"The {noun} changed while publishing. Reload and try again.")
        return ok({**merged, "ownership": "mine", "isShared": True, "replaces": None})
    if row.get("sharedAt"):
        return ok(row)  # published already: nothing to do
    now = datetime.now(UTC).isoformat()
    expression = "SET sharedAt = :at, sharedBy = :by" + (" REMOVE copyOf" if row.get("copyOf") else "")
    try:
        # Only the row as read: still there, still theirs, not deleted.
        tbl.update_item(
            Key={idk: row[idk]},
            UpdateExpression=expression,
            ConditionExpression=(
                f"attribute_exists({idk}) AND createdBy = :by AND attribute_not_exists(deletedAt)"
            ),
            ExpressionAttributeValues={":at": now, ":by": actor},
        )
    except ClientError as e:
        if conditional_failed(e):
            return err(409, f"The {noun} changed while publishing. Reload and try again.")
        raise
    published = {k: v for k, v in row.items() if k != "copyOf"}
    published.update(sharedAt=now, sharedBy=actor)
    log(context, f"{noun.capitalize()} published", recordId=row[idk])
    return ok({**published, "ownership": "mine", "isShared": True, "replaces": None})


# --- scenario drafts ------------------------------------------------------
#
# The scenario editor's autosave: each person's unpublished scenarios, kept on
# the server so a draft follows them to any browser. One row per
# (owner, draftId). The form is stored zlib-compressed in `body` (its HTML
# shrinks several-fold), so a save costs a few write units on the table's small
# provisioned capacity; `summary` (what the Drafts tab shows) is a JSON string
# the list returns without the form. `rev` counts saves: a save names the rev
# it started from and is refused (409) once the row has moved on, so two windows
# on one draft never silently overwrite each other.
#
# `owner` is client-asserted, like `viewer` and `actor` above, until sign-in
# exists: it keeps honest users apart but is not a security boundary.

# Two editors keep drafts here, in one table (no new table per editor): each
# kind has its own routes and its own id prefix, and its list returns only
# its own rows. ids: prefix + base36 time + random ("SD-saved-before" is the
# scenario editor's fixed id for a draft from before drafts were listed).
DRAFT_KINDS = {
    "scenario-drafts": {"prefix": "SD-", "last_step": 3, "label": "Scenario"},  # four steps, 0-3
    "landing-page-drafts": {"prefix": "LD-", "last_step": 0, "label": "Landing page"},  # one designer
}
DRAFT_ROUTES = frozenset(
    f"{method} /{base}{tail}"
    for base in DRAFT_KINDS
    for method, tail in (("GET", ""), ("GET", "/{id}"), ("PUT", "/{id}"), ("DELETE", "/{id}"))
)
DRAFT_VERSION = 1
DRAFT_LAST_STEP = DRAFT_KINDS["scenario-drafts"]["last_step"]
# Before compression. Well past any real form; bounds the work one request can ask for.
MAX_DRAFT_FORM_BYTES = 4 * 1024 * 1024
# The Drafts card: names, the step, a small cover picture. Every list returns it.
MAX_DRAFT_SUMMARY_BYTES = 48 * 1024
MAX_SAVE_ID_LENGTH = 64
MAX_SAVED_AT_LENGTH = 40
THROTTLED_CODES = frozenset(
    {"ProvisionedThroughputExceededException", "ThrottlingException", "RequestLimitExceeded"}
)
# What the Drafts list returns of each row: everything but the form and the owner.
DRAFT_LISTING_ATTRS = ("draftId", "rev", "savedAt", "updatedAt", "version", "activeTab", "summary")
DRAFT_VERSION_ATTRS = ("rev", "savedAt", "updatedAt", "saveId")

_drafts_dynamodb = None


def drafts_table():
    """The drafts table, through a client that gives up quickly when DynamoDB
    throttles (the table runs on a small provisioned capacity): the browser
    keeps its copy and saves again later, which beats retrying into the Lambda
    timeout. Built on first use, so no other route pays for it.

    With CONTENT_MODEL=v3 it is V3's scenario-drafts: the same rows, copied
    unchanged, so autosave and the scenario or landing page it is for are
    always on the same side (M39). Every save writes the whole row, so the
    copy's copiedAt mark goes with the first one."""
    global _drafts_dynamodb
    if _drafts_dynamodb is None:
        _drafts_dynamodb = boto3.resource(
            "dynamodb", config=Config(retries={"mode": "standard", "max_attempts": 2})
        )
    if v3_enabled():
        try:  # in the Lambda zip, the module sits next to this file
            import vshield_data as data
        except ImportError:  # running from the repository (tests)
            from shared import vshield_data as data
        return _drafts_dynamodb.Table(data.table_name("scenario-drafts"))
    return _drafts_dynamodb.Table(table_name("scenario-drafts"))


def projection(attrs):
    """ProjectionExpression kwargs for `attrs`, every name aliased (several,
    like `owner`, are DynamoDB reserved words)."""
    names = {f"#a{i}": attr for i, attr in enumerate(attrs)}
    return {"ProjectionExpression": ", ".join(names), "ExpressionAttributeNames": names}


def compact_json(value):
    return json.dumps(value, cls=DecimalEncoder, separators=(",", ":"), ensure_ascii=False)


def draft_kind_of(route):
    """The DRAFT_KINDS entry a draft route is for ("GET /landing-page-drafts/{id}" ...)."""
    base = route.split(" ", 1)[1].strip("/").split("/", 1)[0]
    return DRAFT_KINDS[base]


def is_draft_id(value, kind=None):
    prefix = (kind or DRAFT_KINDS["scenario-drafts"])["prefix"]
    return (
        isinstance(value, str)
        and value.startswith(prefix)
        and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value[len(prefix):]) is not None
    )


def draft_step(value, last_step=DRAFT_LAST_STEP):
    """The editor step a draft was on, kept within the editor's steps."""
    if isinstance(value, bool):
        return 0
    try:
        step = int(value)
    except (TypeError, ValueError, OverflowError):
        return 0
    return min(max(step, 0), last_step)


def draft_form_bytes(form_data, edit):
    """A draft's form and edit as stored before compression: compact JSON."""
    return compact_json({"formData": form_data, "edit": edit}).encode("utf-8")


def pack_draft_form(raw):
    """The stored `body`: draft_form_bytes, zlib-compressed."""
    return zlib.compress(raw, 6)


def unpack_draft_form(stored):
    """A stored `body` back into {formData, edit}. boto3 returns binary
    attributes wrapped in a Binary, whose bytes are in `.value`."""
    if stored is None:
        return {"formData": {}, "edit": None}
    data = json.loads(zlib.decompress(bytes(getattr(stored, "value", stored))).decode("utf-8"))
    return {"formData": data.get("formData") or {}, "edit": data.get("edit")}


def draft_summary_json(summary):
    """The Drafts-card summary as stored, a JSON string; its cover picture is
    dropped if that is what makes it too large. None when still too large."""
    summary = dict(summary)
    text = compact_json(summary)
    if len(text.encode("utf-8")) > MAX_DRAFT_SUMMARY_BYTES:
        summary.pop("cover", None)
        text = compact_json(summary)
    return text if len(text.encode("utf-8")) <= MAX_DRAFT_SUMMARY_BYTES else None


def parse_draft_save(body, last_step=DRAFT_LAST_STEP):
    """A PUT /scenario-drafts/{id} body, checked: (fields, None) or (None, problem)."""
    if not isinstance(body, dict):
        return None, "Body must be a JSON object"
    owner = parse_identity(body.get("owner"))
    if not owner:
        return None, "owner is required"
    base_rev = body.get("baseRev", 0)
    if isinstance(base_rev, bool) or not isinstance(base_rev, int) or base_rev < 0:
        return None, "baseRev must be a whole number, 0 or more"
    save_id = body.get("saveId") or ""
    if not isinstance(save_id, str) or len(save_id) > MAX_SAVE_ID_LENGTH:
        return None, f"saveId must be text of at most {MAX_SAVE_ID_LENGTH} characters"
    draft = body.get("draft")
    if not isinstance(draft, dict):
        return None, "draft is required"
    version = draft.get("version")
    if isinstance(version, bool) or version != DRAFT_VERSION:
        return None, f"draft.version must be {DRAFT_VERSION}"
    form_data = draft.get("formData")
    if not isinstance(form_data, dict):
        return None, "draft.formData must be an object"
    edit = draft.get("edit")
    if edit is not None and not isinstance(edit, dict):
        return None, "draft.edit must be an object"
    summary = body.get("summary")
    if summary is None:
        summary = {}
    if not isinstance(summary, dict):
        return None, "summary must be an object"
    saved_at = draft.get("savedAt")
    if not isinstance(saved_at, str) or len(saved_at) > MAX_SAVED_AT_LENGTH:
        saved_at = ""
    return {
        "owner": owner,
        "baseRev": base_rev,
        "saveId": save_id,
        "savedAt": saved_at,
        "activeTab": draft_step(draft.get("activeTab"), last_step),
        "formData": form_data,
        "edit": edit,
        "summary": summary,
    }, None


def draft_listing(row, last_step=DRAFT_LAST_STEP):
    """What the Drafts list shows of a stored row: never the form."""
    try:
        summary = json.loads(row.get("summary") or "{}")
    except (TypeError, ValueError):
        summary = {}
    return {
        "draftId": row.get("draftId"),
        "rev": row.get("rev", 0),
        "savedAt": row.get("savedAt", ""),
        "updatedAt": row.get("updatedAt", ""),
        "version": row.get("version", DRAFT_VERSION),
        "activeTab": draft_step(row.get("activeTab"), last_step),
        "summary": summary if isinstance(summary, dict) else {},
    }


def draft_version_info(row):
    """Which save a row holds (a 409 tells the client), or None for no row."""
    if not row:
        return None
    return {attr: row.get(attr, 0 if attr == "rev" else "") for attr in DRAFT_VERSION_ATTRS}


def newest_drafts_first(listings):
    return sorted(
        listings,
        key=lambda d: (str(d.get("savedAt") or ""), str(d.get("updatedAt") or "")),
        reverse=True,
    )


def save_scenario_draft(draft_id, body, context, kind=None):
    kind = kind or DRAFT_KINDS["scenario-drafts"]
    fields, problem = parse_draft_save(body, kind["last_step"])
    if problem:
        return err(400, problem)
    summary = draft_summary_json(fields["summary"])
    if summary is None:
        return err(400, f"summary is too large (limit {MAX_DRAFT_SUMMARY_BYTES // 1024} KB)")
    raw = draft_form_bytes(fields["formData"], fields["edit"])
    if len(raw) > MAX_DRAFT_FORM_BYTES:
        log(context, f"{kind['label']} draft too large", draftId=draft_id, bytes=len(raw))
        return size_error(len(raw))
    packed = pack_draft_form(raw)

    now = datetime.now(UTC).isoformat()
    base_rev = fields["baseRev"]
    item = {
        "owner": fields["owner"],
        "draftId": draft_id,
        "rev": base_rev + 1,
        "saveId": fields["saveId"],
        "savedAt": fields["savedAt"] or now,
        "updatedAt": now,
        "version": DRAFT_VERSION,
        "activeTab": fields["activeTab"],
        "summary": summary,
    }
    size = len(compact_json(item).encode("utf-8")) + len(packed)
    if size > MAX_ITEM_BYTES:
        log(context, f"{kind['label']} draft too large", draftId=draft_id, bytes=size)
        return size_error(size)
    item["body"] = packed

    if base_rev == 0:
        condition = {"ConditionExpression": "attribute_not_exists(draftId)"}
    else:
        condition = {
            "ConditionExpression": "#rev = :base",
            "ExpressionAttributeNames": {"#rev": "rev"},
            "ExpressionAttributeValues": {":base": base_rev},
        }
    tbl = drafts_table()
    try:
        tbl.put_item(Item=item, **condition)
    except ClientError as e:
        if not conditional_failed(e):
            raise
        current = tbl.get_item(
            Key={"owner": fields["owner"], "draftId": draft_id},
            ConsistentRead=True,
            **projection(DRAFT_VERSION_ATTRS),
        ).get("Item")
        log(
            context,
            f"{kind['label']} draft save conflict",
            draftId=draft_id,
            baseRev=base_rev,
            currentRev=int(current.get("rev", 0)) if current else None,
        )
        return err(
            409,
            "This draft was changed somewhere else since this save began",
            code="DRAFT_CONFLICT",
            current=draft_version_info(current),
        )
    return ok({key: item[key] for key in ("draftId", "rev", "savedAt", "updatedAt", "saveId")})


def scenario_drafts(route, event, params, context):
    """GET (list / one), PUT and DELETE /scenario-drafts and
    /landing-page-drafts; see the notes above."""
    kind = draft_kind_of(route)
    method, path = route.split(" ", 1)
    one = path.endswith("/{id}")
    try:
        if method == "PUT":
            draft_id = params.get("id", "")
            if not is_draft_id(draft_id, kind):
                return err(400, "Not a draft id")
            try:
                body = parse_body(event)
            except ValueError:
                return err(400, "Body must be valid JSON")
            return save_scenario_draft(draft_id, body, context, kind)

        owner = parse_identity((event.get("queryStringParameters") or {}).get("owner"))
        if not owner:
            return err(400, "owner is required")

        if method == "GET" and not one:
            tbl = drafts_table()
            rows = []
            kwargs = {
                # only this editor's drafts: they share the table, not the list
                "KeyConditionExpression": Key("owner").eq(owner)
                & Key("draftId").begins_with(kind["prefix"]),
                "ConsistentRead": True,
                **projection(DRAFT_LISTING_ATTRS),
            }
            while True:
                resp = tbl.query(**kwargs)
                rows.extend(resp.get("Items", []))
                if not resp.get("LastEvaluatedKey"):
                    break
                kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
            listings = newest_drafts_first([draft_listing(row, kind["last_step"]) for row in rows])
            return ok(listings, count=len(listings))

        draft_id = params.get("id", "")
        if not is_draft_id(draft_id, kind):
            return err(400, "Not a draft id")
        key = {"owner": owner, "draftId": draft_id}

        if method == "GET":
            row = drafts_table().get_item(Key=key, ConsistentRead=True).get("Item")
            if not row:
                return err(404, "Draft not found")
            return ok({**draft_listing(row, kind["last_step"]), **unpack_draft_form(row.get("body"))})

        # DELETE: done whether or not there was a row, so a retried delete is fine.
        drafts_table().delete_item(Key=key)
        return respond(204, {"data": None})

    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        if code not in THROTTLED_CODES:
            raise
        log(context, f"{kind['label']} drafts throttled", route=route, code=code)
        return err(
            503,
            "Drafts are busy right now; your work is kept in this browser and saved shortly",
            code="BUSY",
        )


# --- levels and points standing ----------------------------------------------
#
# The points ledger (written by the points-engine Lambda from the events
# stream) holds, per person (`owner`, their email): one row per action per
# campaign ("E#<campaignId>#<rule>", with its `delta`) and a running total
# ("TOTAL", `points`). A level is worked out from the total on every read,
# never stored, so a change to this table needs no data migration.
#
# Same table as frontend/VShield/src/services/levels.js (tests check the two
# agree): a band includes its lower number, not its upper one; the ends are
# open. ids: L<level>G<grade>, L0, LN1 / LN2 for Levels -1 / -2.

LEVEL_FAMILIES = {
    "L1": (1, "New Joiner", "Beginner", "Unknown"),
    "L2": (2, "Aware User", "Learning", "Medium Risk"),
    "L3": (3, "Safe Handler", "Improving", "Medium-Low"),
    "L4": (4, "Phish Catcher", "Strong", "Low Risk"),
    "L5": (5, "Security Champion", "Expert", "Very Low"),
    "L6": (6, "Security Defender", "Elite", "Minimal Risk"),
    "L7": (7, "Cyber Guardian", "Top Tier", "Trusted"),
    "L0": (0, "Awareness Needed", "Novice", "High Risk"),
    "LN1": (-1, "Vulnerable User", "At Risk", "Very High Risk"),
    "LN2": (-2, "Critical Risk", "Critical", "Severe Risk"),
}
# (family, grade, min, max), lowest first; min counts, max doesn't; None = open.
LEVEL_BANDS = (
    ("LN2", None, None, -200),
    ("LN1", None, -200, -100),
    ("L0", None, -100, 0),
    ("L1", 1, 0, 50), ("L1", 2, 50, 100), ("L1", 3, 100, 150),
    ("L2", 1, 150, 200), ("L2", 2, 200, 250), ("L2", 3, 250, 300),
    ("L3", 1, 300, 450), ("L3", 2, 450, 600), ("L3", 3, 600, 750),
    ("L4", 1, 750, 950), ("L4", 2, 950, 1150), ("L4", 3, 1150, 1300),
    # From Level 5 up each grade takes longer (same table as the front end).
    ("L5", 1, 1300, 1700), ("L5", 2, 1700, 2100), ("L5", 3, 2100, 2550),
    ("L6", 1, 2550, 3150), ("L6", 2, 3150, 3750), ("L6", 3, 3750, 4400),
    ("L7", 1, 4400, 5200), ("L7", 2, 5200, 6050), ("L7", 3, 6050, None),
)
LEVELS = tuple(
    {
        "id": f"{family}G{grade}" if grade else family,
        "level": LEVEL_FAMILIES[family][0],
        "grade": grade,
        "name": LEVEL_FAMILIES[family][1],
        "label": LEVEL_FAMILIES[family][2],
        "risk": LEVEL_FAMILIES[family][3],
        "min": lo,
        "max": hi,
        "rank": rank,
    }
    for rank, (family, grade, lo, hi) in enumerate(LEVEL_BANDS)
)
LEDGER_TOTAL = "TOTAL"
STANDING_HISTORY = 10  # latest changes returned
STANDING_ROUTES = frozenset({"GET /standing", "GET /levels", "GET /leaderboard"})


def level_for(points):
    """The level a points total earns."""
    return next(
        lvl
        for lvl in LEVELS
        if (lvl["min"] is None or points >= lvl["min"]) and (lvl["max"] is None or points < lvl["max"])
    )


def progress_for(points):
    """Next level up, points still needed, and how far along this band (0-100).
    Level -2 has no floor; its bar is drawn as if it started at -400."""
    lvl = level_for(points)
    nxt = LEVELS[lvl["rank"] + 1] if lvl["rank"] + 1 < len(LEVELS) else None
    if not nxt:
        return {"nextLevelId": None, "toNext": 0, "pct": 100}
    lo = lvl["min"] if lvl["min"] is not None else min(-400, points)
    pct = round(min(100, max(0, (points - lo) / (lvl["max"] - lo) * 100)))
    return {"nextLevelId": nxt["id"], "toNext": lvl["max"] - points, "pct": pct}


def standing_view(email, rows):
    """GET /standing's answer from a person's ledger rows: points, level,
    progress, best level reached (the highest running total) and the latest
    changes. Someone with no rows is a New Joiner on 0 points."""
    total = next((r for r in rows if r.get("entryId") == LEDGER_TOTAL), None)
    entries = sorted(
        (r for r in rows if str(r.get("entryId", "")).startswith("E#")),
        key=lambda r: (str(r.get("at", "")), str(r.get("entryId", ""))),
    )
    running = best = 0
    for e in entries:
        running += int(e.get("delta", 0))
        best = max(best, running)
    points = int(total["points"]) if total and "points" in total else running
    best = max(best, points)
    level = level_for(points)
    return {
        "email": email,
        "known": bool(entries or total),
        "points": points,
        "levelId": level["id"],
        **progress_for(points),
        "bestLevelId": level_for(best)["id"],
        "history": [
            {
                "rule": e.get("rule"),
                "delta": int(e.get("delta", 0)),
                "campaignId": e.get("campaignId"),
                "campaignName": e.get("campaignName") or "",
                "at": e.get("at"),
            }
            for e in reversed(entries[-STANDING_HISTORY:])
        ],
        "updatedAt": (total or {}).get("updatedAt"),
    }


# --- achievements ---------------------------------------------------------------
#
# The badges a person earns for what they do, worked out from the ledger rows
# GET /standing has already read (every entry, not just the latest ten) and
# their rank, so they cost no extra reads. Count-based ones never go away,
# since entries are never removed; Safe Handler ends at the first click and
# Top 10 follows the live rank. Names, how-to text and pictures live in the
# front end (src/Achievements/achievements.js), keyed by these ids.

COUNTED_RULES = ("Reported", "Trained", "Evaluated", "Clicked", "Compromised")
FELL_FOR = ("Clicked", "Compromised")


def rule_counts(entries):
    """How many entries of each scored rule a person has: {rule: n}."""
    counts = dict.fromkeys(COUNTED_RULES, 0)
    for e in entries:
        if e.get("rule") in counts:
            counts[e["rule"]] += 1
    return counts


def achievements_for(entries, counts, points, rank):
    """The ids of the achievements earned, in the front end's order (easiest
    first, so the last is the hardest one earned). `entries` are oldest first.
    They are meant to be hard to get:
      first-report      the person's very first scored action is a report
      sharp-eye         10 reports
      quick-reporter    25 reports
      safe-handler      10 reports, never clicked or gave details
      trained           3 training paths finished
      quiz-ace          5 evaluations passed
      top-10            in the top 10 with at least 1,000 points
      point-collector   2,000 points
      comeback          after their first click (or given details), 5 reports
                        in a row with no new slip
      lifelong-learner  10 training paths finished
    """
    slipped = counts["Clicked"] + counts["Compromised"] > 0
    scored = [e for e in entries if e.get("rule") in COUNTED_RULES]
    first_slip = next((i for i, e in enumerate(scored) if e.get("rule") in FELL_FOR), None)
    rules = (
        ("first-report", bool(scored) and scored[0].get("rule") == "Reported"),
        ("sharp-eye", counts["Reported"] >= 10),
        ("quick-reporter", counts["Reported"] >= 25),
        ("safe-handler", counts["Reported"] >= 10 and not slipped),
        ("trained", counts["Trained"] >= 3),
        ("quiz-ace", counts["Evaluated"] >= 5),
        ("top-10", isinstance(rank, int) and 1 <= rank <= 10 and points >= 1000),
        ("point-collector", points >= 2000),
        ("comeback", first_slip is not None and longest_report_run(scored[first_slip + 1:]) >= 5),
        ("lifelong-learner", counts["Trained"] >= 10),
    )
    return [aid for aid, earned in rules if earned]


def longest_report_run(entries):
    """The most reports in a row with no click or given details between them
    (trainings and evaluations don't break a run)."""
    best = run = 0
    for e in entries:
        rule = e.get("rule")
        if rule == "Reported":
            run += 1
            best = max(best, run)
        elif rule in FELL_FOR:
            run = 0
    return best


# --- the global leaderboard ---------------------------------------------------
#
# Every person's TOTAL row carries board = "GLOBAL", so the ledger's sparse
# index board-points-index lists all totals already sorted by points. The
# whole board (up to BOARD_READ_MAX people) is read at most once a minute per
# Lambda instance; names and departments come from the users table (by
# email), read at most every five minutes.
#
# GET /leaderboard?viewer=&role=&page=&size= (with `size`) answers one page,
# as the Leaderboard reads it (leaderboard_page): the podium, one page of the
# ranks after it, the viewer's row and the one above it, and the departments
# ranked. Without `size` it answers the first LEADERBOARD_MAX rows, as before.
#
# Rank is the place in that order (points high to low, then email), so the
# leaderboard and GET /standing always agree. A level below zero is shown only
# to its owner and to an Admin; `role` is client-asserted like `viewer`, so
# this keeps honest users apart but is not a security boundary until sign-in
# exists.

LEADERBOARD_MAX = 5000  # rows in the unpaged answer
BOARD_READ_MAX = 250_000  # totals read for ranks (every person at production size)
BOARD_PAGE_MAX = 200

# GET /user-lists/{id}/members: a page at a time (`size`, then `after` = the
# `next` the previous page gave), A to Z by address, optionally searched
# (`q`, in the address or the name). Without `size` (screens from before
# paging): up to MEMBERS_ALL_MAX, with `next` when there are more.
MEMBERS_PAGE_MAX = 1000
MEMBERS_ALL_MAX = 5000
# A search reads at most this many members per request, then answers with
# what it found and a `next` to carry on from (a list's members are not
# indexed by name).
MEMBERS_SEARCH_BUDGET = 20000


# --- where the lists, their members and the sender addresses are ----------
# Today's tables, or the V3 ones (LISTS_MODEL=v3, shared/v3_lists_store.py,
# decision M29). Both answer with today's rows, so the routes keep their logic.
LIST_KEYS = {"user-lists": "userListId", "sender-identities": "id"}


class LegacyLists:
    """Today's user-lists, user-list-members and sender-identities.
    v3_lists_store.V3Lists has the same operations on the V3 tables."""

    def table(self, name):
        return table(name)

    def all(self, name):
        return scan_all(name)

    def get(self, name, row_id):
        return get_one(name, {LIST_KEYS[name]: row_id})

    def put(self, name, row):
        table(name).put_item(Item=row)
        return row

    def delete(self, name, row_id):
        table(name).delete_item(Key={LIST_KEYS[name]: row_id})

    def update_list(self, list_id, sets, removes=(), expect=None, return_new=False):
        attr, values = {}, {}
        parts = []
        for i, (name, value) in enumerate(sets.items()):
            attr[f"#s{i}"], values[f":s{i}"] = name, value
            parts.append(f"#s{i} = :s{i}")
        expr = "SET " + ", ".join(parts)
        if removes:
            attr.update({f"#r{i}": name for i, name in enumerate(removes)})
            expr += " REMOVE " + ", ".join(f"#r{i}" for i in range(len(removes)))
        kwargs = {}
        if expect:
            for i, (name, value) in enumerate(expect.items()):
                attr[f"#c{i}"], values[f":c{i}"] = name, value
            kwargs["ConditionExpression"] = " AND ".join(f"#c{i} = :c{i}" for i in range(len(expect)))
        got = table("user-lists").update_item(
            Key={"userListId": list_id}, UpdateExpression=expr, ExpressionAttributeNames=attr,
            ExpressionAttributeValues=values, ReturnValues="ALL_NEW" if return_new else "NONE", **kwargs,
        )
        return got["Attributes"] if return_new else None


_v3_lists = None


def lists_v3():
    return os.environ.get("LISTS_MODEL", "").strip().lower() == "v3"


def lists_store():
    """Where the lists, members and senders are (LISTS_MODEL), loaded on first use."""
    global _v3_lists
    if not lists_v3():
        return LegacyLists()
    if _v3_lists is None:
        try:  # in the Lambda zip, the module sits next to this file
            import v3_lists_store as module
        except ImportError:  # running from the repository (tests)
            from shared import v3_lists_store as module
        _v3_lists = module.V3Lists(dynamodb=dynamodb)
    return _v3_lists


def member_rows(items):
    """Member rows as today's (the copy's bookkeeping left out in V3)."""
    if not lists_v3():
        return items
    try:
        import v3_lists as module
    except ImportError:
        from shared import v3_lists as module
    return [module.member_to_legacy(i) for i in items]


def members_page(list_id, size=None, after=None, q=None):
    """(members, next): up to `size` of a list's members after `after`."""
    try:
        size = max(1, min(int(size), MEMBERS_PAGE_MAX)) if size not in (None, "") else MEMBERS_ALL_MAX
    except (TypeError, ValueError):
        size = MEMBERS_PAGE_MAX
    needle = str(q or "").strip()
    kwargs = {"KeyConditionExpression": Key("userListId").eq(list_id)}
    if needle:
        kwargs["FilterExpression"] = Attr("email").contains(needle.lower()) | Attr("userName").contains(needle)
    if after:
        kwargs["ExclusiveStartKey"] = {"userListId": list_id, "email": str(after)}
    members, read = [], 0
    while True:
        page = lists_store().table("user-list-members").query(
            Limit=min(1000, MEMBERS_SEARCH_BUDGET - read) if needle else 1000, **kwargs)
        read += page.get("ScannedCount", 0)
        items = member_rows(page.get("Items", []))
        for i, item in enumerate(items):
            members.append(item)
            if len(members) == size:
                # more may follow: carry on after the last one handed out
                more = page.get("LastEvaluatedKey") or i < len(items) - 1
                return members, (item["email"] if more else None)
        last = page.get("LastEvaluatedKey")
        if not last:
            return members, None
        if needle and read >= MEMBERS_SEARCH_BUDGET:
            return members, last["email"]
        kwargs["ExclusiveStartKey"] = last
LEADERBOARD_TTL_SECONDS = 60
PEOPLE_TTL_SECONDS = 300
ADMIN_ROLES = frozenset({"Admin"})
_board_cache = {"at": 0.0, "totals": None}
_people_cache = {"at": 0.0, "people": None}


def board_totals():
    """[(email, points)], points high to low then email; cached briefly."""
    now = time.monotonic()
    if _board_cache["totals"] is not None and now - _board_cache["at"] < LEADERBOARD_TTL_SECONDS:
        return _board_cache["totals"]
    totals, kwargs = [], {
        "IndexName": "board-points-index",
        "KeyConditionExpression": Key("board").eq("GLOBAL"),
        "ScanIndexForward": False,
    }
    ledger = owned_table("points-ledger")
    while len(totals) < BOARD_READ_MAX:
        resp = ledger.query(**kwargs)
        totals.extend((str(i["owner"]), int(i.get("points", 0))) for i in resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
    totals = sorted(totals[:BOARD_READ_MAX], key=lambda t: (-t[1], t[0]))
    _board_cache.update(at=now, totals=totals)
    return totals


# --- where assignments, the points ledger and the rules are ---------------------
# Today's tables, or the V3 ones (PROGRESS_MODEL=v3, shared/v3_progress.py,
# decisions M31, M32). Both answer with today's rows, so the routes keep
# their logic.

def progress_v3():
    return os.environ.get("PROGRESS_MODEL", "").strip().lower() == "v3"


def v3_progress():
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_progress as module
        import vshield_data as data
    except ImportError:  # running from the repository (tests)
        from shared import v3_progress as module
        from shared import vshield_data as data
    return module, data


class V3Owned:
    """A V3 assignments or ledger table behind today's call shapes (query,
    get_item, put_item, update_item, scan): keys renamed on the way in, rows
    mapped back on the way out, and `version` moved on by every write (M31)."""

    def __init__(self, name):
        self.vp, data = v3_progress()
        self.name = name
        self.tbl = dynamodb.Table(data.table_name(name))

    def _key(self, key):
        return self.vp.key(self.name, key["owner"], key[self.vp.SECOND_KEY[self.name]])

    def _back(self, item):
        return self.vp.to_legacy(self.name, item) if item else item

    def _page(self, resp):
        return {**resp, "Items": [self._back(i) for i in resp.get("Items", [])]}

    def query(self, **kwargs):
        if kwargs.get("IndexName") == "path-assignedAt-index":
            kwargs["KeyConditionExpression"] = Key("trainingPathId").eq(kwargs.pop("path_id"))
        elif "owner" in kwargs:
            kwargs["KeyConditionExpression"] = Key("userEmail").eq(str(kwargs.pop("owner")).lower())
        return self._page(self.tbl.query(**kwargs))

    def scan(self, **kwargs):
        return self._page(self.tbl.scan(**kwargs))

    def get_item(self, Key, **kwargs):  # noqa: N803 - boto3's own name
        item = self.tbl.get_item(Key=self._key(Key), **kwargs).get("Item")
        return {"Item": self._back(item)} if item else {}

    def put_item(self, Item, **kwargs):  # noqa: N803
        self.tbl.put_item(Item={**self.vp.to_v3(self.name, Item), "version": 1}, **kwargs)
        return {}

    def update_item(self, Key, UpdateExpression, **kwargs):  # noqa: N803
        values = {**kwargs.pop("ExpressionAttributeValues", {}), ":vOne": 1}
        resp = self.tbl.update_item(Key=self._key(Key), UpdateExpression=self.vp.with_version(UpdateExpression),
                                    ExpressionAttributeValues=values,
                                    **kwargs)
        return {**resp, "Attributes": self._back(resp["Attributes"])} if "Attributes" in resp else resp


class LegacyOwned:
    """Today's table with the same call shapes as V3Owned."""

    def __init__(self, name):
        self.tbl = table(name)

    def query(self, **kwargs):
        if kwargs.get("IndexName") == "path-assignedAt-index":
            kwargs["KeyConditionExpression"] = Key("TrainingPathID").eq(kwargs.pop("path_id"))
        elif "owner" in kwargs:
            kwargs["KeyConditionExpression"] = Key("owner").eq(kwargs.pop("owner"))
        return self.tbl.query(**kwargs)

    def scan(self, **kwargs):
        return self.tbl.scan(**kwargs)

    def get_item(self, **kwargs):
        return self.tbl.get_item(**kwargs)

    def put_item(self, **kwargs):
        return self.tbl.put_item(**kwargs)

    def update_item(self, **kwargs):
        return self.tbl.update_item(**kwargs)


def owned_table(name):
    """training-assignments or points-ledger, where PROGRESS_MODEL says."""
    return V3Owned(name) if progress_v3() else LegacyOwned(name)


def owned_query(name, **kwargs):
    """Every row of a query (owner=..., or IndexName and path_id=...), paged."""
    rows, tbl = [], owned_table(name)
    while True:
        resp = tbl.query(**kwargs)
        rows.extend(resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            return rows
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]


def owned_scan(name):
    rows, tbl, kwargs = [], owned_table(name), {}
    while True:
        resp = tbl.scan(**kwargs)
        rows.extend(resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            return rows
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]


def rules_state():
    """The gamification rules as today's rows (one per event), and the V3
    DEFAULT row's version (None on today's tables): the Gamification Engine
    sends it back with a change, so two people never overwrite each other."""
    if not progress_v3():
        return scan_all("gamification-rules"), None
    vp, data = v3_progress()
    item = dynamodb.Table(data.table_name("gamification-rules")).get_item(
        Key={"scopeId": vp.DEFAULT_SCOPE}).get("Item")
    return vp.rules_to_legacy(item), int((item or {}).get("version") or 0)


def rules_rows():
    """The gamification rules as today's rows (one per event)."""
    return rules_state()[0]


class RulesChanged(Exception):
    """Someone else changed the rules since the editor read them."""


def set_rule_points(event_operation, points, by, on, expected=None):
    """One rule's new points -> (today's row, the rules' version), or None for
    no such rule (only the seeded rules exist; an unknown name must not quietly
    create one). With `expected` (the version the editor read), a change made
    in between is refused: RulesChanged."""
    if not progress_v3():
        try:
            return table("gamification-rules").update_item(
                Key={"EventOperation": event_operation},
                UpdateExpression="SET PointsAssigned = :points, ModifiedBy = :by, LastModifiedOn = :on",
                ConditionExpression="attribute_exists(EventOperation)",
                ExpressionAttributeValues={":points": points, ":by": by, ":on": on},
                ReturnValues="ALL_NEW",
            )["Attributes"], None
        except ClientError as e:
            if conditional_failed(e):
                return None
            raise
    vp, data = v3_progress()
    tbl = dynamodb.Table(data.table_name("gamification-rules"))
    column = vp.rule_column(tbl.get_item(Key={"scopeId": vp.DEFAULT_SCOPE}).get("Item"), event_operation)
    if not column:
        return None
    condition, values = "attribute_exists(#lr.#c)", {":points": points, ":by": by, ":on": on, ":one": 1,
                                                    ":at": iso_now()}
    if expected is not None:
        condition += " AND version = :expected"
        values[":expected"] = expected
    try:
        item = tbl.update_item(
            Key={"scopeId": vp.DEFAULT_SCOPE},
            UpdateExpression="SET #c = :points, #lr.#c.ModifiedBy = :by, #lr.#c.LastModifiedOn = :on, "
            "modifiedAt = :at, modifiedBy = :by ADD version :one",
            ConditionExpression=condition,
            ExpressionAttributeNames={"#c": column, "#lr": vp.LEGACY_RULES},
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as e:
        if not conditional_failed(e):
            raise
        if expected is not None:
            raise RulesChanged() from None  # the rule was there a moment ago: the version moved on
        return None
    row = next(r for r in vp.rules_to_legacy(item) if r.get("EventOperation") == event_operation)
    return row, int(item.get("version") or 0)


# --- the people directory (GET /users) ---------------------------------------
#
# The users table read at most once every PEOPLE_TTL_SECONDS per instance, and
# only the columns the app uses (the rest, e.g. managerEmail, jobTitle and the
# old seed stats, never leave the server). Nothing in the app writes the
# table, so five minutes stale is the same as CloudFront's shared copy.
#   GET /users             -> everyone, USER_FIELDS (at most USERS_UNPAGED_MAX:
#                             the screens move to the paged form below)
#   GET /users?role=<role> -> who can sign in with a role (the login picker:
#                             their own role, or everyone for Regular User),
#                             LOGIN_FIELDS only, active people only
#   GET /users?limit=N[&q=text][&role=<role>][&next=token]
#                          -> one page of the directory, A to Z by name
#                             (directory_page)
#   POST /users/lookup     -> the people with these emails (lookup_people)
USER_FIELDS = ("UserID", "UserName", "UserEMailID", "Department", "Country", "role", "active", "HookRate%", "ReportRate%")
LOGIN_FIELDS = ("UserID", "UserName", "UserEMailID", "Department", "Country", "role")
EVERYONE_ROLE = "Regular User"
_users_cache = {"at": 0.0, "rows": None}


_v3_people = None


def people_v3():
    return os.environ.get("PEOPLE_MODEL", "").strip().lower() == "v3"


def v3_people_module():
    """shared/v3_people.py (PEOPLE_MODEL=v3, decision M28)."""
    try:  # in the Lambda zip, the module sits next to this file
        import v3_people as module
    except ImportError:  # running from the repository (tests)
        from shared import v3_people as module
    return module


def v3_people():
    """People on the V3 table, answered as today's rows."""
    global _v3_people
    if _v3_people is None:
        _v3_people = v3_people_module().V3People(dynamodb=dynamodb)
    return _v3_people


def user_rows():
    """Every users row, USER_FIELDS only; cached."""
    now = time.monotonic()
    if _users_cache["rows"] is not None and now - _users_cache["at"] < PEOPLE_TTL_SECONDS:
        return _users_cache["rows"]
    if people_v3():
        rows = v3_people().all(USER_FIELDS)
        _users_cache.update(at=now, rows=rows)
        return rows
    names = {f"#u{i}": f for i, f in enumerate(USER_FIELDS)}
    rows = scan_all("users", ProjectionExpression=", ".join(names), ExpressionAttributeNames=names)
    _users_cache.update(at=now, rows=rows)
    return rows


def users_view(rows, role=None):
    """GET /users's rows: everyone, or the people who can sign in with `role`."""
    if not role:
        return rows
    return [
        {k: u[k] for k in LOGIN_FIELDS if k in u}
        for u in rows
        if u.get("active") is not False and (role == EVERYONE_ROLE or u.get("role") == role)
    ]


# --- the paged directory ----------------------------------------------------
# The users table's directory-index (infra/terraform/tables.tf) lists everyone
# A to Z: directory = "ALL" on every row, nameKey = lower-case name + "#" +
# UserID, searchText = lower-case name, email and department. A request reads
# at most DIRECTORY_READ_PAGES index pages (each up to 1 MB), so a search that
# matches few people still answers quickly: it returns what it found so far
# and a `next` token to carry on from there. With PEOPLE_MODEL=v3 the same
# index is on the V3 table, with the email in nameKey and the token (M28).
DIRECTORY_INDEX = "directory-index"
DIRECTORY_KEY = "ALL"
DIRECTORY_DEFAULT_LIMIT = 50
DIRECTORY_MAX_LIMIT = 200
DIRECTORY_READ_PAGES = 4
DIRECTORY_MAX_QUERY = 100
USERS_UNPAGED_MAX = 5000
LOOKUP_MAX = 200
DIRECTORY_ONLY = ("directory", "nameKey", "searchText")


def directory_limit(raw):
    if raw in (None, ""):
        return DIRECTORY_DEFAULT_LIMIT
    try:
        n = int(str(raw))
    except ValueError:
        raise ValueError("limit must be a whole number") from None
    if not 1 <= n <= DIRECTORY_MAX_LIMIT:
        raise ValueError(f"limit must be between 1 and {DIRECTORY_MAX_LIMIT}")
    return n


def encode_page_token(row):
    """The token for the page after `row` (its directory-index key, nothing else)."""
    if people_v3():
        raw = json.dumps({"n": str(row["nameKey"]), "e": str(row["userEmail"])}, separators=(",", ":"))
        return urlsafe_b64encode(raw.encode()).decode().rstrip("=")
    raw = json.dumps({"n": str(row["nameKey"]), "u": str(row["UserID"])}, separators=(",", ":"))
    return urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_page_token(token):
    """ExclusiveStartKey from a `next` token; ValueError if it is not one of ours."""
    if not token:
        return None
    try:
        text = str(token)
        data = json.loads(urlsafe_b64decode(text + "=" * (-len(text) % 4)).decode())
        name_key, user_id = data["n"], data["e" if people_v3() else "u"]
    except (ValueError, KeyError, TypeError, UnicodeDecodeError):
        raise ValueError("next is not a valid page token") from None
    if not (isinstance(name_key, str) and isinstance(user_id, str)) or not name_key or not user_id \
            or len(name_key) > 512 or len(user_id) > 320:
        raise ValueError("next is not a valid page token")
    return {"directory": DIRECTORY_KEY, "nameKey": name_key, "userEmail" if people_v3() else "UserID": user_id}


def directory_row(row, role=None):
    """A directory row as the screens read it: login fields for the picker."""
    if people_v3():
        row = v3_people_module().to_legacy(row)
    fields = LOGIN_FIELDS if role else USER_FIELDS
    return {k: row[k] for k in fields if k in row}


def directory_page(limit=None, next_token=None, q=None, role=None):
    """One page of the directory, A to Z by name: {"items", "next"}.

    `q` matches anywhere in a person's name, email or department (case
    ignored). `role` is the login picker's: active people with that role, or
    everyone active for Regular User. `next` is None after the last page."""
    n = directory_limit(limit)
    start = decode_page_token(next_token)
    needle = " ".join(str(q or "").lower().split())[:DIRECTORY_MAX_QUERY]
    filters = []
    if needle:
        filters.append(Attr("searchText").contains(needle))
    if role:
        filters.append(Attr("active").not_exists() | Attr("active").ne(False))
        if role != EVERYONE_ROLE:
            filters.append(Attr("role").eq(role))
    kwargs = {"IndexName": DIRECTORY_INDEX, "KeyConditionExpression": Key("directory").eq(DIRECTORY_KEY)}
    if filters:
        expr = filters[0]
        for f in filters[1:]:
            expr = expr & f
        kwargs["FilterExpression"] = expr
    found, last = [], start
    for _ in range(DIRECTORY_READ_PAGES):
        if last:
            kwargs["ExclusiveStartKey"] = last
        resp = directory_table().query(**kwargs)
        for row in resp.get("Items", []):
            found.append(row)
            if len(found) == n:
                # stopped inside the page: carry on right after this person
                return {"items": [directory_row(r, role) for r in found], "next": encode_page_token(row)}
        last = resp.get("LastEvaluatedKey")
        if not last:
            return {"items": [directory_row(r, role) for r in found], "next": None}
    # read budget spent: what was found, and where the next request carries on
    return {"items": [directory_row(r, role) for r in found], "next": encode_page_token(last)}


def directory_table():
    return v3_people().table if people_v3() else table("users")


def person_row(email):
    """The users row for this email, today's columns, or None."""
    if people_v3():
        return v3_people().get(email)
    rows = table("users").query(
        IndexName="email-index", KeyConditionExpression=Key("UserEMailID").eq(email), Limit=1,
    ).get("Items", [])
    return rows[0] if rows else None


def lookup_people(emails):
    """The people with these emails (case ignored), USER_FIELDS; unknown emails
    are left out. ValueError for more than LOOKUP_MAX at once."""
    if not isinstance(emails, list):
        raise ValueError("emails must be a list")
    wanted = list(dict.fromkeys(e for e in (parse_identity(x) for x in emails) if e and len(e) <= 320))
    if len(wanted) > LOOKUP_MAX:
        raise ValueError(f"at most {LOOKUP_MAX} emails at a time")
    found = []
    for email in wanted:
        row = person_row(email)
        if row:
            found.append({k: row[k] for k in USER_FIELDS if k in row})
    return found


def people_by_email():
    """email -> (name, department) from the users table; cached."""
    now = time.monotonic()
    if _people_cache["people"] is not None and now - _people_cache["at"] < PEOPLE_TTL_SECONDS:
        return _people_cache["people"]
    people = {}
    for u in user_rows():
        email = parse_identity(u.get("UserEMailID"))
        if email:
            people[email] = (str(u.get("UserName") or ""), str(u.get("Department") or ""))
    _people_cache.update(at=now, people=people)
    return people


def name_from_email(email):
    """'ana.lopez@x' -> 'Ana Lopez', for people missing from the users table."""
    local = email.split("@", 1)[0]
    return " ".join(w.capitalize() for w in re.split(r"[._-]+", local) if w) or email


def leaderboard_view(totals, people, viewer, role=None):
    """The board as the Leaderboard screen reads it. Emails are never sent;
    the viewer's own row is marked `you`.

    A level below zero is for the person and admins only: to anyone else the
    row comes with no level and no points (`points` None), so the total isn't
    in the response at all."""
    admin = role in ADMIN_ROLES
    rows, you = [], None
    for rank, (email, points) in enumerate(totals[:LEADERBOARD_MAX], start=1):
        name, department = people.get(email) or (name_from_email(email), "")
        level = level_for(points)
        mine = email == viewer
        shown = level["level"] > 0 or mine or admin
        row = {
            "rank": rank,
            "name": name or name_from_email(email),
            "department": department,
            "points": points if shown else None,
            "levelId": level["id"] if shown else None,
            "you": mine,
        }
        rows.append(row)
        if mine:
            you = {"rank": rank, "points": points, "levelId": level["id"]}
    return {"rows": rows, "total": len(rows), "you": you}


def board_row(rank, email, points, people, viewer, admin):
    """One leaderboard row (leaderboard_view's): a level below zero only for
    its owner and admins; no email."""
    name, department = people.get(email) or (name_from_email(email), "")
    level = level_for(points)
    mine = email == viewer
    shown = level["level"] > 0 or mine or admin
    return {"rank": rank, "name": name or name_from_email(email), "department": department,
            "points": points if shown else None, "levelId": level["id"] if shown else None, "you": mine}


def js_round(x):
    """Math.round: halves go up (Python's round() goes to even)."""
    return math.floor(x + 0.5)


def board_departments(totals, people, viewer, admin):
    """Departments ranked by average points per person, as the Leaderboard's
    department board does (boardInsights): a total hidden from this viewer
    (below zero) counts the person but not the points; the viewer's own row
    counts for their own department. A level is below zero exactly when
    the points are (points < 0)."""
    viewer_dept = (people.get(viewer) or ("", ""))[1]
    by = {}
    for email, points in totals:
        mine = email == viewer
        dept = viewer_dept if mine and viewer_dept else (people.get(email) or ("", ""))[1]
        d = by.get(dept)
        if d is None:
            d = by[dept] = [0, 0, 0]  # points shown, people shown, people
        if points >= 0 or mine or admin:
            d[0] += points
            d[1] += 1
        d[2] += 1
    ranked = sorted(({"name": k, "avg": js_round(v[0] / v[1]) if v[1] else 0, "n": v[2]} for k, v in by.items()),
                    key=lambda d: (-d["avg"], d["name"].lower(), d["name"]))
    for n, d in enumerate(ranked):
        d["rank"] = n + 1
    return ranked


def leaderboard_page(totals, people, viewer, role=None, page=0, size=7):
    """One page of the global board: the podium, ranks 4.. a page at a time,
    the viewer's row and the one above (for the points to overtake it), the
    departments ranked. Only the rows sent are named."""
    admin = role in ADMIN_ROLES
    you_rank = next((i for i, (email, _) in enumerate(totals, start=1) if email == viewer), None)
    row = lambda r: board_row(r, *totals[r - 1], people, viewer, admin)  # noqa: E731
    rest = max(0, len(totals) - 3)
    size = max(1, min(int(size), BOARD_PAGE_MAX))
    pages = max(1, -(-rest // size))
    page = max(0, min(int(page), pages - 1))
    first = 4 + page * size
    return {
        "total": len(totals),
        "podium": [row(r) for r in range(1, min(3, len(totals)) + 1)],
        "rows": [row(r) for r in range(first, min(first + size - 1, len(totals)) + 1)],
        "page": page, "pages": pages, "size": size,
        "youRank": you_rank,
        "you": row(you_rank) if you_rank else None,
        "above": row(you_rank - 1) if you_rank and you_rank > 1 else None,
        "depts": board_departments(totals, people, viewer, admin),
    }


def rank_of(totals, viewer):
    """(rank, total) of a person on the global board; rank None if absent."""
    rank = next((i for i, (email, _) in enumerate(totals, start=1) if email == viewer), None)
    return rank, len(totals)


def busy(context, what, e, message="Points are busy right now; try again shortly"):
    code = e.response.get("Error", {}).get("Code", "")
    if code not in THROTTLED_CODES:
        raise e
    log(context, f"{what} throttled", code=code)
    return err(503, message, code="BUSY")


def standing(route, event, context):
    """GET /levels (the table), GET /standing?viewer=<email> and
    GET /leaderboard?viewer=<email>&role=<role>."""
    if route == "GET /levels":
        return ok(list(LEVELS), count=len(LEVELS))
    query = event.get("queryStringParameters") or {}
    viewer = parse_identity(query.get("viewer"))
    if not viewer:
        return err(400, "viewer is required")
    try:
        if route == "GET /leaderboard":
            if query.get("size"):
                try:
                    page, size = int(query.get("page") or 0), int(query["size"])
                except ValueError:
                    return err(400, "page and size must be numbers")
                return ok(leaderboard_page(board_totals(), people_by_email(), viewer, query.get("role"), page, size))
            return ok(leaderboard_view(board_totals(), people_by_email(), viewer, query.get("role")))
        rows = owned_query("points-ledger", owner=viewer)
        view = standing_view(viewer, rows)
        rank, total = rank_of(board_totals(), viewer)
        entries = sorted(
            (r for r in rows if str(r.get("entryId", "")).startswith("E#")),
            key=lambda r: (str(r.get("at", "")), str(r.get("entryId", ""))),
        )
        counts = rule_counts(entries)
        return ok({
            **view,
            "rank": rank,
            "total": total,
            "counts": counts,
            "achievements": achievements_for(entries, counts, view["points"], rank),
        })
    except ClientError as e:
        return busy(context, "Standing" if route == "GET /standing" else "Leaderboard", e)


# --- Insights targets (GET/PUT /insights-targets) -------------------------
#
# Where each measure on Insights should be, set by an admin. One row in the
# settings table: each measure's target and the edge of its at-risk stretch,
# a version for optimistic locking, and who changed it and when. Only what an
# admin has set is stored; the page keeps its own defaults for any measure
# left out, so a PUT replaces the whole map (a measure left out goes back to
# its default). `role` is client-asserted, as on the leaderboard, so this
# keeps honest users apart but is not a security boundary until sign-in
# exists.

TARGETS_ID = "insights-targets"
TARGET_ROUTES = frozenset({"GET /insights-targets", "PUT /insights-targets"})
# Each measure: which way is better, and the range a value may take. Rates
# are fractions, the Risk Score is out of 100, the time to the first report
# is in minutes.
TARGET_MEASURES = {
    "riskScore": ("down", 0, 100),
    "highRiskShare": ("down", 0, 1),
    "hookRate": ("down", 0, 1),
    "reportRate": ("up", 0, 1),
    "gaveDetails": ("down", 0, 1),
    "firstReport": ("down", 0, 1440),
    "trainingCompletion": ("up", 0, 1),
}


def parse_number(value, low, high):
    """A finite number from `low` to `high` as a Decimal, else None."""
    if isinstance(value, bool) or not isinstance(value, int | float | str | decimal.Decimal):
        return None
    try:
        n = decimal.Decimal(str(value).strip())
    except decimal.InvalidOperation:
        return None
    if not n.is_finite() or n < low or n > high:
        return None
    return n


def parse_targets(raw):
    """({measure: {target, atRisk}}, None) for a valid map, else (None, problem).

    Every measure named must be known and have both edges in range, the
    target on the better side of the at-risk edge."""
    if not isinstance(raw, dict) or not raw:
        return None, "targets must name at least one measure"
    out = {}
    for key, value in raw.items():
        if key not in TARGET_MEASURES:
            return None, f"{key} is not a measure with a target"
        better, low, high = TARGET_MEASURES[key]
        if not isinstance(value, dict):
            return None, f"{key} needs a target and an atRisk edge"
        target = parse_number(value.get("target"), low, high)
        at_risk = parse_number(value.get("atRisk"), low, high)
        if target is None or at_risk is None:
            return None, f"{key}: target and atRisk must be numbers from {low} to {high}"
        if (better == "down" and target >= at_risk) or (better == "up" and target <= at_risk):
            side = "below" if better == "down" else "above"
            return None, f"{key}: the target must be {side} the at-risk edge"
        out[key] = {"target": target, "atRisk": at_risk}
    return out, None


def targets_view(item):
    item = item or {}
    return {
        "targets": item.get("targets", {}),
        "version": item.get("version", 0),
        "modifiedBy": item.get("modifiedBy"),
        "modifiedAt": item.get("modifiedAt"),
    }


# --- the Insights targets and the bell's read state, with SETTINGS_MODEL=v3 ------
# The V3 `settings` and `notification-reads` hold the same rows (copied
# unchanged, M30), so only the table changes (M37). The ID counters in
# `settings` are not part of this: each moves with its content switch (M9).

def settings_v3():
    return os.environ.get("SETTINGS_MODEL", "").strip().lower() == "v3"


def settings_table(name):
    """`settings` (for the targets) or `notification-reads`: today's, or V3's."""
    if not settings_v3():
        return table(name)
    try:  # in the Lambda zip, the module sits next to this file
        import vshield_data as data
    except ImportError:  # running from the repository (tests)
        from shared import vshield_data as data
    return dynamodb.Table(data.table_name(name))


def read_state_update(expression):
    """A read-state update; in V3 it also drops the copy's mark (copiedAt), so
    a copy re-run never writes today's read state back over it (M30)."""
    if not settings_v3():
        return expression
    if " REMOVE " in f" {expression} ":
        return expression.replace("REMOVE ", "REMOVE copiedAt, ", 1)
    return f"{expression} REMOVE copiedAt"


def insights_targets(route, event, context):
    """GET /insights-targets: what is set (none yet: no targets, version 0).
    PUT /insights-targets {targets, version, role, modifiedBy}: an admin sets
    them; `version` is the one read, so a change made since is not lost."""
    tbl = settings_table("settings")
    try:
        if route == "GET /insights-targets":
            item = tbl.get_item(Key={"settingId": TARGETS_ID}, ConsistentRead=True).get("Item")
            return ok(targets_view(item))
        try:
            body = parse_body(event)
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return err(400, "The body must be a JSON object")
        if body.get("role") not in ADMIN_ROLES:
            return err(403, "Only an admin can change the targets")
        targets, problem = parse_targets(body.get("targets"))
        if problem:
            return err(400, problem)
        version = body.get("version")
        if isinstance(version, bool) or not isinstance(version, int) or version < 0:
            return err(400, "version must be the version read (0 before any change)")
        item = {
            "settingId": TARGETS_ID,
            "targets": targets,
            "version": version + 1,
            "modifiedBy": str(body.get("modifiedBy") or "unknown")[:200],
            "modifiedAt": datetime.now(UTC).isoformat(timespec="seconds"),
        }
        if version == 0:
            guard = {"ConditionExpression": "attribute_not_exists(settingId)"}
        else:
            guard = {
                "ConditionExpression": "#v = :v",
                "ExpressionAttributeNames": {"#v": "version"},
                "ExpressionAttributeValues": {":v": version},
            }
        try:
            tbl.put_item(Item=item, **guard)
        except ClientError as e:
            if conditional_failed(e):
                return err(409, "The targets changed since they were read; reload and try again", code="STALE")
            raise
        log(context, "insights targets saved", version=item["version"], measures=sorted(targets))
        return ok(targets_view(item))
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        if code not in THROTTLED_CODES:
            raise
        log(context, "insights targets throttled", code=code)
        return err(503, "Settings are busy right now; try again shortly", code="BUSY")


# --- where the training content is -----------------------------------------
# Today's five training tables, or the V3 ones (TRAINING_MODEL=v3,
# v3_train.py). Both answer with today's rows, so the routes, a learner's
# training and the notifications keep their logic.
TRAINING_KEYS = {
    "training-paths": "TrainingPathID",
    "training-videos": "TrainingVideoID",
    "training-quizzes": "TrainingQuizID",
    "training-certificates": "TrainingCertificateID",
    "training-packages": "PackageID",
}


class LegacyTraining:
    """Today's training tables. v3_train.V3Training has the same operations
    on the V3 tables."""

    def all(self, name):
        return scan_all(name)

    def get(self, name, row_id):
        return get_one(name, {TRAINING_KEYS[name]: row_id})

    def put(self, name, row):
        table(name).put_item(Item=to_dynamo(row))
        return row

    def delete(self, name, row_id):
        table(name).delete_item(Key={TRAINING_KEYS[name]: row_id})

    def next_package_id(self):
        return draw_id("SP", lambda: ids_of("training-packages", "PackageID"))

    def create_package(self, row):
        table("training-packages").put_item(Item=row, ConditionExpression="attribute_not_exists(PackageID)")
        return row

    def restart_extract(self, package_id, status, busy):
        return table("training-packages").update_item(
            Key={"PackageID": package_id},
            UpdateExpression="SET ContentStatus = :p REMOVE ContentError",
            ConditionExpression="attribute_exists(PackageID) AND "
            "(attribute_not_exists(ContentStatus) OR ContentStatus <> :x)",
            ExpressionAttributeValues={":p": status, ":x": busy},
            ReturnValues="ALL_NEW",
        )["Attributes"]


_v3_training = None


def training_v3():
    return os.environ.get("TRAINING_MODEL", "").strip().lower() == "v3"


def training_store():
    """Where the training content is (TRAINING_MODEL), loaded on first use
    like announcement_store()."""
    global _v3_training
    if not training_v3():
        return LegacyTraining()
    if _v3_training is None:
        try:
            import v3_train as module
        except ImportError:
            spec = importlib.util.spec_from_file_location("v3_train", Path(__file__).with_name("v3_train.py"))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        _v3_training = module.V3Training(to_dynamo=to_dynamo)
    return _v3_training


def package_order(row):
    """Newest package first: by the number in SP-N (SP-003 before SP-00004
    would be wrong as text), then by the ID itself."""
    m = re.fullmatch(r"SP-(\d+)", str(row.get("PackageID", "")))
    return (int(m.group(1)) if m else -1, str(row.get("PackageID", "")))


# --- training packages (SCORM / HTML5 zips) ------------------------------
# A package is a zip the Training screen unpacks and plays in the browser.
# The zip itself goes straight from the browser to S3 through a presigned PUT
# (it can be far larger than an API request), under
# uploads/training-packages/<uploadId>/<file>.zip; the table keeps one row per
# package, PK PackageID (SP-00N), with its S3 key. Listing hands back a
# presigned GET (PackageURL) so the browser can fetch the zip and play it:
#   POST   /training/packages/upload  {fileName}  -> {packageKey, uploadUrl}
#   (browser PUTs the zip to uploadUrl)
#   POST   /training/packages  {PackageName, PackageKey, ...}  -> the row
#   GET    /training/packages  -> rows, each with PackageURL
#   DELETE /training/packages/{id}  -> the row, its zip and its unpacked files
#   POST   /training/packages/{id}/extract -> unpack it again (after FAILED)
# Saving a package also starts package-extract (asynchronously), which
# unpacks the zip once under training-content/<uploadId>/ and records on the
# row ContentStatus (PENDING -> EXTRACTING -> READY | FAILED), LaunchPath and
# ScormVersion, so a player can load the course file by file.
# Field names follow the Training screen's own (PackageName, Size, ...).
PACKAGE_ROUTES = frozenset(
    {
        "GET /training/packages",
        "POST /training/packages/upload",
        "POST /training/packages",
        "DELETE /training/packages/{id}",
        "POST /training/packages/{id}/extract",
    }
)
PACKAGE_PREFIX = "uploads/training-packages/"
PACKAGE_KEY_RE = re.compile(r"uploads/training-packages/[0-9a-f]{32}/[A-Za-z0-9._-]{1,200}\.zip")
# A presigned PUT cannot cap the size, so a zip over this is refused (and
# deleted) when its row is created. The largest real course so far is 94 MB.
MAX_PACKAGE_BYTES = 250 * 1024 * 1024
PACKAGE_TEXT_LIMITS = {
    "PackageName": 120,
    "Description": 2000,
    "TargetAudience": 120,
    "Difficulty": 40,
}
MAX_PACKAGE_MINUTES = 600
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def package_key(upload_id, file_name):
    return f"{PACKAGE_PREFIX}{upload_id}/{safe_name(file_name)}"


def is_package_key(value):
    return isinstance(value, str) and PACKAGE_KEY_RE.fullmatch(value) is not None


def package_size_text(size):
    """'14.2 MB', as the Training screen shows sizes."""
    return f"{size / (1024 * 1024):.1f} MB"


def package_date(now):
    """'06-Oct-2026', as the Training screen dates packages."""
    return f"{now.day:02d}-{MONTHS[now.month - 1]}-{now.year}"


def clean_package(body):
    """The row's own fields from a POST body: (fields, None) or (None, why).
    Text is trimmed and capped; Duration is whole minutes."""
    if not isinstance(body, dict):
        return None, "The body must be a JSON object"
    fields = {}
    for name, limit in PACKAGE_TEXT_LIMITS.items():
        value = body.get(name)
        if value is None:
            continue
        if not isinstance(value, str):
            return None, f"{name} must be text"
        value = value.strip()
        if len(value) > limit:
            return None, f"{name} must be at most {limit} characters"
        if value:
            fields[name] = value
    if not fields.get("PackageName"):
        return None, "PackageName is required"
    duration = body.get("Duration")
    if duration is not None:
        if isinstance(duration, bool) or not isinstance(duration, int) or not 0 <= duration <= MAX_PACKAGE_MINUTES:
            return None, f"Duration must be whole minutes, 0 to {MAX_PACKAGE_MINUTES}"
        fields["Duration"] = duration
    return fields, None


# Unpacked packages are served on the app's own origin at
# /scorm/<uploadId>/<path> (CloudFront, infra/terraform/scorm_cdn.tf; the
# Vite dev server forwards /scorm there).
SCORM_PATH = "/scorm/"
CONTENT_PREFIX_RE = re.compile(r"training-content/([0-9a-f]{32})/")


def launch_url(item):
    """Where the player opens an unpacked package (same origin, so the
    course can reach the app's SCORM API), or None until it is READY."""
    item = item or {}
    match = CONTENT_PREFIX_RE.fullmatch(str(item.get("ContentPrefix") or ""))
    launch = item.get("LaunchPath")
    if item.get("ContentStatus") != "READY" or not match or not isinstance(launch, str) or not launch:
        return None
    path, sep, query = launch.partition("?")
    return f"{SCORM_PATH}{match.group(1)}/{quote(path, safe='/')}{sep}{query}"


def sign_package(item):
    """The row as the browser needs it: a presigned GET for its zip
    (PackageURL, an hour) beside the stored key, and LaunchURL once the
    package is unpacked."""
    key = (item or {}).get("PackageKey")
    if not UPLOAD_BUCKET or not is_package_key(key):
        return item
    signed = dict(item)
    url = launch_url(item)
    if url:
        signed["LaunchURL"] = url
    signed["PackageURL"] = s3_client.generate_presigned_url(
        "get_object", Params={"Bucket": UPLOAD_BUCKET, "Key": key}, ExpiresIn=3600
    )
    return signed


def package_folder(key):
    return key.rsplit("/", 1)[0] + "/"


def content_folder(key):
    """Where package-extract unpacks a package's zip."""
    return "training-content/" + key.split("/")[2] + "/"


def start_extract(package_id, context):
    """Ask package-extract to unpack the zip; it runs on its own (the save
    does not wait). A failure to ask is logged, and the row stays PENDING
    for seed-data/extract_training_packages.py to pick up."""
    try:
        lambda_client.invoke(
            FunctionName=EXTRACT_FUNCTION,
            InvocationType="Event",
            Payload=json.dumps({"packageId": package_id}).encode("utf-8"),
        )
        return True
    except ClientError as e:
        log(context, "package extract not started", packageId=package_id, code=e.response.get("Error", {}).get("Code"))
        return False


def training_packages(route, event, params, context):
    if not UPLOAD_BUCKET:
        return err(500, "Upload bucket is not configured")
    store = training_store()
    try:
        if route == "GET /training/packages":
            rows = store.all("training-packages")
            rows.sort(key=package_order, reverse=True)
            return ok([sign_package(r) for r in rows], count=len(rows))

        if route == "POST /training/packages/upload":
            try:
                body = parse_body(event)
            except ValueError:
                body = None
            file_name = body.get("fileName") if isinstance(body, dict) else None
            if not isinstance(file_name, str) or not file_name.lower().endswith(".zip"):
                return err(400, "fileName must name a .zip file")
            base = safe_name(file_name[:-4])[:196] or "package"
            key = package_key(uuid.uuid4().hex, base + ".zip")
            upload_url = s3_client.generate_presigned_url(
                "put_object",
                Params={"Bucket": UPLOAD_BUCKET, "Key": key, "ContentType": "application/zip"},
                ExpiresIn=900,
            )
            return respond(201, {"data": {"packageKey": key, "uploadUrl": upload_url}})

        if route == "POST /training/packages":
            try:
                body = parse_body(event)
            except ValueError:
                body = None
            fields, problem = clean_package(body)
            if problem:
                return err(400, problem)
            key = body.get("PackageKey")
            if not is_package_key(key):
                return err(400, "PackageKey must be the key POST /training/packages/upload returned")
            try:
                size = s3_client.head_object(Bucket=UPLOAD_BUCKET, Key=key)["ContentLength"]
            except ClientError as e:
                if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                    return err(400, "The zip has not been uploaded yet")
                raise
            if size > MAX_PACKAGE_BYTES:
                delete_s3_prefix(UPLOAD_BUCKET, package_folder(key))
                return err(413, f"The zip is {package_size_text(size)}; the limit is {package_size_text(MAX_PACKAGE_BYTES)}")
            item = {
                **fields,
                "FileName": key.rsplit("/", 1)[1],
                "Size": package_size_text(size),
                "SizeBytes": size,
                "PackageKey": key,
                "CreatedOn": package_date(datetime.now(UTC)),
            }
            if EXTRACT_FUNCTION:
                item["ContentStatus"] = "PENDING"
            # SP-00N, as the screen numbers them, from the counter (draw_id);
            # the write refuses a taken one and draws the next.
            for _ in range(ID_ATTEMPTS):
                item["PackageID"] = store.next_package_id()
                try:
                    store.create_package(item)
                    break
                except ClientError as e:
                    if not conditional_failed(e):
                        raise
            else:
                return err(409, "Could not number the package; try again", code="STALE")
            log(context, "training package saved", packageId=item["PackageID"], sizeBytes=size)
            if EXTRACT_FUNCTION:
                start_extract(item["PackageID"], context)
            return respond(201, {"data": sign_package(item)})

        if route == "POST /training/packages/{id}/extract":
            if not EXTRACT_FUNCTION:
                return err(500, "Unpacking is not configured")
            item = store.get("training-packages", params["id"])
            if not item or not is_package_key(item.get("PackageKey")):
                return err(404, "No package with that id")
            # one run at a time: a package being unpacked is left to finish
            try:
                item = store.restart_extract(params["id"], "PENDING", "EXTRACTING")
            except ClientError as e:
                if not conditional_failed(e):
                    raise
                return err(409, "The package is being unpacked right now", code="BUSY")
            start_extract(item["PackageID"], context)
            log(context, "training package extract restarted", packageId=item["PackageID"])
            return ok(sign_package(item))

        # DELETE /training/packages/{id}
        item = store.get("training-packages", params["id"])
        if not item:
            return respond(204, {"data": None})
        store.delete("training-packages", params["id"])
        if is_package_key(item.get("PackageKey")):
            delete_s3_prefix(UPLOAD_BUCKET, package_folder(item["PackageKey"]))
            delete_s3_prefix(UPLOAD_BUCKET, content_folder(item["PackageKey"]))
        log(context, "training package deleted", packageId=params["id"])
        return respond(204, {"data": None})
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        if code not in THROTTLED_CODES:
            raise
        log(context, "training packages throttled", code=code)
        return err(503, "Training packages are busy right now; try again shortly", code="BUSY")


# --- Email IDs & Domains: sender addresses, verified by SES -----------------
#
# Saving an address asks SES to verify it: SES emails the address a link, and
# once someone clicks it the address is a verified identity, which campaigns
# can send from (and, while SES is in its sandbox, send to). The row keeps
# what the page shows; the verification state is always read live from SES,
# never stored, so it is never stale. Deleting a row leaves the SES identity
# alone: other things (SES_SENDER_EMAIL, other tools) may rely on it.
SENDER_ROUTES = frozenset(
    {
        "GET /sender-identities",
        "POST /sender-identities",
        "PUT /sender-identities/{id}",
        "DELETE /sender-identities/{id}",
        "POST /sender-identities/{id}/verify",
    }
)
EMAIL_RE = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}")
# SES's word -> the page's
SES_STATUS = {
    "Success": "Verified",
    "Pending": "Pending",
    "Failed": "Failed",
    "TemporaryFailure": "Failed",
    "NotStarted": "Not verified",
}
SES_BATCH = 100  # GetIdentityVerificationAttributes takes at most 100


def clean_email(value):
    """The address trimmed, or None when SES could never verify it."""
    email = str(value or "").strip()
    return email if EMAIL_RE.fullmatch(email) and len(email) <= 254 else None


def verification_statuses(emails, context=None):
    """{email: status} from SES for each address; 'Not verified' for one SES
    has never heard of, and 'Unknown' for all when SES cannot be asked."""
    emails = [e for e in dict.fromkeys(emails) if e]
    found = {}
    try:
        for i in range(0, len(emails), SES_BATCH):
            resp = ses_client.get_identity_verification_attributes(Identities=emails[i : i + SES_BATCH])
            for identity, attrs in resp.get("VerificationAttributes", {}).items():
                found[identity] = SES_STATUS.get(attrs.get("VerificationStatus"), "Not verified")
    except ClientError as e:
        if context is not None:
            log(context, "SES status unavailable", code=e.response.get("Error", {}).get("Code", ""))
        return dict.fromkeys(emails, "Unknown")
    return {e: found.get(e, "Not verified") for e in emails}


def send_verification(email, context):
    """Ask SES to email `email` its verification link. (True, None) when
    sent, else (False, why) -- the row is saved either way."""
    try:
        ses_client.verify_email_identity(EmailAddress=email)
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        log(context, "SES verification not sent", code=code)
        return False, "SES did not send the verification email" + (f" ({code})" if code else "")
    log(context, "SES verification sent")
    return True, None


def with_status(item, statuses):
    return {**item, "verificationStatus": statuses.get(item.get("email"), "Not verified")}


def sender_identities(route, event, params, context):
    store = lists_store()

    if route == "GET /sender-identities":
        rows = store.all("sender-identities")
        statuses = verification_statuses([r.get("email") for r in rows], context)
        return ok([with_status(r, statuses) for r in rows], count=len(rows))

    if route == "DELETE /sender-identities/{id}":
        store.delete("sender-identities", params["id"])
        return respond(204, {"data": None})

    if route == "POST /sender-identities/{id}/verify":
        item = store.get("sender-identities", params["id"])
        if not item:
            return err(404, "Not found")
        status = verification_statuses([item.get("email")], context).get(item.get("email"))
        if status == "Verified":
            return ok({**item, "verificationStatus": status, "verificationEmailSent": False})
        sent, why = send_verification(item["email"], context)
        out = {**item, "verificationStatus": "Pending" if sent else status, "verificationEmailSent": sent}
        if why:
            out["verificationError"] = why
        return ok(out)

    try:
        body = parse_body(event)
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return err(400, "The body must be a JSON object")

    existing = None
    if route == "PUT /sender-identities/{id}":
        existing = store.get("sender-identities", params["id"])
        if not existing:
            return err(404, "Not found")

    raw = body.get("email", existing.get("email") if existing else None)
    email = clean_email(raw)
    unchanged = existing is not None and str(raw or "").strip() == existing.get("email")
    if not email and not unchanged:
        return err(400, "Enter a full email address SES can verify, like name@vodafone.com")
    email = email or existing.get("email")

    if not unchanged:
        taken = [
            r for r in store.all("sender-identities")
            if str(r.get("email", "")).lower() == email.lower() and r.get("id") != params.get("id")
        ]
        if taken:
            return err(409, f"{email} is already on the list")

    if existing is None:
        item = {k: v for k, v in body.items() if k not in ("verificationStatus", "verificationEmailSent", "verificationError")}
        item.update(email=email, id=f"em-{uuid.uuid4().hex[:8]}")
        item.setdefault("status", "Active")
        item.setdefault("usageCount", 0)
        item.setdefault("createdDate", datetime.now(UTC).strftime("%d %b %Y"))
    else:
        item = {**existing, **{k: v for k, v in body.items() if k not in ("verificationStatus", "verificationEmailSent", "verificationError")}}
        item.update(email=email, id=params["id"])
    store.put("sender-identities", item)
    log(context, "sender identity saved", senderId=item["id"], created=existing is None)

    # A new or changed address is sent its verification link, unless SES
    # has it verified already.
    status = verification_statuses([email], context).get(email)
    out = {**item, "verificationStatus": status, "verificationEmailSent": False}
    if not unchanged and status != "Verified":
        sent, why = send_verification(email, context)
        out["verificationEmailSent"] = sent
        if sent:
            out["verificationStatus"] = "Pending"
        if why:
            out["verificationError"] = why
    return respond(201 if existing is None else 200, {"data": out})


# --- training content (the Training screen's paths, videos, quizzes, certificates)
#
# Each kind is its own table, keyed by the screen's own IDs (TP-00001, ...),
# which the screen assigns. Writes are upserts of the whole row:
#   PUT    /training/{kind}/{id}  {row}  -> the row as stored
#   DELETE /training/{kind}/{id}         -> the row (and its uploaded file)
#   POST   /training/media/upload {fileName, contentType} -> {mediaKey, uploadUrl}
# An uploaded video or certificate image goes straight to S3 through a
# presigned PUT under uploads/training-media/<uploadId>/<file>; its row keeps
# the key (TrainingVideoKey, CertificateImageKey) and every list hands back a
# fresh presigned GET in TrainingVideo / Certificate(html).
TRAINING_KINDS = {
    "paths": ("training-paths", "TrainingPathID", "TrainingPathName"),
    "videos": ("training-videos", "TrainingVideoID", "TrainingVideoName"),
    "quizzes": ("training-quizzes", "TrainingQuizID", "TrainingQuizName"),
    "certificates": ("training-certificates", "TrainingCertificateID", "TrainingCertificateName"),
}
TRAINING_WRITE_ROUTES = frozenset(
    {f"PUT /training/{k}/{{id}}" for k in TRAINING_KINDS}
    | {f"DELETE /training/{k}/{{id}}" for k in TRAINING_KINDS}
    | {"POST /training/media/upload"}
)
TRAINING_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")
MEDIA_PREFIX = "uploads/training-media/"
MEDIA_KEY_RE = re.compile(r"uploads/training-media/[0-9a-f]{32}/[A-Za-z0-9._-]{1,200}")
# What may be uploaded, and how large it may be once it is there. No SVG: it
# can carry script.
MEDIA_TYPES = {
    "video/mp4": 500 * 1024 * 1024,
    "video/webm": 500 * 1024 * 1024,
    "video/quicktime": 500 * 1024 * 1024,
    "image/png": 10 * 1024 * 1024,
    "image/jpeg": 10 * 1024 * 1024,
    "image/webp": 10 * 1024 * 1024,
}
MEDIA_FIELDS = {"videos": "TrainingVideoKey", "certificates": "CertificateImageKey"}
MAX_TRAINING_NAME = 200
MAX_TRAINING_ITEM_BYTES = 380 * 1024
CERT_IMAGE_PAGE = (
    "<!DOCTYPE html><html><head><style>body{margin:0;display:flex;justify-content:center;"
    "align-items:center;height:100vh;background:#0f172a;}img{max-width:100%;max-height:100vh;"
    "object-fit:contain;border-radius:8px;box-shadow:0 10px 25px rgba(0,0,0,0.5);}</style></head>"
    '<body><img src="{url}" alt="Certificate" /></body></html>'
)


def to_dynamo(row):
    """DynamoDB takes Decimal, not float, at any depth."""
    return json.loads(json.dumps(row, cls=DecimalEncoder), parse_float=decimal.Decimal)


def is_media_key(value):
    return isinstance(value, str) and MEDIA_KEY_RE.fullmatch(value) is not None


def media_folder(key):
    return key.rsplit("/", 1)[0] + "/"


def sign_media(kind, item):
    """A video's TrainingVideo, or a certificate's page, pointing at a fresh
    presigned GET of its uploaded file (an hour). Rows without one are as stored."""
    field = MEDIA_FIELDS.get(kind)
    key = (item or {}).get(field) if field else None
    if not UPLOAD_BUCKET or not is_media_key(key):
        return item
    url = s3_client.generate_presigned_url("get_object", Params={"Bucket": UPLOAD_BUCKET, "Key": key}, ExpiresIn=3600)
    signed = dict(item)
    if kind == "videos":
        signed["TrainingVideo"] = url
    else:
        signed["Certificate(html)"] = CERT_IMAGE_PAGE.replace("{url}", html_escape(url))
    return signed


def clean_training_row(kind, row_id, body):
    """(row, None) or (None, why). The row as stored: the body, its ID from
    the path, a name, no browser-only blob: URLs, within DynamoDB's size."""
    _, id_attr, name_attr = TRAINING_KINDS[kind]
    if not TRAINING_ID_RE.fullmatch(row_id or ""):
        return None, "The id may only use letters, digits, - and _ (at most 64)"
    if not isinstance(body, dict):
        return None, "The body must be a JSON object"
    if body.get(id_attr) not in (None, "", row_id):
        return None, f"{id_attr} must match the id in the path"
    name = body.get(name_attr)
    if not isinstance(name, str) or not name.strip():
        return None, f"{name_attr} is required"
    if len(name.strip()) > MAX_TRAINING_NAME:
        return None, f"{name_attr} must be at most {MAX_TRAINING_NAME} characters"
    row = {k: v for k, v in body.items() if not (isinstance(v, str) and v.startswith("blob:"))}
    row.update({id_attr: row_id, name_attr: name.strip(), "ModifiedAt": datetime.now(UTC).isoformat()})
    media_field = MEDIA_FIELDS.get(kind)
    for field in MEDIA_FIELDS.values():
        if field != media_field:
            row.pop(field, None)
    if media_field and row.get(media_field) not in (None, "") and not is_media_key(row[media_field]):
        return None, f"{media_field} must be the key POST /training/media/upload returned"
    if kind == "videos" and is_media_key(row.get("TrainingVideoKey")):
        row.pop("TrainingVideo", None)  # a presigned URL expires; the key is what is kept
    if kind == "certificates" and is_media_key(row.get("CertificateImageKey")):
        row.pop("Certificate(html)", None)
    if len(json.dumps(row, cls=DecimalEncoder).encode("utf-8")) > MAX_TRAINING_ITEM_BYTES:
        return None, "This is too large to save. Link to images instead of pasting them in."
    return row, None


def media_problem(key, kind):
    """Why an uploaded file can't be used (missing, wrong type, too large), or None."""
    try:
        head = s3_client.head_object(Bucket=UPLOAD_BUCKET, Key=key)
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            return 400, "The file has not been uploaded yet"
        raise
    content_type = head.get("ContentType", "")
    wanted = "video/" if kind == "videos" else "image/"
    if content_type not in MEDIA_TYPES or not content_type.startswith(wanted):
        return 400, f"The uploaded file must be {'a video' if kind == 'videos' else 'an image'}"
    if head["ContentLength"] > MEDIA_TYPES[content_type]:
        delete_s3_prefix(UPLOAD_BUCKET, media_folder(key))
        return 413, f"The file is too large; the limit is {MEDIA_TYPES[content_type] // (1024 * 1024)} MB"
    return None


def training_content(route, event, params, context):
    method, path = route.split(" ", 1)
    try:
        if route == "POST /training/media/upload":
            if not UPLOAD_BUCKET:
                return err(500, "Upload bucket is not configured")
            try:
                body = parse_body(event)
            except ValueError:
                body = None
            body = body if isinstance(body, dict) else {}
            content_type = body.get("contentType")
            file_name = body.get("fileName")
            if content_type not in MEDIA_TYPES:
                return err(400, "contentType must be one of: " + ", ".join(sorted(MEDIA_TYPES)))
            if not isinstance(file_name, str) or not file_name.strip():
                return err(400, "fileName is required")
            key = f"{MEDIA_PREFIX}{uuid.uuid4().hex}/{safe_name(file_name.strip())[-200:]}"
            upload_url = s3_client.generate_presigned_url(
                "put_object",
                Params={"Bucket": UPLOAD_BUCKET, "Key": key, "ContentType": content_type},
                ExpiresIn=900,
            )
            return respond(201, {"data": {"mediaKey": key, "uploadUrl": upload_url}})

        kind = path.split("/")[2]
        name, id_attr, _ = TRAINING_KINDS[kind]
        row_id = params.get("id", "")
        store = training_store()

        if method == "PUT":
            try:
                body = parse_body(event)
            except ValueError:
                body = None
            row, problem = clean_training_row(kind, row_id, body)
            if problem:
                return err(400, problem)
            media_field = MEDIA_FIELDS.get(kind)
            old = store.get(name, row_id) or {}
            new_key = row.get(media_field) if media_field else None
            if new_key and new_key != old.get(media_field):
                if not UPLOAD_BUCKET:
                    return err(500, "Upload bucket is not configured")
                problem = media_problem(new_key, kind)
                if problem:
                    return err(*problem)
            if old and "CreatedOn" in old and "CreatedOn" not in row:
                row["CreatedOn"] = old["CreatedOn"]
            if kind == "paths":
                # when a path was sent for approval, approved or rejected (the
                # notification bell); kept by the server, never the client's
                row["statusChangedAt"] = (
                    iso_now() if row.get("status") != old.get("status") else old.get("statusChangedAt")
                )
                if not row["statusChangedAt"]:
                    row.pop("statusChangedAt")
            store.put(name, row)
            old_key = old.get(media_field) if media_field else None
            if is_media_key(old_key) and old_key != new_key and UPLOAD_BUCKET:
                delete_s3_prefix(UPLOAD_BUCKET, media_folder(old_key))
            log(context, "training content saved", kind=kind, id=row_id)
            return ok(sign_media(kind, row))

        # DELETE
        old = store.get(name, row_id)
        if old:
            store.delete(name, row_id)
            key = old.get(MEDIA_FIELDS.get(kind, ""))
            if is_media_key(key) and UPLOAD_BUCKET:
                delete_s3_prefix(UPLOAD_BUCKET, media_folder(key))
            log(context, "training content deleted", kind=kind, id=row_id)
        return respond(204, {"data": None})
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        if code not in THROTTLED_CODES:
            raise
        log(context, "training content throttled", code=code)
        return err(503, "Training is busy right now; try again shortly", code="BUSY")
# --- my training (training-assignments) -----------------------------------
#
# One row per person per training path (PK owner = their email, SK
# assignmentId "A#<assignedAt>#<TrainingPathID>"). A click in a campaign
# assigns the campaign's path (source ASSIGNED, by the tracking Lambda);
# anyone can also take a path themselves (VOLUNTARY). `viewer` is
# client-asserted, as elsewhere, until sign-in exists.
#   GET  /my-training?viewer=           -> the viewer's assignments, newest first
#   POST /my-training/enrol    {viewer, TrainingPathID}
#   POST /my-training/progress {viewer, TrainingPathID, videoId}
#   POST /my-training/check    {viewer, TrainingPathID, questionId, option}
#   POST /my-training/quiz     {viewer, TrainingPathID}
#   POST /my-training/package  {viewer, TrainingPathID, status, completed,
#                               passed, score, location, suspendData,
#                               sessionSeconds, finished}
#   GET  /training/assignments?path=&role= -> one path's assignments (the roles that manage
#                                         training; `path` is required: everyone's is the paged
#                                         GET /training/report)
#   GET  /training/report?q=&dept=&status=&page=&size=
#                              -> the Training report worked out here: its
#                                 KPIs and departments over everyone, and one
#                                 page of the records the filters leave
#                                 (training_report)
# The quiz's answers never reach a learner (GET /training/quizzes leaves them
# out unless an editor role asks). Each answer is checked here, and the first
# one given for a question in an attempt is kept (attemptAnswers), so trying
# options to find the right one doesn't work; the quiz is scored from those.
# It opens once every video of the path is watched. Only a pass completes the
# training (COMPLETED); a fail leaves it IN_PROGRESS to try again. A pass of
# training a campaign assigned records TRAINED and EVALUATED in the events
# table, once each, so the points engine scores it.
MY_TRAINING_ROUTES = frozenset({
    "GET /my-training",
    "POST /my-training/enrol",
    "POST /my-training/progress",
    "POST /my-training/check",
    "POST /my-training/quiz",
    "POST /my-training/package",
    "GET /training/assignments",
    "GET /training/report",
})
# A package path (isZipPath, attachedZipID: a SCORM / HTML5 package in place of
# videos and a quiz) reports through the player's SCORM run-time
# (frontend services/scormRuntime.js): POST /my-training/package keeps where
# the learner is (packageLocation, packageSuspendData) so they can resume, and
# once the course gives a result it is the training's result: passed (or, for
# a course that only reports completion, completed) completes it like a quiz
# pass; failed leaves it open to try again. The course scores itself in the
# browser, so this result is as trustworthy as the learner's browser (a quiz
# path's score is worked out here instead).
PACKAGE_STATUSES = frozenset({
    "not attempted", "browsed", "incomplete", "completed", "passed", "failed", "unknown",
})
MAX_SUSPEND_DATA = 64000
MAX_PACKAGE_LOCATION = 1000
MAX_SESSION_SECONDS = 24 * 3600
# Roles that edit quizzes, and so see their answers (client-asserted, as
# elsewhere, until sign-in exists).
QUIZ_EDITOR_ROLES = frozenset({"Admin", "Campaign Creator", "Campaign Manager"})
DUE_DAYS = 14
DEFAULT_PASS_MARK = 80


def iso_now():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def owner_assignments(owner):
    return owned_query("training-assignments", owner=owner)


def latest_for_path(rows, path_id):
    """The newest assignment of that path among the rows, or None."""
    mine = [r for r in rows if r.get("TrainingPathID") == path_id]
    return max(mine, key=lambda r: str(r.get("assignedAt", ""))) if mine else None


def path_quiz(path):
    """The quiz attached to a path, or None."""
    quiz_id = ((path or {}).get("TrainingQuizAttached") or [None])[0]
    return training_store().get("training-quizzes", quiz_id) if quiz_id else None


def without_answers(quiz):
    """A quiz as a learner gets it: every question without its Answer."""
    data = quiz.get("QuizData")
    if not isinstance(data, dict):
        return quiz
    return {**quiz, "QuizData": {
        qid: ({k: v for k, v in q.items() if k != "Answer"} if isinstance(q, dict) else q)
        for qid, q in data.items()
    }}


def videos_left(path, row):
    """The path's videos this assignment hasn't watched yet."""
    watched = set(row.get("videosWatched") or [])
    return [v for v in (path.get("TrainingVideoAttached") or []) if v not in watched]


def score_quiz(quiz, answers):
    """(score 0-100, correct, total) from the quiz's own answers."""
    questions = (quiz or {}).get("QuizData") or {}
    total = len(questions)
    answers = answers if isinstance(answers, dict) else {}
    correct = sum(
        1 for qid, q in questions.items()
        if isinstance(q, dict) and q.get("Answer") and answers.get(qid) == q.get("Answer")
    )
    return (round(correct * 100 / total) if total else 0), correct, total


def path_package_id(path):
    """The package a package path plays, or None for a videos-and-quiz path."""
    path = path or {}
    pid = path.get("attachedZipID")
    return pid if path.get("isZipPath") and isinstance(pid, str) and pid else None


def learner_package(row):
    """A package as a learner's player needs it: where it plays from."""
    signed = sign_package(row)
    keep = ("PackageID", "PackageName", "Description", "Duration", "ContentStatus", "LaunchURL",
            "PackageURL", "ScormVersion")
    return {k: signed[k] for k in keep if k in signed}


def enrich_assignments(rows):
    """Each row with its path's name and quiz (or package), and its campaign's title."""
    store = training_store()
    paths = {p.get("TrainingPathID"): p for p in store.all("training-paths")}
    wanted = {path_package_id(paths.get(r.get("TrainingPathID"))) for r in rows} - {None}
    packages = {}
    if wanted:
        packages = {p.get("PackageID"): p for p in store.all("training-packages") if p.get("PackageID") in wanted}
    titles = {}
    out = []
    for r in rows:
        path = paths.get(r.get("TrainingPathID")) or {}
        cid = r.get("campaignId")
        if cid and cid not in titles:
            c = get_one("campaigns", {"campaignId": cid}) or {}
            titles[cid] = c.get("campaignTitle") or c.get("campaignName") or ""
        out.append({
            **r,
            "TrainingPathName": path.get("TrainingPathName", ""),
            "TrainingVideoAttached": path.get("TrainingVideoAttached") or [],
            "TrainingQuizID": ((path.get("TrainingQuizAttached") or [None])[0]),
            "TrainingCertificateID": ((path.get("TrainingCertificateAttached") or [None])[0]),
            "campaignTitle": titles.get(cid, "") if cid else "",
            "coursePoints": course_points(path),
            **package_fields(path, packages),
        })
    return out


def package_fields(path, packages):
    """isZipPath and the package to play, for a package path; nothing otherwise."""
    pid = path_package_id(path)
    if not pid:
        return {}
    row = packages.get(pid)
    return {"isZipPath": True, "attachedZipID": pid, "package": learner_package(row) if row else None}


def clean_package_progress(body):
    """(fields, None) or (None, why) from what the player reports."""
    status = body.get("status")
    if status is not None and status not in PACKAGE_STATUSES:
        return None, "status must be a SCORM status"
    fields = {"status": status or "incomplete"}
    for name in ("completed", "finished"):
        value = body.get(name, False)
        if not isinstance(value, bool):
            return None, f"{name} must be true or false"
        fields[name] = value
    passed = body.get("passed")
    if passed is not None and not isinstance(passed, bool):
        return None, "passed must be true, false or null"
    fields["passed"] = passed
    score = body.get("score")
    if score is not None and (isinstance(score, bool) or not isinstance(score, int | float) or not 0 <= score <= 100):
        return None, "score must be 0 to 100, or null"
    fields["score"] = None if score is None else int(round(score))
    for name, limit in (("location", MAX_PACKAGE_LOCATION), ("suspendData", MAX_SUSPEND_DATA)):
        value = body.get(name) or ""
        if not isinstance(value, str) or len(value) > limit:
            return None, f"{name} must be text of at most {limit} characters"
        fields[name] = value
    seconds = body.get("sessionSeconds") or 0
    if isinstance(seconds, bool) or not isinstance(seconds, int | float) or not 0 <= seconds <= MAX_SESSION_SECONDS:
        return None, f"sessionSeconds must be 0 to {MAX_SESSION_SECONDS}"
    fields["sessionSeconds"] = int(seconds)
    return fields, None


def package_result(fields):
    """True (passed), False (failed) or None (no result yet) from a report."""
    if fields["passed"] is not None:
        return fields["passed"]
    return True if fields["completed"] else None


def person_of(email):
    """(department, country) from the users table, or ('', '')."""
    row = person_row(email)
    return (row.get("Department", ""), row.get("Country", "")) if row else ("", "")


def record_training_event(row, event_type, at):
    """TRAINED / EVALUATED for campaign-assigned training, once each."""
    if not (row.get("campaignId") and row.get("recipientId")):
        return
    item = {
        "campaignId": row["campaignId"],
        "eventId": f"EVT-{event_type}-{row['recipientId']}",
        "recipientId": row["recipientId"],
        "eventType": event_type,
        "eventTimestamp": at,
        "eventSource": "TRAINING",
    }
    if campaigns_v3():  # V3: the person by email too, for points-engine (M35)
        item = v3_campaigns()[1].event_item(item, row.get("owner"))
    try:
        table("events").put_item(Item=item, ConditionExpression="attribute_not_exists(eventId)")
    except ClientError as e:
        if not conditional_failed(e):
            raise


# --- a course's completion points ---------------------------------------------------
# A course (a path in All courses) carries CompletionPoints, 0..100, set in the
# course wizard's last step. Finishing one you started yourself (VOLUNTARY) and
# passing it adds those points to your ledger, once per course: the entry
# E#COURSE#<path>#Course is written only if it is not there yet, together with
# the TOTAL, in one transaction, as points-engine writes campaign points.
# Campaign-assigned training keeps scoring through TRAINED / EVALUATED events.

COURSE_POINTS_FIELD = "CompletionPoints"
COURSE_POINTS_MAX = 100
COURSE_RULE = "Course"
POINTS_BOARD = "GLOBAL"


def course_points(path):
    """A course's completion points, 0..100 (0 when unset or not a number)."""
    try:
        points = int(decimal.Decimal(str((path or {}).get(COURSE_POINTS_FIELD))))
    except (ArithmeticError, ValueError):
        return 0
    return max(0, min(COURSE_POINTS_MAX, points))


def course_points_writes(email, delta, path, row, at):
    """The ledger transaction: the course's entry (only if new) and the total."""
    pid = row["TrainingPathID"]
    entry = {
        "owner": email,
        "entryId": f"E#COURSE#{pid}#{COURSE_RULE}",
        "rule": COURSE_RULE,
        "delta": delta,
        "campaignId": f"COURSE#{pid}",
        "campaignName": str(path.get("TrainingPathName") or "")[:200],
        "TrainingPathID": pid,
        "sourceEventId": row.get("assignmentId", ""),
        "at": at,
        "createdAt": at,
    }
    total = "ADD points :d, entries :one SET updatedAt = :at, board = :board"
    values = {":d": delta, ":one": 1, ":at": at, ":board": POINTS_BOARD}
    if progress_v3():
        vp, data = v3_progress()
        name = data.table_name("points-ledger")
        item, key = {**vp.to_v3("points-ledger", entry), "version": 1}, vp.key("points-ledger", email, "TOTAL")
        total = "ADD points :d, entries :one, version :one SET updatedAt = :at, board = :board"
    else:
        name, item, key = table("points-ledger").name, entry, {"owner": email, "entryId": "TOTAL"}
    return [
        {"Put": {"TableName": name, "Item": item, "ConditionExpression": "attribute_not_exists(entryId)"}},
        {"Update": {"TableName": name, "Key": key, "UpdateExpression": total, "ExpressionAttributeValues": values}},
    ]


def award_course_points(row, path, at, context=None):
    """Add a passed course's points to its owner's ledger, once. Returns the
    points added (0 when it is not a course, is worth nothing, or was counted)."""
    if row.get("source") != "VOLUNTARY" or row.get("status") != "COMPLETED" or not row.get("quizPassed"):
        return 0
    delta = course_points(path)
    email = str(row.get("owner") or "").strip().lower()
    if not delta or not email:
        return 0
    try:
        dynamodb.meta.client.transact_write_items(TransactItems=course_points_writes(email, delta, path, row, at))
    except ClientError as e:
        reasons = e.response.get("CancellationReasons") or []
        if e.response.get("Error", {}).get("Code") == "TransactionCanceledException" and reasons and (
            reasons[0].get("Code") == "ConditionalCheckFailed"
        ):
            return 0  # this course's points were already counted
        raise
    _board_cache.update(at=0.0, totals=None)
    log(context, "course points recorded", path=row["TrainingPathID"], delta=delta)
    return delta


# --- the Training report, worked out here ----------------------------------------
# The same rules as Pages/Training/TrainingReport (its stats, rawRecords,
# departmentStats, departments and filters), so the page reads a page of
# records, never everyone's assignments.

# Who may read the Training report: the roles that have the Training area in the
# app (frontend UserTypeContext 'training'). The role comes from the request,
# as everywhere here, so this is as strong as the rest until real sign-in lands.
TRAINING_REPORT_ROLES = frozenset({"Admin", "Campaign Creator", "Campaign Manager"})
REPORT_TTL_SECONDS = 60
REPORT_PAGE_MAX = 2000
REPORT_STATUSES = ("Completed", "In Progress", "Not Started", "Overdue")
_report_cache = {"at": 0.0, "records": None}
_REPORT_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def day_text(iso):
    """'02-Mar-2026' (myTraining.js dayText), or '' when there is none."""
    try:
        d = datetime.fromisoformat(str(iso or "").replace("Z", "+00:00"))
    except ValueError:
        return ""
    if d.tzinfo is not None:
        d = d.astimezone(UTC)
    return f"{d.day:02d}-{_REPORT_MONTHS[d.month - 1]}-{d.year}"


def report_status(a):
    """Completed (passed), In Progress (open), Overdue (finished, not passed)
    or Not Started: myTraining.js legacyStatus read as the report reads it."""
    status = a.get("status")
    if status == "COMPLETED" and a.get("quizPassed"):
        return "Completed"
    if status == "IN_PROGRESS":
        return "In Progress"
    if status == "COMPLETED":
        return "Overdue"
    return "Not Started"


def report_record(a, people):
    email = str(a.get("owner") or "")
    name = (people.get(email) or ("", ""))[0] or " ".join(
        w[:1].upper() + w[1:] for w in email.lower().strip().split("@")[0].split("."))
    status = report_status(a)
    try:
        score = float(a.get("quizScore") or 0)
        score = 0 if math.isnan(score) else math.trunc(score)
    except (TypeError, ValueError):
        score = 0
    # progress: passed 100; a failed quiz (finished, or open again after it) its score; open 50; else 0
    failed = status == "Overdue" or (a.get("status") == "IN_PROGRESS" and a.get("quizPassed") is False)
    pct = 100 if status == "Completed" else min(99, score) if failed else 50 if status == "In Progress" else 0
    try:
        attempts = int(a.get("attemptCount") or 0)
    except (TypeError, ValueError):
        attempts = 0
    return {
        "fullName": name, "email": email, "department": a.get("department") or "—",
        "startDate": day_text(a.get("assignedAt")) or "—",
        "completionDate": (day_text(a.get("completedAt")) or "—") if status == "Completed" else "—",
        "completionPercentage": pct, "status": status, "enrollments": attempts or 1,
    }


def report_records():
    """Every assignment as a report record, newest first; cached briefly."""
    now = time.monotonic()
    if _report_cache["records"] is not None and now - _report_cache["at"] < REPORT_TTL_SECONDS:
        return _report_cache["records"]
    rows = owned_scan("training-assignments")
    rows.sort(key=lambda r: str(r.get("assignedAt", "")), reverse=True)
    people = people_by_email()
    records = [report_record(a, people) for a in rows]
    _report_cache.update(at=now, records=records)
    return records


def training_report(records, q="", dept="All", status="All", page=0, size=10):
    counts = dict.fromkeys(REPORT_STATUSES, 0)
    by_dept = {}
    for r in records:
        counts[r["status"]] += 1
        d = by_dept.setdefault(r["department"] or "Unassigned", {"name": r["department"] or "Unassigned", "total": 0,
                                                                  "completed": 0, "ongoing": 0, "overdue": 0, "notStarted": 0})
        d["total"] += 1
        d[{"Completed": "completed", "In Progress": "ongoing", "Overdue": "overdue"}.get(r["status"], "notStarted")] += 1
    departments = sorted(({**d, "completionRate": math.floor(d["completed"] / d["total"] * 100 + 0.5) if d["total"] else 0}
                          for d in by_dept.values() if d["name"] != "—"), key=lambda d: -d["total"])
    query, dept = str(q or "").strip().lower(), str(dept or "All")
    found = [r for r in records
             if (not query or query in r["fullName"].lower() or query in r["department"].lower() or query in r["email"].lower())
             and (dept == "All" or r["department"].lower() == dept.lower())
             and (status not in REPORT_STATUSES or r["status"] == status)]
    size = max(1, min(int(size), REPORT_PAGE_MAX))
    pages = max(1, -(-len(found) // size))
    page = max(0, min(int(page), pages - 1))
    return {
        "stats": {"total": len(records), "completed": counts["Completed"], "ongoing": counts["In Progress"],
                  "notStarted": counts["Not Started"], "overdue": counts["Overdue"]},
        "departmentStats": departments,
        "departments": sorted({r["department"] for r in records if r["department"] and r["department"] != "—"}),
        "learners": len(records),
        "total": len(found), "page": page, "pages": pages, "size": size,
        "records": found[page * size:(page + 1) * size],
    }


def my_training(route, event, context):
    query = event.get("queryStringParameters") or {}
    if route == "GET /training/report":
        if query.get("role") not in TRAINING_REPORT_ROLES:
            return err(403, "The Training report is for the roles that manage training.")
        try:
            page, size = int(query.get("page") or 0), int(query.get("size") or 10)
        except ValueError:
            return err(400, "page and size must be numbers")
        return ok(training_report(report_records(), query.get("q") or "", query.get("dept") or "All",
                                  query.get("status") or "All", page, size))
    if route == "GET /training/assignments":
        if query.get("role") not in TRAINING_REPORT_ROLES:
            return err(403, "Assignments are for the roles that manage training.")
        path_id = query.get("path")
        if not path_id:
            # everyone's assignments in one answer went over Lambda's response limit
            # and named every learner; the whole list is the paged GET /training/report
            return err(400, "path is required: one training path's assignments")
        rows = owned_query("training-assignments", IndexName="path-assignedAt-index", path_id=path_id,
                           ScanIndexForward=False)
        people = people_by_email()
        rows = [{**r, "UserName": people.get(r.get("owner"), ("", ""))[0]} for r in enrich_assignments(rows)]
        rows.sort(key=lambda r: str(r.get("assignedAt", "")), reverse=True)
        return ok(rows, count=len(rows))

    if route == "GET /my-training":
        viewer = parse_identity(query.get("viewer"))
        if not viewer:
            return err(400, "viewer is required")
        rows = enrich_assignments(owner_assignments(viewer))
        rows.sort(key=lambda r: str(r.get("assignedAt", "")), reverse=True)
        return ok(rows, count=len(rows))

    try:
        body = parse_body(event)
    except ValueError:
        body = None
    body = body if isinstance(body, dict) else {}
    viewer = parse_identity(body.get("viewer"))
    path_id = body.get("TrainingPathID")
    if not viewer:
        return err(400, "viewer is required")
    if not isinstance(path_id, str) or not path_id:
        return err(400, "TrainingPathID is required")
    path = training_store().get("training-paths", path_id)
    if not path:
        return err(404, "No training path with that id")
    tbl = owned_table("training-assignments")
    current = latest_for_path(owner_assignments(viewer), path_id)
    now = iso_now()

    if route == "POST /my-training/enrol":
        if current and not (current.get("status") == "COMPLETED" and current.get("quizPassed")):
            return ok(enrich_assignments([current])[0])
        dept, country = person_of(viewer)
        # A course the person starts themselves has no due date (no dueAt):
        # nothing counts it down or calls it overdue.
        row = {
            "owner": viewer, "assignmentId": f"A#{now}#{path_id}", "TrainingPathID": path_id,
            "source": "VOLUNTARY", "department": dept, "country": country, "assignedAt": now,
            "status": "ASSIGNED", "videosWatched": [], "attemptCount": 0,
        }
        tbl.put_item(Item=row, ConditionExpression="attribute_not_exists(assignmentId)")
        log(context, "training enrolled", path=path_id)
        return respond(201, {"data": enrich_assignments([row])[0]})

    if not current:
        return err(404, "This training is not assigned to you; enrol first")
    key = {"owner": viewer, "assignmentId": current["assignmentId"]}

    if route == "POST /my-training/progress":
        video_id = body.get("videoId")
        if not isinstance(video_id, str) or video_id not in (path.get("TrainingVideoAttached") or []):
            return err(400, "videoId must be one of the path's videos")
        watched = list(dict.fromkeys([*(current.get("videosWatched") or []), video_id]))
        status = "IN_PROGRESS" if current.get("status") == "ASSIGNED" else current.get("status")
        updated = tbl.update_item(
            Key=key,
            UpdateExpression="SET videosWatched = :w, #s = :s, startedAt = if_not_exists(startedAt, :now)",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":w": watched, ":s": status, ":now": now},
            ReturnValues="ALL_NEW",
        )["Attributes"]
        return ok(enrich_assignments([updated])[0])

    if route == "POST /my-training/package":
        if not path_package_id(path):
            return err(409, "This path has no package")
        fields, problem = clean_package_progress(body)
        if problem:
            return err(400, problem)
        result = package_result(fields)
        was_passed = bool(current.get("quizPassed"))
        names = {"#ps": "packageStatus", "#pl": "packageLocation", "#pd": "packageSuspendData"}
        values = {":ps": fields["status"], ":pl": fields["location"], ":pd": fields["suspendData"], ":now": now}
        sets = ["#ps = :ps", "#pl = :pl", "#pd = :pd", "startedAt = if_not_exists(startedAt, :now)",
                "lastAttemptAt = :now"]
        adds = []
        if fields["score"] is not None:
            sets.append("packageScore = :score")
            values[":score"] = fields["score"]
        if fields["finished"]:
            # session time is per sitting; it is added once, when the sitting ends
            adds += ["packageSeconds :secs", "attemptCount :one"]
            values.update({":secs": fields["sessionSeconds"], ":one": 1})
        if not was_passed:
            names["#s"] = "status"
            if result is True:
                sets += ["#s = :done", "quizPassed = :t", "completedAt = :now"]
                values.update({":done": "COMPLETED", ":t": True})
                if fields["score"] is not None:
                    sets.append("quizScore = :score")
                cert = (path.get("TrainingCertificateAttached") or [None])[0]
                if cert:
                    sets += ["certificateId = :cert", "certificateIssuedAt = :now"]
                    values[":cert"] = cert
            else:
                sets.append("#s = :open")
                values[":open"] = "IN_PROGRESS"
                if result is False:
                    sets.append("quizPassed = :f")
                    values[":f"] = False
                    if fields["score"] is not None:
                        sets.append("quizScore = :score")
        updated = tbl.update_item(
            Key=key,
            UpdateExpression="SET " + ", ".join(sets) + (" ADD " + ", ".join(adds) if adds else ""),
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )["Attributes"]
        if result is True and not was_passed:
            record_training_event(updated, "TRAINED", now)
            record_training_event(updated, "EVALUATED", now)
            award_course_points(updated, path, now, context)
            log(context, "package passed", path=path_id, score=fields["score"])
        return ok(enrich_assignments([updated])[0], result={
            "passed": result, "score": fields["score"], "alreadyPassed": was_passed,
        })

    # POST /my-training/check and /quiz
    quiz = path_quiz(path)
    if not quiz:
        return err(409, "This path has no quiz")
    if videos_left(path, current):
        return err(409, "Watch every video of this training before the quiz")
    questions = quiz.get("QuizData") or {}

    if route == "POST /my-training/check":
        qid, option = body.get("questionId"), body.get("option")
        question = questions.get(qid) if isinstance(qid, str) else None
        if not isinstance(question, dict):
            return err(400, "questionId must be one of the quiz's questions")
        if not isinstance(option, str) or not option.startswith("option") or option not in question:
            return err(400, "option must be one of the question's options")
        kept = (current.get("attemptAnswers") or {}).get(qid)
        if kept is None:
            try:
                if "attemptAnswers" in current:
                    tbl.update_item(
                        Key=key, UpdateExpression="SET attemptAnswers.#q = :o",
                        ConditionExpression="attribute_not_exists(attemptAnswers.#q)",
                        ExpressionAttributeNames={"#q": qid}, ExpressionAttributeValues={":o": option},
                    )
                else:
                    tbl.update_item(
                        Key=key, UpdateExpression="SET attemptAnswers = :m",
                        ConditionExpression="attribute_not_exists(attemptAnswers)",
                        ExpressionAttributeValues={":m": {qid: option}},
                    )
                kept = option
            except ClientError as e:
                if not conditional_failed(e):
                    raise
                fresh = tbl.get_item(Key=key, ConsistentRead=True).get("Item") or {}
                kept = (fresh.get("attemptAnswers") or {}).get(qid)
                if kept is None:  # the map was made at the same moment; ask again
                    return err(409, "Try that answer again", code="STALE")
        answer = question.get("Answer")
        return ok({"questionId": qid, "option": kept, "correct": kept == answer, "correctOption": answer})

    # POST /my-training/quiz: scored from the answers checked in this attempt
    fresh = tbl.get_item(Key=key, ConsistentRead=True).get("Item") or current
    answers = dict(fresh.get("attemptAnswers") or {})
    score, correct, total = score_quiz(quiz, answers)
    try:
        pass_mark = int(quiz.get("TrainingCompletionThreshold") or DEFAULT_PASS_MARK)
    except (TypeError, ValueError):
        pass_mark = DEFAULT_PASS_MARK
    passed = score >= pass_mark
    was_passed = bool(current.get("quizPassed"))
    names = {}
    values = {":one": 1, ":now": now}
    sets = ["startedAt = if_not_exists(startedAt, :now)", "lastAttemptAt = :now"]
    if not was_passed:
        names["#s"] = "status"
        sets += ["quizScore = :score", "quizPassed = :passed", "#s = :status"]
        values.update({":score": score, ":passed": passed, ":status": "COMPLETED" if passed else "IN_PROGRESS"})
        if passed:
            sets.append("completedAt = :now")
            cert = (path.get("TrainingCertificateAttached") or [None])[0]
            if cert:
                sets += ["certificateId = :cert", "certificateIssuedAt = :now"]
                values[":cert"] = cert
    updated = tbl.update_item(
        Key=key,
        UpdateExpression="SET " + ", ".join(sets) + " REMOVE attemptAnswers ADD attemptCount :one",
        **({"ExpressionAttributeNames": names} if names else {}),
        ExpressionAttributeValues=values,
        ReturnValues="ALL_NEW",
    )["Attributes"]
    if passed:
        record_training_event(updated, "TRAINED", now)
        record_training_event(updated, "EVALUATED", now)
        award_course_points(updated, path, now, context)
    log(context, "quiz scored", path=path_id, score=score, passed=passed)
    return ok(enrich_assignments([updated])[0], result={
        "score": score, "correct": correct, "total": total, "passMark": pass_mark, "passed": passed,
        "alreadyPassed": was_passed,
        "answers": {qid: {"option": opt, "correct": opt == (questions.get(qid) or {}).get("Answer"),
                          "correctOption": (questions.get(qid) or {}).get("Answer")} for qid, opt in answers.items()},
    })

# --- announcements (the Announcement screens) -------------------------------
#
# One table (announcements, PK announcementId, status-index) holds both kinds:
#   TEMPLATE  a reusable announcement (the gallery); id ANC-00N
#   ROLLOUT   one sending of a template to a user list; id ANR-00N
# Field names are the screens' own (announcementScenarioName, ...); a
# template's announcementScenarioId is its id. `actor` and `role` are
# client-asserted, as elsewhere, until sign-in exists.
#   GET    /announcements?kind=TEMPLATE|ROLLOUT  (+ nextIds: the id the
#          next of each kind will get, for showing on the wizards)
#   POST   /announcements {kind, actor, submit?: "approve"|"request", ...fields}
#   PUT    /announcements/{id} {actor, ...fields}
#   DELETE /announcements/{id}?actor=&role=  (its creator, an Admin or a
#          Campaign Manager; never a roll-out that has been sent)
#   POST   /announcements/{id}/decision {actor, role, decision: "approve"|"reject", comments}
#          (an Admin or a Campaign Manager, never on their own roll-out)
#   GET    /announcements/{id}/outcome?actor=&role=  who it reached, read it and
#          finished its training (its creator, an Admin or a Campaign Manager)
#   POST   /announcements/{id}/cancel {actor, role, reason}  (its creator, an
#          Admin or a Campaign Manager; an approved or sending roll-out that has
#          not ended: announcement-sender stops between batches)
# A roll-out is APPROVED when its creator publishes it (submit "approve") or
# PENDING_APPROVAL when sent for approval; nobody approves their own.
ANNOUNCEMENT_ROUTES = frozenset({
    "GET /announcements",
    "POST /announcements",
    "PUT /announcements/{id}",
    "DELETE /announcements/{id}",
    "POST /announcements/{id}/decision",
    "POST /announcements/{id}/cancel",
    "GET /announcements/{id}/outcome",
})
ANNOUNCEMENT_KINDS = {"TEMPLATE": "ANC", "ROLLOUT": "ANR"}


def next_announcement_ids(rows):
    """{"TEMPLATE": "ANC-007", "ROLLOUT": "ANR-003"}: what each kind's next
    create will be numbered (peek_id), for the wizards to show read-only."""
    every = [{"id": r.get("announcementId")} for r in rows]
    return {kind: peek_id(prefix, lambda: every) for kind, prefix in ANNOUNCEMENT_KINDS.items()}
ANNOUNCEMENT_SERVER_OWNED = frozenset({
    "announcementId", "kind", "status", "createdAt", "createdBy", "updatedAt",
    "approvedBy", "approvedAt", "rejectedBy", "rejectedAt", "decisionComments",
    "actor", "submit", "role", "expiresAt", "cancelledBy", "cancelledAt", "cancelReason",
    "startAt", "endAt", "trainingExpiresAt",
})
MAX_ANNOUNCEMENT_BYTES = 380 * 1024
MAX_ANNOUNCEMENT_NAME = 200
# Who may delete any announcement, not only their own (client-asserted, as
# elsewhere). Nobody deletes a roll-out that has been sent.
ANNOUNCEMENT_DELETER_ROLES = frozenset({"Admin", "Campaign Manager"})
# Who approves or rejects a roll-out (client-asserted); never their own.
ANNOUNCEMENT_APPROVER_ROLES = frozenset({"Admin", "Campaign Manager"})
# Retention: a roll-out is kept this many days after it ends (its end, else
# its start, else when it was saved); then DynamoDB's TTL deletes
# it (expiresAt, epoch seconds: schema_tables.tf). TTL works within a day or
# two, so reads also leave out a roll-out already past it.
ANNOUNCEMENT_RETENTION_DAYS = int(os.environ.get("ANNOUNCEMENT_RETENTION_DAYS") or 365)


# A roll-out's start and end are picked as UK wall-clock times with no zone
# ("2026-10-12T09:00", the app's Europe/London, as campaigns are). The server
# keeps the real instants beside them (startAt / endAt, UTC ISO), worked out
# on every save, and acts on those: scheduling, cancelling, retention.
def _last_sunday(year, month):
    """The day of the month of `month`'s last Sunday."""
    nxt = datetime(year + (month == 12), month % 12 + 1, 1, tzinfo=UTC)
    last = datetime.fromtimestamp(nxt.timestamp() - 86400, UTC)
    return last.day - (last.weekday() + 1) % 7


def uk_instant(value):
    """Epoch seconds of a UK wall-clock time (or of an ISO time with a zone), else None.

    British Summer Time (UTC+1) runs from 01:00 UTC on the last Sunday of March
    to 01:00 UTC on the last Sunday of October; GMT (UTC+0) otherwise.
    """
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo:
        return dt.timestamp()
    as_utc = dt.replace(tzinfo=UTC).timestamp()
    bst_from = datetime(dt.year, 3, _last_sunday(dt.year, 3), 1, tzinfo=UTC).timestamp()
    bst_to = datetime(dt.year, 10, _last_sunday(dt.year, 10), 1, tzinfo=UTC).timestamp()
    in_bst = bst_from <= as_utc - 3600 < bst_to
    return as_utc - (3600 if in_bst else 0)


def rollout_times(row):
    """(start, end) of a roll-out in epoch seconds (None when unknown): its
    instants, else its UK wall-clock times (rows saved before the instants).
    One that ends when sent has no end: it ends at its start."""
    start = instant(row.get("startAt")) or uk_instant(row.get("announcementStartTime"))
    end = instant(row.get("endAt")) or uk_instant(row.get("announcementEndTime")) or start
    return start, end


def with_instants(item):
    """A roll-out with startAt / endAt worked out from its wall-clock times."""
    start = uk_instant(item.get("announcementStartTime"))
    end = uk_instant(item.get("announcementEndTime"))
    item["startAt"] = iso_at(start) if start is not None else None
    item["endAt"] = iso_at(end) if end is not None else None
    return item


def rollout_expiry(row):
    """When a roll-out's retention ends, in epoch seconds; None for a template."""
    if row.get("kind") != "ROLLOUT":
        return None
    ended = rollout_times(row)[1] or instant(row.get("createdAt"))
    return int(ended + ANNOUNCEMENT_RETENTION_DAYS * 86400) if ended else None


def rollout_expired(row, now_s):
    expires = row.get("expiresAt") or rollout_expiry(row)
    return expires is not None and float(expires) <= now_s


def rollout_sent(row, now_s):
    """Whether a roll-out has gone out: sending or sent, or approved and past its start."""
    if row.get("kind") != "ROLLOUT":
        return False
    status = row.get("status")
    if status in ("SENDING", "SENT"):
        return True
    if status == "APPROVED":
        start = rollout_times(row)[0]
        return start is None or start <= now_s
    return False


def announcement_outcome(row, now, people=None):
    """
    Who a roll-out reached (announcement-sender's rows in recipients; a bounce,
    from announcement-feedback, means it did not), who pressed "I've read
    this" (acknowledgedAt) and, when it links a training path, who has
    completed that path. Each answer is "yes", "no" or
    "unknown": acknowledged is unknown until it was sent to them, trained is
    unknown when the roll-out links no training. Acknowledged also has "not
    yet": sent, not acknowledged, and the roll-out hasn't ended (it can still
    become yes); once it has ended, an unacknowledged one is "no".
    """
    end = rollout_times(row)[1]
    now_s = instant(now)
    ended = end is not None and now_s is not None and now_s > end
    if people is None:
        people = query_all("recipients", KeyConditionExpression=Key("campaignId").eq(row["announcementId"]))
    path = str(row.get("trainingPathAttached") or row.get("trainingPathId")
               or row.get("announcementTrainingPathId") or "").strip()
    done = set()
    if path:
        done = {str(a.get("owner", "")).lower() for a in owned_query(
            "training-assignments", IndexName="path-assignedAt-index", path_id=path) if a.get("status") == "COMPLETED"}
    rows = []
    for p in sorted(people, key=lambda x: str(x.get("recipientEmail", "")).lower()):
        email = str(p.get("recipientEmail", ""))
        bounced = bool(p.get("bouncedAt"))
        sent = p.get("sendStatus") == "SENT" and not bounced  # a bounce never reached them
        reason = p.get("failureReason") or (f"Bounced ({p.get('bounceType') or 'Undetermined'})" if bounced else None)
        rows.append({
            "email": email,
            "name": p.get("recipientName") or "",
            "sent": "yes" if sent else "no",
            "delivered": "yes" if p.get("deliveredAt") and not bounced else "no" if bounced else "unknown",
            "complained": "yes" if p.get("complainedAt") else "no",
            "failureReason": reason,
            "acknowledged": ("yes" if p.get("acknowledgedAt") else ("no" if ended else "not yet") if sent
                             else "unknown"),
            "acknowledgedAt": p.get("acknowledgedAt"),
            "trained": ("yes" if email.lower() in done else "no") if path else "unknown",
        })
    count = lambda field, value="yes": sum(1 for r in rows if r[field] == value)  # noqa: E731
    return {
        "announcementId": row["announcementId"],
        "title": row.get("announcementCampaignTitle") or row.get("announcementScenarioName") or row["announcementId"],
        "status": row.get("status"),
        "listId": row.get("selectedListId"),
        "listName": row.get("selectedListName"),
        "startAt": row.get("startAt"),
        "endAt": row.get("endAt"),
        "trainingPathId": path or None,
        "refreshedAt": now,
        "rows": rows,
        "totals": {"recipients": len(rows), "sent": count("sent"), "failed": count("sent", "no"),
                   "delivered": count("delivered"), "bounced": sum(1 for p in people if p.get("bouncedAt")),
                   "complained": count("complained"),
                   "acknowledged": count("acknowledged"), "acknowledgedNotYet": count("acknowledged", "not yet"),
                   "acknowledgedNo": count("acknowledged", "no"),
                   "trained": count("trained") if path else None},
    }


# A roll-out's training (the wizard's "Attach Training Path" step, when its
# email's On-Click is "Register Acknowledgement & Attach Training Path"):
#   training              "Yes" | "No"
#   mandatory             "Yes" | "No" | "NA" (NA: no training)
#   trainingPathAttached  the TrainingPathID, "" without training
#   trainingExpireType    "DATE" | "DAYS" | ""
#   trainingExpireDate    "mm/dd/yyyy" (DATE) | whole days after acknowledging (DAYS) | ""
#   trainingExpiresAt     server-owned: the end of that DATE (UK), UTC ISO
# and what acknowledging is worth to the points engine (announcementAcknowledged).
MAX_ACK_POINTS = 1000
MAX_TRAINING_DAYS = 365
NO_TRAINING = {"training": "No", "mandatory": "NA", "trainingPathAttached": "", "trainingPathName": "",
               "trainingExpireType": "", "trainingExpireDate": ""}


def whole_number(value):
    """An int from a whole number (or its text), else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | decimal.Decimal) and value == int(value):
        return int(value)
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and re.fullmatch(r"\s*-?\d+\s*", value):
        return int(value)
    return None


def rollout_schedule_problem(item):
    """Why a roll-out's times won't do, or None. It needs a start and an end
    after it: acknowledgements count only until the end (tracking's
    ackClosesAt), so there is no roll-out without one."""
    start, end = instant(item.get("startAt")), instant(item.get("endAt"))
    if start is None:
        return "announcementStartTime is required"
    if end is None:
        return "announcementEndTime is required: acknowledgements are taken until then"
    if end <= start:
        return "announcementEndTime must be after announcementStartTime"
    return None


def rollout_training(item):
    """
    A roll-out's training and points columns checked and tidied in place:
    (item, None), or (None, why). Without training they all read as none (NA);
    with it, the path must exist and Mandatory and the expiry must be set.
    """
    points = item.get("announcementAcknowledged")
    if points not in (None, ""):
        n = whole_number(points)
        if n is None or not 0 <= n <= MAX_ACK_POINTS:
            return None, f"announcementAcknowledged must be a whole number from 0 to {MAX_ACK_POINTS}"
        item["announcementAcknowledged"] = n
    if item.get("training") != "Yes":
        item.update(NO_TRAINING)
        item.pop("trainingExpiresAt", None)
        return item, None
    path_id = str(item.get("trainingPathAttached") or "").strip()
    if not path_id:
        return None, "trainingPathAttached is required when training is Yes"
    path = training_store().get("training-paths", path_id)
    if not path:
        return None, "No training path with that id"
    if item.get("mandatory") not in ("Yes", "No"):
        return None, 'mandatory must be "Yes" or "No" when training is Yes'
    kind = item.get("trainingExpireType")
    item.pop("trainingExpiresAt", None)
    if kind == "DATE":
        text = str(item.get("trainingExpireDate") or "").strip()
        try:
            day = datetime.strptime(text, "%m/%d/%Y")
        except ValueError:
            return None, "trainingExpireDate must be a date as mm/dd/yyyy"
        item["trainingExpireDate"] = day.strftime("%m/%d/%Y")
        # the whole of that day, UK time
        item["trainingExpiresAt"] = iso_at(uk_instant(day.strftime("%Y-%m-%dT23:59:59")))
    elif kind == "DAYS":
        n = whole_number(item.get("trainingExpireDate"))
        if n is None or not 1 <= n <= MAX_TRAINING_DAYS:
            return None, f"trainingExpireDate must be from 1 to {MAX_TRAINING_DAYS} days"
        item["trainingExpireDate"] = n
    else:
        return None, 'trainingExpireType must be "DATE" or "DAYS" when training is Yes'
    item["trainingPathAttached"] = path_id
    item["trainingPathName"] = path.get("TrainingPathName", "")
    return item, None


def announcement_fields(body):
    """The row's own fields from a body: (fields, None) or (None, why)."""
    if not isinstance(body, dict):
        return None, "The body must be a JSON object"
    fields = {k: v for k, v in body.items()
              if k not in ANNOUNCEMENT_SERVER_OWNED and not (isinstance(v, str) and v.startswith("blob:"))}
    name = fields.get("announcementScenarioName") or fields.get("announcementCampaignTitle")
    if name is not None and (not isinstance(name, str) or len(name.strip()) > MAX_ANNOUNCEMENT_NAME):
        return None, f"The name must be text of at most {MAX_ANNOUNCEMENT_NAME} characters"
    if len(json.dumps(fields, cls=DecimalEncoder).encode("utf-8")) > MAX_ANNOUNCEMENT_BYTES:
        return None, "This announcement is too large to save. Link to images instead of pasting them in."
    return fields, None


class LegacyAnnouncements:
    """Today's announcements table and the announcement rows in recipients:
    what the announcement routes and the notifications read and write.
    v3_announce.V3Announcements has the same operations on the V3 tables
    (ANNOUNCEMENTS_MODEL=v3), answering with today's rows."""

    def all(self, with_body=True):
        return scan_all("announcements")

    def get(self, announcement_id):
        return table("announcements").get_item(Key={"announcementId": announcement_id}).get("Item")

    def create(self, row):
        table("announcements").put_item(Item=to_dynamo(row), ConditionExpression="attribute_not_exists(announcementId)")
        return row

    def put(self, row):
        table("announcements").put_item(Item=to_dynamo(row))
        return row

    def set_status(self, announcement_id, new_status, expect, fields):
        names, values = {"#s": "status"}, {":new": new_status}
        sets = ["#s = :new"]
        for i, (name, value) in enumerate(fields.items()):
            names[f"#f{i}"] = name
            values[f":f{i}"] = value
            sets.append(f"#f{i} = :f{i}")
        for i, status in enumerate(expect):
            values[f":e{i}"] = status
        return table("announcements").update_item(
            Key={"announcementId": announcement_id}, UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression=f"#s IN ({', '.join(f':e{i}' for i in range(len(expect)))})",
            ExpressionAttributeNames=names, ExpressionAttributeValues=values, ReturnValues="ALL_NEW",
        )["Attributes"]

    def delete(self, announcement_id):
        table("announcements").delete_item(Key={"announcementId": announcement_id})

    def people(self, announcement_id):
        return query_all("recipients", KeyConditionExpression=Key("campaignId").eq(announcement_id))

    def next_id(self, prefix):
        return draw_id(prefix, lambda: ids_of("announcements", "announcementId"))

    def next_ids(self, every):
        return next_announcement_ids(every)


_v3_announce = None


def announcements_v3():
    return os.environ.get("ANNOUNCEMENTS_MODEL", "").strip().lower() == "v3"


def announcement_store():
    """Where the announcements are: today's table, or the V3 tables
    (ANNOUNCEMENTS_MODEL=v3, v3_announce.py), loaded on first use like v3()."""
    global _v3_announce
    if not announcements_v3():
        return LegacyAnnouncements()
    if _v3_announce is None:
        try:
            import v3_announce as module
        except ImportError:
            spec = importlib.util.spec_from_file_location("v3_announce", Path(__file__).with_name("v3_announce.py"))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        _v3_announce = module.V3Announcements(to_dynamo=to_dynamo)
    return _v3_announce


def announcements(route, event, params, context):
    store = announcement_store()
    query = event.get("queryStringParameters") or {}
    now = iso_now()

    if route == "GET /announcements":
        kind = query.get("kind")
        now_s = time.time()
        every = store.all()
        rows = [r for r in every if not rollout_expired(r, now_s)]
        if kind:
            rows = [r for r in rows if r.get("kind") == kind]
        # Newest first. Two rows made in the same second are ordered by ID, so the
        # list is the same whichever table order the store returns them in.
        rows.sort(key=lambda r: (str(r.get("createdAt", "")), str(r.get("announcementId", ""))), reverse=True)
        return ok(rows, count=len(rows), nextIds=store.next_ids(every))

    try:
        body = parse_body(event)
    except ValueError:
        body = None
    body = body if isinstance(body, dict) else {}
    actor = parse_identity(body.get("actor") or query.get("actor"))
    if not actor:
        return err(400, "actor is required")

    if route == "POST /announcements":
        kind = body.get("kind")
        if kind not in ANNOUNCEMENT_KINDS:
            return err(400, "kind must be TEMPLATE or ROLLOUT")
        fields, problem = announcement_fields(body)
        if problem:
            return err(400, problem)
        if kind == "TEMPLATE" and not str(fields.get("announcementScenarioName") or "").strip():
            return err(400, "announcementScenarioName is required")
        if kind == "ROLLOUT":
            if not str(fields.get("announcementCampaignTitle") or fields.get("announcementScenarioName") or "").strip():
                return err(400, "announcementCampaignTitle is required")
            if body.get("submit") not in ("approve", "request"):
                return err(400, 'submit must be "approve" (publish) or "request" (send for approval)')
        status = ("ACTIVE" if kind == "TEMPLATE"
                  else "APPROVED" if body.get("submit") == "approve" else "PENDING_APPROVAL")
        item = {**fields, "kind": kind, "status": status, "createdBy": actor, "createdAt": now, "updatedAt": now}
        if status == "APPROVED":
            item.update(approvedBy=actor, approvedAt=now)
        if kind == "ROLLOUT":
            with_instants(item)
            problem = rollout_schedule_problem(item) or rollout_training(item)[1]
            if problem:
                return err(400, problem)
        if (expires := rollout_expiry(item)) is not None:
            item["expiresAt"] = expires
        prefix = ANNOUNCEMENT_KINDS[kind]
        for _ in range(ID_ATTEMPTS):
            item["announcementId"] = store.next_id(prefix)
            if kind == "TEMPLATE":
                item["announcementScenarioId"] = item["announcementId"]
            try:
                store.create(item)
                break
            except ClientError as e:
                if not conditional_failed(e):
                    raise
        else:
            return err(409, "Could not number the announcement; try again", code="STALE")
        log(context, "announcement saved", id=item["announcementId"], kind=kind, status=status)
        return respond(201, {"data": item})

    row = store.get(params["id"])
    if not row:
        return err(404, "No announcement with that id")

    if route == "GET /announcements/{id}/outcome":
        role = str(query.get("role") or "")
        if parse_identity(row.get("createdBy")) != actor and role not in ANNOUNCEMENT_DELETER_ROLES:
            return err(403, "Only its creator, an Admin or a Campaign Manager can see who it reached")
        if row.get("kind") != "ROLLOUT":
            return err(409, "Only a roll-out has an outcome")
        return ok(announcement_outcome(row, now, store.people(params["id"])))

    if route == "PUT /announcements/{id}":
        if row.get("kind") == "ROLLOUT" and row.get("status") not in ("PENDING_APPROVAL", "REJECTED"):
            return err(409, "A roll-out can only be changed before it is approved")
        if parse_identity(row.get("createdBy")) != actor:
            return err(403, "Only the person who created it can change it")
        fields, problem = announcement_fields(body)
        if problem:
            return err(400, problem)
        merged = {**row, **fields, "updatedAt": now}
        if row.get("kind") == "ROLLOUT" and row.get("status") == "REJECTED":
            merged["status"] = "PENDING_APPROVAL"  # changed and sent again
        if merged.get("kind") == "ROLLOUT":
            with_instants(merged)  # its times may have changed
            problem = rollout_schedule_problem(merged) or rollout_training(merged)[1]
            if problem:
                return err(400, problem)
        if (expires := rollout_expiry(merged)) is not None:
            merged["expiresAt"] = expires
        store.put(merged)
        return ok(merged)

    if route == "POST /announcements/{id}/cancel":
        role = str(body.get("role") or "")
        if parse_identity(row.get("createdBy")) != actor and role not in ANNOUNCEMENT_DELETER_ROLES:
            return err(403, "Only its creator, an Admin or a Campaign Manager can cancel it")
        if row.get("kind") != "ROLLOUT":
            return err(409, "Only a roll-out is cancelled")
        reason = str(body.get("reason") or "").strip()[:500]
        if not reason:
            return err(400, "A reason is required to cancel")
        ends = rollout_times(row)[1]
        if ends is not None and ends <= time.time():
            return err(409, "This announcement has already ended")
        try:
            # a send in progress stops between batches
            updated = store.set_status(params["id"], "CANCELLED", ("APPROVED", "SENDING"), {
                "cancelledBy": actor, "cancelledAt": now, "cancelReason": reason, "updatedAt": now})
        except ClientError as e:
            if not conditional_failed(e):
                raise
            return err(409, "Only an approved or sending announcement that has not ended can be cancelled")
        log(context, "announcement cancelled", id=params["id"])
        return ok(updated)

    if route == "DELETE /announcements/{id}":
        role = str(query.get("role") or body.get("role") or "")
        if parse_identity(row.get("createdBy")) != actor and role not in ANNOUNCEMENT_DELETER_ROLES:
            return err(403, "Only its creator, an Admin or a Campaign Manager can delete it")
        if rollout_sent(row, time.time()):
            return err(409, "An announcement that has been sent cannot be deleted")
        store.delete(params["id"])
        return respond(204, {"data": None})

    # POST /announcements/{id}/decision
    decision = body.get("decision")
    comments = str(body.get("comments") or "").strip()[:1000]
    if decision not in ("approve", "reject"):
        return err(400, 'decision must be "approve" or "reject"')
    if row.get("kind") != "ROLLOUT":
        return err(409, "Only a roll-out is approved or rejected")
    if decision == "reject" and not comments:
        return err(400, "A reason is required to reject")
    if str(body.get("role") or "") not in ANNOUNCEMENT_APPROVER_ROLES:
        return err(403, "Only an Admin or a Campaign Manager can approve or reject a roll-out")
    if parse_identity(row.get("createdBy")) == actor:
        return err(403, "You cannot approve or reject your own roll-out")
    new_status = "APPROVED" if decision == "approve" else "REJECTED"
    who = "approved" if decision == "approve" else "rejected"
    try:
        updated = store.set_status(params["id"], new_status, ("PENDING_APPROVAL",), {
            f"{who}By": actor, f"{who}At": now, "decisionComments": comments, "updatedAt": now})
    except ClientError as e:
        if conditional_failed(e):
            return err(409, "Only a roll-out waiting for approval can be approved or rejected")
        raise
    log(context, "announcement decided", id=params["id"], status=new_status)
    return ok(updated)


# --- notifications (the bell in the top bar) -------------------------------
#
#   GET  /notifications?viewer=<email>&role=<role>
#        -> {items: [{id, type, title, detail, at, read, link}], unread}
#   POST /notifications/read {viewer, ids: [id, ...] | "all"}
#
# Nothing is written when something happens: each person's notifications are
# worked out on read from the rows the app already keeps, so no Lambda that
# changes a campaign, a training or an announcement has to know about them.
#   - campaigns: for their creator, approved / changes requested / rejected /
#     sending / sent / failed / starts or ends within a day / put on hold /
#     resumed / cancelled (by someone else); for approvers, waiting approval
#   - training assignments (their own rows): assigned by a campaign, due in
#     three days, overdue, certificate issued
#   - training paths: for approvers, waiting approval; for their creator,
#     approved / rejected
#   - announcement roll-outs: for approvers, waiting approval; for their
#     creator, approved / rejected; for each person it was sent to, a new
#     announcement (read from recipients by email, roll-outs only: a phishing
#     simulation is never announced)
#   - the points ledger (their own rows): each badge earned and each level up
# The shared tables (campaigns, training paths, announcements) are read at most
# once a minute per Lambda instance; the person's own rows are queried by key.
# What has been read is one small row per person in notification-reads: the
# ids marked read, and readAllAt ("Mark all read": everything up to then).
# `viewer` and `role` are client-asserted, as elsewhere, until sign-in exists.

NOTIFY_ROUTES = frozenset({"GET /notifications", "POST /notifications/read"})
APPROVER_ROLES = frozenset({"Admin", "Campaign Manager"})
NOTIFY_WINDOW_DAYS = 30  # older ones are left out
NOTIFY_MAX = 50
NOTIFY_SHARED_TTL_SECONDS = 60
DUE_SOON_DAYS = 3
SOON_SECONDS = 24 * 3600
MAX_READ_IDS = 100  # per POST
MAX_NOTIFY_ID = 200
_notify_cache = {}

CAMPAIGN_NOTIFY_FIELDS = (
    "campaignId", "campaignTitle", "status", "createdBy", "submittedBy", "submittedAt",
    "approvedAt", "approvedBy", "approvalComments", "rejectedAt", "rejectedBy", "rejectionComments",
    "changesRequested", "sendingStartedAt", "sentAt", "recipientCount", "failedCount", "failedAt",
    "failureReason", "heldAt", "heldBy", "resumedAt", "resumedBy", "cancelledAt", "cancelledBy",
    "cancellationReason", "startAt", "endAt", "wizardStep",
)
# The front end's names (src/Achievements/achievements.js), keyed by the ids
# achievements_for returns.
ACHIEVEMENT_NAMES = {
    "first-report": "First Report", "sharp-eye": "Sharp Eye", "quick-reporter": "Quick Reporter",
    "safe-handler": "Safe Handler", "trained": "Trained", "quiz-ace": "Quiz Ace", "top-10": "Top 10",
    "point-collector": "Point Collector", "comeback": "Comeback", "lifelong-learner": "Lifelong Learner",
}
ROMAN = {1: "I", 2: "II", 3: "III"}


def announcement_rows():
    """Every announcement for the notifications (no bodies), at most once a
    minute per instance, from wherever they are (announcement_store)."""
    if not announcements_v3():
        return shared_rows("announcements")
    now = time.monotonic()
    hit = _notify_cache.get("v3:announcements")
    if hit and now - hit[0] < NOTIFY_SHARED_TTL_SECONDS:
        return hit[1]
    rows = announcement_store().all(with_body=False)
    _notify_cache["v3:announcements"] = (now, rows)
    return rows


def training_path_rows():
    """Every training path for the notifications, at most once a minute per
    instance, from wherever they are (training_store)."""
    if not training_v3():
        return shared_rows("training-paths")
    now = time.monotonic()
    hit = _notify_cache.get("v3:training-paths")
    if hit and now - hit[0] < NOTIFY_SHARED_TTL_SECONDS:
        return hit[1]
    rows = training_store().all("training-paths")
    _notify_cache["v3:training-paths"] = (now, rows)
    return rows


def shared_rows(name, **scan_kwargs):
    """A shared table's rows, read at most once a minute per instance."""
    now = time.monotonic()
    hit = _notify_cache.get(name)
    if hit and now - hit[0] < NOTIFY_SHARED_TTL_SECONDS:
        return hit[1]
    rows = scan_all(name, **scan_kwargs)
    _notify_cache[name] = (now, rows)
    return rows


def campaign_rows():
    names = {f"#f{i}": f for i, f in enumerate(CAMPAIGN_NOTIFY_FIELDS)}
    return shared_rows("campaigns", ProjectionExpression=", ".join(names), ExpressionAttributeNames=names)


def instant(value):
    """Epoch seconds of an ISO time (or epoch ms), else None."""
    if isinstance(value, int | float | decimal.Decimal) and not isinstance(value, bool):
        return float(value) / 1000
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).timestamp()


def iso_at(seconds):
    return datetime.fromtimestamp(seconds, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def note(ntype, ref, at, title, detail="", link=None):
    """One notification; None when it has no time. Its id is stable, so a
    read one stays read: the type, what it is about and when."""
    t = instant(at)
    if t is None:
        return None
    return {"id": f"{ntype}:{ref}:{int(t)}"[:MAX_NOTIFY_ID], "type": ntype, "title": title,
            "detail": detail or "", "at": iso_at(t), "link": link}


def who(email, people):
    email = parse_identity(email)
    if not email:
        return ""
    name = (people.get(email) or ("", ""))[0]
    return name or name_from_email(email)


def quoted(message, by=""):
    message = str(message or "").strip()
    if not message:
        return by
    return f"“{message[:200]}”" + (f" · {by}" if by else "")


def plural(n, one, many=None):
    return f"{n} {one if n == 1 else (many or one + 's')}"


def campaign_notes(rows, viewer, role, now, people):
    out = []
    approver = role in APPROVER_ROLES
    for c in rows:
        cid = c.get("campaignId")
        if not cid:
            continue
        title = str(c.get("campaignTitle") or cid)
        status = c.get("status")
        owner = parse_identity(c.get("createdBy") or c.get("submittedBy"))
        if approver and status == "PENDING_APPROVAL" and owner != viewer:
            out.append(note("campaign.pending_approval", cid, c.get("submittedAt"), f"{title} needs your approval",
                            f"Submitted by {who(owner, people)}" if owner else "",
                            {"to": "/requests-approvals", "state": {"tab": "queue"}}))
        if owner != viewer:
            continue
        campaigns_link = {"to": "/campaigns"}
        if c.get("approvedAt") and parse_identity(c.get("approvedBy")) != viewer:
            out.append(note("campaign.approved", cid, c["approvedAt"], f"{title} was approved",
                            quoted(c.get("approvalComments"), who(c.get("approvedBy"), people)), campaigns_link))
        if c.get("rejectedAt"):
            by = who(c.get("rejectedBy"), people)
            if c.get("changesRequested") is True:
                out.append(note("campaign.changes_requested", cid, c["rejectedAt"], f"{title} needs changes",
                                quoted(c.get("rejectionComments"), by),
                                {"to": "draft", "campaignId": cid, "wizardStep": c.get("wizardStep")}
                                if status == "REJECTED" else campaigns_link))
            else:
                out.append(note("campaign.rejected", cid, c["rejectedAt"], f"{title} was rejected",
                                quoted(c.get("rejectionComments"), by),
                                {"to": "/requests-approvals", "state": {"tab": "rejected"}}))
        if status == "SENDING" and c.get("sendingStartedAt"):
            out.append(note("campaign.sending", cid, c["sendingStartedAt"], f"{title} is being sent",
                            "Emails are going out now", campaigns_link))
        if c.get("sentAt"):
            sent, failed = int(c.get("recipientCount") or 0), int(c.get("failedCount") or 0)
            detail = (f"Sent to {plural(sent, 'person', 'people')}" if sent else "") + (f", {failed} failed" if failed else "")
            out.append(note("campaign.sent", cid, c["sentAt"], f"{title} was sent", detail, campaigns_link))
        if status == "SEND_FAILED" and c.get("failedAt"):
            out.append(note("campaign.failed", cid, c["failedAt"], f"{title} could not be sent",
                            str(c.get("failureReason") or "")[:200], campaigns_link))
        start, end = instant(c.get("startAt")), instant(c.get("endAt"))
        if status == "APPROVED" and start and now < start <= now + SOON_SECONDS:
            out.append(note("campaign.starts_soon", cid, iso_at(max(start - SOON_SECONDS, instant(c.get("approvedAt")) or 0)),
                            f"{title} starts within a day", "It is scheduled and ready to go", campaigns_link))
        if status in ("SENDING", "SENT") and end and now < end <= now + SOON_SECONDS:
            out.append(note("campaign.ends_soon", cid, iso_at(end - SOON_SECONDS), f"{title} ends within a day",
                            "Results stop counting when it ends", campaigns_link))
        if c.get("heldAt") and parse_identity(c.get("heldBy")) != viewer and status == "ON_HOLD":
            out.append(note("campaign.on_hold", cid, c["heldAt"], f"{title} was put on hold",
                            f"By {who(c.get('heldBy'), people)}", campaigns_link))
        if c.get("resumedAt") and parse_identity(c.get("resumedBy")) != viewer:
            out.append(note("campaign.resumed", cid, c["resumedAt"], f"{title} is back on the schedule",
                            f"By {who(c.get('resumedBy'), people)}", campaigns_link))
        if c.get("cancelledAt") and parse_identity(c.get("cancelledBy")) != viewer:
            out.append(note("campaign.cancelled", cid, c["cancelledAt"], f"{title} was cancelled",
                            quoted(c.get("cancellationReason"), who(c.get("cancelledBy"), people)), campaigns_link))
    return out


def training_notes(assignments, path_names, now):
    out = []
    link = {"to": "/my-training"}
    for a in assignments:
        pid = a.get("TrainingPathID")
        name = path_names.get(pid) or pid or "Training"
        ref = a.get("assignmentId") or pid
        done = a.get("status") == "COMPLETED"
        # a course the person started has no due date (older rows carry one)
        due = instant(a.get("dueAt")) if a.get("source") != "VOLUNTARY" else None
        if a.get("source") == "ASSIGNED":
            days = int((due - now) // 86400) if due else None
            out.append(note("training.assigned", ref, a.get("assignedAt"), f"New training: {name}",
                            f"Due in {plural(days, 'day')}" if days is not None and days > 0 and not done else "", link))
        if not done and due:
            if now < due <= now + DUE_SOON_DAYS * 86400:
                days = max(1, int(-(-(due - now) // 86400)))
                out.append(note("training.due_soon", ref, iso_at(due - DUE_SOON_DAYS * 86400), f"{name} is due in {plural(days, 'day')}",
                                "Finish it to keep your points", link))
            elif due <= now:
                out.append(note("training.overdue", ref, iso_at(due), f"{name} is overdue",
                                "Finish it as soon as you can", link))
        if a.get("certificateIssuedAt"):
            out.append(note("training.certificate", ref, a["certificateIssuedAt"], f"You earned a certificate for {name}",
                            "Well done on passing", link))
    return out


def path_notes(paths, viewer, role, people):
    out = []
    approver = role in APPROVER_ROLES
    for p in paths:
        pid, at = p.get("TrainingPathID"), p.get("statusChangedAt")
        if not pid or not at:
            continue  # older rows say nothing about when their status changed
        name = str(p.get("TrainingPathName") or pid)
        owner, status = parse_identity(p.get("createdBy")), p.get("status")
        if approver and status == "Pending" and owner != viewer:
            out.append(note("training_path.pending_approval", pid, at, f"Training path {name} needs your approval",
                            f"Submitted by {who(owner, people)}" if owner else "", {"to": "/training"}))
        if owner == viewer and parse_identity(p.get("approvedBy")) != viewer:
            if status == "Published":
                out.append(note("training_path.approved", pid, at, f"Training path {name} was approved",
                                f"By {who(p.get('approvedBy'), people)}" if p.get("approvedBy") else "", {"to": "/training"}))
            elif status == "Rejected":
                out.append(note("training_path.rejected", pid, at, f"Training path {name} was rejected",
                                quoted(p.get("rejectionMessage"), who(p.get("approvedBy"), people)), {"to": "/training"}))
    return out


def announcement_name(a):
    return str(a.get("announcementScenarioName") or a.get("announcementCampaignTitle") or a.get("announcementId"))


def announcement_notes(rows, received, viewer, role, people):
    out = []
    approver = role in APPROVER_ROLES
    by_id = {a.get("announcementId"): a for a in rows}
    for a in rows:
        aid = a.get("announcementId")
        if not aid or a.get("kind") != "ROLLOUT":
            continue
        name, owner, status = announcement_name(a), parse_identity(a.get("createdBy")), a.get("status")
        if approver and status == "PENDING_APPROVAL" and owner != viewer:
            out.append(note("announcement.pending_approval", aid, a.get("updatedAt") or a.get("createdAt"),
                            f"Announcement {name} needs your approval", f"From {who(owner, people)}" if owner else "",
                            {"to": "/announcements/approvals"}))
        if owner == viewer and a.get("approvedAt"):
            out.append(note("announcement.approved", aid, a["approvedAt"], f"Announcement {name} was approved",
                            quoted(a.get("decisionComments"), who(a.get("approvedBy"), people)), {"to": "/announcements/history"}))
        if owner == viewer and a.get("rejectedAt") and status == "REJECTED":
            out.append(note("announcement.rejected", aid, a["rejectedAt"], f"Announcement {name} was rejected",
                            quoted(a.get("decisionComments"), who(a.get("rejectedBy"), people)), {"to": "/announcements/history"}))
    for r in received:
        a = by_id.get(r.get("campaignId"))
        if a and a.get("kind") == "ROLLOUT":
            out.append(note("announcement.published", a["announcementId"], r.get("sentAt") or r.get("createdAt"),
                            f"New announcement: {announcement_name(a)}", "Sent to your inbox", None))
    return out


def achievement_notes(rows, rank):
    """Each badge as it was earned and each new level reached, from the
    person's ledger rows (oldest first)."""
    entries = sorted(
        (r for r in rows if str(r.get("entryId", "")).startswith("E#")),
        key=lambda r: (str(r.get("at", "")), str(r.get("entryId", ""))),
    )
    out, earned, running, best = [], set(), 0, level_for(0)["rank"]
    counts = dict.fromkeys(COUNTED_RULES, 0)
    link = {"to": "/my-space"}
    for i, e in enumerate(entries):
        running += int(e.get("delta", 0))
        if e.get("rule") in counts:
            counts[e["rule"]] += 1
        for aid in achievements_for(entries[: i + 1], counts, running, None):
            if aid not in earned:
                earned.add(aid)
                out.append(note("achievement.badge", aid, e.get("at"), f"You earned the {ACHIEVEMENT_NAMES.get(aid, aid)} badge",
                                "See all your badges in My Space", link))
        lvl = level_for(running)
        if lvl["rank"] > best:
            best = lvl["rank"]
            grade = f" {ROMAN[lvl['grade']]}" if lvl.get("grade") in ROMAN else ""
            out.append(note("achievement.level_up", lvl["id"], e.get("at"), f"You reached {lvl['name']}{grade}",
                            f"{running:,} points", link))
    total = next((r for r in rows if r.get("entryId") == LEDGER_TOTAL), None)
    points = int(total["points"]) if total and "points" in total else running
    if "top-10" not in earned and "top-10" in achievements_for(entries, counts, points, rank):
        out.append(note("achievement.badge", "top-10", (total or {}).get("updatedAt"), "You earned the Top 10 badge",
                        "You are in the top 10 of the leaderboard", link))
    return out


def notifications_view(items, reads, now):
    """Newest first, the last NOTIFY_WINDOW_DAYS only, each marked read or not."""
    read_ids = set(reads.get("readIds") or ())
    read_all = instant(reads.get("readAllAt")) or 0
    cutoff = now - NOTIFY_WINDOW_DAYS * 86400
    seen, out = set(), []
    for n in sorted((n for n in items if n), key=lambda n: (n["at"], n["id"]), reverse=True):
        t = instant(n["at"])
        if n["id"] in seen or t < cutoff or t > now + 60:
            continue
        seen.add(n["id"])
        out.append({**n, "read": n["id"] in read_ids or t <= read_all})
        if len(out) >= NOTIFY_MAX:
            break
    return {"items": out, "unread": sum(1 for n in out if not n["read"])}


def query_all(name, **kwargs):
    rows, tbl = [], table(name)
    while True:
        resp = tbl.query(**kwargs)
        rows.extend(resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            return rows
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]


def notifications(route, event, context):
    try:
        if route == "POST /notifications/read":
            try:
                body = parse_body(event)
            except ValueError:
                body = None
            body = body if isinstance(body, dict) else {}
            viewer, ids = parse_identity(body.get("viewer")), body.get("ids")
            if not viewer:
                return err(400, "viewer is required")
            tbl = settings_table("notification-reads")
            if ids == "all":
                tbl.update_item(Key={"owner": viewer},
                                UpdateExpression=read_state_update("SET readAllAt = :now REMOVE readIds"),
                                ExpressionAttributeValues={":now": iso_now()})
                return ok({"read": "all"})
            if (not isinstance(ids, list) or not ids or len(ids) > MAX_READ_IDS
                    or not all(isinstance(i, str) and 0 < len(i) <= MAX_NOTIFY_ID for i in ids)):
                return err(400, f'ids must be "all" or a list of 1 to {MAX_READ_IDS} notification ids')
            tbl.update_item(Key={"owner": viewer}, UpdateExpression=read_state_update("ADD readIds :ids"),
                            ExpressionAttributeValues={":ids": set(ids)})
            return ok({"read": len(set(ids))})

        query = event.get("queryStringParameters") or {}
        viewer, role = parse_identity(query.get("viewer")), str(query.get("role") or "")
        if not viewer:
            return err(400, "viewer is required")
        now = time.time()
        people = people_by_email()
        paths = training_path_rows()
        ledger = owned_query("points-ledger", owner=viewer)
        received = query_all("recipients", IndexName="recipientEmail-index",
                             KeyConditionExpression=Key("recipientEmail").eq(viewer))
        if announcements_v3():
            # roll-outs are in the V3 tables; campaign rows are still here
            received = [r for r in received if r.get("kind") != "ANNOUNCEMENT"] + announcement_store().received(viewer)
        rank, _ = rank_of(board_totals(), viewer)
        items = (
            campaign_notes(campaign_rows(), viewer, role, now, people)
            + training_notes(owner_assignments(viewer), {p.get("TrainingPathID"): p.get("TrainingPathName") for p in paths}, now)
            + path_notes(paths, viewer, role, people)
            + announcement_notes(announcement_rows(), received, viewer, role, people)
            + achievement_notes(ledger, rank)
        )
        reads = settings_table("notification-reads").get_item(Key={"owner": viewer}).get("Item") or {}
        view = notifications_view(items, reads, now)
        log(context, "notifications", count=len(view["items"]), unread=view["unread"])
        return ok(view)
    except ClientError as e:
        return busy(context, "Notifications", e, "Notifications are busy right now; try again shortly")


# routeKey -> table name for simple "list all" GETs
LIST_ROUTES = {
    "GET /user-lists": "user-lists",
    "GET /gamification-rules": "gamification-rules",
    "GET /training/paths": "training-paths",
    "GET /training/videos": "training-videos",
    "GET /training/quizzes": "training-quizzes",
    "GET /training/certificates": "training-certificates",
    "GET /campaigns-catalog": "campaigns-catalog",
}

# routeKey -> (table, key-attribute) for "get by id" GETs
GET_BY_ID = {
    "GET /sender-identities/{id}": ("sender-identities", "id"),
    "GET /users/{id}": ("users", "UserID"),
    "GET /scenarios/{id}": ("scenarios", "scenarioId"),
    "GET /landing-pages/{id}": ("landing-pages", "LandingPageID"),
    # a recipient list's row: its status while it is ingested (recipient-ingest)
    "GET /user-lists/{id}": ("user-lists", "userListId"),
}


# Reads every viewer shares, which change slowly: CloudFront in front of the
# API (infra/terraform/scorm_cdn.tf, /api/*) may answer them from its cache
# for this many seconds (s-maxage; browsers keep nothing: max-age=0). Every
# other response says no-store, so nothing personal or fast-moving (My
# Training, standing, packages being unpacked, drafts, approvals) is ever
# served from a shared cache. The query string is part of CloudFront's cache
# key, and a browser that has just written adds its own (_w), so its next
# reads skip the shared copy.
SHARED_CACHE_SECONDS = {
    "GET /users": 300,
    "GET /landing-pages": 60,
    # GET /gamification-rules is not here: the Gamification Engine needs the
    # version others just saved (it sends it back with a change).
    "GET /training/paths": 60,
    "GET /training/videos": 60,
    "GET /training/quizzes": 60,
    "GET /training/certificates": 60,
    "GET /campaigns-catalog": 300,
    "GET /scenarios": 60,
    "GET /levels": 600,
    "GET /insights-targets": 300,
    # Reseeded by hand, never by the app: worth keeping at the edge.
    "GET /cover-images": 600,
}


def cache_headers(route, response):
    """The response with the Cache-Control a shared cache must follow. A
    response that already says no-store keeps it (a V3 list of the caller's
    own drafts, on a route whose published list may be cached)."""
    seconds = SHARED_CACHE_SECONDS.get(route)
    headers = dict(response.get("headers") or {})
    if headers.get("Cache-Control") == "no-store":
        return {**response, "headers": headers}
    if seconds and response.get("statusCode") == 200:
        headers["Cache-Control"] = f"public, max-age=0, s-maxage={seconds}"
    else:
        headers["Cache-Control"] = "no-store"
    return {**response, "headers": headers}


# A warm ping may ask the copy that answers it to stay busy for holdMs (at most
# a second): the keep-warm schedule pings this Lambda twice at once, and while
# one copy is held the other ping starts a second copy, so two stay started
# and a page that asks for several things at once does not wait for one to
# start (infra/terraform/keep_warm.tf).
MAX_WARM_HOLD_MS = 1000


def warm_reply(event):
    hold = event.get("holdMs")
    if isinstance(hold, int) and not isinstance(hold, bool) and hold > 0:
        time.sleep(min(hold, MAX_WARM_HOLD_MS) / 1000)
    return {"warm": True}


def is_warm_ping(event):
    """The keep-warm schedule's event (infra/terraform/keep_warm.tf)."""
    return isinstance(event, dict) and event.get("warm") is True and "routeKey" not in event


# --- hosted pictures for emails and browser pages ----------------------------
#
#   POST /media/images/upload {fileName, contentType}
#     -> {url, uploadUrl, fields, maxBytes}
# A picture put in an email or a browser page has to be reachable by the
# recipient's mail app and browser, so it is not kept inside the HTML (a data:
# image breaks the 400 KB row limit and Gmail does not show it). The browser
# POSTs the file straight to S3 under public-media/<32 hex>/<name> with the
# presigned form (`fields`), which allows only that key, that type and at most
# MEDIA_IMAGE_MAX_BYTES; CloudFront then serves it for good at `url`
# (MEDIA_BASE_URL/<32 hex>/<name>). The bucket stays private: only CloudFront
# reads public-media/, and the 32-hex folder cannot be guessed.
MEDIA_IMAGE_ROUTES = frozenset({"POST /media/images/upload"})
MEDIA_IMAGE_PREFIX = "public-media/"
MEDIA_IMAGE_MAX_BYTES = 2 * 1024 * 1024
# No SVG: it can carry script.
MEDIA_IMAGE_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
}
MEDIA_BASE_URL = os.environ.get("MEDIA_BASE_URL", "").rstrip("/")

# --- the ready-made cover catalogue (docs/database.md 1.27) ----------------
#
# 55 stock covers plus index.json under cover-catalogue/, curated and uploaded
# by a maintainer (backend/seed-data/seed_cover_catalogue.py), never by the
# app. CloudFront serves the images at /covers/<CoverImageID>.png
# (infra/terraform/scorm_cdn.tf), so the picker loads them straight from the
# edge with no presigning and no expiry.
#
# index.json is read HERE rather than by the browser: it keeps the catalogue's
# shape under this API's envelope, and spares the picker a cross-origin fetch
# to the distribution.
COVER_PREFIX = "cover-catalogue/"
COVER_INDEX_KEY = COVER_PREFIX + "index.json"
COVER_BASE_URL = os.environ.get("COVER_BASE_URL", "").rstrip("/")
COVER_ID_RE = re.compile(r"CovImg-[0-9]{3}")

# The catalogue changes only when a maintainer reseeds it, so a warm copy
# keeps it and answers without reading S3 again, for COVER_CATALOGUE_TTL
# seconds: a reseed shows within that, without a redeploy.
COVER_CATALOGUE_TTL = 600
_cover_catalogue = None
_cover_catalogue_at = 0.0


def cover_entry(row):
    """One catalogue entry plus the URL the browser loads it from, or None for
    a row that is not one of ours. The id is checked against the same shape
    CloudFront will serve (/covers/CovImg-NNN.png): anything else could only
    produce a URL that 404s."""
    if not isinstance(row, dict):
        return None
    cover_id = str(row.get("CoverImageID") or "").strip()
    if not COVER_ID_RE.fullmatch(cover_id):
        return None
    return {
        "CoverImageID": cover_id,
        "CoverImageName": str(row.get("CoverImageName") or "").strip() or cover_id,
        "CoverImageTags": str(row.get("CoverImageTags") or "").strip(),
        "url": f"{COVER_BASE_URL}/{cover_id}.png",
    }


def cover_images(context):
    """GET /cover-images: the cover catalogue, each entry carrying its URL."""
    global _cover_catalogue, _cover_catalogue_at
    if not UPLOAD_BUCKET or not COVER_BASE_URL:
        return err(503, "The cover catalogue is not configured yet")

    if _cover_catalogue is None or time.time() - _cover_catalogue_at > COVER_CATALOGUE_TTL:
        try:
            raw = s3_client.get_object(Bucket=UPLOAD_BUCKET, Key=COVER_INDEX_KEY)["Body"].read()
            rows = json.loads(raw)
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "")
            if code in ("NoSuchKey", "404", "NoSuchBucket"):
                log(context, "Cover catalogue not uploaded", key=COVER_INDEX_KEY)
                return err(503, "The cover catalogue has not been uploaded yet")
            log(context, "Cover catalogue unreadable", code=code)
            return err(502, "The cover catalogue could not be read")
        except ValueError:
            log(context, "Cover catalogue is not valid JSON", key=COVER_INDEX_KEY)
            return err(502, "The cover catalogue could not be read")

        rows = rows if isinstance(rows, list) else []
        entries = [e for e in (cover_entry(r) for r in rows) if e]
        log(context, "Cover catalogue loaded", kept=len(entries), rows=len(rows))
        _cover_catalogue, _cover_catalogue_at = entries, time.time()

    return ok(_cover_catalogue, count=len(_cover_catalogue))



def media_image_name(file_name, content_type):
    """A safe file name for the key, ending in the type's own extension."""
    stem = safe_name(re.sub(r"\.[A-Za-z0-9]{1,5}$", "", str(file_name or "").strip()))[:80].strip("._-")
    return (stem or "image") + MEDIA_IMAGE_TYPES[content_type]


def media_images(route, event, context):
    if not UPLOAD_BUCKET or not MEDIA_BASE_URL:
        return err(503, "Picture hosting is not configured yet")
    try:
        body = parse_body(event)
    except ValueError:
        body = None
    body = body if isinstance(body, dict) else {}
    content_type = body.get("contentType")
    if content_type not in MEDIA_IMAGE_TYPES:
        return err(400, "Only PNG, JPEG, GIF or WebP pictures can be uploaded")
    key = f"{MEDIA_IMAGE_PREFIX}{uuid.uuid4().hex}/{media_image_name(body.get('fileName'), content_type)}"
    cache = "public, max-age=31536000, immutable"
    post = s3_client.generate_presigned_post(
        Bucket=UPLOAD_BUCKET,
        Key=key,
        Fields={"Content-Type": content_type, "Cache-Control": cache},
        Conditions=[
            {"Content-Type": content_type},
            {"Cache-Control": cache},
            ["content-length-range", 1, MEDIA_IMAGE_MAX_BYTES],
        ],
        ExpiresIn=900,
    )
    log(context, "Picture upload signed", contentType=content_type)
    return respond(201, {"data": {
        "url": f"{MEDIA_BASE_URL}/{key[len(MEDIA_IMAGE_PREFIX):]}",
        "uploadUrl": post["url"],
        "fields": post["fields"],
        "maxBytes": MEDIA_IMAGE_MAX_BYTES,
    }})


def lambda_handler(event, context):
    if is_warm_ping(event):
        return warm_reply(event)
    return cache_headers(event.get("routeKey", ""), handle(event, context))


# --- V3 scenarios and landing pages (v3_content.py) ---------------------------
#
# With CONTENT_MODEL=v3 the scenario and landing page routes are served from
# the V3 tables through vshield_data, and the separate drafts routes are gone
# (drafts are rows of the record's own table). Without it, nothing changes.

_v3 = None


def v3():
    """v3_content, loaded on first use: from the Lambda zip, or from this
    file's folder when the tests load this module by path."""
    global _v3
    if _v3 is None:
        try:
            import v3_content as module
        except ImportError:
            spec = importlib.util.spec_from_file_location("v3_content", Path(__file__).with_name("v3_content.py"))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        _v3 = module
    return _v3


def v3_enabled():
    return os.environ.get("CONTENT_MODEL", "").strip().lower() == "v3"


def present_v3(row):
    """A V3 row for the response: an uploaded cover as a presigned GET, its
    key alongside (coverImageKey, response only), as sign_cover does today;
    and a landing page's preview picture as a presigned GET (previewImageUrl,
    response only), so a gallery shows the page without its HTML."""
    if not row or not UPLOAD_BUCKET:
        return row
    signed = dict(row)
    key = str(row.get("coverImageId") or "")
    if key.startswith("uploads/"):
        signed["coverImageId"] = s3_client.generate_presigned_url(
            "get_object", Params={"Bucket": UPLOAD_BUCKET, "Key": key}, ExpiresIn=3600)
        signed["coverImageKey"] = key
    preview = str(row.get("previewImageKey") or "")
    if preview.startswith("landing-page-media/"):
        signed["previewImageUrl"] = s3_client.generate_presigned_url(
            "get_object", Params={"Bucket": UPLOAD_BUCKET, "Key": preview}, ExpiresIn=3600)
    return signed


def clean_v3(fields):
    """A V3 save's fields: a presigned cover sent back becomes its key again,
    and response-only fields are never stored."""
    out = {k: v for k, v in fields.items() if k not in ("coverImageKey", "previewImageUrl", "ownership", "isShared")}
    if "coverImageId" in out:
        out["coverImageId"] = cover_key_from_url(out["coverImageId"])
    return out


def v3_content_route(route, event, params, context):
    try:
        body = parse_body(event)
    except ValueError:
        return err(400, "Body must be JSON")
    if not isinstance(body, dict):
        return err(400, "Body must be a JSON object")
    try:
        status, payload = v3().handle(route, event, params, body, present=present_v3, clean=clean_v3)
    except ClientError as e:
        # The row itself is small (its HTML is in S3); only an author's own
        # fields can make it too large for DynamoDB.
        error = e.response.get("Error", {})
        if error.get("Code") == "ValidationException" and "size" in error.get("Message", "").lower():
            return err(413, "This is too large to save; shorten the description or other text fields")
        raise
    log(context, "v3 content", route=route, status=status, id=params.get("id"))
    response = respond(status, payload)
    if route.startswith("GET ") and str((event.get("queryStringParameters") or {}).get("status", "")).upper() == "DRAFT":
        response["headers"]["Cache-Control"] = "no-store"
    return response


def handle(event, context):
    route = event.get("routeKey", "")
    params = event.get("pathParameters") or {}

    try:
        if v3_enabled():
            if route in v3().ROUTES:
                return v3_content_route(route, event, params, context)
            # The editors' autosave (/scenario-drafts, /landing-page-drafts)
            # stays on today's scenario-drafts table in V3 too: it keeps the
            # editor's unfinished form, not a record (decision M23).

        if route in DRAFT_ROUTES:
            return scenario_drafts(route, event, params, context)

        if route in MEDIA_IMAGE_ROUTES:
            return media_images(route, event, context)

        if route == "GET /cover-images":
            return cover_images(context)

        if route in STANDING_ROUTES:
            return standing(route, event, context)

        if route in NOTIFY_ROUTES:
            return notifications(route, event, context)

        if route in TARGET_ROUTES:
            return insights_targets(route, event, context)

        if route in PACKAGE_ROUTES:
            return training_packages(route, event, params, context)

        if route in TRAINING_WRITE_ROUTES:
            return training_content(route, event, params, context)

        if route in MY_TRAINING_ROUTES:
            return my_training(route, event, context)

        if route in ANNOUNCEMENT_ROUTES:
            return announcements(route, event, params, context)

        if route == "GET /scenarios":
            items = scan_all("scenarios")
            # Without a viewer every row comes back as before (older clients),
            # except deleted shared scenarios, which no list shows.
            viewer = parse_identity((event.get("queryStringParameters") or {}).get("viewer"))
            if viewer:
                items = visible_scenarios(items, viewer)
            else:
                items = [i for i in items if not is_deleted(i)]
            items = [sign_cover(i) for i in items]
            return ok(items, count=len(items))

        if route == "GET /landing-pages":
            items = scan_all("landing-pages")
            # The same rules as scenarios: with a viewer, the templates, their
            # own pages (drafts too) and everyone's published pages; without
            # one, every page but deleted ones, as before.
            viewer = parse_identity((event.get("queryStringParameters") or {}).get("viewer"))
            if viewer:
                items = visible_scenarios(items, viewer, LANDING_ENTITY)
            else:
                items = [i for i in items if not is_deleted(i)]
            return ok(items, count=len(items))

        if route == "GET /users":
            qs = event.get("queryStringParameters") or {}
            role = str(qs.get("role") or "").strip()
            if any(k in qs for k in ("limit", "next", "q")):
                try:
                    page = directory_page(qs.get("limit"), qs.get("next"), qs.get("q"), role)
                except ValueError as e:
                    return err(400, str(e))
                return ok(page["items"], count=len(page["items"]), next=page["next"])
            items = users_view(user_rows(), role)
            # the whole directory, as before, but never past Lambda's 6 MB
            # response: the screens read pages (limit=) instead
            return ok(items[:USERS_UNPAGED_MAX], count=min(len(items), USERS_UNPAGED_MAX),
                      truncated=len(items) > USERS_UNPAGED_MAX)

        if route == "POST /users/lookup":
            try:
                found = lookup_people(parse_body(event).get("emails"))
            except ValueError as e:
                return err(400, str(e))
            log(context, "Users looked up", found=len(found))
            return ok(found, count=len(found))

        if route in LIST_ROUTES:
            name = LIST_ROUTES[route]
            if name == "campaigns-catalog" and os.environ.get("LEGACY_TABLES", "").strip().lower() == "off":
                return ok([], count=0)  # dropped in V3 (D6): no table, and no screen reads it
            if name in TRAINING_KEYS:
                items = training_store().all(name)
            elif name in LIST_KEYS:
                items = lists_store().all(name)
            elif name == "gamification-rules":
                items, version = rules_state()
                if version is not None:  # what the Gamification Engine sends back with a change
                    return ok(items, count=len(items), version=version)
            else:
                items = scan_all(name)
            if route in ("GET /training/videos", "GET /training/certificates"):
                items = [sign_media(route.rsplit("/", 1)[1], i) for i in items]
            if route == "GET /training/quizzes":
                role = (event.get("queryStringParameters") or {}).get("role")
                if role not in QUIZ_EDITOR_ROLES:
                    items = [without_answers(i) for i in items]
            return ok(items, count=len(items))

        if route == "GET /users/{id}" and people_v3():
            item = v3_people().by_user_id(params["id"])
            return ok(item) if item else err(404, "Not found")

        if route in GET_BY_ID:
            name, key_attr = GET_BY_ID[route]
            item = lists_store().get(name, params["id"]) if name in LIST_KEYS else get_one(name, {key_attr: params["id"]})
            if not item:
                return err(404, "Not found")
            return ok(sign_cover(item) if name == "scenarios" else item)

        if route == "GET /user-lists/{id}/members":
            query = event.get("queryStringParameters") or {}
            items, after = members_page(params["id"], query.get("size"), query.get("after"), query.get("q"))
            return ok(items, count=len(items), next=after)

        if route in SENDER_ROUTES:
            return sender_identities(route, event, params, context)

        # --- gamification rules (Gamification Engine screen) ---
        if route == "PUT /gamification-rules/{id}":
            body = parse_body(event)
            points, problem = parse_points(body.get("PointsAssigned"))
            if problem:
                return err(400, problem)
            expected = body.get("version")
            if expected is not None:
                if isinstance(expected, bool) or not str(expected).strip().isdigit():
                    return err(400, "version must be a whole number")
                expected = int(str(expected).strip())
            now = datetime.now(UTC)
            try:
                saved = set_rule_points(params["id"], points, str(body.get("ModifiedBy") or "unknown"),
                                        f"{now.day}-{now.strftime('%b-%y')}", expected)
            except RulesChanged:
                # what is there now, so the screen can show it and the editor decide again
                rows, version = rules_state()
                return respond(409, {"error": {"message": "Someone else changed the Gamification Engine's points "
                                               "while you were editing. Here they are now; change them again if you "
                                               "still want to.", "code": "RULES_CHANGED"},
                                     "data": rows, "count": len(rows), "version": version})
            if saved is None:
                return err(404, f"No gamification rule named {params['id']}")
            row, version = saved
            return ok(row, version=version) if version is not None else ok(row)

        # --- landing-pages (catalogue screen): the scenario rules --------
        # A page without createdBy is a template (the seeded catalogue and
        # pages made before ownership): everyone sees it, nobody edits it,
        # Clone makes a copy. A person's own page is private until they
        # publish it; once published it is edited through a revision, and
        # deleting it keeps it (marked) for the scenarios that point at it.
        if route == "POST /landing-pages":
            body = parse_body(event)
            if not body.get("LandingPageName"):
                return err(400, "LandingPageName is required")
            oversize = landing_too_large(body.get("LandingPageContent"))
            if oversize:
                return landing_size_error(oversize)
            item = clean_scenario_input(body, LANDING_ENTITY)
            # only a copy or a revision is checked against the page it names
            rows = scan_all("landing-pages") if item.get("copyOf") or item.get("revisionOf") else []
            refusal = create_refusal(item, rows, set(), LANDING_ENTITY)
            if refusal:
                return refusal
            created = datetime.now(UTC).strftime("%d/%m/%Y %I:%M %p")
            if item.get("copyOf") or item.get("revisionOf"):
                item["CreatedDate"] = created  # never the copied page's date
            item.setdefault("CreatedDate", created)
            item.setdefault("LandingPageDescription", "")
            item.setdefault("LandingPageContent", "")
            chosen_id = bool(item.get("LandingPageID")) and not item.get("revisionOf")
            if item.get("revisionOf"):
                item.pop("LandingPageID", None)
            # Continue the LP-00N sequence the catalogue already uses. The
            # write is conditional so two people creating at once never
            # overwrite each other's page; a lost race takes the next number.
            for _attempt in range(ID_ATTEMPTS):
                if not chosen_id:
                    item["LandingPageID"] = draw_id("LP", lambda: ids_of("landing-pages", "LandingPageID"))
                try:
                    table("landing-pages").put_item(
                        Item=item,
                        ConditionExpression="attribute_not_exists(LandingPageID)",
                    )
                    return respond(201, {"data": item})
                except ClientError as e:
                    if not conditional_failed(e):
                        raise
                    if chosen_id:
                        return err(409, "A landing page with that id already exists")
            return err(409, "Could not assign a landing page id; please try again")

        if route == "PUT /landing-pages/{id}":
            body = parse_body(event)
            existing = get_one("landing-pages", {"LandingPageID": params["id"]})
            if not existing:
                return err(404, "Landing page not found")
            refusal = modify_refusal(existing, body.get("actor"), "edit", LANDING_ENTITY)
            if refusal:
                return refusal
            merged = scenario_update(existing, body)
            oversize = landing_too_large(merged.get("LandingPageContent"))
            if oversize:
                return landing_size_error(oversize)
            try:
                table("landing-pages").put_item(
                    Item=merged,
                    ConditionExpression="attribute_exists(LandingPageID) AND attribute_not_exists(publishedAt)",
                )
            except ClientError as e:
                if conditional_failed(e):
                    return err(409, "Landing page changed while saving. Reload and try again.")
                raise
            return ok(merged)

        if route == "POST /landing-pages/{id}/publish":
            body = parse_body(event)
            rows = scan_all("landing-pages")
            row = next((r for r in rows if str(r.get("LandingPageID")) == params["id"]), None)
            refusal = publish_refusal(row, body.get("actor"), rows, LANDING_ENTITY)
            if refusal:
                return refusal
            return publish_scenario(row, body.get("actor"), rows, context, LANDING_ENTITY)

        if route == "DELETE /landing-pages/{id}":
            existing = get_one("landing-pages", {"LandingPageID": params["id"]})
            if not existing or is_deleted(existing):
                return respond(204, {"data": None})
            actor = (event.get("queryStringParameters") or {}).get("actor")
            refusal = modify_refusal(existing, actor, "delete", LANDING_ENTITY)
            if refusal:
                return refusal
            if is_shared(existing):
                # Scenarios may point at it: marked deleted, not removed, so
                # they still resolve it; its pending revisions go with it.
                marked = deleted_scenario(existing, actor, datetime.now(UTC).isoformat())
                try:
                    table("landing-pages").put_item(
                        Item=marked,
                        ConditionExpression="attribute_exists(LandingPageID) AND attribute_not_exists(deletedAt)",
                    )
                except ClientError as e:
                    if not conditional_failed(e):
                        raise
                    return respond(204, {"data": None})
                for rev in revisions_to_discard(scan_all("landing-pages"), params["id"]):
                    try:
                        table("landing-pages").delete_item(
                            Key={"LandingPageID": rev["LandingPageID"]},
                            ConditionExpression="attribute_not_exists(publishedAt)",
                        )
                    except ClientError as e:
                        if not conditional_failed(e):
                            raise
                log(context, "landing_page.deleted_shared", landingPageId=params["id"])
                return respond(204, {"data": None})
            try:
                table("landing-pages").delete_item(
                    Key={"LandingPageID": params["id"]},
                    ConditionExpression="attribute_not_exists(publishedAt)",
                )
            except ClientError as e:
                if conditional_failed(e):
                    return err(409, "Published revisions are kept for scenario history")
                raise
            return respond(204, {"data": None})

        # --- scenarios CRUD (authoring wizard) ---
        if route == "POST /scenarios":
            body = parse_body(event)
            if not body.get("scenarioName"):
                return err(400, "scenarioName is required")
            item = clean_scenario_input(body)
            now = datetime.now(UTC)
            created_on = f"{now.day}-{now.strftime('%b-%y')}"
            rows = scan_all("scenarios")
            referenced = load_campaign_refs()
            refusal = create_refusal(item, rows, referenced)
            if refusal:
                return refusal
            # ids the API names come from the counter (draw_scenario_id); one
            # the author typed is theirs, and refused below if it is taken
            api_named = bool(item.get("revisionOf")) or not item.get("scenarioId")
            if item.get("revisionOf"):
                # A revision is a new row the API names itself: an id or date
                # carried over from the row it was made from must not stick.
                item["scenarioId"] = draw_scenario_id(rows, referenced)
                item["CreatedOn"] = created_on
            elif item.get("copyOf"):
                # A copy keeps the id its editor showed (checked above, and
                # the write below refuses one that is taken); without one,
                # the API names it. Never the copied row's date.
                if not item.get("scenarioId"):
                    item["scenarioId"] = draw_scenario_id(rows, referenced)
                item["CreatedOn"] = created_on
            elif not item.get("scenarioId"):
                # The wizard's first step asks the author to type an id, so the
                # SC-00N sequence is only a fallback for when one wasn't supplied.
                item["scenarioId"] = draw_scenario_id(rows, referenced)
            item.setdefault("CreatedOn", created_on)
            for field in (
                "description",
                "emailBody",
                "browserPageHtml",
                "CoverImageID",
                "landingPageId",
                "trainingId",
            ):
                item.setdefault(field, "")
            oversize = too_large(item)
            if oversize:
                return size_error(oversize)
            for _attempt in range(ID_ATTEMPTS):
                try:
                    table("scenarios").put_item(
                        Item=item,
                        ConditionExpression="attribute_not_exists(scenarioId)",
                    )
                    return respond(201, {"data": item})
                except ClientError as e:
                    # Caught here on purpose: the outer handler would flatten this
                    # into a generic 500 and the author would never learn the id is
                    # taken. A user-typed id is never overwritten; an id the API
                    # named that turns out taken (typed by hand earlier) is drawn again.
                    if not conditional_failed(e):
                        raise
                    if not api_named:
                        return err(409, f"Scenario {item['scenarioId']} already exists")
                    item["scenarioId"] = draw_scenario_id(rows, referenced)
            return err(409, "Could not assign a scenario id; please try again")

        if route == "PUT /scenarios/{id}":
            body = parse_body(event)
            existing = get_one("scenarios", {"scenarioId": params["id"]})
            if not existing:
                return err(404, "Scenario not found")
            refusal = modify_refusal(existing, body.get("actor"), "edit")
            if refusal:
                return refusal
            merged = scenario_update(existing, body)
            oversize = too_large(merged)
            if oversize:
                return size_error(oversize)
            try:
                # Not onto a row deleted or published since it was read.
                table("scenarios").put_item(
                    Item=merged,
                    ConditionExpression="attribute_exists(scenarioId) AND attribute_not_exists(publishedAt)",
                )
            except ClientError as e:
                if conditional_failed(e):
                    return err(409, "Scenario changed while saving. Reload and try again.")
                raise
            return ok(merged)

        if route == "POST /scenarios/{id}/publish":
            body = parse_body(event)
            rows = scan_all("scenarios")
            row = next((r for r in rows if str(r.get("scenarioId")) == params["id"]), None)
            refusal = publish_refusal(row, body.get("actor"), rows)
            if refusal:
                return refusal
            return publish_scenario(row, body.get("actor"), rows, context)

        if route == "DELETE /scenarios/{id}":
            existing = get_one("scenarios", {"scenarioId": params["id"]})
            if not existing or is_deleted(existing):
                # Already gone. Covers under this id are left alone: they may
                # belong to a scenario still being authored (or, for a deleted
                # shared one, to the campaigns that used it).
                return respond(204, {"data": None})
            actor = (event.get("queryStringParameters") or {}).get("actor")
            refusal = modify_refusal(existing, actor, "delete")
            if refusal:
                return refusal
            if is_shared(existing):
                # Others may have used it: mark it deleted instead of removing
                # it, so campaign references still resolve. Its cover stays for
                # the same reason; its pending revisions go with it.
                marked = deleted_scenario(existing, actor, datetime.now(UTC).isoformat())
                try:
                    table("scenarios").put_item(
                        Item=marked,
                        ConditionExpression="attribute_exists(scenarioId) AND attribute_not_exists(deletedAt)",
                    )
                except ClientError as e:
                    if conditional_failed(e):
                        return respond(204, {"data": None})
                    raise
                for rev in revisions_to_discard(scan_all("scenarios"), params["id"]):
                    try:
                        table("scenarios").delete_item(
                            Key={"scenarioId": rev["scenarioId"]},
                            ConditionExpression="attribute_not_exists(publishedAt)",
                        )
                    except ClientError as e:
                        if not conditional_failed(e):
                            raise
                log(context, "scenario.deleted_shared", scenarioId=params["id"])
                return respond(204, {"data": None})
            try:
                table("scenarios").delete_item(
                    Key={"scenarioId": params["id"]},
                    ConditionExpression="attribute_not_exists(publishedAt)",
                )
            except ClientError as e:
                if conditional_failed(e):
                    return err(409, "Published revisions are kept for campaign history")
                raise
            covers = f"uploads/scenario-covers/{safe_name(params['id'])}/"
            if UPLOAD_BUCKET and not cover_in_use(scan_all("scenarios"), covers):
                delete_s3_prefix(UPLOAD_BUCKET, covers)
            return respond(204, {"data": None})

        # Presign a cover upload. No DynamoDB row is written here -- the POST or
        # PUT that follows persists the returned key on the scenario itself.
        if route == "POST /scenarios/cover-upload":
            if not UPLOAD_BUCKET:
                return err(500, "Upload bucket is not configured")
            body = parse_body(event)
            if not body.get("scenarioId"):
                return err(400, "scenarioId is required")
            if not body.get("fileName"):
                return err(400, "fileName is required")
            content_type = body.get("contentType") or "image/png"
            if content_type not in COVER_CONTENT_TYPES:
                return err(400, f"Unsupported cover image type: {content_type}")
            key = cover_image_key(body["scenarioId"], body["fileName"])
            upload_url = s3_client.generate_presigned_url(
                "put_object",
                Params={
                    "Bucket": UPLOAD_BUCKET,
                    "Key": key,
                    "ContentType": content_type,
                },
                ExpiresIn=900,
            )
            return respond(
                201, {"data": {"coverImageKey": key, "uploadUrl": upload_url}}
            )

        # --- recipient list bulk upload: create pending list + presigned S3 PUT ---
        if route == "POST /user-lists/bulk-upload":
            if not UPLOAD_BUCKET:
                return err(500, "Upload bucket is not configured")
            body = parse_body(event)
            if not body.get("name"):
                return err(400, "name is required")
            # Reusing an existing listId lets "edit + re-upload" replace a list
            # in place instead of creating a duplicate.
            list_id = body.get("listId") or f"ul-{uuid.uuid4().hex[:8]}"
            raw_name = body.get("fileName") or "recipients.csv"
            s3_key = f"uploads/recipients/{list_id}/{safe_name(raw_name)}"
            now = datetime.now(UTC).isoformat()

            lists_store().put(
                "user-lists",
                {
                    "userListId": list_id,
                    "id": list_id,
                    "name": body["name"],
                    "description": body.get("description", ""),
                    "type": "Bulk Upload",
                    "listType": "SAVED",
                    "status": "UPLOADING",
                    "s3Key": s3_key,
                    "s3Bucket": UPLOAD_BUCKET,
                    "totalUsers": 0,
                    "createdDate": now,
                },
            )
            upload_url = s3_client.generate_presigned_url(
                "put_object",
                Params={
                    "Bucket": UPLOAD_BUCKET,
                    "Key": s3_key,
                    "ContentType": "text/csv",
                },
                ExpiresIn=900,
            )
            return respond(
                201,
                {"data": {"listId": list_id, "s3Key": s3_key, "uploadUrl": upload_url}},
            )

        # --- start the ingest once the browser has PUT the file to S3 ---
        # recipient-ingest takes the list in pieces, without this request
        # waiting (a large list takes minutes); the screen reads
        # GET /user-lists/{id} until its status is READY or FAILED.
        if route == "POST /user-lists/{id}/ingest":
            if not INGEST_FUNCTION:
                return err(500, "Ingest function is not configured")
            lst = lists_store().get("user-lists", params["id"])
            if not lst:
                return err(404, "List not found")
            key, bucket = lst.get("s3Key"), lst.get("s3Bucket")
            if not key or not bucket:
                return err(400, "List has no uploaded file yet")
            run = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
            updated = lists_store().update_list(
                params["id"], {"status": "PROCESSING", "ingestRun": run, "processedRows": 0}, removes=("error",),
                return_new=True,
            )
            job = {"listId": params["id"], "bucket": bucket, "key": key, "run": run, "phase": "write", "start": 0}
            lambda_client.invoke(
                FunctionName=INGEST_FUNCTION,
                InvocationType="Event",
                Payload=json.dumps({"ingest": job}).encode("utf-8"),
            )
            log(context, "ingest started", listId=params["id"])
            return respond(202, {"data": updated})

        if route == "PUT /user-lists/{id}":
            body = parse_body(event)
            existing = lists_store().get("user-lists", params["id"])
            if not existing:
                return err(404, "List not found")
            merged = {**existing, **body, "userListId": params["id"]}
            lists_store().put("user-lists", merged)
            return ok(merged)

        if route == "DELETE /user-lists/{id}":
            list_id = params["id"]
            store = lists_store()
            existing = store.get("user-lists", list_id)
            # Remove the cached member rows: every page of them (a large list
            # has more than one query page).
            members_tbl = store.table("user-list-members")
            kwargs = {"KeyConditionExpression": Key("userListId").eq(list_id), "ProjectionExpression": "email"}
            with members_tbl.batch_writer() as batch:
                while True:
                    resp = members_tbl.query(**kwargs)
                    for m in resp.get("Items", []):
                        batch.delete_item(Key={"userListId": list_id, "email": m["email"]})
                    if not resp.get("LastEvaluatedKey"):
                        break
                    kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
            # Remove EVERY uploaded file for this list (re-uploads leave earlier
            # versions behind), so no recipient PII is orphaned in S3.
            bucket = (existing or {}).get("s3Bucket") or UPLOAD_BUCKET
            if bucket:
                delete_s3_prefix(bucket, f"uploads/recipients/{list_id}/")
            store.delete("user-lists", list_id)
            return respond(204, {"data": None})

        return err(404, f"No handler for route: {route}")

    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "AWSClientError")
        print(
            json.dumps(
                {
                    "message": "AWS error",
                    "code": code,
                    "route": route,
                    "operation": e.operation_name,
                    "detail": e.response.get("Error", {}).get("Message", "")[:400],
                }
            )
        )
        return err(500, "A backend error occurred")
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"message": "Unhandled error", "type": type(e).__name__, "route": route}))
        return err(500, "An unexpected error occurred")
