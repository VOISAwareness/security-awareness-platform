// Helpers the big galleries share. Sorting by creation date: rows carry
// their date in whichever shape the screen that made them wrote: "2-Jan-26" (bundled scenarios),
// "09 Dec 2026" (reference-api), "06-Oct-2026" (packages) or an ISO stamp.
import { toDate } from './dateTime.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_MONTH_YEAR = /^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*[\s-]+(\d{2}|\d{4})$/;

/** Milliseconds for a row's creation date, or null when it has none we can read. */
export function galleryDateValue(value) {
  if (typeof value === 'string') {
    const m = DAY_MONTH_YEAR.exec(value.trim());
    if (m) {
      const month = MONTHS.indexOf(m[2].toLowerCase());
      if (month < 0) return null;
      const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      return Date.UTC(year, month, Number(m[1]));
    }
  }
  const d = toDate(value);
  return d ? d.getTime() : null;
}

/**
 * The rows in creation order: newest first unless `direction` is "asc".
 * Undated rows go last either way; ties keep their order by `idOf`.
 */
export function sortByCreated(rows, { dateOf, idOf = () => '', direction = 'desc' }) {
  const sign = direction === 'asc' ? 1 : -1;
  return rows
    .map((row) => ({ row, at: galleryDateValue(dateOf(row)), id: String(idOf(row) ?? '') }))
    .sort((a, b) => {
      if (a.at === null || b.at === null) {
        if (a.at !== b.at) return a.at === null ? 1 : -1;
      } else if (a.at !== b.at) {
        return (a.at - b.at) * sign;
      }
      return a.id.localeCompare(b.id, undefined, { numeric: true }) * sign;
    })
    .map(({ row }) => row);
}

/** One filter's checkbox list: the option in or out of `selected`. */
export const toggleOption = (selected, option) =>
  selected.includes(option) ? selected.filter((x) => x !== option) : [...selected, option];

// A draft id is its prefix, the time it was made in base 36 (eight digits
// until 2059), then random characters: "SD-mg8x2k1a7f3q0b" (draftKit/draftList.js).
const DRAFT_ID_TIME = /^[A-Z]+-([0-9a-z]{8})[0-9a-z]{6}$/;
const EARLIEST_DRAFT = Date.UTC(2020, 0, 1);

/**
 * When a draft was first made, as an ISO stamp, read from its id; `fallback`
 * (its last save) for an id made some other way.
 */
export function draftCreatedAt(id, fallback = '') {
  const m = DRAFT_ID_TIME.exec(String(id ?? ''));
  const ms = m ? parseInt(m[1], 36) : NaN;
  return ms >= EARLIEST_DRAFT && ms <= Date.now() + 864e5 ? new Date(ms).toISOString() : fallback;
}
