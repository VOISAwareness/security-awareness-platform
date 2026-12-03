import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCaptureCertificateHtml,
  buildPdfFromJpegBytes,
  buildPrintableCertificateHtml,
  computePdfPageDimensions,
  formatCertificateDate,
  resolveCertificateHtml,
  resolveCertificateUserName,
  sanitizeCertificateFilename,
} from './certificateExport.js';

test('sanitizeCertificateFilename cleans illegal characters and pairs name with ID', () => {
  assert.equal(
    sanitizeCertificateFilename('Cyber Security: Honors / 2026', 'TC-10432'),
    'Cyber_Security_Honors_2026-TC-10432',
  );
  assert.equal(sanitizeCertificateFilename('   ', 'TC-00001'), 'TC-00001');
  assert.equal(sanitizeCertificateFilename('', ''), 'VShield-Certificate');
});

test('resolveCertificateHtml substitutes placeholders, escapes HTML, and strips editor attributes', () => {
  const cert = {
    TrainingCertificateID: 'TC-90001',
    TrainingCertificateName: 'Phish Defender',
    'Certificate(html)':
      '<!DOCTYPE html><html><head></head><body><div class="cert-card" contenteditable="true" style="cursor:move">{{userName}} | {{trainingPathName}} | {{completionDate}} | {{certificateId}}</div></body></html>',
  };

  const out = resolveCertificateHtml(cert, {
    userName: 'Jane <Admin>',
    trainingPathName: 'Social Engineering 101',
    completionDate: '02-Dec-2026',
  });

  assert.ok(!out.includes('contenteditable'));
  assert.ok(!out.includes('cursor:move'));
  assert.ok(out.includes('Jane &lt;Admin&gt;'));
  assert.ok(out.includes('Social Engineering 101'));
  assert.ok(out.includes('02-Dec-2026'));
  assert.ok(out.includes('TC-90001'));
});

test('resolveCertificateHtml falls back to the default layout when Certificate(html) is empty', () => {
  const out = resolveCertificateHtml(
    { TrainingCertificateID: 'TC-777', 'Certificate(html)': '' },
    { userName: 'Alex Morgan', completionDate: '02-Dec-2026' },
  );

  assert.ok(out.includes('Certificate of Achievement'));
  assert.ok(out.includes('Alex Morgan'));
  assert.ok(out.includes('TC-777'));
});

test('buildPrintableCertificateHtml injects A4 landscape @page rules, zero-whitespace scaling, and document title', () => {
  const doc = '<!DOCTYPE html><html><head><style>.cert-card{width:842px;height:595px;background:#fff;}</style></head><body><div class="cert-card">Cert</div></body></html>';
  const printable = buildPrintableCertificateHtml(doc, 'Honors-TC-1');

  assert.ok(printable.includes('<title>Honors-TC-1</title>'));
  assert.ok(printable.includes('@page'));
  assert.ok(printable.includes('size: A4 landscape;'));
  assert.ok(printable.includes('width: 297mm !important;'));
  assert.ok(printable.includes('height: 210mm !important;'));
  assert.ok(printable.includes('border-radius: 0 !important;'));
  assert.ok(printable.includes('print-color-adjust: exact !important;'));

  const fragment = buildPrintableCertificateHtml('<div class="cert-card">Frag</div>', 'Frag-Cert');
  assert.ok(fragment.startsWith('<!DOCTYPE html>'));
  assert.ok(fragment.includes('<title>Frag-Cert</title>'));
  assert.ok(fragment.includes('<div class="cert-card">Frag</div>'));
});

test('formatCertificateDate and resolveCertificateUserName return consistent defaults', () => {
  const formatted = formatCertificateDate(new Date('2026-09-18T10:00:00Z'));
  assert.match(formatted, /^\d{2}-[A-Za-z]{3,4}-2026$/);
  assert.equal(resolveCertificateUserName({ UserName: 'Priya S' }), 'Priya S');
  assert.equal(resolveCertificateUserName(null), 'Abhay H S');
});

test('computePdfPageDimensions always returns horizontal dimensions fitted for 100%-zoom scroll-free viewing', () => {
  assert.deepEqual(computePdfPageDimensions(840, 504), { widthPt: 630, heightPt: 378 });
  assert.deepEqual(computePdfPageDimensions(800, 500), { widthPt: 600, heightPt: 375 });
  assert.deepEqual(computePdfPageDimensions(842, 595), { widthPt: 560.39, heightPt: 396 });
  assert.deepEqual(computePdfPageDimensions(500, 800), { widthPt: 630, heightPt: 378 });
});

test('buildCaptureCertificateHtml locks body to exact card dimensions with zero outer padding', () => {
  const doc =
    '<!DOCTYPE html><html><head><style>body{background:#0f172a;}.cert-card{width:840px;height:504px;border-radius:16px;}</style></head><body><div class="cert-card">Cert</div></body></html>';
  const capture = buildCaptureCertificateHtml(doc, 'Honors-TC-1');
  assert.ok(capture.includes('width: 840px !important;'));
  assert.ok(capture.includes('height: 504px !important;'));
  assert.ok(capture.includes('border-radius: 0 !important;'));
  assert.ok(capture.includes('box-shadow: none !important;'));

  const imgOnly =
    '<!DOCTYPE html><html><head><style>body{background:#0f172a;}</style></head><body><img src="https://example.com/cert.png" /></body></html>';
  const captureImg = buildCaptureCertificateHtml(imgOnly, 'Img-Cert');
  assert.ok(captureImg.includes('body > img'));
  assert.ok(captureImg.includes('object-fit: contain !important;'));
});

test('buildPdfFromJpegBytes produces a valid single-page horizontal PDF with accurate xref offsets', () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdf = buildPdfFromJpegBytes(fakeJpeg, 2520, 1512, 630, 378);
  const text = Buffer.from(pdf).toString('latin1');

  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/MediaBox [0 0 630.00 378.00]'));
  assert.ok(text.includes('/Width 2520 /Height 1512'));
  assert.ok(text.includes('/Filter /DCTDecode /Length 8'));
  assert.ok(text.includes('630.00 0 0 378.00 0 0 cm\n/Im0 Do'));
  assert.ok(text.endsWith('%%EOF\n'));

  // Verify xref table points to the exact byte offset of each object 1..5
  const startXrefMatch = text.match(/startxref\n(\d+)\n%%EOF/);
  assert.ok(startXrefMatch);
  const xrefPos = Number(startXrefMatch[1]);
  assert.equal(text.slice(xrefPos, xrefPos + 4), 'xref');

  const xrefLines = text.slice(xrefPos).split('\n');
  for (let objNum = 1; objNum <= 5; objNum += 1) {
    const entry = xrefLines[2 + objNum];
    const offset = Number(entry.slice(0, 10));
    assert.equal(text.slice(offset, offset + `${objNum} 0 obj`.length), `${objNum} 0 obj`);
  }
});
