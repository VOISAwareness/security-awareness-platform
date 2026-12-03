#!/usr/bin/env python3
"""
Build the cover-catalogue/ prefix: one PNG per catalogue entry plus index.json
(docs/database.md section 1.27).

Two ways to give the artwork:
  --images-dir DIR  the real covers: one PNG per entry, named <CoverImageID>.png
                    (CovImg-001.png ...). Every entry in the sheet must have its
                    file, and each is uploaded as itself.
  --image FILE      one stand-in artwork for every cover: uploaded ONCE, then S3
                    copies it server-side for every other entry.

Re-uploading under the same names replaces the pictures everywhere they are
used (scenarios, announcements and training paths store the name), but
CloudFront keeps serving the old ones for up to a day: --invalidate clears
/covers/* once the upload is done.

Metadata comes from a CSV or .xlsx with the columns CoverImageID,
CoverImageName, CoverImageTags (at most three, comma-separated). Without
--metadata, placeholder entries are generated so the picker can be built
before the real sheet lands.

Nothing is written without --write.

Usage:
    python seed_cover_catalogue.py --images-dir ./covers --metadata covers.xlsx      # dry run, checks every file
    AWS_PROFILE=vshield python seed_cover_catalogue.py --images-dir ./covers --metadata covers.xlsx --write --invalidate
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
import time
from pathlib import Path

REGION = "ap-south-1"
BUCKET = "security-awareness-poc-satyajit-2026"
PREFIX = "cover-catalogue/"
INDEX_KEY = PREFIX + "index.json"
MAX_TAGS = 3
COLUMNS = ("CoverImageID", "CoverImageName", "CoverImageTags")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
INVALIDATION_PATH = "/covers/*"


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


def match_images(entries, images_dir):
    """{CoverImageID: path} for every entry, from DIR/<CoverImageID>.png.
    Exits, naming every problem, when a file is missing or isn't a PNG.
    Files in DIR that the sheet doesn't list are returned as `extra` (they
    are not uploaded: the picker would have no name or tags for them)."""
    sources, problems = {}, []
    for e in entries:
        path = images_dir / f"{e['CoverImageID']}.png"
        if not path.is_file():
            problems.append(f"{e['CoverImageID']}: no {path.name} in {images_dir}")
            continue
        with path.open("rb") as fh:
            if fh.read(len(PNG_SIGNATURE)) != PNG_SIGNATURE:
                problems.append(f"{path.name} is not a PNG (convert it; renaming is not enough)")
                continue
        sources[e["CoverImageID"]] = path
    if problems:
        sys.exit("Image problems:\n  " + "\n  ".join(problems))
    listed = {f"{e['CoverImageID']}.png" for e in entries}
    extra = sorted(p.name for p in images_dir.iterdir() if p.is_file() and p.name not in listed and not p.name.startswith("."))
    return sources, extra


def index_entries(entries):
    """The entries as index.json stores them (docs/database.md 1.27)."""
    return [{k: e[k] for k in ("CoverImageID", "CoverImageName", "CoverImageTags", "key")} for e in entries]


def stage(entries, sources, stage_dir):
    """Write a local copy of the catalogue (the frontend dev fallback).
    `sources` is {CoverImageID: path}."""
    stage_dir.mkdir(parents=True, exist_ok=True)
    for e in entries:
        shutil.copyfile(sources[e["CoverImageID"]], stage_dir / f"{e['CoverImageID']}.png")
    (stage_dir / "index.json").write_text(json.dumps(index_entries(entries), indent=2) + "\n", encoding="utf-8")
    return stage_dir


def upload_each(s3, entries, sources):
    """The real covers: every entry's own file, PUT under its own key."""
    for e in entries:
        path = sources[e["CoverImageID"]]
        s3.put_object(Bucket=BUCKET, Key=e["key"], Body=path.read_bytes(), ContentType="image/png")
        print(f"  put    {e['key']}  ({path.stat().st_size:,} bytes)")


def put_index(s3, entries):
    s3.put_object(
        Bucket=BUCKET, Key=INDEX_KEY,
        Body=(json.dumps(index_entries(entries), indent=2) + "\n").encode("utf-8"),
        ContentType="application/json",
    )
    print(f"  put    {INDEX_KEY}  ({len(entries)} entries)")


def find_distribution(cloudfront):
    """The id of the CloudFront distribution with this bucket as an origin
    (the one serving /covers/*), or None."""
    for page in cloudfront.get_paginator("list_distributions").paginate():
        for dist in (page.get("DistributionList") or {}).get("Items", []):
            origins = (dist.get("Origins") or {}).get("Items", [])
            if any(str(o.get("DomainName", "")).startswith(f"{BUCKET}.s3.") for o in origins):
                return dist["Id"]
    return None


def invalidate(cloudfront, distribution_id):
    """Clear /covers/* at the edge so the new pictures show now, not in a day."""
    got = cloudfront.create_invalidation(
        DistributionId=distribution_id,
        InvalidationBatch={
            "Paths": {"Quantity": 1, "Items": [INVALIDATION_PATH]},
            "CallerReference": f"cover-catalogue-{int(time.time())}",
        },
    )
    print(f"  invalidated {INVALIDATION_PATH} on {distribution_id} ({got['Invalidation']['Id']}, a few minutes to finish)")


def upload(entries, image, content_type, s3=None):
    """One PUT for the bytes, then server-side copies for every other entry."""
    if s3 is None:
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
    put_index(s3, entries)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.strip().splitlines()[0])
    art = parser.add_mutually_exclusive_group(required=True)
    art.add_argument("--images-dir", type=Path, help="the real covers: <CoverImageID>.png for every entry")
    art.add_argument("--image", type=Path, help="one stand-in artwork, copied to every entry")
    parser.add_argument("--metadata", type=Path, help="CSV or .xlsx of CoverImageID, CoverImageName, CoverImageTags")
    parser.add_argument("--count", type=int, default=50, help="placeholder entries when there is no --metadata (default: 50)")
    parser.add_argument("--stage-dir", type=Path, help="also write the catalogue to this local directory")
    parser.add_argument("--write", action="store_true", help="upload to S3 (default: only describe the work)")
    parser.add_argument("--invalidate", action="store_true", help="after --write, clear /covers/* on CloudFront")
    parser.add_argument("--distribution-id", help="the CloudFront distribution to clear (default: the one serving the bucket)")
    args = parser.parse_args(argv)

    if args.images_dir and not args.metadata:
        sys.exit("--images-dir needs --metadata: the sheet gives each cover its name and tags.")

    rows = read_metadata(args.metadata) if args.metadata else placeholder_rows(args.count)
    entries = normalise(rows)
    source = args.metadata.name if args.metadata else f"{args.count} placeholders"

    if args.images_dir:
        if not args.images_dir.is_dir():
            sys.exit(f"No such folder: {args.images_dir}")
        sources, extra = match_images(entries, args.images_dir)
        total = sum(p.stat().st_size for p in sources.values())
        print(f"{len(entries)} covers from {source}, one PNG each from {args.images_dir} ({total:,} bytes)")
        print(f"  {entries[0]['CoverImageID']} … {entries[-1]['CoverImageID']} -> s3://{BUCKET}/{PREFIX}")
        print(f"  {len(entries)} uploads + index.json")
        if extra:
            print(f"  not in the sheet, NOT uploaded: {', '.join(extra)}")
    else:
        if not args.image.is_file():
            sys.exit(f"No such image: {args.image}")
        sources = {e["CoverImageID"]: args.image for e in entries}
        print(f"{len(entries)} covers from {source}, artwork {args.image.name} ({args.image.stat().st_size:,} bytes)")
        print(f"  {entries[0]['CoverImageID']} … {entries[-1]['CoverImageID']} -> s3://{BUCKET}/{PREFIX}")
        copies = len(entries) - 1
        print(f"  1 upload + {copies} server-side cop{'y' if copies == 1 else 'ies'} + index.json")
    if args.invalidate:
        print(f"  then clear {INVALIDATION_PATH} on CloudFront")

    if args.stage_dir:
        print(f"staged to {stage(entries, sources, args.stage_dir)}")

    if not args.write:
        print("\nDry run. Nothing uploaded. Re-run with --write to upload.")
        return 0

    import boto3

    session = boto3.Session(region_name=REGION)
    s3 = session.client("s3")
    print(f"\nUploading to s3://{BUCKET}/{PREFIX}")
    if args.images_dir:
        upload_each(s3, entries, sources)
        put_index(s3, entries)
    else:
        upload(entries, args.image, mimetypes.guess_type(args.image.name)[0] or "image/png", s3)

    if args.invalidate:
        cloudfront = session.client("cloudfront")
        distribution_id = args.distribution_id or find_distribution(cloudfront)
        if not distribution_id:
            sys.exit(f"No CloudFront distribution serves {BUCKET}; pass --distribution-id.")
        invalidate(cloudfront, distribution_id)
    else:
        print(f"CloudFront may serve the old pictures for up to a day: re-run with --invalidate, or clear {INVALIDATION_PATH}.")
    print("Done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
