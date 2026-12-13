"""v3_outcomes: a campaign's results on the V3 campaign-outcome table, in
today's shape (CAMPAIGNS_MODEL=v3, decision M34).

Today one row per person in `recipients`, keyed (campaignId, recipientId). In
V3 the same row in `campaign-outcome`, keyed (campaignId, recipientEmail),
the email lower-cased. Every column keeps today's name, `recipientId`
included, so a condition on it (attribute_not_exists(recipientId)) still
holds. The row also carries `version` (moved on by every V3 write, M8),
`schemaVersion` and `migratedAt`; the way back leaves those out. No YES/NO
flags: the timestamps (sentAt, openedAt, clickedAt, ...) stay the truth.

V3Outcomes stands in for the boto3 table the Lambdas use. A write or read of
one person's row names them by email (result_key), since V3's key has no
recipientId.
"""

try:  # in the Lambda zip, the modules sit next to this file
    import v3_campaigns as vc
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import v3_campaigns as vc
    from shared import vshield_data as vd

TABLE = "campaign-outcome"
BOOKKEEPING = frozenset({"version", "schemaVersion", "migratedAt"})
# today's recipients indexes -> V3's (the same keys, by another name where it differs)
INDEXES = {"trackingToken-index": "trackingToken-index", "sesMessageId-index": "sesMessageId-index",
           "recipientEmail-index": "recipientEmail-sentAt-index"}


def to_v3(row):
    """Today's result row -> the V3 item (no version: the writer sets it)."""
    item = dict(row)
    item["recipientEmail"] = str(row.get("recipientEmail") or "").strip().lower()
    return item


def to_legacy(item):
    return {k: v for k, v in item.items() if k not in BOOKKEEPING} if item else item


def key(campaign_id, email):
    return {"campaignId": campaign_id, "recipientEmail": str(email or "").strip().lower()}


class V3Outcomes:
    """The V3 campaign-outcome table behind today's call shapes. Keys passed
    in are V3's (result_key builds them); rows come back as today's."""

    def __init__(self, dynamodb=None):
        self._dynamodb = dynamodb

    @property
    def tbl(self):
        if self._dynamodb is None:
            import boto3
            self._dynamodb = boto3.resource("dynamodb")
        return self._dynamodb.Table(vd.table_name(TABLE))

    @property
    def meta(self):
        return self.tbl.meta

    @property
    def name(self):
        return self.tbl.name

    def _page(self, resp):
        return {**resp, "Items": [to_legacy(i) for i in resp.get("Items", [])]}

    def get_item(self, Key, **kwargs):  # noqa: N803 - boto3's own name
        item = self.tbl.get_item(Key=Key, **kwargs).get("Item")
        return {"Item": to_legacy(item)} if item else {}

    def query(self, **kwargs):
        if kwargs.get("IndexName") in INDEXES:
            kwargs["IndexName"] = INDEXES[kwargs["IndexName"]]
        return self._page(self.tbl.query(**kwargs))

    def scan(self, **kwargs):
        return self._page(self.tbl.scan(**kwargs))

    def put_item(self, Item, **kwargs):  # noqa: N803
        return self.tbl.put_item(Item={**to_v3(Item), "version": 1}, **kwargs)

    def update_item(self, UpdateExpression, **kwargs):  # noqa: N803
        values = {**kwargs.pop("ExpressionAttributeValues", {}), ":vOne": 1}
        resp = self.tbl.update_item(UpdateExpression=vc.with_version(UpdateExpression),
                                    ExpressionAttributeValues=values, **kwargs)
        return {**resp, "Attributes": to_legacy(resp["Attributes"])} if "Attributes" in resp else resp

    def batch_writer(self, **kwargs):
        return self.tbl.batch_writer(**kwargs)
