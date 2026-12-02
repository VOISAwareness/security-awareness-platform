# Undo a bad release (phase 4b)

Each Terraform-deployed Lambda publishes a numbered **version** whenever its
code or settings change. A **`live` alias** points at the newest version, and
everything that calls the function calls `live`: the API, the schedules, the
queue and stream triggers, and the functions that start one another. So
undoing a release means pointing `live` back at an earlier version. It takes
seconds and needs no deploy.

## Roll back one function

```sh
export AWS_PROFILE=vshield
FN=security-awareness-poc-reference-api

# the versions, newest last, and where live points now
aws lambda list-versions-by-function --function-name $FN \
  --query 'Versions[?Version!=`$LATEST`].[Version,LastModified,Description]' --output table
aws lambda get-alias --function-name $FN --name live

# point live at the version before
aws lambda update-alias --function-name $FN --name live --function-version <N>
```

The change takes effect for the next request.

## Then fix forward

The next `terraform apply` points `live` at the newest version again. Merge
the fix, or the revert of the bad PR, before anyone applies. If an apply has to
happen first, roll back again afterwards.

## What it covers

| Covered | Functions |
| --- | --- |
| Yes | reference-api, campaigns-api, insights-api, insights-builder, insights-summarise, points-engine, recipient-ingest, package-extract, announcement-sender, campaign-scheduler, report-pull, send-worker, tracking-worker |
| Not yet (4b-2, with the deploy workflow) | approval, campaign-reader, email-sender, report-event, tracking |
| No | announcement-feedback: SES feedback arrives through an SNS subscription that would have to be recreated to call an alias. Roll it back by reverting and applying. |

A version holds code **and** settings (environment, memory, timeout), so a
rollback also restores the settings of that time. It does not undo changes to
tables, queues, routes or permissions; those are reverted in Terraform.

## Old versions

Versions are kept, about one per change. They count towards Lambda's 75 GB
code storage, and each package here is a few hundred KB, so years of releases
fit. Delete old ones (`aws lambda delete-function --function-name $FN
--qualifier <N>`) only if that ever becomes a concern. Never delete the one
`live` points at.
