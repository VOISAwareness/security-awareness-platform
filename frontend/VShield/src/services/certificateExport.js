/**
 * Certificate HTML resolution and PDF export helpers for Training LMS.
 *
 * Renders certificate templates with dynamic placeholders and triggers a clean
 * landscape-sized print-to-PDF export using an isolated hidden iframe so custom
 * HTML, CSS, SVG, and S3/CloudFront images preserve full fidelity without
 * requiring third-party PDF libraries or CORS canvas readback.
 */

import { nowInAppZone } from '../shared/dateTime.js';
import {
  DEFAULT_CERT_PAGE_HTML,
  buildCertificateHtml,
  normalizeInlineBorders,
  parseCertificateDimensions,
  stripEditorAttributes,
} from './certificateLayout.js';

const A4_LANDSCAPE_WIDTH_PX = 1122.52;
const A4_LANDSCAPE_HEIGHT_PX = 793.7;

const DEFAULT_USER_NAME = 'Abhay H S';
const DEFAULT_PATH_NAME = 'Anti-Phishing & Social Engineering Remediation';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Format a certificate completion date in the app's canonical UK zone (DD-MMM-YYYY). */
export function formatCertificateDate(date = nowInAppZone()) {
  const valid = date instanceof Date && !Number.isNaN(date.getTime()) ? date : nowInAppZone();
  return valid
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .replace(/ /g, '-');
}

/** Resolve the recipient display name from UserTypeContext or stored active session. */
export function resolveCertificateUserName(contextUser) {
  if (contextUser?.UserName) return contextUser.UserName;
  if (typeof localStorage !== 'undefined') {
    try {
      for (const key of ['voisshield_active_user', 'voisshield_current_user']) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.UserName) return parsed.UserName;
        }
      }
    } catch {
      /* ignore malformed storage */
    }
  }
  return DEFAULT_USER_NAME;
}

/** Build a filesystem-safe base filename (without extension) for an exported certificate PDF. */
export function sanitizeCertificateFilename(name, id) {
  const cleanName = String(name || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_');
  const cleanId = String(id || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_');

  if (cleanName && cleanId) return `${cleanName}-${cleanId}`;
  return cleanName || cleanId || 'VShield-Certificate';
}

/**
 * Resolve a certificate record or raw HTML string into standalone HTML with all
 * template variables replaced and editor-only attributes stripped.
 */
export function resolveCertificateHtml(
  certificateOrHtml,
  {
    userName = DEFAULT_USER_NAME,
    trainingPathName = DEFAULT_PATH_NAME,
    completionDate = formatCertificateDate(),
    certificateId,
  } = {},
) {
  const isString = typeof certificateOrHtml === 'string';
  const rawHtml = isString
    ? certificateOrHtml
    : certificateOrHtml?.['Certificate(html)'] || '';
  const resolvedId =
    certificateId ??
    (isString ? 'TC-10432' : certificateOrHtml?.TrainingCertificateID || 'TC-10432');

  const baseHtml = String(rawHtml).trim()
    ? rawHtml
    : buildCertificateHtml({ bodyHtml: DEFAULT_CERT_PAGE_HTML });

  return normalizeInlineBorders(stripEditorAttributes(baseHtml))
    .replace(/\{\{\s*userName\s*\}\}/g, escapeHtml(userName || DEFAULT_USER_NAME))
    .replace(/\{\{\s*trainingPathName\s*\}\}/g, escapeHtml(trainingPathName || DEFAULT_PATH_NAME))
    .replace(/\{\{\s*completionDate\s*\}\}/g, escapeHtml(completionDate || formatCertificateDate()))
    .replace(/\{\{\s*certificateId\s*\}\}/g, escapeHtml(resolvedId))
    .replace(/cursor\s*:\s*move/gi, 'cursor:default');
}

/**
 * Inject print-exact A4 landscape @page rules and scale the certificate to
 * fill the page edge-to-edge without extra white space.
 */
export function buildPrintableCertificateHtml(renderedHtml, title = 'VShield-Certificate') {
  const safeTitle = escapeHtml(title);
  const { width: cardW, height: cardH } = parseCertificateDimensions(renderedHtml);
  const scaleX = A4_LANDSCAPE_WIDTH_PX / cardW;
  const scaleY = A4_LANDSCAPE_HEIGHT_PX / cardH;
  const isA4Ratio = Math.abs(cardW / cardH - A4_LANDSCAPE_WIDTH_PX / A4_LANDSCAPE_HEIGHT_PX) < 0.02;
  const transformCss = isA4Ratio
    ? `scale(${scaleX.toFixed(5)}, ${scaleY.toFixed(5)})`
    : `scale(${Math.min(scaleX, scaleY).toFixed(5)})`;

  const printCss = `
    <style data-vshield-print>
      @page {
        size: A4 landscape;
        margin: 0;
      }
      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        color-adjust: exact !important;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 297mm !important;
        height: 210mm !important;
        background: transparent !important;
        overflow: hidden !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .cert-card, .cert-container {
        margin: 0 !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        flex-shrink: 0 !important;
        transform: ${transformCss} !important;
        transform-origin: center center !important;
      }
    </style>
  `;

  const html = normalizeInlineBorders(String(renderedHtml || ''));
  if (/<\/head>/i.test(html)) {
    const withTitle = /<title[^>]*>[\s\S]*?<\/title>/i.test(html)
      ? html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      : html.replace(/<\/head>/i, `<title>${safeTitle}</title></head>`);
    return withTitle.replace(/<\/head>/i, `${printCss}</head>`);
  }

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${safeTitle}</title>${printCss}</head><body><div class='cert-card' style='width:${cardW}px;height:${cardH}px;position:relative;overflow:hidden;'>${html}</div></body></html>`;
}

const waitForFrameAssets = (doc, maxWaitMs = 1200) => {
  const waits = [];
  if (doc?.fonts?.ready) {
    waits.push(doc.fonts.ready.catch(() => {}));
  }
  const imgs = Array.from(doc?.images || []);
  for (const img of imgs) {
    if (!img.complete) {
      waits.push(
        new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
        }),
      );
    }
  }
  if (!waits.length) return Promise.resolve();
  return Promise.race([
    Promise.all(waits),
    new Promise((resolve) => setTimeout(resolve, maxWaitMs)),
  ]);
};

/**
 * Export a certificate (record or rendered HTML) as PDF using an isolated hidden
 * print iframe. Returns a Promise resolving to true when the print dialog opens.
 */
export function exportCertificateAsPdf(certificateOrHtml, options = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve(false);
  }

  const isObj = certificateOrHtml && typeof certificateOrHtml === 'object';
  const fileName =
    options.fileName ||
    sanitizeCertificateFilename(
      isObj ? certificateOrHtml.TrainingCertificateName : '',
      isObj ? certificateOrHtml.TrainingCertificateID : options.certificateId,
    );

  const renderedHtml = resolveCertificateHtml(certificateOrHtml, options);
  const printableHtml = buildPrintableCertificateHtml(renderedHtml, fileName);

  return new Promise((resolve) => {
    const { width: cardW, height: cardH } = parseCertificateDimensions(renderedHtml);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('tabindex', '-1');
    // Keep scripts disabled while permitting modal print() inside the frame.
    iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
    iframe.style.cssText =
      `position:fixed;right:0;bottom:0;width:${cardW}px;height:${cardH}px;` +
      'opacity:0;pointer-events:none;border:0;z-index:-1;';

    const previousTitle = document.title;
    let cleaned = false;
    let fallbackTimer = null;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('afterprint', cleanup);
      if (document.title !== previousTitle) {
        document.title = previousTitle;
      }
      iframe.remove();
    };

    iframe.addEventListener(
      'load',
      async () => {
        try {
          const frameWin = iframe.contentWindow;
          const frameDoc = iframe.contentDocument || frameWin?.document;
          await waitForFrameAssets(frameDoc);
          document.title = fileName;
          window.addEventListener('afterprint', cleanup, { once: true });
          frameWin?.addEventListener('afterprint', cleanup, { once: true });
          fallbackTimer = setTimeout(cleanup, 60000);
          frameWin?.focus();
          frameWin?.print();
          resolve(true);
        } catch {
          cleanup();
          resolve(false);
        }
      },
      { once: true },
    );

    iframe.srcdoc = printableHtml;
    document.body.appendChild(iframe);
  });
}
