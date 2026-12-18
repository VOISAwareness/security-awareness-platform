import { withScheduleInstants } from './calendarDates.js';
import { currentActor, currentRole } from './identity.js';
import { isV3 } from './contentV3.js';
import { createContentV3Api } from './contentV3Api.js';
import { afterWrite, cachedGet, readUrl } from './queryCache.js';
import { collectMembers, membersQuery } from './listMembers.js';

// Central API client for the VShield backend (AWS HTTP API).
// Base URL comes from VITE_API_BASE_URL; falls back to the POC endpoint so the
// app works out of the box in development.

const BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
  'https://1ldu4adn0l.execute-api.ap-south-1.amazonaws.com'
).replace(/\/$/, '');

// Uploads (recipient lists, covers, training media, packages) PUT straight
// to a presigned S3 URL. The bucket's CORS allows the localhost dev servers
// and GitHub Codespaces addresses (*.app.github.dev, infra/terraform/s3_cors.tf),
// so those and builds upload directly. Any other dev address (a tunnel) goes
// through the dev server's s3-upload proxy (vite.config.js) instead. Codespaces
// must not use that proxy: its port forwarding refuses large bodies (413), so
// a 90 MB course could never get through.
export function uploadTarget(url, { dev = Boolean(typeof import.meta !== 'undefined' && import.meta.env?.DEV), host = globalThis.location?.hostname || '' } = {}) {
  const corsAllowed = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.app.github.dev');
  return dev && !corsAllowed ? `/__s3-upload?url=${encodeURIComponent(url)}` : url;
}

// Reads go through one in-memory cache (services/queryCache.js): a page
// visited again, or several components reading the same path, cost no new
// request while the answer is fresh; `fresh: true` always reads. Any write
// marks every cached read stale, so the next read after a change is current.
// `keepalive` lets a request outlive the page (sent as it closes). Browsers
// refuse a keepalive body over 64 KB, so callers check the size first.
// `envelope: true` returns the whole answer ({ data, next, ... }), not just
// `data`; `read: true` is a POST that only reads (a lookup), so it does not
// mark the cached reads stale.
async function request(path, options = {}) {
  const { method = 'GET', fresh = false, read = false } = options;
  if (method === 'GET') return cachedGet(path, () => send(path, options), { fresh });
  if (read) return send(path, options);
  try {
    return await send(path, options);
  } finally {
    // even a failed write may have changed something (a timeout after saving)
    afterWrite();
  }
}

async function send(path, { method = 'GET', body, keepalive = false, envelope = false } = {}) {
  const res = await fetch(`${BASE_URL}${method === 'GET' ? readUrl(path) : path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    ...(keepalive ? { keepalive: true } : {}),
  });

  // 204 No Content (e.g. DELETE) has no body.
  if (res.status === 204) return null;

  let payload;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    // Two error shapes are in play: the newer `{ error: { message } }` envelope
    // and the original Lambdas' flat `{ message, problems: [...] }`. Read both so
    // validation failures surface their reasons instead of "Request failed (400)".
    const message =
      payload?.error?.message ||
      payload?.message ||
      `Request failed (${res.status})`;
    const error = new Error(message);
    error.status = res.status;
    error.problems = payload?.problems || payload?.error?.problems || [];
    error.payload = payload;
    throw error;
  }
  // Endpoints wrap results as { data, ... }; return the data.
  return envelope ? payload : (payload?.data ?? payload);
}

// Like request(), but keeps the envelope's `result` beside `data` (a POST).
async function fetchWithResult(path, body) {
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } finally {
    afterWrite();
  }
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(payload?.error?.message || payload?.message || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return { data: payload?.data ?? null, result: payload?.result ?? null };
}

// The origin this app is served from (e.g. https://vshield.example.com), or
// nothing outside a browser.
const appOrigin = () =>
  typeof window !== 'undefined' && /^https?:$/.test(window.location?.protocol || '')
    ? window.location.origin
    : '';

const withAppBase = (fields) => {
  const origin = appOrigin();
  return origin && fields && typeof fields === 'object' ? { ...fields, appBaseUrl: origin } : fields;
};

/** GET /training/report's path: the filters and page, and the signed-in role (the server checks it). */
export function trainingReportPath({ q = '', dept = 'All', status = 'All', page = 0, size = 10, role = currentRole() } = {}) {
  return `/training/report?q=${encodeURIComponent(q)}&dept=${encodeURIComponent(dept)}&status=${encodeURIComponent(status)}&page=${page}&size=${size}&role=${encodeURIComponent(role)}`;
}

// How often, and for how long, an upload checks its list (recipient-ingest).
const LIST_CHECK_MS = 2000;
const LIST_WAIT_MS = 20 * 60 * 1000;

/** Wait for a list to be READY (its row), or throw when it FAILED or takes too long. */
export async function waitForList(id, { onProgress, read = (x) => api.userLists.get(x), pause = (ms) => new Promise((r) => { setTimeout(r, ms); }), every = LIST_CHECK_MS, limit = LIST_WAIT_MS } = {}) {
  for (let waited = 0; waited <= limit; waited += every) {
    const list = await read(id);
    if (list?.status === 'READY') return list;
    if (list?.status === 'FAILED') throw new Error(list.error || 'The list could not be processed.');
    onProgress?.(list);
    await pause(every);
  }
  throw new Error('The list is still being processed; check the User DLs page in a few minutes.');
}

// A landing page's preview picture to S3 with the presigned POST the API gave
// (the file goes last in an S3 form).
async function postPreview(signed, blob) {
  const form = new FormData();
  Object.entries(signed.fields || {}).forEach(([k, v]) => form.append(k, v));
  form.append('file', blob, 'preview.jpg');
  const res = await fetch(uploadTarget(signed.url), { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Preview upload failed (${res.status})`);
}

// Scenarios and landing pages on the V3 API (contentV3Api.js), when the app is
// built with VITE_CONTENT_MODEL=v3: the same methods, so the screens are
// unchanged. Off by default: today's API below.
export const contentV3 = isV3()
  ? createContentV3Api({
      request,
      who: () => ({ actor: currentActor(), role: currentRole() }),
      // loaded on the first save that needs it, not with every page
      preview: { render: (html) => import('./landingPreview.js').then((m) => m.renderLandingPreview(html)), upload: postPreview },
    })
  : null;

export const api = {
  senderIdentities: {
    list: () => request('/sender-identities'),
    create: (item) => request('/sender-identities', { method: 'POST', body: item }),
    update: (id, patch) =>
      request(`/sender-identities/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }),
    remove: (id) =>
      request(`/sender-identities/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    // Ask SES to email the address its verification link again.
    sendVerification: (id) =>
      request(`/sender-identities/${encodeURIComponent(id)}/verify`, { method: 'POST' }),
  },
  // Read-only reference data (used by later screens).
  // The people directory (services/people.js). `fresh` skips the 5-minute
  // memory cache (a retry); `forRole` is the login picker's list: who can
  // sign in with one role, with just their profile.
  users: {
    // One page of the directory, A to Z by name: { data: [people], next }.
    // `q` matches name, email or department; `role` is the login picker's;
    // `next` is the previous page's token (null after the last page).
    page: ({ q = '', role = '', limit = 50, next = null } = {}) => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (q) params.set('q', q);
      if (role) params.set('role', role);
      if (next) params.set('next', next);
      return request(`/users?${params}`, { envelope: true });
    },
    // The people with these emails (at most 200 per call); unknown emails are left out.
    lookup: (emails) => request('/users/lookup', { method: 'POST', body: { emails }, read: true }),
  },
  // Ownership (scenarioOwnership.js): `viewer` asks for what that person may
  // see, each row annotated with its `ownership`; `actor` says who is changing
  // a row. Both are client-asserted until sign-in exists (identity.js), so they
  // keep honest users apart but are not a security boundary.
  scenarios: {
    list: ({ viewer } = {}) =>
      request(`/scenarios${viewer ? `?viewer=${encodeURIComponent(viewer)}` : ''}`),
    get: (id) => request(`/scenarios/${encodeURIComponent(id)}`),
    // A copy or revision carries createdBy and copyOf / revisionOf.
    create: (item) => request('/scenarios', { method: 'POST', body: item }),
    update: (id, patch, actor) =>
      request(`/scenarios/${encodeURIComponent(id)}`, { method: 'PUT', body: { ...patch, actor } }),
    remove: (id, actor) =>
      request(`/scenarios/${encodeURIComponent(id)}?actor=${encodeURIComponent(actor || '')}`, {
        method: 'DELETE',
      }),
    // The creator shares their draft with everyone, or puts their unpublished
    // changes (a revision's id) onto their published scenario.
    publish: (id, actor) =>
      request(`/scenarios/${encodeURIComponent(id)}/publish`, { method: 'POST', body: { actor } }),

    // Presign, then PUT the image straight to S3. Returns the key to store as
    // CoverImageID; the API hands back a presigned GET for it on later reads.
    async uploadCover({ scenarioId, file }) {
      const presign = await request('/scenarios/cover-upload', {
        method: 'POST',
        body: { scenarioId, fileName: file.name, contentType: file.type },
      });
      const put = await fetch(uploadTarget(presign.uploadUrl), {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!put.ok) throw new Error(`Cover upload failed (${put.status})`);
      return presign.coverImageKey;
    },
  },
  // The scenario editor's unpublished drafts, per person (`owner`, the
  // client-asserted email as for `viewer` / `actor`). list() is summaries for
  // the Drafts tab; get() one whole draft. save() body:
  // { owner, baseRev, saveId, draft: { version, savedAt, activeTab, formData, edit? }, summary };
  // a 409 DRAFT_CONFLICT error carries `payload.error.current`. See
  // scenarioDraftSync.js.
  scenarioDrafts: {
    list: (owner) => request(`/scenario-drafts?owner=${encodeURIComponent(owner || '')}`),
    get: (id, owner) =>
      request(`/scenario-drafts/${encodeURIComponent(id)}?owner=${encodeURIComponent(owner || '')}`),
    save: (id, body, { keepalive = false } = {}) =>
      request(`/scenario-drafts/${encodeURIComponent(id)}`, { method: 'PUT', body, keepalive }),
    remove: (id, owner) =>
      request(`/scenario-drafts/${encodeURIComponent(id)}?owner=${encodeURIComponent(owner || '')}`, {
        method: 'DELETE',
      }),
  },
  // The ready-made scenario covers (docs/database.md 1.27). The API answers
  // in the canonical camelCase/PascalCase shape; the picker and the scenario
  // mapper have always worked in { id, title, image }, so the names are
  // reconciled here rather than in the Lambda (AGENTS.md section 7).
  //
  // `image` is a permanent CloudFront URL, and catalogueCoverName() takes its
  // last segment as the key a scenario row stores, exactly as it did for the
  // bundled catalogue's paths. So what gets written to CoverImageID is
  // unchanged: CovImg-001.png.
  coverImages: {
    async list({ fresh = false } = {}) {
      const rows = await request('/cover-images', { fresh });
      return (Array.isArray(rows) ? rows : []).map((row) => ({
        id: row.CoverImageID,
        title: row.CoverImageName || row.CoverImageID,
        image: row.url,
        tags: String(row.CoverImageTags || '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      }));
    },
  },
  // Landing pages follow the scenario rules (reference-api): with a viewer,
  // list() is the templates, their own pages (drafts too) and everyone's
  // published pages; update / publish / remove act as `actor`, and only a
  // page's creator may. A published page is changed through a revision
  // (create({ revisionOf })), a template through a copy (create({ copyOf })).
  landingPages: {
    list: (viewer) =>
      request(viewer ? `/landing-pages?viewer=${encodeURIComponent(viewer)}` : '/landing-pages'),
    create: (item) => request('/landing-pages', { method: 'POST', body: item }),
    update: (id, patch, actor) =>
      request(`/landing-pages/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: actor ? { ...patch, actor } : patch,
      }),
    publish: (id, actor) =>
      request(`/landing-pages/${encodeURIComponent(id)}/publish`, { method: 'POST', body: { actor } }),
    remove: (id, actor) =>
      request(
        `/landing-pages/${encodeURIComponent(id)}${actor ? `?actor=${encodeURIComponent(actor)}` : ''}`,
        { method: 'DELETE' }
      ),
  },
  // The landing page designer's drafts, as scenarioDrafts (same server table,
  // ids "LD-"); see landingPageDrafts.js.
  landingPageDrafts: {
    list: (owner) => request(`/landing-page-drafts?owner=${encodeURIComponent(owner || '')}`),
    get: (id, owner) =>
      request(`/landing-page-drafts/${encodeURIComponent(id)}?owner=${encodeURIComponent(owner || '')}`),
    save: (id, body, { keepalive = false } = {}) =>
      request(`/landing-page-drafts/${encodeURIComponent(id)}`, { method: 'PUT', body, keepalive }),
    remove: (id, owner) =>
      request(`/landing-page-drafts/${encodeURIComponent(id)}?owner=${encodeURIComponent(owner || '')}`, {
        method: 'DELETE',
      }),
  },
  userLists: {
    list: () => request('/user-lists'),
    // A list's members, page after page (services/listMembers.js): all of
    // them, or the first `max` (enough for rates beside a big list).
    members: (id, { max } = {}) =>
      collectMembers(
        (page) => request(`/user-lists/${encodeURIComponent(id)}/members?${membersQuery(page)}`, { envelope: true }),
        max,
      ),
    // One page: { data, next } (pass `next` back as `after` for the next one),
    // optionally searched by address or name (`q`).
    membersPage: (id, { size, after, q } = {}) =>
      request(`/user-lists/${encodeURIComponent(id)}/members?${membersQuery({ size, after, q })}`, { envelope: true }),
    update: (id, patch) =>
      request(`/user-lists/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }),
    remove: (id) =>
      request(`/user-lists/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // One list's row, read afresh: its status while recipient-ingest takes it.
    get: (id) => request(`/user-lists/${encodeURIComponent(id)}`, { fresh: true }),

    // Option A upload: presign -> PUT the file straight to S3 -> start the
    // ingest, then wait until the list is READY (a large list takes minutes,
    // in pieces on the server). `listId` is optional; passing it replaces an
    // existing list in place. `onProgress(list)` hears each check while it
    // waits; a FAILED list throws its reason.
    async upload({ name, description, file, listId, onProgress, wait = waitForList }) {
      const presign = await request('/user-lists/bulk-upload', {
        method: 'POST',
        body: { name, description, fileName: file.name, listId },
      });
      const put = await fetch(uploadTarget(presign.uploadUrl), {
        method: 'PUT',
        headers: { 'Content-Type': 'text/csv' },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload to storage failed (${put.status})`);
      const started = await request(`/user-lists/${encodeURIComponent(presign.listId)}/ingest`, {
        method: 'POST',
      });
      if (started?.status === 'READY') return started; // an older API that waited
      return wait(presign.listId, { onProgress });
    },
  },
  gamificationRules: {
    list: () => request('/gamification-rules'),
    // The rules and their `version` ({ data, count, version }): the Gamification
    // Engine sends the version back with a change, so it never overwrites one
    // someone else saved meanwhile (409 RULES_CHANGED, with the rules as they are).
    listWithVersion: () => request('/gamification-rules?view=edit', { envelope: true, fresh: true }),
    // eventOperation is the rule's name, e.g. "Clicked". actor is recorded as
    // ModifiedBy so the Gamification Engine shows who changed it last.
    update: (eventOperation, points, actor, version) =>
      request(`/gamification-rules/${encodeURIComponent(eventOperation)}`, {
        method: 'PUT',
        body: { PointsAssigned: points, ModifiedBy: actor, ...(version != null ? { version } : {}) },
        envelope: true,
      }),
  },
  // Insights' sources (insights-api), for the roles with the Analytics page;
  // `role` is client-asserted until sign-in exists. services/insightsData.js
  // reads it.
  insights: {
    get: (role) => request(`/insights?role=${encodeURIComponent(role || '')}`),
    // The Leaderboard's campaign boards and Big Picture (services/leaderboardData.js).
    board: (role, viewer) => request(`/insights/board?role=${encodeURIComponent(role || '')}&viewer=${encodeURIComponent(viewer || '')}`),
    // My Campaigns: every sent campaign, and one campaign's board ranked on
    // the server (podium, one page, the viewer's row and the one above).
    // `pts` the live rules [Reported, Clicked, Compromised]; `dept` the viewer's.
    campaigns: (role, viewer, { campaign = '', page = 0, size = 7, pts = [], dept = '' } = {}) => request(
      `/insights/campaigns?role=${encodeURIComponent(role || '')}&viewer=${encodeURIComponent(viewer || '')}&campaign=${encodeURIComponent(campaign || '')}&page=${page}&size=${size}&pts=${pts.join(',')}&dept=${encodeURIComponent(dept || '')}`,
    ),
    // The Big Picture worked out on the server (no people in it), for the
    // organisation over `days` or one `campaign`, by the live rules `pts`.
    picture: (role, { campaign = '', days = 30, pts = [] } = {}) => request(
      `/insights/picture?role=${encodeURIComponent(role || '')}&campaign=${encodeURIComponent(campaign || '')}&days=${days}&pts=${pts.join(',')}`,
    ),
    // One page of the Big Picture's people (admins): the People list's
    // `view` ({ show, dept, level, lure, q, sort }), or a `finding`'s people.
    picturePeople: (role, { campaign = '', days = 30, pts = [], view = {}, finding = '', page = 0, size = 8 } = {}) => request(
      `/insights/picture/people?role=${encodeURIComponent(role || '')}&campaign=${encodeURIComponent(campaign || '')}&days=${days}&pts=${pts.join(',')}&view=${encodeURIComponent(JSON.stringify(view))}&finding=${encodeURIComponent(finding || '')}&page=${page}&size=${size}`,
    ),
    // One page of the people behind a figure: `f` the list's filters
    // (services/insightsPeople.js peopleFor's), `q` a name or department.
    people: (role, { f = {}, q = '', page = 0, size = 8 } = {}) => request(
      `/insights/people?role=${encodeURIComponent(role || '')}&f=${encodeURIComponent(JSON.stringify(f))}&q=${encodeURIComponent(q)}&page=${page}&size=${size}`,
    ),
  },
  // Insights' targets as an admin set them (reference-api, settings table).
  // `version` is the one read, so a change made since is refused (409);
  // `role` is client-asserted, like the leaderboard's, until sign-in exists.
  insightsTargets: {
    get: () => request('/insights-targets'),
    save: ({ targets, version, role, actor }) =>
      request('/insights-targets', { method: 'PUT', body: { targets, version, role, modifiedBy: actor } }),
  },
  // Levels and points: reference-api reads the points ledger the
  // points-engine Lambda writes. `viewer` is client-asserted, like elsewhere.
  points: {
    standing: (viewer) => request(`/standing?viewer=${encodeURIComponent(viewer || '')}`),
    levels: () => request('/levels'),
    // The whole global board, ranked. `role` lets an Admin see levels below
    // zero; like `viewer`, it is not a security boundary until sign-in exists.
    // with { page, size }: one page of the board, ranked on the server
    // (podium, the page, the viewer's row and the one above, departments)
    leaderboard: (viewer, role, { page = 0, size } = {}) =>
      request(
        `/leaderboard?viewer=${encodeURIComponent(viewer || '')}${role ? `&role=${encodeURIComponent(role)}` : ''}${size ? `&page=${page}&size=${size}` : ''}`,
      ),
  },
  // The Training screen's content. `kind` is paths | videos | quizzes |
  // certificates; save() upserts the whole row under its ID, as the screen
  // numbers them (TP-00001, ...).
  training: {
    paths: () => request('/training/paths'),
    videos: () => request('/training/videos'),
    // Quiz answers come back only for the roles that edit quizzes (`role` is
    // client-asserted until sign-in exists); learners get the questions.
    quizzes: (role) => request(`/training/quizzes${role ? `?role=${encodeURIComponent(role)}` : ''}`),
    certificates: () => request('/training/certificates'),
    save: (kind, id, row) =>
      request(`/training/${kind}/${encodeURIComponent(id)}`, { method: 'PUT', body: row }),
    remove: (kind, id) =>
      request(`/training/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    // A video or certificate image: presign, PUT it straight to S3, and
    // return the key to save on the row (TrainingVideoKey / CertificateImageKey).
    async uploadMedia(file) {
      const presign = await request('/training/media/upload', {
        method: 'POST',
        body: { fileName: file.name, contentType: file.type },
      });
      const put = await fetch(uploadTarget(presign.uploadUrl), {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload to storage failed (${put.status})`);
      return presign.mediaKey;
    },
  },
  // SCORM / HTML5 packages: the zip goes straight to S3 through a presigned
  // PUT, then the row is saved; listing gives each a presigned GET (PackageURL).
  trainingPackages: {
    // `fresh`: the server's latest (polled while packages are being unpacked)
    list: ({ fresh = false } = {}) => request('/training/packages', { fresh }),
    async upload({ file, fields }) {
      const presign = await request('/training/packages/upload', {
        method: 'POST',
        body: { fileName: file.name },
      });
      const put = await fetch(uploadTarget(presign.uploadUrl), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/zip' },
        body: file,
      });
      if (!put.ok) throw new Error(`Package upload failed (${put.status})`);
      return request('/training/packages', {
        method: 'POST',
        body: { ...fields, PackageKey: presign.packageKey },
      });
    },
    remove: (id) => request(`/training/packages/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    // Unpack it again on the server (after it failed): the row, PENDING.
    extract: (id) => request(`/training/packages/${encodeURIComponent(id)}/extract`, { method: 'POST' }),
  },
  // My Training: the viewer's assignments, taking a path, a watched video and
  // a quiz (scored by the server). `viewer` is client-asserted, as elsewhere.
  myTraining: {
    list: (viewer) => request(`/my-training?viewer=${encodeURIComponent(viewer || '')}`),
    enrol: (viewer, TrainingPathID) =>
      request('/my-training/enrol', { method: 'POST', body: { viewer, TrainingPathID } }),
    progress: (viewer, TrainingPathID, videoId) =>
      request('/my-training/progress', { method: 'POST', body: { viewer, TrainingPathID, videoId } }),
    // One answer: the server keeps the first one given for each question in
    // an attempt and says whether it was right.
    check: (viewer, TrainingPathID, questionId, option) =>
      request('/my-training/check', { method: 'POST', body: { viewer, TrainingPathID, questionId, option } }),
    // Score the attempt from the checked answers; the answer carries `result`.
    quiz: (viewer, TrainingPathID) => fetchWithResult('/my-training/quiz', { viewer, TrainingPathID }),
    // A package path: what the course reported (services/scormRuntime.js
    // summary); the answer carries `result` ({passed, score}).
    package: (viewer, TrainingPathID, report) =>
      fetchWithResult('/my-training/package', { viewer, TrainingPathID, ...report }),
    // The Training report, worked out on the server: KPIs and departments over
    // everyone, and one page of the records the filters leave.
    report: (query = {}) => request(trainingReportPath(query)),
  },
  // Announcements: TEMPLATE rows (the gallery) and ROLLOUT rows (one sending
  // of a template). `actor` is client-asserted, as elsewhere.
  announcements: {
    list: (kind) => request(`/announcements${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`),
    // The id the next template (ANC-001) and roll-out (ANR-001) will get:
    // { TEMPLATE, ROLLOUT }. Its own query string, so it is never the list's cache.
    nextIds: () =>
      request('/announcements?kind=ROLLOUT&nextIds=1', { envelope: true, fresh: true }).then((p) => p?.nextIds || {}),
    // A roll-out also says how it is submitted: submit 'approve' (publish) or 'request'.
    create: (fields) => request('/announcements', { method: 'POST', body: fields }),
    update: (id, fields) =>
      request(`/announcements/${encodeURIComponent(id)}`, { method: 'PUT', body: fields }),
    // `role` lets an Admin or Campaign Manager delete anyone's (not a sent roll-out).
    remove: (id, actor, role) =>
      request(`/announcements/${encodeURIComponent(id)}?actor=${encodeURIComponent(actor || '')}&role=${encodeURIComponent(role || '')}`, { method: 'DELETE' }),
    // Who a roll-out reached, read it and finished its training (its creator, an Admin or a Campaign Manager).
    outcome: (id, actor, role) =>
      request(`/announcements/${encodeURIComponent(id)}/outcome?actor=${encodeURIComponent(actor || '')}&role=${encodeURIComponent(role || '')}`),
    // Stops an approved roll-out that has not ended: its creator, an Admin or a Campaign Manager.
    cancel: (id, actor, reason, role) =>
      request(`/announcements/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: { actor, reason, role },
      }),
    // `role`: only an Admin or a Campaign Manager decides (never on their own).
    decide: (id, actor, decision, comments, role) =>
      request(`/announcements/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        body: { actor, decision, comments, role },
      }),
  },
  // Pictures for emails and browser pages. The API signs a form that lets the
  // browser post one picture (PNG, JPEG, GIF or WebP, up to 2 MB) straight to
  // S3; CloudFront then serves it for good at the `url` returned here, which
  // is what the email or page uses. `file` is a File or a Blob.
  media: {
    async uploadImage(file, fileName = file?.name || 'picture') {
      const signed = await request('/media/images/upload', {
        method: 'POST',
        body: { fileName, contentType: file.type },
      });
      const form = new FormData();
      Object.entries(signed.fields || {}).forEach(([k, v]) => form.append(k, v));
      form.append('file', file, fileName); // the file goes last in an S3 form
      const res = await fetch(uploadTarget(signed.uploadUrl), { method: 'POST', body: form });
      if (!res.ok) {
        throw new Error(
          res.status === 400 && file.size > (signed.maxBytes || Infinity)
            ? 'The picture is larger than 2 MB.'
            : `Picture upload failed (${res.status})`,
        );
      }
      return signed.url;
    },
  },

  campaignsCatalog: { list: () => request('/campaigns-catalog') },

  // The bell in the top bar (services/notifications.js). `role` is
  // client-asserted, as elsewhere, until sign-in exists.
  notifications: {
    list: (viewer, role) =>
      request(`/notifications?viewer=${encodeURIComponent(viewer || '')}&role=${encodeURIComponent(role || '')}`, { fresh: true }),
    // ids: the notifications read; 'all' marks every one read
    read: (viewer, ids) => request('/notifications/read', { method: 'POST', body: { viewer, ids } }),
  },

  campaigns: {
    // status is the backend enum: DRAFT | PENDING_APPROVAL | APPROVED |
    // REJECTED | SENDING | SENT | FAILED
    list: (status) =>
      request(`/campaigns${status ? `?status=${encodeURIComponent(status)}` : ''}`),
    // The list without each campaign's email and landing page HTML (most of
    // its bytes): every campaign list uses it; a pop-up that shows a
    // campaign's email reads that one campaign (campaignEmail.js).
    summary: (status) =>
      request(`/campaigns?view=summary${status ? `&status=${encodeURIComponent(status)}` : ''}`),
    // {campaignId: counts} for up to 50 campaigns in one read (Home).
    tallies: (ids) => request(`/campaigns/tallies?ids=${(ids || []).map(encodeURIComponent).join(',')}`),
    get: (id) => request(`/campaigns/${encodeURIComponent(id)}`),
    // Every write of a start / end time also sends it as a UTC instant and the
    // zone it was picked in (calendarDates.withScheduleInstants), which is what
    // the scheduler sends on.
    // Each write also stamps the app's origin (appBaseUrl), so the tracking
    // page a phished person lands on can link back to My Training here.
    create: (fields) => request('/campaigns', { method: 'POST', body: withAppBase(withScheduleInstants(fields)) }),
    update: (id, patch) =>
      request(`/campaigns/${encodeURIComponent(id)}`, { method: 'PUT', body: withAppBase(withScheduleInstants(patch)) }),
    remove: (id) =>
      request(`/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // Workflow transitions are owned by the approval Lambda.
    submit: (id, actor, comments) =>
      request(`/campaigns/${encodeURIComponent(id)}/submit`, {
        method: 'POST',
        body: { actor, comments },
      }),
    // pointsVersion: the campaign's points as the approver saw them; if they
    // changed since, the approval is refused (409 POINTS_CHANGED).
    approve: (id, actor, comments, { pointsVersion } = {}) =>
      request(`/campaigns/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        body: { actor, comments, ...(pointsVersion != null ? { pointsVersion } : {}) },
      }),
    // The campaign's own points (services/campaignPoints.js): its creator, an
    // Admin or a Campaign Manager, until it is approved or rejected, against
    // the pointsVersion they read (409 POINTS_CHANGED with the points as they are).
    setPoints: (id, { points, pointsVersion, actor, role }) =>
      request(`/campaigns/${encodeURIComponent(id)}/points`, {
        method: 'PUT',
        body: { points, pointsVersion, actor, role },
      }),
    // `notify: true` is "reject with notification": `comments` becomes the
    // message asking the creator for changes, and is then required.
    reject: (id, actor, comments, { notify = false } = {}) =>
      request(`/campaigns/${encodeURIComponent(id)}/reject`, {
        method: 'POST',
        body: { actor, comments, notify },
      }),
    // Creator only: pulls a pending request back to DRAFT (e.g. to reschedule).
    withdraw: (id, actor, comments) =>
      request(`/campaigns/${encodeURIComponent(id)}/withdraw`, {
        method: 'POST',
        body: { actor, comments },
      }),
    // Trigger the send for an APPROVED campaign. The email-sender Lambda owns
    // the APPROVED -> SENDING -> SENT transition and, in the SES sandbox,
    // delivers only to its configured verified recipient — never the campaign's
    // real audience. `actor` is recorded for audit; the body is otherwise
    // ignored by the Lambda.
    send: (id, actor) =>
      request(`/campaigns/${encodeURIComponent(id)}/send`, {
        method: 'POST',
        body: { actor },
      }),
    // One row per recipient: who opened, clicked, gave details, reported and
    // was trained (campaigns-api; no tracking tokens).
    results: (id) => request(`/campaigns/${encodeURIComponent(id)}/results`),
    // A campaign waiting for approval or for its start -> CANCELLED; a reason
    // is required. Reinvoke puts a cancelled one back to DRAFT.
    cancel: (id, actor, reason) =>
      request(`/campaigns/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: { actor, reason },
      }),
    // `schedule` is { startTime, endTime } as the date & time picker gives
    // them (UK time); the instants go with them (withScheduleInstants).
    reinvoke: (id, actor, schedule) =>
      request(`/campaigns/${encodeURIComponent(id)}/reinvoke`, {
        method: 'POST',
        body: { actor, ...(schedule ? withScheduleInstants(schedule) : {}) },
      }),
    // A scheduled campaign off the schedule (APPROVED -> ON_HOLD), before it
    // starts; resume puts it back (-> APPROVED) with new dates.
    hold: (id, actor, reason) =>
      request(`/campaigns/${encodeURIComponent(id)}/hold`, {
        method: 'POST',
        body: { actor, ...(reason ? { reason } : {}) },
      }),
    resume: (id, actor, schedule) =>
      request(`/campaigns/${encodeURIComponent(id)}/resume`, {
        method: 'POST',
        body: { actor, ...withScheduleInstants(schedule) },
      }),
  },
};

// V3: the scenario and landing page calls (cover uploads stay as they are).
if (contentV3) {
  Object.assign(api.scenarios, contentV3.scenarios);
  Object.assign(api.landingPages, contentV3.landingPages);
}

export { BASE_URL };
