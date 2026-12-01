# Insights at scale: pre-computed summaries (phase 1b design)

Scale audit risk **R1**: insights-api rebuilds Insights and the Leaderboard's
Big Picture from **full scans** of five tables (users, campaigns, recipients,
training paths, training assignments). At about 100,000 people and a year of
campaigns (~2.5M recipient rows) one build takes minutes, passes the API's
30-second limit, and at the current 5-minute refresh would cost roughly
$26–51 a day in reads (section 4 states the assumptions). This note sets out
the replacement, in three small PRs.

## 1. What Insights computes today

| Part | Built from | Size today (904 people) | At 100k people |
| --- | --- | --- | --- |
| `items`: one report per sent campaign (counts, rates, timing, per-department) | that campaign's recipient rows | ~140 KB | grows with campaigns, not people (fine) |
| `org`: 24 steps of 30 days (risk tiers, improved/slipped, trained vs untrained cohorts, drivers, training), company-wide and per department | every person's recipient rows (90-day rolling window) and training | ~195 KB | stays small (it is per department) |
| `people.rows`: one row per person (levels, records, training state) | the same | ~510 KB | **~50 MB** |
| `programmes`: each training path over the year | training assignments | < 1 KB | small |
| Big Picture (`/insights/board`): every person with their events and points | the same + points ledger | ~440 KB | **~50 MB** |

Two different problems:

1. **Build cost.** Every build reads every raw row. The fix must stop reading
   raw tables on each build.
2. **Payload size.** `people.rows` and the Big Picture send every person.
   At 100k people that passes Lambda's 6 MB response limit and is far more
   than a browser should filter. Those views must be read in pages.

Why not simple counters: Insights' measures are not additive. A person's
tier looks at their last 90 days as of each step; "improved" compares tiers
between steps; cohorts depend on training state at each step's end; report
times use medians. Counters cannot reproduce these exactly. What can be kept
cheaply up to date is a **compact record per person**, from which today's
exact logic runs unchanged.

## 2. The design

```
recipients ──┐ DynamoDB Streams          insights-summaries table
training  ───┴──────────────▶ summarise ─▶  PERSON#<email>: compact facts
             (only what changed)            CAMPAIGN#<id>:  report + dirty flag
                                                   │
                         every N hours / minutes   ▼
                              insights-builder (scheduled, 900 s)
                              reads the summaries (not raw tables),
                              runs today's build_org / build_people /
                              build_programmes / campaign_report
                                                   │
                                                   ▼
                                S3 (private): insights/latest.json,
                                              board/latest.json
                                                   │
                     insights-api: serves the snapshot (no scans, no builds)
```

**Compact person record** (`PERSON#<email>`, ~0.5–1 KB): name and department,
and for each campaign in the last two years `[campaignIndex, sentAt,
delivered, clickedAt, reportedAt, gaveAt, trainingId]`, plus each training
assignment's few fields (path, source, assigned, started, completed, due,
last attempt, score, attempts). That is exactly what `outcome()` and
`training_view()` produce today, so `build_org` and `build_people` take it
as they are.

**Campaign report** (`CAMPAIGN#<id>`): the stored `campaign_report()` result
and a `dirty` flag. A campaign's report is rebuilt only when its recipient
rows changed (a Query on its own partition, never a scan); finished
campaigns are reused as stored.

**Change feed.** DynamoDB Streams on recipients and training-assignments
trigger a small `insights-summarise` Lambda. For each changed row it updates
that person's compact record (idempotent: keyed by campaign or assignment)
and marks the campaign dirty. Reading a stream from Lambda costs nothing.

**Builder.** A scheduled `insights-builder` Lambda reads the compact person
records (a parallel scan of a small table) and the users table's names and
departments, rebuilds the dirty campaign reports, runs today's functions
unchanged, and writes the result to a private S3 prefix. It runs off the
request path, so the 30 s API limit no longer applies.

**API.** insights-api serves the latest snapshot from S3 (cached in memory,
re-read when it changes). It never scans and never builds. The keep-warm
"rebuild while people are looking" logic (#325) is retired.

**The numbers stay the same.** Same functions, same inputs (compact instead
of raw), so every figure on the page is unchanged. A test builds the seed
company both ways and requires identical output.

## 3. Cadence and freshness (settings)

| Setting | Free default | Production (suggested) | Why |
| --- | --- | --- | --- |
| Full rebuild (org, people, programmes) | every 3 hours | every 1 hour | Matches the SharePoint report pull (below) |
| Campaign reports refresh (dirty only) | every 15 minutes | every 15 minutes | Live campaigns move fastest; cheap (dirty campaigns only) |
| Builder memory | 1536 MB | 3008 MB | The build is CPU-bound Python |

The snapshot carries `asOf`; the page already shows it.

**Where "every 3 hours" comes from.** Reported emails do not reach AWS
directly: the Outlook team's flow writes each report to a SharePoint list,
and phase 2c pulls that list through Microsoft Graph on a schedule. The
product owner set that pull at every 3 hours, with no need for real time
(planning discussion, 30 Nov 2026; recorded in the scale plan's one-pager).
It is not in the repo yet because 2c is not built; it will be the Terraform
setting `report_pull_schedule = "rate(3 hours)"`. Both it and the Insights
cadence are settings, so either can change without code.

## 4. Cost at 100k people (production)

**Assumptions** (so the figures can be rechecked against the real tables):

- Recipient rows average **~1 KB** (keys, email, tracking token, SES message
  id, department, statuses and timestamps); compact person records ~1 KB.
- ~2.5M recipient rows a year (25 campaigns × 100k people); 100k users.
- Scans are eventually consistent (the code's default): **0.5 read units per
  4 KB**. On-demand prices in ap-south-1: about **$0.285 per million read
  units** and **$1.42 per million write units** (1 write unit per 1 KB).

**Today's approach at that size:** one full build reads ~2.5 GB of recipient
rows, about 312,000 read units (~$0.09); every 5 minutes (288 builds) that
is **~$26 a day (~$770 a month)**. If rows average 2 KB, double it: **~$51 a
day (~$1,540 a month)**. (An earlier estimate of $55/day counted full-price
strongly consistent reads; the code's scans are eventually consistent.)

To read the real average row size (read-only):

```
aws dynamodb describe-table --table-name security-awareness-poc-recipients \
  --query 'Table.{items:ItemCount,bytes:TableSizeBytes}' --profile vshield --region ap-south-1
```

(bytes ÷ items; AWS refreshes these figures about every 6 hours.)

| Item | Estimate |
| --- | --- |
| Summarise Lambda writes (one compact-record update per recipient change) | ~$0.18 per 100k-person campaign |
| Full rebuild reads (compact table ~100 MB + users) | ~$0.01 per build; ~$0.25/day hourly, ~$0.08/day every 3 h |
| Campaign refresh reads (dirty campaigns' rows) | ~$0.002 per active campaign per refresh |
| Builder compute (~2–3 min per full build) | inside the free tier every 3 h; ~$3/month hourly |
| S3 snapshot storage and reads | cents |
| **Total** | **roughly $2–10 a month at full scale**, against ~$770–1,540 a month for full scans every 5 minutes |

In the free account at today's size all of this is effectively free.

## 5. The PRs

| PR | What | Change visible to users |
| --- | --- | --- |
| **1b-1** | Builder + S3 snapshot; insights-api serves the snapshot. The builder still reads raw tables (as today), but off the request path and on a schedule. | None (Insights opens instantly every time) |
| **1b-2** | Streams + summarise Lambda + compact records + dirty campaign reports; backfill script; the builder reads summaries instead of raw tables. Equivalence test against today's build. Includes all the Terraform below. | None (same numbers, built at a fraction of the cost) |
| **1b-3** | Paged per-person views: `GET /insights/people` (filters, search, paging) and a paged Big Picture; the snapshot drops `people.rows` and the Big Picture's full people list. Frontend moves to pages. | The people list and Big Picture load page by page |

1b-1 and 1b-2 change no screens. 1b-3 must land before go-live at 100k
people; until then the rehearsal account's payload is small.

**Streams are not enabled on any table today.** 1b-2 includes every piece
needed, in Terraform:

- `stream_enabled = true` with `stream_view_type = "NEW_IMAGE"` on the
  recipients and training-assignments tables (in-place; 0 to destroy);
- `aws_lambda_event_source_mapping` for each stream: starting position
  `LATEST`, a batch size and maximum batching window as settings,
  `bisect_batch_on_function_error`, a retry limit, and an on-failure
  destination (an SQS dead-letter queue) with an alarm on its depth;
- the summarise Lambda's role: `dynamodb:DescribeStream`, `GetRecords`,
  `GetShardIterator`, `ListStreams` on those two streams, and writes to the
  summaries table;
- the Terraform workflow role: event source mappings and the new queue
  (applied from a terminal, as it changes that role).

## 6. Decisions (confirmed by the product owner, 1 Dec 2026)

1. **Cadence (option A):** campaign reports every 15 minutes; the full
   rebuild (trends, departments, people list, programmes) every hour in
   production and every 3 hours in this account. Settings, so they can
   change without code. No "refresh now" button for now.
2. **Big Picture at 100k:** a page of people (search, department filter,
   the viewer's own row always included) plus the aggregate charts, instead
   of everyone at once.

## 7. Risks and rollback

- **Stale snapshot if the builder fails:** an alarm on builder errors and on
  snapshot age (no successful build in 2× the cadence). The API keeps
  serving the last good snapshot.
- **Stream gaps:** a nightly reconcile re-summarises any person whose record
  is older than their newest recipient row (cheap: compares timestamps), and
  the backfill script can rebuild everything.
- **Rollback:** each PR reverts on its own; 1b-1's revert brings back
  build-on-request.
