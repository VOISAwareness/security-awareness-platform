import json
import os
import uuid
from datetime import UTC, datetime

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

RECIPIENTS_TABLE = os.environ["RECIPIENTS_TABLE"]
EVENTS_TABLE = os.environ["EVENTS_TABLE"]
TRACKING_TOKEN_INDEX = os.environ["TRACKING_TOKEN_INDEX"]

dynamodb = boto3.resource("dynamodb")

recipients_table = dynamodb.Table(RECIPIENTS_TABLE)
events_table = dynamodb.Table(EVENTS_TABLE)


def outcomes_mod():
    """shared/v3_outcomes.py, for CAMPAIGNS_MODEL=v3 (decisions M34, M35)."""
    try:  # in the Lambda zip, the module sits next to this file
        import v3_outcomes
    except ImportError:  # running from the repository (tests)
        from shared import v3_outcomes
    return v3_outcomes


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def utc_timestamp():
    return datetime.now(UTC).isoformat()


def build_response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
        },
        "body": json.dumps(body)
    }


def get_tracking_token(event):
    path_parameters = event.get("pathParameters") or {}

    return (
        path_parameters.get("trackingToken")
        or event.get("trackingToken")
    )


def lambda_handler(event, context):
    tracking_token = get_tracking_token(event)

    if not tracking_token:
        return build_response(
            400,
            {
                "message": "trackingToken is required"
            }
        )

    try:
        if campaigns_v3():
            # a campaign's person in V3, an announcement's in today's table
            # until its own switch; written back where found
            recipients, in_v3 = outcomes_mod().find(recipients_table, TRACKING_TOKEN_INDEX, "trackingToken",
                                                    tracking_token, dynamodb)
        else:
            recipient_response = recipients_table.query(
                IndexName=TRACKING_TOKEN_INDEX,
                KeyConditionExpression=(
                    Key("trackingToken").eq(tracking_token)
                ),
                Limit=1
            )
            recipients, in_v3 = recipient_response.get("Items", []), False

        if not recipients:
            return build_response(
                404,
                {
                    "message": "Invalid or unavailable tracking token"
                }
            )

        recipient = recipients[0]

        campaign_id = recipient["campaignId"]
        recipient_id = recipient["recipientId"]

        event_id = f"EVT-{uuid.uuid4().hex}"
        event_timestamp = utc_timestamp()

        item = {
            "campaignId": campaign_id,
            "eventId": event_id,
            "recipientId": recipient_id,
            "eventType": "REPORT",
            "eventTimestamp": event_timestamp,
            "eventSource": "POC_REPORT_ENDPOINT",
            "trackingToken": tracking_token
        }
        if campaigns_v3():  # events go to V3's table, naming the person by email (M35)
            v3 = outcomes_mod()
            v3.events_tbl(events_table, dynamodb).put_item(Item=v3.event_item(item, recipient.get("recipientEmail")))
            results = v3.table_for(in_v3, recipients_table, dynamodb)
            key = v3.key_for(in_v3, campaign_id, recipient_id, recipient.get("recipientEmail"))
        else:
            events_table.put_item(Item=item)
            results, key = recipients_table, {"campaignId": campaign_id, "recipientId": recipient_id}

        results.update_item(
            Key=key,
            UpdateExpression=(
                "SET reportedAt = "
                "if_not_exists(reportedAt, :reportedAt), "
                "lastReportedAt = :reportedAt, "
                "updatedAt = :reportedAt "
                "ADD reportCount :increment"
            ),
            ExpressionAttributeValues={
                ":reportedAt": event_timestamp,
                ":increment": 1
            }
        )

        print(
            json.dumps(
                {
                    "message": "Report event recorded",
                    "campaignId": campaign_id,
                    "recipientId": recipient_id,
                    "eventId": event_id,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            200,
            {
                "message": "Report event recorded successfully",
                "campaignId": campaign_id,
                "recipientId": recipient_id,
                "eventId": event_id,
                "eventType": "REPORT",
                "eventTimestamp": event_timestamp
            }
        )

    except ClientError as error:
        error_code = error.response.get(
            "Error", {}
        ).get("Code", "AWSClientError")

        print(
            json.dumps(
                {
                    "message": "Report operation failed",
                    "errorCode": error_code,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            500,
            {
                "message": "Unable to record report event",
                "requestId": context.aws_request_id
            }
        )

    except Exception as error:
        print(
            json.dumps(
                {
                    "message": "Unexpected report error",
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
