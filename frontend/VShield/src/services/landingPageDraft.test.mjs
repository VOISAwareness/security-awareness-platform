import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

// draftStore reads window.localStorage: a small in-memory one for node.
const memory = new Map();
globalThis.window = globalThis.window || {};
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
};
globalThis.window.localStorage = globalThis.localStorage;

const {
  buildDraft,
  draftSummary,
  formFingerprint,
  fromDraft,
  isMeaningfulDraft,
  parseDraft,
  sameDraftContent,
} = await import('./landingPageDraft.js');
const { landingPageDraftList } = await import('./landingPageDrafts.js');
const { scenarioDraftList } = await import('./scenarioDraftList.js');

const A = 'alice@example.test';
beforeEach(() => memory.clear());

test('a draft keeps only the designer form, as text, on its one step', () => {
  const d = buildDraft({ pageName: 'Prize', pageDescription: 'Win', html: '<p>x</p>', junk: 1 }, 3, new Date('2026-12-08T10:00:00Z'));
  assert.deepEqual(d, {
    version: 1,
    savedAt: '2026-12-08T10:00:00.000Z',
    activeTab: 0,
    formData: { pageName: 'Prize', pageDescription: 'Win', html: '<p>x</p>' },
  });
  assert.deepEqual(parseDraft(JSON.parse(JSON.stringify(d))), d);
  assert.equal(parseDraft({ version: 2, formData: {} }), null);
});

test('work is anything beyond the blank page the canvas lays out', () => {
  const blank = '<div class="vshield-page"></div>';
  assert.equal(isMeaningfulDraft(buildDraft({ html: blank }), { html: blank }), false);
  assert.equal(isMeaningfulDraft(buildDraft({ html: blank, pageName: 'A' }), { html: blank }), true);
  assert.equal(isMeaningfulDraft(buildDraft({ html: '<p>mine</p>' }), { html: blank }), true);
});

test('an edit is work only once it differs from the page as it opened', () => {
  const form = { pageName: 'HR', html: '<p>b</p>' };
  const edit = { scenarioId: 'LP-002', mode: 'update', name: 'HR', baseline: formFingerprint(form) };
  assert.equal(isMeaningfulDraft(buildDraft(form, 0, new Date(), edit)), false);
  assert.equal(isMeaningfulDraft(buildDraft({ ...form, pageName: 'HR 2' }, 0, new Date(), edit)), true);
  const summary = draftSummary(buildDraft(form, 0, new Date(), edit));
  assert.deepEqual(summary.editing, { scenarioId: 'LP-002', mode: 'update', name: 'HR' });
});

test('a resumed draft reads back as the same content', () => {
  const d = buildDraft({ pageName: 'A', html: '<p>x</p>' });
  assert.equal(sameDraftContent(fromDraft(d), d), true);
  assert.deepEqual(fromDraft(d).formData, { pageName: 'A', pageDescription: '', html: '<p>x</p>' });
});

test('landing page drafts and scenario drafts are kept apart in the browser', () => {
  const id = landingPageDraftList.newDraftId();
  assert.match(id, /^LD-/);
  assert.match(scenarioDraftList.newDraftId(), /^SD-/);
  landingPageDraftList.saveScenarioDraft(id, buildDraft({ pageName: 'Mine' }), A);
  assert.equal(landingPageDraftList.listScenarioDrafts(A).length, 1);
  assert.equal(scenarioDraftList.listScenarioDrafts(A).length, 0);
});
