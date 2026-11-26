import { clientEnv } from '../env';
import { isAllowedRedirectUrl as isAllowedPureRedirectUrl } from '../../utils/security';

export {
  sanitizeText,
  sanitizeUrl,
  isSafeHttpUrl,
  validatePasswordStrength,
  hasValidPdfMagicBytes,
  sanitizeFilename
} from '../../utils/security';

export function isAllowedRedirectUrl(candidateUrl: string): boolean {
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  return isAllowedPureRedirectUrl(candidateUrl, [currentOrigin, clientEnv.appOrigin]);
}
