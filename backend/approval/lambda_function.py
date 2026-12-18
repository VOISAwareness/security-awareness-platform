import json
import os
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal

import boto3
from botocore.exceptions import BotoCoreError, ClientError

CAMPAIGNS_TABLE = os.environ["CAMPAIGNS_TABLE"]
# Campaigns saved before the wizard sent startAt (a UTC instant) have only the
# local startTime with no zone; it is read at this offset from UTC (IST).
DEFAULT_UTC_OFFSET_MINUTES = int(os.environ.get("DEFAULT_UTC_OFFSET_MINUTES", "330"))

# The recipient lists (user-lists table): named after the campaigns table
# unless set, since this Lambda's settings predate Terraform.
USER_LISTS_TABLE = os.environ.get("USER_LISTS_TABLE") or (
    CAMPAIGNS_TABLE.rsplit("-campaigns", 1)[0] + "-user-lists"
)

dynamodb = boto3.resource("dynamodb")
campaigns_table = dynamodb.Table(CAMPAIGNS_TABLE)
user_lists_table = dynamodb.Table(USER_LISTS_TABLE)


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def campaigns_tbl(html=True):
    """The campaigns table: today's, or the V3 one behind today's call shapes
    (CAMPAIGNS_MODEL=v3, shared/v3_campaigns.py, decision M33)."""
    if not campaigns_v3():
        return campaigns_table
    try:  # in the Lambda zip, the module sits next to this file
        import v3_campaigns
    except ImportError:  # running from the repository (tests)
        from shared import v3_campaigns
    return v3_campaigns.V3Campaigns(dynamodb=dynamodb, html=html)


def progress_v3():
    return os.environ.get("PROGRESS_MODEL", "").strip().lower() == "v3"


def current_points():
    """What each action is worth in the Gamification Engine right now:
    {"Clicked": -30, "Reported": 50, ...} (EventOperation -> points), or None
    where this Lambda has no rules table to read.

    A campaign keeps these from the moment it is submitted (pointsRules), so
    an edit made later, for another campaign, never changes what its people
    earn (points-engine scores with the campaign's own copy)."""
    if progress_v3():
        try:  # in the Lambda zip, the modules sit next to this file
            import v3_progress as vp
            import vshield_data as vd
        except ImportError:  # running from the repository (tests)
            from shared import v3_progress as vp
            from shared import vshield_data as vd
        item = dynamodb.Table(vd.table_name("gamification-rules")).get_item(
            Key={"scopeId": vp.DEFAULT_SCOPE}).get("Item")
        rows = vp.rules_to_legacy(item)
    else:
        name = os.environ.get("GAMIFICATION_RULES_TABLE")
        if not name:
            return None
        rows, kwargs, table = [], {}, dynamodb.Table(name)
        while True:
            page = table.scan(**kwargs)
            rows.extend(page.get("Items", []))
            if not page.get("LastEvaluatedKey"):
                break
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    points = {}
    for row in rows:
        try:
            points[str(row.get("EventOperation"))] = int(Decimal(str(row.get("PointsAssigned"))))
        except (ArithmeticError, ValueError):  # a junk rule is not frozen (points-engine skips it too)
            continue
    return points


def frozen_points(context, campaign_id):
    """current_points() for SUBMIT, or None (the campaign is then scored with
    the live rules, as before) when they cannot be read: a role not yet allowed
    to read them (the sandbox before its Terraform apply) never blocks a submit."""
    try:
        points = current_points()
    except ClientError as error:
        code = error.response.get("Error", {}).get("Code", "")
        if code != "AccessDeniedException":
            raise
        points = None
    if not points:
        print(json.dumps({"message": "Points not frozen on the campaign; it is scored with the live rules",
                          "campaignId": campaign_id, "requestId": context.aws_request_id}))
        return None
    return points


def with_own_points(update_expression, extra_values, campaign, context, campaign_id):
    """The update, also giving the campaign its own copy of the points when it
    has none (campaigns made before campaigns-api copied them at creation)."""
    if isinstance(campaign.get("pointsRules"), dict) and campaign["pointsRules"]:
        return update_expression, extra_values
    points = frozen_points(context, campaign_id)
    if not points:
        return update_expression, extra_values
    return (update_expression + ", pointsRules = :points, pointsVersion = :pointsOne",
            {**extra_values, ":points": points, ":pointsOne": 1})


# `required_statuses` is a tuple: SUBMIT accepts more than one starting state.
# A REJECTED campaign goes back for review only when the approver asked for
# changes (changesRequested); a plain reject is final (checked in the handler).
TRANSITIONS = {
    "SUBMIT": {
        "required_statuses": ("DRAFT", "REJECTED"),
        "new_status": "PENDING_APPROVAL"
    },
    "APPROVE": {
        "required_statuses": ("PENDING_APPROVAL",),
        "new_status": "APPROVED"
    },
    "REJECT": {
        "required_statuses": ("PENDING_APPROVAL",),
        "new_status": "REJECTED"
    },
    # The creator pulls a request back to DRAFT, e.g. once its start time has
    # passed without a decision, so it can be rescheduled and resubmitted.
    "WITHDRAW": {
        "required_statuses": ("PENDING_APPROVAL",),
        "new_status": "DRAFT"
    }
}


def utc_timestamp():
    return datetime.now(UTC).isoformat()


# A test campaign is sent only to the email IDs its author added one by one
# (testRecipientEmails) instead of a recipient list; the wizard allows this many.
MAX_TEST_RECIPIENTS = 10


def is_test_campaign(campaign):
    """The wizard's "test campaign" tick (a real boolean, or "true" as text)."""
    value = campaign.get("isTestCampaign")
    if isinstance(value, str):
        return value.strip().lower() == "true"
    return value is True


def uses_test_recipients(campaign):
    """
    A test campaign with its own email IDs (testRecipientEmails, written by the
    wizard's email step). Test campaigns saved before that field existed have
    none and keep their recipient list.
    """
    return is_test_campaign(campaign) and isinstance(
        campaign.get("testRecipientEmails"), list | tuple
    )


def check_test_recipients(campaign):
    """What blocks a test campaign's recipients: none added, or too many."""
    raw = campaign.get("testRecipientEmails")
    emails = {
        str(e or "").strip().lower()
        for e in (raw if isinstance(raw, list | tuple) else [])
        if "@" in str(e or "")
    }
    if not emails:
        return ["Test email IDs are required for a test campaign"]
    if len(emails) > MAX_TEST_RECIPIENTS:
        return [
            f"A test campaign can have at most {MAX_TEST_RECIPIENTS} test email IDs"
        ]
    return []


# Fields a campaign must carry before it can leave DRAFT. The wizard's Review &
# Publish step performs NO validation of its own — every missing value silently
# falls back to a demo default — so this is the only place it is enforced.
def utc_now():
    return datetime.now(UTC)


def start_instant(campaign):
    """
    When the campaign starts, as an aware UTC datetime, or None if it has no
    readable start: startAt (UTC ISO, written by the wizard) first, else the
    local startTime ("2026-11-05T14:30") at the default offset.
    """
    raw = str(campaign.get("startAt") or "").strip()
    if raw:
        try:
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except ValueError:
            pass
    local = str(campaign.get("startTime") or "").strip()[:16]
    try:
        naive = datetime.strptime(local, "%Y-%m-%dT%H:%M")
    except ValueError:
        return None
    zone = timezone(timedelta(minutes=DEFAULT_UTC_OFFSET_MINUTES))
    return naive.replace(tzinfo=zone).astimezone(UTC)


def has_started(campaign):
    start = start_instant(campaign)
    return start is not None and start <= utc_now()


def list_row(list_id):
    """The list's row in today's shape: today's table, or the V3 one with
    LISTS_MODEL=v3 (shared/v3_lists.py, decision M29)."""
    if os.environ.get("LISTS_MODEL", "").strip().lower() != "v3":
        return user_lists_table.get_item(Key={"userListId": list_id}).get("Item")
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_lists
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import v3_lists, vshield_data
    item = dynamodb.Table(vshield_data.table_name("userlists-data")).get_item(Key={"userListId": list_id}).get("Item")
    return v3_lists.to_legacy(v3_lists.LISTS, item) if item else None


def recipient_list_problem(list_id):
    """
    Why the chosen recipient list can't be sent to, or None. Only what is
    known to be wrong blocks: the list was deleted, its upload never finished
    or failed (status other than READY), or it has no people (totalUsers 0).
    A list row without a status (older lists) passes on its count. If the
    list can't be read at all (permissions), nothing is blocked here; the
    sender still refuses an empty list visibly at the start time.
    """
    try:
        item = list_row(list_id)
    except (ClientError, BotoCoreError) as error:
        code = error.response.get("Error", {}).get("Code") if isinstance(error, ClientError) else type(error).__name__
        print(json.dumps({"message": "Recipient list not checked", "code": code}))
        return None
    if not item:
        return "The recipient list no longer exists. Choose another list"
    name = str(item.get("name") or list_id)
    status = str(item.get("status") or "").upper()
    if status and status != "READY":
        return (
            f'The recipient list "{name}" is not ready ({status.lower()}): its upload did not finish. '
            "Upload it again or choose another list"
        )
    total = item.get("totalUsers")
    if total is not None and int(total) <= 0:
        return f'The recipient list "{name}" has no people in it. Choose another list'
    return None


# The link placeholders email-sender replaces (its INLINE_LINK_PLACEHOLDERS).
LINK_PLACEHOLDERS = ("{{phishLink}}", "{{PHISH_LINK}}", "{{phishingLink}}", "{{trackingUrl}}", "{{TRACKING_URL}}")


def validate_for_submit(campaign):
    """Return a list of human-readable problems blocking submission."""
    problems = []

    def missing(field):
        return not str(campaign.get(field) or "").strip()

    for field, label in (
        ("campaignTitle", "Campaign Title"),
        ("campaignDescription", "Campaign Description"),
        ("startTime", "Start Time"),
        ("senderEmailId", "Sender Email ID"),
        ("emailSubject", "Email Subject"),
        ("selectedListId", "Recipient List"),
        ("trainingId", "Training Path"),
    ):
        # A test campaign has its own email IDs instead of a recipient list.
        if field == "selectedListId" and uses_test_recipients(campaign):
            problems.extend(check_test_recipients(campaign))
        elif missing(field):
            problems.append(f"{label} is required")
        elif field == "selectedListId":
            # a list is chosen: it must have people to send to
            problem = recipient_list_problem(str(campaign["selectedListId"]).strip())
            if problem:
                problems.append(problem)

    # End time may be omitted only when the campaign auto-ends after sending.
    if missing("endTime") and not campaign.get("autoEndPostSending"):
        problems.append(
            "End Time is required unless the campaign auto-ends after sending"
        )

    # The wizard accepts either a catalogue page or hand-authored HTML.
    if missing("landingPageId") and missing("landingPageContent"):
        problems.append("A Landing Page must be attached or designed")

    # What email-sender needs at the start time (it refuses the campaign
    # otherwise): an email body, or a legacy S3 template, and in an inline
    # body the phishing link placeholder it replaces with each person's link.
    has_template = not missing("templateBucket") and not missing("templateKey")
    if not has_template:
        if missing("emailBody"):
            problems.append("Email body is required")
        elif not any(p in str(campaign.get("emailBody")) for p in LINK_PLACEHOLDERS):
            problems.append(
                "The email body needs the phishing link placeholder ({{phishLink}}) "
                "so each person gets their own tracked link"
            )

    return problems


def build_response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json"
        },
        "body": json.dumps(body, default=str)
    }


def parse_request_body(event):
    body = event.get("body")

    if body is None:
        return {}

    if isinstance(body, dict):
        return body

    try:
        return json.loads(body)
    except json.JSONDecodeError as err:
        raise ValueError("Request body must contain valid JSON") from err


def identify_action(event):
    route_key = str(event.get("routeKey", "")).lower()
    raw_path = str(event.get("rawPath", "")).lower().rstrip("/")

    if route_key.endswith("/submit") or raw_path.endswith("/submit"):
        return "SUBMIT"

    if route_key.endswith("/approve") or raw_path.endswith("/approve"):
        return "APPROVE"

    if route_key.endswith("/reject") or raw_path.endswith("/reject"):
        return "REJECT"

    if route_key.endswith("/withdraw") or raw_path.endswith("/withdraw"):
        return "WITHDRAW"

    # Allows direct Lambda console testing during the POC.
    return str(event.get("action", "")).upper()


def lambda_handler(event, context):
    try:
        path_parameters = event.get("pathParameters") or {}
        request_body = parse_request_body(event)

        campaign_id = (
            path_parameters.get("campaignId")
            or event.get("campaignId")
        )

        action = identify_action(event)

        # Temporary POC identity.
        # Later this will come from authenticated Entra ID claims.
        actor = (
            request_body.get("actor")
            or event.get("actor")
        )

        comments = (
            request_body.get("comments")
            or event.get("comments")
            or ""
        )

        # Approvers can approve, reject, or reject with a notification asking
        # the creator for changes. They never edit the campaign themselves.
        notify = request_body.get("notify") is True

        if not campaign_id:
            return build_response(
                400,
                {
                    "message": "campaignId is required"
                }
            )

        if action not in TRANSITIONS:
            return build_response(
                400,
                {
                    "message": "Unable to identify workflow action",
                    "allowedActions": list(TRANSITIONS)
                }
            )

        if not actor:
            return build_response(
                400,
                {
                    "message": "actor is required for the POC"
                }
            )

        # Every reject says why: a plain reject is final and its reason is all
        # the creator gets; a reject with notification is the message asking
        # for changes.
        if action == "REJECT" and not comments.strip():
            return build_response(
                400,
                {
                    "message": (
                        "comments are required when rejecting with a "
                        "notification to the creator"
                        if notify
                        else "A reason is required to reject a campaign"
                    )
                }
            )

        transition = TRANSITIONS[action]
        required_statuses = transition["required_statuses"]
        new_status = transition["new_status"]
        changed_at = utc_timestamp()

        campaign_response = campaigns_tbl().get_item(
            Key={
                "campaignId": campaign_id
            }
        )

        campaign = campaign_response.get("Item")

        if campaign is None:
            return build_response(
                404,
                {
                    "message": "Campaign not found",
                    "campaignId": campaign_id
                }
            )

        current_status = campaign.get("status")

        if current_status not in required_statuses:
            return build_response(
                409,
                {
                    "message": "Invalid campaign status transition",
                    "campaignId": campaign_id,
                    "action": action,
                    "currentStatus": current_status,
                    "requiredStatus": list(required_statuses)
                }
            )

        # A plain reject is final: only a campaign sent back with a request
        # for changes goes back for review. The rest are copied to a new draft.
        if (
            action == "SUBMIT"
            and current_status == "REJECTED"
            and campaign.get("changesRequested") is not True
        ):
            return build_response(
                409,
                {
                    "message": (
                        "This campaign was rejected and is closed. "
                        "Copy it to a new draft to try again."
                    ),
                    "campaignId": campaign_id,
                    "code": "REJECTED_FINAL"
                }
            )

        # Nothing is approved, or submitted, to start in the past: an expired
        # request is rescheduled by its creator ("Extend and invoke") and
        # submitted again, so nothing ever sends at an unexpected time.
        if action in ("SUBMIT", "APPROVE") and has_started(campaign):
            return build_response(
                409,
                {
                    "message": (
                        "The campaign's start time has passed. "
                        + (
                            "The creator can reschedule it and submit it again."
                            if action == "APPROVE"
                            else "Pick a later start time."
                        )
                    ),
                    "campaignId": campaign_id,
                    "code": "START_PASSED"
                }
            )

        # Only the creator may pull their own request back. createdBy is
        # client-supplied until Entra ID lands; campaigns created before it
        # existed have none, so they are not blocked.
        creator = str(campaign.get("createdBy") or "").strip().lower()
        if (
            action == "WITHDRAW"
            and creator
            and creator != str(actor).strip().lower()
        ):
            return build_response(
                403,
                {
                    "message": "Only the campaign's creator can withdraw it",
                    "campaignId": campaign_id
                }
            )

        extra_values = {}
        points_condition = ""

        if action == "SUBMIT":
            problems = validate_for_submit(campaign)
            if problems:
                return build_response(
                    400,
                    {
                        "message": "Campaign is not ready to submit",
                        "campaignId": campaign_id,
                        "problems": problems
                    }
                )

            update_expression = (
                "SET #status = :newStatus, "
                "submittedBy = :actor, "
                "submittedAt = :changedAt, "
                "submissionComments = :comments, "
                "updatedAt = :changedAt"
            )
            # One campaign, one set of points: a campaign made before campaigns
            # had their own copy (campaigns-api) gets one now.
            update_expression, extra_values = with_own_points(update_expression, extra_values, campaign,
                                                              context, campaign_id)

        elif action == "APPROVE":
            # The same checks again: a campaign submitted before a check
            # existed, or changed since, must not be approved only to fail
            # at its start time. The approver sees what is missing and can
            # send it back for changes.
            problems = validate_for_submit(campaign)
            if problems:
                return build_response(
                    400,
                    {
                        "message": "Campaign is not ready to approve",
                        "campaignId": campaign_id,
                        "problems": problems
                    }
                )

            # The approver approves the points they saw: if the campaign's own
            # points changed since (pointsVersion), they review them again.
            seen = request_body.get("pointsVersion")
            if seen is not None:
                try:
                    seen = int(seen)
                except (TypeError, ValueError):
                    raise ValueError("pointsVersion must be a whole number") from None
                if seen != int(campaign.get("pointsVersion") or 0):
                    return build_response(
                        409,
                        {
                            "message": "The campaign's points were changed after you opened it. Review them again.",
                            "campaignId": campaign_id,
                            "code": "POINTS_CHANGED"
                        }
                    )
                points_condition = (" AND pointsVersion = :seenPoints" if seen
                                    else " AND attribute_not_exists(pointsVersion)")
                if seen:
                    extra_values[":seenPoints"] = seen

            update_expression = (
                "SET #status = :newStatus, "
                "approvedBy = :actor, "
                "approvedAt = :changedAt, "
                "approvalComments = :comments, "
                "updatedAt = :changedAt"
            )
            update_expression, extra_values = with_own_points(update_expression, extra_values, campaign,
                                                              context, campaign_id)

        elif action == "REJECT":
            # changesRequested separates "reject with notification" (the
            # creator fixes and resubmits) from a plain reject.
            update_expression = (
                "SET #status = :newStatus, "
                "rejectedBy = :actor, "
                "rejectedAt = :changedAt, "
                "rejectionComments = :comments, "
                "changesRequested = :notify, "
                "updatedAt = :changedAt"
            )
            extra_values[":notify"] = notify

        else:
            update_expression = (
                "SET #status = :newStatus, "
                "withdrawnBy = :actor, "
                "withdrawnAt = :changedAt, "
                "withdrawalComments = :comments, "
                "updatedAt = :changedAt"
            )

        # Guard against a concurrent transition: the status must still be one of
        # the ones we checked above when the write lands.
        status_placeholders = {
            f":expectedStatus{i}": value
            for i, value in enumerate(required_statuses)
        }
        condition = (
            f"#status IN ({', '.join(status_placeholders)})"
        ) + points_condition

        update_response = campaigns_tbl().update_item(
            Key={
                "campaignId": campaign_id
            },
            UpdateExpression=update_expression,
            ConditionExpression=condition,
            ExpressionAttributeNames={
                "#status": "status"
            },
            ExpressionAttributeValues={
                ":newStatus": new_status,
                ":actor": actor,
                ":comments": comments,
                ":changedAt": changed_at,
                **extra_values,
                **status_placeholders
            },
            ReturnValues="ALL_NEW"
        )

        print(
            json.dumps(
                {
                    "message": "Campaign workflow updated",
                    "campaignId": campaign_id,
                    "action": action,
                    "previousStatus": current_status,
                    "newStatus": new_status,
                    "actor": actor,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            200,
            {
                "message": "Campaign workflow updated successfully",
                "campaignId": campaign_id,
                "action": action,
                "previousStatus": current_status,
                "currentStatus": new_status,
                "actor": actor,
                "changedAt": changed_at,
                "campaign": update_response["Attributes"]
            }
        )

    except ValueError as error:
        return build_response(
            400,
            {
                "message": str(error)
            }
        )

    except campaigns_table.meta.client.exceptions.ConditionalCheckFailedException:
        return build_response(
            409,
            {
                "message": "Campaign status or points changed before the action completed. Refresh and review it again."
            }
        )

    except ClientError as error:
        error_code = error.response.get(
            "Error", {}
        ).get("Code", "AWSClientError")

        print(
            json.dumps(
                {
                    "message": "Campaign workflow operation failed",
                    "errorCode": error_code,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            500,
            {
                "message": "Unable to update campaign workflow",
                "errorCode": error_code,
                "requestId": context.aws_request_id
            }
        )

    except Exception as error:
        print(
            json.dumps(
                {
                    "message": "Unexpected workflow error",
                    "errorType": type(error).__name__,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            500,
            {
                "message": "An unexpected error occurred",
                "requestId": context.aws_request_id
            }
        )
