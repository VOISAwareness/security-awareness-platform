#!/usr/bin/env python3
"""
Give every users row the three attributes the users table's directory-index
reads (infra/terraform/tables.tf), so the people directory, the recipient
pickers and the login picker can read it one page at a time:

- directory  = "ALL" (the index's one partition: everyone, A to Z)
- nameKey    = lower-case name + "#" + UserID (the sort order; unique)
- searchText = lower-case name, email and department (what search matches)

Rows without them are simply absent from the index, so run this once after
the index is added, and again after anything adds or renames people outside
the app (a seed, an HR/Entra import), until that import sets them itself.
Only rows whose values differ are written. Nothing is written without --write.

Usage:
    python backfill_user_directory.py                      # dry run
    AWS_PROFILE=vshield python backfill_user_directory.py --write
"""
import argparse

REGION = "ap-south-1"
TABLE = "security-awareness-poc-users"
DIRECTORY_KEY = "ALL"


def directory_attrs(row):
    """The directory attributes for one users row (as the index expects)."""
    name = " ".join(str(row.get("UserName") or "").split())
    email = str(row.get("UserEMailID") or "").strip().lower()
    department = " ".join(str(row.get("Department") or "").split())
    sort_name = (name or email).lower()
    return {
        "directory": DIRECTORY_KEY,
        "nameKey": f"{sort_name}#{row['UserID']}",
        "searchText": " ".join(p for p in (name.lower(), email, department.lower()) if p),
    }


def changes(rows):
    """(UserID, attrs) for each row whose directory attributes are missing or stale."""
    out = []
    for row in rows:
        if not row.get("UserID"):
            continue
        attrs = directory_attrs(row)
        if any(row.get(k) != v for k, v in attrs.items()):
            out.append((row["UserID"], attrs))
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--write", action="store_true", help="set the attributes (default: dry run)")
    parser.add_argument("--table", default=TABLE)
    args = parser.parse_args()

    import boto3  # only when run, so the tests need no AWS

    table = boto3.resource("dynamodb", region_name=REGION).Table(args.table)
    rows, kwargs = [], {
        "ProjectionExpression": "UserID, UserName, UserEMailID, Department, #d, nameKey, searchText",
        "ExpressionAttributeNames": {"#d": "directory"},
    }
    while True:
        page = table.scan(**kwargs)
        rows += page.get("Items", [])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    todo = changes(rows)
    if args.write:
        for user_id, attrs in todo:
            table.update_item(
                Key={"UserID": user_id},
                UpdateExpression="SET #d = :d, nameKey = :n, searchText = :s",
                ConditionExpression="attribute_exists(UserID)",
                ExpressionAttributeNames={"#d": "directory"},
                ExpressionAttributeValues={":d": attrs["directory"], ":n": attrs["nameKey"], ":s": attrs["searchText"]},
            )
    # counts only: no names or emails on the console
    print(f"{len(rows)} users read; {len(todo)} {'updated' if args.write else 'to update; run with --write'}")


if __name__ == "__main__":
    main()
