# Database V2: the intended data model

**What this document is for.** It describes the data model we intend to
migrate to: one table per kind of record, with send, outcome and per-user data
kept apart. It also records why each choice was made, so the team can build the
migration from this file alone. It covers the **operational application data**
only, meaning what the running app reads and writes.

| | |
|---|---|
| Status | **Design, agreed 3–4 Dec 2026. Not built.** |
| Replaces | the free-tier layout described in `docs/database.md` (what exists today) |
| Store count | **24 DynamoDB tables** and **13 S3 folders** |
| Starting point | early draft JSONs: first thoughts on the data, not a source of truth. This document is the design; where they differ, this document wins. [Appendix A](#appendix-a-from-the-early-drafts-to-v2) shows how their fields were carried over. |
| Out of scope | semi-operational stores (`settings`, `notification-reads`), AD security groups for access control, the event and audit trail, and reporting data. They stay as they are and are named here only where V2 depends on them. |

> **Count note.** We first listed 24 tables and added `training-paths` (25).
> Merging `campaign-outcome-click` and `campaign-outcome-report` into a single
> `campaign-outcome` brings the total back to **24**.

![Database V2: every DynamoDB table beside the S3 folder it uses, grouped by domain](database-v2-diagram.png)

*The diagram is generated: edit `docs/database-v2-diagram.py`, run
`python3 docs/database-v2-diagram.py` to rebuild `database-v2-diagram.drawio`,
then export the PNG from draw.io (Appearance: Light).*

---

## 0. Conventions

### 0.1 Names and types

- Tables are named `<name_prefix>-<table>`, for example
  `security-awareness-poc-campaigns`. Terraform owns every table and the bucket
  (AGENTS.md §2).
- **Column names are camelCase.** Any name with `/`, `%`, `(` or a space
  (`Approved/RejectedBy`, `HookRate%`, `Thumbnail(CoverImage)`) is renamed. The
  original name is shown next to each column.
- **Types** are DynamoDB types: `S` string, `N` number, `BOOL` true/false,
  `M` map, `L` list, `B` binary.
- **PK** = partition key, **SK** = sort key, **GSI** = global secondary index.
  Only key attributes are enforced by DynamoDB; the application writes the
  rest. Columns that don't apply to a row's state are left out of that row, not
  stored as `"NA"` or `"None"`.
- Examples use the seeded demo company (`*.vshield-demo.example` addresses),
  never real people.

### 0.2 IDs

Every ID comes from an **atomic counter** (an `UpdateItem ADD` on one row per
prefix, `counter#<prefix>` in the existing `settings` table), so no two records
can get the same ID. All counters have 5 digits. People have no ID of their
own: their email is their key.

| Record | Format | Example | In the early drafts |
|---|---|---|---|
| Scenario | `SC-00000` | `SC-00001` | `SC-001` |
| Campaign | `CMP-00000` | `CMP-00001` | `CAMP-001` |
| Announcement template | `ANT-00000` | `ANT-00001` | `ANC-001` (old files used `ANC-` for templates) |
| Announcement roll-out | `ANC-00000` | `ANC-00001` | none |
| Training path | `TP-00000` | `TP-00001` | `TP-00001`, `TP-001`, `TP-000015` |
| SCORM package | `SP-00000` | `SP-00001` | none |
| Training video | `TV-00000` | `TV-00001` | same |
| Training certificate | `TC-00000` | `TC-00001` | same |
| Training quiz | `TQ-00000` | `TQ-00001` | same |
| Landing page | `LP-00000` | `LP-00001` | `LP-001` |
| User list | `UL-00000` | `UL-00001` | same |
| Sender identity | `SID-00000` | `SID-00001` | `em-001` |
| Cover image | `CovImg-00000` | `CovImg-00001` | `CovImg-001.png` (a file name) |

- **A draft takes its real ID the moment the author presses Create new.** A
  new scenario's draft is `SC-00025` from the first save, and it keeps
  `SC-00025` when it is published. There is no separate draft ID and nothing
  to renumber at publish. Drafts that are abandoned leave gaps in the numbers;
  an ID is never reused.
- **A person's key is their lower-cased email.** The email is unique, so it is
  the key everywhere. There is no user ID (the old `VSLD-000001` is dropped).

### 0.3 Values

- **Dates and times** are ISO 8601 in UTC, for example `2026-08-10T09:00:00Z`.
  The old files mixed six formats (`11/01/2026 09:00 AM`, `14/08/2026`,
  `2-Jan-26`, `17th July 2026`, `02-Mar-2026`, `… BST`); all become this. Where
  the author's local time matters, a separate `timeZone` column holds the
  zone (`Europe/London`).
- **Yes/No outcomes** are stored as upper-case enums: `YES`, `NO`, and where a
  third state exists `NOT_YET` or `NOT_APPLICABLE`. Plain on/off settings
  (`isTestCampaign`) are `BOOL`.
- **Statuses** are upper-case enums (`ONGOING`, `ON_HOLD`).
- **Numbers are numbers.** `"0"`, `"0%"` and `"10 days"` become `0`, `0` and a
  date the screen counts down to.
- **Placeholders** in subjects, bodies and certificates all use one style:
  `@UserName`. The old `{{userName}}` in certificates becomes `@UserName`.

### 0.4 Standard fields: no record without who and when

The early draft JSONs carried `CreatedBy`, `LastModified` and similar fields on only some
files. V2 puts the same set on every table, so no record is ever missing who
changed it or when. Each table states which blocks it carries.

**Block A: audit (every table, no exceptions)**

| Column | Type | Example | Purpose |
|---|---|---|---|
| `createdAt` | S | `2026-09-28T16:20:00Z` | When the row was first written |
| `createdBy` | S | `sarah.jenkins@vshield-demo.example`, or `system:email-sender` | Who or which Lambda wrote it |
| `modifiedAt` | S | `2026-09-28T16:20:00Z` | Last change |
| `modifiedBy` | S | `uma.verma@vshield-demo.example` | Who made the last change |
| `version` | N | `3` | Optimistic lock. A write succeeds only if `version` still matches what the writer read, so two people can't overwrite each other |
| `schemaVersion` | N | `2` | Which version of this document the row follows (V2 = `2`), so migrations can find old rows |

> `modifiedBy` and `modifiedAt` hold only the **last** change. The full history
> (who changed what, every time) belongs in the event and audit trail, which is
> outside this document.

**Block D: soft delete (records other records point at)**

| Column | Type | Example | Purpose |
|---|---|---|---|
| `isDeleted` | BOOL | `false` | Deleted rows are hidden, never erased, so an old campaign never points at a missing scenario |
| `deletedAt` | S | `2026-11-01T10:00:00Z` | |
| `deletedBy` | S | `uma.verma@vshield-demo.example` | |

**Block P: approval lifecycle (campaigns and announcement roll-outs)**

This replaces the old overlapping fields: `Approver` and `Approved/RejectedBy`
(one is who is *asked*, the other is who *decided*), plus `NotificationMessage`,
which held both approver comments and notifications.

| Column | Type | Example | Was |
|---|---|---|---|
| `submittedBy` | S | `sarah.jenkins@vshield-demo.example` | none |
| `submittedAt` | S | `2026-10-01T11:30:00Z` | none |
| `submissionComment` | S | `Q2 SSO wave, finance only.` | none |
| `assignedApprover` | S | `uma.verma@vshield-demo.example` | `Approver` |
| `decision` | S | `APPROVED` / `REJECTED` | implied by `CampaignStatus` |
| `decidedBy` | S | `uma.verma@vshield-demo.example` | `Approved/RejectedBy` |
| `decidedAt` | S | `2026-10-02T15:45:12Z` | none |
| `decisionComment` | S | `Looks solid. Verified the template against the brand kit.` | `NotificationMessage` (when it is an approver comment) |
| `notifiedBy` | S | `uma.verma@vshield-demo.example` | `NotifiedBy` |
| `notifiedAt` | S | `2026-10-02T16:00:00Z` | none |
| `notificationMessage` | S | `Please change the sender name before resubmitting.` | `NotificationMessage` (when it is a notification) |
| `cancelledBy` | S | `mary.james@vshield-demo.example` | `CancelledBy` |
| `cancelledAt` | S | `2026-10-01T18:15:20Z` | `CancelledDate` |
| `cancelReason` | S | `Clashed with the VPN maintenance window.` | `ReasonForCancel` |

### 0.5 A drafts table has the same shape as its main table

The five drafts tables (`scenarios-drafts`, `landing-page-catalogue-drafts`,
`campaigns-drafts`, `announcement-templates-drafts`,
`announcement-rollout-drafts`) hold records that are not published yet. They
stay **separate tables** for readability, and each one has **exactly the
columns of its main table**, with the same names, types and key:

- **Same key, same ID.** `scenarios-drafts` is keyed on `scenarioId`, like
  `scenarios`, and the draft holds the ID it will be published under (§0.2).
- **Every column is optional** while it is a draft. Required columns are
  checked when the draft is published or submitted, not when it is saved.
- **Publishing is a straight copy.** One DynamoDB transaction writes the row to
  the main table and deletes it from the drafts table, so a record is never in
  both as a new record, and never in neither.
- **A draft belongs to the person who made it.** Only they see it in their
  "My drafts" space, until they publish or submit it.
- **Published scenarios and announcement templates are never edited, only
  cloned.** Clone takes a **new** ID from the counter (`SC-00031`), copies the
  published row's columns into a new draft owned by the person who cloned it,
  and sets `copyOf` to the original ID. The original never changes, so every
  campaign or roll-out that used it still points at exactly what it used.
  The clone is an independent record from then on: publishing it adds a new
  scenario or template, it doesn't replace the original.
- **Landing pages** keep an edit option for now: editing copies the published
  row into the drafts table under the same ID, the published row stays live
  until the edit is published, and there is one draft per landing page at a
  time.
- **Block A** (§0.4) works as on any table. `version` stops two open tabs from
  overwriting each other, and `modifiedAt` is the last autosave. Blocks D and
  P are not used on a draft: a draft is deleted outright, and approval starts
  only when it is submitted.

The only column a draft has that its main table doesn't:

| Column | Type | Example | Purpose |
|---|---|---|---|
| `activeStep` | S | `emailDetails` | Which wizard step or tab to reopen on |

Each drafts table has one extra index, GSI `createdBy-modifiedAt-index`
(`createdBy` + `modifiedAt`), for the "My drafts" screen.

### 0.6 Media lives in S3, rows hold only keys

- **Draft and published media share one folder per entity**, for example
  `scenario-media/`. Each object carries an S3 tag `mediaState=draft` or
  `mediaState=published`. Publishing changes only the tag, never the key, so no
  links break. The cleanup rule for orphaned drafts comes later.
- **Key pattern:** `<folder>/<record ID>/<uuid>-<file name>`. A draft already
  has its real ID (§0.2), so its pictures never move.
- **Covers are never uploaded.** Every cover or thumbnail is a `coverImageId`
  pointing into `cover-image-catalogue/`: scenarios, announcement templates and
  roll-outs, training paths, videos, quizzes, certificates and packages. There
  are no per-entity cover folders.
- **A clone copies its pictures** into its own folder
  (`scenario-media/<new SC-id>/`), so the clone and the original never share
  a picture and deleting one can't break the other.
- **In-body pictures** (a logo or banner placed in an email or browser page)
  are uploads and do live in the entity's media folder. Recipients' mail
  clients load them, so they are served through CloudFront.
- **A campaign or roll-out freezes its content at launch.** Its body is copied
  from the scenario or template, the pictures that body uses are copied into
  `campaign-media/` or `announcement-rollout-media/`, and the body's links are
  rewritten to point at the copies. Published scenarios and templates can't
  be edited anyway (§0.5), but the author can change the body inside the
  campaign before launch, and a scenario can still be deleted; the frozen copy
  means neither can change an email that was already sent. This is the **one
  deliberate copy** in the model (clones aside); `scenarioId` or `templateId` records where it
  came from.

### 0.7 Look things up, don't copy them

- A record holds the **ID** of anything it points at, never that record's
  name, status or details. Screens read the name with a lookup.
- **Counts are never typed in by hand.** `TotalEmailIDsCount`,
  `NumberofTimesUsed`, `usageCount`, `UsedTime`, `announcementAcknowledged: 50`
  and the user's `HookRate%` are all computed from the rows they summarise.
  Where a screen needs one fast, it is stored as a **cache**: marked *cache* in
  the tables below, rebuildable at any time from the source named next to it,
  and never trusted over that source.
- **One status flag is written in two places on purpose:** `trained` and
  `evaluated` on the outcome rows mirror the person's `training-assignments`
  row. They are written in the same transaction, never separately (§1.7).

---

# 1. Operational application data

## 1.0 Overview

### DynamoDB tables (24)

| # | Table | One row is | Key | Points at | S3 folder beside it |
|---|---|---|---|---|---|
| **Scenarios & landing pages** | | | | | |
| 1 | `scenarios-drafts` | an unfinished scenario | `scenarioId` | scenarios | `scenario-media` |
| 2 | `scenarios` | a reusable phishing lure (email + browser page) | `scenarioId` | landing page, path, sender, cover | `scenario-media` |
| 3 | `landing-page-catalogue-drafts` | an unfinished landing page | `landingPageId` | landing pages | `landing-page-media` |
| 4 | `landing-page-catalogue` | the page shown after a person is caught | `landingPageId` | none | `landing-page-media` |
| **Campaigns** | | | | | |
| 5 | `campaigns-drafts` | an unfinished campaign | `campaignId` | campaigns | `campaign-media` |
| 6 | `campaigns` | one phishing simulation | `campaignId` | scenario, landing page, path, user list, sender | `campaign-media` |
| 7 | `campaign-outcome` | one recipient in one campaign | `campaignId` + `recipientEmail` | campaign, user | `campaign-outcome-report-csv` |
| **Announcements** | | | | | |
| 8 | `announcement-templates-drafts` | an unfinished template | `templateId` | templates | `announcement-template-media` |
| 9 | `announcement-templates` | a reusable real communication | `templateId` | sender, cover | `announcement-template-media` |
| 10 | `announcement-rollout-drafts` | an unfinished roll-out | `rolloutId` | roll-outs | `announcement-rollout-media` |
| 11 | `announcement-rollout` | one sending of an announcement | `rolloutId` | template, path, user list, sender | `announcement-rollout-media` |
| 12 | `announcement-outcome` | one recipient in one roll-out | `rolloutId` + `recipientEmail` | roll-out, user | none |
| **Training** | | | | | |
| 13 | `training-paths` | a course: an ordered set of IDs | `trainingPathId` | videos, packages, quizzes, certificate, cover | none |
| 14 | `training-videos` | one video | `trainingVideoId` | cover | `training-videos` |
| 15 | `training-packages` | one SCORM / HTML5 course | `packageId` | cover | `scorm-packages` |
| 16 | `training-quizzes` | one quiz with its questions | `trainingQuizId` | cover | none |
| 17 | `training-certificates` | one certificate template (HTML) | `trainingCertificateId` | cover | `certificate-media` |
| 18 | `training-assignments` | one person's attempt at one path | `userEmail` + `assignmentId` | user, path, campaign or roll-out | none |
| **People & audiences** | | | | | |
| 19 | `master-user-database` | one person, whatever their role | `userEmail` | badge, achievements | `user-badges`, `user-achievements` |
| 20 | `userlists-data` | one recipient list | `userListId` | none | `userlists-csv` |
| 21 | `userlists-recipient-wise` | one person on one list | `userListId` + `email` | list, user | none |
| 22 | `sender-identities` | one allowed "from" address | `senderIdentityId` | none | none |
| **Gamification** | | | | | |
| 23 | `gamification-rules` | the point values for one campaign, one roll-out, or the default | `scopeId` | campaign or roll-out | none |
| 24 | `points-ledger` | one points award to one person | `userEmail` + `entryId` | user, campaign or roll-out | none |

### S3 folders (13)

One bucket. Every folder is private, encrypted (AES256), and reached only by
presigned URL or through CloudFront.

| # | Folder | Key pattern | Holds | Beside table |
|---|---|---|---|---|
| 1 | `scenario-media/` | `<SC-id>/<uuid>-<file>` | Pictures inside scenario emails and browser pages | `scenarios` |
| 2 | `landing-page-media/` | `<LP-id>/<uuid>-<file>` | Pictures inside landing pages | `landing-page-catalogue` |
| 3 | `campaign-media/` | `<CMP-id>/<uuid>-<file>` | Pictures in a campaign's frozen email and page | `campaigns` |
| 4 | `campaign-outcome-report-csv/` | `<CMP-id>/<yyyymmddThhmmssZ>.csv` | Each SharePoint export of reported emails, kept unchanged as the audit copy | `campaign-outcome` |
| 5 | `announcement-template-media/` | `<ANT-id>/<uuid>-<file>` | Pictures inside templates | `announcement-templates` |
| 6 | `announcement-rollout-media/` | `<ANC-id>/<uuid>-<file>` | Pictures in a roll-out's frozen email | `announcement-rollout` |
| 7 | `training-videos/` | `<TV-id>/<file>.mp4` | Video files | `training-videos` |
| 8 | `scorm-packages/` | `<SP-id>/package.zip`, `<SP-id>/content/<path in zip>` | The uploaded zip and its unpacked course | `training-packages` |
| 9 | `certificate-media/` | `<TC-id>/<uuid>-<file>` | Logos, signatures and backgrounds used by certificate HTML | `training-certificates` |
| 10 | `cover-image-catalogue/` | `<CovImg-id>.png` + `index.json` | The curated cover images and their index | none (see §1.25) |
| 11 | `userlists-csv/` | `<UL-id>/<yyyymmddThhmmssZ>.csv` | Every uploaded or synced member file, kept as the audit copy | `userlists-data` |
| 12 | `user-badges/` | `<badgeId>.png` | Badge artwork (`Level1` … `Level4`) | `master-user-database` |
| 13 | `user-achievements/` | `<achievementId>.png` | Achievement artwork | `master-user-database` |

---

## A. Scenarios & landing pages

### 1.1 `scenarios-drafts`

A scenario not yet published. Same columns and key as §1.2 (see §0.5), plus
`activeStep`. Its pictures go to `scenario-media/<SC-id>/`.
**Early draft:** none.

### 1.2 `scenarios`: reusable phishing lures

A ready-to-use lure: the email, the browser page a click opens, and which
landing page and training path follow. Campaigns start from one.

PK `scenarioId` · **Early draft:** `ScenariosData.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `scenarioId` **PK** | S | `SC-00001` | `scenarioId` (`SC-001`) |
| `scenarioName` | S | `Immediate Password Verification Required` | `scenarioName` |
| `description` | S | `High-urgency simulated IT credential verification prompt…` | `description` |
| `campaignType` | S | `CREDENTIAL_THEFT` (`CREDENTIAL_THEFT｜HELPDESK_IMPERSONATION｜DATA_ENTRY｜CLICK`) | `campaignType` |
| `targetAudience` | S | `All Employees` | `targetAudience` |
| `motivator` | S | `Urgency / Fear / Security` | `motivator` |
| `difficulty` | S | `LOW` (`LOW｜MEDIUM｜HIGH`) | `difficulty` |
| `senderIdentityId` | S | `SID-00001` → §1.22 | `senderEmailId` (the address is looked up) |
| `senderName` | S | `Password Notification` | `senderName`: the display name chosen for this lure; it can differ per lure for the same address |
| `emailSubject` | S | `@UserName, your account password has expired` | `emailSubject` |
| `emailBodyHtml` | S | `<!DOCTYPE html><html>…</html>`: pictures referenced by URL, never inline | `emailBody` |
| `browserPageHtml` | S | `<div class="vshield-page">…</div>`: the page a click opens, with its On-Click actions | none (exists in the app) |
| `coverImageId` | S | `CovImg-00001` → §1.25 | `CoverImageID` (`CovImg-001.png`, a file name) |
| `landingPageId` | S | `LP-00001` → §1.4 | `landingPageId` |
| `trainingPathId` | S | `TP-00001` → §1.13 | `trainingId` |
| `mediaKeys` | L | `["scenario-media/SC-00001/3f2a-logo.png"]` | none |
| `copyOf` | S | `SC-00003`: set when made with Clone, the only way to change a published scenario (§0.5) | none (exists in the app) |
| Standard fields | | Blocks A + D | `CreatedOn` → `createdAt` |

### 1.3 `landing-page-catalogue-drafts`

A landing page not yet published. Same columns and key as §1.4 (see §0.5),
plus `activeStep`. **Early draft:** none.

### 1.4 `landing-page-catalogue`: the page after a person is caught

PK `landingPageId` · **Early draft:** `LandingPageCatalogues.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `landingPageId` **PK** | S | `LP-00001` | `LandingPageID` (`LP-001`) |
| `landingPageName` | S | `Blue Security Alert Landing Page` | `LandingPageName` |
| `description` | S | `Standard corporate blue notification informing the employee…` | `LandingPageDescription` |
| `landingPageHtml` | S | `<div style="width:100%;min-height:480px;…">…</div>` | `LandingPageContent` |
| `coverImageId` | S | `CovImg-00012` → §1.25: the gallery thumbnail | none |
| `mediaKeys` | L | `["landing-page-media/LP-00001/9c1e-shield.png"]` | none |
| Standard fields | | Blocks A + D | `CreatedDate` → `createdAt` |

---

## B. Campaigns

### 1.5 `campaigns-drafts`

A campaign not yet submitted. Same columns and key as §1.6 (see §0.5), plus
`activeStep`; `status` and the Block P columns are left out until it is
submitted. The two `Drafted` campaigns in `CampaignsData.json` belong here.
**Early draft:** those two rows.

### 1.6 `campaigns`: one phishing simulation

PK `campaignId` · GSI `status-startAt-index` (`status` + `startAt`) ·
**Early draft:** `CampaignsData.json` · **Blocks:** A, P

| Column | Type | Example | Was |
|---|---|---|---|
| `campaignId` **PK** | S | `CMP-00001` | `campaignId` (`CAMP-001`) |
| `status` **GSI** | S | `COMPLETED` (`PENDING｜REJECTED｜NOTIFIED｜EXPIRED｜SCHEDULED｜CANCELLED｜ON_HOLD｜ONGOING｜COMPLETED`); `COMPLETED` = a successful campaign | `CampaignStatus`. See note 1 |
| `campaignTitle` | S | `Q2 Global SSO Synchronization Simulation` | `CampaignTitle` |
| `campaignDescription` | S | `Organization-wide high-urgency credential verification check…` | `CampaignDescription` |
| `startType` | S | `SCENARIO` / `START_FRESH` | `CampaignStartType` |
| `scenarioId` | S | `SC-00001` → §1.2: absent when `START_FRESH` | `ScenarioID` |
| `campaignType` | S | `CREDENTIAL_THEFT`: same list as scenarios. Copied from the scenario for `SCENARIO`; chosen in the UI for `START_FRESH` | none |
| `targetAudience` | S | `Finance Department`: as above | none |
| `difficulty` | S | `MEDIUM` (`LOW｜MEDIUM｜HIGH`): as above | none |
| `isTestCampaign` | BOOL | `false`: test campaigns go only to verified test identities and award no points | `TestCampaign` |
| `startAt` **GSI sort** | S | `2026-11-01T09:00:00Z` | `StartTime` |
| `endAt` | S | `2026-11-25T17:00:00Z`: **required**. The campaign ends at this time, never earlier | `EndTime` |
| `timeZone` | S | `Europe/London`: the zone the author entered times in | none |
| `senderIdentityId` | S | `SID-00001` → §1.22 | `SenderEmailID` (24 addresses in the file, only 4 registered. See note 2) |
| `senderName` | S | `Password Notification` | `SenderName` |
| `emailSubject` | S | `@UserName, your account password has expired` | `EmailSubject` |
| `emailBodyHtml` | S | `<!DOCTYPE html>…`: frozen at launch (§0.6) | `EmailBody` |
| `browserPageHtml` | S | `<div class="vshield-page">…</div>`: frozen at launch | none (exists in the app) |
| `landingPageId` | S | `LP-00001` → §1.4 | `LandingPageID` |
| `trainingPathId` | S | `TP-00001` → §1.13 | `TrainingPathID` |
| `trainingExpirationDate` | S | `2026-12-10T23:59:59Z`: **required when there is a training path**. Becomes `dueAt` of every training assigned from this campaign (§1.18) | none |
| `recipientGroupType` | S | `USER_LIST` / `INDIVIDUAL_ENTRY` | `RecipientGroupType` |
| `userListId` | S | `UL-00001` → §1.20: **always set** | `UserListID`. See note 3 |
| `mediaKeys` | L | `["campaign-media/CMP-00001/3f2a-logo.png"]` | none |
| `trackingBaseUrl` | S | `https://d1xyz.cloudfront.net`: where click and form links point | none (exists in the app) |
| `sendStartedAt` | S | `2026-11-01T09:00:04Z` | none |
| `sendCompletedAt` | S | `2026-11-01T09:06:41Z` | none |
| `lastOutcomeRefreshAt` | S | `2026-08-21T16:30:00Z`: when the last report CSV was applied | `LastDataRefreshTime` (click file) |
| `stats` | M | `{recipients:58, sent:57, opened:31, clicked:9, compromised:4, reported:22}`, *cache* from §1.7 | none (replaces the click file's repeated rows) |
| Standard fields | | Blocks A + P | `CreationDate`, `CreatedBy`, `LastModified`, `Approver`, `Approved/RejectedBy`, `NotifiedBy`, `NotificationMessage`, `CancelledBy`, `CancelledDate`, `ReasonForCancel` (see §0.4) |

Per-campaign point values are **not** stored here. They're in
`gamification-rules` under `scopeId = CMP-00001` (§1.23).

1. **Status:** the sample data uses `Published`, which isn't in the list. A
   published campaign is `SCHEDULED`, `ONGOING` or `COMPLETED` depending on the
   dates. `Drafted` rows move to `campaigns-drafts`. The full status list is
   still to be cleaned up (§4).
2. **Sender:** every address a campaign uses must exist in
   `sender-identities`. Migration registers the 20 missing addresses there
   first.
3. **Individual entry:** the emails typed in (`EmailIDsListed`) become a hidden
   list in `userlists-data` (`isHidden = true`) with one row each in
   `userlists-recipient-wise`. That way every campaign points at a list, and
   outcome and send code has one path, not two.

### 1.7 `campaign-outcome`: one recipient in one campaign

The merged table. One row per recipient per campaign, **created when the
recipient is sent the email**, so the send status covers everyone. Each part
of the platform then updates only its own columns:

| Columns | Set by | How it learns |
|---|---|---|
| `successfullySent`, `sentAt`, `sesMessageId`, `sendFailureReason` | Send Lambda | SES's response and its bounce feedback |
| `clicked`, `compromised` (+ times) | Tracking Lambda | The person's click and form submit |
| `opened`, `reported` (+ times) | Report-ingest Lambda | The Outlook report button → Power Automate → SharePoint → S3 CSV (§2.2) |
| `trained`, `evaluated` (+ times) | Training Lambda | The person's `training-assignments` row (§1.18), written in the same transaction |

PK `campaignId` · SK `recipientEmail` · GSI `trackingToken-index`
(`trackingToken`) · GSI `recipientEmail-sentAt-index` (`recipientEmail` +
`sentAt`: one person's history) · **Early draft:**
`SentCamapignsClickData.json`, `SentCamapignsReportData.json` ·
**Blocks:** A

| Column | Type | Example | Was |
|---|---|---|---|
| `campaignId` **PK** | S | `CMP-00001` → §1.6 | `CamapignID` (both files) |
| `recipientEmail` **SK** | S | `sarah.jenkins@vshield-demo.example` → §1.19 | `Details[].EmailIDs` / `Details[].ReportedEmailIDs` |
| `trackingToken` **GSI** | S | `a3f9…` (32 random bytes): **never returned by any API**; logs carry only a 12-character hash prefix | none (exists in the app) |
| `successfullySent` | S | `YES` / `NO` | `Details[].SuccessfullySent` |
| `sentAt` | S | `2026-08-10T09:00:12Z` | none |
| `sesMessageId` | S | `0109018f…`: matches SES bounce and complaint feedback to the row | none |
| `sendFailureReason` | S | `BOUNCE_PERMANENT: mailbox does not exist`, only when `NO` | none |
| `opened` | S | `YES` / `NO` | `Details[].Opened` (report file) |
| `openedAt` | S | `2026-08-10T10:41:00Z` | none |
| `clicked` | S | `YES` / `NO` | `Details[].Trapped` |
| `clickedAt` | S | `2026-08-10T10:47:00Z`: first click | none |
| `lastClickedAt` | S | `2026-08-10T11:02:00Z` | none |
| `clickCount` | N | `2` | none |
| `compromised` | S | `YES` / `NO` / `NOT_APPLICABLE` (the page has no form to submit) | `Details[].Compromised` |
| `compromisedAt` | S | `2026-08-10T10:49:00Z`: **the time only, never what was typed** (AGENTS.md rule 5) | none |
| `reported` | S | `YES` / `NO` | `Details[].Reported` |
| `reportedAt` | S | `2026-08-10T11:15:00Z`: from the CSV's report-time column | none (the files had no time; see §2.2) |
| `reportSourceKey` | S | `campaign-outcome-report-csv/CMP-00001/20260810T113000Z.csv`: the file that set `reported` | none |
| `trained` | S | `YES` / `NO` / `NOT_YET` / `NOT_APPLICABLE` (see below) | `Details[].Trainined` |
| `trainedAt` | S | `2026-08-11T09:30:00Z`: when the last training step was finished | none |
| `evaluated` | S | `YES` / `NO` / `NOT_YET` / `NOT_APPLICABLE` | none (the file had no evaluated column) |
| `evaluatedAt` | S | `2026-08-11T09:42:00Z`: when the quiz was passed | none |
| Standard fields | | Block A (`createdBy` = `system:email-sender`) | |

**Trained and evaluated, step by step:**

| Situation | `trained` / `evaluated` |
|---|---|
| Sent, and the campaign has no training path, or the person hasn't clicked | `NOT_APPLICABLE` |
| Clicked, so training is assigned (§1.18) | `NOT_YET` |
| Finished the path / passed the quiz | `YES` (+ `trainedAt` / `evaluatedAt`) |
| `dueAt` passed unfinished (a daily job checks) | `NO` |

The outcome row says **whether** the person was trained and evaluated;
`training-assignments` keeps **the detail** (progress per video, scores,
attempts, certificate). The training Lambda updates both rows in one DynamoDB
transaction, so they can never disagree. The outcome screen and the old click
file's `Trained` column then read from this table alone.

This is the click file's structure, one row per recipient instead of a
`Details` list per campaign: a list inside one item stops at DynamoDB's 400 KB
item limit (a few thousand recipients) and makes every click rewrite the whole
campaign. The click file's campaign-level fields (`CamapignName`,
`CamapignCurrentStatus`, `RecipientList…`, the dates) are looked up from
`campaigns` and `userlists-data`, not repeated on every row.

---

## C. Announcements

### 1.8 `announcement-templates-drafts`

A template not yet published. Same columns and key as §1.9 (see §0.5), plus
`activeStep`. **Early draft:** none.

### 1.9 `announcement-templates`: reusable real communications

The announcement equivalent of a scenario: a real (not simulated) message to
reuse. Email only; there's no browser page and no training step here (the path
is chosen at roll-out).

PK `templateId` · **Early draft:** `AnnouncementData.json` (an old format,
see Appendix A) · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `templateId` **PK** | S | `ANT-00001` | `announcementScenarioId` (`ANC-001`) |
| `templateName` | S | `Cyber Security Month kickoff` | `announcementScenarioName` |
| `description` | S | `Company-wide kickoff note for October.` | `announcementDescription` |
| `category` | S | `AWARENESS` | `announcementCampaignType` |
| `targetAudience` | S | `All Employees` | `announcementTargetAudience` |
| `senderIdentityId` | S | `SID-00003` → §1.22 | `announcementSenderEmailId` |
| `senderName` | S | `Security Team` | `announcementSenderName` |
| `emailSubject` | S | `@UserName, Cyber Security Month starts today` | `announcementEmailSubject` |
| `emailBodyHtml` | S | `<!DOCTYPE html>…`: contains the acknowledgement button | `announcementEmailBody` |
| `coverImageId` | S | `CovImg-00014` → §1.25 | `announcementCoverImageID` |
| `suggestedTrainingPathId` | S | `TP-00002` → §1.13: pre-selected at roll-out, can be changed | `announcementTrainingId` |
| `mediaKeys` | L | `["announcement-template-media/ANT-00001/7d0a-banner.png"]` | none |
| `copyOf` | S | `ANT-00002`: set when made with Clone, the only way to change a published template (§0.5) | none |
| Standard fields | | Blocks A + D | `announcementCreatedOn` → `createdAt` |

### 1.10 `announcement-rollout-drafts`

A roll-out not yet submitted. Same columns and key as §1.11 (see §0.5), plus
`activeStep`; `status` and the Block P columns are left out until it is
submitted. **Early draft:** none.

### 1.11 `announcement-rollout`: one sending of an announcement

**Same foundation as `campaigns` (§1.6).** `CampaignsData.json` is the base
for both: a roll-out has the campaign's columns under the same names, in the
same order, except where the table below says otherwise. The differences are
only what a real announcement doesn't have (scenario, landing page, browser
page, report data) and what it has instead (template, On-Click action,
training deadline).

PK `rolloutId` · GSI `status-startAt-index` (`status` + `startAt`) ·
**Early draft:** `CampaignsData.json`, as for campaigns · **Blocks:** A, P

| Column | Type | Example | Same as campaigns? |
|---|---|---|---|
| `rolloutId` **PK** | S | `ANC-00001` | instead of `campaignId` |
| `status` **GSI** | S | `ONGOING`: same list as campaigns | same |
| `rolloutTitle` | S | `Cyber Security Month 2026: wave 1` | instead of `campaignTitle` |
| `rolloutDescription` | S | `All staff in India and Egypt.` | instead of `campaignDescription` |
| `startType` | S | `TEMPLATE` / `START_FRESH` | same (`SCENARIO` becomes `TEMPLATE`) |
| `category` / `targetAudience` | S | `AWARENESS` / `All Employees`: copied from the template, or chosen in the UI for `START_FRESH` | instead of `campaignType`; `targetAudience` same. No `difficulty`: announcements aren't tests |
| `templateId` | S | `ANT-00001` → §1.9: absent when `START_FRESH` | instead of `scenarioId` |
| `isTestRollout` | BOOL | `false` | instead of `isTestCampaign` |
| `startAt` **GSI sort** | S | `2026-10-01T09:00:00Z` | same |
| `endAt` | S | `2026-10-31T17:00:00Z`: **required** | same |
| `timeZone` | S | `Asia/Kolkata` | same |
| `senderIdentityId` | S | `SID-00003` → §1.22 | same |
| `senderName` | S | `Security Team` | same |
| `emailSubject` | S | `@UserName, Cyber Security Month starts today` | same |
| `emailBodyHtml` | S | `<!DOCTYPE html>…`: frozen at launch (§0.6), contains the acknowledgement button | same |
| `onClickAction` | S | `ACK_ONLY` / `ACK_AND_TRAINING` / `ACK_AND_MYSPACE` | roll-out only (instead of `browserPageHtml` and `landingPageId`) |
| `trainingPathId` | S | `TP-00002` → §1.13: only with `ACK_AND_TRAINING` | same |
| `trainingMandatory` | S | `YES` / `NO` / `NOT_APPLICABLE` (no training) | roll-out only |
| `trainingExpirationType` | S | `DATE` / `DAYS` | roll-out only |
| `trainingExpirationDate` | S | `2026-11-15T23:59:59Z`, when `DATE` | same |
| `trainingExpirationDays` | N | `14`, when `DAYS`: counted from when the person acknowledges | roll-out only |
| `recipientGroupType` | S | `USER_LIST` / `INDIVIDUAL_ENTRY` | same |
| `userListId` | S | `UL-00003` → §1.20: **always set** (individual entry becomes a hidden list, §1.6 note 3) | same |
| `mediaKeys` | L | `["announcement-rollout-media/ANC-00001/7d0a-banner.png"]` | same |
| `trackingBaseUrl` | S | `https://d1xyz.cloudfront.net`: where the acknowledgement link points | same |
| `sendStartedAt` / `sendCompletedAt` | S | `2026-10-01T09:00:03Z` | same |
| `stats` | M | `{recipients:420, sent:418, acknowledged:50, trained:31, evaluated:28}`, *cache* from §1.12 | same idea, other counts (was `announcementAcknowledged`) |
| Standard fields | | Blocks A + P | same |

Not on a roll-out: `browserPageHtml`, `landingPageId` (the On-Click action
replaces them) and `lastOutcomeRefreshAt` (there is no report file).
`trainingAttached` from the earlier design is dropped: training is attached
exactly when `onClickAction` is `ACK_AND_TRAINING`.

The acknowledgement points (default +30) and, when training is attached, the
trained and evaluated points live in `gamification-rules` under
`scopeId = ANC-00001` (§1.23), not on this row.

### 1.12 `announcement-outcome`: one recipient in one roll-out

There's no report button on a real announcement, so this table stores
sending, acknowledgement and training, per announcement per person.

PK `rolloutId` · SK `recipientEmail` · GSI `trackingToken-index` · GSI
`recipientEmail-sentAt-index` · **Early draft:** none · **Blocks:** A

| Column | Type | Example | Was |
|---|---|---|---|
| `rolloutId` **PK** | S | `ANC-00001` → §1.11 | none |
| `recipientEmail` **SK** | S | `aarav.patel@vshield-demo.example` → §1.19 | none |
| `trackingToken` **GSI** | S | `b71c…`: never returned by any API | none |
| `successfullySent` | S | `YES` / `NO` | none |
| `sentAt` | S | `2026-10-01T09:00:10Z` | none |
| `sesMessageId` | S | `0109018f…` | none |
| `sendFailureReason` | S | `BOUNCE_PERMANENT: …` | none |
| `acknowledged` | S | `NOT_YET` when sent → `YES` on click; `NO` once `endAt` passes without one | none |
| `acknowledgedAt` | S | `2026-10-01T10:12:00Z` | none |
| `trained` / `trainedAt` | S | `NOT_YET` / `2026-10-03T12:00:00Z`: as in §1.7; `NOT_APPLICABLE` unless `ACK_AND_TRAINING` | none |
| `evaluated` / `evaluatedAt` | S | `YES` / `2026-10-03T12:20:00Z`: as in §1.7 | none |
| Standard fields | | Block A | |

Same columns as `campaign-outcome` (§1.7), apart from the report and click
columns a real announcement doesn't have, and `acknowledged` in their place.
`trained` and `evaluated` follow the same steps as for campaigns, with
"acknowledged" in place of "clicked".

---

## D. Training

### 1.13 `training-paths`: a course made of IDs

A path holds **only the IDs** of its parts, never their content.

PK `trainingPathId` · **Early draft:** `TrainingPath.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `trainingPathId` **PK** | S | `TP-00001` | `TrainingPathID` |
| `trainingPathName` | S | `Anti-Phishing & Social Engineering Remediation Path` | `TrainingPathName` |
| `description` | S | `Core remediation curriculum combining header analysis and…` | `Description` |
| `coverImageId` | S | `CovImg-00001` → §1.25 | `Thumbnail(CoverImage)` (`CovImg-001.png`) |
| `videoIds` | L | `["TV-00001","TV-00002"]` → §1.14 | `TrainingVideoAttached` |
| `packageIds` | L | `["SP-00001"]` → §1.15 | none (SCORM wasn't in the file) |
| `quizIds` | L | `["TQ-00001"]` → §1.16 | `TrainingQuizAttached` |
| `certificateId` | S | `TC-00001` → §1.17: one certificate per path | `TrainingCertificateAttached` (a one-entry list) |
| `itemOrder` | L | `["TV-00001","TV-00002","SP-00001","TQ-00001"]`: the order the learner sees | none |
| Standard fields | | Blocks A + D | `CreatedOn` → `createdAt` |

`UsedTime` is not stored. It's the number of campaigns and roll-outs whose
`trainingPathId` is this path.

### 1.14 `training-videos`

PK `trainingVideoId` · **Early draft:** `TrainingVideos.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `trainingVideoId` **PK** | S | `TV-00001` | `TrainingVideoID` |
| `trainingVideoName` | S | `Spotting Deceptive Email Lures & Headers` | `TrainingVideoName` |
| `description` | S | `Comprehensive guide on analyzing suspicious sender domains…` | `Description` |
| `coverImageId` | S | `CovImg-00021` → §1.25 | `Thumbnail(CoverImage)` (inline HTML, replaced) |
| `videoKey` | S | `training-videos/TV-00001/spotting-lures.mp4` | `TrainingVideo` (a local path) |
| `contentType` | S | `video/mp4` | none |
| `sizeBytes` | N | `48211934` | none |
| `durationSeconds` | N | `412`: lets a watch count as complete | none |
| Standard fields | | Blocks A + D | `CreatedOn` → `createdAt` |

### 1.15 `training-packages`: SCORM / HTML5 courses

PK `packageId` · **Early draft:** none · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `packageId` **PK** | S | `SP-00001` | none |
| `packageName` | S | `Phishing Essentials` | none |
| `description` | S | `Interactive 20-minute SCORM course.` | none |
| `coverImageId` | S | `CovImg-00030` → §1.25 | none |
| `fileName` | S | `phishing-essentials.zip` | none |
| `zipKey` | S | `scorm-packages/SP-00001/package.zip` | none |
| `contentPrefix` | S | `scorm-packages/SP-00001/content/` | none |
| `launchPath` | S | `scormcontent/index.html` | none |
| `packageStandard` | S | `SCORM_1_2` (`SCORM_1_2｜SCORM_2004｜HTML5`) | none |
| `sizeBytes` | N | `19293798` | none |
| `contentStatus` | S | `READY` (`PENDING｜EXTRACTING｜READY｜FAILED`) | none |
| Standard fields | | Blocks A + D | |

### 1.16 `training-quizzes`

PK `trainingQuizId` · **Early draft:** `TrainingQuiz.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `trainingQuizId` **PK** | S | `TQ-00001` | `TrainingQuizID` |
| `trainingQuizName` | S | `Phishing Detection Fundamentals Assessment` | `TrainingQuizName` |
| `description` | S | `Tests foundational knowledge on identifying spoofed senders…` | `Description` |
| `coverImageId` | S | `CovImg-00025` → §1.25 | `Thumbnail(CoverImage)` (inline HTML, replaced) |
| `completionThreshold` | N | `80`: pass mark, percent | `TrainingCompletionThreshold` |
| `questions` | L of M | `[{questionId:"Q01", question:"What is the primary indicator…", options:{A:"…",B:"…",C:"…",D:"…"}, answer:"B"}, …]` | `QuizData.QuestionNN.{question, optionA–D, Answer}` |
| Standard fields | | Blocks A + D | `CreatedOn` → `createdAt` |

- `questions` is a list, so the order is kept. The old map keys
  (`Question01` …) become `questionId`.
- **`answer` is never sent to the browser.** Learner-facing reads strip it, and
  scoring happens in the Lambda.
- The sample quiz's questions 06–10 are copies of question 05. Fix them before
  migrating.

### 1.17 `training-certificates`: certificate templates

The certificate's HTML lives in the table. The pictures it uses live in
`certificate-media/`. A person's issued certificate is **not** a stored file:
it's this template rendered with the facts on their assignment (§1.18).

PK `trainingCertificateId` · **Early draft:** `TrainingCertificate.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `trainingCertificateId` **PK** | S | `TC-00001` | `TrainingCertificateID` |
| `trainingCertificateName` | S | `Certificate of Cyber Awareness & Threat Defense` | `TrainingCertificateName` |
| `description` | S | `Standard certification awarded upon successful completion…` | `Description` |
| `coverImageId` | S | `CovImg-00031` → §1.25 | `Thumbnail(CoverImage)` (inline HTML, replaced) |
| `certificateHtml` | S | `<!DOCTYPE html>…@UserName…@CompletionDate…` | `Certificate(html)` (with `{{userName}}` → `@UserName`) |
| `placeholders` | L | `["@UserName","@CompletionDate","@TrainingPathName","@CertificateNumber"]` | none |
| `mediaKeys` | L | `["certificate-media/TC-00001/seal.png"]` | none |
| Standard fields | | Blocks A + D | `CreatedOn` → `createdAt` |

### 1.18 `training-assignments`: one person's attempt at one path

Created when a person clicks in a campaign that has training, acknowledges a
roll-out with `ACK_AND_TRAINING`, or starts a path voluntarily.

PK `userEmail` · SK `assignmentId` · GSI `source-index` (`sourceId` +
`userEmail`: everyone assigned from one campaign) · GSI
`path-assignedAt-index` (`trainingPathId` + `assignedAt`) ·
**Early draft:** `TrainingAllocationData.json` (`MyTrainingData.json` is an
older copy of it) · **Blocks:** A

| Column | Type | Example | Was |
|---|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` → §1.19 | `userEmailId` |
| `assignmentId` **SK** | S | `CMP-00001#TP-00001`: `<sourceId>#<pathId>`, or `VOLUNTARY#TP-00001#2026-03-02T10:00:00Z` | none |
| `sourceType` | S | `CAMPAIGN` / `ANNOUNCEMENT` / `VOLUNTARY` | none |
| `sourceId` **GSI** | S | `CMP-00001` or `ANC-00001` | `campaignId` (there was no announcement field) |
| `trainingPathId` **GSI** | S | `TP-00001` → §1.13 | `TrainingPathID` / `trainingPathId` |
| `isMandatory` | BOOL | `true`: from the roll-out's `trainingMandatory` | none |
| `assignedAt` **GSI sort** | S | `2026-03-02T10:00:00Z` | `assignedDate` |
| `dueAt` | S | `2026-03-15T23:59:59Z`: the campaign's `trainingExpirationDate`, or the roll-out's date or days (§2.4) | `dueDate` |
| `trainingStatus` | S | `PENDING` (`PENDING｜IN_PROGRESS｜COMPLETED｜FAILED`) | `trainingStatus` (`pending`, `ongoing`, `failed`, `evaluted`/`evalutad` → `COMPLETED`) |
| `evaluationStatus` | S | `NOT_STARTED` (`NOT_STARTED｜IN_PROGRESS｜PASSED｜FAILED`) | `evalutionStatus` |
| `videoProgress` | M | `{"TV-00001":{watched:true, watchedAt:"2026-03-03T09:10:00Z"}, "TV-00002":{watched:false}}` | `TrainingVideoID` (one ID; now every video on the path) |
| `packageProgress` | M | `{"SP-00001":{status:"COMPLETED", completedAt:"…"}}` | none |
| `quizId` | S | `TQ-00001`: the quiz actually taken | `TrainingQuizID` |
| `attemptCount` | N | `1` | `attemptCount` |
| `currentScore` | N | `84`: percent, latest attempt | `currentScore` (`"0%"`) |
| `bestScore` | N | `84` | none |
| `startedAt` | S | `2026-03-03T09:00:00Z` | none |
| `lastAttemptAt` | S | `2026-03-04T18:20:00Z` | none |
| `completedAt` | S | `2026-03-04T18:20:00Z` | none |
| `certificateId` | S | `TC-00001` → §1.17 | none (there was no field for the issued certificate) |
| `certificateNumber` | S | `TC-00001-000042`: printed on the certificate | none |
| `certificateIssuedAt` | S | `2026-03-04T18:20:05Z` | none |
| Standard fields | | Block A | |

**Not stored:** `userId` (dropped: the email is the key), `dueInDays`
(computed from `dueAt`), and `trainingPoints`, `evaluationPoints` and
`trainingTotalPoints`. Points earned are in `points-ledger`; points available
are in the source's `gamification-rules` row.

---

## E. People & audiences

### 1.19 `master-user-database`: every person, whatever their role

The one record of a person. Directory fields come from the directory; the
scores are a **cache** that can be rebuilt from `campaign-outcome`,
`announcement-outcome`, `training-assignments` and `points-ledger`, and is
refreshed whenever those change.

PK `userEmail` · GSI
`department-index` (`department` + `userEmail`) · **Early draft:**
`MasterUserData.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` | `UserEMailID` |
| `userName` | S | `Aarav Patel` | `UserName` |
| `managerEmail` | S | `lena.rossi@vshield-demo.example` → another row here | none |
| `department` **GSI** | S | `Cyber Security` | `Department` |
| `country` | S | `India` | `Country` |
| `location` | S | `Pune`: office or site | none |
| `jobTitle` | S | `Associate` | none |
| `isActive` | BOOL | `true`: leavers stay for history but stop receiving campaigns | none |
| `directorySource` | S | `AD` / `CSV` / `SEED` | none |
| `lastDirectorySyncAt` | S | `2026-12-04T03:00:00Z` | none |
| `totalPoints` | N | `205`, *cache* from §1.24 | `GamificationPoint` |
| `currentBadgeId` | S | `Level1` → `user-badges/Level1.png` | `CurrentBadge` |
| `achievementIds` | L | `["FIRST_REPORT","TEN_REPORTS"]` → `user-achievements/` | none |
| `hookRate` | N | `5.1`: percent clicked, *cache* from §1.7 | `HookRate%` |
| `reportRate` | N | `76.0`: percent reported, *cache* from §1.7 | `ReportRate%` |
| `riskScore` | N | `22`, *cache*: formula to be agreed (§4) | none |
| `campaignsInvolvedIn` | N | `5`, *cache* from §1.7 | `CampaignsInvolvedIn` |
| `trainingAssigned` | N | `1`, *cache* from §1.18 | `TrainingAssigned` |
| `trainingCompleted` | N | `1`, *cache* from §1.18 | `TrainingCompleted` |
| `statsRefreshedAt` | S | `2026-12-04T03:05:00Z` | none |
| Standard fields | | Blocks A + D | |

Who can use which screen comes from **AD security groups**, outside this
document. No role column is stored here.

### 1.20 `userlists-data`: one recipient list

PK `userListId` · **Early draft:** `UserDLsData.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `userListId` **PK** | S | `UL-00001` | `UserListsID` |
| `userListName` | S | `Batch 01 – August Campaign Finance Department` | `UserListName` |
| `description` | S | `Target group focused on global corporate finance…` | `UserListsDescription` |
| `uploadType` | S | `BULK_UPLOAD` / `DISTRIBUTION_LIST` / `INDIVIDUAL_ENTRY` | `UploadType` |
| `dlEmail` | S | `egypt-all-employees@dl.vshield-demo.example`, only for `DISTRIBUTION_LIST` | `dlId` |
| `isHidden` | BOOL | `true` for lists made from a campaign's individual entry (§1.6 note 3) | none |
| `syncSchedule` | S | `rate(3 hours)`, only for synced lists | none |
| `lastSyncedAt` | S | `2026-12-04T03:00:00Z` | none |
| `lastSourceKey` | S | `userlists-csv/UL-00001/20261204T030000Z.csv`: the file the members came from | none |
| `lastSyncStatus` | S | `READY` (`PENDING｜PROCESSING｜READY｜FAILED`) | none |
| `memberCount` | N | `10`, *cache* from §1.21 | `TotalEmailIDsCount` |
| Standard fields | | Blocks A + D | `CreationDate`, `CreatedBy`, `LastModified`, `LastModifiedBy` |

`NumberofTimesUsed` is not stored. It's the number of campaigns and roll-outs
whose `userListId` is this list.

### 1.21 `userlists-recipient-wise`: one person on one list

Only the link. Name, department and everything else are looked up in
`master-user-database`.

PK `userListId` · SK `email` · GSI `email-index` (`email` + `userListId`:
every list a person is on) · **Early draft:** `UserDLsData.json`
(`EMailIDs`) · **Blocks:** A

| Column | Type | Example | Was |
|---|---|---|---|
| `userListId` **PK** | S | `UL-00001` → §1.20 | `UserListsID` |
| `email` **SK** **GSI** | S | `aarav.patel@vshield-demo.example` → §1.19 | `EMailIDs[]` (one row per entry) |
| `sourceKey` | S | `userlists-csv/UL-00001/20261204T030000Z.csv`: the file that added this person | none |
| Standard fields | | Block A | |

An email that isn't in `master-user-database` is rejected at upload, not
stored, so every member can be looked up.

### 1.22 `sender-identities`: allowed "from" addresses

PK `senderIdentityId` · GSI `email-index` (`email`) · **Early draft:**
`EmailIDsAndDomains.json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `senderIdentityId` **PK** | S | `SID-00001` | `id` (`em-001`) |
| `email` **GSI** | S | `no-reply.passwordnotification@vshield-demo.example` | `email` |
| `domain` | S | `vshield-demo.example` | none |
| `defaultDisplayName` | S | `Password Notification`: pre-filled, can be changed per scenario or campaign | none |
| `description` | S | `Used for simulated IT password reset notification campaigns` | `description` |
| `status` | S | `ACTIVE` (`PENDING_VERIFICATION｜ACTIVE｜INACTIVE`): mirrors SES verification | `status` |
| `purpose` | S | `SIMULATION` / `ANNOUNCEMENT` | none |
| Standard fields | | Blocks A + D | `createdDate` → `createdAt` |

`usageCount` is not stored. It's the number of scenarios, campaigns and
roll-outs that use this ID.

---

## F. Gamification

### 1.23 `gamification-rules`: point values per campaign and roll-out

One row per scope, with the events as columns, so a row reads straight across:

| `scopeId` | opened | clicked | compromised | reported | trained | evaluated | acknowledged |
|---|---|---|---|---|---|---|---|
| `DEFAULT` | 0 | −30 | −50 | 80 | 30 | 30 | 30 |
| `CMP-00012` | 0 | −20 | −50 | 100 | 30 | 30 | — |
| `ANC-00003` | — | — | — | — | 30 | 30 | 10 |

- **`DEFAULT`** holds the last-used values, which the UI pre-fills.
- **When a campaign or roll-out is launched,** the author's values become its
  own row, and `DEFAULT` is updated to match.
- **Once the first points are awarded, the row is locked** (`isLocked`), so
  editing rules later can never change a past campaign's scores.
- **Campaigns use 6 events:** opened, clicked, compromised, reported, trained,
  evaluated.
- **Roll-outs use acknowledged,** plus trained and evaluated only when training
  is attached.

PK `scopeId` · **Early draft:** `GamificationData.json` (one row per event,
turned into columns) · **Blocks:** A

| Column | Type | Example | Was |
|---|---|---|---|
| `scopeId` **PK** | S | `CMP-00012` (or `DEFAULT`, or `ANC-00003`) | none |
| `scopeType` | S | `DEFAULT` / `CAMPAIGN` / `ANNOUNCEMENT` | none |
| `opened` | N | `0` | `EventOperation: Opened` → `PointsAssigned` |
| `clicked` | N | `-30` | `EventOperation: Clicked` → `PointsAssigned` |
| `compromised` | N | `-50` | `EventOperation: Compromised` → `PointsAssigned` |
| `reported` | N | `80` | `EventOperation: Reported` → `PointsAssigned` |
| `trained` | N | `30` | `EventOperation: Trained` → `PointsAssigned` |
| `evaluated` | N | `30` | `EventOperation: Evaluated` → `PointsAssigned` |
| `acknowledged` | N | `30`, announcements only | none (was `announcementAcknowledged` on the roll-out) |
| `isLocked` | BOOL | `true` | none |
| `lockedAt` | S | `2026-08-10T10:47:00Z` | none |
| Standard fields | | Block A | `ModifiedBy`, `LastModifiedOn` |

### 1.24 `points-ledger`: every points award, one row each

The **source of truth** for points: one row per award, never edited. A
correction is a new row that reverses the old one. Totals on
`master-user-database` are only a cache of this table.

PK `userEmail` · SK `entryId` · GSI `source-index` (`sourceId` +
`userEmail`) · **Early draft:** none · **Blocks:** A

| Column | Type | Example | Was |
|---|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` → §1.19 | none |
| `entryId` **SK** | S | `CMP-00001#REPORTED`: `<sourceId>#<event>`, unique, so the same event can't be awarded twice | none |
| `sourceType` | S | `CAMPAIGN` / `ANNOUNCEMENT` / `VOLUNTARY` | none |
| `sourceId` **GSI** | S | `CMP-00001` | none |
| `event` | S | `REPORTED` (`OPENED｜CLICKED｜COMPROMISED｜REPORTED｜TRAINED｜EVALUATED｜ACKNOWLEDGED`) | none |
| `points` | N | `80`: read from the source's `gamification-rules` row at award time | none |
| `awardedAt` | S | `2026-08-10T11:15:00Z`: when the event happened | none |
| `reversesEntryId` | S | `CMP-00001#CLICKED`: only on a correction row | none |
| `reason` | S | `Duplicate click from mail scanner`: only on a correction row | none |
| Standard fields | | Block A (`createdBy` = `system:points-engine`) | |

Test campaigns and test roll-outs never write here.

---

## G. S3 folders in detail

### 1.25 `cover-image-catalogue/`: no table, by design

The catalogue is small (55 images), curated, and uploaded only by a maintainer
script. The app never edits it. One `index.json` read by the Lambda is
cheaper than a table and gives the same result.

| `index.json` field | Type | Example | Was |
|---|---|---|---|
| `coverImageId` | string | `CovImg-00001` | `CoverImageID` (`CoverImageCatalogue.json`), `id` (`imageCatalogue.json`) |
| `title` | string | `Password Verification` | `title` (`imageCatalogue.json`) |
| `tags` | string | `phishing, credential, sso`: what the picker searches | `CoverImageTags` |
| `key` | string | `cover-image-catalogue/CovImg-00001.png` | `CoverImagePng` / `image` (local paths) |
| `createdAt` | string | `2026-01-15T10:30:00Z` | `CreatedDate` |

- **Today:** the folder is `cover-catalogue/` and the IDs are `CovImg-001`
  (3 digits). Migration renames both.
- **Switch to a table only if** admins start adding or editing covers inside
  the app. Two people saving one file at the same time would overwrite each
  other; a table prevents that.

### 1.26 Who writes, who reads, who can see

| Folder | Written by | Read by | Exposure |
|---|---|---|---|
| `scenario-media/`, `landing-page-media/`, `campaign-media/`, `announcement-template-media/`, `announcement-rollout-media/` | the editor, by presigned upload (≤ 2 MB images) | recipients' mail clients and browsers | **public through CloudFront**: mail clients can't sign requests |
| `cover-image-catalogue/` | maintainer script only | the app | public through CloudFront |
| `training-videos/`, `certificate-media/` | admin upload, by presigned PUT | the training player | private, presigned GET |
| `scorm-packages/` | admin upload; `content/` by the extract Lambda | the course player | `content/` public through CloudFront; zip private |
| `campaign-outcome-report-csv/` | Power Automate, by presigned PUT | report-ingest Lambda | **private**: names who reported |
| `userlists-csv/` | the user list screen or the scheduled SharePoint sync | user-list ingest Lambda | **private**: names and emails |
| `user-badges/`, `user-achievements/` | maintainer | the app | public through CloudFront: stock artwork |

---

# 2. Data flow

## 2.1 The whole picture

```mermaid
flowchart LR
  subgraph AUTH["Authoring"]
    D1[(scenarios-drafts)] -->|publish| SC[(scenarios)]
    D2[(landing-page-catalogue-drafts)] -->|publish| LP[(landing-page-catalogue)]
    D3[(announcement-templates-drafts)] -->|publish| AT[(announcement-templates)]
    TR[(training-videos / packages / quizzes / certificates)] -->|IDs only| TP[(training-paths)]
    COV[/cover-image-catalogue/] -.coverImageId.-> SC
    COV -.coverImageId.-> AT
    COV -.coverImageId.-> TP
  end

  subgraph AUD["Audiences"]
    MU[(master-user-database)]
    CSV[/userlists-csv/] -->|ingest| UL[(userlists-data)] --> ULR[(userlists-recipient-wise)]
    ULR -.lookup.-> MU
    SID[(sender-identities)]
  end

  subgraph CMP["Campaigns"]
    D4[(campaigns-drafts)] -->|submit, approve| CA[(campaigns)]
    SC -.copied at launch.-> CA
    LP -.landingPageId.-> CA
    TP -.trainingPathId.-> CA
    UL -.userListId.-> CA
    SID -.senderIdentityId.-> CA
    CA -->|send Lambda + SES: one row per recipient| CO[(campaign-outcome)]
    TRK{{tracking Lambda}} -->|clicked, compromised| CO
    RPT[/campaign-outcome-report-csv/] -->|report-ingest Lambda: opened, reported| CO
  end

  subgraph ANN["Announcements"]
    D5[(announcement-rollout-drafts)] -->|submit, approve| AR[(announcement-rollout)]
    AT -.copied at launch.-> AR
    AR -->|send Lambda + SES| AO[(announcement-outcome)]
    TRK -->|acknowledged| AO
  end

  subgraph TRN["Training & points"]
    CO -->|clicked + path| TA[(training-assignments)]
    AO -->|ACK_AND_TRAINING| TA
    TA -->|trained, evaluated: same transaction| CO
    TA -->|trained, evaluated: same transaction| AO
    GR[(gamification-rules)] -.points per event.-> PL[(points-ledger)]
    CO -->|each event| PL
    AO -->|acknowledged| PL
    TA -->|trained, evaluated| PL
    PL -->|totals cache| MU
    CO -->|hook / report rates cache| MU
  end
```

Cylinders are DynamoDB tables, slanted boxes are S3 folders, and the hexagon
is the tracking Lambda. Solid arrows write data; dotted arrows are an ID
reference or a one-time copy.

## 2.2 A campaign, from draft to points

1. **Draft.** Create new takes the next `CMP-` ID, and the author works in
   `campaigns-drafts` under it. Pictures go to `campaign-media/<CMP-id>/`
   tagged `draft`.
2. **Submit.** The row moves, with the same ID, to `campaigns` with status
   `PENDING`, and Block P records the submission.
3. **Approve or reject.** The approver's decision fills `decision`,
   `decidedBy`, `decidedAt` and `decisionComment`. Approved campaigns become
   `SCHEDULED`.
4. **Launch.** The body and browser page are frozen, with their pictures copied
   to `campaign-media/CMP-…/` (§0.6). The author's point values are written to
   `gamification-rules` (`scopeId = CMP-…`) and `DEFAULT` is updated. The
   status becomes `ONGOING`.
5. **Send.** For each member of `userListId`, the send Lambda creates a
   `campaign-outcome` row with a fresh `trackingToken` and sends through SES.
   It sets `successfullySent`, `sentAt` and `sesMessageId`. A later SES bounce
   turns the row's `successfullySent` to `NO` with a reason. Test campaigns go
   only to verified identities while SES is in its sandbox.
6. **Click and compromise.** The tracking Lambda finds the row by
   `trackingToken` and updates `clicked` and `compromised` with their times,
   **storing nothing that was typed**. Each first-time event writes one
   `points-ledger` row. Its `entryId` is unique, so a second click can't score
   twice.
7. **Report and open** (from Outlook), following the steps in §2.3.
8. **Training.** A click on a campaign with a training path creates a
   `training-assignments` row and sets the outcome row's `trained` and
   `evaluated` to `NOT_YET`. Finishing the path or passing the quiz sets them
   to `YES` on both rows in one transaction and writes the `TRAINED` and
   `EVALUATED` ledger rows.
9. **End.** At `endAt`, the status becomes `COMPLETED`. `stats` and each
   person's cached scores on `master-user-database` are refreshed.

## 2.3 Getting Outlook report data in

Only Outlook knows when an email was opened or reported, so this data reaches
the platform through SharePoint and lands in S3 before any table changes.

1. The person presses **Report** in Outlook. The report lands in the security
   mailbox, and a Power Automate flow adds it to a SharePoint list.
2. On a schedule (every 3 hours, for example), Power Automate exports the new
   rows for each campaign as a CSV. Columns: `campaignId`, `recipientEmail`,
   `opened`, `reported`, `reportedAt`.
3. Power Automate asks our API for a short-lived upload URL and puts the file
   at `campaign-outcome-report-csv/<campaignId>/<timestamp>.csv`. It never
   holds AWS keys. **The file is never changed afterwards and serves as the
   audit record.**
4. The new file triggers the **report-ingest Lambda**. For each row it updates
   the `campaign-outcome` row (`campaignId`, `recipientEmail`), setting
   `opened`, `reported`, `reportedAt` and `reportSourceKey`. The update is
   conditional:
   - The row must already exist, so only people the campaign was sent to
     count. Anyone else is skipped and logged.
   - `reported` must not already be `YES`. Re-reading a file, or exports that
     overlap, change nothing.
5. When a value changes from `NO` to `YES`, it writes one `points-ledger` row
   (`CMP-…#REPORTED`). That write also refuses duplicates.
6. It sets `campaigns.lastOutcomeRefreshAt` and logs one summary line: file,
   rows applied, rows skipped.

## 2.4 An announcement roll-out

1. **Draft and approval:** the same as for campaigns, in
   `announcement-rollout-drafts` and then `announcement-rollout` (with an
   `ANC-` ID and Block P).
2. **Launch:** the template's body is frozen into the roll-out. The
   acknowledgement points (and trained/evaluated, when training is attached)
   are written to `gamification-rules` under the `ANC-` ID.
3. **Send:** one `announcement-outcome` row per recipient, with `acknowledged`
   set to `NOT_YET`.
4. **The person clicks the button:** `acknowledged = YES` and an `ACKNOWLEDGED`
   ledger row are written. With `ACK_AND_TRAINING`, a `training-assignments`
   row is created. Its `dueAt` comes from `trainingExpirationDate`, or from
   the acknowledgement time plus `trainingExpirationDays`, and the outcome row's
   `trained` and `evaluated` become `NOT_YET`.
5. **At `endAt`:** rows whose `acknowledged` is still `NOT_YET` become `NO`.

## 2.5 User lists

1. **Bulk upload:** the CSV goes to `userlists-csv/<UL-id>/<timestamp>.csv`.
   **Distribution list:** a scheduled sync exports the SharePoint list to the
   same place.
2. The ingest Lambda checks every email against `master-user-database`. It
   rewrites the list's rows in `userlists-recipient-wise` to match the file,
   then sets `lastSyncedAt`, `lastSourceKey`, `lastSyncStatus` and
   `memberCount`.
3. Old files are kept, so the audience of any past campaign can be shown from
   the file that was current when it was sent.

---

# 3. Diagram

The editable source is `docs/database-v2-diagram.drawio`. It's generated by
`docs/database-v2-diagram.py`: change the script and run it again rather than
editing the XML by hand. Export it from draw.io with **Appearance: Light** to
`docs/database-v2-diagram.png`.

Each DynamoDB table sits **side by side with the S3 folder it uses**, inside
one shaded box. Every label shows the table's key and the IDs it points at.

![Database V2: tables and S3 folders](database-v2-diagram.png)

---

# 4. Still to decide

| Item | Why it matters | Owner |
|---|---|---|
| Final campaign status list | The data and the agreed list don't fully match (`Published`; when `NOTIFIED` and `EXPIRED` apply) | product |
| Cleanup rule for draft media | Abandoned drafts leave pictures tagged `draft`; an S3 lifecycle rule on that tag can remove them after N days | product |
| Retention of outcome rows | `campaign-outcome` and `announcement-outcome` tie a named person to their result; set how long they're kept (a TTL) | compliance |
| `riskScore` formula | Which mix of hook rate, report rate and training makes the score | product |
| Badge and achievement rules | Where the `Level1`–`Level4` thresholds and achievement conditions are defined (today: in code) | product |
| Opened data | "Opened" currently comes only from Outlook through the report flow; anyone who opened without reporting may never be recorded | product |

---

# Appendix A. From the early drafts to V2

## A.1 Which file became which table

| File | Becomes | Note |
|---|---|---|
| `ScenariosData.json` | `scenarios` | |
| `LandingPageCatalogues.json` | `landing-page-catalogue` | |
| `CampaignsData.json` | `campaigns` (+ 2 `Drafted` rows → `campaigns-drafts`) | also the foundation of `announcement-rollout` (§1.11) |
| `SentCamapignsClickData.json` | `campaign-outcome` | merged |
| `SentCamapignsReportData.json` | `campaign-outcome` | merged |
| `AnnouncementData.json` | `announcement-templates` | old format: scenario bodies under `ANC-` IDs |
| `TrainingPath.json` | `training-paths` | |
| `TrainingVideos.json` | `training-videos` | |
| `TrainingQuiz.json` | `training-quizzes` | |
| `TrainingCertificate.json` | `training-certificates` | |
| `TrainingAllocationData.json` | `training-assignments` | |
| `MyTrainingData.json` | `training-assignments` | an older, smaller version of the allocation file |
| `MasterUserData.json` | `master-user-database` | |
| `UserDLsData.json` | `userlists-data` + `userlists-recipient-wise` | each `EMailIDs` entry becomes one row |
| `EmailIDsAndDomains.json` | `sender-identities` | |
| `GamificationData.json` | `gamification-rules` (`DEFAULT` row) | event rows become columns |
| `CoverImageCatalogue.json`, `imageCatalogue.json` | `cover-image-catalogue/index.json` | merged; `title` comes from the second |

## A.2 Fields that aren't a column of their own

Every other field in the files is a column, shown in the **Was** column of its
table. These are the rest, and where each one went:

| Old field | File | Where it went |
|---|---|---|
| `CamapignName`, `CamapignCurrentStatus` | click file | looked up: `campaigns.campaignTitle`, `campaigns.status` |
| `RecipientListID`, `RecipientListName`, `RecipientListUploadType` | click file | looked up: `campaigns.userListId` → `userlists-data` |
| `Scheduled Start Date`, `Scheduled End Data` | click file | looked up: `campaigns.startAt`, `campaigns.endAt` |
| `LastDataRefreshTime` | click file | `campaigns.lastOutcomeRefreshAt` |
| `EmailIDsListed` | campaigns | a hidden list: `userlists-data` + `userlists-recipient-wise` rows |
| `announcementAcknowledged` | announcements | count → `announcement-rollout.stats`; points → `gamification-rules.acknowledged` |
| `CamapignName`, `CamapignCurrentStatus`, `Scheduled Start Date`, … (campaign header) | click file | the nested `Details` list becomes one `campaign-outcome` row per recipient (§1.7) |
| `announcementDifficulty` | announcements | **dropped**: a scenario field; announcements aren't tests |
| `announcementLandingPageId` | announcements | **dropped**: announcements have no landing page; the On-Click action (`onClickAction`) replaces it |
| `TotalEmailIDsCount` | user lists | `userlists-data.memberCount` (*cache*) |
| `NumberofTimesUsed` | user lists | computed: campaigns and roll-outs with this `userListId` |
| `usageCount` | sender identities | computed: scenarios, campaigns, roll-outs with this `senderIdentityId` |
| `UsedTime` | training paths | computed: campaigns and roll-outs with this `trainingPathId` |
| `UserID`, `userId` | users, training files | **dropped**: the email is the key everywhere (§0.2) |
| `AutoEndPostCompletion` | campaigns | **dropped**: every campaign ends at its required `endAt` |
| `dueInDays` | training files | computed from `training-assignments.dueAt` |
| `trainingPoints`, `evaluationPoints` | training files | `points-ledger` rows `…#TRAINED`, `…#EVALUATED` |
| `trainingTotalPoints` | training files | the source's `gamification-rules` row (`trained` + `evaluated`) |
| `EventOperation`, `PointsAssigned` | gamification | became the event columns of `gamification-rules` |
| `TrainingVideo` (local path) | videos | file moved to S3; `videoKey` |
| `CoverImagePng`, `image` (local paths) | cover catalogues | image moved to `cover-image-catalogue/`; `key` |
| `CreatedOn`, `CreationDate`, `CreatedDate`, `createdDate`, `announcementCreatedOn`, `CreatedBy`, `LastModified`, `LastModifiedBy`, `ModifiedBy`, `LastModifiedOn` | many | Block A (`createdAt`, `createdBy`, `modifiedAt`, `modifiedBy`) |
| `Approver`, `Approved/RejectedBy`, `NotifiedBy`, `NotificationMessage`, `CancelledBy`, `CancelledDate`, `ReasonForCancel` | campaigns | Block P |

## A.3 Data to fix before migrating

- **End times:** the click file shows one campaign with `Auto End` instead of
  an end date. Give it a real `endAt` (its last send time is a fair choice);
  every campaign needs one.
- **IDs:** renumber every ID to the formats in §0.2 (`CAMP-001` → `CMP-00001`,
  `SC-001` → `SC-00001`, `TP-001`/`TP-000015` → 5 digits, `em-001` →
  `SID-00001`).
- **Broken links:** training allocations point at `TP-00006` to `TP-00016`,
  but only 5 paths exist. Campaigns point at scenarios (`SC-022` …) that
  aren't in the scenario file.
- **Covers:** `CovImg-001.png` (a file name) becomes `CovImg-00001` (an ID).
  Inline HTML thumbnails on videos, quizzes and certificates each get a
  catalogue cover.
- **Senders:** 20 of the 24 sender addresses used by campaigns must be
  registered in `sender-identities` first.
- **Statuses and typos:** `Published` → `SCHEDULED`/`ONGOING`/`COMPLETED` by
  date. `evaluted`/`evalutad` → `COMPLETED`.
- **Quiz:** `TQ-00001` questions 06–10 are copies of question 05.
- **Outcome rows:** the click file has rows only for people who clicked. The
  campaign's list fills in everyone else with `successfullySent = YES`,
  `trained` and `evaluated` `NOT_APPLICABLE`, and every other outcome `NO`,
  unless the report file says otherwise. Click rows keep their `Trainined`
  value as `trained`; their `evaluated` comes from the matching training
  allocation. Five report
  rows say `Reported: Yes, Opened: No`; they keep exactly those values.
- **Placeholders:** `{{userName}}` → `@UserName`.
- **Empty values:** `"NA"` and `None` are left out of the row.

---
