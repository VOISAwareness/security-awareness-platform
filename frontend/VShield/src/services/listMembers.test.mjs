import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectMembers, membersQuery, MEMBERS_PAGE_SIZE } from './listMembers.js';

// A stand-in server: `total` members, answering pages as the API does.
function server(total, { emptyEvery = 0 } = {}) {
  const all = Array.from({ length: total }, (_, i) => ({ email: `p${String(i).padStart(5, '0')}@x.example` }));
  const calls = [];
  const fetchPage = async ({ size, after }) => {
    calls.push({ size, after });
    const start = after ? all.findIndex((m) => m.email === after) + 1 : 0;
    if (emptyEvery && calls.length % emptyEvery === 0 && start < all.length) {
      return { data: [], next: after || all[0].email }; // a search page that found nothing yet
    }
    const data = all.slice(start, start + size);
    const next = start + size < all.length ? data[data.length - 1].email : null;
    return { data, next };
  };
  return { fetchPage, calls };
}

test('every member comes once, page after page', async () => {
  const { fetchPage, calls } = server(2500);
  const got = await collectMembers(fetchPage);
  assert.equal(got.length, 2500);
  assert.equal(new Set(got.map((m) => m.email)).size, 2500);
  assert.deepEqual(calls.map((c) => c.size), [MEMBERS_PAGE_SIZE, MEMBERS_PAGE_SIZE, MEMBERS_PAGE_SIZE]);
});

test('a limit stops early and asks for no more than it needs', async () => {
  const { fetchPage, calls } = server(5000);
  const got = await collectMembers(fetchPage, 1200);
  assert.equal(got.length, 1200);
  assert.deepEqual(calls.map((c) => c.size), [1000, 200]);
});

test('an empty page with more to read is not the end', async () => {
  const { fetchPage } = server(30, { emptyEvery: 2 });
  assert.equal((await collectMembers(fetchPage)).length, 30);
});

test('a small list is one request', async () => {
  const { fetchPage, calls } = server(12);
  assert.equal((await collectMembers(fetchPage)).length, 12);
  assert.equal(calls.length, 1);
});

test('the query string carries the size, where to carry on, and the search', () => {
  assert.equal(membersQuery(), 'size=1000');
  assert.equal(membersQuery({ size: 50, after: 'a+b@x.example', q: ' zara ' }), 'size=50&after=a%2Bb%40x.example&q=zara');
});
