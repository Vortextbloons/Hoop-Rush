import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  POOL_SCHEMA_VERSION,
  type CoverageSummary,
  type PeakPlayerSeason,
  type PlayerSeasonStats,
  type ProvenanceMap,
  type RatingProfile,
  type SimulationAnchors,
  type SimulationRatings,
  type SimulationTendencies,
  type SummaryRatings,
  type UnavailabilityReason,
} from '@hoop-rush/data-contracts';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { fileExists, safeFloat } from '../json.ts';

export function str(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}
export const seasonStatsInputSchema = z.looseObject({
  playerExternalId: z.unknown().optional(),
  gamesPlayed: z.unknown().optional(),
  minutes: z.unknown().optional(),
  points: z.unknown().optional(),
  rebounds: z.unknown().optional(),
  offensiveRebounds: z.unknown().optional(),
  defensiveRebounds: z.unknown().optional(),
  assists: z.unknown().optional(),
  steals: z.unknown().optional(),
  blocks: z.unknown().optional(),
  turnovers: z.unknown().optional(),
  fgm: z.unknown().optional(),
  fga: z.unknown().optional(),
  tpm: z.unknown().optional(),
  tpa: z.unknown().optional(),
  ftm: z.unknown().optional(),
  fta: z.unknown().optional(),
  per: z.unknown().optional(),
  boxPlusMinus: z.unknown().optional(),
  usageRate: z.unknown().optional(),
  tsPct: z.unknown().optional(),
  efgPct: z.unknown().optional(),
});
export type SeasonStatsInput = z.infer<typeof seasonStatsInputSchema>;
export const stintInputSchema = z.looseObject({
  playerExternalId: z.unknown().optional(),
  teamExternalId: z.unknown().optional(),
  gamesPlayed: z.unknown().optional(),
  minutes: z.unknown().optional(),
});
export type StintInput = z.infer<typeof stintInputSchema>;
export const rosterInputSchema = z.looseObject({
  externalId: z.unknown().optional(),
  playerExternalId: z.unknown().optional(),
  firstName: z.unknown().optional(),
  lastName: z.unknown().optional(),
  position: z.unknown().optional(),
  secondaryPositions: z.unknown().optional(),
  heightInches: z.unknown().optional(),
  weightLbs: z.unknown().optional(),
  teamExternalId: z.unknown().optional(),
  summaryRatings: z.unknown().optional(),
  ratings: z.unknown().optional(),
  tendencies: z.unknown().optional(),
  anchors: z.unknown().optional(),
  provenance: z.unknown().optional(),
  ratingProfile: z.unknown().optional(),
  selectionScore: z.unknown().optional(),
});
export type RosterInput = z.infer<typeof rosterInputSchema>;
export const rawAnchorsSchema = z.looseObject({
  fieldGoalPct: z.unknown().optional(),
  threePointPct: z.unknown().optional(),
  freeThrowPct: z.unknown().optional(),
  threePointAttemptRate: z.unknown().optional(),
  freeThrowAttemptRate: z.unknown().optional(),
});
export type RawAnchors = z.infer<typeof rawAnchorsSchema>;
export function poolDir(): string {
  return join(PUBLIC_DATA, 'pools');
}
export const SCHEMA_VERSION = POOL_SCHEMA_VERSION;
export const MIN_TEAM_GAMES = 40;
export const CONFIDENCE_POLICY_VERSION = 'policy-v2';
export const MAX_LOW_CONFIDENCE_SHARE = 0.4;
export const MAX_LOW_CONFIDENCE_PLAYER_SHARE = 0.25;
export function numFrom(value: unknown, fallback = 0): number {
  return safeFloat(value, fallback);
}
export function nullableFrom(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  let n: number;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return null;
    }
    n = Number(trimmed);
  } else {
    n = Number(value);
  }
  if (Number.isNaN(n)) {
    return null;
  }
  return n;
}
export type SeasonData = {
  rosterByExtId: Record<string, RosterInput>;
  stintsByTeam: Record<string, StintInput[]>;
  statsByPlayer: Record<string, SeasonStatsInput>;
};
export type PoolPlayer = {
  schemaVersion: number;
  playerId: string;
  franchiseId: string;
  eraId: string;
  seasonKey: string;
  firstName: string;
  lastName: string;
  displayName: string;
  playerExternalId: string;
  altIds: Pick<
    NonNullable<PeakPlayerSeason['altIds']>,
    'bbref' | 'nbaHeadshotAvailable' | 'photoUrl'
  > | null;
  positions: Pick<
    PeakPlayerSeason['positions'],
    'primary' | 'secondary' | 'playable' | 'sourceLabels' | 'normalizationVersion'
  >;
  heightInches: PeakPlayerSeason['heightInches'];
  weightLbs: PeakPlayerSeason['weightLbs'];
  eligibility: Pick<
    PeakPlayerSeason['eligibility'],
    'minimumTeamGames' | 'teamGames' | 'teamMinutes'
  >;
  selectionScore: number;
  selectionScoreVersion: string;
  stats: PlayerSeasonStats;
  historicalTeamIdentity: {
    teamId: string;
    displayName: string;
    city: string;
    abbreviation: string | null;
    seasonKey: string;
    lineageRuleVersion: string;
  };
  summaryRatings: SummaryRatings;
  ratingProfile?: RatingProfile;
  detailedRatings: SimulationRatings;
  tendencies: SimulationTendencies;
  anchors: SimulationAnchors;
  provenance: ProvenanceMap;
  source: Pick<
    PeakPlayerSeason['source'],
    | 'dataVersion'
    | 'ratingsVersion'
    | 'selectionScoreVersion'
    | 'sourceVersion'
    | 'derivationMethodVersion'
    | 'lineageRuleVersion'
  >;
  reconstructedThreePoint?: PeakPlayerSeason['reconstructedThreePoint'];
};
export type Pool = {
  schemaVersion: number;
  dataVersion: string;
  franchiseId: string;
  eraId: string;
  eligibility: {
    minimumTeamGames: number;
  };
  coverageSummary: CoverageSummary;
  players: PoolPlayer[];
};
export type PoolBuildFailure = {
  reason: UnavailabilityReason;
  detail: string;
  firstSupportedSeason?: string;
};
export function failure(
  reason: UnavailabilityReason,
  detail: string,
  firstSupportedSeason?: string,
): PoolBuildFailure {
  return {
    reason,
    detail,
    ...(firstSupportedSeason !== undefined ? { firstSupportedSeason } : {}),
  };
}
export function asNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number') {
    return value;
  }
  return null;
}
export function listSeasonKeys(): string[] {
  return readdirSync(NBA_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter(
      (name) =>
        fileExists(join(NBA_ROOT, name, 'roster.json')) ||
        fileExists(join(NBA_ROOT, name, 'stints.json')),
    )
    .sort();
}
export function formatList(values: readonly string[]): string {
  return `[${values.map((value) => `'${value}'`).join(', ')}]`;
}
