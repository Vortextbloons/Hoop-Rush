export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
export function round1(value: number): number {
  return roundTo(value, 1);
}
export function round2(value: number): number {
  return roundTo(value, 2);
}
export function round3(value: number): number {
  return roundTo(value, 3);
}
export function round4(value: number): number {
  return roundTo(value, 4);
}
export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}
export interface Spread {
  mean: number;
  min: number;
  max: number;
  stddev: number;
}
export function spread(values: readonly number[]): Spread {
  if (values.length === 0) return { mean: 0, min: 0, max: 0, stddev: 0 };
  const first = values[0] ?? 0;
  let sum = 0;
  let min = first;
  let max = first;
  for (const value of values) {
    sum += value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const meanValue = sum / values.length;
  let squared = 0;
  for (const value of values) squared += (value - meanValue) * (value - meanValue);
  return {
    mean: round3(meanValue),
    min: round3(min),
    max: round3(max),
    stddev: round3(Math.sqrt(squared / values.length)),
  };
}
export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[index] ?? 0;
}

export function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const meanX = mean(xs);
  const meanY = mean(ys);
  let covariance = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (let index = 0; index < xs.length; index += 1) {
    const dx = (xs[index] ?? 0) - meanX;
    const dy = (ys[index] ?? 0) - meanY;
    covariance += dx * dy;
    varianceX += dx * dx;
    varianceY += dy * dy;
  }
  const denominator = Math.sqrt(varianceX * varianceY);
  if (denominator === 0 || !Number.isFinite(denominator)) return null;
  const r = covariance / denominator;
  return Number.isFinite(r) ? r : null;
}
