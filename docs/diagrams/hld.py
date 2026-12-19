"""VShield high-level design: production as it runs today, the Microsoft 365
integrations (live or planned), security controls, and how changes reach
production. Built by build.py into vshield-hld.drawio."""

from drawio import TEXT, arrow, aws_group, aws_icon, box, group

INK = "#232F3E"
PLANNED = "#7D8998"
LIVE_EDGE = arrow("#232F3E")
PLAN_EDGE = arrow(PLANNED, dashed=1)


ICON_KIND = {"fn": ("lambda", "compute"), "sqs": ("sqs", "integration"), "sns": ("sns", "integration")}


def lambdas(p, x, y, w, title, items, fill="#FFF8F1"):
    """A group with one row of icons: (name, kind) with kind fn (Lambda), sqs or sns. Returns
    the group's id and {name: icon id}."""
    gid = p.vertex(title, group(stroke="#ED7100", fill=fill, font="#B35A00", size=12), x, y, w, 140)
    col = (w - 20) / len(items)
    ids = {}
    for i, (name, kind) in enumerate(items):
        base = name.rstrip("*")
        if len(base) > 13 and "-" in base:  # long names on two lines, so neighbours never touch
            head, tail = base.split("-", 1) if base.startswith("SQS") else base.rsplit("-", 1)
            base = f"{head}-<br>{tail}"
        label = base if not name.endswith("*") else base + "<br><i>(unrouted)</i>"
        res, cat = ICON_KIND[kind]
        ids[name] = p.vertex(label, aws_icon(res, cat), x + 10 + i * col + (col - 44) / 2, y + 38, 44, 44)
    return gid, ids


def solution(p):
    p.vertex("<b>VShield · Security Awareness Platform</b> · High-level design (production)",
             TEXT + "fontSize=22;fontColor=#232F3E;", 40, 16, 1600, 34)
    p.vertex("Vodafone AWS account 916852432765 · eu-central-1 (Frankfurt) · deployed by CloudFormation "
             "(stack <i>awareness</i>) from Vodafone GitHub. Solid = live today · dashed grey = planned. "
             "Numbers follow the flows listed on the right.",
             TEXT + "fontSize=12;fontColor=#545B64;", 40, 52, 1800, 22)

    # --- people ------------------------------------------------------------------------
    actor = "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;" \
            "fillColor=#F2F3F3;strokeColor=#232F3E;fontColor=#232F3E;fontSize=12;whiteSpace=wrap;"
    team = p.vertex("<b>Campaign team</b><br>Admin · Campaign Manager<br>Campaign Creator · Approver",
                    actor, 120, 470, 40, 76)
    staff = p.vertex("<b>Employees</b><br>(campaign recipients)<br>inbox · landing pages<br>training · My Space",
                     actor, 120, 830, 40, 76)
    leaders = p.vertex("<b>GMT / security leadership</b><br>Insights · Leaderboard", actor, 120, 1170, 40, 76)

    # --- Microsoft 365 tenant -------------------------------------------------------------
    p.vertex("Vodafone Microsoft 365 tenant (external to AWS)",
             group(stroke="#0078D4", fill="#F3F8FD", font="#0063B1"), 300, 92, 2180, 250)
    m365 = box(fill="#FFFFFF", stroke="#0078D4", font="#1F2D3D", size=11, align="left", valign="top")
    entra = p.vertex("<b>Microsoft Entra ID</b> <i>(planned)</i><br>• SSO for the app (OIDC)<br>• app roles: Admin, "
                     "CampaignManager, CampaignCreator, Approver, User<br>• source for the people directory",
                     m365.replace("dashed=0", "dashed=1"), 330, 136, 260, 130)
    exo = p.vertex("<b>Exchange Online · Outlook</b><br>• employees' inboxes: simulated phishing and announcements "
                   "arrive here<br>• <b>Report Phishing</b> button", m365, 620, 136, 270, 130)
    flow = p.vertex("<b>Power Automate flow</b><br>(Outlook team)<br>• reported message → one SharePoint list item "
                    "(Message-ID, reported time)", m365, 920, 136, 250, 130)
    sp = p.vertex("<b>SharePoint Online list</b><br>Reported emails<br>• one row per report<br>• no message "
                  "content is read by VShield", m365, 1200, 136, 250, 130)
    graph = p.vertex("<b>Microsoft Graph API</b><br>• app registration, client credentials<br>• secret in SSM "
                     "Parameter Store (SecureString)<br>• later: directory sync, mailbox", m365, 1480, 136, 270, 130)
    p.vertex("<b>Vodafone mail team</b><br>• sender domain verification, DKIM / SPF<br>• Outlook allow-listing of "
             "the simulation sender and links<br>• SES is out of its sandbox in this account", m365, 1780, 136, 330, 130)
    p.vertex("<b>Security Operations</b><br>Real phishing keeps its normal route: reports that don't match a VShield "
             "email are counted as unmatched and left alone.", m365, 2140, 136, 310, 130)

    # --- AWS --------------------------------------------------------------------------------
    p.vertex("AWS Cloud", aws_group("group_aws_cloud_alt", INK), 300, 380, 2180, 1185)
    p.vertex("Region eu-central-1 · account 916852432765 · production (the only environment in this account)",
             aws_group("group_region", "#00A4A6"), 320, 420, 2140, 1125)

    # edge
    p.vertex("Edge & web hosting", group(stroke="#8C4FFF", fill="#F7F3FF", font="#6B3BC2"), 345, 465, 285, 770)
    cf = p.vertex("<b>CloudFront</b><br>one distribution", aws_icon("cloudfront", "network"), 456, 505, 60, 60)
    p.vertex("<b>CloudFront Functions</b> (viewer request)<br>• <b>site gate</b>: shared sign-in until Entra ID "
             "(SHA-256 of the credential, NoEcho parameter)<br>• <b>app-path</b>: React app (SPA routes)<br>• "
             "<b>api-path(-gated)</b>: /api/* → HTTP API; /track /ack /report stay open<br>• <b>scorm-path</b>: "
             "/scorm /media /covers", box(fill="#FFFFFF", stroke="#B9A3E6", size=10, align="left", valign="top"),
             357, 610, 262, 190)
    s3web = p.vertex("<b>S3 · assets bucket</b><br>read only by CloudFront (OAC)", aws_icon("s3", "storage"), 456,
                     830, 60, 60)
    p.vertex("app/ (built React app) · training-content/ (SCORM) · public-media/ · cover-catalogue/<br>"
             "Hashed files cached 1 year, index.html never; invalidated on each publish.",
             box(fill="#FFFFFF", stroke="#B7D78B", size=10, align="left", valign="top"), 357, 932, 262, 92)
    p.vertex("<b>planned</b>: AWS WAF / CloudFront function · company IP allow-list; custom domain + ACM "
             "certificate", box(fill="#FFFFFF", stroke=PLANNED, font=PLANNED, dashed=1, size=10, align="left"),
             357, 1040, 262, 70)
    p.vertex("Security headers policy · HTTPS only · TLS 1.2+ to origins", TEXT + "fontSize=10;fontColor=#545B64;",
             357, 1120, 262, 40)

    # api
    p.vertex("API layer", group(stroke="#8C4FFF", fill="#F7F3FF", font="#6B3BC2"), 650, 465, 270, 770)
    api = p.vertex("<b>API Gateway</b><br>HTTP API · 112 routes", aws_icon("api_gateway", "network"), 755, 505, 60,
                   60)
    p.vertex("• app routes via CloudFront /api/* (same origin)<br>• public routes for email links: "
             "/track · /ack · /report<br>• CORS allow-list: the app's address (+ local development)<br>• each "
             "route → a Lambda <i>live</i> alias<br>• <font color='#7D8998'><i>planned: stage throttling and "
             "access logs</i></font>", box(fill="#FFFFFF", stroke="#B9A3E6", size=10, align="left", valign="top"),
             662, 610, 246, 150)
    jwt = p.vertex("<b>planned</b>: JWT authorizer (Entra ID tokens); the request-asserted identity "
                   "(sign-in picker) is switched off", box(fill="#FFFFFF", stroke=PLANNED, font=PLANNED, dashed=1,
                                                           size=10, align="left"), 662, 780, 246, 80)
    p.vertex("<b>planned</b>: email links through CloudFront; default execute-api endpoint disabled",
             box(fill="#FFFFFF", stroke=PLANNED, font=PLANNED, dashed=1, size=10, align="left"), 662, 875, 246, 70)

    # compute
    p.vertex("Compute · 19 Lambda functions · Python · one IAM role each · callers use the <i>live</i> alias",
             group(stroke="#ED7100", fill="#FFFCF8", font="#B35A00"), 940, 465, 770, 770)
    g1, _ = lambdas(p, 955, 505, 742, "Interactive APIs (provisioned concurrency)",
                    [("reference-api", "fn"), ("campaigns-api", "fn"), ("insights-api", "fn"), ("approval", "fn")])
    g2, d2 = lambdas(p, 955, 655, 742, "Campaign & announcement delivery",
                     [("campaign-scheduler", "fn"), ("email-sender", "fn"), ("SQS send-chunks", "sqs"),
                      ("send-worker", "fn"), ("announcement-sender", "fn"), ("SNS SES-feedback", "sns"),
                      ("announcement-feedback", "fn")])
    g3, d3 = lambdas(p, 955, 805, 742, "Engagement & reporting",
                     [("tracking", "fn"), ("SQS tracking-followups", "sqs"), ("tracking-worker", "fn"),
                      ("report-event", "fn"), ("report-pull", "fn")])
    g4, _ = lambdas(p, 955, 955, 742, "Stream, batch & ingest",
                    [("points-engine", "fn"), ("insights-summarise", "fn"), ("insights-builder", "fn"),
                     ("recipient-ingest", "fn"), ("package-extract", "fn"), ("campaign-reader*", "fn")])
    for a, b, d in (("email-sender", "SQS send-chunks", d2), ("SQS send-chunks", "send-worker", d2),
                    ("SNS SES-feedback", "announcement-feedback", d2), ("tracking", "SQS tracking-followups", d3),
                    ("SQS tracking-followups", "tracking-worker", d3)):
        p.edge("", arrow("#E7157B", width=1.2), d[a], d[b])
    eb = p.vertex("<b>EventBridge rules</b>: campaign-scheduler every minute · insights-builder 15 min / 1 h<br>"
                  "report-pull every few hours (off until configured) · keep-warm (off: provisioned concurrency)",
                  aws_icon("eventbridge", "integration") + "labelPosition=right;verticalLabelPosition=middle;"
                  "align=left;verticalAlign=middle;spacingLeft=8;", 970, 1110, 46, 46)
    p.vertex("DynamoDB Streams: <b>events</b> → points-engine · <b>campaign-outcome</b> → insights-summarise "
             "· SQS and SNS use dead-letter queues with alarms", TEXT + "fontSize=10;fontColor=#545B64;", 970,
             1180, 720, 40)

    # data
    p.vertex("Data & email", group(stroke="#C925D1", fill="#FDF5FE", font="#9B1BA1"), 1730, 465, 710, 770)
    ddb = p.vertex("<b>DynamoDB</b><br>27 tables", aws_icon("dynamodb", "database"), 1760, 510, 60, 60)
    tables = (
        "<table style='font-size:10px'><tr><td valign='top'><b>Content</b>: scenarios, landing-page-catalogue, "
        "scenario-drafts, announcement-templates, sender-identities<br><b>Campaigns</b>: campaigns "
        "(own points: pointsRules), campaign-outcome, events<br><b>Announcements</b>: announcement-rollout, "
        "announcement-outcome<br><b>Training</b>: training-paths, -videos, -packages, -quizzes, -certificates, "
        "-assignments</td><td valign='top'><b>People</b>: master-user-database, userlists-data, "
        "userlists-recipient-wise<br><b>Gamification</b>: gamification-rules (defaults), points-ledger<br>"
        "<b>Insights</b>: insights-summaries, stats-daily, people-snapshots<br><b>Platform</b>: settings, "
        "notification-reads, audit-log</td></tr></table>")
    p.vertex(tables, box(fill="#FFFFFF", stroke="#E3A6E6", size=10, align="left", valign="top"), 1840, 500, 590,
             150)
    p.vertex("<b>S3</b><br>private", aws_icon("s3", "storage"), 1760, 745, 60, 60)
    p.vertex("uploads/ (presigned: recipient CSVs, SCORM zips, media) · campaign-media/ (email + page HTML) · "
             "scenario-, landing-page-, announcement-media/ · email-templates/ · insights-snapshots/ · "
             "report-pull/ (audit copy of each run)<br>Browsers upload directly with short-lived presigned URLs; "
             "the bucket allows only the app's origin (CORS).",
             box(fill="#FFFFFF", stroke="#B7D78B", size=10, align="left", valign="top"), 1840, 735, 590, 110)
    ses = p.vertex("<b>Amazon SES</b><br>production", aws_icon("simple_email_service", "business"), 1760, 880, 60, 60)
    p.vertex("Campaign and announcement mail · rate-limited sending (SendRatePerSecond) · announcements' "
             "configuration set → SNS (delivery, bounce, complaint) · account bounce / complaint rate alarms",
             box(fill="#FFFFFF", stroke="#F1A7AE", size=10, align="left", valign="top"), 1840, 870, 590, 80)
    p.vertex("<b>Protection</b>: deletion protection + point-in-time recovery on every table · CloudFormation "
             "<i>Retain</i> on tables and bucket · TTL expiry on outcomes, events and audit rows · conditional "
             "(versioned) writes for every state change · no submitted secrets are ever stored (passwords, OTPs, "
             "card data) · encryption at rest with AWS-managed keys",
             box(fill="#FFFFFF", stroke="#E3A6E6", size=10, align="left", valign="top"), 1745, 975, 680, 95)
    p.vertex("<b>One campaign, one set of points</b>: a campaign copies the Gamification Engine's points when it "
             "is created; its creator, an Admin or a Campaign Manager may change that copy until it is approved; "
             "every change is version-checked; points-engine scores with the campaign's copy.",
             box(fill="#FFFFFF", stroke="#E3A6E6", size=10, align="left", valign="top"), 1745, 1085, 680, 80)

    # security & observability
    p.vertex("Security & governance", group(stroke="#DD344C", fill="#FFF6F7", font="#B11B2F"), 345, 1255, 1100, 270)
    sec = [("identity_and_access_management", "<b>IAM</b><br>17 function<br>roles"),
           ("cloudformation", "<b>CloudFormation</b><br>execution role:<br>no table / bucket<br>deletes"),
           ("systems_manager", "<b>SSM</b><br>Parameter Store<br>(Graph secret)"),
           ("key_management_service", "<b>Encryption</b><br>at rest (AWS-<br>managed keys)")]
    for i, (res, label) in enumerate(sec):
        p.vertex(label, aws_icon(res, "security"), 395 + i * 155, 1300, 48, 48)
    p.vertex("• Deploys only through GitHub OIDC → GitHubActionsCloudFormationRole (no stored AWS keys)<br>"
             "• Vodafone SCPs apply (e.g. no public-access-block changes); the bucket is private, CloudFront reads "
             "it with OAC<br>• Audit trail: audit-log table (who did what, IDs only) + structured logs with "
             "request IDs<br>• Tracking pages never store what a person types; logs never carry emails or full "
             "tokens", box(fill="#FFFFFF", stroke="#F1A7AE", size=10, align="left", valign="top"), 1000, 1290, 430,
             220)
    p.vertex("Observability", group(stroke="#E7157B", fill="#FFF5FA", font="#B0105E"), 1465, 1255, 975, 270)
    cw = p.vertex("<b>CloudWatch</b><br>JSON logs · dashboard", aws_icon("cloudwatch_2", "management"), 1510, 1300,
                  48, 48)
    sns_al = p.vertex("<b>SNS alarms</b><br>→ team email", aws_icon("sns", "integration"), 1680, 1300, 48, 48)
    p.edge("13 alarms", arrow("#E7157B", size=10), cw, sns_al)
    p.vertex("Alarms: API 5xx and p95 latency · Lambda errors, throttles, concurrency · campaign-outcome and events "
             "write throttles · SES bounce and complaint rates · dead letters on both queues · Insights snapshot "
             "stale · insights-summarise behind<br>Dashboard: one overview of API, Lambda, DynamoDB, SES and queues",
             box(fill="#FFFFFF", stroke="#F3A9CB", size=10, align="left", valign="top"), 1800, 1290, 625, 130)

    # --- flows ------------------------------------------------------------------------------
    num = lambda n, t: f"<b>{n}</b> {t}"  # noqa: E731
    p.edge(num("①", "HTTPS · shared sign-in now, Entra ID SSO planned"), LIVE_EDGE, team, cf,
           points=[(280, 508), (280, 530)])
    p.edge("", LIVE_EDGE, cf, s3web, points=[(351, 535), (351, 860)])  # round the Functions box
    p.edge("/api/*", LIVE_EDGE, cf, api, label_at=-0.55)
    p.edge(num("①", "app API"), LIVE_EDGE, api, g1, points=[(930, 535)])
    # public routes: down the gap between the API layer and the compute group
    p.edge(num("③", "/track · /ack · /report"), LIVE_EDGE, api, g3, points=[(930, 552), (930, 875)],
           label_at=0.93, label_offset=(-80, -7))
    # data: across the corridor between compute (ends 1710) and data (starts 1730)
    p.edge("R/W", arrow("#9B1BA1", width=2), g1, ddb, points=[(1720, 548)])
    p.edge(num("⑤", "streams"), arrow("#9B1BA1", dashed=1), ddb, g4, points=[(1724, 530), (1724, 1020)],
           label_at=-0.44)
    # schedules: up the compute group's left margin
    p.edge(num("②", "schedules"), arrow("#E7157B"), eb, g2, points=[(947, 1133), (947, 725)])
    p.edge("", arrow("#E7157B"), eb, g4)
    p.edge(num("②", "send"), arrow("#DD344C", width=2), g2, ses, points=[(1713, 735), (1713, 905)],
           label_at=0.8, label_offset=(0, -10))
    p.edge(num("②", "simulated phishing · announcements"), arrow("#DD344C", width=2), ses, exo,
           points=[(1738, 935), (1738, 360), (720, 360)])
    # employees: mail arrives in Exchange; links clicked there reach the public routes
    p.edge(num("③", "link clicks → /track (execute-api today, CloudFront planned)"), LIVE_EDGE, exo, api,
           points=[(785, 345)])
    p.edge("reads mail", LIVE_EDGE, staff, exo, points=[(30, 868), (30, 370), (660, 370)])
    p.edge("④", arrow("#0078D4"), exo, flow)
    p.edge(num("④", ""), arrow("#0078D4"), flow, sp)
    p.edge("", arrow("#0078D4"), graph, sp)
    # report-pull: up the compute group's right margin, then along the channel above AWS
    p.edge(num("④", "read reported items (Graph)"), arrow("#0078D4"), d3["report-pull"], graph,
           points=[(1704, 860), (1704, 374), (1615, 374)], label_at=0.72)
    p.edge("", LIVE_EDGE, leaders, cf, points=[(245, 1208), (245, 556), (440, 556)])
    p.edge("SSO (planned)", PLAN_EDGE, entra, team, points=[(460, 352), (140, 352)])
    p.edge("tokens (planned)", PLAN_EDGE, entra, jwt, points=[(560, 348), (640, 348), (640, 820)],
           label_at=0.6)

    # --- legend & flows panel ---------------------------------------------------------------
    p.vertex("Flows", group(stroke=INK, fill="#FAFAFA"), 2510, 380, 330, 700)
    p.vertex(
        "<b>①  Authoring</b> · The campaign team signs in (shared sign-in today, Entra ID SSO planned), builds "
        "scenarios, landing pages, lists and campaigns, sets each campaign's own points, submits, approves.<br><br>"
        "<b>②  Delivery</b> · campaign-scheduler (every minute) starts approved campaigns at their start time: "
        "email-sender locks the campaign and queues its audience in chunks; send-worker sends each person a "
        "uniquely tracked email through SES.<br><br>"
        "<b>③  Engagement</b> · An open, click or landing-page action reaches tracking; follow-ups (compromise, "
        "training enrolment) go through SQS to tracking-worker. Every action is one row in <i>events</i>.<br><br>"
        "<b>④  Reporting</b> · Employees press Report Phishing in Outlook; a Power Automate flow adds the report to "
        "a SharePoint list; report-pull reads it through Graph, matches the Message-ID to the email VShield sent "
        "and records a REPORT event. (Code ready; switched on once the SharePoint and Entra details are in.)"
        "<br><br><b>⑤  Points & Insights</b> · points-engine scores each event with the campaign's own points into "
        "the points ledger; insights-summarise and insights-builder keep Insights' totals and snapshots current.",
        TEXT + "fontSize=11;fontColor=#232F3E;", 2525, 415, 305, 655)
    p.vertex("Legend", group(stroke=INK, fill="#FAFAFA"), 2510, 1095, 330, 470)
    p.edge("live", LIVE_EDGE, src_pt=(2530, 1145), dst_pt=(2640, 1145))
    p.edge("planned", PLAN_EDGE, src_pt=(2530, 1180), dst_pt=(2640, 1180))
    legend = [("lambda", "compute", "AWS Lambda"), ("dynamodb", "database", "DynamoDB"),
              ("s3", "storage", "S3"), ("api_gateway", "network", "API Gateway / CloudFront"),
              ("sqs", "integration", "SQS · SNS · EventBridge"), ("simple_email_service", "business", "SES"),
              ("identity_and_access_management", "security", "Security services")]
    for i, (res, cat, label) in enumerate(legend):
        y = 1210 + i * 48
        p.vertex("", aws_icon(res, cat), 2535, y, 34, 34)
        p.vertex(label, TEXT + "fontSize=11;verticalAlign=middle;", 2580, y, 240, 34)
    p.vertex("Microsoft 365 / external system", box(stroke="#0078D4", size=10), 2535, 1548 - 6, 290, 22)

    # --- delivery strip ---------------------------------------------------------------------
    p.vertex("Change delivery (details on the next page)", group(stroke="#5A6C86", fill="#F7F9FB",
                                                                  font="#3B4A5E"), 300, 1600, 2180, 200)
    steps = [
        ("<b>Test environment</b><br>VOISAwareness repo · pull requests, CI (ruff, pytest, vitest, cfn-lint, "
         "contract tests) · sandbox account, ap-south-1 (Terraform)", 320),
        ("<b>Vodafone GitHub</b><br>VFGTVOIS-AIDA-CloudProject/security-awareness-platform · main", 760),
        ("<b>GitHub Actions</b><br>Deploy to AWS (CloudFormation): change-set → review → execute · app-only", 1130),
        ("<b>OIDC → IAM</b><br>GitHubActionsCloudFormationRole (main branch only)", 1500),
        ("<b>CloudFormation</b><br>awareness root + data · edge · functions · routes · monitoring; awareness-ci",
         1860),
    ]
    prev = None
    for text, x in steps:
        cid = p.vertex(text, box(fill="#FFFFFF", stroke="#5A6C86", size=10), x, 1650, 330 if x == 320 else 330, 120)
        if prev:
            p.edge("", arrow("#5A6C86"), prev, cid)
        prev = cid
    p.edge("deploys · publishes the app", arrow("#5A6C86", width=2), prev, None, src_pt=None,
           points=[(2025, 1580)], dst_pt=(2025, 1565))


def delivery(p):
    p.vertex("<b>VShield · Environments and change delivery</b>", TEXT + "fontSize=22;", 40, 16, 1400, 34)
    p.vertex("Test in the sandbox, then promote the same commit to Vodafone's production account. Nothing reaches "
             "production except through a reviewed change set run by GitHub Actions with OIDC.",
             TEXT + "fontSize=12;fontColor=#545B64;", 40, 52, 1600, 22)
    lane = lambda t, y, c, h: p.vertex(t, group(stroke=c, fill="#FFFFFF", font=c), 40, y, 2200, h)  # noqa: E731
    lane("Test environment · sandbox AWS account 798299234472 · ap-south-1 · Terraform", 100, "#5A6C86", 220)
    lane("Production · Vodafone AWS account 916852432765 · eu-central-1 · CloudFormation", 380, "#00A4A6", 280)
    lane("Guardrails that hold in production", 700, "#DD344C", 190)
    b = box(fill="#FFFFFF", stroke="#5A6C86", size=11)
    dev = p.vertex("<b>Developer</b><br>branch per change · one concern per PR", b, 70, 160, 220, 90)
    pr = p.vertex("<b>Pull request</b> (VOISAwareness)<br>CI: ruff · pytest (moto, no AWS) · vitest · node tests · "
                  "build · DynamoDB Local contract tests", b, 330, 150, 300, 110)
    merge = p.vertex("<b>Merge to main</b><br>reviewed", b, 670, 160, 180, 90)
    lam = p.vertex("<b>Deploy Lambdas</b> workflow (auto)<br>5 original functions' code → live alias", b, 890, 130,
                   300, 70)
    tf = p.vertex("<b>Terraform</b> workflow (manual)<br>plan → review (0 to destroy) → apply<br>every other function,"
                  " routes, tables, IAM", b, 890, 215, 300, 85)
    test = p.vertex("<b>Test</b> in the sandbox app<br>(local app or sandbox CloudFront)", b, 1230, 160, 260, 90)
    push = p.vertex("<b>git push vodafone main</b><br>the same commit, to Vodafone GitHub", b, 1530, 160, 300, 90)
    for a, c in ((dev, pr), (pr, merge), (merge, lam), (merge, tf), (lam, test), (tf, test), (test, push)):
        p.edge("", arrow("#5A6C86"), a, c)
    bp = box(fill="#FFFFFF", stroke="#00A4A6", size=11)
    cs = p.vertex("<b>Deploy workflow · change-set</b><br>build Lambda packages, package templates, list what would "
                  "change (nothing may be removed or replaced among tables and the bucket)", bp, 70, 430, 340, 110)
    rev = p.vertex("<b>Review</b> the change set<br>(GitHub log)", bp, 450, 445, 200, 80)
    ex = p.vertex("<b>Deploy workflow · execute</b><br>pre-flight checks → CloudFormation as "
                  "cloudformation-execution → build and publish the app → CloudFront invalidation", bp, 690, 430,
                  360, 110)
    app = p.vertex("<b>app-only</b><br>frontend change: build + publish, no stack change", bp, 690, 565, 360, 70)
    stacks = p.vertex("<b>Stacks</b><br>awareness: data (Retain) · edge · functions · routes · monitoring<br>"
                      "awareness-ci: OIDC provider, deploy role, execution role, artifacts bucket (admin-run)", bp,
                      1090, 430, 420, 110)
    once = p.vertex("<b>One-off data steps</b> (CloudShell, by a person)<br>seed_points.py · test_users.py · "
                    "cover catalogue copy · clean-failed-create.sh", bp, 1550, 430, 380, 110)
    p.edge("the same commit", arrow("#00A4A6"), push, cs, points=[(1680, 350), (240, 350)])
    for a, c in ((cs, rev), (rev, ex), (ex, stacks)):
        p.edge("", arrow("#00A4A6"), a, c)
    p.edge("frontend only", arrow("#00A4A6", dashed=1), push, app, points=[(1990, 205), (1990, 600)])
    p.edge("", arrow("#00A4A6", dashed=1), stacks, once)
    g = box(fill="#FFFFFF", stroke="#DD344C", size=11, align="left", valign="top")
    for i, t in enumerate([
        "<b>No stored keys</b><br>GitHub OIDC; the deploy role trusts only Vodafone's repository, main branch "
        "(enterprise issuer, owner and repository IDs).",
        "<b>Data cannot be deleted by a deploy</b><br>cloudformation-execution denies DeleteTable and DeleteBucket; "
        "tables and bucket are Retain; deletion protection + point-in-time recovery.",
        "<b>Plan before apply</b><br>Terraform: 0 to destroy unless explicitly allowed. CloudFormation: change set "
        "reviewed before execute; pre-flight stops a deploy bound to fail.",
        "<b>Rollback</b><br>Each Lambda publishes a version; the live alias points back to undo a release. "
        "Frontend: re-publish the previous commit (app-only).",
        "<b>Secrets</b><br>Shared sign-in only as a hash (NoEcho); Graph secret in SSM; addresses and secrets "
        "never in git; GitHub secrets and variables for the rest.",
    ]):
        p.vertex(t, g, 70 + i * 432, 740, 410, 120)
