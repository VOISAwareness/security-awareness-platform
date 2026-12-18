#!/usr/bin/env python3
"""Adds (or removes) five test people, one per sign-in role, so the app's
sign-in screen has someone to pick before the real directory is loaded.

    python3 test_users.py             # shows what it would write; writes nothing
    python3 test_users.py --write     # adds them (never overwrites anyone)
    python3 test_users.py --delete    # removes them again (only these five, only if
                                      # still marked as test people)

Run it in CloudShell in the account and region of the stack (eu-central-1).
The people go into the V3 people table (master-user-database, shared/v3_people.py)
with the directory-index attributes the sign-in picker reads. Their addresses
are @example.com, a domain reserved for examples that receives no mail, so a
campaign sent to them reaches no one. Each row carries testUser=true.
"""
import argparse
import sys

TABLE = "master-user-database"
DOMAIN = "example.com"
# the sign-in screen's roles (frontend LandingPage.jsx), spelled exactly as it sends them
ROLES = (
    ("Admin", "admin"),
    ("Campaign Creator", "campaign.creator"),
    ("Campaign Manager", "campaign.manager"),
    ("Regular User", "regular.user"),
    ("GMT", "gmt"),
)
# test people of roles the app no longer has (the Gamification Engine Manager):
# --write and --delete remove them, if still marked as test people
RETIRED = ("gamification.manager",)


def directory_attrs(name, email, department):
    """shared/v3_people.directory_attrs, repeated so the script runs on its own."""
    name = " ".join(str(name or "").split())
    email = str(email or "").strip().lower()
    department = " ".join(str(department or "").split())
    return {
        "directory": "ALL",
        "nameKey": f"{(name or email).lower()}#{email}",
        "searchText": " ".join(p for p in (name.lower(), email, department.lower()) if p),
    }


def test_people():
    people = []
    for n, (role, local) in enumerate(ROLES, start=1):
        email = f"test.{local}@{DOMAIN}"
        name = f"Test {role}"
        department = "Security Awareness (test)"
        people.append({
            "userEmail": email,
            "legacyUserId": f"TEST-{n:03d}",
            "userName": name,
            "department": department,
            "country": "Test",
            "role": role,
            "active": True,
            "testUser": True,
            **directory_attrs(name, email, department),
        })
    return people


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--write", action="store_true", help="add the six test people")
    action.add_argument("--delete", action="store_true", help="remove the six test people")
    parser.add_argument("--table", default=TABLE)
    parser.add_argument("--region", default=None, help="default: the CLI's (CloudShell's) region")
    args = parser.parse_args(argv)

    people = test_people()
    for p in people:
        print(f"  {p['role']:<28} {p['userName']:<34} {p['userEmail']}")
    if not (args.write or args.delete):
        print(f"\nDry run: nothing written. --write adds these to {args.table}; --delete removes them.")
        return 0

    import boto3
    from botocore.exceptions import ClientError

    table = boto3.resource("dynamodb", region_name=args.region).Table(args.table)
    failed = 0
    retired = [{"userEmail": f"test.{local}@{DOMAIN}"} for local in RETIRED]
    for p, remove in ([(p, False) for p in people] if args.write else [(p, True) for p in people]) + \
            [(p, True) for p in retired]:
        try:
            if not remove:
                table.put_item(Item=p, ConditionExpression="attribute_not_exists(userEmail)")
                print(f"added    {p['userEmail']}")
            else:
                table.delete_item(Key={"userEmail": p["userEmail"]},
                                  ConditionExpression="testUser = :t", ExpressionAttributeValues={":t": True})
                print(f"removed  {p['userEmail']}")
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                if p in retired:
                    continue  # never added, or already gone
                print(f"skipped  {p['userEmail']} ({'already there' if not remove else 'not there, or not a test person'})")
            else:
                failed += 1
                print(f"FAILED   {p['userEmail']}: {e}", file=sys.stderr)
    if args.write:
        print("\nThe sign-in screen lists them within about 5 minutes (the API caches the directory).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
