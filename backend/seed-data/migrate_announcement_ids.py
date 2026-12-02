#!/usr/bin/env python3
"""
Renumber the announcement templates from ANC-00N to ANT-0000N.

Templates (kind TEMPLATE, the gallery: what Scenarios are to campaigns) are
now ANT-00001 and roll-outs ANC-00001 (reference-api ANNOUNCEMENT_KINDS).
Templates saved before were ANC-001, ANC-002, ...; this gives each the same
number as ANT-0000N: ANC-003 becomes ANT-00003.

announcementId is the table's key, which DynamoDB can't change, so each
template is written again under its new id (announcementScenarioId too) and
the old row is deleted. Roll-outs that name the old id as their template
(announcementScenarioId) are pointed at the new one. Roll-outs keep their own
ids (old ones are ANR-00N). Nothing is written without --write; re-running
finds nothing left to do.

Usage:
    python migrate_announcement_ids.py                      # dry run
    AWS_PROFILE=vshield python migrate_announcement_ids.py --write
"""
import argparse
import re

REGION = "ap-south-1"
TABLE = "security-awareness-poc-announcements"
OLD = re.compile(r"^ANC-(\d+)$")


def new_id(old):
    """"ANC-003" -> "ANT-00003"; None when it isn't an old template id."""
    m = OLD.match(str(old or ""))
    return f"ANT-{int(m.group(1)):05d}" if m else None


def plan(rows):
    """What to do, as (renames, repoints):
    renames   [(old id, new id, the new row)] for each old-numbered template
    repoints  [(roll-out id, old template id, new template id)]
    A template whose new id is already taken is left alone, never
    overwritten: `clashes` reports it."""
    taken = {r.get("announcementId") for r in rows}
    renames, mapping = [], {}
    for row in rows:
        old = row.get("announcementId")
        nid = new_id(old) if row.get("kind") == "TEMPLATE" else None
        if not nid or nid in taken:
            continue
        mapping[old] = nid
        renames.append((old, nid, {**row, "announcementId": nid, "announcementScenarioId": nid}))
    repoints = [
        (r["announcementId"], r["announcementScenarioId"], mapping[r["announcementScenarioId"]])
        for r in rows
        if r.get("kind") == "ROLLOUT" and r.get("announcementScenarioId") in mapping
    ]
    return renames, repoints


def clashes(rows):
    """Old template ids whose ANT- id is already used by another row."""
    taken = {r.get("announcementId") for r in rows}
    return [r["announcementId"] for r in rows
            if r.get("kind") == "TEMPLATE" and (nid := new_id(r.get("announcementId"))) and nid in taken]


def apply(table, renames, repoints):
    """Write the plan: new row first (only if its id is free), then delete
    the old one (only if it is still a template), then repoint roll-outs."""
    for old, _nid, item in renames:
        table.put_item(Item=item, ConditionExpression="attribute_not_exists(announcementId)")
        table.delete_item(Key={"announcementId": old}, ConditionExpression="kind = :t",
                          ExpressionAttributeValues={":t": "TEMPLATE"})
    for rid, old, nid in repoints:
        table.update_item(
            Key={"announcementId": rid},
            UpdateExpression="SET announcementScenarioId = :n",
            ConditionExpression="announcementScenarioId = :o",
            ExpressionAttributeValues={":n": nid, ":o": old},
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--write", action="store_true", help="renumber (default: dry run)")
    parser.add_argument("--table", default=TABLE)
    args = parser.parse_args()

    import boto3  # only when run, so the tests need no AWS

    table = boto3.resource("dynamodb", region_name=REGION).Table(args.table)
    rows, kwargs = [], {}
    while True:
        page = table.scan(**kwargs)
        rows += page.get("Items", [])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    renames, repoints = plan(rows)
    suffix = "" if args.write else " (dry run)"
    for old, nid, item in renames:
        print(f"template {old} -> {nid}: {item.get('announcementScenarioName', '')}{suffix}")
    for rid, old, nid in repoints:
        print(f"roll-out {rid}: template {old} -> {nid}{suffix}")
    for old in clashes(rows):
        print(f"SKIPPED template {old}: {new_id(old)} is already taken; rename it by hand")
    if args.write:
        apply(table, renames, repoints)
    print(f"{len(renames)} template(s), {len(repoints)} roll-out(s) "
          f"{'updated' if args.write else 'to update; run with --write'}")


if __name__ == "__main__":
    main()
