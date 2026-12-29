export const DETAILED_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
const DETAILED_POSITION_NAMES = [
  'Point Guard',
  'Shooting Guard',
  'Small Forward',
  'Power Forward',
  'Center',
] as const;
export const SLOT_LABELS = DETAILED_POSITIONS;
export const SLOT_NAMES = DETAILED_POSITION_NAMES;
export const SLOT_INDEXES = [0, 1, 2, 3, 4] as const;

export interface CourtSlotPosition {
  readonly left: number;
  readonly top: number;
}

/**
 * Shared five-man court spots in slot order (PG, SG, SF, PF, C): the point
 * guard sits deepest with the ball, the bigs crowd the rim at the top.
 * Percentages of the court surface, so every lineup court draws the same
 * shape. Cap Rush mirrors the wings because its lineup rail reads from the
 * opposite side; `courtSlotPositions(true)` preserves that orientation.
 */
export const COURT_SLOT_POSITIONS: readonly CourtSlotPosition[] = [
  { left: 50, top: 77 },
  { left: 22, top: 55 },
  { left: 78, top: 55 },
  { left: 34, top: 29 },
  { left: 66, top: 29 },
];

export function courtSlotPositions(mirrored = false): readonly CourtSlotPosition[] {
  if (!mirrored) return COURT_SLOT_POSITIONS;
  return COURT_SLOT_POSITIONS.map((position) => ({
    left: 100 - position.left,
    top: position.top,
  }));
}
const formatPositionsCache = new WeakMap<readonly string[], string>();
export function formatPositions(positions: readonly string[]): string {
  const cached = formatPositionsCache.get(positions);
  if (cached !== undefined) return cached;
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const position of DETAILED_POSITIONS) {
    if (positions.includes(position)) {
      seen.add(position);
      ordered.push(position);
    }
  }
  for (const position of positions) {
    if (!seen.has(position)) {
      seen.add(position);
      ordered.push(position);
    }
  }
  const result = ordered.join('/');
  formatPositionsCache.set(positions, result);
  return result;
}
