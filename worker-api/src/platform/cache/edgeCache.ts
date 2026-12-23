const EDGE_CACHE_ORIGIN = 'https://cache.flipverse.internal';

function getDefaultCache(): Cache | null {
  try {
    const store = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return store?.default ?? null;
  } catch {
    return null;
  }
}

export function buildEdgeCacheKey(namespace: string, key: string): Request {
  const safeNs = encodeURIComponent(namespace);
  const safeKey = encodeURIComponent(key);
  return new Request(`${EDGE_CACHE_ORIGIN}/${safeNs}/${safeKey}`, { method: 'GET' });
}

export async function readEdgeCacheJson<T>(namespace: string, key: string): Promise<T | null> {
  const cache = getDefaultCache();
  if (!cache) return null;
  try {
    const res = await cache.match(buildEdgeCacheKey(namespace, key));
    if (!res) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function writeEdgeCacheJson(
  namespace: string,
  key: string,
  value: unknown,
  maxAgeSeconds = 30,
  swrSeconds = maxAgeSeconds * 2
): Promise<void> {
  const cache = getDefaultCache();
  if (!cache) return;
  try {
    const res = new Response(JSON.stringify(value), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${swrSeconds}`
      }
    });
    await cache.put(buildEdgeCacheKey(namespace, key), res);
  } catch {
    return;
  }
}

export async function deleteEdgeCacheKey(namespace: string, key: string): Promise<void> {
  const cache = getDefaultCache();
  if (!cache) return;
  try {
    await cache.delete(buildEdgeCacheKey(namespace, key));
  } catch {
    return;
  }
}
