/**
 * landingPreview — the picture of a landing page that the V3 catalogue shows
 * on its card, so the gallery never needs a page's HTML (V3 lists carry none,
 * decision D1). Drawn in this browser when the page is saved, uploaded into
 * the page's own folder (POST /landing-pages/{id}/preview-upload) and saved
 * on the page as previewImageKey; the API hands back a link to it
 * (previewImageUrl) with every list.
 *
 * The page is drawn in a hidden frame that runs nothing (no scripts), at its
 * own width, top of the page first, then scaled down to PREVIEW_WIDTH. Best
 * effort: a page whose pictures can't be read (another site's, without CORS)
 * gets no preview, and the card shows its name instead. It never stops a save.
 */
import { renderDocumentToJpeg, waitForFrameAssets } from './certificateExport.js';
import { previewLandingHtml } from './landingActions.js';

export const PREVIEW_WIDTH = 480;
// The card is 215 px high on a card about 340 px wide: the top of the page,
// in that shape.
export const PREVIEW_ASPECT = 0.625;
const DEFAULT_PAGE_WIDTH = 1280;
const LOAD_TIMEOUT_MS = 6000;

/** A canvas page's own width (data-page-width), else a desktop width. */
export function pageWidthOf(html) {
  const width = parseInt(/data-page-width="(\d+)"/.exec(String(html || ''))?.[1], 10);
  return width >= 320 && width <= 3840 ? width : DEFAULT_PAGE_WIDTH;
}

/** The frame's document: the page as a visitor sees it, without scripts. */
export function previewDocument(html) {
  const body = previewLandingHtml(String(html || '')).replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"/>' +
    '<style>html,body{margin:0;padding:0;overflow:hidden;background:#ffffff;}</style>' +
    `</head><body>${body}</body></html>`
  );
}

/**
 * The preview of `html` as a JPEG Blob, or null (nothing to draw, not in a
 * browser, or it could not be drawn).
 */
export async function renderLandingPreview(html, { width = PREVIEW_WIDTH, aspect = PREVIEW_ASPECT } = {}) {
  if (!String(html || '').trim() || typeof document === 'undefined') return null;
  const pageWidth = pageWidthOf(html);
  const pageHeight = Math.round(pageWidth * aspect);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('tabindex', '-1');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText =
    `position:fixed;left:-${pageWidth + 100}px;top:0;width:${pageWidth}px;height:${pageHeight}px;` +
    'opacity:0;pointer-events:none;border:0;';
  try {
    const loaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The page took too long to draw')), LOAD_TIMEOUT_MS);
      frame.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    frame.srcdoc = previewDocument(html);
    document.body.appendChild(frame);
    await loaded;
    const doc = frame.contentDocument;
    if (!doc) return null;
    await waitForFrameAssets(doc);
    const drawn = await renderDocumentToJpeg(doc, pageWidth, pageHeight, { scale: width / pageWidth, quality: 0.8 });
    return drawn ? new Blob([drawn.jpegBytes], { type: 'image/jpeg' }) : null;
  } catch {
    return null;
  } finally {
    frame.remove();
  }
}
