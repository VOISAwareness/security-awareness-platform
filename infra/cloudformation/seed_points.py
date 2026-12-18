#!/usr/bin/env python3
"""Gives a new account's Gamification Engine its starting points: what each
action is worth until someone changes them, and so what every new campaign
copies as its own points (campaigns-api).

    python3 seed_points.py            # shows what it would write; writes nothing
    python3 seed_points.py --write    # writes them, only if the account has none yet

Run it once in CloudShell, in the account and region of the stack. It never
overwrites points that are already there. The row is the V3 gamification-rules
DEFAULT row (shared/v3_progress.starting_rules_item; a test keeps the two equal).
"""
import argparse
import re
import sys
from datetime import UTC, datetime

TABLE = "gamification-rules"
# the platform's starting values (shared/v3_progress.STARTING_POINTS)
STARTING_POINTS = {"Opened": 0, "Clicked": -30, "Compromised": -50, "Reported": 80, "Trained": 30, "Evaluated": 30}


def camel(name):
    """Opened -> opened (shared/v3_progress.camel)."""
    cleaned = re.sub(r"[^A-Za-z0-9]", "", name)
    cleaned = re.sub(r"ID$", "Id", cleaned)
    return cleaned[:1].lower() + cleaned[1:]


def starting_item(by, at):
    item = {"scopeId": "DEFAULT", "scopeType": "DEFAULT", "isLocked": False, "legacyRules": {}}
    for event, points in STARTING_POINTS.items():
        item[camel(event)] = points
        item["legacyRules"][camel(event)] = {"EventOperation": event, "ModifiedBy": by, "LastModifiedOn": at}
    item.update(createdAt=at, createdBy=by, modifiedAt=at, modifiedBy=by, version=1)
    return item


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--write", action="store_true", help="write the starting points (only if there are none)")
    parser.add_argument("--table", default=TABLE)
    parser.add_argument("--region", default=None, help="default: the CLI's (CloudShell's) region")
    args = parser.parse_args(argv)

    for event, points in STARTING_POINTS.items():
        print(f"  {event:<12} {points:+d}" if points else f"  {event:<12} 0")
    if not args.write:
        print(f"\nDry run: nothing written. --write puts these in {args.table} if it has no points yet.")
        return 0

    import boto3
    from botocore.exceptions import ClientError

    item = starting_item("system:seed", datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"))
    try:
        boto3.resource("dynamodb", region_name=args.region).Table(args.table).put_item(
            Item=item, ConditionExpression="attribute_not_exists(scopeId)")
    except ClientError as e:
        if e.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        print("\nThe Gamification Engine already has points: nothing written.")
        return 0
    print("\nWritten. New campaigns now start with these points; change them in the Gamification Engine.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
