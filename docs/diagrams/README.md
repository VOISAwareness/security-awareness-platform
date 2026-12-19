# VShield architecture diagrams (V3, production)

Three draw.io files, generated from Python so they stay in step with the system.
Open them in draw.io (desktop, or app.diagrams.net → File → Open from → Device).
Each file has several pages (tabs at the bottom).

| File | Pages | What it shows |
|---|---|---|
| `vshield-hld.drawio` | 1 · Solution architecture | Production as it runs today in Vodafone's AWS account (eu-central-1) and the Microsoft 365 integrations. Solid lines are live; dashed grey items are planned. Numbered flows ① – ⑤ are explained in the side panel. Also shows the security controls and observability. |
| | 2 · Environments & delivery | How a change goes from a pull request, through the sandbox (test environment), to production. Also the guardrails that hold in production. |
| `vshield-database-v3.drawio` | 1 · Data model (UML/ER) | All 27 DynamoDB tables as UML entities, grouped by domain. Shows keys, indexes, streams, expiry and references between tables, the per-campaign points model, and the S3 object store. |
| | 2 · Lifecycle, retention & access | For each kind of data: what it is, who writes it, how it changes, how long it is kept, and what is never stored. |
| `vshield-data-flows.drawio` | 1 – 8 | UML sequence diagrams: authoring, the campaign's own points and approval; sending; engagement (click, landing page, training); reporting (Outlook → Power Automate → SharePoint → Graph → report-pull); points and Insights; recipient lists and content ingest; announcements; identity (today and planned Entra ID). |
| | 9 · Campaign states | The campaign lifecycle as a UML state machine, including when its points can be changed. |

They replace `docs/AwarenessHLD.png` and `docs/architecture.png`, which show an earlier design (VPC, Glue, data lake, Athena, BI layer). None of that exists in production. They also replace `docs/database-v2-diagram.*` (V2: 24 tables with drafts tables).

## Changing them

```bash
python3 docs/diagrams/build.py
```

Edit `hld.py`, `database.py` or `flows.py` (layout and content), run the script, and commit the `.drawio` files together with the change. Don't hand-edit the XML: the next build overwrites it. Small visual nudges made in draw.io are lost on the next build, so make them in the Python instead.

Sources of truth: `infra/cloudformation/templates/*.yaml` (resources, keys, indexes, routes, permissions), `docs/database-v3.md` (the data model), and the Lambda code in `backend/`.

## Status of the planned items (for review)

| Item | Status |
|---|---|
| Reporting through Outlook → SharePoint → Graph (`report-pull`) | Code built and tested; switched off in production (`ReportPullEnabled=false`) until the SharePoint list and the Entra app registration details are set. |
| Entra ID single sign-on, JWT authorizer, app roles | Planned. Until then the app is behind one shared sign-in at CloudFront: only its SHA-256 is deployed, as a NoEcho parameter. The sign-in screen's user picker is allowed only behind that gate (CloudFormation `Rules`). |
| Company IP allow-list; email links through CloudFront; default execute-api endpoint disabled | Planned ("Option A"). |
| People directory from Entra ID (Graph) | Planned. Today: CSV uploads and test people. |
| API stage throttling and access logs | Not configured yet; recommended hardening. |
| `reference-api` DynamoDB permissions | Its role may use every table in the account (`table/*`), because it serves most screens. Recommended hardening: narrow it to the named tables it uses. |
| Custom domain + ACM certificate for the app | Planned; today the default `*.cloudfront.net` address. |
