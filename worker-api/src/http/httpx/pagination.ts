export interface PageEnvelope<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export function parseOffsetPage(
  url: URL,
  defaultLimit = 20,
  maxLimit = 100
): { limit: number; offset: number } {
  const safeDefault = defaultLimit > 0 ? defaultLimit : 20;
  const safeMax = maxLimit > 0 ? maxLimit : 100;
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
  let limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : safeDefault;
  if (limit > safeMax) limit = safeMax;

  const rawOffset = url.searchParams.get('offset');
  const parsedOffset = Number.parseInt(rawOffset ?? '', 10);
  let offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

  const rawPage = Number.parseInt(url.searchParams.get('page') ?? '', 10);
  if (rawOffset === null && Number.isFinite(rawPage) && rawPage > 1) {
    offset = (rawPage - 1) * limit;
  }

  return { limit, offset };
}
