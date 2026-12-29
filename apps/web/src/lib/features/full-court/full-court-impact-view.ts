export function formatImpact(value: number, digits = 1): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(digits)}`;
}

export function formatRate(value: number | null, digits = 1): string {
  return value === null ? '—' : value.toFixed(digits);
}

export function formatMinutes(value: number): string {
  return value.toFixed(1);
}

export function formatPossessions(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
