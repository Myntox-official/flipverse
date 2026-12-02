import { AppError } from '../lib/errors/appError';

export function getErrorMessage(err: unknown, fallback = 'An error occurred'): string {
  if (err instanceof AppError && err.message) return err.message;
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}
