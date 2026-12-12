"""v3_rollouts: the roll-out and per-person operations the announcement
Lambdas share, on the V3 tables, in today's shape (ANNOUNCEMENTS_MODEL=v3).

campaign-scheduler, announcement-sender, announcement-feedback, tracking and
points-engine each do a few of these on today's `announcements`
table and the announcement rows in `recipients`. Here they are on
`announcement-rollout` and `announcement-outcome`, taking and giving today's
rows (shared/v3_announcements does the mapping), so each Lambda keeps its
logic and only swaps the call. Decision M24.

A person's row is keyed by roll-out and email in V3 (today: by a random
recipientId, which is still kept on the row for the screens and SES tags).
Index keys are never written as NULL (M22).
"""

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

try:  # in a Lambda zip, the modules sit side by side
    import v3_announcements as va
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import v3_announcements as va
    from shared import vshield_data as vd

STATUS_INDEX = "status-startAt-index"
TOKEN_INDEX = "trackingToken-index"
MESSAGE_INDEX = "sesMessageId-index"
OUTCOME_INDEX_KEYS = ("trackingToken", "sentAt", "sesMessageId")


def _conditional_failed(error):
    return error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException"


def _no_null_keys(item, keys):
    return {k: v for k, v in item.items() if not (k in keys and v is None)}


def _update(names, fields, prefix="f"):
    """SET parts for fields (V3 names given): (sets, names, values)."""
    sets, attr_names, values = [], {}, {}
    for i, (name, value) in enumerate(fields.items()):
        attr_names[f"#{prefix}{i}"] = names.get(name, name)
        values[f":{prefix}{i}"] = value
        sets.append(f"#{prefix}{i} = :{prefix}{i}")
    return sets, attr_names, values


class V3Rollouts:
    def __init__(self, data=None):
        self._data = data

    @property
    def data(self):
        if self._data is None:
            self._data = vd.Data()
        return self._data

    @property
    def rollouts(self):
        return self.data.table(va.ROLLOUTS)

    @property
    def outcomes(self):
        return self.data.table(va.OUTCOMES)

    # --- the roll-out --------------------------------------------------------------

    def load(self, rollout_id, with_body=True):
        """Today's roll-out row (with its email body), or None."""
        if va.kind_of(rollout_id) != "ROLLOUT":
            return None
        item = self.rollouts.get_item(Key={"rolloutId": rollout_id}).get("Item")
        if not item:
            return None
        body = None
        if with_body and item.get("emailBodyKey"):
            got = self.data.s3.get_object(Bucket=self.data.bucket, Key=item["emailBodyKey"])
            body = got["Body"].read().decode("utf-8")
        return va.to_legacy(va.ROLLOUTS, item, body)

    def move(self, rollout_id, from_status, to_status, fields=None, now=None):
        """from_status -> to_status, with fields (today's names), only while it
        is from_status. -> False when it had changed (today's move())."""
        fields = {**(fields or {}), **({"updatedAt": now} if now else {})}
        names = va.legacy_names(va.ROLLOUTS, fields)
        sets, attr_names, values = _update(names, fields)
        sets += ["#s = :to", "version = if_not_exists(version, :zero) + :one"]
        attr_names["#s"] = "status"
        values.update({":to": to_status, ":from": from_status, ":zero": 0, ":one": 1})
        try:
            self.rollouts.update_item(
                Key={"rolloutId": rollout_id}, UpdateExpression="SET " + ", ".join(sets),
                ConditionExpression="#s = :from", ExpressionAttributeNames=attr_names,
                ExpressionAttributeValues=values,
            )
            return True
        except ClientError as error:
            if not _conditional_failed(error):
                raise
            return False

    def set_fields(self, rollout_id, fields):
        """Fields (today's names) set on the roll-out, whatever its status
        (the sender's progress counts)."""
        names = va.legacy_names(va.ROLLOUTS, fields)
        sets, attr_names, values = _update(names, fields)
        self.rollouts.update_item(Key={"rolloutId": rollout_id}, UpdateExpression="SET " + ", ".join(sets),
                                  ExpressionAttributeNames=attr_names, ExpressionAttributeValues=values)

    def approved(self):
        """Every APPROVED roll-out, as today's rows (no body), from the status
        index (a roll-out is in it once it has a start)."""
        kwargs = {"IndexName": STATUS_INDEX, "KeyConditionExpression": Key("status").eq("APPROVED")}
        while True:
            page = self.rollouts.query(**kwargs)
            yield from (va.to_legacy(va.ROLLOUTS, i) for i in page.get("Items", []))
            if not page.get("LastEvaluatedKey"):
                return
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    # --- one person ----------------------------------------------------------------

    def person_put(self, row):
        """A new person's row (today's recipients row for the roll-out).
        Refused, as a ClientError, if this roll-out already has a row for
        the address."""
        item = _no_null_keys(va.outcome_from_legacy(row), OUTCOME_INDEX_KEYS)
        self.outcomes.put_item(Item=item, ConditionExpression="attribute_not_exists(recipientEmail)")

    def person_update(self, rollout_id, email, fields):
        """Fields (today's names) set on a person's row."""
        names = {"updatedAt": "modifiedAt"}
        sets, attr_names, values = _update(names, fields)
        self.outcomes.update_item(
            Key={"rolloutId": rollout_id, "recipientEmail": str(email).strip().lower()},
            UpdateExpression="SET " + ", ".join(sets), ExpressionAttributeNames=attr_names,
            ExpressionAttributeValues=values,
        )

    def acknowledge(self, rollout_id, email, at):
        """acknowledgedAt and acknowledged = Yes on a person's row, the first
        time only (tracking). -> False when it was already acknowledged."""
        try:
            self.outcomes.update_item(
                Key={"rolloutId": rollout_id, "recipientEmail": str(email).strip().lower()},
                UpdateExpression="SET acknowledgedAt = :at, acknowledged = :yes, modifiedAt = :at",
                ConditionExpression="attribute_exists(recipientEmail) AND attribute_not_exists(acknowledgedAt)",
                ExpressionAttributeValues={":at": at, ":yes": "Yes"},
            )
            return True
        except ClientError as error:
            if not _conditional_failed(error):
                raise
            return False

    def person_apply(self, rollout_id, email, set_clause, values):
        """An SES event's SET clause (announcement-feedback) on a person's row
        that exists; a ClientError (condition) when it doesn't. The clause
        names today's columns; updatedAt is modifiedAt in V3."""
        clause = set_clause.replace("updatedAt", "modifiedAt")
        self.outcomes.update_item(
            Key={"rolloutId": rollout_id, "recipientEmail": str(email).strip().lower()},
            UpdateExpression=f"SET {clause}", ConditionExpression="attribute_exists(recipientEmail)",
            ExpressionAttributeValues=values,
        )

    def add_count(self, rollout_id, field, amount=1):
        """ADD to a count on the roll-out (today's name), if it exists; a
        ClientError (condition) when it doesn't."""
        name = va.legacy_names(va.ROLLOUTS, [field])[field]
        self.rollouts.update_item(
            Key={"rolloutId": rollout_id}, UpdateExpression="ADD #c :n",
            ConditionExpression="attribute_exists(rolloutId)", ExpressionAttributeNames={"#c": name},
            ExpressionAttributeValues={":n": amount},
        )

    def _query(self, **kwargs):
        rows = []
        while True:
            page = self.outcomes.query(**kwargs)
            rows += page.get("Items", [])
            if not page.get("LastEvaluatedKey"):
                return rows
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def emails(self, rollout_id):
        """The addresses that already have a row for this roll-out."""
        return {str(i.get("recipientEmail", "")).lower() for i in self._query(
            KeyConditionExpression=Key("rolloutId").eq(rollout_id), ProjectionExpression="recipientEmail")}

    def person_by_id(self, rollout_id, recipient_id):
        """Today's recipients row for this roll-out and recipientId (an event
        names the person by it, points-engine), or None. Searches the
        roll-out's rows: the ID kept on the row, or the one the copy kept."""
        rows = self._query(KeyConditionExpression=Key("rolloutId").eq(rollout_id),
                           FilterExpression=Attr("recipientId").eq(recipient_id)
                           | Attr("legacyRecipientId").eq(recipient_id))
        return va.outcome_to_legacy(rows[0]) if rows else None

    def by_token(self, token):
        """Today's recipients row with this tracking token, or None."""
        rows = self._query(IndexName=TOKEN_INDEX, KeyConditionExpression=Key("trackingToken").eq(token))
        return va.outcome_to_legacy(rows[0]) if rows else None

    def by_message(self, message_id):
        """Today's recipients row for this SES message, or None."""
        rows = self._query(IndexName=MESSAGE_INDEX, KeyConditionExpression=Key("sesMessageId").eq(message_id))
        return va.outcome_to_legacy(rows[0]) if rows else None
