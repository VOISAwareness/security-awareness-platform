// A recipient list's members, read a page at a time (GET
// /user-lists/{id}/members?size=&after=&q=): a big list is never sent in one
// answer. Plain functions, so they can be tested without a browser.

// The largest page the server gives.
export const MEMBERS_PAGE_SIZE = 1000;

// Follow the pages until there are no more or `max` members have come.
// `fetchPage({ size, after })` answers { data, next }.
export async function collectMembers(fetchPage, max = Infinity) {
  const members = [];
  let after = null;
  do {
    const want = Math.min(MEMBERS_PAGE_SIZE, max - members.length);
    if (want <= 0) break;
    const page = await fetchPage({ size: want, after });
    const rows = Array.isArray(page?.data) ? page.data : [];
    members.push(...rows);
    after = page?.next || null;
    if (!rows.length && after) {
      // a search page can come back empty with more to read; carry on
      continue;
    }
  } while (after);
  return members.slice(0, max);
}

// The query string for one page.
export function membersQuery({ size = MEMBERS_PAGE_SIZE, after = null, q = '' } = {}) {
  const params = new URLSearchParams({ size: String(size) });
  if (after) params.set('after', after);
  if (q && q.trim()) params.set('q', q.trim());
  return params.toString();
}
