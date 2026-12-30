export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export function interpolateKeyframes(
  keyframes: readonly (readonly [age: number, value: number])[],
  age: number,
): number {
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error('keyframes must contain at least one entry');
  }
  if (age <= first[0]) return first[1];
  if (age >= last[0]) return last[1];
  for (let index = 1; index < keyframes.length; index += 1) {
    const previous = keyframes[index - 1];
    const current = keyframes[index];
    if (previous === undefined || current === undefined) continue;
    if (age <= current[0]) {
      const span = current[0] - previous[0];
      const fraction = span === 0 ? 0 : (age - previous[0]) / span;
      return previous[1] + fraction * (current[1] - previous[1]);
    }
  }
  return last[1];
}
