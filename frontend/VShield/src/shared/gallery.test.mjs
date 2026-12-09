import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftCreatedAt, galleryDateValue, sortByCreated, toggleOption } from './gallery.js';

test('reads the date shapes the galleries carry', () => {
  assert.equal(galleryDateValue('2-Jan-26'), Date.UTC(2026, 0, 2));
  assert.equal(galleryDateValue('09 Dec 2026'), Date.UTC(2026, 11, 9));
  assert.equal(galleryDateValue('06-Oct-2026'), Date.UTC(2026, 9, 6));
  assert.equal(galleryDateValue('2026-03-04T10:00:00Z'), Date.UTC(2026, 2, 4, 10));
  assert.equal(galleryDateValue(''), null);
  assert.equal(galleryDateValue('soon'), null);
  assert.equal(galleryDateValue('2-Foo-26'), null);
});

test('sorts newest first by default, undated last, ties by id', () => {
  const rows = [
    { id: 'SC-2', at: '2-Jan-26' },
    { id: 'SC-1', at: '' },
    { id: 'SC-10', at: '09 Dec 2026' },
    { id: 'SC-3', at: '2-Jan-26' },
  ];
  const opts = { dateOf: (r) => r.at, idOf: (r) => r.id };
  assert.deepEqual(sortByCreated(rows, opts).map((r) => r.id), ['SC-10', 'SC-3', 'SC-2', 'SC-1']);
  assert.deepEqual(
    sortByCreated(rows, { ...opts, direction: 'asc' }).map((r) => r.id),
    ['SC-2', 'SC-3', 'SC-10', 'SC-1'],
  );
});

test('toggles a filter option in and out', () => {
  assert.deepEqual(toggleOption(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleOption(['a', 'b'], 'a'), ['b']);
});

test('reads when a draft was made from its id, else falls back', () => {
  const made = Date.UTC(2026, 11, 9, 10, 30);
  const id = `SD-${made.toString(36)}a1b2${'0c'}`;
  assert.equal(draftCreatedAt(id, 'x'), new Date(made).toISOString());
  assert.equal(draftCreatedAt(`LD-${made.toString(36)}zzzz01`), new Date(made).toISOString());
  assert.equal(draftCreatedAt('scenario-draft', '2026-01-01T00:00:00Z'), '2026-01-01T00:00:00Z');
  assert.equal(draftCreatedAt('', ''), '');
});
