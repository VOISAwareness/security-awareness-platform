# VShield: move to Vodafone's GitHub and AWS

Timeline and deliverables for moving the code to Vodafone's GitHub, and the
platform from the sandbox AWS account to the Vodafone development AWS account.
Plan dated 10 December 2026. The same content is in
`docs/migration-summary.pdf`, for sharing.

- **3 weeks planned,** if everything goes as expected.
- **Plus 1 contingency week, only if needed:** 4 weeks at most.
- **Go-live in the Vodafone development account on day 13.**

## Timeline

| When | Work |
|---|---|
| Day 1 | Requests to Vodafone teams |
| Days 1–3 | GitHub: two repositories, history, CI checks |
| Days 1–3 | Terraform rehearsal in the sandbox account |
| Days 2–7 | Code: data layer, security, frontend hosting, deploy workflows |
| Days 4–5 | Vodafone AWS account built with Terraform; GitHub connected |
| Days 4–9 | Code: database V3, Entra sign-in, data copy script |
| Day 8 | Rehearsal 1: data copy and end-to-end tests |
| Days 9–10 | Fixes |
| Day 11 | Rehearsal 2: security and rollback tests |
| Days 12–13 | Go/no-go and go-live in the Vodafone account |
| Days 14–15 | Monitoring, fixes, handover |
| Days 16–20 | Contingency week, only if needed |

**Milestones:** Repositories live in Vodafone's GitHub (day 3); Platform built in the Vodafone AWS account (day 5); Live in the Vodafone account (day 13); Handover complete (day 15).

Days are working days; day 1 starts once the plan is approved. Over the
year-end holidays, answers from other teams may be slower.

## What is delivered, week by week

**Week 1: Foundations**

- Requests raised to the Vodafone teams on day 1 (access, allowed services, Entra, DNS, email allow-listing).
- Two repositories created in Vodafone's GitHub, with the full history: backend (with the infrastructure code) and frontend.
- Branch protection and automatic checks (tests, lint, security scans) on every pull request.
- The Terraform rehearsal: the whole platform built from code in the sandbox account, tested, then removed.
- The whole infrastructure built in the Vodafone AWS account with Terraform from CloudShell, and GitHub connected to it with no stored keys.

**Week 2: Build and rehearse**

- Merges to main deploy automatically to the Vodafone account: backend code, frontend, and infrastructure changes after a reviewed plan.
- The application moved onto the new database design (V3), with server-side permissions and an audit log.
- Microsoft Entra sign-in, once the app registration arrives.
- The data copy script, and rehearsal 1 on day 8: a full data copy and the end-to-end tests.

**Week 3: Go live in the Vodafone account**

- Rehearsal 2 on day 11, with the security tests and a rollback test.
- Go/no-go on day 12.
- Go-live on day 13: final data copy, users switched to the Vodafone account.
- Monitoring and fixes on days 14–15.
- Handover: documentation, and the security approval pack to the security team.

**Week 4: Contingency, only if needed**

- Used only if a Vodafone team answers late, a rehearsal finds larger issues, or Terraform isn't allowed and the infrastructure has to be built by hand.

## Delivered at the end of week 3

| Deliverable | What it means |
|---|---|
| Code in Vodafone's GitHub | Two repositories (backend with infrastructure, frontend) with the full history, branch protection and automatic checks on every pull request. |
| Automatic deployment | GitHub Actions deploy the backend and frontend on every merge to main. Infrastructure changes go through a reviewed Terraform plan and an approval step. GitHub signs in to AWS without stored keys. |
| Platform in the Vodafone AWS account | Everything built from Terraform: functions, database, API, website, queues, schedules, monitoring. The code is the record of what exists, and the production account can later be built the same way. |
| Data moved and verified | Copied and converted, with a report checking counts and content before go-live. |
| Security built in | Rate limits, web application firewall, locked-down storage, least-privilege access, server-side permissions, audit log, access logs, and security scans in the pipeline. |
| Database V3 | The agreed new data model, built directly in the Vodafone account. |
| Microsoft Entra sign-in | If the Entra app registration arrives by day 5. If not, it goes live in the contingency week. |
| Documentation | Runbooks and the security approval pack. |

## Needed from Vodafone teams

| By | What |
|---|---|
| Day 2 | Access to Vodafone's GitHub (rights to create the repositories) and to the Vodafone AWS account; the services we use allowed; Terraform allowed in CloudShell |
| Day 5 | Microsoft Entra app registration |
| Day 8 | Domain names, DNS records and certificates |
| Day 10 | Email allow-listing for the test inboxes |

Each late answer moves go-live by about the same number of days; the
contingency week absorbs up to five.

## Not included in this timeline

| Item | When |
|---|---|
| Security review and penetration test | On the security team's schedule, from the pack handed over in week 3 |
| Vodafone production account | About 1–2 weeks after security sign-off, using the same Terraform and pipelines |

## Team

The lead does about 70% of the work (all AWS and infrastructure work, and the critical path); three team members take frontend, testing, and coordination and documentation.

## How the risk is kept low

- **Rehearsed first:** the full build is rehearsed from code in the sandbox
  account before the Vodafone account, and the data copy is rehearsed twice
  before go-live.
- **Nothing is lost:** the sandbox stays untouched for 30 days after go-live,
  so we can switch back at any time; then its data is deleted.
- **No real emails:** the development account only sends to verified test
  inboxes; it never emails employees.
- **Reviewed changes:** every change goes through a pull request with
  automatic checks; infrastructure changes need an approved plan.
- **Fallback:** if Terraform isn't allowed in the Vodafone account, the
  infrastructure is built by hand from a prepared checklist
  (`docs/aws-migration-checklist.md`), using the contingency week.
