import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DRAFT_KIND, draftKind, myCampaignDrafts, copyForNewDraft,
  START_FRESH_ID,
  WIZARD_STEPS,
  routeForStep,
  stepName,
  savedStep,
  hasProgress,
  shouldOfferResume,
  draftLabel,
  isOwnDraft,
  isCreatedBy,
  isOwnText,
  detailsFieldValue,
  isSameScenario,
  scenarioContent,
  hasEditsBeyondScenario,
  templatePatch,
  templatePick,
  lastSaved,
  latestSavedFirst,
} from './campaignWizard.js';

const PHISH = {
  scenarioId: 'SC-001',
  scenarioName: 'Password Expiry',
  description: 'Password reset lure',
  campaignType: 'Credential Harvest',
  targetAudience: 'All Employees',
  difficulty: 'Low',
  motivator: 'Urgency',
  senderEmailId: 'it@example.com',
  senderName: 'IT Desk',
  emailSubject: 'Your password expires today',
  emailBody: '<p>Reset now</p>',
  landingPageId: 'LP-002',
  trainingId: 'TP-003',
  CoverImageID: 'CovImg-001.png',
};

const PARCEL = {
  ...PHISH,
  scenarioId: 'SC-002',
  scenarioName: 'Parcel Delivery',
  description: 'Courier lure',
  emailSubject: 'Your parcel is waiting',
  emailBody: '<p>Track it</p>',
  landingPageId: 'LP-004',
  trainingId: 'TP-001',
};

// A draft exactly as step 1 leaves it after "Use This" on PHISH.
const fromTemplate = (scenario, extra = {}) => ({
  campaignId: 'CMP-1',
  status: 'DRAFT',
  ...templatePatch(scenario, {}, null),
  ...extra,
});

test('every step has a route, and unknown steps fall back', () => {
  assert.equal(WIZARD_STEPS.length, 6);
  assert.equal(routeForStep(1), '/start-campaign');
  assert.equal(routeForStep(3), '/start-campaign/email');
  assert.equal(routeForStep('6'), '/start-campaign/review');
  assert.equal(routeForStep(undefined, 2), '/start-campaign/details');
  assert.equal(routeForStep(0, 2), '/start-campaign/details');
  assert.equal(routeForStep(7), '/start-campaign');
  assert.equal(routeForStep(2.5, 4), '/start-campaign/landing-page');
});

test('step names match the resume prompt wording', () => {
  assert.deepEqual(
    WIZARD_STEPS.map((s) => stepName(s.step)),
    ['Choose a scenario', 'Details & settings', 'Email', 'Landing page', 'Training', 'Review & publish']
  );
  assert.equal(stepName(9), '');
});

test('savedStep reads wizardStep, else the fallback', () => {
  assert.equal(savedStep({ wizardStep: 4 }), 4);
  assert.equal(savedStep({ wizardStep: '5' }), 5);
  assert.equal(savedStep({}), 2);
  assert.equal(savedStep({ wizardStep: 99 }, 1), 1);
  assert.equal(savedStep(null), 2);
});

test('hasProgress: nothing of the user\'s yet', () => {
  assert.equal(hasProgress(null), false);
  assert.equal(hasProgress({ campaignId: 'CMP-1', status: 'DRAFT' }), false);
  assert.equal(hasProgress({ wizardStep: 1 }), false);
  assert.equal(hasProgress({ wizardStep: 2 }), false);
  assert.equal(hasProgress({ campaignTitle: '   ' }), false);
  assert.equal(hasProgress({ scenarioId: 'SC-001' }), false);
  // Only opened from a template (or Start fresh), at step 1 or 2: the template's own content.
  assert.equal(hasProgress(fromTemplate(PHISH, { wizardStep: 2 })), false);
  assert.equal(hasProgress(fromTemplate({ scenarioId: START_FRESH_ID }, { wizardStep: 2 })), false);
  // Step 2 moved through without typing saves its untouched defaults.
  assert.equal(
    hasProgress(fromTemplate(PHISH, { wizardStep: 1, startTime: '', endTime: '', isTestCampaign: false, autoEndPostSending: true })),
    false
  );
});

test('hasProgress: the user\'s own work', () => {
  const opened = fromTemplate(PHISH, { wizardStep: 2 });
  assert.equal(hasProgress({ ...opened, wizardStep: 3 }), true);
  assert.equal(hasProgress({ ...opened, savedAsDraft: true }), true);
  assert.equal(hasProgress({ ...opened, campaignTitle: 'Q3 drill', campaignTitleSetByUser: true }), true);
  assert.equal(hasProgress({ ...opened, campaignDescriptionSetByUser: true }), true);
  assert.equal(hasProgress({ ...opened, startTime: '2026-11-02T10:00' }), true);
  assert.equal(hasProgress({ ...opened, endTime: '2026-11-03T10:00' }), true);
  assert.equal(hasProgress({ ...opened, selectedListId: 'UL-1' }), true);
  assert.equal(hasProgress({ ...opened, testRecipientEmails: ['me@x.com'] }), true);
  assert.equal(hasProgress({ ...opened, testRecipientEmails: [] }), false);
  assert.equal(hasProgress({ ...opened, isTestCampaign: true }), true);
  assert.equal(hasProgress({ ...opened, autoEndPostSending: false }), true);
  assert.equal(hasProgress({ ...opened, landingPageContent: '<div/>' }), true);
  assert.equal(hasProgress({ ...opened, trainingPathAttachedByUser: true }), true);
  // Older drafts without the flags: a title other than the template's name.
  assert.equal(hasProgress({ campaignTitle: 'Q3 drill' }), true);
  assert.equal(hasProgress({ ...opened, campaignTitle: 'Q3 drill' }), true);
});

test('resume is offered only for an editable draft with progress', () => {
  assert.equal(shouldOfferResume({ status: 'DRAFT', wizardStep: 3 }), true);
  assert.equal(shouldOfferResume({ status: 'REJECTED', scenarioId: 'SC-001', startTime: '2026-11-02T10:00' }), true);
  assert.equal(shouldOfferResume(fromTemplate(PHISH, { wizardStep: 2 })), false);
  assert.equal(shouldOfferResume({ wizardStep: 3 }), true);
  assert.equal(shouldOfferResume({ status: 'PENDING_APPROVAL', wizardStep: 6 }), false);
  assert.equal(shouldOfferResume({ status: 'DRAFT' }), false);
  assert.equal(shouldOfferResume(null), false);
});

test('draftLabel prefers the title, then the scenario name', () => {
  assert.equal(draftLabel({ campaignTitle: 'Q3 drill', scenarioName: 'X' }), 'Q3 drill');
  assert.equal(draftLabel({ campaignTitle: ' ', scenarioName: 'Parcel Delivery' }), 'Parcel Delivery');
  assert.equal(draftLabel({}), 'Untitled campaign');
});

test('ownership is compared case-insensitively', () => {
  assert.equal(isOwnDraft({ createdBy: 'Alice@Example.com' }, 'alice@example.com'), true);
  assert.equal(isOwnDraft({ createdBy: 'bob@example.com' }, 'alice@example.com'), false);
  // Older rows have no owner: openable, but never adopted from the shared pointer.
  assert.equal(isOwnDraft({}, 'alice@example.com'), true);
  assert.equal(isCreatedBy({}, 'alice@example.com'), false);
  assert.equal(isCreatedBy({ createdBy: 'ALICE@example.com ' }, 'alice@example.com'), true);
  assert.equal(isCreatedBy({ createdBy: 'bob@example.com' }, 'alice@example.com'), false);
});

test('isSameScenario', () => {
  assert.equal(isSameScenario({ scenarioId: 'SC-001' }, 'SC-001'), true);
  assert.equal(isSameScenario({ scenarioId: 'SC-001' }, 'SC-002'), false);
  assert.equal(isSameScenario({}, 'SC-001'), false);
  assert.equal(isSameScenario({ scenarioId: START_FRESH_ID, isStartFresh: true }, START_FRESH_ID), true);
  assert.equal(isSameScenario(null, 'SC-001'), false);
});

test('picking a scenario copies its content into the campaign', () => {
  const patch = templatePatch(PHISH, {}, null);
  assert.equal(patch.scenarioId, 'SC-001');
  assert.equal(patch.isStartFresh, false);
  assert.equal(patch.campaignTitle, 'Password Expiry');
  assert.equal(patch.emailSubject, PHISH.emailSubject);
  assert.equal(patch.landingPageId, 'LP-002');
  assert.equal(patch.trainingId, 'TP-003');
  // A previous template's landing page / training copy never leaks across.
  assert.equal(patch.landingPageContent, '');
  assert.equal(patch.trainingPathAttachedByUser, false);
});

test('the template is copied, never mutated', () => {
  const before = JSON.stringify(PHISH);
  const patch = templatePatch(PHISH, { campaignTitle: 'Mine' }, PARCEL);
  patch.emailSubject = 'edited';
  assert.equal(JSON.stringify(PHISH), before);
});

test('the user’s own title and description are never in a template patch', () => {
  // Typed on step 2 (flagged), even when the wording matches a scenario's.
  const flagged = templatePatch(
    PARCEL,
    { campaignTitle: 'Password Expiry', campaignTitleSetByUser: true, campaignDescription: 'Mine', campaignDescriptionSetByUser: true },
    PHISH
  );
  assert.equal('campaignTitle' in flagged, false);
  assert.equal('campaignDescription' in flagged, false);

  // Older drafts (no flag): anything other than the previous template's wording.
  const legacy = templatePatch(PARCEL, { campaignTitle: 'Q3 drill', campaignDescription: 'Mine' }, PHISH);
  assert.equal('campaignTitle' in legacy, false);
  assert.equal('campaignDescription' in legacy, false);

  // Previous template unknown: keep whatever is there.
  assert.equal('campaignTitle' in templatePatch(PARCEL, { campaignTitle: 'Password Expiry' }, null), false);
});

test('a title the previous template filled in follows the new template, never blank', () => {
  const auto = templatePatch(PARCEL, fromTemplate(PHISH), PHISH);
  assert.equal(auto.campaignTitle, 'Parcel Delivery');
  assert.equal(auto.campaignDescription, 'Courier lure');
  // A template without a name keeps the old wording rather than blanking it.
  const unnamed = templatePatch({ scenarioId: 'SC-009' }, fromTemplate(PHISH), PHISH);
  assert.equal(unnamed.campaignTitle, 'Password Expiry');
});

test('Start fresh blanks the template content but never the user’s title / description', () => {
  const typed = { ...fromTemplate(PHISH), campaignTitle: 'Q3 drill', campaignTitleSetByUser: true, campaignDescription: 'Mine', campaignDescriptionSetByUser: true };
  const patch = templatePatch({ scenarioId: START_FRESH_ID }, typed, PHISH);
  assert.equal(patch.isStartFresh, true);
  assert.equal(patch.scenarioId, START_FRESH_ID);
  assert.equal('campaignTitle' in patch, false);
  assert.equal('campaignDescription' in patch, false);
  assert.equal(patch.emailBody, '');
  assert.deepEqual(scenarioContent(null), {
    senderEmailId: '', senderName: '', emailSubject: '', emailBody: '', browserPageHtml: '', landingPageId: '', trainingId: '',
  });
  // Only the previous template's own wording is cleared.
  const auto = templatePatch(null, fromTemplate(PHISH), PHISH);
  assert.equal(auto.campaignTitle, '');
  assert.equal(auto.campaignDescription, '');
});

test('Start fresh -> type details -> come back -> Start fresh again re-applies nothing', () => {
  const draft = {
    ...fromTemplate({ scenarioId: START_FRESH_ID }),
    campaignTitle: 'Q3 drill',
    campaignTitleSetByUser: true,
    campaignDescription: 'Quarterly drill',
    campaignDescriptionSetByUser: true,
    wizardStep: 2,
  };
  assert.equal(isSameScenario(draft, START_FRESH_ID), true);
  assert.equal(isSameScenario({ scenarioId: START_FRESH_ID }, START_FRESH_ID), true);
});

test('isOwnText', () => {
  assert.equal(isOwnText('', true, 'X'), false);
  assert.equal(isOwnText('Password Expiry', true, 'Password Expiry'), true);
  assert.equal(isOwnText('Password Expiry', undefined, 'Password Expiry'), false);
  assert.equal(isOwnText('Q3 drill', undefined, 'Password Expiry'), true);
});

test('step 2 shows typed text, and hides only unflagged template wording', () => {
  const names = ['Start Fresh', 'Password Expiry', 'Parcel Delivery'];
  assert.equal(detailsFieldValue('Password Expiry', true, names), 'Password Expiry');
  assert.equal(detailsFieldValue('Password Expiry', undefined, names), '');
  assert.equal(detailsFieldValue(' Parcel Delivery ', false, names), '');
  assert.equal(detailsFieldValue('Q3 drill', undefined, names), 'Q3 drill');
  assert.equal(detailsFieldValue('', true, names), '');
  assert.equal(detailsFieldValue(undefined, undefined, names), '');
  assert.equal(detailsFieldValue('Anything', undefined, [undefined, '']), 'Anything');
});

test('no edits: a fresh draft, or one still exactly as its template left it', () => {
  assert.equal(hasEditsBeyondScenario({ campaignId: 'CMP-1', status: 'DRAFT' }, null), false);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH), PHISH), false);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { wizardStep: 2 }), PHISH), false);
  // Step 3 trims on save; whitespace alone is not an edit.
  assert.equal(
    hasEditsBeyondScenario(fromTemplate(PHISH, { senderName: ' IT Desk ' }), PHISH),
    false
  );
  assert.equal(hasEditsBeyondScenario(fromTemplate({ scenarioId: START_FRESH_ID }), null), false);
});

test('edits: a later step reached, or template content changed', () => {
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { wizardStep: 3 }), PHISH), true);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { emailSubject: 'Mine' }), PHISH), true);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { emailBody: '<p>x</p>' }), PHISH), true);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { landingPageId: 'LP-009' }), PHISH), true);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { trainingId: 'TP-009' }), PHISH), true);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { landingPageContent: '<div/>' }), PHISH), true);
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH, { trainingPathAttachedByUser: true }), PHISH), true);
  assert.equal(
    hasEditsBeyondScenario(fromTemplate({ scenarioId: START_FRESH_ID }, { emailSubject: 'Hi' }), null),
    true
  );
});

test('edits: a template that can no longer be found counts any content', () => {
  assert.equal(hasEditsBeyondScenario(fromTemplate(PHISH), null), true);
  assert.equal(hasEditsBeyondScenario({ scenarioId: 'SC-404' }, null), false);
});

test('templatePick: a template starts a new campaign unless back from step 2', () => {
  const inProgress = fromTemplate(PHISH, {
    campaignId: 'CMP-1',
    status: 'DRAFT',
    wizardStep: 2,
    campaignTitle: 'Q3 drill',
    campaignTitleSetByUser: true,
  });
  const pick = (over) => templatePick({ draft: inProgress, scenarioId: PARCEL.scenarioId, previous: PHISH, ...over });
  // Arrived from anywhere else: always a new campaign, even the same template.
  assert.equal(pick({}), 'new');
  assert.equal(pick({ scenarioId: PHISH.scenarioId }), 'new');
  assert.equal(pick({ scenarioId: START_FRESH_ID }), 'new');
  // Nothing in progress: the template fills the new, blank campaign.
  assert.equal(templatePick({ draft: {}, scenarioId: PARCEL.scenarioId }), 'apply');
  assert.equal(templatePick({ draft: null, scenarioId: PARCEL.scenarioId }), 'apply');
  assert.equal(templatePick({ draft: { campaignId: 'CMP-2', status: 'DRAFT' }, scenarioId: PARCEL.scenarioId }), 'apply');
  assert.equal(templatePick({ editing: true, draft: {}, scenarioId: PARCEL.scenarioId }), 'apply');
  // Submitted or sent: not in progress here.
  assert.equal(pick({ draft: { ...inProgress, status: 'PENDING_APPROVAL' } }), 'apply');
});

test('templatePick: back from step 2 the template changes this campaign', () => {
  const inProgress = fromTemplate(PHISH, {
    campaignId: 'CMP-1',
    status: 'DRAFT',
    wizardStep: 1,
    campaignTitle: 'Q3 drill',
    campaignTitleSetByUser: true,
  });
  const pick = (over) =>
    templatePick({ editing: true, draft: inProgress, scenarioId: PARCEL.scenarioId, previous: PHISH, ...over });
  assert.equal(pick({ scenarioId: PHISH.scenarioId }), 'same');
  assert.equal(pick({}), 'apply');
  assert.equal(pick({ draft: { ...inProgress, emailSubject: 'Mine' } }), 'confirm');
  assert.equal(pick({ draft: { ...inProgress, wizardStep: 3 } }), 'confirm');
});

test('templatePick: a campaign only opened from a template is reused, not kept', () => {
  const opened = fromTemplate(PHISH, { campaignId: 'CMP-1', status: 'DRAFT', wizardStep: 2 });
  for (const editing of [false, true]) {
    assert.equal(templatePick({ editing, draft: opened, scenarioId: PARCEL.scenarioId, previous: PHISH }), 'apply');
    assert.equal(templatePick({ editing, draft: opened, scenarioId: START_FRESH_ID, previous: PHISH }), 'apply');
  }
  // The template's email changed (only possible past step 2): never reused.
  const edited = { ...opened, emailSubject: 'Mine' };
  assert.equal(templatePick({ draft: edited, scenarioId: PARCEL.scenarioId, previous: PHISH }), 'new');
  assert.equal(templatePick({ editing: true, draft: edited, scenarioId: PARCEL.scenarioId, previous: PHISH }), 'confirm');
  // Saved as a draft on purpose: kept, and a template starts a new one.
  assert.equal(
    templatePick({ draft: { ...opened, savedAsDraft: true }, scenarioId: PARCEL.scenarioId, previous: PHISH }),
    'new'
  );
});

test('latestSavedFirst: the draft saved most recently first, by update then creation', () => {
  const drafts = [
    { campaignId: 'A', createdAt: '2026-10-01T09:00:01Z', updatedAt: '2026-10-01T09:00:04Z' },
    { campaignId: 'B', createdAt: '2026-10-01T09:00:02Z', updatedAt: '2026-10-01T09:00:02Z' },
    { campaignId: 'C', createdAt: '2026-10-01T09:00:03Z' },
    { campaignId: 'D' },
  ];
  assert.deepEqual(latestSavedFirst(drafts).map((d) => d.campaignId), ['A', 'C', 'B', 'D']);
  assert.equal(drafts[0].campaignId, 'A'); // not sorted in place
  assert.deepEqual(latestSavedFirst().map((d) => d.campaignId), []);
  // The Campaigns screen's shape (LastModified / CreationDate) too.
  assert.equal(lastSaved({ LastModified: '2026-10-02T00:00:00Z', CreationDate: '2026-10-01T00:00:00Z' }), '2026-10-02T00:00:00Z');
  assert.equal(lastSaved(null), '');
});

test('a copy of a rejected campaign keeps its content, not its identity, history or schedule', () => {
  const stored = {
    campaignId: 'CMP-1', status: 'REJECTED', createdAt: 'a', updatedAt: 'b', createdBy: 'old@x.com',
    campaignTitle: 'Payroll update', campaignDescription: 'D', emailSubject: 'S', emailBody: '<p>x</p>',
    senderEmailId: 'it@x.com', selectedListId: 'UL-1', landingPageId: 'LP-1', trainingId: 'TP-1',
    startTime: '2026-11-05T14:30', endTime: '2026-11-06T14:30', startAt: 'z', endAt: 'z',
    trainingExpiryDate: '2026-11-20T14:30', trainingExpiryAt: 'z', timeZone: 'Asia/Kolkata',
    submittedBy: 'c', submittedAt: 'c', submissionComments: 'c', approvedBy: 'm', rejectedBy: 'm', rejectedAt: 'm',
    rejectionComments: 'No', changesRequested: false, withdrawnBy: 'c', sentCount: 3, wizardStep: 5,
    senderName: 'IT Desk', sendingStartedAt: 's', sendStatus: 's', failedCount: 1, failureReason: 'f', recipientCount: 9, sesMessageId: 'm',
  };
  const copy = copyForNewDraft(stored, 'new@x.com');
  assert.deepEqual(copy, {
    campaignTitle: 'Payroll update (copy)', campaignTitleSetByUser: true, campaignDescription: 'D', emailSubject: 'S',
    emailBody: '<p>x</p>', senderEmailId: 'it@x.com', senderName: 'IT Desk', selectedListId: 'UL-1', landingPageId: 'LP-1', trainingId: 'TP-1',
    createdBy: 'new@x.com', wizardStep: 2,
  });
});


test('Start New Campaign -> Drafts: own drafts, sent back for changes, failed sends', () => {
  const me = 'sarah@vodafone.com';
  const rows = [
    { campaignId: 'D1', status: 'DRAFT', createdBy: me, campaignTitleSetByUser: true, campaignTitle: 'a', updatedAt: '2026-11-01' },
    { campaignId: 'D2', status: 'DRAFT', createdBy: me, updatedAt: '2026-11-05' }, // nothing of hers in it
    { campaignId: 'C1', status: 'REJECTED', changesRequested: true, createdBy: 'Sarah@Vodafone.com', updatedAt: '2026-11-04' },
    { campaignId: 'R1', status: 'REJECTED', changesRequested: false, createdBy: me, updatedAt: '2026-11-06' }, // final
    { campaignId: 'F1', status: 'FAILED', createdBy: me, updatedAt: '2026-11-03' },
    { campaignId: 'P1', status: 'PENDING_APPROVAL', createdBy: me },
    { campaignId: 'X1', status: 'REJECTED', changesRequested: true, createdBy: 'karim@vodafone.com' },
  ];
  const got = myCampaignDrafts(rows, me);
  assert.deepEqual(got.map((c) => c.campaignId), ['C1', 'F1', 'D1']);
  assert.deepEqual(got.map(draftKind), [DRAFT_KIND.CHANGES, DRAFT_KIND.FAILED, DRAFT_KIND.DRAFT]);
});
