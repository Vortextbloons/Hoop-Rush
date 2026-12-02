import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  canonicalJson,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceCommandSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchCommandSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacySeasonBatchCommandSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonCheckpointSchema,
  idSchema,
  type HoopLegacyDevelopmentOffer,
  type HoopLegacyDevelopmentRecap,
  type HoopLegacyDevelopmentSelection,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPregameDecision,
  type HoopLegacyPregameChoiceReceipt,
  type HoopLegacyPlayoffBatchReceipt,
  type HoopLegacySeasonBatchReceipt,
  type FullCourtTeamHealth,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonSummary,
  type HoopLegacyPlayerSeasonSummary,
  type HoopLegacyTeamHealthMap,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  appendHoopLegacyPlayoffGame,
  deriveHoopLegacyPostseason,
  hoopLegacyIsMeaningfulRegularGame,
  hoopLegacyPlayoffGameSeed,
  hoopLegacyRegularSeasonDayOffset,
  type HoopLegacyPlayoffFixture,
  type HoopLegacyPostseason,
} from '@hoop-rush/engine';
import { z } from 'zod';
import { assertHoopLegacyGameFacts, hoopLegacyRebaseOpeningHealth } from './game.ts';
import {
  hoopLegacyDevelopmentOfferFor,
  resolveHoopLegacyDevelopmentSelection,
} from './in-season-development.ts';
import {
  buildHoopLegacyPlayoffFixtureRequest,
  buildHoopLegacySeasonFixtureRequest,
  hoopLegacyControlledPlacement,
  hoopLegacyForfeitApproach,
  hoopLegacyInitialSeasonCheckpoint,
  hoopLegacyPlayoffPregameDecisionFor,
  hoopLegacyPregameDecisionFor,
  hoopLegacySeasonDigest,
} from './season-game.ts';
import { buildHoopLegacySeasonStatLine, buildHoopLegacySeasonSummary } from './season-summary.ts';
import type {
  HoopLegacySeasonBatchFixtureResult,
  HoopLegacySeasonCommandLookup,
  HoopLegacySeasonDependencies,
  HoopLegacySeasonRepositoryPort,
} from './ports.ts';

const MAX_SEASON_BATCH = 64;

const openSeasonSchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacySeasonInput = z.input<typeof openSeasonSchema>;
const openSeasonSummarySchema = z
  .object({ universeId: idSchema, seasonKey: z.string().min(1).max(16) })
  .strict();
export type OpenHoopLegacySeasonSummaryInput = z.input<typeof openSeasonSummarySchema>;
const openSeasonStatLineSchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacySeasonStatLineInput = z.input<typeof openSeasonStatLineSchema>;
const openPostseasonSchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacyPostseasonInput = z.input<typeof openPostseasonSchema>;

/** A bracket derived only from the facts pinned to the displayed season. */
export interface HoopLegacyPostseasonSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly postseason: HoopLegacyPostseason;
  readonly playoffGamesPlayed: number;
}

export interface HoopLegacySeasonSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly stage: HoopLegacySeasonCheckpoint['stage'];
  readonly pendingDecision: HoopLegacyPregameDecision | null;
  /** Queued V1.5 skill offer that rides the pending pregame decision. */
  readonly pendingDevelopment: HoopLegacyDevelopmentOffer | null;
  /** Latest committed in-season skill recap, including an unchanged OVR. */
  readonly lastDevelopment: HoopLegacyDevelopmentRecap | null;
  readonly nextFixture: HoopLegacyUniverse['fixtures'][number] | null;
  readonly regularSeasonGamesPlayed: number;
  readonly playoffGamesPlayed: number;
  readonly summaryId: string | null;
  /** Current bounded health for every franchise that has played. */
  readonly health?: HoopLegacyTeamHealthMap;
}

export type AdvanceHoopLegacySeasonInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly expectedFixtureIndex: number;
  readonly commandId: string;
  readonly maxFixtures: number;
  readonly committedAtIso: string;
};

export type SubmitHoopLegacyPregameChoiceInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly commandId: string;
  readonly decisionId: string;
  readonly approach: HoopLegacyPregameDecision['options'][number];
  /** V1.5 queued skill selection; omit or null to skip the offer. */
  readonly development?: HoopLegacyDevelopmentSelection | null;
  readonly committedAtIso: string;
};

export type AdvanceHoopLegacyPlayoffsInput = {
  readonly universeId: string;
  readonly expectedRevision: number;
  readonly expectedPlayoffGames: number;
  readonly commandId: string;
  readonly maxGames: number;
  readonly committedAtIso: string;
};

export type HoopLegacySeasonOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacySeasonBatchReceipt;
    } & HoopLegacySeasonSnapshot)
  | ({ readonly kind: 'postseason-required' } & HoopLegacySeasonSnapshot)
  | ({ readonly kind: 'season-complete' } & HoopLegacySeasonSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
      readonly expectedFixtureIndex: number;
      readonly actualFixtureIndex: number;
    };

export type HoopLegacyPregameChoiceOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyPregameChoiceReceipt;
    } & HoopLegacySeasonSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    };

export type HoopLegacyPlayoffOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyPlayoffBatchReceipt;
    } & HoopLegacySeasonSnapshot)
  | ({ readonly kind: 'season-complete' } & HoopLegacySeasonSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
      readonly expectedPlayoffGames: number;
      readonly actualPlayoffGames: number;
    };

function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}

function seasonConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function normalizedCheckpoint(
  universe: HoopLegacyUniverse,
  checkpoint: HoopLegacySeasonCheckpoint | null,
  updatedAtIso: string,
): HoopLegacySeasonCheckpoint {
  if (checkpoint === null) {
    const initial = hoopLegacyInitialSeasonCheckpoint(universe, updatedAtIso);
    return universe.nextFixtureIndex >= HOOP_LEGACY_SEASON_FIXTURE_COUNT
      ? hoopLegacySeasonCheckpointSchema.parse({ ...initial, stage: 'postseason' })
      : initial;
  }
  if (
    checkpoint.stage === 'regular-season' &&
    universe.nextFixtureIndex >= HOOP_LEGACY_SEASON_FIXTURE_COUNT
  ) {
    return hoopLegacySeasonCheckpointSchema.parse({
      ...checkpoint,
      stage: 'postseason',
      pendingDecision: null,
      pendingDevelopment: null,
    });
  }
  return checkpoint;
}

export function foldHoopLegacyHealth(
  health: HoopLegacyTeamHealthMap | undefined,
  facts: readonly {
    readonly homeFranchiseId: string;
    readonly awayFranchiseId: string;
    readonly health: HoopLegacyGameFacts['health'];
  }[],
): HoopLegacyTeamHealthMap {
  const folded: Record<string, FullCourtTeamHealth> = { ...health };
  for (const fact of facts) {
    folded[fact.homeFranchiseId] = fact.health.home;
    folded[fact.awayFranchiseId] = fact.health.away;
  }
  return folded;
}

export async function hoopLegacyRegularHealthAtCursor(input: {
  readonly universe: HoopLegacyUniverse;
  readonly health: HoopLegacyTeamHealthMap;
  readonly repository: HoopLegacySeasonRepositoryPort;
}): Promise<HoopLegacyTeamHealthMap> {
  const opener = input.universe.fixtures[0];
  if (opener === undefined) return input.health;
  const openingDay = hoopLegacyRegularSeasonDayOffset(
    input.universe.seasonNumber ?? 1,
    opener.scheduleOrder,
  );
  const openerTeams = [opener.homeFranchiseId, opener.awayFranchiseId];
  if (!openerTeams.some((franchiseId) => input.health[franchiseId]?.throughDay === openingDay)) {
    return input.health;
  }
  const openingFacts = await input.repository.getGameFacts(
    input.universe.universeId,
    opener.fixtureId,
  );
  if (openingFacts === null) return input.health;
  return hoopLegacyRebaseOpeningHealth({
    universe: input.universe,
    health: input.health,
    openingFacts,
  });
}

function snapshotOf(
  universe: HoopLegacyUniverse,
  checkpoint: HoopLegacySeasonCheckpoint,
): HoopLegacySeasonSnapshot {
  return {
    universe,
    checkpoint,
    stage: checkpoint.stage,
    pendingDecision: checkpoint.pendingDecision,
    pendingDevelopment: checkpoint.pendingDevelopment ?? null,
    lastDevelopment: checkpoint.lastDevelopment ?? null,
    nextFixture: universe.fixtures[universe.nextFixtureIndex] ?? null,
    regularSeasonGamesPlayed: universe.nextFixtureIndex,
    playoffGamesPlayed: checkpoint.playoffGamesPlayed,
    summaryId: checkpoint.summaryId,
    health: checkpoint.health ?? {},
  };
}

/** Reopens the durable season cursor and any persisted decision. */
export async function openHoopLegacySeason(
  input: OpenHoopLegacySeasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonSnapshot | null> {
  const parsed = openSeasonSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const stored = await dependencies.repository.openSeason(parsed.universeId);
  const nowIso = dependencies.nowIso?.() ?? universe.createdAtIso;
  const checkpoint = normalizedCheckpoint(universe, stored, nowIso);
  return snapshotOf(universe, checkpoint);
}

export async function openHoopLegacySeasonSummary(
  input: OpenHoopLegacySeasonSummaryInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonSummary | null> {
  const parsed = openSeasonSummarySchema.parse(input);
  return dependencies.repository.getSeasonSummary(parsed.universeId, parsed.seasonKey);
}

/**
 * Reads the controlled athlete's current-season stat line from committed
 * artifacts only. The read is bounded to the saved season's committed fixtures,
 * so a watched game, a simulation batch, or a reload costs the same indexed
 * range read instead of a league or career scan. Boxes are matched by the
 * athlete's stable player id rather than the current franchise, so a line that
 * spans two teams inside one season keeps every game. It returns null when
 * there is no active controlled athlete.
 */
export async function openHoopLegacySeasonStatLine(
  input: OpenHoopLegacySeasonStatLineInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPlayerSeasonSummary | null> {
  const parsed = openSeasonStatLineSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null) return null;
  const controlled = hoopLegacyControlledPlacement(universe);
  if (controlled === null) return null;
  // The facts read returns the season snapshot it read them against, so a
  // rollover or a concurrent tab between this open and that read cannot fault a
  // former season, mix seasons, or leave the line reporting another season's
  // totals as current.
  const read = await dependencies.repository.readPlayerSeasonFacts(
    parsed.universeId,
    controlled.playerId,
  );
  if (read === null) return null;
  return buildHoopLegacySeasonStatLine({
    universe: read.universe,
    regularSeasonGames: read.regularSeasonGames,
    playoffGames: read.playoffGames,
  });
}

/**
 * Rebuilds the playoff bracket for display from committed facts. The read is
 * bounded to one pinned season and its saved cursor; callers derive on entry
 * and after a committed game rather than caching facts or rereading on render.
 */
export async function openHoopLegacyPostseason(
  input: OpenHoopLegacyPostseasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPostseasonSnapshot | null> {
  const parsed = openPostseasonSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  if (universe === null || universe.nextFixtureIndex < HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    return null;
  }
  const stored = await dependencies.repository.openSeason(parsed.universeId);
  const checkpoint = normalizedCheckpoint(
    universe,
    stored,
    dependencies.nowIso?.() ?? universe.createdAtIso,
  );
  if (checkpoint.seasonKey !== universe.seasonKey) return null;
  const regularSeasonGames = await allRegularSeasonFacts(
    parsed.universeId,
    universe.seasonKey,
    HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    dependencies,
  );
  const playoffGames = await dependencies.repository.listPlayoffGames(
    parsed.universeId,
    universe.seasonKey,
  );
  if (playoffGames.length !== checkpoint.playoffGamesPlayed) {
    throw new Error('hoop legacy: the saved playoff facts disagree with the season cursor');
  }
  const postseason = deriveHoopLegacyPostseason({
    field: hoopLegacyFieldOf(universe),
    regularSeasonGames,
    playoffGames: playoffGames.map(playoffGameOfFacts),
    runSeed: universe.seed,
    userTeamId: hoopLegacyControlledPlacement(universe)?.franchiseId,
    seasonKey: universe.seasonKey,
  });
  return {
    universe,
    checkpoint,
    postseason,
    playoffGamesPlayed: checkpoint.playoffGamesPlayed,
  };
}

async function snapshotAfter(
  universeId: string,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonSnapshot> {
  const snapshot = await openHoopLegacySeason({ universeId }, dependencies);
  if (snapshot === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return snapshot;
}

async function replaySeasonCommand(
  commandId: string,
  command: unknown,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonCommandLookup | null> {
  const stored = await dependencies.repository.getSeasonCommand(commandId);
  if (stored === null) return null;
  if (canonicalJson(stored.command) !== canonicalJson(command)) {
    throw seasonConflict(
      `hoop legacy: command ${commandId} was reused with a different season request`,
    );
  }
  return stored;
}

function receiptOfBatch(lookup: HoopLegacySeasonCommandLookup): HoopLegacySeasonBatchReceipt {
  if (lookup.kind !== 'season-batch') {
    throw seasonConflict('hoop legacy: the command id belongs to another season operation');
  }
  return lookup.receipt as HoopLegacySeasonBatchReceipt;
}

function receiptOfChoice(lookup: HoopLegacySeasonCommandLookup): HoopLegacyPregameChoiceReceipt {
  if (lookup.kind !== 'pregame-choice') {
    throw seasonConflict('hoop legacy: the command id belongs to another season operation');
  }
  return lookup.receipt as HoopLegacyPregameChoiceReceipt;
}

function receiptOfPlayoffs(lookup: HoopLegacySeasonCommandLookup): HoopLegacyPlayoffBatchReceipt {
  if (lookup.kind !== 'playoff-batch') {
    throw seasonConflict('hoop legacy: the command id belongs to another season operation');
  }
  return lookup.receipt as HoopLegacyPlayoffBatchReceipt;
}

async function pendingDevelopmentFor(input: {
  readonly universe: HoopLegacyUniverse;
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly decision: HoopLegacyPregameDecision | null;
  readonly createdAtIso: string;
  readonly pendingFacts?: readonly HoopLegacyGameFacts[];
  readonly dependencies: HoopLegacySeasonDependencies;
}): Promise<HoopLegacyDevelopmentOffer | null> {
  if (input.decision === null || input.decision.phase !== 'regular-season') return null;
  return hoopLegacyDevelopmentOfferFor({
    universe: input.universe,
    checkpoint: input.checkpoint,
    decision: input.decision,
    createdAtIso: input.createdAtIso,
    ...(input.pendingFacts === undefined ? {} : { pendingFacts: input.pendingFacts }),
    repository: input.dependencies.repository,
  });
}

function nextDecisionIndex(universe: HoopLegacyUniverse, fromIndex: number): number | null {
  const controlled = hoopLegacyControlledPlacement(universe);
  if (controlled === null) return null;
  let controlledGameNumber = 0;
  for (let index = 0; index < fromIndex && index < universe.fixtures.length; index += 1) {
    const fixture = universe.fixtures[index];
    if (
      fixture !== undefined &&
      (fixture.homeFranchiseId === controlled.franchiseId ||
        fixture.awayFranchiseId === controlled.franchiseId)
    ) {
      controlledGameNumber += 1;
    }
  }
  for (let index = fromIndex; index < universe.fixtures.length; index += 1) {
    const fixture = universe.fixtures[index];
    if (fixture === undefined) break;
    if (
      fixture.homeFranchiseId === controlled.franchiseId ||
      fixture.awayFranchiseId === controlled.franchiseId
    ) {
      controlledGameNumber += 1;
      if (hoopLegacyIsMeaningfulRegularGame(controlledGameNumber)) return index;
    }
  }
  return null;
}

function checkBatchFacts(
  universe: HoopLegacyUniverse,
  fixtures: readonly HoopLegacyUniverse['fixtures'][number][],
  results: readonly HoopLegacySeasonBatchFixtureResult[],
): void {
  if (results.length !== fixtures.length) {
    throw new Error('hoop legacy: the season worker returned the wrong fixture count');
  }
  results.forEach((result, index) => {
    const fixture = fixtures[index];
    if (fixture === undefined) throw new Error('hoop legacy: the batch lost its fixture');
    const request = buildHoopLegacySeasonFixtureRequest({ universe, fixture });
    assertHoopLegacyGameFacts(result.facts, request);
  });
}

/**
 * Advances the shared 1,230-game regular season in bounded batches. The batch
 * clips at the next meaningful controlled-athlete decision, and a zero-fixture
 * commit persists that decision identity so a reload resumes on the same game.
 */
export async function advanceHoopLegacySeason(
  input: AdvanceHoopLegacySeasonInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacySeasonOutcome> {
  const command = hoopLegacySeasonBatchCommandSchema.parse(input);
  const replay = await replaySeasonCommand(command.commandId, command, dependencies);
  if (replay !== null) {
    return {
      kind: 'replayed',
      receipt: receiptOfBatch(replay),
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  }
  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (
    universe.revision !== command.expectedRevision ||
    universe.nextFixtureIndex !== command.expectedFixtureIndex
  ) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
      expectedFixtureIndex: command.expectedFixtureIndex,
      actualFixtureIndex: universe.nextFixtureIndex,
    };
  }
  const storedCheckpoint = await dependencies.repository.openSeason(command.universeId);
  const checkpoint = normalizedCheckpoint(universe, storedCheckpoint, command.committedAtIso);
  if (checkpoint.stage === 'complete') {
    return { kind: 'season-complete', ...snapshotOf(universe, checkpoint) };
  }
  if (checkpoint.stage === 'postseason') {
    return { kind: 'postseason-required', ...snapshotOf(universe, checkpoint) };
  }
  if (checkpoint.pendingDecision !== null) {
    throw seasonConflict('hoop legacy: resolve the pending pregame decision first');
  }
  const remaining = universe.fixtures.length - universe.nextFixtureIndex;
  if (remaining <= 0) {
    return { kind: 'postseason-required', ...snapshotOf(universe, checkpoint) };
  }
  const decisionIndex = nextDecisionIndex(universe, universe.nextFixtureIndex);
  const availableBeforeDecision =
    decisionIndex === null ? remaining : Math.max(0, decisionIndex - universe.nextFixtureIndex);
  const count = Math.min(command.maxFixtures, MAX_SEASON_BATCH, remaining, availableBeforeDecision);
  const fixtures = universe.fixtures.slice(
    universe.nextFixtureIndex,
    universe.nextFixtureIndex + count,
  );
  const health =
    count === 0
      ? (checkpoint.health ?? {})
      : await hoopLegacyRegularHealthAtCursor({
          universe,
          health: checkpoint.health ?? {},
          repository: dependencies.repository,
        });
  const results =
    count === 0
      ? []
      : await dependencies.simulateSeasonBatch({
          universeId: universe.universeId,
          seasonDigest: hoopLegacySeasonDigest(universe),
          universe,
          fixtures: fixtures.map((fixture) => ({ fixture, approach: null })),
          health,
          ...(dependencies.injuryProfiles === undefined
            ? {}
            : { injuryProfiles: dependencies.injuryProfiles }),
        });
  checkBatchFacts(universe, fixtures, results);
  const nextFixtureIndex = universe.nextFixtureIndex + count;
  const nextFixture = universe.fixtures[nextFixtureIndex] ?? null;
  const stage = nextFixture === null ? 'postseason' : 'regular-season';
  const pendingDecision =
    stage === 'regular-season' && nextFixture !== null
      ? hoopLegacyPregameDecisionFor(universe, nextFixture, command.committedAtIso)
      : null;
  if (count === 0 && pendingDecision === null) {
    throw new Error('hoop legacy: decision scan disagreed with the committed fixture cursor');
  }
  const healthAfter = foldHoopLegacyHealth(
    health,
    results.map((result) => result.facts),
  );
  const queuedCheckpoint = hoopLegacySeasonCheckpointSchema.parse({
    ...checkpoint,
    stage,
    pendingDecision,
    pendingDevelopment: null,
    health: healthAfter,
    updatedAtIso: command.committedAtIso,
  });
  const pendingDevelopment = await pendingDevelopmentFor({
    universe,
    checkpoint: queuedCheckpoint,
    decision: pendingDecision,
    createdAtIso: command.committedAtIso,
    pendingFacts: results.map((result) => result.facts),
    dependencies,
  });
  const nextCheckpoint = hoopLegacySeasonCheckpointSchema.parse({
    ...queuedCheckpoint,
    pendingDevelopment,
  });
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + Math.max(1, count),
    nextFixtureIndex,
  };
  const commit = hoopLegacySeasonBatchCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    checkpoint: nextCheckpoint,
    facts: results.map((result) => result.facts),
  });
  try {
    const result = await dependencies.repository.commitSeasonBatch(commit);
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await dependencies.repository.open(command.universeId);
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
      expectedFixtureIndex: command.expectedFixtureIndex,
      actualFixtureIndex: latest?.nextFixtureIndex ?? universe.nextFixtureIndex,
    };
  }
}

function requirePendingDecision(checkpoint: HoopLegacySeasonCheckpoint): HoopLegacyPregameDecision {
  if (checkpoint.pendingDecision === null) {
    throw seasonConflict('hoop legacy: the career does not have a pending pregame decision');
  }
  return checkpoint.pendingDecision;
}

function planOfDecision(
  universe: HoopLegacyUniverse,
  decision: HoopLegacyPregameDecision,
): HoopLegacyPlayoffFixture {
  if (decision.round === null || decision.seriesSlot === null || decision.gameOrdinal === null) {
    throw new Error('hoop legacy: a postseason decision is missing its series identity');
  }
  const seed = hoopLegacyPlayoffGameSeed(
    universe.seed,
    decision.round,
    decision.seriesSlot,
    decision.gameOrdinal,
    universe.seasonKey,
  );
  return {
    seriesId: `hlp-${String(decision.round)}-${String(decision.seriesSlot)}`,
    round: decision.round,
    seriesSlot: decision.seriesSlot,
    gameOrdinal: decision.gameOrdinal,
    gameId: decision.fixtureId,
    homeTeamId: decision.homeFranchiseId,
    awayTeamId: decision.awayFranchiseId,
    homeSeed: 1,
    awaySeed: 2,
    userSide: decision.side,
    isFinals: decision.round === 4,
    seed,
  };
}

function assertPlayoffFacts(
  facts: HoopLegacyPlayoffGameFacts,
  decision: HoopLegacyPregameDecision,
): void {
  if (
    facts.gameId !== decision.fixtureId ||
    facts.homeFranchiseId !== decision.homeFranchiseId ||
    facts.awayFranchiseId !== decision.awayFranchiseId ||
    facts.round !== decision.round ||
    facts.seriesSlot !== decision.seriesSlot ||
    facts.gameOrdinal !== decision.gameOrdinal
  ) {
    throw new Error('hoop legacy: the playoff worker returned a different game');
  }
}

/**
 * Applies one saved pregame approach to its exact fixture. A regular-season
 * choice commits the fixture, the cleared decision, and the new cursor in one
 * transaction. A postseason choice appends one series game; the next playoff
 * batch finalizes the season if that game decided the championship.
 */
export async function submitHoopLegacyPregameChoice(
  input: SubmitHoopLegacyPregameChoiceInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPregameChoiceOutcome> {
  const command = hoopLegacyPregameChoiceCommandSchema.parse(input);
  const replay = await replaySeasonCommand(command.commandId, command, dependencies);
  if (replay !== null) {
    return {
      kind: 'replayed',
      receipt: receiptOfChoice(replay),
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  }
  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  const storedCheckpoint = await dependencies.repository.openSeason(command.universeId);
  const checkpoint = normalizedCheckpoint(universe, storedCheckpoint, command.committedAtIso);
  const decision = requirePendingDecision(checkpoint);
  if (decision.decisionId !== command.decisionId) {
    throw seasonConflict('hoop legacy: the choice does not match the pending decision');
  }
  if (!decision.options.includes(command.approach)) {
    throw seasonConflict('hoop legacy: the choice is not one of the saved pregame options');
  }
  if (decision.phase !== 'regular-season' && command.development != null) {
    throw seasonConflict(
      'hoop legacy: in-season skill development is not available in the playoffs',
    );
  }

  try {
    if (decision.phase === 'regular-season') {
      if (decision.scheduleOrder === null) {
        throw new Error('hoop legacy: a regular-season decision is missing its fixture');
      }
      if (universe.nextFixtureIndex !== decision.scheduleOrder) {
        throw seasonConflict('hoop legacy: the pending decision is not the next fixture');
      }
      const fixture = universe.fixtures[decision.scheduleOrder];
      if (fixture === undefined) {
        throw new Error('hoop legacy: the pending decision lost its scheduled fixture');
      }
      const health = await hoopLegacyRegularHealthAtCursor({
        universe,
        health: checkpoint.health ?? {},
        repository: dependencies.repository,
      });
      const results = await dependencies.simulateSeasonBatch({
        universeId: universe.universeId,
        seasonDigest: hoopLegacySeasonDigest(universe),
        universe,
        fixtures: [{ fixture, approach: command.approach }],
        health,
        ...(dependencies.injuryProfiles === undefined
          ? {}
          : { injuryProfiles: dependencies.injuryProfiles }),
      });
      const result = results[0];
      if (result === undefined) {
        throw new Error('hoop legacy: the season worker returned no chosen fixture');
      }
      checkBatchFacts(universe, [fixture], [result]);
      const applied =
        result.facts.outcome === 'forfeit'
          ? hoopLegacyForfeitApproach(decision, command.approach)
          : result.approach;
      if (applied === null) {
        throw new Error('hoop legacy: the chosen fixture did not resolve an approach plan');
      }
      const queued = checkpoint.pendingDevelopment ?? null;
      const selection = command.development ?? null;
      if (selection !== null && queued === null) {
        throw seasonConflict('hoop legacy: the career does not have a queued skill offer');
      }
      const development =
        selection === null || queued === null
          ? null
          : resolveHoopLegacyDevelopmentSelection({
              universe,
              offer: queued,
              selection,
              committedAtIso: command.committedAtIso,
            });
      const baseUniverse = development?.universe ?? universe;
      const nextFixtureIndex = decision.scheduleOrder + 1;
      const nextFixture = baseUniverse.fixtures[nextFixtureIndex] ?? null;
      const stage = nextFixture === null ? 'postseason' : 'regular-season';
      const nextDecision =
        stage === 'regular-season' && nextFixture !== null
          ? hoopLegacyPregameDecisionFor(baseUniverse, nextFixture, command.committedAtIso)
          : null;
      const healthAfter = foldHoopLegacyHealth(health, [result.facts]);
      const queuedCheckpoint = hoopLegacySeasonCheckpointSchema.parse({
        ...checkpoint,
        stage,
        pendingDecision: nextDecision,
        pendingDevelopment: null,
        health: healthAfter,
        updatedAtIso: command.committedAtIso,
      });
      const nextPendingDevelopment = await pendingDevelopmentFor({
        universe: baseUniverse,
        checkpoint: queuedCheckpoint,
        decision: nextDecision,
        createdAtIso: command.committedAtIso,
        pendingFacts: [result.facts],
        dependencies,
      });
      const nextCheckpoint = hoopLegacySeasonCheckpointSchema.parse({
        ...queuedCheckpoint,
        pendingDevelopment: nextPendingDevelopment,
        lastDevelopment: development?.recap ?? checkpoint.lastDevelopment ?? null,
      });
      const nextUniverse: HoopLegacyUniverse = {
        ...baseUniverse,
        revision: baseUniverse.revision + 1,
        nextFixtureIndex,
      };
      const commit = hoopLegacyPregameChoiceCommitInputSchema.parse({
        command,
        universe: nextUniverse,
        checkpoint: nextCheckpoint,
        decision,
        facts: result.facts,
        applied,
        development:
          development === null
            ? null
            : { offer: queued as HoopLegacyDevelopmentOffer, outcome: development.recap },
      });
      const commitResult = await dependencies.repository.commitPregameChoice(commit);
      return {
        kind: commitResult.status,
        receipt: commitResult.receipt,
        ...(await snapshotAfter(command.universeId, dependencies)),
      };
    }

    const plan = planOfDecision(universe, decision);
    const previousPlayoffGames = await dependencies.repository.listPlayoffGames(
      command.universeId,
      universe.seasonKey,
    );
    if (previousPlayoffGames.length !== checkpoint.playoffGamesPlayed) {
      throw new Error('hoop legacy: the saved playoff facts disagree with the season cursor');
    }
    const request = buildHoopLegacyPlayoffFixtureRequest({
      universe,
      plan,
      approach: command.approach,
      playoffGameIndex: checkpoint.playoffGamesPlayed,
      health: checkpoint.health ?? {},
      previousPlayoffGames,
      ...(dependencies.injuryProfiles === undefined
        ? {}
        : { injuryProfiles: dependencies.injuryProfiles }),
    });
    const facts = await dependencies.simulatePlayoffFixture(request);
    assertPlayoffFacts(facts, decision);
    const applied =
      facts.outcome === 'forfeit'
        ? hoopLegacyForfeitApproach(decision, command.approach)
        : facts.approach;
    if (applied === null || applied.approach !== command.approach) {
      throw new Error('hoop legacy: the playoff worker did not apply the chosen approach');
    }
    const nextCheckpoint = hoopLegacySeasonCheckpointSchema.parse({
      ...checkpoint,
      stage: 'postseason',
      pendingDecision: null,
      playoffGamesPlayed: checkpoint.playoffGamesPlayed + 1,
      health: foldHoopLegacyHealth(checkpoint.health, [facts]),
      updatedAtIso: command.committedAtIso,
    });
    const nextUniverse: HoopLegacyUniverse = {
      ...universe,
      revision: universe.revision + 1,
    };
    const commit = hoopLegacyPlayoffPregameChoiceCommitInputSchema.parse({
      command,
      universe: nextUniverse,
      checkpoint: nextCheckpoint,
      decision,
      facts,
      applied,
    });
    const commitResult = await dependencies.repository.commitPlayoffPregameChoice(commit);
    return {
      kind: commitResult.status,
      receipt: commitResult.receipt,
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await dependencies.repository.open(command.universeId);
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
    };
  }
}

async function allRegularSeasonFacts(
  universeId: string,
  seasonKey: string,
  count: number,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyGameFacts[]> {
  const facts: HoopLegacyGameFacts[] = [];
  for (let offset = 0; offset < count; offset += 100) {
    const page = await dependencies.repository.listGameFacts(
      universeId,
      offset,
      Math.min(100, count - offset),
      seasonKey,
    );
    facts.push(...page);
  }
  if (facts.length !== count) {
    throw new Error('hoop legacy: the saved regular season is incomplete');
  }
  return facts;
}

function completedCheckpoint(input: {
  readonly checkpoint: HoopLegacySeasonCheckpoint;
  readonly universe: HoopLegacyUniverse;
  readonly summary: HoopLegacySeasonSummary;
  readonly playoffGamesPlayed: number;
  readonly completedAtIso: string;
}): HoopLegacySeasonCheckpoint {
  return hoopLegacySeasonCheckpointSchema.parse({
    ...input.checkpoint,
    stage: 'complete',
    pendingDecision: null,
    playoffGamesPlayed: input.playoffGamesPlayed,
    championFranchiseId: input.summary.championFranchiseId,
    runnerUpFranchiseId: input.summary.runnerUpFranchiseId,
    summaryId: input.summary.summaryId,
    completedAtIso: input.completedAtIso,
    updatedAtIso: input.completedAtIso,
  });
}

/**
 * Walks the best-of-seven postseason in bounded game batches. AI games and
 * non-meaningful controlled games resolve together; a meaningful controlled
 * game stops, persists its decision, and waits for a pregame approach. The
 * final commit writes the accounted champion, standings, awards, and career
 * snapshot in the same transaction as the last game.
 */
export async function advanceHoopLegacyPlayoffs(
  input: AdvanceHoopLegacyPlayoffsInput,
  dependencies: HoopLegacySeasonDependencies,
): Promise<HoopLegacyPlayoffOutcome> {
  const command = hoopLegacyPlayoffBatchCommandSchema.parse(input);
  const replay = await replaySeasonCommand(command.commandId, command, dependencies);
  if (replay !== null) {
    return {
      kind: 'replayed',
      receipt: receiptOfPlayoffs(replay),
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  }
  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
      expectedPlayoffGames: command.expectedPlayoffGames,
      actualPlayoffGames: 0,
    };
  }
  if (universe.nextFixtureIndex !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
    throw seasonConflict('hoop legacy: the regular season is not complete');
  }
  const storedCheckpoint = await dependencies.repository.openSeason(command.universeId);
  const checkpoint = normalizedCheckpoint(universe, storedCheckpoint, command.committedAtIso);
  if (checkpoint.stage === 'complete') {
    return { kind: 'season-complete', ...snapshotOf(universe, checkpoint) };
  }
  if (checkpoint.pendingDecision !== null) {
    throw seasonConflict('hoop legacy: resolve the pending playoff decision first');
  }
  if (checkpoint.playoffGamesPlayed !== command.expectedPlayoffGames) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
      expectedPlayoffGames: command.expectedPlayoffGames,
      actualPlayoffGames: checkpoint.playoffGamesPlayed,
    };
  }
  const regularSeasonGames = await allRegularSeasonFacts(
    command.universeId,
    universe.seasonKey,
    HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    dependencies,
  );
  const storedPlayoffGames = await dependencies.repository.listPlayoffGames(
    command.universeId,
    universe.seasonKey,
  );
  if (storedPlayoffGames.length !== checkpoint.playoffGamesPlayed) {
    throw new Error('hoop legacy: the saved playoff facts disagree with the season cursor');
  }
  let postseason = deriveHoopLegacyPostseason({
    field: hoopLegacyFieldOf(universe),
    regularSeasonGames,
    playoffGames: storedPlayoffGames.map(playoffGameOfFacts),
    runSeed: universe.seed,
    userTeamId: hoopLegacyControlledPlacement(universe)?.franchiseId,
    seasonKey: universe.seasonKey,
  });
  let pendingDecision: HoopLegacyPregameDecision | null = null;
  let health = checkpoint.health ?? {};
  const collected: HoopLegacyPlayoffGameFacts[] = [];
  for (let played = 0; played < command.maxGames; played += 1) {
    const next = postseason.nextFixture;
    if (next === null) break;
    const decision = hoopLegacyPlayoffPregameDecisionFor({
      universe,
      plan: next,
      createdAtIso: command.committedAtIso,
    });
    if (decision !== null) {
      pendingDecision = decision;
      break;
    }
    const request = buildHoopLegacyPlayoffFixtureRequest({
      universe,
      plan: next,
      playoffGameIndex: checkpoint.playoffGamesPlayed + collected.length,
      health,
      previousPlayoffGames: [...storedPlayoffGames, ...collected],
      ...(dependencies.injuryProfiles === undefined
        ? {}
        : { injuryProfiles: dependencies.injuryProfiles }),
    });
    const facts = await dependencies.simulatePlayoffFixture(request);
    assertPlayoffFactsForPlan(facts, next);
    collected.push(facts);
    health = foldHoopLegacyHealth(health, [facts]);
    postseason = appendHoopLegacyPlayoffGame({
      postseason,
      game: playoffGameOfFacts(facts),
      regularSeasonGames,
      runSeed: universe.seed,
      userTeamId: hoopLegacyControlledPlacement(universe)?.franchiseId,
      seasonKey: universe.seasonKey,
    });
  }
  const playoffGamesPlayed = checkpoint.playoffGamesPlayed + collected.length;
  const finished = postseason.nextFixture === null && postseason.championTeamId !== null;
  const summary = finished
    ? buildHoopLegacySeasonSummary({
        universe,
        regularSeasonGames,
        playoffGames: [...storedPlayoffGames, ...collected],
        postseason,
        completedAtIso: command.committedAtIso,
      })
    : null;
  const nextCheckpoint =
    summary === null
      ? hoopLegacySeasonCheckpointSchema.parse({
          ...checkpoint,
          stage: 'postseason',
          pendingDecision,
          playoffGamesPlayed,
          health,
          updatedAtIso: command.committedAtIso,
        })
      : completedCheckpoint({
          checkpoint: { ...checkpoint, health },
          universe,
          summary,
          playoffGamesPlayed,
          completedAtIso: command.committedAtIso,
        });
  const nextUniverse: HoopLegacyUniverse = {
    ...universe,
    revision: universe.revision + 1,
  };
  const commit = hoopLegacyPlayoffBatchCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    checkpoint: nextCheckpoint,
    facts: collected,
    summary,
  });
  try {
    const result = await dependencies.repository.commitPlayoffBatch(commit);
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await snapshotAfter(command.universeId, dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await dependencies.repository.open(command.universeId);
    const latestSeason = await dependencies.repository.openSeason(command.universeId);
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
      expectedPlayoffGames: command.expectedPlayoffGames,
      actualPlayoffGames: latestSeason?.playoffGamesPlayed ?? checkpoint.playoffGamesPlayed,
    };
  }
}

function hoopLegacyFieldOf(universe: HoopLegacyUniverse) {
  return universe.pinnedRoster.franchises.map((franchise) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
  }));
}

function playoffGameOfFacts(facts: HoopLegacyPlayoffGameFacts) {
  return {
    gameId: facts.gameId,
    seasonKey: facts.seasonKey,
    round: facts.round,
    seriesSlot: facts.seriesSlot,
    gameOrdinal: facts.gameOrdinal,
    homeTeamId: facts.homeFranchiseId,
    awayTeamId: facts.awayFranchiseId,
    homePoints: facts.homePoints,
    awayPoints: facts.awayPoints,
    winnerTeamId: facts.winnerFranchiseId,
    overtimePeriods: facts.overtimePeriods,
    teamStats: facts.teamStats,
    playerStats: facts.playerStats,
  };
}
function assertPlayoffFactsForPlan(
  facts: HoopLegacyPlayoffGameFacts,
  plan: HoopLegacyPlayoffFixture,
): void {
  if (
    facts.gameId !== plan.gameId ||
    facts.round !== plan.round ||
    facts.seriesSlot !== plan.seriesSlot ||
    facts.gameOrdinal !== plan.gameOrdinal ||
    facts.homeFranchiseId !== plan.homeTeamId ||
    facts.awayFranchiseId !== plan.awayTeamId
  ) {
    throw new Error('hoop legacy: the playoff worker returned a different game');
  }
}

/** Re-exported for the controller's composition type. */
export type { HoopLegacySeasonCommandLookup };
