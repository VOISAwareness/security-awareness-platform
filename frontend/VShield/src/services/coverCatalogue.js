/**
 * The ready-made scenario covers from the backend (GET /cover-images,
 * docs/database.md section 1.27).
 *
 * This is the single source of truth for cover images across the app. Every
 * cover a row carries — `CoverImageID` on a scenario, `announcementCoverImageID`
 * on an announcement — is a catalogue file name like `CovImg-001.png`, and
 * coverImageUrl() turns it into the CloudFront URL the browser loads.
 *
 * It used to be resolved against images bundled in the app, of which only five
 * existed, so any cover past CovImg-005 showed a broken image. Nothing is
 * bundled now: the catalogue is the only place covers come from.
 *
 * The picker, the scenario gallery, the campaign wizard and the announcement
 * gallery share one read. There is no TTL: the catalogue only changes when
 * someone reseeds the bucket by hand, which a page already open will not see.
 */
import { useEffect, useState } from 'react';

import { api } from './api.js';

/** A catalogue cover's file name, the form stored on a row. */
const CATALOGUE_FILE = /^CovImg-\d{3}\.png$/;

// Where covers live, so one can be resolved without the catalogue (.env sets
// it to the same /covers base reference-api builds its URLs from). A catalogue
// entry still wins when there is one; this answers before the first read and
// when GET /cover-images fails, which would otherwise blank every cover.
// Leave it unset only where that URL cannot be reached.
const COVERS_BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_COVERS_BASE_URL) ||
  ''
).replace(/\/+$/, '');

let cache = null;
let pending = null;
const listeners = new Set();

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
        listeners.forEach((fn) => fn(cache));
        return cache;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/** The last catalogue read, for code outside React. Empty before the first. */
export function coverSnapshot() {
  return cache || [];
}

/** Forget what was read (tests). */
export function forgetCovers() {
  cache = null;
  pending = null;
}

/**
 * The URL to load a cover from, for anything that shows one.
 *
 * Takes what a row stores (`CovImg-001.png`), a full URL (an uploaded cover,
 * which the API hands back as a presigned link), or a bucket key. Returns ''
 * when there is nothing to show, which every caller already treats as "draw
 * the placeholder".
 *
 * A catalogue cover resolves to the entry's own URL once the catalogue has
 * been read — so call useCovers() (or loadCovers()) on any screen that shows
 * covers, or they stay blank until something else reads it.
 */
export function coverImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  // An uploaded cover arrives as a presigned URL; pass it straight through.
  if (/^https?:\/\//i.test(raw)) return raw;

  // Tolerate a full bucket key as well as a bare file name.
  const file = raw.split('/').pop();
  if (!CATALOGUE_FILE.test(file)) return '';

  const entry = coverSnapshot().find((cover) => String(cover?.image || '').endsWith(`/${file}`));
  if (entry?.image) return entry.image;

  return COVERS_BASE_URL ? `${COVERS_BASE_URL}/${file}` : '';
}

/**
 * The catalogue in React, for screens that show covers. Returns the entries
 * and re-renders once they arrive, so coverImageUrl() resolves.
 */
export function useCovers() {
  const [covers, setCovers] = useState(() => coverSnapshot());

  useEffect(() => {
    let active = true;
    const onChange = (rows) => {
      if (active) setCovers(rows);
    };
    listeners.add(onChange);
    loadCovers()
      .then(onChange)
      .catch((error) => {
        console.error('Could not load the cover catalogue', error);
      });
    return () => {
      active = false;
      listeners.delete(onChange);
    };
  }, []);

  return covers;
}
