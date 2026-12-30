import type {
  PortraitAgeLook,
  PortraitBuildTag,
  PortraitEraFilter,
  Position,
} from '@hoop-rush/data-contracts';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export function round2(value: number): number {
  return roundTo(value, 2);
}

export function buildTagFor(primaryPosition: Position, heightInches: number): PortraitBuildTag {
  if (primaryPosition === 'C') return 'big';
  if (primaryPosition === 'PF') return heightInches >= 81 ? 'big' : 'wing';
  if (primaryPosition === 'SF') return 'wing';
  return 'guard';
}

export function ageLookForAge(age: number): PortraitAgeLook {
  if (age <= 22) return 'rookie';
  if (age <= 29) return 'prime';
  return 'vet';
}

export function eraFilterForYear(classYear: number): PortraitEraFilter {
  const decade = Math.floor(classYear / 10) * 10;
  if (decade <= 1990) return '1990s';
  if (decade === 2000) return '2000s';
  if (decade === 2010) return '2010s';
  if (decade === 2020) return '2020s';
  if (decade === 2030) return '2030s';
  return '2040s';
}

export function seededRngSeed(...parts: readonly (string | number)[]): string {
  return ['prospect-gen-v1', ...parts.map((part) => String(part))].join('\u0000');
}

export function formatHeight(inches: number): string {
  return `${String(Math.floor(inches / 12))}'${String(inches % 12)}"`;
}

export function positionLabel(position: Position): string {
  switch (position) {
    case 'PG':
      return 'point guard';
    case 'SG':
      return 'shooting guard';
    case 'SF':
      return 'wing';
    case 'PF':
      return 'forward';
    case 'C':
      return 'center';
  }
}
