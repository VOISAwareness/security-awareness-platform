import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPrintableCertificateHtml,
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
