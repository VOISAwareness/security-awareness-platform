"""Build the VShield architecture diagrams (draw.io) from code.

    python3 docs/diagrams/build.py

writes, next to this file:
  vshield-hld.drawio          high-level design + environments and delivery
  vshield-database-v3.drawio  UML/ER data model + data lifecycle and retention
  vshield-data-flows.drawio   UML sequence diagrams of every data flow + campaign states

Change the Python (hld.py, database.py, flows.py), run it again, and commit the
.drawio files with it; never hand-edit the XML. Open them in draw.io
(desktop or app.diagrams.net) to view or export PNG / PDF.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import database  # noqa: E402
import flows  # noqa: E402
import hld  # noqa: E402
from drawio import Page, write  # noqa: E402


def main():
    a, b = Page("1 · Solution architecture", 2880, 1840), Page("2 · Environments & delivery", 2300, 1100)
    hld.solution(a)
    hld.delivery(b)
    write(HERE / "vshield-hld.drawio", [a, b])

    m, life = Page("1 · Data model (UML/ER)", 2800, 1540), Page("2 · Lifecycle, retention & access", 2040, 780)
    database.model(m)
    database.lifecycle(life)
    write(HERE / "vshield-database-v3.drawio", [m, life])

    write(HERE / "vshield-data-flows.drawio", flows.build_pages())
    for name in ("vshield-hld.drawio", "vshield-database-v3.drawio", "vshield-data-flows.drawio"):
        print("wrote", HERE / name)


if __name__ == "__main__":
    main()
