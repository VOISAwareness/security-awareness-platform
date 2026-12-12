import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFLICT_MESSAGE,
  allPages,
  conflictError,
  createVersionBook,
  fromV3,
  isV3,
  mergeLists,
  ownershipOfV3,
  toV3,
} from './contentV3.js';
import { createContentV3Api } from './contentV3Api.js';

const ALICE = 'alice@example.test';
const BOB = 'bob@example.test';

const scenario = (over = {}) => ({
  scenarioId: 'SC-00001', scenarioName: 'Invoice', status: 'PUBLISHED', version: 2,
  createdBy: ALICE, createdAt: '2026-12-11T09:30:00.000Z', modifiedAt: '2026-12-11T10:00:00.000Z',
  coverImageId: 'CovImg-001.png', trainingPathId: 'TP-001', emailBodyKey: 'scenario-media/SC-00001/x.html',
  ...over,
});

// --- the switch -----------------------------------------------------------------

test('V3 only when built for it', () => {
  assert.equal(isV3({ VITE_CONTENT_MODEL: 'v3' }), true);
  assert.equal(isV3({ VITE_CONTENT_MODEL: ' V3 ' }), true);
  assert.equal(isV3({}), false);
  assert.equal(isV3({ VITE_CONTENT_MODEL: 'v2' }), false);
  assert.equal(isV3(), false); // node: no import.meta.env
});

// --- names ------------------------------------------------------------------------

test('a V3 scenario in the names the screens use', () => {
  const row = fromV3('scenario', scenario({ emailBodyHtml: '<p>Hi</p>' }), ALICE);
  assert.equal(row.scenarioId, 'SC-00001');
  assert.equal(row.emailBody, '<p>Hi</p>');
  assert.equal(row.CoverImageID, 'CovImg-001.png');
  assert.equal(row.trainingId, 'TP-001');
  assert.equal(row.CreatedOn, '11-Dec-26');
  assert.equal(row.ownership, 'mine');
  assert.equal(row.isShared, true);
  assert.equal(row.version, 2);
});

test('a V3 landing page in the names the screens use', () => {
  const row = fromV3('landingPage', {
    landingPageId: 'LP-00003', landingPageName: 'Login', description: 'd', landingPageHtml: '<h1/>',
    status: 'DRAFT', draftOwner: ALICE, createdBy: ALICE, createdAt: '2026-12-11T15:05:00.000Z', version: 1,
  }, ALICE);
  assert.equal(row.LandingPageID, 'LP-00003');
  assert.equal(row.LandingPageName, 'Login');
  assert.equal(row.LandingPageDescription, 'd');
  assert.equal(row.LandingPageContent, '<h1/>');
  assert.equal(row.CreatedDate, '11/12/2026 03:05 PM');
  assert.equal(row.ownership, 'mine');
  assert.equal(row.isShared, false);
});

test('a screen\'s fields as a V3 body: V3 names, nothing the API owns', () => {
  const body = toV3('scenario', {
    scenarioId: 'SC-9', scenarioName: 'Invoice', emailBody: '<p/>', browserPageHtml: '<b/>',
    CoverImageID: 'c.png', trainingId: 'TP-1', CreatedOn: '1-Jan-26', createdBy: ALICE, ownership: 'mine',
    isShared: true, actor: ALICE, status: 'PUBLISHED', version: 4, emailBodyKey: 'elsewhere.html', copyOf: 'SC-1',
  });
  assert.deepEqual(body, {
    scenarioName: 'Invoice', emailBodyHtml: '<p/>', browserPageHtml: '<b/>', coverImageId: 'c.png', trainingPathId: 'TP-1',
  });
  assert.deepEqual(toV3('landingPage', {
    LandingPageID: 'LP-1', LandingPageName: 'L', LandingPageDescription: 'd', LandingPageContent: '<h1/>', CreatedDate: 'x',
  }), { landingPageName: 'L', description: 'd', landingPageHtml: '<h1/>' });
});

// --- ownership and the merged list ---------------------------------------------------

test('ownership in today\'s words', () => {
  assert.equal(ownershipOfV3(scenario({ createdBy: 'system:template' }), ALICE).ownership, 'template');
  assert.equal(ownershipOfV3(scenario({ createdBy: undefined }), ALICE).ownership, 'template');
  assert.equal(ownershipOfV3(scenario(), BOB).ownership, 'shared');
  assert.equal(ownershipOfV3(scenario({ createdBy: 'Alice@Example.test' }), ALICE).ownership, 'mine');
  assert.deepEqual(ownershipOfV3(scenario({ status: 'DRAFT', revisionOf: 'SC-00001' }), ALICE),
    { ownership: 'myRevision', isShared: false, replaces: 'SC-00001' });
  assert.equal(fromV3('scenario', scenario({ createdBy: 'system:template' }), ALICE).createdBy, undefined);
});

test('the merged list: a pending revision stands in for what it revises', () => {
  const published = [scenario(), scenario({ scenarioId: 'SC-00002', createdBy: BOB })];
  const drafts = [scenario({ scenarioId: 'SC-00007', status: 'DRAFT', revisionOf: 'SC-00001' }),
    scenario({ scenarioId: 'SC-00008', status: 'DRAFT' })];
  const rows = mergeLists('scenario', published, drafts, ALICE);
  assert.deepEqual(rows.map((r) => [r.scenarioId, r.ownership]),
    [['SC-00002', 'shared'], ['SC-00007', 'myRevision'], ['SC-00008', 'mine']]);
});

test('the merged list is oldest first, in ID order, as a stable order like today\'s', () => {
  const rows = mergeLists('scenario', [
    scenario({ scenarioId: 'SC-00010', createdAt: '2026-05-01T00:00:00.000Z' }),
    scenario({ scenarioId: 'SC-00002', createdAt: '2026-01-01T00:00:00.000Z' }),
  ], [scenario({ scenarioId: 'SC-00011', status: 'DRAFT', createdAt: '2026-06-01T00:00:00.000Z' }),
    scenario({ scenarioId: 'SC-00009', status: 'DRAFT', createdAt: '2026-05-01T00:00:00.000Z' })], ALICE);
  assert.deepEqual(rows.map((r) => r.scenarioId), ['SC-00002', 'SC-00009', 'SC-00010', 'SC-00011']);
});

test('every page of a list', async () => {
  const pages = { '': { data: [1, 2], next: 'a' }, a: { data: [3], next: 'b' }, b: { data: [4], next: null } };
  assert.deepEqual(await allPages((next) => Promise.resolve(pages[next || ''])), [1, 2, 3, 4]);
  let calls = 0;
  await allPages(() => { calls += 1; return Promise.resolve({ data: [1], next: 'again' }); }, { maxPages: 3 });
  assert.equal(calls, 3);
});

// --- versions and conflicts ------------------------------------------------------------

test('the version book', () => {
  const book = createVersionBook();
  book.note('scenario', { scenarioId: 'SC-1', version: 3 });
  book.note('landingPage', { LandingPageID: 'LP-1', version: '2' });
  book.note('scenario', { scenarioId: 'SC-2' });
  assert.equal(book.get('scenario', 'SC-1'), 3);
  assert.equal(book.get('landingPage', 'LP-1'), 2);
  assert.equal(book.get('scenario', 'SC-2'), undefined);
  book.forget('scenario', 'SC-1');
  assert.equal(book.get('scenario', 'SC-1'), undefined);
});

test('a 409 becomes the reload message with the current row', () => {
  const error = Object.assign(new Error('changed'), {
    status: 409, payload: { error: { message: 'changed', current: scenario({ scenarioName: 'Newer' }) } },
  });
  const out = conflictError('scenario', error, ALICE);
  assert.equal(out.message, CONFLICT_MESSAGE);
  assert.equal(out.conflict, true);
  assert.equal(out.current.scenarioName, 'Newer');
  const other = Object.assign(new Error('nope'), { status: 403 });
  assert.equal(conflictError('scenario', other, ALICE), other);
});

// --- the calls --------------------------------------------------------------------

function fakeApi(answers) {
  const calls = [];
  const request = async (path, options = {}) => {
    calls.push({ path, method: options.method || 'GET', body: options.body });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const api = createContentV3Api({ request, who: () => ({ actor: ALICE, role: 'Campaign Creator' }) });
  return { api, calls };
}

test('list reads every page of published and drafts, as the caller', async () => {
  const { api, calls } = fakeApi([
    { data: [scenario()], next: null },
    { data: [scenario({ scenarioId: 'SC-00004', status: 'DRAFT' })], next: null },
  ]);
  const rows = await api.scenarios.list({ viewer: ALICE });
  assert.deepEqual(rows.map((r) => r.scenarioId), ['SC-00001', 'SC-00004']);
  assert.match(calls[0].path, /^\/scenarios\?limit=200&actor=alice%40example\.test&role=Campaign\+Creator$/);
  assert.match(calls[1].path, /^\/scenarios\?status=DRAFT&limit=200&actor=/);
});

test('update names the version last seen, and reads it first when unseen', async () => {
  const { api, calls } = fakeApi([
    scenario({ status: 'DRAFT', version: 5 }), // GET (unseen)
    scenario({ status: 'DRAFT', version: 6, scenarioName: 'New' }), // PUT
    scenario({ status: 'DRAFT', version: 7 }), // PUT again
  ]);
  const row = await api.scenarios.update('SC-00001', { scenarioName: 'New', emailBody: '<p/>' }, ALICE);
  assert.equal(row.scenarioName, 'New');
  assert.equal(calls[0].method, 'GET');
  assert.deepEqual(calls[1].body, { scenarioName: 'New', emailBodyHtml: '<p/>', version: 5 });
  await api.scenarios.update('SC-00001', { scenarioName: 'Again' }, ALICE);
  assert.equal(calls.length, 3); // no read: version 6 was kept
  assert.equal(calls[2].body.version, 6);
});

test('a conflicting save throws the reload error', async () => {
  const conflict = Object.assign(new Error('changed'), {
    status: 409, payload: { error: { current: scenario({ version: 9 }) } },
  });
  const { api } = fakeApi([scenario({ version: 2 }), conflict]);
  await assert.rejects(api.scenarios.update('SC-00001', { scenarioName: 'x' }), (e) => e.conflict && e.current.version === 9);
});

test('a copy is made, then the screen\'s edits are saved onto it', async () => {
  const { api, calls } = fakeApi([
    scenario({ scenarioId: 'SC-00010', status: 'DRAFT', version: 1, copyOf: 'SC-00001' }),
    scenario({ scenarioId: 'SC-00010', status: 'DRAFT', version: 2, scenarioName: 'Copy of Invoice' }),
  ]);
  const row = await api.scenarios.create({ copyOf: 'SC-00001', createdBy: ALICE, scenarioName: 'Copy of Invoice' });
  assert.deepEqual(calls.map((c) => [c.method, c.path.split('?')[0], c.body]), [
    ['POST', '/scenarios', { copyOf: 'SC-00001' }],
    ['PUT', '/scenarios/SC-00010', { scenarioName: 'Copy of Invoice', version: 1 }],
  ]);
  assert.equal(row.scenarioId, 'SC-00010');
  assert.equal(row.ownership, 'mine');
});

test('publish and delete name the version; publishing a revision forgets it', async () => {
  const { api, calls } = fakeApi([
    { data: [], next: null },
    { data: [scenario({ scenarioId: 'SC-00007', status: 'DRAFT', version: 3, revisionOf: 'SC-00001' })], next: null },
    scenario({ version: 4 }), // publish answers with the record it revised
    scenario({ scenarioId: 'SC-00007', status: 'DRAFT', version: 1 }), // GET: unseen again
    null, // DELETE of a draft
  ]);
  await api.scenarios.list();
  const published = await api.scenarios.publish('SC-00007', ALICE);
  assert.equal(published.scenarioId, 'SC-00001');
  assert.deepEqual(calls[2].body, { version: 3 });
  await api.scenarios.remove('SC-00007', ALICE);
  assert.equal(calls[3].method, 'GET');
  assert.match(calls[4].path, /^\/scenarios\/SC-00007\?version=1&actor=/);
});

test('landing pages take the viewer as today (a string)', async () => {
  const { api, calls } = fakeApi([{ data: [], next: null }, { data: [], next: null }]);
  assert.deepEqual(await api.landingPages.list(BOB), []);
  assert.match(calls[0].path, /^\/landing-pages\?/);
});

// --- landing page previews ---------------------------------------------------

import { withoutEmptyHtml } from './contentV3.js';
import { pageWidthOf, previewDocument } from './landingPreview.js';

const page = (over = {}) => ({
  landingPageId: 'LP-00003', landingPageName: 'Login', status: 'DRAFT', draftOwner: ALICE, createdBy: ALICE,
  createdAt: '2026-12-11T15:05:00.000Z', version: 1, ...over,
});

function previewApi(answers, { render = async () => new Blob(['jpeg'], { type: 'image/jpeg' }), upload } = {}) {
  const calls = [];
  const uploads = [];
  const request = async (path, options = {}) => {
    calls.push({ path, method: options.method || 'GET', body: options.body });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const api = createContentV3Api({
    request,
    who: () => ({ actor: ALICE, role: 'Campaign Creator' }),
    preview: { render, upload: upload || (async (signed, blob) => uploads.push([signed.key, blob.type])) },
  });
  return { api, calls, uploads };
}

test('saving a page with its HTML uploads a new preview and saves its key with it', async () => {
  const signed = { key: 'landing-page-media/LP-00003/preview-image-abc.jpg', url: 'https://s3', fields: {} };
  const { api, calls, uploads } = previewApi([
    page(), // GET (version unseen)
    signed, // preview-upload
    page({ version: 2, previewImageKey: signed.key, previewImageUrl: 'https://signed' }), // PUT
  ]);
  const row = await api.landingPages.update('LP-00003', { LandingPageName: 'Login', LandingPageContent: '<h1>Hi</h1>' });
  assert.deepEqual(calls.map((c) => [c.method, c.path.split('?')[0]]), [
    ['GET', '/landing-pages/LP-00003'],
    ['POST', '/landing-pages/LP-00003/preview-upload'],
    ['PUT', '/landing-pages/LP-00003'],
  ]);
  assert.deepEqual(calls[1].body, { contentType: 'image/jpeg' });
  assert.deepEqual(calls[2].body, {
    landingPageName: 'Login', landingPageHtml: '<h1>Hi</h1>', previewImageKey: signed.key, version: 1,
  });
  assert.deepEqual(uploads, [[signed.key, 'image/jpeg']]);
  assert.equal(row.previewImageUrl, 'https://signed');
});

test('a save without HTML, or a preview that cannot be made, saves the page without one', async () => {
  const { api, calls } = previewApi([page(), page({ version: 2 })]);
  await api.landingPages.update('LP-00003', { LandingPageName: 'Renamed' });
  assert.equal(calls.length, 2); // no upload asked for

  const failing = previewApi([page(), page({ version: 2 })], { render: async () => { throw new Error('no canvas'); } });
  await failing.api.landingPages.update('LP-00003', { LandingPageContent: '<h1>Hi</h1>' });
  assert.deepEqual(failing.calls[1].body, { landingPageHtml: '<h1>Hi</h1>', version: 1 });

  const refused = previewApi([page(), { key: 'k', url: 'u', fields: {} }, page({ version: 2 })], {
    upload: async () => { throw new Error('Preview upload failed (403)'); },
  });
  await refused.api.landingPages.update('LP-00003', { LandingPageContent: '<h1>Hi</h1>' });
  assert.equal(refused.calls[2].body.previewImageKey, undefined);
});

test('a new page gets its preview right after the first save gives it an ID', async () => {
  const signed = { key: 'landing-page-media/LP-00004/preview-image-x.jpg', url: 'u', fields: {} };
  const { api, calls } = previewApi([
    page({ landingPageId: 'LP-00004' }),
    signed,
    page({ landingPageId: 'LP-00004', version: 2, previewImageKey: signed.key }),
  ]);
  const row = await api.landingPages.create({ LandingPageName: 'New', LandingPageContent: '<p/>', createdBy: ALICE });
  assert.equal(row.LandingPageID, 'LP-00004');
  assert.deepEqual(calls[2].body, { previewImageKey: signed.key, version: 1 });
});

test('a copy from a list row never clears the copied page', async () => {
  const { api, calls } = previewApi([
    page({ landingPageId: 'LP-00005', copyOf: 'LP-00001' }),
    page({ landingPageId: 'LP-00005', version: 2 }),
  ]);
  await api.landingPages.create({
    copyOf: 'LP-00001', LandingPageName: 'Login', LandingPageDescription: '', LandingPageContent: '', createdBy: ALICE,
  });
  assert.deepEqual(calls[1].body, { landingPageName: 'Login', description: '', version: 1 });
  assert.deepEqual(withoutEmptyHtml('scenario', { emailBodyHtml: '', browserPageHtml: null, scenarioName: '' }),
    { scenarioName: '' });
});

test('the preview link is response only', () => {
  assert.deepEqual(toV3('landingPage', { previewImageUrl: 'https://signed', previewImageKey: 'k' }), { previewImageKey: 'k' });
});

test('the preview frame: the page\'s own width, and nothing that runs', () => {
  assert.equal(pageWidthOf('<div class="vshield-page" data-page-width="960">'), 960);
  assert.equal(pageWidthOf('<h1>Hi</h1>'), 1280);
  assert.equal(pageWidthOf('<div data-page-width="99999">'), 1280);
  const doc = previewDocument('<h1>Hi</h1><script>alert(1)</script><SCRIPT src="x"></SCRIPT >');
  assert.match(doc, /<h1>Hi<\/h1>/);
  assert.doesNotMatch(doc, /script/i);
});

// --- the full record before HTML is used ----------------------------------------

import { fullLandingPage, fullScenario, needsFull } from './fullRecord.js';

test('a V3 list row is opened before its HTML is used; a full row or today\'s API never is', async () => {
  assert.equal(needsFull('scenario', { scenarioId: 'SC-1' }, { v3: true }), true);
  assert.equal(needsFull('scenario', { scenarioId: 'SC-1', emailBody: '' }, { v3: true }), false);
  assert.equal(needsFull('scenario', { scenarioId: 'SC-1' }, { v3: false }), false);
  assert.equal(needsFull('landingPage', null, { v3: true }), false);

  const reads = [];
  const read = async (id) => { reads.push(id); return { scenarioId: id, emailBody: '<p>full</p>', version: 4 }; };
  const card = { scenarioId: 'SC-7', ownership: 'shared', _theme: 'red' };
  const opened = await fullScenario(card, { v3: true, read });
  assert.deepEqual(reads, ['SC-7']);
  assert.equal(opened.emailBody, '<p>full</p>');
  assert.equal(opened._theme, 'red'); // the card's own annotations stay
  assert.equal(await fullScenario(card, { v3: false, read }), card);
  assert.deepEqual(reads, ['SC-7']); // no read on today's API

  const page = await fullLandingPage({ LandingPageID: 'LP-2' }, { v3: true, read: async () => ({ LandingPageID: 'LP-2' }) });
  assert.equal(page.LandingPageContent, ''); // a page read in full that has none is still "full"
});

test('a save\'s answer carries the HTML that was just saved', async () => {
  const { api } = fakeApi([
    page_({ version: 1 }), // GET (version unseen)
    page_({ version: 2 }), // PUT answer: keys, no HTML
  ]);
  const row = await api.landingPages.update('LP-00003', { LandingPageContent: '<h1>Saved</h1>' });
  assert.equal(row.LandingPageContent, '<h1>Saved</h1>');

  const made = fakeApi([page_({ landingPageId: 'LP-00009' })]);
  const created = await made.api.landingPages.create({ LandingPageName: 'New', LandingPageContent: '<p>new</p>' });
  assert.equal(created.LandingPageContent, '<p>new</p>');

  const copied = fakeApi([page_({ landingPageId: 'LP-00010', copyOf: 'LP-1' }), page_({ landingPageId: 'LP-00010', version: 2 })]);
  const copy = await copied.api.landingPages.create({ copyOf: 'LP-1', LandingPageName: 'Copy', LandingPageContent: '' });
  assert.equal('LandingPageContent' in copy, false); // an empty one from a list row was not sent, so not claimed
});

function page_(over = {}) {
  return { landingPageId: 'LP-00003', landingPageName: 'Login', status: 'DRAFT', draftOwner: ALICE, createdBy: ALICE,
    createdAt: '2026-12-11T15:05:00.000Z', version: 1, ...over };
}
