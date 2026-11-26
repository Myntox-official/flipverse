export function computeSpreadPair(page: number, totalPages: number): [number | null, number | null] {
  const safeTotal = Math.max(1, totalPages);
  const bounded = Math.max(1, Math.min(safeTotal, page));
  const left = bounded % 2 === 1 ? bounded : bounded - 1;
  const right = left + 1 <= safeTotal ? left + 1 : null;
  return [left, right];
}

export function computeSpreadDimensions(
  availWidth: number,
  availHeight: number,
  pageRatio: number
): { width: number; height: number } {
  const safeRatio = pageRatio > 0 ? pageRatio : 1 / 1.414;
  const spreadRatio = safeRatio * 2;

  let width = Math.max(240, availWidth);
  let height = width / spreadRatio;

  if (height > Math.max(160, availHeight)) {
    height = Math.max(160, availHeight);
    width = height * spreadRatio;
  }

  const evenWidth = Math.max(200, Math.floor(width / 2) * 2);
  const exactHeight = Math.max(140, Math.round(evenWidth / spreadRatio));

  return { width: evenWidth, height: exactHeight };
}
