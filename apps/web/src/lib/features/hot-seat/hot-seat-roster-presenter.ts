import type { HotSeatPlayer, SimulationRatings } from '@hoop-rush/data-contracts';

export interface PlayerNameParts {
  readonly firstName: string;
  readonly lastName: string;
}

export function playerNameParts(displayName: string): PlayerNameParts {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: '', lastName: parts[0] ?? '' };
  return {
    firstName: parts.slice(0, -1).join(' '),
    lastName: parts[parts.length - 1] ?? '',
  };
}

export interface AttributeComparisonRow {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly baseline: number;
  readonly delta: number;
}

type AttributeKey = keyof Pick<
  SimulationRatings,
  | 'insideScoring'
  | 'closeShot'
  | 'midrange'
  | 'threePoint'
  | 'passing'
  | 'ballHandling'
  | 'offensiveIq'
  | 'perimeterDefense'
  | 'steal'
  | 'interiorDefense'
  | 'block'
  | 'offensiveRebound'
  | 'defensiveRebound'
  | 'speed'
  | 'strength'
  | 'vertical'
>;

const ATTRIBUTE_GROUPS: readonly {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly AttributeKey[];
}[] = [
  { key: 'inside', label: 'Inside Scoring', fields: ['insideScoring', 'closeShot'] },
  { key: 'midrange', label: 'Mid-Range', fields: ['midrange'] },
  { key: 'three', label: '3PT Shooting', fields: ['threePoint'] },
  { key: 'playmaking', label: 'Playmaking', fields: ['passing', 'ballHandling', 'offensiveIq'] },
  { key: 'perimeter', label: 'Perimeter Defense', fields: ['perimeterDefense', 'steal'] },
  { key: 'interior', label: 'Interior Defense', fields: ['interiorDefense', 'block'] },
  { key: 'rebounding', label: 'Rebounding', fields: ['offensiveRebound', 'defensiveRebound'] },
  { key: 'athleticism', label: 'Athleticism', fields: ['speed', 'strength', 'vertical'] },
];

function groupValue(ratings: SimulationRatings, fields: readonly AttributeKey[]): number {
  if (fields.length === 0) return 0;
  const total = fields.reduce((sum, field) => sum + ratings[field], 0);
  return Math.max(0, Math.min(100, Math.round(total / fields.length)));
}

export const ROSTER_ATTRIBUTE_BASELINE_LABEL = 'Team avg';

export function attributeComparisons(
  player: Pick<HotSeatPlayer, 'detailedRatings'>,
  roster: readonly Pick<HotSeatPlayer, 'detailedRatings'>[],
): readonly AttributeComparisonRow[] {
  const baselineRatings = roster.length > 0 ? roster : [player];
  return ATTRIBUTE_GROUPS.map((group) => {
    const value = groupValue(player.detailedRatings, group.fields);
    const baselineTotal = baselineRatings.reduce(
      (sum, entry) => sum + groupValue(entry.detailedRatings, group.fields),
      0,
    );
    const baseline = Math.round(baselineTotal / baselineRatings.length);
    return {
      key: group.key,
      label: group.label,
      value,
      baseline,
      delta: value - baseline,
    };
  });
}

export function cycleRosterIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (((current + delta) % length) + length) % length;
}
