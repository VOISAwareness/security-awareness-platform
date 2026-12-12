/**
 * fullRecord — a scenario or landing page with its HTML, before a screen
 * shows, copies or edits that HTML.
 *
 * On the V3 API a list row carries no HTML (decision D1): the email body, the
 * browser page and the landing page are read only when one record is opened.
 * A screen that took them from a list row would show an empty page, copy an
 * empty email into a campaign, or open an editor whose save wipes the record.
 * So every such screen asks for the full record here first.
 *
 * Today's API (no VITE_CONTENT_MODEL=v3) already sends the HTML with every
 * row, so these return the row as it is and never call the API.
 */
import { api } from './api.js';
import { isV3 } from './contentV3.js';

// The field that is always in a full record (an empty one included) and
// never in a V3 list row.
const HTML_FIELD = { scenario: 'emailBody', landingPage: 'LandingPageContent' };

/** True when `row` is a V3 list row that must be opened before its HTML is used. */
export function needsFull(kind, row, { v3 = isV3() } = {}) {
  return Boolean(v3 && row && typeof row === 'object' && !(HTML_FIELD[kind] in row));
}

async function full(kind, row, read, id, options) {
  if (!needsFull(kind, row, options)) return row;
  const opened = await read(String(id));
  // The row's own annotations (ownership, the card's theme) are kept; the
  // record as read wins for everything it has.
  return { ...row, ...opened, [HTML_FIELD[kind]]: opened?.[HTML_FIELD[kind]] ?? '' };
}

/** The scenario with its email body and browser page. */
export function fullScenario(row, options = {}) {
  const read = options.read || ((id) => api.scenarios.get(id));
  return full('scenario', row, read, row?.scenarioId, options);
}

// Pages read for cards, by ID and version: a card scrolled back into view, or
// shown on two screens, is not read twice.
const cardPages = new Map();

/** fullLandingPage, read once per page version (for gallery cards). */
export function cachedFullLandingPage(row, options = {}) {
  const key = `${row?.LandingPageID ?? row?.landingPageId}@${row?.version ?? ''}`;
  if (!cardPages.has(key)) {
    const read = fullLandingPage(row, options).catch((error) => {
      cardPages.delete(key);
      throw error;
    });
    cardPages.set(key, read);
  }
  return cardPages.get(key);
}

/** The landing page with its HTML. */
export function fullLandingPage(row, options = {}) {
  const read = options.read || ((id) => api.landingPages.get(id));
  return full('landingPage', row, read, row?.LandingPageID ?? row?.landingPageId ?? row?.id, options);
}
