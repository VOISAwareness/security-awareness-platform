/** Tests for mapping GET /leaderboard onto the board the screen draws. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { boardFromApi } from './liveLeaderboard.js';

const data = {
  total: 5,
  you: { rank: 2, points: 160, levelId: 'L2G1' },
  rows: [
    { rank: 1, name: 'Jack Roberts', department: 'Cyber Security', points: 4620, levelId: 'L7G3', you: false },
    { rank: 2, name: 'Ana Lopez', department: 'Sales', points: 160, levelId: 'L2G1', you: true },
    { rank: 3, name: 'Ben', department: '', points: 160, levelId: 'L2G1', you: false },
    { rank: 4, name: 'Nour El Din', department: '', points: null, levelId: null, you: false },
    { rank: 5, name: 'George', department: '', points: null, levelId: null, you: false },
  ],
};

test('podium, rows and the viewer', () => {
  const b = boardFromApi(data);
  assert.equal(b.total, 5);
  assert.equal(b.youRank, 2);
  assert.equal(b.podium.first.name, 'Jack Roberts');
  assert.equal(b.podium.first.pts, '4,620');
  assert.equal(b.podium.first.initials, 'JR');
  assert.equal(b.podium.second.you, true);
  assert.deepEqual(b.rows.map((r) => [r.rank, r.levelId, r.dept]), [[4, null, ''], [5, null, '']]);
  assert.deepEqual(b.rows.map((r) => [r.points, r.pts, r.hidden]), [[null, '', true], [null, '', true]], 'below zero, not ours: no points');
  assert.equal(b.podium.first.hidden, false);
  assert.deepEqual([b.rows[0].rep, b.rows[0].clk, b.rows[0].move], [null, null, 0], 'not on the server yet');
});

test('a board with fewer than three people, or nothing usable', () => {
  const b = boardFromApi({ total: 1, rows: [{ rank: 1, name: 'Solo', points: 30, levelId: 'L1G1', you: true }] });
  assert.equal(b.podium.second, null);
  assert.equal(b.rows.length, 0);
  assert.equal(b.youRank, 1);
  assert.equal(boardFromApi(null), null);
  assert.equal(boardFromApi({ rows: 'x' }), null);
  assert.equal(boardFromApi({ rows: [{ name: 'Bad', points: 'x' }] }).total, 0);
});

test('a page of the board ranked on the server', async () => {
  const { boardFromPage } = await import('./liveLeaderboard.js');
  const row = (rank, points, extra = {}) => ({ rank, name: `P ${rank}`, department: 'Sales', points, levelId: points === null ? null : 'L2G1', you: false, ...extra });
  const b = boardFromPage({
    total: 40, page: 1, pages: 6, youRank: 12,
    podium: [row(1, 900), row(2, 800), row(3, 700)],
    rows: [row(10, 200), row(11, null), row(12, 150, { you: true })],
    you: row(12, 150, { you: true }), above: row(11, null),
    depts: [{ rank: 1, name: 'Sales', avg: 310, n: 40 }],
  });
  assert.equal(b.podium.first.pts, '900');
  assert.deepEqual(b.rows.map((r) => r.rank), [10, 11, 12]);
  assert.equal(b.rows[1].hidden, true);
  assert.equal(b.you.rank, 12);
  assert.equal(b.above.hidden, true);
  assert.deepEqual([b.total, b.page, b.pages, b.youRank], [40, 1, 6, 12]);
  assert.deepEqual(b.depts, [{ rank: 1, name: 'Sales', avg: 310, n: 40 }]);
  assert.equal(boardFromPage(null), null);
  assert.equal(boardFromPage({ rows: [] }), null);
});
