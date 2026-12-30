import type { TradeLeagueSnapshot, TradePlayer, TradeProposal } from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_CAP_LINE_DOLLARS,
  CAP_RUSH_FIRST_APRON_DOLLARS,
  CAP_RUSH_HARD_LIMIT_DOLLARS,
} from '@hoop-rush/data-contracts';

export interface TradeApronThresholds {
  readonly salaryCapDollars: number;
  readonly firstApronDollars: number;
  readonly secondApronDollars: number;
}

/** Cap Rush's cap/apron ladder reused as the trade lab's default payroll ladder. */
export const DEFAULT_TRADE_APRON_THRESHOLDS: TradeApronThresholds = {
  salaryCapDollars: CAP_RUSH_CAP_LINE_DOLLARS,
  firstApronDollars: CAP_RUSH_FIRST_APRON_DOLLARS,
  secondApronDollars: CAP_RUSH_HARD_LIMIT_DOLLARS,
};

export const TRADE_EXPANDED_MATCHING_ROUNDING_DOLLARS = 250_000;
export const TRADE_EXPANDED_MATCHING_BUFFER_DOLLARS = 7_500_000;

export type TradePayrollTier = 'below-first-apron' | 'first-apron' | 'second-apron';

export type TradeViolationCode =
  | 'empty-trade'
  | 'same-team'
  | 'unknown-team'
  | 'unknown-player'
  | 'player-not-owned'
  | 'duplicate-player'
  | 'unknown-asset'
  | 'asset-not-owned'
  | 'duplicate-asset'
  | 'below-first-apron-matching'
  | 'first-apron-matching'
  | 'second-apron-matching'
  | 'second-apron-aggregation'
  | 'stepien-rule';

export interface TradeViolation {
  readonly code: TradeViolationCode;
  readonly teamId: string | null;
  readonly message: string;
}

export interface TeamSalaryMatching {
  readonly teamId: string;
  readonly outgoingSalaryDollars: number;
  readonly incomingSalaryDollars: number;
  readonly allowedIncomingDollars: number;
  readonly projectedPayrollDollars: number;
  readonly tier: TradePayrollTier;
  readonly aggregationAllowed: boolean;
  readonly capSpaceAvailableDollars: number;
  readonly expandedMatchingLimitDollars: number;
}

export interface TeamTradeLegality {
  readonly teamId: string;
  readonly matching: TeamSalaryMatching | null;
  readonly violations: readonly TradeViolation[];
}

export interface TradeLegalityResult {
  readonly legal: boolean;
  readonly violations: readonly TradeViolation[];
  readonly teams: readonly TeamTradeLegality[];
}

export function formatTradeDollars(dollars: number): string {
  const rounded = Math.round(dollars);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rounded < 0 ? `-$${digits}` : `$${digits}`;
}

/**
 * Expanded matching bands below the first apron (2023 CBA shape):
 * - small outgoing salaries: 200% + $250k capped by outgoing + $7.5M
 * - mid outgoing salaries: outgoing + $7.5M
 * - large outgoing salaries: 125% + $250k
 * The allowed incoming salary is the greater of the expanded branch and the
 * 125% branch.
 */
export function expandedMatchingLimit(outgoingSalaryDollars: number): number {
  if (!Number.isInteger(outgoingSalaryDollars) || outgoingSalaryDollars < 0) {
    throw new Error(
      `expandedMatchingLimit requires a nonnegative integer salary (got ${String(outgoingSalaryDollars)})`,
    );
  }
  const percentBranch = 2 * outgoingSalaryDollars + TRADE_EXPANDED_MATCHING_ROUNDING_DOLLARS;
  const bufferBranch = outgoingSalaryDollars + TRADE_EXPANDED_MATCHING_BUFFER_DOLLARS;
  const expandedBranch = Math.min(percentBranch, bufferBranch);
  const largeBranch = Math.floor(
    outgoingSalaryDollars * 1.25 + TRADE_EXPANDED_MATCHING_ROUNDING_DOLLARS,
  );
  return Math.max(expandedBranch, largeBranch);
}

export function tradeTeamPayrollDollars(snapshot: TradeLeagueSnapshot, teamId: string): number {
  let total = 0;
  for (const player of snapshot.players) {
    if (player.teamId === teamId) total += player.contract.salaryDollars;
  }
  return total;
}

function tierForProjectedPayroll(
  projectedPayrollDollars: number,
  thresholds: TradeApronThresholds,
): TradePayrollTier {
  if (projectedPayrollDollars > thresholds.secondApronDollars) return 'second-apron';
  if (projectedPayrollDollars > thresholds.firstApronDollars) return 'first-apron';
  return 'below-first-apron';
}

function matchingViolation(
  teamName: string,
  tier: TradePayrollTier,
  matching: {
    outgoing: number;
    incoming: number;
    allowed: number;
  },
): TradeViolation {
  const { outgoing, incoming, allowed } = matching;
  const shortfall = incoming - allowed;
  if (tier === 'below-first-apron') {
    return {
      code: 'below-first-apron-matching',
      teamId: null,
      message: `${teamName} is below the first apron and can take back at most ${formatTradeDollars(allowed)} under expanded matching bands (outgoing ${formatTradeDollars(outgoing)}, incoming ${formatTradeDollars(incoming)}); exceed by ${formatTradeDollars(shortfall)}.`,
    };
  }
  if (tier === 'first-apron') {
    return {
      code: 'first-apron-matching',
      teamId: null,
      message: `${teamName} projects over the first apron and must match salaries dollar-for-dollar (100% outgoing): can take back at most ${formatTradeDollars(outgoing)} but would receive ${formatTradeDollars(incoming)} (over by ${formatTradeDollars(shortfall)}).`,
    };
  }
  return {
    code: 'second-apron-matching',
    teamId: null,
    message: `${teamName} projects over the second apron and can take back at most ${formatTradeDollars(outgoing)} (100% matching) but would receive ${formatTradeDollars(incoming)} (over by ${formatTradeDollars(shortfall)}).`,
  };
}

interface StructuralMaps {
  readonly teamById: ReadonlyMap<string, TradeLeagueSnapshot['teams'][number]>;
  readonly playerById: ReadonlyMap<string, TradePlayer>;
  readonly assetOwnerById: ReadonlyMap<string, string>;
}

function buildMaps(snapshot: TradeLeagueSnapshot): StructuralMaps {
  const teamById = new Map<string, TradeLeagueSnapshot['teams'][number]>();
  const playerById = new Map<string, TradePlayer>();
  const assetOwnerById = new Map<string, string>();
  for (const team of snapshot.teams) {
    teamById.set(team.teamId, team);
    for (const asset of team.draftAssets) {
      assetOwnerById.set(asset.assetId, team.teamId);
    }
  }
  for (const player of snapshot.players) {
    playerById.set(player.playerId, player);
  }
  return { teamById, playerById, assetOwnerById };
}

function structuralViolations(
  snapshot: TradeLeagueSnapshot,
  proposal: TradeProposal,
  maps: StructuralMaps,
): TradeViolation[] {
  const violations: TradeViolation[] = [];
  const [firstSide, secondSide] = proposal.sides;
  const assetCount =
    firstSide.playerIds.length +
    firstSide.assetIds.length +
    secondSide.playerIds.length +
    secondSide.assetIds.length;
  if (assetCount === 0) {
    violations.push({
      code: 'empty-trade',
      teamId: null,
      message: 'Trade rejected: both teams would send nothing.',
    });
  }

  for (const side of proposal.sides) {
    if (!maps.teamById.has(side.teamId)) {
      violations.push({
        code: 'unknown-team',
        teamId: side.teamId,
        message: `Trade rejected: unknown team ${side.teamId}.`,
      });
    }
  }
  if (firstSide.teamId === secondSide.teamId) {
    violations.push({
      code: 'same-team',
      teamId: firstSide.teamId,
      message: `Trade rejected: ${firstSide.teamId} cannot trade with itself.`,
    });
  }

  const seenPlayers = new Set<string>();
  const seenAssets = new Set<string>();
  for (const side of proposal.sides) {
    const teamName = maps.teamById.get(side.teamId)?.displayName ?? side.teamId;
    for (const playerId of side.playerIds) {
      if (seenPlayers.has(playerId)) {
        violations.push({
          code: 'duplicate-player',
          teamId: side.teamId,
          message: `Trade rejected: player ${playerId} appears more than once.`,
        });
        continue;
      }
      seenPlayers.add(playerId);
      const player = maps.playerById.get(playerId);
      if (player === undefined) {
        violations.push({
          code: 'unknown-player',
          teamId: side.teamId,
          message: `Trade rejected: ${teamName} does not have player ${playerId} in the league snapshot.`,
        });
      } else if (player.teamId !== side.teamId) {
        violations.push({
          code: 'player-not-owned',
          teamId: side.teamId,
          message: `Trade rejected: ${teamName} cannot send ${player.displayName}; ${player.teamId} owns his contract.`,
        });
      }
    }
    for (const assetId of side.assetIds) {
      if (seenAssets.has(assetId)) {
        violations.push({
          code: 'duplicate-asset',
          teamId: side.teamId,
          message: `Trade rejected: draft asset ${assetId} appears more than once.`,
        });
        continue;
      }
      seenAssets.add(assetId);
      const owner = maps.assetOwnerById.get(assetId);
      if (owner === undefined) {
        violations.push({
          code: 'unknown-asset',
          teamId: side.teamId,
          message: `Trade rejected: ${teamName} cannot send unknown draft asset ${assetId}.`,
        });
      } else if (owner !== side.teamId) {
        violations.push({
          code: 'asset-not-owned',
          teamId: side.teamId,
          message: `Trade rejected: ${teamName} does not own draft asset ${assetId} (owned by ${owner}).`,
        });
      }
    }
  }
  return violations;
}

/**
 * Validates a two-team trade: structural ownership/dup checks plus modern
 * apron salary matching. Apron tiers are judged on each team's projected
 * post-trade payroll:
 * - below the first apron: expanded matching bands (or cap-space absorption)
 * - over the first apron: strict 100% dollar-for-dollar matching
 * - over the second apron: 100% matching and no salary aggregation
 */
export function validateTrade(
  snapshot: TradeLeagueSnapshot,
  proposal: TradeProposal,
  thresholds: TradeApronThresholds = DEFAULT_TRADE_APRON_THRESHOLDS,
): TradeLegalityResult {
  const maps = buildMaps(snapshot);
  const structural = structuralViolations(snapshot, proposal, maps);
  if (structural.length > 0) {
    return {
      legal: false,
      violations: structural,
      teams: proposal.sides.map((side) => ({
        teamId: side.teamId,
        matching: null,
        violations: structural.filter((violation) => violation.teamId === side.teamId),
      })),
    };
  }

  const violations: TradeViolation[] = [];
  const teamResults: TeamTradeLegality[] = [];
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    const otherSide = proposal.sides[1 - sideIndex];
    if (side === undefined || otherSide === undefined) continue;
    const team = maps.teamById.get(side.teamId);
    if (team === undefined) continue;

    const outgoingPlayers: TradePlayer[] = [];
    for (const playerId of side.playerIds) {
      const player = maps.playerById.get(playerId);
      if (player !== undefined) outgoingPlayers.push(player);
    }
    const incomingPlayers: TradePlayer[] = [];
    for (const playerId of otherSide.playerIds) {
      const player = maps.playerById.get(playerId);
      if (player !== undefined) incomingPlayers.push(player);
    }

    const outgoingSalaryDollars = outgoingPlayers.reduce(
      (total, player) => total + player.contract.salaryDollars,
      0,
    );
    const incomingSalaryDollars = incomingPlayers.reduce(
      (total, player) => total + player.contract.salaryDollars,
      0,
    );
    const payrollDollars = tradeTeamPayrollDollars(snapshot, side.teamId);
    const projectedPayrollDollars = payrollDollars - outgoingSalaryDollars + incomingSalaryDollars;
    const tier = tierForProjectedPayroll(projectedPayrollDollars, thresholds);
    const capSpaceAvailableDollars = Math.max(
      0,
      thresholds.salaryCapDollars - (payrollDollars - outgoingSalaryDollars),
    );
    const expandedMatchingLimitDollars = expandedMatchingLimit(outgoingSalaryDollars);
    const aggregationAllowed = tier !== 'second-apron';
    const allowedIncomingDollars =
      tier === 'below-first-apron'
        ? Math.max(expandedMatchingLimitDollars, capSpaceAvailableDollars)
        : outgoingSalaryDollars;

    const matching: TeamSalaryMatching = {
      teamId: side.teamId,
      outgoingSalaryDollars,
      incomingSalaryDollars,
      allowedIncomingDollars,
      projectedPayrollDollars,
      tier,
      aggregationAllowed,
      capSpaceAvailableDollars,
      expandedMatchingLimitDollars,
    };

    const teamViolations: TradeViolation[] = [];
    if (incomingSalaryDollars > allowedIncomingDollars) {
      const violation = matchingViolation(team.displayName, tier, {
        outgoing: outgoingSalaryDollars,
        incoming: incomingSalaryDollars,
        allowed: allowedIncomingDollars,
      });
      teamViolations.push({ ...violation, teamId: side.teamId });
    }

    if (tier === 'second-apron' && incomingPlayers.length > 0 && outgoingPlayers.length > 1) {
      const largestSingleOutgoing = Math.max(
        ...outgoingPlayers.map((player) => player.contract.salaryDollars),
      );
      if (incomingSalaryDollars > largestSingleOutgoing) {
        teamViolations.push({
          code: 'second-apron-aggregation',
          teamId: side.teamId,
          message: `${team.displayName} projects over the second apron and cannot aggregate ${String(outgoingPlayers.length)} outgoing salaries (${formatTradeDollars(outgoingSalaryDollars)} combined, largest single ${formatTradeDollars(largestSingleOutgoing)}) to match ${formatTradeDollars(incomingSalaryDollars)} incoming.`,
        });
      }
    }

    // Stepien Rule: trading away future 1st-round picks cannot leave a team
    // without a 1st-round pick in two consecutive future draft years.
    const outgoingAssetIds = new Set(side.assetIds);
    const outgoingFirstYears = new Set<number>();
    const remainingFirstYears = new Set<number>();
    let maxOwnedFirstYear = snapshot.seasonYear;
    for (const asset of team.draftAssets) {
      if (asset.kind !== 'pick' || asset.round !== 1) continue;
      if (asset.year > maxOwnedFirstYear) maxOwnedFirstYear = asset.year;
      if (outgoingAssetIds.has(asset.assetId)) {
        outgoingFirstYears.add(asset.year);
      } else {
        remainingFirstYears.add(asset.year);
      }
    }
    if (outgoingFirstYears.size > 0) {
      const otherTeam = maps.teamById.get(otherSide.teamId);
      const incomingAssetIds = new Set(otherSide.assetIds);
      if (otherTeam !== undefined) {
        for (const asset of otherTeam.draftAssets) {
          if (asset.kind === 'pick' && asset.round === 1 && incomingAssetIds.has(asset.assetId)) {
            remainingFirstYears.add(asset.year);
          }
        }
      }
      const checkedPairs = new Set<string>();
      for (const year of [...outgoingFirstYears].sort((a, b) => a - b)) {
        for (const startYear of [year - 1, year]) {
          // Only evaluate consecutive pairs inside the snapshot's known future-pick window.
          if (startYear <= snapshot.seasonYear || startYear + 1 > maxOwnedFirstYear) continue;
          const pairKey = `${String(startYear)}-${String(startYear + 1)}`;
          if (checkedPairs.has(pairKey)) continue;
          checkedPairs.add(pairKey);
          if (!remainingFirstYears.has(startYear) && !remainingFirstYears.has(startYear + 1)) {
            teamViolations.push({
              code: 'stepien-rule',
              teamId: side.teamId,
              message: `${team.displayName} cannot trade away consecutive future 1st-round picks (${String(startYear)} and ${String(startYear + 1)}) without holding another 1st-round pick in either year (Stepien Rule).`,
            });
          }
        }
      }
    }

    violations.push(...teamViolations);
    teamResults.push({
      teamId: side.teamId,
      matching,
      violations: teamViolations,
    });
  }

  return {
    legal: violations.length === 0,
    violations,
    teams: teamResults,
  };
}
