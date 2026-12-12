/**
 * The scenario and landing page calls of api.js, on the V3 API (contentV3.js
 * has the names and rules). Same methods and arguments as today's, so the
 * screens call them unchanged; api.js picks this one when the app is built
 * with VITE_CONTENT_MODEL=v3.
 *
 * What differs underneath:
 *  - list() reads every page of the published records and the viewer's own
 *    drafts (two lists in V3, one today). Rows carry no HTML: open one with
 *    get() for that.
 *  - every change names the version it is based on. The version of each
 *    record read or written is kept (createVersionBook), and one not seen yet
 *    is read first. A 409 becomes an error with `conflict: true`, the "reload"
 *    message and the current row.
 *  - create({ copyOf }) and create({ revisionOf }) make the draft from the
 *    record, then save the screen's edits onto it, as today's single call did.
 *  - who is calling: the sign-in token where there is one; until then the API
 *    accepts the picked profile (actor and role) in the sandbox only.
 *
 * `request(path, options)` is api.js's; `who()` returns { actor, role }.
 */
import { allPages, conflictError, createVersionBook, fromV3, mergeLists, toV3, KINDS } from './contentV3.js';

const PAGE = 200;

export function createContentV3Api({ request, who }) {
  const versions = createVersionBook();

  const withWho = (path, extra = {}) => {
    const { actor, role } = who();
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v != null && v !== '') params.set(k, String(v));
    if (actor) params.set('actor', actor);
    if (role) params.set('role', role);
    const query = params.toString();
    return query ? `${path}?${query}` : path;
  };

  const viewerOf = (viewer) => viewer || who().actor;

  function kindApi(kind, base) {
    const idPath = (id) => `${base}/${encodeURIComponent(id)}`;

    async function call(fn, viewer) {
      try {
        return await fn();
      } catch (error) {
        throw conflictError(kind, error, viewerOf(viewer));
      }
    }

    const shaped = (row, viewer) => fromV3(kind, versions.note(kind, row), viewerOf(viewer));

    async function versionOf(id) {
      const known = versions.get(kind, id);
      if (known != null) return known;
      const row = await request(withWho(idPath(id)), { fresh: true });
      versions.note(kind, row);
      return Number(row?.version);
    }

    async function list(arg) {
      const viewer = viewerOf(typeof arg === 'string' ? arg : arg?.viewer);
      const page = (status) => (next) =>
        request(withWho(base, { status, limit: PAGE, next }), { envelope: true });
      const [published, drafts] = await Promise.all([allPages(page()), allPages(page('DRAFT'))]);
      for (const row of [...published, ...drafts]) versions.note(kind, row);
      return mergeLists(kind, published, drafts, viewer);
    }

    async function get(id) {
      return shaped(await request(withWho(idPath(id)), { fresh: true }));
    }

    async function create(item = {}) {
      const viewer = viewerOf(item.createdBy);
      return call(async () => {
        const from = item.copyOf ? { copyOf: item.copyOf } : item.revisionOf ? { revisionOf: item.revisionOf } : null;
        if (!from) {
          return shaped(await request(withWho(base), { method: 'POST', body: toV3(kind, item) }), viewer);
        }
        let row = await request(withWho(base), { method: 'POST', body: from });
        const edits = toV3(kind, item);
        if (Object.keys(edits).length) {
          row = await request(withWho(idPath(row[KINDS[kind].id])), {
            method: 'PUT',
            body: { ...edits, version: row.version },
          });
        }
        return shaped(row, viewer);
      }, viewer);
    }

    async function update(id, patch = {}, actor) {
      return call(async () => {
        const version = await versionOf(id);
        const row = await request(withWho(idPath(id)), { method: 'PUT', body: { ...toV3(kind, patch), version } });
        return shaped(row, actor);
      }, actor);
    }

    async function publish(id, actor) {
      return call(async () => {
        const version = await versionOf(id);
        const row = await request(withWho(`${idPath(id)}/publish`), { method: 'POST', body: { version } });
        // Publishing a revision answers with the record it revised; the
        // revision itself is gone.
        if (String(row?.[KINDS[kind].id]) !== String(id)) versions.forget(kind, id);
        return shaped(row, actor);
      }, actor);
    }

    async function remove(id, actor) {
      return call(async () => {
        const version = await versionOf(id);
        const row = await request(withWho(idPath(id), { version }), { method: 'DELETE' });
        versions.forget(kind, id);
        return row ? fromV3(kind, row, viewerOf(actor)) : null;
      }, actor);
    }

    return { list, get, create, update, publish, remove };
  }

  return {
    scenarios: kindApi('scenario', '/scenarios'),
    landingPages: kindApi('landingPage', '/landing-pages'),
    versions,
  };
}
