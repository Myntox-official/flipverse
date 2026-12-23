import type { MiddlewareHandler } from 'hono';
import { writeError } from '../httpx/respond';
import type { AppEnv } from '../context';

export const recoverMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  try {
    await next();
  } catch (err) {
    return writeError(c, err);
  }
};
