"""Small helpers for writing draw.io (.drawio) files from Python.

A Page collects vertices and edges; write() puts one or more pages in one
.drawio file (each page a tab in draw.io). Only what the VShield diagrams
need: boxes, AWS icons, UML entities, lifelines, messages, frames and notes.
"""

from html import escape
from itertools import count


def esc(text):
    """A value for a draw.io cell: HTML allowed (html=1), quotes escaped."""
    return escape(str(text), quote=True)


class Page:
    def __init__(self, name, width=2400, height=1600):
        self.name, self.width, self.height = name, width, height
        self.cells = []
        self._ids = count(2)

    def nid(self, prefix="c"):
        return f"{prefix}{next(self._ids)}"

    def vertex(self, value, style, x, y, w, h, parent="1", cid=None):
        cid = cid or self.nid()
        self.cells.append(
            f'<mxCell id="{cid}" value="{esc(value)}" style="{style}" vertex="1" parent="{parent}">'
            f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>'
        )
        return cid

    def edge(self, value, style, source=None, target=None, points=None, src_pt=None, dst_pt=None,
             parent="1", cid=None, label_at=None, label_offset=None):
        """label_at: where the label sits along the edge, -1 (start) .. 1 (end); label_offset: (dx, dy)."""
        cid = cid or self.nid("e")
        attrs = f' source="{source}"' if source else ""
        attrs += f' target="{target}"' if target else ""
        geo = ""
        if src_pt:
            geo += f'<mxPoint x="{src_pt[0]}" y="{src_pt[1]}" as="sourcePoint"/>'
        if dst_pt:
            geo += f'<mxPoint x="{dst_pt[0]}" y="{dst_pt[1]}" as="targetPoint"/>'
        if points:
            geo += '<Array as="points">' + "".join(f'<mxPoint x="{x}" y="{y}"/>' for x, y in points) + "</Array>"
        if label_offset:
            geo += f'<mxPoint x="{label_offset[0]}" y="{label_offset[1]}" as="offset"/>'
        at = f' x="{label_at}"' if label_at is not None else ""
        self.cells.append(
            f'<mxCell id="{cid}" value="{esc(value)}" style="{style}" edge="1" parent="{parent}"{attrs}>'
            f'<mxGeometry{at} relative="1" as="geometry">{geo}</mxGeometry></mxCell>'
        )
        return cid

    def xml(self, page_id):
        body = "".join(self.cells)
        return (
            f'<diagram id="{page_id}" name="{esc(self.name)}">'
            f'<mxGraphModel dx="1600" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" '
            f'arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.width}" pageHeight="{self.height}" '
            f'math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>{body}</root>'
            f"</mxGraphModel></diagram>"
        )


def write(path, pages):
    diagrams = "".join(p.xml(f"page-{i}") for i, p in enumerate(pages, start=1))
    path.write_text(
        f'<mxfile host="drawio" agent="VShield docs/diagrams/build.py" version="24.7.17">{diagrams}</mxfile>\n',
        encoding="utf-8",
    )


# --- styles ---------------------------------------------------------------------------

FONT = "fontFamily=Helvetica;"
TEXT = "text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=top;whiteSpace=wrap;" + FONT


def box(fill="#FFFFFF", stroke="#666666", font="#232F3E", rounded=1, dashed=0, size=12, bold=0, align="center",
        valign="middle", arc=8):
    return (f"rounded={rounded};arcSize={arc};whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};"
            f"fontColor={font};dashed={dashed};fontSize={size};fontStyle={bold};align={align};"
            f"verticalAlign={valign};spacing=6;{FONT}")


def group(stroke="#232F3E", fill="none", font="#232F3E", dashed=0, size=13):
    """A labelled container (label top-left)."""
    return (f"rounded=1;arcSize=2;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};fontColor={font};"
            f"dashed={dashed};verticalAlign=top;align=left;spacingLeft=10;spacingTop=6;fontSize={size};"
            f"fontStyle=1;container=0;{FONT}")


AWS_CATEGORY = {
    "compute": "#ED7100", "database": "#C925D1", "storage": "#7AA116", "network": "#8C4FFF",
    "integration": "#E7157B", "management": "#E7157B", "security": "#DD344C", "business": "#DD344C",
    "devtools": "#C925D1",
}


def aws_icon(res, category):
    return (f"sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor={AWS_CATEGORY[category]};"
            f"strokeColor=#ffffff;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;"
            f"fontSize=11;fontStyle=0;aspect=fixed;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.{res};"
            f"{FONT}")


def aws_group(kind, stroke, font=None, dashed=0):
    """AWS architecture group (aws cloud, region, account...)."""
    return (f"points=[];outlineConnect=0;gradientColor=none;html=1;whiteSpace=wrap;fontSize=13;fontStyle=1;"
            f"container=0;pointerEvents=0;collapsible=0;recursiveResize=0;shape=mxgraph.aws4.group;"
            f"grIcon=mxgraph.aws4.{kind};strokeColor={stroke};fillColor=none;verticalAlign=top;align=left;"
            f"spacingLeft=30;fontColor={font or stroke};dashed={dashed};{FONT}")


def arrow(color="#232F3E", dashed=0, width=1.5, end="block", start="none", label_bg="#FFFFFF", size=11,
          style="orthogonalEdgeStyle", rounded=1):
    return (f"edgeStyle={style};rounded={rounded};html=1;endArrow={end};startArrow={start};endFill=1;"
            f"strokeColor={color};strokeWidth={width};dashed={dashed};fontColor={color};fontSize={size};"
            f"labelBackgroundColor={label_bg};{FONT}")
