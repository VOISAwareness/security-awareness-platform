"""V3 scenarios and landing pages for reference-api.

docs/database-v3-migration.md, steps 1 and 2 ("RA on vshield_data"). Used only
when CONTENT_MODEL=v3; otherwise reference-api serves today's tables exactly
as before. Every read and write goes through vshield_data, so its rules hold
here too:

- one row per record, DRAFT -> PUBLISHED -> DELETED; a draft is its owner's
  alone (someone else's reads as not found);
- IDs drawn from the counter on the first save;
- every change names the `version` it read, and a change made meanwhile is a
  409 carrying the row as it is now;
- HTML in S3 (emailBodyHtml, browserPageHtml, landingPageHtml in a request;
  their object keys in the row), read back only when one record is opened;
- lists are index queries, one page at a time; there is no scan;
- who is calling comes from the sign-in token (or, in the sandbox only, the
  request's actor/viewer: ALLOW_REQUEST_IDENTITY=true).

Routes keep today's paths:

  GET    /scenarios                published, newest change first;
                                   ?status=DRAFT for the caller's own drafts;
                                   ?limit=, ?next= for the following page
  GET    /scenarios/{id}           one record with its HTML
  POST   /scenarios                a new draft; {"copyOf": id} clones a
                                   record, {"revisionOf": id} starts a
                                   revision of the caller's published one
  PUT    /scenarios/{id}           save a draft: {"version": n, ...fields}
  POST   /scenarios/{id}/publish   {"version": n}
  DELETE /scenarios/{id}?version=n

and the same under /landing-pages, plus

  POST   /landing-pages/{id}/preview-upload   {"contentType": "image/jpeg"}
                                   a presigned POST for the gallery's picture
                                   of the caller's own draft; the browser
                                   posts the picture, then saves the draft with
                                   {"previewImageKey": key}

The editors' autosave routes (/scenario-drafts, /landing-page-drafts) are
not here: they keep the editor's unfinished form in today's scenario-drafts
table, in V3 too (decision M23). A record saved from the editor is a DRAFT
row of its own table until it is published.

handle() returns (status, body) and leaves the HTTP response to
lambda_function, so the two modes answer in the same format.
"""

import base64
import binascii
import json
import os

try:  # in the Lambda zip, the module sits next to this file
    import vshield_data as vd
except ImportError:  # running from the repository (tests)
    from shared import vshield_data as vd

ENTITIES = {"scenarios": vd.SCENARIOS, "landing-pages": vd.LANDING_PAGES}

PREVIEW_UPLOAD = "POST /landing-pages/{id}/preview-upload"

ROUTES = frozenset(
    f"{verb} /{path}{suffix}"
    for path in ENTITIES
    for verb, suffix in (("GET", ""), ("GET", "/{id}"), ("POST", ""), ("PUT", "/{id}"),
                         ("POST", "/{id}/publish"), ("DELETE", "/{id}"))
) | {PREVIEW_UPLOAD}

# Request fields that steer the call and are never stored.
CONTROL_FIELDS = frozenset({"version", "activeStep", "actor", "viewer", "role", "copyOf", "revisionOf"})

PAGE_DEFAULT = 50
PAGE_MAX = 200


def enabled():
    return os.environ.get("CONTENT_MODEL", "").strip().lower() == "v3"


_data = None


def data():
    """One Data per Lambda container, made on first use."""
    global _data
    if _data is None:
        _data = vd.Data()
    return _data


class BadRequest(Exception):
    pass


def entity_of(route):
    path = route.split(" ", 1)[1].split("/")[1]
    return ENTITIES[path]


def parse_version(value):
    if value is None or value == "":
        raise BadRequest("version is required")
    if isinstance(value, bool):
        raise BadRequest("version must be a whole number")
    try:
        version = int(value)
    except (TypeError, ValueError):
        raise BadRequest("version must be a whole number") from None
    if version < 1:
        raise BadRequest("version must be a whole number")
    return version


def parse_step(value):
    """The wizard step a draft was left on, or None."""
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise BadRequest("activeStep must be a whole number")
    try:
        step = int(value)
    except (TypeError, ValueError):
        raise BadRequest("activeStep must be a whole number") from None
    if not 0 <= step <= 20:
        raise BadRequest("activeStep must be 0 to 20")
    return step


def visible(row, who):
    """Never hand back someone else's draft, not even inside a 409."""
    if not row or (row.get("status") == vd.DRAFT and row.get("draftOwner") != vd.who_email(who)):
        return None
    return row


def parse_limit(value):
    if value in (None, ""):
        return PAGE_DEFAULT
    try:
        limit = int(value)
    except (TypeError, ValueError):
        raise BadRequest("limit must be a whole number") from None
    if not 1 <= limit <= PAGE_MAX:
        raise BadRequest(f"limit must be 1 to {PAGE_MAX}")
    return limit


def encode_next(last_key):
    if not last_key:
        return None
    raw = json.dumps(last_key, sort_keys=True, default=str).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_next(token, entity, index_key, index_value):
    """The page token back into the index position it came from. It must be
    a position in the same list (the same status, or the caller's own
    drafts), so a token can't be used to read from another list."""
    if not token:
        return None
    try:
        padded = token + "=" * (-len(token) % 4)
        start = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except (ValueError, binascii.Error, UnicodeError):
        raise BadRequest("next is not a valid page token") from None
    expected = {entity.key, index_key, "modifiedAt"}
    if (not isinstance(start, dict) or set(start) != expected
            or not all(isinstance(v, str) for v in start.values())
            or start[index_key] != index_value):
        raise BadRequest("next is not a valid page token")
    return start


def fields_of(body):
    return {k: v for k, v in body.items() if k not in CONTROL_FIELDS}


def handle(route, event, params, body, present=lambda row: row, clean=lambda fields: fields):
    """One V3 content request. `body` is the parsed JSON body ({} for none);
    `present` prepares a row for the response (a presigned cover) and `clean`
    a request's fields for storing (a presigned cover back to its key).
    -> (status, response body)"""
    who = None
    try:
        who = vd.caller(event)
        entity = entity_of(route)
        query = event.get("queryStringParameters") or {}
        record_id = (params or {}).get("id")
        db = data()

        if route == PREVIEW_UPLOAD:
            upload = db.file_upload(entity, record_id, who, "previewImageKey", body.get("contentType"))
            return 201, {"data": upload}

        if route.startswith("GET ") and not record_id:
            limit = parse_limit(query.get("limit"))
            status = str(query.get("status") or vd.PUBLISHED).upper()
            if status == vd.DRAFT:
                start = decode_next(query.get("next"), entity, "draftOwner", vd.who_email(who))
                rows, last = db.list_my_drafts(entity, who, limit, start)
            elif status == vd.PUBLISHED:
                start = decode_next(query.get("next"), entity, "status", vd.PUBLISHED)
                rows, last = db.list_published(entity, limit, start, who)
            else:
                raise BadRequest("status must be PUBLISHED or DRAFT")
            items = [present(r) for r in rows]
            return 200, {"data": items, "count": len(items), "next": encode_next(last)}

        if route.startswith("GET "):
            return 200, {"data": present(db.get(entity, record_id, who, with_html=True))}

        if route.endswith("/publish"):
            row = db.publish(entity, record_id, who, parse_version(body.get("version")))
            return 200, {"data": present(row)}

        if route.startswith("DELETE "):
            row = db.delete(entity, record_id, who, parse_version(query.get("version")))
            return 200, {"data": present(row) if row else None}

        if route.startswith("POST "):
            if body.get("copyOf") and body.get("revisionOf"):
                raise BadRequest("Send copyOf or revisionOf, not both")
            if body.get("copyOf"):
                row = db.clone(entity, str(body["copyOf"]), who)
            elif body.get("revisionOf"):
                row = db.start_revision(entity, str(body["revisionOf"]), who)
            else:
                row = db.save_draft(entity, clean(fields_of(body)), who,
                                    active_step=parse_step(body.get("activeStep")))
            return 201, {"data": present(row)}

        # PUT /{id}: save a draft
        row = db.save_draft(entity, clean(fields_of(body)), who, record_id=record_id,
                            version=parse_version(body.get("version")),
                            active_step=parse_step(body.get("activeStep")))
        return 200, {"data": present(row)}

    except BadRequest as e:
        return 400, {"error": {"message": str(e)}}
    except vd.Conflict as e:
        current = visible(e.current, who)
        current = present(current) if current else None
        return 409, {"error": {"message": str(e), "current": current}}
    except vd.DataError as e:
        return e.status, {"error": {"message": str(e)}}
