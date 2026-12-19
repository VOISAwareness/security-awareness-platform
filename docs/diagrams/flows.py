"""VShield data flows as UML sequence diagrams (one per page) and the campaign
state machine. Built by build.py into vshield-data-flows.drawio. Each flow
follows the code: routes, conditional writes, queues and streams."""

from drawio import TEXT, Page, arrow, box

KIND = {  # participant kind -> (fill, stroke)
    "actor": ("#F2F3F3", "#232F3E"), "ui": ("#EAF4FB", "#147EBA"), "aws": ("#F4EFFF", "#8C4FFF"),
    "fn": ("#FFF4E8", "#ED7100"), "ddb": ("#FBEEFC", "#C925D1"), "s3": ("#F3F8EA", "#7AA116"),
    "q": ("#FDEEF5", "#E7157B"), "ses": ("#FDEDEE", "#DD344C"), "ext": ("#EAF3FC", "#0078D4"),
}
STEP = 40


def sequence(p, title, subtitle, parts, steps, gap=205, status=None):
    """parts: [(key, label, kind)]; steps: tuples, see below. Messages are numbered."""
    p.vertex(f"<b>{title}</b>", TEXT + "fontSize=22;", 40, 16, 1300, 34)
    p.vertex(subtitle, TEXT + "fontSize=12;fontColor=#545B64;", 40, 52, len(parts) * gap, 40)
    if status:
        p.vertex(status, box(fill="#FFF8E1", stroke="#E0A800", size=11, bold=1), 40 + len(parts) * gap - 420, 20,
                 420, 36)
    x0, y0 = 40, 110
    cx = {k: x0 + i * gap + gap / 2 for i, (k, _, _) in enumerate(parts)}
    ops, frames, y, n = [], [], y0 + 92, 0
    open_frames = []
    for st in steps:
        kind = st[0]
        if kind in ("msg", "ret", "async"):
            _, a, b, text = st
            n += 1
            ops.append((kind, a, b, f"{n}. {text}" if kind != "ret" else text, y))
            y += STEP
        elif kind == "self":
            _, a, text = st
            n += 1
            ops.append(("self", a, None, f"{n}. {text}", y))
            y += STEP + 22
        elif kind == "note":
            _, a, b, text, lines = st
            h = 16 + 15 * lines
            ops.append(("note", a, b, text, y, h))
            y += h + 14
        elif kind == "phase":
            ops.append(("phase", None, None, st[1], y))
            y += 38
        elif kind == "frame":
            _, label, a, b = st
            open_frames.append([label, a, b, y - 6, [], len(open_frames)])
            y += 30
        elif kind == "else":
            open_frames[-1][4].append((y - 4, st[1]))
            y += 26
        elif kind == "end":
            label, a, b, top, elses, depth = open_frames.pop()
            frames.append((label, a, b, top, y + 2, elses, depth))
            y += 18
    bottom = y + 20
    # lifelines
    for k, label, kind in parts:
        label = label.replace("\n", "<br>")
        fill, stroke = KIND[kind]
        x = cx[k] - (gap - 30) / 2
        if kind == "actor":
            p.vertex(label, f"shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;fillColor={fill};"
                            f"strokeColor={stroke};fontSize=11;fontStyle=1;whiteSpace=wrap;", cx[k] - 14, y0, 28, 46)
            top = y0 + 82
        else:
            p.vertex(label, box(fill=fill, stroke=stroke, size=11, bold=1), x, y0, gap - 30, 60)
            top = y0 + 60
        p.edge("", f"endArrow=none;dashed=1;strokeColor={stroke};strokeWidth=1;html=1;", src_pt=(cx[k], top),
               dst_pt=(cx[k], bottom))
    # frames
    for label, a, b, top, bot, elses, depth in frames:
        left, right = min(cx[a], cx[b]) - 80 + 14 * depth, max(cx[a], cx[b]) + 80 - 14 * depth
        p.vertex(label, "shape=umlFrame;whiteSpace=wrap;html=1;width=230;height=24;boundedLbl=1;verticalAlign=middle;"
                        "align=left;spacingLeft=6;fillColor=none;strokeColor=#5A6C86;fontColor=#232F3E;fontSize=11;"
                        "fontStyle=1;swimlaneFillColor=none;", left, top, right - left, bot - top)
        for ey, etext in elses:
            p.edge("", "endArrow=none;dashed=1;strokeColor=#5A6C86;html=1;", src_pt=(left, ey), dst_pt=(right, ey))
            p.vertex(f"[{etext}]", TEXT + "fontSize=11;fontStyle=2;fontColor=#232F3E;", left + 8, ey + 2,
                     right - left - 16, 20)
    # messages, notes, phases
    width = len(parts) * gap
    extent = x0 + width
    for op in ops:
        kind = op[0]
        if kind in ("msg", "ret", "async"):
            _, a, b, text, yy = op
            style = ("html=1;verticalAlign=bottom;labelBackgroundColor=#FFFFFF;fontSize=11;strokeColor=#232F3E;"
                     "fontColor=#232F3E;align=center;")
            style += {"msg": "endArrow=block;endFill=1;", "async": "endArrow=open;endFill=0;",
                      "ret": "endArrow=open;endFill=0;dashed=1;strokeColor=#5A6C86;fontColor=#5A6C86;"}[kind]
            p.edge(text, style, src_pt=(cx[a], yy), dst_pt=(cx[b], yy))
        elif kind == "self":
            _, a, _, text, yy = op
            p.edge("", "html=1;endArrow=block;endFill=1;strokeColor=#232F3E;rounded=0;",
                   src_pt=(cx[a], yy), dst_pt=(cx[a], yy + 24), points=[(cx[a] + 40, yy), (cx[a] + 40, yy + 24)])
            tw = int(len(text) * 6.2) + 20
            p.vertex(text, TEXT + "fontSize=11;fontColor=#232F3E;whiteSpace=nowrap;verticalAlign=middle;",
                     cx[a] + 48, yy + 2, tw, 20)
            extent = max(extent, cx[a] + 48 + tw)
        elif kind == "note":
            _, a, b, text, yy, h = op
            left = min(cx[a], cx[b]) - 70
            right = max(cx[a], cx[b]) + 70
            p.vertex(text, "shape=note;whiteSpace=wrap;html=1;size=12;fillColor=#FFFBE6;strokeColor=#D6B656;"
                           "fontSize=11;align=left;verticalAlign=top;spacingLeft=6;spacingTop=2;fontColor=#232F3E;",
                     left, yy - 8, right - left, h)
        elif kind == "phase":
            _, _, _, text, yy = op
            p.vertex(text, box(fill="#232F3E", stroke="#232F3E", font="#FFFFFF", size=11, bold=1, align="left",
                               rounded=0), x0, yy - 14, width, 24)
    p.width, p.height = max(p.width, int(extent) + 40), max(p.height, bottom + 60)


# --- 1 authoring, points, approval ------------------------------------------------------------

def authoring(p):
    parts = [("cr", "Campaign Creator", "actor"), ("app", "VShield app\n(browser)", "ui"),
             ("api", "CloudFront /api →\nAPI Gateway", "aws"), ("ca", "campaigns-api", "fn"),
             ("ap", "approval", "fn"), ("ct", "campaigns", "ddb"), ("gr", "gamification-rules", "ddb"),
             ("av", "Approver", "actor")]
    steps = [
        ("phase", "Create the draft: the campaign gets its own copy of the points"),
        ("msg", "cr", "app", "Start New Campaign (template or blank)"),
        ("msg", "app", "api", "POST /campaigns {fields, createdBy}"),
        ("msg", "api", "ca", "invoke (live alias)"),
        ("msg", "ca", "gr", "GetItem scopeId = DEFAULT"),
        ("ret", "gr", "ca", "default points · version"),
        ("msg", "ca", "ct", "PutItem {status DRAFT, pointsRules, pointsVersion 1}"),
        ("ret", "ca", "app", "201 · the draft"),
        ("phase", "Edit the draft (autosave, debounced)"),
        ("msg", "app", "ca", "PUT /campaigns/{id} {changed fields}"),
        ("msg", "ca", "ct", "GetItem → merge → PutItem IF status and pointsVersion as read"),
        ("note", "ca", "ct", "A submit or a points change between the read and the write: read again and merge, never "
                             "undo it. pointsRules / pointsVersion are never taken from this input.", 2),
        ("phase", "Set this campaign's points: Gamification pop-up on Details & Settings or Review & Publish"),
        ("msg", "cr", "app", "Edit points for this campaign → change a card → Update"),
        ("msg", "app", "ca", "PUT /campaigns/{id}/points {all six points, pointsVersion n, actor, role}"),
        ("self", "ca", "creator, Admin or Campaign Manager · DRAFT / PENDING_APPROVAL / sent back · whole, ±1000"),
        ("msg", "ca", "ct", "UpdateItem SET pointsRules ADD pointsVersion 1 IF pointsVersion = n AND status open"),
        ("frame", "alt", "app", "ct"),
        ("ret", "ca", "app", "200 · {pointsRules, pointsVersion n+1}"),
        ("else", "someone else saved first"),
        ("ret", "ca", "app", "409 POINTS_CHANGED + the points as they are now (shown, nothing overwritten)"),
        ("end",),
        ("phase", "Submit and approve"),
        ("msg", "app", "ap", "POST /campaigns/{id}/submit {actor}"),
        ("msg", "ap", "ct", "UpdateItem DRAFT → PENDING_APPROVAL (conditional); copy points only if none yet"),
        ("msg", "av", "app", "open the request: sees the campaign's points (pointsVersion v)"),
        ("msg", "app", "ap", "POST /campaigns/{id}/approve {actor, pointsVersion v}"),
        ("frame", "alt", "app", "ct"),
        ("msg", "ap", "ct", "UpdateItem → APPROVED IF status PENDING_APPROVAL AND pointsVersion = v"),
        ("else", "the points changed after the approver opened it"),
        ("ret", "ap", "app", "409 POINTS_CHANGED: review them again"),
        ("end",),
        ("note", "ct", "av", "From APPROVED on the points are fixed. Changing the Gamification Engine (defaults) or "
                             "another campaign never changes this one.", 2),
    ]
    sequence(p, "1 · Campaign authoring, the campaign's own points, and approval",
             "One campaign, one set of points: copied from the Gamification Engine when the campaign is created, "
             "editable by its creator, an Admin or a Campaign Manager until it is approved, every change checked "
             "against the version read (optimistic locking).", parts, steps)


# --- 2 scheduling and sending -------------------------------------------------------------------

def sending(p):
    parts = [("eb", "EventBridge\n(every minute)", "aws"), ("sc", "campaign-scheduler", "fn"),
             ("ct", "campaigns", "ddb"), ("es", "email-sender", "fn"), ("ul", "userlists-\nrecipient-wise", "ddb"),
             ("q", "SQS send-chunks\n(+ DLQ)", "q"), ("sw", "send-worker", "fn"), ("s3", "S3 campaign-media/\n"
                                                                                 "email-templates/", "s3"),
             ("co", "campaign-outcome", "ddb"), ("ses", "Amazon SES", "ses"), ("in", "Employee inbox\n"
                                                                                  "(Exchange Online)", "ext")]
    steps = [
        ("msg", "eb", "sc", "scheduled run"),
        ("msg", "sc", "ct", "Query status-startAt-index: APPROVED, startAt ≤ now"),
        ("frame", "loop each campaign that is due", "sc", "es"),
        ("async", "sc", "es", "invoke async {campaignId}"),
        ("end",),
        ("msg", "es", "ct", "UpdateItem APPROVED → SENDING (lock, conditional)"),
        ("msg", "es", "ul", "Query members of selectedListId, page by page"),
        ("msg", "es", "q", "SendMessage: chunks of SendChunkSize recipients"),
        ("msg", "q", "sw", "deliver chunk (SendWorkers in parallel)"),
        ("msg", "sw", "s3", "GetObject email HTML + template"),
        ("frame", "loop each recipient in the chunk", "sw", "in"),
        ("msg", "sw", "co", "PutItem {trackingToken, sentAt} IF not exists (a retry never double-sends)"),
        ("msg", "sw", "ses", "SendEmail: personalised links carry the token (rate ≤ SendRatePerSecond)"),
        ("ret", "ses", "sw", "MessageId"),
        ("msg", "sw", "co", "UpdateItem sesMessageId (reports are matched on it)"),
        ("async", "ses", "in", "deliver"),
        ("end",),
        ("msg", "sw", "ct", "last chunk done: SENDING → SENT (conditional)"),
        ("frame", "opt a chunk keeps failing", "q", "sw"),
        ("note", "q", "sw", "After its retries it moves to the dead-letter queue → alarm SendChunksDead → SNS email. "
                            "A campaign that can never send is marked SEND_FAILED and can be reinvoked.", 3),
        ("end",),
        ("note", "sc", "es", "Test campaigns send only to their test recipients. Hold / cancel act only while APPROVED: "
                             "once SENDING, a campaign is never cancelled.", 2),
    ]
    sequence(p, "2 · Scheduling and sending a campaign",
             "The scheduler starts approved campaigns at their start time; email-sender locks the campaign and fans "
             "its audience out in chunks; send-worker writes one outcome row per person before sending, so a retry "
             "never sends twice.", parts, steps, gap=190)


# --- 3 engagement ---------------------------------------------------------------------------------

def engagement(p):
    parts = [("em", "Employee", "actor"), ("br", "Browser", "ui"), ("api", "API Gateway\n(/track public)", "aws"),
             ("tr", "tracking", "fn"), ("co", "campaign-outcome", "ddb"), ("ev", "events", "ddb"),
             ("lp", "landing-page-catalogue\n+ S3 landing-page-media", "ddb"), ("q", "SQS tracking-\nfollowups",
                                                                                "q"),
             ("tw", "tracking-worker", "fn"), ("ta", "training-assignments", "ddb")]
    steps = [
        ("phase", "Open and click"),
        ("msg", "em", "br", "opens the email · clicks its link"),
        ("msg", "br", "api", "GET /track/{token}"),
        ("msg", "api", "tr", "invoke"),
        ("msg", "tr", "co", "Query trackingToken-index → the person's row"),
        ("msg", "tr", "co", "UpdateItem clickedAt IF not set (first click kept)"),
        ("msg", "tr", "ev", "PutItem CLICK"),
        ("msg", "tr", "lp", "GetItem landing page + HTML"),
        ("ret", "tr", "br", "the landing page (the lure)"),
        ("phase", "Acting on the landing page"),
        ("msg", "em", "br", "types into the form / presses a button"),
        ("msg", "br", "api", "POST /track/{token}/press {action only}"),
        ("note", "br", "tr", "Nothing typed leaves the page: no passwords, OTPs or card data are sent, stored or "
                             "logged.", 2),
        ("msg", "api", "tr", "invoke"),
        ("msg", "tr", "q", "SendMessage follow-up {token, action}"),
        ("ret", "tr", "br", "'This was a simulation' page + link to the training"),
        ("msg", "q", "tw", "deliver"),
        ("msg", "tw", "co", "UpdateItem gaveAt (compromised) IF not set"),
        ("msg", "tw", "ev", "PutItem SUBMIT"),
        ("msg", "tw", "ta", "PutItem assignment {trainingPathId, source ASSIGNED, dueAt}"),
        ("msg", "tw", "co", "UpdateItem trainingAssignmentId"),
        ("phase", "Training (My Training in the app)"),
        ("note", "em", "ta", "The person completes the path and its quiz through reference-api: the assignment moves "
                             "to COMPLETED / passed and TRAINED and EVALUATED events are written; each event is "
                             "scored on page 5.", 2),
    ]
    sequence(p, "3 · Engagement: open, click, landing page, compromise, training",
             "Every action is recorded once on the person's outcome row and once as an event. Slow follow-ups go "
             "through a queue so the person's page is answered at once.", parts, steps, gap=195)


# --- 4 reporting ------------------------------------------------------------------------------------

def reporting(p):
    parts = [("em", "Employee", "actor"), ("ol", "Outlook\n(Report Phishing)", "ext"),
             ("pa", "Power Automate\nflow", "ext"), ("sp", "SharePoint list\nReported emails", "ext"),
             ("eb", "EventBridge\n(ReportPullSchedule)", "aws"), ("rp", "report-pull", "fn"),
             ("ssm", "SSM Parameter Store", "aws"), ("gr", "Microsoft Graph", "ext"),
             ("set", "settings\n(watermark)", "ddb"), ("co", "campaign-outcome", "ddb"), ("ev", "events", "ddb"),
             ("s3", "S3 report-pull/", "s3")]
    steps = [
        ("phase", "In Microsoft 365"),
        ("msg", "em", "ol", "Report Phishing on a suspicious email"),
        ("msg", "ol", "pa", "trigger: reported message"),
        ("msg", "pa", "sp", "create item {Message-ID, reported time}"),
        ("phase", "In VShield (every few hours)"),
        ("msg", "eb", "rp", "scheduled run"),
        ("msg", "rp", "set", "GetItem report-pull state (last watermark)"),
        ("msg", "rp", "ssm", "GetParameter client secret (SecureString)"),
        ("msg", "rp", "gr", "token: client credentials (app registration)"),
        ("msg", "rp", "gr", "GET /sites/{site}/lists/{list}/items changed since watermark − 1 h (paged)"),
        ("ret", "gr", "rp", "items: Message-ID, reported time (no message content)"),
        ("frame", "loop each item", "rp", "ev"),
        ("msg", "rp", "co", "Query sesMessageId-index (Message-ID of the email VShield sent)"),
        ("frame", "alt it is one of ours", "rp", "ev"),
        ("msg", "rp", "co", "UpdateItem reportedAt IF not set (earliest report kept)"),
        ("msg", "rp", "ev", "PutItem REPORT (one per item; reading it again changes nothing)"),
        ("else", "not ours (real phishing) or an announcement: counted as unmatched, left alone"),
        ("end",),
        ("end",),
        ("msg", "rp", "s3", "PutObject the run's matches (audit copy)"),
        ("msg", "rp", "set", "UpdateItem watermark: only when the whole run succeeded"),
        ("phase", "Also live: the report link inside a simulated email"),
        ("note", "em", "ev", "POST /report/{token} → report-event → campaign-outcome reportedAt + REPORT event. Both "
                             "paths score 'Reported' once per campaign (page 5).", 1),
    ]
    sequence(p, "4 · Reporting: Outlook → SharePoint → VShield",
             "Reported simulations are matched on the Message-ID SES gave each email. Only IDs and times are read or "
             "kept; the reported message itself is never read.", parts, steps, gap=180,
             status="report-pull: code ready · enabled per environment once the SharePoint list and Entra app "
                    "registration are set")


# --- 5 points and insights ------------------------------------------------------------------------

def points(p):
    parts = [("ev", "events\n(stream)", "ddb"), ("pe", "points-engine", "fn"), ("ct", "campaigns", "ddb"),
             ("co", "campaign-outcome\n(stream)", "ddb"), ("gr", "gamification-rules", "ddb"),
             ("pl", "points-ledger", "ddb"), ("is", "insights-summarise", "fn"), ("su", "insights-summaries", "ddb"),
             ("eb", "EventBridge\n15 min / 1 h", "aws"), ("ib", "insights-builder", "fn"),
             ("s3", "S3 insights-\nsnapshots/", "s3"), ("ia", "insights-api ·\nreference-api", "fn"),
             ("app", "VShield app", "ui")]
    steps = [
        ("phase", "Scoring each action with its campaign's own points"),
        ("msg", "ev", "pe", "stream batch (INSERT)"),
        ("msg", "pe", "ct", "GetItem: title, test flag, pointsRules (once per batch)"),
        ("msg", "pe", "co", "GetItem the person's row → email"),
        ("frame", "alt the campaign has its own points", "pe", "gr"),
        ("self", "pe", "delta = pointsRules[rule]"),
        ("else", "campaign made before per-campaign points"),
        ("msg", "pe", "gr", "DEFAULT row (cached 5 min)"),
        ("end",),
        ("msg", "pe", "pl", "TransactWrite: Put E#<campaign>#<rule> IF not exists + Update TOTAL ADD points"),
        ("note", "pe", "pl", "An action counts once per campaign; test campaigns and 0-point actions score nothing; "
                             "an acknowledgement is worth what its roll-out says.", 2),
        ("phase", "Keeping Insights current"),
        ("msg", "co", "is", "stream batch"),
        ("msg", "is", "su", "UpdateItem campaign totals"),
        ("msg", "eb", "ib", "campaigns refresh (15 min) · full rebuild (1 h)"),
        ("msg", "ib", "ct", "read campaigns, outcomes, ledger, assignments, people"),
        ("msg", "ib", "s3", "PutObject Insights views (Big Picture, boards)"),
        ("msg", "ib", "su", "UpdateItem organisation totals"),
        ("phase", "Reading"),
        ("msg", "app", "ia", "GET /insights · /insights/board · /leaderboard · /standing"),
        ("msg", "ia", "s3", "read snapshot / totals"),
        ("msg", "ia", "pl", "Query board-points-index (leaderboard)"),
        ("ret", "ia", "app", "views (Insights roles: Admin, Campaign Creator, Campaign Manager, GMT)"),
        ("note", "eb", "app", "Alarms: InsightsSnapshotStale and InsightsSummariseBehind → SNS email.", 1),
    ]
    sequence(p, "5 · Points and Insights", "Streams drive scoring and totals; nothing the app shows is computed on "
             "the request path from raw outcomes. Summaries are rebuilt from the source tables at any time.", parts,
             steps, gap=170)


# --- 6 lists and content ingest -------------------------------------------------------------------

def ingest(p):
    parts = [("cr", "Campaign team", "actor"), ("app", "VShield app", "ui"), ("ra", "reference-api", "fn"),
             ("s3u", "S3 uploads/", "s3"), ("ri", "recipient-ingest", "fn"), ("ud", "userlists-data", "ddb"),
             ("ur", "userlists-\nrecipient-wise", "ddb"), ("px", "package-extract", "fn"),
             ("tp", "training-packages", "ddb"), ("s3c", "S3 training-content/", "s3"),
             ("en", "Entra ID via Graph\n(planned)", "ext"), ("mu", "master-user-database", "ddb")]
    steps = [
        ("phase", "Recipient list from a CSV"),
        ("msg", "cr", "app", "upload a CSV of recipients"),
        ("msg", "app", "ra", "POST /user-lists (presign) {name}"),
        ("msg", "ra", "ud", "PutItem {status UPLOADING}"),
        ("ret", "ra", "app", "presigned PUT URL (short-lived)"),
        ("msg", "app", "s3u", "PUT uploads/recipients/<UL>.csv (straight from the browser)"),
        ("msg", "app", "ra", "POST /user-lists/{id}/ingest"),
        ("async", "ra", "ri", "invoke async"),
        ("msg", "ri", "s3u", "GetObject the CSV: validate, lower-case and de-duplicate emails"),
        ("msg", "ri", "ur", "BatchWriteItem members (idempotent, resumable)"),
        ("msg", "ri", "ud", "UpdateItem READY · totalUsers"),
        ("msg", "app", "ra", "GET /user-lists/{id} until READY"),
        ("phase", "Training package (SCORM)"),
        ("msg", "app", "s3u", "PUT uploads/training-packages/<SP>.zip (presigned)"),
        ("async", "ra", "px", "invoke async"),
        ("msg", "px", "s3c", "unpack to training-content/<SP>/ (served by CloudFront /scorm)"),
        ("msg", "px", "tp", "UpdateItem contentStatus READY · launch path"),
        ("phase", "People directory"),
        ("note", "en", "mu", "Planned: a scheduled sync from Entra ID (Graph) keeps people, departments and app roles "
                             "current. Today: test people (test_users.py) or a CSV.", 2),
    ]
    sequence(p, "6 · Recipient lists, training content and the people directory",
             "Large files never pass through the API: browsers upload straight to S3 with presigned URLs and a "
             "function does the work asynchronously.", parts, steps, gap=180)


# --- 7 announcements ---------------------------------------------------------------------------------

def announcements(p):
    parts = [("cr", "Campaign team", "actor"), ("ra", "reference-api", "fn"), ("ar", "announcement-rollout", "ddb"),
             ("sc", "campaign-scheduler", "fn"), ("as", "announcement-sender", "fn"),
             ("ur", "userlists-\nrecipient-wise", "ddb"), ("ao", "announcement-outcome", "ddb"),
             ("ses", "Amazon SES\n(configuration set)", "ses"), ("sns", "SNS announcement-\nfeedback", "q"),
             ("af", "announcement-feedback", "fn"), ("em", "Employee", "actor"), ("tr", "tracking", "fn"),
             ("ev", "events", "ddb")]
    steps = [
        ("msg", "cr", "ra", "create / submit a roll-out (template, list, start, points for acknowledging)"),
        ("msg", "ra", "ar", "PutItem / conditional status change"),
        ("msg", "sc", "ar", "Query status-startAt-index: due roll-outs"),
        ("async", "sc", "as", "invoke async {rolloutId}"),
        ("msg", "as", "ur", "Query members"),
        ("frame", "loop each recipient (rate-limited)", "as", "ses"),
        ("msg", "as", "ao", "PutItem {trackingToken, sentAt} IF not exists"),
        ("msg", "as", "ses", "SendEmail with the configuration set"),
        ("end",),
        ("async", "ses", "sns", "delivery · bounce · complaint"),
        ("msg", "sns", "af", "notify"),
        ("msg", "af", "ao", "UpdateItem delivery status (by sesMessageId-index)"),
        ("msg", "em", "tr", "Acknowledge link: GET /ack/{token}"),
        ("msg", "tr", "ao", "UpdateItem acknowledgedAt IF not set"),
        ("msg", "tr", "ev", "PutItem ACKNOWLEDGED → points-engine (page 5)"),
    ]
    sequence(p, "7 · Announcements", "Security announcements to a list, with delivery feedback from SES and an "
             "acknowledgement that can earn points.", parts, steps, gap=170)


# --- 8 identity ---------------------------------------------------------------------------------------

def identity(p):
    parts = [("u", "Campaign team\nmember", "actor"), ("br", "Browser", "ui"), ("cf", "CloudFront\n(site gate)",
                                                                                "aws"),
             ("app", "VShield app", "ui"), ("api", "API Gateway", "aws"), ("fn", "Lambda\n(caller())", "fn"),
             ("en", "Microsoft Entra ID\n(planned)", "ext")]
    steps = [
        ("phase", "Today: one shared sign-in in front of the app, then the sign-in picker"),
        ("msg", "br", "cf", "GET /"),
        ("ret", "cf", "br", "401 WWW-Authenticate (Basic)"),
        ("msg", "u", "br", "shared username + password"),
        ("msg", "br", "cf", "GET / with Authorization"),
        ("self", "cf", "SHA-256(header) = SiteGateHash? (only the hash is deployed)"),
        ("ret", "cf", "br", "the app"),
        ("msg", "u", "app", "sign-in screen: pick role and person"),
        ("msg", "app", "api", "requests carry actor / role"),
        ("msg", "api", "fn", "invoke"),
        ("self", "fn", "accepted only with AllowRequestIdentity=true (allowed only behind the gate)"),
        ("phase", "Planned: Entra ID single sign-on"),
        ("msg", "br", "en", "OIDC sign-in (authorization code + PKCE)"),
        ("ret", "en", "br", "tokens: email + app roles (Admin, CampaignManager, CampaignCreator, Approver, User)"),
        ("msg", "app", "api", "Authorization: Bearer <access token>"),
        ("self", "api", "JWT authorizer: issuer, audience, expiry"),
        ("msg", "api", "fn", "invoke with verified claims"),
        ("self", "fn", "caller(): email + roles from claims; request identity off"),
        ("note", "cf", "fn", "Then: site gate and sign-in picker removed · company IP allow-list on CloudFront · "
                             "default execute-api endpoint disabled.", 1),
    ]
    sequence(p, "8 · Identity and access", "Today's interim control and the planned Entra ID design. Roles are "
             "enforced in the Lambdas (shared permission table), not only in the app.", parts, steps, gap=230)


# --- 9 campaign state machine ---------------------------------------------------------------------

def states(p):
    p.vertex("<b>9 · Campaign lifecycle (UML state machine)</b>", TEXT + "fontSize=22;", 40, 16, 1400, 34)
    p.vertex("Every transition is one conditional write on campaigns.status, so two actions can never both apply. "
             "Points: editable in DRAFT, PENDING_APPROVAL and REJECTED (changes requested); fixed from APPROVED.",
             TEXT + "fontSize=12;fontColor=#545B64;", 40, 52, 1700, 40)
    st = lambda label, x, y, fill="#FFFFFF", stroke="#232F3E", w=210: p.vertex(  # noqa: E731
        label, box(fill=fill, stroke=stroke, size=12, bold=1, arc=30), x, y, w, 64)
    start = p.vertex("", "ellipse;html=1;fillColor=#232F3E;strokeColor=#232F3E;", 70, 290, 26, 26)
    end = p.vertex("", "ellipse;html=1;shape=endState;fillColor=#232F3E;strokeColor=#232F3E;", 1690, 290, 30, 30)
    open_pts = "#EEF7EA"
    draft = st("DRAFT<br><span style='font-weight:normal;font-size:10px'>points editable</span>", 160, 270,
               open_pts, "#3F8624")
    pend = st("PENDING_APPROVAL<br><span style='font-weight:normal;font-size:10px'>points editable</span>", 500,
              270, open_pts, "#3F8624", 230)
    appr = st("APPROVED<br><span style='font-weight:normal;font-size:10px'>points fixed</span>", 880, 270)
    sending = st("SENDING", 1180, 270)
    sent = st("SENT", 1440, 270)
    rej = st("REJECTED<br><span style='font-weight:normal;font-size:10px'>changes requested: editable · "
             "otherwise final</span>", 500, 520, "#FDEDEE", "#C7131F", 230)
    hold = st("ON_HOLD", 880, 120)
    canc = st("CANCELLED", 880, 520, "#F3F4F5", "#545B64")
    fail = st("SEND_FAILED", 1180, 520, "#FDEDEE", "#C7131F")
    e = lambda a, b, label, **kw: p.edge(label, arrow("#232F3E", size=10), a, b, **kw)  # noqa: E731
    e(start, draft, "")
    e(draft, pend, "submit", label_offset=(0, -12))
    e(pend, draft, "withdraw · creator", points=[(615, 240), (265, 240)])
    e(pend, appr, "approve<br>(pointsVersion as seen)", label_offset=(0, -22))
    e(pend, rej, "reject", label_at=-0.3)
    p.edge("resubmit", arrow("#232F3E", size=10) + "exitX=0.87;exitY=0;entryX=0.87;entryY=1;", rej, pend,
           label_at=0.3)
    p.edge("hold", arrow("#232F3E", size=10) + "exitX=0.3;exitY=0;entryX=0.3;entryY=1;", appr, hold)
    p.edge("resume with new dates", arrow("#232F3E", size=10) + "exitX=0.81;exitY=1;entryX=0.81;entryY=0;", hold,
           appr)
    e(appr, sending, "start time", label_offset=(0, -12))
    e(sending, sent, "all sent", label_offset=(0, -12))
    e(sent, end, "")
    e(appr, canc, "cancel (reason)")
    p.edge("cancel", arrow("#232F3E", size=10) + "exitX=0.96;exitY=1;", pend, canc, points=[(720, 460), (955, 460)])
    e(hold, canc, "cancel", points=[(800, 152), (800, 552)])
    p.edge("cannot send (no recipients / start time)", arrow("#232F3E", size=10) + "exitX=0.85;exitY=1;", appr, fail,
           points=[(1058, 420), (1285, 420)])
    e(canc, draft, "reinvoke (new dates)", points=[(985, 640), (265, 640)])
    e(fail, draft, "reinvoke", points=[(1285, 670), (230, 670), (230, 334)])
    p.vertex("Actors: campaigns-api (create, edit, points, cancel, hold, resume, reinvoke) · approval (submit, "
             "withdraw, approve, reject) · campaign-scheduler + email-sender (start) · send-worker (SENT).",
             TEXT + "fontSize=11;fontColor=#545B64;", 40, 700, 1700, 30)


PAGES = [("1 · Authoring, points, approval", authoring), ("2 · Sending", sending), ("3 · Engagement", engagement),
         ("4 · Reporting", reporting), ("5 · Points & Insights", points), ("6 · Lists & content", ingest),
         ("7 · Announcements", announcements), ("8 · Identity", identity), ("9 · Campaign states", states)]


def build_pages():
    pages = []
    for name, fn in PAGES:
        p = Page(name, 400, 300) if fn is not states else Page(name, 1800, 760)
        fn(p)
        pages.append(p)
    return pages
