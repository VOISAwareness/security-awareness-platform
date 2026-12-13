# Database V3 migration: technical decisions and why

This is the log of decisions about **how the data moves** from today's tables
to V3: the dry-run report and the copy-and-convert script
(`backend/migration/`). Each entry says what was decided, why, what else was
considered, and what it costs.

It sits beside `docs/database-v3-migration.md`, which holds the plan and the
product-level decisions **D1-D10** and proposals **P1-P3** (§0 there). Those are
not repeated here; where a decision below builds on one, it says so. New
entries here are numbered **M1, M2, …** and are never renumbered. To change a
decision, add a new entry that supersedes the old one and mark the old one
"Superseded by Mx".

| | |
|---|---|
| First written | 11 Dec 2026, after the first dry run against the sandbox |
| Status | Agreed by the project owner on 11 Dec 2026 (M1-M5, M9). M6-M8 and M10-M18 record decisions already built into the tools and merged. M19-M21 added 11 Dec 2026 with the rehearsal runbook, M22 on 12 Dec 2026 after the first real copy (`docs/runbooks/v3-rehearsal.md`) |
| Where the code is | `backend/migration/dry_run_report.py`, `backend/migration/copy_convert.py`, `backend/shared/vshield_data.py` |
| How to run | `docs/runbooks/v3-dry-run.md` |

---

## A. Rows the copy leaves behind, and how that is kept safe

### M1. Results for a campaign or roll-out that doesn't exist are skipped

- **Decision:** a row in `recipients` whose `campaignId` is in neither
  `campaigns` nor `announcements` is not copied. Rule name in the report:
  `orphan_result`.
- **Why:** V3 stores results as `campaign-outcome` / `announcement-outcome`,
  keyed by the campaign and the email, and every screen reaches a result
  through its campaign. A result whose campaign is gone can't be reached by
  any screen, so copying it only puts dead rows into the new account.
- **Found in the sandbox on 11 Dec 2026:** 14 of 11,749 results, from
  campaigns such as `CMP-3432c94b1d`, `CMP-3d9302a25b` and `CMP-a0a10ec0ec`
  (deleted or test campaigns).
- **Alternatives considered:**
  - *Copy them anyway:* hides the problem and moves rubbish into the new
    account.
  - *Delete them in the sandbox first:* an irreversible hand edit to the
    source before the cut-over. The copy only reads the source, so skipping
    leaves the source whole and the decision reversible.
  - *Fail the run:* would block the migration on test leftovers.
- **Cost:** if one of these rows ever mattered, it exists only in the source
  until someone copies it by hand. The report lists every skipped ID.

### M2. Results with no email address are skipped

- **Decision:** a result with a missing or blank `recipientEmail` is not
  copied (`no_email`).
- **Why:** V3 keys a result by campaign **and email**. Without an email there
  is no key, and inventing one would create a result for a person who doesn't
  exist.
- **Found:** 2 rows, both in `CMP-POC-001`.
- **Alternatives:** use `recipientId` as a stand-in email (fabricated data);
  fail the run (blocks the migration on two rows).

### M3. Scenarios and landing pages whose ID isn't `SC-n` / `LP-n` are skipped

- **Decision:** a scenario or landing page whose ID doesn't match its prefix
  and a number (`odd_id`) is not copied.
- **Why:** P1 keeps existing IDs as they are, but it assumes they are in the
  app's format. The counter, the ID parser (`id_number`) and sorting all work
  on `PREFIX-number`. IDs typed by hand are test entries and would be the only
  records that break those assumptions.
- **Found:** three scenarios, `fwf`, `hhgh` and `nmnm2`.
- **Alternatives:** rename them to the next `SC-n` (changes an ID that other
  rows may already point to, the very thing P1 avoids); copy as they are
  (breaks the counter rule).
- **Cost:** campaigns that point at a skipped scenario keep their reference.
  The dry run already lists those as information.

### M4. Skipping is never silent, and it is bounded

- **Decision:** the rules in M1-M3 follow these constraints:
  1. Every skipped row is listed in the copy report, by source table, reason
     and ID (an ID containing an email is shown as a short hash, M10).
  2. Skipped rows count in the key checksum, so the "Keys match" column
     still proves that **every source row is accounted for**: written, kept,
     merged or skipped.
  3. **A cap per table:** more than `--max-skipped` rows (default 50) in one
     source table fails that table and writes **nothing** from it.
  4. **`--strict`** turns all skip rules off: such rows are copied or fail
     like any other row.
- **Why:** a skip rule is a way to lose data on purpose. The cap protects
  against the case where the *rule* is the bug: for example, if the campaigns
  table could not be read, every result would look orphaned and thousands of
  rows would be skipped with a green result. 50 is far above what was found
  (16 results, 3 scenarios) and far below a systemic mistake.
- **Alternatives:** a percentage cap (the 3 junk scenarios are 12% of only 25
  scenarios, so a percentage trips on a small table for no reason); no cap
  (trusts the rules completely).

### M5. The skip rules live in the copy, not in the source data

- **Decision:** the migration does not delete or edit anything in the source
  account. Cleaning the sandbox by hand is optional and separate.
- **Why:** the source must stay untouched until the cut-over is proven, so
  the copy can be re-run and the old system remains the fallback.

## B. Rows that are merged

### M6. The same person twice in one campaign becomes one row: the one that got furthest

- **Decision:** when two results in one campaign have the same lower-cased
  email, the copy keeps the one with the most progress (count of sent, opened,
  clicked, compromised, reported and acknowledged timestamps), then the latest
  `modifiedAt`. The others are reported as merged.
- **Why:** V3 keys a result by campaign and email, so only one can exist. The
  row with the most progress holds the truest outcome (a click can't be
  un-clicked), and the choice is deterministic, so a re-run gives the same
  result.
- **Found:** 3 duplicate pairs, all in `CMP-POC-001`.
- **Level in the dry run:** "fix", not a blocker, because the copy handles it.

### M7. Two people with the same email become one: the most recently changed

- **Decision:** `users` rows with the same lower-cased email become one row,
  keeping the most recently changed (then the one with more columns). The
  others are reported. The old ID is kept as `legacyUserId`.
- **Why:** V3 keys people by email, so two rows with one email cannot both exist.
- **Level in the dry run: still a blocker.** Merging two *people* is a
  judgement about identity, so a person should look at it before the copy.
- **Found on 11 Dec 2026:** none (904 users, no shared email).

## C. Converting rows

### M8. The copy can be re-run, and it never overwrites a change made in the target

- **Decision:**
  - HTML written to S3 is named by a hash of its content, so a re-run writes
    the same keys and nothing new.
  - A row is written only if the target doesn't have it, or still has the
    version the copy wrote (`attribute_not_exists(key) OR version <= 1`). A row
    changed in the target afterwards is **kept** and reported.
- **Why:** rehearsals will be run several times, and people will start using
  the target before the final copy. A blind overwrite would destroy their
  work; D1 already forbids overwriting an HTML object.

### M9. ID counters only move forward

- **Decision:** after copying, each counter (SC, LP, ANC, ANR) is set to at
  least the highest ID copied, using a condition so it can never decrease.
- **Why:** P1 keeps existing IDs. A counter behind them would hand out an ID
  that already exists.
- **Sandbox counter, decided 11 Dec 2026:** `counter#SC` is 129 and the
  highest scenario is SC-138. The next scenario created in the sandbox could
  collide. It is raised **by hand once, to 138**, with a conditional update that
  can only increase it. This is data in the sandbox (not infrastructure), and
  waiting for the migration would leave the collision risk open.

### M10. Reports never hold an email

- **Decision:** both reports show people only by a short one-way hash of
  their email (`email#3fa9c1`, `p-3fa9c1…`). The same address always gives the
  same hash.
- **Why:** reports are shared outside git (chat, email) and contain customer
  data; an email is personal data. A hash still lets two findings be matched
  to the same person.
- **How it is enforced:** a test seeds email-keyed tables (owner, member,
  ledger) and asserts that no `@` appears in the output. This closed a real
  leak found in review on 11 Dec 2026.

### M11. Campaign status is copied as it is

- **Decision:** the status value of a campaign is not translated. The report
  counts campaigns per status.
- **Why:** the V3 campaign status list is still a product decision
  (`docs/database-v3.md` §7). Translating now would encode a guess.

### M12. Derived tables are rebuilt in V3, not copied

- **Decision:** `insights-summaries`, `stats-daily` and `people-snapshots` are
  not copied (the dry run marks them "rebuilt"). `campaigns-catalog` is dropped
  (D6).
- **Why:** they are derived numbers that the builders compute, so copying
  them would carry figures calculated against the old model.
- **Exception, M13:** points ledger totals.

### M13. Points-ledger `TOTAL` rows are copied

- **Decision:** the ledger's `TOTAL` rows are copied with the entries.
- **Why:** the leaderboard reads them until the nightly rebuild replaces them.
  Without them the leaderboard would be empty after the cut-over until the
  first night.

### M14. Gamification rules become one `DEFAULT` row

- **Decision:** today's one row per event (`Opened`, `Clicked`, … with
  `PointsAssigned`) becomes V2's single `DEFAULT` rule, events as columns. If a
  value isn't a number, that rule row fails and nothing is written for it.
- **Why:** it is V2's shape (`docs/database-v2.md`).

### M15. `scenario-drafts` are counted, not converted yet

*Superseded by M39: the drafts move to V3 unchanged.*

- **Decision:** the 50 drafts (48 scenario, 2 landing page, from 7 people) are
  reported but not converted.
- **Why:** a draft holds the editor's form, not columns. Converting it needs the
  form-to-row mapping of the V3 editor, which is a frontend change. Guessing
  the mapping now risks corrupting people's drafts.

### M22. A NULL column is left out of the V3 row

- **Decision:** a column whose value is NULL in today's row is not written to the
  V3 row at all. "Not set" is an absent column, never a NULL.
- **Why:** found by the first real copy (12 Dec 2026). 10 campaigns had
  `StartTime` NULL, so the copy wrote `startAt` as NULL, and DynamoDB refused it
  for `status-startAt-index` ("Type mismatch for Index Key startAt Expected: S
  Actual: NULL"). An index key must be a real value or absent. The dry run could
  not see this, because it writes nothing. The same holds for every index key
  (`status`, `modifiedAt`, `draftOwner`, `startAt`), so the rule is general, not a
  patch for one column.
- **For the code that comes next:** when the API switches to the V3 campaigns
  table, a draft saves **without** `startAt` until a start time is chosen.
- **Cost:** none. A reader that finds no column treats it as unset, as it does
  for any other optional column.

### M23. The editors' autosave stays on `scenario-drafts` in V3, for now

*Still holds for the routes and their logic. M39 moves the table under them.*

- **Decision:** in V3 mode, `/scenario-drafts` and `/landing-page-drafts`
  are served as today, from today's `scenario-drafts` table. They no longer
  answer 410. A scenario or landing page **saved** from the editor is a
  `DRAFT` row of its own V3 table until it is published.
- **Why:** an autosave keeps the editor's unfinished form: fields that are
  never stored on a record (the landing page source chosen, the outcome text,
  a cover waiting to be attached again), the step and what is being edited,
  plus offline work and conflicts kept as separate drafts. Putting that into
  `DRAFT` rows means rewriting the draft kit and keeping a form blob, HTML
  included, on the row. That breaks D1 (HTML in S3) and risks the 400 KB
  row limit. The two layers (autosave, then saved but unpublished) are what
  people use today, so nothing changes for them.
- **Cost:** `scenario-drafts` stays until this is revisited. M15 (drafts not
  converted) still holds. Moving autosave onto V3 is a separate piece of work
  for later, with the form-to-row mapping M15 postponed.

### M24. Announcements move with today's shape kept in the Lambdas

- **Decision:** the announcement Lambdas read and write the three V3 tables
  (`announcement-templates`, `announcement-rollout`, `announcement-outcome`)
  but answer exactly as today: the same routes, fields and logic. The mapping
  is `backend/shared/v3_announcements.py`, used by every announcement Lambda.
  The screens don't change. One switch, `ANNOUNCEMENTS_MODEL=v3`, moves the
  whole group together, because the sender writes the rows that tracking and
  feedback update.
- **Why:** people's screens stay the same ("same fields, same logic"). A test
  runs the same requests against today's tables and the V3 tables and
  compares every answer.
- **Costs:**
  - The list reads each email body back from S3 to keep its fields (D1 keeps
    bodies out of rows). That's fine at today's size; later the screens can
    open one at a time.
  - New IDs have five digits (ANC-00012, P1).
  - SES feedback will find a row by its SES message ID, not by a recipient ID
    in the email's tags.

### M25. A roll-out keeps both its wall-clock times and its instants

- **Decision:** `announcementStartTime` and `announcementEndTime` (the UK
  wall-clock times picked in the wizard) become `startLocalTime` and
  `endLocalTime` in V3. `startAt` and `endAt` (the instants the server works
  out, and the scheduler's index) keep their names.
  `announcementTrainingPathId`, an older second name for the training path,
  keeps its own name too.
- **Why:** the first copy renamed the wall-clock times to `startAt`/`endAt`,
  so they collided with the instants, and which one survived depended on
  column order. The two training path names collided the same way. The
  scheduler and the edit screen need both times, and the way back to today's
  shape must be exact.
- **Action:** after this is merged, re-run the copy for the sandbox without
  `--resume`. Unedited roll-outs are rewritten (M8), now with both times.

### M26. A training row records the names of its own columns

- **Decision:** each V3 training row (paths, videos, quizzes, certificates,
  packages) has `legacyColumns`, a map from each V3 column name to today's
  name for it (`{"coverImageId": "Thumbnail(CoverImage)", ...}`). The way
  back to today's shape reads it. The mapping is
  `backend/shared/v3_training.py`, and the copy keeps its own copy of it
  (a test fails if the two differ).
- **Why:** training rows have no fixed set of columns: reference-api stores
  whatever the Training screens send. So a fixed rename list like the
  announcements' can't work, and the camelCase rule can't be undone
  (`TrainingPathName` and `trainingPathName` both become `trainingPathName`).
  With the map, every column comes back under its own name, including ones
  the screens add later.
- **Costs:**
  - Each row is a little larger (the map repeats the column names).
  - The copy previously dropped `updatedAt` from training rows, along with
    its other who-and-when bookkeeping. It now keeps the training row's own
    columns.

### M27. A path's approval is kept as approvalStatus

- **Decision:** today's `status` on a training path is its approval
  (`Pending`, `Published`, `Rejected`). In V3 it is kept as
  `approvalStatus`. V3's own `status` follows it: `PENDING_APPROVAL`,
  `PUBLISHED`, `REJECTED`, or `DELETED` for a soft-deleted row. Rows without
  an approval (videos, quizzes, certificates, packages) are `PUBLISHED`.
- **Why:** the first copy set every training row's `status` to `PUBLISHED`
  (or `DELETED`), overwriting a path's approval. A path waiting for approval
  would have looked approved.
- **Also:** a certificate's HTML page moves to S3 (`certificate-media/`, D1)
  and is read back for the list, so the list's fields stay as they are.
  Client-chosen IDs (TP-, TV-, TQ-, TC-) are kept as sent. New packages are
  numbered from the V3 counter with five digits (SP-00004, P1), and the list
  sorts packages by that number, so SP-003 and SP-00004 stay in order. The
  copy sets the SP counter past the highest package ID.
- **Action:** after this is merged, re-run the copy for the sandbox's
  training tables without `--resume`.

### M28. People keep the directory index, keyed by email

- **Decision:** V3 `master-user-database` gets a `directory-index`
  (`directory`, `nameKey`), like today's users table, holding only what the
  directory shows. Each person keeps `directory = "ALL"` and `searchText`.
  `nameKey` is the lower-case name + `#` + the email: V3's key, where today
  has the UserID. The Lambdas that read people (reference-api, campaigns-api,
  tracking, tracking-worker, and the Insights Lambdas) answer in today's
  shape through `backend/shared/v3_people.py`. One switch,
  `PEOPLE_MODEL=v3`, moves them together.
- **Why:** the paged directory, the recipient pickers and the login picker
  page through that index. The first copy took `directory` for where a person
  came from (renamed it `directorySource`) and dropped `nameKey`, so in V3 the
  directory would have been empty.
- **Costs:**
  - A person is found by their email in any case. Today a mixed-case
    address in the users table is found only when typed in the same case.
  - `GET /users/{id}` (nothing in the app calls it) answers with the
    directory's columns only, and finds the person with a filtered scan.
  - A `next` token issued before the flip is refused once after it; the
    screen starts the list again.
  - `backfill_user_directory.py` and the seed scripts still write today's
    users table.
- **Action:** after this is merged, re-run the copy for the sandbox without
  `--resume`, so every person has the directory attributes.

### M29. Lists and senders record their column names; members map one to one

- **Decision:**
  - **Lists and senders:** each V3 row in `userlists-data` and
    `sender-identities` has `legacyColumns`, as training rows do (M26).
    A list's V3 `recordStatus` (ACTIVE, or DELETED for a soft-deleted one)
    sits beside today's `status` (UPLOADING … READY), which keeps its name.
    A sender's email is kept as typed.
  - **Members:** a member in `userlists-recipient-wise` keeps today's names,
    which are already V3's. Only the copy's who-and-when fields are left out
    on the way back.
  - **Who uses it:** reference-api and recipient-ingest read and write
    through `backend/shared/v3_lists_store.py`. The mapping is
    `backend/shared/v3_lists.py`. One switch, `LISTS_MODEL=v3`, moves them
    together with approval, email-sender and announcement-sender (lists (c)).
- **Why:**
  - A list's row holds whatever the screens send (PUT merges the body), so a
    fixed rename list can't be exact. The first copy's who-and-when step also
    dropped the list's own `updatedAt`.
  - A sender's address is what SES verified. Lower-casing it, as the first
    copy did, could show a verified address as "Not verified".
- **Costs:**
  - recipient-ingest's S3-event start (unused: no bucket notification) only
    starts an upload for a list that exists in V3. Today it would make a bare
    list row.
- **Action:** after this is merged, re-run the copy for the sandbox without
  `--resume`.

### M30. Settings and the notification read state are copied unchanged

- **Decision:**
  - **settings:** every row other than an ID counter (the Insights
    `insights-targets`, report-pull's `report-pull#state`) goes to V3
    `settings` unchanged, with the row's own `version` kept (the targets'
    lock). The counters stay with M9.
  - **notification-reads:** each person's read state goes to V3 unchanged,
    under the lower-cased email.
  - **Re-runs:** a copied row carries `copiedAt`. A re-run writes it again
    only while the target has no row, or still the copy's own (it carries
    `copiedAt`).
- **Why:**
  - Without these, the Insights targets would be gone after report-pull's or
    reference-api's move, and everyone's bell would show every notification
    as unread once.
  - The copy's usual rule (M8: write while the target's `version` is at most
    the copy's) can't apply to these. The targets' `version` is their own
    lock, often past the copy's, and the copy can't stamp its own on it.
- **Costs:**
  - **Changes made in V3:** the app's rewrite of the targets replaces the
    whole row, so `copiedAt` goes and a re-run leaves it. The notification
    read state is updated in place, so when reference-api's notifications
    move, their V3 writes must remove `copiedAt` too, or a later re-run would
    bring back today's read state.
  - **Two rows for one email in different case** become one: the one marked
    read most recently.

### M31. Assignments and the ledger keep their own fields; only the keys are renamed

- **Decision:**
  - **The rows:** a V3 `training-assignments` or `points-ledger` row is
    today's row with `owner` as `userEmail`, and an assignment's
    `TrainingPathID` as `trainingPathId` (the key of the path index). It
    also carries `version`, `schemaVersion` and `migratedAt`. The copy gives
    these rows no who-and-when block, and the Lambdas leave those three out
    on the way back (`backend/shared/v3_progress.py`).
  - **Writes:** every V3 write by the app moves `version` on, so a copy
    re-run after the flip never overwrites a live row (M8).
  - **The switch:** one switch, `PROGRESS_MODEL=v3`, moves the readers and
    writers of these tables and the rules (M32) together.
- **Why:** the who-and-when block collided with the rows' own fields. A
  ledger entry already has its own `createdAt`, and the block dropped the
  TOTAL rows' `updatedAt`, which V3's leaderboard index carries. Their own
  `assignedAt`, `createdAt` and `updatedAt` already say when.
- **Costs:**
  - These V3 rows have no `modifiedAt`, `createdBy` or `modifiedBy`.
  - V3's `source-index` on these tables stays empty until something needs it.

### M32. The rules row keeps each event's row

- **Decision:** the V3 `gamification-rules` DEFAULT row keeps each event's
  points as a camelCase column, as designed, plus `legacyRules`: for each
  column, today's row without its points (`EventOperation` as typed,
  `LastModifiedOn`, `ModifiedBy`).
  - **Reads:** the Lambdas rebuild today's six rows from it.
  - **Edits:** an edit on the Gamification screen sets the points and that
    event's `ModifiedBy` and `LastModifiedOn` in one write. An unknown event
    is still refused.
- **Why:** the first copy kept only the points, so each event's name as
  typed, who changed it last and when were lost. The screen shows all three.

### M33. Campaign rows keep today's column names; their HTML is in S3

- **Decision:**
  - **Columns:** a V3 campaign row keeps every column under today's name.
    Today's names are already camelCase. The first copy renamed some
    (`trainingId` → `trainingPathId`, `campaignName` and `CampaignTitle` →
    `campaignTitle`, …), which today's code doesn't read, and two names could
    land on one.
  - **HTML:** `emailBody`, `browserPageHtml` and `landingPageContent` are
    objects in S3 (`campaign-media/`, D1), named by their content and read
    back where a Lambda needs them. `legacyHtml` records which column each
    came from.
  - **Bookkeeping:** every V3 write moves `version` on (M8). An old POC row
    that only has `CampaignStatus` is given the `status` V3's indexes need,
    marked `statusAdded` so the way back leaves it out.
  - **The adapter:** `backend/shared/v3_campaigns.py` stands in for the
    boto3 table the Lambdas use, so their update expressions are unchanged.
  - **Indexes:** today's `status-index` (status, createdAt) is V3's new
    `status-createdAt-index`, beside `status-startAt-index`.
  - **The switch:** one switch, `CAMPAIGNS_MODEL=v3`, moves campaigns,
    results and events together (campaigns (d)).
- **Why:** "same fields, same logic" with the least change. Translating the
  four Lambdas' hand-written update expressions to new names would be the
  riskiest part of the move. A draft often has no `startAt`, so a
  (status, startAt) index alone would hide drafts from the hub.
- **Costs:**
  - These rows don't get the V3 who-and-when block. Their own `createdAt`,
    `createdBy` and `updatedAt` stay.
  - The drafts index (`draftOwner`) stays empty until a screen needs it.
  - A full campaigns list reads each campaign's HTML from S3. The hub's
    `view=summary` doesn't.

### M34. A campaign's results keep today's fields, keyed by email

- **Decision:**
  - **The row:** a V3 `campaign-outcome` row is today's `recipients` row
    keyed (campaignId, lower-cased recipientEmail). Every column keeps its
    name, `recipientId` included, so the writers' conditions on it still
    hold. The row also carries `version` (moved on by every V3 write, M8),
    `schemaVersion` and `migratedAt`.
  - **No flags:** no YES/NO flags and no who-and-when block. The copy no
    longer adds them, and the timestamps (`sentAt`, `clickedAt`, …) stay the
    truth.
  - **Writes by email:** a writer names a person's row by email
    (`result_key`); email-sender has it at every write. The shared module is
    `backend/shared/v3_outcomes.py`.
  - **Roll-out results** (`announcement-outcome`, M24) are unchanged.
- **Why:**
  - The flags would have to be kept in step by every writer (email-sender,
    tracking, report-event, report-pull, feedback). Nothing reads them, and
    stale flags would be worse than none.
  - The first copy renamed `recipientId` to `legacyRecipientId`, which every
    writer's condition names.
- **Costs:**
  - A result is found by its email in lower case. recipient-ingest already
    writes list members that way; a test campaign's typed email is
    lower-cased.
  - Today's `recipientEmail-index` (recipientEmail, createdAt) is V3's
    `recipientEmail-sentAt-index`, so rows without `sentAt` are not in it.
    That matters for its readers (the bell, Insights), which move in (c)
    and (d).

### M35. Events move with campaigns and name the person by email

- **Decision:**
  - **Events:** with `CAMPAIGNS_MODEL=v3` every event (click, compromise,
    report, acknowledgement) goes to V3's `events` table. Its shape is
    today's, plus `recipientEmail`, so points-engine can read the person's
    result by its key in campaigns (d).
  - **Lookups:** a press or a reported email is found through
    `campaign-outcome`'s tracking-token and SES-message indexes.
    - An announcement's person is still in today's `recipients` until the
      announcements switch (M24), so a token lookup falls back to today's
      table for announcement rows only, and writes go back where the row was
      found.
    - A campaign's row is never taken from today's table in V3 mode: a V3
      write by its key would make a half row.
  - **The shared helpers** (`find`, `key_for`, `events_tbl`, `event_item`)
    are in `backend/shared/v3_outcomes.py`, used by tracking (and
    tracking-worker), report-event and report-pull.
- **Why:** the events stream feeds points-engine and moves to V3 with the
  campaigns switch (M36). Without the email, points-engine would have to
  filter a whole campaign's results to find the person.
- **Costs:** a campaign result written to today's table after the copy and
  before the flip is not seen in V3. That is why the runbook has a quiet
  period: nothing sending and no test emails being clicked.

### M36. The stream triggers hand over beside each other; summaries are keyed by email

- **Decision:**
  - **Two triggers, not one moved.** points-engine and insights-summarise get
    a second trigger on V3's `events` and `campaign-outcome` streams
    (`campaigns_v3_streams`), in their own apply after the final copy and
    before `campaigns_model`, starting at LATEST. Today's triggers stay until
    today's tables are retired, to drain.
  - **points-engine** reads the campaign from V3 (no HTML) and the person's
    result by the event's `recipientEmail` (M35), and checks its
    `recipientId` is the one the event names. An event without the email was
    written before the flip: its person comes from today's row by
    recipientId, as before. An acknowledgement's person stays with
    `announcements_model`.
  - **Summaries** are keyed `campaignId#email` in V3 mode (V3's own key, the
    only one a REMOVE record on its NEW_IMAGE stream carries); today's are
    `campaignId#recipientId`. The Lambda leaves a record from the other
    table alone. The backfill's `--v3` rebuilds them from `campaign-outcome`,
    deleting those keyed today's way, and refuses while the `#backfill`
    marker is there, so Insights reads results directly until it is done.
  - **Read-only callers** (points-engine, Insights, reference-api) read V3
    campaigns with `html="none"`: never an S3 read. A projection that names
    `status` also brings `statusAdded`, so an old POC row never shows the
    status the copy gave it.
  - The bell's `received` rows serve announcement notes only, so they stay
    on today's `recipients` with `announcements_model`.
- **Why:** moving a trigger replaces it: events written between the old one
  going and the new one starting would never score, and a new trigger that
  read from the start of the stream would score the copy's events again.
  Adding the V3 one first, at LATEST, while nothing but the copy has written
  V3, avoids both.
- **Costs:** two triggers per Lambda for a while (each stream allows two).
  The summaries are rebuilt once, and Insights is built from the results
  table for the few minutes that takes.

### M37. The Insights targets, the bell's read state and report-pull's place switch together

- **Decision:**
  - **One switch, `settings_model`,** on reference-api and report-pull. With
    it on, the Insights targets and report-pull's place are read and written
    in V3 `settings`, and the bell's read state in V3 `notification-reads`.
    The rows are the ones the copy made (M30), so only the table changes.
  - **The targets** keep their own `version`, so a page opened before the
    flip still saves. A save writes the whole row, so the copy's `copiedAt`
    goes with it.
  - **The read state:** each V3 update also removes `copiedAt` (M30), so a
    copy re-run after the flip never writes today's read state back.
  - **report-pull's place:** its save writes the whole row; a read leaves
    the copy's `copiedAt` out, so the row is today's shape.
  - **Not the ID counters** (`counter#SC`, `LP`, `ANC`, `ANR`, `SP`): each
    moves with its content switch, whose V3 store draws from V3 `settings`
    (M9). Moving them here too would let one prefix be drawn from two places.
- **Why:** these rows belong to no other group and are small. Moving them
  together keeps reference-api's two settings tables on one side at a time.
- **Costs:** report-pull's grant on V3 `settings` is limited to its own row,
  as today's is.

### M38. tracking's catalogue landing page moves with the content switch

- **Decision:** with `content_model = "v3"`, tracking reads the catalogue
  landing page a campaign names (`landingPageId`, when the campaign has no
  copy of its own) from V3 `landing-page-catalogue` under the same ID, its
  HTML from S3 (`landingPageKey`). A page with status DELETED reads as gone:
  the standard awareness page, as for a page removed from today's table.
  Drafts and published pages show as today. Any failure (no row, no object,
  no access) logs one line and shows the standard page.
- **Why:** reference-api edits and creates pages only in V3 after the flip.
  Left on today's table, tracking would show a changed page's old version,
  and the standard page for a page made after the flip.
- **Costs:** tracking's role gets read access to V3 `landing-page-catalogue`
  and to `landing-page-media/` in S3. One more S3 read per click on such a
  campaign.

### M39. The editors' autosave moves to V3 as it is

- **Decision:**
  - **A V3 `scenario-drafts` table** with today's keys (`owner`, `draftId`)
    and today's small fixed capacity. It is the 27th V3 table; every other is
    on demand.
  - **The copy** moves each autosave row unchanged, under the lower-cased
    owner, marked `copiedAt`, with the same re-run guard as M30: a re-run
    rewrites a row only while it is still the copy's own. The editors write
    a draft whole, so the first autosave in V3 drops the mark. The copy
    report no longer lists the drafts as not converted.
  - **reference-api** serves `/scenario-drafts` and `/landing-page-drafts`
    from it with `content_model = "v3"`: the same routes and code (M23),
    only the table changes, so autosave and the scenario or landing page it
    is for are always on the same side.
- **Why:** converting the autosave into `DRAFT` rows was set aside (M15,
  M23): it means rewriting the editors' draft handling, HTML inside rows and
  the 400 KB row limit. But left on today's table, it would be the one table
  that keeps today's tables alive after every switch, and that has to be
  rebuilt by hand in the Vodafone account.
- **Costs:** an autosave made between the last copy and the flip stays on
  today's table only. The content runbook asks people to stop editing for
  those few minutes and re-runs the copy just before the flip.


### M16. The dry run is read-only and runs in CloudShell with a read-only role

- **Decision:** it only lists and scans tables. Run it from AWS CloudShell in
  the sandbox account, with `dynamodb:ListTables`, `Scan` and `DescribeTable`
  on `<prefix>-*` only.
- **Why:** a mistake cannot change data, there is no credential on a laptop,
  and CloudShell already has the account sign-in. A scan is acceptable here
  because it is a one-off maintenance job (the data-access module itself has
  no scan).

### M17. What "blocker", "fix" and "info" mean

- **Decision:**
  - **blocker:** the copy would fail, or two *people* would be merged: a person
    must decide first. Today: shared emails, a counter behind its highest ID,
    rows without their key, users without an email.
  - **fix:** the copy has a rule for it (rename, move to S3, rewrite an
    address) or skips or merges on purpose (M1-M3, M6). The report keeps it
    visible.
  - **info:** counts and notes.
- **Why:** a blocker that the copy already handles would train people to ignore
  blockers. Until 11 Dec 2026 the dry run called the results the copy now
  skips or merges "blockers"; they are "fix" now, and the message says what
  the copy does with them.

### M18. Binary columns are handled in the row-size check

- **Decision:** the size check turns binary values, bytes and sets into a
  stand-in of the right size.
- **Why:** the first real run crashed on a table with a binary column
  (`TypeError: __str__ returned non-string`). Only the size matters there.

## E. Creating the new tables and retiring the old ones

### M19. All 26 V3 tables are created together, in the sandbox, behind a switch

- **Decision:** the 26 V3 tables are defined in `infra/terraform/v3_tables.tf`
  behind `var.v3_tables` (off by default). The sandbox turns it on in
  `environments/free.tfvars`; the Vodafone account stays off until its own
  rehearsal.
- **Why together, when D7 says one table at a time:** D7 is about *switching*
  a table onto the new one, which stays one at a time. Creating an empty
  on-demand table costs nothing and changes nothing for any Lambda. One plan
  with `26 to add, 0 to destroy` is easier to check than 26 small ones.
- **Alternatives:** create each table in the PR that switches it (26 plans,
  and the copy rehearsal could not cover everything at once).

### M20. "Replace" means create, copy, switch, retire. Nothing is deleted automatically

- **Decision:** today's tables are replaced in four steps: create the V3 table
  beside the old one, copy, switch the Lambda's `<NAME>_TABLE` variable, and
  retire the old table after a clean watch (2 weeks, with a final export to S3
  first). Retiring is done by hand from a terminal. Nothing in Terraform or the
  workflow deletes a table.
- **Why:** DynamoDB can't rename a table or change its key, and Terraform can't
  either, so a "replace" in Terraform would mean destroy-then-create, which
  loses the data. The old table is also the rollback until the very end.
- **How it is enforced:** the tables have deletion protection, and the
  Terraform role has a `NeverDeleteData` deny. This also means that turning
  `v3_tables` back off does **not** remove the V3 tables.
- **Cost of this choice:** old and new tables exist side by side for a few
  weeks (M21).

### M21. The overlap costs pennies in the sandbox

- **Decision:** accept the overlap; don't try to avoid it.
- **Why, with the figures (approximate; check `ap-south-1` prices):**
  - **Empty on-demand tables:** no hourly charge, $0.
  - **Storage:** the sandbox is well under a few hundred MB (about 11,700
    results, 11,800 events, 5,700 ledger rows, 900 users; the largest row
    about 17 KB). DynamoDB's free tier covers 25 GB, so two copies are free.
  - **The copy:** about 45,000 rows plus their index entries, at roughly
    US$1.25-1.5 per million on-demand writes: well under US$1.
  - **Backups:** `table_backups` is off in the sandbox. In the Vodafone account
    point-in-time recovery is on, about US$0.20 per GB-month: pennies at this size.
- **Where the real cost is:** the security items in
  `docs/database-v3-migration.md` §11.10 (WAF, logging, malware scanning,
  about US$15-20 a month), which are a separate approval, not the tables.

---

## What the first dry run found (11 Dec 2026, sandbox account)

| Finding | Count | What happens |
|---|---|---|
| `counter#SC` (129) behind the highest scenario ID (138) | 1 | Raised by hand once (M9); the copy also sets it in the target |
| Results for a campaign that doesn't exist | 14 | Skipped, listed (M1) |
| Results without an email | 2 | Skipped, listed (M2) |
| Same person twice in `CMP-POC-001` | 3 pairs | Merged, furthest wins (M6) |
| Scenarios with IDs `fwf`, `hhgh`, `nmnm2` | 3 | Skipped, listed (M3) |
| Campaigns "without a title" | 188 | **False alarm:** the check didn't know the `campaignTitle` column. Fixed |
| Old CloudFront or API address | 2 campaigns, 1 scenario, 6 drafts, 1 certificate | Rewritten by the copy with `--old-domain` and `--new-domain` (drafts later, M15) |
| HTML in columns | up to 17 KB per row | Moves to S3 (D1) |
| Scenarios pointing at a missing landing page | 4 (`SC-022`, `SC-115`, `SC-128`, `nmnm2`) | **Open:** check in the app |
| `Thumbnail(CoverImage)` holding HTML in 3 quizzes and 5 videos | 8 | **Open:** probably an `<img>` tag, not an image ID. Look at one row before the copy |
| Users sharing an email | 0 | Nothing to do |

Row counts that matter for planning: 904 users, 11,749 results, 11,768 events
(copied unchanged), 5,719 ledger rows, 836 training assignments, 189 campaigns,
25 scenarios, 11 landing pages, 11 announcements. Rebuilt, not copied: 11,748
insight summaries, 10,400 people snapshots and 1,791 daily stats. Dropped: 10
`campaigns-catalog` rows.

## Still open

- The 4 scenarios whose landing page is missing, and the 8 `Thumbnail(CoverImage)`
  values (table above).
- Converting `scenario-drafts` (M15) and moving the editors' autosave onto V3 (M23), with the V3 editor change.
- The V3 campaign status list (M11).
- The open product questions in `docs/database-v3-migration.md` §9.
