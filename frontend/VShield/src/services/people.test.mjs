import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { PEOPLE_TTL_MS, forgetLookups, lookupPeople, searchPeople, tidyPeople } from './people.js';

const ROWS = [
  { UserID: 'U3', UserName: 'Zoe Weber', UserEMailID: 'zoe@x.example', role: 'Regular User' },
  { UserID: 'U1', UserName: 'Ana Lopez', UserEMailID: 'Ana@x.example', role: 'Admin' },
  { UserID: 'U2', UserName: 'Ben Shah', UserEMailID: 'ben@x.example' },
  { UserID: 'U4', UserName: 'Gone Person', UserEMailID: 'gone@x.example', active: false },
  { UserName: 'No id' },
  null,
];

beforeEach(() => forgetLookups());

test('tidyPeople: real, active rows only, by name', () => {
  assert.deepEqual(tidyPeople(ROWS).map((p) => p.UserID), ['U1', 'U2', 'U3']);
  assert.deepEqual(tidyPeople(null), []);
});

// --- the paged directory ---

test('searchPeople: one page from GET /users?limit=, tidied, with its next token', async () => {
  const asked = [];
  const page = async (p) => {
    asked.push(p);
    return { data: [{ UserID: 'U2', UserName: 'Ben', UserEMailID: 'b@x' }, { UserID: 'U1', UserName: 'Ana', UserEMailID: 'a@x' }, { UserID: 'U3', UserEMailID: 'c@x', active: false }], next: 'tok' };
  };
  const res = await searchPeople({ q: '  ana ', role: 'Admin', next: 'prev' }, { page });
  assert.deepEqual(asked, [{ q: 'ana', role: 'Admin', limit: 50, next: 'prev' }]);
  assert.deepEqual(res.people.map((p) => p.UserID), ['U1', 'U2']); // sorted, the inactive one left out
  assert.equal(res.next, 'tok');
  assert.equal((await searchPeople({}, { page: async () => ({ data: [] }) })).next, null);
});

test('lookupPeople: batches of 200, case ignored, unknown and inactive left out', async () => {
  forgetLookups();
  const calls = [];
  const lookup = async (batch) => {
    calls.push(batch.length);
    return batch.filter((e) => !e.startsWith('ghost')).map((e) => ({ UserID: e, UserEMailID: e.toUpperCase(), active: !e.startsWith('left') }));
  };
  const emails = [...Array.from({ length: 450 }, (_, i) => `p${i}@x.example`), 'GHOST@x.example', 'left@x.example', 'P1@X.EXAMPLE', 'not-an-email'];
  const found = await lookupPeople(emails, { lookup, now: 1000 });
  assert.deepEqual(calls.sort((a, b) => b - a), [200, 200, 52]); // 452 distinct emails, three calls
  assert.equal(found.size, 450);
  assert.ok(found.has('p1@x.example') && !found.has('ghost@x.example') && !found.has('left@x.example'));
});

test('lookupPeople: emails asked recently are not asked again, found or not', async () => {
  forgetLookups();
  let asked = [];
  const lookup = async (batch) => {
    asked = asked.concat(batch);
    return batch.filter((e) => e === 'a@x.example').map((e) => ({ UserID: 'A', UserEMailID: e }));
  };
  await lookupPeople(['a@x.example', 'nobody@x.example'], { lookup, now: 0 });
  assert.equal(asked.length, 2);
  const again = await lookupPeople(['A@x.example', 'nobody@x.example'], { lookup, now: PEOPLE_TTL_MS - 1 });
  assert.equal(asked.length, 2); // both remembered: no new request
  assert.equal(again.get('a@x.example').UserID, 'A');
  await lookupPeople(['a@x.example'], { lookup, now: PEOPLE_TTL_MS + 1 });
  assert.equal(asked.length, 3); // stale after the time to live
});

test('lookupPeople: nothing to ask, no request', async () => {
  forgetLookups();
  let n = 0;
  const res = await lookupPeople(['', null, 'no-at-sign'], { lookup: async () => { n += 1; return []; } });
  assert.equal(n, 0);
  assert.equal(res.size, 0);
});
