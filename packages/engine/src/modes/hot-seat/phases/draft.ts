import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  hotSeatDraftStateSchema,
  hotSeatLotteryResultSchema,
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
  scoutProspects,
} from '../../../draft-lab/index.ts';
import { assignProgressionTrajectory } from '../../../progression/index.ts';
import { rookieScaleDollarsFor } from '../../../offseason/index.ts';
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

function buildLottery(state: HotSeatState): HotSeatLotteryResult {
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
  const resolved: HotSeatLotteryResult['resolvedPicks'] = reveal.map((entry) => ({
    finalPick: entry.finalPick,
    originalTeamId: entry.teamId as FranchiseId,
    ownerTeamId: entry.teamId as FranchiseId,
  }));
  const conveyances: HotSeatLotteryResult['conveyances'] = [];
  const slotByOriginal = new Map<string, HotSeatLotteryResult['resolvedPicks'][number]>(
    resolved.map((slot) => [slot.originalTeamId as string, slot]),
  );
  const nameOf = (teamId: string): string =>
    state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
  for (const slot of resolved) {
    const asset = state.draftAssets.find(
      (entry) =>
        entry.kind === 'pick' &&
        entry.draftYear === draftYear &&
        entry.round === 1 &&
        entry.originalTeamId === slot.originalTeamId,
    );
    if (asset === undefined) continue;
    if (asset.ownerTeamId === slot.originalTeamId) continue;
    if (pickProtectionTriggered(asset.protection, slot.finalPick)) {
      slot.ownerTeamId = slot.originalTeamId;
      conveyances.push({
        pickId: asset.pickId,
        finalPick: Math.min(slot.finalPick, 14),
        originalTeamId: slot.originalTeamId,
        holderTeamId: asset.ownerTeamId,
        outcome: 'protected-retained',
        note: `Pick #${String(slot.finalPick)} retained by ${nameOf(slot.originalTeamId)}; ${asset.protection} protection triggered.`,
      });
    } else {
      slot.ownerTeamId = asset.ownerTeamId;
      conveyances.push({
        pickId: asset.pickId,
        finalPick: Math.min(slot.finalPick, 14),
        originalTeamId: slot.originalTeamId,
        holderTeamId: asset.ownerTeamId,
        outcome: 'conveyed',
        note: `Pick #${String(slot.finalPick)} conveys to ${nameOf(asset.ownerTeamId)}.`,
      });
    }
  }
  for (const swap of state.draftAssets) {
    if (swap.kind !== 'swap' || swap.draftYear !== draftYear || swap.round !== 1) continue;
    const ownSlot = slotByOriginal.get(swap.ownerTeamId);
    const counterSlot = slotByOriginal.get(swap.counterpartyTeamId);
    if (ownSlot === undefined || counterSlot === undefined) continue;
    if (counterSlot.finalPick < ownSlot.finalPick) {
      const ownOwner = ownSlot.ownerTeamId;
      ownSlot.ownerTeamId = counterSlot.ownerTeamId;
      counterSlot.ownerTeamId = ownOwner;
      conveyances.push({
        pickId: swap.pickId,
        finalPick: Math.min(counterSlot.finalPick, 14),
        originalTeamId: counterSlot.originalTeamId,
        holderTeamId: swap.ownerTeamId,
        outcome: 'swapped',
        note: `Swap exercised: ${nameOf(swap.ownerTeamId)} takes Pick #${String(counterSlot.finalPick)}.`,
      });
    }
  }
  resolved.sort((left, right) => left.finalPick - right.finalPick);
  return hotSeatLotteryResultSchema.parse({
    reveal,
    conveyances,
    resolvedPicks: resolved,
  });
}

export function generateHotSeatProspects(
  state: HotSeatState,
  draftYear: number,
  classSeed = hotSeatDraftClassSeed(state.runSeed, draftYear),
): HotSeatProspect[] {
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
): { prospects: HotSeatProspect[]; scouted: ScoutedProspect[] } {
  const prospects = generateHotSeatProspects(state, draft.draftYear, draft.classSeed);
  const scouted = scoutProspects(
    prospects.map(prospectToDraftProspect),
    draft.scoutingLevel,
    hotSeatScoutingSeed(state.runSeed, draft.draftYear),
  ).sort(
    (left, right) =>
      right.scoutedOverall - left.scoutedOverall ||
      right.ceilingOverall - left.ceilingOverall ||
      compareIds(left.prospectId, right.prospectId),
  );
  return { prospects, scouted };
}

export function hotSeatDraftBoard(
  state: HotSeatState,
): { prospects: HotSeatProspect[]; scouted: ScoutedProspect[] } | null {
  const draft = state.draft;
  if (draft === null) return null;
  return scoutingBoardOf(state, draft);
}

function buildDraftOrder(
  state: HotSeatState,
  lottery: HotSeatLotteryResult,
  draftYear: number,
): HotSeatDraftOrderSlot[] {
  const qualifiedPerConference = playoffTeamsPerConferenceFor(state.teams);
  const standings = computeHotSeatStandings(state, qualifiedPerConference);
  const allRows = [...standings.east, ...standings.west];
  const lotteryOriginalIds = [...lottery.resolvedPicks]
    .sort((left, right) => left.finalPick - right.finalPick)
    .map((pick) => pick.originalTeamId);
  const lotterySet = new Set<string>(lotteryOriginalIds.map((id) => id as string));
  const nonLotteryIds = allRows
    .filter((row) => !lotterySet.has(row.teamId))
    .sort(
      (left, right) =>
        left.winPct - right.winPct ||
        left.pointDifferential - right.pointDifferential ||
        left.pointsFor - right.pointsFor ||
        compareIds(left.teamId, right.teamId),
    )
    .map((row) => row.teamId as FranchiseId);
  const originalOrder: FranchiseId[] = [...lotteryOriginalIds, ...nonLotteryIds];
  if (originalOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolvedOwner = new Map<string, FranchiseId>(
    lottery.resolvedPicks.map((pick) => [pick.originalTeamId as string, pick.ownerTeamId]),
  );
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
  if (state.draft !== null && !state.draft.completed) return state.draft;
  const draftYear = state.seasonYear + 1;
  const lottery = buildLottery(state);
  const order = buildDraftOrder(state, lottery, draftYear);
  const draft = hotSeatDraftStateSchema.parse({
    draftYear,
    classSeed: hotSeatDraftClassSeed(state.runSeed, draftYear),
    scoutingLevel: 'basic',
    lottery,
    order,
    picks: [],
    completed: false,
  });
  state.draft = draft;
  return draft;
}

export function ensureHotSeatDraftStarted(state: HotSeatState): HotSeatDraftState {
  if (state.draft === null) return startHotSeatDraft(state);
  return state.draft;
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
  };
}

function graduateProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  pick: HotSeatDraftPickResult,
  prospect: HotSeatProspect,
): HotSeatPlayer {
  const playerId = prospect.prospectId as PlayerId;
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

function completeDraft(state: HotSeatState, draft: HotSeatDraftState): void {
  if (draft.completed) return;
  draft.completed = true;
  const prospects = generateHotSeatProspects(state, draft.draftYear, draft.classSeed);
  const byId = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  for (const pick of draft.picks) {
    const prospect = byId.get(pick.prospectId);
    if (prospect === undefined) continue;
    const existing = state.players.find((player) => player.playerId === pick.prospectId);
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

export function runHotSeatDraft(state: HotSeatState): {
  picksMade: number;
  completed: boolean;
} {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) return { picksMade: 0, completed: true };
  const remainingOrder = draft.order.slice(draft.picks.length);
  if (remainingOrder.length === 0) {
    completeDraft(state, draft);
    return { picksMade: 0, completed: true };
  }
  const { prospects, scouted } = scoutingBoardOf(state, draft);
  const prospectById = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  const scoutedById = new Map(scouted.map((prospect) => [prospect.prospectId, prospect]));
  const pickedIds = new Set(draft.picks.map((pick) => pick.prospectId));
  const remainingScouted = scouted.filter((prospect) => !pickedIds.has(prospect.prospectId));
  const order: DraftOrderSlot[] = remainingOrder.map((slot) => ({
    pickNumber: slot.pickNumber,
    round: slot.round,
    teamId: slot.teamId,
  }));
  const teams: DraftTeam[] = state.teams
    .map((team) => {
      const roster = state.players.filter((player) => player.teamId === team.teamId);
      return {
        teamId: team.teamId,
        displayName: team.displayName.slice(0, 64),
        gmPersonality: mapGmPersonality(team.gmPersonality),
        rosterPositions: roster.map((player) => player.positions.primary).slice(0, 20),
        hasFranchiseCenter: roster.some((player) => player.positions.playable.includes('C')),
      };
    })
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  const picks = runAutoDraft({
    order,
    board: remainingScouted,
    teams,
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
    completeDraft(state, draft);
  }
  return { picksMade, completed: draft.completed };
}

export function makeHotSeatDraftPick(
  state: HotSeatState,
  prospectId: string,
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
  const { prospects, scouted } = scoutingBoardOf(state, draft);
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
    completeDraft(state, draft);
  }
  return { result, completed: draft.completed };
}
