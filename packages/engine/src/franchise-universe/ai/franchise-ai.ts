import { teamNameOf, scheduleForState } from '../systems/util.ts';
import {
  UNIVERSE_MAX_ROSTER_SIZE,
  UNIVERSE_MIN_ROSTER_SIZE,
  type FranchiseId,
  type UniverseLeagueStoryKind,
  type UniverseLivingAiSnapshot,
  type PlayerId,
  type UniversePlayer,
  type UniverseState,
  type UniverseTrainingFocus,
  type UniverseTrainingIntensity,
  type TradeGmPersonality,
  type TradeOffer,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { allocateMinutes, ensurePositiveMinutes, minutesBaselineOf, pickStarters } from '../../league/rotation.ts';
import { concentrateAutoMinutes } from '../rotation.ts';
import type { SeasonScheduleGame } from '../../league/schedule.ts';
import { createRng } from '../../sim/rng.ts';
import { shopTradePlayer, type TradeShopTarget } from '../../trade/finder.ts';
import { runProactiveAiTrades } from '../ai-gm.ts';
import { _proposalPassesSafeguards } from '../ai-gm-market.ts';
import {
  _baselineStandardCounts,
  _executeAiTrade,
  _proposalHardCapLegal,
  _proposalTotalPlayers,
  _rosterCountsAfter,
} from '../ai-gm-support.ts';
import { universeLoadProfileFor } from '../health.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext } from '../morale.ts';
import type { UniverseRuntimeProgressionPlan } from '../runtime-hooks.ts';
import { computeUniverseStandings, toTradeLeagueIndex } from '../projections.ts';
import { universeLedgerEntryId } from '../seeds.ts';
import {
  isCareerEndingInPool,
  rosterCountsForTeam,
  rosterSlotOf,
  signFreeAgentToTeam,
  unsignedPlayerMarketRejectionReason,
  waivePlayerFromTeam,
} from '../roster.ts';
import { compareIds, clamp } from '../util.ts';
import { universeTradeRosterBoundsForPhase } from '../trade-tools.ts';
import {
  DEFAULT_UNIVERSE_LIVING_AI_FLAGS,
  UNIVERSE_PLAYER_ROLE_LABELS,
  UNIVERSE_TEAM_TIMELINE_LABELS,
  type UniverseAiExperimentRuntime,
  type UniversePlayerRole,
  type UniverseTeamSeasonPlan,
  type UniverseTeamTimeline,
} from './types.ts';
import { buildLeagueTradeAvailability, buildOrCarryOverOrganizationalPlans, buildPreseasonExpectations } from '../organizational-plans.ts';
import { mean } from '../../domain/math.ts';
import {
  areBloodRivals,
  classifyUniversePlayerRole,
  consecutiveFirstRoundExits,
  describeReturn,
  gmLabel,
  gmOf,
  injuryEntry,
  isYoungCorePlayer,
  playerSnapshot,
  proposalKey,
  roleFitScoreFor,
  roleNeedForUniversePlayer,
  shoppingListForTeam,
  sortedByOverall,
  specialistCandidatesFor,
  teamNeedRole,
  teamRoster,
  type SpecialistKind,
  type UniverseTeamShoppingList,
} from './role-evaluation.ts';
import {
  buildFocusLeagueProfile,
  chooseTrainingFocusForTeam,
  rankRangeForTier,
  recentFormByTeam,
  talentScoreOf,
  tierForRank,
  timelineCountsFor,
  timelineIndex,
  tradeCheckpointSlots,
  tradeWindowForSlot,
} from './team-planning.ts';

export * from './types.ts';
export {
  classifyUniversePlayerRole,
  consecutiveFirstRoundExits,
  roleFitScoreFor,
  roleNeedForUniversePlayer,
  shoppingListForTeam,
  UNIVERSE_ROLE_NEED_LABELS,
  type UniverseTeamShoppingList,
} from './role-evaluation.ts';

function replaceSet<T>(target: Set<T>, values: Iterable<T>): void {
  target.clear();
  for (const value of values) target.add(value);
}

function replaceMap<K, V>(target: Map<K, V>, entries: Iterable<readonly [K, V]>): void {
  target.clear();
  for (const [key, value] of entries) target.set(key, value);
}

function rankPctFor(rank: number, teamCount: number): number {
  if (teamCount <= 1) return 1;
  return 1 - (rank - 1) / (teamCount - 1);
}

export function createUniverseFranchiseAiDriver(initialState: UniverseState): UniverseAiExperimentRuntime {
  const mode = 'living' as const;
  const flags = DEFAULT_UNIVERSE_LIVING_AI_FLAGS;
  const saved = initialState.livingAi ?? null;
  const resumeSnapshot = saved !== null && saved.version === 1 && saved.seasonYear === initialState.seasonYear ? saved : null;

  const initialTeams = [...initialState.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
  const initialTalent = initialTeams.map((team) => {
    let score = talentScoreOf(teamRoster(initialState, team.teamId));
    if (team.gmPersonality === 'win-now-desperate') score += 2.5;
    else if (team.gmPersonality === 'tank-commander') score -= 2.5;
    else if (team.gmPersonality === 'chaos-gm') {
      score += createRng(`${initialState.runSeed}:base-timeline:${team.teamId}`).next() * 3 - 1.5;
    }
    return { teamId: team.teamId, score };
  });
  initialTalent.sort((left, right) => right.score - left.score || compareIds(left.teamId, right.teamId));
  const initialTalentRanks = new Map<string, number>();
  initialTalent.forEach((entry, index) => initialTalentRanks.set(entry.teamId, index + 1));
  const teamCount = initialTeams.length;
  const baseCounts = timelineCountsFor(teamCount);
  const baseTimelines = new Map<string, UniverseTeamTimeline>();
  for (const [teamId, rank] of initialTalentRanks) {
    baseTimelines.set(teamId, tierForRank(rank, baseCounts));
  }
  if (resumeSnapshot !== null) {
    replaceMap(
      initialTalentRanks,
      resumeSnapshot.initialTalentRanks.map((entry) => [entry.teamId, entry.rank] as const),
    );
    replaceMap(
      baseTimelines,
      resumeSnapshot.baseTimelines.map((entry) => [entry.teamId, entry.timeline] as const),
    );
  }
  if (resumeSnapshot !== null) {
    replaceMap(
      initialTalentRanks,
      resumeSnapshot.initialTalentRanks.map((entry) => [entry.teamId, entry.rank] as const),
    );
    replaceMap(
      baseTimelines,
      resumeSnapshot.baseTimelines.map((entry) => [entry.teamId, entry.timeline] as const),
    );
  }
  // Phase 2: Carry multi-year organizational plans across season boundaries
  // instead of resetting every team solely from opening talent rankings.
  const priorOrganizationalPlans = saved?.organizationalPlans ?? [];
  const preseasonExpectations =
    resumeSnapshot?.preseasonExpectations !== undefined && resumeSnapshot.preseasonExpectations.length > 0
      ? resumeSnapshot.preseasonExpectations
      : buildPreseasonExpectations(initialState, baseTimelines);
  const organizationalPlans =
    resumeSnapshot?.organizationalPlans !== undefined && resumeSnapshot.organizationalPlans.length > 0
      ? resumeSnapshot.organizationalPlans
      : buildOrCarryOverOrganizationalPlans({
          state: initialState,
          priorPlans: priorOrganizationalPlans,
          timelines: baseTimelines,
          expectations: preseasonExpectations,
        });
  // Nudge opening base timelines toward carried-over organizational direction
  // so rebuilding teams stay committed across modest talent bumps.
  if (resumeSnapshot === null && priorOrganizationalPlans.length > 0) {
    for (const orgPlan of organizationalPlans) {
      const currentBase = baseTimelines.get(orgPlan.teamId);
      if (orgPlan.direction === 'build-around-youth' && orgPlan.patienceRemaining > 0) {
        if (currentBase === 'stuck-in-the-middle' || currentBase === 'playoff-hopeful') {
          baseTimelines.set(orgPlan.teamId, 'soft-retool');
        }
      } else if (orgPlan.direction === 'contend-now' && orgPlan.patienceRemaining > 0) {
        if (currentBase === 'stuck-in-the-middle') {
          baseTimelines.set(orgPlan.teamId, 'playoff-hopeful');
        }
      }
    }
  }
  const initialRankPct = (teamId: string): number => rankPctFor(initialTalentRanks.get(teamId) ?? teamCount, teamCount);

  let focusLeagueProfile = buildFocusLeagueProfile(initialState);
  if (resumeSnapshot !== null) focusLeagueProfile = resumeSnapshot.focusProfile;
  const signedPlayerIds = new Set<string>();
  const callupCountByPlayer = new Map<string, number>();
  let bossTeams = new Set<string>();
  const bossOpponentByTeam = new Map<string, string>();
  const plans = new Map<string, UniverseTeamSeasonPlan>();
  const lastTimelineChangeSlot = new Map<string, number>();
  const lastTrainingKey = new Map<string, string>();
  const coveredInjuries = new Map<string, Set<string>>();
  const replacementForInjury = new Map<string, Map<string, string>>();
  const lastRestSlotByPlayer = new Map<string, number>();
  const tradePairs = new Set<string>();
  const proposalKeys = new Set<string>();
  const acquiredPlayerIds = new Set<string>();
  const teamTradeCounts = new Map<string, number>();
  const deadline = initialState.header.tradeDeadlineSlot;
  const checkpoints = new Set(tradeCheckpointSlots(deadline));
  const timelineReviewSlots = new Set<number>([1, 14, 28, Math.max(29, deadline - 12), Math.max(30, deadline - 6), deadline]);
  let seasonTradeCount = 0;
  let hasExecutedTrade = false;
  let liveState: UniverseState = initialState;

  /**
   * Single accounting owner for every AI deal this driver executes —
   * checkpoint trades and rumor-framework closes alike. Season total,
   * per-team counts, traded pairs, proposal keys, just-acquired players.
   */
  const recordExecutedAiTrade = (proposal: TradeProposal): void => {
    seasonTradeCount += 1;
    hasExecutedTrade = true;
    proposalKeys.add(proposalKey(proposal));
    const teamIds = proposal.sides.map((side) => side.teamId);
    for (let i = 0; i < teamIds.length; i += 1) {
      for (let j = i + 1; j < teamIds.length; j += 1) {
        tradePairs.add([teamIds[i], teamIds[j]].sort().join('|'));
      }
    }
    for (const side of proposal.sides) {
      teamTradeCounts.set(side.teamId, (teamTradeCounts.get(side.teamId) ?? 0) + 1);
      for (const playerId of side.playerIds) acquiredPlayerIds.add(playerId);
    }
  };

  /**
   * Pre-execution limits for rumor closes, mirroring the checkpoint
   * path's buyer/seller caps (plus org-memory urgency): season cap,
   * per-team cap, no repeat pairs/proposals, no flipping players
   * acquired this season, never the user franchise.
   */
  const livingTradeGuard = (proposal: TradeProposal): boolean => {
    if (seasonTradeCount >= 24) return false;
    if (proposalKeys.has(proposalKey(proposal))) return false;
    if (proposal.sides.some((side) => side.teamId === liveState.userTeamId)) return false;
    const teamIds = proposal.sides.map((side) => side.teamId);
    for (let i = 0; i < teamIds.length; i += 1) {
      for (let j = i + 1; j < teamIds.length; j += 1) {
        if (tradePairs.has([teamIds[i], teamIds[j]].sort().join('|'))) return false;
      }
    }
    for (const side of proposal.sides) {
      const team = liveState.teams.find((entry) => entry.teamId === side.teamId);
      const plan = plans.get(side.teamId);
      const memoryUrgency =
        plan !== undefined &&
        consecutiveFirstRoundExits(liveState, side.teamId) >= 2 &&
        (plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful')
          ? 1
          : 0;
      const cap = (team?.gmPersonality === 'win-now-desperate' || team?.gmPersonality === 'chaos-gm' ? 3 : 2) + memoryUrgency;
      if ((teamTradeCounts.get(side.teamId) ?? 0) >= cap) return false;
      for (const playerId of side.playerIds) {
        if (acquiredPlayerIds.has(playerId)) return false;
      }
    }
    return true;
  };
  const fixturesBySlot = new Map<number, SeasonScheduleGame[]>();
  for (const game of scheduleForState(initialState)) {
    const list = fixturesBySlot.get(game.slot);
    if (list === undefined) fixturesBySlot.set(game.slot, [game]);
    else list.push(game);
  }
  if (resumeSnapshot !== null) {
    replaceMap(
      plans,
      resumeSnapshot.plans.map((plan) => [plan.teamId, plan] as const),
    );
    replaceSet(signedPlayerIds, resumeSnapshot.signedPlayerIds);
    replaceMap(
      callupCountByPlayer,
      resumeSnapshot.callupCounts.map((entry) => [entry.playerId, entry.count] as const),
    );
    replaceMap(
      coveredInjuries,
      resumeSnapshot.coveredInjuries.map((entry) => [entry.teamId, new Set(entry.playerIds)] as const),
    );
    replaceMap(
      replacementForInjury,
      resumeSnapshot.replacementForInjury.map((entry) => [entry.teamId, new Map(entry.pairs)] as const),
    );
    replaceMap(
      lastRestSlotByPlayer,
      resumeSnapshot.lastRestSlots.map((entry) => [entry.playerId, entry.slot] as const),
    );
    replaceSet(tradePairs, resumeSnapshot.tradePairs);
    replaceSet(proposalKeys, resumeSnapshot.proposalKeys);
    replaceSet(acquiredPlayerIds, resumeSnapshot.acquiredPlayerIds);
    replaceMap(
      teamTradeCounts,
      resumeSnapshot.teamTradeCounts.map((entry) => [entry.teamId, entry.count] as const),
    );
    seasonTradeCount = resumeSnapshot.seasonTradeCount;
    replaceMap(
      lastTimelineChangeSlot,
      resumeSnapshot.lastTimelineChangeSlots.map((entry) => [entry.teamId, entry.slot] as const),
    );
    replaceMap(
      lastTrainingKey,
      resumeSnapshot.lastTrainingKeys.map((entry) => [entry.teamId, entry.key] as const),
    );
  }
  const buildSnapshot = (state: UniverseState): UniverseLivingAiSnapshot => {
    const sellerTeamIds = new Set<string>();
    for (const plan of plans.values()) {
      if (plan.seller) sellerTeamIds.add(plan.teamId);
    }
    return {
      version: 1,
      seasonYear: state.seasonYear,
      baseTimelines: [...baseTimelines.entries()].map(([teamId, timeline]) => ({ teamId, timeline })),
      initialTalentRanks: [...initialTalentRanks.entries()].map(([teamId, rank]) => ({ teamId, rank })),
      focusProfile: focusLeagueProfile,
      plans: [...plans.values()],
      signedPlayerIds: [...signedPlayerIds],
      callupCounts: [...callupCountByPlayer.entries()].map(([playerId, count]) => ({ playerId, count })),
      coveredInjuries: [...coveredInjuries.entries()].map(([teamId, playerIds]) => ({ teamId, playerIds: [...playerIds] })),
      replacementForInjury: [...replacementForInjury.entries()].map(([teamId, pairs]) => ({ teamId, pairs: [...pairs.entries()] })),
      lastRestSlots: [...lastRestSlotByPlayer.entries()].map(([playerId, slot]) => ({ playerId, slot })),
      tradePairs: [...tradePairs],
      proposalKeys: [...proposalKeys],
      acquiredPlayerIds: [...acquiredPlayerIds],
      teamTradeCounts: [...teamTradeCounts.entries()].map(([teamId, count]) => ({ teamId, count })),
      seasonTradeCount,
      lastTimelineChangeSlots: [...lastTimelineChangeSlot.entries()].map(([teamId, slot]) => ({ teamId, slot })),
      lastTrainingKeys: [...lastTrainingKey.entries()].map(([teamId, key]) => ({ teamId, key })),
      organizationalPlans,
      preseasonExpectations,
      tradeAvailability: buildLeagueTradeAvailability(state, organizationalPlans, sellerTeamIds),
    };
  };
  const persistStateSnapshot = (state: UniverseState): void => {
    state.livingAi = buildSnapshot(state);
  };

  /**
   * Persist the notable living-league beats the lab log already narrates so
   * the wire can surface pivots, shutdowns, signings, and callups in-game.
   * Story IDs are seeded and deduped, keeping reload-resume deterministic.
   */
  const recordLeagueStory = (
    state: UniverseState,
    input: {
      readonly kind: UniverseLeagueStoryKind;
      readonly slot: number;
      readonly teamId: FranchiseId;
      readonly teamName: string;
      readonly playerId: PlayerId | null;
      readonly playerName: string | null;
      readonly headline: string;
      readonly detail: string;
      readonly key: string;
    },
  ): void => {
    const storyId = universeLedgerEntryId(state.runSeed, 'league-story', state.seasonYear, input.key);
    if (state.leagueStories.some((story) => story.storyId === storyId)) return;
    state.leagueStories = [
      ...state.leagueStories,
      {
        storyId,
        seasonKey: state.seasonKey,
        slot: input.slot,
        kind: input.kind,
        teamId: input.teamId,
        teamName: input.teamName.slice(0, 96),
        playerId: input.playerId,
        playerName: input.playerName === null ? null : input.playerName.slice(0, 96),
        headline: input.headline.slice(0, 160),
        detail: input.detail.slice(0, 320),
      },
    ].slice(-240);
  };

  const ensureCoveredSet = (teamId: string): Set<string> => {
    let set = coveredInjuries.get(teamId);
    if (set === undefined) {
      set = new Set<string>();
      coveredInjuries.set(teamId, set);
    }
    return set;
  };

  const addReplacement = (teamId: string, injuredPlayerId: string, replacementPlayerId: string): void => {
    let map = replacementForInjury.get(teamId);
    if (map === undefined) {
      map = new Map<string, string>();
      replacementForInjury.set(teamId, map);
    }
    map.set(injuredPlayerId, replacementPlayerId);
  };

  const recordSigningStory = (
    state: UniverseState,
    slot: number,
    teamId: FranchiseId,
    teamName: string,
    signed: { player: UniversePlayer },
    story: { headline: string; detail: string; key: string },
  ): void => {
    recordLeagueStory(state, {
      kind: 'signing',
      slot,
      teamId,
      teamName,
      playerId: signed.player.playerId,
      playerName: signed.player.displayName,
      ...story,
    });
  };

  const cleanInjuryTracking = (state: UniverseState): void => {
    for (const [teamId, set] of [...coveredInjuries.entries()]) {
      for (const playerId of [...set]) {
        const player = state.players.find((entry) => entry.playerId === playerId && entry.teamId === teamId);
        const health = injuryEntry(state, teamId, playerId);
        if (player === undefined || (health?.injuryGamesRemaining ?? 0) <= 0) {
          set.delete(playerId);
        }
      }
    }
    for (const [teamId, map] of [...replacementForInjury.entries()]) {
      for (const [injuredId, replacementId] of [...map.entries()]) {
        const injured = state.players.find((entry) => entry.playerId === injuredId && entry.teamId === teamId);
        const replacement = state.players.find((entry) => entry.playerId === replacementId && entry.teamId === teamId);
        const health = injuryEntry(state, teamId, injuredId);
        if (injured === undefined || replacement === undefined || (health?.injuryGamesRemaining ?? 0) <= 0) {
          map.delete(injuredId);
        }
      }
    }
  };

  const keyInjuriesForTeam = (
    state: UniverseState,
    teamId: string,
  ): Array<{ player: UniversePlayer; gamesOut: number; label: string | null; rank: number }> => {
    const teamPlayers: UniversePlayer[] = [];
    for (let index = 0; index < state.players.length; index += 1) {
      const player = state.players[index]!;
      if (player.teamId === teamId) teamPlayers.push(player);
    }
    const ranked = sortedByOverall(teamPlayers);
    const keyInjuries: Array<{ player: UniversePlayer; gamesOut: number; label: string | null; rank: number }> = [];
    const healthByTeam = state.season.health[teamId]?.players;
    for (let index = 0; index < ranked.length; index += 1) {
      const player = ranked[index]!;
      if (index >= 5 && player.summaryRatings.overallRating < 84) continue;
      const health = healthByTeam?.[player.playerId];
      if (health === undefined) continue;
      const gamesOut = health.injuryGamesRemaining ?? 0;
      if (gamesOut < 3) continue;
      keyInjuries.push({ player, gamesOut, label: health.injuryLabel ?? null, rank: index + 1 });
    }
    if (keyInjuries.length > 1) {
      keyInjuries.sort(
        (left, right) =>
          right.gamesOut - left.gamesOut ||
          right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
          compareIds(left.player.playerId, right.player.playerId),
      );
    }
    return keyInjuries;
  };

  const signFreeAgent = (
    state: UniverseState,
    teamId: string,
    candidate: UniversePlayer,
  ): { player: UniversePlayer; salaryDollars: number; years: number } | null => {
    try {
      const outcome = signFreeAgentToTeam({ state, teamId, playerId: candidate.playerId, contractKind: 'standard-minimum', years: 1 });
      const signed = state.players.find((player) => player.playerId === candidate.playerId);
      if (signed === undefined) return null;
      return { player: signed, salaryDollars: outcome.salaryDollars, years: outcome.yearsRemaining };
    } catch {
      return null;
    }
  };

  const makeRoomForSigning = (state: UniverseState, teamId: string, slot: number): UniversePlayer | null => {
    if (rosterCountsForTeam(state, teamId).standardSlotsUsed < UNIVERSE_MAX_ROSTER_SIZE) {
      return null;
    }
    const roster = teamRoster(state, teamId);
    const ranked = sortedByOverall(roster);
    const protectedIds = new Set(ranked.slice(0, 7).map((player) => player.playerId));
    const candidates = roster
      .filter((player) => !protectedIds.has(player.playerId))
      .filter((player) => (injuryEntry(state, teamId, player.playerId)?.injuryGamesRemaining ?? 0) <= 0)
      .sort((left, right) => {
        const keepScore = (player: UniversePlayer): number =>
          player.summaryRatings.overallRating +
          (player.age <= 23 ? 8 : 0) +
          Math.max(0, player.potentialOverall - player.summaryRatings.overallRating) * 0.4;
        return keepScore(left) - keepScore(right) || right.age - left.age || compareIds(left.playerId, right.playerId);
      });
    const waive = candidates[0];
    if (waive === undefined) return null;
    try {
      waivePlayerFromTeam({ state, teamId, playerId: waive.playerId, negotiated: false });
      void slot;
      return waive;
    } catch {
      return null;
    }
  };

  const refreshPlans = (state: UniverseState, slot: number): void => {
    const teams = [...state.teams]
      .sort((left, right) => compareIds(left.teamId, right.teamId))
      .filter((team) => team.teamId !== state.userTeamId);
    const teamById = new Map<string, (typeof teams)[number]>(teams.map((team) => [team.teamId, team] as const));
    const rostersByTeam = new Map<string, UniversePlayer[]>();
    for (const player of state.players) {
      let roster = rostersByTeam.get(player.teamId);
      if (roster === undefined) {
        roster = [];
        rostersByTeam.set(player.teamId, roster);
      }
      roster.push(player);
    }
    for (const roster of rostersByTeam.values()) roster.sort((left, right) => compareIds(left.playerId, right.playerId));
    const rosterOf = (teamId: string): UniversePlayer[] => rostersByTeam.get(teamId) ?? [];
    const sortedRosters = new Map<string, UniversePlayer[]>();
    const sortedRosterOf = (teamId: string): UniversePlayer[] => {
      const cached = sortedRosters.get(teamId);
      if (cached !== undefined) return cached;
      const sorted = sortedByOverall(rosterOf(teamId));
      sortedRosters.set(teamId, sorted);
      return sorted;
    };
    const standings = computeUniverseStandings(state);
    const rowByTeam = new Map([...standings.east, ...standings.west].map((row) => [row.teamId, row] as const));
    const recent = recentFormByTeam(state);
    const currentTalents = teams.map((team) => ({ teamId: team.teamId, score: talentScoreOf(rosterOf(team.teamId)) }));
    currentTalents.sort((left, right) => right.score - left.score || compareIds(left.teamId, right.teamId));
    const currentRank = new Map<string, number>();
    currentTalents.forEach((entry, index) => currentRank.set(entry.teamId, index + 1));
    const currentPct = (teamId: string): number => rankPctFor(currentRank.get(teamId) ?? teams.length, teams.length);
    const week = Math.floor((slot - 1) / 7);
    const outlookRows: Array<{
      teamId: string;
      outlook: number;
      healthPenalty: number;
      wins: number;
      losses: number;
      winPct: number;
      last10Pct: number;
      seed: number;
      qualified: boolean;
      starInjury: { name: string; gamesOut: number } | null;
      reasonBase: string;
    }> = [];

    for (const team of teams) {
      const row = rowByTeam.get(team.teamId);
      const wins = row?.wins ?? 0;
      const losses = row?.losses ?? 0;
      const games = wins + losses;
      const winPct = games === 0 ? 0 : wins / games;
      const pointDiffPerGame = games === 0 ? 0 : (row?.pointDifferential ?? 0) / games;
      const form = recent.get(team.teamId) ?? { wins: 0, games: 0 };
      const last10Pct = form.games === 0 ? 0.5 : form.wins / form.games;
      const recordWeight = Math.min(1, games / 12);
      const rawPerformance = clamp(
        0.5 + (winPct - 0.5) * 0.9 + clamp(pointDiffPerGame / 10, -1.2, 1.2) * 0.08 + (last10Pct - 0.5) * 0.14,
        0,
        1,
      );
      const performance = 0.5 * (1 - recordWeight) + rawPerformance * recordWeight;

      let healthPenalty = 0;
      let starInjury: { name: string; gamesOut: number } | null = null;
      const sortedRoster = sortedRosterOf(team.teamId);
      const topThree = sortedRoster.slice(0, 3);
      for (const player of topThree) {
        if (player.summaryRatings.overallRating < 78) continue;
        const health = injuryEntry(state, team.teamId, player.playerId);
        const gamesOut = health?.injuryGamesRemaining ?? 0;
        if (gamesOut <= 0) continue;
        healthPenalty += Math.min(0.09, 0.0035 * Math.min(gamesOut, 26));
        if (player.summaryRatings.overallRating >= 82 && gamesOut >= 8 && (starInjury === null || gamesOut > starInjury.gamesOut)) {
          starInjury = { name: player.displayName, gamesOut };
        }
      }
      healthPenalty = Math.min(0.2, healthPenalty);
      const rotationSlice = sortedRoster.slice(0, Math.min(7, sortedRoster.length));
      const avgAge = mean(rotationSlice.map((player) => player.age));
      let ageBias = 0;
      if (avgAge <= 24.5 && winPct < 0.45) ageBias -= 0.03;
      if (avgAge >= 27.5 && winPct > 0.55) ageBias += 0.02;
      let personalityBias = 0;
      if (team.gmPersonality === 'win-now-desperate') personalityBias += 0.05;
      else if (team.gmPersonality === 'tank-commander') personalityBias -= 0.1;
      else if (team.gmPersonality === 'chaos-gm') {
        const chaosRng = createRng(`${state.runSeed}:chaos-outlook:${String(state.seasonYear)}:${team.teamId}:${String(week)}`);
        personalityBias += chaosRng.next() * 0.16 - 0.08;
      }
      const outlook =
        0.3 * initialRankPct(team.teamId) + 0.25 * currentPct(team.teamId) + 0.45 * performance - healthPenalty + ageBias + personalityBias;
      outlookRows.push({
        teamId: team.teamId,
        outlook,
        healthPenalty,
        wins,
        losses,
        winPct,
        last10Pct,
        seed: row?.seed ?? 99,
        qualified: row?.qualified ?? false,
        starInjury,
        reasonBase: `${String(wins)}-${String(losses)}`,
      });
    }

    const sortedOutlook = [...outlookRows].sort((left, right) => right.outlook - left.outlook || compareIds(left.teamId, right.teamId));
    const counts = timelineCountsFor(teams.length);
    const focusCounts: Record<UniverseTrainingFocus, number> = {
      shooting: 0,
      defense: 0,
      playmaking: 0,
      rebounding: 0,
      athleticism: 0,
      iq: 0,
    };
    let focusPlanCount = 0;
    if (flags.training) {
      for (const existing of plans.values()) {
        if (existing.trainingFocus === null) continue;
        focusCounts[existing.trainingFocus] += 1;
        focusPlanCount += 1;
      }
    }
    for (let index = 0; index < sortedOutlook.length; index += 1) {
      const row = sortedOutlook[index];
      if (row === undefined) continue;
      const rank = index + 1;
      const targetTimeline = tierForRank(rank, counts);
      const previous = plans.get(row.teamId);
      const previousTimeline = previous?.timeline ?? baseTimelines.get(row.teamId) ?? targetTimeline;
      const team = teamById.get(row.teamId);
      if (team === undefined) continue;
      const gm = team.gmPersonality;
      const lastChange = lastTimelineChangeSlot.get(row.teamId) ?? 0;
      const tierDelta = Math.abs(timelineIndex(targetTimeline) - timelineIndex(previousTimeline));
      const reviewSlot = timelineReviewSlots.has(slot);
      const injuryTrigger = previous !== undefined && row.healthPenalty >= 0.06 && slot - lastChange >= 8;
      const collapseTrigger =
        previous !== undefined &&
        row.wins + row.losses >= 20 &&
        ((timelineIndex(previousTimeline) <= 1 && row.winPct <= 0.38 && timelineIndex(targetTimeline) > timelineIndex(previousTimeline)) ||
          (timelineIndex(previousTimeline) >= 3 && row.winPct >= 0.62 && timelineIndex(targetTimeline) < timelineIndex(previousTimeline)));
      const previousIndex = timelineIndex(previousTimeline);
      const targetIndex = timelineIndex(targetTimeline);
      const currentRange = rankRangeForTier(previousTimeline, counts);
      const crossedWithMargin = targetIndex > previousIndex ? rank >= currentRange.max + 2 : rank <= currentRange.min - 2;
      const canPivot = previous === undefined || tierDelta >= 2 || injuryTrigger || collapseTrigger || (reviewSlot && crossedWithMargin);
      let timeline = previousTimeline;
      let changed = false;
      if (flags.pivots) {
        if (previous === undefined) {
          timeline = baseTimelines.get(row.teamId) ?? targetTimeline;
        } else if (canPivot && targetTimeline !== previousTimeline) {
          timeline = targetTimeline;
          changed = true;
        }
      } else {
        timeline = baseTimelines.get(row.teamId) ?? targetTimeline;
      }
      if (previous === undefined) {
        lastTimelineChangeSlot.set(row.teamId, slot);
      }
      if (changed) {
        lastTimelineChangeSlot.set(row.teamId, slot);
        const direction = timelineIndex(timeline) > timelineIndex(previousTimeline) ? 'down' : 'up';
        let why: string;
        if (direction === 'down') {
          if (row.starInjury !== null) {
            why = `Star injury (${row.starInjury.name} out ${String(row.starInjury.gamesOut)}G) forces ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]} reassessment`;
          } else if (row.wins + row.losses >= 10 && row.winPct < 0.45) {
            why = `Record collapse (${row.reasonBase}) pivots to ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`;
          } else if (gm === 'chaos-gm') {
            why = `Chaos GM volatility swings outlook to ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`;
          } else {
            why = `Falls out of the race; pivots from ${UNIVERSE_TEAM_TIMELINE_LABELS[previousTimeline]} to ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`;
          }
        } else {
          if (row.wins + row.losses >= 10 && row.winPct >= 0.55) {
            why = `Surge (${row.reasonBase}) lifts outlook to ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`;
          } else if (gm === 'win-now-desperate') {
            why = `Win-Now Desperate pushes in: ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`;
          } else {
            why = `Outlook climbs from ${UNIVERSE_TEAM_TIMELINE_LABELS[previousTimeline]} to ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`;
          }
        }
        recordLeagueStory(state, {
          kind: 'timeline-pivot',
          slot,
          teamId: team.teamId,
          teamName: team.displayName,
          playerId: null,
          playerName: null,
          headline: `${team.displayName} pivot: ${UNIVERSE_TEAM_TIMELINE_LABELS[previousTimeline]} \u2192 ${UNIVERSE_TEAM_TIMELINE_LABELS[timeline]}`,
          detail: why,
          key: `pivot:${team.teamId}:${slot}`,
        });
      }

      const roster = rosterOf(row.teamId);
      const rosterSorted = sortedRosterOf(row.teamId);
      const rotationPlayers = rosterSorted.slice(0, Math.min(8, rosterSorted.length));
      const fatigues = rotationPlayers.map((player) => {
        const health = injuryEntry(state, row.teamId, player.playerId);
        return health?.fatigue ?? 0;
      });
      const avgFatigue = mean(fatigues);
      const avgAge = mean(rotationPlayers.map((player) => player.age));
      const highFatigueCount = fatigues.filter((value) => value >= 60).length;
      const injuredRotationCount = rotationPlayers.filter(
        (player) => (injuryEntry(state, row.teamId, player.playerId)?.injuryGamesRemaining ?? 0) > 0,
      ).length;
      const taxed = avgFatigue >= 44 || highFatigueCount >= 2 || injuredRotationCount >= 3;
      const freshForHeavy = avgFatigue < 34 && injuredRotationCount === 0;
      const contenderLike = timeline === 'all-in-contender' || timeline === 'playoff-hopeful';
      const agingCore =
        avgAge >= 27 || rotationPlayers.slice(0, 4).some((player) => player.age >= 30 && player.summaryRatings.overallRating >= 76);
      const earlyRamp = slot <= 8 && freshForHeavy && avgAge <= 26.5 && !(contenderLike && agingCore);
      const playoffSafe = contenderLike && row.qualified && row.seed <= 6 && row.winPct >= 0.57 && slot >= 40;
      const contenderMaintenance = contenderLike && agingCore;
      let intensity: UniverseTrainingIntensity = 'standard';
      if (flags.training) {
        if (taxed) {
          intensity = 'light';
        } else if (earlyRamp) {
          intensity = 'heavy';
        } else if (contenderLike) {
          intensity = contenderMaintenance || playoffSafe ? 'light' : 'standard';
        } else if (timeline === 'full-tank') {
          intensity = slot <= 40 && freshForHeavy ? 'heavy' : 'standard';
        } else if (timeline === 'soft-retool') {
          intensity = avgAge <= 24 && slot <= 32 && freshForHeavy ? 'heavy' : 'standard';
        } else {
          intensity = 'standard';
        }
        if (gm === 'analytics-lab' && taxed) intensity = 'light';
        if (gm === 'chaos-gm' && !taxed) {
          const chaosTraining = createRng(`${state.runSeed}:chaos-training:${String(state.seasonYear)}:${row.teamId}:${String(week)}`);
          const roll = chaosTraining.next();
          if (timeline === 'full-tank' || timeline === 'soft-retool' || timeline === 'stuck-in-the-middle') {
            if (roll < 0.2) intensity = 'heavy';
            else if (roll < 0.4) intensity = 'light';
          } else if (roll < 0.25) {
            intensity = 'light';
          }
        }
      }
      let focus: UniverseTrainingFocus | null = null;
      if (flags.training) {
        if (previous !== undefined && previous.trainingFocus !== null) {
          focusCounts[previous.trainingFocus] = Math.max(0, focusCounts[previous.trainingFocus] - 1);
          focusPlanCount = Math.max(0, focusPlanCount - 1);
        }
        const focusShares = {} as Record<UniverseTrainingFocus, number>;
        for (const key of Object.keys(focusCounts) as UniverseTrainingFocus[]) {
          focusShares[key] = focusPlanCount === 0 ? 0 : focusCounts[key] / focusPlanCount;
        }
        focus = chooseTrainingFocusForTeam({
          roster,
          timeline,
          gmPersonality: gm,
          runSeed: state.runSeed,
          seasonYear: state.seasonYear,
          teamId: row.teamId,
          week,
          profile: focusLeagueProfile,
          focusShares,
        });
        focusCounts[focus] += 1;
        focusPlanCount += 1;
      }
      let developmentPlayerId: string | null = null;
      if (flags.training && (timeline === 'full-tank' || timeline === 'soft-retool' || timeline === 'stuck-in-the-middle')) {
        const young = roster
          .filter((player) => player.age <= 23 && (injuryEntry(state, row.teamId, player.playerId)?.injuryGamesRemaining ?? 0) === 0)
          .sort(
            (left, right) =>
              right.potentialOverall - left.potentialOverall ||
              right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
              compareIds(left.playerId, right.playerId),
          )[0];
        if (
          young !== undefined &&
          (timeline === 'full-tank' || timeline === 'soft-retool' || young.potentialOverall - young.summaryRatings.overallRating >= 6)
        ) {
          developmentPlayerId = young.playerId;
        }
      }
      const rotationSize = timeline === 'full-tank' ? 11 : 10;

      const seller =
        timeline === 'full-tank' ||
        timeline === 'soft-retool' ||
        (timeline === 'stuck-in-the-middle' && row.winPct < 0.47 && slot >= 24) ||
        (timeline === 'playoff-hopeful' && row.winPct < 0.42 && slot >= 30) ||
        (gm === 'chaos-gm' &&
          slot >= deadline - 6 &&
          timeline !== 'all-in-contender' &&
          createRng(`${state.runSeed}:chaos-seller:${String(state.seasonYear)}:${row.teamId}:${String(slot)}`).chance(0.22));
      const buyer =
        !seller &&
        (timeline === 'all-in-contender' ||
          (timeline === 'playoff-hopeful' &&
            (row.winPct >= 0.47 ||
              row.last10Pct >= 0.6 ||
              (slot >= deadline - 10 && row.winPct >= 0.45) ||
              (gm === 'win-now-desperate' && row.winPct >= 0.42) ||
              (gm === 'chaos-gm' && row.winPct >= 0.45))) ||
          (timeline === 'stuck-in-the-middle' &&
            (row.winPct >= 0.5 ||
              row.last10Pct >= 0.7 ||
              (slot >= deadline - 6 && row.winPct >= 0.46 && (gm === 'win-now-desperate' || gm === 'chaos-gm')))));

      const timelineReason =
        changed || previous === undefined
          ? `Ranked outlook ${row.outlook.toFixed(2)}; record ${row.reasonBase}`
          : (previous.timelineReason ?? `Ranked outlook ${row.outlook.toFixed(2)}`);
      const plan: UniverseTeamSeasonPlan = {
        teamId: row.teamId,
        timeline,
        baseTimeline: baseTimelines.get(row.teamId) ?? timeline,
        timelineReason,
        gmPersonality: gm,
        trainingIntensity: intensity,
        trainingFocus: focus,
        developmentPlayerId,
        rotationSize,
        seller,
        buyer,
        wins: row.wins,
        losses: row.losses,
        winPct: row.winPct,
        last10Pct: row.last10Pct,
      };
      plans.set(row.teamId, plan);

      if (flags.training) {
        const key = `${intensity}:${focus ?? 'none'}:${developmentPlayerId ?? 'none'}`;
        if (lastTrainingKey.get(row.teamId) !== key) {
          lastTrainingKey.set(row.teamId, key);
        }
      }
    }
  };

  const livingRosterMoves = (state: UniverseState, slot: number): void => {
    cleanInjuryTracking(state);
    const teams = [...state.teams]
      .sort((left, right) => compareIds(left.teamId, right.teamId))
      .filter((team) => team.teamId !== state.userTeamId);
    // Claim order is severity first, not alphabetical: a club losing a star
    // for a month (or sitting below the roster minimum) shops before a club
    // nursing a minor knock.
    const movePriority = new Map<string, number>();
    for (const team of teams) {
      const deficit = Math.max(0, UNIVERSE_MIN_ROSTER_SIZE - rosterCountsForTeam(state, team.teamId).standardSlotsUsed);
      const severity = keyInjuriesForTeam(state, team.teamId).reduce((max, entry) => Math.max(max, entry.gamesOut), 0);
      movePriority.set(team.teamId, severity + deficit * 12);
    }
    teams.sort(
      (left, right) =>
        (movePriority.get(right.teamId) ?? 0) - (movePriority.get(left.teamId) ?? 0) || compareIds(left.teamId, right.teamId),
    );

    // Always keep standard rosters legal; living teams prefer upside fits.
    for (const team of teams) {
      while (rosterCountsForTeam(state, team.teamId).standardSlotsUsed < UNIVERSE_MIN_ROSTER_SIZE) {
        const plan = plans.get(team.teamId);
        const roster = teamRoster(state, team.teamId);
        const needRole = teamNeedRole(roster);
        const candidates = [...state.freeAgentPlayers]
          .filter(
            (player) =>
              !isCareerEndingInPool(state, player.playerId) &&
              unsignedPlayerMarketRejectionReason(state, team.teamId, player, 'standard-minimum') === null,
          )
          .sort((left, right) => {
            const leftScore = plan
              ? roleFitScoreFor({ player: left, need: needRole, timeline: plan.timeline, gmPersonality: gmOf(state, team.teamId) })
              : left.summaryRatings.overallRating;
            const rightScore = plan
              ? roleFitScoreFor({ player: right, need: needRole, timeline: plan.timeline, gmPersonality: gmOf(state, team.teamId) })
              : right.summaryRatings.overallRating;
            return rightScore - leftScore || compareIds(left.playerId, right.playerId);
          });
        let signed: { player: UniversePlayer; salaryDollars: number; years: number } | null = null;
        for (const candidate of candidates) {
          signed = signFreeAgent(state, team.teamId, candidate);
          if (signed !== null) break;
        }
        if (signed === null) break;
        signedPlayerIds.add(signed.player.playerId);
        const roleLabel = UNIVERSE_PLAYER_ROLE_LABELS[classifyUniversePlayerRole(signed.player)];
        recordSigningStory(state, slot, team.teamId, team.displayName, signed, {
          headline: `${signed.player.displayName} signs with ${team.displayName}`,
          detail: `${signed.player.displayName} fills an open roster minimum as a ${roleLabel} on a one-year minimum deal.`,
          key: `signing:${team.teamId}:${signed.player.playerId}:${slot}`,
        });
      }
    }

    for (const team of teams) {
      const plan = plans.get(team.teamId);
      if (plan === undefined) continue;
      const covered = ensureCoveredSet(team.teamId);
      const injuries = keyInjuriesForTeam(state, team.teamId).filter((entry) => !covered.has(entry.player.playerId));
      // Cover up to two key injuries in one slot instead of making the
      // second star wait a full week for a replacement decision.
      for (const injury of injuries.slice(0, 2)) {
        const need = roleNeedForUniversePlayer(injury.player);
        const gm = gmOf(state, team.teamId);
        const roster = teamRoster(state, team.teamId);
        const ranked = sortedByOverall(roster);
        const benchAll = ranked
          .slice(5)
          .filter((player) => {
            if (player.playerId === injury.player.playerId) return false;
            const health = injuryEntry(state, team.teamId, player.playerId);
            if ((health?.injuryGamesRemaining ?? 0) > 0) return false;
            if (rosterSlotOf(player) === 'two-way' && (health?.gamesPlayed ?? 0) >= 50) return false;
            return true;
          })
          .map((player) => ({ player, score: roleFitScoreFor({ player, need, timeline: plan.timeline, gmPersonality: gm }) }))
          .sort((left, right) => right.score - left.score || compareIds(left.player.playerId, right.player.playerId));
        const benchFiltered = benchAll.filter((entry) => entry.player.summaryRatings.overallRating >= 52);
        const bench = benchFiltered.length > 0 ? benchFiltered : benchAll;
        const faAll = state.freeAgentPlayers
          .filter((player) => {
            if (isCareerEndingInPool(state, player.playerId)) return false;
            if (unsignedPlayerMarketRejectionReason(state, team.teamId, player, 'standard-minimum') !== null) return false;
            if ((plan.timeline === 'full-tank' || plan.timeline === 'soft-retool') && player.age >= 29) {
              return false;
            }
            return true;
          })
          .map((player) => ({ player, score: roleFitScoreFor({ player, need, timeline: plan.timeline, gmPersonality: gm }) }))
          .sort((left, right) => right.score - left.score || compareIds(left.player.playerId, right.player.playerId));
        const faFiltered = faAll.filter((entry) => entry.player.summaryRatings.overallRating >= 60);
        const faCandidates = faFiltered.length > 0 ? faFiltered : faAll;
        const bestInternal = bench[0];
        const bestFa = faCandidates[0];
        const preferInternal =
          bestInternal !== undefined &&
          (bestFa === undefined ||
            bestInternal.score >= bestFa.score - 6 ||
            (plan.timeline === 'full-tank' && bestInternal.player.age <= 23) ||
            (plan.timeline === 'soft-retool' && bestInternal.player.age <= 23) ||
            (plan.timeline === 'stuck-in-the-middle' && bestInternal.player.age <= 23 && bestInternal.score >= bestFa.score - 10));
        const promote = (candidate: UniversePlayer, candidateScore: number): void => {
          covered.add(injury.player.playerId);
          addReplacement(team.teamId, injury.player.playerId, candidate.playerId);
          const priorCallups = callupCountByPlayer.get(candidate.playerId) ?? 0;
          const repeatReason = priorCallups > 0 ? `repeat promotion (#${String(priorCallups + 1)}) for a new injury` : null;
          callupCountByPlayer.set(candidate.playerId, priorCallups + 1);
          recordLeagueStory(state, {
            kind: 'callup',
            slot,
            teamId: team.teamId,
            teamName: team.displayName,
            playerId: candidate.playerId,
            playerName: candidate.displayName,
            headline: `${candidate.displayName} promoted to cover ${injury.player.displayName}`,
            detail: `${candidate.displayName} (${UNIVERSE_PLAYER_ROLE_LABELS[need]} fit ${candidateScore.toFixed(0)}) steps in for ${injury.player.displayName} (${injury.label ?? 'injury'}, ${String(injury.gamesOut)}G)${repeatReason === null ? '' : ` — ${repeatReason}`}.`,
            key: `callup:${team.teamId}:${candidate.playerId}:${injury.player.playerId}:${slot}`,
          });
        };
        if (preferInternal && bestInternal !== undefined) {
          promote(bestInternal.player, bestInternal.score);
          continue;
        }
        if (bestFa === undefined) {
          if (bestInternal !== undefined) {
            promote(bestInternal.player, bestInternal.score);
          }
          continue;
        }
        let waivedName: string | null = null;
        let signed = signFreeAgent(state, team.teamId, bestFa.player);
        if (signed === null && rosterCountsForTeam(state, team.teamId).standardSlotsUsed >= UNIVERSE_MAX_ROSTER_SIZE) {
          const waived = makeRoomForSigning(state, team.teamId, slot);
          if (waived !== null) {
            waivedName = waived.displayName;
            signed = signFreeAgent(state, team.teamId, bestFa.player);
          }
        }
        if (signed === null) {
          if (bestInternal !== undefined) {
            promote(bestInternal.player, bestInternal.score);
          }
          continue;
        }
        covered.add(injury.player.playerId);
        addReplacement(team.teamId, injury.player.playerId, signed.player.playerId);
        signedPlayerIds.add(signed.player.playerId);
        recordSigningStory(state, slot, team.teamId, team.displayName, signed, {
          headline: `${signed.player.displayName} signs with ${team.displayName}`,
          detail: `${signed.player.displayName} signed as a ${UNIVERSE_PLAYER_ROLE_LABELS[need]} to replace ${injury.player.displayName} (${injury.label ?? 'injury'}, ${String(injury.gamesOut)}G)${waivedName === null ? '' : `; ${waivedName} was waived to open the slot`}.`,
          key: `signing:${team.teamId}:${signed.player.playerId}:${injury.player.playerId}`,
        });
      }
    }
  };

  const updateBossMatchups = (state: UniverseState, fixtures: readonly SeasonScheduleGame[]): void => {
    bossTeams = new Set<string>();
    bossOpponentByTeam.clear();
    const standings = computeUniverseStandings(state);
    for (const row of [...standings.east, ...standings.west]) {
      const games = row.wins + row.losses;
      if (games >= 15 && (row.wins / games) * 82 >= 68) bossTeams.add(row.teamId);
    }
    for (const fixture of fixtures) {
      const homeBoss = bossTeams.has(fixture.homeTeamId);
      const awayBoss = bossTeams.has(fixture.awayTeamId);
      if (homeBoss && !awayBoss) {
        bossOpponentByTeam.set(fixture.awayTeamId, fixture.homeTeamId);
      } else if (awayBoss && !homeBoss) {
        bossOpponentByTeam.set(fixture.homeTeamId, fixture.awayTeamId);
      }
    }
  };

  // Artificial boss-fight fatigue recovery removed so dominant teams face
  // real basketball adjustments (rotation weighting / rest strategy) rather
  // than free physiological recovery exclusive to CPU opponents.

  const applyLivingRest = (state: UniverseState, slot: number, fixtures: readonly SeasonScheduleGame[]): void => {
    const teams = [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
    const standings = computeUniverseStandings(state);
    const rowByTeam = new Map([...standings.east, ...standings.west].map((row) => [row.teamId, row] as const));
    const recentGamesByTeam = new Map<string, Array<{ slot: number; dayOffset: number; won: boolean }>>();
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      const homeWon = game.homePoints > game.awayPoints;
      const entries: Array<[string, boolean]> = [
        [game.homeTeamId, homeWon],
        [game.awayTeamId, !homeWon],
      ];
      for (const [teamId, won] of entries) {
        const list = recentGamesByTeam.get(teamId) ?? [];
        list.push({ slot: game.slot, dayOffset: game.dayOffset, won });
        recentGamesByTeam.set(teamId, list);
      }
    }
    const losingStreakByTeam = new Map<string, number>();
    for (const [teamId, list] of recentGamesByTeam) {
      list.sort((left, right) => right.slot - left.slot || right.dayOffset - left.dayOffset);
      let streak = 0;
      for (const game of list) {
        if (game.won) break;
        streak += 1;
      }
      losingStreakByTeam.set(teamId, streak);
    }
    for (const team of teams) {
      const plan = plans.get(team.teamId);
      if (plan === undefined) continue;
      const fixture = fixtures.find((game) => game.homeTeamId === team.teamId || game.awayTeamId === team.teamId) ?? undefined;
      if (fixture === undefined) continue;
      const opponentTeamId = fixture.homeTeamId === team.teamId ? fixture.awayTeamId : fixture.homeTeamId;
      const opponentRow = rowByTeam.get(opponentTeamId);
      const opponentGames = opponentRow === undefined ? 0 : opponentRow.wins + opponentRow.losses;
      const opponentIsBoss = bossTeams.has(opponentTeamId) && !bossTeams.has(team.teamId);
      const marquee =
        opponentIsBoss ||
        areBloodRivals(team.teamId, opponentTeamId) ||
        (opponentRow !== undefined && opponentRow.seed <= 4 && opponentGames >= 10);
      const opponentPlayoffContender =
        opponentRow !== undefined && opponentGames >= 10 && (opponentRow.qualified || opponentRow.winPct >= 0.5);
      const teamOnSkid = (losingStreakByTeam.get(team.teamId) ?? 0) >= 2;
      const notableStarRest = !marquee && (opponentPlayoffContender || teamOnSkid);
      const facingBoss = bossOpponentByTeam.has(team.teamId);
      const roster = teamRoster(state, team.teamId);
      const ranked = sortedByOverall(roster);
      const starIds = new Set(
        ranked
          .slice(0, 2)
          .filter((player) => player.summaryRatings.overallRating >= 78)
          .map((player) => player.playerId),
      );
      ranked
        .filter((player) => player.summaryRatings.overallRating >= 84 || (player.summaryRatings.overallRating >= 80 && player.age >= 27))
        .forEach((player) => starIds.add(player.playerId));
      const previousGame = state.season.games.findLast(
        (game) => game.phase === 'regular' && (game.homeTeamId === team.teamId || game.awayTeamId === team.teamId),
      );
      const gapDays = previousGame === undefined ? null : fixture.dayOffset - previousGame.dayOffset;
      const backToBack = gapDays !== null && gapDays <= 1;
      const playerAvailability = (playerId: string): number => {
        const health = injuryEntry(state, team.teamId, playerId);
        if ((health?.injuryGamesRemaining ?? 0) > 0) return 0;
        if (health !== undefined && (health.restUntilDay ?? 0) >= fixture.dayOffset) return 0;
        if (
          state.phase === 'regular-season' &&
          roster.find((player) => player.playerId === playerId)?.rosterSlot === 'two-way' &&
          (health?.gamesPlayed ?? 0) >= 50
        ) {
          return 0;
        }
        return 1;
      };
      const targetRest: Array<{
        player: UniversePlayer;
        kind: 'rest' | 'shutdown';
        reason: string;
        backToBack: boolean;
        star: boolean;
        priority: number;
      }> = [];
      for (const player of ranked) {
        const health = injuryEntry(state, team.teamId, player.playerId);
        if (health === undefined) continue;
        if (health.restUntilDay !== null && health.restUntilDay !== undefined && health.restUntilDay >= fixture.dayOffset) {
          continue;
        }
        const injured = (health.injuryGamesRemaining ?? 0) > 0;
        const overall = Math.round(player.summaryRatings.overallRating);
        const star = overall >= 84 || (overall >= 80 && player.age >= 27) || starIds.has(player.playerId);
        const load = universeLoadProfileFor(player, health, fixture.dayOffset);
        const lastRest = lastRestSlotByPlayer.get(player.playerId) ?? -100;

        if (plan.timeline === 'full-tank') {
          const bangedUp = injured || health.fatigue >= 34 || load.riskMultiplier >= 1.15;
          if (player.age >= 28 && bangedUp && slot >= 12) {
            targetRest.push({
              player,
              kind: 'shutdown',
              reason: injured
                ? `banged-up veteran shutdown (${health.injuryLabel ?? 'injury'})`
                : `banged-up veteran shutdown (fatigue ${health.fatigue.toFixed(0)}, load x${load.riskMultiplier.toFixed(2)})`,
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
            continue;
          }
          if (!injured && player.age >= 30 && slot >= 50) {
            targetRest.push({
              player,
              kind: 'shutdown',
              reason: 'veteran shutdown (youth evaluation)',
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
            continue;
          }
          if (!injured && backToBack && player.age >= 28 && slot - lastRest >= 4) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: 'Full Tank youth evaluation rest (back-to-back)',
              backToBack,
              star,
              priority: player.age * 5 + health.fatigue,
            });
            continue;
          }
        } else if (plan.timeline === 'soft-retool') {
          if (!injured && backToBack && (player.age >= 30 || (player.age >= 28 && health.fatigue >= 40)) && slot - lastRest >= 4) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: 'Soft Retool veteran maintenance (back-to-back)',
              backToBack,
              star,
              priority: player.age * 5 + health.fatigue,
            });
          }
        } else if (plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful') {
          if (injured) continue;
          const restTrigger =
            (backToBack &&
              star &&
              (player.age >= 32 ||
                (player.age >= 29 && (health.fatigue >= 32 || overall >= 84)) ||
                (player.age >= 28 && overall >= 86) ||
                (player.age >= 27 && minutesBaselineOf(player) >= 31 && health.fatigue >= 38) ||
                health.fatigue >= 50)) ||
            (star && player.age >= 32 && health.fatigue >= 65 && slot >= 25 && slot - lastRest >= 10);
          const lateMustWin = slot >= 70 && plan.winPct >= 0.5 && plan.winPct <= 0.62;
          if (restTrigger && slot <= 70 && !lateMustWin && slot - lastRest >= 6) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: backToBack
                ? player.age >= 32
                  ? 'aging star maintenance (back-to-back)'
                  : 'loaded star rest (back-to-back)'
                : `load management (fatigue ${health.fatigue.toFixed(0)})`,
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
          }
        } else if (plan.timeline === 'stuck-in-the-middle') {
          if (!injured && backToBack && star && player.age >= 31 && (health.fatigue >= 35 || player.age >= 34) && slot - lastRest >= 6) {
            targetRest.push({
              player,
              kind: 'rest',
              reason: 'veteran maintenance (back-to-back)',
              backToBack,
              star,
              priority: player.age * 10 + health.fatigue,
            });
          }
        }
      }
      // Shut down at most two banged-up vets per slot; otherwise rest at most one
      // healthy player per team-game so rest remains a targeted lever.
      const shutdownTargets = targetRest
        .filter((target) => target.kind === 'shutdown')
        .sort((left, right) => right.priority - left.priority || compareIds(left.player.playerId, right.player.playerId))
        .slice(0, 2);
      const healthyRestTargets = facingBoss
        ? []
        : targetRest
            .filter((target) => target.kind === 'rest')
            .sort((left, right) => right.priority - left.priority || compareIds(left.player.playerId, right.player.playerId))
            .slice(0, 1);
      const chosenTargets = [...shutdownTargets, ...healthyRestTargets];
      // Never rest below the five-player game minimum.
      const availableCount = roster.filter((player) => playerAvailability(player.playerId) === 1).length;
      const filteredTargets: typeof targetRest = [];
      let remainingAvailable = availableCount;
      for (const target of chosenTargets) {
        if (remainingAvailable <= 5 && playerAvailability(target.player.playerId) === 1) continue;
        if (playerAvailability(target.player.playerId) === 1) remainingAvailable -= 1;
        filteredTargets.push(target);
      }
      const starRestCount = filteredTargets.filter((target) => target.star && target.kind === 'rest').length;
      for (const target of filteredTargets) {
        const health = injuryEntry(state, team.teamId, target.player.playerId);
        if (health === undefined) continue;
        health.restUntilDay = target.kind === 'shutdown' ? 400 : fixture.dayOffset;
        lastRestSlotByPlayer.set(target.player.playerId, slot);
        const isStarRest = target.star && target.kind === 'rest';
        const controversy = isStarRest && (marquee || starRestCount >= 2);
        const heat: 'quiet' | 'notable' | 'prime-time' = isStarRest
          ? controversy
            ? 'prime-time'
            : notableStarRest
              ? 'notable'
              : 'quiet'
          : target.star && marquee
            ? 'notable'
            : 'quiet';
        const heatTag = marquee
          ? ` [national TV${opponentIsBoss ? ' / boss fight' : ''}]`
          : isStarRest && heat === 'notable'
            ? ` [notable${opponentPlayoffContender ? ' / playoff contender' : ''}${teamOnSkid ? ' / 2-game skid' : ''}]`
            : '';
        const opponentName = teamNameOf(state, opponentTeamId);
        const restWhy = `${UNIVERSE_TEAM_TIMELINE_LABELS[plan.timeline]} (${gmLabel(gmOf(state, team.teamId))}): ${target.reason} vs ${opponentName}${heatTag}`;
        if (target.kind === 'shutdown' || (isStarRest && (marquee || controversy))) {
          recordLeagueStory(state, {
            kind: target.kind,
            slot,
            teamId: team.teamId,
            teamName: team.displayName,
            playerId: target.player.playerId,
            playerName: target.player.displayName,
            headline:
              target.kind === 'shutdown'
                ? `${target.player.displayName} shut down by ${team.displayName}`
                : `${target.player.displayName} rests vs ${opponentName}`,
            detail: restWhy,
            key: `rest:${team.teamId}:${target.player.playerId}:${slot}`,
          });
        }
      }
    }
  };

  const lastEventTradeSlotByTeam = new Map<string, number>();

  const eventTriggeredTeamsForSlot = (state: UniverseState, slot: number): { buyers: Set<string>; sellers: Set<string> } => {
    const triggeredBuyers = new Set<string>();
    const triggeredSellers = new Set<string>();
    if (slot < 10 || slot > deadline) return { buyers: triggeredBuyers, sellers: triggeredSellers };
    for (const team of state.teams) {
      if (team.teamId === state.userTeamId) continue;
      const lastTriggered = lastEventTradeSlotByTeam.get(team.teamId);
      if (lastTriggered !== undefined && slot - lastTriggered < 6) continue;
      const plan = plans.get(team.teamId);
      if (plan === undefined) continue;
      const ranked = sortedByOverall(teamRoster(state, team.teamId));
      const majorInjury = ranked
        .slice(0, 5)
        .some((player) => (injuryEntry(state, team.teamId, player.playerId)?.injuryGamesRemaining ?? 0) >= 15);
      const slump = (plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful') && plan.last10Pct <= 0.3 && slot >= 20;
      const expectation = preseasonExpectations.find((entry) => entry.teamId === team.teamId);
      const expectedWinPct = expectation?.expectedWinPct ?? null;
      const gamesPlayed = plan.wins + plan.losses;
      const paceGap = expectedWinPct !== null && gamesPlayed >= 18 ? (plan.winPct - expectedWinPct) * 82 : 0;
      if ((majorInjury || slump) && (plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful')) {
        triggeredBuyers.add(team.teamId);
      } else if (paceGap <= -10 && (plan.timeline === 'playoff-hopeful' || plan.timeline === 'stuck-in-the-middle')) {
        triggeredSellers.add(team.teamId);
      }
      if (ranked.slice(0, 3).some((player) => player.starPatience < 32)) {
        triggeredSellers.add(team.teamId);
      }
    }
    return { buyers: triggeredBuyers, sellers: triggeredSellers };
  };

  const livingAfterSlotTrades = (state: UniverseState, slot: number): void => {
    const isScheduled = checkpoints.has(slot);
    const eventTriggers = isScheduled ? null : eventTriggeredTeamsForSlot(state, slot);
    const hasEventTrigger = eventTriggers !== null && (eventTriggers.buyers.size > 0 || eventTriggers.sellers.size > 0);
    if (!isScheduled && !hasEventTrigger) return;
    if (eventTriggers !== null) {
      for (const teamId of [...eventTriggers.buyers, ...eventTriggers.sellers]) {
        lastEventTradeSlotByTeam.set(teamId, slot);
      }
    }
    const window = tradeWindowForSlot(slot, deadline);
    const maxPerSlot = !isScheduled ? 1 : window === 'early' ? 1 : window === 'ramp-up' ? 1 : 2;
    const totalCap = 24;
    const rng = createRng(`${state.runSeed}:living-ai-trade:${String(state.seasonYear)}:${String(slot)}`);
    const attemptsBudget = window === 'deadline-day' ? 9 : window === 'deadline-week' ? 6 : 4;
    const maxAttemptsPerTrade = window === 'deadline-day' ? 4 : window === 'deadline-week' ? 3 : 2;
    // Open negotiations the rumor mill has already reported: frameworks
    // with real proposals between AI teams that are still live (not yet
    // past their resolve slot by more than a grace window). Checkpoints
    // bias toward them so reported talks can become reported deals;
    // valuation/legality gates stay authoritative below.
    const openNegotiations = state.tradeRumors.filter(
      (rumor) =>
        rumor.status === 'open' &&
        rumor.seasonKey === state.seasonKey &&
        rumor.proposal !== null &&
        (rumor.resolveSlot === null || rumor.resolveSlot >= slot - 3) &&
        !rumor.proposal.sides.some((side) => side.teamId === state.userTeamId),
    );
    const negotiationKeys = new Set(openNegotiations.map((rumor) => (rumor.proposal === null ? '' : proposalKey(rumor.proposal))));
    const negotiationFor = (playerId: string, sellerTeamId: string) =>
      openNegotiations.find((rumor) => rumor.playerId === playerId && rumor.teamId === sellerTeamId) ??
      openNegotiations.find((rumor) => rumor.playerId === playerId && rumor.proposal?.sides.some((side) => side.teamId === sellerTeamId));
    const negotiationPairMatches = (playerId: string, sellerTeamId: string, buyerId: string): boolean =>
      openNegotiations.some(
        (rumor) =>
          rumor.playerId === playerId && rumor.teamId === sellerTeamId && (rumor.partnerTeamId === buyerId || rumor.partnerTeamId === null),
      );
    // Organizational memory: repeated first-round exits raise urgency.
    const firstRoundExitStreaks = new Map(
      state.teams.map((team) => [team.teamId, consecutiveFirstRoundExits(state, team.teamId)] as const),
    );
    let attempts = 0;
    for (let tradeNumber = 0; tradeNumber < maxPerSlot; tradeNumber += 1) {
      if (seasonTradeCount >= totalCap) break;
      if (attempts >= attemptsBudget) break;
      if (tradeNumber > 0) refreshPlans(state, slot);
      const index = toTradeLeagueIndex(state);
      const plansNow = plans;
      const injuryTradeNeedByTeam = new Map<string, { player: UniversePlayer; gamesOut: number; role: UniversePlayerRole }>();
      for (const team of state.teams) {
        const ranked = sortedByOverall(teamRoster(state, team.teamId));
        const rotationIds = new Set(ranked.slice(0, 8).map((player) => player.playerId));
        const hurt = ranked.find((player) => {
          if (!rotationIds.has(player.playerId)) return false;
          const health = injuryEntry(state, team.teamId, player.playerId);
          return (health?.injuryGamesRemaining ?? 0) >= 3;
        });
        if (hurt === undefined) continue;
        const health = injuryEntry(state, team.teamId, hurt.playerId);
        injuryTradeNeedByTeam.set(team.teamId, {
          player: hurt,
          gamesOut: health?.injuryGamesRemaining ?? 0,
          role: roleNeedForUniversePlayer(hurt),
        });
      }
      const buyers = new Map<string, UniverseTeamSeasonPlan>();
      const sellers: Array<{ plan: UniverseTeamSeasonPlan; gm: TradeGmPersonality }> = [];
      for (const team of state.teams) {
        if (team.teamId === state.userTeamId) continue;
        const plan = plansNow.get(team.teamId);
        if (plan === undefined) continue;
        const tradeCount = teamTradeCounts.get(team.teamId) ?? 0;
        const memoryUrgency =
          (firstRoundExitStreaks.get(team.teamId) ?? 0) >= 2 &&
          (plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful')
            ? 1
            : 0;
        const buyerCap = (team.gmPersonality === 'win-now-desperate' || team.gmPersonality === 'chaos-gm' ? 3 : 2) + memoryUrgency;
        const isNormalBuyer = plan.buyer && tradeCount < buyerCap;
        const injury = injuryTradeNeedByTeam.get(team.teamId) ?? null;
        const isDesperateInjuryBuyer =
          !plan.seller &&
          injury !== null &&
          tradeCount < buyerCap + 1 &&
          (plan.timeline === 'all-in-contender' ||
            plan.timeline === 'playoff-hopeful' ||
            (plan.timeline === 'stuck-in-the-middle' && plan.winPct >= 0.45));
        const eventAllowsBuyer = eventTriggers === null || eventTriggers.buyers.has(team.teamId);
        const eventAllowsSeller = eventTriggers === null || eventTriggers.sellers.has(team.teamId);
        if ((isNormalBuyer || isDesperateInjuryBuyer) && eventAllowsBuyer) buyers.set(team.teamId, plan);
        if (plan.seller && tradeCount < 2 && eventAllowsSeller) sellers.push({ plan, gm: team.gmPersonality });
      }
      if (buyers.size === 0) break;
      const injuredBuyerNeeds = new Set<UniversePlayerRole>();
      for (const buyerId of buyers.keys()) {
        const injury = injuryTradeNeedByTeam.get(buyerId);
        if (injury !== undefined) injuredBuyerNeeds.add(injury.role);
      }
      // General roster-construction needs (not just injury cover): each
      // buyer's shopping list ranks how a target fills its actual gaps.
      const shoppingByTeam = new Map<string, UniverseTeamShoppingList>();
      for (const buyerId of buyers.keys()) {
        shoppingByTeam.set(buyerId, shoppingListForTeam(state, buyerId));
      }
      const demandStars: Array<{ player: UniversePlayer; teamId: string; moraleDriven: boolean }> = [];
      const moraleContext = buildUniverseMoraleContext(state);
      for (const team of state.teams) {
        if (team.teamId === state.userTeamId) continue;
        if ((teamTradeCounts.get(team.teamId) ?? 0) >= 3) continue;
        const moraleDemandIds = new Set(
          evaluateUniverseMoraleWithContext(moraleContext, team.teamId).publicDemands.map((assessment) => assessment.playerId),
        );
        for (const player of teamRoster(state, team.teamId)) {
          const isFormalDemand = player.demandStage === 'formal-demand';
          const isPressLeak = player.demandStage === 'press-leak' && player.starPatience <= 22;
          // Locker-room public demands (broken promises, lost role) also
          // make a player movable, at lower priority and without the
          // formal-demand acceptance relaxations.
          const isMoraleDemand =
            !isFormalDemand &&
            !isPressLeak &&
            moraleDemandIds.has(player.playerId) &&
            player.age <= 33 &&
            player.summaryRatings.overallRating >= 76;
          if (!isFormalDemand && !isPressLeak && !isMoraleDemand) continue;
          if (player.summaryRatings.overallRating < (isFormalDemand ? 78 : isMoraleDemand ? 76 : 80)) {
            continue;
          }
          if (acquiredPlayerIds.has(player.playerId)) continue;
          if (player.contract.noTradeClause === true) continue;
          const health = injuryEntry(state, team.teamId, player.playerId);
          if ((health?.injuryGamesRemaining ?? 0) > 2) continue;
          demandStars.push({ player, teamId: team.teamId, moraleDriven: isMoraleDemand });
        }
      }
      if (sellers.length === 0 && demandStars.length === 0) break;
      sellers.sort(
        (left, right) =>
          timelineIndex(right.plan.timeline) - timelineIndex(left.plan.timeline) || compareIds(left.plan.teamId, right.plan.teamId),
      );
      const targetCandidates: Array<{ seller: UniverseTeamSeasonPlan; player: UniversePlayer; priority: number; demandDriven: boolean }> =
        [];
      for (const seller of sellers) {
        const roster = teamRoster(state, seller.plan.teamId);
        const ranked = sortedByOverall(roster);
        const sellable = ranked
          .filter((player) => {
            if (acquiredPlayerIds.has(player.playerId)) return false;
            if (isYoungCorePlayer(player)) return false;
            const health = injuryEntry(state, seller.plan.teamId, player.playerId);
            if ((health?.injuryGamesRemaining ?? 0) > 2) return false;
            if (player.contract.noTradeClause === true) return false;
            if (seller.plan.timeline === 'full-tank') {
              return player.age >= 25 || player.summaryRatings.overallRating >= 74 || player.contract.yearsRemaining === 1;
            }
            return (
              (player.contract.yearsRemaining <= 2 && player.age >= 27 && player.summaryRatings.overallRating >= 70) ||
              (player.age >= 30 && player.summaryRatings.overallRating >= 70)
            );
          })
          .sort((left, right) => {
            const expiring = (player: UniversePlayer): number => (player.contract.yearsRemaining === 1 ? 1 : 0);
            return (
              expiring(right) - expiring(left) ||
              right.age - left.age ||
              right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
              compareIds(left.playerId, right.playerId)
            );
          })
          .slice(0, 5);
        for (const player of sellable) {
          const injuryNeedBoost = injuredBuyerNeeds.has(classifyUniversePlayerRole(player)) ? 2.5 : 0;
          const negotiation = negotiationFor(player.playerId, seller.plan.teamId);
          const rumorBoost = negotiation === undefined ? 0 : (negotiation.confidence / 100) * 4;
          // Recognizable seller habits: chaos offices dangle rotation
          // pieces constantly; win-now offices shop the bench they
          // cannot develop. (Values shape attempt order only.)
          const sellerHabitBoost = seller.gm === 'chaos-gm' ? 1.25 : seller.gm === 'win-now-desperate' ? 0.5 : 0;
          const priority =
            (seller.plan.timeline === 'full-tank' ? 3 : seller.plan.timeline === 'soft-retool' ? 2 : 1) +
            injuryNeedBoost +
            rumorBoost +
            sellerHabitBoost +
            (player.contract.yearsRemaining === 1 ? 2 : 0) +
            (player.age >= 30 ? 1 : 0) +
            rng.next() * 3;
          targetCandidates.push({ seller: seller.plan, player, priority, demandDriven: false });
        }
      }
      const rankedDemandStars = [...demandStars].sort(
        (left, right) =>
          Number(left.moraleDriven) - Number(right.moraleDriven) ||
          right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
          compareIds(left.player.playerId, right.player.playerId),
      );
      for (const demand of rankedDemandStars.slice(0, 2)) {
        const sellerPlan = plansNow.get(demand.teamId);
        if (sellerPlan === undefined) continue;
        targetCandidates.push({
          seller: sellerPlan,
          player: demand.player,
          priority: demand.moraleDriven ? 6.5 + rng.next() * 1.5 : 9 + rng.next() * 1.5,
          demandDriven: !demand.moraleDriven,
        });
      }
      targetCandidates.sort(
        (left, right) =>
          right.priority - left.priority ||
          compareIds(left.seller.teamId, right.seller.teamId) ||
          compareIds(left.player.playerId, right.player.playerId),
      );
      const attemptsForThisTrade = Math.min(
        attemptsBudget - attempts,
        targetCandidates.length,
        maxAttemptsPerTrade + (rankedDemandStars.length > 0 ? 1 : 0),
      );
      let executed = false;
      for (let targetIndex = 0; targetIndex < attemptsForThisTrade; targetIndex += 1) {
        const target = targetCandidates[targetIndex];
        if (target === undefined) break;
        attempts += 1;
        const sellerTeamId = target.seller.teamId;
        const sellerPlan = target.seller;
        const isDemandDeal = target.demandDriven;
        const buyable = buyers;
        const filterCandidate = (input: {
          readonly proposal: TradeProposal;
          readonly partnerTeamId: string;
          readonly target: TradeShopTarget;
        }): boolean => {
          if (input.target.kind !== 'player') return false;
          const buyerId = input.partnerTeamId;
          const buyerPlan = buyable.get(buyerId);
          if (buyerPlan === undefined) return false;
          const pairKey = [sellerTeamId, buyerId].sort().join('|');
          if (tradePairs.has(pairKey)) return false;
          const proposal = input.proposal;
          const sellerSide = proposal.sides[0];
          const buyerSide = proposal.sides[1];
          if (sellerSide === undefined || buyerSide === undefined) return false;
          if (sellerSide.teamId !== sellerTeamId || buyerSide.teamId !== buyerId) return false;
          if (sellerSide.assetIds.length > 0) return false;
          const targetPlayer = index.playerById.get(target.player.playerId);
          if (targetPlayer === undefined) return false;
          const buyerGm = buyerPlan.gmPersonality;
          const buyerTimeline = buyerPlan.timeline;
          const maxAge = isDemandDeal
            ? 35
            : buyerTimeline === 'all-in-contender' || buyerGm === 'win-now-desperate' || buyerGm === 'chaos-gm'
              ? 34
              : 32;
          if (targetPlayer.age > maxAge) return false;
          const targetHealth = injuryEntry(state, targetPlayer.teamId, targetPlayer.playerId);
          if ((targetHealth?.injuryGamesRemaining ?? 0) > 2) return false;
          const minOvr = buyerTimeline === 'all-in-contender' ? 74 : buyerTimeline === 'playoff-hopeful' ? 71 : 69;
          if (targetPlayer.overall < minOvr) return false;

          for (const playerId of buyerSide.playerIds) {
            const outgoing = index.playerById.get(playerId);
            if (outgoing === undefined) return false;
            if (acquiredPlayerIds.has(playerId)) return false;
            const outgoingCore = outgoing.overall >= 80 || (outgoing.age <= 23 && outgoing.overall >= 78) || outgoing.overall >= 82;
            if (outgoingCore && !(isDemandDeal && targetPlayer.overall >= 82)) return false;
            const outgoingState = state.players.find((player) => player.playerId === playerId);
            if (outgoingState !== undefined && (injuryEntry(state, buyerId, playerId)?.injuryGamesRemaining ?? 0) > 2) {
              return false;
            }
          }
          const buyerSurging = buyerPlan.winPct >= 0.55 || buyerPlan.last10Pct >= 0.6;
          const mayShedYoungBlocks =
            buyerTimeline === 'all-in-contender' || ((buyerGm === 'win-now-desperate' || buyerGm === 'chaos-gm') && buyerSurging);
          for (const playerId of buyerSide.playerIds) {
            const outgoing = index.playerById.get(playerId);
            if (outgoing === undefined) continue;
            if (outgoing.age <= 24 && outgoing.overall >= 72 && targetPlayer.age >= 25 && !mayShedYoungBlocks) {
              return false;
            }
          }
          const hasFirstRoundPick = buyerSide.assetIds.some((assetId) => {
            const asset = index.assetById.get(assetId);
            return asset !== undefined && asset.kind === 'pick' && asset.round === 1;
          });
          const allowedFirst =
            isDemandDeal || buyerTimeline === 'all-in-contender' || buyerGm === 'win-now-desperate' || buyerGm === 'chaos-gm';
          if (hasFirstRoundPick && !allowedFirst) return false;
          if (hasFirstRoundPick && targetPlayer.age >= 33) return false;

          let hasAsset = false;
          let hasYoungPlayer = false;
          for (const assetId of buyerSide.assetIds) {
            const asset = index.assetById.get(assetId);
            if (asset !== undefined) hasAsset = true;
          }
          for (const playerId of buyerSide.playerIds) {
            const incoming = index.playerById.get(playerId);
            if (incoming === undefined) continue;
            if ((sellerPlan.timeline === 'full-tank' || sellerPlan.timeline === 'soft-retool') && incoming.age >= 29) {
              return false;
            }
            if (incoming.age <= 25) hasYoungPlayer = true;
          }
          if (!hasAsset && !hasYoungPlayer) return false;
          if (sellerPlan.timeline === 'full-tank' && !hasAsset && !hasYoungPlayer) return false;
          return true;
        };
        let offers: TradeOffer[] = [];
        try {
          offers = shopTradePlayer(index, sellerTeamId, target.player.playerId, {
            maxOffers: 5,
            filterPartner: (partnerTeamId) => {
              if (!buyable.has(partnerTeamId)) return false;
              return !tradePairs.has([sellerTeamId, partnerTeamId].sort().join('|'));
            },
            filterCandidate: (input) =>
              filterCandidate({ proposal: input.proposal, partnerTeamId: input.partnerTeamId, target: input.target }),
          });
        } catch {
          offers = [];
        }
        if (offers.length === 0) continue;
        const rankedOffers = offers
          .map((offer) => {
            const proposal = offer.proposal;
            const buyerSide = proposal.sides[1];
            const buyerId = buyerSide?.teamId ?? offer.partnerTeamId;
            const buyerPlan = buyable.get(buyerId);
            if (buyerPlan === undefined) return null;
            if (!_proposalPassesSafeguards(index, proposal)) return null;
            if (!_proposalHardCapLegal(state, proposal)) return null;
            if (_proposalTotalPlayers(proposal) === 0) return null;
            const bounds = universeTradeRosterBoundsForPhase(state.phase);
            const baseline = _baselineStandardCounts(state);
            for (const [teamId, count] of _rosterCountsAfter(state, proposal)) {
              const effectiveMin = Math.min(bounds.min, baseline.get(teamId) ?? bounds.min);
              if (count < effectiveMin || count > bounds.max) return null;
            }
            const pairKey = [sellerTeamId, buyerId].sort().join('|');
            if (tradePairs.has(pairKey)) return null;
            if (proposalKeys.has(proposalKey(proposal))) return null;
            const injuredNeed = injuryTradeNeedByTeam.get(buyerId);
            const shopping = shoppingByTeam.get(buyerId);
            // Injury cover outranks general construction, but a buyer with
            // no injury still ranks targets by its shopping list: a
            // 77-overall defensive wing can beat an 81 scoring guard here.
            const needRole = injuredNeed?.role ?? shopping?.needs[0] ?? null;
            const fit =
              needRole === null
                ? 0
                : roleFitScoreFor({
                    player: target.player,
                    need: needRole,
                    timeline: buyerPlan.timeline,
                    gmPersonality: buyerPlan.gmPersonality,
                  });
            const fitWeight = injuredNeed !== undefined ? 0.35 : shopping !== undefined && shopping.needs.length > 0 ? 0.18 : 0;
            const pickValue =
              buyerSide?.assetIds.reduce((sum, assetId) => {
                const asset = index.assetById.get(assetId);
                if (asset === undefined) return sum;
                return sum + (asset.kind === 'pick' ? (asset.round === 1 ? 22 : 8) : 6);
              }, 0) ?? 0;
            const sellerReturnRatio =
              offer.outgoingValueFromShopTeam > 0 ? offer.returnValueToShopTeam / offer.outgoingValueFromShopTeam : 1;
            // GM habits as ranking tilts (not legality): analytics offices
            // hunt undervalued returns, chaos offices chase recognizable
            // talent, tank offices guard their picks hardest, win-now
            // offices pay up for prime-age pieces.
            const gmTilt =
              (buyerPlan.gmPersonality === 'analytics-lab' ? clamp((1 - sellerReturnRatio) * 12, -4, 6) : 0) +
              (buyerPlan.gmPersonality === 'chaos-gm' && target.player.summaryRatings.overallRating >= 78 ? 2 : 0) +
              (buyerPlan.gmPersonality === 'tank-commander' ? -pickValue * 0.15 : 0) +
              (buyerPlan.gmPersonality === 'win-now-desperate' && target.player.age >= 26 && target.player.age <= 32 ? 2 : 0);
            // Closing the framework the Wire already reported beats
            // inventing a fresh one; a matching pair of teams is next best.
            const rumorFrameworkBonus = negotiationKeys.has(proposalKey(proposal))
              ? 7
              : negotiationPairMatches(target.player.playerId, sellerTeamId, buyerId)
                ? 3.5
                : 0;
            const score =
              target.player.summaryRatings.overallRating +
              fit * fitWeight +
              (buyerPlan.timeline === 'all-in-contender' ? 8 : 0) +
              (buyerPlan.gmPersonality === 'win-now-desperate' ? 6 : 0) +
              (injuredNeed !== undefined ? 6 : 0) +
              (isDemandDeal ? 6 : 0) +
              gmTilt +
              rumorFrameworkBonus -
              pickValue * 0.15 -
              Math.abs(sellerReturnRatio - 1) * 12 +
              rng.next() * 5;
            return { offer, buyerId, buyerPlan, score };
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
          .sort((left, right) => right.score - left.score || compareIds(left.offer.offerId, right.offer.offerId));
        const chosen = rankedOffers[0];
        if (chosen === undefined) continue;
        const proposal = chosen.offer.proposal;
        const buyerId = chosen.buyerId;
        const sellerSide = proposal.sides[0];
        const buyerSide = proposal.sides[1];
        if (sellerSide === undefined || buyerSide === undefined) continue;
        const outgoingFromSeller = sellerSide.playerIds
          .map((playerId) => index.playerById.get(playerId))
          .filter((player): player is NonNullable<typeof player> => player !== undefined);
        const outgoingFromBuyer = buyerSide.playerIds
          .map((playerId) => index.playerById.get(playerId))
          .filter((player): player is NonNullable<typeof player> => player !== undefined);
        const buyerOutgoingPlayers = outgoingFromBuyer.map((player) => {
          const full = state.players.find((entry) => entry.playerId === player.playerId);
          return full === undefined
            ? { playerId: player.playerId, displayName: player.displayName, age: player.age, overall: player.overall, role: null }
            : playerSnapshot(full);
        });
        const sellerIncomingAssets = buyerSide.assetIds.map((assetId) => {
          const asset = index.assetById.get(assetId);
          if (asset === undefined) return assetId;
          const round = asset.round === 1 ? '1st' : '2nd';
          return `${String(asset.year)} ${round}-round ${asset.kind === 'swap' ? 'swap' : 'pick'} (${asset.protection})`;
        });
        const summary = `${teamNameOf(state, sellerTeamId)} send ${outgoingFromSeller
          .map((player) => player.displayName)
          .join(' + ')} to ${teamNameOf(state, buyerId)} for ${describeReturn(buyerOutgoingPlayers, sellerIncomingAssets)}`.slice(0, 320);
        const applied = _executeAiTrade(state, proposal, slot, summary, { demandDriven: isDemandDeal });
        if (!applied) continue;
        // The rumor mill gets its ending: a checkpoint deal that closes
        // an open framework (exact package, or same player between the
        // rumored teams) marks that rumor executed instead of fizzling.
        for (const rumor of state.tradeRumors) {
          if (rumor.status !== 'open' || rumor.seasonKey !== state.seasonKey) continue;
          const exact = rumor.proposal !== null && proposalKey(rumor.proposal) === proposalKey(proposal);
          const involves =
            rumor.playerId !== null &&
            sellerSide.playerIds.includes(rumor.playerId) &&
            rumor.teamId === sellerTeamId &&
            (rumor.partnerTeamId === buyerId || rumor.partnerTeamId === null);
          if (exact || involves) rumor.status = 'executed';
        }
        recordExecutedAiTrade(proposal);
        executed = true;
        break;
      }
      if (!executed) continue;
    }
  };

  const runtime: UniverseAiExperimentRuntime = {
    mode,
    flags,
    baseTimelines,
    initialTalentRanks,
    allTeamsAi: false,
    skipDefaultAiMarket: true,
    beforeSlot(state, slot, phase) {
      if (phase !== 'regular') return;
      liveState = state;
      refreshPlans(state, slot);
      livingRosterMoves(state, slot);
      refreshPlans(state, slot);
      const fixtures = fixturesBySlot.get(slot) ?? [];
      updateBossMatchups(state, fixtures);
      applyLivingRest(state, slot, fixtures);
      persistStateSnapshot(state);
    },
    afterSlot(state, slot, phase) {
      if (phase !== 'regular') return;
      liveState = state;
      refreshPlans(state, slot);
      livingAfterSlotTrades(state, slot);
      if (hasExecutedTrade) refreshPlans(state, slot);
      // Living trades execute at checkpoints below; the rumor mill runs
      // daily so those deals (and plenty of fizzles) have been whispered
      // about long before they close. Rumor closes share this driver's
      // accounting via the guard + recorder above.
      runProactiveAiTrades(state, slot, {
        onlyOffers: true,
        rumorsOnly: true,
        aiTradeGuard: livingTradeGuard,
        onAiTradeExecuted: recordExecutedAiTrade,
      });
      if (hasExecutedTrade) refreshPlans(state, slot);
      persistStateSnapshot(state);
    },
    gameExperimentFor() {
      return {
        applyToUser: false,
        rotationFor: (request) => {
          const plan = runtime.rotationPlanFor(request.state, request.teamId, request.eligible, request.dayOffset, request.teamHealth);
          if (plan === null) return null;
          return { minuteTargets: plan.minuteTargets, starters: plan.starters };
        },
      };
    },
    trainingPlanFor(request) {
      const plan = plans.get(request.teamId);
      if (plan === undefined) return null;
      const focus = plan.trainingFocus;
      const focusFamily: UniverseRuntimeProgressionPlan['focusFamily'] =
        focus === null ? null : focus === 'playmaking' || focus === 'iq' ? 'iq' : focus;
      return { intensity: plan.trainingIntensity, focusFamily, developmentFocus: plan.developmentPlayerId === request.player.playerId };
    },
    rotationPlanFor(state, teamId, eligible, dayOffset, teamHealth) {
      const plan = plans.get(teamId);
      if (plan === undefined) return null;
      void dayOffset;
      void teamHealth;
      const available = sortedByOverall(eligible);
      if (available.length === 0) return null;
      const slot = state.season.completedRegularSlots + 1;
      const gm = gmOf(state, teamId);
      const replacements = replacementForInjury.get(teamId);
      const replacementIds = new Set(replacements === undefined ? [] : [...replacements.values()]);
      const scorePlayer = (player: UniversePlayer): number => {
        const overall = player.summaryRatings.overallRating;
        const baselineMpg = Math.max(8, minutesBaselineOf(player));
        let weight = baselineMpg;
        const isYoung = player.age <= 23;
        const isProvenVet = player.age >= 28 || (player.age >= 26 && overall >= 78);
        if (plan.timeline === 'all-in-contender') {
          weight *= isProvenVet ? 1.2 : isYoung ? 0.78 : 1;
          if (overall >= 84) weight *= 1.12;
          if (plan.rotationSize <= 8) weight *= isProvenVet ? 1.08 : 0.92;
        } else if (plan.timeline === 'playoff-hopeful') {
          weight *= isProvenVet ? 1.08 : isYoung ? 0.9 : 1;
        } else if (plan.timeline === 'stuck-in-the-middle') {
          weight *= isYoung ? 1.08 : 1;
        } else if (plan.timeline === 'soft-retool') {
          const headroom = Math.max(0, player.potentialOverall - overall);
          weight *= isYoung && overall >= 55 ? 1.42 + headroom * 0.02 : isYoung ? 1.05 : player.age >= 30 ? 0.65 : 1;
        } else {
          const headroom = Math.max(0, player.potentialOverall - overall);
          weight *= isYoung && overall >= 55 ? 1.85 + headroom * 0.03 : isYoung ? 1.08 : player.age >= 29 ? 0.35 : 0.78;
        }
        // Lottery-rookie runway on rebuilding timelines: top-pick rookies
        // get real minutes over replacement vets (ROY lines need runway).
        if (player.isRookie && overall >= 68 && (plan.timeline === 'full-tank' || plan.timeline === 'soft-retool')) {
          weight *= 1.3;
        }
        if (plan.developmentPlayerId === player.playerId) weight *= 1.25;
        if (replacementIds.has(player.playerId)) weight *= 1.35;
        if (gm === 'win-now-desperate') weight *= isProvenVet ? 1.08 : isYoung ? 0.86 : 1;
        if (gm === 'tank-commander' && (plan.timeline === 'full-tank' || plan.timeline === 'soft-retool')) {
          weight *= isYoung ? 1.12 : player.age >= 29 ? 0.8 : 1;
        }
        if (gm === 'analytics-lab') {
          weight *= 1 + (player.detailedRatings.defensiveIq - 60) * 0.002;
        }
        if (gm === 'chaos-gm') {
          const chaosRng = createRng(
            `${state.runSeed}:chaos-rotation:${String(state.seasonYear)}:${teamId}:${String(slot)}:${player.playerId}`,
          );
          weight *= 0.9 + chaosRng.next() * 0.2;
        }
        if (bossOpponentByTeam.has(teamId) && !bossTeams.has(teamId)) {
          if (overall >= 78 || isProvenVet) weight *= 1.12;
          else if (overall >= 70) weight *= 1.04;
        }
        return Math.max(0.5, weight);
      };
      const ranked = available
        .map((player) => ({ player, weight: scorePlayer(player) }))
        .sort(
          (left, right) =>
            right.weight - left.weight ||
            right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
            compareIds(left.player.playerId, right.player.playerId),
        );
      const contenderLike = plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful';
      const teamTopFiveIds = new Set(
        sortedByOverall(state.players.filter((player) => player.teamId === teamId))
          .slice(0, 5)
          .map((player) => player.playerId),
      );
      const availableIds = new Set(available.map((player) => player.playerId));
      const missingKeyPlayer = [...teamTopFiveIds].some((playerId) => !availableIds.has(playerId));
      const baseRotationTarget = Math.min(plan.rotationSize, available.length);
      const rotationTarget = Math.min(
        available.length,
        contenderLike && missingKeyPlayer ? Math.min(12, baseRotationTarget + 1) : baseRotationTarget,
      );
      const specialistSlots = rotationTarget >= 10 ? 2 : 1;
      const coreCount = Math.max(5, Math.min(rotationTarget - specialistSlots, ranked.length));
      const selected = ranked.slice(0, Math.max(1, coreCount));
      const selectedIds = new Set(selected.map((entry) => entry.player.playerId));
      const benchRolesCovered = new Set(selected.slice(5).map((entry) => classifyUniversePlayerRole(entry.player)));
      const specialists = specialistCandidatesFor(available.filter((player) => !selectedIds.has(player.playerId))).sort((left, right) => {
        const leftNew = benchRolesCovered.has(classifyUniversePlayerRole(left.player)) ? 0 : 1;
        const rightNew = benchRolesCovered.has(classifyUniversePlayerRole(right.player)) ? 0 : 1;
        if (leftNew !== rightNew) return rightNew - leftNew;
        return (
          right.score + right.player.summaryRatings.overallRating * 0.12 - (left.score + left.player.summaryRatings.overallRating * 0.12) ||
          compareIds(left.player.playerId, right.player.playerId)
        );
      });
      const usedSpecialistKinds = new Set<SpecialistKind>();
      for (const candidate of specialists) {
        if (selected.length >= rotationTarget) break;
        if (usedSpecialistKinds.has(candidate.kind)) continue;
        if (selected.some((entry) => entry.player.playerId === candidate.player.playerId)) continue;
        const baseEntry = ranked.find((entry) => entry.player.playerId === candidate.player.playerId);
        usedSpecialistKinds.add(candidate.kind);
        benchRolesCovered.add(classifyUniversePlayerRole(candidate.player));
        selected.push({ player: candidate.player, weight: Math.max(baseEntry?.weight ?? 16, 16 + (candidate.score - 50) * 0.3) });
        selectedIds.add(candidate.player.playerId);
      }
      if (missingKeyPlayer && contenderLike && selected.length < 12) {
        const youngFill = ranked.find(
          (entry) => !selectedIds.has(entry.player.playerId) && entry.player.age <= 24 && entry.player.summaryRatings.overallRating >= 55,
        );
        if (youngFill !== undefined) {
          selected.push(youngFill);
          selectedIds.add(youngFill.player.playerId);
        }
      }
      for (const entry of ranked) {
        if (selected.length >= rotationTarget) break;
        if (selectedIds.has(entry.player.playerId)) continue;
        selected.push(entry);
        selectedIds.add(entry.player.playerId);
      }
      // Keep specialist bench roles: swap redundant bench archetypes for
      // uncovered roles from outside the rotation without cutting minutes.
      if (selected.length >= 10) {
        for (let swap = 0; swap < 2; swap += 1) {
          const benchEntries = selected.slice(5);
          const roleCounts = new Map<UniversePlayerRole, number>();
          for (const entry of benchEntries) {
            const role = classifyUniversePlayerRole(entry.player);
            roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
          }
          if (roleCounts.size >= 4) break;
          const incoming = ranked.find((entry) => {
            if (selectedIds.has(entry.player.playerId)) return false;
            const role = classifyUniversePlayerRole(entry.player);
            return (roleCounts.get(role) ?? 0) === 0;
          });
          if (incoming === undefined) break;
          let swapIndex = -1;
          let swapWeight = Number.POSITIVE_INFINITY;
          for (let index = 5; index < selected.length; index += 1) {
            const entry = selected[index];
            if (entry === undefined) continue;
            if (plan.developmentPlayerId === entry.player.playerId) continue;
            if (replacementIds.has(entry.player.playerId)) continue;
            const role = classifyUniversePlayerRole(entry.player);
            if ((roleCounts.get(role) ?? 0) <= 1) continue;
            if (entry.weight < swapWeight) {
              swapWeight = entry.weight;
              swapIndex = index;
            }
          }
          if (swapIndex < 0) break;
          const outgoing = selected[swapIndex];
          if (outgoing === undefined) break;
          selectedIds.delete(outgoing.player.playerId);
          selected[swapIndex] = { player: incoming.player, weight: Math.max(incoming.weight, outgoing.weight) };
          selectedIds.add(incoming.player.playerId);
        }
      }
      while (selected.length < Math.min(5, available.length)) {
        const next = ranked[selected.length];
        if (next === undefined) break;
        selected.push(next);
      }
      const weights = selected.map((entry) => entry.weight);
      const cap = Math.max(38, Math.min(44, Math.ceil(Math.max(...weights))));
      const rawAllocation = allocateMinutes(weights, 240, cap);
      // Same concentration curve as user/auto rotations: timeline weights
      // alone leave starters at ~28 MPG actuals (flat 11-man spread).
      // Rebuild Rush challenge states opt out (authored scenario balance).
      const allocation =
        state.challenge === undefined
          ? concentrateAutoMinutes(
              rawAllocation,
              selected.map((entry) => entry.player),
              state.phase === 'playoffs' ? 'playoffs' : 'regular-season',
            )
          : rawAllocation;
      ensurePositiveMinutes(allocation);
      const contenderLoad = plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful';
      if (contenderLoad) {
        const caps = selected.map((entry) => {
          // Superstar leash: contender caps are ceilings near each player's
          // proven historical workload, never cuts several minutes below it.
          // (The previous age bands capped every 30+ veteran at 33 and every
          // 33+ veteran at 30, silently erasing scoring-title races.)
          const age = entry.player.age;
          const base = minutesBaselineOf(entry.player);
          if (age >= 33) return clamp(Math.round(base - 2), 26, 34);
          if (age >= 30) return clamp(Math.round(base), 28, 36);
          if (age >= 28) return clamp(Math.round(base + 1), 30, 37);
          return 38;
        });
        let excess = 0;
        for (let index = 0; index < allocation.length; index += 1) {
          const limit = caps[index] ?? 38;
          const current = allocation[index] ?? 0;
          if (current > limit) {
            excess += current - limit;
            allocation[index] = limit;
          }
        }
        let guard = 0;
        while (excess > 0 && guard < 2000) {
          let progressed = false;
          for (let index = 0; index < allocation.length && excess > 0; index += 1) {
            const limit = caps[index] ?? 38;
            const current = allocation[index] ?? 0;
            if (current < limit) {
              allocation[index] = current + 1;
              excess -= 1;
              progressed = true;
            }
          }
          if (!progressed) break;
          guard += 1;
        }
        let index = 0;
        while (excess > 0 && allocation.length > 0 && guard < 4000) {
          const slotIndex = index % allocation.length;
          const current = allocation[slotIndex] ?? 0;
          if (current < 44) {
            allocation[slotIndex] = current + 1;
            excess -= 1;
          }
          index += 1;
          guard += 1;
        }
        // Starter baseline floors: proportional allocation over a deep
        // contender rotation scales proven 34-37 MPG starters down toward
        // 30 (their historical MPGs were recorded in injury-hit contexts
        // and sum to far more than 240). Real coaches keep the top five at
        // their proven workloads and let the bench absorb the difference.
        const donorOrder = selected
          .map((entry, i) => ({ i, weight: entry.weight }))
          .filter((entry) => entry.i >= 5)
          .sort((a, b) => a.weight - b.weight)
          .map((entry) => entry.i);
        for (let topIndex = 0; topIndex < Math.min(5, allocation.length); topIndex += 1) {
          const entry = selected[topIndex];
          if (entry === undefined) continue;
          const floor = Math.min(caps[topIndex] ?? 38, clamp(Math.round(minutesBaselineOf(entry.player)), 12, 38));
          let deficit = floor - (allocation[topIndex] ?? 0);
          for (const donorIndex of donorOrder) {
            if (deficit <= 0) break;
            const donorCurrent = allocation[donorIndex] ?? 0;
            const take = Math.min(deficit, Math.max(0, donorCurrent - 10));
            if (take <= 0) continue;
            allocation[donorIndex] = donorCurrent - take;
            allocation[topIndex] = (allocation[topIndex] ?? 0) + take;
            deficit -= take;
          }
        }
      }
      const minuteTargets: Record<string, number> = {};
      const selectedPlayers: UniversePlayer[] = [];
      selected.forEach((entry, index) => {
        const minutes = allocation[index] ?? 1;
        minuteTargets[entry.player.playerId] = minutes;
        selectedPlayers.push(entry.player);
      });
      const rankedByMinutes = [...selectedPlayers].sort(
        (left, right) =>
          (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
      const starters = pickStarters(rankedByMinutes).slice(0, 5);
      return { starters, selected: selectedPlayers, minuteTargets };
    },
    trainingIntensityFor(teamId) {
      return plans.get(teamId)?.trainingIntensity ?? null;
    },
    injuryRiskScaleFor(teamId) {
      const plan = plans.get(teamId);
      if (plan === undefined) return null;
      return plan.timeline === 'all-in-contender' || plan.timeline === 'playoff-hopeful' ? 0.74 : null;
    },
    teamPlanFor(teamId) {
      return plans.get(teamId) ?? null;
    },
    snapshot(state) {
      return buildSnapshot(state ?? initialState);
    },
  };

  return runtime;
}
