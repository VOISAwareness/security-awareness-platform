import { test } from 'node:test';
import assert from 'node:assert/strict';

import { allReportRecords, fromReportApi } from './trainingReport.js';

test('a report answer stands up to an odd one', () => {
  const r = fromReportApi({ stats: { total: '4', completed: 1 }, records: 'x', pages: 0, departments: ['Sales'] });
  assert.deepEqual(r.stats, { total: 4, completed: 1, ongoing: 0, notStarted: 0, overdue: 0 });
  assert.deepEqual([r.records, r.pages, r.departments], [[], 1, ['Sales']]);
  assert.equal(fromReportApi(null).learners, 0);
});

test('an export reads every page the filters leave', async () => {
  const asked = [];
  const read = async (q) => { asked.push(q); return { stats: { total: 9 }, records: [{ email: `p${q.page}` }], total: 3, page: q.page, pages: 3, size: q.size }; };
  const all = await allReportRecords({ q: 'an', dept: 'Sales', status: 'Overdue' }, read);
  assert.deepEqual(all.records.map((r) => r.email), ['p0', 'p1', 'p2']);
  assert.ok(asked.every((q) => q.q === 'an' && q.dept === 'Sales' && q.status === 'Overdue' && q.size === 2000));
  assert.equal(all.stats.total, 9);
});
