import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { buildDraft } from './scenarioDraft.js';
import { markAsked, markDeferred, scenarioContentVersion } from './resumePrompt.js';
import {
  addPendingDelete,
  clearPendingDelete,
  decideScenarioEditorOpening,
  draftSyncState,
  dropSentScenarioDraft,
  findEditDraft,
  forgetDraftSync,
  getActiveScenarioDraftId,
  getScenarioDraft,
  inProgressScenarioDraft,
  isDeletePending,
  listScenarioDrafts,
  newDraftId,
  pendingDraftDeletes,
  recordDraftSave,
  removeEditDrafts,
  removeScenarioDraft,
  saveScenarioDraft,
  scenarioDraftToOffer,
  scenarioEditorOpening,
  setActiveScenarioDraftId,
  setDraftBaseRev,
} from './scenarioDraftList.js';

const A = 'a@example.test';
const B = 'b@example.test';
const DEFAULTS = { emailBody: '<p>Default</p>' };
const draft = (name, savedAt, tab = 0) =>
  buildDraft({ scenarioName: name, emailBody: DEFAULTS.emailBody }, tab, new Date(savedAt));

let store;
beforeEach(() => {
  store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
});

test('ids are distinct', () => {
  const ids = new Set(Array.from({ length: 50 }, () => newDraftId()));
  assert.equal(ids.size, 50);
  // even in the same millisecond with the same random part
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    assert.equal(new Set(Array.from({ length: 1000 }, () => newDraftId(1))).size, 1000);
  } finally {
    Math.random = random;
  }
  assert.match(newDraftId(), /^SD-[0-9a-z]+$/);
});

test('several drafts per person, newest first, kept apart per person', () => {
  saveScenarioDraft('SD-1', draft('Older', '2026-10-01T10:00:00Z'), A);
  saveScenarioDraft('SD-2', draft('Newer', '2026-10-02T10:00:00Z', 2), A);
  saveScenarioDraft('SD-9', draft("B's", '2026-10-03T10:00:00Z'), B);
  const list = listScenarioDrafts(A);
  assert.deepEqual(list.map((d) => [d.id, d.formData.scenarioName, d.activeTab]), [['SD-2', 'Newer', 2], ['SD-1', 'Older', 0]]);
  assert.equal(listScenarioDrafts(B).length, 1);
  assert.equal(getScenarioDraft('SD-9', A), null);
});

test('saving the same id replaces that draft only', () => {
  saveScenarioDraft('SD-1', draft('First', '2026-10-01T10:00:00Z'), A);
  saveScenarioDraft('SD-2', draft('Second', '2026-10-01T11:00:00Z'), A);
  saveScenarioDraft('SD-1', draft('First, edited', '2026-10-01T12:00:00Z', 1), A);
  assert.equal(getScenarioDraft('SD-1', A).formData.scenarioName, 'First, edited');
  assert.equal(getScenarioDraft('SD-2', A).formData.scenarioName, 'Second');
  assert.equal(listScenarioDrafts(A)[0].id, 'SD-1');
});

test('removing the draft in progress clears the pointer; removing the last clears the key', () => {
  saveScenarioDraft('SD-1', draft('One', '2026-10-01T10:00:00Z'), A);
  saveScenarioDraft('SD-2', draft('Two', '2026-10-01T11:00:00Z'), A);
  setActiveScenarioDraftId('SD-2', A);
  removeScenarioDraft('SD-1', A);
  assert.equal(getActiveScenarioDraftId(A), 'SD-2');
  removeScenarioDraft('SD-2', A);
  assert.equal(getActiveScenarioDraftId(A), '');
  assert.equal(store.has(`voisshield_scenario_drafts:${A}`), false);
});

test('in progress = the active draft, only while it holds real work', () => {
  assert.equal(inProgressScenarioDraft(DEFAULTS, A), null);
  saveScenarioDraft('SD-1', draft('Real work', '2026-10-01T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-1', A);
  assert.equal(inProgressScenarioDraft(DEFAULTS, A).id, 'SD-1');
  // Only the pre-filled body: nothing to offer.
  saveScenarioDraft('SD-2', buildDraft({ emailBody: DEFAULTS.emailBody }, 0), A);
  setActiveScenarioDraftId('SD-2', A);
  assert.equal(inProgressScenarioDraft(DEFAULTS, A), null);
  // A pointer to a draft that is gone.
  setActiveScenarioDraftId('SD-404', A);
  assert.equal(inProgressScenarioDraft(DEFAULTS, A), null);
});

test('the single draft saved before is moved in and stays in progress', () => {
  const legacy = draft('Saved before this change', '2026-09-30T10:00:00Z', 1);
  store.set(`voisshield_scenario_draft:${A}`, JSON.stringify(legacy));
  const list = listScenarioDrafts(A);
  assert.equal(list.length, 1);
  assert.equal(list[0].formData.scenarioName, 'Saved before this change');
  assert.equal(store.has(`voisshield_scenario_draft:${A}`), false);
  assert.equal(getActiveScenarioDraftId(A), list[0].id);
  // Read again: not duplicated.
  assert.equal(listScenarioDrafts(A).length, 1);
});

test('the old key is kept when storage refuses the move', () => {
  const legacy = JSON.stringify(draft('Keep me', '2026-09-30T10:00:00Z'));
  store.set(`voisshield_scenario_draft:${A}`, legacy);
  const setItem = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(listScenarioDrafts(A).length, 1); // still readable this time
  assert.equal(store.get(`voisshield_scenario_draft:${A}`), legacy);
  assert.equal(saveScenarioDraft('SD-1', draft('x', '2026-10-01T10:00:00Z'), A), false);
  globalThis.localStorage.setItem = setItem;
});

test('foreign or corrupt entries are ignored', () => {
  store.set(`voisshield_scenario_drafts:${A}`, JSON.stringify({ version: 2, drafts: { good: draft('Good', '2026-10-01T10:00:00Z'), bad: { nope: 1 } } }));
  assert.deepEqual(listScenarioDrafts(A).map((d) => d.id), ['good']);
  store.set(`voisshield_scenario_drafts:${A}`, '{not json');
  assert.deepEqual(listScenarioDrafts(A), []);
});

test('editor opening: ?draft=<id> opens that draft directly, no question asked', () => {
  saveScenarioDraft('SD-1', draft('Picked from Drafts', '2026-10-01T10:00:00Z', 2), A);
  saveScenarioDraft('SD-2', draft('In progress', '2026-10-02T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-2', A);
  const o = scenarioEditorOpening({ requestedId: 'SD-1', defaults: DEFAULTS }, A);
  assert.equal(o.id, 'SD-1');
  assert.equal(o.resume.formData.scenarioName, 'Picked from Drafts');
  assert.equal(o.offer, null);
});

test('editor opening: no id -> a new draft, with the one in progress offered', () => {
  saveScenarioDraft('SD-2', draft('In progress', '2026-10-02T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-2', A);
  const o = scenarioEditorOpening({ defaults: DEFAULTS }, A);
  assert.match(o.id, /^SD-/);
  assert.notEqual(o.id, 'SD-2');
  assert.equal(o.resume, null);
  assert.equal(o.offer.id, 'SD-2');
});

test('editor opening: a scenario whose question was closed is not offered again, nor held back', () => {
  // Closing "Continue your scenario?" on the Scenarios page used to hold the
  // draft back and ask again in the editor: the question came up twice.
  const d = draft('Put off', '2026-10-02T10:00:00Z');
  saveScenarioDraft('SD-2', d, A);
  setActiveScenarioDraftId('SD-2', A);
  markDeferred('scenario', 'SD-2', scenarioContentVersion(d), A); // closed before this change
  const o = scenarioEditorOpening({ defaults: DEFAULTS }, A);
  assert.equal(o.offer, null);
  assert.equal(o.deferred, null);
  markAsked('scenario', 'SD-2', scenarioContentVersion(d), A); // closed now
  const again = scenarioEditorOpening({ defaults: DEFAULTS }, A);
  assert.deepEqual([again.offer, again.deferred], [null, null]);
  // A change to it since is worth asking about once more.
  const changed = draft('Put off, then changed', '2026-10-02T11:00:00Z');
  saveScenarioDraft('SD-2', changed, A);
  assert.equal(scenarioEditorOpening({ defaults: DEFAULTS }, A).offer.id, 'SD-2');
});

test('editor opening: just chose "Start new" -> nothing offered', () => {
  saveScenarioDraft('SD-2', draft('In progress', '2026-10-02T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-2', A);
  const o = scenarioEditorOpening({ startFresh: true, defaults: DEFAULTS }, A);
  assert.equal(o.offer, null);
  assert.equal(o.resume, null);
});

test('editor opening: an unknown ?draft id is kept as the new draft id (reload-safe)', () => {
  const o = scenarioEditorOpening({ requestedId: 'SD-new1', defaults: DEFAULTS }, A);
  assert.equal(o.id, 'SD-new1');
  assert.equal(o.resume, null);
  assert.equal(o.offer, null);
});

test('removing the moved-in old draft also drops the old key', () => {
  store.set(`voisshield_scenario_draft:${A}`, JSON.stringify(draft('Old', '2026-09-30T10:00:00Z')));
  const [{ id }] = listScenarioDrafts(A);
  removeScenarioDraft(id, A);
  assert.deepEqual(listScenarioDrafts(A), []);
});

test('asked once: an answered draft is not offered again until it changes', () => {
  const first = draft('In progress', '2026-10-02T10:00:00Z');
  saveScenarioDraft('SD-2', first, A);
  setActiveScenarioDraftId('SD-2', A);
  assert.equal(scenarioDraftToOffer(DEFAULTS, A).id, 'SD-2');
  markAsked('scenario', 'SD-2', scenarioContentVersion(first), A);
  assert.equal(scenarioDraftToOffer(DEFAULTS, A), null);
  assert.equal(scenarioEditorOpening({ defaults: DEFAULTS }, A).offer, null);
  // Still the one in progress (Drafts marks it so), just not asked about.
  assert.equal(inProgressScenarioDraft(DEFAULTS, A).id, 'SD-2');
  // Saved again on another tab, same form: still answered.
  saveScenarioDraft('SD-2', draft('In progress', '2026-10-02T11:00:00Z', 2), A);
  assert.equal(scenarioDraftToOffer(DEFAULTS, A), null);
  // New work on it: asked once more.
  saveScenarioDraft('SD-2', draft('In progress, edited', '2026-10-03T10:00:00Z'), A);
  assert.equal(scenarioEditorOpening({ defaults: DEFAULTS }, A).offer.id, 'SD-2');
  // Another person's answers do not count.
  saveScenarioDraft('SD-7', first, B);
  setActiveScenarioDraftId('SD-7', B);
  markAsked('scenario', 'SD-7', scenarioContentVersion(first), A);
  assert.equal(scenarioDraftToOffer(DEFAULTS, B).id, 'SD-7');
});

// --- edit drafts ---------------------------------------------------------------------
const editDraft = (scenarioId, name, savedAt, mode = 'copy') =>
  buildDraft({ scenarioId, scenarioName: name, emailSubject: 'changed' }, 1, new Date(savedAt), { scenarioId, mode, name, baseline: 'x' });

test('an unfinished edit is found by the scenario it edits, per person', () => {
  saveScenarioDraft('SD-1', draft('New one', '2026-10-01T10:00:00Z'), A);
  saveScenarioDraft('SD-2', editDraft('SC-101', 'Password expiry', '2026-10-02T10:00:00Z'), A);
  saveScenarioDraft('SD-3', editDraft('SC-101', 'Password expiry', '2026-10-03T10:00:00Z'), B);
  const found = findEditDraft(' SC-101 ', A);
  assert.equal(found.id, 'SD-2');
  assert.equal(found.draft.edit.mode, 'copy');
  assert.equal(findEditDraft('SC-102', A), null);
  assert.equal(findEditDraft('', A), null);
  assert.equal(listScenarioDrafts(A).find((d) => d.id === 'SD-2').edit.scenarioId, 'SC-101');
});

test('editor opening: ?edit=<id> reopens that unfinished edit, no question asked', () => {
  saveScenarioDraft('SD-2', editDraft('SC-101', 'Password expiry', '2026-10-02T10:00:00Z'), A);
  saveScenarioDraft('SD-9', draft('In progress', '2026-10-05T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-9', A);
  const o = scenarioEditorOpening({ editId: 'SC-101', requestedId: 'SD-new', defaults: DEFAULTS }, A);
  assert.deepEqual([o.id, o.resume.edit.scenarioId, o.offer], ['SD-2', 'SC-101', null]);
});

test('editor opening: ?edit=<id> with no edit yet starts one, offering nothing', () => {
  saveScenarioDraft('SD-9', draft('In progress', '2026-10-05T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-9', A);
  const o = scenarioEditorOpening({ editId: 'SC-102', defaults: DEFAULTS }, A);
  assert.match(o.id, /^SD-/);
  assert.notEqual(o.id, 'SD-9');
  assert.deepEqual([o.resume, o.offer], [null, null]);
  // Reload before the first change: the same draft id, still nothing offered.
  const again = scenarioEditorOpening({ editId: 'SC-102', requestedId: 'SD-keep', defaults: DEFAULTS }, A);
  assert.deepEqual([again.id, again.resume, again.offer], ['SD-keep', null, null]);
});

test('an unfinished edit in progress is offered like any draft, asked once', () => {
  const e = editDraft('SC-101', 'Password expiry', '2026-10-02T10:00:00Z');
  saveScenarioDraft('SD-2', e, A);
  setActiveScenarioDraftId('SD-2', A);
  assert.equal(scenarioDraftToOffer(DEFAULTS, A).draft.edit.name, 'Password expiry');
  markAsked('scenario', 'SD-2', scenarioContentVersion(e), A);
  assert.equal(scenarioDraftToOffer(DEFAULTS, A), null);
});

test('deleting a scenario drops its unfinished edits only', () => {
  saveScenarioDraft('SD-1', draft('New one', '2026-10-01T10:00:00Z'), A);
  saveScenarioDraft('SD-2', editDraft('SC-905', 'My copy', '2026-10-02T10:00:00Z', 'update'), A);
  saveScenarioDraft('SD-3', editDraft('SC-906', 'Other', '2026-10-03T10:00:00Z', 'update'), A);
  setActiveScenarioDraftId('SD-2', A);
  removeEditDrafts('SC-905', A);
  assert.deepEqual(listScenarioDrafts(A).map((d) => d.id), ['SD-3', 'SD-1']);
  assert.equal(getActiveScenarioDraftId(A), '');
  removeEditDrafts('', A);
  assert.equal(listScenarioDrafts(A).length, 2);
});

// --- what the server has (scenarioDraftSync.js keeps it up to date) -------------------------

test('a draft kept here once the server has it: dropped, still the one in progress', () => {
  saveScenarioDraft('SD-1', draft('Sent', '2026-10-01T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-1', A);
  dropSentScenarioDraft('SD-1', A);
  assert.equal(getScenarioDraft('SD-1', A), null);
  assert.equal(getActiveScenarioDraftId(A), 'SD-1');
  // The single draft from before goes with its old key too.
  store.set(`voisshield_scenario_draft:${A}`, JSON.stringify(draft('Old', '2026-09-30T10:00:00Z')));
  dropSentScenarioDraft('SD-saved-before', A);
  assert.deepEqual(listScenarioDrafts(A), []);
});

test('the server rev and this browser\'s saves of a draft, per person', () => {
  assert.deepEqual(draftSyncState('SD-1', A), { rev: 0, saves: [] });
  setDraftBaseRev('SD-1', 3, A);
  recordDraftSave('SD-1', { saveId: 's1', fp: 'f1' }, A);
  recordDraftSave('SD-1', { saveId: 's2', fp: 'f2' }, A);
  recordDraftSave('SD-1', { saveId: 's1', fp: 'f1', rev: 4 }, A);
  assert.deepEqual(draftSyncState('SD-1', A), {
    rev: 3,
    saves: [{ saveId: 's1', fp: 'f1', rev: 4 }, { saveId: 's2', fp: 'f2' }],
  });
  assert.deepEqual(draftSyncState('SD-1', B), { rev: 0, saves: [] });
  // Only the newest few saves are kept.
  for (let i = 0; i < 9; i += 1) recordDraftSave('SD-1', { saveId: `x${i}`, fp: 'f' }, A);
  assert.deepEqual(draftSyncState('SD-1', A).saves.map((x) => x.saveId), ['x8', 'x7', 'x6', 'x5']);
  // Junk is ignored.
  recordDraftSave('SD-1', { fp: 'no id' }, A);
  setDraftBaseRev('SD-1', -2, A);
  assert.equal(draftSyncState('SD-1', A).rev, 0);
  forgetDraftSync('SD-1', A);
  assert.equal(store.has(`voisshield_scenario_draft_revs:${A}`), false);
  store.set(`voisshield_scenario_draft_revs:${A}`, '{"SD-2":{"rev":"7","saves":"no"}}');
  assert.deepEqual(draftSyncState('SD-2', A), { rev: 0, saves: [] });
});

test('the rev map stays small: the drafts touched most recently are kept', () => {
  for (let i = 0; i < 60; i += 1) setDraftBaseRev(`SD-${i}`, 1, A);
  const kept = Object.keys(JSON.parse(store.get(`voisshield_scenario_draft_revs:${A}`)));
  assert.equal(kept.length, 50);
  assert.equal(draftSyncState('SD-59', A).rev, 1);
});

test('deletes the server has not confirmed yet are remembered per person', () => {
  addPendingDelete('SD-1', A);
  addPendingDelete('SD-1', A);
  addPendingDelete('SD-2', A);
  assert.deepEqual(pendingDraftDeletes(A), ['SD-1', 'SD-2']);
  assert.equal(isDeletePending('SD-1', B), false);
  clearPendingDelete('SD-1', A);
  clearPendingDelete('SD-2', A);
  assert.equal(store.has(`voisshield_scenario_draft_deletes:${A}`), false);
});

test('editor opening: a draft deleted here is neither opened nor offered, nor its id reused', () => {
  saveScenarioDraft('SD-2', draft('In progress', '2026-10-02T10:00:00Z'), A);
  setActiveScenarioDraftId('SD-2', A);
  addPendingDelete('SD-2', A);
  const o = scenarioEditorOpening({ requestedId: 'SD-2', defaults: DEFAULTS }, A);
  assert.notEqual(o.id, 'SD-2');
  assert.deepEqual([o.resume, o.offer, o.deferred], [null, null, null]);
});

test('editor opening, decided over drafts read anywhere: same rules, with their revs', () => {
  const d = draft('From the server', '2026-10-02T10:00:00Z', 1);
  const requested = { draft: d, rev: 4, synced: true };
  assert.deepEqual(
    decideScenarioEditorOpening({ requestedId: 'SD-9', requested, defaults: DEFAULTS }, A),
    { id: 'SD-9', resume: d, rev: 4, offer: null, deferred: null }
  );
  const current = { id: 'SD-5', draft: d, rev: 2, synced: true };
  const offered = decideScenarioEditorOpening({ current, defaults: DEFAULTS }, A);
  assert.equal(offered.offer, current);
  assert.equal(offered.rev, 0);
  markAsked('scenario', 'SD-5', scenarioContentVersion(d), A);
  assert.equal(decideScenarioEditorOpening({ current, defaults: DEFAULTS }, A).offer, null);
  const editing = { id: 'SD-7', draft: d, rev: 3 };
  const e = decideScenarioEditorOpening({ editId: 'SC-1', editing, current, defaults: DEFAULTS }, A);
  assert.deepEqual([e.id, e.rev, e.offer], ['SD-7', 3, null]);
});

test('editor opening from this browser carries the rev its copy is based on', () => {
  saveScenarioDraft('SD-1', draft('Kept here', '2026-10-01T10:00:00Z'), A);
  setDraftBaseRev('SD-1', 6, A);
  assert.equal(scenarioEditorOpening({ requestedId: 'SD-1', defaults: DEFAULTS }, A).rev, 6);
  setActiveScenarioDraftId('SD-1', A);
  assert.equal(scenarioEditorOpening({ defaults: DEFAULTS }, A).offer.rev, 6);
});
