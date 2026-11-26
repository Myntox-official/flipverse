import { PasswordValidationResult } from '../types/auth.types';

const ALLOWED_URL_PROTOCOLS = new Set(['http:', 'https:']);

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'https://flipbook.app',
  'https://staging.flipbook.app'
];

export function sanitizeText(input: unknown, maxLength = 500): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/<[^>]*>?/gm, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(rawUrl: unknown): boolean {
  return sanitizeUrl(rawUrl) !== null;
}

export function isAllowedRedirectUrl(
  candidateUrl: string,
  extraAllowedOrigins: string[] = []
): boolean {
  try {
    const parsed = new URL(candidateUrl);
    if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase())) return false;

    const allowlist = new Set(
      [...DEFAULT_ALLOWED_ORIGINS, ...extraAllowedOrigins].filter(Boolean)
    );

    return allowlist.has(parsed.origin) && parsed.pathname.startsWith('/auth/callback');
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const checks = {
    minLength: password.length >= 10,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSymbol: /[^A-Za-z0-9]/.test(password)
  };

  const errors: string[] = [];
  if (!checks.minLength) errors.push('At least 10 characters');
  if (!checks.hasUppercase) errors.push('At least one uppercase letter (A-Z)');
  if (!checks.hasLowercase) errors.push('At least one lowercase letter (a-z)');
  if (!checks.hasNumber) errors.push('At least one number (0-9)');
  if (!checks.hasSymbol) errors.push('At least one special character (!@#$%^&*)');

  const score = Object.values(checks).filter(Boolean).length;
  return {
    valid: errors.length === 0,
    score,
    errors,
    checks
  };
}

export async function hasValidPdfMagicBytes(file: Blob): Promise<boolean> {
  if (!file || file.size < 5) return false;
  try {
    const headerSlice = file.slice(0, 5);
    const buffer = await headerSlice.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    return (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  } catch {
    return false;
  }
}

export function sanitizeFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || 'document.pdf';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '');
  return cleaned.slice(0, 120) || 'document.pdf';
}
