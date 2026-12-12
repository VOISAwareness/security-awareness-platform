/**
 * contentV3 — scenarios and landing pages on the V3 API, in the shapes the
 * screens already use (docs/database-v3-migration.md §2.1, step 1c).
 *
 * Used only when the app is built with VITE_CONTENT_MODEL=v3 (api.js). The
 * V3 API (reference-api with CONTENT_MODEL=v3) keeps one row per record with
 * a `status` (DRAFT, PUBLISHED, DELETED), camelCase names, HTML read back only
 * when one record is opened, a `version` every change must name, and lists in
 * pages. The screens speak today's vocabulary (LandingPageID, emailBody,
 * CoverImageID, `ownership`), so the names are reconciled here and nowhere
 * else (AGENTS.md section 7), and the screens need not change.
 *
 * Pure: no React, DOM or fetch, so it runs under `node --test`. api.js does
 * the requests.
 */

export const V3_DRAFT = 'DRAFT';
export const V3_PUBLISHED = 'PUBLISHED';

/** True when the app was built for the V3 API. */
export function isV3(env = (typeof import.meta !== 'undefined' && import.meta.env) || {}) {
  return String(env.VITE_CONTENT_MODEL || '').trim().toLowerCase() === 'v3';
}

const identity = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

// Rows the migration made from the seeded templates, or that never recorded
// who made them: today's screens read a row without createdBy as a template.
const isSystemAuthor = (value) => identity(value).startsWith('system:');

// The V3 name of each name the screens use, per kind. `html` names are sent
// inline and kept in S3 by the API; a list never carries them.
export const KINDS = {
  scenario: {
    id: 'scenarioId',
    legacyId: 'scenarioId',
    names: {
      emailBody: 'emailBodyHtml',
      CoverImageID: 'coverImageId',
      trainingId: 'trainingPathId',
    },
    html: ['emailBody', 'browserPageHtml'],
    date: 'CreatedOn',
  },
  landingPage: {
    id: 'landingPageId',
    legacyId: 'LandingPageID',
    names: {
      LandingPageID: 'landingPageId',
      LandingPageName: 'landingPageName',
      LandingPageDescription: 'description',
      LandingPageContent: 'landingPageHtml',
      CoverImageID: 'coverImageId',
    },
    html: ['LandingPageContent'],
    date: 'CreatedDate',
  },
};

// Today's names that are annotations or ownership marks, never sent.
const NEVER_SENT = new Set([
  'ownership', 'isShared', 'replaces', 'publishedAt', 'sharedAt', 'sharedBy', 'deletedAt',
  'CreatedOn', 'CreatedDate', 'createdBy', 'actor', 'viewer', 'status', 'draftOwner', 'version',
  'createdAt', 'modifiedAt', 'modifiedBy', 'copyOf', 'revisionOf', 'revisionOfVersion', 'activeStep',
  'emailBodyKey', 'browserPageKey', 'landingPageKey', 'previewImageUrl',
]);

/** "11-Dec-26", the date the scenario screens show (CreatedOn). */
function shortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const month = d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  return `${d.getUTCDate()}-${month}-${String(d.getUTCFullYear()).slice(-2)}`;
}

/** "11/12/2026 09:30 AM", the date the landing page screens show (CreatedDate). */
function longDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const h = d.getUTCHours() % 12 || 12;
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(h)}:${pad(d.getUTCMinutes())} ${d.getUTCHours() < 12 ? 'AM' : 'PM'}`;
}

/**
 * What the viewer may do with a V3 row, in today's words (scenarioOwnership.js):
 * a published system row is a template; the viewer's own published row is
 * theirs and shared; someone else's published row is shared; a draft (only
 * ever the viewer's own) is theirs, or their pending changes to the record
 * it revises.
 */
export function ownershipOfV3(row, viewer) {
  if (row?.status === V3_DRAFT) {
    return row.revisionOf ? { ownership: 'myRevision', isShared: false, replaces: String(row.revisionOf) }
      : { ownership: 'mine', isShared: false, replaces: null };
  }
  if (!row?.createdBy || isSystemAuthor(row.createdBy)) return { ownership: 'template', isShared: false, replaces: null };
  if (identity(row.createdBy) === identity(viewer)) return { ownership: 'mine', isShared: true, replaces: null };
  return { ownership: 'shared', isShared: true, replaces: null };
}

/** A V3 row in the shape the screens use (today's names, ownership annotated). */
export function fromV3(kind, row, viewer) {
  if (!row) return row;
  const spec = KINDS[kind];
  const back = Object.fromEntries(Object.entries(spec.names).map(([legacy, v3]) => [v3, legacy]));
  const out = {};
  for (const [k, v] of Object.entries(row)) out[back[k] || k] = v;
  out[spec.legacyId] = row[spec.id];
  if (isSystemAuthor(out.createdBy)) delete out.createdBy;
  out[spec.date] = (spec.date === 'CreatedOn' ? shortDate : longDate)(row.createdAt);
  if (row.status === V3_PUBLISHED) out.sharedAt = row.modifiedAt;
  return { ...out, ...ownershipOfV3(row, viewer) };
}

/**
 * The edits saved onto a fresh copy: an empty HTML field there comes from a
 * list row (V3 lists carry no HTML), so it is left out rather than sent as
 * "clear the copy's page".
 */
export function withoutEmptyHtml(kind, body) {
  const html = new Set(KINDS[kind].html.map((name) => KINDS[kind].names[name] || name));
  return Object.fromEntries(Object.entries(body).filter(([k, v]) => !(html.has(k) && (v == null || v === ''))));
}

/** A screen's fields as a V3 request body: V3 names, nothing the API owns. */
export function toV3(kind, fields) {
  const spec = KINDS[kind];
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (NEVER_SENT.has(k) || k === spec.legacyId || k === spec.id) continue;
    out[spec.names[k] || k] = v;
  }
  return out;
}

/**
 * The viewer's list, as today's `GET ...?viewer=` gave it: published records
 * and their own drafts, with a pending revision standing in for the record
 * it revises (for them alone). Deleted records never come back from the API.
 */
export function mergeLists(kind, published, drafts, viewer) {
  const rows = [...(drafts || []), ...(published || [])].map((row) => fromV3(kind, row, viewer));
  const revised = new Set(rows.filter((r) => r.ownership === 'myRevision').map((r) => r.replaces));
  const id = KINDS[kind].legacyId;
  // Oldest first, in ID order: a stable order like today's list (screens that
  // sort, sort it themselves). Not "drafts first", which today's API never did.
  return rows
    .filter((r) => r.ownership === 'myRevision' || !revised.has(String(r[id])))
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a[id]).localeCompare(String(b[id]), undefined, { numeric: true }));
}

/** Every page of a list: `fetchPage(next)` resolves to { data, next }. */
export async function allPages(fetchPage, { maxPages = 50 } = {}) {
  const rows = [];
  let next = null;
  for (let page = 0; page < maxPages; page += 1) {
    const answer = await fetchPage(next);
    rows.push(...(Array.isArray(answer?.data) ? answer.data : []));
    next = answer?.next || null;
    if (!next) return rows;
  }
  return rows;
}

/**
 * The version each record was last read or written at, so a save can name
 * it (the V3 API refuses a change without the version it was based on). One
 * per kind and record; a record not seen yet has none, and api.js reads it
 * first.
 */
export function createVersionBook() {
  const versions = new Map();
  const key = (kind, id) => `${kind}:${id}`;
  return {
    get: (kind, id) => versions.get(key(kind, id)),
    note(kind, row) {
      const id = row?.[KINDS[kind].id] ?? row?.[KINDS[kind].legacyId];
      if (id != null && Number.isFinite(Number(row?.version))) versions.set(key(kind, id), Number(row.version));
      return row;
    },
    forget: (kind, id) => versions.delete(key(kind, id)),
  };
}

/** The message a 409 shows: someone (or another tab) changed it first. */
export const CONFLICT_MESSAGE = 'Someone else changed this since you opened it. Reload to see the latest, then make your change again.';

/** A V3 409 as the error the screens show, with the current row (today's names) attached. */
export function conflictError(kind, error, viewer) {
  if (error?.status !== 409) return error;
  const out = new Error(CONFLICT_MESSAGE);
  out.status = 409;
  out.conflict = true;
  const current = error.payload?.error?.current;
  out.current = current ? fromV3(kind, current, viewer) : null;
  out.payload = error.payload;
  return out;
}
