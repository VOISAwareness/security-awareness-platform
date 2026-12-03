# Load tests (phase 6)

Two layers, as planned in the scale work:

| Layer | Proves | Where |
| --- | --- | --- |
| **6a: concurrency proof** (this folder, `local/`) | Nothing is lost and nothing is counted twice when many copies of the code run at once | This machine or CI, against DynamoDB Local. No AWS. |
| **6b: AWS run** (`cloud/`) | Latency, errors and throttling through the real API Gateway, Lambda and queue; every press still counted once | A deployed account. The free account allows 10 Lambdas at once (about 30-50 requests a second); the 500 requests a second target is proven in Vodafone's account. |

## 6a: the concurrency proof

`local/harness.py` runs the **real Lambda code** (`backend/tracking`,
`backend/email-sender`) in many separate processes at once, one per "Lambda
copy", against **DynamoDB Local**. DynamoDB Local is Amazon's own local
DynamoDB, with real conditional writes, which every "only once" in this
code relies on.

It makes things as awkward as production does:
- people press buttons several times;
- queue messages arrive twice, out of order, and both copies of a duplicate
  run at the same moment;
- SES throttles a share of the emails;
- the send fan-out runs twice.

Then it checks the results:

| Scenario | Path | Checks |
| --- | --- | --- |
| clicks | POST /track/{token}/open and /compromise -> tracking queue -> tracking-worker | One event per press; each person's counts match their presses; every clicker has `clickedAt`; every clicker gets the training, and only once |
| acks | POST /ack/{token}, 1-3 presses per person | Each person acknowledged once; one event each; the roll-out's count equals the people |
| sends | POST /campaigns/{id}/send -> fan-out -> send-worker | A second send is refused; everyone emailed exactly once; campaign SENT with the right count; every row SENT |

SQS, SES and Lambda-to-Lambda calls are stand-ins that keep what they were
given in DynamoDB Local. **Nothing leaves the machine and no email is sent.**

### Run it

```sh
loadtest/local/run_local.sh                     # 300 people per scenario, 16 copies at once
loadtest/local/run_local.sh --people 1000 --processes 32 --seed 3
loadtest/local/run_local.sh --only sends --send-rate 0.5
```

You need Java 17+, Maven and Python with `boto3`. The first run fetches
DynamoDB Local from Maven Central into `local/.dynamodb-local/` (ignored by
git). If you already run a DynamoDB Local, call
`python3 loadtest/local/harness.py --endpoint http://localhost:8000`
instead.

The exit code is 0 only when every check passes. Each line says what was
expected and what happened.

The **Load test (local)** workflow runs it on every pull request that
touches `backend/tracking`, `backend/email-sender` or this folder, and on
demand (Actions -> Load test (local) -> Run workflow, with a people count).

### What it has found so far

The first runs found two races that unit tests can't see, both fixed in
`backend/tracking`:
- **Training assigned twice:** 4 of 150 people, when two presses by one
  person were handled at the same moment.
- **A press counted twice:** about 1 run in 6, when a redelivered press
  arrived after a later one.

The send path had already been made safe by its per-person claim; the
harness confirms nobody is emailed twice even when two copies of a chunk
run at the same moment.

### Limits

- Throughput here is that of one machine and DynamoDB Local, not AWS. The
  numbers it prints (presses, deliveries, rounds) describe the test, not
  production latency.
- API Gateway and the Lambda runtime are not in the loop: the handlers are
  called with API Gateway's event shape directly.

## 6b: the AWS run

`cloud/cloud_run.py` sends real requests to a deployed API. It uses throwaway
test data that **sends no email**, then checks the results and deletes the
data again.

| Step | What it does |
| --- | --- |
| `seed` | Writes a test campaign and an announcement's people, all marked as load-test data (details below) |
| `run` | Sends requests at a capped rate for a set time, mixed like a campaign day. 40% open the phishing link (lure page), 30% press its button, 10% submit the browser page, 20% acknowledge an announcement. It prints the median, 95th and 99th percentile latency, and the status codes, per request type |
| `verify` | Waits for the tracking queue to drain, then checks that every press answered 200 was counted exactly once (events, each person's counts, `clickedAt`, acknowledgements) and that opening the link recorded nothing |
| `cleanup` | Deletes everything `seed` and `run` made, including Insights' copies. Safe to run again |
| `all` | The four in order. `cleanup` runs even if something fails |

How the test data stays harmless:
- The campaign is marked as a test (`isTestCampaign`), so it scores no
  points, assigns no training, and is left out of Insights.
- The announcement's people have no roll-out row, so they score nothing and
  nothing appears on the Announcements screen.
- Every id starts with `LOADTEST-`, and every address ends `@loadtest.invalid`,
  a reserved domain that can never receive email. Cleanup only ever deletes
  ids that contain `LOADTEST`.
- email-sender is never called.
- The test campaign shows in the campaign list, labelled "LOAD TEST
  (temporary)", for the few minutes of the run.

### Run it (free account)

```sh
aws sso login --sso-session vshield-sso
export AWS_PROFILE=vshield AWS_REGION=ap-south-1
python3 loadtest/cloud/cloud_run.py all \
  --api https://1ldu4adn0l.execute-api.ap-south-1.amazonaws.com \
  --rate 30 --seconds 120 --people 200
```

The first call prints the AWS account and stops. Add `--yes` once it's the
right one.

Each run's ids are kept in `cloud/.runs/<run>.json` (ignored by git). If a run
is interrupted, finish the cleanup with
`python3 loadtest/cloud/cloud_run.py cleanup --run <run> --yes`.

Sizing:
- **Free account:** keep `--rate` at 50 or below. Above that, the
  10-Lambda limit answers 429/503, and `verify` notes it.
- **Production:** raise `--rate` toward 500 a second, with `--threads`
  around rate × 0.3, once its Lambda limit is 1,000 or more. Use
  `--prefix vshield-prod` (or that account's `name_prefix`) and its API URL.

Watch the CloudWatch dashboard (phase 0c) during a run: Lambda concurrency,
throttles, API latency and the tracking queue's age.

The script was tested end to end against the real tracking code and
DynamoDB Local behind a local stand-in API: the rate held at 40 a second,
every check passed, and cleanup left no rows.
