export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

export function parsePagination(query: { limit?: unknown; offset?: unknown }, defaultLimit = 50, maxLimit = 200) {
  return {
    limit: clampInt(query.limit, 1, maxLimit, defaultLimit),
    offset: clampInt(query.offset, 0, 100_000, 0)
  };
}
