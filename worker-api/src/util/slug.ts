import { randomHex } from './crypto';

export function slugify(input: string, fallback: string): string {
  const normalized = input.trim().toLowerCase();
  let out = '';
  let prevDash = false;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    const isAlnum = (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (isAlnum) {
      out += normalized[i];
      prevDash = false;
    } else if (!prevDash && out.length > 0) {
      out += '-';
      prevDash = true;
    }
  }
  const trimmed = out.replace(/^-+|-+$/g, '') || fallback;
  return `${trimmed}-${randomHex(3)}`;
}
