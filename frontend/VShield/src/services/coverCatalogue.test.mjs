import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { coverImageUrl, coverSnapshot, forgetCovers, loadCovers } from './coverCatalogue.js';

const CDN = 'https://d36tp8wb28b0en.cloudfront.net/covers';

const CATALOGUE = [
  { id: 'CovImg-001', title: 'Email Phishing', image: `${CDN}/CovImg-001.png`, tags: ['Phishing'] },
  { id: 'CovImg-030', title: 'Deepfake Call', image: `${CDN}/CovImg-030.png`, tags: ['Voice'] },
  { id: 'CovImg-050', title: 'Cyber Awareness', image: `${CDN}/CovImg-050.png`, tags: ['Training'] },
];

function fakeClient(rows = CATALOGUE) {
  const calls = [];
  return { calls, list: async (opts) => (calls.push(opts || {}), rows) };
}

beforeEach(() => forgetCovers());

// --- loadCovers -----------------------------------------------------------

test('reads once and shares the answer', async () => {
  const client = fakeClient();
  const [a, b] = await Promise.all([loadCovers({ client }), loadCovers({ client })]);
  assert.equal(client.calls.length, 1, 'callers at the same moment share one request');
  assert.equal(a, b);
  await loadCovers({ client });
  assert.equal(client.calls.length, 1, 'a later caller gets the copy already read');
});

test('force re-reads and asks the API to skip its cache', async () => {
  const client = fakeClient();
  await loadCovers({ client });
  await loadCovers({ client, force: true });
  assert.equal(client.calls.length, 2);
  assert.deepEqual(client.calls[1], { fresh: true });
});

test('a failed read does not poison the cache', async () => {
  const failing = { list: async () => { throw new Error('offline'); } };
  await assert.rejects(loadCovers({ client: failing }), /offline/);
  assert.deepEqual(coverSnapshot(), [], 'nothing is remembered from a failure');
  const client = fakeClient();
  assert.deepEqual(await loadCovers({ client }), CATALOGUE, 'a retry still works');
});

test('a non-array answer is treated as an empty catalogue', async () => {
  assert.deepEqual(await loadCovers({ client: { list: async () => null } }), []);
});

// --- coverImageUrl --------------------------------------------------------

test('resolves a stored cover name to the catalogue URL', async () => {
  await loadCovers({ client: fakeClient() });
  assert.equal(coverImageUrl('CovImg-001.png'), `${CDN}/CovImg-001.png`);
});

test('resolves a cover past the five that used to be bundled', async () => {
  // The bug this replaced: only CovImg-001..005 existed as bundled files, so
  // anything the picker offered beyond them showed a broken image.
  await loadCovers({ client: fakeClient() });
  assert.equal(coverImageUrl('CovImg-030.png'), `${CDN}/CovImg-030.png`);
  assert.equal(coverImageUrl('CovImg-050.png'), `${CDN}/CovImg-050.png`);
});

test('accepts a full bucket key as well as a bare file name', async () => {
  await loadCovers({ client: fakeClient() });
  assert.equal(coverImageUrl('cover-catalogue/CovImg-001.png'), `${CDN}/CovImg-001.png`);
});

test('passes an uploaded cover through untouched', () => {
  // The API hands these back as presigned links, which must not be rewritten.
  const presigned = 'https://bucket.s3.amazonaws.com/uploads/scenario-covers/abc/pic.png?X-Amz-Signature=x';
  assert.equal(coverImageUrl(presigned), presigned);
  assert.equal(coverImageUrl('http://example.test/a.png'), 'http://example.test/a.png');
});

test('gives nothing to show when there is nothing to show', () => {
  for (const value of ['', null, undefined, '   ']) {
    assert.equal(coverImageUrl(value), '', `expected '' for ${JSON.stringify(value)}`);
  }
});

test('refuses a name that is not a catalogue cover', () => {
  // Callers draw their placeholder on '', which beats requesting a 404.
  for (const value of ['CovImg-1.png', 'CovImg-001.PNG', 'CovImg-0001.png', 'evil.png', 'CovImg-001']) {
    assert.equal(coverImageUrl(value), '', `expected '' for ${value}`);
  }
});

test('does not let a path climb out of the catalogue', () => {
  assert.equal(coverImageUrl('../../uploads/recipients/list.csv'), '');
});

test('is blank until the catalogue has been read', async () => {
  assert.equal(coverImageUrl('CovImg-001.png'), '', 'nothing to resolve against yet');
  await loadCovers({ client: fakeClient() });
  assert.equal(coverImageUrl('CovImg-001.png'), `${CDN}/CovImg-001.png`, 'resolves once read');
});

test('a cover the catalogue does not list resolves to nothing', async () => {
  await loadCovers({ client: fakeClient() });
  assert.equal(coverImageUrl('CovImg-002.png'), '', 'not in this catalogue');
});
