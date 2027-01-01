import { teamNameOf } from '../systems/util.ts';
import {
  slotGroupOf,
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
  UNIVERSE_DRAFT_WORKOUT_LIMIT,
  UNIVERSE_PLAYER_RATING_MODEL_VERSION,
  migrateUniversePlayerRatingModel,
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT,
  UNIVERSE_TWO_WAY_MAX,
  UNIVERSE_UDFA_SIGN_LIMIT,
  universeDraftStateSchema,
  universeLotteryRevealViewSchema,
  playerVersionId as makePlayerVersionId,
} from '@hoop-rush/data-contracts';
import type {
  DraftTeam,
  FranchiseId,
  UniverseDraftOrderSlot,
  UniverseDraftPickResult,
  UniverseDraftState,
  UniverseLotteryRevealView,
  UniversePlayer,
  UniverseProspect,
  UniverseState,
  UniverseSummerLeagueLine,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { runAutoDraft, scoutProspect } from '../../draft-lab/index.ts';
import { createRng } from '../../sim/rng.ts';
import { assignProgressionTrajectory } from '../../progression/index.ts';
import { progressionTrajectoryForArc } from '../../prospect-gen/adapters.ts';
import { offseasonApronPenaltyForPayroll } from '../../offseason/index.ts';
import { ensureUniverseAwardsLocks } from '../awards.ts';
import {
  universeAutoDraftSeed,
  universeDraftClassSeed,
  universeLedgerEntryId,
  universeProgressionCareerSeed,
  universeScoutingSeed,
} from '../seeds.ts';
import {
  activeFrozenFirstRoundPicks,
  universeHardCapViolationMessage,
  universeTeamPayrollDollars,
  syncSecondApronPickFreezes,
} from '../hard-cap.ts';
import { deadMoneyDueThisSeason, universeTwoWaySalaryDollarsForSeason, rosterCountsForTeam, twoWayEligibilityReason } from '../roster.ts';
import type { UniverseHistoricalCatalog } from '../scenarios/types.ts';
import { clamp, compareIds, seasonKeyForYear } from '../util.ts';
import { _mapGmPersonality } from './draft-support.ts';
import { executeUniverseDraftTrade } from './draft-trade.ts';
import { _buildLottery } from './draft-lottery.ts';
import type { _LotteryBuild } from './draft-lottery.ts';
import { _prospectToDraftProspect, generateUniverseProspects } from './draft-prospects.ts';
import {
  _freezeUniverseUdfaPool,
  _scoutingBoardOf,
  _summerLeagueLineFor,
  generateUniverseUdfaProspects,
  universeUdfaMinimumDollars,
} from './draft-board.ts';
import { _completeDraft, _ledgerDraftPick, _makeDraftPickResult } from './draft-picks.ts';
import { rebuildRushSigningRestrictionRejection } from '../variants/rebuild-rush/restrictions.ts';

function buildDraftOrder(state: UniverseState, resolution: _LotteryBuild, draftYear: number): UniverseDraftOrderSlot[] {
  const originalOrder: FranchiseId[] = resolution.fullOrder;
  if (originalOrder.length !== state.teams.length) {
    throw new Error('hot seat draft: draft order does not cover every team');
  }
  const resolvedOwner = resolution.ownersByOriginal;
  const order: UniverseDraftOrderSlot[] = [];
  let pickNumber = 1;
  for (const round of [1, 2] as const) {
    const roundOrder = round === 1 ? originalOrder : resolution.roundTwoOrder;
    for (const originalTeamId of roundOrder) {
      const asset = state.draftAssets.find(
        (entry) =>
          entry.kind === 'pick' && entry.draftYear === draftYear && entry.round === round && entry.originalTeamId === originalTeamId,
      );
      const pickId = asset?.pickId ?? `pick-${originalTeamId}-${String(draftYear)}-r${String(round)}`;
      const owner: FranchiseId =
        round === 1 ? (resolvedOwner.get(originalTeamId) ?? asset?.ownerTeamId ?? originalTeamId) : (asset?.ownerTeamId ?? originalTeamId);
      order.push({ pickNumber, round, pickId, originalTeamId, teamId: owner });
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
      state.players.filter((player) => player.teamId === team.teamId).reduce((sum, player) => sum + player.contract.salaryDollars, 0) +
      deadMoneyDueThisSeason(state, team.teamId);
    const penalty = offseasonApronPenaltyForPayroll(payrollDollars, state.seasonYear, state.header.startedSeasonYear);
    if (penalty.draftPickPenalty !== 'none') penalizedTeamIds.add(team.teamId);
  }
  if (penalizedTeamIds.size === 0) return order;
  const roundOne = order.filter((slot) => slot.round === 1);
  const roundTwo = order.filter((slot) => slot.round === 2);
  const cleanRoundOne = roundOne.filter((slot) => !penalizedTeamIds.has(slot.originalTeamId));
  const frozenRoundOne = roundOne.filter((slot) => penalizedTeamIds.has(slot.originalTeamId));
  return [...cleanRoundOne, ...frozenRoundOne, ...roundTwo].map((slot, index) => ({ ...slot, pickNumber: index + 1 }));
}

export function startUniverseDraft(state: UniverseState): UniverseDraftState {
  ensureUniverseAwardsLocks(state);
  if (state.draft !== null && !state.draft.completed) return state.draft;
  const draftYear = state.seasonYear + 1;
  const resolution = _buildLottery(state);
  const lottery = resolution.lottery;
  const order = buildDraftOrder(state, resolution, draftYear);
  const draft = universeDraftStateSchema.parse({
    draftYear,
    classSeed: universeDraftClassSeed(state.runSeed, draftYear),
    classVersion: UNIVERSE_DRAFT_CLASS_VERSION,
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

export function ensureUniverseDraftStarted(state: UniverseState): UniverseDraftState {
  ensureUniverseAwardsLocks(state);
  if (state.draft === null) return startUniverseDraft(state);
  return state.draft;
}

export function universeLotteryRevealView(state: UniverseState): UniverseLotteryRevealView | null {
  const draft = state.draft;
  if (draft === null) return null;
  const revealCount = Math.min(draft.lotteryRevealCount, draft.lottery.reveal.length);
  const resolvedByOriginal = new Map(draft.lottery.resolvedPicks.map((pick) => [pick.originalTeamId as string, pick]));
  const protectedByPick = new Map(
    draft.lottery.conveyances.filter((entry) => entry.outcome === 'protected-retained').map((entry) => [entry.pickId, entry]),
  );
  const picks = draft.lottery.reveal.slice(0, revealCount).map((entry) => {
    const resolved = resolvedByOriginal.get(entry.teamId);
    const ownerTeamId = resolved?.ownerTeamId ?? entry.teamId;
    const protectedRetained = [...protectedByPick.values()].some(
      (conveyance) => conveyance.finalPick === entry.finalPick && conveyance.originalTeamId === entry.teamId,
    );
    return { ...entry, ownerTeamId, protectedRetained };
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
  return universeLotteryRevealViewSchema.parse({
    draftYear: draft.draftYear,
    revealCount,
    totalEntries: draft.lottery.reveal.length,
    fullyRevealed: revealCount >= draft.lottery.reveal.length,
    picks,
    conveyances,
    firstRoundObligations,
  });
}

export function revealUniverseLottery(
  state: UniverseState,
  entries: number,
): { revealed: number; total: number; fullyRevealed: boolean; newlyRevealed: number } {
  const draft = ensureUniverseDraftStarted(state);
  const total = draft.lottery.reveal.length;
  if (draft.lotteryRevealCount >= total) {
    throw new Error('hot seat draft: the lottery is already fully revealed');
  }
  const requested = Math.max(1, Math.min(total - draft.lotteryRevealCount, Math.floor(entries)));
  const newlyRevealed = requested;
  draft.lotteryRevealCount += requested;
  return { revealed: draft.lotteryRevealCount, total, fullyRevealed: draft.lotteryRevealCount >= total, newlyRevealed };
}

export function scoutUniverseProspect(
  state: UniverseState,
  prospectId: string,
  historicalCatalog?: UniverseHistoricalCatalog,
): { workoutsUsed: number; workoutsRemaining: number } {
  const draft = ensureUniverseDraftStarted(state);
  if (draft.completed) throw new Error('hot seat draft: the draft is already complete');
  if (draft.workoutProspectIds.includes(prospectId)) {
    throw new Error(`hot seat draft: prospect ${prospectId} already completed a workout`);
  }
  if (draft.workoutProspectIds.length >= UNIVERSE_DRAFT_WORKOUT_LIMIT) {
    throw new Error(`hot seat draft: workout budget exhausted (${String(UNIVERSE_DRAFT_WORKOUT_LIMIT)} prospects max)`);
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
    workoutsRemaining: UNIVERSE_DRAFT_WORKOUT_LIMIT - draft.workoutProspectIds.length,
  };
}

/**
 * Staff workout assignment: spend the remaining workout budget on the top
 * of your own board (same order the draft room reads), skipping names
 * already worked out or off the board. Returns how many were assigned.
 */
export function autoAssignUniverseDraftWorkouts(state: UniverseState, historicalCatalog?: UniverseHistoricalCatalog): number {
  const draft = ensureUniverseDraftStarted(state);
  if (draft.completed) return 0;
  const remaining = UNIVERSE_DRAFT_WORKOUT_LIMIT - draft.workoutProspectIds.length;
  if (remaining <= 0) return 0;
  const { scouted } = _scoutingBoardOf(state, draft, historicalCatalog);
  const workedOut = new Set(draft.workoutProspectIds);
  const drafted = new Set(draft.picks.map((pick) => String(pick.prospectId)));
  let assigned = 0;
  for (const prospect of scouted) {
    if (assigned >= remaining) break;
    if (workedOut.has(prospect.prospectId) || drafted.has(String(prospect.prospectId))) continue;
    draft.workoutProspectIds.push(prospect.prospectId);
    assigned += 1;
  }
  return assigned;
}

/**
 * Staff UDFA signings after the draft: fill open standard slots (up to the
 * signing limit) with the best available undrafted prospects, nudged
 * toward the thinnest position groups on the roster. Manual legality
 * (limits, slots, hard cap) still applies per signing; failures skip.
 */
export function autoSignUniverseUdfas(state: UniverseState, historicalCatalog?: UniverseHistoricalCatalog): number {
  const draft = ensureUniverseDraftStarted(state);
  if (!draft.completed) return 0;
  const signedIds = new Set(draft.udfaSignedProspectIds.map(String));
  const draftedIds = new Set(draft.picks.map((pick) => String(pick.prospectId)));
  const groupCounts = { G: 0, F: 0, C: 0 } as Record<string, number>;
  for (const player of state.players) {
    if (player.teamId !== state.userTeamId) continue;
    for (const position of player.positions.playable) {
      const group = slotGroupOf(position) as string;
      groupCounts[group] = (groupCounts[group] ?? 0) + 1;
    }
  }
  const pool = _freezeUniverseUdfaPool(state, historicalCatalog)
    .filter(
      (prospect) =>
        !signedIds.has(String(prospect.prospectId)) &&
        !draftedIds.has(String(prospect.prospectId)) &&
        !state.players.some((player) => String(player.playerId) === String(prospect.historicalPlayerId ?? prospect.prospectId)),
    )
    .sort((left, right) => {
      const scoreOf = (prospect: UniverseProspect): number => {
        const group = slotGroupOf(prospect.primaryPosition) as string;
        const thinness = (groupCounts[group] ?? 0) <= 2 ? 4 : (groupCounts[group] ?? 0) === 3 ? 2 : 0;
        return prospect.summaryRatings.overallRating + thinness;
      };
      return (
        scoreOf(right) - scoreOf(left) ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        left.age - right.age ||
        compareIds(left.prospectId, right.prospectId)
      );
    });
  let signed = 0;
  for (const prospect of pool) {
    if (draft.udfaSignedProspectIds.length >= UNIVERSE_UDFA_SIGN_LIMIT) break;
    if (rosterCountsForTeam(state, state.userTeamId).standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) break;
    try {
      signUniverseUdfa(state, prospect.prospectId, historicalCatalog);
      signed += 1;
    } catch {
      // Hard-cap or eligibility refusal: staff move to the next name.
      continue;
    }
  }
  return signed;
}

/** Below this overall a rostered player does not fill a positional need. */
const DRAFT_NEED_MIN_OVERALL = 62;
/** A center only blocks other centers when he is actually a franchise-caliber one. */
const FRANCHISE_CENTER_MIN_OVERALL = 80;

function draftedPositionsByTeamOf(draft: UniverseDraftState): Record<string, UniverseDraftPickResult['primaryPosition'][]> {
  const byTeam: Record<string, UniverseDraftPickResult['primaryPosition'][]> = {};
  for (const pick of draft.picks) {
    const list = byTeam[pick.teamId as string] ?? [];
    list.push(pick.primaryPosition);
    byTeam[pick.teamId as string] = list;
  }
  return byTeam;
}

function draftTeamsForState(state: UniverseState): DraftTeam[] {
  return state.teams
    .map((team) => {
      const roster = state.players.filter((player) => player.teamId === team.teamId);
      // Need reads should reflect the talent that actually plays: rank by
      // overall before taking the rotation slice, not roster-storage order.
      const rosterPositions = [...roster]
        .sort(
          (left, right) =>
            right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
        )
        .filter((player) => player.summaryRatings.overallRating >= DRAFT_NEED_MIN_OVERALL)
        .map((player) => player.positions.primary)
        .slice(0, 20);
      const plan = state.livingAi?.organizationalPlans?.find((entry) => entry.teamId === team.teamId) ?? null;
      const coreOverall = cpuRosterCoreOverall(state, team.teamId);
      return {
        teamId: team.teamId,
        displayName: team.displayName.slice(0, 64),
        gmPersonality: _mapGmPersonality(team.gmPersonality),
        rosterPositions: rosterPositions as DraftTeam['rosterPositions'],
        hasFranchiseCenter: roster.some(
          (player) => player.positions.playable.includes('C') && player.summaryRatings.overallRating >= FRANCHISE_CENTER_MIN_OVERALL,
        ),
        contending: plan !== null ? plan.direction === 'contend-now' : coreOverall >= 82,
        rebuilding: plan !== null ? plan.direction === 'build-around-youth' || plan.direction === 'cap-reset' : coreOverall < 79,
      };
    })
    .sort((left, right) => compareIds(left.teamId, right.teamId));
}

/** Mean overall of a team's five best players (contender detection for trade-ups). */
function cpuRosterCoreOverall(state: UniverseState, teamId: string): number {
  const overalls = state.players
    .filter((player) => player.teamId === teamId)
    .map((player) => player.summaryRatings.overallRating)
    .sort((left, right) => right - left)
    .slice(0, 5);
  return overalls.length === 0 ? 0 : overalls.reduce((sum, value) => sum + value, 0) / overalls.length;
}

/**
 * CPU workout budget: rival front offices work out a handful of prospects
 * at full sharpness, the same way the user spends a bounded workout budget
 * — they do not get a full-workout read on the entire remaining board.
 * Analytics-driven offices run a slightly larger operation; everyone else
 * matches the user's budget. Selections are made once per team per draft
 * and persisted on the draft state, so the budget is cumulative across
 * every pick the team makes (recomputing targets from each shrinking
 * board would quietly evaluate far more prospects than the budget
 * allows). The budget is spent where a team's board and roster needs
 * point: the highest basic-scouted prospects, nudged toward the thinnest
 * position groups on the roster, at the moment the team first engages.
 */
export function _cpuWorkoutBudgetFor(personality: string | undefined): number {
  return personality === 'analytics-lab' ? 5 : UNIVERSE_DRAFT_WORKOUT_LIMIT;
}

export function _cpuWorkoutProspectIdsFor(input: {
  readonly state: UniverseState;
  readonly draft: UniverseDraftState;
  readonly teamId: string;
  readonly remaining: readonly UniverseProspect[];
  readonly basicScoutedOverallById: ReadonlyMap<string, number>;
}): ReadonlySet<string> {
  const persisted = input.draft.cpuWorkoutsByTeam?.[input.teamId];
  if (persisted !== undefined) return new Set(persisted);
  const team = input.state.teams.find((entry) => entry.teamId === input.teamId);
  const budget = _cpuWorkoutBudgetFor(team?.gmPersonality);
  const groupCounts: Record<string, number> = { G: 0, F: 0, C: 0 };
  for (const player of input.state.players) {
    if (player.teamId !== input.teamId || player.summaryRatings.overallRating < DRAFT_NEED_MIN_OVERALL) continue;
    const group = slotGroupOf(player.positions.primary) as string;
    groupCounts[group] = (groupCounts[group] ?? 0) + 1;
  }
  const needBonusFor = (prospect: UniverseProspect): number => {
    const group = slotGroupOf(prospect.primaryPosition) as string;
    const count = groupCounts[group] ?? 0;
    return count <= 1 ? 3 : count === 2 ? 1.5 : 0;
  };
  const ranked = [...input.remaining].sort((left, right) => {
    const leftScore = (input.basicScoutedOverallById.get(left.prospectId) ?? 0) + needBonusFor(left);
    const rightScore = (input.basicScoutedOverallById.get(right.prospectId) ?? 0) + needBonusFor(right);
    return (
      rightScore - leftScore ||
      (input.basicScoutedOverallById.get(right.prospectId) ?? 0) - (input.basicScoutedOverallById.get(left.prospectId) ?? 0) ||
      compareIds(left.prospectId, right.prospectId)
    );
  });
  const selectedIds = ranked.slice(0, budget).map((prospect) => prospect.prospectId);
  input.draft.cpuWorkoutsByTeam = { ...(input.draft.cpuWorkoutsByTeam ?? {}), [input.teamId]: selectedIds };
  return new Set(selectedIds);
}

/**
 * Seeded CPU draft-night trade-up: when a contender picking within the next
 * few slots evaluates the best remaining prospect on its own scouting board
 * at 77+ (never peeking at trueOverall), it can move up to grab him, paying
 * with its own later first-rounder plus a second (next year's unprotected
 * 2nd, or its live second-rounder this year). The package runs through the
 * same legality, roster, and GM-acceptance gates as a user draft-night
 * trade, and the swap rewrites the live order in place. User slots are
 * never touched.
 */
function maybeCpuTradeUpForSlot(
  state: UniverseState,
  draft: UniverseDraftState,
  slot: UniverseDraftOrderSlot,
  prospects: readonly UniverseProspect[],
  scoutingSeed: string,
  autoDraftSeed: string,
): void {
  if (slot.round !== 1 || slot.pickNumber < 2 || slot.pickNumber > 24) return;
  if (slot.teamId === state.userTeamId) return;
  const pickedIds = new Set(draft.picks.map((pick) => pick.prospectId));
  const remainingProspects = prospects.filter((prospect) => !pickedIds.has(prospect.prospectId));
  if (remainingProspects.length === 0) return;

  const orderIndex = draft.order.findIndex((entry) => entry.pickId === slot.pickId);
  if (orderIndex < 0) return;
  const upcoming = draft.order
    .slice(orderIndex + 1, orderIndex + 5)
    .filter((entry) => entry.round === 1 && entry.teamId !== state.userTeamId && entry.teamId !== slot.teamId);
  if (upcoming.length === 0) return;
  const buyerSlot = [...upcoming].sort((left, right) => {
    const leftTeam = state.teams.find((team) => team.teamId === left.teamId);
    const rightTeam = state.teams.find((team) => team.teamId === right.teamId);
    const leftWinNow = leftTeam?.gmPersonality === 'win-now-desperate' ? 1 : 0;
    const rightWinNow = rightTeam?.gmPersonality === 'win-now-desperate' ? 1 : 0;
    return (
      rightWinNow - leftWinNow ||
      cpuRosterCoreOverall(state, right.teamId) - cpuRosterCoreOverall(state, left.teamId) ||
      left.pickNumber - right.pickNumber
    );
  })[0];
  if (buyerSlot === undefined) return;
  const buyerTeam = state.teams.find((team) => team.teamId === buyerSlot.teamId);
  const legacyDraft = draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_LEGACY;
  // Legacy drafts keep their pre-audit read: lottery/analytics buyers got
  // a full-workout board. Current drafts read at basic sharpness and spend
  // the buyer's persisted cumulative workout budget on its top targets.
  const buyerBasics = remainingProspects.map((prospect) =>
    scoutProspect(
      _prospectToDraftProspect(prospect),
      'basic',
      createRng(`${scoutingSeed}:ai-board:${buyerSlot.teamId}:${prospect.prospectId}`),
      { legacyFog: legacyDraft },
    ),
  );
  const buyerBasicById = new Map(buyerBasics.map((scouted) => [scouted.prospectId, scouted.scoutedOverall] as const));
  const buyerWorkoutIds = legacyDraft
    ? new Set<string>()
    : _cpuWorkoutProspectIdsFor({
        state,
        draft,
        teamId: buyerSlot.teamId,
        remaining: remainingProspects,
        basicScoutedOverallById: buyerBasicById,
      });
  const buyerBestScoutedOverall = remainingProspects.reduce((best, prospect) => {
    const scoutedOverall = legacyDraft
      ? scoutProspect(
          _prospectToDraftProspect(prospect),
          buyerTeam?.gmPersonality === 'analytics-lab' || slot.pickNumber <= 14 ? 'full-workout' : 'basic',
          createRng(`${scoutingSeed}:ai-board:${buyerSlot.teamId}:${prospect.prospectId}`),
          { legacyFog: true },
        ).scoutedOverall
      : buyerWorkoutIds.has(prospect.prospectId)
        ? scoutProspect(
            _prospectToDraftProspect(prospect),
            'full-workout',
            createRng(`${scoutingSeed}:ai-board:${buyerSlot.teamId}:${prospect.prospectId}`),
          ).scoutedOverall
        : (buyerBasicById.get(prospect.prospectId) ?? 0);
    return Math.max(best, scoutedOverall);
  }, 0);
  if (buyerBestScoutedOverall < 77) return;
  const chance =
    buyerTeam?.gmPersonality === 'win-now-desperate'
      ? 0.4
      : buyerTeam?.gmPersonality === 'analytics-lab'
        ? 0.18
        : buyerTeam?.gmPersonality === 'tank-commander'
          ? 0.05
          : 0.22;
  const rng = createRng(`${autoDraftSeed}:cpu-pick-trade:${String(slot.pickNumber)}:${slot.teamId}:${buyerSlot.teamId}`);
  if (!rng.chance(chance)) return;

  const futureSecond = state.draftAssets.find(
    (asset) =>
      asset.kind === 'pick' &&
      asset.ownerTeamId === buyerSlot.teamId &&
      asset.round === 2 &&
      asset.draftYear === draft.draftYear + 1 &&
      asset.protection === 'unprotected',
  );
  const liveSecond = draft.order.find(
    (entry) => entry.teamId === buyerSlot.teamId && entry.round === 2 && entry.pickNumber > draft.picks.length,
  );
  const compensationId = futureSecond?.pickId ?? liveSecond?.pickId;
  if (compensationId === undefined) return;
  const compensationLabel =
    futureSecond !== undefined
      ? `${String(futureSecond.draftYear)} 2nd-round pick`
      : `Pick #${String(liveSecond?.pickNumber)} (${String(liveSecond?.originalTeamId)})`;

  let summary: string;
  try {
    summary = executeUniverseDraftTrade(state, {
      sides: [
        { teamId: buyerSlot.teamId, playerIds: [], assetIds: [buyerSlot.pickId, compensationId] },
        { teamId: slot.teamId, playerIds: [], assetIds: [slot.pickId] },
      ],
    }).summary;
  } catch {
    return;
  }
  const transaction = {
    transactionId: universeLedgerEntryId(
      state.runSeed,
      'ai-trade',
      state.seasonYear,
      `draft:${String(slot.pickNumber)}:${buyerSlot.teamId as string}:${slot.teamId as string}`,
    ),
    seasonKey: state.seasonKey,
    slot: null,
    kind: 'ai-trade' as const,
    teamAId: buyerSlot.teamId,
    teamAName: teamNameOf(state, buyerSlot.teamId),
    teamBId: slot.teamId,
    teamBName: teamNameOf(state, slot.teamId),
    teamAOutgoingPlayerNames: [],
    teamAOutgoingAssetLabels: [`Pick #${String(buyerSlot.pickNumber)} (${String(buyerSlot.originalTeamId)})`, compensationLabel],
    teamBOutgoingPlayerNames: [],
    teamBOutgoingAssetLabels: [`Pick #${String(slot.pickNumber)} (${String(slot.originalTeamId)})`],
    teamANetGain: 0,
    teamBNetGain: 0,
    teamCId: null,
    teamCName: null,
    teamCOutgoingPlayerNames: [],
    teamCOutgoingAssetLabels: [],
    teamCNetGain: null,
    summary: summary.slice(0, 320),
  };
  if (!state.leagueTransactions.some((entry) => entry.transactionId === transaction.transactionId)) {
    state.leagueTransactions = [...state.leagueTransactions, transaction].slice(-200);
  }
}

function advanceDraftWithAutoPicks(
  state: UniverseState,
  draft: UniverseDraftState,
  slotsToRun: readonly UniverseDraftOrderSlot[],
  historicalCatalog?: UniverseHistoricalCatalog,
): number {
  if (slotsToRun.length === 0) return 0;
  const { prospects } = _scoutingBoardOf(state, draft, historicalCatalog);
  const prospectById = new Map(prospects.map((prospect) => [prospect.prospectId, prospect]));
  const scoutingSeed = universeScoutingSeed(state.runSeed, draft.draftYear);
  const autoDraftSeed = universeAutoDraftSeed(state.runSeed, draft.draftYear);
  let picksMade = 0;
  // One pick at a time so every AI team drafts off its own scouting board:
  // each team re-reads the remaining class through its own seeded fog at
  // 'basic', spending a bounded workout budget (see
  // _cpuWorkoutProspectIdsFor) on its top targets — no CPU team gets a
  // full-workout read on the whole board. The user's workouts sharpen
  // only the user's board — AI teams never see them, and the user's own
  // auto picks keep the shared board (including workout upgrades) exactly
  // as manual picks read it. Per-pick seeds keep the result identical
  // regardless of how the caller batches slots around the user's picks.
  const workoutIds = new Set(draft.workoutProspectIds);
  // Legacy drafts keep their pre-audit reads end to end: the old fog for
  // every board, and the old whole-board CPU levels (lottery/analytics
  // full-workout) instead of the cumulative workout budget.
  const legacyDraft = draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_LEGACY;
  for (const slot of slotsToRun) {
    // A contender picking just behind this CPU slot may trade up for the
    // falling talent before the pick is made (rewrites slot.teamId).
    maybeCpuTradeUpForSlot(state, draft, slot, prospects, scoutingSeed, autoDraftSeed);
    const isUserSlot = slot.teamId === state.userTeamId;
    const pickedIds = new Set(draft.picks.map((pick) => pick.prospectId));
    const remaining = prospects.filter((prospect) => !pickedIds.has(prospect.prospectId));
    let board: ReturnType<typeof scoutProspect>[];
    if (isUserSlot) {
      board = remaining.map((prospect) => {
        const level = workoutIds.has(prospect.prospectId) ? 'full-workout' : draft.scoutingLevel;
        return scoutProspect(_prospectToDraftProspect(prospect), level, createRng(`${scoutingSeed}:scouting:${prospect.prospectId}`), {
          legacyFog: legacyDraft,
        });
      });
    } else if (legacyDraft) {
      const team = state.teams.find((entry) => entry.teamId === slot.teamId);
      const level: 'basic' | 'full-workout' = team?.gmPersonality === 'analytics-lab' || slot.pickNumber <= 14 ? 'full-workout' : 'basic';
      board = remaining.map((prospect) =>
        scoutProspect(
          _prospectToDraftProspect(prospect),
          level,
          createRng(`${scoutingSeed}:ai-board:${slot.teamId}:${prospect.prospectId}`),
          { legacyFog: true },
        ),
      );
    } else {
      const basics = remaining.map((prospect) =>
        scoutProspect(
          _prospectToDraftProspect(prospect),
          'basic',
          createRng(`${scoutingSeed}:ai-board:${slot.teamId}:${prospect.prospectId}`),
        ),
      );
      const cpuWorkoutIds = _cpuWorkoutProspectIdsFor({
        state,
        draft,
        teamId: slot.teamId,
        remaining,
        basicScoutedOverallById: new Map(basics.map((scouted) => [scouted.prospectId, scouted.scoutedOverall] as const)),
      });
      board = remaining.map((prospect, index) => {
        if (!cpuWorkoutIds.has(prospect.prospectId)) return basics[index]!;
        return scoutProspect(
          _prospectToDraftProspect(prospect),
          'full-workout',
          createRng(`${scoutingSeed}:ai-board:${slot.teamId}:${prospect.prospectId}`),
        );
      });
    }
    const [autoPick] = runAutoDraft({
      order: [{ pickNumber: slot.pickNumber, round: slot.round, teamId: slot.teamId }],
      board,
      teams: draftTeamsForState(state),
      seed: autoDraftSeed,
      draftedPositionsByTeam: draftedPositionsByTeamOf(draft),
    });
    if (autoPick === undefined) throw new Error(`hot seat draft: missing auto pick ${String(slot.pickNumber)}`);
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

export function simulateUniverseDraftPicks(
  state: UniverseState,
  historicalCatalog?: UniverseHistoricalCatalog,
): { picksMade: number; completed: boolean; userOnClock: boolean } {
  const draft = ensureUniverseDraftStarted(state);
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
    const aiSlots: UniverseDraftOrderSlot[] = [];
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

export function runUniverseDraft(
  state: UniverseState,
  historicalCatalog?: UniverseHistoricalCatalog,
): { picksMade: number; completed: boolean } {
  const draft = ensureUniverseDraftStarted(state);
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

export function makeUniverseDraftPick(
  state: UniverseState,
  prospectId: string,
  historicalCatalog?: UniverseHistoricalCatalog,
): { result: UniverseDraftPickResult; completed: boolean } {
  const draft = ensureUniverseDraftStarted(state);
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
  const result = _makeDraftPickResult(state, draft, slot, prospect, scoutedProspect?.scoutedOverall ?? prospect.trueOverall);
  draft.picks.push(result);
  _ledgerDraftPick(state, draft, slot, prospect, result.scoutedOverall);
  if (draft.picks.length >= draft.order.length) {
    draft.picks.sort((left, right) => left.pickNumber - right.pickNumber);
    _completeDraft(state, draft, historicalCatalog);
  }
  return { result, completed: draft.completed };
}

function findClassOrUdfaProspect(
  state: UniverseState,
  draft: UniverseDraftState,
  prospectId: string,
  historicalCatalog?: UniverseHistoricalCatalog,
): UniverseProspect | undefined {
  const inClass = generateUniverseProspects(state, draft.draftYear, draft.classSeed, historicalCatalog);
  const found = inClass.find((prospect) => prospect.prospectId === prospectId);
  if (found !== undefined) return found;
  return generateUniverseUdfaProspects(state, historicalCatalog).find((prospect) => prospect.prospectId === prospectId);
}

/**
 * Invite a drafted rookie or UDFA-pool prospect to the user's summer-league
 * roster. The Vegas line is generated deterministically at invite time, so
 * an invite before or after draft night yields the same showcase.
 */
export function inviteUniverseSummerLeague(
  state: UniverseState,
  prospectId: string,
  historicalCatalog?: UniverseHistoricalCatalog,
): { line: UniverseSummerLeagueLine; invitesUsed: number; invitesRemaining: number } {
  const draft = ensureUniverseDraftStarted(state);
  if (draft.completed) _freezeUniverseUdfaPool(state, historicalCatalog);
  if (draft.summerLeagueInviteIds.includes(prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} is already invited to summer league`);
  }
  if (draft.summerLeagueInviteIds.length >= UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT) {
    throw new Error(`hot seat draft: summer-league roster full (${String(UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT)} invites max)`);
  }
  const prospect = findClassOrUdfaProspect(state, draft, prospectId, historicalCatalog);
  if (prospect === undefined) {
    throw new Error(`hot seat draft: unknown prospect ${prospectId}`);
  }
  const alreadyRostered = state.players.some((player) => player.playerId === prospectId || player.playerId === prospect.historicalPlayerId);
  const signedElsewhere =
    prospect.historicalPlayerId !== undefined &&
    state.draft?.picks.some((pick) => pick.prospectId === prospectId && pick.teamId !== state.userTeamId);
  if (
    alreadyRostered &&
    !draft.picks.some((pick) => pick.teamId === state.userTeamId && pick.prospectId === prospectId) &&
    signedElsewhere
  ) {
    throw new Error(`hot seat draft: ${prospect.displayName} is already signed elsewhere`);
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId && pick.teamId !== state.userTeamId)) {
    throw new Error(`hot seat draft: ${prospect.displayName} was drafted by another team`);
  }
  const line = _summerLeagueLineFor(state, draft, prospect);
  draft.summerLeagueInviteIds.push(prospectId);
  draft.summerLeagueLines.push(line);
  return {
    line,
    invitesUsed: draft.summerLeagueInviteIds.length,
    invitesRemaining: UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT - draft.summerLeagueInviteIds.length,
  };
}

/**
 * Staff summer-league invites: your own drafted picks first (in pick order),
 * then — once the draft is complete — your signed UDFAs and the best
 * remaining names on your board, until the invite limit fills. Prospects
 * drafted by rivals are skipped by the same legality the manual invite
 * enforces; staff never spends a slot on a name it cannot invite.
 */
export function autoInviteUniverseSummerLeague(state: UniverseState, historicalCatalog?: UniverseHistoricalCatalog): number {
  const draft = state.draft;
  if (draft === null) return 0;
  const remaining = UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT - draft.summerLeagueInviteIds.length;
  if (remaining <= 0) return 0;
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (prospectId: string): void => {
    const key = String(prospectId);
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(key);
  };
  for (const pick of draft.picks) {
    if (String(pick.teamId) === String(state.userTeamId)) push(String(pick.prospectId));
  }
  if (draft.completed) {
    for (const prospectId of draft.udfaSignedProspectIds) push(String(prospectId));
    const { scouted } = _scoutingBoardOf(state, draft, historicalCatalog);
    for (const prospect of scouted) push(String(prospect.prospectId));
  }
  const alreadyInvited = new Set(draft.summerLeagueInviteIds.map(String));
  let invited = 0;
  for (const prospectId of ordered) {
    if (invited >= remaining) break;
    if (alreadyInvited.has(prospectId)) continue;
    try {
      inviteUniverseSummerLeague(state, prospectId, historicalCatalog);
      invited += 1;
    } catch {
      // Drafted elsewhere, already rostered, or otherwise ineligible: staff
      // move to the next name instead of spending the slot.
      continue;
    }
  }
  return invited;
}

type UniverseUdfaContractKind = 'standard' | 'two-way';

/**
 * Sign an undrafted prospect from the completed draft board. `standard`
 * is a veteran-minimum deal at the applicable minimum for the draft
 * season; `two-way` follows the roster flow's real two-way rules
 * (rookie / age-27 eligibility, two slots max, roster two-way salary).
 * Both kinds count toward the UDFA signing limit; standard deals occupy
 * a standard slot, two-ways sit outside the standard count.
 */
export function signUniverseUdfa(
  state: UniverseState,
  prospectId: string,
  historicalCatalog?: UniverseHistoricalCatalog,
  options?: { contractKind?: UniverseUdfaContractKind },
): { player: UniversePlayer; signedCount: number; contractKind: UniverseUdfaContractKind } {
  const contractKind = options?.contractKind ?? 'standard';
  const draft = ensureUniverseDraftStarted(state);
  if (!draft.completed) {
    throw new Error('hot seat draft: UDFAs can only be signed after the draft completes');
  }
  if (draft.udfaSignedProspectIds.includes(prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} is already signed`);
  }
  if (draft.udfaSignedProspectIds.length >= UNIVERSE_UDFA_SIGN_LIMIT) {
    throw new Error(`hot seat draft: UDFA signing limit reached (${String(UNIVERSE_UDFA_SIGN_LIMIT)} max)`);
  }
  if (draft.picks.some((pick) => pick.prospectId === prospectId)) {
    throw new Error(`hot seat draft: ${prospectId} was drafted — not a UDFA`);
  }
  const counts = rosterCountsForTeam(state, state.userTeamId);
  if (contractKind === 'two-way') {
    if (counts.twoWay >= UNIVERSE_TWO_WAY_MAX) {
      throw new Error(`hot seat draft: both two-way slots are taken (${String(UNIVERSE_TWO_WAY_MAX)} max)`);
    }
  } else if (counts.standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
    throw new Error('hot seat draft: roster is full — cut or trade a player before signing a UDFA');
  }
  const prospect = _freezeUniverseUdfaPool(state, historicalCatalog).find((entry) => entry.prospectId === prospectId);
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
  state: UniverseState,
  draft: UniverseDraftState,
  prospect: UniverseProspect,
  contractKind: UniverseUdfaContractKind,
): { player: UniversePlayer; signedCount: number; contractKind: UniverseUdfaContractKind } {
  const playerId = (prospect.historicalPlayerId ?? prospect.prospectId) as PlayerId;
  if (state.players.some((player) => player.playerId === playerId)) {
    throw new Error(`hot seat draft: ${prospect.displayName} is already rostered`);
  }
  const nextSeasonKey = seasonKeyForYear(draft.draftYear);
  const playable = [...new Set([prospect.primaryPosition, ...prospect.playablePositions])].sort();
  const careerSeed = universeProgressionCareerSeed(state.runSeed, playerId);
  const summerLine = draft.summerLeagueLines.find((line) => line.prospectId === prospect.prospectId);
  // Summer-league standouts earn a modest development bump on signing:
  // proven against pros, not a ratings rewrite.
  const showcaseBump = summerLine?.standout === true ? 2 : 0;
  const nextSalaryDollars =
    contractKind === 'two-way'
      ? universeTwoWaySalaryDollarsForSeason(draft.draftYear, state.header.startedSeasonYear)
      : universeUdfaMinimumDollars(draft.draftYear, state.header.startedSeasonYear);
  const signingRejection = rebuildRushSigningRestrictionRejection(
    state,
    { displayName: prospect.displayName, age: prospect.age, summaryRatings: prospect.summaryRatings },
    { isExternal: true, salaryDollars: nextSalaryDollars },
  );
  if (signingRejection !== null) throw new Error(`hot seat draft: ${signingRejection.message}`);
  const hardCapMessage = universeHardCapViolationMessage(
    state,
    state.userTeamId,
    universeTeamPayrollDollars(state, state.userTeamId) + nextSalaryDollars,
  );
  if (hardCapMessage !== null) throw new Error(`hot seat draft: ${hardCapMessage}`);
  const player: UniversePlayer = {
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
    ...(draft.classVersion === UNIVERSE_DRAFT_CLASS_VERSION_LEGACY ? {} : { ratingModelVersion: UNIVERSE_PLAYER_RATING_MODEL_VERSION }),
    ratingProvenance: prospect.historicalPlayerId === undefined ? 'generated' : 'historical-draft',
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
    ...(prospect.appearance === undefined ? {} : { appearance: prospect.appearance }),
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
  // Legacy-class signees are recalibrated onto the current model at
  // signing (to the overall the legacy board displayed); stamped players
  // pass through untouched.
  const signedPlayer = migrateUniversePlayerRatingModel(player);
  state.players.push(signedPlayer);
  state.players.sort((left, right) => compareIds(left.playerId, right.playerId));
  draft.udfaSignedProspectIds.push(prospect.prospectId);
  const team = state.teams.find((entry) => entry.teamId === state.userTeamId);
  state.gmLedger.push({
    kind: 'draft-pick',
    entryId: universeLedgerEntryId(state.runSeed, 'udfa', state.seasonYear, `${String(draft.draftYear)}:${prospect.prospectId}`),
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
    ...(prospect.historicalPlayerId === undefined ? {} : { historicalPlayerId: prospect.historicalPlayerId }),
    note: `UDFA signing: ${prospect.displayName} (${String(prospect.trueOverall)} OVR) to ${team?.displayName ?? state.userTeamId} on a ${contractKind === 'two-way' ? 'two-way' : 'standard minimum'} deal.`.slice(
      0,
      320,
    ),
  });
  return { player: signedPlayer, signedCount: draft.udfaSignedProspectIds.length, contractKind };
}

export { generateUniverseProspects } from './draft-prospects.ts';
export { generateUniverseUdfaProspects, universeDraftBoard, universeUdfaMinimumDollars } from './draft-board.ts';
export { evaluateUniverseDraftTrade, executeUniverseDraftTrade } from './draft-trade.ts';
export type { UniverseDraftTradePreview, UniverseDraftTradeRosterCount, UniverseDraftTradeViolation } from './draft-trade.ts';
