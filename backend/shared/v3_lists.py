"""v3_lists: user lists, their members and the sender addresses on the V3
tables, in today's shape (decision M29).

  user-lists         -> userlists-data            keyed by userListId, as today
  user-list-members  -> userlists-recipient-wise  keyed by (userListId, email), as today
  sender-identities  -> sender-identities         id -> senderIdentityId

A list row and a sender row hold whatever the screens send (PUT merges the
body), so, as for training (M26), each V3 row records where each column came
from: legacyColumns, {V3 name: today's name}. The way back is exact for any
column. A member row has a fixed shape (recipient-ingest's member_of) whose
names are already V3's, so it maps one to one; only the copy's who-and-when
bookkeeping is left out on the way back.

A list's V3 recordStatus (ACTIVE, or DELETED for a soft-deleted one) sits
beside today's `status` (UPLOADING, PROCESSING, READY, FAILED), which keeps
its name. A sender's email is kept as typed: SES knows the address that way.

Pure: no AWS here. copy_convert.py (a single file run in CloudShell) keeps its
own copy of the mapping; backend/tests/test_v3_lists.py fails if they differ.
"""

import re

LISTS, MEMBERS, SENDERS = "user-lists", "user-list-members", "sender-identities"
# today's table -> (today's key, V3 key, V3 table)
KINDS = {
    LISTS: ("userListId", "userListId", "userlists-data"),
    SENDERS: ("id", "senderIdentityId", "sender-identities"),
}
V3_TABLES = {LISTS: "userlists-data", MEMBERS: "userlists-recipient-wise", SENDERS: "sender-identities"}
LEGACY_COLUMNS = "legacyColumns"
# never carried into V3 (the copy's NEVER_STORED)
NEVER_STORED = frozenset({"ownership", "isShared", "replaces", "coverImageKey", "actor"})
# what the copy adds to every row (block_a); not part of today's row
BOOKKEEPING = frozenset({"createdAt", "modifiedAt", "createdBy", "modifiedBy", "version", "schemaVersion", "migratedAt"})


def camel(name):
    """The copy script's camelCase rule: HookRate% -> hookRate, TrainingPathID -> trainingPathId."""
    cleaned = re.sub(r"[^A-Za-z0-9]", "", name)
    cleaned = re.sub(r"ID$", "Id", cleaned)
    return cleaned[:1].lower() + cleaned[1:]


def record_status(row):
    return "DELETED" if row.get("deletedAt") else "ACTIVE"


def to_v3(table, row):
    """Today's list or sender row -> the V3 item (with legacyColumns)."""
    key, new_key, _ = KINDS[table]
    item, columns = {}, {}
    for name, value in row.items():
        if name == key or name in NEVER_STORED:
            continue
        new = camel(name)
        item[new] = value
        columns[new] = name
    item[new_key] = row[key]
    if table == LISTS:
        item["recordStatus"] = record_status(row)
    item[LEGACY_COLUMNS] = columns
    return item


def to_legacy(table, item):
    """A V3 list or sender -> today's row: only the columns today's row had,
    under their own names, and today's key."""
    key, new_key, _ = KINDS[table]
    columns = item.get(LEGACY_COLUMNS) or {}
    row = {old: item[new] for new, old in columns.items() if new in item}
    row[key] = item[new_key]
    return row


def update_names(names):
    """Today's column names -> V3's, for an update by name."""
    return {name: camel(name) for name in names}


def member_to_legacy(item):
    """A V3 member -> today's row (the copy's bookkeeping left out)."""
    return {k: v for k, v in item.items() if k not in BOOKKEEPING}
