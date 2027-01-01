import type { TradeLeagueSnapshot, TradePlayer, TradeProposal } from '@hoop-rush/data-contracts';
import { CAP_RUSH_CAP_LINE_DOLLARS, CAP_RUSH_FIRST_APRON_DOLLARS, CAP_RUSH_HARD_LIMIT_DOLLARS } from '@hoop-rush/data-contracts';

export interface TradeApronThresholds {
  readonly salaryCapDollars: number;
  readonly firstApronDollars: number;
  readonly secondApronDollars: number;
}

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
  | 'no-trade-clause'
  | 'duplicate-player'
  | 'unknown-asset'
  | 'asset-not-owned'
  | 'duplicate-asset'
  | 'below-first-apron-matching'
  | 'first-apron-matching'
  | 'second-apron-matching'
  | 'second-apron-aggregation'
  | 'second-apron-pick-frozen'
  | 'stepien-rule'
  | 'recently-signed-lock';

/** December-15 lock slot: no trades of just-signed players before this regular-season slot. */
export const TRADE_RECENTLY_SIGNED_LOCK_SLOT = 25;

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

/**
 * Cycle routing for multi-team proposals: the pieces on side `i` move to
 * side `i + 1` (wrapping), so side `i` receives the package sent by its
 * predecessor. For two-team deals this is exactly the other side.
 */
export function tradePredecessorIndex(sideCount: number, sideIndex: number): number {
  return (sideIndex - 1 + sideCount) % sideCount;
}

export function tradeDestinationIndex(sideCount: number, sideIndex: number): number {
  return (sideIndex + 1) % sideCount;
}

export function tradeIncomingRefs(
  proposal: TradeProposal,
  sideIndex: number,
): { readonly playerIds: readonly string[]; readonly assetIds: readonly string[] } {
  const predecessor = proposal.sides[tradePredecessorIndex(proposal.sides.length, sideIndex)];
  return predecessor === undefined ? { playerIds: [], assetIds: [] } : { playerIds: predecessor.playerIds, assetIds: predecessor.assetIds };
}

export function tradeDestinationTeamId(proposal: TradeProposal, sideIndex: number): string | null {
  const destination = proposal.sides[tradeDestinationIndex(proposal.sides.length, sideIndex)];
  return destination?.teamId ?? null;
}

export function formatTradeDollars(dollars: number): string {
  const rounded = Math.round(dollars);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rounded < 0 ? `-$${digits}` : `$${digits}`;
}

export function expandedMatchingLimit(outgoingSalaryDollars: number): number {
  if (!Number.isInteger(outgoingSalaryDollars) || outgoingSalaryDollars < 0) {
    throw new Error(`expandedMatchingLimit requires a nonnegative integer salary (got ${String(outgoingSalaryDollars)})`);
  }
  const percentBranch = 2 * outgoingSalaryDollars + TRADE_EXPANDED_MATCHING_ROUNDING_DOLLARS;
  const bufferBranch = outgoingSalaryDollars + TRADE_EXPANDED_MATCHING_BUFFER_DOLLARS;
  const expandedBranch = Math.min(percentBranch, bufferBranch);
  const largeBranch = Math.floor(outgoingSalaryDollars * 1.25 + TRADE_EXPANDED_MATCHING_ROUNDING_DOLLARS);
  return Math.max(expandedBranch, largeBranch);
}

export function tradeTeamPayrollDollars(snapshot: TradeLeagueSnapshot, teamId: string): number {
  return structuralDataFor(snapshot).payrollByTeam.get(teamId) ?? 0;
}

function tierForProjectedPayroll(projectedPayrollDollars: number, thresholds: TradeApronThresholds): TradePayrollTier {
  if (projectedPayrollDollars > thresholds.secondApronDollars) return 'second-apron';
  if (projectedPayrollDollars > thresholds.firstApronDollars) return 'first-apron';
  return 'below-first-apron';
}

function matchingViolation(
  teamName: string,
  tier: TradePayrollTier,
  matching: { outgoing: number; incoming: number; allowed: number },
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
  readonly assetById: ReadonlyMap<string, TradeLeagueSnapshot['teams'][number]['draftAssets'][number]>;
}

interface StructuralData extends StructuralMaps {
  readonly payrollByTeam: ReadonlyMap<string, number>;
}

const structuralCache = new WeakMap<TradeLeagueSnapshot, StructuralData>();

function buildStructuralData(snapshot: TradeLeagueSnapshot): StructuralData {
  const teamById = new Map<string, TradeLeagueSnapshot['teams'][number]>();
  const playerById = new Map<string, TradePlayer>();
  const assetOwnerById = new Map<string, string>();
  const assetById = new Map<string, TradeLeagueSnapshot['teams'][number]['draftAssets'][number]>();
  const payrollByTeam = new Map<string, number>();
  for (const team of snapshot.teams) {
    teamById.set(team.teamId, team);
    payrollByTeam.set(team.teamId, 0);
    for (const asset of team.draftAssets) {
      assetOwnerById.set(asset.assetId, team.teamId);
      assetById.set(asset.assetId, asset);
    }
  }
  for (const player of snapshot.players) {
    playerById.set(player.playerId, player);
    if (payrollByTeam.has(player.teamId)) {
      payrollByTeam.set(player.teamId, (payrollByTeam.get(player.teamId) ?? 0) + player.contract.salaryDollars);
    }
  }
  return { teamById, playerById, assetOwnerById, assetById, payrollByTeam };
}

function structuralDataFor(snapshot: TradeLeagueSnapshot): StructuralData {
  const cached = structuralCache.get(snapshot);
  if (cached !== undefined) return cached;
  const built = buildStructuralData(snapshot);
  structuralCache.set(snapshot, built);
  return built;
}

function structuralViolations(snapshot: TradeLeagueSnapshot, proposal: TradeProposal, maps: StructuralMaps): TradeViolation[] {
  const violations: TradeViolation[] = [];
  const assetCount = proposal.sides.reduce((total, side) => total + side.playerIds.length + side.assetIds.length, 0);
  if (assetCount === 0) {
    violations.push({ code: 'empty-trade', teamId: null, message: 'Trade rejected: both teams would send nothing.' });
  }

  for (const side of proposal.sides) {
    if (!maps.teamById.has(side.teamId)) {
      violations.push({ code: 'unknown-team', teamId: side.teamId, message: `Trade rejected: unknown team ${side.teamId}.` });
    }
  }
  const seenTeams = new Set<string>();
  for (const side of proposal.sides) {
    if (seenTeams.has(side.teamId)) {
      violations.push({
        code: 'same-team',
        teamId: side.teamId,
        message: `Trade rejected: ${side.teamId} cannot appear on more than one side.`,
      });
    }
    seenTeams.add(side.teamId);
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
      } else if (player.contract.noTradeClause === true) {
        violations.push({
          code: 'no-trade-clause',
          teamId: side.teamId,
          message: `Trade rejected: ${player.displayName} holds a no-trade clause and has vetoed the deal.`,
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
 * Fast legality-only path used by trade search: mirrors `validateTrade`'s
 * accept/reject decision without building violation messages or result
 * objects, and exits on the first failed check.
 */
export function isTradeProposalLegal(
  snapshot: TradeLeagueSnapshot,
  proposal: TradeProposal,
  thresholds?: TradeApronThresholds,
  assumeValidStructure = false,
): boolean {
  const data = structuralDataFor(snapshot);
  const { payrollByTeam, teamById, playerById, assetOwnerById } = data;
  const sides = proposal.sides;
  if (!assumeValidStructure) {
    let exchangeCount = 0;
    for (let sideIndex = 0; sideIndex < sides.length; sideIndex += 1) {
      const side = sides[sideIndex]!;
      exchangeCount += side.playerIds.length + side.assetIds.length;
      if (!teamById.has(side.teamId)) return false;
      for (let prior = 0; prior < sideIndex; prior += 1) {
        if (sides[prior]!.teamId === side.teamId) return false;
      }
    }
    if (exchangeCount === 0) return false;

    const seenPlayerIds: string[] = [];
    const seenAssetIds: string[] = [];
    for (let sideIndex = 0; sideIndex < sides.length; sideIndex += 1) {
      const side = sides[sideIndex]!;
      const playerIds = side.playerIds;
      for (let i = 0; i < playerIds.length; i += 1) {
        const playerId = playerIds[i]!;
        for (let prior = 0; prior < seenPlayerIds.length; prior += 1) {
          if (seenPlayerIds[prior] === playerId) return false;
        }
        seenPlayerIds.push(playerId);
        const player = playerById.get(playerId);
        if (player === undefined || player.teamId !== side.teamId || player.contract.noTradeClause === true) return false;
      }
      const assetIds = side.assetIds;
      for (let i = 0; i < assetIds.length; i += 1) {
        const assetId = assetIds[i]!;
        for (let prior = 0; prior < seenAssetIds.length; prior += 1) {
          if (seenAssetIds[prior] === assetId) return false;
        }
        seenAssetIds.push(assetId);
        const owner = assetOwnerById.get(assetId);
        if (owner === undefined || owner !== side.teamId) return false;
      }
    }
  }

  const resolvedThresholds = thresholds ?? snapshot.apronThresholds ?? DEFAULT_TRADE_APRON_THRESHOLDS;
  const frozenAssetIds = snapshot.frozenPickAssetIds;
  const frozenCount = assumeValidStructure || frozenAssetIds === undefined ? 0 : frozenAssetIds.length;
  for (let sideIndex = 0; sideIndex < sides.length; sideIndex += 1) {
    const side = sides[sideIndex]!;
    const otherSide = sides[tradePredecessorIndex(sides.length, sideIndex)]!;
    const team = teamById.get(side.teamId)!;

    let outgoingSalaryDollars = 0;
    let largestOutgoingSalary = -1;
    let outgoingPlayersCount = 0;
    for (let i = 0; i < side.playerIds.length; i += 1) {
      const player = playerById.get(side.playerIds[i]!);
      if (player === undefined) continue;
      outgoingPlayersCount += 1;
      const salary = player.contract.salaryDollars;
      outgoingSalaryDollars += salary;
      if (salary > largestOutgoingSalary) largestOutgoingSalary = salary;
    }
    let incomingSalaryDollars = 0;
    let incomingPlayersCount = 0;
    for (let i = 0; i < otherSide.playerIds.length; i += 1) {
      const player = playerById.get(otherSide.playerIds[i]!);
      if (player === undefined) continue;
      incomingPlayersCount += 1;
      incomingSalaryDollars += player.contract.salaryDollars;
    }

    const payrollDollars = payrollByTeam.get(side.teamId) ?? 0;
    const projectedPayrollDollars = payrollDollars - outgoingSalaryDollars + incomingSalaryDollars;
    const tier = tierForProjectedPayroll(projectedPayrollDollars, resolvedThresholds);
    if (incomingSalaryDollars > 0) {
      if (
        tier === 'second-apron' &&
        incomingPlayersCount > 0 &&
        outgoingPlayersCount > 1 &&
        incomingSalaryDollars > largestOutgoingSalary
      ) {
        return false;
      }
      let allowedIncomingDollars: number;
      if (tier === 'below-first-apron') {
        const capSpaceAvailableDollars = Math.max(0, resolvedThresholds.salaryCapDollars - (payrollDollars - outgoingSalaryDollars));
        const expandedLimit = expandedMatchingLimit(outgoingSalaryDollars);
        allowedIncomingDollars = Math.max(expandedLimit, capSpaceAvailableDollars);
      } else {
        allowedIncomingDollars = outgoingSalaryDollars;
      }
      if (incomingSalaryDollars > allowedIncomingDollars) return false;
    }

    if (side.assetIds.length === 0) continue;
    if (frozenCount > 0) {
      for (let i = 0; i < side.assetIds.length; i += 1) {
        if (frozenAssetIds?.includes(side.assetIds[i]!) === true) return false;
      }
    }
    let hasOwnedFirstRound = false;
    for (let i = 0; i < team.draftAssets.length; i += 1) {
      const asset = team.draftAssets[i]!;
      if (asset.kind !== 'pick' || asset.round !== 1) continue;
      for (let j = 0; j < side.assetIds.length; j += 1) {
        if (side.assetIds[j] === asset.assetId) {
          hasOwnedFirstRound = true;
          break;
        }
      }
      if (hasOwnedFirstRound) break;
    }
    if (!hasOwnedFirstRound) continue;
    const otherTeam = teamById.get(otherSide.teamId);
    let maxOwnedFirstYear = snapshot.seasonYear;
    const outgoingYears: number[] = [];
    const remainingYears: number[] = [];
    for (let i = 0; i < team.draftAssets.length; i += 1) {
      const asset = team.draftAssets[i]!;
      if (asset.kind !== 'pick' || asset.round !== 1) continue;
      if (asset.year > maxOwnedFirstYear) maxOwnedFirstYear = asset.year;
      let outgoing = false;
      for (let j = 0; j < side.assetIds.length; j += 1) {
        if (side.assetIds[j] === asset.assetId) {
          outgoing = true;
          break;
        }
      }
      if (outgoing) outgoingYears.push(asset.year);
      else remainingYears.push(asset.year);
    }
    if (otherTeam !== undefined) {
      for (let i = 0; i < otherTeam.draftAssets.length; i += 1) {
        const asset = otherTeam.draftAssets[i]!;
        if (asset.kind !== 'pick' || asset.round !== 1) continue;
        for (let j = 0; j < otherSide.assetIds.length; j += 1) {
          if (otherSide.assetIds[j] === asset.assetId) {
            remainingYears.push(asset.year);
            break;
          }
        }
      }
    }
    for (let i = 0; i < outgoingYears.length; i += 1) {
      const year = outgoingYears[i]!;
      for (let step = 0; step < 2; step += 1) {
        const startYear = step === 0 ? year - 1 : year;
        if (startYear <= snapshot.seasonYear || startYear + 1 > maxOwnedFirstYear) continue;
        let hasStart = false;
        let hasNext = false;
        for (let r = 0; r < remainingYears.length; r += 1) {
          if (remainingYears[r] === startYear) hasStart = true;
          else if (remainingYears[r] === startYear + 1) hasNext = true;
        }
        if (!hasStart && !hasNext) return false;
      }
    }
  }
  return true;
}

export function validateTrade(
  snapshot: TradeLeagueSnapshot,
  proposal: TradeProposal,
  thresholds?: TradeApronThresholds,
): TradeLegalityResult {
  const resolvedThresholds = thresholds ?? snapshot.apronThresholds ?? DEFAULT_TRADE_APRON_THRESHOLDS;
  const { payrollByTeam, ...maps } = structuralDataFor(snapshot);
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
  const frozenAssetIds = new Set(snapshot.frozenPickAssetIds ?? []);
  for (let sideIndex = 0; sideIndex < proposal.sides.length; sideIndex += 1) {
    const side = proposal.sides[sideIndex];
    const otherSide = proposal.sides[tradePredecessorIndex(proposal.sides.length, sideIndex)];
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

    const outgoingSalaryDollars = outgoingPlayers.reduce((total, player) => total + player.contract.salaryDollars, 0);
    const incomingSalaryDollars = incomingPlayers.reduce((total, player) => total + player.contract.salaryDollars, 0);
    const payrollDollars = payrollByTeam.get(side.teamId) ?? 0;
    const projectedPayrollDollars = payrollDollars - outgoingSalaryDollars + incomingSalaryDollars;
    const tier = tierForProjectedPayroll(projectedPayrollDollars, resolvedThresholds);
    const capSpaceAvailableDollars = Math.max(0, resolvedThresholds.salaryCapDollars - (payrollDollars - outgoingSalaryDollars));
    const expandedMatchingLimitDollars = expandedMatchingLimit(outgoingSalaryDollars);
    const aggregationAllowed = tier !== 'second-apron';
    const allowedIncomingDollars =
      tier === 'below-first-apron' ? Math.max(expandedMatchingLimitDollars, capSpaceAvailableDollars) : outgoingSalaryDollars;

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
    // December-15 lock: players signed this season (per snapshot context)
    // cannot be traded before the lock slot. Absent context (legacy/Cap
    // Rush snapshots, opening-season grandfathering) → no lock.
    if (snapshot.seasonKey !== undefined && snapshot.currentSlot !== undefined && snapshot.currentSlot < TRADE_RECENTLY_SIGNED_LOCK_SLOT) {
      for (const player of outgoingPlayers) {
        if (player.contract.signedSeasonKey !== snapshot.seasonKey) continue;
        teamViolations.push({
          code: 'recently-signed-lock',
          teamId: side.teamId,
          message: `${team.displayName} cannot trade ${player.displayName} before slot ${String(TRADE_RECENTLY_SIGNED_LOCK_SLOT)} (signed this season; December-15 rule).`,
        });
      }
    }
    if (incomingSalaryDollars > allowedIncomingDollars) {
      const violation = matchingViolation(team.displayName, tier, {
        outgoing: outgoingSalaryDollars,
        incoming: incomingSalaryDollars,
        allowed: allowedIncomingDollars,
      });
      teamViolations.push({ ...violation, teamId: side.teamId });
    }

    if (tier === 'second-apron' && incomingPlayers.length > 0 && outgoingPlayers.length > 1) {
      const largestSingleOutgoing = Math.max(...outgoingPlayers.map((player) => player.contract.salaryDollars));
      if (incomingSalaryDollars > largestSingleOutgoing) {
        teamViolations.push({
          code: 'second-apron-aggregation',
          teamId: side.teamId,
          message: `${team.displayName} projects over the second apron and cannot aggregate ${String(outgoingPlayers.length)} outgoing salaries (${formatTradeDollars(outgoingSalaryDollars)} combined, largest single ${formatTradeDollars(largestSingleOutgoing)}) to match ${formatTradeDollars(incomingSalaryDollars)} incoming.`,
        });
      }
    }

    for (const assetId of side.assetIds) {
      if (!frozenAssetIds.has(assetId)) continue;
      const asset = maps.assetById.get(assetId);
      const yearLabel = asset === undefined ? '' : `${String(asset.year)} `;
      const original =
        asset?.kind === 'pick'
          ? (maps.teamById.get(asset.originalTeamId)?.displayName ?? asset.originalTeamId)
          : asset?.kind === 'swap'
            ? (maps.teamById.get(asset.counterpartyTeamId)?.displayName ?? asset.counterpartyTeamId)
            : team.displayName;
      teamViolations.push({
        code: 'second-apron-pick-frozen',
        teamId: side.teamId,
        message: `${team.displayName} cannot trade the frozen ${yearLabel}first-round pick (${original}): exceeding the second apron freezes it to the end of round one in the ${yearLabel.trim()} draft.`,
      });
    }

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
    teamResults.push({ teamId: side.teamId, matching, violations: teamViolations });
  }

  return { legal: violations.length === 0, violations, teams: teamResults };
}
