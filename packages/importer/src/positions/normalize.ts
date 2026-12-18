import type { Position } from '@hoop-rush/data-contracts';

export const POSITION_LABEL_MAP: Readonly<Record<string, readonly Position[]>> = {
  PG: ['PG'],
  SG: ['SG'],
  SF: ['SF'],
  PF: ['PF'],
  C: ['C'],
  G: ['PG', 'SG'],
  F: ['SF', 'PF'],
  'G-F': ['PG', 'SG', 'SF', 'PF'],
  'F-G': ['PG', 'SG', 'SF', 'PF'],
  'F-C': ['SF', 'PF', 'C'],
  'C-F': ['SF', 'PF', 'C'],
  'G-C': ['PG', 'SG', 'C'],
  'C-G': ['PG', 'SG', 'C'],
  'G-F-C': ['PG', 'SG', 'SF', 'PF', 'C'],
  'F-G-C': ['PG', 'SG', 'SF', 'PF', 'C'],
  '': [],
};

export interface NormalizedPositionLabels {
  detailed: Position[];
  sourceLabels: string[];
  unknownLabels: string[];
}

function keyFor(label: string): string {
  return label.trim().toUpperCase();
}

export function positionsForSourceLabel(label: string): readonly Position[] | undefined {
  return POSITION_LABEL_MAP[keyFor(label)];
}

export function normalizePositionLabels(
  labels: ReadonlySet<string> | readonly string[],
): NormalizedPositionLabels {
  const detailed = new Set<Position>();
  const unknownLabels: string[] = [];
  const sourceLabels = [...new Set([...labels].map(String))].sort();
  for (const label of sourceLabels) {
    const mapped = positionsForSourceLabel(label);
    if (mapped === undefined) {
      unknownLabels.push(label);
      continue;
    }
    for (const position of mapped) {
      detailed.add(position);
    }
  }
  return { detailed: [...detailed].sort(), sourceLabels, unknownLabels };
}

function groupOfPosition(position: Position): 'G' | 'F' | 'C' {
  return position === 'PG' || position === 'SG' ? 'G' : position === 'C' ? 'C' : 'F';
}

/**
 * Detailed representative for a source label. Hyphenated labels list the
 * primary group first ("F-G", "C-F"), so the primary position comes from that
 * group rather than from whichever detailed position the expansion happens to
 * list first. Broad labels ("G", "F") carry no PG-vs-SG or SF-vs-PF evidence,
 * so they fall back to the group's first detailed position; for those players
 * only the group itself is reliable.
 */
export function primaryPositionForSource(label: string): Position {
  const mapped = positionsForSourceLabel(label);
  if (mapped === undefined || mapped.length === 0) return 'SF';
  const token = keyFor(label).split('-')[0] ?? '';
  const tokenGroup: 'G' | 'F' | 'C' | null =
    token === 'G' || token === 'PG' || token === 'SG'
      ? 'G'
      : token === 'C'
        ? 'C'
        : token === 'F' || token === 'SF' || token === 'PF'
          ? 'F'
          : null;
  const preferred =
    tokenGroup === null
      ? undefined
      : mapped.find((position) => groupOfPosition(position) === tokenGroup);
  return preferred ?? mapped[0] ?? 'SF';
}

export function positionGroupForSource(label: string): 'G' | 'F' | 'C' {
  const primary = primaryPositionForSource(label);
  return primary === 'PG' || primary === 'SG' ? 'G' : primary === 'C' ? 'C' : 'F';
}
