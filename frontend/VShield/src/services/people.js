/**
 * The people directory, from the backend (GET /users, the users table).
 *
 * Every screen that needs people reads it through here: the login picker,
 * the campaign and announcement recipient steps, and the user lists. Nothing
 * downloads the whole directory: screens search it a page at a time or look
 * up the emails they already have (below).
 *
 * Rows keep the table's field names (UserID, UserName, UserEMailID,
 * Department, Country, role). When SSO arrives, the same table is filled
 * from Active Directory and nothing here changes.
 */
import { useEffect, useMemo, useState } from 'react';

import { api } from './api.js';

export const PEOPLE_TTL_MS = 5 * 60 * 1000;
export const ROLES = Object.freeze([
  'Admin',
  'Campaign Manager',
  'Campaign Creator',
  'Gamification Engine Manager',
  'GMT',
  'Regular User',
]);

/** Rows as the screens use them: real rows only, sorted by name. */
export function tidyPeople(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((p) => p && p.UserID && p.UserEMailID && p.active !== false)
    .sort((a, b) => String(a.UserName || '').localeCompare(String(b.UserName || '')));
}

// --- the paged directory -------------------------------------------------
// The whole directory no longer comes down at once (100k people would pass
// what one API answer may carry). Screens search it a page at a time
// (searchPeople / usePeopleSearch) or look up the emails they already have
// (lookupPeople / usePeopleByEmail).

export const PAGE_SIZE = 50;
export const LOOKUP_BATCH = 200;
const LOOKUP_CONCURRENCY = 4;
const SEARCH_DEBOUNCE_MS = 250;

const normEmail = (e) => String(e || '').trim().toLowerCase();
const NOBODY = Object.freeze([]);
const EMPTY_MAP = new Map();

/**
 * One page of the directory, A to Z by name: { people, next }. `q` matches
 * name, email or department; `role` is the login picker's (active people with
 * that role; everyone for Regular User); `next` is the last page's token.
 */
export function searchPeople({ q = '', role = '', limit = PAGE_SIZE, next = null } = {}, { page = (p) => api.users.page(p) } = {}) {
  return Promise.resolve(page({ q: String(q || '').trim(), role, limit, next })).then((res) => ({
    people: tidyPeople(res?.data),
    next: res?.next || null,
  }));
}

/**
 * Search-as-you-type over the directory: the first page for `q` (debounced),
 * more with loadMore(). Reads nothing while `enabled` is false (a closed
 * dropdown). `search` is for tests.
 */
export function usePeopleSearch(q, { role = '', enabled = true, limit = PAGE_SIZE, search = searchPeople, debounceMs = SEARCH_DEBOUNCE_MS } = {}) {
  const term = String(q || '').trim().toLowerCase();
  const [attempt, setAttempt] = useState(0);
  const key = enabled ? `${role}\u0000${term}\u0000${attempt}` : '';
  const [state, setState] = useState({ key: '', people: [], next: null, error: null, more: false });

  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      search({ q: term, role, limit })
        .then(({ people, next }) => active && setState({ key, people, next, error: null, more: false }))
        .catch((error) => active && setState({ key, people: [], next: null, error, more: false }));
    }, term ? debounceMs : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, term, role, limit, search, debounceMs]);

  const ready = state.key === key;
  const loadMore = () => {
    if (!ready || !state.next || state.more) return;
    const at = key;
    setState((s) => ({ ...s, more: true }));
    search({ q: term, role, limit, next: state.next })
      .then(({ people, next }) =>
        setState((s) => {
          if (s.key !== at) return s;
          const seen = new Set(s.people.map((p) => p.UserID));
          return { ...s, people: [...s.people, ...people.filter((p) => !seen.has(p.UserID))], next, more: false };
        }),
      )
      .catch((error) => setState((s) => (s.key === at ? { ...s, error, more: false } : s)));
  };
  return {
    people: ready ? state.people : NOBODY,
    loading: Boolean(key) && (!ready || state.more),
    error: ready ? state.error : null,
    hasMore: ready && Boolean(state.next),
    loadMore,
    reload: () => setAttempt((n) => n + 1),
  };
}

let lookupCache = new Map(); // email -> { at, person | null }

/** Forget the emails looked up (tests, and after sign-out). */
export function forgetLookups() {
  lookupCache = new Map();
}

/**
 * email (lower case) -> person for the emails given, from POST /users/lookup
 * in batches of LOOKUP_BATCH, a few at a time. Emails looked up within
 * PEOPLE_TTL_MS (found or not) are not asked again. `lookup` and `now` are
 * for tests.
 */
export async function lookupPeople(emails, { lookup = (batch) => api.users.lookup(batch), now = Date.now() } = {}) {
  const wanted = [...new Set((emails || []).map(normEmail).filter((e) => e.includes('@')))];
  const fresh = (e) => {
    const hit = lookupCache.get(e);
    return hit && now - hit.at < PEOPLE_TTL_MS;
  };
  const missing = wanted.filter((e) => !fresh(e));
  const batches = [];
  for (let i = 0; i < missing.length; i += LOOKUP_BATCH) batches.push(missing.slice(i, i + LOOKUP_BATCH));
  let at = 0;
  const worker = async () => {
    while (at < batches.length) {
      const batch = batches[at++];
      const found = await lookup(batch);
      const byEmail = new Map((Array.isArray(found) ? found : []).map((p) => [normEmail(p?.UserEMailID), p]));
      batch.forEach((e) => lookupCache.set(e, { at: now, person: byEmail.get(e) || null }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOOKUP_CONCURRENCY, batches.length) }, worker));
  const out = new Map();
  wanted.forEach((e) => {
    const person = lookupCache.get(e)?.person;
    if (person && person.active !== false) out.set(e, person);
  });
  return out;
}

/**
 * The directory's rows for these emails, as a Map (lower-case email ->
 * person) that fills in once the lookup answers: { byEmail, loading, error }.
 * Reads nothing while `enabled` is false.
 */
export function usePeopleByEmail(emails, { enabled = true, lookup = lookupPeople } = {}) {
  const list = useMemo(
    () => [...new Set((emails || []).map(normEmail).filter((e) => e.includes('@')))].sort(),
    [emails],
  );
  const key = enabled && list.length ? list.join('\n') : '';
  const [state, setState] = useState({ key: '', byEmail: EMPTY_MAP, error: null });

  // keyed on the emails' text, not the array: screens rebuild the array on
  // every render, and the same emails must not be looked up again
  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    lookup(key.split('\n'))
      .then((byEmail) => active && setState({ key, byEmail, error: null }))
      .catch((error) => active && setState({ key, byEmail: EMPTY_MAP, error }));
    return () => {
      active = false;
    };
  }, [key, lookup]);

  const ready = state.key === key;
  return {
    byEmail: ready ? state.byEmail : EMPTY_MAP,
    loading: Boolean(key) && !ready,
    error: ready ? state.error : null,
  };
}

