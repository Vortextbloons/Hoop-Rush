import {
  HOT_SEAT_DRAFT_WORKOUT_LIMIT,
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT,
  HOT_SEAT_TWO_WAY_MAX,
  HOT_SEAT_UDFA_SIGN_LIMIT,
  hotSeatDraftStateSchema,
  hotSeatLotteryRevealViewSchema,
  playerVersionId as makePlayerVersionId,
} from '@hoop-rush/data-contracts';
import type {
  DraftTeam,
  FranchiseId,
  HotSeatDraftOrderSlot,
  HotSeatDraftPickResult,
  HotSeatDraftState,
  HotSeatLotteryRevealView,
  HotSeatPlayer,
  HotSeatProspect,
  HotSeatState,
  HotSeatSummerLeagueLine,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { runAutoDraft, scoutProspect } from '../../draft-lab/index.ts';
import { createRng } from '../../sim/rng.ts';
import { assignProgressionTrajectory } from '../../progression/index.ts';
import { progressionTrajectoryForArc } from '../../prospect-gen/adapters.ts';
import { offseasonApronPenaltyForPayroll } from '../../offseason/index.ts';
import { ensureHotSeatAwardsLocks } from '../awards.ts';
import {
  hotSeatAutoDraftSeed,
  hotSeatDraftClassSeed,
  hotSeatLedgerEntryId,
  hotSeatProgressionCareerSeed,
  hotSeatScoutingSeed,
} from '../seeds.ts';
import {
  activeFrozenFirstRoundPicks,
  hotSeatHardCapViolationMessage,
  hotSeatTeamPayrollDollars,
  syncSecondApronPickFreezes,
} from '../hard-cap.ts';
import {
  deadMoneyDueThisSeason,
  hotSeatTwoWaySalaryDollarsForSeason,
  rosterCountsForTeam,
  twoWayEligibilityReason,
} from '../roster.ts';
import type { HotSeatHistoricalCatalog } from '../variants/hot-seat/scenarios/types.ts';
import { clamp, compareIds, seasonKeyForYear } from '../util.ts';
import { _mapGmPersonality } from './draft-support.ts';
import { _buildLottery } from './draft-lottery.ts';
import type { _LotteryBuild } from './draft-lottery.ts';
import { _prospectToDraftProspect, generateHotSeatProspects } from './draft-prospects.ts';
import {
  _freezeHotSeatUdfaPool,
  _scoutingBoardOf,
  _summerLeagueLineFor,
  generateHotSeatUdfaProspects,
  hotSeatUdfaMinimumDollars,
} from './draft-board.ts';
import { _completeDraft, _ledgerDraftPick, _makeDraftPickResult } from './draft-picks.ts';

function buildDraftOrder(
  state: HotSeatState,
  resolution: _LotteryBuild,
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
    const roundOrder = round === 1 ? originalOrder : resolution.roundTwoOrder;
    for (const originalTeamId of roundOrder) {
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
  // Assess this season's freezes now and persist them: the bump below
  // and the draft-night trade freeze share this one assessed set, so a
  // payroll dip after the assessment cannot unfreeze the pick.
  syncSecondApronPickFreezes(state);
  const penalizedTeamIds = new Set<string>(
    activeFrozenFirstRoundPicks(state)
      .filter((entry) => entry.draftYear === draftYear)
      .map((entry) => entry.originalTeamId),
  );
  for (const team of state.teams) {
    const payrollDollars =
      state.players
        .filter((player) => player.teamId === team.teamId)
        .reduce((sum, player) => sum + player.contract.salaryDollars, 0) +
      deadMoneyDueThisSeason(state, team.teamId);
    const penalty = offseasonApronPenaltyForPayroll(
      payrollDollars,
      state.seasonYear,
      state.header.startedSeasonYear,
    );
    if (penalty.draftPickPenalty !== 'none') penalizedTeamIds.add(team.teamId);
  }
  if (penalizedTeamIds.size === 0) return order;
  const roundOne = order.filter((slot) => slot.round === 1);
  const roundTwo = order.filter((slot) => slot.round === 2);
  const cleanRoundOne = roundOne.filter((slot) => !penalizedTeamIds.has(slot.originalTeamId));
  const frozenRoundOne = roundOne.filter((slot) => penalizedTeamIds.has(slot.originalTeamId));
  return [...cleanRoundOne, ...frozenRoundOne, ...roundTwo].map((slot, index) => ({
    ...slot,
    pickNumber: index + 1,
  }));
}

export function startHotSeatDraft(state: HotSeatState): HotSeatDraftState {
  ensureHotSeatAwardsLocks(state);
  if (state.draft !== null && !state.draft.completed) return state.draft;
  const draftYear = state.seasonYear + 1;
  const resolution = _buildLottery(state);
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
  const { prospects } = _scoutingBoardOf(state, draft, historicalCatalog);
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

/** Below this overall a rostered player does not fill a positional need. */
const DRAFT_NEED_MIN_OVERALL = 62;
/** A center only blocks other centers when he is actually a franchise-caliber one. */
const FRANCHISE_CENTER_MIN_OVERALL = 80;

function draftedPositionsByTeamOf(
  draft: HotSeatDraftState,
): Record<string, HotSeatDraftPickResult['primaryPosition'][]> {
  const byTeam: Record<string, HotSeatDraftPickResult['primaryPosition'][]> = {};
  for (const pick of draft.picks) {
    const list = byTeam[pick.teamId as string] ?? [];
    list.push(pick.primaryPosition);
    byTeam[pick.teamId as string] = list;
  }
  return byTeam;
}

function draftTeamsForState(state: HotSeatState): DraftTeam[] {
  return state.teams
    .map((team) => {
      const roster = state.players.filter((player) => player.teamId === team.teamId);
      const rosterPositions = roster
        .filter((player) => player.summaryRatings.overallRating >= DRAFT_NEED_MIN_OVERALL)
        .map((player) => player.positions.primary)
        .slice(0, 20);
      return {
        teamId: team.teamId,
        displayName: team.displayName.slice(0, 64),
        gmPersonality: _mapGmPersonality(team.gmPersonality),
        rosterPositions: rosterPositions as DraftTeam['rosterPositions'],
        hasFranchiseCenter: roster.some(
          (player) =>
            player.positions.playable.includes('C') &&
            player.summaryRatings.overallRating >= FRANCHISE_CENTER_MIN_OVERALL,
        ),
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
  const { prospects } = _scoutingBoardOf(state, draft, historicalCatalog);
  const prospectById = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  const scoutingSeed = hotSeatScoutingSeed(state.runSeed, draft.draftYear);
  const autoDraftSeed = hotSeatAutoDraftSeed(state.runSeed, draft.draftYear);
  let picksMade = 0;
  // One pick at a time so every AI team drafts off its own scouting board:
  // each team re-reads the remaining class through its own seeded fog at
  // 'basic' (analytics-lab front offices get the sharper full-workout
  // read). The user's workouts sharpen only the user's board — AI teams
  // never see them, and the user's own auto picks keep the shared board
  // (including workout upgrades) exactly as manual picks read it.
  // Per-pick seeds keep the result identical regardless of how the caller
  // batches slots around the user's picks.
  const workoutIds = new Set(draft.workoutProspectIds);
  for (const slot of slotsToRun) {
    const team = state.teams.find((entry) => entry.teamId === slot.teamId);
    const isUserSlot = slot.teamId === state.userTeamId;
    const pickedIds = new Set(draft.picks.map((pick) => pick.prospectId));
    const board = prospects
      .filter((prospect) => !pickedIds.has(prospect.prospectId))
      .map((prospect) => {
        if (isUserSlot) {
          const level = workoutIds.has(prospect.prospectId) ? 'full-workout' : draft.scoutingLevel;
          return scoutProspect(
            _prospectToDraftProspect(prospect),
            level,
            createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`),
          );
        }
        const level: 'basic' | 'full-workout' =
          team?.gmPersonality === 'analytics-lab' ? 'full-workout' : 'basic';
        return scoutProspect(
          _prospectToDraftProspect(prospect),
          level,
          createRng(`${scoutingSeed}:ai-board:${slot.teamId}:${prospect.prospectId}`),
        );
      });
    const [autoPick] = runAutoDraft({
      order: [{ pickNumber: slot.pickNumber, round: slot.round, teamId: slot.teamId }],
      board,
      teams: draftTeamsForState(state),
      seed: autoDraftSeed,
      draftedPositionsByTeam: draftedPositionsByTeamOf(draft),
    });
    if (autoPick === undefined)
      throw new Error(`hot seat draft: missing auto pick ${String(slot.pickNumber)}`);
    const prospect = prospectById.get(autoPick.prospectId);
    if (prospect === undefined) {
      throw new Error(`hot seat draft: unknown prospect ${autoPick.prospectId}`);
    }
    const result = _makeDraftPickResult(state, draft, slot, prospect, autoPick.scoutedOverall);
    draft.picks.push(result);
    _ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
    picksMade += 1;
  }
  draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
  if (draft.picks.length >= draft.order.length) {
    _completeDraft(state, draft, historicalCatalog);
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
    _completeDraft(state, draft, historicalCatalog);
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
  const { prospects, scouted } = _scoutingBoardOf(state, draft, historicalCatalog);
  const prospect = prospects.find((entry) => entry.prospectId === prospectId);
  if (prospect === undefined) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  const scoutedProspect = scouted.find((entry) => entry.prospectId === prospectId);
  const result = _makeDraftPickResult(
    state,
    draft,
    slot,
    prospect,
    scoutedProspect?.scoutedOverall ?? prospect.trueOverall,
  );
  draft.picks.push(result);
  _ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
  if (draft.picks.length >= draft.order.length) {
    draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
    _completeDraft(state, draft, historicalCatalog);
  }
  return { result, completed: draft.completed };
}

function findClassOrUdfaProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): HotSeatProspect | undefined {
  const inClass = generateHotSeatProspects(
    state,
    draft.draftYear,
    draft.classSeed,
    historicalCatalog,
  );
  const found = inClass.find((prospect) => prospect.prospectId === prospectId);
  if (found !== undefined) return found;
  return generateHotSeatUdfaProspects(state, historicalCatalog).find(
    (prospect) => prospect.prospectId === prospectId,
  );
}

/**
 * Invite a drafted rookie or UDFA-pool prospect to the user's summer-league
 * roster. The Vegas line is generated deterministically at invite time, so
 * an invite before or after draft night yields the same showcase.
 */
export function inviteHotSeatSummerLeague(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
): { line: HotSeatSummerLeagueLine; invitesUsed: number; invitesRemaining: number } {
  const draft = ensureHotSeatDraftStarted(state);
  if (draft.completed) _freezeHotSeatUdfaPool(state, historicalCatalog);
  if (draft.summerLeagueInviteIds.includes(prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} is already invited to summer league`);
  }
  if (draft.summerLeagueInviteIds.length >= HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT) {
    throw new Error(
      `hot seat draft: summer-league roster full (${String(HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT)} invites max)`,
    );
  }
  const prospect = findClassOrUdfaProspect(state, draft, prospectId, historicalCatalog);
  if (prospect === undefined) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  const alreadyRostered = state.players.some(
    (player) => player.playerId === prospectId || player.playerId === prospect.historicalPlayerId,
  );
  const signedElsewhere =
    prospect.historicalPlayerId !== undefined &&
    state.draft?.picks.some(
      (pick) => pick.prospectId === prospectId && pick.teamId !== state.userTeamId,
    );
  if (
    alreadyRostered &&
    !draft.picks.some(
      (pick) => pick.teamId === state.userTeamId && pick.prospectId === prospectId,
    ) &&
    signedElsewhere
  ) {
    throw new Error(`hot seat draft: ${prospect.displayName} is already signed elsewhere`);
  }
  if (
    draft.picks.some((pick) => pick.prospectId === prospectId && pick.teamId !== state.userTeamId)
  ) {
    throw new Error(`hot seat draft: ${prospect.displayName} was drafted by another team`);
  }
  const line = _summerLeagueLineFor(state, draft, prospect);
  draft.summerLeagueInviteIds.push(prospectId);
  draft.summerLeagueLines.push(line);
  return {
    line,
    invitesUsed: draft.summerLeagueInviteIds.length,
    invitesRemaining: HOT_SEAT_SUMMER_LEAGUE_INVITE_LIMIT - draft.summerLeagueInviteIds.length,
  };
}

export type HotSeatUdfaContractKind = 'standard' | 'two-way';

/**
 * Sign an undrafted prospect from the completed draft board. `standard`
 * is a veteran-minimum deal at the applicable minimum for the draft
 * season; `two-way` follows the roster flow's real two-way rules
 * (rookie / age-27 eligibility, two slots max, roster two-way salary).
 * Both kinds count toward the UDFA signing limit; standard deals occupy
 * a standard slot, two-ways sit outside the standard count.
 */
export function signHotSeatUdfa(
  state: HotSeatState,
  prospectId: string,
  historicalCatalog?: HotSeatHistoricalCatalog,
  options?: { contractKind?: HotSeatUdfaContractKind },
): { player: HotSeatPlayer; signedCount: number; contractKind: HotSeatUdfaContractKind } {
  const contractKind = options?.contractKind ?? 'standard';
  const draft = ensureHotSeatDraftStarted(state);
  if (!draft.completed) {
    throw new Error('hot seat draft: UDFAs can only be signed after the draft completes');
  }
  if (draft.udfaSignedProspectIds.includes(prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} is already signed`);
  }
  if (draft.udfaSignedProspectIds.length >= HOT_SEAT_UDFA_SIGN_LIMIT) {
    throw new Error(
      `hot seat draft: UDFA signing limit reached (${String(HOT_SEAT_UDFA_SIGN_LIMIT)} max)`,
    );
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} was drafted — not a UDFA`);
  }
  const counts = rosterCountsForTeam(state, state.userTeamId);
  if (contractKind === 'two-way') {
    if (counts.twoWay >= HOT_SEAT_TWO_WAY_MAX) {
      throw new Error(
        `hot seat draft: both two-way slots are taken (${String(HOT_SEAT_TWO_WAY_MAX)} max)`,
      );
    }
  } else if (counts.standardSlotsUsed >= HOT_SEAT_MAX_ROSTER_SIZE) {
    throw new Error('hot seat draft: roster is full — cut or trade a player before signing a UDFA');
  }
  const prospect = _freezeHotSeatUdfaPool(state, historicalCatalog).find(
    (entry) => entry.prospectId === prospectId,
  );
  if (prospect === undefined) {
    // A drafted-class name can be signed only if it somehow went undrafted
    // (class smaller than the order); fall back to the class prospect.
    const classProspect = findClassOrUdfaProspect(state, draft, prospectId, historicalCatalog);
    if (classProspect === undefined) {
      throw new Error(`hot seat draft: unknown UDFA ${prospectId}`);
    }
    return signUndraftedProspect(state, draft, classProspect, contractKind);
  }
  return signUndraftedProspect(state, draft, prospect, contractKind);
}

function signUndraftedProspect(
  state: HotSeatState,
  draft: HotSeatDraftState,
  prospect: HotSeatProspect,
  contractKind: HotSeatUdfaContractKind,
): { player: HotSeatPlayer; signedCount: number; contractKind: HotSeatUdfaContractKind } {
  const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
  if (state.players.some((player) => player.playerId === playerId)) {
    throw new Error(`hot seat draft: ${prospect.displayName} is already rostered`);
  }
  const nextSeasonKey = seasonKeyForYear(draft.draftYear);
  const playable = [...new Set([prospect.primaryPosition, ...prospect.playablePositions])].sort();
  const careerSeed = hotSeatProgressionCareerSeed(state.runSeed, playerId);
  const summerLine = draft.summerLeagueLines.find(
    (line) => line.prospectId === prospect.prospectId,
  );
  // Summer-league standouts earn a modest development bump on signing:
  // proven against pros, not a ratings rewrite.
  const showcaseBump = summerLine?.standout === true ? 2 : 0;
  const nextSalaryDollars =
    contractKind === 'two-way'
      ? hotSeatTwoWaySalaryDollarsForSeason(draft.draftYear, state.header.startedSeasonYear)
      : hotSeatUdfaMinimumDollars(draft.draftYear, state.header.startedSeasonYear);
  const hardCapMessage = hotSeatHardCapViolationMessage(
    state,
    state.userTeamId,
    hotSeatTeamPayrollDollars(state, state.userTeamId) + nextSalaryDollars,
  );
  if (hardCapMessage !== null) throw new Error(`hot seat draft: ${hardCapMessage}`);
  const player: HotSeatPlayer = {
    playerId,
    playerVersionId: makePlayerVersionId(playerId, state.userTeamId, 'hot-seat', nextSeasonKey),
    displayName: prospect.displayName,
    teamId: state.userTeamId,
    age: prospect.age,
    positions: {
      primary: prospect.primaryPosition,
      secondary: playable.filter((position) => position !== prospect.primaryPosition).slice(0, 4),
      playable,
    },
    heightInches: prospect.heightInches,
    weightLbs: prospect.weightLbs,
    summaryRatings: {
      overallRating: clamp(prospect.summaryRatings.overallRating + showcaseBump, 40, 99),
      offenseRating: prospect.summaryRatings.offenseRating,
      defenseRating: prospect.summaryRatings.defenseRating,
    },
    detailedRatings: prospect.detailedRatings,
    tendencies: prospect.tendencies,
    stamina: prospect.stamina,
    durability: prospect.durability,
    isRookie: true,
    draftYear: draft.draftYear,
    trajectory:
      prospect.hiddenArc === undefined
        ? assignProgressionTrajectory(careerSeed, playerId)
        : progressionTrajectoryForArc(prospect.hiddenArc),
    peakOverall: prospect.trueOverall,
    potentialOverall: clamp(Math.max(prospect.trueCeilingOverall, prospect.trueOverall), 0, 99),
    starPatience: 55,
    ...(prospect.identity === undefined ? {} : { identity: prospect.identity }),
    ...(prospect.hometown === undefined ? {} : { hometown: prospect.hometown }),
    ...(prospect.country === undefined ? {} : { country: prospect.country }),
    ...(prospect.nickname === undefined ? {} : { nickname: prospect.nickname }),
    ...(prospect.portrait === undefined ? {} : { portrait: prospect.portrait }),
    contract:
      contractKind === 'two-way'
        ? {
            salaryDollars: nextSalaryDollars,
            yearsRemaining: 1,
            optionType: 'none' as const,
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: nextSeasonKey,
          }
        : {
            // Veteran-minimum deals must pay exactly the applicable minimum
            // for the signing season (the cap sheet rejects bumped rookie
            // scale instead).
            salaryDollars: nextSalaryDollars,
            yearsRemaining: 2,
            optionType: 'none' as const,
            rookieScale: false,
            birdRights: false,
            contractType: 'veteran-minimum' as const,
            signedSeasonKey: nextSeasonKey,
          },
    rosterSlot: contractKind === 'two-way' ? 'two-way' : 'standard',
  };
  if (contractKind === 'two-way') {
    const reason = twoWayEligibilityReason(player);
    if (reason !== null) throw new Error(`hot seat draft: ${reason}`);
  }
  state.players.push(player);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  draft.udfaSignedProspectIds.push(prospect.prospectId);
  const team = state.teams.find((entry) => entry.teamId === state.userTeamId);
  state.gmLedger.push({
    kind: 'draft-pick',
    entryId: hotSeatLedgerEntryId(
      state.runSeed,
      'udfa',
      state.seasonYear,
      `${String(draft.draftYear)}:${prospect.prospectId}`,
    ),
    seasonKey: state.seasonKey,
    pickId: `udfa-${prospect.prospectId}`,
    pickNumber: 60,
    round: 2,
    prospectId: prospect.prospectId,
    prospectName: prospect.displayName,
    teamId: state.userTeamId,
    teamName: team?.displayName ?? state.userTeamId,
    trueOverall: prospect.trueOverall,
    scoutedOverall: prospect.trueOverall,
    ...(prospect.historicalPlayerId === undefined
      ? {}
      : { historicalPlayerId: prospect.historicalPlayerId }),
    note: `UDFA signing: ${prospect.displayName} (${String(prospect.trueOverall)} OVR) to ${team?.displayName ?? state.userTeamId} on a ${contractKind === 'two-way' ? 'two-way' : 'standard minimum'} deal.`.slice(
      0,
      320,
    ),
  });
  return { player, signedCount: draft.udfaSignedProspectIds.length, contractKind };
}

export { generateHotSeatProspects } from './draft-prospects.ts';
export {
  generateHotSeatUdfaProspects,
  hotSeatDraftBoard,
  hotSeatUdfaMinimumDollars,
} from './draft-board.ts';
export { evaluateHotSeatDraftTrade, executeHotSeatDraftTrade } from './draft-trade.ts';
export type {
  HotSeatDraftTradePreview,
  HotSeatDraftTradeRosterCount,
  HotSeatDraftTradeViolation,
} from './draft-trade.ts';
