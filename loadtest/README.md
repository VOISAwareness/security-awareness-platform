# Load tests (phase 6)

Two layers, as planned in the scale work:

| Layer | Proves | Where |
| --- | --- | --- |
| **6a: concurrency proof** (this folder, `local/`) | Nothing is lost and nothing is counted twice when many copies of the code run at once | This machine or CI, against DynamoDB Local. No AWS. |
| **6b: throughput run** (later) | Latency and error rates at real request rates | An AWS account with enough Lambda concurrency. The free account allows 10 at once, so the 500 requests a second target is proven in Vodafone's account. |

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
