import test from 'node:test';
import assert from 'node:assert/strict';

import { isLaidOut } from './canvasLayout.js';
import {
  CERT_BORDER_WIDTH,
  CERT_FX_PARAMETERS,
  CERT_INNER_HEIGHT,
  CERT_INNER_WIDTH,
  CERT_OUTER_HEIGHT,
  CERT_OUTER_WIDTH,
  DEFAULT_CERT_PAGE_HTML,
  buildCertificateHtml,
  clampToCertificate,
  fitCertificateScale,
  normalizeInlineBorders,
  normalizeLinkUrl,
  parseCertificateDimensions,
  parseCertificateHtml,
  previewCertificateHtml,
  stripEditorAttributes,
} from './certificateLayout.js';

test('default certificate layout is already a laid-out 840x504 horizontal rectangle page with no built-in border', () => {
  assert.equal(CERT_OUTER_WIDTH, 840);
  assert.equal(CERT_OUTER_HEIGHT, 504);
  assert.equal(CERT_BORDER_WIDTH, 0);
  assert.equal(CERT_INNER_WIDTH, 840);
  assert.equal(CERT_INNER_HEIGHT, 504);
  assert.ok(isLaidOut(DEFAULT_CERT_PAGE_HTML));
  assert.ok(DEFAULT_CERT_PAGE_HTML.includes(`data-page-width="${CERT_INNER_WIDTH}"`));
  assert.ok(DEFAULT_CERT_PAGE_HTML.includes(`data-min-height="${CERT_INNER_HEIGHT}"`));
  for (const fx of CERT_FX_PARAMETERS) {
    assert.ok(DEFAULT_CERT_PAGE_HTML.includes(fx.code), `missing ${fx.code}`);
  }
});

test('buildCertificateHtml and parseCertificateHtml round-trip styles and body without built-in border', () => {
  const full = buildCertificateHtml({
    bodyHtml: '<div class="vshield-page" contenteditable="true" spellcheck="false"><div class="vshield-canvas-item">Hi</div></div>',
    bgColor: '#fefce8',
    bgImage: 'https://cdn.example.com/media/bg.png',
  });

  assert.ok(full.includes(`width:${CERT_OUTER_WIDTH}px;height:${CERT_OUTER_HEIGHT}px`));
  assert.ok(full.includes('border:none;'));
  assert.ok(!full.includes('contenteditable'));
  assert.ok(!full.includes('spellcheck'));

  const parsed = parseCertificateHtml(full);
  assert.equal(parsed.bgColor, '#fefce8');
  assert.equal(parsed.bgImage, 'https://cdn.example.com/media/bg.png');
  assert.ok(isLaidOut(parsed.bodyHtml));
  assert.ok(parsed.bodyHtml.includes('<div class="vshield-canvas-item">Hi</div>'));
});

test('parseCertificateHtml and parseCertificateDimensions support legacy 800x500 .cert-card documents', () => {
  const legacy = `<!DOCTYPE html><html><head><style>body{background:#0f172a;}.cert-card{width:800px;height:500px;background-color:#ffffff;border:10px solid #e60000;}</style></head><body><div class='cert-card'><div><h1>Award</h1></div></div></body></html>`;
  const parsed = parseCertificateHtml(legacy);
  assert.equal(parsed.bgColor, '#ffffff');
  assert.equal(parsed.bgImage, '');
  assert.equal(parsed.bodyHtml, '<div><h1>Award</h1></div>');
  assert.deepEqual(parseCertificateDimensions(legacy), { width: 800, height: 500 });
  assert.deepEqual(parseCertificateDimensions(''), { width: 840, height: 504 });
});

test('normalizeInlineBorders ensures shapes with background + borderColor/borderWidth render borders without Tailwind reset', () => {
  const missingStyle = '<div style="background-color: #ffffff; border-width: 3px; border-color: #e60000;"></div>';
  const normalized = normalizeInlineBorders(missingStyle);
  assert.ok(normalized.includes('border-style:solid;'));

  const colorOnly = '<div style="background-color: #ffffff; border-color: #0f172a;"></div>';
  const normalizedColorOnly = normalizeInlineBorders(colorOnly);
  assert.ok(normalizedColorOnly.includes('border-style:solid;'));
  assert.ok(normalizedColorOnly.includes('border-width:2px;'));

  const zeroWidth = '<div style="border-width: 0px;"></div>';
  assert.equal(normalizeInlineBorders(zeroWidth), zeroWidth);

  const explicitNone = '<div style="border-style: none; border-color: #0f172a;"></div>';
  assert.equal(normalizeInlineBorders(explicitNone), explicitNone);
});

test('normalizeLinkUrl allows safe URLs, adds https when missing, and rejects scripts', () => {
  assert.equal(normalizeLinkUrl(''), '');
  assert.equal(normalizeLinkUrl('https://verify.example.com/cert/1'), 'https://verify.example.com/cert/1');
  assert.equal(normalizeLinkUrl('mailto:sec@example.com'), 'mailto:sec@example.com');
  assert.equal(normalizeLinkUrl('verify.example.com'), 'https://verify.example.com');
  assert.equal(normalizeLinkUrl('{{certificateId}}'), '{{certificateId}}');
  assert.equal(normalizeLinkUrl('javascript:alert(1)'), null);
  assert.equal(normalizeLinkUrl('vbscript:msgbox(1)'), null);
  assert.equal(normalizeLinkUrl('data:text/html,<script>1</script>'), null);
});

test('clampToCertificate keeps items inside 840x504 bounds on both axes', () => {
  assert.deepEqual(
    clampToCertificate({ left: 800, top: 470, width: 100, height: 60 }),
    { left: 740, top: 444, width: 100, height: 60 },
  );
  assert.deepEqual(
    clampToCertificate({ left: -20, top: -15, width: 960, height: 50 }),
    { left: 0, top: 0, width: 840, height: 50 },
  );
});

test('fitCertificateScale preserves 840x504 aspect ratio in inline and fullscreen modes', () => {
  assert.equal(fitCertificateScale(420, 200, { fullScreen: false }), 0.5);
  assert.equal(fitCertificateScale(1200, 400, { fullScreen: false }), 1);
  assert.equal(fitCertificateScale(1200, 252, { fullScreen: true }), 0.5);
  assert.equal(fitCertificateScale(100, 100, { fullScreen: true }), 0.35);
});

test('previewCertificateHtml fills certificate placeholders, repairs borders, and strips editing marks', () => {
  const html = '<div contenteditable="true" style="cursor: move; background-color: #ffffff; border-width: 2px; border-color: #e60000;">{{userName}} - {{trainingPathName}} - {{completionDate}} - {{certificateId}}</div>';
  const out = previewCertificateHtml(html, {
    userName: 'Jane <Doe>',
    trainingPathName: 'Phishing 101',
    completionDate: '01-Nov-2026',
    certificateId: 'TC-99999',
  });
  assert.ok(!out.includes('contenteditable'));
  assert.ok(!out.includes('cursor: move'));
  assert.ok(out.includes('border-style:solid;'));
  assert.ok(out.includes('Jane &lt;Doe&gt; - Phishing 101 - 01-Nov-2026 - TC-99999'));
});

test('stripEditorAttributes removes contenteditable and spellcheck', () => {
  assert.equal(
    stripEditorAttributes('<p contenteditable="true" spellcheck="false">Hello</p>'),
    '<p>Hello</p>',
  );
});
