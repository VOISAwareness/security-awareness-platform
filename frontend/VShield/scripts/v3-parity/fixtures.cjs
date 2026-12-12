// The same records, in today's API shape (legacy) and in the V3 API shape.
const ALICE = 'alice@example.test', BOB = 'bob@example.test';
const BODY = (n) => `<p>Dear colleague, ${n}: please review the attached document before Friday.</p>`;
const S = [
  { id: 'SC-00001', name: 'Password expiry', by: null, pub: true, at: '2026-01-02T09:00:00.000Z', on: '2-Jan-26', diff: 'Low', type: 'Data Entry', cover: 'CovImg-001.png' },
  { id: 'SC-00002', name: 'Invoice overdue', by: BOB, pub: true, at: '2026-03-05T09:00:00.000Z', on: '5-Mar-26', diff: 'Medium', type: 'Click Only', cover: 'CovImg-002.png' },
  { id: 'SC-00003', name: 'Parcel delivery', by: ALICE, pub: true, at: '2026-06-10T09:00:00.000Z', on: '10-Jun-26', diff: 'High', type: 'Attachment', cover: 'CovImg-003.png' },
  { id: 'SC-00004', name: 'Benefits update', by: ALICE, pub: false, at: '2026-09-15T09:00:00.000Z', on: '15-Sep-26', diff: 'Medium', type: 'Data Entry', cover: 'CovImg-004.png' },
];
const common = (s) => ({
  scenarioId: s.id, scenarioName: s.name, description: `${s.name} lure`, campaignType: s.type,
  targetAudience: 'All Employees', motivator: 'Urgency', difficulty: s.diff, senderEmailId: 'it-support@example.test',
  senderName: 'IT Support', emailSubject: `${s.name}: action needed`, landingPageId: 'LP-00001',
});
const legacyOwn = (s) => !s.by ? { ownership: 'template', isShared: false, replaces: null }
  : s.by === ALICE ? { ownership: 'mine', isShared: s.pub, replaces: null }
  : { ownership: 'shared', isShared: true, replaces: null };
const legacyScenario = (s, full = true) => ({
  ...common(s), emailBody: BODY(s.name), browserPageHtml: '', CoverImageID: s.cover, CreatedOn: s.on, trainingId: 'TP-001',
  ...(s.by ? { createdBy: s.by } : {}), ...(s.by && s.pub ? { sharedAt: s.at, sharedBy: s.by } : {}), ...legacyOwn(s),
});
const v3Scenario = (s, full = false) => ({
  ...common(s), coverImageId: s.cover, trainingPathId: 'TP-001', createdBy: s.by || 'system:template', createdAt: s.at,
  modifiedAt: s.at, modifiedBy: s.by || 'system:template', version: 2, status: s.pub ? 'PUBLISHED' : 'DRAFT',
  ...(s.pub ? {} : { draftOwner: s.by }), emailBodyKey: `scenario-media/${s.id}/email-body-v2-x.html`,
  ...(full ? { emailBodyHtml: BODY(s.name), browserPageHtml: '' } : {}),
});
const L = [
  { id: 'LP-00001', name: 'Microsoft login', by: null, pub: true, at: '2026-01-02T09:00:00.000Z', date: '02/01/2026 09:00 AM' },
  { id: 'LP-00002', name: 'HR portal', by: ALICE, pub: true, at: '2026-04-01T09:00:00.000Z', date: '01/04/2026 09:00 AM' },
  { id: 'LP-00003', name: 'Payroll notice', by: ALICE, pub: false, at: '2026-08-20T09:00:00.000Z', date: '20/08/2026 09:00 AM' },
];
const PAGE = (n) => `<div style="padding:40px;font-family:sans-serif"><h1>${n}</h1><p>Sign in to continue</p></div>`;
const legacyPage = (p) => ({
  LandingPageID: p.id, LandingPageName: p.name, LandingPageDescription: `${p.name} page`, LandingPageContent: PAGE(p.name),
  CreatedDate: p.date, ...(p.by ? { createdBy: p.by } : {}), ...(p.by && p.pub ? { sharedAt: p.at } : {}), ...legacyOwn(p),
});
const v3Page = (p, full = false) => ({
  landingPageId: p.id, landingPageName: p.name, description: `${p.name} page`, createdBy: p.by || 'system:template',
  createdAt: p.at, modifiedAt: p.at, version: 1, status: p.pub ? 'PUBLISHED' : 'DRAFT', ...(p.pub ? {} : { draftOwner: p.by }),
  landingPageKey: `landing-page-media/${p.id}/landing-page-html-v1-x.html`,
  ...(p.id === 'LP-00002' ? { previewImageUrl: `https://previews.example.test/${p.id}.png` } : {}), // the others: copied, no picture yet
  ...(full ? { landingPageHtml: PAGE(p.name) } : {}),
});
module.exports = { S, L, legacyScenario, v3Scenario, legacyPage, v3Page, ALICE };
