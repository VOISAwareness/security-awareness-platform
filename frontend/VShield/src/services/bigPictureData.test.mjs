import { test } from 'node:test';
import assert from 'node:assert/strict';

import { allPicturePeople, fromPictureApi, fromPicturePeople } from './bigPictureData.js';
import { breakdown, findings, story } from './bigPictureFindings.js';
import { progress } from './bigPictureTrend.js';

const SERVER = {
  basis: { campaigns: 2, people: 3, population: 4, days: 30 },
  departments: [{ name: 'Sales', people: 4 }],
  lures: [],
  peopleCount: 4,
  campaigns: [{ id: 'C1' }, null],
  story: { wrong: [{ id: 'gave', value: '25%', headline: 'gave their details away', sub: '1 person', link: { show: 'gave' } }], right: [], next: [] },
  breakdowns: { gave: { kind: 'count', count: 1, departments: [{ name: 'Sales', value: 1 }] } },
  progress: { word: 'steady', change: 1, from: 9, to: 10, earned: 2, lost: 1 },
};

test('a server picture reads as the Big Picture expects, without people', () => {
  const r = fromPictureApi(SERVER);
  assert.equal(r.people, null);
  assert.equal(r.peopleCount, 4);
  assert.deepEqual(r.campaigns, [{ id: 'C1' }]);
  assert.equal(story(r), SERVER.story); // as the server told it
  assert.equal(findings(r).length, 1);
  assert.deepEqual(breakdown(r, SERVER.story.wrong[0]), { kind: 'count', count: 1, departments: [{ name: 'Sales', value: 1 }], people: null });
  assert.equal(progress(r), SERVER.progress);
  assert.equal(fromPictureApi(null).peopleCount, 0);
});

test('a page of a picture\'s people stands up to an odd answer', () => {
  assert.deepEqual(fromPicturePeople({ rows: 'x', total: '2', pages: 0 }), { rows: [], total: 2, page: 0, pages: 1, size: 8 });
});

test('an export reads every page of a picture\'s people, with the same picture and view', async () => {
  const asked = [];
  const read = async (role, q) => { asked.push([role, q]); return { rows: [{ key: `P${q.page}` }], total: 3, page: q.page, pages: 3, size: q.size }; };
  const rows = await allPicturePeople({ role: 'Admin', campaign: '', days: 60, pts: [80, -30, -50] }, { view: { show: 'gave' } }, read);
  assert.deepEqual(rows.map((r) => r.key), ['P0', 'P1', 'P2']);
  assert.ok(asked.every(([role, q]) => role === 'Admin' && q.days === 60 && q.view.show === 'gave' && q.size === 2000));
});
