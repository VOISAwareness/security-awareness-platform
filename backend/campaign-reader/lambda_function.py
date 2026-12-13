import decimal
import json
import os

import boto3
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb")
s3_client = boto3.client("s3")

CAMPAIGNS_TABLE = os.environ["CAMPAIGNS_TABLE"]
TEMPLATE_BUCKET = os.environ["TEMPLATE_BUCKET"]
TEMPLATE_KEY = os.environ["TEMPLATE_KEY"]

campaigns_table = dynamodb.Table(CAMPAIGNS_TABLE)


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


class DecimalEncoder(json.JSONEncoder):
    """
    Serialise DynamoDB numeric attributes (returned as decimal.Decimal)
    as JSON numbers: int when whole, otherwise float.

    Without this, json.dumps on any campaign item containing a numeric
    attribute (e.g. recipientCount) raises TypeError and the handler
    returns an opaque 500.
    """

    def default(self, obj):
        if isinstance(obj, decimal.Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def build_response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json"
        },
        "body": json.dumps(body, cls=DecimalEncoder)
    }


def lambda_handler(event, context):
    print(
        json.dumps(
            {
                "message": "Campaign reader invoked",
                "requestId": context.aws_request_id
            }
        )
    )

    path_parameters = event.get("pathParameters") or {}

    campaign_id = (
        path_parameters.get("campaignId")
        or event.get("campaignId")
        or "CMP-POC-001"
    )

    try:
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

        template_response = s3_client.get_object(
            Bucket=TEMPLATE_BUCKET,
            Key=TEMPLATE_KEY
        )

        template_html = (
            template_response["Body"]
            .read()
            .decode("utf-8")
        )

        required_placeholders = [
            "{{USER_NAME}}",
            "{{TRACKING_URL}}",
            "{{CAMPAIGN_ID}}"
        ]

        placeholder_results = {
            placeholder: placeholder in template_html
            for placeholder in required_placeholders
        }

        all_placeholders_present = all(
            placeholder_results.values()
        )

        return build_response(
            200,
            {
                "message": "Campaign and email template loaded successfully",
                "campaign": campaign,
                "template": {
                    "bucket": TEMPLATE_BUCKET,
                    "key": TEMPLATE_KEY,
                    "sizeBytes": len(template_html.encode("utf-8")),
                    "placeholderValidation": placeholder_results,
                    "allPlaceholdersPresent": all_placeholders_present
                }
            }
        )

    except ClientError as error:
        error_code = error.response.get("Error", {}).get(
            "Code",
            "AWSClientError"
        )

        print(
            json.dumps(
                {
                    "message": "AWS service operation failed",
                    "errorCode": error_code,
                    "requestId": context.aws_request_id
                }
            )
        )

        return build_response(
            500,
            {
                "message": "Unable to load campaign or email template",
                "errorCode": error_code,
                "requestId": context.aws_request_id
            }
        )

    except Exception:
        print(
            json.dumps(
                {
                    "message": "Unexpected function error",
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
