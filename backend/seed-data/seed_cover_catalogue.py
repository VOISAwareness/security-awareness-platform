#!/usr/bin/env python3
"""
Build the cover-catalogue/ prefix: one PNG per catalogue entry plus index.json
(docs/database.md section 1.27).

During development there is one artwork file standing in for all 50 covers, so
the image bytes are uploaded ONCE and S3 copies them server-side for every
other entry. Nothing is re-uploaded; a 50-entry catalogue is one PUT plus 49
copies.

Metadata comes from a CSV or .xlsx with the columns CoverImageID,
CoverImageName, CoverImageTags (at most three, comma-separated). Without
--metadata, placeholder entries are generated so the picker can be built
before the real sheet lands.

Nothing is written without --write.

Usage:
    python seed_cover_catalogue.py --image cover.png                       # dry run, 50 placeholders
    python seed_cover_catalogue.py --image cover.png --metadata covers.csv
    python seed_cover_catalogue.py --image cover.png --metadata covers.xlsx --stage-dir ./covers
    AWS_PROFILE=vshield python seed_cover_catalogue.py --image cover.png --metadata covers.csv --write
"""
import argparse
import csv
import json
import mimetypes
import shutil
import sys
from pathlib import Path

REGION = "ap-south-1"
BUCKET = "security-awareness-poc-satyajit-2026"
PREFIX = "cover-catalogue/"
INDEX_KEY = PREFIX + "index.json"
MAX_TAGS = 3
COLUMNS = ("CoverImageID", "CoverImageName", "CoverImageTags")


def placeholder_rows(count):
    """Stand-in metadata so the catalogue can be built before the sheet exists."""
    return [
        {
            "CoverImageID": f"CovImg-{n:03d}",
            "CoverImageName": f"Cover {n:03d}",
            "CoverImageTags": "placeholder",
        }
        for n in range(1, count + 1)
    ]


def read_csv(path):
    with path.open(newline="", encoding="utf-8-sig") as fh:
        return [dict(row) for row in csv.DictReader(fh)]


def read_xlsx(path):
    try:
        from openpyxl import load_workbook
    except ImportError:
        sys.exit(
            f"{path.name} is an Excel file and openpyxl is not installed.\n"
            "Either `pip install openpyxl`, or save the sheet as CSV and pass that."
        )
    rows = load_workbook(path, read_only=True, data_only=True).active.iter_rows(values_only=True)
    header = [str(c).strip() if c is not None else "" for c in next(rows)]
    out = []
    for values in rows:
        row = {h: ("" if v is None else str(v).strip()) for h, v in zip(header, values, strict=False)}
        if any(row.values()):
            out.append(row)
    return out


def read_metadata(path):
    rows = read_xlsx(path) if path.suffix.lower() in (".xlsx", ".xlsm") else read_csv(path)
    if not rows:
        sys.exit(f"{path.name} has no data rows.")
    missing = [c for c in COLUMNS if c not in rows[0]]
    if missing:
        sys.exit(f"{path.name} is missing column(s): {', '.join(missing)}\nFound: {', '.join(rows[0])}")
    return rows


def normalise(rows):
    """Validate and trim to the three catalogue columns. Exits on bad input."""
    seen, out, problems = set(), [], []
    for n, row in enumerate(rows, start=2):
        cid = (row.get("CoverImageID") or "").strip()
        name = (row.get("CoverImageName") or "").strip()
        tags = [t.strip() for t in (row.get("CoverImageTags") or "").split(",") if t.strip()]
        if not cid:
            problems.append(f"row {n}: no CoverImageID")
            continue
        if cid in seen:
            problems.append(f"row {n}: duplicate CoverImageID {cid}")
            continue
        if not name:
            problems.append(f"row {n}: {cid} has no CoverImageName")
        if len(tags) > MAX_TAGS:
            problems.append(f"row {n}: {cid} has {len(tags)} tags, at most {MAX_TAGS} allowed")
        seen.add(cid)
        out.append({
            "CoverImageID": cid,
            "CoverImageName": name,
            "CoverImageTags": ", ".join(tags),
            "key": f"{PREFIX}{cid}.png",
        })
    if problems:
        sys.exit("Metadata problems:\n  " + "\n  ".join(problems))
    return out


def stage(entries, image, stage_dir):
    """Write a local copy of the catalogue (the frontend dev fallback)."""
    stage_dir.mkdir(parents=True, exist_ok=True)
    for e in entries:
        shutil.copyfile(image, stage_dir / f"{e['CoverImageID']}.png")
    (stage_dir / "index.json").write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8")
    return stage_dir


def upload(entries, image, content_type):
    """One PUT for the bytes, then server-side copies for every other entry."""
    import boto3

    s3 = boto3.Session(region_name=REGION).client("s3")
    first = entries[0]
    s3.put_object(
        Bucket=BUCKET, Key=first["key"],
        Body=image.read_bytes(), ContentType=content_type,
    )
    print(f"  put    {first['key']}  ({image.stat().st_size:,} bytes)")
    for e in entries[1:]:
        s3.copy_object(
            Bucket=BUCKET, Key=e["key"],
            CopySource={"Bucket": BUCKET, "Key": first["key"]},
            ContentType=content_type, MetadataDirective="REPLACE",
        )
        print(f"  copy   {e['key']}")
    s3.put_object(
        Bucket=BUCKET, Key=INDEX_KEY,
        Body=(json.dumps(entries, indent=2) + "\n").encode("utf-8"),
        ContentType="application/json",
    )
    print(f"  put    {INDEX_KEY}  ({len(entries)} entries)")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.strip().splitlines()[0])
    parser.add_argument("--image", required=True, type=Path, help="the artwork to fan out")
    parser.add_argument("--metadata", type=Path, help="CSV or .xlsx of CoverImageID, CoverImageName, CoverImageTags")
    parser.add_argument("--count", type=int, default=50, help="placeholder entries when there is no --metadata (default: 50)")
    parser.add_argument("--stage-dir", type=Path, help="also write the catalogue to this local directory")
    parser.add_argument("--write", action="store_true", help="upload to S3 (default: only describe the work)")
    args = parser.parse_args(argv)

    if not args.image.is_file():
        sys.exit(f"No such image: {args.image}")
    content_type = mimetypes.guess_type(args.image.name)[0] or "image/png"

    rows = read_metadata(args.metadata) if args.metadata else placeholder_rows(args.count)
    entries = normalise(rows)
    source = args.metadata.name if args.metadata else f"{args.count} placeholders"

    print(f"{len(entries)} covers from {source}, artwork {args.image.name} ({args.image.stat().st_size:,} bytes)")
    print(f"  {entries[0]['CoverImageID']} … {entries[-1]['CoverImageID']} -> s3://{BUCKET}/{PREFIX}")
    copies = len(entries) - 1
    print(f"  1 upload + {copies} server-side cop{'y' if copies == 1 else 'ies'} + index.json")

    if args.stage_dir:
        print(f"staged to {stage(entries, args.image, args.stage_dir)}")

    if not args.write:
        print("\nDry run. Nothing uploaded. Re-run with --write to upload.")
        return 0

    print(f"\nUploading to s3://{BUCKET}/{PREFIX}")
    upload(entries, args.image, content_type)
    print("Done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
