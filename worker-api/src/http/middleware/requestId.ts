import type { MiddlewareHandler } from 'hono';
import { newUUIDv4 } from '../../util/crypto';
import type { AppEnv } from '../context';

export const requestIdMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const incoming = c.req.header('x-request-id')?.trim();
  const id = incoming && incoming.length <= 128 ? incoming : newUUIDv4();
  c.set('requestId', id);
  c.header('X-Request-ID', id);
  await next();
};
