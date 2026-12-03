"""
Phase 6b: a load run against a deployed API (the free account, or
production), with throwaway test data that sends no email.

  seed     a test campaign (marked isTestCampaign: no points, no training,
           left out of Insights) and an announcement's people (no roll-out
           row: no points, nothing on the Announcements screen), all with
           ids starting LOADTEST- and addresses @loadtest.invalid (a reserved
           domain that can never receive email)
  run      requests at a capped rate for a set time, mixed like a phishing
           campaign's day: the lure page (GET /track), its button (POST
           /track/open), the browser page (POST /track/compromise), and
           announcement acknowledgements (POST /ack). Latency and errors per
           kind are kept.
  verify   once the queue has drained: every press that was answered 200 is
           counted exactly once (events and each person's counts)
  cleanup  deletes everything seed and run made (and their Insights copies);
           safe to run again
  all      the four in order; cleanup runs even if something fails

Each run's ids are kept in loadtest/cloud/.runs/<run>.json, so cleanup can be
run again later. Size it to the account: the free account allows 10 Lambdas
at once, which is about 30-50 requests a second; production's 500 a second
needs its higher limit. Nothing here ever calls email-sender.
"""
import argparse
import json
import random
import statistics
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

RUNS = Path(__file__).resolve().parent / ".runs"
AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) VShield-loadtest"
MIX = {"lure": 40, "open": 30, "compromise": 10, "ack": 20}  # share of requests, %


def boto():
    import boto3
    return boto3


def tables(prefix):
    db = boto().resource("dynamodb")
    return {name: db.Table(f"{prefix}-{name}") for name in
            ("campaigns", "recipients", "events", "insights-summaries")}


def now_iso():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


# --- seed ----------------------------------------------------------------------

def seed(state, people):
    t = tables(state["prefix"])
    run = state["run"]
    campaign_id, announcement_id = f"CMP-LOADTEST-{run}", f"ANN-LOADTEST-{run}"
    t["campaigns"].put_item(Item={
        "campaignId": campaign_id, "status": "SENT", "isTestCampaign": True,
        "campaignTitle": f"LOAD TEST {run} (temporary, deleted when the run ends)",
        "createdAt": now_iso(), "loadTest": run})
    phishing, acks = [], []
    with t["recipients"].batch_writer() as batch:
        for i in range(people):
            token = f"LOADTEST-{run}-p{i}-{uuid.uuid4().hex}"
            rid = f"REC-LOADTEST-{i:05d}"
            batch.put_item(Item={"campaignId": campaign_id, "recipientId": rid, "trackingToken": token,
                                 "recipientEmail": f"person{i}@loadtest.invalid", "recipientName": f"Load Test {i}",
                                 "sendStatus": "SENT", "createdAt": now_iso(), "loadTest": run})
            phishing.append({"recipientId": rid, "token": token})
            token = f"LOADTEST-{run}-a{i}-{uuid.uuid4().hex}"
            rid = f"REC-LOADTEST-A{i:05d}"
            batch.put_item(Item={"campaignId": announcement_id, "recipientId": rid, "trackingToken": token,
                                 "kind": "ANNOUNCEMENT", "recipientEmail": f"reader{i}@loadtest.invalid",
                                 "sendStatus": "SENT", "createdAt": now_iso(), "loadTest": run})
            acks.append({"recipientId": rid, "token": token})
    state.update(campaignId=campaign_id, announcementId=announcement_id, phishing=phishing, acks=acks)
    print(f"seeded {campaign_id} and {announcement_id}: {people} people each")


# --- run -----------------------------------------------------------------------

class Pacer:
    """Hands out start times at most `rate` a second, across threads."""

    def __init__(self, rate):
        self.gap, self.next, self.lock = 1.0 / rate, time.monotonic(), threading.Lock()

    def wait(self):
        with self.lock:
            slot = max(self.next, time.monotonic())
            self.next = slot + self.gap
        delay = slot - time.monotonic()
        if delay > 0:
            time.sleep(delay)


def request(api, kind, token):
    if kind == "lure":
        method, path = "GET", f"/track/{token}"
    elif kind == "open":
        method, path = "POST", f"/track/{token}/open"
    elif kind == "compromise":
        method, path = "POST", f"/track/{token}/compromise"
    else:
        method, path = "POST", f"/ack/{token}"
    url = api.rstrip("/") + urllib.parse.quote(path)
    data = b"" if method == "POST" else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"User-Agent": AGENT, "Content-Type": "application/x-www-form-urlencoded"})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:  # the API under test (a URL given on the command line)
            resp.read()
            status = resp.status
    except urllib.error.HTTPError as e:
        status = e.code
    except (urllib.error.URLError, TimeoutError):
        status = 0
    return status, (time.monotonic() - started) * 1000


def run(state, api, rate, seconds, threads, seed_value):
    rng = random.Random(seed_value)
    pacer = Pacer(rate)
    deadline = time.monotonic() + seconds
    results, lock = [], threading.Lock()
    kinds = [k for k, share in MIX.items() for _ in range(share)]

    def one():
        while time.monotonic() < deadline:
            pacer.wait()
            if time.monotonic() >= deadline:
                return
            with lock:
                kind = rng.choice(kinds)
                person = rng.choice(state["acks"] if kind == "ack" else state["phishing"])
            status, ms = request(api, kind, person["token"])
            with lock:
                results.append({"kind": kind, "recipientId": person["recipientId"], "status": status, "ms": round(ms, 1)})

    print(f"running: {rate}/s for {seconds}s on {threads} threads against {api}")
    with ThreadPoolExecutor(threads) as pool:
        for f in [pool.submit(one) for _ in range(threads)]:
            f.result()
    state["results"] = results
    report_latency(results, seconds)


def pct(values, p):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(p / 100 * (len(ordered) - 1)))] if ordered else 0


def report_latency(results, seconds):
    print(f"  {len(results)} requests in {seconds}s ({len(results) / max(seconds, 1):.1f}/s)")
    by_kind = defaultdict(list)
    for r in results:
        by_kind[r["kind"]].append(r)
    for kind, rows in sorted(by_kind.items()):
        ok = [r["ms"] for r in rows if r["status"] == 200]
        statuses = Counter(r["status"] for r in rows)
        print(f"  {kind:<10} {len(rows):>6} requests  p50 {pct(ok, 50):>6.0f} ms  p95 {pct(ok, 95):>6.0f} ms  "
              f"p99 {pct(ok, 99):>6.0f} ms  median {statistics.median(ok) if ok else 0:>6.0f} ms  statuses {dict(statuses)}")


# --- verify --------------------------------------------------------------------

def query_all(table, campaign_id):
    from boto3.dynamodb.conditions import Key
    items, kwargs = [], {"KeyConditionExpression": Key("campaignId").eq(campaign_id), "ConsistentRead": True}
    while True:
        page = table.query(**kwargs)
        items += page.get("Items", [])
        if "LastEvaluatedKey" not in page:
            return items
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def verify(state, wait_seconds):
    t = tables(state["prefix"])
    ok_results = [r for r in state.get("results", []) if r["status"] == 200]
    want = {kind: Counter(r["recipientId"] for r in ok_results if r["kind"] == kind)
            for kind in ("open", "compromise", "ack")}
    expected_events = sum(want["open"].values()) + sum(want["compromise"].values())
    # the tracking queue applies presses a moment later: wait until the events settle
    deadline, events = time.monotonic() + wait_seconds, []
    while True:
        events = query_all(t["events"], state["campaignId"])
        if len(events) >= expected_events or time.monotonic() > deadline:
            break
        time.sleep(5)
    rows = {r["recipientId"]: r for r in query_all(t["recipients"], state["campaignId"])}
    ack_rows = {r["recipientId"]: r for r in query_all(t["recipients"], state["announcementId"])}
    ack_events = query_all(t["events"], state["announcementId"])
    checks = [
        ("CLICK events = button presses answered 200",
         sum(1 for e in events if e.get("eventType") == "CLICK"), sum(want["open"].values())),
        ("COMPROMISE events = browser pages answered 200",
         sum(1 for e in events if e.get("eventType") == "COMPROMISE"), sum(want["compromise"].values())),
        ("people whose clickCount differs from their presses",
         sum(1 for rid, r in rows.items() if int(r.get("clickCount", 0)) != want["open"].get(rid, 0)), 0),
        ("people whose compromiseCount differs",
         sum(1 for rid, r in rows.items() if int(r.get("compromiseCount", 0)) != want["compromise"].get(rid, 0)), 0),
        ("people who pressed but have no clickedAt",
         sum(1 for rid in set(want["open"]) | set(want["compromise"]) if not rows[rid].get("clickedAt")), 0),
        ("people acknowledged = people who pressed I've read this",
         sum(1 for r in ack_rows.values() if r.get("acknowledged") == "Yes"), len(want["ack"])),
        ("ACKNOWLEDGED events = people who acknowledged",
         sum(1 for e in ack_events if e.get("eventType") == "ACKNOWLEDGED"), len(want["ack"])),
        ("lure pages that recorded anything (should be none)",
         sum(1 for e in events if e.get("eventSource") not in ("LURE_PAGE_BUTTON", "BROWSER_PAGE")), 0),
    ]
    passed = True
    for what, got, expected in checks:
        good = got == expected
        passed &= good
        print(f"  {'PASS' if good else 'FAIL'}  {what}: got {got}, expected {expected}")
    errors = Counter(r["status"] for r in state.get("results", []) if r["status"] != 200)
    if errors:
        print(f"  note: {sum(errors.values())} requests not answered 200 (status: count) {dict(errors)}; "
              "429/503 mean the account's Lambda limit was reached: lower --rate")
    state["verified"] = passed
    return passed


# --- cleanup -------------------------------------------------------------------

def cleanup(state):
    t = tables(state["prefix"])
    removed = Counter()
    for campaign_id in (state.get("campaignId"), state.get("announcementId")):
        if not campaign_id or "LOADTEST" not in campaign_id:
            continue  # never touch anything that isn't a load test's
        for name, key in (("events", "eventId"), ("recipients", "recipientId")):
            items = query_all(t[name], campaign_id)
            with t[name].batch_writer() as batch:
                for item in items:
                    batch.delete_item(Key={"campaignId": campaign_id, key: item[key]})
                    if name == "recipients":
                        # Insights' copy goes when the row goes (its stream); this makes sure
                        try:
                            t["insights-summaries"].delete_item(Key={"k": f"{campaign_id}#{item[key]}"})
                        except Exception as error:  # noqa: BLE001 - the table may not exist in an older account
                            removed[f"summaries not deleted ({type(error).__name__})"] += 1
            removed[name] += len(items)
    if state.get("campaignId") and "LOADTEST" in state["campaignId"]:
        t["campaigns"].delete_item(Key={"campaignId": state["campaignId"]})
        removed["campaigns"] += 1
    print(f"cleaned up: {dict(removed)}")


# --- main ----------------------------------------------------------------------

def save(state):
    RUNS.mkdir(exist_ok=True)
    (RUNS / f"{state['run']}.json").write_text(json.dumps(state))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("step", choices=["seed", "run", "verify", "cleanup", "all"])
    p.add_argument("--api", help="the API's base URL, e.g. https://abc123.execute-api.ap-south-1.amazonaws.com")
    p.add_argument("--prefix", default="security-awareness-poc", help="name_prefix of the account's tables")
    p.add_argument("--run", help="a run id to continue (verify, cleanup); default: a new one")
    p.add_argument("--people", type=int, default=200)
    p.add_argument("--rate", type=float, default=30.0, help="requests a second (free account: 50 at most)")
    p.add_argument("--seconds", type=int, default=60)
    p.add_argument("--threads", type=int, default=40)
    p.add_argument("--wait", type=int, default=120, help="seconds verify waits for the queue to drain")
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--yes", action="store_true", help="confirm the account printed at the start")
    p.add_argument("--local", action="store_true", help="a local stand-in (no account check)")
    args = p.parse_args(argv)

    if not args.local:
        account = boto().client("sts").get_caller_identity()["Account"]
        print(f"AWS account {account}, tables {args.prefix}-*")
        if not args.yes:
            print("Writes throwaway LOADTEST- data to this account (no email). Re-run with --yes to go ahead.")
            return 2
    if args.run:
        state = json.loads((RUNS / f"{args.run}.json").read_text())
    else:
        state = {"run": datetime.now(UTC).strftime("%Y%m%d%H%M%S"), "prefix": args.prefix}
    if args.step in ("run", "all") and not args.api:
        p.error("--api is required to run")

    ok = True
    try:
        if args.step in ("seed", "all"):
            seed(state, args.people)
            save(state)
        if args.step in ("run", "all"):
            run(state, args.api, args.rate, args.seconds, args.threads, args.seed)
            save(state)
        if args.step in ("verify", "all"):
            ok = verify(state, args.wait)
            save(state)
    finally:
        if args.step in ("cleanup", "all"):
            cleanup(state)
            save(state)
    print(f"run {state['run']}: " + ("every check passed" if ok else "FAILED"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
