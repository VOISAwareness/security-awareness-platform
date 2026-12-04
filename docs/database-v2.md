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
can get the same ID. All counters have 5 digits, except users, who keep the
6-digit `VSLD-` display ID.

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
| User (display ID) | `VSLD-000000` | `VSLD-000001` | same |
| Draft | `d-<uuid>` | `d-7f21c9e4…` | none |

- **Drafts get a random ID, not a counter ID.** The real ID is taken only when
  the draft is first published, so abandoned drafts leave no gaps.
- **A person's key is their lower-cased email.** The email is unique, so it is
  the key everywhere. `VSLD-` is a display ID only.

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

### 0.5 Drafts tables share one shape

The four drafts tables (`scenarios-drafts`, `campaigns-drafts`,
`announcement-templates-drafts`, `announcement-rollout-drafts`) and
`landing-page-catalogue-drafts` hold editor session state: whatever the author
has typed so far, saved as they go. They stay **separate tables** for
readability, but they all have this shape:

PK `ownerEmail` · SK `draftId` · GSI `targetId-index` (`targetId`)

| Column | Type | Example | Purpose |
|---|---|---|---|
| `ownerEmail` **PK** | S | `sarah.jenkins@vshield-demo.example` | Whose draft (drafts are private to their author) |
| `draftId` **SK** | S | `d-7f21c9e4-…` | See §0.2 |
| `targetId` **GSI** | S | `SC-00004`, or absent | The published record this draft edits. Absent for a brand-new record |
| `activeStep` | S | `emailDetails` | Which wizard step or tab to reopen on |
| `summary` | M | `{name:"Password expiry", subject:"…", coverImageId:"CovImg-00001"}` | What the Drafts card shows, without opening the form |
| `formState` | M | the main table's columns, all optional | The form so far: the same column names as the main table, so publishing is a straight copy |
| `formStateZ` | B | zlib bytes | Used **instead of** `formState` when the form is over 300 KB (DynamoDB's item limit is 400 KB) |
| `mediaKeys` | L | `["scenario-media/d-7f21c9e4/banner.png"]` | Pictures this draft uploaded. Used later by the cleanup rule |
| `rev` | N | `14` | Save counter: autosave writes only if `rev` matches, so two open tabs can't overwrite each other |
| `lastSavedAt` | S | `2026-11-28T14:02:00Z` | |
| Standard fields | | Block A | |

### 0.6 Media lives in S3, rows hold only keys

- **Draft and published media share one folder per entity**, for example
  `scenario-media/`. Each object carries an S3 tag `mediaState=draft` or
  `mediaState=published`. Publishing changes only the tag, never the key, so no
  links break. The cleanup rule for orphaned drafts comes later.
- **Key pattern:** `<folder>/<record ID or draftId>/<uuid>-<file name>`.
- **Covers are never uploaded.** Every cover or thumbnail is a `coverImageId`
  pointing into `cover-image-catalogue/`: scenarios, announcement templates and
  roll-outs, training paths, videos, quizzes, certificates and packages. There
  are no per-entity cover folders.
- **In-body pictures** (a logo or banner placed in an email or browser page)
  are uploads and do live in the entity's media folder. Recipients' mail
  clients load them, so they are served through CloudFront.
- **A campaign or roll-out freezes its content at launch.** Its body is copied
  from the scenario or template, the pictures that body uses are copied into
  `campaign-media/` or `announcement-rollout-media/`, and the body's links are
  rewritten to point at the copies. Editing or deleting the scenario later can
  then never change an email that was already sent. This is the **one
  deliberate copy** in the model; `scenarioId` or `templateId` records where it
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

---

# 1. Operational application data

## 1.0 Overview

### DynamoDB tables (24)

| # | Table | One row is | Key | Points at | S3 folder beside it |
|---|---|---|---|---|---|
| **Scenarios & landing pages** | | | | | |
| 1 | `scenarios-drafts` | an unfinished scenario | `ownerEmail` + `draftId` | scenarios | `scenario-media` |
| 2 | `scenarios` | a reusable phishing lure (email + browser page) | `scenarioId` | landing page, path, sender, cover | `scenario-media` |
| 3 | `landing-page-catalogue-drafts` | an unfinished landing page | `ownerEmail` + `draftId` | landing pages | `landing-page-media` |
| 4 | `landing-page-catalogue` | the page shown after a person is caught | `landingPageId` | none | `landing-page-media` |
| **Campaigns** | | | | | |
| 5 | `campaigns-drafts` | an unfinished campaign | `ownerEmail` + `draftId` | campaigns | `campaign-media` |
| 6 | `campaigns` | one phishing simulation | `campaignId` | scenario, landing page, path, user list, sender | `campaign-media` |
| 7 | `campaign-outcome` | one recipient in one campaign | `campaignId` + `recipientEmail` | campaign, user | `campaign-outcome-report-csv` |
| **Announcements** | | | | | |
| 8 | `announcement-templates-drafts` | an unfinished template | `ownerEmail` + `draftId` | templates | `announcement-template-media` |
| 9 | `announcement-templates` | a reusable real communication | `templateId` | sender, cover | `announcement-template-media` |
| 10 | `announcement-rollout-drafts` | an unfinished roll-out | `ownerEmail` + `draftId` | roll-outs | `announcement-rollout-media` |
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
| 1 | `scenario-media/` | `<SC-id or draftId>/<uuid>-<file>` | Pictures inside scenario emails and browser pages | `scenarios` |
| 2 | `landing-page-media/` | `<LP-id or draftId>/<uuid>-<file>` | Pictures inside landing pages | `landing-page-catalogue` |
| 3 | `campaign-media/` | `<CMP-id or draftId>/<uuid>-<file>` | Pictures in a campaign's frozen email and page | `campaigns` |
| 4 | `campaign-outcome-report-csv/` | `<CMP-id>/<yyyymmddThhmmssZ>.csv` | Each SharePoint export of reported emails, kept unchanged as the audit copy | `campaign-outcome` |
| 5 | `announcement-template-media/` | `<ANT-id or draftId>/<uuid>-<file>` | Pictures inside templates | `announcement-templates` |
| 6 | `announcement-rollout-media/` | `<ANC-id or draftId>/<uuid>-<file>` | Pictures in a roll-out's frozen email | `announcement-rollout` |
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

An unfinished scenario: the editor's session state. It has the shared drafts
shape from §0.5, and its `formState` holds §1.2's columns. Its pictures go to
`scenario-media/<draftId>/`.
**Early draft:** none.

### 1.2 `scenarios`: reusable phishing lures

A ready-to-use lure: the email, the browser page a click opens, and which
landing page and training path follow. Campaigns start from one.

PK `scenarioId` · **Early draft:** `ScenariosData (1).json` · **Blocks:** A, D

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
| `copyOf` | S | `SC-00003`: set when made with "Duplicate" | none (exists in the app) |
| Standard fields | | Blocks A + D | `CreatedOn` → `createdAt` |

### 1.3 `landing-page-catalogue-drafts`

An unfinished landing page. It has the shared drafts shape (§0.5), and its
`formState` holds §1.4's columns. **Early draft:** none.

### 1.4 `landing-page-catalogue`: the page after a person is caught

PK `landingPageId` · **Early draft:** `LandingPageCatalogues (1).json` · **Blocks:** A, D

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

An unfinished campaign. It has the shared drafts shape (§0.5), and its
`formState` holds §1.6's columns. The two `Drafted` campaigns in
`CampaignsData (2).json` belong here. **Early draft:** those two rows.

### 1.6 `campaigns`: one phishing simulation

PK `campaignId` · GSI `status-startAt-index` (`status` + `startAt`) ·
**Early draft:** `CampaignsData (2).json` · **Blocks:** A, P

| Column | Type | Example | Was |
|---|---|---|---|
| `campaignId` **PK** | S | `CMP-00001` | `campaignId` (`CAMP-001`) |
| `status` **GSI** | S | `COMPLETED` (`PENDING｜REJECTED｜NOTIFIED｜EXPIRED｜SCHEDULED｜CANCELLED｜ON_HOLD｜ONGOING｜COMPLETED`); `COMPLETED` = a successful campaign | `CampaignStatus`. See note 1 |
| `campaignTitle` | S | `Q2 Global SSO Synchronization Simulation` | `CampaignTitle` |
| `campaignDescription` | S | `Organization-wide high-urgency credential verification check…` | `CampaignDescription` |
| `startType` | S | `SCENARIO` / `START_FRESH` | `CampaignStartType` |
| `scenarioId` | S | `SC-00001` → §1.2: absent when `START_FRESH` | `ScenarioID` |
| `isTestCampaign` | BOOL | `false`: test campaigns go only to verified test identities and award no points | `TestCampaign` |
| `startAt` **GSI sort** | S | `2026-11-01T09:00:00Z` | `StartTime` |
| `endAt` | S | `2026-11-25T17:00:00Z` | `EndTime` |
| `timeZone` | S | `Europe/London`: the zone the author entered times in | none |
| `autoEndPostCompletion` | BOOL | `true` | `AutoEndPostCompletion` |
| `senderIdentityId` | S | `SID-00001` → §1.22 | `SenderEmailID` (24 addresses in the file, only 4 registered. See note 2) |
| `senderName` | S | `Password Notification` | `SenderName` |
| `emailSubject` | S | `@UserName, your account password has expired` | `EmailSubject` |
| `emailBodyHtml` | S | `<!DOCTYPE html>…`: frozen at launch (§0.6) | `EmailBody` |
| `browserPageHtml` | S | `<div class="vshield-page">…</div>`: frozen at launch | none (exists in the app) |
| `landingPageId` | S | `LP-00001` → §1.4 | `LandingPageID` |
| `trainingPathId` | S | `TP-00001` → §1.13 | `TrainingPathID` |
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
| trained, evaluated | *not stored here* | Looked up from `training-assignments` with the same campaign and email (§1.18) |

PK `campaignId` · SK `recipientEmail` · GSI `trackingToken-index`
(`trackingToken`) · GSI `recipientEmail-sentAt-index` (`recipientEmail` +
`sentAt`: one person's history) · **Early draft:**
`SentCamapignsClickData (1).json`, `SentCamapignsReportData (1).json` ·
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
| Standard fields | | Block A (`createdBy` = `system:email-sender`) | |

**Not stored, because they are looked up:** the campaign's name, status, list
and dates (from `campaigns` and `userlists-data`), and `Trainined` (from
`training-assignments`). Rule for reading trained/evaluated from the
assignment: `COMPLETED`/`PASSED` → `YES`; not finished before `dueAt` →
`NOT_YET`; past `dueAt` unfinished → `NO`; no assignment → `NOT_APPLICABLE`.

---

## C. Announcements

### 1.8 `announcement-templates-drafts`

An unfinished template. It has the shared drafts shape (§0.5), and its
`formState` holds §1.9's columns. **Early draft:** none.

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
| Standard fields | | Blocks A + D | `announcementCreatedOn` → `createdAt` |

### 1.10 `announcement-rollout-drafts`

An unfinished roll-out. It has the shared drafts shape (§0.5), and its
`formState` holds §1.11's columns. **Early draft:** none.

### 1.11 `announcement-rollout`: one sending of an announcement

PK `rolloutId` · GSI `status-startAt-index` (`status` + `startAt`) ·
**Early draft:** none (designed from the agreed roll-out wizard) · **Blocks:** A, P

| Column | Type | Example | Was |
|---|---|---|---|
| `rolloutId` **PK** | S | `ANC-00001` | none |
| `templateId` | S | `ANT-00001` → §1.9 | none |
| `status` **GSI** | S | `ONGOING`: same list as campaigns (§1.6) | none |
| `rolloutTitle` | S | `Cyber Security Month 2026: wave 1` | none |
| `rolloutDescription` | S | `All staff in India and Egypt.` | none |
| `isTestRollout` | BOOL | `false` | none |
| `startAt` **GSI sort** / `endAt` | S | `2026-10-01T09:00:00Z` / `2026-10-31T17:00:00Z` | none |
| `timeZone` | S | `Asia/Kolkata` | none |
| `senderIdentityId` / `senderName` | S | `SID-00003` / `Security Team` | none |
| `emailSubject` / `emailBodyHtml` | S | frozen at launch (§0.6) | none |
| `onClickAction` | S | `ACK_ONLY` / `ACK_AND_TRAINING` / `ACK_AND_MYSPACE` | none (agreed On-Click options) |
| `trainingAttached` | BOOL | `true`: only with `ACK_AND_TRAINING` | none |
| `trainingPathId` | S | `TP-00002` → §1.13 | none |
| `trainingMandatory` | S | `YES` / `NO` / `NOT_APPLICABLE` (no training) | none |
| `trainingExpireType` | S | `DATE` / `DAYS` | none |
| `trainingExpireDate` | S | `2026-11-15T23:59:59Z`, when `DATE` | none |
| `trainingExpireDays` | N | `14`, when `DAYS`: counted from when the person acknowledges | none |
| `userListId` | S | `UL-00003` → §1.20 | none |
| `mediaKeys` | L | `["announcement-rollout-media/ANC-00001/7d0a-banner.png"]` | none |
| `sendStartedAt` / `sendCompletedAt` | S | `2026-10-01T09:00:03Z` | none |
| `stats` | M | `{recipients:420, sent:418, acknowledged:50}`, *cache* from §1.12 | `announcementAcknowledged` |
| Standard fields | | Blocks A + P | |

The acknowledgement points (default +30) and, when training is attached, the
trained and evaluated points live in `gamification-rules` under
`scopeId = ANC-00001` (§1.23), not on this row.

### 1.12 `announcement-outcome`: one recipient in one roll-out

There's no report button on a real announcement, so this table stores only
sending and acknowledgement, per announcement per person.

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
| Standard fields | | Block A | |

Trained and evaluated are looked up from `training-assignments`, as for
campaigns.

---

## D. Training

### 1.13 `training-paths`: a course made of IDs

A path holds **only the IDs** of its parts, never their content.

PK `trainingPathId` · **Early draft:** `TrainingPath.json` (the three copies
are identical) · **Blocks:** A, D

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

PK `trainingVideoId` · **Early draft:** `TrainingVideos.json` (a superset of
the `(1)` copy) · **Blocks:** A, D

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

PK `trainingQuizId` · **Early draft:** `TrainingQuiz.json` (a superset of the
`(1)` copy) · **Blocks:** A, D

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

PK `trainingCertificateId` · **Early draft:** `TrainingCertificate.json`
(a superset of the `(1)` copy) · **Blocks:** A, D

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
| `dueAt` | S | `2026-03-15T23:59:59Z` | `dueDate` |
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

**Not stored:** `userId` (looked up from `master-user-database`), `dueInDays`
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

PK `userEmail` · GSI `userId-index` (`userId`) · GSI
`department-index` (`department` + `userEmail`) · **Early draft:**
`MasterUserData (1).json` · **Blocks:** A, D

| Column | Type | Example | Was |
|---|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` | `UserEMailID` |
| `userId` **GSI** | S | `VSLD-000001`: display ID | `UserID` |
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
| `coverImageId` | string | `CovImg-00001` | `CoverImageID` (`CoverImageCatalogue (1).json`), `id` (`imageCatalogue.json`) |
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

1. **Draft.** The author works in `campaigns-drafts`. Pictures go to
   `campaign-media/<draftId>/` tagged `draft`.
2. **Submit.** The real `CMP-` ID is taken, the row moves to `campaigns` with
   status `PENDING`, and Block P records the submission.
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
   `training-assignments` row. Its progress writes `trained` and `evaluated`
   ledger rows.
9. **End.** At `endAt` (or as soon as everything is sent, if
   `autoEndPostCompletion`), the status becomes `COMPLETED`. `stats` and each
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
   row is created. Its `dueAt` comes from `trainingExpireDate`, or from the
   acknowledgement time plus `trainingExpireDays`.
5. **At `endAt`:** rows still `NOT_YET` become `NO`.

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
| `ScenariosData (1).json` | `scenarios` | |
| `LandingPageCatalogues (1).json` | `landing-page-catalogue` | |
| `CampaignsData (2).json` | `campaigns` (+ 2 `Drafted` rows → `campaigns-drafts`) | |
| `SentCamapignsClickData (1).json` | `campaign-outcome` | merged |
| `SentCamapignsReportData (1).json` | `campaign-outcome` | merged |
| `AnnouncementData.json` | `announcement-templates` | old format: scenario bodies under `ANC-` IDs |
| `TrainingPath.json`, `(1)`, `(2)` | `training-paths` | the three are identical |
| `TrainingVideos.json` | `training-videos` | `(1)` is a subset |
| `TrainingQuiz.json` | `training-quizzes` | `(1)` is a subset |
| `TrainingCertificate.json` | `training-certificates` | `(1)` is a subset |
| `TrainingAllocationData.json` | `training-assignments` | |
| `MyTrainingData.json`, `(1)` | `training-assignments` | identical older copies of the allocation file |
| `MasterUserData (1).json` | `master-user-database` | |
| `UserDLsData.json` | `userlists-data` + `userlists-recipient-wise` | each `EMailIDs` entry becomes one row |
| `EmailIDsAndDomains.json` | `sender-identities` | |
| `GamificationData.json` | `gamification-rules` (`DEFAULT` row) | event rows become columns |
| `CoverImageCatalogue (1).json`, `imageCatalogue.json` | `cover-image-catalogue/index.json` | merged; `title` comes from the second |

## A.2 Fields that aren't a column of their own

Every other field in the files is a column, shown in the **Was** column of its
table. These are the rest, and where each one went:

| Old field | File | Where it went |
|---|---|---|
| `CamapignName`, `CamapignCurrentStatus` | click file | looked up: `campaigns.campaignTitle`, `campaigns.status` |
| `RecipientListID`, `RecipientListName`, `RecipientListUploadType` | click file | looked up: `campaigns.userListId` → `userlists-data` |
| `Scheduled Start Date`, `Scheduled End Data` | click file | looked up: `campaigns.startAt`, `campaigns.endAt` |
| `LastDataRefreshTime` | click file | `campaigns.lastOutcomeRefreshAt` |
| `Details[].Trainined` | click file | looked up: `training-assignments.trainingStatus` (§1.7) |
| `EmailIDsListed` | campaigns | a hidden list: `userlists-data` + `userlists-recipient-wise` rows |
| `announcementAcknowledged` | announcements | count → `announcement-rollout.stats`; points → `gamification-rules.acknowledged` |
| `announcementDifficulty` | announcements | **dropped**: a scenario field; announcements aren't tests |
| `announcementLandingPageId` | announcements | **dropped**: announcements have no landing page; the On-Click action (`onClickAction`) replaces it |
| `TotalEmailIDsCount` | user lists | `userlists-data.memberCount` (*cache*) |
| `NumberofTimesUsed` | user lists | computed: campaigns and roll-outs with this `userListId` |
| `usageCount` | sender identities | computed: scenarios, campaigns, roll-outs with this `senderIdentityId` |
| `UsedTime` | training paths | computed: campaigns and roll-outs with this `trainingPathId` |
| `userId` | training files | looked up: `master-user-database.userId` |
| `dueInDays` | training files | computed from `training-assignments.dueAt` |
| `trainingPoints`, `evaluationPoints` | training files | `points-ledger` rows `…#TRAINED`, `…#EVALUATED` |
| `trainingTotalPoints` | training files | the source's `gamification-rules` row (`trained` + `evaluated`) |
| `EventOperation`, `PointsAssigned` | gamification | became the event columns of `gamification-rules` |
| `TrainingVideo` (local path) | videos | file moved to S3; `videoKey` |
| `CoverImagePng`, `image` (local paths) | cover catalogues | image moved to `cover-image-catalogue/`; `key` |
| `CreatedOn`, `CreationDate`, `CreatedDate`, `createdDate`, `announcementCreatedOn`, `CreatedBy`, `LastModified`, `LastModifiedBy`, `ModifiedBy`, `LastModifiedOn` | many | Block A (`createdAt`, `createdBy`, `modifiedAt`, `modifiedBy`) |
| `Approver`, `Approved/RejectedBy`, `NotifiedBy`, `NotificationMessage`, `CancelledBy`, `CancelledDate`, `ReasonForCancel` | campaigns | Block P |

## A.3 Data to fix before migrating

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
  campaign's list fills in everyone else with `successfullySent = YES` and
  every other outcome `NO`, unless the report file says otherwise. Five report
  rows say `Reported: Yes, Opened: No`; they keep exactly those values.
- **Placeholders:** `{{userName}}` → `@UserName`.
- **Empty values:** `"NA"` and `None` are left out of the row.

---
