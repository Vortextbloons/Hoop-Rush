import { universeLotteryResultSchema } from '@hoop-rush/data-contracts';
import type { FranchiseId, UniverseLotteryResult, UniverseState } from '@hoop-rush/data-contracts';
import { createRng } from '../../sim/rng.ts';
import { lotteryOddsPctForSlot, pickProtectionTriggered } from '../../draft-lab/index.ts';
import { computeUniverseStandings, playoffTeamsPerConferenceFor } from '../projections.ts';
import { universeLotterySeed } from '../seeds.ts';
import { compareIds } from '../util.ts';
import { _weightedDraw } from './draft-support.ts';

interface ResolvedFirstRoundSlot {
  finalPick: number;
  originalTeamId: FranchiseId;
  ownerTeamId: FranchiseId;
}

interface FirstRoundResolution {
  readonly slots: ResolvedFirstRoundSlot[];
  readonly ownersByOriginal: ReadonlyMap<string, FranchiseId>;
  readonly conveyances: UniverseLotteryResult['conveyances'];
}

/**
 * Resolve first-round ownership over the full league order (lottery picks
 * first, then the remaining teams in inverse-record order). Pick
 * conveyances and protections settle first; swap rights then exchange
 * slots only when the holder still owns its own pick, the counterparty
 * still owns the target pick, the target is better, and neither slot has
 * already been swapped. That keeps every original pick assigned exactly
 * once and stops a pick already conveyed to a third team from also being
 * promised to a swap holder.
 */
function resolveFirstRoundOwners(
  state: UniverseState,
  fullOrder: readonly FranchiseId[],
  draftYear: number,
): FirstRoundResolution {
  const nameOf = (teamId: string): string =>
    state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  const slots: ResolvedFirstRoundSlot[] = fullOrder.map((originalTeamId, index) => ({
    finalPick: index + 1,
    originalTeamId,
    ownerTeamId: originalTeamId,
  }));
  const slotByOriginal = new Map<string, ResolvedFirstRoundSlot>(
    slots.map((slot) => [slot.originalTeamId as string, slot]),
  );
  const conveyances: UniverseLotteryResult['conveyances'] = [];
  const consumedPickIds = new Set<string>();
  for (const slot of slots) {
    const asset = state.draftAssets.find(
      (entry) =>
        entry.kind === 'pick' &&
        entry.draftYear === draftYear &&
        entry.round === 1 &&
        entry.originalTeamId === slot.originalTeamId &&
        !consumedPickIds.has(entry.pickId),
    );
    if (asset === undefined) continue;
    consumedPickIds.add(asset.pickId);
    if (asset.ownerTeamId === slot.originalTeamId) continue;
    if (pickProtectionTriggered(asset.protection, slot.finalPick)) {
      slot.ownerTeamId = slot.originalTeamId;
      conveyances.push({
        pickId: asset.pickId,
        finalPick: slot.finalPick,
        originalTeamId: slot.originalTeamId,
        holderTeamId: asset.ownerTeamId,
        outcome: 'protected-retained',
        note: `Pick #${String(slot.finalPick)} retained by ${nameOf(slot.originalTeamId)}; ${asset.protection} protection triggered.`,
      });
    } else {
      slot.ownerTeamId = asset.ownerTeamId;
      conveyances.push({
        pickId: asset.pickId,
        finalPick: slot.finalPick,
        originalTeamId: slot.originalTeamId,
        holderTeamId: asset.ownerTeamId,
        outcome: 'conveyed',
        note: `Pick #${String(slot.finalPick)} conveys to ${nameOf(asset.ownerTeamId)}.`,
      });
    }
  }
  const swappedOriginals = new Set<string>();
  for (const swap of state.draftAssets) {
    if (swap.kind !== 'swap' || swap.draftYear !== draftYear || swap.round !== 1) continue;
    const holderSlot = slotByOriginal.get(swap.ownerTeamId);
    const counterSlot = slotByOriginal.get(swap.counterpartyTeamId);
    if (holderSlot === undefined || counterSlot === undefined) continue;
    if (holderSlot.originalTeamId === counterSlot.originalTeamId) continue;
    if (
      swappedOriginals.has(holderSlot.originalTeamId) ||
      swappedOriginals.has(counterSlot.originalTeamId)
    ) {
      continue;
    }
    if (holderSlot.ownerTeamId !== swap.ownerTeamId) continue;
    if (counterSlot.ownerTeamId !== swap.counterpartyTeamId) continue;
    if (counterSlot.finalPick >= holderSlot.finalPick) continue;
    const holderOwner = holderSlot.ownerTeamId;
    holderSlot.ownerTeamId = counterSlot.ownerTeamId;
    counterSlot.ownerTeamId = holderOwner;
    swappedOriginals.add(holderSlot.originalTeamId);
    swappedOriginals.add(counterSlot.originalTeamId);
    conveyances.push({
      pickId: swap.pickId,
      finalPick: counterSlot.finalPick,
      originalTeamId: counterSlot.originalTeamId,
      holderTeamId: swap.ownerTeamId,
      outcome: 'swapped',
      note: `Swap exercised: ${nameOf(swap.ownerTeamId)} takes Pick #${String(counterSlot.finalPick)}.`,
    });
  }
  return {
    slots,
    ownersByOriginal: new Map(
      slots.map((slot) => [slot.originalTeamId as string, slot.ownerTeamId]),
    ),
    conveyances,
  };
}

export interface _LotteryBuild {
  readonly lottery: UniverseLotteryResult;
  readonly fullOrder: FranchiseId[];
  /** Round 2 runs in pre-lottery inverse-standings order, not the drawn top-4 order. */
  readonly roundTwoOrder: FranchiseId[];
  readonly ownersByOriginal: ReadonlyMap<string, FranchiseId>;
}

export function _buildLottery(state: UniverseState): _LotteryBuild {
  const qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams);
  const standings = computeUniverseStandings(state, qualifiedPerConference);
  const allRows = [...standings.east, ...standings.west];
  const lotteryRows = allRows
    .filter((row) => !row.qualified)
    .sort(
      (left, right) =>
        left.winPct - right.winPct ||
        left.pointDifferential - right.pointDifferential ||
        left.pointsFor - right.pointsFor ||
        compareIds(left.teamId, right.teamId),
    );
  if (lotteryRows.length === 0 || lotteryRows.length > 14) {
    throw new Error(`hot seat lottery: unsupported lottery size ${String(lotteryRows.length)}`);
  }
  const entries = lotteryRows.map((row, index) => ({
    finalPick: 0,
    preLotterySlot: index + 1,
    teamId: row.teamId,
    displayName: row.displayName.slice(0, 64),
    oddsPct: lotteryOddsPctForSlot(Math.min(index + 1, 14)),
    movement: 0,
  }));
  const rng = createRng(universeLotterySeed(state.runSeed, state.seasonYear + 1));
  const remaining = [...entries].sort((left, right) => left.preLotterySlot - right.preLotterySlot);
  const top: typeof entries = [];
  const drawCount = Math.min(4, remaining.length);
  while (top.length < drawCount) {
    const weights = remaining.map((entry) =>
      lotteryOddsPctForSlot(Math.min(entry.preLotterySlot, 14)),
    );
    const winner = _weightedDraw(remaining, weights, rng);
    top.push(winner);
    remaining.splice(remaining.indexOf(winner), 1);
  }
  const finalOrder = [...top, ...remaining];
  const reveal = finalOrder.map((entry, index) => {
    const finalPick = index + 1;
    return {
      finalPick,
      preLotterySlot: entry.preLotterySlot,
      teamId: entry.teamId,
      displayName: entry.displayName,
      oddsPct: lotteryOddsPctForSlot(Math.min(entry.preLotterySlot, 14)),
      movement: entry.preLotterySlot - finalPick,
    };
  });
  const draftYear = state.seasonYear + 1;
  const lotterySet = new Set<string>(reveal.map((entry) => entry.teamId));
  const nonLotteryOrder = allRows
    .filter((row) => !lotterySet.has(row.teamId))
    .sort(
      (left, right) =>
        left.winPct - right.winPct ||
        left.pointDifferential - right.pointDifferential ||
        left.pointsFor - right.pointsFor ||
        compareIds(left.teamId, right.teamId),
    )
    .map((row) => row.teamId as FranchiseId);
  const fullOrder: FranchiseId[] = [
    ...finalOrder.map((entry) => entry.teamId as FranchiseId),
    ...nonLotteryOrder,
  ];
  const roundTwoOrder: FranchiseId[] = [
    ...[...entries]
      .sort((left, right) => left.preLotterySlot - right.preLotterySlot)
      .map((entry) => entry.teamId as FranchiseId),
    ...nonLotteryOrder,
  ];
  if (fullOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolution = resolveFirstRoundOwners(state, fullOrder, draftYear);
  const resolved: UniverseLotteryResult['resolvedPicks'] = resolution.slots
    .filter((slot) => lotterySet.has(slot.originalTeamId))
    .map((slot) => ({
      finalPick: slot.finalPick,
      originalTeamId: slot.originalTeamId,
      ownerTeamId: slot.ownerTeamId,
    }))
    .sort((left, right) => left.finalPick - right.finalPick);
  const conveyances = resolution.conveyances.filter((entry) => entry.finalPick <= 14);
  const lottery = universeLotteryResultSchema.parse({
    reveal,
    conveyances,
    resolvedPicks: resolved,
  });
  return { lottery, fullOrder, roundTwoOrder, ownersByOriginal: resolution.ownersByOriginal };
}
