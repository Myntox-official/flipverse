export function computeSliderPercentage(value: number, min: number, max: number): number {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return 0;
  }
  const safeVal = Number.isFinite(value) ? value : min;
  const clamped = Math.min(max, Math.max(min, safeVal));
  const pct = ((clamped - min) / (max - min)) * 100;
  return Math.round(pct * 100) / 100;
}
