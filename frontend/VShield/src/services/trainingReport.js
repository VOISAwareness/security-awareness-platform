/**
 * The Training report from the backend (GET /training/report, reference-api
 * training_report): its KPIs and departments over everyone's assignments,
 * and one page of the records the filters leave, worked out on the server
 * by the same rules the page used, so the page never holds everyone's.
 */
import { useEffect, useState } from 'react';

import { api } from './api.js';

const EMPTY = {
  stats: { total: 0, completed: 0, ongoing: 0, notStarted: 0, overdue: 0 },
  departmentStats: [],
  departments: [],
  learners: 0,
  records: [],
  total: 0,
  page: 0,
  pages: 1,
  size: 10,
};

/** GET /training/report's data, standing up to an odd answer. */
export function fromReportApi(data) {
  const d = data && typeof data === 'object' ? data : {};
  const n = (v) => Number(v) || 0;
  const s = d.stats && typeof d.stats === 'object' ? d.stats : {};
  return {
    stats: { total: n(s.total), completed: n(s.completed), ongoing: n(s.ongoing), notStarted: n(s.notStarted), overdue: n(s.overdue) },
    departmentStats: Array.isArray(d.departmentStats) ? d.departmentStats : [],
    departments: Array.isArray(d.departments) ? d.departments : [],
    learners: n(d.learners),
    records: Array.isArray(d.records) ? d.records : [],
    total: n(d.total),
    page: n(d.page),
    pages: Math.max(1, n(d.pages) || 1),
    size: n(d.size) || EMPTY.size,
  };
}

/** Every record the filters leave (all pages, 2,000 at a time): the CSV export and "All" rows. */
export async function allReportRecords(filters, read = api.myTraining.report) {
  const size = 2000;
  const first = fromReportApi(await read({ ...filters, page: 0, size }));
  const records = [...first.records];
  for (let page = 1; page < first.pages; page += 1) {
    records.push(...fromReportApi(await read({ ...filters, page, size })).records);
  }
  return { ...first, records, page: 0, pages: 1, size: records.length };
}

/**
 * The report for `query` ({ q, dept, status, page (from 0), size, or size
 * 'All' }): { status: 'loading' | 'ready' | 'failed', data, error }. While
 * the next page or filter loads, the last answer stays.
 */
export function useTrainingReport(query) {
  const key = JSON.stringify(query);
  const [state, setState] = useState({ key: null, status: 'loading', data: EMPTY, error: null });
  useEffect(() => {
    let live = true;
    const { size, ...filters } = query;
    const ask = size === 'All' ? allReportRecords(filters) : api.myTraining.report(query).then(fromReportApi);
    ask
      .then((data) => { if (live) setState({ key, status: 'ready', data, error: null }); })
      .catch((error) => {
        console.error('Could not load the training report', error);
        if (live) setState((s) => ({ ...s, key, status: 'failed', error }));
      });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { ...state, status: 'loading' };
}
