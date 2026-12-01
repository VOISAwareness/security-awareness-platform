/**
 * The deterministic cover URL (VITE_COVERS_BASE_URL in .env).
 *
 * A cover's address is built the same way on both sides -- reference-api from
 * COVER_BASE_URL, the app from this -- so a cover resolves without GET
 * /cover-images. These run under vitest rather than beside the other tests in
 * coverCatalogue.test.mjs, because only vitest gives the module an
 * import.meta.env to read the setting from.
 *
 * They guard the setting as much as the code: unset it and covers go back to
 * blanking whenever the catalogue read has not landed.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { coverImageUrl, forgetCovers, loadCovers } from './coverCatalogue.js';

const BASE = import.meta.env.VITE_COVERS_BASE_URL;

describe('the cover base URL', () => {
  beforeEach(() => forgetCovers());

  it('is configured', () => {
    expect(BASE, 'VITE_COVERS_BASE_URL must be set, or covers need the API').toBeTruthy();
    expect(BASE).toMatch(/\/covers$/);
  });

  it('resolves a cover before the catalogue has been read', () => {
    expect(coverImageUrl('CovImg-030.png')).toBe(`${BASE}/CovImg-030.png`);
  });

  it('resolves a cover the catalogue read did not return', async () => {
    // What a failed or stale GET /cover-images looks like to a card.
    await loadCovers({ client: { list: async () => [] } });
    expect(coverImageUrl('CovImg-050.png')).toBe(`${BASE}/CovImg-050.png`);
  });

  it('still refuses anything that is not a catalogue cover', () => {
    // The fallback builds a URL; it does not loosen what may become one.
    for (const value of ['evil.png', 'CovImg-1.png', 'CovImg-001', '../../uploads/list.csv']) {
      expect(coverImageUrl(value), value).toBe('');
    }
    expect(coverImageUrl('')).toBe('');
  });

  it('lets a catalogue entry win when there is one', async () => {
    const rows = [{ id: 'CovImg-001', title: 'Email Phishing', image: 'https://other.test/x/CovImg-001.png' }];
    await loadCovers({ client: { list: async () => rows } });
    expect(coverImageUrl('CovImg-001.png')).toBe('https://other.test/x/CovImg-001.png');
  });
});
