"""v3_training: training content on the V3 tables, in today's shape.

The five training tables keep their names in V3 (training-paths, -videos,
-quizzes, -certificates, -packages; docs/database-v3.md §4), but their rows
change: camelCase columns, a camelCase key (TrainingPathID -> trainingPathId),
a certificate's HTML in S3 (D1), and V3's `status`.

Training rows have no fixed columns: reference-api stores what the screens
send. So the rename can't be a fixed list, and the camelCase rule can't be
undone (TrainingPathName and trainingPathName both become trainingPathName).
Each V3 row therefore records where each column came from: `legacyColumns`,
{V3 name: today's name}. The way back to today's shape is exact, for any
column, including ones the screens add later (decision M26).

Today's `status` is a path's approval state (Pending, Published, Rejected).
It is kept as `approvalStatus`; V3's own `status` is PUBLISHED,
PENDING_APPROVAL, REJECTED or DELETED, for V3's galleries (decision M27).

Pure: no AWS here. copy_convert.py (a single file run in CloudShell) keeps its
own copy of to_v3; backend/tests/test_v3_training.py fails if they differ.
"""

import re

# today's table -> (today's key, V3 key, the HTML column kept in S3, its key attribute, media folder)
KINDS = {
    "training-paths": ("TrainingPathID", "trainingPathId", None, None, ""),
    "training-videos": ("TrainingVideoID", "trainingVideoId", None, None, ""),
    "training-quizzes": ("TrainingQuizID", "trainingQuizId", None, None, ""),
    "training-certificates": ("TrainingCertificateID", "trainingCertificateId", "Certificate(html)", "certificateKey",
                              "certificate-media"),
    "training-packages": ("PackageID", "packageId", None, None, ""),
}
# columns whose V3 name is not the camelCase rule's (the copy's TRAINING_SPECIALS)
SPECIALS = {"Thumbnail(CoverImage)": "coverImageId", "status": "approvalStatus"}
APPROVAL_TO_STATUS = {"Pending": "PENDING_APPROVAL", "Rejected": "REJECTED", "Published": "PUBLISHED"}
LEGACY_COLUMNS = "legacyColumns"
# never carried into V3 (the copy's NEVER_STORED)
NEVER_STORED = frozenset({"ownership", "isShared", "replaces", "coverImageKey", "actor"})


def camel(name):
    """A PascalCase or odd column name in camelCase: HookRate% -> hookRate,
    TrainingPathID -> trainingPathId (the copy script's rule)."""
    cleaned = re.sub(r"[^A-Za-z0-9]", "", name)
    cleaned = re.sub(r"ID$", "Id", cleaned)
    return cleaned[:1].lower() + cleaned[1:]


def v3_name(name):
    return SPECIALS.get(name) or camel(name)


def v3_status(row):
    """V3's status for today's row: DELETED, else the approval it is in."""
    if row.get("deletedAt"):
        return "DELETED"
    return APPROVAL_TO_STATUS.get(str(row.get("status") or ""), "PUBLISHED")


def to_v3(table, row):
    """Today's training row -> (V3 item, HTML or None). The HTML column (a
    certificate's) is left out: the caller writes it to S3 and puts its key in
    certificateKey."""
    key, new_key, html_col, _, _ = KINDS[table]
    item, columns = {}, {}
    for name, value in row.items():
        if name in (key, html_col) or name in NEVER_STORED:
            continue
        new = v3_name(name)
        item[new] = value
        columns[new] = name
    item[new_key] = row[key]
    item["status"] = v3_status(row)
    item[LEGACY_COLUMNS] = columns
    html = row.get(html_col) if html_col and isinstance(row.get(html_col), str) and row[html_col].strip() else None
    return item, html


def to_legacy(table, item, html=None):
    """A V3 training row -> today's row (html: the certificate's, when read).
    Only the columns today's row had (legacyColumns) come back, under their
    own names; V3's bookkeeping does not."""
    key, new_key, html_col, _, _ = KINDS[table]
    columns = item.get(LEGACY_COLUMNS) or {}
    row = {old: item[new] for new, old in columns.items() if new in item}
    row[key] = item[new_key]
    if html_col and html is not None:
        row[html_col] = html
    return row


def update_names(names):
    """Today's column names -> V3's, for an update by name."""
    return {name: v3_name(name) for name in names}
