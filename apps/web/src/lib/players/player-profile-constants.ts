import type {
  SimulationAnchors,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';

export type RatingKey = keyof SimulationRatings;
export type TendencyKey = keyof SimulationTendencies;

/** Short row labels: the profile column is narrow, so these stay terse. */
export const PROFILE_RATING_LABELS: Readonly<Record<RatingKey, string>> = {
  insideScoring: 'Inside',
  closeShot: 'Close',
  midrange: 'Midrange',
  threePoint: 'Three',
  freeThrow: 'Free throw',
  ballHandling: 'Handle',
  passing: 'Passing',
  offensiveIq: 'Off. IQ',
  offensiveRebound: 'Off. reb',
  defensiveRebound: 'Def. reb',
  perimeterDefense: 'Perimeter',
  interiorDefense: 'Interior',
  steal: 'Steal',
  block: 'Block',
  defensiveIq: 'Def. IQ',
  speed: 'Speed',
  strength: 'Strength',
  vertical: 'Vertical',
};

export const PROFILE_RATING_KEYS = Object.keys(PROFILE_RATING_LABELS) as readonly RatingKey[];

/** Placeholders for identity-only renders, so no rating section is fabricated. */
export const ZERO_RATINGS: Readonly<SimulationRatings> = Object.fromEntries(
  PROFILE_RATING_KEYS.map((key) => [key, 0]),
) as unknown as Readonly<SimulationRatings>;

export const ZERO_TENDENCIES: Readonly<SimulationTendencies> = {
  usageRate: 0,
  passRate: 0,
  shotRate: 0,
  driveRate: 0,
  postUpRate: 0,
  rimFrequency: 0,
  shortMidFrequency: 0,
  longMidFrequency: 0,
  cornerThreeFrequency: 0,
  aboveBreakThreeFrequency: 0,
  threePointRate: 0,
  freeThrowRate: 0,
  turnoverRate: 0,
  isolationRate: 0,
  pickAndRollBallHandlerRate: 0,
  pickAndRollRollManRate: 0,
  spotUpRate: 0,
  transitionRate: 0,
  cutRate: 0,
  foulRate: 0,
  stealAttemptRate: 0,
  blockAttemptRate: 0,
  crashOffensiveGlassRate: 0,
};

export interface ProfileRatingGroup {
  readonly title: string;
  readonly keys: readonly RatingKey[];
}

export const PROFILE_RATING_GROUPS: readonly ProfileRatingGroup[] = [
  { title: 'Scoring', keys: ['insideScoring', 'closeShot', 'midrange', 'threePoint', 'freeThrow'] },
  { title: 'Playmaking', keys: ['ballHandling', 'passing', 'offensiveIq'] },
  {
    title: 'Defense',
    keys: ['perimeterDefense', 'steal', 'interiorDefense', 'block', 'defensiveIq'],
  },
  {
    title: 'Physical & glass',
    keys: ['speed', 'strength', 'vertical', 'offensiveRebound', 'defensiveRebound'],
  },
];

export const SHOT_ZONE_LABELS = [
  'Rim',
  'Short mid',
  'Long mid',
  'Corner 3',
  'Above break',
] as const;

export const SHOT_ZONE_KEYS: readonly TendencyKey[] = [
  'rimFrequency',
  'shortMidFrequency',
  'longMidFrequency',
  'cornerThreeFrequency',
  'aboveBreakThreeFrequency',
];

export const ACTION_LABELS: readonly (readonly [TendencyKey, string])[] = [
  ['pickAndRollBallHandlerRate', 'PnR ball handler'],
  ['pickAndRollRollManRate', 'Roll man'],
  ['postUpRate', 'Post-up'],
  ['spotUpRate', 'Spot-up'],
  ['isolationRate', 'Isolation'],
  ['cutRate', 'Cut'],
  ['transitionRate', 'Transition'],
];

/**
 * Comparison cohorts are the broad position groups, not the five draft slots:
 * packaged source labels only support G/F/C reliably (a generic "G" says
 * nothing about PG vs SG), so ranking a guard against point guards alone would
 * pretend to a precision the data does not have.
 */
export type SlotGroup = 'G' | 'F' | 'C';

export const GROUP_NOUNS: Readonly<Record<SlotGroup, string>> = {
  G: 'guards',
  F: 'forwards',
  C: 'centers',
};

export function slotGroupForSlot(slot: string): SlotGroup | null {
  if (slot === 'PG' || slot === 'SG') return 'G';
  if (slot === 'SF' || slot === 'PF') return 'F';
  if (slot === 'C') return 'C';
  return null;
}

export interface PlayerProfileTrait {
  /** Row label, e.g. "Perimeter pickpocket". */
  readonly label: string;
  /**
   * Lowercase noun phrase for prose, e.g. "steals". Each phrase is used in at
   * most one sentence, so no two traits should read the same way.
   */
  readonly phrase: string;
  /** 0..1 strength of the signal that fired the trait. */
  readonly percentile: number;
}

export interface PlayerProfileRatingRow {
  readonly label: string;
  readonly value: number;
  readonly percentile: number;
}

export interface PlayerProfileShare {
  readonly label: string;
  /** 0..1 of the group total. */
  readonly share: number;
}

export interface PlayerProfileInput {
  readonly displayName: string;
  readonly franchiseLabel: string | null;
  readonly seasonKey: string | null;
  readonly positions: readonly string[];
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly overall: number;
  readonly offense: number | null;
  readonly defense: number | null;
  readonly ratings: Readonly<SimulationRatings>;
  readonly tendencies: Readonly<SimulationTendencies>;
  readonly anchors?: Readonly<SimulationAnchors> | null;
  /** Season stat line for the Production tab. Omitted by modes without stats. */
  readonly stats?: PlayerProfileStats | null;
  /** Playoff sample, rendered as its own section when present. */
  readonly postseason?: readonly PlayerProfileStatGroup[] | null;
  /** Slot whose cohort the percentiles came from. */
  readonly slot: string | null;
}

export interface PlayerProfileWorkload {
  readonly minutes: number | null;
  readonly shotAttempts: number | null;
  readonly usage: number;
  readonly usagePercentile: number;
}

export interface PlayerProfileRatingGroup {
  readonly title: string;
  readonly rows: readonly PlayerProfileRatingRow[];
}

export interface PlayerProfileView {
  readonly displayName: string;
  readonly initials: string;
  readonly franchiseLabel: string | null;
  readonly seasonKey: string | null;
  readonly positionsLabel: string;
  readonly heightLabel: string | null;
  readonly weightLabel: string | null;
  readonly overall: number;
  readonly offense: number | null;
  readonly defense: number | null;
  readonly archetype: string;
  readonly summary: string;
  readonly strengths: readonly PlayerProfileTrait[];
  readonly weaknesses: readonly PlayerProfileTrait[];
  readonly workload: PlayerProfileWorkload | null;
  readonly shotDiet: readonly PlayerProfileShare[] | null;
  readonly actions: readonly PlayerProfileShare[] | null;
  readonly habits: readonly PlayerProfileTrait[];
  readonly ratingGroups: readonly PlayerProfileRatingGroup[];
  /** Season production grouped for the Production tab. Null without stats. */
  readonly production: readonly PlayerProfileStatGroup[] | null;
  /** Playoff-vs-regular-season evidence, when a recorded sample exists. */
  readonly postseason: readonly PlayerProfileStatGroup[] | null;
  readonly cohort: { readonly label: string; readonly size: number } | null;
}

export interface PlayerProfileStatRow {
  readonly label: string;
  readonly value: string;
}

export interface PlayerProfileStatGroup {
  readonly title: string;
  readonly rows: readonly PlayerProfileStatRow[];
}

/** Per-game production, mirroring the season-table column names. */
export interface PlayerProfileStats {
  readonly gamesPlayed: number;
  readonly minutes: number | null;
  readonly points: number | null;
  readonly rebounds: number | null;
  readonly assists: number | null;
  readonly steals: number | null;
  readonly blocks: number | null;
  readonly turnovers: number | null;
  readonly fgPct: number | null;
  readonly threePct: number | null;
  readonly ftPct: number | null;
  readonly tsPct: number | null;
  readonly efgPct: number | null;
  readonly usageRate: number | null;
  readonly per: number | null;
  readonly boxPlusMinus: number | null;
}
