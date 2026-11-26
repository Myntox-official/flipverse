import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getServerEnv } from '../config/env.js';
import { logger } from '../lib/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SERVER_ROOT = path.resolve(__dirname, '../..');
export const DATA_DIR = path.join(SERVER_ROOT, 'data');
export const UPLOADS_DIR = path.join(SERVER_ROOT, 'uploads');

export function isSupabaseConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

function getHeaders(): Record<string, string> {
  const key = getServerEnv().supabaseServiceRoleKey;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };
}

function baseUrl(): string {
  return getServerEnv().supabaseUrl.replace(/\/$/, '');
}

export async function pgSelect<T = Record<string, unknown>>(
  table: string,
  query: string = ''
): Promise<T[] | null> {
  if (!isSupabaseConfigured()) return null;
  const url = `${baseUrl()}/rest/v1/${table}${query ? `?${query}` : ''}`;
  const res = await fetch(url, { headers: getHeaders(), signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    logger.error('supabase', 'pgSelect failed', { table, status: res.status, error: errText.slice(0, 300) });
    return null;
  }
  return (await res.json()) as T[];
}

export async function pgUpsert<T = Record<string, unknown>>(
  table: string,
  rows: Record<string, unknown> | Array<Record<string, unknown>>,
  onConflict?: string
): Promise<T[] | null> {
  if (!isSupabaseConfigured()) return null;
  const query = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
  const res = await fetch(`${baseUrl()}/rest/v1/${table}${query}`, {
    method: 'POST',
    headers: {
      ...getHeaders(),
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    logger.error('supabase', 'pgUpsert failed', { table, status: res.status, error: errText.slice(0, 300) });
    return null;
  }
  return (await res.json()) as T[];
}

export async function pgRpc<T = unknown>(
  fnName: string,
  params: Record<string, unknown>
): Promise<T | null> {
  if (!isSupabaseConfigured()) return null;
  const res = await fetch(`${baseUrl()}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    logger.error('supabase', 'pgRpc failed', { fnName, status: res.status, error: errText.slice(0, 300) });
    return null;
  }
  return (await res.json()) as T;
}

export async function pgDelete(table: string, filter: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const res = await fetch(`${baseUrl()}/rest/v1/${table}?${filter}`, {
    method: 'DELETE',
    headers: getHeaders(),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    logger.error('supabase', 'pgDelete failed', { table, status: res.status, error: errText.slice(0, 300) });
    return false;
  }
  return true;
}
