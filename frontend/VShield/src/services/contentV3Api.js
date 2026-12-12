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
 *  - a landing page saved with its HTML gets a new preview picture
 *    (landingPreview.js): drawn here, uploaded into the page's folder, and
 *    saved with the page, so the gallery shows it without the HTML. Best
 *    effort: a preview that can't be made never stops the save.
 *
 * `request(path, options)` is api.js's; `who()` returns { actor, role };
 * `preview` is { render(html) -> Blob | null, upload(signedPost, blob) }.
 */
import {
  allPages, conflictError, createVersionBook, fromV3, mergeLists, toV3, withoutEmptyHtml, KINDS,
} from './contentV3.js';

const PAGE = 200;

export function createContentV3Api({ request, who, preview = null }) {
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

    // A new preview picture for a landing page saved with its HTML ->
    // { previewImageKey } to save with it, or {} (no HTML, or no picture).
    async function previewFields(id, fields) {
      const html = fields?.LandingPageContent;
      if (kind !== 'landingPage' || !preview || !String(html || '').trim()) return {};
      try {
        const blob = await preview.render(html);
        if (!blob) return {};
        const signed = await request(withWho(`${idPath(id)}/preview-upload`), {
          method: 'POST',
          body: { contentType: blob.type || 'image/jpeg' },
        });
        await preview.upload(signed, blob);
        return { previewImageKey: signed.key };
      } catch {
        return {};
      }
    }

    async function list(arg) {
      const viewer = viewerOf(typeof arg === 'string' ? arg : arg?.viewer);
      const page = (status) => (next) =>
        request(withWho(base, { status, limit: PAGE, next }), { envelope: true });
      const [published, drafts] = await Promise.all([allPages(page()), allPages(page('DRAFT'))]);
      for (const row of [...published, ...drafts]) versions.note(kind, row);
      return mergeLists(kind, published, drafts, viewer);
    }

    // The HTML a save just sent, in the screens' names, laid over the save's
    // answer: the API answers with the row (object keys, no HTML), and screens
    // read the page they just saved from that answer (a landing page made
    // from a campaign or the scenario wizard is attached with its content).
    // Only what was sent; a copy's empty HTML from a list row was not sent.
    const sentHtml = (fields, { skipEmpty = false } = {}) =>
      Object.fromEntries(
        KINDS[kind].html
          .filter((name) => typeof fields?.[name] === 'string' && !(skipEmpty && fields[name] === ''))
          .map((name) => [name, fields[name]])
      );

    async function get(id) {
      return shaped(await request(withWho(idPath(id)), { fresh: true }));
    }

    async function create(item = {}) {
      const viewer = viewerOf(item.createdBy);
      return call(async () => {
        const from = item.copyOf ? { copyOf: item.copyOf } : item.revisionOf ? { revisionOf: item.revisionOf } : null;
        if (!from) {
          const row = await request(withWho(base), { method: 'POST', body: toV3(kind, item) });
          const picture = await previewFields(row[KINDS[kind].id], item);
          if (!Object.keys(picture).length) return { ...shaped(row, viewer), ...sentHtml(item) };
          return {
            ...shaped(await request(withWho(idPath(row[KINDS[kind].id])), {
              method: 'PUT',
              body: { ...picture, version: row.version },
            }), viewer),
            ...sentHtml(item),
          };
        }
        let row = await request(withWho(base), { method: 'POST', body: from });
        const edits = { ...withoutEmptyHtml(kind, toV3(kind, item)), ...(await previewFields(row[KINDS[kind].id], item)) };
        if (Object.keys(edits).length) {
          row = await request(withWho(idPath(row[KINDS[kind].id])), {
            method: 'PUT',
            body: { ...edits, version: row.version },
          });
        }
        return { ...shaped(row, viewer), ...sentHtml(item, { skipEmpty: true }) };
      }, viewer);
    }

    async function update(id, patch = {}, actor) {
      return call(async () => {
        const version = await versionOf(id);
        const picture = await previewFields(id, patch);
        const row = await request(withWho(idPath(id)), {
          method: 'PUT',
          body: { ...toV3(kind, patch), ...picture, version },
        });
        return { ...shaped(row, actor), ...sentHtml(patch) };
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
