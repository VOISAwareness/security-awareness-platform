/**
 * Insights' sources from the backend: GET /insights (backend/insights-api)
 * answers with the campaign reports, the organisation in thirty-day steps,
 * what the department charts count and the training programmes, in the
 * shapes the pure functions in insights.js take (docs/insights-data.md).
 *
 * The people themselves are not in it: a people list reads them a page at a
 * time from GET /insights/people (usePeoplePage), which filters, finds and
 * counts on the server, by the rules in insightsPeople.js.
 */
import { useEffect, useState } from 'react';

import { api } from './api.js';

const EMPTY_PEOPLE = { months: [], total: 0, departments: {} };

/** GET /insights' data as the page reads it. */
export function fromApi(data) {
  const d = data && typeof data === 'object' ? data : {};
  const people = d.people && typeof d.people === 'object' ? d.people : EMPTY_PEOPLE;
  return {
    asOf: Number.isFinite(d.asOf) ? d.asOf : Date.now(),
    items: Array.isArray(d.items) ? d.items : [],
    org: Array.isArray(d.org) ? d.org : [],
    people: {
      months: Array.isArray(people.months) ? people.months : [],
      total: Number(people.total) || 0,
      departments: people.departments && typeof people.departments === 'object' ? people.departments : {},
    },
    programmes: Array.isArray(d.programmes) ? d.programmes : [],
  };
}

const EMPTY_PAGE = { rows: [], total: 0, page: 0, pages: 1, size: 8, counts: { department: [], campaign: [], level: [] } };

/** GET /insights/people's data as a people list reads it. */
export function fromPeoplePage(data) {
  const d = data && typeof data === 'object' ? data : {};
  const counts = d.counts && typeof d.counts === 'object' ? d.counts : {};
  return {
    rows: Array.isArray(d.rows) ? d.rows : [],
    total: Number(d.total) || 0,
    page: Number(d.page) || 0,
    pages: Math.max(1, Number(d.pages) || 1),
    size: Number(d.size) || EMPTY_PAGE.size,
    counts: Object.fromEntries(Object.keys(EMPTY_PAGE.counts).map((k) => [k, Array.isArray(counts[k]) ? counts[k] : []])),
  };
}

/**
 * One page of the people list: { status: 'loading' | 'ready' | 'failed',
 * data }. While the next page or filter loads, the last page stays shown.
 */
export function usePeoplePage(role, { f, q, page, size }) {
  const key = JSON.stringify([role, f, q, page, size]);
  const [state, setState] = useState({ status: 'loading', data: EMPTY_PAGE, key: null });
  useEffect(() => {
    let live = true;
    api.insights.people(role, { f, q, page, size })
      .then((d) => { if (live) setState({ status: 'ready', data: fromPeoplePage(d), key }); })
      .catch(() => { if (live) setState((s) => ({ ...s, status: 'failed', key })); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // until the answer for this page arrives, the last one stays, marked loading
  return state.key === key ? state : { ...state, status: 'loading' };
}

/** Everyone the list's filters leave, for an export: read in pages of 2,000. */
export async function allPeople(role, { f, q }, read = api.insights.people) {
  const size = 2000;
  const first = fromPeoplePage(await read(role, { f, q, page: 0, size }));
  const rows = [...first.rows];
  for (let page = 1; page < first.pages; page += 1) {
    rows.push(...fromPeoplePage(await read(role, { f, q, page, size })).rows);
  }
  return rows;
}

// one answer at a time, shared by everything that asks, and asked again
// after five minutes (as long as the API keeps it)
const FRESH_MS = 5 * 60 * 1000;
let pending = null;
let askedAt = 0;

/** Insights' data for `role`: { status: 'loading' | 'ready' | 'failed', data, error, retry }. */
export function useInsightsData(role) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    if (!pending || attempt || Date.now() - askedAt > FRESH_MS) {
      pending = api.insights.get(role).then(fromApi);
      askedAt = Date.now();
    }
    const asked = pending;
    asked
      .then((data) => { if (live) setState({ status: 'ready', data, error: null }); })
      .catch((error) => {
        if (pending === asked) pending = null;
        if (live) setState({ status: 'failed', data: null, error });
      });
    return () => { live = false; };
  }, [role, attempt]);
  return { ...state, retry: () => { setState({ status: 'loading', data: null, error: null }); setAttempt((n) => n + 1); } };
}
