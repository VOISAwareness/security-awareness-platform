/**
 * The ready-made scenario covers from the backend (GET /cover-images,
 * docs/database.md section 1.27).
 *
 * 50 stock images curated by a maintainer and served from CloudFront at
 * /covers/<CoverImageID>.png. The picker fetches the whole catalogue once and
 * searches it in the browser; the scenario editor needs the same list to show
 * a saved scenario's cover again when it is reopened for editing.
 *
 * Both share one read. There is no TTL: the catalogue only changes when
 * someone reseeds the bucket by hand, which a page that is already open will
 * never see anyway.
 */
import { api } from './api.js';

let cache = null;
let pending = null;

/**
 * The catalogue, read once and then shared. Callers at the same moment share
 * one request; `force` re-reads (a retry after a failure).
 */
export function loadCovers({ force = false, client = api.coverImages } = {}) {
  if (!force && cache) return Promise.resolve(cache);
  if (!pending) {
    pending = client
      .list({ fresh: force })
      .then((rows) => {
        cache = Array.isArray(rows) ? rows : [];
        return cache;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/**
 * The last catalogue read, for code outside React that cannot wait (the
 * editor's prefill). Empty before the first read finishes, which leaves a
 * stored cover shown by its own key rather than its catalogue name.
 */
export function coverSnapshot() {
  return cache || [];
}

/** Forget what was read (tests). */
export function forgetCovers() {
  cache = null;
  pending = null;
}
