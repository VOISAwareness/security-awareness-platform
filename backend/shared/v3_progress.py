"""v3_progress: training assignments, the points ledger and the gamification
rules on the V3 tables, in today's shape (decisions M31, M32).

Assignments and ledger rows (M31) have a fixed shape whose names are already
V3's but for the keys: `owner` is `userEmail`, and an assignment's
`TrainingPathID` is `trainingPathId` (the key of V3's path-assignedAt-index).
A V3 row is today's row with those renamed, and `version` (with
`schemaVersion` and `migratedAt` from the copy), which the way back leaves out.
Every V3 write by the app moves `version` on, so a copy re-run after the flip
never overwrites a live row (M8).

The rules (M32): today one row per event ({EventOperation, PointsAssigned,
LastModifiedOn, ModifiedBy}); V3 one DEFAULT row with each event's points as
a camelCase column, and `legacyRules`, {column: today's row without its
points}, so today's rows come back exactly.

Pure: no AWS here. copy_convert.py keeps its own copy of the mapping;
backend/tests/test_v3_progress.py fails if they differ.
"""

import re

ASSIGNMENTS, LEDGER, RULES = "training-assignments", "points-ledger", "gamification-rules"
# today's table -> {today's name: V3 name} (keys only; everything else keeps its name)
RENAMES = {
    ASSIGNMENTS: {"owner": "userEmail", "TrainingPathID": "trainingPathId"},
    LEDGER: {"owner": "userEmail"},
}
SECOND_KEY = {ASSIGNMENTS: "assignmentId", LEDGER: "entryId"}
# V3's own fields on these rows; not part of today's row
BOOKKEEPING = frozenset({"version", "schemaVersion", "migratedAt"})
DEFAULT_SCOPE = "DEFAULT"
LEGACY_RULES = "legacyRules"
RULE_FIELDS = frozenset({"scopeId", "scopeType", "isLocked", LEGACY_RULES, "createdAt", "modifiedAt", "createdBy",
                         "modifiedBy", *BOOKKEEPING})


def with_version(expression, placeholder=":vOne"):
    """An update expression that also moves `version` on: into its ADD clause
    wherever that clause sits (SET, REMOVE, ADD and DELETE may come in any
    order), or as a new ADD clause."""
    match = re.search(r"\bADD\b", expression)
    if not match:
        return f"{expression} ADD version {placeholder}"
    rest = expression[match.end():]
    nxt = re.search(r"\b(SET|REMOVE|DELETE)\b", rest)
    cut = match.end() + (nxt.start() if nxt else len(rest))
    head, tail = expression[:cut].rstrip(), expression[cut:]
    return f"{head}, version {placeholder}" + (f" {tail.lstrip()}" if tail.strip() else "")


def camel(name):
    """The copy script's camelCase rule: Opened -> opened, TrainingPathID -> trainingPathId."""
    cleaned = re.sub(r"[^A-Za-z0-9]", "", name)
    cleaned = re.sub(r"ID$", "Id", cleaned)
    return cleaned[:1].lower() + cleaned[1:]


# --- assignments and the ledger -------------------------------------------------------

def to_v3(table, row):
    """Today's assignment or ledger row -> the V3 item (no version: the writer sets it)."""
    renames = RENAMES[table]
    item = {renames.get(k, k): v for k, v in row.items()}
    if "userEmail" in item:
        item["userEmail"] = str(item["userEmail"]).strip().lower()
    return item


def to_legacy(table, item):
    """A V3 assignment or ledger row -> today's row."""
    back = {v: k for k, v in RENAMES[table].items()}
    return {back.get(k, k): v for k, v in item.items() if k not in BOOKKEEPING}


def key(table, owner, second):
    return {"userEmail": str(owner).strip().lower(), SECOND_KEY[table]: second}


def v3_name(table, name):
    """Today's column name -> V3's, for an expression or a projection."""
    return RENAMES[table].get(name, name)


# --- the rules ------------------------------------------------------------------------

def rules_to_v3(rows):
    """Today's rule rows -> the V3 DEFAULT row's events: {column: points} and
    legacyRules. A row whose points are not a whole number is left out."""
    points, legacy = {}, {}
    for row in rows:
        name = str(row.get("EventOperation") or "")
        try:
            value = int(row.get("PointsAssigned"))
        except (TypeError, ValueError):
            continue
        column = camel(name)
        points[column] = value
        legacy[column] = {k: v for k, v in row.items() if k != "PointsAssigned"}
    return points, legacy


def rules_to_legacy(item):
    """The V3 DEFAULT row -> today's rule rows."""
    rows = []
    for column, rest in ((item or {}).get(LEGACY_RULES) or {}).items():
        if column in item:
            rows.append({**rest, "PointsAssigned": item[column]})
    return rows


def rule_column(item, event_operation):
    """The DEFAULT row's column for today's EventOperation, or None."""
    for column, rest in ((item or {}).get(LEGACY_RULES) or {}).items():
        if rest.get("EventOperation") == event_operation:
            return column
    return None
