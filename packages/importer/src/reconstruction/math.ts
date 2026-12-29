export function sigmoid(logit: number): number {
  if (logit > 36) return 1;
  if (logit < -36) return 0;
  return 1 / (1 + Math.exp(-logit));
}
export function normalQuantile(p: number): number {
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  const high = 1 - low;
  const q = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
  const num = (coefs: readonly number[], r: number): number =>
    coefs.reduce((sum, coef) => sum * r + coef, 0);
  const den = (coefs: readonly number[], r: number): number =>
    coefs.reduce((sum, coef) => sum * r + coef, 0) * r + 1;
  if (q < low) {
    const r = Math.sqrt(-2 * Math.log(q));
    return num(c, r) / den(d, r);
  }
  if (q > high) {
    const r = Math.sqrt(-2 * Math.log(1 - q));
    return -num(c, r) / den(d, r);
  }
  const r = q - 0.5;
  const inner = r * r;
  return (num(a, inner) * r) / den(b, inner);
}
export { fnv1a32 } from '@hoop-rush/data-contracts';
