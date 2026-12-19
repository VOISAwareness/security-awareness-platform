"""VShield data model (V3, production): every DynamoDB table as a UML entity
with its keys, indexes, streams and expiry, grouped by domain, the references
between them, and the S3 object store. Built by build.py into
vshield-database-v3.drawio."""

from drawio import TEXT, arrow, box, group

ROW = 18
HEAD = 28
W = 340

DOMAINS = {
    "content": ("A · Content & catalogue", "#147EBA", "#EAF4FB"),
    "campaigns": ("B · Campaigns", "#C7131F", "#FDEDEE"),
    "announce": ("C · Announcements", "#ED7100", "#FFF4E8"),
    "training": ("D · Training", "#3F8624", "#EEF7EA"),
    "people": ("E · People & audiences", "#5A6C86", "#EFF2F6"),
    "points": ("F · Gamification", "#8C4FFF", "#F4EFFF"),
    "platform": ("G · Insights, settings & audit", "#545B64", "#F3F4F5"),
}

# name -> (domain, rows); a row is (kind, text). Kinds: PK, SK, IX (index), FK, A (attribute), ST (stream),
# TTL, N (note)
T = {
    "scenarios": ("content", [
        ("PK", "scenarioId : S · SC-00001"), ("A", "status : DRAFT | PUBLISHED | DELETED"),
        ("A", "draftOwner · scenarioName · lureType · motivators"), ("FK", "landingPageId → landing-page-catalogue"),
        ("FK", "senderIdentityId → sender-identities"), ("FK", "coverImageId → S3 cover-catalogue/"),
        ("A", "emailBodyKey → S3 scenario-media/"), ("A", "createdBy/At · modifiedBy/At · version"),
        ("IX", "status-modifiedAt-index · draftOwner-modifiedAt-index")]),
    "scenario-drafts": ("content", [
        ("PK", "owner : S (email)"), ("SK", "draftId : S"), ("FK", "scenarioId → scenarios (when editing one)"),
        ("A", "the editor's unsaved draft · modifiedAt")]),
    "landing-page-catalogue": ("content", [
        ("PK", "landingPageId : S · LP-00001"), ("A", "status · draftOwner · name · copyOf (clone-only)"),
        ("A", "htmlKey → S3 landing-page-media/"), ("FK", "coverImageId → S3 cover-catalogue/"),
        ("A", "createdBy/At · modifiedBy/At · version"),
        ("IX", "status-modifiedAt-index · draftOwner-modifiedAt-index")]),
    "sender-identities": ("content", [
        ("PK", "senderIdentityId : S · SID-00001"), ("A", "email · displayName · status (SES verification)"),
        ("IX", "email-index")]),
    "announcement-templates": ("content", [
        ("PK", "templateId : S · ANT-00001"), ("A", "status · draftOwner · title · bodyKey → S3"),
        ("FK", "senderIdentityId · trainingPathId · coverImageId"), ("A", "version"),
        ("IX", "status-modifiedAt-index · draftOwner-modifiedAt-index")]),
    "campaigns": ("campaigns", [
        ("PK", "campaignId : S · CMP-…"),
        ("A", "status : DRAFT | PENDING_APPROVAL | APPROVED |"),
        ("A", "    ON_HOLD | SENDING | SENT | REJECTED |"),
        ("A", "    CANCELLED | SEND_FAILED"),
        ("A", "campaignTitle · campaignType · isTestCampaign"),
        ("FK", "scenarioId → scenarios"), ("FK", "landingPageId → landing-page-catalogue"),
        ("FK", "trainingPathId → training-paths"), ("FK", "selectedListId → userlists-data"),
        ("FK", "senderIdentityId → sender-identities"),
        ("A", "startAt · endAt (UTC) · autoEndPostSending"),
        ("A", "emailBodyKey · landingPageKey → S3 campaign-media/"),
        ("A", "pointsRules : M  {Opened, Clicked, Compromised,"),
        ("A", "    Reported, Trained, Evaluated} — own copy"),
        ("A", "pointsVersion : N · pointsModifiedBy/At"),
        ("A", "createdBy · submittedBy/At · approvedBy/At"),
        ("A", "rejectedBy/At · cancelledBy/At"),
        ("A", "changesRequested · version"),
        ("IX", "status-startAt-index · status-createdAt-index"), ("IX", "draftOwner-modifiedAt-index")]),
    "campaign-outcome": ("campaigns", [
        ("PK", "campaignId : S"), ("SK", "recipientEmail : S"),
        ("A", "recipientId · department · country (at send time)"),
        ("A", "trackingToken · sesMessageId · sentAt"),
        ("A", "deliveryStatus (SES feedback)"),
        ("A", "openedAt · clickedAt · reportedAt"),
        ("A", "gaveAt (compromised; nothing typed is stored)"),
        ("FK", "trainingAssignmentId → training-assignments"),
        ("IX", "trackingToken-index · sesMessageId-index"), ("IX", "recipientEmail-sentAt-index"),
        ("ST", "stream NEW_IMAGE → insights-summarise"), ("TTL", "expiresAt")]),
    "events": ("campaigns", [
        ("PK", "campaignId : S (campaign or roll-out)"), ("SK", "eventId : S"),
        ("A", "eventType : OPEN | CLICK | SUBMIT | REPORT |"), ("A", "    TRAINED | EVALUATED | ACKNOWLEDGED"),
        ("A", "recipientId · recipientEmail · eventTimestamp"), ("A", "no submitted values, ever"),
        ("ST", "stream NEW_IMAGE → points-engine"), ("TTL", "expiresAt")]),
    "announcement-rollout": ("announce", [
        ("PK", "rolloutId : S · ANC-…"), ("A", "status · startAt · announcementAcknowledged (points)"),
        ("FK", "templateId → announcement-templates"), ("FK", "selectedListId → userlists-data"),
        ("FK", "trainingPathId → training-paths"), ("A", "isAnnouncementTestCampaign · version"),
        ("IX", "status-startAt-index · draftOwner-modifiedAt-index"), ("TTL", "expiresAt")]),
    "announcement-outcome": ("announce", [
        ("PK", "rolloutId : S"), ("SK", "recipientEmail : S"),
        ("A", "trackingToken · sesMessageId · sentAt"),
        ("A", "acknowledgedAt"),
        ("A", "delivery / bounce / complaint (SES feedback)"),
        ("IX", "trackingToken-index · sesMessageId-index"), ("IX", "recipientEmail-sentAt-index"),
        ("ST", "stream NEW_IMAGE"), ("TTL", "expiresAt")]),
    "training-paths": ("training", [
        ("PK", "trainingPathId : S · TP-…"), ("A", "status · name · order of steps"),
        ("FK", "trainingVideoIds → training-videos"), ("FK", "packageIds → training-packages"),
        ("FK", "trainingQuizId → training-quizzes"), ("FK", "trainingCertificateId → training-certificates"),
        ("IX", "status-modifiedAt-index")]),
    "training-videos": ("training", [("PK", "trainingVideoId : S · TV-…"), ("A", "status · title · mediaKey → S3"),
                                     ("IX", "status-modifiedAt-index")]),
    "training-packages": ("training", [("PK", "packageId : S · SP-…"),
                                       ("A", "status · contentStatus (unpacking) · launchPath"),
                                       ("A", "content → S3 training-content/<id>/"),
                                       ("IX", "status-modifiedAt-index")]),
    "training-quizzes": ("training", [("PK", "trainingQuizId : S · TQ-…"),
                                      ("A", "status · questions (answers hidden from learners)"),
                                      ("IX", "status-modifiedAt-index")]),
    "training-certificates": ("training", [("PK", "trainingCertificateId : S · TC-…"),
                                           ("A", "status · template → S3 certificate-media/"),
                                           ("IX", "status-modifiedAt-index")]),
    "training-assignments": ("training", [
        ("PK", "userEmail : S"), ("SK", "assignmentId : S"), ("FK", "trainingPathId → training-paths"),
        ("FK", "sourceId → campaigns | announcement-rollout"), ("A", "source : ASSIGNED | VOLUNTARY"),
        ("A", "status · assignedAt · dueAt"),
        ("A", "startedAt · completedAt"),
        ("A", "attempts · fails · quizPassed · lastAttemptAt"),
        ("IX", "source-index · path-assignedAt-index")]),
    "master-user-database": ("people", [
        ("PK", "userEmail : S (lower case)"), ("A", "userName · department · country · role · active"),
        ("A", "legacyUserId · hookRate · reportRate (cached)"),
        ("A", "directory · nameKey · searchText (A–Z directory)"),
        ("IX", "department-index · directory-index"), ("N", "today: CSV / test people · planned: Entra ID sync")]),
    "userlists-data": ("people", [("PK", "userListId : S · UL-…"),
                                  ("A", "name · status (UPLOADING | READY) · totalUsers"),
                                  ("A", "source: CSV upload (S3 uploads/recipients/)")]),
    "userlists-recipient-wise": ("people", [("PK", "userListId : S"), ("SK", "email : S"),
                                            ("FK", "email → master-user-database"), ("IX", "email-index")]),
    "gamification-rules": ("points", [
        ("PK", "scopeId : S · DEFAULT"), ("A", "opened · clicked · compromised · reported ·"),
        ("A", "    trained · evaluated : N (default points)"), ("A", "legacyRules : M (who / when per rule)"),
        ("A", "version : N (optimistic lock) · modifiedBy/At"),
        ("N", "defaults new campaigns copy; edited by Admins")]),
    "points-ledger": ("points", [
        ("PK", "userEmail : S"), ("SK", "entryId : S · E#<campaignId>#<rule> | TOTAL"),
        ("A", "rule · delta · campaignId · campaignName"),
        ("A", "sourceEventId"),
        ("A", "TOTAL row: points · entries · board"), ("IX", "source-index · board-points-index (leaderboard)"),
        ("N", "append-only; one entry per action per campaign")]),
    "insights-summaries": ("platform", [("PK", "k : S (campaign/… · org/…)"),
                                        ("A", "pre-computed totals for Insights"),
                                        ("N", "rebuilt from outcomes; never trusted over them")]),
    "settings": ("platform", [("PK", "settingId : S"),
                              ("A", "counter#<prefix> (ID counters) · insights-targets"),
                              ("A", "report-pull state (watermark) · version")]),
    "notification-reads": ("platform", [("PK", "owner : S (email)"), ("A", "what the bell has shown as read")]),
    "audit-log": ("platform", [("PK", "day : S"), ("SK", "entryId : S"),
                               ("A", "action · table · recordId · by · at (IDs only)"), ("TTL", "expiresAt")]),
    "stats-daily": ("platform", [("PK", "scope : S"), ("SK", "day : S"), ("N", "reserved (provisioned, unused)")]),
    "people-snapshots": ("platform", [("PK", "snapshotDay : S"), ("SK", "owner : S"),
                                      ("N", "reserved (snapshots kept in S3 today)")]),
}

KIND_STYLE = {
    "PK": ("#B11B2F", "PK"), "SK": ("#B11B2F", "SK"), "FK": ("#0063B1", "FK"), "IX": ("#6B3BC2", "IX"),
    "ST": ("#B0105E", "⇢"), "TTL": ("#545B64", "TTL"), "N": ("#545B64", "ℹ"), "A": ("#232F3E", ""),
}

# rows of domains; each domain is a list of columns of tables
ROWS = [
    [("content", [["scenarios", "scenario-drafts"], ["landing-page-catalogue", "sender-identities"],
                  ["announcement-templates"]]),
     ("campaigns", [["campaigns"], ["campaign-outcome", "events"]]),
     ("points", [["gamification-rules", "points-ledger"]]),
     ("announce", [["announcement-rollout", "announcement-outcome"]])],
    [("training", [["training-paths", "training-videos"], ["training-packages", "training-quizzes"],
                   ["training-certificates", "training-assignments"]]),
     ("people", [["master-user-database"], ["userlists-data", "userlists-recipient-wise"]]),
     ("platform", [["insights-summaries", "settings", "notification-reads"],
                   ["audit-log", "stats-daily", "people-snapshots"]])],
]
PITCH = W + 30


def entity(p, name, x, y, color):
    rows = T[name][1]
    h = HEAD + ROW * len(rows) + 6
    ent = p.vertex(f"<b>{name}</b>",
                   f"swimlane;fontStyle=0;childLayout=stackLayout;horizontal=1;startSize={HEAD};horizontalStack=0;"
                   f"resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;html=1;"
                   f"fillColor={color};strokeColor={color};fontColor=#FFFFFF;fontSize=12;swimlaneFillColor=#FFFFFF;"
                   f"rounded=1;arcSize=4;", x, y, W, h)
    for i, (kind, text) in enumerate(rows):
        col, tag = KIND_STYLE[kind]
        weight = "<b>" if kind in ("PK", "SK") else ""
        end = "</b>" if weight else ""
        label = (f"<font color='{col}'><b>{tag}</b></font>&nbsp;&nbsp;" if tag else "&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;"
                 ) + f"<font color='{col if kind not in ('A',) else '#232F3E'}'>{weight}{text}{end}</font>"
        p.vertex(label, "text;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=6;"
                        "spacingRight=4;overflow=hidden;rotatable=0;html=1;fontSize=10;whiteSpace=nowrap;",
                 0, HEAD + i * ROW, W, ROW, parent=ent)
    return ent, h


def model(p):
    p.vertex("<b>VShield · Data model V3 (production)</b> · 27 DynamoDB tables and one S3 bucket",
             TEXT + "fontSize=22;", 40, 16, 1800, 34)
    p.vertex("UML entity view. <b>PK</b>/<b>SK</b> partition and sort key · <b>FK</b> a reference by ID (DynamoDB has"
             " no joins: the app reads by key) · <b>IX</b> global secondary indexes · <b>⇢</b> DynamoDB stream · "
             "<b>TTL</b> expiry attribute. All tables: on-demand, deletion protection, point-in-time recovery, "
             "CloudFormation Retain, conditional (versioned) writes. Source: infra/cloudformation/templates/data.yaml, "
             "docs/database-v3.md.", TEXT + "fontSize=12;fontColor=#545B64;", 40, 54, 2500, 40)
    ids, y = {}, 150
    for row in ROWS:
        x, row_bottom = 40, y
        for dom, cols in row:
            title, color, fill = DOMAINS[dom]
            col_h = []
            for ci, col in enumerate(cols):
                cy = y + 40
                for name in col:
                    eid, h = entity(p, name, x + 20 + ci * PITCH, cy, color)
                    ids[name] = eid
                    cy += h + 24
                col_h.append(cy - y)
            w = 20 + len(cols) * PITCH - 10
            gh = max(col_h) + 6
            p.vertex(title, group(stroke=color, fill=fill, font=color, size=14), x, y, w, gh)
            # a group drawn after its tables would cover them: move it to the back
            p.cells.insert(0, p.cells.pop())
            x += w + 30
            row_bottom = max(row_bottom, y + gh)
        y = row_bottom + 60
    s3_top = y

    rel = lambda a, b, label, card="ERzeroToMany", one="ERmandOne", **kw: p.edge(  # noqa: E731
        label, arrow("#5A6C86", end=card, start=one, size=10, width=1.2), ids[a], ids[b], **kw)
    rel("campaigns", "campaign-outcome", "1 : *")
    rel("campaigns", "events", "1 : *")
    top = "exitX=0.5;exitY=0;entryX={};entryY=0;"
    p.edge("scenarioId", arrow("#5A6C86", end="ERzeroToMany", start="ERmandOne", size=10, width=1.2)
           + top.format(0.25), ids["scenarios"], ids["campaigns"], points=[(230, 112), (1295, 112)])
    p.edge("landingPageId", arrow("#5A6C86", end="ERzeroToMany", start="ERmandOne", size=10, width=1.2)
           + top.format(0.5), ids["landing-page-catalogue"], ids["campaigns"], points=[(600, 124), (1380, 124)])
    rel("scenarios", "landing-page-catalogue", "landingPageId", card="ERmandOne", one="ERzeroToMany")
    rel("scenarios", "scenario-drafts", "editing")
    rel("announcement-rollout", "announcement-outcome", "1 · * recipients")
    rel("training-paths", "training-videos", "steps")
    rel("training-paths", "training-packages", "steps")
    rel("userlists-data", "userlists-recipient-wise", "1 list · * members")
    rel("master-user-database", "userlists-recipient-wise", "email", points=[(1565, 900), (1565, 937)])
    p.edge("copied when a campaign is created (pointsRules, pointsVersion 1)",
           arrow("#8C4FFF", dashed=1, size=10, width=1.6) + top.format(0.75), ids["gamification-rules"],
           ids["campaigns"], points=[(2160, 136), (1465, 136)])
    p.edge("points-engine: each event, scored<br>with its campaign's pointsRules",
           arrow("#8C4FFF", dashed=1, size=10, width=1.6), ids["events"], ids["points-ledger"])

    # S3 object store
    sx, sy = 40, s3_top
    p.vertex("H · S3 object store · bucket awareness-assets-&lt;account&gt; (private; CloudFront reads with OAC)",
             group(stroke="#7AA116", fill="#F3F8EA", font="#4F6F0F", size=14), sx, sy, 2720, 170)
    prefixes = [
        ("Served by CloudFront", "app/ — the built React app<br>training-content/&lt;packageId&gt;/ — unpacked SCORM"
                                 "<br>public-media/ — pictures in pages and mails<br>cover-catalogue/ — "
                                 "CovImg-NNN.png + index.json"),
        ("Written by the app (presigned uploads)", "uploads/recipients/ — recipient CSVs → recipient-ingest<br>"
                                                   "uploads/training-packages/ — SCORM zips → package-extract<br>"
                                                   "uploads/scenario-covers/ · uploads/training-media/"),
        ("Referenced from table rows", "campaign-media/&lt;CMP&gt;/ — email + landing HTML (content-addressed)<br>"
                                       "scenario-media/ · landing-page-media/<br>announcement-template-media/ · "
                                       "announcement-rollout-media/<br>certificate-media/ · email-templates/"),
        ("Derived & audit", "insights-snapshots/ — Insights views (insights-builder)<br>report-pull/ — copy of each "
                            "run's matches (audit)<br><br>A weekly sweep removes objects no row references."),
    ]
    for i, (head, body) in enumerate(prefixes):
        p.vertex(f"<b>{head}</b><br>{body}", box(fill="#FFFFFF", stroke="#9CC35A", size=11, align="left",
                                                 valign="top"), sx + 20 + i * 672, sy + 42, 652, 112)


def lifecycle(p):
    p.vertex("<b>VShield · Data lifecycle, retention and access</b>", TEXT + "fontSize=22;", 40, 16, 1600, 34)
    p.vertex("What each kind of data is, who may write it, how it changes and how long it is kept.",
             TEXT + "fontSize=12;fontColor=#545B64;", 40, 52, 1600, 22)
    header = ["Data", "Tables / objects", "Written by", "How it changes", "Kept"]
    rows = [
        ["Authored content", "scenarios, landing-page-catalogue, announcement-templates, training-*, sender-"
         "identities, S3 *-media/", "reference-api (signed-in authors)", "DRAFT → PUBLISHED → DELETED; clone to "
         "change published content; every write conditional on version", "until deleted (soft delete)"],
        ["Campaigns", "campaigns, S3 campaign-media/", "campaigns-api, approval, campaign-scheduler, email-sender, "
         "send-worker", "state machine (data-flow page 9); own points editable until approved, version-checked",
         "indefinitely (audit of what was sent)"],
        ["Delivery & engagement", "campaign-outcome, announcement-outcome, events", "send-worker, announcement-"
         "sender, tracking, tracking-worker, report-event, report-pull", "one row per person per campaign, "
         "timestamps set once (first open, first click…); one event per action", "TTL expiresAt"],
        ["Points", "points-ledger", "points-engine only", "append-only entries + running TOTAL in one "
         "transaction; an action counts once per campaign", "indefinitely"],
        ["People & lists", "master-user-database, userlists-*", "recipient-ingest (CSV), seeds; planned: Entra ID "
         "sync", "lists are uploaded whole; members link by email", "while the person is active"],
        ["Derived", "insights-summaries, S3 insights-snapshots/", "insights-summarise, insights-builder",
         "rebuilt from outcomes and the ledger at any time", "replaced on rebuild"],
        ["Platform & audit", "settings, notification-reads, audit-log, S3 report-pull/", "shared data layer, "
         "reference-api, report-pull", "ID counters atomic; audit rows IDs only, never content", "audit: TTL; "
         "settings: indefinitely"],
        ["Never stored", "—", "—", "passwords, OTPs, card data or anything typed on a landing page; message bodies "
         "of reported emails", "—"],
    ]
    widths = [180, 470, 430, 640, 230]
    y = 100
    x0 = 40
    for r, cells in enumerate([header] + rows):
        x = x0
        h = 40 if r == 0 else 76
        for c, (text, w) in enumerate(zip(cells, widths)):
            style = box(fill="#232F3E" if r == 0 else ("#FFFFFF" if r % 2 else "#F7F9FB"),
                        stroke="#C9D1DB", font="#FFFFFF" if r == 0 else "#232F3E", rounded=0,
                        size=12 if r == 0 else 11, bold=1 if (r == 0 or c == 0) else 0, align="left")
            p.vertex(text, style, x, y, w, h)
            x += w
        y += h
