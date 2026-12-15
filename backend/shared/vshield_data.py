"""vshield_data: the one way the V3 Lambdas read and write their tables.

docs/database-v3.md describes the model and docs/database-v3-migration.md
(G3) why every access goes through one module: the rules below are applied in
one place, so a handler cannot forget one and, for example, list someone's
draft in a gallery.

The rules:

- One row per record, with a `status` column. Content records go DRAFT ->
  PUBLISHED -> DELETED; a draft carries `draftOwner` and only its owner can
  read or change it. Publishing is one conditional update, never a copy.
- IDs are readable and at least five digits (SC-00042, then SC-100000),
  drawn from the atomic counter in `settings` (row "counter#<prefix>",
  attribute n, as reference-api already uses) on a record's first save.
  Existing shorter IDs (SC-045) are kept as they are.
- Every write is conditional. A create can never overwrite a row; an update
  must match the `version` the caller read (optimistic locking) and the
  status it expects. A failed condition is a Conflict carrying the current
  row, which the API returns as 409, never a 500.
- Lists are always a Query on an index (status-modifiedAt-index for a
  gallery, draftOwner-modifiedAt-index for "my drafts"). This module has no
  scan.
- Every row carries who and when: createdAt/By, modifiedAt/By, version.

- All HTML lives in S3 (decision D1), never in a row. Every save writes each
  HTML field to a new object, <media folder>/<id>/<field>-v<version>-<random>
  .html, and the row keeps only its key (emailBodyHtml -> emailBodyKey). An
  object is never overwritten, so a row can never point at a half-written
  file, and two saves at once can't overwrite each other's. A failed save
  removes what it wrote. get(..., with_html=True) reads the HTML back; lists
  never do. Clones and revisions copy the objects into the new record's own
  folder, so the weekly sweep (which removes folders of records that no
  longer exist) never removes a file another record still uses.

- Who is calling comes from the sign-in token, never from the request
  (caller(event)). Today's request-sent identity (actor/viewer/role) is
  accepted only where ALLOW_REQUEST_IDENTITY=true, the sandbox; it is off in
  production (docs/database-v3-migration.md §11.7, D9).
- Every action is checked against one permission table (PERMISSIONS), by
  role, and then against the record (a draft is its owner's; only the
  author, or an Admin, deletes a published record).
- Publishing and deleting a published record write an audit row in the same
  transaction as the change: one never happens without the other. Audit
  rows hold who, what, when and IDs, never content.

Methods take either a Caller (a person, through a Lambda: their role is
checked) or a plain email (a trusted internal job such as the copy script:
no role check, audited as such).

Nothing here touches AWS at import time; the DynamoDB resource is made on
first use, or handed in (tests use moto).
"""

import json
import logging
import os
import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

log = logging.getLogger("vshield_data")

DRAFT = "DRAFT"
PUBLISHED = "PUBLISHED"
DELETED = "DELETED"

STATUS_INDEX = "status-modifiedAt-index"
DRAFTS_INDEX = "draftOwner-modifiedAt-index"

ID_DIGITS = 5

# Files the browser may upload into a record's folder (file_upload).
FILE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
FILE_MAX_BYTES = 512 * 1024
COUNTER_PREFIX = "counter#"
ID_ATTEMPTS = 5

# Columns the module owns. A caller's fields can never set them directly.
SYSTEM_FIELDS = frozenset({
    "status", "draftOwner", "version", "createdAt", "createdBy", "modifiedAt",
    "modifiedBy", "deletedAt", "deletedBy", "copyOf", "revisionOf", "revisionOfVersion", "activeStep",
})


# --- errors: each maps to one HTTP status in the API --------------------------

class DataError(Exception):
    status = 500


class Unauthenticated(DataError):
    status = 401


class NotFound(DataError):
    status = 404


class Forbidden(DataError):
    status = 403


class Invalid(DataError):
    status = 400


class Conflict(DataError):
    """The row changed since the caller read it, or is not in the state the
    write expects. `current` is the row as it is now (None if it is gone), so
    the API can return it with the 409."""

    status = 409

    def __init__(self, message, current=None):
        super().__init__(message)
        self.current = current


# --- what a table holds -------------------------------------------------------

@dataclass(frozen=True)
class Entity:
    """One kind of record: its table, key, ID prefix and what publishing needs.

    `table` is the short name ("scenarios"); the real name comes from
    <TABLE>_TABLE, else <TABLE_PREFIX>-<table> (table_name below).
    `required` are the fields that must hold a value before it can publish.
    """

    table: str
    key: str
    id_prefix: str
    required: tuple = ()
    noun: str = "record"
    content_fields: tuple = field(default=())  # copied by clone/revision; () = every non-system field
    media_folder: str = ""  # S3 folder for this record's files (docs/database-v2.md, S3 folders)
    html_fields: tuple = ()  # (field, key attribute) pairs kept in S3, e.g. ("emailBodyHtml", "emailBodyKey")
    # Attributes holding the key of a file the browser uploaded into the
    # record's own folder (file_upload), e.g. a landing page's preview image.
    file_fields: tuple = ()

    @property
    def html_keys(self):
        return tuple(k for _, k in self.html_fields)


SCENARIOS = Entity(
    "scenarios", "scenarioId", "SC", ("scenarioName",), "scenario",
    media_folder="scenario-media",
    html_fields=(("emailBodyHtml", "emailBodyKey"), ("browserPageHtml", "browserPageKey")),
)
LANDING_PAGES = Entity(
    "landing-page-catalogue", "landingPageId", "LP", ("landingPageName",), "landing page",
    media_folder="landing-page-media", html_fields=(("landingPageHtml", "landingPageKey"),),
    # The gallery's picture of the page, drawn by the browser when it saves
    # (so a list never needs the HTML).
    file_fields=("previewImageKey",),
)
ANNOUNCEMENT_TEMPLATES = Entity(
    "announcement-templates", "templateId", "ANC", ("templateName",), "template",
    media_folder="announcement-template-media", html_fields=(("emailBodyHtml", "emailBodyKey"),),
)


def table_name(name):
    """The table called `name`. In order:

    1. V3_<NAME>_TABLE (V3_LANDING_PAGE_CATALOGUE_TABLE), the one table;
    2. <name> itself, when V3_TABLE_NAMES=bare: an account that holds only
       this platform names its tables plainly, "scenarios", with no prefix
       (infra/cloudformation);
    3. <V3_TABLE_PREFIX>-<name>, when V3_TABLE_PREFIX is set: the V3 tables as
       a set. A Lambda that still serves other routes from today's tables
       (reference-api, whose SETTINGS_TABLE is today's) names the V3 ones this
       way, so the two never meet;
    4. <NAME>_TABLE (LANDING_PAGES_TABLE for "landing-pages");
    5. <TABLE_PREFIX>-<name>. The same rule the Lambdas use (G2).
    """
    suffix = name.upper().replace("-", "_") + "_TABLE"
    own = os.environ.get("V3_" + suffix)
    if own:
        return own
    if os.environ.get("V3_TABLE_NAMES", "").strip().lower() == "bare":
        return name
    v3_prefix = os.environ.get("V3_TABLE_PREFIX", "")
    if v3_prefix:
        return f"{v3_prefix}-{name}"
    own = os.environ.get(suffix)
    if own:
        return own
    prefix = os.environ.get("TABLE_PREFIX", "")
    if not prefix:
        raise KeyError(f"Set {suffix} or TABLE_PREFIX")
    return f"{prefix}-{name}"


def format_id(prefix, number):
    """SC-00042: the counter's number, at least five digits, no ceiling."""
    return f"{prefix}-{int(number):0{ID_DIGITS}d}"


def id_number(value, prefix):
    """The number in an ID of this prefix (SC-045 -> 45, SC-100000 -> 100000),
    or None if it is not one."""
    m = re.fullmatch(rf"{re.escape(prefix)}-(\d+)", str(value or ""))
    return int(m.group(1)) if m else None


def iso_now():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def conditional_failed(error):
    return error.response.get("Error", {}).get("Code") in (
        "ConditionalCheckFailedException", "TransactionCanceledException")


def emit(event, **fields):
    """One structured log line per significant step (AGENTS.md §5). Callers
    pass IDs and emails only, never content."""
    log.info(json.dumps({"event": event, **fields}, default=str, sort_keys=True))


def filled(value):
    if value is None:
        return False
    if isinstance(value, str):
        return value.strip() != ""
    if isinstance(value, list | dict | set | tuple):
        return len(value) > 0
    return True


# --- who is calling, and what they may do -------------------------------------

ADMIN = "Admin"
CAMPAIGN_MANAGER = "Campaign Manager"
CAMPAIGN_CREATOR = "Campaign Creator"
APPROVER = "Approver"
USER = "User"
ROLES = (ADMIN, CAMPAIGN_MANAGER, CAMPAIGN_CREATOR, APPROVER, USER)

# Entra app role values can't contain spaces ("CampaignManager"); the app's
# own names do ("Campaign Manager"). Both, any case, map to the app's.
_ROLE_FORMS = {re.sub(r"[^a-z]", "", r.lower()): r for r in ROLES} | {"employee": USER}

AUTHORS = frozenset({CAMPAIGN_CREATOR, CAMPAIGN_MANAGER, ADMIN})
APPROVERS = frozenset({APPROVER, CAMPAIGN_MANAGER, ADMIN})
EVERYONE = frozenset(ROLES)
ADMINS = frozenset({ADMIN})

# Action -> the roles allowed to do it (docs/database-v3-migration.md §11.8).
# A role check is the first gate; the record's own rules (owner, author) are
# the second, in the Data methods.
PERMISSIONS = {
    "read": EVERYONE,
    "save": AUTHORS,
    "publish": AUTHORS,
    "clone": AUTHORS,
    "revise": AUTHORS,
    "delete": AUTHORS,       # own drafts, own published records
    "delete_any": ADMINS,    # someone else's published record
    "approve": APPROVERS,
    "reject": APPROVERS,
    "manage_users": ADMINS,
    "manage_lists": ADMINS,
    "manage_senders": ADMINS,
    "manage_gamification": ADMINS,
    "read_audit": ADMINS,
}


@dataclass(frozen=True)
class Caller:
    """A signed-in person: lower-cased email, app roles, the API request ID
    (for the audit log), and where the identity came from ("token", or
    "request" in the sandbox only)."""

    email: str
    roles: frozenset = frozenset()
    request_id: str = ""
    source: str = "token"

    def can(self, action):
        return bool(self.roles & PERMISSIONS.get(action, frozenset()))


def parse_roles(value):
    """App roles from a token claim or a request field: a list, a JSON list,
    API Gateway's "[Admin Approver]" form, or "Admin, Approver". Unknown
    roles are dropped. -> frozenset of the app's role names"""
    if value is None:
        return frozenset()
    items = value
    if isinstance(value, str):
        text = value.strip()
        try:
            items = json.loads(text) if text.startswith("[") and '"' in text else None
        except ValueError:
            items = None
        if items is None and text.startswith("["):
            # API Gateway's form for a list claim: "[Admin CampaignManager]"
            items = re.split(r"[\s,]+", text.strip("[]"))
        elif items is None:
            # "Campaign Creator" or "Admin, Approver": a role name can hold a space
            items = [part for part in re.split(r"\s*,\s*", text) if part]
    out = set()
    for item in items if isinstance(items, list | tuple | set) else [items]:
        role = _ROLE_FORMS.get(re.sub(r"[^a-z]", "", str(item).lower()))
        if role:
            out.add(role)
    return frozenset(out)


def _request_fields(event):
    query = event.get("queryStringParameters") or {}
    raw = event.get("body") or ""
    if event.get("isBase64Encoded") and raw:
        import base64
        raw = base64.b64decode(raw).decode("utf-8", "replace")
    try:
        body = json.loads(raw) if raw else {}
    except ValueError:
        body = {}
    return query, body if isinstance(body, dict) else {}


def caller(event, allow_request_identity=None):
    """Who sent this API request.

    In production the JWT authorizer has checked the Entra token and passes
    its claims: the email is the first of email, preferred_username, upn; the
    roles are the `roles` claim. In the sandbox (ALLOW_REQUEST_IDENTITY=true)
    a request without a token may still say who it is, as today
    (actor or viewer, and role). Otherwise it is Unauthenticated (401)."""
    context = event.get("requestContext") or {}
    request_id = str(context.get("requestId") or "")
    claims = ((context.get("authorizer") or {}).get("jwt") or {}).get("claims") or {}
    if claims:
        email = next((str(claims[c]).strip().lower() for c in ("email", "preferred_username", "upn")
                      if str(claims.get(c) or "").strip()), "")
        if not email:
            raise Unauthenticated("The sign-in token has no email")
        return Caller(email, parse_roles(claims.get("roles")), request_id, "token")
    if allow_request_identity is None:
        allow_request_identity = os.environ.get("ALLOW_REQUEST_IDENTITY", "").lower() == "true"
    if not allow_request_identity:
        raise Unauthenticated("Sign in to continue")
    query, body = _request_fields(event)
    email = next((str(v).strip().lower() for v in (query.get("actor"), query.get("viewer"),
                                                    body.get("actor"), body.get("viewer"))
                  if isinstance(v, str) and v.strip()), "")
    if not email:
        raise Unauthenticated("Sign in to continue")
    return Caller(email, parse_roles(query.get("role") or body.get("role")), request_id, "request")


def require(who, action):
    """Forbidden unless `who` may do `action`. A plain email is a trusted
    internal caller and passes."""
    if isinstance(who, Caller) and not who.can(action):
        raise Forbidden(f"Your role can't {action.replace('_', ' ')}")


def who_email(who):
    return who.email if isinstance(who, Caller) else (who or "")


AUDIT_TABLE = "audit-log"


def audit_row(action, who, table, record_id, at, **details):
    """One audit-log row: who did what to which record, and when. Details
    must be IDs or short codes, never content. Key: the day (one partition
    per day for "what happened on ...") and a unique entry ID."""
    for k, v in details.items():
        if not isinstance(v, str | int) or (isinstance(v, str) and len(v) > 200):
            raise ValueError(f"audit detail {k} must be a short ID or code")
    caller_ = who if isinstance(who, Caller) else None
    return {
        "day": at[:10], "entryId": f"{at}#{uuid.uuid4().hex[:12]}", "at": at, "action": action,
        "table": table, "recordId": record_id, "by": who_email(who),
        "roles": sorted(caller_.roles) if caller_ else [], "requestId": caller_.request_id if caller_ else "",
        "source": caller_.source if caller_ else "internal", **details,
    }


class Data:
    """The data-access layer. One per Lambda container is enough.

    `dynamodb` is a boto3 DynamoDB resource and `s3` a boto3 S3 client (each
    made on first use if not given); `bucket` holds the HTML files (default:
    CONTENT_BUCKET, else UPLOAD_BUCKET, the assets bucket); `clock` returns
    the current time as an ISO string (tests fix it).
    """

    def __init__(self, dynamodb=None, clock=iso_now, s3=None, bucket=None, audit=True):
        self._dynamodb = dynamodb
        self.audit_enabled = audit
        self._s3 = s3
        self.bucket = bucket or os.environ.get("CONTENT_BUCKET") or os.environ.get("UPLOAD_BUCKET")
        self.clock = clock

    @property
    def s3(self):
        if self._s3 is None:
            self._s3 = boto3.client("s3")
        return self._s3

    @property
    def dynamodb(self):
        if self._dynamodb is None:
            self._dynamodb = boto3.resource("dynamodb")
        return self._dynamodb

    def table(self, entity_or_name):
        name = entity_or_name.table if isinstance(entity_or_name, Entity) else entity_or_name
        return self.dynamodb.Table(table_name(name))

    # --- IDs --------------------------------------------------------------------

    def next_id(self, prefix):
        """Draw the next number for `prefix` from its counter. A counter that
        does not exist yet starts at 1 (the copy script sets each counter past
        the highest ID it copies, so this only happens for a new prefix)."""
        got = self.table("settings").update_item(
            Key={"settingId": f"{COUNTER_PREFIX}{prefix}"},
            UpdateExpression="ADD #n :one SET modifiedAt = :now",
            ExpressionAttributeNames={"#n": "n"},
            ExpressionAttributeValues={":one": 1, ":now": self.clock()},
            ReturnValues="UPDATED_NEW",
        )
        return format_id(prefix, got["Attributes"]["n"])

    # --- reads ------------------------------------------------------------------

    def _get(self, entity, record_id, consistent=True):
        return self.table(entity).get_item(
            Key={entity.key: record_id}, ConsistentRead=consistent).get("Item")

    def get(self, entity, record_id, who, with_html=False):
        """A record the viewer may see: published ones, and their own drafts.
        Someone else's draft reads as not found, so its existence isn't
        revealed. A deleted record is not found either. with_html reads the
        HTML fields back from S3 (an editor opening the record needs them; a
        list never does)."""
        require(who, "read")
        viewer = who_email(who)
        row = self._get(entity, record_id)
        if not row or row.get("status") == DELETED:
            raise NotFound(f"No {entity.noun} {record_id}")
        if row.get("status") == DRAFT and row.get("draftOwner") != viewer:
            raise NotFound(f"No {entity.noun} {record_id}")
        return self._with_html(entity, row) if with_html else row

    def list_published(self, entity, limit=50, start=None, who=None):
        """Published records, newest change first, one page at a time.
        -> (rows, next_start or None)"""
        require(who, "read")
        return self._page(entity, STATUS_INDEX, Key("status").eq(PUBLISHED), limit, start)

    def list_my_drafts(self, entity, who, limit=50, start=None):
        """The viewer's own drafts, newest change first. The index is sparse:
        only rows with draftOwner are in it, so it holds drafts and nothing
        else."""
        require(who, "read")
        viewer = who_email(who)
        if not viewer:
            raise Forbidden("Sign in to see your drafts")
        return self._page(entity, DRAFTS_INDEX, Key("draftOwner").eq(viewer), limit, start)

    def _page(self, entity, index, condition, limit, start):
        kwargs = {"IndexName": index, "KeyConditionExpression": condition,
                  "ScanIndexForward": False, "Limit": max(1, min(int(limit), 200))}
        if start:
            kwargs["ExclusiveStartKey"] = start
        resp = self.table(entity).query(**kwargs)
        return resp.get("Items", []), resp.get("LastEvaluatedKey")

    # --- writes -----------------------------------------------------------------

    def save_draft(self, entity, fields, who, record_id=None, version=None, active_step=None):
        """Create a draft (no record_id: the ID is drawn now, on the first
        save) or change one (record_id and the version the caller read).
        -> the row as saved."""
        require(who, "save")
        viewer = who_email(who)
        if not viewer:
            raise Forbidden("Sign in to save a draft")
        content = self._author_fields(entity, fields)
        now = self.clock()
        if record_id is None:
            # a file needs the record's folder, so it comes after the first save
            content = {k: v for k, v in content.items() if k not in entity.file_fields}
            return self._create(entity, content, viewer, now, active_step=active_step)
        self._check_files(entity, record_id, content)
        if version is None:
            raise Invalid("version is required to save changes")
        content, written = self._store_html(entity, record_id, int(version) + 1, content)
        names, values, sets = {}, {}, []
        for i, (k, v) in enumerate(sorted(content.items())):
            names[f"#f{i}"] = k
            values[f":f{i}"] = v
            sets.append(f"#f{i} = :f{i}")
        sets += ["modifiedAt = :now", "modifiedBy = :me", "version = version + :one"]
        values.update({":now": now, ":me": viewer, ":one": 1, ":v": int(version), ":draft": DRAFT})
        if active_step is not None:
            sets.append("activeStep = :step")
            values[":step"] = int(active_step)
        kwargs = {
            "Key": {entity.key: record_id},
            "UpdateExpression": "SET " + ", ".join(sets),
            "ConditionExpression": "#status = :draft AND draftOwner = :me AND version = :v",
            "ExpressionAttributeNames": {**names, "#status": "status"},
            "ExpressionAttributeValues": values,
            "ReturnValues": "ALL_NEW",
        }
        try:
            row = self.table(entity).update_item(**kwargs)["Attributes"]
        except ClientError as e:
            self._remove_objects(written)
            if not conditional_failed(e):
                raise
            raise self._why_not(entity, record_id, viewer, "save") from None
        emit("draft_saved", table=entity.table, id=record_id, by=viewer, version=row["version"])
        return row

    def _create(self, entity, content, viewer, now, **extra):
        """A new DRAFT row with a new ID. The put is conditional, so it can
        never overwrite a row; if the drawn ID is somehow taken (a row typed
        by hand), the next one is drawn."""
        row = None
        files_from = extra.pop("files_from", None)
        content = {k: v for k, v in content.items() if k not in entity.file_fields}
        for _ in range(ID_ATTEMPTS):
            record_id = self.next_id(entity.id_prefix)
            stored, written = self._store_html(entity, record_id, 1, content)
            files, copied = self._copy_files(entity, files_from, record_id)
            written += copied
            row = {
                **stored, **files, entity.key: record_id, "status": DRAFT, "draftOwner": viewer, "version": 1,
                "createdAt": now, "createdBy": viewer, "modifiedAt": now, "modifiedBy": viewer,
                **{k: v for k, v in extra.items() if k != "active_step" and v is not None},
            }
            if extra.get("active_step") is not None:
                row["activeStep"] = int(extra["active_step"])
            try:
                self.table(entity).put_item(Item=row, ConditionExpression=f"attribute_not_exists({entity.key})")
            except ClientError as e:
                self._remove_objects(written)
                if not conditional_failed(e):
                    raise
                continue
            emit("draft_created", table=entity.table, id=record_id, by=viewer)
            return row
        raise Conflict(f"Could not find a free {entity.noun} ID; try again")

    def publish(self, entity, record_id, who, version):
        """DRAFT -> PUBLISHED in one conditional update: the draft must be the
        viewer's, unchanged since they read it, and complete. A second click
        finds it already published and gets the published row back. The
        audit row is written in the same transaction."""
        require(who, "publish")
        viewer = who_email(who)
        row = self._get(entity, record_id)
        if not row or row.get("status") == DELETED:
            raise NotFound(f"No {entity.noun} {record_id}")
        if row.get("status") == PUBLISHED and row.get("createdBy") == viewer:
            return row  # repeated click
        if row.get("status") != DRAFT or row.get("draftOwner") != viewer:
            raise NotFound(f"No {entity.noun} {record_id}")
        if row.get("revisionOf"):
            return self._publish_revision(entity, row, who, version)
        missing = [f for f in entity.required if not filled(row.get(self._stored_as(entity, f)))]
        if missing:
            raise Invalid(f"Fill in {', '.join(missing)} before publishing")
        names = {"#status": "status"}
        values = {":pub": PUBLISHED, ":draft": DRAFT, ":me": viewer, ":v": int(version),
                  ":now": self.clock(), ":one": 1}
        required = []
        for i, f in enumerate(entity.required):
            names[f"#r{i}"] = self._stored_as(entity, f)
            required.append(f"attribute_exists(#r{i})")
        try:
            self._write([
                {"Update": {
                    "TableName": table_name(entity.table), "Key": {entity.key: record_id},
                    "UpdateExpression": ("SET #status = :pub, modifiedAt = :now, modifiedBy = :me, "
                                         "version = version + :one REMOVE draftOwner, activeStep"),
                    "ConditionExpression": " AND ".join(
                        ["#status = :draft", "draftOwner = :me", "version = :v", *required]),
                    "ExpressionAttributeNames": names, "ExpressionAttributeValues": values,
                }},
            ], self._audit("publish", who, entity, record_id, values[":now"]))
            out = self._get(entity, record_id)
        except ClientError as e:
            if not conditional_failed(e):
                raise
            current = self._get(entity, record_id)
            if current and current.get("status") == PUBLISHED and current.get("createdBy") == viewer:
                return current  # published by a click a moment ago
            raise Conflict(f"This {entity.noun} changed since you opened it", current) from None
        emit("published", table=entity.table, id=record_id, by=viewer)
        return out

    def clone(self, entity, record_id, who):
        """A new draft from a record the viewer can see. The original is never
        changed. -> the new row."""
        require(who, "clone")
        viewer = who_email(who)
        if not viewer:
            raise Forbidden("Sign in to clone")
        source = self.get(entity, record_id, who, with_html=True)
        return self._create(entity, self._author_fields(entity, source), viewer, self.clock(), copyOf=record_id,
                            files_from=source)

    def file_upload(self, entity, record_id, who, field, content_type, expires=900):
        """A presigned POST for one file of the viewer's own draft, into the
        record's folder, under a key nobody else chooses. The browser posts
        the file, then saves the draft with the key in `field`.
        -> {"key", "url", "fields", "maxBytes"}"""
        require(who, "save")
        if field not in entity.file_fields:
            raise Invalid(f"A {entity.noun} has no file {field}")
        if content_type not in FILE_TYPES:
            raise Invalid("Only JPEG, PNG or WebP pictures can be uploaded")
        row = self.get(entity, record_id, who)
        if row.get("status") != DRAFT:
            raise Conflict(f"Only a draft {entity.noun} can take a new file", row)
        if not self.bucket:
            raise RuntimeError("Set CONTENT_BUCKET (or UPLOAD_BUCKET) to upload files")
        slug = re.sub(r"(?<!^)(?=[A-Z])", "-", field.removesuffix("Key")).lower()
        key = f"{entity.media_folder}/{record_id}/{slug}-{uuid.uuid4().hex[:12]}{FILE_TYPES[content_type]}"
        post = self.s3.generate_presigned_post(
            Bucket=self.bucket, Key=key, Fields={"Content-Type": content_type},
            Conditions=[{"Content-Type": content_type}, ["content-length-range", 1, FILE_MAX_BYTES]],
            ExpiresIn=expires,
        )
        return {"key": key, "url": post["url"], "fields": post["fields"], "maxBytes": FILE_MAX_BYTES}

    def start_revision(self, entity, record_id, who):
        """A draft that will replace the viewer's own published record when it
        is published. -> the revision row (it has its own ID)."""
        require(who, "revise")
        viewer = who_email(who)
        source = self.get(entity, record_id, who, with_html=True)
        if source.get("status") != PUBLISHED:
            raise Invalid(f"Only a published {entity.noun} can be revised")
        if source.get("createdBy") != viewer:
            raise Forbidden(f"Only the author can revise this {entity.noun}; clone it instead")
        return self._create(entity, self._author_fields(entity, source), viewer, self.clock(),
                            revisionOf=record_id, revisionOfVersion=source["version"], files_from=source)

    def _publish_revision(self, entity, revision, who, version):
        """The revision's content onto the original, and the revision removed,
        in one transaction: both happen or neither does. The original must
        still be at the version the revision started from, so a change made
        to it meanwhile is never overwritten unseen."""
        viewer = who_email(who)
        original_id = revision["revisionOf"]
        original = self._get(entity, original_id)
        if not original or original.get("status") != PUBLISHED:
            raise Conflict(f"The {entity.noun} this revises is no longer published", original)
        missing = [f for f in entity.required if not filled(revision.get(self._stored_as(entity, f)))]
        if missing:
            raise Invalid(f"Fill in {', '.join(missing)} before publishing")
        # The revision's HTML is copied into the original's own folder, so the
        # original never points at files under the revision's ID.
        authored = {k: v for k, v in self._author_fields(entity, self._with_html(entity, revision)).items()
                    if k not in entity.file_fields}
        content, written = self._store_html(entity, original_id, int(revision["revisionOfVersion"]) + 1, authored)
        files, copied = self._copy_files(entity, revision, original_id)
        content.update(files)
        written += copied
        removed = [k for k in self._content(entity, original) if k not in content]
        names, values, sets = {"#status": "status"}, {}, []
        for i, (k, v) in enumerate(sorted(content.items())):
            names[f"#f{i}"] = k
            values[f":f{i}"] = v
            sets.append(f"#f{i} = :f{i}")
        for i, k in enumerate(removed):
            names[f"#x{i}"] = k
        now = self.clock()
        sets += ["modifiedAt = :now", "modifiedBy = :me", "version = version + :one"]
        values.update({":now": now, ":me": viewer, ":one": 1, ":ov": revision["revisionOfVersion"], ":pub": PUBLISHED})
        update = "SET " + ", ".join(sets)
        if removed:
            update += " REMOVE " + ", ".join(f"#x{i}" for i in range(len(removed)))
        try:
            self._write([
                {"Update": {
                    "TableName": table_name(entity.table), "Key": {entity.key: original_id},
                    "UpdateExpression": update,
                    "ConditionExpression": "#status = :pub AND version = :ov AND createdBy = :me",
                    "ExpressionAttributeNames": names, "ExpressionAttributeValues": values,
                }},
                {"Delete": {
                    "TableName": table_name(entity.table), "Key": {entity.key: revision[entity.key]},
                    "ConditionExpression": "#status = :draft AND draftOwner = :me AND version = :v",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": {":draft": DRAFT, ":me": viewer, ":v": int(version)},
                }},
            ], self._audit("publish_revision", who, entity, original_id, now, revisionId=revision[entity.key]))
        except ClientError as e:
            self._remove_objects(written)
            if not conditional_failed(e):
                raise
            raise Conflict(f"This {entity.noun} changed since you opened it", self._get(entity, original_id)) from None
        self._remove_folder(entity, revision[entity.key])
        emit("revision_published", table=entity.table, id=original_id, revision=revision[entity.key], by=viewer)
        return self._get(entity, original_id)

    def delete(self, entity, record_id, who, version):
        """A draft is removed outright (only by its owner). A published record
        is marked DELETED, keeping deletedAt and deletedBy, so campaigns that
        used it can still resolve it; its author can, and an Admin can delete
        anyone's. That is audited in the same transaction."""
        require(who, "delete")
        viewer = who_email(who)
        row = self._get(entity, record_id)
        if not row or row.get("status") == DELETED:
            raise NotFound(f"No {entity.noun} {record_id}")
        tbl = self.table(entity)
        try:
            if row.get("status") == DRAFT:
                if row.get("draftOwner") != viewer:
                    raise NotFound(f"No {entity.noun} {record_id}")
                tbl.delete_item(
                    Key={entity.key: record_id},
                    ConditionExpression="#status = :draft AND draftOwner = :me AND version = :v",
                    ExpressionAttributeNames={"#status": "status"},
                    ExpressionAttributeValues={":draft": DRAFT, ":me": viewer, ":v": int(version)},
                )
                self._remove_folder(entity, record_id)
                emit("draft_deleted", table=entity.table, id=record_id, by=viewer)
                return None
            if row.get("createdBy") != viewer:
                if not isinstance(who, Caller):
                    raise Forbidden(f"Only the author can delete this {entity.noun}")
                require(who, "delete_any")
            now = self.clock()
            self._write([
                {"Update": {
                    "TableName": table_name(entity.table), "Key": {entity.key: record_id},
                    "UpdateExpression": ("SET #status = :del, deletedAt = :now, deletedBy = :me, "
                                         "modifiedAt = :now, modifiedBy = :me, version = version + :one"),
                    "ConditionExpression": "#status = :pub AND version = :v",
                    "ExpressionAttributeNames": {"#status": "status"},
                    "ExpressionAttributeValues": {":del": DELETED, ":pub": PUBLISHED, ":now": now,
                                                  ":me": viewer, ":one": 1, ":v": int(version)},
                }},
            ], self._audit("delete", who, entity, record_id, now))
            out = self._get(entity, record_id)
        except ClientError as e:
            if not conditional_failed(e):
                raise
            raise Conflict(f"This {entity.noun} changed since you opened it", self._get(entity, record_id)) from None
        emit("deleted", table=entity.table, id=record_id, by=viewer)
        return out

    # --- audit ------------------------------------------------------------------

    def _audit(self, action, who, entity, record_id, at, **details):
        """The audit row's Put, to go in the same transaction as the change
        (None when auditing is off)."""
        if not self.audit_enabled:
            return None
        return {"Put": {"TableName": table_name(AUDIT_TABLE),
                        "Item": audit_row(action, who, entity.table, record_id, at, **details),
                        "ConditionExpression": "attribute_not_exists(entryId)"}}

    def _write(self, items, audit=None):
        """The change and its audit row together, or neither."""
        self.dynamodb.meta.client.transact_write_items(TransactItems=[*items, *([audit] if audit else [])])

    def audit(self, action, who, table, record_id, **details):
        """An audit row for an action outside this module (approve, reject,
        send, cancel, role or sender changes), written once the action has
        happened. Details are IDs or short codes only."""
        item = audit_row(action, who, table, record_id, self.clock(), **details)
        self.table(AUDIT_TABLE).put_item(Item=item, ConditionExpression="attribute_not_exists(entryId)")
        emit("audited", action=action, table=table, id=record_id, by=who_email(who))
        return item

    def list_audit(self, day, who, limit=100, start=None):
        """One day's audit rows, newest first (Admins only)."""
        require(who, "read_audit")
        kwargs = {"KeyConditionExpression": Key("day").eq(day), "ScanIndexForward": False,
                  "Limit": max(1, min(int(limit), 500))}
        if start:
            kwargs["ExclusiveStartKey"] = start
        resp = self.table(AUDIT_TABLE).query(**kwargs)
        return resp.get("Items", []), resp.get("LastEvaluatedKey")

    # --- helpers ------------------------------------------------------------------

    def _content(self, entity, row):
        """The author's fields of a row as stored (HTML as object keys)."""
        keep = entity.content_fields
        return {k: v for k, v in row.items()
                if k != entity.key and k not in SYSTEM_FIELDS and (not keep or k in keep)}

    def _author_fields(self, entity, fields):
        """What an author may write: their own fields, with HTML inline. The
        object keys are the module's, so a caller can never point a record at
        another record's file."""
        keep = entity.content_fields
        return {k: v for k, v in (fields or {}).items()
                if k != entity.key and k not in SYSTEM_FIELDS and k not in entity.html_keys
                and (not keep or k in keep or k in dict(entity.html_fields))}

    @staticmethod
    def _stored_as(entity, name):
        """The attribute a field is kept under in the row (emailBodyHtml ->
        emailBodyKey)."""
        return dict(entity.html_fields).get(name, name)

    # --- HTML in S3 ---------------------------------------------------------------

    def _store_html(self, entity, record_id, version, content):
        """Write each HTML field in `content` to a new object and put its key
        in its place. An empty or missing value clears the key.
        -> (content as it goes in the row, keys written)"""
        out, written = dict(content), []
        for name, key_attr in entity.html_fields:
            if name not in out:
                continue
            html = out.pop(name)
            if html is None or html == "":
                out[key_attr] = None
                continue
            if not self.bucket:
                raise RuntimeError("Set CONTENT_BUCKET (or UPLOAD_BUCKET) to save HTML")
            slug = re.sub(r"(?<!^)(?=[A-Z])", "-", name).lower()
            key = f"{entity.media_folder}/{record_id}/{slug}-v{version}-{uuid.uuid4().hex[:12]}.html"
            self.s3.put_object(Bucket=self.bucket, Key=key, Body=str(html).encode("utf-8"),
                               ContentType="text/html; charset=utf-8")
            written.append(key)
            out[key_attr] = key
        return out, written

    def _check_files(self, entity, record_id, content):
        """A file field may only name an object in the record's own folder, so a
        record can never be pointed at another record's file. Empty clears it."""
        folder = f"{entity.media_folder}/{record_id}/"
        for name in entity.file_fields:
            if name not in content:
                continue
            value = content[name]
            if value in (None, ""):
                content[name] = None
                continue
            if (not isinstance(value, str) or not value.startswith(folder)
                    or not re.fullmatch(r"[A-Za-z0-9._-]+", value[len(folder):])):
                raise Invalid(f"{name} must be a file uploaded for this {entity.noun}")

    def _copy_files(self, entity, row, record_id):
        """Copies of `row`'s files into `record_id`'s folder (a clone, a
        revision, a revision published onto its original), so a record never
        points at a file under another record's ID, which the sweep or a
        deleted draft would remove. -> (fields with the new keys, keys written)"""
        out, written = {}, []
        for name in entity.file_fields:
            key = (row or {}).get(name)
            if not key:
                continue
            ext = os.path.splitext(key)[1]
            slug = re.sub(r"(?<!^)(?=[A-Z])", "-", name.removesuffix("Key")).lower()
            new_key = f"{entity.media_folder}/{record_id}/{slug}-{uuid.uuid4().hex[:12]}{ext}"
            try:
                self.s3.copy_object(Bucket=self.bucket, Key=new_key, CopySource={"Bucket": self.bucket, "Key": key})
            except ClientError:
                emit("file_not_copied", key=key)  # the copy goes without it; the next save adds a new one
                continue
            out[name] = new_key
            written.append(new_key)
        return out, written

    def _with_html(self, entity, row):
        """The row with each HTML field read back from its object."""
        out = dict(row)
        for name, key_attr in entity.html_fields:
            key = out.get(key_attr)
            if key:
                body = self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()
                out[name] = body.decode("utf-8")
        return out

    def _remove_objects(self, keys):
        """Best effort: objects a failed write left behind. Anything missed is
        unreferenced, and the weekly sweep removes it."""
        for key in keys:
            try:
                self.s3.delete_object(Bucket=self.bucket, Key=key)
            except ClientError:
                emit("object_left_for_sweep", key=key)

    def _remove_folder(self, entity, record_id):
        """Best effort: every object under <media folder>/<id>/ (a deleted
        draft, a published revision). Anything missed is left to the sweep."""
        if not entity.media_folder or not self.bucket:
            return
        prefix = f"{entity.media_folder}/{record_id}/"
        try:
            pages = self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=prefix)
            for page in pages:
                keys = [{"Key": o["Key"]} for o in page.get("Contents", [])]
                if keys:
                    self.s3.delete_objects(Bucket=self.bucket, Delete={"Objects": keys, "Quiet": True})
        except ClientError:
            emit("folder_left_for_sweep", prefix=prefix)

    def _why_not(self, entity, record_id, viewer, action):
        """The error for a failed conditional write, from the row as it is now."""
        current = self._get(entity, record_id)
        if not current or current.get("status") == DELETED:
            return NotFound(f"No {entity.noun} {record_id}")
        if current.get("status") == DRAFT and current.get("draftOwner") != viewer:
            return NotFound(f"No {entity.noun} {record_id}")
        if current.get("status") != DRAFT:
            return Conflict(f"This {entity.noun} is no longer a draft", current)
        return Conflict(f"This {entity.noun} changed since you opened it", current)
