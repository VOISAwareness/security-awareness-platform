# SharePoint report pull (phase 2c)

When someone reports one of our phishing emails in Outlook, the Outlook
team's flow writes a row to a SharePoint list. `report-pull`
(`backend/report-pull`, `infra/terraform/report_pull.tf`) reads that list
through Microsoft Graph every 3 hours and marks the person as having
reported it (`reportedAt` on their recipient row, plus one `REPORT` event,
which earns the "Reported" points).

It is deployed **switched off**, with `PLACEHOLDER` for every SharePoint
setting. A run before it is configured only logs `report-pull is not
configured yet`.

## What we need from the SharePoint / Entra teams

1. **The site and the list**: the Graph site id (`host,site-guid,web-guid`,
   from `GET /sites/{host}:/sites/{path}`) and the list's id (a guid).
2. **The column holding the reported email's `Message-ID` header**, and its
   *internal* name (what Graph returns under `fields`). It must be the
   original email's header, unchanged, for example
   `<0109019a...-000000@ap-south-1.amazonses.com>`. That's how a report
   is matched to the person it was sent to.
3. **When it was reported**: the column for that, or confirmation that the
   flow writes the row at once (then the built-in `Created` column is used).
4. **An index on the `Modified` column.** report-pull reads only the rows
   changed since its last run. Without the index, a list over 5,000 rows
   refuses the query.
5. **An app registration** in their Entra tenant for report-pull:
   - Microsoft Graph **application** permission `Sites.Selected`, with admin
     consent, granted **read** on this one site only.
   - A client secret, handed over securely (never by email or chat), plus
     its expiry date.
   - The tenant id and the app's client id.

Nothing typed into the report is read. Only the message id and times are
read, and only ids and times are stored.

## Switching it on

1. Store the client secret, so it never sits in git or in Terraform state:

   ```sh
   AWS_PROFILE=vshield aws ssm put-parameter --type SecureString \
     --name /security-awareness/sharepoint/report-pull-client-secret \
     --value '<secret>'
   ```

   (Add `--overwrite` when rotating it.)
2. In the environment's tfvars, fill in `report_pull_sharepoint` (tenant_id,
   client_id, site_id, list_id, message_id_field and, if they differ,
   reported_at_field / modified_field) and set `report_pull_enabled = true`.
3. Run `terraform plan`, check it shows `0 to destroy`, then apply.
4. Run it once by hand and read its log:
   `aws lambda invoke --function-name security-awareness-poc-report-pull out.json`.
   The log line `reports pulled` gives the counts: read, matched, new,
   unmatched (real phishing, or announcements) and noMessageId.

The first run reads the last 30 days (`FIRST_RUN_DAYS`). After that, each run
starts from where the last one finished, minus an hour of overlap. A report
read twice still counts only once.

## Where things are

- Watermark: settings table, `settingId = report-pull#state` (`since`,
  `lastRunAt`, `lastCounts`). To read everything again, delete that row.
- Audit copy of each run: assets bucket, `report-pull/YYYY/MM/DD/HHMMSS.jsonl`.
- Matching: recipients table index `sesMessageId-index`.
- A failed run leaves the watermark where it was, and the account-wide
  lambda-errors alarm reports it.
