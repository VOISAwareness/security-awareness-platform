"""v3_campaigns: campaign rows on the V3 campaigns table, in today's shape
(CAMPAIGNS_MODEL=v3, decision M33).

A V3 campaign row is today's row with its columns under their own names
(they are already camelCase; renaming them would only break today's code),
except its HTML: each of emailBody, browserPageHtml and landingPageContent is
an object in S3 (D1), named in emailBodyKey, browserPageKey, landingPageKey,
with legacyHtml recording which column it came from. The row also carries
`version` (moved on by every V3 write, so a copy re-run after the flip never
overwrites a live campaign, M8), `schemaVersion` and `migratedAt`; the way back
leaves those out.

V3Campaigns stands in for the boto3 Table the Lambdas use today (get_item,
put_item, update_item, query, scan, delete_item), so their own expressions
work unchanged: the column names are the same. Today's status-index (status,
createdAt) is V3's status-createdAt-index.
"""

import hashlib
import os
import re

try:  # in the Lambda zip, the module sits next to this file
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import vshield_data as vd

# today's HTML column -> the V3 attribute holding its S3 key (the copy's
# CAMPAIGN_HTML, with the old PascalCase names some POC rows have)
HTML_KEYS = {
    "emailBody": "emailBodyKey", "EmailBody": "emailBodyKey",
    "browserPageHtml": "browserPageKey",
    "landingPageContent": "landingPageKey", "LandingPageContent": "landingPageKey",
}
LEGACY_HTML = "legacyHtml"
# what a list without HTML (campaigns-api's ?view=summary, its HEAVY_FIELDS)
# leaves out; an old POC row's EmailBody is still shown there today
SUMMARY_SKIPS = frozenset({"emailBody", "browserPageHtml", "landingPageContent"})
# statusAdded: the copy gave an old POC row (CampaignStatus only) the
# `status` V3's indexes need; it is not part of today's row
STATUS_ADDED = "statusAdded"
BOOKKEEPING = frozenset({"version", "schemaVersion", "migratedAt", LEGACY_HTML, STATUS_ADDED, *HTML_KEYS.values()})
MEDIA = "campaign-media"
INDEXES = {"status-index": "status-createdAt-index"}


def with_version(expression, placeholder=":vOne"):
    """An update expression that also moves `version` on: into its ADD clause
    wherever that clause sits (SET, REMOVE, ADD and DELETE may come in any
    order), or as a new ADD clause."""
    match = re.search(r"\bADD\b", expression)
    if not match:
        return f"{expression} ADD version {placeholder}"
    rest = expression[match.end():]
    nxt = re.search(r"\b(SET|REMOVE|DELETE)\b", rest)
    cut = match.end() + (nxt.start() if nxt else len(rest))
    head, tail = expression[:cut].rstrip(), expression[cut:]
    return f"{head}, version {placeholder}" + (f" {tail.lstrip()}" if tail.strip() else "")


def html_key(campaign_id, column, body):
    """Where a campaign's HTML column is kept: named by its content, so saving
    the same HTML again writes nothing new."""
    digest = hashlib.sha256(body.encode("utf-8")).hexdigest()[:16]
    return f"{MEDIA}/{campaign_id}/{column}-{digest}.html"


def split_html(row):
    """Today's row -> (the row without its HTML columns, {key attr: (column, HTML)})."""
    rest, html = {}, {}
    for name, value in row.items():
        if name in HTML_KEYS and isinstance(value, str) and value.strip():
            html[HTML_KEYS[name]] = (name, value)
        else:
            rest[name] = value
    return rest, html


def to_legacy(item, pages=None):
    """A V3 campaign -> today's row. `pages`: {key attr: HTML} read from S3;
    without them the HTML columns are left out (as a summary list wants)."""
    row = {k: v for k, v in item.items() if k not in BOOKKEEPING}
    if item.get(STATUS_ADDED):
        row.pop("status", None)
    for key_attr, column in (item.get(LEGACY_HTML) or {}).items():
        if pages and key_attr in pages:
            row[column] = pages[key_attr]
    return row


class V3Campaigns:
    """The V3 campaigns table behind today's call shapes."""

    def __init__(self, dynamodb=None, s3=None, bucket=None, html=True):
        # html=False: reads leave out the HTML columns a summary list never
        # shows (SUMMARY_SKIPS), saving an S3 read per campaign.
        # html="none": reads never touch S3 and carry no HTML column at all,
        # for a reader that never shows one (points-engine, Insights, the bell)
        self._dynamodb, self._s3, self.html = dynamodb, s3, html
        self.bucket = bucket or os.environ.get("CONTENT_BUCKET") or os.environ.get("UPLOAD_BUCKET")

    @property
    def tbl(self):
        if self._dynamodb is None:
            import boto3
            self._dynamodb = boto3.resource("dynamodb")
        return self._dynamodb.Table(vd.table_name("campaigns"))

    @property
    def s3(self):
        if self._s3 is None:
            import boto3
            self._s3 = boto3.client("s3")
        return self._s3

    @property
    def meta(self):
        return self.tbl.meta

    @property
    def name(self):
        return self.tbl.name

    # --- reading --------------------------------------------------------------------

    def _pages(self, item, with_html=True):
        pages = {}
        if self.html == "none":
            return pages
        for key_attr, column in (item.get(LEGACY_HTML) or {}).items():
            if not with_html and column in SUMMARY_SKIPS:
                continue
            if item.get(key_attr):
                got = self.s3.get_object(Bucket=self.bucket, Key=item[key_attr])
                pages[key_attr] = got["Body"].read().decode("utf-8")
        return pages

    def _back(self, item, with_html=True):
        if not item:
            return item
        return to_legacy(item, self._pages(item, with_html))

    @staticmethod
    def _projected(kwargs):
        """A projection naming `status` must also bring statusAdded, or an old
        POC row would show the status the copy gave it."""
        if kwargs.get("ProjectionExpression"):
            kwargs["ProjectionExpression"] += f", {STATUS_ADDED}"
        return kwargs

    def get_item(self, Key, **kwargs):  # noqa: N803 - boto3's own name
        item = self.tbl.get_item(Key=Key, **self._projected(kwargs)).get("Item")
        return {"Item": self._back(item)} if item else {}

    def query(self, with_html=None, **kwargs):
        with_html = self.html if with_html is None else with_html
        if kwargs.get("IndexName") in INDEXES:
            kwargs["IndexName"] = INDEXES[kwargs["IndexName"]]
        resp = self.tbl.query(**self._projected(kwargs))
        return {**resp, "Items": [self._back(i, with_html) for i in resp.get("Items", [])]}

    def scan(self, with_html=None, **kwargs):
        with_html = self.html if with_html is None else with_html
        resp = self.tbl.scan(**self._projected(kwargs))
        return {**resp, "Items": [self._back(i, with_html) for i in resp.get("Items", [])]}

    # --- writing --------------------------------------------------------------------

    def put_item(self, Item, **kwargs):  # noqa: N803
        """Today's row saved over the V3 one: its HTML to S3 (a new object only
        when the HTML changed), the rest as is; an HTML object it no longer
        names is removed once the row is in."""
        cid = Item["campaignId"]
        current = self.tbl.get_item(Key={"campaignId": cid}).get("Item") or {}
        item, html = split_html(Item)
        legacy = {}
        for key_attr, (column, body) in html.items():
            key = html_key(cid, column, body)
            if key != current.get(key_attr):
                self.s3.put_object(Bucket=self.bucket, Key=key, Body=body.encode("utf-8"),
                                   ContentType="text/html; charset=utf-8")
            item[key_attr], legacy[key_attr] = key, column
        if legacy:
            item[LEGACY_HTML] = legacy
        item["version"] = int(current.get("version") or 0) + 1
        self.tbl.put_item(Item=item, **kwargs)
        for key_attr in set(HTML_KEYS.values()):
            if current.get(key_attr) and current.get(key_attr) != item.get(key_attr):
                self._remove(current[key_attr])
        return {}

    def update_item(self, UpdateExpression, **kwargs):  # noqa: N803
        """Today's update, with `version` moved on; the row as it is now (HTML
        read back) when ALL_NEW is asked for. No update names an HTML column."""
        values = {**kwargs.pop("ExpressionAttributeValues", {}), ":vOne": 1}
        resp = self.tbl.update_item(UpdateExpression=with_version(UpdateExpression), ExpressionAttributeValues=values, **kwargs)
        if "Attributes" in resp and kwargs.get("ReturnValues") == "ALL_NEW":
            return {**resp, "Attributes": self._back(resp["Attributes"])}
        return resp

    def delete_item(self, Key, **kwargs):  # noqa: N803
        """Removed, with its HTML objects."""
        item = self.tbl.get_item(Key=Key).get("Item") or {}
        resp = self.tbl.delete_item(Key=Key, **kwargs)
        for key_attr in set(HTML_KEYS.values()):
            if item.get(key_attr):
                self._remove(item[key_attr])
        return resp

    def _remove(self, key):
        try:
            self.s3.delete_object(Bucket=self.bucket, Key=key)
        except Exception:  # noqa: BLE001 - a stray object is left to the sweep, never a failed save
            vd.emit("object_left_for_sweep", key=key)
