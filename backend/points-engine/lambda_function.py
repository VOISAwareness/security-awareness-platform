"""
points-engine: turns tracked campaign events into points.

Triggered by the events table's stream (new rows only). For each event it
finds the person (the recipient row's email), looks up what that action is
worth in the gamification rules, and writes two things to the points ledger
in one transaction (what an action is worth: the campaign's own points,
pointsRules, frozen when it was submitted; the live rules for a campaign
without them):

  owner = <email>, entryId = "E#<campaignId>#<rule>"   the entry
  owner = <email>, entryId = "TOTAL"                   the running total

An announcement's acknowledgement (ACKNOWLEDGED, from the tracking Lambda)
is scored the same way, but what it is worth is the roll-out's own
announcementAcknowledged (set in the email's On-Click), not a rule; a test
announcement scores nothing.

The entry is written only if it isn't there yet, so each action counts once
per campaign: clicking the same simulated link five times loses the points
once, and a retried batch never counts twice. Test campaigns score nothing,
and neither do actions worth 0 points.

The person's level is not stored: it is worked out from the total whenever
it is read (reference-api GET /standing), so a change to the level table
needs no data migration.

Throttling and other passing errors fail only that record (the stream retries
it); anything that can never succeed (no recipient row, an unknown action) is
logged and skipped. Logs never carry emails or tokens.
"""
import hashlib
import json
import os
import time
from datetime import UTC, datetime
from decimal import Decimal

import boto3
from boto3.dynamodb.types import TypeDeserializer
from botocore.config import Config
from botocore.exceptions import ClientError

TABLE_PREFIX = os.environ.get("TABLE_PREFIX", "")


def table_name(name):
    """The DynamoDB table called `name` ("landing-pages"): its own variable
    when one is set (LANDING_PAGES_TABLE), else <TABLE_PREFIX>-<name>. One
    variable per table lets a single table move or be renamed on its own
    (docs/database-v3-migration.md, G2)."""
    variable = name.upper().replace("-", "_") + "_TABLE"
    own = os.environ.get(variable)
    if own:
        return own
    if not TABLE_PREFIX:
        raise KeyError(f"Set {variable} or TABLE_PREFIX")
    return f"{TABLE_PREFIX}-{name}"

# Fail fast when the small provisioned ledger is busy: the stream retries the
# record, which beats retrying inside the Lambda until it times out.
dynamodb = boto3.resource("dynamodb", config=Config(retries={"mode": "standard", "max_attempts": 3}))
client = dynamodb.meta.client

LEDGER = table_name("points-ledger")
TOTAL = "TOTAL"

def progress_v3():
    return os.environ.get("PROGRESS_MODEL", "").strip().lower() == "v3"


def v3_progress():
    """(shared/v3_progress.py, the V3 table name rule), for PROGRESS_MODEL=v3 (M31, M32)."""
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_progress
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import v3_progress, vshield_data
    return v3_progress, vshield_data


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def v3_campaigns():
    """(shared/v3_campaigns.py, shared/v3_outcomes.py), for CAMPAIGNS_MODEL=v3 (M33-M35)."""
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_campaigns
        import v3_outcomes
    except ImportError:  # running from the repository (tests)
        from shared import v3_campaigns, v3_outcomes
    return v3_campaigns, v3_outcomes


def campaign_row(campaign_id):
    """The campaign (its title and test tick), from today's table or V3's.
    Scoring reads no HTML, so V3's is read without S3."""
    if campaigns_v3():
        vc, _ = v3_campaigns()
        return vc.V3Campaigns(dynamodb=dynamodb, html="none").get_item(Key={"campaignId": campaign_id}).get("Item")
    return dynamodb.Table(table_name("campaigns")).get_item(Key={"campaignId": campaign_id}).get("Item")


def campaign_result(campaign_id, recipient_id, email):
    """The person's result row. In V3 it is keyed by email, which the event
    carries (M35). An event without one was written before the switch (today's
    stream draining): its row is still in today's table, by recipientId. An
    account without today's tables (LEGACY_TABLES=off) has no such events."""
    if campaigns_v3():
        _, vo = v3_campaigns()
        if email:
            row = vo.V3Outcomes(dynamodb).get_item(Key=vo.key(campaign_id, email)).get("Item")
            # the same person the event names, as today's lookup by recipientId would
            return row if row and str(row.get("recipientId") or "") == str(recipient_id) else None
        if not vo.legacy_tables():
            return None
    return (
        dynamodb.Table(table_name("recipients"))
        .get_item(Key={"campaignId": campaign_id, "recipientId": recipient_id})
        .get("Item")
    )


BOARD = "GLOBAL"  # every total is on the one global board (sparse index later)

# events.eventType -> gamification rule (EventOperation). Tracking writes CLICK,
# the report button REPORT; the rest are written as those features land.
EVENT_RULES = {
    "OPEN": "Opened",
    "CLICK": "Clicked",
    "SUBMIT": "Compromised",
    "COMPROMISE": "Compromised",
    "CREDENTIAL_SUBMIT": "Compromised",
    "REPORT": "Reported",
    "TRAINED": "Trained",
    "EVALUATED": "Evaluated",
    "ACKNOWLEDGED": "Acknowledged",
}
ACKNOWLEDGED = "Acknowledged"  # worth what its roll-out says, not a rule

RULES_TTL_SECONDS = 300
_rules = {"at": 0.0, "points": {}}
_deserializer = TypeDeserializer()


def log(context, message, **fields):
    print(json.dumps({"message": message, "requestId": getattr(context, "aws_request_id", None), **fields}, default=str))


def fingerprint(email):
    """A short stable tag for a person in logs, instead of their email."""
    return hashlib.sha256(email.encode()).hexdigest()[:12]


def now_iso():
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def is_test_campaign(campaign):
    """The wizard's "test campaign" tick (a real boolean, or "true" as text)."""
    value = (campaign or {}).get("isTestCampaign")
    if isinstance(value, str):
        return value.strip().lower() == "true"
    return value is True


_v3 = None


def v3_rollouts_store():
    """The V3 roll-outs (ANNOUNCEMENTS_MODEL=v3), in today's shape, through
    shared/v3_rollouts.py (decision M24)."""
    global _v3
    if _v3 is None:
        try:  # in the Lambda zip, the module sits next to this file
            import v3_rollouts
        except ImportError:  # running from the repository (tests)
            from shared import v3_rollouts
        _v3 = v3_rollouts.V3Rollouts()
    return _v3


def rollout_as_campaign(row):
    """An announcement roll-out in the shape scoring reads: its title, its
    test tick, and what acknowledging it is worth (0 when unset or junk)."""
    try:
        points = int(Decimal(str(row.get("announcementAcknowledged"))))
    except (ArithmeticError, ValueError):
        points = 0
    return {
        "campaignTitle": row.get("announcementCampaignTitle") or row.get("announcementScenarioName") or "",
        "isTestCampaign": row.get("isAnnouncementTestCampaign"),
        "ackPoints": points,
    }


def campaign_name(campaign):
    return str((campaign or {}).get("campaignTitle") or (campaign or {}).get("campaignName") or "")[:200]


def rule_points(force=False):
    """EventOperation -> points, from the gamification rules (cached briefly,
    so an edit in the Gamification Engine applies within minutes)."""
    if force or not _rules["points"] or time.monotonic() - _rules["at"] > RULES_TTL_SECONDS:
        rows, kwargs = [], {}
        tbl = dynamodb.Table(table_name("gamification-rules"))
        while not progress_v3():
            resp = tbl.scan(**kwargs)
            rows.extend(resp.get("Items", []))
            if not resp.get("LastEvaluatedKey"):
                break
            kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
        if progress_v3():  # the V3 DEFAULT row, as today's rows (M32)
            vp, data = v3_progress()
            rows = vp.rules_to_legacy(dynamodb.Table(data.table_name("gamification-rules")).get_item(
                Key={"scopeId": vp.DEFAULT_SCOPE}).get("Item"))
        points = {}
        for row in rows:
            try:
                points[str(row.get("EventOperation"))] = int(Decimal(str(row.get("PointsAssigned"))))
            except (ArithmeticError, ValueError):  # a junk rule is just not scored
                continue
        _rules.update(at=time.monotonic(), points=points)
    return _rules["points"]


def frozen_points(campaign, rule):
    """What `rule` is worth in this campaign's own points (pointsRules, fixed
    when it was submitted: the approval Lambda), or None when the campaign has
    none for it (submitted before points were frozen, or a rule added since):
    it is then scored with the live rules, as before."""
    frozen = (campaign or {}).get("pointsRules")
    if not isinstance(frozen, dict) or rule not in frozen:
        return None
    try:
        return int(Decimal(str(frozen[rule])))
    except (ArithmeticError, ValueError):
        return None


def new_image(record):
    image = (record.get("dynamodb") or {}).get("NewImage") or {}
    return {k: _deserializer.deserialize(v) for k, v in image.items()}


def ledger_writes(email, rule, delta, image, campaign, at):
    """The transaction: the entry (only if new) and the total it adds to."""
    entry = {
        "owner": email,
        "entryId": f"E#{image['campaignId']}#{rule}",
        "rule": rule,
        "delta": delta,
        "campaignId": image["campaignId"],
        "campaignName": campaign_name(campaign),
        "recipientId": image.get("recipientId", ""),
        "sourceEventId": image.get("eventId", ""),
        "at": image.get("eventTimestamp") or at,
        "createdAt": at,
    }
    if progress_v3():
        # V3 (M31): the owner is userEmail, and each write moves version on
        vp, data = v3_progress()
        table = data.table_name("points-ledger")
        return [
            {"Put": {"TableName": table, "Item": {**vp.to_v3("points-ledger", entry), "version": 1},
                     "ConditionExpression": "attribute_not_exists(entryId)"}},
            {"Update": {"TableName": table, "Key": {"userEmail": str(email).strip().lower(), "entryId": TOTAL},
                        "UpdateExpression": "ADD points :d, entries :one, version :one SET updatedAt = :at, board = :board",
                        "ExpressionAttributeValues": {":d": delta, ":one": 1, ":at": at, ":board": BOARD}}},
        ]
    return [
        {
            "Put": {
                "TableName": LEDGER,
                "Item": entry,
                "ConditionExpression": "attribute_not_exists(entryId)",
            }
        },
        {
            "Update": {
                "TableName": LEDGER,
                "Key": {"owner": email, "entryId": TOTAL},
                "UpdateExpression": "ADD points :d, entries :one SET updatedAt = :at, board = :board",
                "ExpressionAttributeValues": {":d": delta, ":one": 1, ":at": at, ":board": BOARD},
            }
        },
    ]


class Skip(Exception):
    """This record can never score; log it and move on."""


def score(image, context, campaigns):
    """Score one event. Returns the points written, or raises Skip."""
    rule = EVENT_RULES.get(str(image.get("eventType", "")).upper())
    if not rule:
        raise Skip("not a scored action")
    if image.get("seed"):
        # The seed company (seed-data/seed_company.py) writes its own ledger.
        raise Skip("seed data")
    campaign_id, recipient_id = image.get("campaignId"), image.get("recipientId")
    if not campaign_id or not recipient_id:
        raise Skip("event without campaign or recipient")

    if rule == ACKNOWLEDGED:
        key = f"announcement#{campaign_id}"
        if key not in campaigns:
            try:
                if os.environ.get("ANNOUNCEMENTS_MODEL", "").strip().lower() == "v3":
                    row = v3_rollouts_store().load(campaign_id, with_body=False)  # the V3 roll-out (M24)
                else:
                    row = dynamodb.Table(table_name("announcements")).get_item(
                        Key={"announcementId": campaign_id}).get("Item")
            except ClientError as e:
                # Not allowed to read roll-outs (the role's grant not applied
                # yet): skip it rather than hold the stream up with retries.
                if e.response.get("Error", {}).get("Code") != "AccessDeniedException":
                    raise
                raise Skip("may not read the roll-out") from None
            campaigns[key] = rollout_as_campaign(row) if row else None
        campaign = campaigns[key]
        if campaign is None:
            raise Skip("no roll-out for the acknowledgement")
    else:
        if campaign_id not in campaigns:
            campaigns[campaign_id] = campaign_row(campaign_id)
        campaign = campaigns[campaign_id]
    if is_test_campaign(campaign):
        raise Skip("test campaign")

    if rule == ACKNOWLEDGED and os.environ.get("ANNOUNCEMENTS_MODEL", "").strip().lower() == "v3":
        # an announcement's person: in the V3 table (M24)
        recipient = v3_rollouts_store().person_by_id(campaign_id, recipient_id)
    elif rule == ACKNOWLEDGED:
        # an announcement's person stays in today's table until its own switch
        recipient = (
            dynamodb.Table(table_name("recipients"))
            .get_item(Key={"campaignId": campaign_id, "recipientId": recipient_id})
            .get("Item")
        )
    else:
        recipient = campaign_result(campaign_id, recipient_id, image.get("recipientEmail"))
    email = str((recipient or {}).get("recipientEmail") or (recipient or {}).get("email") or "").strip().lower()
    if not email:
        raise Skip("no recipient email")

    if rule == ACKNOWLEDGED:
        delta = campaign["ackPoints"]
    else:
        # one campaign, one set of points: its own, never a later edit's
        delta = frozen_points(campaign, rule)
        if delta is None:
            delta = rule_points().get(rule)
        if delta is None:
            delta = rule_points(force=True).get(rule)
    if not delta:
        raise Skip("action worth 0 points")

    try:
        client.transact_write_items(TransactItems=ledger_writes(email, rule, delta, image, campaign, now_iso()))
    except ClientError as e:
        reasons = e.response.get("CancellationReasons") or []
        if e.response.get("Error", {}).get("Code") == "TransactionCanceledException" and reasons and (
            reasons[0].get("Code") == "ConditionalCheckFailed"
        ):
            raise Skip("already counted for this campaign") from None
        raise
    log(context, "Points recorded", person=fingerprint(email), campaignId=campaign_id, rule=rule, delta=delta)
    return delta


def lambda_handler(event, context):
    failures = []
    campaigns = {}
    scored = skipped = 0
    for record in event.get("Records", []):
        if record.get("eventName") != "INSERT":
            continue
        image = new_image(record)
        try:
            score(image, context, campaigns)
            scored += 1
        except Skip as why:
            skipped += 1
            log(context, "Event not scored", reason=str(why), campaignId=image.get("campaignId"), eventId=image.get("eventId"))
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "AWSClientError")
            log(context, "Event scoring failed; will retry", code=code, campaignId=image.get("campaignId"), eventId=image.get("eventId"))
            failures.append({"itemIdentifier": record.get("dynamodb", {}).get("SequenceNumber")})
    log(context, "Batch done", scored=scored, skipped=skipped, failed=len(failures))
    return {"batchItemFailures": failures}
