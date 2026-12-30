import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  NBA_TEAM_COUNT,
  FULL_COURT_HEALTH_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  HAVOC_SEED_DERIVATION_VERSION,
  HAVOC_SEED_ROOT,
  canonicalJson,
  fullCourtSeasonAiCheckpointSchema,
  fullCourtSeasonCheckpointSchema,
  fullCourtSeasonScoreSchema,
  fullCourtTeamHealthSchema,
  fullCourtHealthProfileSetSchema,
  seasonDigestHex,
  seedSchema,
  type FullCourtSeasonCheckpoint,
  type FullCourtSeasonScore,
  type FullCourtSeasonSlotOptions as FullCourtSeasonSlotOptionsContract,
  type FullCourtHealthProfileSet,
  type Seed,
} from '@hoop-rush/data-contracts';
import { NBA_LEAGUE_RULES } from '../../league/nba.ts';
import { validateLeagueSchedule } from '../../league/schedule.ts';
import { ENGINE_VERSION } from '../../sim/constants.ts';
import type { EngineContext } from '../../sim/kernel.ts';
import { withFullCourtCoaching } from './coaching.ts';
import {
  checkFullCourtGameResult,
  FULL_COURT_SEED_VERSION,
  type FullCourtGameInput,
  type FullCourtTeamGameInput,
} from './game.ts';
import {
  runFullCourtGameWithHealth,
  type FullCourtGameHealthOptions,
  type FullCourtGameHealthOutcome,
} from './health.ts';
import { FULL_COURT_INJURY_VERSION } from './injuries.ts';
import type { FullCourtLeagueGame } from './league.ts';
import {
  fullCourtFilmAvailable,
  fullCourtInsuranceAvailable,
  fullCourtPerkHealth,
  withFullCourtPerkTeamEffects,
  type FullCourtPerkEffects,
} from './perks.ts';
import { buildFullCourtGameLineupsFromFacts } from './report.ts';
import {
  fullCourtFutureDaysOf,
  fullCourtRegularSeasonGameInput,
  fullCourtSeasonIndexOf,
  type FullCourtRegularSeason,
} from './regular-season.ts';
import { FULL_COURT_ROTATION_VERSION } from './rotation.ts';
import { fullCourtScoreOutcome } from './score.ts';

export interface FullCourtSeasonLock {
  readonly digest: Seed;
  readonly season: FullCourtRegularSeason;
  readonly injuryProfiles?: FullCourtHealthProfileSet;
}

export type FullCourtSeasonSlotOptions = FullCourtSeasonSlotOptionsContract;

type ResolvedGame = Exclude<FullCourtGameHealthOutcome, { kind: 'rest-conflict' }>;

export type FullCourtSeasonSlotOutcome =
  | { readonly kind: 'season-complete' }
  | {
      readonly kind: 'decision';
      readonly reason: 'rest-conflict' | 'confirm-forfeit';
      readonly fixture: FullCourtLeagueGame;
    }
  | {
      readonly kind: 'simulated';
      readonly checkpoint: FullCourtSeasonCheckpoint;
      readonly scores: readonly FullCourtSeasonScore[];
      readonly userGame: ResolvedGame;
    };

export function frozenCopy<T extends object>(input: T): T {
  const copy = structuredClone(input);
  function freeze(value: unknown): void {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  freeze(copy);
  return copy;
}

export function lockFullCourtRegularSeason(
  input: FullCourtRegularSeason,
  experimentalInjuries?: {
    readonly profiles: FullCourtHealthProfileSet;
    readonly catalogAssetHash: string;
  },
): FullCourtSeasonLock {
  const failures = validateLeagueSchedule(input.games, input.teams, NBA_LEAGUE_RULES);
  if (failures.length > 0) throw new Error(`Invalid Full Court schedule: ${failures.join(', ')}`);
  const gameIds = new Set<string>();
  const lastDay = new Map<string, number>();
  for (const game of [...input.games].sort((left, right) => left.slot - right.slot)) {
    if (gameIds.has(game.gameId)) throw new Error(`Duplicate Full Court fixture ${game.gameId}`);
    gameIds.add(game.gameId);
    for (const teamId of [game.homeTeamId, game.awayTeamId]) {
      if (!Number.isSafeInteger(game.dayOffset) || game.dayOffset <= (lastDay.get(teamId) ?? -1)) {
        throw new Error(`Invalid Full Court game day for ${teamId}`);
      }
      lastDay.set(teamId, game.dayOffset);
    }
  }
  const season = frozenCopy(input);
  let injuryProfiles: FullCourtHealthProfileSet | undefined;
  if (experimentalInjuries !== undefined) {
    const profiles = fullCourtHealthProfileSetSchema.parse(experimentalInjuries.profiles);
    if (experimentalInjuries.catalogAssetHash !== profiles.catalogHash) {
      throw new Error('Full Court injury profiles were generated from a different catalog asset');
    }
    const players: FullCourtHealthProfileSet['players'] = {};
    for (const team of season.teams) {
      for (const { playerVersionId } of team.roster) {
        const profile =
          playerVersionId === undefined ? undefined : profiles.players[playerVersionId];
        if (playerVersionId === undefined || profile === undefined) {
          throw new Error(`Full Court injury profile missing on ${team.teamId}`);
        }
        players[playerVersionId] = profile;
      }
    }
    injuryProfiles = frozenCopy({ ...profiles, players });
  }
  const digest = seedSchema.parse(
    seasonDigestHex(
      canonicalJson({
        schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
        engineVersion: ENGINE_VERSION,
        rotationVersion: FULL_COURT_ROTATION_VERSION,
        seedVersion: FULL_COURT_SEED_VERSION,
        seedDerivationVersion: HAVOC_SEED_DERIVATION_VERSION,
        seedRoot: HAVOC_SEED_ROOT,
        opponentPlanning: 'user-matchup-v1',
        healthVersion: FULL_COURT_HEALTH_VERSION,
        experimentalInjuries:
          injuryProfiles === undefined
            ? null
            : {
                injuryVersion: FULL_COURT_INJURY_VERSION,
                profiles: injuryProfiles,
              },
        season,
      }),
    ),
  );
  return Object.freeze({
    digest,
    season,
    ...(injuryProfiles === undefined ? {} : { injuryProfiles }),
  });
}

export function createFullCourtSeasonCheckpoint(
  lock: FullCourtSeasonLock,
): FullCourtSeasonCheckpoint {
  return {
    schemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
    runId: lock.season.runId,
    lockDigest: lock.digest,
    completedThroughSlot: 0,
    healthByTeam: {},
  };
}

export interface FullCourtAiGameChunk {
  readonly scores: readonly FullCourtSeasonScore[];
  readonly healthByTeam: FullCourtSeasonCheckpoint['healthByTeam'];
}

export type FullCourtUserSlotOutcome =
  | { readonly kind: 'season-complete' }
  | {
      readonly kind: 'decision';
      readonly reason: 'rest-conflict' | 'confirm-forfeit';
      readonly fixture: FullCourtLeagueGame;
    }
  | {
      readonly kind: 'user-ready';
      readonly slot: number;
      readonly userGameId: string;
      readonly userScore: FullCourtSeasonScore;
      readonly healthByTeam: FullCourtSeasonCheckpoint['healthByTeam'];
      readonly perkRuntime?: FullCourtSeasonCheckpoint['perkRuntime'];
      readonly userGame: ResolvedGame;
    };

interface ReadySlot {
  readonly kind: 'ready';
  readonly checkpoint: FullCourtSeasonCheckpoint;
  readonly slot: number;
  readonly entries: readonly FullCourtLeagueGame[];
  readonly userFixture: FullCourtLeagueGame;
  readonly userSide: 'home' | 'away';
}

function validatedSlotContext(
  lock: FullCourtSeasonLock,
  previous: FullCourtSeasonCheckpoint,
  aiGameIds?: readonly string[],
): ReadySlot | { readonly kind: 'season-complete' } {
  const checkpoint = (
    aiGameIds === undefined ? fullCourtSeasonCheckpointSchema : fullCourtSeasonAiCheckpointSchema
  ).parse(previous);
  const { season } = lock;
  const seasonIndex = fullCourtSeasonIndexOf(season);
  if (checkpoint.runId !== season.runId || checkpoint.lockDigest !== lock.digest) {
    throw new Error('Full Court checkpoint does not match the locked season');
  }
  const previousSlot = checkpoint.completedThroughSlot;
  const slot = previousSlot + 1;
  const entries = seasonIndex.gamesBySlot.get(slot) ?? [];
  const requiredTeams =
    aiGameIds === undefined
      ? undefined
      : new Set(
          entries
            .filter((game) => aiGameIds.includes(game.gameId))
            .flatMap((game) => [game.homeTeamId, game.awayTeamId]),
        );
  if (previousSlot > 0) {
    for (const game of seasonIndex.gamesBySlot.get(previousSlot) ?? []) {
      if (
        ((requiredTeams === undefined || requiredTeams.has(game.homeTeamId)) &&
          checkpoint.healthByTeam[game.homeTeamId]?.throughDay !== game.dayOffset) ||
        ((requiredTeams === undefined || requiredTeams.has(game.awayTeamId)) &&
          checkpoint.healthByTeam[game.awayTeamId]?.throughDay !== game.dayOffset)
      ) {
        throw new Error('Full Court checkpoint health does not match the locked calendar');
      }
    }
  }
  if (previousSlot === NBA_REGULAR_SEASON_GAMES_PER_TEAM) return { kind: 'season-complete' };
  const participants = new Set(entries.flatMap((game) => [game.homeTeamId, game.awayTeamId]));
  const userFixture = entries.find(
    (game) => game.homeTeamId === season.userTeamId || game.awayTeamId === season.userTeamId,
  );
  if (
    entries.length !== NBA_TEAM_COUNT / 2 ||
    participants.size !== NBA_TEAM_COUNT ||
    userFixture === undefined
  ) {
    throw new Error('Full Court slot must contain one fixture per team');
  }
  const userSide = userFixture.homeTeamId === season.userTeamId ? 'home' : 'away';
  return { kind: 'ready', checkpoint, slot, entries, userFixture, userSide };
}

/**
 * Phase-neutral inputs for one Full Court fixture. The caller supplies the
 * game input, the user side (null for an AI game), whether its insurance and
 * film charges are currently available, and its health context; everything
 * that follows from there is shared between the regular season and playoffs.
 */
export interface FullCourtFixtureRunInput {
  readonly gameId: string;
  readonly dayOffset: number;
  readonly input: FullCourtGameInput;
  readonly userSide: 'home' | 'away' | null;
  readonly insuranceAvailable: boolean;
  readonly filmAvailable: boolean;
  readonly health: FullCourtGameHealthOptions['health'];
  readonly healthValidated?: boolean;
  readonly injuryProfiles?: FullCourtGameHealthOptions['injuryProfiles'];
  readonly futureGameDays?: FullCourtGameHealthOptions['futureGameDays'];
  readonly opponentPlanningSide?: 'home' | 'away';
  /** Applied after coaching and perk effects, so playoff adjustments stay last. */
  readonly afterPerkTeamEffects?: (team: FullCourtTeamGameInput) => FullCourtTeamGameInput;
  readonly accountingErrorPrefix: string;
}

export type FullCourtFixtureRunOutcome =
  | { readonly kind: 'decision'; readonly reason: 'rest-conflict' | 'confirm-forfeit' }
  | {
      readonly kind: 'resolved';
      readonly game: ResolvedGame;
      readonly outcome: FullCourtSeasonScore['outcome'];
    };

export function playFullCourtFixture(
  run: FullCourtFixtureRunInput,
  context: EngineContext,
  options: FullCourtSeasonSlotOptions,
): FullCourtFixtureRunOutcome {
  const { userSide } = run;
  const perkEffects: FullCourtPerkEffects | undefined =
    userSide === null
      ? undefined
      : {
          ...options.perkEffects,
          homeFortress: options.perkEffects?.homeFortress === true && userSide === 'home',
          insurance: run.insuranceAvailable,
          ...(run.filmAvailable ? {} : { filmExploit: undefined }),
        };
  const coaching = {
    rotation: options.rotation,
    tactics: options.tactics,
    rules: options.rules,
    hierarchy: options.hierarchy,
  };
  const prepareTeam = (
    team: FullCourtTeamGameInput,
    side: 'home' | 'away',
  ): FullCourtTeamGameInput => {
    const coached = side === userSide ? withFullCourtCoaching(team, coaching) : team;
    const perked = withFullCourtPerkTeamEffects(
      coached,
      perkEffects,
      side === userSide ? 'user' : 'opponent',
    );
    return run.afterPerkTeamEffects === undefined ? perked : run.afterPerkTeamEffects(perked);
  };
  const gameInput: FullCourtGameInput = {
    ...run.input,
    home: prepareTeam(run.input.home, 'home'),
    away: prepareTeam(run.input.away, 'away'),
  };
  const game = runFullCourtGameWithHealth(gameInput, run.dayOffset, context, {
    health: run.health,
    ...(run.healthValidated === true ? { healthValidated: true } : {}),
    ...(run.injuryProfiles === undefined
      ? {}
      : { injuryProfiles: run.injuryProfiles, futureGameDays: run.futureGameDays }),
    ...(userSide === null
      ? {}
      : {
          ...(run.opponentPlanningSide === undefined
            ? {}
            : { opponentPlanningSide: run.opponentPlanningSide }),
          restingPlayerIds: { [userSide]: options.restingPlayerIds },
          // Summaries need compact lineup facts, not a playback tape. The tape
          // is built only when a watched replay was requested.
          record: options.record === true,
          lineupFacts: true,
          ...(perkEffects === undefined
            ? {}
            : {
                perkHealth: {
                  [userSide]: fullCourtPerkHealth(perkEffects, 'user', userSide === 'home'),
                },
              }),
        }),
  });
  if (game.kind === 'rest-conflict') return { kind: 'decision', reason: 'rest-conflict' };
  if (
    game.kind === 'forfeit' &&
    userSide !== null &&
    game.sides.includes(userSide) &&
    options.acceptForfeit !== true
  ) {
    return { kind: 'decision', reason: 'confirm-forfeit' };
  }
  if (game.kind === 'played') {
    const failures = checkFullCourtGameResult(game.result);
    if (failures.length > 0) {
      throw new Error(`${run.accountingErrorPrefix}${failures.join(', ')}`);
    }
  }
  const userLineups =
    userSide !== null && game.kind === 'played' && game.lineupFacts != null
      ? buildFullCourtGameLineupsFromFacts({
          kind: 'played',
          gameId: run.gameId,
          userSide,
          result: game.result,
          facts: game.lineupFacts,
        })
      : undefined;
  return {
    kind: 'resolved',
    game:
      userSide !== null && game.kind === 'played' && options.record !== true
        ? { ...game, tape: null }
        : game,
    outcome: fullCourtScoreOutcome(game, userSide !== null, userLineups, true, {}),
  };
}

function playSlotFixture(
  lock: FullCourtSeasonLock,
  checkpoint: FullCourtSeasonCheckpoint,
  fixture: FullCourtLeagueGame,
  isUserGame: boolean,
  userSide: 'home' | 'away',
  context: EngineContext,
  options: FullCourtSeasonSlotOptions,
): FullCourtFixtureRunOutcome {
  const { season } = lock;
  return playFullCourtFixture(
    {
      gameId: fixture.gameId,
      dayOffset: fixture.dayOffset,
      input: fullCourtRegularSeasonGameInput(season, fixture.gameId),
      userSide: isUserGame ? userSide : null,
      insuranceAvailable:
        isUserGame &&
        options.perkEffects?.insurance === true &&
        fullCourtInsuranceAvailable(checkpoint.perkRuntime?.insuranceUsedSlot, fixture.slot),
      filmAvailable:
        isUserGame &&
        options.perkEffects?.filmExploit !== undefined &&
        fullCourtFilmAvailable(checkpoint.perkRuntime?.filmUsedSlot, fixture.slot),
      health: {
        home: checkpoint.healthByTeam[fixture.homeTeamId],
        away: checkpoint.healthByTeam[fixture.awayTeamId],
      },
      healthValidated: true,
      ...(lock.injuryProfiles === undefined
        ? {}
        : {
            injuryProfiles: lock.injuryProfiles,
            futureGameDays: {
              home: fullCourtFutureDaysOf(season, fixture, fixture.homeTeamId),
              away: fullCourtFutureDaysOf(season, fixture, fixture.awayTeamId),
            },
          }),
      opponentPlanningSide: isUserGame ? (userSide === 'home' ? 'away' : 'home') : undefined,
      accountingErrorPrefix: `Full Court game ${fixture.gameId} failed accounting: `,
    },
    context,
    options,
  );
}

function appliedPerkRuntime(
  checkpoint: FullCourtSeasonCheckpoint,
  game: FullCourtGameHealthOutcome,
  userSide: 'home' | 'away',
  slot: number,
  options: FullCourtSeasonSlotOptions,
): FullCourtSeasonCheckpoint['perkRuntime'] {
  if (game.kind !== 'played') return checkpoint.perkRuntime;
  const current = checkpoint.perkRuntime;
  let next = current;
  const write = (patch: NonNullable<FullCourtSeasonCheckpoint['perkRuntime']>) => {
    next = { ...(next ?? {}), ...patch };
  };
  if (
    game.shieldedSides?.includes(userSide) === true &&
    fullCourtInsuranceAvailable(current?.insuranceUsedSlot, slot)
  ) {
    write({ insuranceUsedSlot: slot });
  }
  if (
    options.perkEffects?.filmExploit !== undefined &&
    fullCourtFilmAvailable(current?.filmUsedSlot, slot)
  ) {
    write({ filmUsedSlot: slot });
  }
  return next;
}

export function simulateFullCourtUserSlot(
  lock: FullCourtSeasonLock,
  previous: FullCourtSeasonCheckpoint,
  context: EngineContext,
  options: FullCourtSeasonSlotOptions = {},
): FullCourtUserSlotOutcome {
  const validated = validatedSlotContext(lock, previous);
  if (validated.kind === 'season-complete') return validated;
  return playUserSlot(lock, validated, context, options);
}

function playUserSlot(
  lock: FullCourtSeasonLock,
  { checkpoint, slot, userFixture, userSide }: ReadySlot,
  context: EngineContext,
  options: FullCourtSeasonSlotOptions,
): FullCourtUserSlotOutcome {
  const userRun = playSlotFixture(lock, checkpoint, userFixture, true, userSide, context, options);
  if (userRun.kind === 'decision') {
    return { kind: 'decision', reason: userRun.reason, fixture: userFixture };
  }
  const perkRuntime = appliedPerkRuntime(checkpoint, userRun.game, userSide, slot, options);
  return {
    kind: 'user-ready',
    slot,
    userGameId: userFixture.gameId,
    userScore: fullCourtSeasonScoreSchema.parse({ ...userFixture, outcome: userRun.outcome }),
    healthByTeam: {
      [userFixture.homeTeamId]: userRun.game.health.home,
      [userFixture.awayTeamId]: userRun.game.health.away,
    },
    ...(perkRuntime === undefined ? {} : { perkRuntime }),
    userGame: userRun.game,
  };
}

export function simulateFullCourtAiGames(
  lock: FullCourtSeasonLock,
  previous: FullCourtSeasonCheckpoint,
  gameIds: readonly string[],
  context: EngineContext,
): FullCourtAiGameChunk {
  const validated = validatedSlotContext(lock, previous, gameIds);
  if (validated.kind === 'season-complete') {
    return { scores: [], healthByTeam: {} };
  }
  const { entries, userFixture } = validated;
  const byId = new Map(entries.map((fixture) => [fixture.gameId, fixture]));
  const fixtures = gameIds.map((gameId) => {
    const fixture = byId.get(gameId);
    if (fixture === undefined || fixture === userFixture) {
      throw new Error(`Invalid Full Court AI game id ${gameId}`);
    }
    return fixture;
  });
  return playAiFixtures(lock, validated, fixtures, context);
}

function playAiFixtures(
  lock: FullCourtSeasonLock,
  { checkpoint, userSide }: ReadySlot,
  fixtures: readonly FullCourtLeagueGame[],
  context: EngineContext,
): FullCourtAiGameChunk {
  const healthByTeam: FullCourtSeasonCheckpoint['healthByTeam'] = {};
  const scores: FullCourtSeasonScore[] = [];
  for (const fixture of fixtures) {
    const run = playSlotFixture(lock, checkpoint, fixture, false, userSide, context, {});
    if (run.kind === 'decision') throw new Error(`Invalid AI rotation for ${fixture.gameId}`);
    healthByTeam[fixture.homeTeamId] = run.game.health.home;
    healthByTeam[fixture.awayTeamId] = run.game.health.away;
    scores.push(fullCourtSeasonScoreSchema.parse({ ...fixture, outcome: run.outcome }));
  }
  return { scores, healthByTeam };
}

/**
 * Joins a prepared user outcome and the AI results for one slot into the
 * checkpoint and ordered score list the season commits. Every fixture and
 * health row must match the locked calendar before anything is returned.
 */
export function assembleFullCourtSlot(
  lock: FullCourtSeasonLock,
  previous: FullCourtSeasonCheckpoint,
  userOutcome: FullCourtUserSlotOutcome,
  aiChunks: readonly FullCourtAiGameChunk[],
): FullCourtSeasonSlotOutcome {
  const validated = validatedSlotContext(lock, previous);
  if (validated.kind === 'season-complete') return validated;
  return assembleReadySlot(validated, userOutcome, aiChunks);
}

function assembleReadySlot(
  { checkpoint, slot, entries, userFixture }: ReadySlot,
  userOutcome: FullCourtUserSlotOutcome,
  aiChunks: readonly FullCourtAiGameChunk[],
  skipRedundantParse = false,
): FullCourtSeasonSlotOutcome {
  if (userOutcome.kind === 'season-complete') {
    throw new Error('The completed Full Court slot cannot accept a user result');
  }
  if (userOutcome.kind === 'decision') {
    if (userOutcome.fixture.gameId !== userFixture.gameId) {
      throw new Error(
        `Full Court decision does not match the locked fixture ${userFixture.gameId}`,
      );
    }
    return {
      kind: 'decision',
      reason: userOutcome.reason,
      fixture: userFixture,
    };
  }
  if (userOutcome.slot !== slot || userOutcome.userGameId !== userFixture.gameId) {
    throw new Error(`Full Court user result does not belong to slot ${String(slot)}`);
  }

  const fixturesById = new Map(entries.map((fixture) => [fixture.gameId, fixture]));
  const scoresById = new Map<string, FullCourtSeasonScore>();
  const healthByTeam = new Map<string, FullCourtSeasonCheckpoint['healthByTeam'][string]>();
  const expectedDayByTeam = new Map<string, number>();
  for (const fixture of entries) {
    for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
      if (expectedDayByTeam.has(teamId)) {
        throw new Error(`Full Court slot repeats team ${teamId}`);
      }
      expectedDayByTeam.set(teamId, fixture.dayOffset);
    }
  }

  const addScore = (raw: FullCourtSeasonScore): void => {
    const score = skipRedundantParse ? raw : fullCourtSeasonScoreSchema.parse(raw);
    const fixture = fixturesById.get(score.gameId);
    if (fixture === undefined) {
      throw new Error(`Full Court score ${score.gameId} is not part of slot ${String(slot)}`);
    }
    if (
      score.slot !== fixture.slot ||
      score.homeTeamId !== fixture.homeTeamId ||
      score.awayTeamId !== fixture.awayTeamId
    ) {
      throw new Error(`Full Court score ${score.gameId} does not match its fixture`);
    }
    if (scoresById.has(score.gameId)) {
      throw new Error(`Full Court slot records ${score.gameId} twice`);
    }
    scoresById.set(score.gameId, score);
  };

  const addHealth = (
    teamId: string,
    health: FullCourtSeasonCheckpoint['healthByTeam'][string],
  ): void => {
    const expectedDay = expectedDayByTeam.get(teamId);
    if (expectedDay === undefined) {
      throw new Error(`Full Court health references ${teamId}, which is not in this slot`);
    }
    const parsed = skipRedundantParse ? health : fullCourtTeamHealthSchema.parse(health);
    if (parsed.teamId !== teamId || parsed.throughDay !== expectedDay) {
      throw new Error(`Full Court health for ${teamId} does not match the locked calendar`);
    }
    if (healthByTeam.has(teamId)) {
      throw new Error(`Full Court slot records health for ${teamId} twice`);
    }
    healthByTeam.set(teamId, parsed);
  };

  if (userOutcome.userGame.kind === 'played') {
    const { home, away } = userOutcome.userGame.result;
    if (home.teamId !== userFixture.homeTeamId || away.teamId !== userFixture.awayTeamId) {
      throw new Error(`Full Court user game does not match fixture ${userFixture.gameId}`);
    }
  }

  addScore(userOutcome.userScore);
  for (const [teamId, health] of Object.entries(userOutcome.healthByTeam)) {
    addHealth(teamId, health);
  }
  for (const chunk of aiChunks) {
    for (const score of chunk.scores) addScore(score);
    for (const [teamId, health] of Object.entries(chunk.healthByTeam)) {
      addHealth(teamId, health);
    }
  }

  const scores = entries.map((fixture) => {
    const score = scoresById.get(fixture.gameId);
    if (score === undefined) {
      throw new Error(`Full Court slot is missing the score for ${fixture.gameId}`);
    }
    return score;
  });
  const orderedHealth: FullCourtSeasonCheckpoint['healthByTeam'] = {};
  for (const fixture of entries) {
    for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
      const health = healthByTeam.get(teamId);
      if (health === undefined) {
        throw new Error(`Full Court slot is missing health for ${teamId}`);
      }
      orderedHealth[teamId] = health;
    }
  }
  if (healthByTeam.size !== NBA_TEAM_COUNT) {
    throw new Error('Full Court slot health must cover every team');
  }

  return {
    kind: 'simulated',
    checkpoint: {
      ...checkpoint,
      completedThroughSlot: slot,
      healthByTeam: orderedHealth,
      ...(userOutcome.perkRuntime === undefined ? {} : { perkRuntime: userOutcome.perkRuntime }),
    },
    scores,
    userGame: userOutcome.userGame,
  };
}

export function simulateFullCourtSeasonSlot(
  lock: FullCourtSeasonLock,
  previous: FullCourtSeasonCheckpoint,
  context: EngineContext,
  options: FullCourtSeasonSlotOptions = {},
): FullCourtSeasonSlotOutcome {
  const validated = validatedSlotContext(lock, previous);
  if (validated.kind === 'season-complete') return validated;
  const userOutcome = playUserSlot(lock, validated, context, options);
  if (userOutcome.kind !== 'user-ready') {
    return assembleReadySlot(validated, userOutcome, [], true);
  }
  const aiFixtures = validated.entries.filter((fixture) => fixture !== validated.userFixture);
  const aiChunk = playAiFixtures(lock, validated, aiFixtures, context);
  return assembleReadySlot(validated, userOutcome, [aiChunk], true);
}
