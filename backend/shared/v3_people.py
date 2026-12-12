"""v3_people: people on the V3 master-user-database table, in today's shape.

Today's users table is keyed by UserID and found by email through its
email-index; the people directory pages through its directory-index
(directory = "ALL", nameKey = lower-case name + "#" + UserID, searchText).
In V3 a person is keyed by the lower-cased email (userEmail), their columns are
camelCase (copy_convert.py's USER_RENAMES), and the directory-index is kept
with nameKey = lower-case name + "#" + email (decision M28).

The Lambdas that read people (reference-api, campaigns-api, insights-api,
tracking) answer in today's shape: to_legacy maps a V3 row back to the
columns they read, under today's names. Nothing in the app writes people.

Pure apart from V3People, which reads the table (boto3 only).
"""

# V3 name -> today's name, for the columns the Lambdas read (USER_FIELDS and
# the directory's). The reverse of the copy's renames for these columns.
TO_LEGACY = {
    "legacyUserId": "UserID",
    "userName": "UserName",
    "userEmail": "UserEMailID",
    "department": "Department",
    "country": "Country",
    "role": "role",
    "active": "active",
    "hookRate": "HookRate%",
    "reportRate": "ReportRate%",
}
TO_V3 = {old: new for new, old in TO_LEGACY.items()}
TABLE = "master-user-database"
DIRECTORY_INDEX = "directory-index"
DIRECTORY_KEY = "ALL"
# what the V3 directory-index carries besides its keys (infra/terraform/v3_tables.tf)
DIRECTORY_INCLUDE = ("userName", "department", "country", "role", "active", "hookRate", "reportRate", "searchText",
                     "legacyUserId")


def directory_attrs(name, email, department):
    """The directory-index attributes for a person (backfill_user_directory.py's
    rule, with the email in nameKey where today has the UserID: V3's key)."""
    name = " ".join(str(name or "").split())
    email = str(email or "").strip().lower()
    department = " ".join(str(department or "").split())
    return {
        "directory": DIRECTORY_KEY,
        "nameKey": f"{(name or email).lower()}#{email}",
        "searchText": " ".join(p for p in (name.lower(), email, department.lower()) if p),
    }


def to_legacy(item):
    """A V3 person -> today's row, the columns the Lambdas read. A person with
    no UserID today (none yet: nothing makes people) is known by their email."""
    row = {old: item[new] for new, old in TO_LEGACY.items() if new in item}
    row.setdefault("UserID", item.get("userEmail"))
    return row


def v3_fields(fields):
    """Today's column names -> V3's, for a projection."""
    return [TO_V3[f] for f in fields if f in TO_V3]


class V3People:
    """People read from the V3 table, answered as today's rows."""

    def __init__(self, dynamodb=None, table_name=None):
        self._dynamodb = dynamodb
        self._table_name = table_name

    @property
    def table(self):
        if self._dynamodb is None:
            import boto3
            self._dynamodb = boto3.resource("dynamodb")
        if self._table_name is None:
            try:  # in the Lambda zip, the module sits next to this file
                import vshield_data
            except ImportError:  # running from the repository (tests)
                from shared import vshield_data
            self._table_name = vshield_data.table_name(TABLE)
        return self._dynamodb.Table(self._table_name)

    def get(self, email):
        """The person with this email (any case), as today's row, or None."""
        key = str(email or "").strip().lower()
        if not key:
            return None
        item = self.table.get_item(Key={"userEmail": key}).get("Item")
        return to_legacy(item) if item else None

    def all(self, fields=None):
        """Everyone, as today's rows (only `fields`, today's names, when given)."""
        kwargs = {}
        if fields:
            names = {f"#p{i}": n for i, n in enumerate(dict.fromkeys(["userEmail", *v3_fields(fields)]))}
            kwargs = {"ProjectionExpression": ", ".join(names), "ExpressionAttributeNames": names}
        rows, tbl = [], self.table
        while True:
            page = tbl.scan(**kwargs)
            rows += [to_legacy(i) for i in page.get("Items", [])]
            if not page.get("LastEvaluatedKey"):
                break
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        if fields:
            rows = [{k: v for k, v in r.items() if k in fields} for r in rows]
        return rows

    def by_user_id(self, user_id):
        """The person whose UserID today is `user_id` (or whose email it is):
        GET /users/{id}, which nothing in the app calls. A filtered scan."""
        wanted = str(user_id or "")
        if "@" in wanted:
            return self.get(wanted)
        kwargs = {"FilterExpression": "legacyUserId = :u", "ExpressionAttributeValues": {":u": wanted}}
        tbl = self.table
        while True:
            page = tbl.scan(**kwargs)
            if page.get("Items"):
                return to_legacy(page["Items"][0])
            if not page.get("LastEvaluatedKey"):
                return None
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
