"""Copy-and-convert: today's tables into the V3 shape (docs/database-v3-migration.md §5).

It reads the source account's tables (read-only there) and writes the V3 shape
into the target account, which may be the same account under another prefix
(a rehearsal) or DynamoDB Local (trying it out).

    python backend/migration/copy_convert.py \\
        --source-prefix security-awareness-poc --target-prefix vshield-dev \\
        --target-bucket vshield-dev-assets \\
        --old-domain d36tp8wb28b0en.cloudfront.net --new-domain dXXXX.cloudfront.net \\
        --out copy-report

What it converts now:

- scenarios -> scenarios, landing-pages -> landing-page-catalogue:
  - status from today's ownership columns:
    - no createdBy (a template) -> PUBLISHED, created by "system:template";
    - deletedAt -> DELETED;
    - sharedAt -> PUBLISHED;
    - otherwise -> DRAFT, owned by its creator;
    - revisionOf -> a DRAFT revision of that record;
  - columns renamed to V2/V3 names (CoverImageID -> coverImageId,
    trainingId -> trainingPathId, LandingPageName -> landingPageName, ...);
  - HTML written to S3 (emailBody -> emailBodyKey, browserPageHtml ->
    browserPageKey, LandingPageContent -> landingPageKey);
  - old CloudFront addresses rewritten to the new domain everywhere;
  - Block A fields (createdAt/By, modifiedAt/By, version, schemaVersion).
- campaigns -> campaigns: today's column names kept (M33), no who-and-when
  block; the frozen email, browser page and landing page HTML to S3
  (campaign-media/), with legacyHtml naming each one's column. The status
  value is kept as it is: the V3 campaign status list is still a product
  decision (docs/database-v3.md §7), so the report counts campaigns per status.
- announcements -> announcement-templates (ANC-, kind TEMPLATE) and
  announcement-rollout (ANR-, kind ROLLOUT), with their V2 names
  (announcementScenarioName -> templateName, announcementCampaignTitle ->
  rolloutTitle, selectedListId -> userListId, ...); the email body to S3.
  Templates are PUBLISHED (DELETED if deleted); a roll-out keeps its status.
- recipients -> campaign-outcome and announcement-outcome (kind
  ANNOUNCEMENT), keyed by campaign or roll-out and the lower-cased email.
  V2's YES/NO columns (successfullySent, opened, clicked, compromised,
  reported) are set from today's timestamps and send status; the old
  recipientId is kept as legacyRecipientId. Two rows for one person in one
  campaign become one: the one that got furthest is kept, the others are
  reported as collisions.
- events -> events: unchanged, with the new domain.
- users -> master-user-database, keyed by the lower-cased email (UserID kept
  as legacyUserId), with V2 names (UserName -> userName, CurrentBadge ->
  currentBadgeId, GamificationPoint -> totalPoints, HookRate% -> hookRate,
  ...), and the directory-index attributes (directory "ALL", nameKey by name
  then email, searchText; M28). Two people with one email become one row (the most recently changed)
  and the others are reported as collisions.
- user-lists -> userlists-data (recordStatus ACTIVE, or DELETED);
  user-list-members -> userlists-recipient-wise with lower-cased emails.
- user-lists and sender-identities rows keep legacyColumns, their columns'
  names today (M29).
- sender-identities: id -> senderIdentityId, the email as typed (M29).
- training-paths, -videos, -quizzes, -certificates, -packages: PascalCase
  keys and columns to camelCase (TrainingPathID -> trainingPathId,
  Thumbnail(CoverImage) -> coverImageId, ...), each row with legacyColumns,
  its columns' names today (M26); a path's status (its approval) kept as
  approvalStatus, and V3's status from it: PENDING_APPROVAL, PUBLISHED,
  REJECTED, or DELETED if deleted (M27); a certificate's HTML to S3
  (certificate-media/).
- training-assignments, points-ledger: owner -> userEmail (lower-cased), an
  assignment's TrainingPathID -> trainingPathId; every other field as today's,
  with version, schemaVersion and migratedAt but no who-and-when block (M31).
  The ledger's TOTAL rows are copied too.
- gamification-rules: today's one row per event (Opened, Clicked, ... with
  PointsAssigned) becomes V2's one DEFAULT row with the events as columns,
  and legacyRules, each event's row without its points (M32).
- settings: the ID counters (SC, LP, ANC, ANR, SP) set at or past the highest ID
  copied, never moved backwards. Every other settings row (the Insights
  targets, report-pull's place) unchanged (M30).
- notification-reads: unchanged, under the lower-cased email (M30).
- Rows copied unchanged carry copiedAt. A re-run writes them again only while
  the target row is still the copy's own: once the app rewrites one in V3,
  the app's row stands (M30).

- scenario-drafts: unchanged, under the lower-cased owner (the editors'
  autosave; it moves as it is, M39). Marked copiedAt, as above.

Left behind on purpose, and listed in the report by ID and reason (decisions
M1-M3 in docs/database-v3-migration-decisions.md; --strict turns them off):
- results whose campaign or roll-out doesn't exist (orphan_result);
- results with no email address (no_email);
- scenarios and landing pages whose ID isn't SC-n / LP-n (odd_id).
More than --max-skipped (50) in one table fails that table instead.

Safe to run again:
- HTML objects are named by their content's hash, so a re-run writes the
  same keys;
- a row is written only if the target doesn't have it yet, or still has the
  version the copy wrote. A row someone changed in the target after the
  copy is kept, and reported.

The report lists rows read and written per table, rows kept because they
changed in the target, failed rows (IDs only), and a checksum of the keys on
each side. It never holds an email or content.
"""

import argparse
import hashlib
import json
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import boto3
from boto3.dynamodb.types import TypeDeserializer
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

SCHEMA_VERSION = 3
# Rows the copy leaves behind on purpose (docs/database-v3-migration-decisions.md, M1-M3).
# More than this many in one source table means a bug or the wrong source, not
# test leftovers: that table is then not written at all and the run fails.
MAX_SKIPPED = 50
SKIP_ORPHAN_RESULT = "orphan_result"  # a result whose campaign or roll-out doesn't exist
SKIP_NO_EMAIL = "no_email"            # a result that names nobody (V3 keys results by email)
SKIP_ODD_ID = "odd_id"                # a scenario or landing page whose ID isn't SC-n / LP-n (test entries)
SKIP_COUNTER = "counter"              # an ID counter: copy_counters sets those (never backwards)
PROGRESS_EVERY = 500  # rows between progress lines on stderr
RETRIES = 5           # tries for a call that failed on credentials or the connection
COPY_VERSION = 1  # the version a copied row starts at; users' edits move it on
TEMPLATE_AUTHOR = "system:template"
MIGRATION_AUTHOR = "system:migration"  # a row that never recorded who made it

# Columns that are never stored (response-only annotations today).
NEVER_STORED = {"ownership", "isShared", "replaces", "coverImageKey", "actor"}
# Today's ownership marks, replaced by status.
OWNERSHIP_MARKS = {"sharedAt", "sharedBy", "publishedAt"}


class Spec:
    """One source table and how its rows become V3 rows."""

    def __init__(self, source, target, key, new_key, id_prefix, rename, html, media_folder):
        self.source, self.target, self.key, self.new_key = source, target, key, new_key
        self.id_prefix, self.rename, self.html, self.media_folder = id_prefix, rename, html, media_folder


SCENARIOS = Spec(
    "scenarios", "scenarios", "scenarioId", "scenarioId", "SC",
    rename={"CoverImageID": "coverImageId", "trainingId": "trainingPathId", "CreatedOn": "createdAt"},
    html={"emailBody": "emailBodyKey", "browserPageHtml": "browserPageKey"},
    media_folder="scenario-media",
)
LANDING_PAGES = Spec(
    "landing-pages", "landing-page-catalogue", "LandingPageID", "landingPageId", "LP",
    rename={"LandingPageName": "landingPageName", "LandingPageDescription": "description",
            "CoverImageID": "coverImageId", "CreatedOn": "createdAt", "CreatedDate": "createdAt"},
    html={"LandingPageContent": "landingPageKey"},
    media_folder="landing-page-media",
)
SPECS = [SCENARIOS, LANDING_PAGES]
COUNTER_SOURCES = {"SC": ("scenarios", "scenarioId"), "LP": ("landing-pages", "LandingPageID"),
                   "ANC": ("announcements", "announcementId"), "ANR": ("announcements", "announcementId"),
                   "SP": ("training-packages", "PackageID")}


def now_iso():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def to_iso(value):
    """Today's dates in whatever form they were saved -> ISO 8601, or None."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}T[\d:.]+Z?", text):
        return text if text.endswith("Z") else text + "Z"
    for fmt in ("%d/%m/%Y %I:%M %p", "%d/%m/%Y %H:%M", "%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(text, fmt).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        except ValueError:
            continue
    return None


def rewrite(value, old, new):
    """Old CloudFront domain -> new, in every string (nested lists and maps too)."""
    if not old or not new:
        return value
    if isinstance(value, str):
        return value.replace(old, new)
    if isinstance(value, list):
        return [rewrite(v, old, new) for v in value]
    if isinstance(value, dict):
        return {k: rewrite(v, old, new) for k, v in value.items()}
    return value


def status_of(row):
    """Today's ownership columns -> (status, author, draftOwner)."""
    author = str(row.get("createdBy") or "").strip().lower()
    if not author:
        return "PUBLISHED", TEMPLATE_AUTHOR, None
    if row.get("deletedAt"):
        return "DELETED", author, None
    if row.get("sharedAt") and not row.get("revisionOf"):
        return "PUBLISHED", author, None
    return "DRAFT", author, author


def convert(spec, row, migrated_at):
    """One source row -> (V3 row without HTML, {key attribute: html}). Pure."""
    status, author, owner = status_of(row)
    out = {}
    for name, value in row.items():
        if name in NEVER_STORED or name in OWNERSHIP_MARKS or name in spec.html or name == spec.key:
            continue
        out[spec.rename.get(name, name)] = value
    out[spec.new_key] = row[spec.key]
    created = to_iso(row.get("CreatedOn") or row.get("CreatedDate") or row.get("createdAt"))
    out["createdAt"] = created or migrated_at
    modified = to_iso(row.get("modifiedAt") or row.get("LastModified")) or out["createdAt"]
    out.update({"status": status, "createdBy": author, "modifiedAt": modified,
                "modifiedBy": row.get("modifiedBy") or author, "version": COPY_VERSION,
                "schemaVersion": SCHEMA_VERSION, "migratedAt": migrated_at})
    if owner:
        out["draftOwner"] = owner
    if row.get("revisionOf"):
        out["revisionOfVersion"] = COPY_VERSION  # the original is copied at version 1 too
    if status == "DELETED" and not out.get("deletedBy"):
        out["deletedBy"] = author
    html = {key_attr: row[name] for name, key_attr in spec.html.items()
            if isinstance(row.get(name), str) and row[name].strip()}
    return out, html


def html_key(folder, record_id, key_attr, html):
    """Named by content: the same HTML always gets the same key, so a re-run
    rewrites nothing. v1 is the copied row's version."""
    digest = hashlib.sha256(html.encode("utf-8")).hexdigest()[:16]
    slug = re.sub(r"(?<!^)(?=[A-Z])", "-", key_attr.removesuffix("Key")).lower()
    return f"{folder}/{record_id}/{slug}-v{COPY_VERSION}-m{digest}.html"


def mask(value):
    """An ID with any email in it replaced by a short hash: the report holds
    record IDs, never an address."""
    return "/".join(
        "email#" + hashlib.sha256(part.strip().lower().encode()).hexdigest()[:6] if "@" in part else part
        for part in str(value).split("/"))


def pseudo(email):
    """A person in the report without their email: a short one-way hash,
    unique enough to tell rows apart and to checksum keys."""
    return "p-" + hashlib.sha256(str(email).strip().lower().encode()).hexdigest()[:10]


def keys_checksum(ids):
    return hashlib.sha256("\n".join(sorted(map(str, ids))).encode()).hexdigest()[:16]


class Out:
    """One row to write: its target table and key names, the row, its HTML
    (key attribute -> HTML) and media folder, a label for the report, and,
    for rows that may collide, an identity and a rank (the higher rank wins)."""

    def __init__(self, target, keys, item, html=None, folder="", record_id="", label="", identity=None, rank=(),
                 as_is=False):
        self.target, self.keys, self.item, self.html = target, keys, item, html or {}
        # as_is: a row copied unchanged (M30), written while the target has no
        # row or still the copy's own (copiedAt), never over one the app wrote
        self.as_is = as_is
        self.folder, self.record_id, self.label, self.identity, self.rank = folder, record_id, label, identity, rank
        self.error = ""  # why the write failed (the service's code and a short message: never row content)


def block_a(item, row, migrated_at, author):
    """The who-and-when fields every V3 row carries."""
    created = to_iso(row.get("createdAt") or row.get("CreatedOn") or row.get("CreationDate") or row.get("CreatedDate"))
    item["createdAt"] = created or migrated_at
    item["modifiedAt"] = to_iso(row.get("modifiedAt") or row.get("updatedAt") or row.get("LastModified")) or item["createdAt"]
    item["createdBy"] = author
    item["modifiedBy"] = str(row.get("modifiedBy") or author)
    item.update({"version": COPY_VERSION, "schemaVersion": SCHEMA_VERSION, "migratedAt": migrated_at})
    for legacy in ("updatedAt", "CreatedBy", "CreationDate", "LastModified", "CreatedOn", "CreatedDate"):
        item.pop(legacy, None)
    return item


def renamed(row, renames, drop=()):
    return {renames.get(k, k): v for k, v in row.items() if k not in NEVER_STORED and k not in drop}


def text_html(*values):
    return next((v for v in values if isinstance(v, str) and v.strip()), None)


def content_outs(spec):
    def outs(row, migrated_at):
        item, html = convert(spec, row, migrated_at)
        return [Out(spec.target, (spec.new_key,), item, html, spec.media_folder, row[spec.key], item["status"])]
    return outs


# A campaign row keeps today's column names (already camelCase; renaming them
# would only break today's code) and gets no who-and-when block; its HTML goes
# to S3, with legacyHtml naming the column each object came from (M33). Kept
# equal to backend/shared/v3_campaigns.py by backend/tests/test_v3_campaigns.py.
CAMPAIGN_HTML_KEYS = {
    "emailBody": "emailBodyKey", "EmailBody": "emailBodyKey",
    "browserPageHtml": "browserPageKey",
    "landingPageContent": "landingPageKey", "LandingPageContent": "landingPageKey",
}


def campaign_v3(row):
    """Today's campaign row -> (the V3 item without its HTML, {key attr: HTML}, legacyHtml)."""
    item, html, legacy = {}, {}, {}
    for name, value in row.items():
        if name in CAMPAIGN_HTML_KEYS and isinstance(value, str) and value.strip():
            html[CAMPAIGN_HTML_KEYS[name]] = value
            legacy[CAMPAIGN_HTML_KEYS[name]] = name
        else:
            item[name] = value
    if legacy:
        item["legacyHtml"] = legacy
    return item, html


def campaign_outs(row, migrated_at):
    item, html = campaign_v3(row)
    # the status indexes need one (a POC row may have only CampaignStatus):
    # statusAdded tells the way back it is not part of today's row
    if not row.get("status"):
        item.update(status=str(row.get("CampaignStatus") or "DRAFT"), statusAdded=True)
    item.update({"version": COPY_VERSION, "schemaVersion": SCHEMA_VERSION, "migratedAt": migrated_at})
    return [Out("campaigns", ("campaignId",), item, html, "campaign-media", row["campaignId"], item["status"])]


ANNOUNCEMENT_COMMON = {"announcementEmailSubject": "emailSubject", "announcementSenderEmailId": "senderEmailId",
                       "announcementSenderName": "senderName", "CoverImageID": "coverImageId"}
TEMPLATE_RENAMES = {**ANNOUNCEMENT_COMMON, "announcementScenarioName": "templateName",
                    "announcementTrainingPathId": "suggestedTrainingPathId"}
# The wizard's UK wall-clock times keep their own columns: startAt / endAt are
# the real instants the server worked out from them (and the scheduler's
# index), so the two must not collide. Kept equal to backend/shared/
# v3_announcements.py by backend/tests/test_v3_announcements.py.
ROLLOUT_RENAMES = {**ANNOUNCEMENT_COMMON, "announcementCampaignTitle": "rolloutTitle",
                   "announcementStartTime": "startLocalTime", "announcementEndTime": "endLocalTime",
                   "isAnnouncementTestCampaign": "isTestRollout", "selectedListId": "userListId",
                   "trainingPathAttached": "trainingPathId", "trainingExpireType": "trainingExpirationType",
                   "trainingExpireDate": "trainingExpirationDate", "mandatory": "trainingMandatory",
                   # announcementTrainingPathId, an older name for the training path that
                   # some roll-outs also carry, keeps its own name: mapping it onto
                   # trainingPathId as well would make the way back ambiguous.
                   "announcementScenarioId": "templateId"}


def announcement_outs(row, migrated_at):
    aid = str(row["announcementId"])
    kind = row.get("kind") or ("TEMPLATE" if aid.startswith("ANC-") else "ROLLOUT" if aid.startswith("ANR-") else "")
    body = text_html(row.get("announcementEmailBody"), row.get("emailBody"))
    html = {"emailBodyKey": body} if body else {}
    drop = {"kind", "announcementId", "announcementEmailBody", "emailBody"}
    author = str(row.get("createdBy") or "").strip().lower()
    if kind == "TEMPLATE":
        item = renamed(row, TEMPLATE_RENAMES, drop)
        item["templateId"] = aid
        block_a(item, row, migrated_at, author or TEMPLATE_AUTHOR)
        item["status"] = "DELETED" if row.get("deletedAt") else "PUBLISHED"
        return [Out("announcement-templates", ("templateId",), item, html, "announcement-template-media", aid,
                    f"template {item['status']}")]
    if kind == "ROLLOUT":
        item = renamed(row, ROLLOUT_RENAMES, drop)
        item["rolloutId"] = aid
        block_a(item, row, migrated_at, author or MIGRATION_AUTHOR)
        item["status"] = str(row.get("status") or "DRAFT")
        if item["status"] == "DRAFT" and author:
            item["draftOwner"] = author
        return [Out("announcement-rollout", ("rolloutId",), item, html, "announcement-rollout-media", aid,
                    f"roll-out {item['status']}")]
    raise ValueError(f"announcement {aid} is neither a template nor a roll-out")


OUTCOME_FLAGS = ("opened", "clicked", "compromised", "reported")


def campaign_outcome_v3(row):
    """Today's campaign result row -> the V3 item: every column under its own
    name (recipientId included), the email lower-cased as the key; no flags
    and no who-and-when block (M34). Kept equal to backend/shared/v3_outcomes.py."""
    item = dict(row)
    item["recipientEmail"] = str(row.get("recipientEmail") or "").strip().lower()
    return item


def outcome_outs(row, migrated_at):
    email = str(row.get("recipientEmail") or "").strip().lower()
    if not email:
        raise ValueError("no recipientEmail")
    announcement = row.get("kind") == "ANNOUNCEMENT"
    if not announcement:
        item = campaign_outcome_v3(row)
        item.update({"version": COPY_VERSION, "schemaVersion": SCHEMA_VERSION, "migratedAt": migrated_at})
        progress = sum(1 for f in ("sentAt", "openedAt", "clickedAt", "compromisedAt", "reportedAt") if row.get(f))
        return [Out("campaign-outcome", ("campaignId", "recipientEmail"), item,
                    record_id=f"{row['campaignId']}/{row.get('recipientId', '')}", label="campaign-outcome",
                    identity=("campaign-outcome", row["campaignId"], email),
                    rank=(progress, str(row.get("updatedAt") or row.get("createdAt") or "")))]
    target, id_attr = ("announcement-outcome", "rolloutId") if announcement else ("campaign-outcome", "campaignId")
    item = renamed(row, {}, {"kind", "campaignId", "recipientEmail", "recipientId"})
    item[id_attr] = row["campaignId"]
    item["recipientEmail"] = email
    if row.get("recipientId"):
        item["legacyRecipientId"] = row["recipientId"]
    send = str(row.get("sendStatus") or "").upper()
    if row.get("sentAt") or send in ("SENT", "DELIVERED"):
        item["successfullySent"] = "YES"
    elif send in ("FAILED", "BOUNCED", "REJECTED"):
        item["successfullySent"] = "NO"
    for flag in OUTCOME_FLAGS:
        item[flag] = "YES" if row.get(f"{flag}At") or row.get(flag) in (True, "YES") else "NO"
    block_a(item, row, migrated_at, "system:email-sender")
    progress = sum(1 for f in ("sentAt", "openedAt", "clickedAt", "compromisedAt", "reportedAt", "acknowledgedAt")
                   if row.get(f))
    return [Out(target, (id_attr, "recipientEmail"), item, record_id=f"{row['campaignId']}/{row.get('recipientId', '')}",
                label=target, identity=(target, row["campaignId"], email),
                rank=(progress, str(item["modifiedAt"])))]


def event_outs(row, migrated_at):
    item = dict(row)
    item.update({"version": COPY_VERSION, "migratedAt": migrated_at})
    return [Out("events", ("campaignId", "eventId"), item, label="event")]


def camel(name):
    """A PascalCase or odd column name in camelCase: HookRate% -> hookRate,
    TrainingPathID -> trainingPathId."""
    cleaned = re.sub(r"[^A-Za-z0-9]", "", name)
    cleaned = re.sub(r"ID$", "Id", cleaned)
    return cleaned[:1].lower() + cleaned[1:]


def camel_row(row, specials=(), drop=()):
    specials = dict(specials)
    return {specials.get(k, camel(k)): v for k, v in row.items() if k not in NEVER_STORED and k not in drop}


USER_RENAMES = {"UserName": "userName", "CurrentBadge": "currentBadgeId", "GamificationPoint": "totalPoints",
                "HookRate%": "hookRate", "ReportRate%": "reportRate"}


def user_directory(name, email, department):
    """The people directory's index attributes (M28): `directory` is the
    directory-index's one partition ("ALL"), not where a person came from;
    nameKey sorts by name, then by the email (V3's key, where today has the
    UserID); searchText is what search matches. Kept equal to
    backend/shared/v3_people.py's directory_attrs by a test."""
    name = " ".join(str(name or "").split())
    email = str(email or "").strip().lower()
    department = " ".join(str(department or "").split())
    return {
        "directory": "ALL",
        "nameKey": f"{(name or email).lower()}#{email}",
        "searchText": " ".join(p for p in (name.lower(), email, department.lower()) if p),
    }


def user_outs(row, migrated_at):
    email = str(row.get("UserEMailID") or row.get("email") or "").strip().lower()
    if not email:
        raise ValueError("no email")
    item = camel_row(row, USER_RENAMES, {"UserEMailID", "email", "UserID", "directory", "nameKey", "searchText"})
    item["userEmail"] = email
    item.update(user_directory(row.get("UserName"), email, row.get("Department")))
    if row.get("UserID"):
        item["legacyUserId"] = row["UserID"]
    item.setdefault("isActive", True)
    block_a(item, row, migrated_at, str(row.get("createdBy") or "system:directory"))
    return [Out("master-user-database", ("userEmail",), item, label="person", identity=("person", email),
                rank=(str(item["modifiedAt"]), len(row)))]


# A list or sender row holds whatever the screens send, so, as for training
# (M26), each V3 row records its columns' names today (legacyColumns, M29).
# Kept equal to backend/shared/v3_lists.py by backend/tests/test_v3_lists.py.
LIST_KINDS = {"user-lists": ("userListId", "userListId", "userlists-data"),
              "sender-identities": ("id", "senderIdentityId", "sender-identities")}


def list_v3(source, row):
    """Today's list or sender row -> the V3 item (with legacyColumns)."""
    key, new_key, _ = LIST_KINDS[source]
    item, columns = {}, {}
    for name, value in row.items():
        if name == key or name in NEVER_STORED:
            continue
        new = camel(name)
        item[new] = value
        columns[new] = name
    item[new_key] = row[key]
    if source == "user-lists":
        item["recordStatus"] = "DELETED" if row.get("deletedAt") else "ACTIVE"
    item["legacyColumns"] = columns
    return item


def kept_columns_outs(source, label):
    _, new_key, target = LIST_KINDS[source]

    def outs(row, migrated_at):
        item = list_v3(source, row)
        own = {k: item[k] for k in item["legacyColumns"]}
        block_a(item, row, migrated_at, str(row.get("createdBy") or MIGRATION_AUTHOR).lower())
        item.update(own)  # today's columns win (updatedAt is kept)
        return [Out(target, (new_key,), item, label=label(item))]
    return outs


list_outs = kept_columns_outs("user-lists", lambda item: item["recordStatus"])


def member_outs(row, migrated_at):
    email = str(row.get("email") or "").strip().lower()
    if not email:
        raise ValueError("no email")
    item = camel_row(row, drop={"email"})
    item["email"] = email
    block_a(item, row, migrated_at, "system:recipient-ingest")
    return [Out("userlists-recipient-wise", ("userListId", "email"), item, label="member",
                identity=("member", row["userListId"], email), rank=(str(item["modifiedAt"]),))]


# A sender's email stays as typed: SES knows the address that way (M29).
sender_outs = kept_columns_outs("sender-identities", lambda item: str(item.get("status") or "-"))


TRAINING = {
    # source table: (key, new key, html column, media folder)
    "training-paths": ("TrainingPathID", "trainingPathId", None, ""),
    "training-videos": ("TrainingVideoID", "trainingVideoId", None, ""),
    "training-quizzes": ("TrainingQuizID", "trainingQuizId", None, ""),
    "training-certificates": ("TrainingCertificateID", "trainingCertificateId", "Certificate(html)", "certificate-media"),
    "training-packages": ("PackageID", "packageId", None, ""),
}
# Training rows have no fixed columns (reference-api stores what the screens
# send) and the camelCase rule can't be undone, so each V3 row records where
# each column came from (legacyColumns, M26). Today's status is a path's
# approval (Pending/Published/Rejected): kept as approvalStatus, and V3's
# status follows it (M27). Kept equal to backend/shared/v3_training.py by
# backend/tests/test_v3_training.py.
TRAINING_SPECIALS = {"Thumbnail(CoverImage)": "coverImageId", "status": "approvalStatus"}
APPROVAL_TO_STATUS = {"Pending": "PENDING_APPROVAL", "Rejected": "REJECTED", "Published": "PUBLISHED"}


def training_v3(source, row):
    """Today's training row -> (V3 item, certificate HTML or None)."""
    key, new_key, html_col, _ = TRAINING[source]
    item, columns = {}, {}
    for name, value in row.items():
        if name in (key, html_col) or name in NEVER_STORED:
            continue
        new = TRAINING_SPECIALS.get(name) or camel(name)
        item[new] = value
        columns[new] = name
    item[new_key] = row[key]
    item["status"] = ("DELETED" if row.get("deletedAt")
                      else APPROVAL_TO_STATUS.get(str(row.get("status") or ""), "PUBLISHED"))
    item["legacyColumns"] = columns
    html = row.get(html_col) if html_col and isinstance(row.get(html_col), str) and row[html_col].strip() else None
    return item, html


def training_outs(source):
    key, new_key, html_col, folder = TRAINING[source]

    def outs(row, migrated_at):
        item, h = training_v3(source, row)
        own = {k: item[k] for k in item["legacyColumns"]}
        block_a(item, row, migrated_at, str(row.get("createdBy") or TEMPLATE_AUTHOR).lower())
        item.update(own)  # today's columns win (ModifiedAt is modifiedAt; nothing of today's is dropped)
        html = {"certificateKey": h} if h else {}
        return [Out(source, (new_key,), item, html, folder, row[key], item["status"])]
    return outs


def settings_outs(row, migrated_at):
    """A settings row other than a counter (the Insights targets, report-pull's
    place), unchanged: V3 keeps the table as it is (M30). Its own `version`
    (the targets' lock) is kept, so the copy marks it with copiedAt instead."""
    item = {**row, "copiedAt": migrated_at}
    return [Out("settings", ("settingId",), item, label=str(row["settingId"]).split("#")[0], as_is=True)]


def reads_outs(row, migrated_at):
    """A person's notification read state, unchanged but for the lower-cased
    email it is kept under (M30)."""
    owner = str(row.get("owner") or "").strip().lower()
    if not owner:
        raise ValueError("no owner")
    item = {**row, "owner": owner, "copiedAt": migrated_at}
    return [Out("notification-reads", ("owner",), item, label="reads", identity=("reads", owner),
                rank=(str(row.get("readAllAt") or ""), len(row.get("readIds") or ())), as_is=True)]


def drafts_outs(row, migrated_at):
    """One editor autosave (a scenario's SD-, a landing page's LD-),
    unchanged but for the lower-cased owner it is kept under (M39). The
    draft's own `version` is its format, so the copy marks it with copiedAt."""
    owner = str(row.get("owner") or "").strip().lower()
    if not owner or not row.get("draftId"):
        raise ValueError("no owner or draftId")
    item = {**row, "owner": owner, "copiedAt": migrated_at}
    return [Out("scenario-drafts", ("owner", "draftId"), item, label=str(row["draftId"])[:3],
                identity=("drafts", owner, row["draftId"]), rank=(str(row.get("updatedAt") or ""),), as_is=True)]


# Assignments and ledger rows keep today's fields; only the keys are renamed
# (M31). Kept equal to backend/shared/v3_progress.py by backend/tests/test_v3_progress.py.
OWNED_RENAMES = {
    "training-assignments": {"owner": "userEmail", "TrainingPathID": "trainingPathId"},
    "points-ledger": {"owner": "userEmail"},
}


def owned_v3(target, row):
    """Today's assignment or ledger row -> the V3 item (before the copy's version)."""
    renames = OWNED_RENAMES[target]
    item = {renames.get(k, k): v for k, v in row.items()}
    if "userEmail" in item:
        item["userEmail"] = str(item["userEmail"]).strip().lower()
    return item


def owned_outs(target, second_key):
    """training-assignments and points-ledger: owner -> userEmail, every other
    field as today's (no who-and-when block: the rows' own assignedAt,
    createdAt and updatedAt say when; M31)."""
    def outs(row, migrated_at):
        email = str(row.get("owner") or "").strip().lower()
        if not email:
            raise ValueError("no owner")
        item = owned_v3(target, row)
        item.update({"version": COPY_VERSION, "schemaVersion": SCHEMA_VERSION, "migratedAt": migrated_at})
        when = str(row.get("updatedAt") or row.get("completedAt") or row.get("assignedAt") or row.get("createdAt") or "")
        return [Out(target, ("userEmail", second_key), item, label=target,
                    identity=(target, email, row[second_key]), rank=(when,))]
    return outs


class Copier:
    def __init__(self, source_client, target_db, s3, *, source_prefix, target_prefix, bucket,
                 old_domain=None, new_domain=None, dry_run=False, clock=now_iso,
                 strict=False, max_skipped=MAX_SKIPPED, resume=False, workers=1, progress=None):
        self.src, self.db, self.s3 = source_client, target_db, s3
        self.source_prefix, self.target_prefix, self.bucket = source_prefix, target_prefix, bucket
        self.old, self.new, self.dry_run = old_domain, new_domain, dry_run
        self.migrated_at = clock()
        self.deser = TypeDeserializer()
        self.strict, self.max_skipped = strict, max_skipped
        self.resume, self.workers, self.progress = resume, max(1, workers), progress
        self._campaign_ids = None

    @staticmethod
    def retry(call):
        """call(), tried again after a credentials or connection failure (a
        CloudShell session that can't refresh its credentials for a moment
        raises one). A ClientError is the service answering: not retried here."""
        for attempt in range(RETRIES):
            try:
                return call()
            except BotoCoreError:
                if attempt == RETRIES - 1:
                    raise
                time.sleep(2 ** attempt)

    def existing_keys(self, outs):
        """target -> the keys already in that target table, for --resume: one
        key-only scan per table instead of a write per row."""
        names = {}
        for out in outs:
            names.setdefault(out.target, out.keys)
        found = {}
        for target, keys in names.items():
            kwargs = {"TableName": f"{self.target_prefix}-{target}", "ConsistentRead": True,
                      "ProjectionExpression": ", ".join(f"#k{i}" for i in range(len(keys))),
                      "ExpressionAttributeNames": {f"#k{i}": k for i, k in enumerate(keys)}}
            have = set()
            while True:
                resp = self.retry(lambda kwargs=kwargs: self.db.meta.client.scan(**kwargs))
                have |= {tuple(i[k] for k in keys) for i in resp.get("Items", [])}
                if not resp.get("LastEvaluatedKey"):
                    break
                kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
            found[target] = have
        return found

    def write_one(self, out, present):
        """One converted row into the target: 'written', 'present' (--resume
        and it is already there), 'kept' (changed in the target since a copy:
        theirs stands) or 'failed'."""
        try:
            objects = []
            for key_attr, body in out.html.items():
                key = html_key(out.folder, out.record_id, key_attr, body)
                out.item[key_attr] = key
                objects.append((key, body))
            # A NULL is not a value an index can hold (a campaign with no start
            # time would be refused for status-startAt-index): leave it out.
            out.item = {k: v for k, v in out.item.items() if v is not None}
            if self.dry_run:
                return "written"
            if tuple(out.item[k] for k in out.keys) in present.get(out.target, ()):
                return "present"
            for key, body in objects:
                self.retry(lambda key=key, body=body: self.s3.put_object(
                    Bucket=self.bucket, Key=key, Body=body.encode("utf-8"), ContentType="text/html; charset=utf-8"))
            if out.as_is:
                guard = {"ConditionExpression": "attribute_not_exists(#k) OR attribute_exists(copiedAt)",
                         "ExpressionAttributeNames": {"#k": out.keys[0]}}
            else:
                guard = {"ConditionExpression": "attribute_not_exists(#k) OR version <= :v",
                         "ExpressionAttributeNames": {"#k": out.keys[0]},
                         "ExpressionAttributeValues": {":v": COPY_VERSION}}
            self.retry(lambda: self.db.meta.client.put_item(
                TableName=f"{self.target_prefix}-{out.target}", Item=out.item, **guard))
            return "written"
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return "kept"
            error = e.response.get("Error", {})
            out.error = f"{error.get('Code', 'ClientError')}: {str(error.get('Message', ''))[:150]}"
            return "failed"
        except BotoCoreError as e:
            out.error = f"{type(e).__name__}: {str(e)[:150]}"
            return "failed"

    def scan(self, short):
        """Every row of a source table; [] if it doesn't exist."""
        rows, kwargs = [], {"TableName": f"{self.source_prefix}-{short}"}
        try:
            while True:
                resp = self.retry(lambda: self.src.scan(**kwargs))
                rows += [{k: self.deser.deserialize(v) for k, v in i.items()} for i in resp.get("Items", [])]
                if not resp.get("LastEvaluatedKey"):
                    return rows
                kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") == "ResourceNotFoundException":
                return []
            raise

    def target(self, short):
        return self.db.Table(f"{self.target_prefix}-{short}")

    def known_campaign_ids(self):
        """Every campaign and announcement roll-out ID in the source: what a
        result's campaignId must point at."""
        if self._campaign_ids is None:
            self._campaign_ids = {r.get("campaignId") for r in self.scan("campaigns")} | {
                r.get("announcementId") for r in self.scan("announcements")}
        return self._campaign_ids

    def skip_reason(self, source, row):
        """Why a row is deliberately not copied, or None. Each rule is a
        documented decision (M1-M3); every skipped row is listed in the report
        by ID and reason. --strict turns the rules off."""
        if self.strict:
            return None
        if source == "recipients":
            if row.get("campaignId") not in self.known_campaign_ids():
                return SKIP_ORPHAN_RESULT
            if not str(row.get("recipientEmail") or "").strip():
                return SKIP_NO_EMAIL
        if source == "settings" and str(row.get("settingId", "")).startswith("counter#"):
            return SKIP_COUNTER
        spec = next((s for s in SPECS if s.source == source), None)
        if spec and not re.fullmatch(rf"{spec.id_prefix}-\d+", str(row.get(spec.key) or "")):
            return SKIP_ODD_ID
        return None

    def copy_source(self, source, key_of, make_outs):
        """Every row of one source table through its converter into the
        target. -> this source's part of the report."""
        rows = self.scan(source)
        result, targets = Counter(), Counter()
        failed, kept, written, collisions, already = [], [], [], [], []
        reasons = Counter()  # why writes failed -> how many
        skipped = defaultdict(list)  # reason -> IDs
        outs = []
        for row in rows:
            label = key_of(row)
            if not label:
                failed.append("(no key)")
                continue
            reason = self.skip_reason(source, row)
            if reason:
                skipped[reason].append(label)
                continue
            try:
                for out in make_outs(rewrite(row, self.old, self.new), self.migrated_at):
                    out.record_id = out.record_id or label
                    outs.append(out)
            except (KeyError, TypeError, ValueError):
                failed.append(label)
        n_skipped = sum(len(v) for v in skipped.values())
        if n_skipped > self.max_skipped:
            # Far more than test leftovers: something is wrong. Write nothing from this table.
            failed.append(f"(skipped {n_skipped}, more than the {self.max_skipped} allowed: nothing written)")
            outs = []
        best = {}
        for out in outs:
            if out.identity is None:
                continue
            if out.identity not in best or out.rank > best[out.identity].rank:
                best[out.identity] = out
        todo = []
        for out in outs:
            if out.identity is not None and best[out.identity] is not out:
                collisions.append(out.record_id)
            else:
                todo.append(out)
        present_keys = self.existing_keys(todo) if self.resume and not self.dry_run else {}
        with ThreadPoolExecutor(max_workers=self.workers) as pool:
            results = pool.map(lambda o: self.write_one(o, present_keys), todo)
            for i, (out, status) in enumerate(zip(todo, results, strict=True), 1):
                if self.progress and i % PROGRESS_EVERY == 0:
                    self.progress(source, i, len(todo))
                if status == "failed":
                    failed.append(out.record_id)
                    reasons[out.error] += 1
                    continue
                result["html_objects"] += len(out.html)
                if status == "kept":
                    kept.append(out.record_id)  # changed in the target after a copy: theirs stands
                    continue
                (already if status == "present" else written).append(out.record_id)
                targets[out.target] += 1
                result[out.label] += 1
        return {
            "source": source, "target": " / ".join(sorted(targets)) or "-", "read": len(rows),
            "written": len(written), "already_there": len(already), "failed_reasons": dict(reasons), "by_target": dict(targets),
            "by_status": {k: v for k, v in result.items() if k != "html_objects"},
            "html_objects": result["html_objects"], "kept_changed_in_target": sorted(map(mask, kept)),
            "collisions": sorted(map(mask, collisions)), "failed": sorted(map(mask, failed)),
            "skipped": {reason: sorted(map(mask, ids)) for reason, ids in sorted(skipped.items())},
            "source_keys_checksum": keys_checksum(k for r in rows if (k := key_of(r))),
            # every source row is accounted for: written, kept, merged or skipped
            "written_keys_checksum": keys_checksum(
                written + already + kept + collisions + [i for ids in skipped.values() for i in ids]),
        }

    def copy_rules(self):
        """Today's one row per event -> V2's one DEFAULT row, events as columns."""
        rows = self.scan("gamification-rules")
        if not rows:
            return None
        item = {"scopeId": "DEFAULT", "scopeType": "DEFAULT", "isLocked": False, "legacyRules": {}}
        failed = []
        for row in rows:
            name = str(row.get("EventOperation") or "")
            try:
                item[camel(name)] = int(row.get("PointsAssigned"))
            except (TypeError, ValueError):
                failed.append(name or "(no event)")
                continue
            # today's row without its points, so it comes back exactly (M32)
            item["legacyRules"][camel(name)] = {k: v for k, v in row.items() if k != "PointsAssigned"}
        latest = max(rows, key=lambda r: str(to_iso(r.get("LastModifiedOn")) or ""))
        block_a(item, {"modifiedAt": latest.get("LastModifiedOn"), "modifiedBy": latest.get("ModifiedBy")},
                self.migrated_at, "system:migration")
        kept = []
        if not self.dry_run and not failed:
            try:
                self.target("gamification-rules").put_item(
                    Item=item, ConditionExpression="attribute_not_exists(scopeId) OR version <= :v",
                    ExpressionAttributeValues={":v": COPY_VERSION})
            except ClientError as e:
                if e.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
                kept = ["DEFAULT"]
        events = sorted(k for k in item if k not in ("scopeId", "scopeType", "isLocked", "legacyRules")
                        and not k.endswith(("At", "By"))
                        and k not in ("version", "schemaVersion"))
        return {"source": "gamification-rules", "target": "gamification-rules", "read": len(rows),
                "written": 0 if failed or kept else 1, "by_target": {"gamification-rules": 0 if failed else 1},
                "by_status": {"DEFAULT rule (" + ", ".join(events) + ")": 1}, "html_objects": 0,
                "kept_changed_in_target": kept, "collisions": [], "skipped": {}, "failed": sorted(failed),
                "source_keys_checksum": keys_checksum(str(r.get("EventOperation")) for r in rows),
                "written_keys_checksum": keys_checksum(str(r.get("EventOperation")) for r in rows)}

    def copy_counters(self):
        """Each counter at or past the highest ID copied (and today's counter),
        never moved backwards."""
        settings = {r.get("settingId"): r for r in self.scan("settings")}
        out = {}
        for prefix, (short, key) in COUNTER_SOURCES.items():
            numbers = [int(m.group(1)) for r in self.scan(short)
                       if (m := re.fullmatch(rf"{prefix}-(\d+)", str(r.get(key, ""))))]
            current = int((settings.get(f"counter#{prefix}") or {}).get("n", 0))
            n = max([current, *numbers]) if numbers or current else 0
            if not n:
                continue
            out[prefix] = n
            if self.dry_run:
                continue
            try:
                self.target("settings").update_item(
                    Key={"settingId": f"counter#{prefix}"},
                    UpdateExpression="SET #n = :n, modifiedAt = :now",
                    ConditionExpression="attribute_not_exists(#n) OR #n < :n",
                    ExpressionAttributeNames={"#n": "n"},
                    ExpressionAttributeValues={":n": n, ":now": self.migrated_at},
                )
            except ClientError as e:
                if e.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
        return out

    def run(self):
        tables = [self.copy_source(spec.source, lambda r, k=spec.key: r.get(k), content_outs(spec)) for spec in SPECS]
        tables += [
            self.copy_source("campaigns", lambda r: r.get("campaignId"), campaign_outs),
            self.copy_source("announcements", lambda r: r.get("announcementId"), announcement_outs),
            self.copy_source("recipients", lambda r: r.get("campaignId") and f"{r['campaignId']}/{r.get('recipientId', '')}",
                             outcome_outs),
            self.copy_source("events", lambda r: r.get("campaignId") and f"{r['campaignId']}/{r.get('eventId', '')}",
                             event_outs),
            self.copy_source("users", lambda r: r.get("UserID") or (r.get("UserEMailID") and pseudo(r["UserEMailID"])),
                             user_outs),
            self.copy_source("user-lists", lambda r: r.get("userListId"), list_outs),
            self.copy_source("user-list-members",
                             lambda r: r.get("userListId") and f"{r['userListId']}/{pseudo(r.get('email', ''))}",
                             member_outs),
            self.copy_source("sender-identities", lambda r: r.get("id"), sender_outs),
            *(self.copy_source(t, lambda r, k=key: r.get(k), training_outs(t)) for t, (key, *_) in TRAINING.items()),
            self.copy_source("training-assignments",
                             lambda r: r.get("owner") and f"{pseudo(r['owner'])}/{r.get('assignmentId', '')}",
                             owned_outs("training-assignments", "assignmentId")),
            self.copy_source("points-ledger", lambda r: r.get("owner") and f"{pseudo(r['owner'])}/{r.get('entryId', '')}",
                             owned_outs("points-ledger", "entryId")),
            self.copy_source("settings", lambda r: r.get("settingId"), settings_outs),
            self.copy_source("notification-reads", lambda r: r.get("owner") and pseudo(r["owner"]), reads_outs),
            self.copy_source("scenario-drafts",
                             lambda r: r.get("owner") and f"{pseudo(r['owner'])}/{r.get('draftId', '')}", drafts_outs),
        ]
        rules = self.copy_rules()
        if rules:
            tables.append(rules)
        tables = [t for t in tables if t["read"]]
        report = {
            "migratedAt": self.migrated_at, "dryRun": self.dry_run, "resume": self.resume, "tables": tables,
            "counters": self.copy_counters(),
        }
        report["ok"] = not any(t["failed"] for t in tables)
        return report


def markdown(report):
    lines = ["# V3 copy report", "", f"Run at {report['migratedAt']}" + (" (dry run: nothing written)" if report["dryRun"] else ""),
             "", "| Source | Target | Read | Written |" + (" Already there |" if report.get("resume") else "") + " By status | HTML files | Kept (changed in target) | Merged (collisions) | Skipped | Failed | Keys match |",
             "|---|---|---|---|---|---|---|---|---|---|---|" + ("---|" if report.get("resume") else "")]
    for t in report["tables"]:
        status = ", ".join(f"{k} {v}" for k, v in sorted(t["by_status"].items()))
        match = "yes" if t["source_keys_checksum"] == t["written_keys_checksum"] else "**no**"
        there = f" {t.get('already_there', 0)} |" if report.get("resume") else ""
        lines.append(f"| {t['source']} | {t['target']} | {t['read']} | {t['written']} |{there} {status} | {t['html_objects']} | "
                     f"{len(t['kept_changed_in_target'])} | {len(t['collisions'])} | "
                     f"{', '.join(f'{k} {len(v)}' for k, v in t.get('skipped', {}).items()) or '-'} | "
                     f"{len(t['failed'])} {', '.join(t['failed'][:5])} | {match} |")
    for t in report["tables"]:
        for reason, count in sorted(t.get("failed_reasons", {}).items()):
            lines += ["", f"Why {t['source']} rows failed: {count} x {reason}"]
    if report["counters"]:
        lines += ["", "Counters set: " + ", ".join(f"{k} {v}" for k, v in report["counters"].items())]
    lines += ["", "Result: " + ("OK" if report["ok"] else "**FAILED ROWS: see above**")]
    return "\n".join(lines) + "\n"


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--source-prefix", required=True)
    p.add_argument("--target-prefix", required=True)
    p.add_argument("--target-bucket", required=True)
    p.add_argument("--source-profile")
    p.add_argument("--target-profile")
    p.add_argument("--region", default="ap-south-1")
    p.add_argument("--target-endpoint", help="a DynamoDB endpoint for the target (DynamoDB Local)")
    p.add_argument("--old-domain")
    p.add_argument("--new-domain")
    p.add_argument("--dry-run", action="store_true", help="read and convert, write nothing")
    p.add_argument("--strict", action="store_true",
                   help="no skip rules: orphan results, results without an email and odd-ID scenarios are "
                        "copied or fail like any other row")
    p.add_argument("--max-skipped", type=int, default=MAX_SKIPPED,
                   help=f"most rows one source table may skip before the run fails (default {MAX_SKIPPED})")
    p.add_argument("--resume", action="store_true",
                   help="leave rows already in the target as they are, without writing them again: a run "
                        "that was cut off carries on from where it stopped. (A row copied earlier is not "
                        "refreshed from a changed source; without this flag it is.)")
    p.add_argument("--workers", type=int, default=8, help="writes in flight at once (default 8)")
    p.add_argument("--out", default="v3-copy")
    a = p.parse_args(argv)
    if a.source_prefix == a.target_prefix and not a.target_endpoint and a.source_profile == a.target_profile:
        p.error("source and target are the same tables")
    source = boto3.Session(profile_name=a.source_profile, region_name=a.region)
    target = boto3.Session(profile_name=a.target_profile, region_name=a.region)
    # Time out a dead connection and retry throttling, instead of waiting for ever.
    config = Config(connect_timeout=10, read_timeout=30, max_pool_connections=max(10, a.workers * 2),
                    retries={"max_attempts": 10, "mode": "adaptive"})

    def progress(table, done, total):
        sys.stderr.write(f"{datetime.now(UTC):%H:%M:%S} {table}: {done}/{total}\n")
        sys.stderr.flush()

    copier = Copier(source.client("dynamodb", config=config),
                    target.resource("dynamodb", endpoint_url=a.target_endpoint, config=config),
                    target.client("s3", config=config), source_prefix=a.source_prefix, target_prefix=a.target_prefix,
                    bucket=a.target_bucket, old_domain=a.old_domain, new_domain=a.new_domain, dry_run=a.dry_run,
                    strict=a.strict, max_skipped=a.max_skipped, resume=a.resume, workers=a.workers,
                    progress=progress)
    report = copier.run()
    with open(f"{a.out}.json", "w") as fh:
        json.dump(report, fh, indent=1, default=str)
    text = markdown(report)
    with open(f"{a.out}.md", "w") as fh:
        fh.write(text)
    sys.stdout.write(text)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
