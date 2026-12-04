/**
 * Pure helpers for the Training LMS Certificate canvas editor.
 *
 * Keeps the certificate's 840x504 (5:3 horizontal rectangle) dimensions
 * consistent across the canvas editor, thumbnail cards, viewer modals,
 * and PDF exports. The full 840x504 area is editable with no built-in
 * frame border.
 */

import { ITEM_CLASS, PAGE_CLASS } from './canvasLayout.js';

export const CERT_OUTER_WIDTH = 840;
export const CERT_OUTER_HEIGHT = 504;
export const CERT_BORDER_WIDTH = 0;
export const CERT_INNER_WIDTH = CERT_OUTER_WIDTH;
export const CERT_INNER_HEIGHT = CERT_OUTER_HEIGHT;

export const CERT_FX_PARAMETERS = [
  { label: 'Recipient Name', code: '{{userName}}', desc: 'Target user full name' },
  { label: 'Completion Date', code: '{{completionDate}}', desc: 'Award timestamp' },
  { label: 'Certificate ID', code: '{{certificateId}}', desc: 'Unique cert identifier' },
  { label: 'Learning Path Name', code: '{{trainingPathName}}', desc: 'Curriculum title' },
];

export const CERT_PREVIEW_SAMPLE = {
  userName: 'Alex Morgan',
  trainingPathName: 'Anti-Phishing & Social Engineering Remediation',
  completionDate: '18-Sep-2026',
  certificateId: 'TC-10432',
};

export const DEFAULT_CERT_PAGE_HTML = `<div class="${PAGE_CLASS}" data-page-width="${CERT_INNER_WIDTH}" data-min-height="${CERT_INNER_HEIGHT}" style="position:relative;width:${CERT_INNER_WIDTH}px;height:${CERT_INNER_HEIGHT}px;margin:0px auto;overflow:hidden;box-sizing:border-box;">
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Directorate Header" style="position:absolute;left:70px;top:46px;width:700px;height:auto;z-index:1;box-sizing:border-box;margin:0px;text-align:center;font-family:'Segoe UI', Arial, sans-serif;">
    <p style="margin:0;font-size:11px;font-weight:800;letter-spacing:2px;color:#e60000;text-transform:uppercase;">Vodafone Information Security Directorate</p>
  </div>
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Certificate Title" style="position:absolute;left:70px;top:84px;width:700px;height:auto;z-index:2;box-sizing:border-box;margin:0px;text-align:center;font-family:'Segoe UI', Arial, sans-serif;color:#1e293b;">
    <h1 style="margin:0;font-size:30px;font-weight:900;line-height:1.2;">Certificate of Achievement</h1>
  </div>
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Presented To" style="position:absolute;left:120px;top:144px;width:600px;height:auto;z-index:3;box-sizing:border-box;margin:0px;text-align:center;font-family:'Segoe UI', Arial, sans-serif;">
    <p style="margin:0;font-size:13px;color:#64748b;">This credential is proudly presented to</p>
  </div>
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Recipient Name" style="position:absolute;left:180px;top:180px;width:480px;height:auto;z-index:4;box-sizing:border-box;margin:0px;text-align:center;font-family:'Segoe UI', Arial, sans-serif;border-bottom:2px solid #e2e8f0;padding:0 16px 6px 16px;">
    <p style="margin:0;font-size:30px;font-weight:900;color:#e60000;"><span class="vshield-fx">{{userName}}</span></p>
  </div>
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Achievement Details" style="position:absolute;left:140px;top:254px;width:560px;height:auto;z-index:5;box-sizing:border-box;margin:0px;text-align:center;font-family:'Segoe UI', Arial, sans-serif;">
    <p style="margin:0;font-size:12.5px;line-height:1.65;color:#334155;">For successfully completing the interactive threat simulation curriculum <strong><span class="vshield-fx">{{trainingPathName}}</span></strong>, demonstrating exemplary proficiency in spotting phishing lures, social engineering triggers, and upholding corporate cyber resilience.</p>
  </div>
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Completion Date" style="position:absolute;left:76px;top:426px;width:240px;height:auto;z-index:6;box-sizing:border-box;margin:0px;text-align:left;font-family:'Segoe UI', Arial, sans-serif;">
    <p style="margin:0;font-size:11px;color:#64748b;">Issued on: <strong style="color:#1e293b;"><span class="vshield-fx">{{completionDate}}</span></strong></p>
  </div>
  <div class="${ITEM_CLASS}" data-type="text" data-item-name="Certificate ID" style="position:absolute;left:524px;top:426px;width:240px;height:auto;z-index:7;box-sizing:border-box;margin:0px;text-align:right;font-family:'Segoe UI', Arial, sans-serif;">
    <p style="margin:0;font-size:11px;color:#64748b;">Certificate ID: <strong style="color:#1e293b;"><span class="vshield-fx">{{certificateId}}</span></strong></p>
  </div>
</div>`;

const safeCssColor = (value, fallback) => {
  const s = String(value || '').trim();
  if (!s || /[<>{};]/.test(s)) return fallback;
  return s;
};

const safeCssUrl = (value) => {
  const s = String(value || '').trim();
  if (!s || /['"<>\\)]/.test(s) || /^(?:javascript|vbscript|data:text\/html):/i.test(s)) return '';
  return s;
};

/**
 * Extract the inner body HTML and card styling (bgColor, bgImage)
 * from a saved Certificate(html) document or an HTML fragment.
 */
export function parseCertificateHtml(raw) {
  const src = String(raw || '').trim();
  if (!src) {
    return { bodyHtml: '', bgColor: '#ffffff', bgImage: '' };
  }

  // Extract styles scoped to .cert-card / .cert-container first so body's #0f172a
  // backdrop does not override the certificate card's background color.
  const cardRuleMatch =
    src.match(/\.cert-card\s*\{([^}]*)\}/i) ||
    src.match(/\.cert-container\s*\{([^}]*)\}/i);
  const styleSource = cardRuleMatch ? cardRuleMatch[1] : src;

  const bgColorMatch = styleSource.match(/background-color:\s*([^;'"}\s)]+)/i);
  const bgImageMatch =
    styleSource.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/i) ||
    styleSource.match(/background:\s*[^;]*url\(['"]?([^'")]+)['"]?\)/i);

  const bgColor = bgColorMatch ? bgColorMatch[1].trim() : '#ffffff';
  const bgImage = bgImageMatch ? bgImageMatch[1].trim() : '';

  let bodyContent = src;
  const bodyMatch = src.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (bodyMatch) {
    bodyContent = bodyMatch[1].trim();
  }

  // Strip the outer .cert-card / .cert-container wrapper if it wraps the body.
  const openWrapper = bodyContent.match(
    /^<div\b[^>]*class\s*=\s*(?:'[^']*\b(?:cert-card|cert-container)\b[^']*'|"[^"]*\b(?:cert-card|cert-container)\b[^"]*")[^>]*>/i,
  );
  if (openWrapper && /<\/div>\s*$/i.test(bodyContent)) {
    const inlineCardStyle = openWrapper[0].match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const inlineCss = inlineCardStyle ? (inlineCardStyle[1] ?? inlineCardStyle[2] ?? '') : '';
    const inlineBg = inlineCss.match(/background-color:\s*([^;'"}\s)]+)/i);
    const inlineImg = inlineCss.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);

    bodyContent = bodyContent
      .slice(openWrapper[0].length)
      .replace(/<\/div>\s*$/i, '')
      .trim();

    return {
      bodyHtml: bodyContent,
      bgColor: inlineBg ? inlineBg[1].trim() : bgColor,
      bgImage: inlineImg ? inlineImg[1].trim() : bgImage,
    };
  }

  return { bodyHtml: bodyContent, bgColor, bgImage };
}

/**
 * Read the outer card width and height from a saved certificate HTML document
 * (supporting 840x504 horizontal certs as well as legacy 842x595 and 800x500 certs).
 */
export function parseCertificateDimensions(raw) {
  const src = String(raw || '');
  const cardRuleMatch =
    src.match(/\.cert-card\s*\{([^}]*)\}/i) ||
    src.match(/\.cert-container\s*\{([^}]*)\}/i);
  const styleSource = cardRuleMatch ? cardRuleMatch[1] : '';
  const wMatch = styleSource.match(/(?:^|;|\s)width:\s*(\d+(?:\.\d+)?)px/i);
  const hMatch = styleSource.match(/(?:^|;|\s)height:\s*(\d+(?:\.\d+)?)px/i);
  const width = wMatch ? Number(wMatch[1]) : CERT_OUTER_WIDTH;
  const height = hMatch ? Number(hMatch[1]) : CERT_OUTER_HEIGHT;
  if (width > 0 && height > 0) {
    return { width, height };
  }
  return { width: CERT_OUTER_WIDTH, height: CERT_OUTER_HEIGHT };
}

/** Strip editor-only attributes from canvas HTML before saving or previewing. */
export function stripEditorAttributes(html) {
  return String(html || '').replace(
    /\s+(?:contenteditable|spellcheck)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    '',
  );
}

/**
 * Ensure elements with inline border-width/border-color also declare an explicit
 * border-style so borders stay visible outside Tailwind's preflight reset
 * (e.g. inside preview iframes and PDF exports).
 */
export function normalizeInlineBorders(html) {
  return String(html || '').replace(/\bstyle\s*=\s*(["'])([\s\S]*?)\1/gi, (full, quote, styleText) => {
    const hasBorderColor = /(?:^|;)\s*border-color\s*:/i.test(styleText);
    const hasNonZeroWidth =
      /(?:^|;)\s*border-width\s*:/i.test(styleText) &&
      !/(?:^|;)\s*border-width\s*:\s*0(?:px|em|rem|%)?\s*(?:;|$)/i.test(styleText);
    const hasBorderShorthand = /(?:^|;)\s*border\s*:/i.test(styleText);
    const hasBorderStyle = /(?:^|;)\s*border-style\s*:/i.test(styleText);

    if ((!hasBorderColor && !hasNonZeroWidth) || hasBorderStyle || hasBorderShorthand) {
      return full;
    }

    const trimmed = styleText.trim();
    const sep = trimmed && !trimmed.endsWith(';') ? ';' : '';
    const extraWidth = !/(?:^|;)\s*border-width\s*:/i.test(styleText) ? 'border-width:2px;' : '';
    return `style=${quote}${trimmed}${sep}border-style:solid;${extraWidth}${quote}`;
  });
}

/**
 * Wrap the certificate canvas HTML into the standard 840x504 .cert-card document
 * expected by CertificateThumbnail, CertificateViewerModal, and PathwaySequencePlayerModal.
 */
export function buildCertificateHtml({
  bodyHtml = '',
  bgColor = '#ffffff',
  bgImage = '',
} = {}) {
  const cleanBody = normalizeInlineBorders(stripEditorAttributes(bodyHtml));
  const safeBg = safeCssColor(bgColor, '#ffffff');
  const safeBgUrl = safeCssUrl(bgImage);
  const bgImageCss = safeBgUrl
    ? `background-image:url('${safeBgUrl}');background-size:cover;background-position:center;`
    : '';

  return (
    `<!DOCTYPE html><html><head><meta charset='UTF-8'><style>` +
    `*,*::before,*::after{box-sizing:border-box;}` +
    `body{margin:0;padding:0;background:#0f172a;display:flex;align-items:center;justify-content:center;height:100vh;font-family:'Segoe UI',Helvetica,Arial,sans-serif;}` +
    `.cert-card{width:${CERT_OUTER_WIDTH}px;height:${CERT_OUTER_HEIGHT}px;box-sizing:border-box;position:relative;background-color:${safeBg};${bgImageCss}border:none;overflow:hidden;}` +
    `.cert-card .${PAGE_CLASS}{width:100%!important;height:100%!important;margin:0!important;}` +
    `.${PAGE_CLASS} [data-hidden="true"]{display:none!important;}` +
    `</style></head><body><div class='cert-card'>${cleanBody}</div></body></html>`
  );
}

/**
 * Validate and normalise a user-entered link URL for certificates.
 * Returns '' for empty input, null for unsafe schemes (javascript:, vbscript:, data:text/html),
 * or a normalised URL string.
 */
export function normalizeLinkUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(?:javascript|vbscript|data)\s*:/i.test(trimmed)) return null;
  if (/^(?:https?:\/\/|mailto:|tel:|\/|#|\{\{)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Keep an item inside the fixed 840x504 certificate page bounds on both axes.
 */
export function clampToCertificate(
  rect,
  pageWidth = CERT_INNER_WIDTH,
  pageHeight = CERT_INNER_HEIGHT,
) {
  const width = Math.min(rect.width, pageWidth);
  const maxTop = Math.max(0, pageHeight - Math.min(rect.height, pageHeight));
  return {
    ...rect,
    width,
    left: Math.max(0, Math.min(pageWidth - width, rect.left)),
    top: Math.max(0, Math.min(maxTop, rect.top)),
  };
}

/**
 * Scale the certificate frame to fit the available editor viewport
 * while preserving its 5:3 horizontal rectangle aspect ratio.
 */
export function fitCertificateScale(
  availableWidth,
  availableHeight,
  {
    fullScreen = false,
    outerWidth = CERT_OUTER_WIDTH,
    outerHeight = CERT_OUTER_HEIGHT,
    minScale = 0.35,
  } = {},
) {
  if (!(availableWidth > 0)) return 1;
  const scaleW = availableWidth / outerWidth;
  if (!fullScreen) return Math.max(minScale, Math.min(1, scaleW));
  if (!(availableHeight > 0)) return Math.max(minScale, Math.min(1, scaleW));
  const scaleH = availableHeight / outerHeight;
  return Math.max(minScale, Math.min(1, scaleW, scaleH));
}

/**
 * Render a preview document with certificate placeholders replaced by sample values
 * and editor-only editing marks removed.
 */
export function previewCertificateHtml(fullHtml, sample = CERT_PREVIEW_SAMPLE) {
  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return normalizeInlineBorders(stripEditorAttributes(fullHtml))
    .replace(/\{\{\s*userName\s*\}\}/g, esc(sample.userName))
    .replace(/\{\{\s*trainingPathName\s*\}\}/g, esc(sample.trainingPathName))
    .replace(/\{\{\s*completionDate\s*\}\}/g, esc(sample.completionDate))
    .replace(/\{\{\s*certificateId\s*\}\}/g, esc(sample.certificateId))
    .replace(/cursor\s*:\s*move/gi, 'cursor:default');
}
