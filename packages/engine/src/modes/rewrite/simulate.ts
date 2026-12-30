import {
  havocInstanceSeed,
  type EraSimulationProfile,
  type RewriteGameResult,
  type RewriteLeagueTeam,
  type RewritePlayer,
  type RewritePlayoffSeries,
  type RewriteRunState,
  type RewriteScenario,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { EffectsHook } from '../../game/effects.ts';
import {
  PLAYOFF_OPENING_PAIRS,
  advancePlayoffRound,
  openingSeries,
  playoffSeriesFields,
} from '../../league/playoffs.ts';
import type { EngineContext } from '../../sim/kernel.ts';
import { createRng } from '../../sim/rng.ts';
import { checkFullCourtGameResult, runFullCourtGame } from '../full-court/game.ts';
import type { FullCourtGameInput, FullCourtTeamGameInput } from '../full-court/game.ts';
import { rewriteRotationForPlayers } from './coaching.ts';
import {
  clamp,
  computeRewriteStandings,
  ensurePositiveMinutes,
  finishForLostRound,
  overallOf,
  pickStarters,
  playoffHomeTeamId,
  realMinutesPerGame,
  recoverRewriteFatigue,
  rewriteCpuRotation,
  rewriteGameStrain,
  rewriteInjuryProbability,
  rewriteTeamOf,
  round1,
  round2,
  seriesWinner,
  seriesWins,
} from './internal.ts';
import { buildRewriteSchedule, rewritePlayoffDayOffset } from './schedule.ts';
import { rewriteTacticsFor, rewriteUserEffectsFor, type RewriteUserEffects } from './tactics.ts';

export interface RewriteNextUserFixture {
  gameId: string;
  phase: 'regular' | 'playoff';
  slot: number;
  round: number | null;
  seriesId: string | null;
  gameOrdinal: number | null;
  dayOffset: number;
  homeTeamId: string;
  awayTeamId: string;
  opponentTeamId: string;
  opponentName: string;
  opponentAbbreviation: string;
  userHome: boolean;
  label: string;
  seriesSummary: string | null;
}

const ROUND_LABELS: Readonly<Record<number, string>> = {
  1: 'First Round',
  2: 'Conference Semifinals',
  3: 'Conference Finals',
  4: 'NBA Finals',
};

const INJURY_LABELS = [
  'left ankle sprain',
  'right knee soreness',
  'hamstring strain',
  'shoulder contusion',
  'lower back tightness',
  'calf strain',
] as const;

function toSimulationPlayer(player: RewritePlayer): SimulationPlayer {
  return {
    playerId: player.playerId,
    playerVersionId: player.playerVersionId,
    displayName: player.displayName,
    positions: player.positions.playable,
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    ratings: player.detailedRatings,
    tendencies: player.tendencies,
    anchors: player.anchors,
    reconstructedThreePoint: player.reconstructedThreePoint,
    overall: player.summaryRatings.overallRating,
  };
}

function ensureHealth(state: RewriteRunState, scenario: RewriteScenario): void {
  for (const team of scenario.teams) {
    let teamHealth = state.health[team.teamId];
    if (teamHealth === undefined) {
      teamHealth = { teamId: team.teamId, players: {}, trainingLoad: 20 };
      state.health[team.teamId] = teamHealth;
    }
    for (const player of team.roster) {
      if (teamHealth.players[player.playerId] === undefined) {
        teamHealth.players[player.playerId] = {
          playerId: player.playerId,
          fatigue: 0,
          injuryGamesRemaining: 0,
          injuryLabel: null,
          gamesMissed: 0,
          totalMinutes: 0,
          gamesPlayed: 0,
        };
      }
    }
  }
}

interface SelectedSide {
  team: RewriteLeagueTeam;
  selected: RewritePlayer[];
  starters: string[];
  minuteTargets: Record<string, number>;
  injuredAtStart: Set<string>;
  starterOut: boolean;
}

function selectSide(
  state: RewriteRunState,
  scenario: RewriteScenario,
  teamId: string,
  isUser: boolean,
): SelectedSide {
  const team = rewriteTeamOf(scenario, teamId);
  const teamHealth = state.health[teamId];
  if (teamHealth === undefined) throw new Error(`rewrite: missing health for ${teamId}`);
  let starterOut = false;
  if (isUser) {
    const fullPlan = rewriteRotationForPlayers(team.roster, state.coaching);
    starterOut = fullPlan.starters.some(
      (playerId) => (teamHealth.players[playerId]?.injuryGamesRemaining ?? 0) > 0,
    );
  }
  let eligible = team.roster.filter(
    (player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) === 0,
  );
  if (eligible.length < 5) {
    const injured = team.roster
      .filter((player) => !eligible.includes(player))
      .sort(
        (left, right) =>
          overallOf(right) - overallOf(left) ||
          realMinutesPerGame(right) - realMinutesPerGame(left) ||
          (left.playerId < right.playerId ? -1 : 1),
      );
    for (const player of injured) {
      if (eligible.length >= 5) break;
      const health = teamHealth.players[player.playerId];
      if (health !== undefined) {
        health.injuryGamesRemaining = 0;
        health.injuryLabel = null;
      }
      eligible = [...eligible, player];
    }
  }
  const injuredAtStart = new Set(
    team.roster
      .filter((player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
      .map((player) => player.playerId),
  );
  if (isUser) {
    const selection = rewriteRotationForPlayers(eligible, state.coaching);
    const selected = eligible.filter(
      (player) => (selection.minuteTargets[player.playerId] ?? 0) > 0,
    );
    return {
      team,
      selected,
      starters: selection.starters.filter((playerId) =>
        selected.some((p) => p.playerId === playerId),
      ),
      minuteTargets: Object.fromEntries(
        selected.map((player) => [player.playerId, selection.minuteTargets[player.playerId] ?? 0]),
      ),
      injuredAtStart,
      starterOut,
    };
  }
  const { selected, allocation } = rewriteCpuRotation(eligible);
  ensurePositiveMinutes(allocation);
  const minuteTargets: Record<string, number> = {};
  selected.forEach((player, index) => {
    minuteTargets[player.playerId] = allocation[index] ?? 0;
  });
  const rankedByMinutes = [...selected].sort(
    (left, right) =>
      (minuteTargets[right.playerId] ?? 0) - (minuteTargets[left.playerId] ?? 0) ||
      overallOf(right) - overallOf(left) ||
      (left.playerId < right.playerId ? -1 : 1),
  );
  return {
    team,
    selected,
    starters: pickStarters(rankedByMinutes),
    minuteTargets,
    injuredAtStart,
    starterOut,
  };
}

function teamInput(state: RewriteRunState, side: SelectedSide): FullCourtTeamGameInput {
  const teamHealth = state.health[side.team.teamId];
  return {
    teamId: side.team.teamId,
    displayName: side.team.displayName,
    roster: side.selected.map(toSimulationPlayer),
    rotation: {
      startingFive: side.starters,
      minuteTargets: side.minuteTargets,
      substitutionPriority: Object.fromEntries(
        Object.entries(side.minuteTargets).map(([playerId, minutes]) => [playerId, minutes]),
      ),
    },
    availability: side.selected.map((player) => ({
      playerId: player.playerId,
      available: true,
      energy: clamp(1 - (teamHealth?.players[player.playerId]?.fatigue ?? 0) / 100, 0.05, 1),
      staminaRating: player.stamina.rating,
    })),
  };
}

function buildUserHook(userSideIndex: 0 | 1, effects: RewriteUserEffects): EffectsHook {
  return {
    makeAdjustment(facts) {
      let adjustment = 0;
      if (facts.defenseSide === userSideIndex) adjustment += effects.defenseMake;
      if (facts.offenseSide === userSideIndex) adjustment += effects.offenseMake;
      if (
        effects.denyShooterVersion !== null &&
        facts.defenseSide === userSideIndex &&
        facts.shooterVersion === effects.denyShooterVersion
      ) {
        adjustment -= 15_000;
      }
      if (
        effects.developmentShooterVersion !== null &&
        facts.offenseSide === userSideIndex &&
        facts.shooterVersion === effects.developmentShooterVersion
      ) {
        adjustment += 8_000;
      }
      return adjustment;
    },
    turnoverAdjustment(facts) {
      return facts.offenseSide === userSideIndex
        ? effects.offenseTurnover
        : effects.defenseTurnover;
    },
    assistAdjustment(facts) {
      return facts.offenseSide === userSideIndex ? effects.offenseAssist : 0;
    },
    setActiveUnits() {},
    recordStintSeconds() {},
    recordTrip() {},
    halftime() {},
  };
}

interface GameDescriptor {
  gameId: string;
  phase: 'regular' | 'playoff';
  slot: number;
  round: number | null;
  seriesId: string | null;
  gameOrdinal: number | null;
  dayOffset: number;
  homeTeamId: string;
  awayTeamId: string;
}

interface SimulatedGameOutcome {
  result: RewriteGameResult;
  userInjuredPlayerIds: string[];
  userStarterOut: boolean;
  involvesUser: boolean;
}

function recoverBeforeTipoff(
  state: RewriteRunState,
  teamId: string,
  dayOffset: number,
  userTeamId: string,
): number {
  const previous = state.games.findLast(
    (game) => game.homeTeamId === teamId || game.awayTeamId === teamId,
  );
  const gapDays = previous === undefined ? 0 : Math.max(0, dayOffset - previous.dayOffset);
  const recoveryFocus = teamId === userTeamId && state.coaching.trainingFocus === 'recovery';
  for (const health of Object.values(state.health[teamId]?.players ?? {})) {
    health.fatigue = recoverRewriteFatigue(health.fatigue, gapDays, recoveryFocus);
  }
  return gapDays;
}

/**
 * Era profiles carry a pooled decade pace; rescale it to the scenario
 * season's own league pace so a fast season (2017-18) does not inherit the
 * slower early-decade possession environment.
 */
function seasonPaceProfile(
  scenario: RewriteScenario,
  profile: EraSimulationProfile,
): EraSimulationProfile {
  const seasonPace = Math.min(130, Math.max(1e-6, scenario.seasonLeaguePace));
  if (seasonPace === profile.parameters.pace) return profile;
  return {
    ...profile,
    parameters: { ...profile.parameters, pace: seasonPace },
  };
}

function simulateOneGame(
  state: RewriteRunState,
  scenario: RewriteScenario,
  profile: EraSimulationProfile,
  context: EngineContext,
  descriptor: GameDescriptor,
): SimulatedGameOutcome {
  const userTeamId = scenario.teamId;
  const involvesUser = descriptor.homeTeamId === userTeamId || descriptor.awayTeamId === userTeamId;
  const homeSide = selectSide(
    state,
    scenario,
    descriptor.homeTeamId,
    descriptor.homeTeamId === userTeamId,
  );
  const awaySide = selectSide(
    state,
    scenario,
    descriptor.awayTeamId,
    descriptor.awayTeamId === userTeamId,
  );
  const homeGap = recoverBeforeTipoff(
    state,
    descriptor.homeTeamId,
    descriptor.dayOffset,
    userTeamId,
  );
  const awayGap = recoverBeforeTipoff(
    state,
    descriptor.awayTeamId,
    descriptor.dayOffset,
    userTeamId,
  );
  const trainingLoadBefore = state.health[userTeamId]?.trainingLoad ?? 20;

  let homeInput = teamInput(state, homeSide);
  let awayInput = teamInput(state, awaySide);
  let effects: EffectsHook | undefined;
  let userStarterOut = false;
  if (involvesUser) {
    const userSide = descriptor.homeTeamId === userTeamId ? homeSide : awaySide;
    const opponentSide = descriptor.homeTeamId === userTeamId ? awaySide : homeSide;
    userStarterOut = userSide.starterOut;
    const override =
      state.emphasisOverride?.gameId === descriptor.gameId ? state.emphasisOverride.emphasis : null;
    const emphasis = override ?? state.coaching.defaultEmphasis;
    const tactics = rewriteTacticsFor(state.coaching, emphasis);
    const topShooter = [...opponentSide.selected].sort(
      (left, right) =>
        (right.anchors?.pointsPerGame ?? 0) - (left.anchors?.pointsPerGame ?? 0) ||
        right.tendencies.usageRate - left.tendencies.usageRate,
    )[0];
    const developmentPlayer =
      state.coaching.developmentPlayerId === null
        ? undefined
        : userSide.selected.find(
            (player) => player.playerId === state.coaching.developmentPlayerId,
          );
    const userEffects = rewriteUserEffectsFor(
      state.coaching,
      emphasis,
      state.identityFit,
      state.playbookMastery,
      {
        denyShooterVersion: topShooter?.playerVersionId ?? null,
        developmentShooterVersion: developmentPlayer?.playerVersionId ?? null,
      },
    );
    effects = buildUserHook(descriptor.homeTeamId === userTeamId ? 0 : 1, userEffects);
    const userTeamInput: FullCourtTeamGameInput = {
      ...(descriptor.homeTeamId === userTeamId ? homeInput : awayInput),
      tactics,
      ...(state.coaching.trainingFocus === 'shooting' && developmentPlayer !== undefined
        ? { hierarchy: { primaryPlayerId: developmentPlayer.playerId } }
        : {}),
    };
    if (descriptor.homeTeamId === userTeamId) homeInput = userTeamInput;
    else awayInput = userTeamInput;
  }

  const seed: Seed = havocInstanceSeed(state.runSeed, 'rewrite-game-v1', descriptor.gameId);
  const input: FullCourtGameInput = {
    schemaVersion: 1,
    seed,
    gameNumber:
      descriptor.phase === 'regular'
        ? descriptor.slot
        : 100 + (descriptor.round ?? 1) * 10 + (descriptor.gameOrdinal ?? 1),
    dataVersion: profile.dataVersion,
    profile,
    home: homeInput,
    away: awayInput,
  };
  const run = runFullCourtGame(input, context, effects === undefined ? {} : { effects });
  const failures = checkFullCourtGameResult(run.result);
  if (failures.length > 0) {
    throw new Error(`rewrite game ${descriptor.gameId} failed accounting: ${failures.join(', ')}`);
  }
  const makeBox = (sideResult: typeof run.result.home): RewriteGameResult['home'] => ({
    teamId: sideResult.teamId,
    displayName: sideResult.displayName,
    points: sideResult.box.points,
    quarters: [],
    players: sideResult.players.map((line) => ({
      playerId: line.playerId,
      started: line.startedGame,
      seconds: line.seconds,
      points: line.points,
      rebounds: line.rebounds.total,
      offRebounds: line.rebounds.offensive,
      assists: line.assists,
      steals: line.steals,
      blocks: line.blocks,
      turnovers: line.turnovers,
      fouls: line.fouls,
      fgm: line.fieldGoals.made,
      fga: line.fieldGoals.attempted,
      tpm: line.threes.made,
      tpa: line.threes.attempted,
      ftm: line.freeThrows.made,
      fta: line.freeThrows.attempted,
    })),
  });
  const homeBox = makeBox(run.result.home);
  const awayBox = makeBox(run.result.away);
  homeBox.quarters = [...run.result.periodScores.home];
  awayBox.quarters = [...run.result.periodScores.away];
  const result: RewriteGameResult = {
    gameId: descriptor.gameId,
    phase: descriptor.phase,
    slot: descriptor.slot,
    round: descriptor.round,
    seriesId: descriptor.seriesId,
    gameOrdinal: descriptor.gameOrdinal,
    dayOffset: descriptor.dayOffset,
    homeTeamId: descriptor.homeTeamId,
    awayTeamId: descriptor.awayTeamId,
    homePoints: run.result.home.box.points,
    awayPoints: run.result.away.box.points,
    overtimePeriods: run.result.overtimePeriods,
    largestDeficit: run.result.largestDeficit ?? { home: 0, away: 0 },
    home: homeBox,
    away: awayBox,
  };

  const userInjuredPlayerIds = applyPostGameHealth(
    state,
    scenario,
    descriptor,
    [
      { side: homeSide, box: homeBox, gapDays: homeGap },
      { side: awaySide, box: awayBox, gapDays: awayGap },
    ],
    trainingLoadBefore,
  );
  return { result, userInjuredPlayerIds, userStarterOut, involvesUser };
}

function applyPostGameHealth(
  state: RewriteRunState,
  scenario: RewriteScenario,
  descriptor: GameDescriptor,
  sides: ReadonlyArray<{
    side: SelectedSide;
    box: RewriteGameResult['home'];
    gapDays: number;
  }>,
  trainingLoadBefore: number,
): string[] {
  const userInjured: string[] = [];
  const injuryRng = createRng(
    havocInstanceSeed(state.runSeed, 'rewrite-injury-v1', descriptor.gameId),
  );
  for (const { side, box, gapDays } of sides) {
    const teamHealth = state.health[side.team.teamId];
    if (teamHealth === undefined) continue;
    const isUser = side.team.teamId === scenario.teamId;
    const focus = state.coaching.trainingFocus;
    const gainFactor = isUser
      ? (focus === 'conditioning'
          ? 0.88
          : focus === 'recovery'
            ? 0.8
            : focus === 'shooting'
              ? 1.05
              : 1) * (trainingLoadBefore > 70 ? 1 + (trainingLoadBefore - 70) / 100 : 1)
      : 1;
    const minutesByPlayer = new Map(
      box.players.map((player) => [player.playerId, player.seconds / 60]),
    );
    for (const player of side.team.roster) {
      const health = teamHealth.players[player.playerId];
      if (health === undefined) continue;
      const minutes = minutesByPlayer.get(player.playerId) ?? 0;
      const wasInjured = side.injuredAtStart.has(player.playerId);
      const gain = rewriteGameStrain(player, minutes) * gainFactor;
      health.fatigue = round2(clamp(health.fatigue + gain, 0, 100));
      if (minutes > 0) {
        health.gamesPlayed += 1;
        health.totalMinutes = round2(health.totalMinutes + minutes);
      }
      if (wasInjured) {
        health.gamesMissed += 1;
        health.injuryGamesRemaining = Math.max(0, health.injuryGamesRemaining - 1);
        if (health.injuryGamesRemaining === 0) health.injuryLabel = null;
      }
    }
    // Postgame injury rolls for players who carried a load in this game.
    for (const line of box.players) {
      if (line.seconds <= 0) continue;
      const health = teamHealth.players[line.playerId];
      if (health === undefined) continue;
      const player = side.team.roster.find((candidate) => candidate.playerId === line.playerId);
      if (player === undefined) continue;
      const minutes = line.seconds / 60;
      const probability = rewriteInjuryProbability(
        player,
        minutes,
        health.fatigue,
        gapDays,
        isUser && trainingLoadBefore > 70,
      );
      if (!injuryRng.chance(probability)) continue;
      const healthyCount = side.team.roster.filter(
        (player) => (teamHealth.players[player.playerId]?.injuryGamesRemaining ?? 0) === 0,
      ).length;
      if (healthyCount <= 6) continue;
      const roll = injuryRng.next();
      const duration =
        roll < 0.55
          ? injuryRng.nextInt(1, 3)
          : roll < 0.85
            ? injuryRng.nextInt(4, 7)
            : injuryRng.nextInt(8, 16);
      health.injuryGamesRemaining = duration;
      health.injuryLabel =
        INJURY_LABELS[injuryRng.nextInt(0, INJURY_LABELS.length - 1)] ?? 'injury';
      health.fatigue = round2(clamp(health.fatigue + 8, 0, 100));
      if (isUser) userInjured.push(line.playerId);
    }
    if (!isUser) {
      const load = teamHealth.trainingLoad;
      teamHealth.trainingLoad = clamp(load < 30 ? load + 2 : load - 2, 0, 100);
    }
  }
  return userInjured;
}

function applyUserProgression(
  state: RewriteRunState,
  scenario: RewriteScenario,
  outcome: SimulatedGameOutcome,
  playoff: boolean,
): void {
  if (!outcome.involvesUser) return;
  const teamHealth = state.health[scenario.teamId];
  const focus = state.coaching.trainingFocus;
  if (teamHealth !== undefined) {
    const delta =
      focus === 'shooting' ? 7 : focus === 'conditioning' ? -6 : focus === 'film' ? 2 : -10;
    teamHealth.trainingLoad = clamp(Math.round(teamHealth.trainingLoad + delta), 0, 100);
  }
  const identityTarget = state.coaching.systemId === scenario.nativeSystem ? 92 : 88;
  state.identityFit = round1(state.identityFit + (identityTarget - state.identityFit) * 0.06);
  let masteryGain = playoff ? 0.8 : 1.1;
  if (focus === 'film') masteryGain += 0.7;
  if (focus === 'shooting') masteryGain += 0.3;
  if (outcome.userInjuredPlayerIds.length > 0) masteryGain -= 4;
  if (outcome.userStarterOut) masteryGain -= 2;
  state.playbookMastery = round1(clamp(state.playbookMastery + masteryGain, 5, 98));
}

function consumeOverride(state: RewriteRunState, gameId: string): void {
  if (state.emphasisOverride?.gameId === gameId) state.emphasisOverride = null;
}

function seedPlayoffs(state: RewriteRunState, scenario: RewriteScenario): void {
  const standings = computeRewriteStandings(state, scenario);
  // Shared league opening pairings (1v8, 4v5, 3v6, 2v7 per conference),
  // voiced with Rewrite's `r1-e/w<slot>` series ids. Degenerate scenarios
  // with fewer than eight teams in a conference keep the historical
  // partial-bracket behaviour instead of throwing on the missing seed.
  const conferences: Array<readonly { teamId: string; seed: number }[]> = [
    standings.east,
    standings.west,
  ];
  const series =
    standings.east.length >= 8 && standings.west.length >= 8
      ? openingSeries(
          [standings.east, standings.west],
          (slot, high, low) => {
            const prefix = slot < 4 ? 'e' : 'w';
            const localSlot = slot % 4;
            return matchupSeries(`r1-${prefix}${String(localSlot)}`, 1, localSlot, high, low);
          },
          'rewrite playoffs: standings are missing a seed',
        )
      : conferences.flatMap((rows, conference) =>
          PLAYOFF_OPENING_PAIRS.flatMap(([highSeed, lowSeed], slot) => {
            const high = rows[highSeed - 1];
            const low = rows[lowSeed - 1];
            if (high === undefined || low === undefined) return [];
            return [
              matchupSeries(
                `r1-${conference === 0 ? 'e' : 'w'}${String(slot)}`,
                1,
                slot,
                high,
                low,
              ),
            ];
          }),
        );
  const userQualified = series.some(
    (entry) => entry.highTeamId === scenario.teamId || entry.lowTeamId === scenario.teamId,
  );
  state.playoffs = {
    series,
    championTeamId: null,
    userFinish: userQualified ? null : 'missed',
  };
}

function matchupSeries(
  seriesId: string,
  round: number,
  seriesSlot: number,
  first: { teamId: string; seed: number },
  second: { teamId: string; seed: number },
): RewritePlayoffSeries {
  const high = first.seed <= second.seed ? first : second;
  const low = high === first ? second : first;
  return {
    seriesId,
    ...playoffSeriesFields(round, seriesSlot, high, low),
    games: [],
  };
}

function maybeCreateNextRound(state: RewriteRunState, scenario: RewriteScenario): void {
  const winnerOfSeries = (series: RewritePlayoffSeries): string | null =>
    seriesWinner(scenario, series);
  const roundDone = (round: number): boolean => {
    const roundSeries = state.playoffs.series.filter((series) => series.round === round);
    return roundSeries.length > 0 && roundSeries.every((series) => winnerOfSeries(series) !== null);
  };
  const hasRound = (round: number): boolean =>
    state.playoffs.series.some((series) => series.round === round);
  // A team's bracket seed never changes between rounds, so the rows the
  // shared round advancer looks winners up in come from the series played.
  const rows = new Map<string, { teamId: string; seed: number }>();
  for (const series of state.playoffs.series) {
    rows.set(series.highTeamId, { teamId: series.highTeamId, seed: series.highSeed });
    rows.set(series.lowTeamId, { teamId: series.lowTeamId, seed: series.lowSeed });
  }
  const conferenceSeries = (round: number, prefix: 'e' | 'w'): RewritePlayoffSeries[] =>
    state.playoffs.series
      .filter(
        (series) =>
          series.round === round && series.seriesId.startsWith(`r${String(round)}-${prefix}`),
      )
      .sort((left, right) => left.seriesSlot - right.seriesSlot);

  if (roundDone(1) && !hasRound(2)) {
    for (const prefix of ['e', 'w'] as const) {
      const previous = conferenceSeries(1, prefix);
      // Degenerate partial brackets keep the historical no-op.
      if (previous.length < 2 || previous.length % 2 !== 0) continue;
      state.playoffs.series.push(
        ...advancePlayoffRound({
          round: 2,
          previous,
          rows,
          finalsRound: 4,
          winnerOf: winnerOfSeries,
          seriesOf: (round, slot, high, low) =>
            matchupSeries(`r2-${prefix}${String(slot)}`, round, slot, high, low),
        }),
      );
    }
    return;
  }
  if (roundDone(2) && !hasRound(3)) {
    for (const prefix of ['e', 'w'] as const) {
      const previous = conferenceSeries(2, prefix);
      if (previous.length < 2 || previous.length % 2 !== 0) continue;
      state.playoffs.series.push(
        ...advancePlayoffRound({
          round: 3,
          previous,
          rows,
          finalsRound: 4,
          winnerOf: winnerOfSeries,
          seriesOf: (round, slot, high, low) =>
            matchupSeries(`r3-${prefix}${String(slot)}`, round, slot, high, low),
        }),
      );
    }
    return;
  }
  if (roundDone(3) && !hasRound(4)) {
    const byId = new Map(state.playoffs.series.map((series) => [series.seriesId, series]));
    const eastFinal = byId.get('r3-e0');
    const westFinal = byId.get('r3-w0');
    if (eastFinal === undefined || westFinal === undefined) return;
    const eastWinner = winnerOfSeries(eastFinal);
    const westWinner = winnerOfSeries(westFinal);
    if (eastWinner === null || westWinner === null) return;
    // Rewrite's historical Finals home-court rule: better win percentage,
    // then point differential, then points scored (East wins a full tie) —
    // deliberately not the league head-to-head chain.
    const standings = computeRewriteStandings(state, scenario);
    const rowOf = (teamId: string) =>
      [...standings.east, ...standings.west].find((row) => row.teamId === teamId);
    const eastRow = rowOf(eastWinner);
    const westRow = rowOf(westWinner);
    const eastBetter =
      eastRow !== undefined &&
      westRow !== undefined &&
      (eastRow.winPct > westRow.winPct ||
        (eastRow.winPct === westRow.winPct &&
          (eastRow.pointDifferential > westRow.pointDifferential ||
            (eastRow.pointDifferential === westRow.pointDifferential &&
              eastRow.pointsFor >= westRow.pointsFor))));
    const eastSeed = eastRow?.seed ?? rows.get(eastWinner)?.seed ?? 8;
    const westSeed = westRow?.seed ?? rows.get(westWinner)?.seed ?? 8;
    const finalsRows = new Map([
      [eastWinner, { teamId: eastWinner, seed: eastSeed }],
      [westWinner, { teamId: westWinner, seed: westSeed }],
    ]);
    state.playoffs.series.push(
      ...advancePlayoffRound({
        round: 4,
        previous: [eastFinal, westFinal],
        rows: finalsRows,
        finalsRound: 4,
        winnerOf: winnerOfSeries,
        finalsHomeCourtId: () => (eastBetter ? eastWinner : westWinner),
        seriesOf: (round, slot, high, low) => ({
          seriesId: 'r4-f0',
          ...playoffSeriesFields(round, slot, high, low),
          games: [],
        }),
      }),
    );
  }
}
/** Simulates one game in every undecided series. Returns true when a champion is decided. */
function simulatePlayoffStep(
  state: RewriteRunState,
  scenario: RewriteScenario,
  profile: EraSimulationProfile,
  context: EngineContext,
): boolean {
  const active = state.playoffs.series.filter((series) => seriesWinner(scenario, series) === null);
  if (active.length === 0) return state.playoffs.championTeamId !== null;
  for (const series of active) {
    const ordinal = series.games.length + 1;
    if (ordinal > 7) continue;
    const homeTeamId = playoffHomeTeamId(scenario, series, ordinal);
    const awayTeamId = homeTeamId === series.highTeamId ? series.lowTeamId : series.highTeamId;
    const gameId = `rw-${series.seriesId}-g${String(ordinal)}`;
    const outcome = simulateOneGame(state, scenario, profile, context, {
      gameId,
      phase: 'playoff',
      slot: 0,
      round: series.round,
      seriesId: series.seriesId,
      gameOrdinal: ordinal,
      dayOffset: rewritePlayoffDayOffset(series.round, ordinal),
      homeTeamId,
      awayTeamId,
    });
    state.games.push(outcome.result);
    series.games.push({
      gameId,
      gameOrdinal: ordinal,
      homeTeamId,
      awayTeamId,
      dayOffset: outcome.result.dayOffset,
      homePoints: outcome.result.homePoints,
      awayPoints: outcome.result.awayPoints,
      winnerTeamId: outcome.result.homePoints > outcome.result.awayPoints ? homeTeamId : awayTeamId,
    });
    if (outcome.involvesUser) {
      applyUserProgression(state, scenario, outcome, true);
      consumeOverride(state, gameId);
    }
  }
  // User outcome bookkeeping.
  for (const series of state.playoffs.series) {
    if (series.highTeamId !== scenario.teamId && series.lowTeamId !== scenario.teamId) continue;
    const winner = seriesWinner(scenario, series);
    if (winner === null) continue;
    if (winner === scenario.teamId) {
      if (series.round === 4) state.playoffs.userFinish = 'champion';
    } else if (state.playoffs.userFinish === null) {
      state.playoffs.userFinish = finishForLostRound(series.round);
    }
  }
  maybeCreateNextRound(state, scenario);
  const finals = state.playoffs.series.find((series) => series.round === 4);
  if (finals !== undefined) {
    const champion = seriesWinner(scenario, finals);
    if (champion !== null) {
      state.playoffs.championTeamId = champion;
      if (champion === scenario.teamId) state.playoffs.userFinish = 'champion';
      state.status = 'completed';
      state.completedAtIso = state.updatedAtIso;
      return true;
    }
  }
  return false;
}

export function advanceRewriteRegular(
  state: RewriteRunState,
  scenario: RewriteScenario,
  profile: EraSimulationProfile,
  context: EngineContext,
  count: number,
): { state: RewriteRunState; simulatedSlots: number } {
  const next = structuredClone(state);
  ensureHealth(next, scenario);
  const paceProfile = seasonPaceProfile(scenario, profile);
  if (next.status === 'completed') return { state: next, simulatedSlots: 0 };
  const slotsToSimulate = Number.isFinite(count) ? Math.max(0, Math.min(10, Math.floor(count))) : 0;
  if (slotsToSimulate === 0) return { state: next, simulatedSlots: 0 };
  const schedule = buildRewriteSchedule(scenario, next.runSeed);
  const gamesBySlot = new Map<number, typeof schedule.games>();
  for (const game of schedule.games) {
    const list = gamesBySlot.get(game.slot);
    if (list === undefined) gamesBySlot.set(game.slot, [game]);
    else list.push(game);
  }
  let simulatedSlots = 0;
  while (simulatedSlots < slotsToSimulate && next.completedRegularSlots < 82) {
    const slot = next.completedRegularSlots + 1;
    const fixtures = gamesBySlot.get(slot) ?? [];
    for (const fixture of fixtures) {
      const outcome = simulateOneGame(next, scenario, paceProfile, context, {
        gameId: fixture.gameId,
        phase: 'regular',
        slot: fixture.slot,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: fixture.dayOffset,
        homeTeamId: fixture.homeTeamId,
        awayTeamId: fixture.awayTeamId,
      });
      next.games.push(outcome.result);
      if (outcome.involvesUser) {
        applyUserProgression(next, scenario, outcome, false);
        consumeOverride(next, fixture.gameId);
      }
    }
    next.completedRegularSlots = slot;
    simulatedSlots += 1;
  }
  if (next.completedRegularSlots >= 82 && next.playoffs.series.length === 0) {
    seedPlayoffs(next, scenario);
    const userQualified = next.playoffs.series.some(
      (series) => series.highTeamId === scenario.teamId || series.lowTeamId === scenario.teamId,
    );
    if (!userQualified) {
      let guard = 0;
      while (!simulatePlayoffStep(next, scenario, paceProfile, context) && guard < 40) {
        guard += 1;
        if (guard >= 40) break;
      }
    }
  }
  return { state: next, simulatedSlots };
}

export function advanceRewritePlayoffs(
  state: RewriteRunState,
  scenario: RewriteScenario,
  profile: EraSimulationProfile,
  context: EngineContext,
): { state: RewriteRunState } {
  if (state.status === 'completed') return { state };
  const next = structuredClone(state);
  ensureHealth(next, scenario);
  const paceProfile = seasonPaceProfile(scenario, profile);
  if (next.completedRegularSlots < 82) return { state: next };
  if (next.playoffs.series.length === 0) seedPlayoffs(next, scenario);
  if (next.playoffs.championTeamId !== null) {
    next.status = 'completed';
    next.completedAtIso = next.completedAtIso ?? next.updatedAtIso;
    return { state: next };
  }
  const involvedUser = (series: RewriteRunState['playoffs']['series'][number]): boolean =>
    series.highTeamId === scenario.teamId || series.lowTeamId === scenario.teamId;
  const qualified = next.playoffs.series.some(involvedUser);
  if (!qualified && next.playoffs.userFinish === null) next.playoffs.userFinish = 'missed';
  // One call advances the user's next game. When the user is not in a live
  // series (missed the playoffs, eliminated, or waiting for the rest of the
  // bracket to finish a round after winning), keep stepping the league until
  // either the user has a playable series again or a champion is crowned.
  let guard = 0;
  for (;;) {
    const decided = simulatePlayoffStep(next, scenario, paceProfile, context);
    guard += 1;
    if (decided || guard >= 100) break;
    const userLive = next.playoffs.series.some(
      (series) => involvedUser(series) && seriesWinner(scenario, series) === null,
    );
    if (userLive) break;
  }
  void seriesWins;
  return { state: next };
}

export function rewriteNextUserFixture(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteNextUserFixture | null {
  const userTeamId = scenario.teamId;
  if (state.completedRegularSlots < 82) {
    const slot = state.completedRegularSlots + 1;
    const schedule = buildRewriteSchedule(scenario, state.runSeed);
    const fixture = schedule.games.find(
      (game) =>
        game.slot === slot && (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId),
    );
    if (fixture === undefined) return null;
    const userHome = fixture.homeTeamId === userTeamId;
    const opponent = rewriteTeamOf(scenario, userHome ? fixture.awayTeamId : fixture.homeTeamId);
    return {
      gameId: fixture.gameId,
      phase: 'regular',
      slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: fixture.dayOffset,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
      opponentTeamId: opponent.teamId,
      opponentName: opponent.displayName,
      opponentAbbreviation: opponent.abbreviation,
      userHome,
      label: `Game ${String(slot)} · ${userHome ? 'vs' : 'at'} ${opponent.displayName}`,
      seriesSummary: null,
    };
  }
  const series = state.playoffs.series.find(
    (entry) =>
      (entry.highTeamId === userTeamId || entry.lowTeamId === userTeamId) &&
      seriesWinner(scenario, entry) === null,
  );
  if (series === undefined) return null;
  const ordinal = series.games.length + 1;
  const homeTeamId = playoffHomeTeamId(scenario, series, ordinal);
  const awayTeamId = homeTeamId === series.highTeamId ? series.lowTeamId : series.highTeamId;
  const userHome = homeTeamId === userTeamId;
  const opponent = rewriteTeamOf(scenario, userHome ? awayTeamId : homeTeamId);
  const userWins = seriesWins(series, userTeamId);
  const opponentWins = seriesWins(series, opponent.teamId);
  const seriesSummary =
    userWins === opponentWins
      ? `Series tied ${String(userWins)}-${String(opponentWins)}`
      : `${scenario.teamName} ${userWins > opponentWins ? 'lead' : 'trail'} the series ${String(Math.max(userWins, opponentWins))}-${String(Math.min(userWins, opponentWins))}`;
  return {
    gameId: `rw-${series.seriesId}-g${String(ordinal)}`,
    phase: 'playoff',
    slot: 0,
    round: series.round,
    seriesId: series.seriesId,
    gameOrdinal: ordinal,
    dayOffset: rewritePlayoffDayOffset(series.round, ordinal),
    homeTeamId,
    awayTeamId,
    opponentTeamId: opponent.teamId,
    opponentName: opponent.displayName,
    opponentAbbreviation: opponent.abbreviation,
    userHome,
    label: `${ROUND_LABELS[series.round] ?? 'Playoffs'} · Game ${String(ordinal)} · ${userHome ? 'vs' : 'at'} ${opponent.displayName}`,
    seriesSummary,
  };
}
