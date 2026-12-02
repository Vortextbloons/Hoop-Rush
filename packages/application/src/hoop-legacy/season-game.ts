import {
  HOOP_LEGACY_APPROACHES,
  HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
  fullCourtTeamHealthSchema,
  franchiseIdSchema,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  HOOP_LEGACY_SEASON_SCHEMA_VERSION,
  canonicalJson,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyPregameDecisionSchema,
  hoopLegacyScheduledFixtureSchema,
  hoopLegacySeasonCheckpointSchema,
  idSchema,
  seasonDigestHex,
  type FullCourtHealthProfileSet,
  type HoopLegacyAppliedApproach,
  type HoopLegacyCareer,
  type HoopLegacyCareerRole,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPregameDecision,
  type HoopLegacyScheduledFixture,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacyTeamHealthMap,
  type HoopLegacyUniverse,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_PREGAME_APPROACH_OPTIONS,
  hoopLegacyIsMeaningfulPlayoffGame,
  hoopLegacyIsMeaningfulRegularGame,
  hoopLegacyPlayoffDayOffset,
  hoopLegacyPlayoffFutureGameDays,
  hoopLegacyPlayoffGameSeed,
  HOOP_LEGACY_POSTSEASON_MAX_GAMES,
  HOOP_LEGACY_POSTSEASON_START_DAY,
  HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS,
  hoopLegacyRebaseCarriedSeasonHealth,
  hoopLegacyRebaseRegularSeasonHealth,
  hoopLegacyRegularSeasonDayOffset,
  type HoopLegacyAnyHealthOutcome,
  type HoopLegacyFixtureInput,
  type HoopLegacyFixtureResult,
  type HoopLegacyPlayoffFixture,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_FORFEIT_POINTS,
  buildHoopLegacyFixtureSimulationRequest,
  hoopLegacyInjuryFacts,
} from './game.ts';
import type {
  HoopLegacyFixtureSimulationRequest,
  HoopLegacyPlayoffFixtureSimulationRequest,
} from './ports.ts';

interface ControlledPlacement {
  readonly playerId: PlayerId;
  readonly franchiseId: string;
  readonly role: HoopLegacyCareerRole;
}

export function hoopLegacyControlledPlacement(
  universe: HoopLegacyUniverse,
): ControlledPlacement | null {
  const career: HoopLegacyCareer | null = universe.career ?? null;
  if (career === null || career.status !== 'active' || career.placement === null) return null;
  if (career.role === null) return null;
  return {
    playerId: career.controlledPlayerId,
    franchiseId: career.placement.franchiseId,
    role: career.role,
  };
}

/** Stable hydration key for the season worker: everything a fixture derives from. */
export function hoopLegacySeasonDigest(universe: HoopLegacyUniverse): string {
  return seasonDigestHex(
    canonicalJson({
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      seed: universe.seed,
      pinnedRoster: universe.pinnedRoster,
      pinnedProfile: universe.pinnedProfile,
      league: universe.league ?? null,
      career: universe.career ?? null,
    }),
  );
}

export function hoopLegacyInitialSeasonCheckpoint(
  universe: Pick<HoopLegacyUniverse, 'universeId' | 'seasonKey'>,
  updatedAtIso: string,
  health?: HoopLegacyTeamHealthMap,
): HoopLegacySeasonCheckpoint {
  return hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SCHEMA_VERSION,
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    stage: 'regular-season',
    pendingDecision: null,
    playoffGamesPlayed: 0,
    championFranchiseId: null,
    runnerUpFranchiseId: null,
    summaryId: null,
    completedAtIso: null,
    updatedAtIso,
    ...(health === undefined ? {} : { health }),
  });
}

export function hoopLegacySeasonStageOf(
  universe: Pick<HoopLegacyUniverse, 'nextFixtureIndex' | 'fixtures'>,
  checkpoint: HoopLegacySeasonCheckpoint | null,
): HoopLegacySeasonCheckpoint['stage'] {
  if (checkpoint !== null) return checkpoint.stage;
  return universe.nextFixtureIndex >= universe.fixtures.length ? 'postseason' : 'regular-season';
}

export function hoopLegacyControlledGameNumber(
  universe: Pick<HoopLegacyUniverse, 'fixtures'>,
  franchiseId: string,
  scheduleOrder: number,
): number | null {
  const fixture = universe.fixtures[scheduleOrder];
  if (fixture === undefined) return null;
  if (fixture.homeFranchiseId !== franchiseId && fixture.awayFranchiseId !== franchiseId) {
    return null;
  }
  let gameNumber = 0;
  for (let index = 0; index <= scheduleOrder; index += 1) {
    const candidate = universe.fixtures[index];
    if (candidate === undefined) break;
    if (candidate.homeFranchiseId === franchiseId || candidate.awayFranchiseId === franchiseId) {
      gameNumber += 1;
    }
  }
  return gameNumber;
}

export function hoopLegacyDecisionIdOf(input: {
  readonly universeId: string;
  readonly seasonKey: string;
  readonly fixtureId: string;
}): string {
  return idSchema.parse(
    `hl-decision-${seasonDigestHex(
      `hoop-legacy-decision-v1\u0000${input.universeId}\u0000${input.seasonKey}\u0000${input.fixtureId}`,
    )}`,
  );
}

/**
 * Resolves the pregame decision for one regular-season fixture. The controlled
 * athlete's appearance number owns the sparse meaningful-game policy, so the
 * same cursor and career always produce the same decision identity.
 */
export function hoopLegacyPregameDecisionFor(
  universe: HoopLegacyUniverse,
  fixture: HoopLegacyScheduledFixture,
  createdAtIso: string,
): HoopLegacyPregameDecision | null {
  const controlled = hoopLegacyControlledPlacement(universe);
  if (controlled === null) return null;
  const gameNumber = hoopLegacyControlledGameNumber(
    universe,
    controlled.franchiseId,
    fixture.scheduleOrder,
  );
  if (gameNumber === null || !hoopLegacyIsMeaningfulRegularGame(gameNumber)) return null;
  const side =
    fixture.homeFranchiseId === controlled.franchiseId
      ? 'home'
      : fixture.awayFranchiseId === controlled.franchiseId
        ? 'away'
        : null;
  if (side === null) return null;
  return hoopLegacyPregameDecisionSchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SCHEMA_VERSION,
    decisionId: hoopLegacyDecisionIdOf({
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      fixtureId: fixture.fixtureId,
    }),
    kind: 'pregame-approach',
    phase: 'regular-season',
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    fixtureId: fixture.fixtureId,
    homeFranchiseId: fixture.homeFranchiseId,
    awayFranchiseId: fixture.awayFranchiseId,
    scheduleOrder: fixture.scheduleOrder,
    round: null,
    seriesSlot: null,
    gameOrdinal: null,
    franchiseId: controlled.franchiseId,
    opponentFranchiseId: side === 'home' ? fixture.awayFranchiseId : fixture.homeFranchiseId,
    side,
    playerId: controlled.playerId,
    role: controlled.role,
    options: [...HOOP_LEGACY_APPROACHES],
    createdAtIso,
  });
}

/** Resolves the pregame decision for the next postseason game, when meaningful. */
export function hoopLegacyPlayoffPregameDecisionFor(input: {
  readonly universe: HoopLegacyUniverse;
  readonly plan: HoopLegacyPlayoffFixture;
  readonly createdAtIso: string;
}): HoopLegacyPregameDecision | null {
  const controlled = hoopLegacyControlledPlacement(input.universe);
  if (controlled === null) return null;
  const { plan, universe } = input;
  if (!hoopLegacyIsMeaningfulPlayoffGame(plan.gameOrdinal)) return null;
  const side =
    plan.homeTeamId === controlled.franchiseId
      ? 'home'
      : plan.awayTeamId === controlled.franchiseId
        ? 'away'
        : null;
  if (side === null) return null;
  return hoopLegacyPregameDecisionSchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SCHEMA_VERSION,
    decisionId: hoopLegacyDecisionIdOf({
      universeId: universe.universeId,
      seasonKey: universe.seasonKey,
      fixtureId: plan.gameId,
    }),
    kind: 'pregame-approach',
    phase: 'postseason',
    universeId: universe.universeId,
    seasonKey: universe.seasonKey,
    fixtureId: plan.gameId,
    homeFranchiseId: plan.homeTeamId,
    awayFranchiseId: plan.awayTeamId,
    scheduleOrder: null,
    round: plan.round,
    seriesSlot: plan.seriesSlot,
    gameOrdinal: plan.gameOrdinal,
    franchiseId: controlled.franchiseId,
    opponentFranchiseId: side === 'home' ? plan.awayTeamId : plan.homeTeamId,
    side,
    playerId: controlled.playerId,
    role: controlled.role,
    options: [...HOOP_LEGACY_PREGAME_APPROACH_OPTIONS],
    createdAtIso: input.createdAtIso,
  });
}

function withControlledApproach(
  input: HoopLegacyFixtureInput,
  universe: HoopLegacyUniverse,
  approach: HoopLegacyPregameDecision['options'][number] | null,
): HoopLegacyFixtureInput {
  if (approach === null) return input;
  const controlled = hoopLegacyControlledPlacement(universe);
  if (controlled === null) throw new Error('hoop legacy: the pregame choice lost its career');
  const athlete = {
    playerId: controlled.playerId,
    approach,
    role: controlled.role,
  } as const;
  if (input.home.teamId === controlled.franchiseId) {
    return { ...input, home: { ...input.home, controlledAthlete: athlete } };
  }
  if (input.away.teamId === controlled.franchiseId) {
    return { ...input, away: { ...input.away, controlledAthlete: athlete } };
  }
  throw new Error('hoop legacy: the controlled franchise is not in the chosen fixture');
}

/** Builds the one request both batch and watched regular-season paths consume. */
export function buildHoopLegacySeasonFixtureRequest(input: {
  readonly universe: HoopLegacyUniverse;
  readonly fixture: HoopLegacyScheduledFixture;
  readonly approach?: HoopLegacyPregameDecision['options'][number] | null;
  readonly health?: HoopLegacyTeamHealthMap;
  readonly injuryProfiles?: FullCourtHealthProfileSet;
}): HoopLegacyFixtureSimulationRequest {
  const base = buildHoopLegacyFixtureSimulationRequest({
    universe: input.universe,
    fixture: input.fixture,
    ...(input.health === undefined ? {} : { health: input.health }),
    ...(input.injuryProfiles === undefined ? {} : { injuryProfiles: input.injuryProfiles }),
  });
  return {
    ...base,
    input: withControlledApproach(base.input, input.universe, input.approach ?? null),
  };
}

function lastRegularScheduleOrder(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): number | null {
  let lastOrder: number | null = null;
  for (const [order, fixture] of universe.fixtures.entries()) {
    if (fixture.homeFranchiseId === franchiseId || fixture.awayFranchiseId === franchiseId) {
      lastOrder = order;
    }
  }
  return lastOrder;
}

function healthForPlayoffFixture(input: {
  readonly universe: HoopLegacyUniverse;
  readonly plan: HoopLegacyPlayoffFixture;
  readonly dayOffset: number;
  readonly health: HoopLegacyTeamHealthMap;
  readonly previousPlayoffGames: readonly HoopLegacyPlayoffGameFacts[];
}): HoopLegacyTeamHealthMap {
  const { universe, plan, dayOffset, health, previousPlayoffGames } = input;
  const seasonNumber = universe.seasonNumber ?? 1;
  const legacySeasonBase =
    (seasonNumber - 1) * (HOOP_LEGACY_SEASON_FIXTURE_COUNT + HOOP_LEGACY_POSTSEASON_MAX_GAMES);
  const currentDayByLegacyDay = new Map(
    previousPlayoffGames.map((game) => [
      game.dayOffset,
      hoopLegacyPlayoffDayOffset(seasonNumber, game.round, game.gameOrdinal),
    ]),
  );
  const latestGameByTeam = new Map<string, HoopLegacyPlayoffGameFacts>();
  for (const game of previousPlayoffGames) {
    latestGameByTeam.set(game.homeFranchiseId, game);
    latestGameByTeam.set(game.awayFranchiseId, game);
  }
  const upcomingFor = (franchiseId: string, source: HoopLegacyPlayoffGameFacts): number[] =>
    franchiseId === plan.homeTeamId || franchiseId === plan.awayTeamId
      ? hoopLegacyPlayoffFutureGameDays(seasonNumber, plan.round, plan.gameOrdinal)
      : hoopLegacyPlayoffFutureGameDays(seasonNumber, source.round, source.gameOrdinal);
  const projectReturnDay = (futureDays: readonly number[], gamesMissed: number): number => {
    if (gamesMissed <= 0) return dayOffset;
    const missedThrough = futureDays[gamesMissed - 1];
    if (missedThrough !== undefined) return missedThrough + 1;
    const lastKnown = futureDays.at(-1) ?? dayOffset;
    return (
      lastKnown + (gamesMissed - futureDays.length) * HOOP_LEGACY_PLAYOFF_GAME_SPACING_DAYS + 1
    );
  };
  const latestInjuryFor = (franchiseId: string, playerId: string) => {
    let latest: { readonly index: number; readonly gamesMissed: number } | undefined;
    previousPlayoffGames.forEach((game, index) => {
      for (const injury of game.injuries) {
        if (injury.teamId === franchiseId && injury.playerId === playerId) {
          latest = { index, gamesMissed: injury.gamesMissed };
        }
      }
    });
    return latest;
  };

  const normalized: HoopLegacyTeamHealthMap = {};
  for (const [franchiseId, snapshot] of Object.entries(health)) {
    const source = latestGameByTeam.get(franchiseId);
    if (source === undefined) {
      const lastOrder = lastRegularScheduleOrder(universe, franchiseId);
      const rebased =
        lastOrder === null
          ? hoopLegacyRebaseCarriedSeasonHealth(snapshot, seasonNumber)
          : hoopLegacyRebaseRegularSeasonHealth(snapshot, seasonNumber, lastOrder);
      if (rebased !== null) normalized[franchiseIdSchema.parse(franchiseId)] = rebased;
      continue;
    }

    const mappedThroughDay = hoopLegacyPlayoffDayOffset(
      seasonNumber,
      source.round,
      source.gameOrdinal,
    );
    if (snapshot.throughDay === mappedThroughDay || snapshot.throughDay !== source.dayOffset) {
      normalized[franchiseIdSchema.parse(franchiseId)] = snapshot;
      continue;
    }

    const players = Object.fromEntries(
      Object.entries(snapshot.players).map(([playerId, player]) => {
        const recentLoads = player.recentLoads?.map((load) => {
          const playoffDay = currentDayByLegacyDay.get(load.day);
          if (playoffDay !== undefined) return { ...load, day: playoffDay };
          const regularOrder = load.day - legacySeasonBase;
          if (regularOrder >= 0 && regularOrder < HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
            return {
              ...load,
              day: hoopLegacyRegularSeasonDayOffset(seasonNumber, regularOrder),
            };
          }
          return { ...load, day: mappedThroughDay };
        });

        let availableFromDay = player.availableFromDay;
        if (availableFromDay !== null) {
          const relativeDay = availableFromDay - legacySeasonBase;
          if (relativeDay > 0 && relativeDay <= HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
            availableFromDay = hoopLegacyRegularSeasonDayOffset(seasonNumber, relativeDay - 1) + 1;
          } else if (availableFromDay > source.dayOffset) {
            const injury = latestInjuryFor(franchiseId, playerId);
            if (injury === undefined) {
              availableFromDay = mappedThroughDay + (availableFromDay - source.dayOffset) + 1;
            } else {
              const gamesAfterInjury = previousPlayoffGames
                .slice(injury.index + 1)
                .filter(
                  (game) =>
                    game.homeFranchiseId === franchiseId || game.awayFranchiseId === franchiseId,
                ).length;
              const remainingGames = injury.gamesMissed - gamesAfterInjury;
              availableFromDay = projectReturnDay(upcomingFor(franchiseId, source), remainingGames);
            }
          } else if (relativeDay > HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
            availableFromDay =
              legacySeasonBase +
              HOOP_LEGACY_POSTSEASON_START_DAY +
              relativeDay -
              HOOP_LEGACY_SEASON_FIXTURE_COUNT;
          }
        }
        return [
          playerId,
          {
            ...player,
            ...(recentLoads === undefined ? {} : { recentLoads }),
            availableFromDay,
          },
        ];
      }),
    );
    normalized[franchiseIdSchema.parse(franchiseId)] = fullCourtTeamHealthSchema.parse({
      ...snapshot,
      throughDay: mappedThroughDay,
      players,
    });
  }
  return normalized;
}

/**
 * Playoff fixtures reuse the regular fixture builder for roster, career role,
 * and profile resolution, then swap in the shared playoff seed and identity.
 */
export function buildHoopLegacyPlayoffFixtureRequest(input: {
  readonly universe: HoopLegacyUniverse;
  readonly plan: HoopLegacyPlayoffFixture;
  readonly approach?: HoopLegacyPregameDecision['options'][number] | null;
  /** Zero-based index through the postseason. Defaults to the opener. */
  readonly playoffGameIndex?: number;
  readonly health?: HoopLegacyTeamHealthMap;
  /** Committed playoff facts let old health rows be rebased to series dates. */
  readonly previousPlayoffGames?: readonly HoopLegacyPlayoffGameFacts[];
  readonly injuryProfiles?: FullCourtHealthProfileSet;
}): HoopLegacyPlayoffFixtureSimulationRequest {
  const { plan, universe } = input;
  const playoffGameIndex = input.playoffGameIndex ?? 0;
  const scheduleOrder = (plan.round - 1) * 28 + plan.seriesSlot * 7 + (plan.gameOrdinal - 1);
  if (scheduleOrder < 0 || scheduleOrder >= HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw new Error('hoop legacy: playoff plan produced an invalid schedule order');
  }
  if (!Number.isSafeInteger(playoffGameIndex) || playoffGameIndex < 0) {
    throw new Error('hoop legacy: playoff game index must be nonnegative');
  }
  const fixture: HoopLegacyScheduledFixture = hoopLegacyScheduledFixtureSchema.parse({
    fixtureId: plan.gameId,
    scheduleOrder,
    homeFranchiseId: plan.homeTeamId,
    awayFranchiseId: plan.awayTeamId,
  });
  const seasonNumber = universe.seasonNumber ?? 1;
  const dayOffset = hoopLegacyPlayoffDayOffset(seasonNumber, plan.round, plan.gameOrdinal);
  const futureGameDays = hoopLegacyPlayoffFutureGameDays(
    seasonNumber,
    plan.round,
    plan.gameOrdinal,
  );
  const base = buildHoopLegacyFixtureSimulationRequest({
    universe,
    fixture,
    ...(input.injuryProfiles === undefined ? {} : { injuryProfiles: input.injuryProfiles }),
  });
  const seeded: HoopLegacyFixtureInput = {
    ...base.input,
    fixtureId: plan.gameId,
    gameNumber: scheduleOrder + 1,
    seed: hoopLegacyPlayoffGameSeed(
      universe.seed,
      plan.round,
      plan.seriesSlot,
      plan.gameOrdinal,
      universe.seasonKey,
    ),
  };
  return {
    universeId: universe.universeId,
    seasonDigest: hoopLegacySeasonDigest(universe),
    universe,
    seasonKey: universe.seasonKey,
    plan,
    fixture,
    input: withControlledApproach(seeded, universe, input.approach ?? null),
    approach: input.approach ?? null,
    playoffGameIndex,
    dayOffset,
    futureGameDays: { home: futureGameDays, away: futureGameDays },
    ...(input.health === undefined
      ? {}
      : {
          health: healthForPlayoffFixture({
            universe,
            plan,
            dayOffset,
            health: input.health,
            previousPlayoffGames: input.previousPlayoffGames ?? [],
          }),
        }),
    ...(input.injuryProfiles === undefined ? {} : { injuryProfiles: input.injuryProfiles }),
  };
}

function playerStatsOf(
  players: HoopLegacyFixtureResult['result']['home']['players'],
): HoopLegacyGameFacts['playerStats']['home'] {
  return players.map((player) => ({
    playerId: player.playerId,
    started: player.startedGame,
    seconds: player.seconds,
    points: player.points,
    rebounds: player.rebounds.total,
    offRebounds: player.rebounds.offensive,
    defRebounds: player.rebounds.defensive,
    assists: player.assists,
    steals: player.steals,
    blocks: player.blocks,
    turnovers: player.turnovers,
    fouls: player.fouls,
    fgm: player.fieldGoals.made,
    fga: player.fieldGoals.attempted,
    tpm: player.threes.made,
    tpa: player.threes.attempted,
    ftm: player.freeThrows.made,
    fta: player.freeThrows.attempted,
  }));
}

/** The honest plan for a game that was forfeited before any approach applied. */
export function hoopLegacyForfeitApproach(
  decision: HoopLegacyPregameDecision,
  approach: HoopLegacyPregameDecision['options'][number],
): HoopLegacyAppliedApproach {
  return {
    playerId: decision.playerId,
    approach,
    applied: false,
    note: 'unavailable',
    requestedMinutes: decision.role.minutesPerGame,
    assignedOpponentPlayerId: null,
  };
}

export function hoopLegacyAppliedApproachOf(
  simulation: HoopLegacyFixtureResult,
): HoopLegacyAppliedApproach | null {
  const plans = simulation.approaches;
  if (plans === undefined) return null;
  const plan = plans.home ?? plans.away;
  if (plan === null) return null;
  return {
    playerId: plan.playerId,
    approach: plan.approach,
    applied: plan.applied,
    note: plan.note,
    requestedMinutes: plan.requestedMinutes,
    assignedOpponentPlayerId: plan.assignedOpponentPlayerId ?? null,
  };
}

function playedPlayoffFacts(
  request: HoopLegacyPlayoffFixtureSimulationRequest,
  simulation: Extract<HoopLegacyAnyHealthOutcome, { kind: 'played' }>,
): HoopLegacyPlayoffGameFacts {
  const { plan, input, seasonKey } = request;
  const result = simulation.result;
  if (
    simulation.fixtureId !== plan.gameId ||
    input.fixtureId !== plan.gameId ||
    result.home.teamId !== plan.homeTeamId ||
    result.away.teamId !== plan.awayTeamId
  ) {
    throw new Error('hoop legacy: worker result does not match the requested playoff game');
  }
  const periodsMatch =
    result.periodScores.home.length === result.periodScores.away.length &&
    result.periodScores.home.length === 4 + result.overtimePeriods;
  if (!periodsMatch) {
    throw new Error('hoop legacy: playoff result has inconsistent period accounting');
  }
  return hoopLegacyPlayoffGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
    gameId: plan.gameId,
    seasonKey,
    round: plan.round,
    seriesSlot: plan.seriesSlot,
    gameOrdinal: plan.gameOrdinal,
    homeFranchiseId: plan.homeTeamId,
    awayFranchiseId: plan.awayTeamId,
    winnerFranchiseId: result.winner === 'home' ? plan.homeTeamId : plan.awayTeamId,
    homePoints: result.home.box.points,
    awayPoints: result.away.box.points,
    overtimePeriods: result.overtimePeriods,
    dayOffset: request.dayOffset,
    outcome: 'played',
    forfeitFranchiseIds: [],
    health: simulation.health,
    injuries: hoopLegacyInjuryFacts(simulation.injuries),
    teamStats: {
      home: {
        franchiseId: plan.homeTeamId,
        points: result.home.box.points,
        possessions: result.home.box.possessions,
        periods: [...result.periodScores.home],
      },
      away: {
        franchiseId: plan.awayTeamId,
        points: result.away.box.points,
        possessions: result.away.box.possessions,
        periods: [...result.periodScores.away],
      },
    },
    playerStats: {
      home: playerStatsOf(result.home.players),
      away: playerStatsOf(result.away.players),
    },
    approach: hoopLegacyAppliedApproachOf(simulation),
  });
}

function forfeitPlayoffFacts(
  request: HoopLegacyPlayoffFixtureSimulationRequest,
  outcome: Extract<HoopLegacyAnyHealthOutcome, { kind: 'forfeit' }>,
): HoopLegacyPlayoffGameFacts {
  const { plan, seasonKey } = request;
  if (outcome.fixtureId !== plan.gameId) {
    throw new Error('hoop legacy: playoff forfeit does not match the requested game');
  }
  const winner = outcome.winner ?? 'home';
  const homePoints = winner === 'home' ? HOOP_LEGACY_FORFEIT_POINTS : 0;
  const awayPoints = winner === 'away' ? HOOP_LEGACY_FORFEIT_POINTS : 0;
  return hoopLegacyPlayoffGameFactsSchema.parse({
    factsVersion: HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
    gameId: plan.gameId,
    seasonKey,
    round: plan.round,
    seriesSlot: plan.seriesSlot,
    gameOrdinal: plan.gameOrdinal,
    homeFranchiseId: plan.homeTeamId,
    awayFranchiseId: plan.awayTeamId,
    winnerFranchiseId: winner === 'home' ? plan.homeTeamId : plan.awayTeamId,
    homePoints,
    awayPoints,
    overtimePeriods: 0,
    dayOffset: request.dayOffset,
    outcome: 'forfeit',
    forfeitFranchiseIds: outcome.sides.map((side) =>
      franchiseIdSchema.parse(side === 'home' ? plan.homeTeamId : plan.awayTeamId),
    ),
    health: outcome.health,
    injuries: [],
    teamStats: {
      home: {
        franchiseId: plan.homeTeamId,
        points: homePoints,
        possessions: 0,
        periods: [homePoints, 0, 0, 0],
      },
      away: {
        franchiseId: plan.awayTeamId,
        points: awayPoints,
        possessions: 0,
        periods: [awayPoints, 0, 0, 0],
      },
    },
    playerStats: { home: [], away: [] },
    approach: null,
  });
}

/** Projects one playoff simulation into the compact durable game facts. */
export function hoopLegacyPlayoffGameFactsFromSimulation(
  request: HoopLegacyPlayoffFixtureSimulationRequest,
  outcome: HoopLegacyAnyHealthOutcome,
): HoopLegacyPlayoffGameFacts {
  return outcome.kind === 'forfeit'
    ? forfeitPlayoffFacts(request, outcome)
    : playedPlayoffFacts(request, outcome);
}
