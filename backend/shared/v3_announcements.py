"""v3_announcements: announcements on the V3 tables, in today's shape.

Today one table, `announcements` (PK announcementId), holds both kinds, told
apart by `kind`: TEMPLATE (ANC-...) and ROLLOUT (ANR-...). Each person a
roll-out is sent to has a row in `recipients` (kind ANNOUNCEMENT, campaignId =
the roll-out's ID, recipientId). In V3 they are three tables
(docs/database-v3.md §4, copied by backend/migration/copy_convert.py):

  announcement-templates  templateId            emailBodyKey -> S3
  announcement-rollout    rolloutId             emailBodyKey -> S3
  announcement-outcome    rolloutId + recipientEmail

Every Lambda that moves to V3 keeps answering in today's shape (same fields,
same logic: docs/v3-wiring-status.md), so this module maps both ways. It is
pure: no AWS here. The renames are the copy script's; copy_convert.py is a
single file run in CloudShell and keeps its own copy of them, and
backend/tests/test_v3_announcements.py fails if the two ever differ.
"""

import hashlib

TEMPLATES = "announcement-templates"
ROLLOUTS = "announcement-rollout"
OUTCOMES = "announcement-outcome"
TEMPLATE_MEDIA = "announcement-template-media"
ROLLOUT_MEDIA = "announcement-rollout-media"

KIND_PREFIX = {"TEMPLATE": "ANC", "ROLLOUT": "ANR"}

# Today's name -> V3 name (the copy script's, kept equal by a test).
ANNOUNCEMENT_COMMON = {"announcementEmailSubject": "emailSubject", "announcementSenderEmailId": "senderEmailId",
                       "announcementSenderName": "senderName", "CoverImageID": "coverImageId"}
TEMPLATE_RENAMES = {**ANNOUNCEMENT_COMMON, "announcementScenarioName": "templateName",
                    "announcementTrainingPathId": "suggestedTrainingPathId"}
# announcementStartTime / announcementEndTime are the UK wall-clock times the
# wizard picks; startAt / endAt are the real instants the server works out
# from them. Both are kept, under different names.
ROLLOUT_RENAMES = {**ANNOUNCEMENT_COMMON, "announcementCampaignTitle": "rolloutTitle",
                   "announcementStartTime": "startLocalTime", "announcementEndTime": "endLocalTime",
                   "isAnnouncementTestCampaign": "isTestRollout", "selectedListId": "userListId",
                   "trainingPathAttached": "trainingPathId", "trainingExpireType": "trainingExpirationType",
                   "trainingExpireDate": "trainingExpirationDate", "mandatory": "trainingMandatory",
                   # announcementTrainingPathId, an older name for the training path that
                   # some roll-outs also carry, keeps its own name: mapping it onto
                   # trainingPathId as well would make the way back ambiguous.
                   "announcementScenarioId": "templateId"}

# The email body today (announcementEmailBody; emailBody on older rows); in V3
# an object in S3 whose key is emailBodyKey.
BODY_FIELDS = ("announcementEmailBody", "emailBody")
# V3 bookkeeping, not part of today's shape.
V3_ONLY = frozenset({"emailBodyKey", "version", "schemaVersion", "migratedAt", "modifiedAt", "modifiedBy",
                     "draftOwner", "deletedAt", "deletedBy"})
# The outcome flags the copy adds (YES/NO), derived from the timestamps.
OUTCOME_FLAGS = ("successfullySent", "opened", "clicked", "compromised", "reported")


def kind_of(announcement_id):
    """TEMPLATE, ROLLOUT, or None, from the ID's prefix (ANC- / ANR-)."""
    text = str(announcement_id or "")
    for kind, prefix in KIND_PREFIX.items():
        if text.startswith(prefix + "-"):
            return kind
    return None


def table_of(announcement_id):
    """(table, key attribute, media folder) for an announcement ID, or None."""
    kind = kind_of(announcement_id)
    if kind == "TEMPLATE":
        return TEMPLATES, "templateId", TEMPLATE_MEDIA
    if kind == "ROLLOUT":
        return ROLLOUTS, "rolloutId", ROLLOUT_MEDIA
    return None


def body_of(row):
    """Today's row's email body, or None."""
    return next((row[f] for f in BODY_FIELDS if isinstance(row.get(f), str) and row[f].strip()), None)


def to_v3(row):
    """Today's announcement row -> (table, key attribute, V3 item, body HTML or None).

    The body is left out of the item: the caller writes it to S3 and puts its
    key in emailBodyKey. A template's status ACTIVE is V3's PUBLISHED.
    """
    aid = str(row["announcementId"])
    kind = row.get("kind") or kind_of(aid)
    found = table_of(aid) if kind_of(aid) == kind else None
    if not found:
        raise ValueError(f"announcement {aid} is neither a template (ANC-) nor a roll-out (ANR-)")
    table, key, _ = found
    renames = TEMPLATE_RENAMES if kind == "TEMPLATE" else ROLLOUT_RENAMES
    drop = {"kind", "announcementId", *BODY_FIELDS}
    item = {renames.get(k, k): v for k, v in row.items() if k not in drop}
    item[key] = aid
    if "updatedAt" in item:
        item["modifiedAt"] = item.pop("updatedAt")
    if kind == "TEMPLATE" and item.get("status") in (None, "ACTIVE"):
        item["status"] = "PUBLISHED"
    return table, key, item, body_of(row)


def to_legacy(table, item, body=None):
    """A V3 template or roll-out -> today's row (body: its HTML, when read)."""
    if table == TEMPLATES:
        renames, key, kind = TEMPLATE_RENAMES, "templateId", "TEMPLATE"
    elif table == ROLLOUTS:
        renames, key, kind = ROLLOUT_RENAMES, "rolloutId", "ROLLOUT"
    else:
        raise ValueError(f"not an announcement table: {table}")
    back = {}
    for old, new in renames.items():
        back.setdefault(new, []).append(old)
    row = {}
    for k, v in item.items():
        if k in V3_ONLY or k == key:
            continue
        for name in back.get(k, [k]):
            row[name] = v
    row["announcementId"] = item[key]
    row["kind"] = kind
    if item.get("modifiedAt") and "updatedAt" not in row:
        row["updatedAt"] = item["modifiedAt"]
    if kind == "TEMPLATE":
        row.setdefault("announcementScenarioId", item[key])
        if row.get("status") == "PUBLISHED":
            row["status"] = "ACTIVE"
    if body is not None:
        row["announcementEmailBody"] = body
    return row


def legacy_names(table, names):
    """Today's attribute names -> V3's, for an update of named attributes."""
    renames = TEMPLATE_RENAMES if table == TEMPLATES else ROLLOUT_RENAMES
    return {name: ("modifiedAt" if name == "updatedAt" else renames.get(name, name)) for name in names}


# --- one person's row ------------------------------------------------------------

def recipient_id_of(email):
    """A stable recipientId for a row that has none (written in V3): today's
    screens and SES tags carry one. Never the email itself."""
    return "r-" + hashlib.sha256(str(email).strip().lower().encode("utf-8")).hexdigest()[:20]


def outcome_to_legacy(item):
    """A V3 announcement-outcome row -> today's recipients row."""
    row = {k: v for k, v in item.items()
           if k not in V3_ONLY and k not in ("rolloutId", "legacyRecipientId")
           and not (k in OUTCOME_FLAGS and v in ("YES", "NO"))}
    row["kind"] = "ANNOUNCEMENT"
    row["campaignId"] = item["rolloutId"]
    row["recipientId"] = item.get("recipientId") or item.get("legacyRecipientId") or recipient_id_of(
        item.get("recipientEmail", ""))
    if item.get("modifiedAt") and "updatedAt" not in row:
        row["updatedAt"] = item["modifiedAt"]
    return row


def outcome_from_legacy(row):
    """Today's recipients row for an announcement -> a V3 announcement-outcome row."""
    email = str(row.get("recipientEmail") or "").strip().lower()
    if not email:
        raise ValueError("no recipientEmail")
    item = {k: v for k, v in row.items() if k not in ("kind", "campaignId", "recipientEmail")}
    item["rolloutId"] = str(row["campaignId"])
    item["recipientEmail"] = email
    if "updatedAt" in item:
        item["modifiedAt"] = item.pop("updatedAt")
    return item
