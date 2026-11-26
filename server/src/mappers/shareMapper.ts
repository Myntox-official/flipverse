import type { ShareLink } from '../types/index.js';

export function sanitizeShareLink(link: ShareLink) {
  const { passcodeHash, ...rest } = link;
  return {
    ...rest,
    hasPasscode: Boolean(passcodeHash)
  };
}
