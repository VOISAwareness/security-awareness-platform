/**
 * The Big Picture from the backend (insights-api, phase 1b-3c): the picture
 * is worked out on the server by the same rules as bigPicture.js, story()
 * and progress(), and comes without the people (`peopleCount` says how
 * many); its people are read a page at a time (admins only), for the People
 * list, a department's people or a finding's.
 *
 * `source` is what a picture was asked for ({ role, campaign, days, pts });
 * the people of that same picture are asked for with it.
 */
import { useEffect, useState } from 'react';

import { api } from './api.js';

/** GET /insights/picture's data as the Big Picture reads it. */
export function fromPictureApi(data) {
  const d = data && typeof data === 'object' ? data : {};
  return {
    ...d,
    campaigns: Array.isArray(d.campaigns) ? d.campaigns.filter((c) => c && c.id) : [],
    departments: Array.isArray(d.departments) ? d.departments : [],
    lures: Array.isArray(d.lures) ? d.lures : [],
    peopleCount: Number(d.peopleCount) || 0,
    people: null, // read a page at a time (usePicturePeople)
  };
}

/** The picture for `source`: { status: 'loading' | 'ready' | 'failed', r }. The last one stays while the next loads. */
export function usePicture(source, enabled = true) {
  const key = JSON.stringify(source);
  const [state, setState] = useState({ key: null, status: 'loading', r: null });
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    const { role, ...query } = source;
    api.insights.picture(role, query)
      .then((d) => { if (live) setState({ key, status: 'ready', r: fromPictureApi(d) }); })
      .catch(() => { if (live) setState((s) => ({ ...s, key, status: 'failed' })); });
    return () => { live = false; };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { ...state, status: 'loading' };
}

const EMPTY = { rows: [], total: 0, page: 0, pages: 1, size: 8 };

/** GET /insights/picture/people's data. */
export function fromPicturePeople(data) {
  const d = data && typeof data === 'object' ? data : {};
  return {
    rows: Array.isArray(d.rows) ? d.rows : [],
    total: Number(d.total) || 0,
    page: Number(d.page) || 0,
    pages: Math.max(1, Number(d.pages) || 1),
    size: Number(d.size) || EMPTY.size,
  };
}

/**
 * One page of a picture's people: `query` is { view } for the People list
 * (or a department's people), or { finding, view: { dept, q } } for a
 * finding's; with { page, size }. { status, data }; the last page stays
 * while the next loads.
 */
export function usePicturePeople(source, query, enabled = true) {
  const key = JSON.stringify([source, query]);
  const [state, setState] = useState({ key: null, status: 'loading', data: EMPTY });
  useEffect(() => {
    if (!enabled || !source) return undefined;
    let live = true;
    const { role, ...picture } = source;
    api.insights.picturePeople(role, { ...picture, ...query })
      .then((d) => { if (live) setState({ key, status: 'ready', data: fromPicturePeople(d) }); })
      .catch(() => { if (live) setState((s) => ({ ...s, key, status: 'failed' })); });
    return () => { live = false; };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { ...state, status: 'loading' };
}

/** Every person `query` names (all pages, 2,000 at a time), for an export. */
export async function allPicturePeople(source, query, read = api.insights.picturePeople) {
  const { role, ...picture } = source;
  const size = 2000;
  const first = fromPicturePeople(await read(role, { ...picture, ...query, page: 0, size }));
  const rows = [...first.rows];
  for (let page = 1; page < first.pages; page += 1) {
    rows.push(...fromPicturePeople(await read(role, { ...picture, ...query, page, size })).rows);
  }
  return rows;
}
