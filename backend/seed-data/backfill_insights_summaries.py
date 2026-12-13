#!/usr/bin/env python3
"""
Fill the insights-summaries table from the recipients table, once, after the
recipients stream and the insights-summarise Lambda are live
(infra/terraform/insights_summaries.tf, docs/insights-totals.md phase 1b-2).

- Each phishing recipient row gets a slim copy (the fields Insights reads,
  never the tracking token or anything typed). Announcement roll-out rows
  are skipped.
- Only MISSING summaries are written (a conditional put): a summary the
  stream already wrote is newer than this scan's copy and is kept.
- At the end it writes the "#backfill" marker. Until that marker exists the
  insights-builder keeps reading the recipients table, so Insights is never
  built from a half-filled table.
- Safe to run again (it creates only what is missing). Nothing is written
  without --write.
- --v3 rebuilds them from the V3 campaign-outcome table instead, at the
  campaigns switch (docs/runbooks/v3-campaigns-switch.md, M36): each summary
  keyed campaignId#email (V3's own key), and every summary keyed today's way
  (campaignId#recipientId) deleted. Delete the "#backfill" marker before the
  switch, so Insights reads the results table until this has finished.

Usage:
    python backfill_insights_summaries.py                      # dry run
    AWS_PROFILE=vshield python backfill_insights_summaries.py --write
    AWS_PROFILE=vshield python backfill_insights_summaries.py --v3 \
        --recipients-table security-awareness-poc-v3-campaign-outcome --write
"""
import argparse
from datetime import UTC, datetime

REGION = "ap-south-1"
RECIPIENTS_TABLE = "security-awareness-poc-recipients"
SUMMARIES_TABLE = "security-awareness-poc-insights-summaries"
READY_KEY = "#backfill"
# Must match insights-api's SUMMARY_FIELDS (a test checks).
FIELDS = ("campaignId", "recipientId", "recipientEmail", "department", "sentAt", "createdAt",
          "sendStatus", "deliveredAt", "openedAt", "clickedAt", "compromisedAt", "reportedAt",
          "trainingAssignmentId")


def key_of(row, v3=False):
    """insights-api's summary_key_of: by recipientId today, by email in V3."""
    if v3:
        return f"{row['campaignId']}#{str(row['recipientEmail']).strip().lower()}"
    return f"{row['campaignId']}#{row['recipientId']}"


def summary_of(row, v3=False):
    """insights-api's summary_of: the slim copy, or None for a row Insights never reads."""
    if row.get("kind") == "ANNOUNCEMENT" or row.get("expiresAt") is not None:
        return None
    if not (row.get("campaignId") and row.get("recipientId") and row.get("recipientEmail")):
        return None
    item = {f: row[f] for f in FIELDS if row.get(f) not in (None, "")}
    item["k"] = key_of(row, v3)
    return item


def prune(summaries, write=False):
    """V3: delete every summary not keyed V3's way (today's campaignId#recipientId);
    returns how many there were."""
    stale, start = [], None
    while True:
        page = summaries.scan(**({"ExclusiveStartKey": start} if start else {}))
        for row in page.get("Items", []):
            if row["k"] == READY_KEY:
                continue
            if not (row.get("campaignId") and row.get("recipientEmail")) or row["k"] != key_of(row, v3=True):
                stale.append(row["k"])
        start = page.get("LastEvaluatedKey")
        if not start:
            break
    if write:
        with summaries.batch_writer() as batch:
            for k in stale:
                batch.delete_item(Key={"k": k})
    return len(stale)


def missing(*tables):
    """The names of the tables that do not exist (or are not ready) yet."""
    from botocore.exceptions import ClientError

    out = []
    for table in tables:
        try:
            if table.table_status != "ACTIVE":
                out.append(f"{table.name} ({table.table_status})")
        except ClientError as e:
            if e.response["Error"]["Code"] != "ResourceNotFoundException":
                raise
            out.append(table.name)
    return out


def run(recipients, summaries, write=False, v3=False):
    """Copy every missing summary; returns the counts. With v3, `recipients`
    is V3's campaign-outcome table and today's summaries are pruned first."""
    from botocore.exceptions import ClientError

    counts = {"rows": 0, "created": 0, "kept": 0}
    if v3:
        if write and "Item" in summaries.get_item(Key={"k": READY_KEY}):
            raise SystemExit("The \"#backfill\" marker is still there, so Insights is reading the summaries. "
                             "Delete it first (docs/runbooks/v3-campaigns-switch.md). Nothing was written.")
        counts["pruned"] = prune(summaries, write=write)
    start = None
    while True:
        page = recipients.scan(**({"ExclusiveStartKey": start} if start else {}))
        for row in page.get("Items", []):
            item = summary_of(row, v3=v3)
            if item is None:
                continue
            counts["rows"] += 1
            if not write:
                continue
            try:
                summaries.put_item(Item=item, ConditionExpression="attribute_not_exists(k)")
                counts["created"] += 1
            except ClientError as e:
                if e.response["Error"]["Code"] != "ConditionalCheckFailedException":
                    raise
                counts["kept"] += 1  # the stream wrote a newer copy
        start = page.get("LastEvaluatedKey")
        if not start:
            break
    if write:
        summaries.put_item(Item={"k": READY_KEY, "at": datetime.now(UTC).isoformat(), "rows": counts["rows"]})
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--write", action="store_true", help="write the summaries (default: dry run)")
    parser.add_argument("--recipients-table", default=RECIPIENTS_TABLE)
    parser.add_argument("--summaries-table", default=SUMMARIES_TABLE)
    parser.add_argument("--v3", action="store_true",
                        help="rebuild from V3 campaign-outcome (--recipients-table names it), keyed by email")
    args = parser.parse_args()

    import boto3  # only when run, so the tests need no AWS

    db = boto3.resource("dynamodb", region_name=REGION)
    recipients, summaries = db.Table(args.recipients_table), db.Table(args.summaries_table)
    absent = missing(recipients, summaries)
    if absent:
        raise SystemExit(
            f"Not found in {REGION}: {', '.join(absent)}.\n"
            "The summaries table is created by Terraform (infra/terraform/insights_summaries.tf): "
            "run the Terraform workflow's plan and apply on main, wait for the table to be ACTIVE, "
            "then run this again. Nothing was written.")
    counts = run(recipients, summaries, write=args.write, v3=args.v3)
    pruned = f", {counts['pruned']} summaries keyed today's way would go" if args.v3 else ""
    print(counts if args.write else f"dry run: {counts['rows']} rows would get a summary{pruned} (use --write)")


if __name__ == "__main__":
    main()
