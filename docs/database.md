# Database: every field we store

**What this document is for.** When the compliance team asks *"what data are you
storing, and where?"*, this answers it to the column. Every DynamoDB table,
every S3 prefix, every attribute, its type and a realistic example value — so a
confidentiality rating can be applied per store without reading any code.

It is the single reference for that question. Related files:

- `docs/database-schema.md` — the **plan** agreed 10 Nov 2026 (what we intended).
  This file is the **state** (what exists).
- `docs/database-diagram.drawio` — the editable source of the picture in §6.
- `infra/terraform/scorm_cdn.tf` — the CloudFront function that maps every
  public path to its bucket prefix.

## Scope and conventions

- Account **798299234472**, region **ap-south-1**. Every table is named
  `security-awareness-poc-<table>` (`var.name_prefix`); the one bucket is
  `security-awareness-poc-satyajit-2026`.
- **24 DynamoDB tables** and **8 S3 prefixes** exist today. One further prefix
  (`cover-catalogue/`, §1.27) is designed but not built; it is documented in full
  so the rating covers it.
- Terraform owns every table and the bucket (AGENTS.md §2). No Lambda creates
  storage at runtime.
- DynamoDB is schemaless: the key attributes below are enforced, the rest are
  written by the application. Every attribute an endpoint or script can write is
  listed; a row holds only the ones that apply to its state.
- **Types** are DynamoDB types: `S` string, `N` number, `BOOL` boolean,
  `M` map, `L` list, `SS` string set, `B` binary.
- A person is always their **lower-cased email**. `users.UserID` is a display id.
- Examples come from the seeded demo company (`backend/seed-data/seed_company.py`):
  800 fake people on `.example` addresses, which can never receive mail.
  **Nothing in these tables today is real personal data** — the rating applies
  to the design.
- `seed BOOL` appears on every seeded row in §1–§3 and marks it deletable by
  `seed_company.py --wipe`. It is omitted from the tables below except where noted.

### The four sections

| § | Section | Holds | Stores |
|---|---|---|---|
| 1 | Operational application data | what the running app reads and writes | 20 tables, 7 S3 prefixes |
| 2 | Event & audit trail | append-only record of what happened | 1 table + logs, SES, SNS |
| 3 | Derived & reporting data | seeded aggregates no Lambda reads | 3 tables |
| 4 | Platform & infrastructure | not business data, but stored bytes | 2 S3 prefixes |

---

# 1. Operational application data

## 1.1 `users` — the people directory

PK `UserID` · GSI `email-index` (`UserEMailID`) · on-demand

| Column | Type | Example |
|---|---|---|
| `UserID` **PK** | S | `VSLD-100001` |
| `UserEMailID` **GSI** | S | `aarav.patel@vshield-demo.example` |
| `UserName` | S | `Aarav Patel` |
| `Department` | S | `Cyber Security` |
| `Country` | S | `India` |
| `role` | S | `Regular User` (or `Admin`, `Campaign Creator`, `Campaign Manager`, `Gamification Engine Manager`, `GMT`) |
| `jobTitle` | S | `Associate` / `Head of Cyber Security` |
| `managerEmail` | S | `lena.rossi@vshield-demo.example` |
| `location` | S | `India` |
| `active` | BOOL | `true` |
| `source` | S | `seed` (or `ad` once directory sync lands) |
| `seed` | BOOL | `true` |

**Personal data:** full directory record — name, work email, department,
country, job title and reporting line.

## 1.2 `campaigns` — one phishing simulation

PK `campaignId` · GSI `status-index` (`status` + `createdAt`) · on-demand

| Column | Type | Example |
|---|---|---|
| `campaignId` **PK** | S | `CAMP-S001` |
| `status` **GSI** | S | `SENT` (`DRAFT｜PENDING_APPROVAL｜APPROVED｜ON_HOLD｜SENDING｜SENT｜REJECTED｜CANCELLED｜FAILED`) |
| `createdAt` **GSI sort** | S | `2026-01-08T07:30:00Z` |
| `campaignTitle` | S | `Password expiry notice (Jan 2026)` |
| `campaignDescription` | S | `Credential theft simulation for 486 people.` |
| `campaignType` | S | `Data Entry` / `Click` |
| `motivator` | S | `Security / Account Alert` |
| `scenarioId` | S | `SC-001` → §1.4 |
| `landingPageId` | S | `LP-001` → §1.6 |
| `trainingId` | S | `TP-00004` → §1.12 |
| `trainingExpiryDate` | S | `2026-01-22T23:59` (as entered) |
| `trainingExpiryAt` | S | `2026-01-22T23:59:00Z` (UTC instant) |
| `selectedListId` | S | `ul-002` → §1.8 |
| `selectedListName` | S | `Batch 01 – August Campaign Finance Department` (denormalised) |
| `recipientCount` | N | `486` (denormalised) |
| `senderEmailId` | S | `no-reply@vshield-demo.example` → §1.7 |
| `senderName` | S | `IT Service Desk` |
| `emailSubject` | S | `Password expiry notice (Jan 2026)` |
| `emailBody` | S | `<p>…</p>` — the lure HTML |
| `startTime` / `endTime` | S | `2026-01-08T07:30:00Z` (as entered) |
| `startAt` / `endAt` | S | `2026-01-08T07:30:00Z` (UTC instant) |
| `timeZone` | S | `UTC` |
| `autoEndPostSending` | BOOL | `true` |
| `isTestCampaign` | BOOL | `false` |
| `appBaseUrl` | S | `https://d1xyz.cloudfront.net` — where the tracking page links back |
| `counts` | M | `{sent:486, delivered:479, opened:306, clicked:41, compromised:17, reported:92}` |
| `createdBy` | S | `priya.shah@vshield-demo.example` |
| `submittedBy` / `submittedAt` | S | `priya.shah@…` / `2026-01-03T09:12:00Z` |
| `submissionComments` | S | `Approved scenario, Q1 wave 1.` |
| `approvedBy` / `approvedAt` | S | `uma.verma@…` / `2026-01-05T11:02:00Z` |
| `approvalComments` | S | `Cleared with HR.` |
| `rejectedBy` / `rejectedAt` | S | `uma.verma@…` / `2026-01-05T11:02:00Z` |
| `rejectionComments` | S | `Sender name needs changing.` |
| `cancelledBy` / `cancelledAt` | S | `uma.verma@…` / `2026-01-06T08:00:00Z` |
| `cancelReason` | S | `Clashes with the outage window.` |
| `sentAt` | S | `2026-01-08T07:30:00Z` |
| `updatedAt` | S | `2026-01-15T07:30:00Z` |

**Personal data:** staff email addresses only — creator, submitter, approver,
rejecter, canceller. No recipient data lives on this row.
*Footnote:* `seed_company.py` writes `rejectionReason` instead of
`rejectionComments` on seeded rejected rows; only the API-written name is canonical.

## 1.3 `recipients` — one person in one campaign ⚠

PK `campaignId` · SK `recipientId` · GSI `trackingToken-index`,
`recipientEmail-index` (+`createdAt`) · TTL `expiresAt` · on-demand

| Column | Type | Example |
|---|---|---|
| `campaignId` **PK** | S | `CAMP-S001` (or an `ANR-…` announcement roll-out) |
| `recipientId` **SK** | S | `REC-S001-0001` |
| `trackingToken` **GSI** | S | `a3f9…` — **returned by no API**; only a 12-char SHA-256 prefix is ever logged |
| `recipientEmail` **GSI** | S | `aarav.patel@vshield-demo.example` |
| `recipientName` | S | `Aarav Patel` |
| `userId` | S | `VSLD-100001` |
| `department` | S | `Cyber Security` |
| `country` | S | `India` |
| `sendStatus` | S | `SENT` / `FAILED` |
| `sentAt` | S | `2026-01-08T07:30:00Z` |
| `deliveredAt` | S | `2026-01-08T07:30:42Z` |
| `openedAt` | S | `2026-01-08T08:41:00Z` |
| `clickedAt` | S | `2026-01-08T08:47:00Z` |
| `lastClickedAt` | S | `2026-01-08T09:02:00Z` |
| `clickCount` | N | `2` |
| `compromisedAt` | S | `2026-01-08T08:49:00Z` — **the time only, never what was typed** |
| `reportedAt` | S | `2026-01-08T09:15:00Z` |
| `trainingAssignmentId` | S | `A#2026-01-08T08:52:00Z#TP-00004` → §1.17 |
| `expiresAt` | N | `1800000000` — TTL, **announcement rows only** |
| `createdAt` / `updatedAt` | S | `2026-01-08T07:30:00Z` |

**Personal data:** the most sensitive store in the platform — it ties a named
individual to whether they fell for a phishing test.

## 1.4 `scenarios` — reusable lure templates

PK `scenarioId` · on-demand

| Column | Type | Example |
|---|---|---|
| `scenarioId` **PK** | S | `SC-001` |
| `scenarioName` | S | `Immediate Password Verification Required` |
| `description` | S | `High-urgency simulated IT credential verification prompt…` |
| `campaignType` | S | `Data Entry` |
| `targetAudience` | S | `All Employees` |
| `motivator` | S | `Urgency` |
| `difficulty` | S | `Low` |
| `senderEmailId` | S | `no-reply.passwordnotification@example` |
| `senderName` | S | `Password Notification` |
| `emailSubject` | S | `@UserName, your account password has expired` |
| `emailBody` | S | `<!DOCTYPE html>…` |
| `CoverImageID` | S | `CovImg-001.png` → §1.27 |
| `CreatedOn` | S | `2-Jan-26` |
| `landingPageId` | S | `LP-001` |
| `trainingId` | S | `TP-00001` |
| `createdBy` | S | `priya.shah@vshield-demo.example` |
| `sharedAt` / `sharedBy` | S | `2026-02-01T10:00:00Z` / `priya.shah@…` |
| `copyOf` / `revisionOf` | S | `SC-001` |
| `deletedAt` / `deletedBy` | S | `2026-03-01T10:00:00Z` / `uma.verma@…` (soft delete) |

**Personal data:** author/sharer email addresses only.

## 1.5 `scenario-drafts` — autosaved editor state

PK `owner` · SK `draftId` · provisioned 5r/5w

| Column | Type | Example |
|---|---|---|
| `owner` **PK** | S | `priya.shah@vshield-demo.example` |
| `draftId` **SK** | S | `d-7f21c9` |
| `rev` | N | `14` — optimistic lock |
| `saveId` | S | `s-9b31` |
| `savedAt` / `updatedAt` | S | `2026-11-28T14:02:00Z` |
| `version` | N | `2` — draft format version |
| `activeTab` | S | `emailDetails` |
| `summary` | S | JSON string for the Drafts card |
| `body` | B | zlib-compressed form data (the lure HTML and canvas layout) |

**Personal data:** the editor's email address only.

## 1.6 `landing-pages` — the page a click leads to

PK `LandingPageID` · on-demand

| Column | Type | Example |
|---|---|---|
| `LandingPageID` **PK** | S | `LP-001` |
| `LandingPageName` | S | `Blue Security Alert Landing Page` |
| `LandingPageDescription` | S | `Standard corporate blue notification informing the employee…` |
| `CreatedDate` | S | `14/08/2026 10:30 AM` |
| `LandingPageContent` | S | `<div style="…">…</div>` |

**Personal data:** none.

## 1.7 `sender-identities` — allowed "from" addresses

PK `id` · GSI `email-index` (`email`) · on-demand

| Column | Type | Example |
|---|---|---|
| `id` **PK** | S | `em-001` |
| `email` **GSI** | S | `no-reply.passwordnotification@example` |
| `description` | S | `Used for simulated IT password reset notification campaigns` |
| `createdDate` | S | `17th July 2026` |
| `status` | S | `Active` — reflects SES verification |
| `usageCount` | N | `14` |

**Personal data:** corporate sender addresses (not individuals').

## 1.8 `user-lists` — a target audience

PK `userListId` · on-demand

| Column | Type | Example |
|---|---|---|
| `userListId` **PK** | S | `ul-001`, or a DL id `dl-campaign@example.com` |
| `listType` | S | `SAVED` / `SYNCED` |
| `name` | S | `Batch 01 – August Campaign Finance Department` |
| `dlName` | S | `Egypt & India Core Delivery DL` (synced lists) |
| `type` | S | `Bulk Upload` |
| `description` | S | `Target group focused on global corporate finance…` |
| `totalUsers` | N | `58` |
| `usedCount` | N | `4` |
| `createdDate` | S | `July 17th, 2026` |
| `aggregatedHookRate` | S | `12.1%` |
| `aggregatedReportRate` | S | `65.1%` |
| `departmentBreakdown` | L | `[{dept:"Finance", count:28}, …]` |
| `sourceKey` | S | `uploads/recipients/ul-001/list.csv` → §1.21 |
| `ingestStatus` | S | `READY` |

**Personal data:** aggregate rates only; no individual is identifiable.

## 1.9 `user-list-members` — who is on a list ⚠

PK `userListId` · SK `email` · on-demand

| Column | Type | Example |
|---|---|---|
| `userListId` **PK** | S | `ul-001` |
| `email` **SK** | S | `aarav.patel@vshield-demo.example` |
| `srNo` | N | `1` |
| `userName` | S | `Aarav Patel` |
| `department` | S | `Finance Operations` |
| `location` | S | `INDIA` |
| `hookRate` | S | `12.1%` — **this person's** click rate |
| `reportRate` | S | `65.1%` — **this person's** report rate |

**Personal data:** name, work email, department, location **and that person's
own phishing susceptibility**.

## 1.10 `gamification-rules` — points per outcome

PK `EventOperation` · on-demand

| Column | Type | Example |
|---|---|---|
| `EventOperation` **PK** | S | `Clicked` (`Opened｜Clicked｜Compromised｜Reported｜Trained｜Evaluated`) |
| `PointsAssigned` | N | `-30` (`Opened` 0, `Clicked` −30, `Compromised` −50, `Reported` +80, `Trained` +30, `Evaluated` +30) |
| `ModifiedBy` | S | `uma.verma@vshield-demo.example` |
| `LastModifiedOn` | S | `1-Aug-26` |

**Personal data:** the editor's email address only.

## 1.11 `points-ledger` — each person's score

PK `owner` · SK `entryId` · GSI `board-points-index` (`board` + `points`) ·
provisioned 5r/5w

| Column | Type | Example |
|---|---|---|
| `owner` **PK** | S | `aarav.patel@vshield-demo.example` |
| `entryId` **SK** | S | `TOTAL`, or `E#CAMP-S001#Reported` |
| `board` **GSI** | S | `GLOBAL` — on `TOTAL` rows only |
| `points` **GSI sort** | N | `410` — on `TOTAL` rows |
| `entries` | N | `12` — on `TOTAL` rows |
| `rule` | S | `Reported` — on entry rows |
| `delta` | N | `80` |
| `campaignId` | S | `CAMP-S001` |
| `campaignName` | S | `Password expiry notice (Jan 2026)` |
| `at` | S | `2026-01-08T09:15:00Z` |
| `createdAt` / `updatedAt` | S | `2026-01-08T09:15:00Z` |

**Personal data:** email plus a per-campaign behavioural score. Only the last
10 entries per person are kept, alongside the running `TOTAL`.

## 1.12 `training-paths` — a course

PK `TrainingPathID` · on-demand

| Column | Type | Example |
|---|---|---|
| `TrainingPathID` **PK** | S | `TP-00001` |
| `TrainingPathName` | S | `Anti-Phishing & Social Engineering Remediation Path` |
| `TrainingVideoAttached` | L | `["TV-00001","TV-00002"]` |
| `TrainingQuizAttached` | L | `["TQ-00001"]` — a list; the first entry is used |
| `TrainingCertificateAttached` | L | `["TC-00001"]` — a list; the first entry is used |

**Personal data:** none.

## 1.13 `training-videos`

PK `TrainingVideoID` · on-demand

| Column | Type | Example |
|---|---|---|
| `TrainingVideoID` **PK** | S | `TV-00001` |
| `TrainingVideoName` | S | `Spotting a credential-harvesting page` |
| `TrainingVideoKey` | S | `uploads/training-media/9f3c…/spotting.mp4` → §1.23 |

**Personal data:** none.

## 1.14 `training-quizzes`

PK `TrainingQuizID` · on-demand

| Column | Type | Example |
|---|---|---|
| `TrainingQuizID` **PK** | S | `TQ-00001` |
| `TrainingQuizName` | S | `Phishing Awareness Check` |
| `QuizData` | M | `{"q1": {Question:"…", Options:[…], Answer:"B"}, …}` keyed by question id |
| `TrainingCompletionThreshold` | N | `80` — pass mark, percent |

**Personal data:** none, but `Answer` is **withheld from learners** by the API
(`without_answers()` strips it on every learner-facing read).

## 1.15 `training-certificates`

PK `TrainingCertificateID` · on-demand

| Column | Type | Example |
|---|---|---|
| `TrainingCertificateID` **PK** | S | `TC-00001` |
| `TrainingCertificateName` | S | `Phishing Awareness Certificate` |
| `CertificateImageKey` | S | `uploads/training-media/4b7a…/cert.png` → §1.23 |

**Personal data:** none.

## 1.16 `training-packages` — SCORM / HTML5 courses

PK `PackageID` · provisioned 1r/1w

| Column | Type | Example |
|---|---|---|
| `PackageID` **PK** | S | `SP-001` |
| `PackageName` | S | `Phishing Essentials (SCORM 1.2)` |
| `FileName` | S | `phishing-essentials.zip` |
| `PackageKey` | S | `uploads/training-packages/2c81…/phishing-essentials.zip` → §1.24 |
| `Size` | S | `18.4 MB` |
| `SizeBytes` | N | `19293798` |
| `ContentStatus` | S | `READY` (`PENDING｜EXTRACTING｜READY｜FAILED`) |
| `ContentPrefix` | S | `training-content/2c81…/` → §1.25 |
| `LaunchPath` | S | `scormcontent/index.html` |
| `CreatedOn` | S | `2026-10-02T09:14:00Z` |

**Personal data:** none.

## 1.17 `training-assignments` — one person's course attempt ⚠

PK `owner` · SK `assignmentId` · GSI `path-assignedAt-index`
(`TrainingPathID` + `assignedAt`) · on-demand

| Column | Type | Example |
|---|---|---|
| `owner` **PK** | S | `aarav.patel@vshield-demo.example` |
| `assignmentId` **SK** | S | `A#2026-01-08T08:52:00Z#TP-00004` |
| `TrainingPathID` **GSI** | S | `TP-00004` |
| `assignedAt` **GSI sort** | S | `2026-01-08T08:52:00Z` |
| `source` | S | `ASSIGNED` (after a click) / `VOLUNTARY` |
| `department` | S | `Cyber Security` |
| `country` | S | `India` |
| `dueAt` | S | `2026-01-22T08:52:00Z` |
| `status` | S | `COMPLETED` (`ASSIGNED｜IN_PROGRESS｜COMPLETED｜FAILED`) |
| `videosWatched` | L | `["TV-00003"]` |
| `attemptCount` | N | `1` |
| `quizScore` | N | `84` |
| `quizPassed` | BOOL | `true` |
| `startedAt` | S | `2026-01-10T19:04:00Z` |
| `lastAttemptAt` | S | `2026-01-12T20:11:00Z` |
| `completedAt` | S | `2026-01-12T20:11:00Z` |
| `certificateId` / `certificateIssuedAt` | S | `TC-00001` / `2026-01-12T20:11:00Z` |
| `campaignId` / `recipientId` | S | `CAMP-S001` / `REC-S001-0001` (when triggered by a click) |

**Personal data:** email plus training performance — scores, attempts, pass or
fail. Note `source: ASSIGNED` implies the person clicked a phishing test.

## 1.18 `announcements` — real comms, not simulations

PK `announcementId` · GSI `status-index` (`status` + `createdAt`) ·
TTL `expiresAt` · on-demand

| Column | Type | Example |
|---|---|---|
| `announcementId` **PK** | S | `ANC-001` (template) / `ANR-001` (roll-out) |
| `kind` | S | `TEMPLATE` / `ROLLOUT` |
| `status` **GSI** | S | `SENT` (`DRAFT｜PENDING_APPROVAL｜APPROVED｜SENT｜REJECTED｜CANCELLED`) |
| `createdAt` **GSI sort** | S | `2026-10-01T09:00:00Z` |
| `announcementScenarioId` / `…ScenarioName` | S | `ANS-002` / `Security Month kickoff` |
| `announcementCampaignTitle` | S | `Cyber Security Month 2026` |
| `announcementCampaignDescription` | S | `Company-wide kickoff note.` |
| `announcementCampaignType` | S | `Awareness` |
| `announcementTargetAudience` | S | `All Employees` |
| `announcementSenderEmailId` / `…SenderName` | S | `security@vshield-demo.example` / `Security Team` |
| `announcementEmailSubject` | S | `Cyber Security Month starts today` |
| `announcementEmailBody` | S | `<p>…</p>` |
| `announcementCoverImageID` | S | `CovImg-014.png` → §1.27 |
| `announcementStartTime` / `…EndTime` | S | `2026-10-01T09:00:00Z` |
| `startAt` / `endAt` | S | `2026-10-01T09:00:00Z` |
| `selectedListId` | S | `ul-002` |
| `expiresAt` | N | `1823000000` — **TTL, a year after it ends** |
| `createdBy` | S | `uma.verma@vshield-demo.example` |
| `approvedBy` / `approvedAt` | S | `uma.verma@…` / `2026-09-28T10:00:00Z` |
| `rejectedBy` / `rejectedAt` | S | `uma.verma@…` / `2026-09-28T10:00:00Z` |
| `decisionComments` | S | `Cleared.` |
| `cancelledBy` / `cancelledAt` / `cancelReason` | S | `uma.verma@…` / `2026-09-30T08:00:00Z` / `Postponed.` |
| `updatedAt` | S | `2026-10-01T09:05:00Z` |

**Personal data:** staff email addresses only. Recipients of a roll-out are
written to `recipients` (§1.3) under the `ANR-…` id.

## 1.19 `settings` — tenant configuration

PK `settingId` · provisioned 1r/1w

| Column | Type | Example |
|---|---|---|
| `settingId` **PK** | S | `insights-targets` |
| `targets` | M | `{hookRate: 5, reportRate: 70, trainedRate: 90}` |
| `version` | N | `3` — optimistic lock |
| `modifiedBy` | S | `uma.verma@vshield-demo.example` |
| `updatedAt` | S | `2026-11-02T12:30:00Z` |

**Personal data:** the editor's email address only.

## 1.20 `notification-reads` — per-person read state

PK `owner` · provisioned 2r/1w

| Column | Type | Example |
|---|---|---|
| `owner` **PK** | S | `aarav.patel@vshield-demo.example` |
| `readIds` | SS | `{"CAMP-S044", "ANR-003"}` |
| `readAllAt` | S | `2026-11-29T08:00:00Z` |

**Personal data:** email plus which in-app notices they dismissed.

---

## S3 object prefixes in this section

One bucket, `security-awareness-poc-satyajit-2026`: AES256 server-side
encryption, private bucket policy, CORS for the presigned uploads in
`s3_cors.tf`.

### 1.21 `uploads/recipients/<listId>/<file>.csv` ⚠

Recipient lists uploaded in the browser by presigned PUT, read by
`recipient-ingest`.

| Column (CSV header) | Type | Example |
|---|---|---|
| `User Name` | text | `Test User One` |
| `Email ID` | text | `test.user1@example.com` |
| `Department` | text | `AI & Data Analytics` |
| `Location` | text | `INDIA` |

**Personal data:** name, work email, department, location. **Exposure:**
private; no lifecycle rule, so the raw upload is kept indefinitely after it has
been ingested into `user-list-members`.

### 1.22 `uploads/scenario-covers/<32hex>/<name>` — legacy
Cover images uploaded from the desktop, by presigned PUT; served back by
presigned GET. **Still supported by the backend**, but the UI no longer writes
here: covers became catalogue-only, and `AttachOutcomesTab.jsx` now only ever
sets `coverImageSource` to `catalogue`. The `"upload"` branches left in
`CreateNewScenario.jsx:932/986` and `scenarioDraft.js:199/304` are unreachable.
**No personal data.** Private. Existing objects remain.

### 1.23 `uploads/training-media/<32hex>/<name>`
Training videos and certificate artwork, presigned PUT; served by presigned GET.
Referenced by `TrainingVideoKey` and `CertificateImageKey`. **No personal data.**
Private.

### 1.24 `uploads/training-packages/<32hex>/<name>.zip`
SCORM / HTML5 course zips, presigned PUT; read by `package-extract`.
**No personal data.** Private.

### 1.25 `training-content/<32hex>/<path in zip>` ⚠
Courses unpacked by `package-extract`. **No personal data**, but **served
publicly** through CloudFront `/scorm/*` (`scorm_cdn.tf`) so the course player
can load it.

### 1.26 `public-media/<32hex>/<name>` ⚠
Pictures pasted into lure emails and browser pages. Uploaded by presigned POST
form (≤ 2 MB; PNG, JPEG, GIF, WebP). **World-readable and permanent** via
CloudFront `/media/*` — anyone with the URL can fetch it, there is no expiry,
and nothing deletes it. Whatever an author pastes in is public forever.

### 1.27 `cover-catalogue/<CoverImageID>.png` + `index.json`

The 55 ready-made cover images users pick from when building a scenario, plus a
manifest listing them. The whole catalogue is fetched once and **searched in the
browser** by tag, so no server-side query is needed and no DynamoDB table backs
it.

**`cover-catalogue/index.json`** — one object, the whole catalogue:

| Field | Type | Example |
|---|---|---|
| `CoverImageID` | string | `CovImg-001` |
| `CoverImageName` | string | `Password Verification` |
| `CoverImageTags` | string | `phishing, campaign, urgency` — comma-separated, **three at most**, what the picker searches on |
| `key` | string | `cover-catalogue/CovImg-001.png` |

```json
[
  { "CoverImageID": "CovImg-001",
    "CoverImageName": "Password Verification",
    "CoverImageTags": "phishing, campaign, urgency",
    "key": "cover-catalogue/CovImg-001.png" }
]
```

**`cover-catalogue/<CoverImageID>.png`** — the image bytes, one object per entry
(55 today). Curated and shipped by us; **no user uploads land here**, which is
what keeps it free of personal data.

| Property | Value |
|---|---|
| Written by | a maintainer at release time, never by the app at runtime: `backend/seed-data/seed_cover_catalogue.py --images-dir <folder of CovImg-NNN.png> --metadata <sheet> --write --invalidate` |
| Read by | `GET /cover-images`, which returns `index.json` plus the CloudFront URL of each image |
| Referenced by | `scenarios.CoverImageID` (§1.4) and `announcements.announcementCoverImageID` (§1.18) |
| Exposure | **world-readable** through CloudFront `/covers/*`, added to the same function that already maps `/scorm/*` and `/media/*`. Permanent, cacheable URLs; no presigning. |

**Personal data:** none — fixed stock artwork, identical for every user and
shipped by us, which is what makes public delivery acceptable. Chosen over
presigned URLs so the picker caches instead of re-signing 50 links per open;
the trade is a third world-readable prefix.
**Status:** designed, not yet built. Today the catalogue is six images bundled
in the React app (`Pages/Scenarios/imageCatalogue.json`), which is the last
screen data with no backend.

---

# 2. Event & audit trail

## 2.1 `events` — one row per tracked action ⚠

PK `campaignId` · SK `eventId` · DynamoDB stream `NEW_IMAGE` (feeds
`points-engine`) · TTL `expiresAt` · on-demand

| Column | Type | Example |
|---|---|---|
| `campaignId` **PK** | S | `CAMP-S001` |
| `eventId` **SK** | S | `EVT-S001-0001-OP` |
| `recipientId` | S | `REC-S001-0001` |
| `eventType` | S | `OPEN` (`OPEN｜CLICK｜COMPROMISE｜REPORT｜ACK`) |
| `eventTimestamp` | S | `2026-01-08T08:41:00Z` |
| `eventSource` | S | `TRACKING` (`SEED｜TRACKING｜API`) |
| `expiresAt` | N | `1800000000` — TTL, **announcement rows only** |

**Personal data:** pseudonymous on the row (`recipientId`, not an address), but
joins to a named person through `recipients` (§1.3). **Retention:** phishing
rows have **no TTL** and are kept indefinitely.

## 2.2 CloudWatch Logs ⚠

| Property | Value |
|---|---|
| Stores | one implicit log group per Lambda — **14 functions** |
| Contents | one structured JSON line per step: `message`, `requestId`, ids such as `campaignId` / `recipientId` / `announcementId`, and **SHA-256 email fingerprints** (12 chars) where a person must be identified |
| Example | `{"message":"Points recorded","requestId":"8f2c…","person":"3b91a7e4c2d0","campaignId":"CAMP-S001","rule":"Reported","delta":80}` |
| Personal data | **pseudonymous** — no email addresses, no submitted credentials, no full tracking tokens |
| Retention | **never expires** |
| Under Terraform | **no** — `infra/terraform/` declares no `aws_cloudwatch_log_group` and no `retention_in_days`. There is also no API Gateway, CloudFront or S3 access logging anywhere in the IaC. |

## 2.3 SES configuration set

`aws_ses_configuration_set.announcements` (`announcement_feedback.tf`). Carries
recipient addresses **in transit only** — SES stores nothing for us. SES is in
**sandbox**, so mail reaches verified identities only.

## 2.4 SNS topic `announcement-feedback`

`aws_sns_topic.announcement_feedback`, subscribed by the
`announcement-feedback` Lambda. Delivers SES bounce and complaint
notifications, which **do carry the recipient's address**, to that function; the
topic itself retains nothing. The function writes the outcome back to
`recipients` (§1.3) by `recipientId`.

---

# 3. Derived & reporting data

All three tables exist and hold seeded rows, but **no Lambda reads any of
them** — `insights-api` computes every figure on the fly from §1 and §2. They
are in scope because the data is there.

## 3.1 `stats-daily` — aggregate counters

PK `scope` · SK `day` · on-demand · written by `seed_company.py` only

| Column | Type | Example |
|---|---|---|
| `scope` **PK** | S | `COMPANY`, `DEPT#Cyber Security`, `TYPE#Click`, `DEPT#Finance Operations#TYPE#Data Entry`, `COUNTRY#India` |
| `day` **SK** | S | `2026-01-08` |
| `campaigns` | N | `1` |
| `sent` / `delivered` / `opened` / `clicked` / `compromised` / `reported` | N | `486` / `479` / `306` / `41` / `17` / `92` |
| `reportCount` / `reportMinutes` | N | `92` / `3864` |
| `trainingAssigned` | N | `38` |
| `quizTaken` / `quizScoreSum` | N | `31` / `2542` |
| `trainingCompleted` / `trainingPassed` | N | `29` / `27` |
| `completeDaysSum` | N | `412` — tenths of a day |

**Personal data:** none — counts only, no individual is identifiable.

## 3.2 `people-snapshots` — each person, month by month ⚠

PK `snapshotDay` · SK `owner` · on-demand · written by `seed_company.py` only

| Column | Type | Example |
|---|---|---|
| `snapshotDay` **PK** | S | `2026-11-01` (first of each month, plus today) |
| `owner` **SK** | S | `aarav.patel@vshield-demo.example` |
| `department` | S | `Cyber Security` |
| `country` | S | `India` |
| `riskTier` | S | `moderate` (`low｜moderate｜high｜critical`) |
| `riskScore` | N | `33` |
| `points` | N | `410` |
| `levelId` | N | `3` |
| `campaigns` / `clicks` / `reports` | N | `27` / `2` / `9` |
| `trainedState` | S | `ASSIGNED` (`ASSIGNED｜VOLUNTARY｜NONE`) |

**Personal data:** a named individual's **risk rating** and click history, kept
as a monthly series. The most sensitive derived store.

## 3.3 `campaigns-catalog` — prototype leftover

PK `campaignId` · GSI `status-index` (`campaignStatus` + `campaignId`) ·
on-demand · written by `seed_dynamo.py` only

| Column | Type | Example |
|---|---|---|
| `campaignId` **PK** | S | `CAMP-001` |
| `campaignStatus` **GSI** | S | `Completed` (`Completed｜Live｜Upcoming` — a lifecycle *phase*, not a workflow status) |

Carries the prototype's `CampaignsData.json`. `GET /campaigns-catalog` serves
it, but no screen calls it. **No personal data.** Slated for removal
(`database-schema.md`).

---

# 4. Platform & infrastructure

## 4.1 `terraform/state/poc.tfstate`

Remote Terraform state in the same bucket. Holds resource names, ARNs and
account ids — infrastructure metadata, **no personal data**. Read and written by
`terraform apply` and the `GitHubActionsTerraformRole` only.

## 4.2 `app/` — the built React app ⚠ **currently on hold**

The built frontend was served from this prefix through an IP-allowlisted
CloudFront distribution (`app_hosting.tf`). That work was **reverted on `main`
in PR #334** — `app_hosting.tf` no longer exists and no pipeline writes `app/`
any more. **No personal data** either way. Listed because objects may remain in
the bucket from before the revert.

---

# 5. ERD — end-to-end data flow

Relationships are by convention: **DynamoDB enforces no foreign keys**. The join
column is on each line. A person is always their lower-cased email.

```mermaid
erDiagram
  USERS ||--o{ RECIPIENTS : "recipientEmail"
  USERS ||--o{ TRAINING_ASSIGNMENTS : "owner"
  USERS ||--o{ POINTS_LEDGER : "owner"
  USERS ||--o{ SCENARIO_DRAFTS : "owner"
  USERS ||--o| NOTIFICATION_READS : "owner"
  USERS ||--o{ PEOPLE_SNAPSHOTS : "owner"
  USERS ||--o{ USER_LIST_MEMBERS : "email"

  USER_LISTS ||--o{ USER_LIST_MEMBERS : "userListId"
  USER_LISTS ||--o| S3_RECIPIENT_CSV : "sourceKey"

  CAMPAIGNS }o--|| SCENARIOS : "scenarioId"
  CAMPAIGNS }o--o| LANDING_PAGES : "landingPageId"
  CAMPAIGNS }o--o| TRAINING_PATHS : "trainingId"
  CAMPAIGNS }o--o| USER_LISTS : "selectedListId"
  CAMPAIGNS }o--|| SENDER_IDENTITIES : "senderEmailId"
  CAMPAIGNS ||--o{ RECIPIENTS : "campaignId"
  CAMPAIGNS ||--o{ EVENTS : "campaignId"

  RECIPIENTS ||--o{ EVENTS : "recipientId"
  RECIPIENTS ||--o| TRAINING_ASSIGNMENTS : "trainingAssignmentId"

  EVENTS ||--o| POINTS_LEDGER : "stream, scored by rule"
  GAMIFICATION_RULES ||--o{ POINTS_LEDGER : "EventOperation = rule"

  SCENARIOS }o--o| LANDING_PAGES : "landingPageId"
  SCENARIOS }o--o| TRAINING_PATHS : "trainingId"
  SCENARIOS }o--|| SENDER_IDENTITIES : "senderEmailId"
  SCENARIO_DRAFTS ||--o| SCENARIOS : "published to"

  TRAINING_PATHS ||--o{ TRAINING_VIDEOS : "TrainingVideoAttached"
  TRAINING_PATHS ||--o| TRAINING_QUIZZES : "TrainingQuizAttached[0]"
  TRAINING_PATHS ||--o| TRAINING_CERTIFICATES : "TrainingCertificateAttached[0]"
  TRAINING_PATHS }o--o{ TRAINING_PACKAGES : "SCORM path"
  TRAINING_PATHS ||--o{ TRAINING_ASSIGNMENTS : "TrainingPathID"
  TRAINING_VIDEOS ||--|| S3_TRAINING_MEDIA : "TrainingVideoKey"
  TRAINING_CERTIFICATES ||--|| S3_TRAINING_MEDIA : "CertificateImageKey"
  TRAINING_PACKAGES ||--|| S3_TRAINING_PACKAGES : "PackageKey"
  TRAINING_PACKAGES ||--o{ S3_TRAINING_CONTENT : "ContentPrefix"

  ANNOUNCEMENTS ||--o| ANNOUNCEMENTS : "roll-out of template"
  ANNOUNCEMENTS }o--o| USER_LISTS : "selectedListId"
  ANNOUNCEMENTS ||--o{ RECIPIENTS : "announcementId as campaignId"
  ANNOUNCEMENTS ||--o{ EVENTS : "announcementId as campaignId"
  ANNOUNCEMENTS ||--o{ SES_SNS_FEEDBACK : "bounce / complaint"
  SES_SNS_FEEDBACK ||--o{ RECIPIENTS : "recipientId"

  SCENARIOS }o--o| S3_PUBLIC_MEDIA : "pictures in emails"
  LANDING_PAGES }o--o| S3_PUBLIC_MEDIA : "pictures in pages"
  SCENARIOS }o--o| S3_COVER_CATALOGUE : "CoverImageID"
  ANNOUNCEMENTS }o--o| S3_COVER_CATALOGUE : "announcementCoverImageID"
  SCENARIOS }o--o| S3_SCENARIO_COVERS : "CoverImageID, legacy uploads"
```

**The path a simulation takes, end to end:**

1. A CSV is uploaded to `uploads/recipients/…` and `recipient-ingest` writes
   `user-lists` + `user-list-members`.
2. An author builds a lure in `scenario-drafts`, publishes it to `scenarios`,
   and creates a `campaigns` row referencing a scenario, landing page, training
   path, sender identity and user list.
3. `approval` moves the campaign `DRAFT → PENDING_APPROVAL → APPROVED`,
   recording who did what on the campaign row.
4. `campaign-scheduler` picks up an approved campaign; `email-sender` writes one
   `recipients` row per person (with a `trackingToken`) and sends via SES.
5. The person opens, clicks, submits or reports. `tracking` and `report-event`
   stamp the time on the `recipients` row and append a row to `events`.
   **A submitted credential is never stored — only the time it happened.**
6. The `events` stream triggers `points-engine`, which scores the event against
   `gamification-rules` and writes `points-ledger`.
7. A click assigns remedial training: a `training-assignments` row, linked back
   from `recipients.trainingAssignmentId`.
8. `insights-api` reads §1 and §2 live to build every dashboard. (`stats-daily`
   and `people-snapshots` were designed for this but are not used.)

# 6. High-level tables diagram

![Every data store in the platform, grouped into the four sections of this document](database-diagram.png)

Editable source: [`database-diagram.drawio`](database-diagram.drawio). To
regenerate the picture, open it at [app.diagrams.net](https://app.diagrams.net),
then **File → Export as → PNG** with **Appearance: Light**, and save over
`database-diagram.png`.

Each store on the diagram carries three lines: its name, what personal data it
holds (red = per-person records, amber = staff email addresses only, grey = no
personal data) and its retention and reach. ⚠ marks a store needing a
confidentiality decision. `cover-catalogue/` is the one store that does not
exist yet; its third line says so.

# 7. Retention and exposure: what needs a decision

| Finding | Detail |
|---|---|
| **No retention limit on phishing data** | DynamoDB TTL is configured on `recipients`, `events` and `announcements`, but `expiresAt` is only *written* on announcement rows. Phishing `recipients` and `events` — who clicked, who reported, when — are kept indefinitely. `announcements` expire a year after they end. |
| **Raw uploads are never cleaned up** | The bucket has no lifecycle rule, so every recipient CSV stays after ingest. |
| **Three prefixes are world-readable** | `public-media/` via CloudFront `/media/*` — no expiry, nothing deletes it, so any picture an author pastes into a lure is public forever. `training-content/` via `/scorm/*`. `cover-catalogue/` via `/covers/*` once built (§1.27). None holds personal data, but each is an unauthenticated path into the bucket and needs a decision. |
| **Logs never expire and are not in IaC** | No `aws_cloudwatch_log_group`, no `retention_in_days`, no API Gateway / CloudFront / S3 access logging anywhere in `infra/terraform/`. The 14 Lambdas' log groups are created implicitly by AWS. |
| **Per-person susceptibility is stored twice** | `user-list-members.hookRate`/`reportRate` and `people-snapshots.riskTier`/`riskScore` both rate an individual, independently of `recipients`. |
| **Dead cover-upload path** | Covers became catalogue-only, but the `"upload"` branches survive in `CreateNewScenario.jsx` and `scenarioDraft.js`, and the backend still issues presigned PUTs for `uploads/scenario-covers/`. Unreachable code that still opens a write path into the bucket. |
| **`people-snapshots` and `stats-daily` are unread** | Either build the `stats-engine` (`database-schema.md` §8 step 7) and point Insights at them, or drop both tables and stop writing per-person risk history. |

# 8. What is deliberately never stored

- **Submitted credentials.** `/compromise` records only the *time* a credential
  was submitted — never the password, OTP or card data, in no table and in no
  log (AGENTS.md §2 rule 5).
- **Full tracking tokens in logs.** `recipients.trackingToken` is returned by no
  API; only a 12-character SHA-256 prefix is ever logged.
- **Email addresses in logs.** Where a person must be identified in a log line,
  a SHA-256 fingerprint is written instead
  (`backend/points-engine/lambda_function.py:199`).
- **Quiz answers for learners.** `QuizData[*].Answer` is stripped from every
  learner-facing response.
- **Real recipients in non-prod.** SES is in sandbox and the seeded company uses
  `.example` addresses, which can never receive mail.

# 9. Not a data store

Seven JSON files remain bundled in the React app. Five are **fallbacks** — the
screen calls the API first and drops to the file only when the request fails —
one is structural, and one has no backend yet. None holds personal data and none
is written at runtime, so none is in scope for the rating.

| File | Role |
|---|---|
| `Pages/Scenarios/ScenariosData.json` | fallback (11 scenarios); also the default email body |
| `Pages/LandingPageCatalogue/LandingPageCatalogues.json` | fallback; `AttachOutcomesTab.jsx:698` still reads it directly |
| `Pages/UserDLs/UserDLsData.json` | fallback; `UserListUploadViaDL.jsx:95` reads `syncedDistributionLists` directly |
| `Pages/EmailIDsandDomains/EmailIDsAndDomains.json` | fallback |
| `Pages/GamificationEngine/GamificationData.json` | **structural** — builds the grid's columns, then merges saved rules from the API |
| `Pages/Scenarios/imageCatalogue.json` | **no backend at all** — six bundled images; to be replaced by `cover-catalogue/` (§1.27) |
| `services/fixtures/tallyCases.json` | test fixture |

Orphaned and safe to delete: `Pages/Campaigns/CampaignsData.json` (seeded into
`campaigns-catalog`, which nothing reads), `SentCamapignsClickData.json` and
`SentCamapignsReportData.json` (0 bytes), `Pages/Announcement/
AnnouncementMasterData.json` and `AnnouncementOutcomeData.json` (named in
comments only).
