"""Training content on the V3 tables, for reference-api (TRAINING_MODEL=v3).

The training routes, a learner's training and the notifications keep their
logic and answer in today's shape; only where the rows live changes. This is
the V3 store they use: the same operations as today's
(lambda_function.LegacyTraining), each mapping today's rows to the V3 tables
and back (shared/v3_training):

  training-paths, -videos, -quizzes,   the rows, camelCase, with legacyColumns
  -certificates, -packages             (M26) and approvalStatus (M27)
  certificate-media/ (S3)              a certificate's HTML page (D1)
  settings (V3)                        the package ID counter (SP)

A certificate's page is read back for the list too, so its fields stay what
they are today. Client-chosen IDs (paths, videos, quizzes, certificates) are
kept as sent; a new package is numbered from the V3 counter, at least five
digits (P1).
"""

import uuid
from concurrent.futures import ThreadPoolExecutor

from botocore.exceptions import ClientError

try:  # in the Lambda zip, the modules sit next to this file
    import v3_training as vt
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import v3_training as vt
    from shared import vshield_data as vd

PAGE_READERS = 8
PACKAGES = "training-packages"


class V3Training:
    def __init__(self, data=None, to_dynamo=lambda item: item, clock=None):
        self._data = data
        self.to_dynamo = to_dynamo
        self.clock = clock or vd.iso_now

    @property
    def data(self):
        if self._data is None:
            self._data = vd.Data()
        return self._data

    def _table(self, name):
        return self.data.table(name)

    @staticmethod
    def _key(name, row_id):
        return {vt.KINDS[name][1]: row_id}

    # --- reading ------------------------------------------------------------------

    def _scan(self, name):
        tbl, kwargs, rows = self._table(name), {}, []
        while True:
            page = tbl.scan(**kwargs)
            rows += page.get("Items", [])
            if not page.get("LastEvaluatedKey"):
                return rows
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def _page(self, name, item):
        """A certificate's HTML page, or None."""
        attr = vt.KINDS[name][3]
        key = item.get(attr) if attr else None
        if not key:
            return None
        got = self.data.s3.get_object(Bucket=self.data.bucket, Key=key)
        return got["Body"].read().decode("utf-8")

    def all(self, name):
        """Every row of a training table, as today's rows (today's soft-deleted
        ones too, as today's list hands them back)."""
        items = self._scan(name)
        if not vt.KINDS[name][3]:
            return [vt.to_legacy(name, i) for i in items]
        with ThreadPoolExecutor(PAGE_READERS) as pool:
            pages = list(pool.map(lambda i: self._page(name, i), items))
        return [vt.to_legacy(name, i, p) for i, p in zip(items, pages, strict=True)]

    def get(self, name, row_id):
        item = self._table(name).get_item(Key=self._key(name, row_id)).get("Item")
        return vt.to_legacy(name, item, self._page(name, item)) if item else None

    # --- writing ------------------------------------------------------------------

    def _store_page(self, name, row_id, html):
        if html is None:
            return None
        key = f"{vt.KINDS[name][4]}/{row_id}/certificate-{uuid.uuid4().hex[:12]}.html"
        self.data.s3.put_object(Bucket=self.data.bucket, Key=key, Body=html.encode("utf-8"),
                                ContentType="text/html; charset=utf-8")
        return key

    def _remove(self, key):
        if key:
            try:
                self.data.s3.delete_object(Bucket=self.data.bucket, Key=key)
            except ClientError:
                vd.emit("object_left_for_sweep", key=key)

    def _v3_item(self, name, row, current):
        """(V3 item, the page's new key). V3's who-and-when fields are filled
        only where today's row has none of its own (ModifiedAt is modifiedAt)."""
        row_id = row[vt.KINDS[name][0]]
        item, html = vt.to_v3(name, row)
        stored = self._store_page(name, row_id, html)
        if stored:
            item[vt.KINDS[name][3]] = stored
        now = self.clock()
        item.setdefault("createdAt", current.get("createdAt") or now)
        item.setdefault("modifiedAt", now)
        item["version"] = int(current.get("version") or 0) + 1
        return self.to_dynamo(item), stored

    def put(self, name, row):
        """Today's row saved over the V3 one (a create or an edit), as
        today's put. A certificate's old page is removed once the new row is in."""
        current = self._table(name).get_item(Key=self._key(name, row[vt.KINDS[name][0]])).get("Item") or {}
        item, stored = self._v3_item(name, row, current)
        try:
            self._table(name).put_item(Item=item)
        except ClientError:
            self._remove(stored)
            raise
        attr = vt.KINDS[name][3]
        if attr and current.get(attr) and current.get(attr) != stored:
            self._remove(current[attr])
        return row

    def delete(self, name, row_id):
        """Removed, as today, with its certificate page."""
        item = self._table(name).get_item(Key=self._key(name, row_id)).get("Item")
        if not item:
            return
        self._table(name).delete_item(Key=self._key(name, row_id))
        attr = vt.KINDS[name][3]
        if attr:
            self._remove(item.get(attr))

    # --- packages ---------------------------------------------------------------

    def next_package_id(self):
        return self.data.next_id("SP")

    def create_package(self, row):
        """A new package (today's row). Refused, as today, when the ID is
        taken: the ClientError goes back to the caller, which draws the next one."""
        item, _ = self._v3_item(PACKAGES, row, {})
        self._table(PACKAGES).put_item(Item=item, ConditionExpression="attribute_not_exists(packageId)")
        return row

    def restart_extract(self, package_id, status, busy):
        """ContentStatus set to `status` and ContentError removed, unless the
        package is `busy` (being unpacked) -> today's row. A ClientError
        (condition) goes back to the caller, as today."""
        names = vt.update_names(["ContentStatus", "ContentError"])
        updated = self._table(PACKAGES).update_item(
            Key={"packageId": package_id},
            UpdateExpression="SET #cs = :p, #lc.#cs = :csn, version = if_not_exists(version, :zero) + :one, "
            "modifiedAt = :now REMOVE #ce, #lc.#ce",
            ConditionExpression="attribute_exists(packageId) AND (attribute_not_exists(#cs) OR #cs <> :x)",
            ExpressionAttributeNames={"#cs": names["ContentStatus"], "#ce": names["ContentError"],
                                      "#lc": vt.LEGACY_COLUMNS},
            ExpressionAttributeValues={":p": status, ":x": busy, ":csn": "ContentStatus", ":zero": 0, ":one": 1,
                                       ":now": self.clock()},
            ReturnValues="ALL_NEW",
        )["Attributes"]
        return vt.to_legacy(PACKAGES, updated)
