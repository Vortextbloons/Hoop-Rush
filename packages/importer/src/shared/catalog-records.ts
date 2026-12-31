import {
  SEASON_DURABILITY_VERSION,
  SEASON_STAMINA_VERSION,
  playerVersionId,
  type Position,
} from '@hoop-rush/data-contracts';
import { canonicalPlayerName } from '../identity.ts';
import { clamp } from '../json.ts';
export { clamp };
import { normalizePositionLabels, primaryPositionForSource } from '../positions/normalize.ts';
import { positionOverrideFor } from '../positions/overrides.ts';

export type JsonRecord = Record<string, unknown>;

export function eraIdOf(seasonKey: string): string {
  const start = Number(seasonKey.slice(0, 4));
  return `${String(Math.floor(start / 10) * 10)}s`;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null ? (value as JsonRecord) : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function numberOf(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function stringOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function summaryAnchors(anchors: JsonRecord): JsonRecord {
  return {
    gamesPlayed: Math.round(numberOf(anchors.gamesPlayed)),
    minutesPerGame: numberOf(anchors.minutesPerGame),
    pointsPerGame: numberOf(anchors.pointsPerGame),
    fieldGoalAttemptsPerGame: numberOf(anchors.fieldGoalAttemptsPerGame),
    reboundsPerGame: numberOf(anchors.reboundsPerGame),
    offensiveReboundsPerGame: numberOf(anchors.offensiveReboundsPerGame),
    defensiveReboundsPerGame: numberOf(anchors.defensiveReboundsPerGame),
    assistsPerGame: numberOf(anchors.assistsPerGame),
    stealsPerGame: numberOf(anchors.stealsPerGame),
    blocksPerGame: numberOf(anchors.blocksPerGame),
    turnoversPerGame: numberOf(anchors.turnoversPerGame),
    fieldGoalPct: numberOf(anchors.fieldGoalPct),
    threePointPct: typeof anchors.threePointPct === 'number' ? anchors.threePointPct : null,
    freeThrowPct: numberOf(anchors.freeThrowPct),
    threePointAttemptRate:
      typeof anchors.threePointAttemptRate === 'number' ? anchors.threePointAttemptRate : null,
    freeThrowAttemptRate: numberOf(anchors.freeThrowAttemptRate),
    threePointPctShrunk:
      typeof anchors.threePointPctShrunk === 'number' ? anchors.threePointPctShrunk : null,
    freeThrowPctShrunk:
      typeof anchors.freeThrowPctShrunk === 'number' ? anchors.freeThrowPctShrunk : null,
    threePointPctPrior:
      typeof anchors.threePointPctPrior === 'number' ? anchors.threePointPctPrior : null,
    freeThrowPctPrior:
      typeof anchors.freeThrowPctPrior === 'number' ? anchors.freeThrowPctPrior : null,
    rateShrinkAttempts: Math.round(numberOf(anchors.rateShrinkAttempts, 0)),
  };
}

export interface CatalogPlayerSource {
  readonly externalId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly position: string;
  readonly secondaryPositions: readonly string[];
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly age: number;
  readonly draftYear: number;
  readonly ratings: JsonRecord;
  readonly tendencies: JsonRecord;
  readonly anchors: JsonRecord;
  readonly summaryRatings: { overallRating: number; offenseRating: number; defenseRating: number };
}

export function playerCandidateBaseOf(input: {
  readonly player: CatalogPlayerSource;
  readonly franchiseId: string;
  readonly eraId: string;
  readonly seasonKey: string;
  readonly draftCatalogByVersion: ReadonlyMap<string, JsonRecord>;
  readonly priorRosterIds: ReadonlySet<string>;
}): JsonRecord {
  const { player, franchiseId, eraId, seasonKey } = input;
  const playerId = `p-${player.externalId}`;
  const versionId = playerVersionId(playerId, franchiseId, eraId, seasonKey);
  const labels = normalizePositionLabels([player.position, ...player.secondaryPositions]);
  const override = positionOverrideFor(player.externalId);
  const playable: Position[] = [
    ...new Set<Position>([
      ...(labels.detailed.length > 0 ? labels.detailed : ['SF' as Position]),
      ...(override !== null ? [override.primary, ...override.secondary] : []),
    ]),
  ].sort();
  const primary =
    override?.primary ??
    (playable.includes(primaryPositionForSource(player.position))
      ? primaryPositionForSource(player.position)
      : (playable[0] ?? 'SF'));
  const secondary = playable.filter((position) => position !== primary);
  const [canonicalFirstName, canonicalLastName] = canonicalPlayerName(
    player.externalId,
    player.firstName,
    player.lastName,
  );
  const minutesPerGame = numberOf(player.anchors.minutesPerGame, 0);
  const gamesPlayed = Math.round(numberOf(player.anchors.gamesPlayed, 0));
  const existing = input.draftCatalogByVersion.get(versionId);
  const stamina =
    existing !== undefined && typeof existing.stamina === 'object' && existing.stamina !== null
      ? (existing.stamina as JsonRecord)
      : {
          rating: Math.round(
            clamp(
              45 +
                (Math.min(minutesPerGame, 36) / 36) * 28 +
                (player.age <= 27 ? 8 : player.age <= 31 ? 4 : 0),
              45,
              95,
            ),
          ),
          historicalMpg: minutesPerGame,
          derivationVersion: SEASON_STAMINA_VERSION,
        };
  const durability =
    existing !== undefined &&
    typeof existing.durability === 'object' &&
    existing.durability !== null
      ? (existing.durability as JsonRecord)
      : {
          rating: Math.round(
            clamp(
              55 + (Math.min(gamesPlayed, 82) / 82) * 35 - Math.max(0, player.age - 30) * 1.5,
              45,
              95,
            ),
          ),
          derivationVersion: SEASON_DURABILITY_VERSION,
        };
  return {
    playerVersionId: versionId,
    playerId,
    franchiseId,
    eraId,
    seasonKey,
    displayName: `${canonicalFirstName} ${canonicalLastName}`.trim(),
    playerExternalId: player.externalId,
    positions: { primary, secondary, playable, normalizationVersion: 'position-v5' },
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    summaryRatings: player.summaryRatings,
    detailedRatings: player.ratings,
    tendencies: player.tendencies,
    stamina,
    durability,
    anchors: summaryAnchors(player.anchors),
    age: clamp(player.age, 18, 45),
    isRookie:
      player.draftYear > 0
        ? player.draftYear === Number(seasonKey.slice(0, 4))
        : player.age <= 23 && !input.priorRosterIds.has(player.externalId),
  };
}
