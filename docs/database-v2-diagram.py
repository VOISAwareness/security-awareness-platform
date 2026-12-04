"""Generate docs/database-v2-diagram.drawio from the layout below.

The diagram for docs/database-v2.md: every DynamoDB table placed side by side
with the S3 folder it uses, in one shaded box per group. Change this script and
run it again (python3 docs/database-v2-diagram.py) instead of hand-editing the
XML. Export the PNG from draw.io with Appearance: Light.
"""

from html import escape
from pathlib import Path

OUT = Path(__file__).with_name("database-v2-diagram.drawio")

SLOT = 190  # horizontal space per icon, label included
ICON = 56
UNIT_GAP = 26  # gap between two shaded boxes
UNIT_PAD = 14  # padding inside a shaded box
ROW_H = 206  # height of one domain row
LEFT = 40


def T(name, key, refs=""):
    return ("ddb", name, key, refs)


def S(name, key, refs=""):
    return ("s3", name, key, refs)


# (title, colour, [units]); a unit is the tables and folders that share a box.
# Edges: (from name, to name, label); drawn only between neighbours in a unit.
ROWS = [
    ("A · Scenarios & landing pages", "#147EBA", [
        [T("scenarios-drafts", "PK scenarioId · same as scenarios"),
         T("scenarios", "PK scenarioId · SC-00000", "→ LP · TP · SID · CovImg"),
         S("scenario-media", "<SC-id /<file>", "email + browser-page pictures")],
        [T("landing-page-catalogue-drafts", "PK landingPageId · same as main"),
         T("landing-page-catalogue", "PK landingPageId · LP-00000", "→ CovImg"),
         S("landing-page-media", "<LP-id /<file>", "landing-page pictures")],
        [S("cover-image-catalogue", "CovImg-00000.png + index.json", "no table · read by coverImageId")],
    ]),
    ("B · Campaigns", "#C7131F", [
        [T("campaigns-drafts", "PK campaignId · same as campaigns"),
         T("campaigns", "PK campaignId · CMP-00000", "→ SC · LP · TP · UL · SID"),
         S("campaign-media", "<CMP-id /<file>", "frozen at launch")],
        [T("campaign-outcome", "PK campaignId · SK recipientEmail",
           "sent · opened · clicked · compromised · reported · trained · evaluated"),
         S("campaign-outcome-report-csv", "<CMP-id>/<timestamp>.csv", "Outlook → SharePoint → S3")],
    ]),
    ("C · Announcements", "#ED7100", [
        [T("announcement-templates-drafts", "PK templateId · same as main"),
         T("announcement-templates", "PK templateId · ANT-00000", "→ SID · TP · CovImg"),
         S("announcement-template-media", "<ANT-id /<file>")],
        [T("announcement-rollout-drafts", "PK rolloutId · same as main"),
         T("announcement-rollout", "PK rolloutId · ANC-00000", "→ ANT · TP · UL · SID"),
         S("announcement-rollout-media", "<ANC-id /<file>", "frozen at launch")],
        [T("announcement-outcome", "PK rolloutId · SK recipientEmail", "sent · acknowledged · trained · evaluated")],
    ]),
    ("D · Training", "#3F8624", [
        [T("training-paths", "PK trainingPathId · TP-00000", "IDs only → TV · SP · TQ · TC")],
        [T("training-videos", "PK trainingVideoId · TV-00000"),
         S("training-videos ", "<TV-id>/<file>.mp4")],
        [T("training-packages", "PK packageId · SP-00000"),
         S("scorm-packages", "<SP-id>/package.zip + content/")],
        [T("training-certificates", "PK trainingCertificateId · TC-"),
         S("certificate-media", "<TC-id>/<file>")],
        [T("training-quizzes", "PK trainingQuizId · TQ-00000")],
        [T("training-assignments", "PK userEmail · SK assignmentId", "→ TP · CMP | ANC")],
    ]),
    ("E · People & audiences", "#5A6C86", [
        [T("master-user-database", "PK userEmail", "scores = cache"),
         S("user-badges", "<badgeId>.png"),
         S("user-achievements", "<achievementId>.png")],
        [T("userlists-data", "PK userListId · UL-00000"),
         S("userlists-csv", "<UL-id>/<timestamp>.csv", "upload / DL sync")],
        [T("userlists-recipient-wise", "PK userListId · SK email", "→ master-user-database")],
        [T("sender-identities", "PK senderIdentityId · SID-00000")],
    ]),
    ("F · Gamification", "#8C4FFF", [
        [T("gamification-rules", "PK scopeId · DEFAULT | CMP- | ANC-", "points per event")],
        [T("points-ledger", "PK userEmail · SK entryId", "source of truth for points")],
    ]),
]

EDGES = [
    ("scenarios-drafts", "scenarios", "publish"),
    ("landing-page-catalogue-drafts", "landing-page-catalogue", "publish"),
    ("campaigns-drafts", "campaigns", "submit"),
    ("campaign-outcome-report-csv", "campaign-outcome", "ingest"),
    ("announcement-templates-drafts", "announcement-templates", "publish"),
    ("announcement-rollout-drafts", "announcement-rollout", "submit"),
    ("userlists-csv", "userlists-data", "ingest"),
]

ICON_STYLE = {
    "ddb": "fillColor=#C925D1;resIcon=mxgraph.aws4.dynamodb;",
    "s3": "fillColor=#7AA116;resIcon=mxgraph.aws4.s3;",
}
BASE_ICON = ("sketch=0;outlineConnect=0;fontColor=#232F3E;strokeColor=#ffffff;dashed=0;"
             "verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=11;"
             "fontStyle=0;aspect=fixed;shape=mxgraph.aws4.resourceIcon;")

cells = []
ids = {}


def cell(cid, value, style, x, y, w, h, parent="1", vertex=True):
    kind = 'vertex="1"' if vertex else 'edge="1"'
    cells.append(
        f'<mxCell id="{cid}" value="{escape(value)}" style="{style}" {kind} parent="{parent}">'
        f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry" /></mxCell>'
    )


def label(kind, name, key, refs):
    colour = "#C925D1" if kind == "ddb" else "#3F8624"
    html = f"<b>{escape(name.strip())}</b><br><font style='font-size:9px' color='#5A6C86'>{escape(key)}</font>"
    if refs:
        html += f"<br><font style='font-size:9px' color='{colour}'>{escape(refs)}</font>"
    return html


def unit_width(unit):
    return len(unit) * SLOT + 2 * UNIT_PAD


row_widths = [sum(unit_width(u) for u in units) + UNIT_GAP * (len(units) - 1) for _, _, units in ROWS]
WIDTH = max(row_widths) + 2 * LEFT + 40
TOP = 150
HEIGHT = TOP + len(ROWS) * (ROW_H + 20) + 70

cell("bg", "", "rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=none;", 0, 0, WIDTH, HEIGHT)
cell("title",
     "<b>VShield · Database V2: the intended data model</b><br>"
     "<font style='font-size:11px'>Operational application data: 24 DynamoDB tables and 13 S3 folders. "
     "Each shaded box puts a table beside the S3 folder it uses. Covers are never uploaded: "
     "every record points at cover-image-catalogue by coverImageId.<br>"
     "Source of truth: docs/database-v2.md · generated by docs/database-v2-diagram.py · design, not built</font>",
     "text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=15;spacing=4;fontColor=#232F3E;",
     LEFT, 20, WIDTH - 2 * LEFT, 64)

# legend
lx = LEFT
cell("lg_d", "", BASE_ICON + ICON_STYLE["ddb"], lx, 96, 32, 32)
cell("lg_dt", "DynamoDB table", "text;html=1;align=left;verticalAlign=middle;fontSize=11;fontColor=#232F3E;", lx + 38, 96, 110, 32)
cell("lg_s", "", BASE_ICON + ICON_STYLE["s3"], lx + 160, 96, 32, 32)
cell("lg_st", "S3 folder", "text;html=1;align=left;verticalAlign=middle;fontSize=11;fontColor=#232F3E;", lx + 198, 96, 90, 32)
cell("lg_b", "", "rounded=1;arcSize=8;fillColor=#F2F6FB;strokeColor=#B8C7DA;", lx + 300, 100, 40, 24)
cell("lg_bt", "a table and the folder it uses", "text;html=1;align=left;verticalAlign=middle;fontSize=11;fontColor=#232F3E;", lx + 346, 96, 190, 32)
cell("lg_e", "", "endArrow=block;endFill=1;html=1;strokeColor=#5A6C86;", 0, 0, 0, 0, vertex=False)
cells[-1] = cells[-1].replace(
    '<mxGeometry x="0" y="0" width="0" height="0" as="geometry" />',
    f'<mxGeometry relative="1" as="geometry"><mxPoint x="{lx + 550}" y="112" as="sourcePoint" />'
    f'<mxPoint x="{lx + 600}" y="112" as="targetPoint" /></mxGeometry>')
cell("lg_et", "publish / submit / ingest", "text;html=1;align=left;verticalAlign=middle;fontSize=11;fontColor=#232F3E;", lx + 606, 96, 170, 32)
cell("lg_n", "Blue text: the IDs a table points at. Grey text: its key.",
     "text;html=1;align=left;verticalAlign=middle;fontSize=11;fontColor=#5A6C86;", lx + 790, 96, 360, 32)

y = TOP
for r, (title, colour, units) in enumerate(ROWS):
    gid = f"g{r}"
    cell(gid, title,
         f"rounded=1;arcSize=3;fillColor=none;strokeColor={colour};strokeWidth=1.5;verticalAlign=top;align=left;"
         f"spacingLeft=14;spacingTop=2;fontStyle=1;fontSize=14;fontColor={colour};whiteSpace=wrap;html=1;"
         f"container=1;collapsible=0;",
         LEFT, y, WIDTH - 2 * LEFT, ROW_H)
    x = 20
    for u, unit in enumerate(units):
        bid = f"{gid}_u{u}"
        cell(bid, "", "rounded=1;arcSize=6;fillColor=#F2F6FB;strokeColor=#B8C7DA;", x, 34, unit_width(unit), ROW_H - 48, gid)
        for i, (kind, name, key, refs) in enumerate(unit):
            cid = f"{bid}_{i}"
            ids[name.strip() if kind == "ddb" else name] = cid
            ix = x + UNIT_PAD + i * SLOT + (SLOT - ICON) / 2
            cell(cid, label(kind, name, key, refs), BASE_ICON + ICON_STYLE[kind], ix, 52, ICON, ICON, gid)
        x += unit_width(unit) + UNIT_GAP
    y += ROW_H + 20

for n, (src, dst, text) in enumerate(EDGES):
    cells.append(
        f'<mxCell id="e{n}" value="{escape(text)}" style="endArrow=block;endFill=1;html=1;strokeColor=#5A6C86;'
        f'fontSize=9;fontColor=#5A6C86;labelBackgroundColor=#F2F6FB;" edge="1" parent="1" '
        f'source="{ids[src]}" target="{ids[dst]}"><mxGeometry relative="1" as="geometry" /></mxCell>'
    )

cell("foot",
     "Not in this diagram: settings (ID counters), notification-reads, AD security groups, the event and audit trail, "
     "and reporting data. They are outside the operational model; see docs/database.md.",
     "text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=10;fontColor=#7A8392;",
     LEFT, y, WIDTH - 2 * LEFT, 30)

xml = (
    '<mxfile host="app.diagrams.net" agent="docs/database-v2-diagram.py" version="24.0.0">'
    '<diagram id="database-v2" name="Database V2">'
    f'<mxGraphModel dx="{WIDTH}" dy="{HEIGHT}" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" '
    f'arrows="1" fold="1" page="1" pageScale="1" pageWidth="{WIDTH}" pageHeight="{HEIGHT}" math="0" shadow="0">'
    '<root><mxCell id="0" /><mxCell id="1" parent="0" />'
    + "\n".join(cells)
    + "</root></mxGraphModel></diagram></mxfile>\n"
)
OUT.write_text(xml, encoding="utf-8")
print(f"wrote {OUT} ({WIDTH}x{HEIGHT}, {len(cells)} cells)")
