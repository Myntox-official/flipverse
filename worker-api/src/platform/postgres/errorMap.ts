  import { ErrorCodes } from '../../apperr/codes';
import { AppError, badRequest, conflict, internalError, notFound, serviceUnavailable, staleVersion } from '../../apperr/error';
import { logStructured } from '../logger/logger';

interface PostgresLikeError {
  code?: string;
  name?: string;
  message?: string;
  detail?: string;
}

export function mapPostgresError(err: unknown, notFoundMsg = 'Resource not found.'): AppError {
  if (!err) return internalError('Database operation failed.');
  if (err instanceof AppError) return err;

  const pgErr = err as PostgresLikeError;
  if (pgErr.code) {
    logStructured('warn', 'postgres_error', {
      pg_code: pgErr.code,
      pg_message: (pgErr.message ?? '').slice(0, 200),
      pg_detail: (pgErr.detail ?? '').slice(0, 200)
    });
  }
  if (pgErr.name === 'AbortError' || pgErr.name === 'TimeoutError') {
    return new AppError({
      status: 504,
      code: ErrorCodes.UpstreamTimeout,
      message: 'Database operation timed out. Please retry.',
      cause: err
    });
  }

  switch (pgErr.code) {
    case '23505':
      return conflict(ErrorCodes.Conflict, 'A record with that unique value already exists.');
    case '23503':
      return badRequest('Referenced record does not exist.');
    case '22P02':
      return badRequest('Invalid identifier format.');
    case '40001':
      return staleVersion('Concurrent update conflict; please retry.', 0);
    case '57014':
      return new AppError({
        status: 504,
        code: ErrorCodes.UpstreamTimeout,
        message: 'Database query timed out.',
        cause: err
      });
    case '53300':
    case '08006':
    case '08001':
      return serviceUnavailable('Database temporarily unavailable.', err);
    case 'P0002':
      return notFound(notFoundMsg);
    default:
      return internalError('Database operation failed.', err);
  }
}
