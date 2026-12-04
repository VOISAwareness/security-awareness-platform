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
- **Column names are camelCase**, with no `/`, `%`, `(` or spaces.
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

| Record | Format | Example |
|---|---|---|
| Scenario | `SC-00000` | `SC-00001` |
| Campaign | `CMP-00000` | `CMP-00001` |
| Announcement template | `ANT-00000` | `ANT-00001` |
| Announcement roll-out | `ANC-00000` | `ANC-00001` |
| Training path | `TP-00000` | `TP-00001` |
| SCORM package | `SP-00000` | `SP-00001` |
| Training video | `TV-00000` | `TV-00001` |
| Training certificate | `TC-00000` | `TC-00001` |
| Training quiz | `TQ-00000` | `TQ-00001` |
| Landing page | `LP-00000` | `LP-00001` |
| User list | `UL-00000` | `UL-00001` |
| Sender identity | `SID-00000` | `SID-00001` |
| Cover image | `CovImg-00000` | `CovImg-00001` |

- **A draft takes its real ID the moment the author presses Create new.** A
  new scenario's draft is `SC-00025` from the first save, and it keeps
  `SC-00025` when it is published. There is no separate draft ID and nothing
  to renumber at publish. Drafts that are abandoned leave gaps in the numbers;
  an ID is never reused.
- **A person's key is their lower-cased email.** The email is unique, so it is
  the key everywhere. There is no separate user ID.

### 0.3 Values

- **Dates and times** are ISO 8601 in UTC, for example `2026-08-10T09:00:00Z`.
  Where
  the author's local time matters, a separate `timeZone` column holds the
  zone (`Europe/London`).
- **Yes/No outcomes** are stored as upper-case enums: `YES`, `NO`, and where a
  third state exists `NOT_YET` or `NOT_APPLICABLE`. Plain on/off settings
  (`isTestCampaign`) are `BOOL`.
- **Statuses** are upper-case enums (`ONGOING`, `ON_HOLD`).
- **Numbers are numbers.** `"0"`, `"0%"` and `"10 days"` become `0`, `0` and a
  date the screen counts down to.
- **Placeholders** in subjects, bodies and certificates all use one style:
  `@UserName`.

### 0.4 Standard fields: no record without who and when

Every table carries the same set of standard fields, so no record is ever
missing who changed it or when. Each table states which blocks it carries.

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

Who is *asked* to approve and who actually *decided* are separate columns, and
an approver's comment is kept apart from a notification message.

| Column | Type | Example |
|---|---|---|
| `submittedBy` | S | `sarah.jenkins@vshield-demo.example` |
| `submittedAt` | S | `2026-10-01T11:30:00Z` |
| `submissionComment` | S | `Q2 SSO wave, finance only.` |
| `assignedApprover` | S | `uma.verma@vshield-demo.example` |
| `decision` | S | `APPROVED` / `REJECTED` |
| `decidedBy` | S | `uma.verma@vshield-demo.example` |
| `decidedAt` | S | `2026-10-02T15:45:12Z` |
| `decisionComment` | S | `Looks solid. Verified the template against the brand kit.` |
| `notifiedBy` | S | `uma.verma@vshield-demo.example` |
| `notifiedAt` | S | `2026-10-02T16:00:00Z` |
| `notificationMessage` | S | `Please change the sender name before resubmitting.` |
| `cancelledBy` | S | `mary.james@vshield-demo.example` |
| `cancelledAt` | S | `2026-10-01T18:15:20Z` |
| `cancelReason` | S | `Clashed with the VPN maintenance window.` |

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
- **Counts are never typed in by hand.** List sizes, how often a list, sender
  or path is used, acknowledgement totals and a person's hook rate are all
  computed from the rows they summarise.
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

### 1.2 `scenarios`: reusable phishing lures

A ready-to-use lure: the email, the browser page a click opens, and which
landing page and training path follow. Campaigns start from one.

PK `scenarioId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `scenarioId` **PK** | S | `SC-00001` |
| `scenarioName` | S | `Immediate Password Verification Required` |
| `description` | S | `High-urgency simulated IT credential verification prompt…` |
| `campaignType` | S | `CREDENTIAL_THEFT` (`CREDENTIAL_THEFT｜HELPDESK_IMPERSONATION｜DATA_ENTRY｜CLICK`) |
| `targetAudience` | S | `All Employees` |
| `motivator` | S | `Urgency / Fear / Security` |
| `difficulty` | S | `LOW` (`LOW｜MEDIUM｜HIGH`) |
| `senderIdentityId` | S | `SID-00001` → §1.22 |
| `senderName` | S | `Password Notification`: the display name for this lure; it can differ per lure for the same address |
| `emailSubject` | S | `@UserName, your account password has expired` |
| `emailBodyHtml` | S | `<!DOCTYPE html><html>…</html>`: pictures referenced by URL, never inline |
| `browserPageHtml` | S | `<div class="vshield-page">…</div>`: the page a click opens, with its On-Click actions |
| `coverImageId` | S | `CovImg-00001` → §1.25 |
| `landingPageId` | S | `LP-00001` → §1.4 |
| `trainingPathId` | S | `TP-00001` → §1.13 |
| `mediaKeys` | L | `["scenario-media/SC-00001/3f2a-logo.png"]` |
| `copyOf` | S | `SC-00003`: set when made with Clone, the only way to change a published scenario (§0.5) |
| Standard fields | | Blocks A + D |

### 1.3 `landing-page-catalogue-drafts`

A landing page not yet published. Same columns and key as §1.4 (see §0.5),
plus `activeStep`. 

### 1.4 `landing-page-catalogue`: the page after a person is caught

PK `landingPageId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `landingPageId` **PK** | S | `LP-00001` |
| `landingPageName` | S | `Blue Security Alert Landing Page` |
| `description` | S | `Standard corporate blue notification informing the employee…` |
| `landingPageHtml` | S | `<div style="width:100%;min-height:480px;…">…</div>` |
| `coverImageId` | S | `CovImg-00012` → §1.25: the gallery thumbnail |
| `mediaKeys` | L | `["landing-page-media/LP-00001/9c1e-shield.png"]` |
| Standard fields | | Blocks A + D |

---

## B. Campaigns

### 1.5 `campaigns-drafts`

A campaign not yet submitted. Same columns and key as §1.6 (see §0.5), plus
`activeStep`; `status` and the Block P columns are left out until it is
submitted.

### 1.6 `campaigns`: one phishing simulation

PK `campaignId` · GSI `status-startAt-index` (`status` + `startAt`) · **Blocks:** A, P

| Column | Type | Example |
|---|---|---|
| `campaignId` **PK** | S | `CMP-00001` |
| `status` **GSI** | S | `COMPLETED` (`PENDING｜REJECTED｜NOTIFIED｜EXPIRED｜SCHEDULED｜CANCELLED｜ON_HOLD｜ONGOING｜COMPLETED`); `COMPLETED` = a successful campaign |
| `campaignTitle` | S | `Q2 Global SSO Synchronization Simulation` |
| `campaignDescription` | S | `Organization-wide high-urgency credential verification check…` |
| `startType` | S | `SCENARIO` / `START_FRESH` |
| `scenarioId` | S | `SC-00001` → §1.2: absent when `START_FRESH` |
| `campaignType` | S | `CREDENTIAL_THEFT`: same list as scenarios. Copied from the scenario for `SCENARIO`; chosen in the UI for `START_FRESH` |
| `targetAudience` | S | `Finance Department`: as above |
| `difficulty` | S | `MEDIUM` (`LOW｜MEDIUM｜HIGH`): as above |
| `isTestCampaign` | BOOL | `false`: test campaigns go only to verified test identities and award no points |
| `startAt` **GSI sort** | S | `2026-11-01T09:00:00Z` |
| `endAt` | S | `2026-11-25T17:00:00Z`: **required**. The campaign ends at this time, never earlier |
| `timeZone` | S | `Europe/London`: the zone the author entered times in |
| `senderIdentityId` | S | `SID-00001` → §1.22 |
| `senderName` | S | `Password Notification` |
| `emailSubject` | S | `@UserName, your account password has expired` |
| `emailBodyHtml` | S | `<!DOCTYPE html>…`: frozen at launch (§0.6) |
| `browserPageHtml` | S | `<div class="vshield-page">…</div>`: frozen at launch |
| `landingPageId` | S | `LP-00001` → §1.4 |
| `trainingPathId` | S | `TP-00001` → §1.13 |
| `trainingExpirationDate` | S | `2026-12-10T23:59:59Z`: **required when there is a training path**. Becomes `dueAt` of every training assigned from this campaign (§1.18) |
| `recipientGroupType` | S | `USER_LIST` / `INDIVIDUAL_ENTRY` |
| `userListId` | S | `UL-00001` → §1.20: **always set** |
| `mediaKeys` | L | `["campaign-media/CMP-00001/3f2a-logo.png"]` |
| `trackingBaseUrl` | S | `https://d1xyz.cloudfront.net`: where click and form links point |
| `sendStartedAt` | S | `2026-11-01T09:00:04Z` |
| `sendCompletedAt` | S | `2026-11-01T09:06:41Z` |
| `lastOutcomeRefreshAt` | S | `2026-08-21T16:30:00Z`: when the last report CSV was applied |
| `stats` | M | `{recipients:58, sent:57, opened:31, clicked:9, compromised:4, reported:22}`, *cache* from §1.7 |
| Standard fields | | Blocks A + P |

Per-campaign point values are **not** stored here. They're in
`gamification-rules` under `scopeId = CMP-00001` (§1.23).

1. **Status:** a published campaign is `SCHEDULED`, `ONGOING` or `COMPLETED`
   depending on the dates. The full status list is still to be cleaned up
   (§4).
2. **Sender:** every address a campaign uses must exist in
   `sender-identities`.
3. **Individual entry:** the emails typed in become a hidden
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
`sentAt`: one person's history) ·
**Blocks:** A

| Column | Type | Example |
|---|---|---|
| `campaignId` **PK** | S | `CMP-00001` → §1.6 |
| `recipientEmail` **SK** | S | `sarah.jenkins@vshield-demo.example` → §1.19 |
| `trackingToken` **GSI** | S | `a3f9…` (32 random bytes): **never returned by any API**; logs carry only a 12-character hash prefix |
| `successfullySent` | S | `YES` / `NO` |
| `sentAt` | S | `2026-08-10T09:00:12Z` |
| `sesMessageId` | S | `0109018f…`: matches SES bounce and complaint feedback to the row |
| `sendFailureReason` | S | `BOUNCE_PERMANENT: mailbox does not exist`, only when `NO` |
| `opened` | S | `YES` / `NO` |
| `openedAt` | S | `2026-08-10T10:41:00Z` |
| `clicked` | S | `YES` / `NO` |
| `clickedAt` | S | `2026-08-10T10:47:00Z`: first click |
| `lastClickedAt` | S | `2026-08-10T11:02:00Z` |
| `clickCount` | N | `2` |
| `compromised` | S | `YES` / `NO` / `NOT_APPLICABLE` (the page has no form to submit) |
| `compromisedAt` | S | `2026-08-10T10:49:00Z`: **the time only, never what was typed** (AGENTS.md rule 5) |
| `reported` | S | `YES` / `NO` |
| `reportedAt` | S | `2026-08-10T11:15:00Z`: from the CSV's report-time column |
| `reportSourceKey` | S | `campaign-outcome-report-csv/CMP-00001/20260810T113000Z.csv`: the file that set `reported` |
| `trained` | S | `YES` / `NO` / `NOT_YET` / `NOT_APPLICABLE` (see below) |
| `trainedAt` | S | `2026-08-11T09:30:00Z`: when the last training step was finished |
| `evaluated` | S | `YES` / `NO` / `NOT_YET` / `NOT_APPLICABLE` |
| `evaluatedAt` | S | `2026-08-11T09:42:00Z`: when the quiz was passed |
| Standard fields | | Block A (`createdBy` = `system:email-sender`) |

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
transaction, so they can never disagree. The outcome screen then reads from this table alone.

One row per recipient, not a list of recipients inside the campaign: a list inside one item stops at DynamoDB's 400 KB
item limit (a few thousand recipients) and makes every click rewrite the whole
campaign. The campaign's name, status, list and dates are looked up from
`campaigns` and `userlists-data`, not repeated on every row.

---

## C. Announcements

### 1.8 `announcement-templates-drafts`

A template not yet published. Same columns and key as §1.9 (see §0.5), plus
`activeStep`. 

### 1.9 `announcement-templates`: reusable real communications

The announcement equivalent of a scenario: a real (not simulated) message to
reuse. Email only; there's no browser page and no training step here (the path
is chosen at roll-out).

PK `templateId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `templateId` **PK** | S | `ANT-00001` |
| `templateName` | S | `Cyber Security Month kickoff` |
| `description` | S | `Company-wide kickoff note for October.` |
| `category` | S | `AWARENESS` |
| `targetAudience` | S | `All Employees` |
| `senderIdentityId` | S | `SID-00003` → §1.22 |
| `senderName` | S | `Security Team` |
| `emailSubject` | S | `@UserName, Cyber Security Month starts today` |
| `emailBodyHtml` | S | `<!DOCTYPE html>…`: contains the acknowledgement button |
| `coverImageId` | S | `CovImg-00014` → §1.25 |
| `suggestedTrainingPathId` | S | `TP-00002` → §1.13: pre-selected at roll-out, can be changed |
| `mediaKeys` | L | `["announcement-template-media/ANT-00001/7d0a-banner.png"]` |
| `copyOf` | S | `ANT-00002`: set when made with Clone, the only way to change a published template (§0.5) |
| Standard fields | | Blocks A + D |

### 1.10 `announcement-rollout-drafts`

A roll-out not yet submitted. Same columns and key as §1.11 (see §0.5), plus
`activeStep`; `status` and the Block P columns are left out until it is
submitted. 

### 1.11 `announcement-rollout`: one sending of an announcement

**Same foundation as `campaigns` (§1.6).** A roll-out has the campaign's columns under the same names, in the
same order, except where the table below says otherwise. The differences are
only what a real announcement doesn't have (scenario, landing page, browser
page, report data) and what it has instead (template, On-Click action,
training deadline).

PK `rolloutId` · GSI `status-startAt-index` (`status` + `startAt`) · **Blocks:** A, P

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
| `stats` | M | `{recipients:420, sent:418, acknowledged:50, trained:31, evaluated:28}`, *cache* from §1.12 | same idea, other counts |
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
`recipientEmail-sentAt-index` · **Blocks:** A

| Column | Type | Example |
|---|---|---|
| `rolloutId` **PK** | S | `ANC-00001` → §1.11 |
| `recipientEmail` **SK** | S | `aarav.patel@vshield-demo.example` → §1.19 |
| `trackingToken` **GSI** | S | `b71c…`: never returned by any API |
| `successfullySent` | S | `YES` / `NO` |
| `sentAt` | S | `2026-10-01T09:00:10Z` |
| `sesMessageId` | S | `0109018f…` |
| `sendFailureReason` | S | `BOUNCE_PERMANENT: …` |
| `acknowledged` | S | `NOT_YET` when sent → `YES` on click; `NO` once `endAt` passes without one |
| `acknowledgedAt` | S | `2026-10-01T10:12:00Z` |
| `trained` / `trainedAt` | S | `NOT_YET` / `2026-10-03T12:00:00Z`: as in §1.7; `NOT_APPLICABLE` unless `ACK_AND_TRAINING` |
| `evaluated` / `evaluatedAt` | S | `YES` / `2026-10-03T12:20:00Z`: as in §1.7 |
| Standard fields | | Block A |

Same columns as `campaign-outcome` (§1.7), apart from the report and click
columns a real announcement doesn't have, and `acknowledged` in their place.
`trained` and `evaluated` follow the same steps as for campaigns, with
"acknowledged" in place of "clicked".

---

## D. Training

### 1.13 `training-paths`: a course made of IDs

A path holds **only the IDs** of its parts, never their content.

PK `trainingPathId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `trainingPathId` **PK** | S | `TP-00001` |
| `trainingPathName` | S | `Anti-Phishing & Social Engineering Remediation Path` |
| `description` | S | `Core remediation curriculum combining header analysis and…` |
| `coverImageId` | S | `CovImg-00001` → §1.25 |
| `videoIds` | L | `["TV-00001","TV-00002"]` → §1.14 |
| `packageIds` | L | `["SP-00001"]` → §1.15 |
| `quizIds` | L | `["TQ-00001"]` → §1.16 |
| `certificateId` | S | `TC-00001` → §1.17: one certificate per path |
| `itemOrder` | L | `["TV-00001","TV-00002","SP-00001","TQ-00001"]`: the order the learner sees |
| Standard fields | | Blocks A + D |

How often a path is used is not stored. It's the number of campaigns and roll-outs whose
`trainingPathId` is this path.

### 1.14 `training-videos`

PK `trainingVideoId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `trainingVideoId` **PK** | S | `TV-00001` |
| `trainingVideoName` | S | `Spotting Deceptive Email Lures & Headers` |
| `description` | S | `Comprehensive guide on analyzing suspicious sender domains…` |
| `coverImageId` | S | `CovImg-00021` → §1.25 |
| `videoKey` | S | `training-videos/TV-00001/spotting-lures.mp4` |
| `contentType` | S | `video/mp4` |
| `sizeBytes` | N | `48211934` |
| `durationSeconds` | N | `412`: lets a watch count as complete |
| Standard fields | | Blocks A + D |

### 1.15 `training-packages`: SCORM / HTML5 courses

PK `packageId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `packageId` **PK** | S | `SP-00001` |
| `packageName` | S | `Phishing Essentials` |
| `description` | S | `Interactive 20-minute SCORM course.` |
| `coverImageId` | S | `CovImg-00030` → §1.25 |
| `fileName` | S | `phishing-essentials.zip` |
| `zipKey` | S | `scorm-packages/SP-00001/package.zip` |
| `contentPrefix` | S | `scorm-packages/SP-00001/content/` |
| `launchPath` | S | `scormcontent/index.html` |
| `packageStandard` | S | `SCORM_1_2` (`SCORM_1_2｜SCORM_2004｜HTML5`) |
| `sizeBytes` | N | `19293798` |
| `contentStatus` | S | `READY` (`PENDING｜EXTRACTING｜READY｜FAILED`) |
| Standard fields | | Blocks A + D |

### 1.16 `training-quizzes`

PK `trainingQuizId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `trainingQuizId` **PK** | S | `TQ-00001` |
| `trainingQuizName` | S | `Phishing Detection Fundamentals Assessment` |
| `description` | S | `Tests foundational knowledge on identifying spoofed senders…` |
| `coverImageId` | S | `CovImg-00025` → §1.25 |
| `completionThreshold` | N | `80`: pass mark, percent |
| `questions` | L of M | `[{questionId:"Q01", question:"What is the primary indicator…", options:{A:"…",B:"…",C:"…",D:"…"}, answer:"B"}, …]` |
| Standard fields | | Blocks A + D |

- `questions` is a list, so the order is kept; each has a `questionId`.
- **`answer` is never sent to the browser.** Learner-facing reads strip it, and
  scoring happens in the Lambda.

### 1.17 `training-certificates`: certificate templates

The certificate's HTML lives in the table. The pictures it uses live in
`certificate-media/`. A person's issued certificate is **not** a stored file:
it's this template rendered with the facts on their assignment (§1.18).

PK `trainingCertificateId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `trainingCertificateId` **PK** | S | `TC-00001` |
| `trainingCertificateName` | S | `Certificate of Cyber Awareness & Threat Defense` |
| `description` | S | `Standard certification awarded upon successful completion…` |
| `coverImageId` | S | `CovImg-00031` → §1.25 |
| `certificateHtml` | S | `<!DOCTYPE html>…@UserName…@CompletionDate…` |
| `placeholders` | L | `["@UserName","@CompletionDate","@TrainingPathName","@CertificateNumber"]` |
| `mediaKeys` | L | `["certificate-media/TC-00001/seal.png"]` |
| Standard fields | | Blocks A + D |

### 1.18 `training-assignments`: one person's attempt at one path

Created when a person clicks in a campaign that has training, acknowledges a
roll-out with `ACK_AND_TRAINING`, or starts a path voluntarily.

PK `userEmail` · SK `assignmentId` · GSI `source-index` (`sourceId` +
`userEmail`: everyone assigned from one campaign) · GSI
`path-assignedAt-index` (`trainingPathId` + `assignedAt`) · **Blocks:** A

| Column | Type | Example |
|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` → §1.19 |
| `assignmentId` **SK** | S | `CMP-00001#TP-00001`: `<sourceId>#<pathId>`, or `VOLUNTARY#TP-00001#2026-03-02T10:00:00Z` |
| `sourceType` | S | `CAMPAIGN` / `ANNOUNCEMENT` / `VOLUNTARY` |
| `sourceId` **GSI** | S | `CMP-00001` or `ANC-00001` |
| `trainingPathId` **GSI** | S | `TP-00001` → §1.13 |
| `isMandatory` | BOOL | `true`: from the roll-out's `trainingMandatory` |
| `assignedAt` **GSI sort** | S | `2026-03-02T10:00:00Z` |
| `dueAt` | S | `2026-03-15T23:59:59Z`: the campaign's `trainingExpirationDate`, or the roll-out's date or days (§2.4) |
| `trainingStatus` | S | `PENDING` (`PENDING｜IN_PROGRESS｜COMPLETED｜FAILED`) |
| `evaluationStatus` | S | `NOT_STARTED` (`NOT_STARTED｜IN_PROGRESS｜PASSED｜FAILED`) |
| `videoProgress` | M | `{"TV-00001":{watched:true, watchedAt:"2026-03-03T09:10:00Z"}, "TV-00002":{watched:false}}` |
| `packageProgress` | M | `{"SP-00001":{status:"COMPLETED", completedAt:"…"}}` |
| `quizId` | S | `TQ-00001`: the quiz actually taken |
| `attemptCount` | N | `1` |
| `currentScore` | N | `84`: percent, latest attempt |
| `bestScore` | N | `84` |
| `startedAt` | S | `2026-03-03T09:00:00Z` |
| `lastAttemptAt` | S | `2026-03-04T18:20:00Z` |
| `completedAt` | S | `2026-03-04T18:20:00Z` |
| `certificateId` | S | `TC-00001` → §1.17 |
| `certificateNumber` | S | `TC-00001-000042`: printed on the certificate |
| `certificateIssuedAt` | S | `2026-03-04T18:20:05Z` |
| Standard fields | | Block A |

**Not stored:** days left (computed from `dueAt`) and points. Points earned
are in `points-ledger`; points available are in the source's
`gamification-rules` row.

---

## E. People & audiences

### 1.19 `master-user-database`: every person, whatever their role

The one record of a person. Directory fields come from the directory; the
scores are a **cache** that can be rebuilt from `campaign-outcome`,
`announcement-outcome`, `training-assignments` and `points-ledger`, and is
refreshed whenever those change.

PK `userEmail` · GSI
`department-index` (`department` + `userEmail`) · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` |
| `userName` | S | `Aarav Patel` |
| `managerEmail` | S | `lena.rossi@vshield-demo.example` → another row here |
| `department` **GSI** | S | `Cyber Security` |
| `country` | S | `India` |
| `location` | S | `Pune`: office or site |
| `jobTitle` | S | `Associate` |
| `isActive` | BOOL | `true`: leavers stay for history but stop receiving campaigns |
| `directorySource` | S | `AD` / `CSV` / `SEED` |
| `lastDirectorySyncAt` | S | `2026-12-04T03:00:00Z` |
| `totalPoints` | N | `205`, *cache* from §1.24 |
| `currentBadgeId` | S | `Level1` → `user-badges/Level1.png` |
| `achievementIds` | L | `["FIRST_REPORT","TEN_REPORTS"]` → `user-achievements/` |
| `hookRate` | N | `5.1`: percent clicked, *cache* from §1.7 |
| `reportRate` | N | `76.0`: percent reported, *cache* from §1.7 |
| `riskScore` | N | `22`, *cache*: formula to be agreed (§4) |
| `campaignsInvolvedIn` | N | `5`, *cache* from §1.7 |
| `trainingAssigned` | N | `1`, *cache* from §1.18 |
| `trainingCompleted` | N | `1`, *cache* from §1.18 |
| `statsRefreshedAt` | S | `2026-12-04T03:05:00Z` |
| Standard fields | | Blocks A + D |

Who can use which screen comes from **AD security groups**, outside this
document. No role column is stored here.

### 1.20 `userlists-data`: one recipient list

PK `userListId` · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `userListId` **PK** | S | `UL-00001` |
| `userListName` | S | `Batch 01 – August Campaign Finance Department` |
| `description` | S | `Target group focused on global corporate finance…` |
| `uploadType` | S | `BULK_UPLOAD` / `DISTRIBUTION_LIST` / `INDIVIDUAL_ENTRY` |
| `dlEmail` | S | `egypt-all-employees@dl.vshield-demo.example`, only for `DISTRIBUTION_LIST` |
| `isHidden` | BOOL | `true` for lists made from a campaign's individual entry (§1.6 note 3) |
| `syncSchedule` | S | `rate(3 hours)`, only for synced lists |
| `lastSyncedAt` | S | `2026-12-04T03:00:00Z` |
| `lastSourceKey` | S | `userlists-csv/UL-00001/20261204T030000Z.csv`: the file the members came from |
| `lastSyncStatus` | S | `READY` (`PENDING｜PROCESSING｜READY｜FAILED`) |
| `memberCount` | N | `10`, *cache* from §1.21 |
| Standard fields | | Blocks A + D |

How often a list is used is not stored. It's the number of campaigns and roll-outs
whose `userListId` is this list.

### 1.21 `userlists-recipient-wise`: one person on one list

Only the link. Name, department and everything else are looked up in
`master-user-database`.

PK `userListId` · SK `email` · GSI `email-index` (`email` + `userListId`:
every list a person is on) · **Blocks:** A

| Column | Type | Example |
|---|---|---|
| `userListId` **PK** | S | `UL-00001` → §1.20 |
| `email` **SK** **GSI** | S | `aarav.patel@vshield-demo.example` → §1.19 |
| `sourceKey` | S | `userlists-csv/UL-00001/20261204T030000Z.csv`: the file that added this person |
| Standard fields | | Block A |

An email that isn't in `master-user-database` is rejected at upload, not
stored, so every member can be looked up.

### 1.22 `sender-identities`: allowed "from" addresses

PK `senderIdentityId` · GSI `email-index` (`email`) · **Blocks:** A, D

| Column | Type | Example |
|---|---|---|
| `senderIdentityId` **PK** | S | `SID-00001` |
| `email` **GSI** | S | `no-reply.passwordnotification@vshield-demo.example` |
| `domain` | S | `vshield-demo.example` |
| `defaultDisplayName` | S | `Password Notification`: pre-filled, can be changed per scenario or campaign |
| `description` | S | `Used for simulated IT password reset notification campaigns` |
| `status` | S | `ACTIVE` (`PENDING_VERIFICATION｜ACTIVE｜INACTIVE`): mirrors SES verification |
| `purpose` | S | `SIMULATION` / `ANNOUNCEMENT` |
| Standard fields | | Blocks A + D |

How often a sender is used is not stored. It's the number of scenarios, campaigns and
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

PK `scopeId` · **Blocks:** A

| Column | Type | Example |
|---|---|---|
| `scopeId` **PK** | S | `CMP-00012` (or `DEFAULT`, or `ANC-00003`) |
| `scopeType` | S | `DEFAULT` / `CAMPAIGN` / `ANNOUNCEMENT` |
| `opened` | N | `0` |
| `clicked` | N | `-30` |
| `compromised` | N | `-50` |
| `reported` | N | `80` |
| `trained` | N | `30` |
| `evaluated` | N | `30` |
| `acknowledged` | N | `30`, announcements only |
| `isLocked` | BOOL | `true` |
| `lockedAt` | S | `2026-08-10T10:47:00Z` |
| Standard fields | | Block A |

### 1.24 `points-ledger`: every points award, one row each

The **source of truth** for points: one row per award, never edited. A
correction is a new row that reverses the old one. Totals on
`master-user-database` are only a cache of this table.

PK `userEmail` · SK `entryId` · GSI `source-index` (`sourceId` +
`userEmail`) · **Blocks:** A

| Column | Type | Example |
|---|---|---|
| `userEmail` **PK** | S | `aarav.patel@vshield-demo.example` → §1.19 |
| `entryId` **SK** | S | `CMP-00001#REPORTED`: `<sourceId>#<event>`, unique, so the same event can't be awarded twice |
| `sourceType` | S | `CAMPAIGN` / `ANNOUNCEMENT` / `VOLUNTARY` |
| `sourceId` **GSI** | S | `CMP-00001` |
| `event` | S | `REPORTED` (`OPENED｜CLICKED｜COMPROMISED｜REPORTED｜TRAINED｜EVALUATED｜ACKNOWLEDGED`) |
| `points` | N | `80`: read from the source's `gamification-rules` row at award time |
| `awardedAt` | S | `2026-08-10T11:15:00Z`: when the event happened |
| `reversesEntryId` | S | `CMP-00001#CLICKED`: only on a correction row |
| `reason` | S | `Duplicate click from mail scanner`: only on a correction row |
| Standard fields | | Block A (`createdBy` = `system:points-engine`) |

Test campaigns and test roll-outs never write here.

---

## G. S3 folders in detail

### 1.25 `cover-image-catalogue/`: no table, by design

The catalogue is small (55 images), curated, and uploaded only by a maintainer
script. The app never edits it. One `index.json` read by the Lambda is
cheaper than a table and gives the same result.

| `index.json` field | Type | Example |
|---|---|---|
| `coverImageId` | string | `CovImg-00001` |
| `title` | string | `Password Verification` |
| `tags` | string | `phishing, credential, sso`: what the picker searches |
| `key` | string | `cover-image-catalogue/CovImg-00001.png` |
| `createdAt` | string | `2026-01-15T10:30:00Z` |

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

Read it top to bottom: an **entry point** (yellow) starts a flow, a
**trigger** (purple, a Lambda or scheduled job) does the writing, and the
writes land in the **groups of tables** below. §2.2 to §2.5 then show each flow
on its own, table by table.

```mermaid
flowchart TB
  subgraph ENTRY["① ENTRY POINTS: who or what starts a flow"]
    direction LR
    E1([Author in the app])
    E2([Approver])
    E3([Schedule<br/>startAt · endAt · daily])
    E4([Recipient<br/>clicks · submits · acknowledges])
    E5([Outlook Report button])
    E6([User-list upload<br/>or DL sync])
    E7([Learner<br/>in My Training])
  end

  subgraph TRIG["② TRIGGERS: what writes the data"]
    direction LR
    L1{{Authoring API<br/>save · publish · clone · submit}}
    L2{{Approval API<br/>approve · reject · launch}}
    L3{{Send Lambda + SES}}
    L4{{Tracking Lambda}}
    L5{{Report-ingest Lambda<br/>on a new CSV}}
    L6{{User-list ingest Lambda<br/>on a new CSV}}
    L7{{Training Lambda}}
    L8{{Points engine}}
    L9{{End job<br/>at endAt · due dates}}
  end

  subgraph AUTH["③ AUTHORING"]
    direction TB
    a1[(scenarios-drafts → scenarios)]
    a2[(landing-page-catalogue-drafts → landing-page-catalogue)]
    a3[(announcement-templates-drafts → announcement-templates)]
    a4[(training-paths, videos, packages, quizzes, certificates)]
  end

  subgraph AUD["④ AUDIENCES"]
    direction TB
    u1[/userlists-csv/]
    u2[(userlists-data)]
    u3[(userlists-recipient-wise)]
    u4[(master-user-database)]
    u5[(sender-identities)]
  end

  subgraph SEND["⑤ CAMPAIGNS & ROLL-OUTS"]
    direction TB
    c1[(campaigns-drafts → campaigns)]
    c2[(announcement-rollout-drafts → announcement-rollout)]
    c3[(gamification-rules)]
  end

  subgraph OUT["⑥ OUTCOMES"]
    direction TB
    o0[/campaign-outcome-report-csv/]
    o1[(campaign-outcome)]
    o2[(announcement-outcome)]
  end

  subgraph TRN["⑦ TRAINING & POINTS"]
    direction TB
    t1[(training-assignments)]
    t2[(points-ledger)]
  end

  E1 --> L1
  E2 --> L2
  E3 --> L3
  E3 --> L9
  E4 --> L4
  E5 -->|Power Automate puts a CSV| o0
  E6 -->|CSV lands in S3| u1
  E7 --> L7
  o0 -.S3 event.-> L5
  u1 -.S3 event.-> L6

  L1 --> AUTH
  L1 --> c1
  L1 --> c2
  L2 --> SEND
  L3 -->|one row per recipient| OUT
  L4 -->|clicked · compromised · acknowledged| OUT
  L5 -->|opened · reported| o1
  L6 --> u2
  L6 --> u3
  L4 -->|click or ack with training| t1
  L7 --> t1
  L7 -->|trained · evaluated, same transaction| OUT
  L9 -->|COMPLETED · NO| OUT
  L9 --> SEND
  OUT -->|each first-time event| L8
  t1 --> L8
  L8 --> t2
  t2 -->|totals cache| u4

  class E1,E2,E3,E4,E5,E6,E7 entry
  class L1,L2,L3,L4,L5,L6,L7,L8,L9 trig
  class a1,a2,a3,a4,u2,u3,u4,u5,c1,c2,c3,o1,o2,t1,t2 tbl
  class u1,o0 s3
  classDef entry fill:#FFF4CC,stroke:#B58900,color:#3D2E00,stroke-width:2px
  classDef trig fill:#EDE3FF,stroke:#6B3FD4,color:#2A1260,stroke-width:2px
  classDef tbl fill:#E3F0FB,stroke:#147EBA,color:#0B3A57
  classDef s3 fill:#E6F4E1,stroke:#3F8624,color:#1D3F10
```

**Key:** yellow pill = entry point · purple hexagon = trigger · blue cylinder
= DynamoDB table · green slanted box = S3 folder. Solid arrows write;
dotted arrows are an S3 event starting a Lambda. Every ID reference between
tables (a campaign's `scenarioId`, `userListId` …) is shown in the table
diagram in §3, not here.

## 2.2 A campaign, from draft to points

```mermaid
flowchart TB
  A([Author: Create new or Clone]) --> T1{{Authoring API}}
  T1 -->|takes CMP-00025 · saves as they go| D[(campaigns-drafts)]
  D -->|Submit: same ID, one transaction| C[(campaigns<br/>status PENDING)]
  AP([Approver]) --> T2{{Approval API}}
  T2 -->|APPROVED → SCHEDULED| C
  S1([Schedule: startAt]) --> T3{{Launch + Send Lambda}}
  C --> T3
  T3 -->|freeze body · copy pictures| M[/campaign-media/]
  T3 -->|point values| G[(gamification-rules<br/>scopeId CMP-00025)]
  T3 -->|ONGOING| C
  UL[(userlists-recipient-wise)] -->|each member| T3
  T3 -->|one row per recipient · trackingToken · sent| O[(campaign-outcome)]
  R([Recipient clicks · submits a form]) --> T4{{Tracking Lambda}}
  T4 -->|clicked · compromised| O
  T4 -->|training path on the campaign| TA[(training-assignments<br/>dueAt = trainingExpirationDate)]
  T4 -->|trained · evaluated = NOT_YET| O
  RP([Outlook Report button]) -->|§2.3| T5{{Report-ingest Lambda}}
  T5 -->|opened · reported| O
  L([Learner finishes the path / quiz]) --> T6{{Training Lambda}}
  T6 -->|COMPLETED · PASSED| TA
  T6 -->|trained · evaluated = YES, same transaction| O
  O -->|each first-time event| T7{{Points engine}}
  TA --> T7
  T7 --> PL[(points-ledger)]
  S2([Schedule: endAt]) --> T8{{End job}}
  T8 -->|COMPLETED · stats cache| C
  T8 -->|hook / report rates · totals cache| MU[(master-user-database)]

  class A,AP,S1,R,RP,L,S2 entry
  class T1,T2,T3,T4,T5,T6,T7,T8 trig
  class D,C,G,UL,O,TA,PL,MU tbl
  class M s3
  classDef entry fill:#FFF4CC,stroke:#B58900,color:#3D2E00,stroke-width:2px
  classDef trig fill:#EDE3FF,stroke:#6B3FD4,color:#2A1260,stroke-width:2px
  classDef tbl fill:#E3F0FB,stroke:#147EBA,color:#0B3A57
  classDef s3 fill:#E6F4E1,stroke:#3F8624,color:#1D3F10
```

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

```mermaid
flowchart TB
  P([Person presses Report in Outlook]) --> MB[Security mailbox]
  MB -->|Power Automate| SP[SharePoint list]
  SP -->|every 3 hours: export per campaign| PA{{Power Automate}}
  PA -->|asks our API for a presigned URL, then PUT| F[/"campaign-outcome-report-csv/<br/>CMP-00001/20260810T113000Z.csv"/]
  F -.S3 event.-> T{{Report-ingest Lambda}}
  T -->|conditional update: row exists, not already reported| O[(campaign-outcome<br/>opened · reported · reportSourceKey)]
  T -->|NO → YES only| PL[(points-ledger<br/>CMP-00001#35;REPORTED)]
  T -->|lastOutcomeRefreshAt| C[(campaigns)]

  class P entry
  class PA,T trig
  class O,PL,C tbl
  class F s3
  classDef entry fill:#FFF4CC,stroke:#B58900,color:#3D2E00,stroke-width:2px
  classDef trig fill:#EDE3FF,stroke:#6B3FD4,color:#2A1260,stroke-width:2px
  classDef tbl fill:#E3F0FB,stroke:#147EBA,color:#0B3A57
  classDef s3 fill:#E6F4E1,stroke:#3F8624,color:#1D3F10
```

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

```mermaid
flowchart TB
  A([Author: Create new or Clone a template]) --> T1{{Authoring API}}
  T1 -->|takes ANC-00007| D[(announcement-rollout-drafts)]
  D -->|Submit| R[(announcement-rollout<br/>status PENDING)]
  AP([Approver]) --> T2{{Approval API}} -->|SCHEDULED| R
  S1([Schedule: startAt]) --> T3{{Launch + Send Lambda}}
  R --> T3
  T3 -->|freeze body · copy pictures| M[/announcement-rollout-media/]
  T3 -->|acknowledged · trained · evaluated points| G[(gamification-rules<br/>scopeId ANC-00007)]
  T3 -->|one row per recipient · acknowledged = NOT_YET| O[(announcement-outcome)]
  P([Recipient presses Acknowledge]) --> T4{{Tracking Lambda}}
  T4 -->|acknowledged = YES| O
  T4 -->|ACK_AND_TRAINING| TA[(training-assignments<br/>dueAt from expiration date or days)]
  L([Learner finishes]) --> T6{{Training Lambda}}
  T6 --> TA
  T6 -->|trained · evaluated, same transaction| O
  O --> T7{{Points engine}} --> PL[(points-ledger)]
  TA --> T7
  S2([Schedule: endAt]) --> T8{{End job}}
  T8 -->|NOT_YET → NO · COMPLETED| O
  T8 --> R

  class A,AP,S1,P,L,S2 entry
  class T1,T2,T3,T4,T6,T7,T8 trig
  class D,R,G,O,TA,PL tbl
  class M s3
  classDef entry fill:#FFF4CC,stroke:#B58900,color:#3D2E00,stroke-width:2px
  classDef trig fill:#EDE3FF,stroke:#6B3FD4,color:#2A1260,stroke-width:2px
  classDef tbl fill:#E3F0FB,stroke:#147EBA,color:#0B3A57
  classDef s3 fill:#E6F4E1,stroke:#3F8624,color:#1D3F10
```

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

```mermaid
flowchart TB
  U([Admin uploads a CSV]) --> F[/"userlists-csv/<br/>UL-00001/20261204T030000Z.csv"/]
  DL([Schedule: DL sync from SharePoint]) --> F
  F -.S3 event.-> T{{User-list ingest Lambda}}
  MU[(master-user-database)] -->|every email must exist| T
  T -->|rewrite members to match the file| R[(userlists-recipient-wise)]
  T -->|lastSyncedAt · lastSourceKey · memberCount| L[(userlists-data)]

  class U,DL entry
  class T trig
  class MU,R,L tbl
  class F s3
  classDef entry fill:#FFF4CC,stroke:#B58900,color:#3D2E00,stroke-width:2px
  classDef trig fill:#EDE3FF,stroke:#6B3FD4,color:#2A1260,stroke-width:2px
  classDef tbl fill:#E3F0FB,stroke:#147EBA,color:#0B3A57
  classDef s3 fill:#E6F4E1,stroke:#3F8624,color:#1D3F10
```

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
| Final campaign status list | When `NOTIFIED` and `EXPIRED` apply, and whether any status is missing | product |
| Cleanup rule for draft media | Abandoned drafts leave pictures tagged `draft`; an S3 lifecycle rule on that tag can remove them after N days | product |
| Retention of outcome rows | `campaign-outcome` and `announcement-outcome` tie a named person to their result; set how long they're kept (a TTL) | compliance |
| `riskScore` formula | Which mix of hook rate, report rate and training makes the score | product |
| Badge and achievement rules | Where the `Level1`–`Level4` thresholds and achievement conditions are defined (today: in code) | product |
| Opened data | "Opened" currently comes only from Outlook through the report flow; anyone who opened without reporting may never be recorded | product |
| Landing page edit | Scenarios and announcement templates are clone-only; landing pages keep an edit option (§0.5) only because nothing else was decided. Confirm before building | product |

---

# 5. Building V2

Notes for whoever implements this design, and for the AI assistant helping
them. The design above is complete; this section covers how to build it.

### 5.1 Which source wins

1. **This document.** Where anything else disagrees, this file is right.
2. Everything else is older: the vault note `04 - Target DynamoDB Data Model`,
   `docs/database.md` (today's layout), the status enum in older versions of
   `AGENTS.md`, and any JSON files under `frontend/VShield/src/DummyData/`.
   Don't take table names, field names or shapes from them.
3. If something you need isn't in this file, ask. Don't fill the gap from
   the older sources.

### 5.2 Already decided

- **Cost is accepted.** 24 tables means going beyond the free tier. That's
  approved, so don't merge tables back together to save money.
- **Existing data is migrated, not dropped.** Every row in today's tables and
  S3 prefixes moves to its V2 home with the standard fields (§0.4) filled in
  (`schemaVersion = 2`). Today's data is seeded test data (fake people on
  `.example` addresses), so a migration can be rerun safely, but it must still
  be repeatable and have a dry-run mode, like
  `backend/seed-data/migrate_announcement_ids.py` (dry run unless `--write`).
- **Order is the implementer's call.** One area at a time (A–F in §1) is
  recommended. Areas depend on each other through IDs: People & audiences (E)
  and Training (D) are referenced by Campaigns (B) and Announcements (C), so
  building those first avoids temporary lookups.

### 5.3 Repo rules that apply

- **Tables and buckets go in Terraform** (`infra/terraform/`); never create
  them by hand. Run `terraform plan` and check `0 to destroy` before `apply`.
- **Lambda code is deployed by GitHub Actions** on merge to `main`, so `main`
  must stay green. Don't put Lambda zips in Terraform.
- **Keep old and new side by side** while an area moves: create the V2
  table, migrate, switch the Lambdas, then retire the old table in a later PR.
- **Frontend:** map field names in `services/api.js`; don't redesign the UI.
- **Never store what a person typed** on a phishing page (§1.7,
  `compromisedAt`).
- Small PRs, one area or step each.

### 5.4 Open items

The table in §4 lists what isn't decided yet. Build around those items, and
ask before choosing an answer for any of them.

