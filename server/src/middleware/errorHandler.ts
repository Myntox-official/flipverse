import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError.js';
import { logger } from '../lib/logger.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json({
      ...(err.extra || {}),
      ok: false,
      ...(err.code ? { code: err.code } : {}),
      error: err.message
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      ok: false,
      code: 'INVALID_JSON',
      error: 'Malformed JSON request body'
    });
    return;
  }

  logger.error('http', 'Unhandled route error', {
    method: req.method,
    path: req.originalUrl,
    error: err instanceof Error ? err.message : String(err)
  });

  res.status(500).json({
    ok: false,
    code: 'INTERNAL_ERROR',
    error: err instanceof Error ? err.message : 'Internal server error'
  });
}
