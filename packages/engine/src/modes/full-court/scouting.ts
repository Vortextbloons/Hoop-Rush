import type {
  CapRushSourcePlayer,
  PlayerVersionId,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { compareStrings } from '../../domain/math.ts';

/**
 * Roster reads from catalog traits: usage tiers and shot-zone frequencies shared
 * with opponent film, plus lineup fit findings. No projection, comparison, or
 * game result is invented here.
 */

export type FullCourtUsageTier = 'low' | 'balanced' | 'high' | 'heavy';

export type FullCourtScoutField = keyof SimulationRatings | keyof SimulationTendencies;

export type FullCourtShotZone =
  'rim' | 'short-mid' | 'long-mid' | 'corner-three' | 'above-break-three';

export interface FullCourtShotZoneRead {
  readonly zone: FullCourtShotZone;
  readonly frequency: number;
}

export type FullCourtLineupFindingCode =
  | 'multiple-creators'
  | 'spacing-volume'
  | 'playmaking-depth'
  | 'rim-protection'
  | 'perimeter-defense'
  | 'glass-control'
  | 'roster-depth'
  | 'no-primary-creator'
  | 'no-spacing'
  | 'thin-spacing'
  | 'no-rim-protection'
  | 'no-perimeter-stopper'
  | 'weak-defensive-glass'
  | 'turnover-risk'
  | 'thin-depth';

export interface FullCourtLineupEvidence {
  readonly playerVersionId: PlayerVersionId;
  readonly displayName: string;
  readonly field: FullCourtScoutField;
  readonly value: number;
}

export interface FullCourtLineupFinding {
  readonly code: FullCourtLineupFindingCode;
  readonly evidence: readonly FullCourtLineupEvidence[];
}

export interface FullCourtLineupUsageEntry {
  readonly playerVersionId: PlayerVersionId;
  readonly displayName: string;
  readonly usageRate: number;
  readonly tier: FullCourtUsageTier;
}

export interface FullCourtLineupFitReport {
  readonly tier: 'paid';
  readonly rosterVersionIds: readonly PlayerVersionId[];
  readonly rosterSize: number;
  readonly usageHierarchy: readonly FullCourtLineupUsageEntry[];
  readonly strengths: readonly FullCourtLineupFinding[];
  readonly gaps: readonly FullCourtLineupFinding[];
}

export function fullCourtUsageTier(usageRate: number): FullCourtUsageTier {
  if (usageRate < 14) return 'low';
  if (usageRate < 21) return 'balanced';
  if (usageRate < 26) return 'high';
  return 'heavy';
}

function isFloorSpacer(ratings: SimulationRatings, tendencies: SimulationTendencies): boolean {
  return ratings.threePoint >= 62 && tendencies.threePointRate >= 18;
}

function isRimProtector(ratings: SimulationRatings): boolean {
  return ratings.interiorDefense >= 66 && ratings.block >= 62;
}

function isPerimeterStopper(ratings: SimulationRatings): boolean {
  return ratings.perimeterDefense >= 66;
}

function lineupEvidence(
  players: readonly CapRushSourcePlayer[],
  fieldOf: (player: CapRushSourcePlayer) => { field: FullCourtScoutField; value: number },
): readonly FullCourtLineupEvidence[] {
  return players
    .map((player) => {
      const { field, value } = fieldOf(player);
      return {
        playerVersionId: player.playerVersionId,
        displayName: player.displayName,
        field,
        value,
      };
    })
    .sort(
      (left, right) =>
        right.value - left.value || compareStrings(left.playerVersionId, right.playerVersionId),
    );
}

/**
 * Roster-level fit from catalog traits. Findings report counts and the players
 * behind them; they never claim how the five will actually play.
 */
export function fullCourtLineupFitReport(
  roster: readonly CapRushSourcePlayer[],
): FullCourtLineupFitReport {
  const creators = roster.filter((player) => player.profile.tendencies.usageRate >= 24);
  const spacers = roster.filter((player) =>
    isFloorSpacer(player.profile.ratings, player.profile.tendencies),
  );
  const playmakers = roster.filter(
    (player) => player.profile.tendencies.passRate >= 11 || player.profile.ratings.passing >= 68,
  );
  const rimProtectors = roster.filter((player) => isRimProtector(player.profile.ratings));
  const perimeterDefenders = roster.filter((player) => isPerimeterStopper(player.profile.ratings));
  const rebounders = roster.filter((player) => player.profile.ratings.defensiveRebound >= 62);
  const turnoverProne = roster.filter((player) => player.profile.tendencies.turnoverRate >= 17);

  const strengths: FullCourtLineupFinding[] = [];
  const gaps: FullCourtLineupFinding[] = [];
  if (creators.length >= 2) {
    strengths.push({
      code: 'multiple-creators',
      evidence: lineupEvidence(creators, (player) => ({
        field: 'usageRate',
        value: player.profile.tendencies.usageRate,
      })),
    });
  }
  if (spacers.length >= 2) {
    strengths.push({
      code: 'spacing-volume',
      evidence: lineupEvidence(spacers, (player) => ({
        field: 'threePoint',
        value: player.profile.ratings.threePoint,
      })),
    });
  }
  if (playmakers.length >= 2) {
    strengths.push({
      code: 'playmaking-depth',
      evidence: lineupEvidence(playmakers, (player) => ({
        field: 'passRate',
        value: player.profile.tendencies.passRate,
      })),
    });
  }
  if (rimProtectors.length >= 1) {
    strengths.push({
      code: 'rim-protection',
      evidence: lineupEvidence(rimProtectors, (player) => ({
        field: 'interiorDefense',
        value: player.profile.ratings.interiorDefense,
      })),
    });
  }
  if (perimeterDefenders.length >= 2) {
    strengths.push({
      code: 'perimeter-defense',
      evidence: lineupEvidence(perimeterDefenders, (player) => ({
        field: 'perimeterDefense',
        value: player.profile.ratings.perimeterDefense,
      })),
    });
  }
  if (rebounders.length >= 2) {
    strengths.push({
      code: 'glass-control',
      evidence: lineupEvidence(rebounders, (player) => ({
        field: 'defensiveRebound',
        value: player.profile.ratings.defensiveRebound,
      })),
    });
  }
  if (roster.length >= 9) {
    strengths.push({ code: 'roster-depth', evidence: [] });
  }

  if (creators.length === 0) gaps.push({ code: 'no-primary-creator', evidence: [] });
  if (spacers.length === 0) gaps.push({ code: 'no-spacing', evidence: [] });
  else if (spacers.length === 1) {
    gaps.push({
      code: 'thin-spacing',
      evidence: lineupEvidence(spacers, (player) => ({
        field: 'threePoint',
        value: player.profile.ratings.threePoint,
      })),
    });
  }
  if (rimProtectors.length === 0) gaps.push({ code: 'no-rim-protection', evidence: [] });
  if (perimeterDefenders.length === 0) {
    gaps.push({ code: 'no-perimeter-stopper', evidence: [] });
  }
  if (rebounders.length === 0) gaps.push({ code: 'weak-defensive-glass', evidence: [] });
  if (turnoverProne.length >= 2) {
    gaps.push({
      code: 'turnover-risk',
      evidence: lineupEvidence(turnoverProne, (player) => ({
        field: 'turnoverRate',
        value: player.profile.tendencies.turnoverRate,
      })),
    });
  }
  if (roster.length > 0 && roster.length < 8) {
    gaps.push({ code: 'thin-depth', evidence: [] });
  }

  const usageHierarchy = [...roster]
    .sort(
      (left, right) =>
        right.profile.tendencies.usageRate - left.profile.tendencies.usageRate ||
        compareStrings(left.playerVersionId, right.playerVersionId),
    )
    .map((player) => ({
      playerVersionId: player.playerVersionId,
      displayName: player.displayName,
      usageRate: player.profile.tendencies.usageRate,
      tier: fullCourtUsageTier(player.profile.tendencies.usageRate),
    }));

  return {
    tier: 'paid',
    rosterVersionIds: roster.map((player) => player.playerVersionId),
    rosterSize: roster.length,
    usageHierarchy,
    strengths,
    gaps,
  };
}
