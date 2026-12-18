"""
insights-api: what Insights, the Big Picture and Home read, worked out from
the real tables.

GET /insights?role=   one payload in the shapes the frontend's pure
                      functions already take (docs/insights-data.md):
  items       one { campaign, report } per sent campaign (test campaigns
              left out), from the campaign's recipient rows
  org         24 steps of 30 days, oldest first: risk tiers, cohorts, who
              moved, drivers and training, company-wide and per department
  people      { months, campaigns, total, departments }: what the
              department charts count, worked out from the people table
              (each department's people at each level by month, its risk
              drivers and its hook rate by campaign type). The people
              themselves are read a page at a time from GET /insights/people.
  programmes  each training path over the year (completion, quiz score, pass
              rate, average days to complete)
  asOf        when it was worked out (epoch ms); the period ends here

GET /insights/people?role=&f=&q=&page=&size=   one page of the people table
                      (no email address) that the people lists show: `f` the
                      filters as JSON (services/insightsPeople.js peopleFor's),
                      `q` a name or department to find; with the total and,
                      for each of the list's three filters, how many people
                      each value holds

GET /insights/campaigns?role=&viewer=&campaign=&page=&size=&pts=&dept=
                      the Leaderboard's My Campaigns: every sent campaign (the
                      rail), and one campaign's board: its recipients ranked by
                      the points it gave them (`pts`: Reported,Clicked,
                      Compromised, the live rules), the podium, one page of the
                      ranks after it, the viewer's row and the one above it,
                      and its departments ranked. No email addresses.

GET /insights/board?role=&viewer=   the Leaderboard's My Campaigns boards
                      and Big Picture: every sent campaign (with when it
                      ends), and everyone's points today (the points ledger's
                      totals) with what they did with each email. No email
                      addresses; `you` names the viewer's own key.

Rules (docs/database-schema.md, the sample data's):
- A person's tier looks at their last 90 days: critical gave details away,
  high clicked more than once, moderate clicked once or never reported, low
  reported and never clicked. The Risk Score is everyone's tier on 0-100.
- Opened counts anyone who opened, clicked, gave details or reported.
- Trained after a click: the training that click led to was passed.
- Gave details away is that it happened, never what was typed.

Everything is read from recipients (one row per person per campaign),
training-assignments, users and campaigns. Recipient rows are read from the
insights-summaries table: a slim copy of each phishing row, kept up to date
from the recipients table's stream (summarise_handler) and filled once by
seed-data/backfill_insights_summaries.py; until that backfill has finished,
the recipients table itself. Building it is the scheduled
builder's job, never a viewer's (docs/insights-totals.md): the same code
runs as the insights-builder Lambda (build_handler), which works Insights
and the board out on a schedule and saves both to a private S3 prefix;
GET /insights and GET /insights/board serve that saved snapshot. Only when
there is no snapshot yet, or an admin asks for a fresh one, does a request
build (and save) it.
Insights is for the roles that have the Analytics page; the role is
client-asserted until SSO (as everywhere else for now).
"""
import decimal
import hashlib
import json
import logging
import math
import os
import re
import statistics
import time
from collections import defaultdict
from datetime import UTC, datetime, timedelta

import boto3
from boto3.dynamodb.conditions import Attr, Key
from boto3.dynamodb.types import TypeDeserializer
from botocore.exceptions import BotoCoreError, ClientError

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
dynamodb = boto3.resource("dynamodb")
campaigns_table = dynamodb.Table(table_name("campaigns"))
recipients_table = dynamodb.Table(table_name("recipients"))
users_table = dynamodb.Table(table_name("users"))
assignments_table = dynamodb.Table(table_name("training-assignments"))
paths_table = dynamodb.Table(table_name("training-paths"))
ledger_table = dynamodb.Table(table_name("points-ledger"))
summaries_table = dynamodb.Table(os.environ.get("SUMMARIES_TABLE") or table_name("insights-summaries"))
rules_table = dynamodb.Table(table_name("gamification-rules"))  # the points the default views use
s3 = boto3.client("s3")
# One data point per saved snapshot: the stale-snapshot alarm
# (insights_builder.tf) fires when none comes for a while.
cloudwatch = boto3.client("cloudwatch")
SAVED_METRIC = {"Namespace": "VShield", "MetricName": "InsightsSnapshotSaved"}
# The alarm's Project dimension: the table prefix in the sandbox (Terraform's
# alarm uses name_prefix), METRICS_PROJECT where tables have no prefix.
METRICS_PROJECT = os.environ.get("METRICS_PROJECT") or TABLE_PREFIX

# What a summary keeps of a recipient row: exactly the fields outcome() and
# the campaign refresh read, so a build from summaries is the same build.
# Never the tracking token, the name, or anything typed on a landing page.
SUMMARY_FIELDS = ("campaignId", "recipientId", "recipientEmail", "department", "sentAt", "createdAt",
                  "sendStatus", "deliveredAt", "openedAt", "clickedAt", "compromisedAt", "reportedAt",
                  "trainingAssignmentId")
# Written by the backfill once every existing row has a summary; until then
# builds read the recipients table.
SUMMARIES_READY_KEY = "#backfill"

# Where the builder saves Insights and the board (private; blank: no snapshot,
# every request builds, as on a laptop or in tests).
SNAPSHOT_BUCKET = os.environ.get("SNAPSHOT_BUCKET", "")
SNAPSHOT_PREFIX = os.environ.get("SNAPSHOT_PREFIX", "insights-snapshots/")
# How often a warm insights-api asks S3 whether the snapshot changed.
SNAPSHOT_CHECK_SECONDS = int(os.environ.get("SNAPSHOT_CHECK_SECONDS", "60"))
# The 15-minute campaign refresh runs only while a campaign is live: sending,
# or sent within this many days (clicks and reports still coming in).
LIVE_CAMPAIGN_DAYS = int(os.environ.get("LIVE_CAMPAIGN_DAYS", "7"))

log = logging.getLogger()
log.setLevel(logging.INFO)

# the roles with the Analytics page, and those with the Leaderboard's My
# Campaigns and Big Picture views (frontend UserTypeContext.jsx)
INSIGHTS_ROLES = frozenset({"Admin", "Campaign Creator", "Campaign Manager", "GMT"})
BOARD_ROLES = INSIGHTS_ROLES  # the Gamification Engine Manager role is retired
CACHE_SECONDS = int(os.environ.get("CACHE_SECONDS", "300"))
STEP_DAYS = 30
STEPS = 24  # two years of 30-day steps: a period, the one before, and the trends
PEOPLE_MONTHS = 6  # the steps each person's level is kept for
RISK_WINDOW_DAYS = 90
TIERS = ("low", "moderate", "high", "critical")
TIER_LEVEL = {"low": "Low", "moderate": "Moderate", "high": "High", "critical": "Critical"}
# Points a passed training earns (gamification's Trained + Evaluated).
TRAINING_POINTS = 60
SENT_STATUSES = frozenset({"SENDING", "SENT"})
# trained / untrained, and the trained split by how they came to it
COHORT_KEYS = ("trained", "untrained", "trainedClicks", "untrainedClicks",
               "assigned", "voluntary", "assignedClicks", "voluntaryClicks")

_snapshots = {}  # name -> {"body", "etag", "checked", "parsed"}


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, decimal.Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def respond(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": body if isinstance(body, str) else json.dumps(body, cls=DecimalEncoder),
    }


def err(status, message):
    return respond(status, {"error": {"message": message}})


def log_step(context, step, **fields):
    log.info(json.dumps({"step": step, "requestId": getattr(context, "aws_request_id", None), **fields}))


def user_rows():
    """Every person in today's shape: today's table, or the V3 one with
    PEOPLE_MODEL=v3 (shared/v3_people.py, decision M28)."""
    if os.environ.get("PEOPLE_MODEL", "").strip().lower() != "v3":
        return scan_all(users_table)
    try:  # in the Lambda zip, the module sits next to this file
        import v3_people
    except ImportError:  # running from the repository (tests)
        from shared import v3_people
    return v3_people.V3People(dynamodb=dynamodb).all()


def progress_v3():
    return os.environ.get("PROGRESS_MODEL", "").strip().lower() == "v3"


def v3_progress():
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_progress
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import v3_progress, vshield_data
    return v3_progress, vshield_data


def progress_rows(name, **kwargs):
    """Every training-assignments row in today's shape: today's table, or the
    V3 one with PROGRESS_MODEL=v3 (shared/v3_progress.py, decision M31)."""
    if not progress_v3():
        return scan_all(assignments_table, **kwargs)
    vp, data = v3_progress()
    rows = scan_all(dynamodb.Table(data.table_name(name)), **kwargs)
    return [vp.to_legacy(name, r) for r in rows]


def campaigns_v3():
    return os.environ.get("CAMPAIGNS_MODEL", "").strip().lower() == "v3"


def v3_campaigns():
    """(shared/v3_campaigns.py, shared/v3_outcomes.py), for CAMPAIGNS_MODEL=v3 (M33, M34)."""
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_campaigns
        import v3_outcomes
    except ImportError:  # running from the repository (tests)
        from shared import v3_campaigns, v3_outcomes
    return v3_campaigns, v3_outcomes


def campaigns_tbl():
    """The campaigns: today's table, or V3's in today's shape (M33). Insights
    reads no HTML, so V3's is read without its S3 pages."""
    if not campaigns_v3():
        return campaigns_table
    return v3_campaigns()[0].V3Campaigns(dynamodb=dynamodb, html="none")


def results_tbl():
    """A campaign's results: today's recipients, or V3's campaign-outcome (M34)."""
    return v3_campaigns()[1].V3Outcomes(dynamodb) if campaigns_v3() else recipients_table


def training_paths():
    """Every training path in today's shape: today's table, or the V3 one
    with TRAINING_MODEL=v3 (shared/v3_training.py, decision M26)."""
    if os.environ.get("TRAINING_MODEL", "").strip().lower() != "v3":
        return scan_all(paths_table)
    try:  # in the Lambda zip, the modules sit next to this file
        import v3_training
        import vshield_data
    except ImportError:  # running from the repository (tests)
        from shared import v3_training, vshield_data
    v3_table = dynamodb.Table(vshield_data.table_name("training-paths"))
    return [v3_training.to_legacy("training-paths", i) for i in scan_all(v3_table)]


def scan_all(table, **kwargs):
    items, start = [], None
    while True:
        page = table.scan(**kwargs, **({"ExclusiveStartKey": start} if start else {}))
        items.extend(page.get("Items", []))
        start = page.get("LastEvaluatedKey")
        if not start:
            return items


def when(value):
    """An ISO timestamp as an aware datetime, or None."""
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def ms(moment):
    return int(moment.timestamp() * 1000)


def rate(n, of):
    return n / of if of else 0


def minutes_between(start, end):
    return round((end - start).total_seconds() / 60) if start and end else None


def tier_of(clicks, gave, reports):
    if gave:
        return "critical"
    if clicks > 1:
        return "high"
    if clicks == 1 or not reports:
        return "moderate"
    return "low"


# --- the rows -----------------------------------------------------------------

def outcome(r, trained_ids):
    """One recipient row as what happened, with times; nothing typed."""
    sent_at = when(r.get("sentAt") or r.get("createdAt"))
    delivered = r.get("sendStatus", "SENT") == "SENT" or bool(r.get("deliveredAt"))
    clicked_at, gave_at, reported_at = when(r.get("clickedAt")), when(r.get("compromisedAt")), when(r.get("reportedAt"))
    opened_at = when(r.get("openedAt"))
    return {
        "email": str(r.get("recipientEmail", "")).lower(),
        "department": r.get("department") or "",
        "sentAt": sent_at,
        "delivered": delivered,
        "opened": bool(opened_at or clicked_at or gave_at or reported_at),
        "openedAt": opened_at,
        "clickedAt": clicked_at,
        "gaveAt": gave_at,
        "reportedAt": reported_at,
        "trained": bool(clicked_at) and r.get("trainingAssignmentId") in trained_ids,
        "trainingId": r.get("trainingAssignmentId"),
    }


def tally(rows):
    """The counts and times of a set of outcomes, in the report's shape."""
    sent = len(rows)
    got = [x for x in rows if x["delivered"]]
    c = {
        "sent": sent,
        "delivered": len(got),
        "opened": sum(x["opened"] for x in got),
        "clicked": sum(bool(x["clickedAt"]) for x in got),
        "compromised": sum(bool(x["gaveAt"]) for x in got),
        "reported": sum(bool(x["reportedAt"]) for x in got),
        "trained": sum(x["trained"] for x in got),
        "complained": 0,  # no complaint feed yet
    }
    report_minutes = sorted(m for m in (minutes_between(x["sentAt"], x["reportedAt"]) for x in got) if m is not None)
    click_minutes = [m for m in (minutes_between(x["sentAt"], x["clickedAt"]) for x in got) if m is not None]
    c["timing"] = {
        "firstReport": report_minutes[0] if report_minutes else None,
        "medianReport": round(statistics.median(report_minutes)) if report_minutes else None,
        "firstClick": min(click_minutes) if click_minutes else None,
    }
    return c


def campaign_report(campaign, rows, names):
    c = tally(rows)
    by_dept = defaultdict(list)
    for x in rows:
        by_dept[x["department"] or names.get(x["email"], {}).get("department") or "Unknown"].append(x)
    departments = []
    for name, part in by_dept.items():
        d = tally(part)
        d.update(name=name, recipients=d["delivered"], reportRate=rate(d["reported"], d["delivered"]),
                 clickRate=rate(d["clicked"], d["delivered"]))
        departments.append(d)
    departments.sort(key=lambda d: (-d["reportRate"], d["name"]))
    started = when(campaign.get("startAt") or campaign.get("sentAt") or campaign.get("startTime"))
    if started is None:
        started = min((x["sentAt"] for x in rows if x["sentAt"]), default=None)
    report = {
        "id": campaign["campaignId"],
        "name": campaign.get("campaignTitle") or campaign["campaignId"],
        "started": started.date().isoformat() if started else None,
        **c,
        "rates": {
            "open": rate(c["opened"], c["delivered"]),
            "click": rate(c["clicked"], c["delivered"]),
            "compromise": rate(c["compromised"], c["delivered"]),
            "report": rate(c["reported"], c["delivered"]),
            "trainedAfterClick": rate(c["trained"], c["clicked"]),
        },
        "resilience": c["reported"] / c["clicked"] if c["clicked"] else None,
        "departments": departments,
    }
    meta = {
        "id": report["id"],
        "name": report["name"],
        "type": campaign.get("campaignType") or "Other",
        "started": report["started"],
        "total": c["sent"],
    }
    return {"campaign": meta, "report": report}


# --- training -------------------------------------------------------------------

def training_view(a):
    """One assignment as the fields Insights counts."""
    status = a.get("status", "ASSIGNED")
    attempts = int(a.get("attemptCount") or 0)
    passed = status == "COMPLETED"
    assigned, completed = when(a.get("assignedAt")), when(a.get("completedAt"))
    return {
        "owner": str(a.get("owner", "")).lower(),
        "path": a.get("TrainingPathID", ""),
        "source": "ASSIGNED" if a.get("source") == "ASSIGNED" else "VOLUNTARY",
        "assignedAt": assigned,
        "startedAt": when(a.get("startedAt")) or (completed if passed else None),
        "completedAt": completed if passed else None,
        # a course someone started themselves has no due date (older rows carry one)
        "dueAt": when(a.get("dueAt")) if a.get("source") != "VOLUNTARY" else None,
        "lastAttemptAt": when(a.get("lastAttemptAt")),
        "quizScore": int(a["quizScore"]) if a.get("quizScore") is not None else None,
        "passed": passed,
        "attempts": attempts,
        "fails": max(0, attempts - 1) if passed else attempts,
        "days": (completed - assigned).total_seconds() / 86400 if passed and assigned and completed else None,
    }


def new_training():
    return {"assigned": 0, "started": 0, "completed": 0, "passed": 0, "quizTaken": 0, "quizScoreSum": 0,
            "daysSum": 0.0, "badges": 0, "points": 0}


def add_training(t, a, to):
    """Count one assignment given in a step, as it stood at the step's end."""
    t["assigned"] += 1
    if a["startedAt"] and a["startedAt"] <= to:
        t["started"] += 1
    if a["lastAttemptAt"] and a["lastAttemptAt"] <= to and a["quizScore"] is not None:
        t["quizTaken"] += 1
        t["quizScoreSum"] += a["quizScore"]
    if a["completedAt"] and a["completedAt"] <= to:
        t["completed"] += 1
        t["passed"] += 1
        t["badges"] += 1
        t["points"] += TRAINING_POINTS
        t["daysSum"] += a["days"] or 0


def finish_training(t):
    t["quizScore"] = t["quizScoreSum"] / t["quizTaken"] if t["quizTaken"] else None
    t["daysSum"] = round(t["daysSum"], 1)
    return t


# --- people over time -------------------------------------------------------------

def build_org(people, received, training, path_names, end):
    """24 steps of 30 days up to `end`, oldest first, in sampleOrganisation's shape."""
    depts = sorted({p["department"] for p in people.values()})
    index = {d: i for i, d in enumerate(depts)}
    step = timedelta(days=STEP_DAYS)
    window = timedelta(days=RISK_WINDOW_DAYS)
    by_owner = defaultdict(list)
    for a in training:
        by_owner[a["owner"]].append(a)

    def tier_at(email, to):
        recs = [x for x in received.get(email, ()) if x["delivered"] and to - window < x["sentAt"] <= to]
        clicks = sum(bool(x["clickedAt"] and x["clickedAt"] <= to) for x in recs)
        gave = sum(bool(x["gaveAt"] and x["gaveAt"] <= to) for x in recs)
        reports = sum(bool(x["reportedAt"] and x["reportedAt"] <= to) for x in recs)
        return tier_of(clicks, gave, reports), recs, clicks, reports

    rank = {t: i for i, t in enumerate(TIERS)}
    steps = []
    first_end = end - (STEPS - 1) * step
    tiers_before = {e: tier_at(e, first_end - step)[0] for e in people}
    for k in range(STEPS):
        to = first_end + k * step
        since = to - step
        rows = [{"name": d, "index": i, "people": 0, "tiers": dict.fromkeys(TIERS, 0),
                 "cohorts": dict.fromkeys(COHORT_KEYS, 0),
                 "training": new_training()} for i, d in enumerate(depts)]
        improved = slipped = 0
        drivers = {"repeatClickers": 0, "neverReported": 0, "overdueTraining": 0, "quizFailures": 0}
        paths = defaultdict(new_training)
        for email, p in people.items():
            d = rows[index[p["department"]]]
            tier, recs, clicks, reports = tier_at(email, to)
            d["people"] += 1
            d["tiers"][tier] += 1
            was = tiers_before.get(email, tier)
            improved += rank[tier] < rank[was]
            slipped += rank[tier] > rank[was]
            tiers_before[email] = tier
            mine = by_owner.get(email, ())
            state = trained_state(mine, to)
            clicked_in_step = any(x["clickedAt"] and since < x["sentAt"] <= to for x in recs)
            side = "untrained" if state == "NONE" else "trained"
            d["cohorts"][side] += 1
            d["cohorts"][f"{side}Clicks"] += clicked_in_step
            if state != "NONE":  # the training lift's columns: assigned, voluntary, none
                group = state.lower()
                d["cohorts"][group] += 1
                d["cohorts"][f"{group}Clicks"] += clicked_in_step
            drivers["repeatClickers"] += clicks >= 2
            drivers["neverReported"] += bool(recs) and not reports
            drivers["overdueTraining"] += any(
                a["assignedAt"] and a["assignedAt"] <= to and a["dueAt"] and a["dueAt"] < to
                and not (a["completedAt"] and a["completedAt"] <= to) for a in mine)
            drivers["quizFailures"] += any(
                a["fails"] >= 2 and a["lastAttemptAt"] and a["lastAttemptAt"] <= to and not a["passed"] for a in mine)
            for a in mine:
                if a["assignedAt"] and since < a["assignedAt"] <= to:
                    add_training(d["training"], a, to)
                    add_training(paths[path_names.get(a["path"], a["path"])], a, to)
        for d in rows:
            finish_training(d["training"])
        total = new_training()
        for d in rows:
            for key in ("assigned", "started", "completed", "passed", "quizTaken", "quizScoreSum", "badges", "points"):
                total[key] += d["training"][key]
            total["daysSum"] += d["training"]["daysSum"]
        steps.append({
            "to": ms(to),
            "people": sum(d["people"] for d in rows),
            "tiers": {t: sum(d["tiers"][t] for d in rows) for t in TIERS},
            "cohorts": {key: sum(d["cohorts"][key] for d in rows) for key in COHORT_KEYS},
            "improved": improved,
            "slipped": slipped,
            "drivers": drivers,
            "training": {**finish_training(total), "paths": {n: finish_training(t) for n, t in sorted(paths.items())}},
            "departments": rows,
        })
    return steps


def trained_state(mine, to):
    """ASSIGNED if they passed a training given after a click by `to`,
    VOLUNTARY if only ones they chose, else NONE (people-snapshots' rule)."""
    done = [a for a in mine if a["completedAt"] and a["completedAt"] <= to]
    if any(a["source"] == "ASSIGNED" for a in done):
        return "ASSIGNED"
    return "VOLUNTARY" if done else "NONE"


def step_of(a):
    """A person's newest training as the people list's step."""
    if a["passed"]:
        return "Passed"
    if a["attempts"]:
        return "Completed"  # took the quiz, has not passed yet
    if a["startedAt"]:
        return "Started"
    return "Not started"


def build_people(people, received, training, names_by_id, path_names, org, now):
    """One row per person, in insightsPeople.peopleTable's shape (no email),
    each campaign record compacted (see `records`)."""
    months = org[-PEOPLE_MONTHS:]
    window_start = datetime.fromtimestamp(months[0]["to"] / 1000, UTC) - timedelta(days=STEP_DAYS)
    by_owner = defaultdict(list)
    for a in training:
        by_owner[a["owner"]].append(a)
    campaigns = [{"name": c["name"], "type": c["type"]} for c in names_by_id.values()]
    index_of = {cid: i for i, cid in enumerate(names_by_id)}
    rows = []
    for n, (email, p) in enumerate(sorted(people.items(), key=lambda e: (e[1]["department"], e[1]["name"]))):
        levels = []
        for s in months:
            to = datetime.fromtimestamp(s["to"] / 1000, UTC)
            recs = [x for x in received.get(email, ()) if x["delivered"] and to - timedelta(days=RISK_WINDOW_DAYS) < x["sentAt"] <= to]
            levels.append(TIER_LEVEL[tier_of(
                sum(bool(x["clickedAt"] and x["clickedAt"] <= to) for x in recs),
                sum(bool(x["gaveAt"] and x["gaveAt"] <= to) for x in recs),
                sum(bool(x["reportedAt"] and x["reportedAt"] <= to) for x in recs))])
        # [campaign index, clicked, reported, gave]: `campaigns` names each
        # index, and services/api.js expands them into peopleTable's records
        records = [[index_of[x["campaignId"]], int(bool(x["clickedAt"])), int(bool(x["reportedAt"])),
                    int(bool(x["gaveAt"]))]
                   for x in sorted(received.get(email, ()), key=lambda x: x["sentAt"])
                   if x["delivered"] and x["sentAt"] > window_start and x["campaignId"] in index_of]
        mine = sorted(by_owner.get(email, ()), key=lambda a: a["assignedAt"] or now)
        latest = mine[-1] if mine else None
        overdue = any(not a["passed"] and a["dueAt"] and a["dueAt"] < now for a in mine)
        fails = max((a["fails"] for a in mine), default=0)
        row = {
            "id": p["id"] or n,
            "name": p["name"],
            "initials": "".join(w[0] for w in p["name"].split()[:2]).upper(),
            "department": p["department"],
            "joined": 0,
            "levels": levels,
            "level": levels[-1],
            "records": records,
            "emails": len(records),
            "clicked": sum(r[1] for r in records),
            "reported": sum(r[2] for r in records),
            "gave": sum(r[3] for r in records),
            "step": step_of(latest) if latest else "Not started",
            "programme": path_names.get(latest["path"], latest["path"]) if latest else None,
            "overdue": overdue,
            "quizFails": fails,
            "trained": {"ASSIGNED": "Assigned", "VOLUNTARY": "Voluntary"}.get(trained_state(mine, now), "None"),
        }
        row["drivers"] = {
            "neverReported": row["emails"] > 0 and row["reported"] == 0,
            "repeatClicker": row["clicked"] >= 2,
            "overdue": overdue,
            "quizFailedTwice": fails >= 2,
        }
        rows.append(row)
    return {"rows": rows, "months": [{"to": s["to"]} for s in months], "campaigns": campaigns}


def build_programmes(training, path_names, now):
    """Each path over the last year, in the old analytics page's shape."""
    year_ago = now - timedelta(days=365)
    by_path = defaultdict(list)
    for a in training:
        if a["assignedAt"] and a["assignedAt"] > year_ago:
            by_path[a["path"]].append(a)
    out = []
    for path, rows in sorted(by_path.items()):
        took = [a for a in rows if a["quizScore"] is not None]
        done = [a for a in rows if a["passed"]]
        days = [a["days"] for a in done if a["days"] is not None]
        completion = round(100 * rate(len(done), len(rows)))
        out.append({
            "id": path,
            "program": path_names.get(path, path),
            "assigned": len(rows),
            "completion": completion,
            "score": round(sum(a["quizScore"] for a in took) / len(took)) if took else None,
            "pass": round(100 * rate(len(done), len(took))) if took else None,
            "avgDays": round(sum(days) / len(days), 1) if days else None,
            "status": "Good" if completion >= 80 else "Needs attention" if completion >= 60 else "Poor",
        })
    return out


def load_people():
    """email -> {id, name, department} for everyone active in the users table."""
    people = {}
    for u in user_rows():
        if u.get("active", True) is False:
            continue
        email = str(u.get("UserEMailID", "")).lower()
        if email:
            people[email] = {"id": u.get("UserID"), "name": u.get("UserName") or email.split("@")[0],
                             "department": u.get("Department") or "Unknown"}
    return people


def load(now=None):
    """Every row Insights and the boards read, as outcomes and training views."""
    now = now or datetime.now(UTC)
    people = load_people()
    path_names = {p["TrainingPathID"]: p.get("TrainingPathName") or p["TrainingPathID"]
                  for p in training_paths() if p.get("TrainingPathID")}
    raw_training = progress_rows("training-assignments")
    training = [training_view(a) for a in raw_training]
    trained_ids = {a.get("assignmentId") for a in raw_training if a.get("status") == "COMPLETED"}

    sent = [c for c in scan_all(campaigns_tbl())
            if c.get("status") in SENT_STATUSES and not c.get("isTestCampaign")]
    wanted = {c["campaignId"] for c in sent}
    rows_by_campaign = defaultdict(list)
    for r in recipient_rows():
        if r.get("campaignId") in wanted:
            x = outcome(r, trained_ids)
            if x["sentAt"]:
                x["campaignId"] = r["campaignId"]
                rows_by_campaign[r["campaignId"]].append(x)
    items = [campaign_report(c, rows_by_campaign[c["campaignId"]], people)
             for c in sent if rows_by_campaign[c["campaignId"]]]
    items.sort(key=lambda x: (x["campaign"]["started"] or "", x["campaign"]["name"]), reverse=True)

    received = defaultdict(list)  # email -> outcomes, every campaign
    for part in rows_by_campaign.values():
        for x in part:
            received[x["email"]].append(x)
    return {"now": now, "people": people, "path_names": path_names, "training": training, "sent": sent,
            "items": items, "received": received}


def insights_of(ctx):
    now, people, training, path_names = ctx["now"], ctx["people"], ctx["training"], ctx["path_names"]
    names_by_id = {x["campaign"]["id"]: x["campaign"] for x in ctx["items"]}
    org = build_org(people, ctx["received"], training, path_names, now) if people else []
    return {
        "asOf": ms(now),
        "items": ctx["items"],
        "org": org,
        "people": (build_people(people, ctx["received"], training, names_by_id, path_names, org, now)
                   if org else {"rows": [], "months": [], "campaigns": []}),
        "programmes": build_programmes(training, path_names, now),
    }


def build(now=None):
    return insights_of(load(now))


# --- the people table: department counts and the paged people list ------------
# The same rules as services/insightsPeople.js (peopleFor, levelsByMonth) and
# Pages/Insights (DepartmentPage, PeopleList), moved here so the browser gets
# a page of people, never all of them.

LEVELS = ("Low", "Moderate", "High", "Critical")
PEOPLE_STEPS = ("Not started", "Started", "Completed", "Passed")
DRIVER_KEYS = ("neverReported", "repeatClicker", "overdue", "quizFailedTwice")
PEOPLE_FILTERS = ("department", "campaign", "level")
PEOPLE_PAGE_MAX = 2000  # an export reads the list in pages this size


def levels_by_month(rows, months, department=None):
    """How many of `rows` are at each level, month by month (levelsByMonth)."""
    out = []
    for k, m in enumerate(months):
        c = dict.fromkeys(LEVELS, 0)
        for x in rows:
            level = x["levels"][k] if k < len(x["levels"]) else None
            if (not department or x["department"] == department) and level:
                c[level] += 1
        out.append({"to": m["to"], **c, "people": sum(c.values()), "high": c["High"] + c["Critical"]})
    return out


def department_lures(rows, campaigns):
    """Hook rate by campaign type among a department's people: of those who
    got that type, how many clicked one (DepartmentPage's `lures`)."""
    by = {}
    for x in rows:
        seen = {}
        for r in x["records"]:
            kind = campaigns[r[0]]["type"]
            v = seen.setdefault(kind, {"got": 1, "clicked": 0})
            v["clicked"] = v["clicked"] or r[1]
        for kind, v in seen.items():
            t = by.setdefault(kind, {"type": kind, "got": 0, "clicked": 0})
            t["got"] += 1
            t["clicked"] += v["clicked"]
    lures = [{**t, "v": t["clicked"] / t["got"] if t["got"] else None} for t in by.values()]
    lures.sort(key=lambda t: -(t["v"] or 0))  # stable, as the page's sort
    return lures[:6]


def people_summary(table):
    """The people table without the people: what the department charts count."""
    rows, months, campaigns = table["rows"], table["months"], table["campaigns"]
    departments = {}
    for name in sorted({x["department"] for x in rows}):
        mine = [x for x in rows if x["department"] == name]
        departments[name] = {
            "byMonth": levels_by_month(mine, months),
            "drivers": {k: sum(bool(x["drivers"][k]) for x in mine) for k in DRIVER_KEYS},
            "lures": department_lures(mine, campaigns),
        }
    return {"months": months, "campaigns": campaigns, "total": len(rows), "departments": departments}


def as_list(v):
    return [] if v is None else list(v) if isinstance(v, list) else [v]


def people_for(rows, campaigns, f):
    """The rows matching the filters `f`, each with its level at the chosen
    month and its counts over the chosen campaigns; most clicks first
    (insightsPeople.peopleFor)."""
    depts, camps = as_list(f.get("department")), as_list(f.get("campaign"))
    levels = as_list(f.get("level")) + as_list(f.get("levels"))
    month, kind, did = f.get("month"), f.get("campaignType"), f.get("did")
    out = []
    for x in rows:
        if depts and x["department"] not in depts:
            continue
        level = x["level"] if month is None else (x["levels"][month] if 0 <= month < len(x["levels"]) else None)
        if level is None or (levels and level not in levels):
            continue
        if f.get("programme") and x["programme"] != f["programme"]:
            continue
        step = f.get("step")
        if step and not (x["step"] == "Not started" if step == "Not started"
                         else PEOPLE_STEPS.index(x["step"]) >= PEOPLE_STEPS.index(step)):
            continue
        if f.get("driver") and not x["drivers"].get(f["driver"]):
            continue
        if f.get("trained") and x["trained"] != f["trained"]:
            continue
        recs = [r for r in x["records"]
                if (not camps or campaigns[r[0]]["name"] in camps) and (not kind or campaigns[r[0]]["type"] == kind)]
        if (camps or kind) and not recs:
            continue
        seen = {**x, "level": level, "emails": len(recs), "clicked": sum(r[1] for r in recs),
                "reported": sum(r[2] for r in recs), "gave": sum(r[3] for r in recs)}
        if did and not (seen["clicked"] > 1 if did == "twice" else seen.get(did, 0) > 0):
            continue
        out.append(seen)
    out.sort(key=lambda x: (-x["clicked"], -x["gave"], x["name"].lower(), x["name"]))
    return out


def people_counts(rows, campaigns, key, did):
    """How many of `rows` hold each value of `key`; a campaign counts those
    whose record for it passes `did` (PeopleList's countsOf)."""
    n = {}
    for x in rows:
        if key != "campaign":
            if x.get(key):
                n[x[key]] = n.get(x[key], 0) + 1
            continue
        for r in x["records"]:
            if not did or did == "twice" or r[{"clicked": 1, "reported": 2, "gave": 3}.get(did, 1)] > 0:
                name = campaigns[r[0]]["name"]
                n[name] = n.get(name, 0) + 1
    return [{"value": v, "count": c} for v, c in sorted(n.items(), key=lambda e: (-e[1], str(e[0]).lower()))]


def find_people(rows, q):
    s = str(q or "").strip().lower()
    return [x for x in rows if s in x["name"].lower() or s in x["department"].lower()] if s else rows


PEOPLE_ROW_FIELDS = ("id", "name", "department", "emails", "clicked", "reported", "gave", "level", "step")


def people_page(table, f, q="", page=0, size=8):
    """One page of the people list, its total and each filter's counts."""
    rows, campaigns = table["rows"], table["campaigns"]
    did = f.get("did")

    def under(skip):
        return people_for(rows, campaigns, {**f, **{k: [] if k == skip else as_list(f.get(k)) for k in PEOPLE_FILTERS}})

    counts = {k: people_counts(under(k), campaigns, k, did) for k in PEOPLE_FILTERS}
    found = find_people(under(None), q)
    size = max(1, min(int(size), PEOPLE_PAGE_MAX))
    pages = max(1, -(-len(found) // size))
    page = max(0, min(int(page), pages - 1))
    return {"total": len(found), "page": page, "size": size, "pages": pages, "counts": counts,
            "rows": [{k: x.get(k) for k in PEOPLE_ROW_FIELDS} for x in found[page * size:(page + 1) * size]]}


def people_filters(raw):
    """GET /insights/people's `f`: the filters as JSON, unknown keys dropped."""
    try:
        f = json.loads(raw) if raw else {}
    except ValueError:
        return None
    if not isinstance(f, dict):
        return None
    keep = {"department", "campaign", "level", "levels", "campaignType", "month", "did", "step", "programme",
            "driver", "trained"}
    f = {k: v for k, v in f.items() if k in keep and v not in (None, "", [])}
    if "month" in f and not isinstance(f["month"], int):
        return None
    if f.get("step") and f["step"] not in PEOPLE_STEPS:
        return None
    if f.get("did") and f["did"] not in ("clicked", "reported", "gave", "twice"):
        return None
    return f


# --- My Campaigns: one campaign's board, ranked on the server --------------------
# The same rules as services/leaderboardData.js campaignBoard and the
# Leaderboard's department board (boardInsights), so the browser gets the
# podium and one page, never every recipient.

DEFAULT_POINTS = (80, -30, -50)  # Reported, Clicked, Compromised (leaderboardData's POINTS)
BOARD_PAGE_MAX = 200


def js_round(x):
    """Math.round: halves go up (Python's round() goes to even)."""
    return math.floor(x + 0.5)


def board_points(raw):
    """`pts` as (reported, clicked, compromised), else the defaults."""
    try:
        values = tuple(int(v) for v in str(raw).split(","))
    except ValueError:
        return None
    return values if len(values) == 3 else None


def campaign_board(board, campaign_id, viewer="", points=DEFAULT_POINTS, viewer_dept="", page=0, size=7):
    reported, clicked, gave = points
    index = next((i for i, c in enumerate(board["campaigns"]) if c["id"] == campaign_id), None)
    mine = viewer_hash(viewer) if str(viewer or "").strip() else None
    scored = []
    if index is not None:
        for p in board["people"]:
            e = next((e for e in p["events"] if e[0] == index), None)
            if e is not None:
                scored.append((p, (reported if e[3] else 0) + (clicked if e[2] else 0) + (gave if e[4] else 0)))
    scored.sort(key=lambda x: (-x[1], x[0]["name"].lower(), x[0]["name"], x[0]["key"]))
    ranked = [{"rank": n + 1, "key": p["key"], "name": p["name"], "dept": p["dept"], "points": score,
               "overall": p["points"], "you": bool(mine) and p.get("h") == mine}
              for n, (p, score) in enumerate(scored)]
    you = next((r for r in ranked if r["you"]), None)
    you_rank = you["rank"] if you else None
    # departments by average points per person; the viewer's own row counts
    # for their own department
    by_dept = {}
    for r in ranked:
        name = viewer_dept if viewer_dept and r["rank"] == you_rank else r["dept"]
        d = by_dept.setdefault(name, {"pts": 0, "n": 0})
        d["pts"] += r["points"]
        d["n"] += 1
    depts = sorted(({"name": k, "avg": js_round(d["pts"] / d["n"]) if d["n"] else 0, "n": d["n"]} for k, d in by_dept.items()),
                   key=lambda d: (-d["avg"], d["name"].lower(), d["name"]))
    for n, d in enumerate(depts):
        d["rank"] = n + 1
    rest = ranked[3:]
    size = max(1, min(int(size), BOARD_PAGE_MAX))
    pages = max(1, -(-len(rest) // size))
    page = max(0, min(int(page), pages - 1))
    return {
        "campaign": campaign_id if index is not None else None,
        "total": len(ranked),
        "podium": ranked[:3],
        "rows": rest[page * size:(page + 1) * size],
        "page": page, "pages": pages, "size": size,
        "youRank": you_rank,
        "you": you,
        "above": ranked[you_rank - 2] if you_rank and you_rank > 1 else None,
        "depts": depts,
    }


def campaigns_view(board, campaign_id, **kwargs):
    """The rail's campaigns, and the chosen one's board (the first still open
    when none is chosen, else the latest)."""
    campaigns = board["campaigns"]
    if not campaign_id or not any(c["id"] == campaign_id for c in campaigns):
        open_now = [c for c in campaigns if c.get("status") == "SENDING"
                    or (c.get("endsAt") is not None and c["endsAt"] > board["asOf"])]
        campaign_id = (open_now or campaigns or [{"id": None}])[0]["id"]
    return {"asOf": board["asOf"], "campaigns": campaigns,
            "board": campaign_board(board, campaign_id, **kwargs) if campaign_id else None}


# --- the Big Picture, worked out on the server ------------------------------------
# A port of services/levels.js (the bands), bigPictureForecast.js, bigPicture.js
# (its real-data path), bigPictureFindings.js (story, breakdown),
# bigPictureViews.js (peopleShown, findingPeople) and bigPictureTrend.js
# (progress), so the Leaderboard gets the picture and one page of people,
# never everyone. Same inputs, same numbers: a test compares the two.

DAY_MS = 86400000
HISTORY_DAYS = 182
FORECAST_K = 10
Z90 = 1.645
EXACT_UP_TO = 2000
MIN_TEAM = 5
STEADY = 5
PICTURE_PAGE_MAX = 2000

_BANDS = [
    ("LN2", None, None, -200), ("LN1", None, -200, -100), ("L0", None, -100, 0),
    ("L1", 1, 0, 50), ("L1", 2, 50, 100), ("L1", 3, 100, 150),
    ("L2", 1, 150, 200), ("L2", 2, 200, 250), ("L2", 3, 250, 300),
    ("L3", 1, 300, 450), ("L3", 2, 450, 600), ("L3", 3, 600, 750),
    ("L4", 1, 750, 950), ("L4", 2, 950, 1150), ("L4", 3, 1150, 1300),
    ("L5", 1, 1300, 1700), ("L5", 2, 1700, 2100), ("L5", 3, 2100, 2550),
    ("L6", 1, 2550, 3150), ("L6", 2, 3150, 3750), ("L6", 3, 3750, 4400),
    ("L7", 1, 4400, 5200), ("L7", 2, 5200, 6050), ("L7", 3, 6050, None),
]
_FAMILY_LEVEL = {"L1": 1, "L2": 2, "L3": 3, "L4": 4, "L5": 5, "L6": 6, "L7": 7, "L0": 0, "LN1": -1, "LN2": -2}
POINT_LEVELS = [{"id": f"{fam}G{g}" if g else fam, "level": _FAMILY_LEVEL[fam], "grade": g, "min": lo, "max": hi, "rank": i}
                for i, (fam, g, lo, hi) in enumerate(_BANDS)]

PICTURE_GROUPS = (
    {"id": "top", "label": "Security Defender, Cyber Guardian", "brief": "Defender & Guardian", "short": "L6–7", "from": 6},
    {"id": "strong", "label": "Phish Catcher, Security Champion", "brief": "Catcher & Champion", "short": "L4–5", "from": 4},
    {"id": "learning", "label": "Aware User, Safe Handler", "brief": "Aware & Safe Handler", "short": "L2–3", "from": 2},
    {"id": "low", "label": "New Joiner or below zero", "brief": "New or below zero", "short": "L1 & below", "from": -math.inf},
)


def point_level(points):
    return next((lv for lv in POINT_LEVELS if (lv["min"] is None or points >= lv["min"])
                 and (lv["max"] is None or points < lv["max"])), None)


def level_number(points):
    lv = point_level(points)
    return lv["level"] if lv else 1


def group_of(level):
    return next(g["id"] for g in PICTURE_GROUPS if level >= g["from"])


def to_next_level(points):
    """Points to the next level number (a new badge), or None at the top."""
    lv = point_level(points)
    if lv is None or lv["rank"] + 1 >= len(POINT_LEVELS):
        return None
    up = next((x for x in POINT_LEVELS if x["rank"] > lv["rank"] and x["level"] > lv["level"]), None)
    return up["min"] - points if up else None


def grade_one_floor(level):
    """bigPicture.js levelFloor: the lowest points of a level number's Grade 1."""
    return next((x["min"] for x in POINT_LEVELS if x["level"] == level and x["grade"] == 1), None)


def level_floor_of(points):
    """bigPictureForecast.js levelFloor: the lowest points of the level number a total is in."""
    lv = point_level(points)
    if lv is None:
        return None
    mins = [x["min"] for x in POINT_LEVELS if x["level"] == lv["level"]]
    return None if any(m is None for m in mins) else min(mins)


def ratio(n, of):
    return n / of if of > 0 else None


def likely_range(ps):
    live = [p for p in ps if p > 0]
    expected = 0
    for p in live:
        expected += p
    if not live:
        return {"expected": 0, "low": 0, "high": 0}
    if len(live) <= EXACT_UP_TO:
        dist = [1]
        for p in live:
            nxt = [0] * (len(dist) + 1)
            for k, v in enumerate(dist):
                nxt[k] += v * (1 - p)
                nxt[k + 1] += v * p
            dist = nxt
        cum, low, high = 0, None, None
        for k, v in enumerate(dist):
            cum += v
            if low is None and cum >= 0.05:
                low = k
            if high is None and cum >= 0.95:
                high = k
                break
        return {"expected": expected, "low": low, "high": high if high is not None else len(live)}
    var = 0
    for p in live:
        var += p * (1 - p)
    sd = math.sqrt(var)
    return {"expected": expected, "low": max(0, math.floor(expected - Z90 * sd)),
            "high": min(len(live), math.ceil(expected + Z90 * sd))}


def forecast_of(persons, pts, k=FORECAST_K):
    def total(f):
        s = 0
        for x in persons:
            s += f(x)
        return s
    emails = total(lambda x: x["campaigns"])
    C = total(lambda x: x["clicked"]) / emails if emails else 0
    R = total(lambda x: x["reported"]) / emails if emails else 0
    clicks = total(lambda x: x["clicked"])
    G = total(lambda x: x["gave"]) / clicks if clicks else 0
    click = abs(pts["Clicked"])
    click_give = click + abs(pts["Compromised"])
    chances, downs, ups, strong_in, strong_out = {}, [], [], [], []
    strong_now = 0
    for x in persons:
        click_rate = (x["clicked"] + k * C) / (x["campaigns"] + k)
        report_rate = (x["reported"] + k * R) / (x["campaigns"] + k)
        floor = level_floor_of(x["points"])
        gap = math.inf if floor is None else x["points"] - floor
        down = click_rate if gap < click else click_rate * G if gap < click_give else 0
        to_up = to_next_level(x["points"])
        up = report_rate if to_up is not None and to_up <= pts["Reported"] else 0
        chances[x["key"]] = (down, up)
        if down:
            downs.append(down)
        if up:
            ups.append(up)
        level = level_number(x["points"])
        if level >= 4:
            strong_now += 1
        if level == 3 and up:
            strong_in.append(up)
        if level == 4 and down:
            strong_out.append(down)
    shift = 0
    for p in strong_in:
        shift += p
    out = 0
    for p in strong_out:
        out += p
    shift = shift - out
    var = 0
    for p in strong_in + strong_out:
        var += p * (1 - p)
    sd = math.sqrt(var)
    strong = {"now": strong_now, "expected": max(0, strong_now + shift),
              "low": max(0, math.floor(strong_now + shift - Z90 * sd)), "high": math.ceil(strong_now + shift + Z90 * sd)}
    return {"chances": chances, "method": {"k": k, "clickRate": C, "reportRate": R, "gaveShare": G, "emails": emails},
            "down": {**likely_range(downs), "within": len(downs)}, "up": {**likely_range(ups), "within": len(ups)},
            "strong": strong}


def date_of(started):
    """bigPicture.js dateOf: an ISO day as UTC ms ('6 Oct' style kept for parity)."""
    s = str(started)
    if re.match(r"^\d{4}-\d{2}-\d{2}", s):
        return int(datetime.fromisoformat(s[:10]).replace(tzinfo=UTC).timestamp() * 1000)
    months = {"Jan": 1, "Feb": 2, "Mar": 3, "Apr": 4, "May": 5, "Jun": 6, "Jul": 7, "Aug": 8, "Sep": 9, "Oct": 10,
              "Nov": 11, "Dec": 12}
    parts = s.split(" ")
    try:
        day = int(parts[0]) or 1
    except ValueError:
        day = 1
    month = months.get(parts[1], 1) if len(parts) > 1 else 1
    return int(datetime(2026, month, 1, tzinfo=UTC).timestamp() * 1000) + (day - 1) * DAY_MS


def picture_people(board, focus=None):
    """The board's people as bigPicture() reads them (leaderboardData.fromBoardApi)."""
    campaigns = board["campaigns"]
    people = []
    for p in board["people"]:
        events = [{"campaign": campaigns[e[0]]["id"], "type": campaigns[e[0]].get("type"), "at": e[1],
                   "clicked": bool(e[2]), "reported": bool(e[3]), "gave": bool(e[4])}
                  for e in p["events"] if 0 <= e[0] < len(campaigns)]
        if focus and not any(e["campaign"] == focus for e in events):
            continue
        people.append({"key": str(p["key"]), "name": p.get("name") or "", "email": "", "h": p.get("h"),
                       "dept": p.get("dept") or "Unassigned", "points": p.get("points") or 0, "events": events})
    return people


def big_picture(campaigns, people, focus=None, days=30, pts=None, now=None):
    pts = pts or {"Reported": 80, "Clicked": -30, "Compromised": -50}
    followed = next((c for c in campaigns if c["id"] == focus), None) if focus else None
    end = now if now is not None else max(date_of(c.get("started")) for c in campaigns)
    window = [followed] if followed else [c for c in campaigns if end - date_of(c.get("started")) <= days * DAY_MS]
    records = [{e["campaign"]: e for e in p["events"]} for p in people]
    seen = [{"delta": 0, "took": 0, "reported": 0, "clicked": 0, "gave": 0, "events": []} for _ in people]
    earned = lost = 0
    for c in window:
        for i, _p in enumerate(people):
            e = records[i].get(c["id"])
            if e is None:
                continue
            d, did = 0, None
            click, rep = (1 if e["clicked"] else 0), (1 if e["reported"] else 0)
            s = seen[i]
            if e["reported"]:
                d += pts["Reported"]
                s["reported"] += 1
                did = "reported"
            if e["clicked"]:
                d += pts["Clicked"]
                s["clicked"] += 1
                did = "clicked"
            if e["gave"]:
                d += pts["Compromised"]
                s["gave"] += 1
                did = "gave"
            if rep:
                earned += pts["Reported"]
            lost -= (pts["Clicked"] if click else 0) + (pts["Compromised"] if e["gave"] else 0)
            s["delta"] += d
            s["took"] += 1
            s["events"].append({"type": c.get("type"), "click": click, "rep": rep, "did": did})

    moved = {"climbed": 0, "slipped": 0, "belowZero": 0, "backAbove": 0}
    groups = {g["id"]: {"people": 0, "climbed": 0, "slipped": 0, "click": 0, "rep": 0, "n": 0} for g in PICTURE_GROUPS}
    lure_cells, teams = {}, {}
    for i, p in enumerate(people):
        s = seen[i]
        if not s["took"]:
            continue
        before = p["points"] - s["delta"]
        lb, ln = level_number(before), level_number(p["points"])
        g = groups[group_of(lb)]
        g["people"] += 1
        if ln > lb:
            moved["climbed"] += 1
            g["climbed"] += 1
        if ln < lb:
            moved["slipped"] += 1
            g["slipped"] += 1
        if before >= 0 and p["points"] < 0:
            moved["belowZero"] += 1
        if before < 0 and p["points"] >= 0:
            moved["backAbove"] += 1
        t = teams.setdefault(p["dept"] or "Unassigned", {"net": 0, "people": 0, "click": 0, "n": 0})
        t["net"] += s["delta"]
        t["people"] += 1
        for e in s["events"]:
            g["click"] += e["click"]
            g["rep"] += e["rep"]
            g["n"] += 1
            cell = lure_cells.setdefault(e["type"], {}).setdefault(group_of(lb), {"click": 0, "n": 0})
            cell["click"] += e["click"]
            cell["n"] += 1
            t["click"] += e["click"]
            t["n"] += 1

    lures = []
    for kind, cells in lure_cells.items():
        tot_click = tot_n = 0
        for x in cells.values():
            tot_click += x["click"]
            tot_n += x["n"]
        lures.append({"type": kind, "click": ratio(tot_click, tot_n),
                      "cells": {g["id"]: ratio(cells[g["id"]]["click"], cells[g["id"]]["n"]) if g["id"] in cells else None
                                for g in PICTURE_GROUPS}})
    lures.sort(key=lambda x: (-(x["click"] or 0), x["type"].lower(), x["type"]))
    team_list = sorted(({"name": k, "net": t["net"], "people": t["people"], "click": ratio(t["click"], t["n"])}
                        for k, t in teams.items()), key=lambda t: (-t["net"], t["name"].lower(), t["name"]))

    click_cost = abs(pts["Clicked"])
    order = sorted(range(len(people)), key=lambda i: (-people[i]["points"], str(people[i]["name"] or people[i]["key"]).lower(),
                                                      str(people[i]["name"] or people[i]["key"])))
    rank_of = {i: k + 1 for k, i in enumerate(order)}
    persons = []
    for i, p in enumerate(people):
        s = seen[i]
        before = p["points"] - s["delta"]
        lb, ln = level_number(before), level_number(p["points"])
        gap = to_next_level(p["points"]) if ln >= 1 else None
        clicked_types = sorted({e["type"] for e in s["events"] if e["did"] in ("clicked", "gave")})
        persons.append({
            "key": p["key"], "name": p["name"], "email": "", "h": p.get("h"), "dept": p["dept"] or "Unassigned",
            "rank": rank_of[i], "points": p["points"], "change": s["delta"],
            "levelId": (point_level(p["points"]) or {}).get("id"), "startLevelId": (point_level(before) or {}).get("id"),
            "group": group_of(lb), "groupNow": group_of(ln),
            "campaigns": s["took"], "reported": s["reported"], "clicked": s["clicked"], "gave": s["gave"],
            "clickedTypes": clicked_types,
            "moved": None if not s["took"] else "up" if ln > lb else "down" if ln < lb else None,
            "belowZero": p["points"] < 0,
            "fellBelowZero": s["took"] > 0 and before >= 0 and p["points"] < 0,
            "backAbove": s["took"] > 0 and before < 0 and p["points"] >= 0,
            "nearUp": gap is not None and gap <= pts["Reported"],
            "nearSlip": ln >= 2 and p["points"] - grade_one_floor(ln) < click_cost,
            "nearZero": 0 <= p["points"] < click_cost,
        })
    persons.sort(key=lambda x: x["rank"])
    persons.reverse()  # bottom of the board first

    edge = {k: sum(1 for x in persons if x[k]) for k in ("nearUp", "nearSlip", "nearZero")}
    fc = forecast_of(persons, pts)
    for x in persons:
        x["pDrop"], x["pUp"] = fc["chances"][x["key"]]
    standing = [{"id": g["id"], "label": g["label"], "brief": g["brief"],
                 "now": sum(1 for x in persons if x["groupNow"] == g["id"]),
                 "before": sum(1 for x in persons if x["group"] == g["id"])} for g in PICTURE_GROUPS]

    counts = ("climbed", "slipped", "belowZero", "fellBelowZero", "nearUp", "nearSlip", "nearZero")
    by_dept = {}
    for x in persons:
        d = by_dept.setdefault(x["dept"], {"name": x["dept"], "people": 0, "tookPart": 0, "points": 0, "net": 0,
                                           "reported": 0, "clicked": 0, "gave": 0, "emails": 0, **dict.fromkeys(counts, 0)})
        d["people"] += 1
        d["points"] += x["points"]
        d["net"] += x["change"]
        if x["campaigns"]:
            d["tookPart"] += 1
        d["emails"] += x["campaigns"]
        d["reported"] += x["reported"]
        d["clicked"] += x["clicked"]
        d["gave"] += x["gave"]
        if x["moved"] == "up":
            d["climbed"] += 1
        if x["moved"] == "down":
            d["slipped"] += 1
        for k in counts[2:]:
            if x[k]:
                d[k] += 1
    departments = []
    for d in by_dept.values():
        points = d.pop("points")
        departments.append({**d, "avgPoints": js_round(points / d["people"]), "perPerson": js_round(d["net"] / d["people"]),
                            "belowZeroShare": d["belowZero"] / d["people"],
                            "slippedShare": d["slipped"] / d["tookPart"] if d["tookPart"] else 0,
                            "reportRate": ratio(d["reported"], d["emails"]), "clickRate": ratio(d["clicked"], d["emails"])})
    departments.sort(key=lambda d: (d["perPerson"], d["name"].lower(), d["name"]))

    # the trend's ledger, as sums (points are whole numbers, so the order of adding never matters)
    since_history = end - HISTORY_DAYS * DAY_MS
    ledger = []
    for p in people:
        for e in p["events"]:
            if since_history <= e["at"] <= end:
                got = pts["Reported"] if e["reported"] else 0
                gone = -((pts["Clicked"] if e["clicked"] else 0) + (pts["Compromised"] if e["gave"] else 0))
                if got or gone:
                    ledger.append((e["at"], got - gone, got, gone))
    took = sum(1 for s in seen if s["took"])
    r = {
        "basis": {"campaigns": len(window), "people": took, "population": len(people), "days": None if followed else days},
        "standing": standing,
        "moved": moved,
        "groups": [{"id": g["id"], "label": g["label"], "short": g["short"], "people": groups[g["id"]]["people"],
                    "climbed": groups[g["id"]]["climbed"], "slipped": groups[g["id"]]["slipped"],
                    "click": ratio(groups[g["id"]]["click"], groups[g["id"]]["n"]),
                    "report": ratio(groups[g["id"]]["rep"], groups[g["id"]]["n"])} for g in PICTURE_GROUPS],
        "lures": lures,
        "teams": team_list,
        "edge": edge,
        "forecast": {"method": fc["method"], "down": fc["down"], "up": fc["up"], "strong": fc["strong"]},
        "points": {"earned": earned, "lost": lost},
        "people": persons,
        "departments": departments,
        "history": {"total": sum(p["points"] for p in people), "n": len(people), "end": end},
    }
    r["progress"] = picture_progress(r, ledger, campaign=bool(followed))
    return r


def picture_progress(r, ledger, campaign=False):
    """bigPictureTrend.js progress(): the per-person change the Pulse leads with."""
    h = r["history"]
    n = max(1, h["n"])
    to = h["total"] / n
    word = lambda change: "improving" if change >= STEADY else "slipping" if change <= -STEADY else "steady"  # noqa: E731
    if campaign:
        total_change = 0
        for x in r["people"]:
            total_change += x["change"]
        change = total_change / max(1, len(r["people"]))
        return {"word": word(change), "change": change, "from": to - change, "to": to,
                "earned": r["points"]["earned"] / n, "lost": r["points"]["lost"] / n}
    days = r["basis"]["days"] or HISTORY_DAYS
    end = h["end"]
    people = max(1, h["n"])
    def after(t):
        s = 0
        for at, pts_, _, _ in ledger:
            if at > t:
                s += pts_
        return s
    start = end - days * DAY_MS
    first_avg = (h["total"] - after(start)) / people
    last_avg = (h["total"] - after(end)) / people
    change = last_avg - first_avg
    since = end - days * DAY_MS
    earned = sum(got for at, _, got, _ in ledger if at > since)
    lost = sum(gone for at, _, _, gone in ledger if at > since)
    return {"word": word(change), "change": change, "from": first_avg, "to": last_avg, "earned": earned / n, "lost": lost / n}


# the story (bigPictureFindings.js), word for word

def js_num_text(x):
    """A number as JavaScript's String(x) writes it (3.8, 4)."""
    return str(int(x)) if float(x).is_integer() else repr(float(x))


def fmt_num(n):
    v = js_round(n)
    return f"{'-' if v < 0 else ''}{abs(v):,}"


def fmt_signed(n):
    return f"{'+' if n > 0 else '−' if n < 0 else ''}{fmt_num(abs(n))}"


def fmt_pc(v):
    return f"{js_round((v or 0) * 100)}%"


def fmt_share(n, of):
    if not of or not n:
        return "0%"
    v = (n / of) * 100
    if v < 1:
        return "<1%"
    if v < 10:
        return f"{js_num_text(js_round(v * 10) / 10)}%"
    return f"{js_round(v)}%"


def fmt_count(n):
    if n < 10000:
        return fmt_num(n)
    k = n / 1000
    return f"{js_num_text(js_round(k * 10) / 10) if k < 100 else js_round(k)}k"


def fmt_people(n):
    return f"{fmt_count(n)} {'person' if n == 1 else 'people'}"


def dept_tally(lst):
    by = {}
    for x in lst:
        by[x["dept"]] = by.get(x["dept"], 0) + 1
    return sorted(by.items(), key=lambda e: (-e[1], e[0].lower(), e[0]))


def where_they(lst, shown=2):
    top = dept_tally(lst)
    if not top:
        return ""
    if len(top) == 1:
        return f"all in {top[0][0]}"
    parts = [f"{fmt_count(n)} in {d}" for d, n in top[:shown]]
    rest = len(top) - shown
    return f"{', '.join(parts)} and {rest} more department{'' if rest == 1 else 's'}" if rest > 0 else " and ".join(parts)


def most_in(lst):
    top = dept_tally(lst)
    return top[0][0] if top else ""


def lure_name(kind):
    s = f"{kind.lower()}s" if re.search(r" lure$", kind, re.I) else f"{kind.lower()} campaigns"
    return re.sub(r"^(it|hr) ", lambda m: m.group(0).upper(), s)


PICTURE_FILTERS = {
    "all": lambda x: True,
    "belowZero": lambda x: x["belowZero"],
    "fellBelowZero": lambda x: x["fellBelowZero"],
    "slipped": lambda x: x["moved"] == "down",
    "oneClick": lambda x: x["nearSlip"] or x["nearZero"],
    "nearZero": lambda x: x["nearZero"],
    "nearSlip": lambda x: x["nearSlip"],
    "gave": lambda x: x["gave"] > 0,
    "clicked": lambda x: x["clicked"] > 0,
    "neverReported": lambda x: x["campaigns"] > 0 and x["reported"] == 0,
    "nearUp": lambda x: x["nearUp"],
    "mayDrop": lambda x: x["pDrop"] > 0,
    "mayClimb": lambda x: x["pUp"] > 0,
    "reachedStrong": lambda x: x["groupNow"] in ("strong", "top") and x["group"] not in ("strong", "top"),
    "climbed": lambda x: x["moved"] == "up",
    "backAbove": lambda x: x["backAbove"],
}
GROUP_PEOPLE = {"top": "Security Defenders or Cyber Guardians", "strong": "Phish Catchers or Security Champions",
                "learning": "Aware Users or Safe Handlers", "low": "New Joiners or below zero"}


def _about(fid, tone, weight, lst, of, headline, extra=""):
    n = len(lst)
    tail = f" · most in {most_in(lst)}" if n and most_in(lst) and n > 1 else f" · in {lst[0]['dept']}" if n == 1 else ""
    return {"id": fid, "tone": tone, "weight": weight, "count": n, "value": fmt_share(n, of), "headline": headline,
            "sub": f"{fmt_people(n)}{tail}", "detail": f"{fmt_people(n)} · {where_they(lst)}{extra}", "link": {"show": fid}}


def _top3(lst):
    keep = sorted((f for f in lst if f), key=lambda f: -f["weight"])[:3]
    return [{"id": f["id"], "tone": f["tone"], "value": f["value"], "unit": f.get("unit") or "", "headline": f["headline"],
             "sub": f["sub"], "detail": f["detail"], "count": f.get("count"), "link": f.get("link")} for f in keep]


def picture_story(r, campaign=False):
    P = r["people"]
    everyone = len(P)
    took = sum(1 for x in P if x["campaigns"] > 0)
    biggest = max([d["people"] for d in r["departments"]] + [1]) if r["departments"] else 1
    teams = [d for d in r["departments"] if d["people"] >= min(MIN_TEAM, biggest)]
    wrong, right, nxt = [], [], []
    f = PICTURE_FILTERS
    when = "in this campaign" if campaign else f"in the last {r['basis']['days']} days"

    below = [x for x in P if f["belowZero"](x)]
    if below:
        fell = sum(1 for x in P if f["fellBelowZero"](x))
        wrong.append(_about("belowZero", "bad", 100, below, everyone, "are below zero",
                            f" · {fmt_count(fell)} fell there {when}" if fell else ""))
    gave = [x for x in P if f["gave"](x)]
    if gave:
        wrong.append(_about("gave", "bad", 95, gave, took, "gave their details away"))
    worst = teams[0] if teams else None
    if worst and worst["perPerson"] < 0:
        wrong.append({"id": "worstTeam", "tone": "bad", "weight": 90, "value": fmt_signed(worst["perPerson"]), "unit": "pts each",
                      "headline": f"{worst['name']} lost the most ground",
                      "sub": f"{fmt_people(worst['people'])} · {fmt_pc(worst['reportRate'])} of emails reported",
                      "detail": f"{fmt_signed(worst['net'])} points across {fmt_people(worst['people'])} · {fmt_pc(worst['clickRate'])} of emails clicked, {fmt_pc(worst['reportRate'])} reported",
                      "link": {"dept": worst["name"]}})
    slipped = [x for x in P if f["slipped"](x)]
    if slipped:
        by = {}
        for x in slipped:
            by[x["group"]] = by.get(x["group"], 0) + 1
        g = sorted(by.items(), key=lambda e: -e[1])[0][0]
        wrong.append(_about("slipped", "bad", 70, slipped, took, "slipped a level", f" · most were {GROUP_PEOPLE[g]}"))
    silent = [x for x in P if f["neverReported"](x)]
    if silent:
        wrong.append({**_about("neverReported", "bad", 60, silent, took, "never reported an email"), "link": {"show": "neverReported"}})
    strongs = sorted((lu for lu in r["lures"] if lu["cells"]["strong"] is not None), key=lambda lu: -lu["cells"]["strong"])
    sticky = strongs[0] if strongs else None
    if sticky and sticky["cells"]["strong"] > 0:
        wrong.append({"id": "lure", "tone": "bad", "weight": 50, "value": fmt_pc(sticky["cells"]["strong"]),
                      "headline": f"of Phish Catchers clicked {lure_name(sticky['type'])}",
                      "sub": "This campaign’s type" if campaign else "More than any other campaign type",
                      "detail": f"{fmt_pc(sticky['cells']['low'])} of New Joiners and below did", "link": None})

    best = teams[-1] if teams else None
    if best and best["perPerson"] > 0:
        right.append({"id": "bestTeam", "tone": "good", "weight": 90, "value": fmt_signed(best["perPerson"]), "unit": "pts each",
                      "headline": f"{best['name']} gained the most ground",
                      "sub": f"{fmt_people(best['people'])} · {fmt_pc(best['reportRate'])} of emails reported",
                      "detail": f"{fmt_signed(best['net'])} points across {fmt_people(best['people'])} · {fmt_count(best['climbed'])} climbed a level",
                      "link": {"dept": best["name"]}})
    reached = [x for x in P if f["reachedStrong"](x)]
    if reached:
        right.append(_about("reachedStrong", "good", 80, reached, everyone, "reached Phish Catcher or above"))
    rep_teams = sorted((d for d in teams if d["reportRate"] is not None and d["tookPart"] >= 2), key=lambda d: -d["reportRate"])
    reporters = rep_teams[0] if rep_teams else None
    if reporters and reporters["reportRate"] > 0:
        right.append({"id": "bestReporters", "tone": "good", "weight": 70, "value": fmt_pc(reporters["reportRate"]),
                      "headline": f"of {reporters['name']}’s emails were reported", "sub": "The highest of any team",
                      "detail": f"The highest report rate of any team · {fmt_people(reporters['tookPart'])} took part",
                      "link": {"dept": reporters["name"]}})
    back = [x for x in P if f["backAbove"](x)]
    if back:
        right.append(_about("backAbove", "good", 60, back, everyone, "came back above zero"))
    climbed = [x for x in P if f["climbed"](x)]
    if climbed:
        right.append(_about("climbed", "good", 50, climbed, took, "climbed a level"))

    fc = r["forecast"]
    one = lambda n: fmt_num(n) if n >= 100 else js_num_text(js_round(n * 10) / 10)  # noqa: E731

    def rng(x):
        return f"{fmt_num(x['low'])}–{fmt_num(x['high'])}" if fmt_count(x["low"]) == fmt_count(x["high"]) and x["low"] != x["high"] \
            else f"{fmt_count(x['low'])}–{fmt_count(x['high'])}"

    def share_range(lo, hi, of):
        if fmt_share(lo, of) != fmt_share(hi, of) or lo == hi:
            return f"{fmt_share(lo, of)}–{fmt_share(hi, of)}"
        fine = lambda n: f"{js_round((n / of) * 1000) / 10:.1f}%"  # noqa: E731
        return f"{fine(lo)}–{fine(hi)}"
    if fc["down"]["within"]:
        d = fc["down"]
        nxt.append({"id": "mayDrop", "tone": "watch", "weight": 90, "count": d["within"], "value": fmt_share(d["expected"], everyone),
                    "headline": "could drop a level after one more email", "sub": f"About {fmt_count(js_round(d['expected']))} people, likely {rng(d)}",
                    "detail": f"Expected {one(d['expected'])} of the {fmt_people(d['within'])} within reach of a click, from each one’s own click rate · likely {rng(d)} (9 times in 10)",
                    "link": {"show": "mayDrop"}})
    if fc["up"]["within"]:
        u = fc["up"]
        nxt.append({"id": "mayClimb", "tone": "good", "weight": 80, "count": u["within"], "value": fmt_share(u["expected"], everyone),
                    "headline": "could move up a level after one more email", "sub": f"About {fmt_count(js_round(u['expected']))} people, likely {rng(u)}",
                    "detail": f"Expected {one(u['expected'])} of the {fmt_people(u['within'])} within one report, from each one’s own report rate · likely {rng(u)} (9 times in 10)",
                    "link": {"show": "mayClimb"}})
    if everyone:
        st = fc["strong"]
        nxt.append({"id": "strongNext", "tone": "good" if st["expected"] >= st["now"] else "watch", "weight": 70,
                    "value": fmt_share(st["expected"], everyone), "headline": "could be Phish Catcher or above after one more email",
                    "sub": f"{fmt_share(st['now'], everyone)} today · likely {share_range(st['low'], st['high'], everyone)}",
                    "detail": f"{fmt_people(st['now'])} today; expected {one(st['expected'])} after one more email · likely {rng(st)} (9 times in 10)",
                    "link": None})
    return {"wrong": _top3(wrong), "right": _top3(right), "next": _top3(nxt)}


def finding_people(r, f):
    """breakdown()'s people for a finding, in its order (the most likely first for a forecast)."""
    link = f.get("link") or {}
    if link.get("dept"):
        return r["people"]
    test = PICTURE_FILTERS.get(link.get("show")) if link.get("show") else None
    lst = [x for x in r["people"] if test(x)] if test else []
    if link.get("show") == "mayDrop":
        lst.sort(key=lambda x: (-x["pDrop"], x["points"]))
    if link.get("show") == "mayClimb":
        lst.sort(key=lambda x: (-x["pUp"], -x["points"]))
    return lst


def picture_breakdown(r, f):
    """breakdown() without the people: how a finding splits by department, and how many it holds."""
    size = {d["name"]: d["people"] for d in r["departments"]}
    rec = {d["name"]: {"reported": d["reported"], "clicked": d["clicked"], "emails": d["emails"]} for d in r["departments"]}
    blank = {"reported": 0, "clicked": 0, "emails": 0}
    link = f.get("link") or {}
    people = finding_people(r, f)
    if link.get("dept"):
        kind = "rate" if f["id"] == "bestReporters" else "points"
        value = (lambda d: d["reportRate"] or 0) if kind == "rate" else (lambda d: d["perPerson"])
        sign = 1 if f["id"] == "worstTeam" else -1
        departments = sorted(({"name": d["name"], "value": value(d), "size": d["people"], "mark": d["name"] == link["dept"],
                               **rec.get(d["name"], blank)} for d in r["departments"]),
                             key=lambda d: (sign * d["value"], d["name"].lower(), d["name"]))
        return {"kind": kind, "count": len(people), "departments": departments}
    by = {}
    for x in people:
        by[x["dept"]] = by.get(x["dept"], 0) + 1
    departments = sorted(({"name": n, "value": v, "size": size.get(n) or v, "share": v / (size.get(n) or v), "mark": False,
                           **rec.get(n, blank)} for n, v in by.items()),
                         key=lambda d: (-d["value"], -d["share"], d["name"].lower(), d["name"]))
    return {"kind": "count", "count": len(people), "departments": departments}


def people_shown(r, view):
    """bigPictureViews.peopleShown: the People list's filter, department, level, campaign type, search and sort."""
    test = PICTURE_FILTERS.get(view.get("show")) or PICTURE_FILTERS["all"]
    lst = [x for x in r["people"] if test(x)]
    dept, level, lure = view.get("dept"), view.get("level"), view.get("lure")
    if dept and dept != "all":
        lst = [x for x in lst if x["dept"] == dept]
    if lure:
        lst = [x for x in lst if lure in (x["clickedTypes"] or [])]
    if level and level != "all":
        lst = [x for x in lst if x["groupNow"] == level]
    q = str(view.get("q") or "").strip().lower()
    if q:
        lst = [x for x in lst if q in x["name"].lower() or q in (x["email"] or "").lower()]
    sort = view.get("sort") or {"key": "points", "dir": "asc"}
    key, asc = sort.get("key") or "points", sort.get("dir") != "desc"
    board_tie = (lambda x: -x["rank"]) if key == "points" and asc else (lambda x: x["rank"])
    if key not in ("rank", "points", "change", "campaigns", "reported", "clicked", "gave", "pDrop", "pUp"):
        key = "points"
    return sorted(lst, key=lambda x: ((x.get(key) or 0) if asc else -(x.get(key) or 0), board_tie(x)))


def finding_view(r, f, dept=None, q=""):
    """bigPictureViews.findingPeople on a finding's people."""
    lst = finding_people(r, f)
    if dept:
        lst = [x for x in lst if x["dept"] == dept]
    s = str(q or "").strip().lower()
    if s:
        lst = [x for x in lst if s in x["name"].lower() or s in (x["email"] or "").lower()]
    return lst


PICTURE_PERSON_FIELDS = ("key", "name", "email", "dept", "rank", "points", "change", "levelId", "startLevelId", "group",
                         "groupNow", "campaigns", "reported", "clicked", "gave", "clickedTypes", "moved", "belowZero",
                         "fellBelowZero", "backAbove", "nearUp", "nearSlip", "nearZero", "pDrop", "pUp")


def picture_summary(r, campaign=False):
    """The picture as GET /insights/picture sends it: everything but the people,
    with the story, each finding's departments, and how many people there are."""
    story = picture_story(r, campaign=campaign)
    found = story["wrong"] + story["right"] + story["next"]
    return {**{k: v for k, v in r.items() if k not in ("people", "history")},
            "peopleCount": len(r["people"]), "story": story,
            "breakdowns": {f["id"]: picture_breakdown(r, f) for f in found}}


PEOPLE_ROLES = frozenset({"Admin"})  # the Big Picture's People list (frontend 'leaderboard-people')
_pictures = {}  # (board version, campaign, days, points) -> the picture


def picture_for(board, campaign="", days=30, points=DEFAULT_POINTS):
    """The Big Picture for the organisation (`campaign` blank) or one
    campaign, kept per board version while this container is warm."""
    key = (id(board), board["asOf"], campaign, days, points)
    if key not in _pictures:
        if len(_pictures) >= 8:
            _pictures.pop(next(iter(_pictures)))
        pts = dict(zip(("Reported", "Clicked", "Compromised"), points, strict=True))
        focus = campaign if any(c["id"] == campaign for c in board["campaigns"]) else None
        people = picture_people(board, focus)
        r = big_picture(board["campaigns"], people, focus=focus, days=days, pts=pts, now=board["asOf"])
        _pictures[key] = (r, picture_summary(r, campaign=bool(focus)), focus)
    return _pictures[key]


# --- the default views, worked out by the builder -----------------------------
#
# The organisation's picture over 30, 60 and 90 days, at the points the
# Gamification rules give (what the Leaderboard asks for first), is worked
# out whenever the board is saved and kept beside it (snapshot "picture"), so
# nobody waits for it, even at 100k people. Any other view (a campaign, other
# points) is worked out on request as before.

PICTURE_PREBUILT_DAYS = (30, 60, 90)
POINT_RULES = ("Reported", "Clicked", "Compromised")


def current_points():
    """(Reported, Clicked, Compromised) as the Gamification rules give them,
    each rule missing or unreadable taking its default (as the Leaderboard does)."""
    rules, kwargs = {}, {}
    try:
        while True:
            if progress_v3():  # the V3 DEFAULT row, as today's rows (M32)
                vp, data = v3_progress()
                item = dynamodb.Table(data.table_name("gamification-rules")).get_item(
                    Key={"scopeId": vp.DEFAULT_SCOPE}).get("Item")
                page = {"Items": vp.rules_to_legacy(item)}
            else:
                page = rules_table.scan(**kwargs)
            for row in page.get("Items", []):
                try:
                    rules[str(row.get("EventOperation"))] = int(decimal.Decimal(str(row.get("PointsAssigned"))))
                except (ArithmeticError, ValueError):
                    continue
            if not page.get("LastEvaluatedKey"):
                break
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    except (ClientError, BotoCoreError) as e:
        code = e.response.get("Error", {}).get("Code") if isinstance(e, ClientError) else type(e).__name__
        log.warning(json.dumps({"step": "gamification rules not read; default points", "code": code}))
    return tuple(rules.get(name, default) for name, default in zip(POINT_RULES, DEFAULT_POINTS, strict=True))


def picture_document(board, points):
    """The default views of `board` as the JSON saved beside it."""
    pts = dict(zip(POINT_RULES, points, strict=True))
    views = {}
    for days in PICTURE_PREBUILT_DAYS:
        r = big_picture(board["campaigns"], picture_people(board, None), focus=None, days=days, pts=pts,
                        now=board["asOf"])
        views[str(days)] = picture_summary(r)
    return json.dumps({"asOf": board["asOf"], "points": list(points), "views": views},
                      cls=DecimalEncoder, separators=(",", ":"))


def prebuilt_picture(board, campaign, days, points):
    """The saved summary for this request, when it is a default view of this
    very board; else None (worked out on request)."""
    if campaign or days not in PICTURE_PREBUILT_DAYS:
        return None
    body = snapshot("picture")
    if body is None:
        return None
    entry = _snapshots.get("picture")
    if entry is not None and entry.get("body") == body:
        if entry.get("parsed") is None:
            entry["parsed"] = json.loads(body)
        doc = entry["parsed"]
    else:
        doc = json.loads(body)
    if doc.get("asOf") != board["asOf"] or tuple(doc.get("points") or ()) != tuple(points):
        return None
    return doc["views"].get(str(days))


def picture_query(qs):
    """(campaign, days, points) from a request, or None when malformed."""
    points = board_points(qs.get("pts")) if qs.get("pts") else DEFAULT_POINTS
    try:
        days = int(qs.get("days") or 30)
    except ValueError:
        return None
    if points is None or not 1 <= days <= 365:
        return None
    return qs.get("campaign") or "", days, points


def picture_page(rows, page, size):
    size = max(1, min(int(size), PICTURE_PAGE_MAX))
    pages = max(1, -(-len(rows) // size))
    page = max(0, min(int(page), pages - 1))
    return {"total": len(rows), "page": page, "pages": pages, "size": size,
            "rows": [{k: x[k] for k in PICTURE_PERSON_FIELDS} for x in rows[page * size:(page + 1) * size]]}


# --- the summaries: a slim copy of each phishing recipient row -------------------

def summary_key(campaign_id, recipient_id):
    return f"{campaign_id}#{recipient_id}"


def summary_key_of(row):
    """A summary's key: campaignId#recipientId today; campaignId#email with
    CAMPAIGNS_MODEL=v3, V3's own key, the only one a REMOVE record on its
    stream carries (M36). The summaries are rebuilt at the switch."""
    if campaigns_v3():
        return summary_key(row["campaignId"], str(row["recipientEmail"]).strip().lower())
    return summary_key(row["campaignId"], row["recipientId"])


def summary_of(row):
    """A recipient row as its summary item, or None for a row Insights never
    reads (an announcement roll-out's row, or one without an address)."""
    if row.get("kind") == "ANNOUNCEMENT" or row.get("expiresAt") is not None:
        return None
    if not (row.get("campaignId") and row.get("recipientId") and row.get("recipientEmail")):
        return None
    item = {f: row[f] for f in SUMMARY_FIELDS if row.get(f) not in (None, "")}
    item["k"] = summary_key_of(row)
    return item


_deserialize = TypeDeserializer().deserialize


def summarise_handler(event, context):
    """insights-summarise: the recipients table's stream, or V3
    campaign-outcome's with CAMPAIGNS_MODEL=v3 (insights_summaries.tf, M36).
    Mirrors each change into the summaries table: a new or changed row is
    put again whole (so a repeat is harmless), a deleted one is deleted.
    A record from the other table (today's draining after the switch) is
    left alone. A failure raises, and the stream retries the batch (split
    in halves)."""
    puts, deletes = {}, {}
    person = "recipientEmail" if campaigns_v3() else "recipientId"
    for record in (event or {}).get("Records", []):
        data = record.get("dynamodb", {})
        keys = {k: _deserialize(v) for k, v in data.get("Keys", {}).items()}
        if not keys.get("campaignId") or not keys.get(person):
            continue
        key = summary_key_of(keys)
        item = None
        if record.get("eventName") != "REMOVE":
            item = summary_of({k: _deserialize(v) for k, v in data.get("NewImage", {}).items()})
        # the newest change to a row in this batch wins
        if item is None:
            puts.pop(key, None)
            deletes[key] = True
        else:
            deletes.pop(key, None)
            puts[key] = item
    with summaries_table.batch_writer() as batch:
        for item in puts.values():
            batch.put_item(Item=item)
        for key in deletes:
            batch.delete_item(Key={"k": key})
    log_step(context, "summarised", records=len((event or {}).get("Records", [])), put=len(puts),
             deleted=len(deletes))
    return {"put": len(puts), "deleted": len(deletes)}


def summaries_ready():
    try:
        return "Item" in summaries_table.get_item(Key={"k": SUMMARIES_READY_KEY})
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") == "ResourceNotFoundException":
            return False  # no summaries table here (a laptop)
        raise


def recipient_rows():
    """Every phishing recipient row Insights reads: the summaries once the
    backfill has finished, else the recipients table."""
    if summaries_ready():
        return [r for r in scan_all(summaries_table) if r.get("k") != SUMMARIES_READY_KEY]
    return scan_all(results_tbl())


# --- the Leaderboard's boards and Big Picture -----------------------------------

def progress_ledger():
    """The points ledger: today's, or V3's with PROGRESS_MODEL=v3 (M31; the
    same index, the owner as userEmail)."""
    if not progress_v3():
        return ledger_table
    return dynamodb.Table(v3_progress()[1].table_name("points-ledger"))


def ledger_totals():
    """email -> points, from the points ledger's TOTAL rows (board-points-index,
    which lists only those, so this never scans the ledger)."""
    totals, start = {}, None
    while True:
        page = progress_ledger().query(IndexName="board-points-index", KeyConditionExpression=Key("board").eq("GLOBAL"),
                                  **({"ExclusiveStartKey": start} if start else {}))
        for r in page.get("Items", []):
            totals[str(r.get("owner") or r.get("userEmail") or "").lower()] = int(r.get("points") or 0)
        start = page.get("LastEvaluatedKey")
        if not start:
            return totals


def name_from_address(email):
    """'jane.doe-smith@x' -> 'Jane Doe Smith', for someone not in the users table."""
    local = email.split("@")[0]
    return " ".join(w.capitalize() for w in re.split(r"[._\-+]+", local) if w) or local


def recipient_key(email):
    """A stable display id for someone not in the users table; not the address."""
    return "R" + hashlib.sha256(email.encode()).hexdigest()[:10]


def board_of(ctx, totals):
    """Every sent campaign, and everyone with their points today and what
    they did with each email: [campaign index, when (epoch ms: when they
    acted, else when it was sent), clicked, reported, gave]. No email
    address; `key` is the person's display id."""
    rows = {c["campaignId"]: c for c in ctx["sent"]}
    campaigns = []
    for x in ctx["items"]:
        c, raw = x["campaign"], rows.get(x["campaign"]["id"], {})
        ends = when(raw.get("endAt") or raw.get("endTime"))
        campaigns.append({**c, "status": raw.get("status"), "endsAt": ms(ends) if ends else None})
    index = {c["id"]: i for i, c in enumerate(campaigns)}
    # everyone in the users table, and anyone a campaign went to who isn't
    # (an address added straight to a campaign's list), named from the
    # address, with the department their recipient row gave
    everyone = dict(ctx["people"])
    for email, got in ctx["received"].items():
        if email and email not in everyone:
            dept = next((x["department"] for x in sorted(got, key=lambda x: x["sentAt"], reverse=True) if x["department"]), "")
            everyone[email] = {"id": recipient_key(email), "name": name_from_address(email), "department": dept or "Unassigned"}
    people = []
    for email, p in sorted(everyone.items(), key=lambda e: (e[1]["name"], e[0])):
        events = []
        for x in sorted(ctx["received"].get(email, ()), key=lambda x: x["sentAt"]):
            if not x["delivered"] or x["campaignId"] not in index:
                continue
            acted = [t for t in (x["clickedAt"], x["reportedAt"], x["gaveAt"]) if t]
            events.append([index[x["campaignId"]], ms(min(acted) if acted else x["sentAt"]),
                           int(bool(x["clickedAt"])), int(bool(x["reportedAt"])), int(bool(x["gaveAt"]))])
        people.append({"key": p["id"] or f"P{len(people) + 1}", "name": p["name"], "dept": p["department"],
                       "points": totals.get(email, 0), "events": events, "email": email})
    return {"asOf": ms(ctx["now"]), "campaigns": campaigns, "people": people}


def viewer_hash(email):
    """The board's stand-in for a person's address: the snapshot keeps this,
    never the address, and only to find the viewer's own row."""
    return hashlib.sha256(f"vshield-board:{str(email or '').strip().lower()}".encode()).hexdigest()[:24]


def board_for(board, viewer):
    """The board as one viewer gets it: their own key named, no addresses."""
    mine = viewer_hash(viewer) if str(viewer or "").strip() else None
    you = next((p["key"] for p in board["people"]
                if mine and (p.get("h") or viewer_hash(p.get("email"))) == mine), None)
    return {**board, "you": you, "people": [{k: v for k, v in p.items() if k not in ("h", "email")} for p in board["people"]]}


# --- the snapshot: built on a schedule, served from S3 --------------------------

def snapshot_documents(ctx):
    """Insights, the people table and the board as the JSON the API serves.
    Insights carries the department charts' counts in place of the people;
    the board's people carry viewer_hash(email) in place of their address."""
    data = insights_of(ctx)
    table = data["people"]
    data = {**data, "people": people_summary(table)}
    insights = json.dumps({"data": data}, cls=DecimalEncoder, separators=(",", ":"))
    board = board_of(ctx, ledger_totals())
    board["people"] = [{**{k: v for k, v in p.items() if k != "email"}, "h": viewer_hash(p["email"])}
                       for p in board["people"]]
    return {"insights": insights, "people": json.dumps(table, cls=DecimalEncoder, separators=(",", ":")),
            "board": json.dumps(board, cls=DecimalEncoder, separators=(",", ":")),
            "picture": picture_document(json.loads(json.dumps(board, cls=DecimalEncoder)), current_points())}


def snapshot_key(name):
    return f"{SNAPSHOT_PREFIX}{name}.json"


def report_saved():
    """Tell CloudWatch a snapshot was saved. Never fails a build: a lost data
    point at worst raises the alarm early, which the next save clears."""
    try:
        cloudwatch.put_metric_data(Namespace=SAVED_METRIC["Namespace"], MetricData=[{
            "MetricName": SAVED_METRIC["MetricName"], "Dimensions": [{"Name": "Project", "Value": METRICS_PROJECT}],
            "Value": 1, "Unit": "Count"}])
    except (ClientError, BotoCoreError) as e:
        code = e.response.get("Error", {}).get("Code") if isinstance(e, ClientError) else type(e).__name__
        log.warning(json.dumps({"step": "snapshot saved, not reported to CloudWatch", "code": code}))


def save_documents(docs):
    for name, body in docs.items():
        if SNAPSHOT_BUCKET:
            put = s3.put_object(Bucket=SNAPSHOT_BUCKET, Key=snapshot_key(name), Body=body.encode(),
                                ContentType="application/json")
            _snapshots[name] = {"body": body, "etag": put.get("ETag"), "checked": time.time(), "parsed": None}
        else:
            _snapshots[name] = {"body": body, "etag": None, "checked": 0.0, "parsed": None}
    if SNAPSHOT_BUCKET:
        report_saved()


def build_and_save(context, mode="full"):
    """Work Insights and the board out from the tables and save both."""
    started = time.time()
    ctx = load()
    docs = snapshot_documents(ctx)
    save_documents(docs)
    log_step(context, "snapshot built", mode=mode, campaigns=len(ctx["items"]), people=len(ctx["people"]),
             insightsBytes=len(docs["insights"]), boardBytes=len(docs["board"]),
             ms=round((time.time() - started) * 1000))
    return docs


def snapshot(name):
    """The saved snapshot's JSON (asks S3 at most every SNAPSHOT_CHECK_SECONDS
    whether it changed), or None when there is none yet."""
    if not SNAPSHOT_BUCKET:
        return None
    now = time.time()
    entry = _snapshots.get(name)
    if entry and entry.get("etag") and now - entry["checked"] < SNAPSHOT_CHECK_SECONDS:
        return entry["body"]
    kwargs = {"Bucket": SNAPSHOT_BUCKET, "Key": snapshot_key(name)}
    if entry and entry.get("etag"):
        kwargs["IfNoneMatch"] = entry["etag"]
    try:
        obj = s3.get_object(**kwargs)
    except ClientError as e:
        code = str(e.response.get("Error", {}).get("Code"))
        if code in ("304", "NotModified") and entry:
            entry["checked"] = now  # unchanged: keep what we have
            return entry["body"]
        if code in ("NoSuchKey", "404"):
            return None
        if code == "AccessDenied" and not entry:
            # Without s3:ListBucket, S3 answers a key that is not there with
            # AccessDenied (403) instead of NoSuchKey, so before the first
            # snapshot is saved this means "none yet", not a failure. If the
            # role really lacks access, saving the snapshot fails loudly next.
            log.warning(json.dumps({"step": "snapshot not readable yet", "snapshot": name, "code": code}))
            return None
        raise
    entry = {"body": obj["Body"].read().decode(), "etag": obj.get("ETag"), "checked": now, "parsed": None}
    _snapshots[name] = entry
    return entry["body"]


def board_snapshot(context, force=False):
    return parsed_snapshot(context, "board", force)


def parsed_snapshot(context, name, force=False):
    """A saved snapshot, parsed once per version."""
    body = None if force else snapshot(name)
    if body is None:
        body = build_and_save(context, mode="request")[name]
    entry = _snapshots.get(name)
    if entry is None or entry.get("body") != body:  # served without the cache (no bucket)
        return json.loads(body)
    if entry.get("parsed") is None:
        entry["parsed"] = json.loads(body)
    return entry["parsed"]


def live_campaigns(now=None):
    """The campaigns still moving: sending, or sent in the last
    LIVE_CAMPAIGN_DAYS (clicks and reports still coming in). Test sends are
    left out, as Insights leaves them out. Index queries, never a scan."""
    now = now or datetime.now(UTC)
    since = now - timedelta(days=LIVE_CAMPAIGN_DAYS)
    live = []
    for status in ("SENDING", "SENT"):
        kwargs = {"IndexName": "status-index", "KeyConditionExpression": Key("status").eq(status)}
        while True:
            page = campaigns_tbl().query(**kwargs)
            for c in page.get("Items", []):
                if c.get("isTestCampaign"):
                    continue
                sent = when(c.get("sentAt") or c.get("startAt") or c.get("createdAt"))
                if status == "SENDING" or (sent and sent >= since):
                    live.append(c)
            if not page.get("LastEvaluatedKey"):
                break
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    return live


def campaigns_live(now=None):
    return bool(live_campaigns(now))


def campaign_outcomes(campaign_id, trained_ids):
    """One campaign's recipient rows as outcomes (a Query on its partition)."""
    rows, start = [], None
    while True:
        page = results_tbl().query(KeyConditionExpression=Key("campaignId").eq(campaign_id),
                                   **({"ExclusiveStartKey": start} if start else {}))
        for r in page.get("Items", []):
            x = outcome(r, trained_ids)
            if x["sentAt"]:
                x["campaignId"] = campaign_id
                rows.append(x)
        start = page.get("LastEvaluatedKey")
        if not start:
            return rows


def board_event(x, index):
    acted = [t for t in (x["clickedAt"], x["reportedAt"], x["gaveAt"]) if t]
    return [index, ms(min(acted) if acted else x["sentAt"]),
            int(bool(x["clickedAt"])), int(bool(x["reportedAt"])), int(bool(x["gaveAt"]))]


def refresh_campaigns(context, live, now=None):
    """The 15-minute run: works the live campaigns' reports out again from
    their own recipient rows and patches them into the saved snapshot (the
    reports, the boards' campaigns and events, everyone's points), leaving
    the trends and people list to the full rebuild. Returns False when the
    snapshot cannot be patched (none yet, or a campaign started or stopped
    counting), so the caller does a full build instead."""
    insights_body, board_body = snapshot("insights"), snapshot("board")
    if insights_body is None or board_body is None:
        return False
    started, now = time.time(), now or datetime.now(UTC)
    insights, board = json.loads(insights_body), json.loads(board_body)
    items = insights["data"]["items"]
    order = [x["campaign"]["id"] for x in items]
    people = load_people()
    trained_ids = {a.get("assignmentId") for a in progress_rows(
        "training-assignments", FilterExpression=Attr("status").eq("COMPLETED"), ProjectionExpression="assignmentId")}
    fresh = {}
    for c in live:
        rows = campaign_outcomes(c["campaignId"], trained_ids)
        if bool(rows) != (c["campaignId"] in order):
            return False  # a campaign joins or leaves the list: the indexes move
        if rows:
            fresh[c["campaignId"]] = (c, rows, campaign_report(c, rows, people))
    by_id = {x["campaign"]["id"]: x for x in items}
    for cid, (_, _, item) in fresh.items():
        by_id[cid] = item
    items = sorted(by_id.values(), key=lambda x: (x["campaign"]["started"] or "", x["campaign"]["name"]), reverse=True)
    if [x["campaign"]["id"] for x in items] != order:
        return False

    index = {cid: i for i, cid in enumerate(order)}
    who = {p["h"]: p for p in board["people"]}
    for cid, (c, rows, item) in fresh.items():
        i = index[cid]
        ends = when(c.get("endAt") or c.get("endTime"))
        board["campaigns"][i] = {**item["campaign"], "status": c.get("status"), "endsAt": ms(ends) if ends else None}
        events = defaultdict(list)
        for x in sorted(rows, key=lambda x: x["sentAt"]):
            if x["delivered"]:
                events[viewer_hash(x["email"])].append(board_event(x, i))
        if any(h not in who for h in events):
            return False  # someone new to the board: the full build adds them
        for p in board["people"]:
            mine = events.get(p["h"], [])
            at = next((n for n, e in enumerate(p["events"]) if e[0] == i), None)
            if at is None and not mine:
                continue
            kept = [e for e in p["events"] if e[0] != i]
            at = len(kept) if at is None else at
            p["events"] = kept[:at] + mine + kept[at:]
    points = {viewer_hash(email): n for email, n in ledger_totals().items()}
    for p in board["people"]:
        p["points"] = points.get(p["h"], 0)
    board["asOf"] = ms(now)
    insights["data"]["items"] = items
    save_documents({"insights": json.dumps(insights, cls=DecimalEncoder, separators=(",", ":")),
                    "board": json.dumps(board, cls=DecimalEncoder, separators=(",", ":")),
                    "picture": picture_document(board, current_points())})
    log_step(context, "snapshot patched", campaigns=sorted(fresh), ms=round((time.time() - started) * 1000))
    return True


def build_handler(event, context):
    """insights-builder: the schedules (infra/terraform/insights_builder.tf).
    {"build": "full"} every few hours; {"build": "campaigns"} every 15 minutes:
    skipped while no campaign is live, else the live campaigns patched into
    the saved snapshot (a full build when it cannot be patched)."""
    mode = str((event or {}).get("build") or "full")
    if mode == "campaigns":
        live = live_campaigns()
        if not live:
            log_step(context, "snapshot skipped", mode=mode, reason="no live campaign")
            return {"built": False, "mode": mode}
        if refresh_campaigns(context, live):
            return {"built": True, "mode": mode, "patched": True}
    build_and_save(context, mode=mode)
    return {"built": True, "mode": mode}


# Insights and the board are the same for everyone with the same query (role,
# viewer) and change only when the builder saves a new snapshot: CloudFront in
# front of the API (/api/*) may keep them for CACHE_SECONDS, so most reads
# never reach this Lambda. A forced rebuild (fresh=1) and errors are never stored.
def cache_headers(event, response):
    qs = event.get("queryStringParameters") or {}
    headers = dict(response.get("headers") or {})
    if response.get("statusCode") == 200 and qs.get("fresh") != "1":
        headers["Cache-Control"] = f"public, max-age=0, s-maxage={CACHE_SECONDS}"
    else:
        headers["Cache-Control"] = "no-store"
    return {**response, "headers": headers}


def lambda_handler(event, context):
    # the keep-warm schedule (infra/terraform/keep_warm.tf): staying started
    if isinstance(event, dict) and event.get("warm") is True and "routeKey" not in event:
        return {"warm": True}
    return cache_headers(event, handle(event, context))


def handle(event, context):
    route = event.get("routeKey", "")
    qs = event.get("queryStringParameters") or {}
    try:
        if route == "GET /insights":
            if qs.get("role") not in INSIGHTS_ROLES:
                return err(403, "Insights is for admins, campaign creators, campaign managers and GMT.")
            forced = qs.get("fresh") == "1" and qs.get("role") == "Admin"
            body = None if forced else snapshot("insights")
            if body is None:  # no snapshot yet, or an admin asked for a fresh one
                body = build_and_save(context, mode="request")["insights"]
            return respond(200, body)
        if route == "GET /insights/people":
            if qs.get("role") not in INSIGHTS_ROLES:
                return err(403, "Insights is for admins, campaign creators, campaign managers and GMT.")
            f = people_filters(qs.get("f"))
            if f is None:
                return err(400, "f must be the list's filters as JSON.")
            try:
                page, size = int(qs.get("page") or 0), int(qs.get("size") or 8)
            except ValueError:
                return err(400, "page and size must be numbers.")
            table = parsed_snapshot(context, "people")
            return respond(200, {"data": people_page(table, f, qs.get("q") or "", page, size)})
        if route == "GET /insights/campaigns":
            if qs.get("role") not in BOARD_ROLES:
                return err(403, "The campaign boards and the Big Picture are not for this role.")
            points = board_points(qs.get("pts")) if qs.get("pts") else DEFAULT_POINTS
            try:
                page, size = int(qs.get("page") or 0), int(qs.get("size") or 7)
            except ValueError:
                points = None
            if points is None:
                return err(400, "pts must be three whole numbers, and page and size numbers.")
            view = campaigns_view(board_snapshot(context), qs.get("campaign") or "", viewer=qs.get("viewer") or "",
                                  points=points, viewer_dept=qs.get("dept") or "", page=page, size=size)
            return respond(200, {"data": view})
        if route == "GET /insights/picture":
            if qs.get("role") not in BOARD_ROLES:
                return err(403, "The campaign boards and the Big Picture are not for this role.")
            query = picture_query(qs)
            if query is None:
                return err(400, "days must be 1 to 365 and pts three whole numbers.")
            board = board_snapshot(context)
            summary, focus = prebuilt_picture(board, *query), None
            if summary is None:  # not a default view (or none saved for this board yet)
                _, summary, focus = picture_for(board, *query)
            return respond(200, {"data": {**summary, "campaign": focus, "campaigns": board["campaigns"], "asOf": board["asOf"]}})
        if route == "GET /insights/picture/people":
            if qs.get("role") not in PEOPLE_ROLES:
                return err(403, "The Big Picture's people are for admins.")
            query = picture_query(qs)
            try:
                view = json.loads(qs.get("view") or "{}")
                page, size = int(qs.get("page") or 0), int(qs.get("size") or 8)
            except ValueError:
                query = None
            if query is None or not isinstance(view, dict):
                return err(400, "view must be JSON, days 1 to 365, pts three whole numbers, page and size numbers.")
            r, summary, _ = picture_for(board_snapshot(context), *query)
            if qs.get("finding"):
                found = summary["story"]["wrong"] + summary["story"]["right"] + summary["story"]["next"]
                f = next((x for x in found if x["id"] == qs["finding"]), None)
                rows = finding_view(r, f, view.get("dept"), view.get("q")) if f else []
            else:
                rows = people_shown(r, view)
            return respond(200, {"data": picture_page(rows, page, size)})
        if route == "GET /insights/board":
            if qs.get("role") not in BOARD_ROLES:
                return err(403, "The campaign boards and the Big Picture are not for this role.")
            forced = qs.get("fresh") == "1" and qs.get("role") == "Admin"
            return respond(200, {"data": board_for(board_snapshot(context, force=forced), qs.get("viewer"))})
        return err(404, f"No route {route}")
    except Exception as e:  # noqa: BLE001 - one clear 500 with the request id
        log.exception(json.dumps({"step": "failed", "requestId": getattr(context, "aws_request_id", None),
                                  "error": type(e).__name__}))
        return err(500, "Insights could not be worked out. Try again in a minute.")
