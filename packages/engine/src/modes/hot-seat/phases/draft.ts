import {
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_MAX_ROSTER_SIZE,
  hotSeatDraftStateSchema,
  hotSeatLotteryResultSchema,
  hotSeatLotteryRevealViewSchema,
  playerVersionId as makePlayerVersionId,
  type DraftOrderSlot,
  type DraftProspect,
  type DraftTeam,
  type FranchiseId,
  type GmPersonality,
  type HotSeatDraftOrderSlot,
  type HotSeatDraftPickResult,
  type HotSeatDraftState,
  type HotSeatLotteryResult,
  type HotSeatLotteryRevealView,
  type HotSeatPlayer,
  type HotSeatProspect,
  type HotSeatState,
  type PlayerId,
  type ScoutedProspect,
  type TradeGmPersonality,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../../sim/rng.ts';
import {
  lotteryOddsPctForSlot,
  pickProtectionTriggered,
  runAutoDraft,
  scoutProspect,
} from '../../../draft-lab/index.ts';
import { assignProgressionTrajectory } from '../../../progression/index.ts';
import { rookieScaleDollarsFor } from '../../../offseason/index.ts';
import { ensureHotSeatAwardsLocks } from '../awards.ts';
import { computeHotSeatStandings, playoffTeamsPerConferenceFor } from '../projections.ts';
import {
  hotSeatAutoDraftSeed,
  hotSeatDraftClassSeed,
  hotSeatLedgerEntryId,
  hotSeatLotterySeed,
  hotSeatProgressionCareerSeed,
  hotSeatProspectProfileSeed,
  hotSeatScoutingSeed,
} from '../seeds.ts';
import { createHotSeatProspect, hotSeatProspectCount } from '../player-factory.ts';
import { buildHistoricalDraftClass } from '../scenarios/draft-class.ts';
import type { HotSeatHistoricalCatalog } from '../scenarios/types.ts';
import { clamp, compareIds, seasonKeyForYear } from '../util.ts';

function mapGmPersonality(personality: TradeGmPersonality): GmPersonality {
  switch (personality) {
    case 'tank-commander':
      return 'youth-movement';
    case 'win-now-desperate':
      return 'win-now';
    case 'analytics-lab':
      return 'balanced';
    case 'chaos-gm':
      return 'chaos';
    case 'balanced':
      return 'balanced';
  }
}

function weightedDraw<T>(
  items: readonly T[],
  weights: readonly number[],
  rng: ReturnType<typeof createRng>,
): T {
  let total = 0;
  for (const weight of weights) total += weight;
  let roll = rng.next() * total;
  for (let index = 0; index < items.length; index += 1) {
    const weight = weights[index] ?? 0;
    if (roll < weight) {
      const item = items[index];
      if (item !== undefined) return item;
    }
    roll -= weight;
  }
  const last = items[items.length - 1];
  if (last === undefined) throw new Error('hot seat lottery: empty pool');
  return last;
}

interface ResolvedFirstRoundSlot {
  finalPick: number;
  originalTeamId: FranchiseId;
  ownerTeamId: FranchiseId;
}

interface FirstRoundResolution {
  readonly slots: ResolvedFirstRoundSlot[];
  readonly ownersByOriginal: ReadonlyMap<string, FranchiseId>;
  readonly conveyances: HotSeatLotteryResult['conveyances'];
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
  state: HotSeatState,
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
  const conveyances: HotSeatLotteryResult['conveyances'] = [];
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

interface LotteryBuild {
  readonly lottery: HotSeatLotteryResult;
  readonly fullOrder: FranchiseId[];
  readonly ownersByOriginal: ReadonlyMap<string, FranchiseId>;
}

function buildLottery(state: HotSeatState): LotteryBuild {
  const qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams);
  const standings = computeHotSeatStandings(state, qualifiedPerConference);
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
  const rng = createRng(hotSeatLotterySeed(state.runSeed, state.seasonYear + 1));
  const remaining = [...entries].sort((left, right) => left.preLotterySlot - right.preLotterySlot);
  const top: typeof entries = [];
  const drawCount = Math.min(4, remaining.length);
  while (top.length < drawCount) {
    const weights = remaining.map((entry) =>
      lotteryOddsPctForSlot(Math.min(entry.preLotterySlot, 14)),
    );
    const winner = weightedDraw(remaining, weights, rng);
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
  if (fullOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolution = resolveFirstRoundOwners(state, fullOrder, draftYear);
  const resolved: HotSeatLotteryResult['resolvedPicks'] = resolution.slots
    .filter((slot) => lotterySet.has(slot.originalTeamId))
    .map((slot) => ({
      finalPick: slot.finalPick,
      originalTeamId: slot.originalTeamId,
      ownerTeamId: slot.ownerTeamId,
    }))
    .sort((left, right) => left.finalPick - right.finalPick);
  const conveyances = resolution.conveyances.filter((entry) => entry.finalPick <= 14);
  const lottery = hotSeatLotteryResultSchema.parse({
    reveal,
    conveyances,
    resolvedPicks: resolved,
  });
  return { lottery, fullOrder, ownersByOriginal: resolution.ownersByOriginal };
}

function historicalIdentityByProspectName(
  catalog: HotSeatHistoricalCatalog,
  draftYear: number,
  excludedPlayerIds: ReadonlySet<string>,
): Map<string, string[]> {
  const season = catalog.seasons.find((entry) => entry.seasonKey === seasonKeyForYear(draftYear));
  if (season === undefined) return new Map();
  const players = season.teams
    .flatMap((team) => team.roster)
    .filter((player) => player.draftYear === draftYear && !excludedPlayerIds.has(player.playerId))
    .sort(
      (left, right) =>
        (left.draftPick ?? 999) - (right.draftPick ?? 999) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        compareIds(left.playerId, right.playerId),
    );
  const byName = new Map<string, string[]>();
  for (const player of players) {
    const list = byName.get(player.displayName) ?? [];
    list.push(player.playerId);
    byName.set(player.displayName, list);
  }
  return byName;
}

export function generateHotSeatProspects(
  state: HotSeatState,
  draftYear: number,
  classSeed = hotSeatDraftClassSeed(state.runSeed, draftYear),
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect[] {
  if (historicalCatalog !== undefined) {
    const excluded = new Set<string>(state.players.map((player) => player.playerId as string));
    const historical = buildHistoricalDraftClass({
      catalog: historicalCatalog,
      draftYear,
      runSeed: state.runSeed,
      excludePlayerIds: excluded,
    });
    const identityByName = historicalIdentityByProspectName(historicalCatalog, draftYear, excluded);
    const consumed = new Map<string, number>();
    return historical.prospects.map((prospect, index) => {
      if (index >= historical.realCount) return prospect;
      const ids = identityByName.get(prospect.displayName);
      if (ids === undefined) return prospect;
      const offset = consumed.get(prospect.displayName) ?? 0;
      consumed.set(prospect.displayName, offset + 1);
      const historicalPlayerId = ids[offset] ?? ids[0];
      return historicalPlayerId === undefined ? prospect : { ...prospect, historicalPlayerId };
    });
  }
  return Array.from({ length: hotSeatProspectCount() }, (_, index) =>
    createHotSeatProspect({
      draftYear,
      index,
      classSeed,
      profileSeed: hotSeatProspectProfileSeed(state.runSeed, draftYear, String(index)),
    }),
  );
}

function prospectToDraftProspect(prospect: HotSeatProspect): DraftProspect {
  return {
    prospectId: prospect.prospectId,
    displayName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    playablePositions: prospect.playablePositions,
    age: prospect.age,
    trueOverall: prospect.trueOverall,
    trueFloorOverall: prospect.trueFloorOverall,
    trueCeilingOverall: prospect.trueCeilingOverall,
    skills: prospect.skills,
    compArchetype: prospect.compArchetype,
  };
}

function scoutingBoardOf(
  state: HotSeatState,
  draft: HotSeatDraftState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { prospects: HotSeatProspect[]; scouted: ScoutedProspect[] } {
  const prospects = generateHotSeatProspects(
    state,
    draft.draftYear,
    draft.classSeed,
    historicalCatalog,
  );
  const workoutIds = new Set(draft.workoutProspectIds);
  const scoutingSeed = hotSeatScoutingSeed(state.runSeed, draft.draftYear);
  const scouted = prospects
    .map((prospect) =>
      scoutProspect(
        prospectToDraftProspect(prospect),
        workoutIds.has(prospect.prospectId) ? 'full-workout' : draft.scoutingLevel,
        createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`),
      ),
    )
    .sort(
      (left, right) =>
        right.scoutedOverall - left.scoutedOverall ||
        right.ceilingOverall - left.ceilingOverall ||
        compareIds(left.prospectId, right.prospectId),
    );
  return { prospects, scouted };
}

export function hotSeatDraftBoard(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { prospects: HotSeatProspect[]; scouted: ScoutedProspect[] } | null {
  const draft = state.draft;
  if (draft === null) return null;
  return scoutingBoardOf(state, draft, historicalCatalog);
}

function buildDraftOrder(
  state: HotSeatState,
  resolution: LotteryBuild,
  draftYear: number,
): HotSeatDraftOrderSlot[] {
  const originalOrder: FranchiseId[] = resolution.fullOrder;
  if (originalOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolvedOwner = resolution.ownersByOriginal;
  const order: HotSeatDraftOrderSlot[] = [];
  let pickNumber = 1;
  for (const round of [1, 2] as const) {
    for (const originalTeamId of originalOrder) {
      const asset = state.draftAssets.find(
        (entry) =>
          entry.kind === 'pick' &&
          entry.draftYear === draftYear &&
          entry.round === round &&
          entry.originalTeamId === originalTeamId,
      );
      const pickId =
        asset?.pickId ?? `pick-${originalTeamId}-${String(draftYear)}-r${String(round)}`;
      const owner: FranchiseId =
        round === 1
          ? (resolvedOwner.get(originalTeamId) ?? asset?.ownerTeamId ?? originalTeamId)
          : (asset?.ownerTeamId ?? originalTeamId);
      order.push({
        pickNumber,
        round,
        pickId,
        originalTeamId,
        teamId: owner,
      });
      pickNumber += 1;
    }
  }
  return order;
}

export function startHotSeatDraft(state: HotSeatState): HotSeatDraftState {
  ensureHotSeatAwardsLocks(state);
  if (state.draft !== null && !state.draft.completed) return state.draft;
  const draftYear = state.seasonYear + 1;
  const resolution = buildLottery(state);
  const lottery = resolution.lottery;
  const order = buildDraftOrder(state, resolution, draftYear);
  const draft = hotSeatDraftStateSchema.parse({
    draftYear,
    classSeed: hotSeatDraftClassSeed(state.runSeed, draftYear),
    scoutingLevel: 'basic',
    lottery,
    order,
    picks: [],
    completed: false,
    lotteryRevealCount: 0,
    workoutProspectIds: [],
  });
  state.draft = draft;
  return draft;
}

export function ensureHotSeatDraftStarted(state: HotSeatState): HotSeatDraftState {
  ensureHotSeatAwardsLocks(state);
  if (state.draft === null) return startHotSeatDraft(state);
  return state.draft;
}

export function hotSeatLotteryRevealView(state: HotSeatState): HotSeatLotteryRevealView | null {
  const draft = state.draft;
  if (draft === null) return null;
  const revealCount = Math.min(draft.lotteryRevealCount, draft.lottery.reveal.length);
  const resolvedByOriginal = new Map(
    draft.lottery.resolvedPicks.map((pick) => [pick.originalTeamId as string, pick]),
  );
  const protectedByPick = new Map(
    draft.lottery.conveyances
      .filter((entry) => entry.outcome === 'protected-retained')
      .map((entry) => [entry.pickId, entry]),
  );
  const picks = draft.lottery.reveal.slice(0, revealCount).map((entry) => {
    const resolved = resolvedByOriginal.get(entry.teamId);
    const ownerTeamId = resolved?.ownerTeamId ?? entry.teamId;
    const protectedRetained = [...protectedByPick.values()].some(
      (conveyance) =>
        conveyance.finalPick === entry.finalPick && conveyance.originalTeamId === entry.teamId,
    );
    return {
      ...entry,
      ownerTeamId,
      protectedRetained,
    };
  });
  const conveyances = draft.lottery.conveyances.filter((entry) => entry.finalPick <= revealCount);
  const firstRoundObligations = state.draftAssets
    .filter((asset) => asset.draftYear === draft.draftYear && asset.round === 1)
    .sort((left, right) => compareIds(left.pickId, right.pickId))
    .map((asset) => ({
      pickId: asset.pickId,
      originalTeamId: asset.kind === 'pick' ? asset.originalTeamId : asset.ownerTeamId,
      ownerTeamId: asset.ownerTeamId,
      protection: asset.protection,
      kind: asset.kind,
      counterpartyTeamId: asset.kind === 'swap' ? asset.counterpartyTeamId : null,
    }));
  return hotSeatLotteryRevealViewSchema.parse({
    draftYear: draft.draftYear,
    revealCount,
    totalEntries: draft.lottery.reveal.length,
    fullyRevealed: revealCount >= draft.lottery.reveal.length,
    picks,
    conveyances,
    firstRoundObligations,
  });
}

export function revealHotSeatLottery(
  state: HotSeatState,
  entries: number,
): { revealed: number; total: number; fullyRevealed: boolean; newlyRevealed: number } {
  const draft = ensureHotSeatDraftStarted(state);
  const total = draft.lottery.reveal.length;
  if (draft.lotteryRevealCount >= total) {
    throw new Error('hot seat draft: the lottery is already fully revealed');
  }
  const requested = Math.max(1, Math.min(total - draft.lotteryRevealCount, Math.floor(entries)));
  const newlyRevealed = requested;
  draft.lotteryRevealCount += requested;
  return {
    revealed: draft.lotteryRevealCount,
    total,
    fullyRevealed: draft.lotteryRevealCount >= total,
    newlyRevealed,
  };
}

export function scoutHotSeatProspect(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { workoutsUsed: number; workoutsRemaining: number } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  if (draft.workoutProspectIds.includes(prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} already completed a workout`);
  }
  if (draft.workoutProspectIds.length >= HOT_SEAT_DRAFT_WORKOUT_LIMIT) {
    throw new Error(
      `hot seat draft: workout budget exhausted (${String(HOT_SEAT_DRAFT_WORKOUT_LIMIT)} prospects max)`,
    );
  }
  const { prospects } = scoutingBoardOf(state, draft, historicalCatalog);
  if (!prospects.some((prospect) => prospect.prospectId === prospectId)) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} is already drafted`);
  }
  draft.workoutProspectIds.push(prospectId);
  return {
    workoutsUsed: draft.workoutProspectIds.length,
    workoutsRemaining: HOT_SEAT_DRAFT_WORKOUT_LIMIT - draft.workoutProspectIds.length,
  };
}

function ledgerDraftPick(
  state: HotSeatState,
  draft: HotSeatDraftState,
  slot: HotSeatDraftOrderSlot,
  prospect: HotSeatProspect,
  scoutedOverall: number,
): void {
  if (slot.teamId !== state.userTeamId) return;
  const team = state.teams.find((entry) => entry.teamId === slot.teamId);
  const entryId = hotSeatLedgerEntryId(
    state.runSeed,
    'draft',
    state.seasonYear,
    `${String(draft.draftYear)}:${String(slot.pickNumber)}:${prospect.prospectId}`,
  );
  state.gmLedger.push({
    kind: 'draft-pick',
    entryId,
    seasonKey: state.seasonKey,
    pickId: slot.pickId,
    pickNumber: slot.pickNumber,
    round: slot.round,
    prospectId: prospect.prospectId,
    prospectName: prospect.displayName,
    teamId: slot.teamId,
    teamName: team?.displayName ?? slot.teamId,
    trueOverall: prospect.trueOverall,
    scoutedOverall,
    ...(prospect.historicalPlayerId === undefined
      ? {}
      : { historicalPlayerId: prospect.historicalPlayerId }),
    note: `Pick #${String(slot.pickNumber)} (R${String(slot.round)}): ${prospect.displayName} (${String(prospect.trueOverall)} OVR) to ${team?.displayName ?? slot.teamId}.`.slice(
      0,
      320,
    ),
  });
}

function makeDraftPickResult(
  state: HotSeatState,
  draft: HotSeatDraftState,
  slot: HotSeatDraftOrderSlot,
  prospect: HotSeatProspect,
  scoutedOverall: number,
): HotSeatDraftPickResult {
  const team = state.teams.find((entry) => entry.teamId === slot.teamId);
  return {
    pickId: slot.pickId,
    pickNumber: slot.pickNumber,
    round: slot.round,
    teamId: slot.teamId,
    teamName: team?.displayName ?? slot.teamId,
    prospectId: prospect.prospectId,
    prospectName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    age: prospect.age,
    scoutedOverall: clamp(Math.round(scoutedOverall), 40, 99),
    trueOverall: prospect.trueOverall,
    ...(prospect.historicalPlayerId === undefined
      ? {}
      : { historicalPlayerId: prospect.historicalPlayerId }),
  };
}

function graduateProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  pick: HotSeatDraftPickResult,
  prospect: HotSeatProspect,
): HotSeatPlayer {
  const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
  const teamId = pick.teamId;
  const nextSeasonKey = seasonKeyForYear(draft.draftYear);
  const playable = [...new Set([prospect.primaryPosition, ...prospect.playablePositions])].sort();
  const careerSeed = hotSeatProgressionCareerSeed(state.runSeed, playerId);
  return {
    playerId,
    playerVersionId: makePlayerVersionId(playerId, teamId, 'hot-seat', nextSeasonKey),
    displayName: prospect.displayName,
    teamId,
    age: prospect.age,
    positions: {
      primary: prospect.primaryPosition,
      secondary: playable.filter((position) => position !== prospect.primaryPosition).slice(0, 4),
      playable,
    },
    heightInches: prospect.heightInches,
    weightLbs: prospect.weightLbs,
    summaryRatings: prospect.summaryRatings,
    detailedRatings: prospect.detailedRatings,
    tendencies: prospect.tendencies,
    stamina: prospect.stamina,
    durability: prospect.durability,
    isRookie: true,
    draftYear: draft.draftYear,
    trajectory: assignProgressionTrajectory(careerSeed, playerId),
    peakOverall: prospect.trueOverall,
    potentialOverall: clamp(Math.max(prospect.trueCeilingOverall, prospect.trueOverall), 0, 99),
    starPatience: 70,
    contract: {
      salaryDollars: rookieScaleDollarsFor(prospect.trueOverall, draft.draftYear),
      yearsRemaining: 4,
      optionType: 'team',
      rookieScale: true,
      birdRights: false,
      contractType: 'rookie-scale',
      signedSeasonKey: nextSeasonKey,
    },
  };
}

function completeDraft(
  state: HotSeatState,
  draft: HotSeatDraftState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): void {
  if (draft.completed) return;
  const hasHistoricalPicks = draft.picks.some((pick) => pick.historicalPlayerId !== undefined);
  if (hasHistoricalPicks && historicalCatalog === undefined) {
    throw new Error(
      'hot seat draft: historicalCatalog is required to graduate historical prospects',
    );
  }
  const prospects = generateHotSeatProspects(
    state,
    draft.draftYear,
    draft.classSeed,
    historicalCatalog,
  );
  draft.completed = true;
  const byId = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  for (const pick of draft.picks) {
    const prospect = byId.get(pick.prospectId);
    if (prospect === undefined) continue;
    const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
    const existing = state.players.find(
      (player) => player.playerId === pick.prospectId || player.playerId === playerId,
    );
    if (existing !== undefined) continue;
    state.players.push(graduateProspect(state, draft, pick, prospect));
  }
  const usedPickIds = new Set(draft.order.map((slot) => slot.pickId));
  state.draftAssets = state.draftAssets.filter((asset) => {
    if (asset.kind === 'pick') return !usedPickIds.has(asset.pickId);
    return asset.draftYear > draft.draftYear;
  });
  for (const team of state.teams) {
    for (;;) {
      const roster = state.players
        .filter((player) => player.teamId === team.teamId)
        .sort(
          (left, right) =>
            left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
            compareIds(left.playerId, right.playerId),
        );
      if (roster.length <= HOT_SEAT_MAX_ROSTER_SIZE) break;
      const cut = roster[0];
      if (cut === undefined) break;
      state.players = state.players.filter((player) => player.playerId !== cut.playerId);
    }
  }
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
}

function draftTeamsForState(state: HotSeatState, draft: HotSeatDraftState): DraftTeam[] {
  const draftedPositionsByTeam = new Map<string, string[]>();
  for (const pick of draft.picks) {
    const list = draftedPositionsByTeam.get(pick.teamId) ?? [];
    list.push(pick.primaryPosition);
    draftedPositionsByTeam.set(pick.teamId, list);
  }
  return state.teams
    .map((team) => {
      const roster = state.players.filter((player) => player.teamId === team.teamId);
      const rosterPositions = [
        ...roster.map((player) => player.positions.primary),
        ...(draftedPositionsByTeam.get(team.teamId) ?? []),
      ].slice(0, 20);
      return {
        teamId: team.teamId,
        displayName: team.displayName.slice(0, 64),
        gmPersonality: mapGmPersonality(team.gmPersonality),
        rosterPositions: rosterPositions as DraftTeam['rosterPositions'],
        hasFranchiseCenter: roster.some((player) => player.positions.playable.includes('C')),
      };
    })
    .sort((left, right) => compareIds(left.teamId, right.teamId));
}

function advanceDraftWithAutoPicks(
  state: HotSeatState,
  draft: HotSeatDraftState,
  slotsToRun: readonly HotSeatDraftOrderSlot[],
  historicalCatalog?: HotSeatHistoricalCatalog,
): number {
  if (slotsToRun.length === 0) return 0;
  const { prospects, scouted } = scoutingBoardOf(state, draft, historicalCatalog);
  const prospectById = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  const scoutedById = new Map(scouted.map((prospect) => [prospect.prospectId, prospect]));
  const pickedIds = new Set(draft.picks.map((pick) => pick.prospectId));
  const remainingScouted = scouted.filter((prospect) => !pickedIds.has(prospect.prospectId));
  const order: DraftOrderSlot[] = slotsToRun.map((slot) => ({
    pickNumber: slot.pickNumber,
    round: slot.round,
    teamId: slot.teamId,
  }));
  const picks = runAutoDraft({
    order,
    board: remainingScouted,
    teams: draftTeamsForState(state, draft),
    seed: hotSeatAutoDraftSeed(state.runSeed, draft.draftYear),
  });
  let picksMade = 0;
  for (const autoPick of picks) {
    const slot = draft.order.find((entry) => entry.pickNumber === autoPick.pickNumber);
    if (slot === undefined)
      throw new Error(`hot seat draft: missing slot ${String(autoPick.pickNumber)}`);
    const prospect = prospectById.get(autoPick.prospectId);
    if (prospect === undefined) {
      throw new Error(`hot seat draft: unknown prospect ${autoPick.prospectId}`);
    }
    const scoutedProspect = scoutedById.get(prospect.prospectId);
    const result = makeDraftPickResult(
      state,
      draft,
      slot,
      prospect,
      scoutedProspect?.scoutedOverall ?? autoPick.scoutedOverall,
    );
    draft.picks.push(result);
    ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
    picksMade += 1;
  }
  draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
  if (draft.picks.length >= draft.order.length) {
    completeDraft(state, draft, historicalCatalog);
  }
  return picksMade;
}

export function simulateHotSeatDraftPicks(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { picksMade: number; completed: boolean; userOnClock: boolean } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) return { picksMade: 0, completed: true, userOnClock: false };
  if (draft.lotteryRevealCount < draft.lottery.reveal.length) {
    throw new Error('hot seat draft: reveal the full lottery before drafting');
  }
  let picksMade = 0;
  const isComplete = (): boolean => draft.completed;
  for (let guard = 0; guard < 120; guard += 1) {
    if (isComplete()) break;
    const remaining = draft.order.slice(draft.picks.length);
    const next = remaining[0];
    if (next === undefined) break;
    if (next.teamId === state.userTeamId) break;
    const aiSlots: HotSeatDraftOrderSlot[] = [];
    for (const slot of remaining) {
      if (slot.teamId === state.userTeamId) break;
      aiSlots.push(slot);
    }
    if (aiSlots.length === 0) break;
    picksMade += advanceDraftWithAutoPicks(state, draft, aiSlots, historicalCatalog);
  }
  return {
    picksMade,
    completed: draft.completed,
    userOnClock: !isComplete() && draft.order[draft.picks.length]?.teamId === state.userTeamId,
  };
}

export function runHotSeatDraft(
  state: HotSeatState,
  historicalCatalog?: HotSeatHistoricalCatalog,
): {
  picksMade: number;
  completed: boolean;
} {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) return { picksMade: 0, completed: true };
  draft.lotteryRevealCount = draft.lottery.reveal.length;
  const remainingOrder = draft.order.slice(draft.picks.length);
  if (remainingOrder.length === 0) {
    completeDraft(state, draft, historicalCatalog);
    return { picksMade: 0, completed: true };
  }
  const picksMade = advanceDraftWithAutoPicks(state, draft, remainingOrder, historicalCatalog);
  return { picksMade, completed: draft.completed };
}

export function makeHotSeatDraftPick(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { result: HotSeatDraftPickResult; completed: boolean } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  const slot = draft.order[draft.picks.length];
  if (slot === undefined) throw new Error('hot seat draft: no picks remaining');
  if (slot.teamId !== state.userTeamId) {
    throw new Error('hot seat draft: it is not the user team’s pick');
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} is already drafted`);
  }
  const { prospects, scouted } = scoutingBoardOf(state, draft, historicalCatalog);
  const prospect = prospects.find((entry) => entry.prospectId === prospectId);
  if (prospect === undefined) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  const scoutedProspect = scouted.find((entry) => entry.prospectId === prospectId);
  const result = makeDraftPickResult(
    state,
    draft,
    slot,
    prospect,
    scoutedProspect?.scoutedOverall ?? prospect.trueOverall,
  );
  draft.picks.push(result);
  ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
  if (draft.picks.length >= draft.order.length) {
    draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
    completeDraft(state, draft, historicalCatalog);
  }
  return { result, completed: draft.completed };
}
