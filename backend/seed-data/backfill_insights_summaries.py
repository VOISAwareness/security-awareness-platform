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

Usage:
    python backfill_insights_summaries.py                      # dry run
    AWS_PROFILE=vshield python backfill_insights_summaries.py --write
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


def summary_of(row):
    """insights-api's summary_of: the slim copy, or None for a row Insights never reads."""
    if row.get("kind") == "ANNOUNCEMENT" or row.get("expiresAt") is not None:
        return None
    if not (row.get("campaignId") and row.get("recipientId") and row.get("recipientEmail")):
        return None
    item = {f: row[f] for f in FIELDS if row.get(f) not in (None, "")}
    item["k"] = f"{row['campaignId']}#{row['recipientId']}"
    return item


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


def run(recipients, summaries, write=False):
    """Copy every missing summary; returns the counts."""
    from botocore.exceptions import ClientError

    counts = {"rows": 0, "created": 0, "kept": 0}
    start = None
    while True:
        page = recipients.scan(**({"ExclusiveStartKey": start} if start else {}))
        for row in page.get("Items", []):
            item = summary_of(row)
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
    counts = run(recipients, summaries, write=args.write)
    print(counts if args.write else f"dry run: {counts['rows']} rows would get a summary (use --write)")


if __name__ == "__main__":
    main()
