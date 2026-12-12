"""Announcements on the V3 tables, for reference-api (ANNOUNCEMENTS_MODEL=v3).

The announcement routes and the notifications keep their logic and answer in
today's shape; only where the rows live changes. This is the V3 store they
use: the same operations as today's (lambda_function.LegacyAnnouncements),
each mapping today's rows to the V3 tables and back (shared/v3_announcements):

  announcement-templates, announcement-rollout   the rows; each email body is
                                                 an object in S3 (D1)
  announcement-outcome                           who each roll-out reached
  settings (V3)                                  the ID counters

Bodies are read back for the list too, so its fields stay what they are today
(at today's size, a handful of small objects). New IDs come from the V3
counters, at least five digits (P1); existing IDs are kept.
"""

import uuid
from concurrent.futures import ThreadPoolExecutor

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

try:  # in the Lambda zip, the modules sit next to this file
    import v3_announcements as va
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import v3_announcements as va
    from shared import vshield_data as vd

BODY_READERS = 8


class V3Announcements:
    def __init__(self, data=None, to_dynamo=lambda item: item):
        self._data = data
        self.to_dynamo = to_dynamo

    @property
    def data(self):
        if self._data is None:
            self._data = vd.Data()
        return self._data

    def _table(self, name):
        return self.data.table(name)

    # --- reading ------------------------------------------------------------------

    def _scan(self, name):
        tbl, kwargs, rows = self._table(name), {}, []
        while True:
            page = tbl.scan(**kwargs)
            rows += page.get("Items", [])
            if not page.get("LastEvaluatedKey"):
                return rows
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def _body(self, item):
        key = item.get("emailBodyKey")
        if not key:
            return None
        got = self.data.s3.get_object(Bucket=self.data.bucket, Key=key)
        return got["Body"].read().decode("utf-8")

    def _legacy(self, table, items, with_body):
        if not with_body:
            return [va.to_legacy(table, i) for i in items]
        with ThreadPoolExecutor(BODY_READERS) as pool:
            bodies = list(pool.map(self._body, items))
        return [va.to_legacy(table, i, b) for i, b in zip(items, bodies, strict=True)]

    def all(self, with_body=True):
        """Every template and roll-out, as today's rows. A deleted template is
        not listed (today it is removed)."""
        templates = [t for t in self._scan(va.TEMPLATES) if t.get("status") != "DELETED"]
        return self._legacy(va.TEMPLATES, templates, with_body) + self._legacy(
            va.ROLLOUTS, self._scan(va.ROLLOUTS), with_body)

    def get(self, announcement_id):
        found = va.table_of(announcement_id)
        if not found:
            return None
        table, key, _ = found
        item = self._table(table).get_item(Key={key: announcement_id}).get("Item")
        if not item or item.get("status") == "DELETED":
            return None
        return va.to_legacy(table, item, self._body(item))

    # --- writing ------------------------------------------------------------------

    def _store_body(self, media, announcement_id, body):
        if body is None:
            return None
        key = f"{media}/{announcement_id}/email-body-{uuid.uuid4().hex[:12]}.html"
        self.data.s3.put_object(Bucket=self.data.bucket, Key=key, Body=body.encode("utf-8"),
                                ContentType="text/html; charset=utf-8")
        return key

    def _v3_item(self, row):
        table, key, item, body = va.to_v3(row)
        media = va.table_of(row["announcementId"])[2]
        stored = self._store_body(media, row["announcementId"], body)
        if stored:
            item["emailBodyKey"] = stored
        item.setdefault("modifiedAt", row.get("createdAt"))
        return table, key, self.to_dynamo(item), stored

    def create(self, row):
        """A new template or roll-out (today's row). Refused, as today, when
        the ID is taken: the ClientError goes back to the caller, which draws
        the next one."""
        table, key, item, stored = self._v3_item(row)
        item["version"] = 1
        try:
            self._table(table).put_item(Item=item, ConditionExpression=f"attribute_not_exists({key})")
        except ClientError:
            self._remove(stored)
            raise
        return row

    def put(self, row):
        """Today's row saved over the V3 one (an edit). The body goes to a new
        object; the old one is left to the weekly sweep, never overwritten."""
        table, key, item, stored = self._v3_item(row)
        current = self._table(table).get_item(Key={key: row["announcementId"]}).get("Item") or {}
        item["version"] = int(current.get("version") or 0) + 1
        try:
            self._table(table).put_item(Item=item)
        except ClientError:
            self._remove(stored)
            raise
        return row

    def set_status(self, announcement_id, new_status, expect, fields):
        """The status change of an approve, reject or cancel, with its
        who-and-when fields (today's names), only from an `expect` status.
        -> today's row as it is now. A ClientError (condition) goes back to the
        caller, as today."""
        table, key, _ = va.table_of(announcement_id)
        names = va.legacy_names(table, fields)
        sets = ["#s = :new", "version = if_not_exists(version, :zero) + :one"]
        attr_names, values = {"#s": "status"}, {":new": new_status, ":zero": 0, ":one": 1}
        for i, (name, value) in enumerate(fields.items()):
            attr_names[f"#f{i}"] = names[name]
            values[f":f{i}"] = value
            sets.append(f"#f{i} = :f{i}")
        expected = []
        for i, status in enumerate(expect):
            values[f":e{i}"] = status
            expected.append(f":e{i}")
        updated = self._table(table).update_item(
            Key={key: announcement_id}, UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression=f"#s IN ({', '.join(expected)})", ExpressionAttributeNames=attr_names,
            ExpressionAttributeValues=values, ReturnValues="ALL_NEW",
        )["Attributes"]
        return va.to_legacy(table, updated, self._body(updated))

    def delete(self, announcement_id):
        """Removed, as today, with its folder of bodies."""
        table, key, media = va.table_of(announcement_id)
        self._table(table).delete_item(Key={key: announcement_id})
        prefix = f"{media}/{announcement_id}/"
        try:
            listed = self.data.s3.list_objects_v2(Bucket=self.data.bucket, Prefix=prefix).get("Contents", [])
            for obj in listed:
                self.data.s3.delete_object(Bucket=self.data.bucket, Key=obj["Key"])
        except ClientError:
            vd.emit("folder_left_for_sweep", prefix=prefix)

    def _remove(self, key):
        if key:
            try:
                self.data.s3.delete_object(Bucket=self.data.bucket, Key=key)
            except ClientError:
                vd.emit("object_left_for_sweep", key=key)

    # --- people -----------------------------------------------------------------

    def _query(self, **kwargs):
        tbl, rows = self._table(va.OUTCOMES), []
        while True:
            page = tbl.query(**kwargs)
            rows += page.get("Items", [])
            if not page.get("LastEvaluatedKey"):
                return rows
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def people(self, announcement_id):
        """Who a roll-out was sent to, as today's recipients rows."""
        return [va.outcome_to_legacy(i) for i in self._query(KeyConditionExpression=Key("rolloutId").eq(announcement_id))]

    def received(self, email):
        """The roll-outs sent to this person, as today's recipients rows."""
        return [va.outcome_to_legacy(i) for i in self._query(
            IndexName="recipientEmail-sentAt-index", KeyConditionExpression=Key("recipientEmail").eq(email))]

    # --- IDs --------------------------------------------------------------------

    def next_id(self, prefix):
        return self.data.next_id(prefix)

    def next_ids(self, every=None):
        """{"TEMPLATE": "ANC-00012", "ROLLOUT": "ANR-00004"}: what each kind's
        next create will be numbered, for the wizards to show read-only."""
        out = {}
        for kind, prefix in va.KIND_PREFIX.items():
            row = self._table("settings").get_item(Key={"settingId": f"{vd.COUNTER_PREFIX}{prefix}"}).get("Item") or {}
            out[kind] = vd.format_id(prefix, int(row.get("n") or 0) + 1)
        return out
