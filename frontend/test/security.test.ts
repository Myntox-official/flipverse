import assert from 'node:assert';
import {
  sanitizeText,
  sanitizeUrl,
  isSafeHttpUrl,
  validatePasswordStrength,
  hasValidPdfMagicBytes,
  sanitizeFilename
} from '../src/utils/security';

console.log('🛡️ Running Frontend Security Hardening Unit Tests...');

// 1. XSS Text Sanitization
assert.strictEqual(sanitizeText('<script>alert(1)</script>Hello <b>World</b>'), 'alert(1)Hello World');
assert.strictEqual(sanitizeText('Clean\u0000Title'), 'CleanTitle');
console.log('✔ XSS text sanitization verified');

// 2. Hotspot / Link URL Sanitization
assert.strictEqual(sanitizeUrl('javascript:alert(1)'), null);
assert.strictEqual(sanitizeUrl('data:text/html,<script>alert(1)</script>'), null);
assert.strictEqual(sanitizeUrl('vbscript:msgbox(1)'), null);
assert.strictEqual(isSafeHttpUrl('https://heyzine.com/catalog'), true);
assert.strictEqual(isSafeHttpUrl('http://localhost:5173/test'), true);
console.log('✔ Strict http/https URL sanitization verified');

// 3. Password Complexity Rules (min 10 chars, mixed case, number, symbol)
assert.strictEqual(validatePasswordStrength('short').valid, false);
assert.strictEqual(validatePasswordStrength('lowercase123!').valid, false);
assert.strictEqual(validatePasswordStrength('NoSymbols1234').valid, false);
assert.strictEqual(validatePasswordStrength('StrongPass!2026').valid, true);
console.log('✔ Strong password complexity validation verified');

// 4. PDF Magic Bytes (%PDF-) & Path Traversal Sanitization
(async () => {
  const fakeExeBlob = new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])], { type: 'application/pdf' });
  const realPdfBlob = new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], { type: 'application/pdf' });

  const exeCheck = await hasValidPdfMagicBytes(fakeExeBlob);
  const pdfCheck = await hasValidPdfMagicBytes(realPdfBlob);
  assert.strictEqual(exeCheck, false, 'Must reject MZ executable disguised as PDF');
  assert.strictEqual(pdfCheck, true, 'Must accept valid %PDF- signature');

  assert.strictEqual(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.strictEqual(sanitizeFilename('..\\..\\evil.pdf'), 'evil.pdf');
  console.log('✔ PDF magic-byte & path-traversal checks verified');

  console.log('🎉 ALL FRONTEND SECURITY TESTS PASSED!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
