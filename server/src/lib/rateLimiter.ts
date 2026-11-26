import crypto from 'node:crypto';
import type { Request } from 'express';
import { getServerEnv } from '../config/env.js';

interface RateBucket {
  attempts: number;
  windowStart: number;
  lockedUntil: number;
}

const buckets = new Map<string, RateBucket>();

export function hashClientIp(ip: string): string {
  const day = new Date().toISOString().slice(0, 10);
  const salt = getServerEnv().analyticsIpSalt;
  return crypto.createHash('sha256').update(`${ip}:${day}:${salt}`).digest('hex').slice(0, 32);
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function checkServerRateLimit(
  bucketKey: string,
  maxAttempts: number,
  windowSeconds: number,
  exponentialBackoff = false
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = buckets.get(bucketKey);

  if (existing && existing.lockedUntil > now) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil((existing.lockedUntil - now) / 1000)
    };
  }

  let attempts = 1;
  let windowStart = now;

  if (existing && now - existing.windowStart < windowSeconds * 1000) {
    attempts = existing.attempts + 1;
    windowStart = existing.windowStart;
  }

  let lockedUntil = 0;
  let retryAfterSeconds = 0;

  if (attempts > maxAttempts) {
    const overage = attempts - maxAttempts;
    retryAfterSeconds = exponentialBackoff
      ? Math.min(windowSeconds, 30 * Math.pow(2, overage - 1))
      : Math.max(1, Math.ceil((windowStart + windowSeconds * 1000 - now) / 1000));
    lockedUntil = now + retryAfterSeconds * 1000;
  }

  buckets.set(bucketKey, { attempts, windowStart, lockedUntil });

  return {
    allowed: attempts <= maxAttempts,
    remaining: Math.max(0, maxAttempts - attempts),
    retryAfterSeconds
  };
}
