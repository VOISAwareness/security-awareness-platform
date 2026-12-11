"""Dry-run report: what in today's tables would not convert cleanly to V3.

docs/database-v3-migration.md, G5. Read-only: it only lists tables and scans
them (a maintenance job, the one place a scan is fine), and never writes.
Run it against the sandbox with read-only credentials before the copy script
is finished, so data surprises are found now, not during the cut-over.

    python backend/migration/dry_run_report.py --table-prefix security-awareness-poc \\
        --old-domain d36tp8wb28b0en.cloudfront.net --out report

writes report.json (every finding, for tools) and report.md (a summary for
people), and prints the summary.

What it checks, per table: row count and largest row; PascalCase columns
(V3 renames them); HTML-looking columns and their size (V3 moves HTML to
S3); rows still holding an old address (sandbox CloudFront or execute-api);
IDs that don't fit their prefix; counters behind the highest ID; required
fields; references to records that don't exist; and keys that would collide
once V3 changes them (people keyed by email, results keyed by campaign and
email).

Privacy: the report holds table and column names, record IDs and counts.
It never holds an email address or any content. Keep it out of git anyway:
record IDs and counts are still the company's data.

Each finding has a level:
  blocker  the copy would fail or two people would become one; fix before the copy
           (results the copy skips or merges on purpose are "fix": M1-M3 in
           docs/database-v3-migration-decisions.md)
  fix      the copy needs a rule for it (rename, move to S3, rewrite)
  info     worth knowing; nothing to do
"""

import argparse
import hashlib
import json
import os
import re
import sys
from collections import Counter, defaultdict

import boto3
from boto3.dynamodb.types import Binary, TypeDeserializer

HTML_RE = re.compile(r"<\s*(!doctype|html|body|div|p|table|span|a|img|h[1-6])\b", re.I)
# No leading [a-z0-9-]+ here: on a long unbroken string (a 100 KB column) it
# is quadratic. The suffixes alone identify the addresses.
ADDRESS_RE = re.compile(r"\.cloudfront\.net|\.execute-api\.[a-z0-9-]+\.amazonaws\.com", re.I)
BIG_ROW = 100 * 1024

# Today's tables: key attributes, the ID prefixes their keys use, required
# fields (any one of each tuple), and the V3 table they become.
TABLES = {
    "scenarios": {"key": ["scenarioId"], "prefixes": ["SC"], "required": [("scenarioName",)],
                  "v3": "scenarios"},
    "landing-pages": {"key": ["LandingPageID"], "prefixes": ["LP"], "required": [("LandingPageName",)],
                      "v3": "landing-page-catalogue"},
    "campaigns": {"key": ["campaignId"], "required": [("campaignTitle", "campaignName", "CampaignTitle")],
                  "v3": "campaigns"},
    "announcements": {"key": ["announcementId"], "prefixes": ["ANC", "ANR"], "required": [("kind",)],
                      "v3": "announcement-templates / announcement-rollout"},
    "recipients": {"key": ["campaignId", "recipientId"], "required": [("recipientEmail",)],
                   "v3": "campaign-outcome / announcement-outcome"},
    "events": {"key": ["campaignId", "eventId"], "v3": "events"},
    "users": {"key": ["UserID"], "required": [("UserEMailID",)], "v3": "master-user-database"},
    "user-lists": {"key": ["userListId"], "v3": "userlists-data"},
    "user-list-members": {"key": ["userListId", "email"], "v3": "userlists-recipient-wise"},
    "sender-identities": {"key": ["id"], "required": [("email",)], "v3": "sender-identities"},
    "gamification-rules": {"key": ["EventOperation"], "v3": "gamification-rules"},
    "training-paths": {"key": ["TrainingPathID"], "v3": "training-paths"},
    "training-videos": {"key": ["TrainingVideoID"], "v3": "training-videos"},
    "training-quizzes": {"key": ["TrainingQuizID"], "v3": "training-quizzes"},
    "training-certificates": {"key": ["TrainingCertificateID"], "v3": "training-certificates"},
    "training-packages": {"key": ["PackageID"], "v3": "training-packages"},
    "training-assignments": {"key": ["owner", "assignmentId"], "v3": "training-assignments"},
    "points-ledger": {"key": ["owner", "entryId"], "v3": "points-ledger"},
    "scenario-drafts": {"key": ["owner", "draftId"], "prefixes": ["SD", "LD"],
                        "v3": "DRAFT rows in scenarios / landing-page-catalogue"},
    "settings": {"key": ["settingId"], "v3": "settings"},
    "notification-reads": {"key": ["owner"], "v3": "notification-reads"},
    "campaigns-catalog": {"key": ["campaignId"], "v3": None},
    "insights-summaries": {"key": ["k"], "v3": "rebuilt"},
    "stats-daily": {"key": ["scope", "day"], "v3": "rebuilt"},
    "people-snapshots": {"key": ["snapshotDay", "owner"], "v3": "rebuilt"},
}


def mask(value):
    """An ID with any email in it replaced by a short hash ("owner#3fa9c1"):
    several tables are keyed by a person's email, and the report must never
    hold one. The same email always gives the same hash, so findings can
    still be matched up."""
    return "/".join(
        "email#" + hashlib.sha256(part.strip().lower().encode()).hexdigest()[:6] if "@" in part else part
        for part in str(value).split("/"))


def finding(level, table, check, message, ids=None, count=None):
    out = {"level": level, "table": table, "check": check, "message": message}
    if ids is not None:
        out["ids"] = sorted(mask(i) for i in ids)[:50]
        out["count"] = len(ids) if count is None else count
    elif count is not None:
        out["count"] = count
    return out


def scan_all(client, table_name):
    """Every row of one table (read-only)."""
    rows, kwargs = [], {"TableName": table_name}
    deser = TypeDeserializer()
    while True:
        resp = client.scan(**kwargs)
        rows.extend({k: deser.deserialize(v) for k, v in item.items()} for item in resp.get("Items", []))
        if not resp.get("LastEvaluatedKey"):
            return rows
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]


def row_id(row, keys):
    return "/".join(str(row.get(k, "?")) for k in keys)


def id_number(value, prefix):
    m = re.fullmatch(rf"{re.escape(prefix)}-(\d+)", str(value or ""))
    return int(m.group(1)) if m else None


def _json_default(value):
    """json.dumps for DynamoDB values: a binary column comes back as a boto3
    Binary (its str() is bytes, which json can't take), sets and Decimals as
    themselves. Only the size matters here, so any stand-in will do."""
    if isinstance(value, Binary):
        return "b" * len(value.value)
    if isinstance(value, bytes | bytearray):
        return "b" * len(value)
    if isinstance(value, set | frozenset):
        return sorted(value, key=str)
    return str(value)


def size_of(row):
    return len(json.dumps(row, default=_json_default).encode("utf-8"))


def generic_checks(name, rows, spec, old_domain):
    out = []
    keys = spec["key"]
    if not rows:
        return [finding("info", name, "rows", "Empty table", count=0)]
    sizes = [size_of(r) for r in rows]
    out.append(finding("info", name, "rows", f"{len(rows)} rows; largest about {max(sizes) // 1024} KB",
                       count=len(rows)))
    big = [row_id(r, keys) for r, s in zip(rows, sizes, strict=True) if s > BIG_ROW]
    if big:
        out.append(finding("fix", name, "big_rows", f"Rows over {BIG_ROW // 1024} KB (HTML to S3 shrinks them)", big))

    attrs = Counter(a for r in rows for a in r)
    pascal = sorted(a for a in attrs if a[:1].isupper())
    if pascal and spec.get("v3"):
        out.append(finding("fix", name, "pascal_case", "PascalCase columns to rename: " + ", ".join(pascal),
                           count=len(pascal)))

    html_cols = defaultdict(lambda: [0, 0])
    for r in rows:
        for a, v in r.items():
            if isinstance(v, str) and len(v) > 40 and HTML_RE.search(v):
                html_cols[a][0] += 1
                html_cols[a][1] += len(v.encode("utf-8"))
    for a, (n, total) in sorted(html_cols.items()):
        if spec.get("v3"):
            out.append(finding("fix", name, "html_to_s3",
                               f"Column {a} holds HTML in {n} rows ({total // 1024} KB): moves to S3", count=n))

    pattern = re.compile(re.escape(old_domain), re.I) if old_domain else ADDRESS_RE
    with_address = [row_id(r, keys) for r in rows
                    if any(isinstance(v, str) and pattern.search(v) for v in r.values())]
    if with_address and spec.get("v3"):
        out.append(finding("fix", name, "old_address",
                           "Rows holding an old CloudFront or API address: rewrite in the copy", with_address))

    missing_key = [i for i, r in enumerate(rows) if any(r.get(k) in (None, "") for k in keys)]
    if missing_key:
        out.append(finding("blocker", name, "missing_key", "Rows without their key", count=len(missing_key)))

    prefixes = spec.get("prefixes")
    if prefixes:
        odd = [row_id(r, keys) for r in rows
               if not any(id_number(r.get(keys[-1]), p) is not None or str(r.get(keys[-1], "")).startswith(p + "-")
                          for p in prefixes)]
        if odd:
            note = " (the copy skips them: test entries)" if name in ("scenarios", "landing-pages") else ""
            out.append(finding("fix", name, "odd_ids",
                               f"IDs that don't start with {' or '.join(prefixes)}-{note}", odd))

    for options in spec.get("required", []):
        lacking = [row_id(r, keys) for r in rows if not any(str(r.get(o) or "").strip() for o in options)]
        if lacking:
            note = " (the copy skips them)" if name == "recipients" else ""
            out.append(finding("blocker" if name == "users" else "fix", name, "required",
                               f"Rows without {' or '.join(options)}{note}", lacking))
    return out


def counters(tables):
    """Each ID counter must be at or past the highest ID of its prefix."""
    out = []
    settings = {r.get("settingId"): r for r in tables.get("settings", [])}
    for name, prefix, key in (("scenarios", "SC", "scenarioId"), ("landing-pages", "LP", "LandingPageID"),
                              ("announcements", "ANC", "announcementId"),
                              ("announcements", "ANR", "announcementId")):
        numbers = [n for r in tables.get(name, []) if (n := id_number(r.get(key), prefix)) is not None]
        if not numbers:
            continue
        counter = settings.get(f"counter#{prefix}")
        highest = max(numbers)
        if counter is None:
            out.append(finding("fix", "settings", "counter",
                               f"No counter for {prefix}; the copy must set it to at least {highest}", count=highest))
        elif int(counter.get("n", 0)) < highest:
            out.append(finding("blocker", "settings", "counter",
                               f"counter#{prefix} is {int(counter.get('n', 0))}, behind the highest ID {highest}: "
                               "new IDs would collide", count=highest))
    return out


def references(tables):
    out = []
    ids = {
        "scenarios": {r.get("scenarioId") for r in tables.get("scenarios", [])},
        "landing-pages": {r.get("LandingPageID") for r in tables.get("landing-pages", [])},
        "campaigns": {r.get("campaignId") for r in tables.get("campaigns", [])},
        "announcements": {r.get("announcementId") for r in tables.get("announcements", [])},
        "user-lists": {r.get("userListId") for r in tables.get("user-lists", [])},
        "training-paths": {r.get("TrainingPathID") for r in tables.get("training-paths", [])},
    }

    def check(table, keys, fields, targets, level="fix"):
        if table not in tables:
            return
        known = set().union(*(ids[t] for t in targets if t in tables))
        if not any(t in tables for t in targets):
            return
        broken = []
        for r in tables[table]:
            value = next((r.get(f) for f in fields if r.get(f)), None)
            if value and value not in known:
                broken.append(row_id(r, keys))
        if broken:
            note = " (the copy skips them)" if table == "recipients" else ""
            out.append(finding(level, table, "reference",
                               f"{' / '.join(fields)} points at a record not in {' or '.join(targets)}{note}", broken))

    check("scenarios", ["scenarioId"], ["landingPageId"], ["landing-pages"])
    check("campaigns", ["campaignId"], ["scenarioId", "ScenarioID"], ["scenarios"], level="info")
    check("recipients", ["campaignId", "recipientId"], ["campaignId"], ["campaigns", "announcements"])
    check("events", ["campaignId", "eventId"], ["campaignId"], ["campaigns", "announcements"])
    check("user-list-members", ["userListId", "email"], ["userListId"], ["user-lists"])
    check("training-assignments", ["owner", "assignmentId"], ["TrainingPathID"], ["training-paths"])
    return out


def collisions(tables):
    """Keys V3 changes: two rows must not become one."""
    out = []
    users = tables.get("users", [])
    by_email = defaultdict(list)
    for r in users:
        email = str(r.get("UserEMailID") or "").strip().lower()
        if email:
            by_email[email].append(r.get("UserID"))
    dupes = [uid for group in by_email.values() if len(group) > 1 for uid in group]
    if dupes:
        out.append(finding("blocker", "users", "collision",
                           "People sharing one email (V3 keys people by email): merge before the copy", dupes))

    seen = defaultdict(int)
    for r in tables.get("recipients", []):
        email = str(r.get("recipientEmail") or "").strip().lower()
        if email:
            seen[(r.get("campaignId"), email)] += 1
    per_campaign = Counter(c for (c, _), n in seen.items() if n > 1)
    if per_campaign:
        out.append(finding("fix", "recipients", "collision",
                           "Campaigns with the same person twice (V3 keys results by campaign and email): "
                           "the copy keeps the row that got furthest",
                           list(per_campaign), count=sum(per_campaign.values())))
    return out


def kinds(tables):
    out = []
    odd = [r.get("announcementId") for r in tables.get("announcements", [])
           if not ((r.get("kind") == "TEMPLATE" and str(r.get("announcementId", "")).startswith("ANC-"))
                   or (r.get("kind") == "ROLLOUT" and str(r.get("announcementId", "")).startswith("ANR-")))]
    if odd:
        out.append(finding("fix", "announcements", "kind",
                           "Rows whose kind doesn't match their ID (ANC- templates, ANR- roll-outs)", odd))
    drafts = Counter(str(r.get("draftId", ""))[:3] for r in tables.get("scenario-drafts", []))
    if drafts:
        owners = len({r.get("owner") for r in tables.get("scenario-drafts", [])})
        out.append(finding("info", "scenario-drafts", "drafts",
                           f"{drafts.get('SD-', 0)} scenario and {drafts.get('LD-', 0)} landing page drafts "
                           f"from {owners} people become DRAFT rows", count=sum(drafts.values())))
    return out


def build_report(tables, old_domain=None):
    findings = []
    for name, rows in tables.items():
        findings += generic_checks(name, rows, TABLES[name], old_domain)
        if TABLES[name]["v3"] is None:
            findings.append(finding("info", name, "dropped", "Not copied to V3 (decision D6)", count=len(rows)))
    findings += counters(tables) + references(tables) + collisions(tables) + kinds(tables)
    order = {"blocker": 0, "fix": 1, "info": 2}
    findings.sort(key=lambda f: (order[f["level"]], f["table"], f["check"]))
    totals = Counter(f["level"] for f in findings)
    return {"tables": {n: len(r) for n, r in tables.items()}, "totals": dict(totals), "findings": findings}


def markdown(report):
    t = report["totals"]
    lines = ["# V3 dry-run report", "",
             f"{t.get('blocker', 0)} blockers, {t.get('fix', 0)} to fix in the copy, {t.get('info', 0)} for information.",
             "", "| Level | Table | Check | Finding | Count | Example IDs |", "|---|---|---|---|---|---|"]
    for f in report["findings"]:
        examples = ", ".join(f.get("ids", [])[:5])
        lines.append(f"| {f['level']} | {f['table']} | {f['check']} | {f['message']} | {f.get('count', '')} | {examples} |")
    return "\n".join(lines) + "\n"


def read_tables(client, prefix):
    """Today's tables that exist under the prefix -> {short name: rows}."""
    names, kwargs = [], {}
    while True:
        resp = client.list_tables(**kwargs)
        names += resp.get("TableNames", [])
        if not resp.get("LastEvaluatedTableName"):
            break
        kwargs["ExclusiveStartTableName"] = resp["LastEvaluatedTableName"]
    out = {}
    for short in TABLES:
        full = f"{prefix}-{short}"
        if full in names:
            out[short] = scan_all(client, full)
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--table-prefix", required=True)
    parser.add_argument("--old-domain", help="the sandbox's CloudFront domain; default: any cloudfront/execute-api address")
    parser.add_argument("--region", default=os.environ.get("AWS_REGION", "ap-south-1"))
    parser.add_argument("--endpoint", help="a DynamoDB endpoint (e.g. DynamoDB Local), for trying it out")
    parser.add_argument("--out", default="v3-dry-run", help="writes <out>.json and <out>.md")
    args = parser.parse_args(argv)
    client = boto3.client("dynamodb", region_name=args.region, endpoint_url=args.endpoint)
    report = build_report(read_tables(client, args.table_prefix), args.old_domain)
    with open(f"{args.out}.json", "w") as fh:
        json.dump(report, fh, indent=1, default=str)
    text = markdown(report)
    with open(f"{args.out}.md", "w") as fh:
        fh.write(text)
    sys.stdout.write(text)
    return 1 if report["totals"].get("blocker") else 0


if __name__ == "__main__":
    sys.exit(main())
