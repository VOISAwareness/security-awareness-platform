/**
 * Certificate HTML resolution and deterministic PDF export helpers for Training LMS.
 *
 * Renders certificate templates with dynamic placeholders and generates a direct,
 * edge-to-edge horizontal (A4 landscape) `.pdf` download with zero margins and no
 * browser print headers/footers (URL or datetime). Falls back to isolated iframe
 * print only if direct canvas rasterization is blocked (e.g. non-CORS third-party
 * images).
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
const CSS_PX_TO_PT = 72 / 96; // 0.75 pt per CSS px so 100% PDF zoom matches CSS px
const MAX_PDF_WIDTH_PT = 630; // 840 CSS px at 100% PDF zoom (scroll-free on laptop/desktop screens)
const MAX_PDF_HEIGHT_PT = 396; // 528 CSS px at 100% PDF zoom
const PDF_CAPTURE_SCALE = 3;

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
 * Compute horizontal (landscape) PDF page dimensions in points (1pt = 1/72 in)
 * matching CSS pixels at 100% PDF viewer zoom (capped so the full certificate
 * fits on laptop/desktop screens at 100% scale without scrolling) with zero
 * white-space margins.
 */
export function computePdfPageDimensions(cardW, cardH) {
  const safeW = Number(cardW) > 0 ? Number(cardW) : 840;
  const safeH = Number(cardH) > 0 ? Number(cardH) : 504;
  const rawW = safeW * CSS_PX_TO_PT;
  const rawH = safeH * CSS_PX_TO_PT;

  if (safeW >= safeH) {
    const scale = Math.min(1, MAX_PDF_WIDTH_PT / rawW, MAX_PDF_HEIGHT_PT / rawH);
    return {
      widthPt: Number((rawW * scale).toFixed(2)),
      heightPt: Number((rawH * scale).toFixed(2)),
    };
  }

  return { widthPt: MAX_PDF_WIDTH_PT, heightPt: Number(((MAX_PDF_WIDTH_PT * 3) / 5).toFixed(2)) };
}

/**
 * Build a minimal, spec-compliant single-page PDF (Uint8Array) embedding a JPEG
 * full-bleed across the horizontal MediaBox with zero margins.
 */
export function buildPdfFromJpegBytes(jpegBytes, pixelWidth, pixelHeight, pageWidthPt, pageHeightPt) {
  if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length === 0) {
    throw new Error('JPEG image bytes are required to build PDF');
  }
  const wPx = Math.max(1, Math.round(pixelWidth));
  const hPx = Math.max(1, Math.round(pixelHeight));
  const wPt = Number(pageWidthPt).toFixed(2);
  const hPt = Number(pageHeightPt).toFixed(2);

  const encoder = new TextEncoder();
  const chunks = [];
  let byteLength = 0;

  const pushBytes = (bytes) => {
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushText = (text) => {
    pushBytes(encoder.encode(text));
  };

  // PDF 1.4 header + binary marker comment
  pushBytes(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets = [0];

  offsets.push(byteLength);
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteLength);
  pushText('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteLength);
  pushText(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  offsets.push(byteLength);
  pushText(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushText('\nendstream\nendobj\n');

  const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);
  offsets.push(byteLength);
  pushText(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushText('endstream\nendobj\n');

  const xrefOffset = byteLength;
  pushText(`xref\n0 ${offsets.length}\n`);
  pushText('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

/**
 * Prepare standalone capture HTML sized strictly to the certificate card dimensions
 * with zero outer padding, shadows, or rounded corners for clean PDF rasterization.
 */
export function buildCaptureCertificateHtml(renderedHtml, title = 'VShield-Certificate') {
  const safeTitle = escapeHtml(title);
  const { width: cardW, height: cardH } = parseCertificateDimensions(renderedHtml);
  const html = normalizeInlineBorders(String(renderedHtml || ''));
  const hasCardWrapper = /\b(?:cert-card|cert-container)\b/i.test(html);

  const captureCss = `
    <style data-vshield-capture>
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: ${cardW}px !important;
        height: ${cardH}px !important;
        background: #ffffff !important;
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
      }
      ${
        hasCardWrapper
          ? ''
          : `body > img {
        width: 100% !important;
        height: 100% !important;
        max-width: 100% !important;
        max-height: 100% !important;
        object-fit: contain !important;
        border-radius: 0 !important;
        box-shadow: none !important;
      }`
      }
    </style>
  `;

  if (/<\/head>/i.test(html)) {
    const withTitle = /<title[^>]*>[\s\S]*?<\/title>/i.test(html)
      ? html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      : html.replace(/<\/head>/i, `<title>${safeTitle}</title></head>`);
    return withTitle.replace(/<\/head>/i, `${captureCss}</head>`);
  }

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${safeTitle}</title>${captureCss}</head><body><div class='cert-card' style='width:${cardW}px;height:${cardH}px;position:relative;overflow:hidden;'>${html}</div></body></html>`;
}

/**
 * Inject print-exact A4 landscape @page rules and scale the certificate to
 * fill the page edge-to-edge without extra white space (fallback print path).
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
        @top-left { content: none !important; }
        @top-center { content: none !important; }
        @top-right { content: none !important; }
        @bottom-left { content: none !important; }
        @bottom-center { content: none !important; }
        @bottom-right { content: none !important; }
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

export const waitForFrameAssets = (doc, maxWaitMs = 4000) => {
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

const fetchAsDataUrl = async (rawUrl, cache, timeoutMs = 8000) => {
  const url = String(rawUrl || '').trim();
  if (!url || /^data:/i.test(url)) return url;
  if (cache.has(url)) return cache.get(url);

  const task = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const response = await fetch(url, {
        mode: 'cors',
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();

  cache.set(url, task);
  return task;
};

const replaceCssUrls = async (cssText, baseUri, cache) => {
  const text = String(cssText || '');
  const matches = [...text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)];
  if (!matches.length) return { css: text, ok: true };

  let out = text;
  for (const match of matches) {
    const rawRef = match[2].trim();
    if (!rawRef || /^data:/i.test(rawRef) || rawRef.startsWith('#')) continue;
    let absUrl = rawRef;
    try {
      absUrl = new URL(rawRef, baseUri).href;
    } catch {
      /* keep raw */
    }
    const dataUrl = await fetchAsDataUrl(absUrl, cache);
    if (!dataUrl) return { css: text, ok: false };
    out = out.split(match[0]).join(`url("${dataUrl}")`);
  }
  return { css: out, ok: true };
};

/** Inline external images and CSS url(...) references so SVG foreignObject stays self-contained. */
const inlineFrameAssets = async (doc) => {
  if (!doc || typeof fetch !== 'function' || typeof FileReader === 'undefined') return false;
  const cache = new Map();
  const rawBase = doc.baseURI;
  const baseUri =
    rawBase && !rawBase.startsWith('about:')
      ? rawBase
      : typeof window !== 'undefined'
        ? window.location.href
        : 'https://localhost/';

  for (const img of Array.from(doc.images || [])) {
    const src = img.getAttribute('src') || img.src || '';
    if (!src || /^data:/i.test(src)) continue;
    let absUrl = src;
    try {
      absUrl = new URL(src, baseUri).href;
    } catch {
      /* keep raw */
    }
    const dataUrl = await fetchAsDataUrl(absUrl, cache);
    if (!dataUrl) return false;
    img.removeAttribute('loading');
    img.setAttribute('src', dataUrl);
    if (typeof img.decode === 'function') {
      await img.decode().catch(() => {});
    }
  }

  for (const styleEl of Array.from(doc.querySelectorAll('style'))) {
    const cleaned = String(styleEl.textContent || '').replace(
      /@import\s+(?:url\([^)]*\)|['"][^'"]*['"])[^;]*;/gi,
      '',
    );
    const { css, ok } = await replaceCssUrls(cleaned, baseUri, cache);
    if (!ok) return false;
    styleEl.textContent = css;
  }

  for (const el of Array.from(doc.querySelectorAll('[style]'))) {
    const inlineStyle = el.getAttribute('style') || '';
    if (!/url\(/i.test(inlineStyle)) continue;
    const { css, ok } = await replaceCssUrls(inlineStyle, baseUri, cache);
    if (!ok) return false;
    el.setAttribute('style', css);
  }

  for (const svgImg of Array.from(doc.querySelectorAll('svg image'))) {
    const href = svgImg.getAttribute('href') || svgImg.getAttribute('xlink:href') || '';
    if (!href || /^data:/i.test(href) || href.startsWith('#')) continue;
    let absUrl = href;
    try {
      absUrl = new URL(href, baseUri).href;
    } catch {
      /* keep raw */
    }
    const dataUrl = await fetchAsDataUrl(absUrl, cache);
    if (!dataUrl) return false;
    svgImg.setAttribute('href', dataUrl);
    svgImg.removeAttribute('xlink:href');
  }

  return true;
};

const serializeFrameToSvgDataUrl = (doc, width, height) => {
  const xhtmlDoc = doc.implementation.createDocument('http://www.w3.org/1999/xhtml', 'html', null);
  const root = xhtmlDoc.documentElement;
  for (const attr of Array.from(doc.documentElement?.attributes || [])) {
    root.setAttribute(attr.name, attr.value);
  }
  if (doc.head) {
    const headClone = xhtmlDoc.importNode(doc.head, true);
    for (const s of Array.from(headClone.querySelectorAll('script, link[rel="stylesheet"]'))) {
      s.remove();
    }
    root.appendChild(headClone);
  }
  if (doc.body) {
    const bodyClone = xhtmlDoc.importNode(doc.body, true);
    for (const s of Array.from(bodyClone.querySelectorAll('script'))) {
      s.remove();
    }
    root.appendChild(bodyClone);
  }

  const xhtml = new XMLSerializer().serializeToString(root);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject>` +
    '</svg>';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

const dataUrlToUint8Array = (dataUrl) => {
  const base64 = String(dataUrl || '').split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
};

/**
 * A same-origin frame's document drawn into a JPEG (no library: SVG
 * foreignObject onto a canvas). `scale` is output pixels per CSS pixel and
 * `quality` the JPEG quality. -> { jpegBytes, pixelWidth, pixelHeight }, or
 * null when an image or style could not be inlined (a cross-origin asset).
 * Also used for landing page previews (landingPreview.js).
 */
export const renderDocumentToJpeg = async (doc, width, height, { scale = PDF_CAPTURE_SCALE, quality = 0.96 } = {}) => {
  const inlined = await inlineFrameAssets(doc);
  if (!inlined) return null;

  const svgDataUrl = serializeFrameToSvgDataUrl(doc, width, height);
  const svgImg = new Image();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SVG rasterization timed out')), 5000);
    svgImg.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    svgImg.onerror = (err) => {
      clearTimeout(timer);
      reject(err);
    };
    svgImg.src = svgDataUrl;
  });
  if (typeof svgImg.decode === 'function') {
    await svgImg.decode().catch(() => {});
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(svgImg, 0, 0, canvas.width, canvas.height);

  if (typeof canvas.toBlob === 'function') {
    const jpegBlob = await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality),
    );
    if (jpegBlob) {
      return {
        jpegBytes: new Uint8Array(await jpegBlob.arrayBuffer()),
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
      };
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (!dataUrl || !dataUrl.startsWith('data:image/jpeg')) return null;
  return {
    jpegBytes: dataUrlToUint8Array(dataUrl),
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
  };
};

const triggerPdfDownload = (pdfBytes, fileName) => {
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.pdf`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

const printViaHiddenIframe = (renderedHtml, fileName) =>
  new Promise((resolve) => {
    const { width: cardW, height: cardH } = parseCertificateDimensions(renderedHtml);
    const printableHtml = buildPrintableCertificateHtml(renderedHtml, fileName);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('tabindex', '-1');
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

/**
 * Export a certificate (record or rendered HTML) as a horizontal, zero-whitespace
 * PDF file directly in the browser (no URL/datetime print headers). Falls back to
 * isolated iframe print only if direct rasterization cannot inline a remote asset.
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
  const captureHtml = buildCaptureCertificateHtml(renderedHtml, fileName);

  return new Promise((resolve) => {
    const { width: cardW, height: cardH } = parseCertificateDimensions(renderedHtml);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('tabindex', '-1');
    iframe.setAttribute('sandbox', 'allow-same-origin');
    iframe.style.cssText =
      `position:fixed;right:0;bottom:0;width:${cardW}px;height:${cardH}px;` +
      'opacity:0;pointer-events:none;border:0;z-index:-1;';

    const cleanup = () => {
      iframe.remove();
    };

    iframe.addEventListener(
      'load',
      async () => {
        try {
          const frameWin = iframe.contentWindow;
          const frameDoc = iframe.contentDocument || frameWin?.document;
          await waitForFrameAssets(frameDoc);

          // For uploaded single-image certificates (CERT_IMAGE_PAGE), match landscape image ratio
          // so there is zero letterbox whitespace.
          let targetW = cardW;
          let targetH = cardH;
          const hasCardWrapper = /\b(?:cert-card|cert-container)\b/i.test(renderedHtml);
          if (!hasCardWrapper && frameDoc?.images?.length === 1) {
            const img = frameDoc.images[0];
            if (img.naturalWidth > 0 && img.naturalHeight > 0 && img.naturalWidth >= img.naturalHeight) {
              targetW = A4_LANDSCAPE_WIDTH_PX;
              targetH = Math.round((A4_LANDSCAPE_WIDTH_PX * img.naturalHeight) / img.naturalWidth);
              iframe.style.width = `${targetW}px`;
              iframe.style.height = `${targetH}px`;
              frameDoc.documentElement.style.setProperty('width', `${targetW}px`, 'important');
              frameDoc.documentElement.style.setProperty('height', `${targetH}px`, 'important');
              frameDoc.body.style.setProperty('width', `${targetW}px`, 'important');
              frameDoc.body.style.setProperty('height', `${targetH}px`, 'important');
            }
          }

          const rendered = await renderDocumentToJpeg(frameDoc, targetW, targetH);
          cleanup();

          if (rendered) {
            const { widthPt, heightPt } = computePdfPageDimensions(targetW, targetH);
            const pdfBytes = buildPdfFromJpegBytes(
              rendered.jpegBytes,
              rendered.pixelWidth,
              rendered.pixelHeight,
              widthPt,
              heightPt,
            );
            triggerPdfDownload(pdfBytes, fileName);
            resolve(true);
            return;
          }
        } catch {
          cleanup();
        }

        const printed = await printViaHiddenIframe(renderedHtml, fileName);
        resolve(printed);
      },
      { once: true },
    );

    iframe.srcdoc = captureHtml;
    document.body.appendChild(iframe);
  });
}
