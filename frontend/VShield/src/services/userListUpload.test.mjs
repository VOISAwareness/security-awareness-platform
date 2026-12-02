import { test } from 'node:test';
import assert from 'node:assert/strict';

import { waitForList } from './api.js';

const noPause = async () => {};

test('an upload waits until its list is READY', async () => {
  const seen = [];
  const states = [{ status: 'PROCESSING', processedRows: 0 }, { status: 'PROCESSING', processedRows: 500 }, { status: 'READY', totalUsers: 900 }];
  const list = await waitForList('ul-1', { read: async () => states.shift(), pause: noPause, onProgress: (l) => seen.push(l.processedRows) });
  assert.equal(list.totalUsers, 900);
  assert.deepEqual(seen, [0, 500]);
});

test('a FAILED list throws its reason', async () => {
  await assert.rejects(waitForList('ul-1', { read: async () => ({ status: 'FAILED', error: 'too many rows' }), pause: noPause }), /too many rows/);
});

test('a list still processing after the limit says where to look', async () => {
  await assert.rejects(waitForList('ul-1', { read: async () => ({ status: 'PROCESSING' }), pause: noPause, every: 1, limit: 3 }), /User DLs page/);
});
