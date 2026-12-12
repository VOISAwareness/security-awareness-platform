"""V3Lists: user lists, their members and the sender addresses on the V3
tables, read and written in today's shape (LISTS_MODEL=v3, decision M29),
for reference-api and recipient-ingest. The mapping is v3_lists.py.

Today's names go in and come out; the V3 table names come from
vshield_data.table_name (V3_TABLE_PREFIX).
"""

from datetime import UTC, datetime

try:  # in the Lambda zip, the modules sit next to this file
    import v3_lists as vl
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import v3_lists as vl
    from shared import vshield_data as vd


def now_iso():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


class V3Lists:
    def __init__(self, dynamodb=None, clock=now_iso):
        self._dynamodb = dynamodb
        self.clock = clock

    @property
    def dynamodb(self):
        if self._dynamodb is None:
            import boto3
            self._dynamodb = boto3.resource("dynamodb")
        return self._dynamodb

    def table(self, legacy_name):
        return self.dynamodb.Table(vd.table_name(vl.V3_TABLES[legacy_name]))

    # --- lists and senders: rows with legacyColumns ------------------------------

    def _scan(self, name):
        tbl, kwargs, items = self.table(name), {}, []
        while True:
            page = tbl.scan(**kwargs)
            items += page.get("Items", [])
            if not page.get("LastEvaluatedKey"):
                return items
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def all(self, name):
        """Every list (or sender) as today's rows."""
        return [vl.to_legacy(name, i) for i in self._scan(name)]

    def get(self, name, row_id):
        item = self.table(name).get_item(Key={vl.KINDS[name][1]: row_id}).get("Item")
        return vl.to_legacy(name, item) if item else None

    def put(self, name, row):
        """Today's row saved over the V3 one (a create or an edit), as today's put.
        V3's who-and-when fields are kept from the row it replaces."""
        new_key = vl.KINDS[name][1]
        current = self.table(name).get_item(Key={new_key: row[vl.KINDS[name][0]]}).get("Item") or {}
        item = vl.to_v3(name, row)
        now = self.clock()
        item.setdefault("createdAt", current.get("createdAt") or now)
        item.setdefault("modifiedAt", now)
        item["version"] = int(current.get("version") or 0) + 1
        self.table(name).put_item(Item=item)
        return row

    def delete(self, name, row_id):
        self.table(name).delete_item(Key={vl.KINDS[name][1]: row_id})

    def update_list(self, list_id, sets, removes=(), expect=None, return_new=False):
        """SET `sets` and REMOVE `removes` (today's names) on a list that
        exists, only while each of `expect` ({name: value}) holds. legacyColumns
        is kept in step. A ClientError (condition) goes back to the caller, as
        today. -> today's row as it is now, when `return_new`."""
        names = vl.update_names([*sets, *removes, *(expect or {})])
        attr = {"#lc": vl.LEGACY_COLUMNS, "#k": "userListId"}
        values = {":now": self.clock(), ":one": 1, ":zero": 0}
        parts = ["modifiedAt = :now", "version = if_not_exists(version, :zero) + :one"]
        for i, (name, value) in enumerate(sets.items()):
            attr[f"#s{i}"] = names[name]
            values.update({f":s{i}": value, f":n{i}": name})
            parts += [f"#s{i} = :s{i}", f"#lc.#s{i} = :n{i}"]
        expr = "SET " + ", ".join(parts)
        removed = []
        for i, name in enumerate(removes):
            attr[f"#r{i}"] = names[name]
            removed += [f"#r{i}", f"#lc.#r{i}"]
        if removed:
            expr += " REMOVE " + ", ".join(removed)
        condition = ["attribute_exists(#k)"]
        for i, (name, value) in enumerate((expect or {}).items()):
            attr[f"#c{i}"] = names[name]
            values[f":c{i}"] = value
            condition.append(f"#c{i} = :c{i}")
        got = self.table(vl.LISTS).update_item(
            Key={"userListId": list_id}, UpdateExpression=expr, ConditionExpression=" AND ".join(condition),
            ExpressionAttributeNames=attr, ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW" if return_new else "NONE",
        )
        return vl.to_legacy(vl.LISTS, got["Attributes"]) if return_new else None
