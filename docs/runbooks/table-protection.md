# Table protection and backups (phase 4a)

Every DynamoDB table in this project has two Terraform settings:

| Variable | Default | What it does | Cost |
| --- | --- | --- | --- |
| `table_deletion_protection` | `true` | A table can't be deleted until protection is turned off first. This applies to the console, the CLI and `terraform destroy` alike. | Free |
| `table_backups` | `false` | Point-in-time recovery: any table can be restored to any second of the last 35 days. | About $0.20 per GB-month |

The free rehearsal account keeps backups off. Production sets
`table_backups = true` in its tfvars (phase 5).

## Restore a table (production, backups on)

A restore always creates a **new** table; it never overwrites the existing one.

1. Pick the moment just before the damage, in UTC.
2. Restore into a new name:

   ```sh
   aws dynamodb restore-table-to-point-in-time \
     --source-table-name <prefix>-campaigns \
     --target-table-name <prefix>-campaigns-restored \
     --restore-date-time 2026-12-02T09:15:00Z
   ```

   A restore does not copy streams, TTL, deletion protection or tags. A
   restored table is for reading rows back from, not for serving the app.
3. Copy the rows you need back into the live table (a small script, or AWS
   Glue for large tables). Then delete the restored copy; it was never under
   deletion protection.

## Delete a table on purpose

Example: retiring a table, or deleting a whole rehearsal environment.

1. Set `table_deletion_protection = false` and apply, or for one table:
   `aws dynamodb update-table --table-name <name> --no-deletion-protection-enabled`.
2. Delete it from Terraform (or with the CLI). The GitHub Actions Terraform
   role can never delete a table, so this is a terminal step.
3. Turn protection back on for the others.
