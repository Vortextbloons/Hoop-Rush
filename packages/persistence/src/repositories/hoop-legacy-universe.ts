import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  hoopLegacyCapBreakerSpendCommitInputSchema,
  hoopLegacyCommitDigest,
  hoopLegacyEarnedCapBreakerCommitInputSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyFreeAgentSigningCommitInputSchema,
  hoopLegacyFreeAgentSigningReceiptSchema,
  commandIdSchema,
  hoopLegacyOffseasonCommitInputSchema,
  hoopLegacyOffseasonReceiptSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacyPlaystyleChangeOf,
  hoopLegacyPlaystyleCommitInputSchema,
  hoopLegacyPositionAssignmentCommitInputSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacyRotationAuditionCommitInputSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedDeclineCommitInputSchema,
  hoopLegacyUndraftedDeclineReceiptSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  hoopLegacyUnsignedRecoveryCommitInputSchema,
  hoopLegacyUnsignedRecoveryReceiptSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  isHoopLegacyEarlierSaveSchemaVersion,
  playerIdSchema,
  seasonKeySchema,
  type HoopLegacyCapBreakerSpendCommitInput,
  type HoopLegacyCapBreakerSpendReceipt,
  type HoopLegacyCareerCommandReceipt,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyDevelopmentRecap,
  type HoopLegacyDraftFacts,
  type HoopLegacyEarnedCapBreakerCommitInput,
  type HoopLegacyEarnedCapBreakerReceipt,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyFreeAgentSigningCommitInput,
  type HoopLegacyFreeAgentSigningReceipt,
  type HoopLegacyGameFacts,
  type HoopLegacyOffseasonCommand,
  type HoopLegacyOffseasonCommitInput,
  type HoopLegacyOffseasonReceipt,
  type HoopLegacyPlayoffBatchCommitInput,
  type HoopLegacyPlayoffBatchReceipt,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPlayoffPregameChoiceCommitInput,
  type HoopLegacyPlaystyleCommitInput,
  type HoopLegacyPlaystyleReceipt,
  type HoopLegacyPositionAssignmentCommitInput,
  type HoopLegacyPositionAssignmentReceipt,
  type HoopLegacyPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceReceipt,
  type HoopLegacyRotationAuditionCommitInput,
  type HoopLegacyRotationAuditionReceipt,
  type HoopLegacySeasonBatchCommitInput,
  type HoopLegacySeasonBatchReceipt,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyStartCareerCommitInput,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedDeclineCommitInput,
  type HoopLegacyUndraftedDeclineReceipt,
  type HoopLegacyUndraftedSigningCommitInput,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
  type HoopLegacyUnsignedRecoveryCommitInput,
  type HoopLegacyUnsignedRecoveryReceipt,
  type Id,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON,
  createHoopLegacyFreeAgentOffers,
  evaluateHoopLegacyUnsignedTryout,
  hoopLegacyUnsignedRecoveryOffers,
  spendHoopLegacyCapBreaker,
} from '@hoop-rush/engine';
import type { HoopRushDatabase } from './dexie.ts';
import {
  classifyAdvance,
  SaveConflictError,
  SaveLoadError,
  SaveStaleError,
} from './save-envelope.ts';
import {
  assertSaveSchemaVersion,
  canonicalEquals,
  getParsedRecord,
  parseRecord,
  saveSchemaVersionOf,
  type ParseableSchema,
} from './support.ts';
import {
  hoopLegacyCommandRowSchema,
  hoopLegacyCapBreakerSpendCommandRowSchema,
  hoopLegacyPlaystyleCommandRowSchema,
  hoopLegacyUndraftedDeclineCommandRowSchema,
  hoopLegacyUnsignedRecoveryCommandRowSchema,
  hoopLegacyDraftRecordSchema,
  hoopLegacyEarnedCapBreakerCommandRowSchema,
  hoopLegacyGameFactRecordSchema,
  hoopLegacyOffseasonCommandRowSchema,
  hoopLegacyPlayoffGameRecordSchema,
  hoopLegacyRotationAuditionCommandRowSchema,
  hoopLegacyPositionAssignmentCommandRowSchema,
  hoopLegacySeasonEditionRecordSchema,
  hoopLegacySeasonRecordSchema,
  hoopLegacySeasonSummaryRecordSchema,
  hoopLegacyUniverseRecordSchema,
  type StoredHoopLegacyCommandRow,
  type StoredHoopLegacyDraft,
  type StoredHoopLegacyGameFact,
  type StoredHoopLegacyPlayoffGame,
  type StoredHoopLegacySeason,
  type StoredHoopLegacySeasonEdition,
  type StoredHoopLegacySeasonSummary,
  type StoredHoopLegacyUniverse,
} from '../schemas/hoop-legacy-record.ts';
export type HoopLegacyFixtureCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyFixtureCommitReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyFixtureCommitReceipt };

export type HoopLegacyStartCareerCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyStartCareerReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyStartCareerReceipt };

export type HoopLegacyUndraftedSigningCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyUndraftedSigningReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyUndraftedSigningReceipt };

export type HoopLegacyUndraftedDeclineCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyUndraftedDeclineReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyUndraftedDeclineReceipt };

export type HoopLegacyFreeAgentSigningCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyFreeAgentSigningReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyFreeAgentSigningReceipt };

export type HoopLegacyUnsignedRecoveryCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyUnsignedRecoveryReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyUnsignedRecoveryReceipt };

export type HoopLegacySeasonBatchCommitResult = {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacySeasonBatchReceipt;
};

export type HoopLegacyPregameChoiceCommitResult = {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPregameChoiceReceipt;
};

export type HoopLegacyPlayoffBatchCommitResult = {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyPlayoffBatchReceipt;
};

export type HoopLegacyOffseasonCommitResult = {
  readonly status: 'committed' | 'replayed';
  readonly receipt: HoopLegacyOffseasonReceipt;
};

export interface HoopLegacyOffseasonCommandLookup {
  readonly kind: 'offseason';
  readonly command: HoopLegacyOffseasonCommand;
  readonly receipt: HoopLegacyOffseasonReceipt;
}

export interface HoopLegacyCareerCommandLookup {
  readonly kind:
    | 'start-career'
    | 'undrafted-signing'
    | 'undrafted-decline'
    | 'free-agent-signing'
    | 'rotation-audition'
    | 'position-assignment'
    | 'earned-cap-breaker'
    | 'cap-breaker-spend'
    | 'playstyle'
    | 'unsigned-recovery';
  readonly command:
    | HoopLegacyStartCareerCommitInput['command']
    | HoopLegacyUndraftedSigningCommitInput['command']
    | HoopLegacyUndraftedDeclineCommitInput['command']
    | HoopLegacyFreeAgentSigningCommitInput['command']
    | HoopLegacyRotationAuditionCommitInput['command']
    | HoopLegacyPositionAssignmentCommitInput['command']
    | HoopLegacyEarnedCapBreakerCommitInput['command']
    | HoopLegacyCapBreakerSpendCommitInput['command']
    | HoopLegacyPlaystyleCommitInput['command']
    | HoopLegacyUnsignedRecoveryCommitInput['command'];
  readonly receipt: HoopLegacyCareerCommandReceipt;
}

export type HoopLegacyRotationAuditionCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyRotationAuditionReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyRotationAuditionReceipt };

export type HoopLegacyPositionAssignmentCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyPositionAssignmentReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyPositionAssignmentReceipt };

export type HoopLegacyEarnedCapBreakerCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyEarnedCapBreakerReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyEarnedCapBreakerReceipt };

export type HoopLegacyCapBreakerSpendCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyCapBreakerSpendReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyCapBreakerSpendReceipt };

export type HoopLegacyPlaystyleCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyPlaystyleReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyPlaystyleReceipt };

export interface HoopLegacyFixtureCommandLookup {
  readonly command: HoopLegacyFixtureCommitInput;
  readonly receipt: HoopLegacyFixtureCommitReceipt;
}

export interface HoopLegacySeasonCommandLookup {
  readonly kind: 'season-batch' | 'pregame-choice' | 'playoff-batch';
  readonly command:
    | HoopLegacySeasonBatchCommitInput['command']
    | HoopLegacyPregameChoiceCommitInput['command']
    | HoopLegacyPlayoffBatchCommitInput['command'];
  readonly receipt:
    HoopLegacySeasonBatchReceipt | HoopLegacyPregameChoiceReceipt | HoopLegacyPlayoffBatchReceipt;
}

const MAX_GAME_FACT_PAGE_SIZE = 100;

function unsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Unsupported Hoop Legacy save: ${message}`);
}

function corruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Hoop Legacy save: ${message}`);
}

function parseStored<T>(schema: ParseableSchema<T>, row: unknown, label: string): T {
  assertSaveSchemaVersion(row, HOOP_LEGACY_SAVE_SCHEMA_VERSION, unsupportedSave);
  return parseRecord(schema, row, label, (diagnostic) => corruptSave(diagnostic));
}

function parseUniverseRecord(row: unknown): StoredHoopLegacyUniverse {
  return parseStored(hoopLegacyUniverseRecordSchema, row, 'universe');
}

function parseGameFactRecord(row: unknown): StoredHoopLegacyGameFact {
  return parseStored(hoopLegacyGameFactRecordSchema, row, 'game facts');
}

function parseCommandRow(row: unknown): StoredHoopLegacyCommandRow {
  return parseStored(hoopLegacyCommandRowSchema, row, 'command receipt');
}

function parseDraftRecord(row: unknown): StoredHoopLegacyDraft {
  return parseStored(hoopLegacyDraftRecordSchema, row, 'draft');
}

function parseSeasonRecord(row: unknown): StoredHoopLegacySeason {
  return parseStored(hoopLegacySeasonRecordSchema, row, 'season checkpoint');
}

function parsePlayoffGameRecord(row: unknown): StoredHoopLegacyPlayoffGame {
  return parseStored(hoopLegacyPlayoffGameRecordSchema, row, 'playoff game');
}

function parseSeasonSummaryRecord(row: unknown): StoredHoopLegacySeasonSummary {
  return parseStored(hoopLegacySeasonSummaryRecordSchema, row, 'season summary');
}

function parseSeasonEditionRecord(row: unknown): StoredHoopLegacySeasonEdition {
  return parseStored(hoopLegacySeasonEditionRecordSchema, row, 'season edition');
}

/**
 * Compares everything except the fields a command is allowed to advance. A
 * career command cannot rewrite the pinned source snapshot or the schedule.
 */
function assertOnlyMutableFieldsChanged(
  current: HoopLegacyUniverse,
  next: HoopLegacyUniverse,
): void {
  const expected = {
    ...current,
    revision: next.revision,
    league: next.league,
    career: next.career,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy command attempted to change pinned universe facts');
  }
}

function cappedPlayerOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): {
  readonly player: SimulationPlayer | null;
  readonly developmentCaps?: HoopLegacyDevelopmentCaps;
} {
  const league = universe.league ?? null;
  if (league === null) return { player: null };
  if (league.version === 1) {
    const addition = league.additions.find((candidate) => candidate.player.playerId === playerId);
    if (addition === undefined) return { player: null };
    return {
      player: addition.player,
      ...(addition.developmentCaps === undefined
        ? {}
        : { developmentCaps: addition.developmentCaps }),
    };
  }
  const state =
    league.teams
      .flatMap((team) => team.roster)
      .find((candidate) => candidate.player.playerId === playerId) ??
    league.freeAgents.find((candidate) => candidate.player.playerId === playerId);
  if (state === undefined) return { player: null };
  return {
    player: state.player,
    ...(state.developmentCaps === undefined ? {} : { developmentCaps: state.developmentCaps }),
  };
}

function withControlledDevelopmentCaps(
  universe: HoopLegacyUniverse,
  playerId: string,
  developmentCaps: HoopLegacyDevelopmentCaps,
): HoopLegacyUniverse {
  const league = universe.league ?? null;
  if (league === null) {
    throw new SaveConflictError('Hoop Legacy cap breaker needs a live league');
  }
  if (league.version === 1) {
    return {
      ...universe,
      league: {
        ...league,
        additions: league.additions.map((addition) =>
          addition.player.playerId === playerId ? { ...addition, developmentCaps } : addition,
        ),
      },
    };
  }
  return {
    ...universe,
    league: {
      ...league,
      teams: league.teams.map((team) => ({
        ...team,
        roster: team.roster.map((state) =>
          state.player.playerId === playerId ? { ...state, developmentCaps } : state,
        ),
      })),
      freeAgents: league.freeAgents.map((state) =>
        state.player.playerId === playerId ? { ...state, developmentCaps } : state,
      ),
    },
  };
}

function withControlledPlaystyleTendencies(
  universe: HoopLegacyUniverse,
  playerId: string,
  tendencies: Readonly<Partial<SimulationPlayer['tendencies']>>,
): HoopLegacyUniverse {
  const league = universe.league ?? null;
  if (league === null) {
    throw new SaveConflictError('Hoop Legacy playstyle update needs a live league');
  }
  const withTendencies = (player: SimulationPlayer): SimulationPlayer => ({
    ...player,
    tendencies: { ...player.tendencies, ...tendencies },
  });
  if (league.version === 1) {
    return {
      ...universe,
      league: {
        ...league,
        additions: league.additions.map((addition) =>
          addition.player.playerId === playerId
            ? { ...addition, player: withTendencies(addition.player) }
            : addition,
        ),
      },
    };
  }
  const withStateTendencies = <T extends { readonly player: SimulationPlayer }>(state: T): T =>
    state.player.playerId === playerId ? { ...state, player: withTendencies(state.player) } : state;
  return {
    ...universe,
    league: {
      ...league,
      teams: league.teams.map((team) => ({
        ...team,
        roster: team.roster.map(withStateTendencies),
      })),
      freeAgents: league.freeAgents.map(withStateTendencies),
    },
  };
}

function assertDraftTransition(
  current: HoopLegacyDraftFacts,
  next: HoopLegacyDraftFacts,
  signing: {
    readonly franchiseId: string;
    readonly contractKind: string;
    readonly signedAtIso: string;
  },
): void {
  const expected = {
    ...current,
    signedFranchiseId: signing.franchiseId,
    signedContractKind: signing.contractKind,
    signedAtIso: signing.signedAtIso,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy command attempted to change recorded draft facts');
  }
}

/**
 * Cheap raw-row check for the player read: the row is still unparsed storage, so
 * this inspects only the box identity fields and never trusts the shape beyond
 * locating a player id. A malformed row that survives this check still fails the
 * record parse below.
 */
function rawFactsCreditPlayer(raw: unknown, playerId: string): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const facts = (raw as { readonly facts?: unknown }).facts;
  if (typeof facts !== 'object' || facts === null) return false;
  const playerStats = (facts as { readonly playerStats?: unknown }).playerStats;
  if (typeof playerStats !== 'object' || playerStats === null) return false;
  const sides = playerStats as { readonly home?: unknown; readonly away?: unknown };
  for (const side of [sides.home, sides.away]) {
    if (!Array.isArray(side)) continue;
    for (const line of side) {
      if (
        typeof line === 'object' &&
        line !== null &&
        (line as { readonly playerId?: unknown }).playerId === playerId
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The committed boxes of the snapshot's saved season that credit one player.
 * The snapshot fixes both the season and its cursor, so every caller reads the
 * same bounded range the season identity came from.
 */
async function listPlayerSeasonGameFacts(
  db: HoopRushDatabase,
  universe: HoopLegacyUniverse,
  player: string,
): Promise<HoopLegacyGameFacts[]> {
  const lastOrder = universe.nextFixtureIndex - 1;
  if (lastOrder < 0) return [];
  const rows = await db.hoopLegacyGameFacts
    .where('[universeId+seasonKey+scheduleOrder]')
    .between(
      [universe.universeId, universe.seasonKey, 0],
      [universe.universeId, universe.seasonKey, lastOrder],
      true,
      true,
    )
    .toArray();
  const facts: HoopLegacyGameFacts[] = [];
  for (const raw of rows) {
    if (!rawFactsCreditPlayer(raw, player)) continue;
    const row = parseGameFactRecord(raw);
    verifyFactsMatchSchedule(universe, row.facts);
    facts.push(row.facts);
  }
  return facts.sort((left, right) => left.scheduleOrder - right.scheduleOrder);
}

function verifyFactsMatchSchedule(universe: HoopLegacyUniverse, facts: HoopLegacyGameFacts): void {
  const scheduled = universe.fixtures[facts.scheduleOrder];
  if (
    scheduled === undefined ||
    facts.scheduleOrder >= universe.nextFixtureIndex ||
    scheduled.fixtureId !== facts.fixtureId ||
    facts.seasonKey !== universe.seasonKey ||
    scheduled.homeFranchiseId !== facts.homeFranchiseId ||
    scheduled.awayFranchiseId !== facts.awayFranchiseId
  ) {
    throw corruptSave(`game facts for fixture ${facts.fixtureId} do not match the saved schedule`);
  }
}

function leagueWithDevelopment(
  league: HoopLegacyUniverse['league'],
  development: HoopLegacyDevelopmentRecap,
): HoopLegacyUniverse['league'] {
  if (league === undefined) return league;
  if (league.version === 2) {
    const target = league.teams
      .flatMap((team) => team.roster)
      .find((state) => state.player.playerId === development.playerId);
    if (target === undefined) {
      throw new SaveConflictError('Hoop Legacy development lost its controlled athlete');
    }
    if (
      target.player.ratings[development.rating] !== development.before ||
      (target.player.overall !== undefined && target.player.overall !== development.overallBefore)
    ) {
      throw new SaveConflictError('Hoop Legacy development started from different ratings');
    }
    const teams = league.teams.map((team) => ({
      ...team,
      roster: team.roster.map((state) =>
        state === target
          ? {
              ...state,
              player: {
                ...state.player,
                ratings: { ...state.player.ratings, [development.rating]: development.after },
                overall: development.overallAfter,
              },
            }
          : state,
      ),
    }));
    return { ...league, teams };
  }
  const target = league.additions.find(
    (addition) => addition.player.playerId === development.playerId,
  );
  if (target === undefined) {
    throw new SaveConflictError('Hoop Legacy development lost its controlled athlete');
  }
  if (
    target.player.ratings[development.rating] !== development.before ||
    (target.player.overall !== undefined && target.player.overall !== development.overallBefore)
  ) {
    throw new SaveConflictError('Hoop Legacy development started from different ratings');
  }
  const additions = league.additions.map((addition) =>
    addition === target
      ? {
          ...addition,
          player: {
            ...addition.player,
            ratings: { ...addition.player.ratings, [development.rating]: development.after },
            overall: development.overallAfter,
          },
        }
      : addition,
  );
  return { ...league, additions };
}

function assertSeasonUniverseTransition(
  current: HoopLegacyUniverse,
  next: HoopLegacyUniverse,
  development?: HoopLegacyDevelopmentRecap | null,
): void {
  const expected = {
    ...current,
    revision: next.revision,
    nextFixtureIndex: next.nextFixtureIndex,
    ...(development == null || !development.applied
      ? {}
      : { league: leagueWithDevelopment(current.league, development) }),
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy season command changed pinned universe facts');
  }
}

function assertFactHealthRows(
  facts: readonly {
    readonly dayOffset: number;
    readonly homeFranchiseId: string;
    readonly awayFranchiseId: string;
    readonly health: HoopLegacyGameFacts['health'];
  }[],
): void {
  for (const fact of facts) {
    if (
      fact.health.home.teamId !== fact.homeFranchiseId ||
      fact.health.away.teamId !== fact.awayFranchiseId ||
      fact.health.home.throughDay !== fact.dayOffset ||
      fact.health.away.throughDay !== fact.dayOffset
    ) {
      throw corruptSave('game facts carry health for a different fixture or day');
    }
  }
}

function assertHealthFold(input: {
  readonly current: HoopLegacySeasonCheckpoint['health'];
  readonly facts: readonly {
    readonly homeFranchiseId: string;
    readonly awayFranchiseId: string;
    readonly health: HoopLegacyGameFacts['health'];
  }[];
  readonly next: HoopLegacySeasonCheckpoint['health'];
}): void {
  const folded: Record<string, HoopLegacyGameFacts['health']['home']> = {
    ...(input.current ?? {}),
  };
  for (const fact of input.facts) {
    folded[fact.homeFranchiseId] = fact.health.home;
    folded[fact.awayFranchiseId] = fact.health.away;
  }
  if (!canonicalEquals(folded, input.next ?? {})) {
    throw corruptSave('the committed season health does not fold the game outcomes');
  }
}

function assertRegularBatchFacts(
  universe: HoopLegacyUniverse,
  facts: readonly HoopLegacyGameFacts[],
): void {
  facts.forEach((fact, index) => {
    const scheduled = universe.fixtures[universe.nextFixtureIndex + index];
    if (
      scheduled === undefined ||
      fact.scheduleOrder !== universe.nextFixtureIndex + index ||
      scheduled.fixtureId !== fact.fixtureId ||
      fact.seasonKey !== universe.seasonKey ||
      scheduled.homeFranchiseId !== fact.homeFranchiseId ||
      scheduled.awayFranchiseId !== fact.awayFranchiseId
    ) {
      throw corruptSave(`game facts for fixture ${fact.fixtureId} do not match the next schedule`);
    }
  });
  assertFactHealthRows(facts);
}

function assertSeasonCheckpointTransition(input: {
  readonly current: StoredHoopLegacySeason | null;
  readonly next: HoopLegacySeasonCheckpoint;
  readonly allowInitial: boolean;
  readonly allowPlayoffProgress: boolean;
}): void {
  const { current, next } = input;
  if (current === null) {
    if (!input.allowInitial) {
      throw corruptSave('the season checkpoint is missing');
    }
    if (
      next.stage !== 'complete' &&
      (next.championFranchiseId !== null ||
        next.runnerUpFranchiseId !== null ||
        next.summaryId !== null ||
        next.completedAtIso !== null)
    ) {
      throw corruptSave('a new season checkpoint cannot start with completed facts');
    }
    return;
  }
  const before = current.checkpoint;
  if (before.universeId !== next.universeId || before.seasonKey !== next.seasonKey) {
    throw new SaveConflictError('Hoop Legacy season checkpoint changed its universe or season');
  }
  if (before.pendingDecision !== null) {
    throw new SaveConflictError('Hoop Legacy season still has a pending decision');
  }
  const allowed =
    before.stage === 'regular-season' &&
    (next.stage === 'regular-season' || next.stage === 'postseason')
      ? true
      : before.stage === 'postseason' && (next.stage === 'postseason' || next.stage === 'complete');
  if (!allowed) {
    throw new SaveConflictError(
      `Hoop Legacy cannot advance the season from ${before.stage} to ${next.stage}`,
    );
  }
  const expected = {
    ...before,
    stage: next.stage,
    pendingDecision: next.pendingDecision,
    pendingDevelopment: next.pendingDevelopment,
    lastDevelopment: next.lastDevelopment,
    health: next.health,
    updatedAtIso: next.updatedAtIso,
    ...(input.allowPlayoffProgress
      ? {
          playoffGamesPlayed: next.playoffGamesPlayed,
          championFranchiseId: next.championFranchiseId,
          runnerUpFranchiseId: next.runnerUpFranchiseId,
          summaryId: next.summaryId,
          completedAtIso: next.completedAtIso,
        }
      : {}),
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy season command changed a settled checkpoint field');
  }
}

function assertChoiceCheckpointTransition(input: {
  readonly current: StoredHoopLegacySeason | null;
  readonly next: HoopLegacySeasonCheckpoint;
  readonly regular: boolean;
}): void {
  const { current, next } = input;
  if (current === null || current.checkpoint.pendingDecision === null) {
    throw corruptSave('the pregame choice has no stored decision');
  }
  const before = current.checkpoint;
  const beforeDecision = before.pendingDecision;
  if (beforeDecision === null) {
    throw corruptSave('the pregame choice has no stored decision');
  }
  if (before.stage !== (input.regular ? 'regular-season' : 'postseason')) {
    throw new SaveConflictError('Hoop Legacy pregame choice is in the wrong season stage');
  }
  if (next.pendingDecision !== null) {
    // A choice may land on the next immediate meaningful decision.
    if (next.pendingDecision.phase !== beforeDecision.phase) {
      throw new SaveConflictError('Hoop Legacy choice changed the decision phase');
    }
  }
  const expected = {
    ...before,
    stage: next.stage,
    pendingDecision: next.pendingDecision,
    pendingDevelopment: next.pendingDevelopment,
    lastDevelopment: next.lastDevelopment,
    playoffGamesPlayed: next.playoffGamesPlayed,
    health: next.health,
    updatedAtIso: next.updatedAtIso,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy choice changed a settled checkpoint field');
  }
  if (input.regular) {
    if (next.playoffGamesPlayed !== 0) {
      throw corruptSave('a regular-season choice cannot start the postseason');
    }
    if (next.stage !== 'regular-season' && next.stage !== 'postseason') {
      throw new SaveConflictError('a regular-season choice left an invalid season stage');
    }
  } else if (next.stage !== 'postseason') {
    throw new SaveConflictError('a playoff choice cannot end the season by itself');
  }
}

function hoopLegacyUniverseDeletionTables(db: HoopRushDatabase) {
  return [
    db.hoopLegacyUniverses,
    db.hoopLegacyGameFacts,
    db.hoopLegacyCommands,
    db.hoopLegacyDrafts,
    db.hoopLegacySeasons,
    db.hoopLegacyPlayoffGames,
    db.hoopLegacySeasonSummaries,
    db.hoopLegacySeasonEditions,
    db.hoopLegacyUniverseLibrary,
  ];
}

async function deleteHoopLegacyUniverseRows(db: HoopRushDatabase, key: Id): Promise<void> {
  await db.hoopLegacyGameFacts.where('universeId').equals(key).delete();
  await db.hoopLegacyCommands.where('universeId').equals(key).delete();
  await db.hoopLegacyDrafts.where('universeId').equals(key).delete();
  await db.hoopLegacySeasons.where('universeId').equals(key).delete();
  await db.hoopLegacyPlayoffGames.where('universeId').equals(key).delete();
  await db.hoopLegacySeasonSummaries.where('universeId').equals(key).delete();
  await db.hoopLegacySeasonEditions.where('universeId').equals(key).delete();
  await db.hoopLegacyUniverseLibrary.delete(key);
  await db.hoopLegacyUniverses.delete(key);
}

export class DexieHoopLegacyUniverseRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  async create(universe: HoopLegacyUniverse): Promise<HoopLegacyUniverse> {
    const validated = hoopLegacyUniverseSchema.parse(universe);
    if (validated.revision !== 0 || validated.nextFixtureIndex !== 0) {
      throw new Error('a new Hoop Legacy universe must start at revision 0 before fixture 0');
    }
    const {
      hoopLegacyUniverses,
      hoopLegacyGameFacts,
      hoopLegacyCommands,
      hoopLegacyDrafts,
      hoopLegacySeasons,
      hoopLegacyPlayoffGames,
      hoopLegacySeasonSummaries,
      hoopLegacySeasonEditions,
    } = this.db;
    const outcome = await this.db.transaction(
      'rw',
      [
        hoopLegacyUniverses,
        hoopLegacyGameFacts,
        hoopLegacyCommands,
        hoopLegacyDrafts,
        hoopLegacySeasons,
        hoopLegacyPlayoffGames,
        hoopLegacySeasonSummaries,
        hoopLegacySeasonEditions,
      ],
      async (): Promise<HoopLegacyUniverse | Error> => {
        const existing = await hoopLegacyUniverses.get(validated.universeId);
        if (existing !== undefined) {
          const stored = parseUniverseRecord(existing);
          return canonicalEquals(stored.universe, validated)
            ? stored.universe
            : new SaveConflictError(
                `Hoop Legacy universe ${validated.universeId} already exists with different state`,
              );
        }
        if (
          (await hoopLegacyGameFacts.where('universeId').equals(validated.universeId).count()) >
            0 ||
          (await hoopLegacyCommands.where('universeId').equals(validated.universeId).count()) > 0 ||
          (await hoopLegacyDrafts.where('universeId').equals(validated.universeId).count()) > 0 ||
          (await hoopLegacySeasons.where('universeId').equals(validated.universeId).count()) > 0 ||
          (await hoopLegacyPlayoffGames.where('universeId').equals(validated.universeId).count()) >
            0 ||
          (await hoopLegacySeasonSummaries
            .where('universeId')
            .equals(validated.universeId)
            .count()) > 0 ||
          (await hoopLegacySeasonEditions
            .where('universeId')
            .equals(validated.universeId)
            .count()) > 0
        ) {
          return corruptSave(`universe ${validated.universeId} has records without a checkpoint`);
        }
        await hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.universeId,
            universe: validated,
          }),
        );
        return validated;
      },
    );
    if (outcome instanceof Error) throw outcome;
    return outcome;
  }

  async delete(universeId: string): Promise<void> {
    const key = idSchema.parse(universeId);
    await this.db.transaction('rw', hoopLegacyUniverseDeletionTables(this.db), async () => {
      await deleteHoopLegacyUniverseRows(this.db, key);
    });
  }

  /**
   * Deletes only a recognized earlier-version V1 save. The envelope check and
   * every scoped delete share one transaction, so a stale library row or a
   * second tab that replaced this key with a playable save is never deleted.
   */
  async deleteUnavailable(universeId: string): Promise<boolean> {
    const key = idSchema.parse(universeId);
    return this.db.transaction(
      'rw',
      hoopLegacyUniverseDeletionTables(this.db),
      async (): Promise<boolean> => {
        const row = await this.db.hoopLegacyUniverses.get(key);
        if (row === undefined) return false;
        const version = saveSchemaVersionOf(row);
        if (version === null || !isHoopLegacyEarlierSaveSchemaVersion(version)) return false;
        await deleteHoopLegacyUniverseRows(this.db, key);
        return true;
      },
    );
  }

  async open(universeId: string): Promise<HoopLegacyUniverse | null> {
    const key = idSchema.parse(universeId);
    const row = await getParsedRecord(this.db.hoopLegacyUniverses, key, parseUniverseRecord);
    return row?.universe ?? null;
  }

  async commitFixture(input: HoopLegacyFixtureCommitInput): Promise<HoopLegacyFixtureCommitResult> {
    const validated = hoopLegacyFixtureCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons],
      async (): Promise<HoopLegacyFixtureCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null && storedCommand.kind !== 'fixture') {
          throw new SaveConflictError(
            `Hoop Legacy command ${validated.commandId} already belongs to another operation`,
          );
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          validated.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${validated.universeId} does not exist`);
        }
        const universe = checkpoint.universe;
        const season = await getParsedRecord(
          hoopLegacySeasons,
          validated.universeId,
          parseSeasonRecord,
        );
        if (
          season !== null &&
          (season.checkpoint.stage !== 'regular-season' ||
            season.checkpoint.pendingDecision !== null)
        ) {
          throw new SaveConflictError(
            'Hoop Legacy uses the season command path once a season decision is pending',
          );
        }
        const decision = classifyAdvance({
          stored: storedCommand,
          incoming: validated,
          expectedHead: validated.expectedRevision,
          currentHead: universe.revision,
          payloadOf: (row) => row.input,
          incomingPayloadOf: (commit) => commit,
          resultOf: (row) => row.receipt,
        });
        if (decision.kind === 'replayed') {
          return { status: 'replayed', receipt: decision.result };
        }
        if (decision.kind === 'conflict') {
          throw new SaveConflictError(
            `Hoop Legacy command ${validated.commandId} was reused with a different payload`,
          );
        }
        if (decision.kind === 'stale') {
          throw new SaveStaleError(
            `Hoop Legacy command ${validated.commandId} expected revision ${String(validated.expectedRevision)} but the universe is at ${String(universe.revision)}`,
            { expected: validated.expectedRevision, actual: universe.revision },
          );
        }

        if (universe.nextFixtureIndex >= universe.fixtures.length) {
          throw new SaveConflictError(
            `Hoop Legacy season ${universe.seasonKey} is already complete`,
          );
        }
        const scheduled = universe.fixtures[universe.nextFixtureIndex];
        if (
          scheduled === undefined ||
          validated.facts.scheduleOrder !== universe.nextFixtureIndex ||
          validated.facts.fixtureId !== scheduled.fixtureId ||
          validated.facts.seasonKey !== universe.seasonKey ||
          validated.facts.homeFranchiseId !== scheduled.homeFranchiseId ||
          validated.facts.awayFranchiseId !== scheduled.awayFranchiseId
        ) {
          throw new SaveConflictError(
            `Hoop Legacy fixture ${validated.facts.fixtureId} is not the next scheduled fixture`,
          );
        }
        const existingFact = await hoopLegacyGameFacts.get([
          validated.universeId,
          validated.facts.fixtureId,
        ]);
        if (existingFact !== undefined) {
          parseGameFactRecord(existingFact);
          throw new SaveConflictError(
            `Hoop Legacy fixture ${validated.facts.fixtureId} already has stored game facts`,
          );
        }

        const receipt = hoopLegacyFixtureCommitReceiptSchema.parse({
          commandId: validated.commandId,
          universeId: validated.universeId,
          fixtureId: validated.facts.fixtureId,
          scheduleOrder: validated.facts.scheduleOrder,
          revisionBefore: universe.revision,
          revisionAfter: universe.revision + 1,
          nextFixtureIndex: universe.nextFixtureIndex + 1,
        });
        const nextUniverse = hoopLegacyUniverseSchema.parse({
          ...universe,
          revision: receipt.revisionAfter,
          nextFixtureIndex: receipt.nextFixtureIndex,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: validated.commandId,
          universeId: validated.universeId,
          kind: 'fixture',
          input: validated,
          receipt,
        });
        const factRow = hoopLegacyGameFactRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: validated.universeId,
          seasonKey: validated.facts.seasonKey,
          fixtureId: validated.facts.fixtureId,
          scheduleOrder: validated.facts.scheduleOrder,
          facts: validated.facts,
        });
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: validated.universeId,
          universe: nextUniverse,
        });

        await hoopLegacyGameFacts.put(factRow);
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async getDraft(universeId: string, draftId: string): Promise<HoopLegacyDraftFacts | null> {
    const key = idSchema.parse(universeId);
    const draftKey = idSchema.parse(draftId);
    const row = await getParsedRecord(this.db.hoopLegacyDrafts, [key, draftKey], parseDraftRecord);
    return row?.draft ?? null;
  }

  async getCareerCommand(commandId: string): Promise<HoopLegacyCareerCommandLookup | null> {
    const key = commandIdSchema.parse(commandId);
    const row = await getParsedRecord(this.db.hoopLegacyCommands, key, parseCommandRow);
    if (
      row === null ||
      (row.kind !== 'start-career' &&
        row.kind !== 'undrafted-signing' &&
        row.kind !== 'undrafted-decline' &&
        row.kind !== 'free-agent-signing' &&
        row.kind !== 'rotation-audition' &&
        row.kind !== 'position-assignment' &&
        row.kind !== 'earned-cap-breaker' &&
        row.kind !== 'cap-breaker-spend' &&
        row.kind !== 'playstyle' &&
        row.kind !== 'unsigned-recovery')
    ) {
      return null;
    }
    return {
      kind: row.kind,
      command: row.input,
      receipt: row.receipt,
    };
  }

  async commitStartCareer(
    input: HoopLegacyStartCareerCommitInput,
  ): Promise<HoopLegacyStartCareerCommitResult> {
    const validated = hoopLegacyStartCareerCommitInputSchema.parse(input);
    const { command, universe, draft } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts],
      async (): Promise<HoopLegacyStartCareerCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'start-career' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different career request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy career expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (current.nextFixtureIndex !== 0 || (current.career ?? null) !== null) {
          throw new SaveConflictError('Hoop Legacy career can only start before the first fixture');
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy career entry must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null) {
          throw corruptSave('career entry is missing its career state');
        }
        const existingDraft = await hoopLegacyDrafts.get([command.universeId, draft.draftId]);
        if (existingDraft !== undefined) {
          parseDraftRecord(existingDraft);
          throw new SaveConflictError(`Hoop Legacy draft ${draft.draftId} already exists`);
        }
        const receipt = {
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          draftId: draft.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          outcomeKind: draft.userOutcome.kind,
          placementFranchiseId:
            draft.userOutcome.kind === 'drafted' ? draft.userOutcome.franchiseId : null,
        };
        const draftRow = hoopLegacyDraftRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          draftId: draft.draftId,
          draft,
        });
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'start-career',
          input: command,
          receipt,
        });

        await hoopLegacyDrafts.put(draftRow);
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitUndraftedSigning(
    input: HoopLegacyUndraftedSigningCommitInput,
  ): Promise<HoopLegacyUndraftedSigningCommitResult> {
    const validated = hoopLegacyUndraftedSigningCommitInputSchema.parse(input);
    const { command, universe, draft } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts],
      async (): Promise<HoopLegacyUndraftedSigningCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'undrafted-signing' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different signing request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy signing expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        const currentCareer = current.career ?? null;
        if (currentCareer === null || currentCareer.status !== 'awaiting-signing') {
          throw new SaveConflictError('Hoop Legacy career is not awaiting a signing decision');
        }
        if (currentCareer.draftId !== command.draftId) {
          throw new SaveConflictError('Hoop Legacy signing names a different draft');
        }
        const storedDraft = await getParsedRecord(
          hoopLegacyDrafts,
          [command.universeId, command.draftId],
          parseDraftRecord,
        );
        if (storedDraft === null) {
          throw corruptSave(`draft ${command.draftId} is missing`);
        }
        if (storedDraft.draft.signedFranchiseId !== null) {
          throw new SaveConflictError(`draft ${command.draftId} is already signed`);
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy signing must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        assertDraftTransition(storedDraft.draft, draft, {
          franchiseId: command.franchiseId,
          contractKind: command.contractKind,
          signedAtIso: command.signedAtIso,
        });
        const career = universe.career ?? null;
        if (career === null) {
          throw corruptSave('signing is missing its career state');
        }
        const receipt = {
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          draftId: draft.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          franchiseId: command.franchiseId,
          contractKind: command.contractKind,
        };
        const draftRow = hoopLegacyDraftRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          draftId: draft.draftId,
          draft,
        });
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'undrafted-signing',
          input: command,
          receipt,
        });

        await hoopLegacyDrafts.put(draftRow);
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitUndraftedDecline(
    input: HoopLegacyUndraftedDeclineCommitInput,
  ): Promise<HoopLegacyUndraftedDeclineCommitResult> {
    const validated = hoopLegacyUndraftedDeclineCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyUndraftedDeclineCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'undrafted-decline' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different decline request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy decline expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        const currentCareer = current.career ?? null;
        if (currentCareer === null || currentCareer.status !== 'awaiting-signing') {
          throw new SaveConflictError('Hoop Legacy career is not awaiting a signing decision');
        }
        if (currentCareer.draftId !== command.draftId) {
          throw new SaveConflictError('Hoop Legacy decline names a different draft');
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy decline must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null) {
          throw corruptSave('decline is missing its career state');
        }
        if (
          career.controlledPlayerId !== currentCareer.controlledPlayerId ||
          career.controlledPersonId !== currentCareer.controlledPersonId ||
          career.controlledPlayerVersionId !== currentCareer.controlledPlayerVersionId ||
          career.draftId !== currentCareer.draftId ||
          career.careerId !== currentCareer.careerId
        ) {
          throw new SaveConflictError('Hoop Legacy decline cannot change the saved identity');
        }
        if (
          career.status !== 'free-agent' ||
          career.placement !== null ||
          career.role !== null ||
          career.pendingOffers.length > 0
        ) {
          throw new SaveConflictError('Hoop Legacy decline must leave an unsigned free agent');
        }
        const league = universe.league;
        if (league?.version !== 2) {
          throw new SaveConflictError('Hoop Legacy decline needs a canonical league');
        }
        const freeAgent = league.freeAgents.find(
          (candidate) => candidate.player.playerId === career.controlledPlayerId,
        );
        if (
          freeAgent === undefined ||
          freeAgent.personId !== career.controlledPersonId ||
          freeAgent.player.playerVersionId !== career.controlledPlayerVersionId
        ) {
          throw new SaveConflictError(
            'Hoop Legacy decline must keep the athlete in free agency under his saved identity',
          );
        }
        if (
          league.teams.some((team) =>
            team.roster.some((state) => state.player.playerId === career.controlledPlayerId),
          )
        ) {
          throw new SaveConflictError(
            'Hoop Legacy declined athlete cannot also hold a roster assignment',
          );
        }
        const expectedReceipt = hoopLegacyUndraftedDeclineReceiptSchema.parse({
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          draftId: career.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          declinedAtIso: command.declinedAtIso,
        });
        if (!canonicalEquals(expectedReceipt, receipt)) {
          throw new SaveConflictError('Hoop Legacy decline receipt does not match the command');
        }
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyUndraftedDeclineCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'undrafted-decline',
          input: command,
          receipt,
        });
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitFreeAgentSigning(
    input: HoopLegacyFreeAgentSigningCommitInput,
  ): Promise<HoopLegacyFreeAgentSigningCommitResult> {
    const validated = hoopLegacyFreeAgentSigningCommitInputSchema.parse(input);
    const { command, universe } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyFreeAgentSigningCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'free-agent-signing' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different free-agent signing request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy free-agent signing expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        const currentCareer = current.career ?? null;
        if (currentCareer === null || currentCareer.status !== 'free-agent') {
          throw new SaveConflictError('Hoop Legacy career is not an unsigned free agent');
        }
        const league = current.league;
        if (league?.version !== 2) {
          throw new SaveConflictError('Hoop Legacy free-agent signing needs a canonical league');
        }
        if (
          !league.freeAgents.some(
            (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
          )
        ) {
          throw new SaveConflictError('Hoop Legacy controlled player is not in free agency');
        }
        const storedOffers = currentCareer.freeAgentOffers ?? [];
        if (
          storedOffers.length > 0 &&
          !storedOffers.some((offer) => canonicalEquals(offer, command.offer))
        ) {
          throw new SaveConflictError('Hoop Legacy signing offer is not on the saved market');
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy free-agent signing must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null) {
          throw corruptSave('free-agent signing is missing its career state');
        }
        const currentGrants = currentCareer.capBreakerGrants ?? [];
        const nextGrants = career.capBreakerGrants ?? [];
        const contractGrant = nextGrants.find(
          (grant) =>
            grant.source.kind === 'contract' && grant.source.offerId === command.offer.offerId,
        );
        const currentFreeAgent = league.freeAgents.find(
          (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
        );
        const cappedStandard =
          current.universeKind === 'standard' && currentFreeAgent?.developmentCaps !== undefined;
        if (command.offer.perk === 'cap-breaker' && cappedStandard) {
          if (
            contractGrant === undefined ||
            contractGrant.spent !== null ||
            currentGrants.some((grant) => grant.grantId === contractGrant.grantId) ||
            !canonicalEquals([...currentGrants, contractGrant], nextGrants)
          ) {
            throw new SaveConflictError(
              'Hoop Legacy free-agent signing must grant exactly one unspent cap breaker',
            );
          }
        } else if (!canonicalEquals(currentGrants, nextGrants)) {
          throw new SaveConflictError(
            'Hoop Legacy ordinary free-agent signing cannot grant a cap breaker',
          );
        }
        const receipt = hoopLegacyFreeAgentSigningReceiptSchema.parse({
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: universe.revision,
          draftId: career.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          offerId: command.offer.offerId,
          franchiseId: command.offer.franchiseId,
          yearsRemaining: command.offer.yearsRemaining,
          annualSalary: command.offer.annualSalary,
          ...(contractGrant === undefined ? {} : { capBreakerGrantId: contractGrant.grantId }),
        });
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'free-agent-signing',
          input: command,
          receipt,
        });

        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitUnsignedRecovery(
    input: HoopLegacyUnsignedRecoveryCommitInput,
  ): Promise<HoopLegacyUnsignedRecoveryCommitResult> {
    const validated = hoopLegacyUnsignedRecoveryCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyUnsignedRecoveryCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'unsigned-recovery' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different unsigned-recovery request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy unsigned-recovery expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy unsigned-recovery must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const currentCareer = current.career ?? null;
        const nextCareer = universe.career ?? null;
        if (currentCareer === null || nextCareer === null) {
          throw corruptSave('unsigned-recovery is missing its career state');
        }
        if (currentCareer.status !== 'free-agent' || nextCareer.status !== 'free-agent') {
          throw new SaveConflictError('Hoop Legacy recovery requires an unsigned free agent');
        }
        const league = current.league;
        if (league?.version !== 2) {
          throw new SaveConflictError('Hoop Legacy recovery needs a canonical league');
        }
        const state = league.freeAgents.find(
          (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
        );
        if (state === undefined) {
          throw new SaveConflictError('Hoop Legacy controlled player is not in free agency');
        }
        const team = league.teams.find(
          (candidate) => candidate.franchiseId === command.franchiseId,
        );
        if (team === undefined) {
          throw new SaveConflictError(
            `Hoop Legacy franchise ${command.franchiseId} is not a live franchise`,
          );
        }
        if (team.roster.length >= HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
          throw new SaveConflictError(
            `Hoop Legacy franchise ${command.franchiseId} has no opening for a tryout`,
          );
        }
        const previousAttempts = currentCareer.unsignedRecoveryAttempts ?? [];
        const attemptsThisSeason = previousAttempts.filter(
          (attempt) => attempt.seasonKey === current.seasonKey,
        ).length;
        if (attemptsThisSeason >= HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON) {
          throw new SaveConflictError('Hoop Legacy athlete has used every tryout this season');
        }
        const result = evaluateHoopLegacyUnsignedTryout({
          seed: current.seed,
          seasonKey: current.seasonKey,
          player: {
            player: state.player,
            age: state.age,
            ...(state.developmentCaps === undefined
              ? {}
              : { developmentCaps: state.developmentCaps }),
          },
          team: {
            franchiseId: command.franchiseId,
            roster: team.roster.map((candidate) => ({
              player: candidate.player,
              age: candidate.age,
            })),
          },
          focusRating: command.focusRating,
        });
        const expectedOfferId = result.offer?.offerId ?? null;
        if (
          receipt.seasonKey !== current.seasonKey ||
          receipt.franchiseId !== command.franchiseId ||
          receipt.focusRating !== command.focusRating ||
          receipt.outcome !== result.outcome ||
          receipt.offerId !== expectedOfferId ||
          receipt.ratingBefore !== result.ratingBefore ||
          receipt.ratingAfter !== result.ratingAfter ||
          receipt.cap !== result.cap ||
          receipt.overallBefore !== result.overallBefore ||
          receipt.overallAfter !== result.overallAfter ||
          receipt.committedAtIso !== command.committedAtIso
        ) {
          throw new SaveConflictError(
            'Hoop Legacy recovery receipt does not match the saved tryout evidence',
          );
        }
        const attempt = (nextCareer.unsignedRecoveryAttempts ?? []).find(
          (candidate) => candidate.attemptId === receipt.attemptId,
        );
        if (
          attempt === undefined ||
          attempt.commandId !== command.commandId ||
          attempt.seasonKey !== receipt.seasonKey ||
          attempt.franchiseId !== command.franchiseId ||
          attempt.focusRating !== command.focusRating ||
          attempt.outcome !== result.outcome ||
          attempt.fit !== result.fit ||
          attempt.evidenceScore !== result.evidenceScore ||
          attempt.bar !== result.bar ||
          attempt.ratingBefore !== result.ratingBefore ||
          attempt.ratingAfter !== result.ratingAfter ||
          attempt.cap !== result.cap ||
          attempt.overallBefore !== result.overallBefore ||
          attempt.overallAfter !== result.overallAfter ||
          attempt.offerId !== expectedOfferId ||
          attempt.reason !== result.reason ||
          attempt.committedAtIso !== command.committedAtIso
        ) {
          throw new SaveConflictError(
            'Hoop Legacy recovery attempt does not match the saved tryout evidence',
          );
        }
        const storedOffers = currentCareer.freeAgentOffers ?? [];
        const materializedOffers =
          storedOffers.length > 0
            ? storedOffers
            : createHoopLegacyFreeAgentOffers({
                seed: current.seed,
                seasonKey: current.seasonKey,
                player: { player: state.player, age: state.age },
                teams: league.teams.map((candidate) => ({
                  franchiseId: candidate.franchiseId,
                  roster: candidate.roster.map((player) => ({
                    player: player.player,
                    age: player.age,
                  })),
                })),
              });
        const offers = hoopLegacyUnsignedRecoveryOffers({
          currentOffers: materializedOffers,
          franchiseId: command.franchiseId,
          offer: result.offer,
        });
        const expectedState = {
          ...state,
          player: {
            ...state.player,
            ratings: { ...state.player.ratings, [command.focusRating]: result.ratingAfter },
            overall: result.overallAfter,
          },
        };
        const expected = {
          ...current,
          revision: current.revision + 1,
          league: {
            ...league,
            freeAgents: league.freeAgents.map((candidate) =>
              candidate.player.playerId === currentCareer.controlledPlayerId
                ? expectedState
                : candidate,
            ),
          },
          career: {
            ...currentCareer,
            freeAgentOffers: offers.map((offer) => ({ ...offer, role: { ...offer.role } })),
            unsignedRecoveryAttempts: [...previousAttempts, attempt].slice(-24),
          },
        };
        if (!canonicalEquals(expected, universe)) {
          throw new SaveConflictError(
            'Hoop Legacy unsigned-recovery attempted to change unrelated facts',
          );
        }
        const receiptRow = hoopLegacyUnsignedRecoveryReceiptSchema.parse(receipt);
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyUnsignedRecoveryCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'unsigned-recovery',
          input: command,
          receipt: receiptRow,
        });
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitRotationAudition(
    input: HoopLegacyRotationAuditionCommitInput,
  ): Promise<HoopLegacyRotationAuditionCommitResult> {
    const validated = hoopLegacyRotationAuditionCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyRotationAuditionCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'rotation-audition' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different audition request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy audition expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy audition must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null || career.rotationAudition == null) {
          throw corruptSave('rotation audition is missing its career trial state');
        }
        if (
          career.rotationAudition.auditionId !== receipt.auditionId ||
          career.rotationAudition.seasonKey !== receipt.seasonKey
        ) {
          throw new SaveConflictError('Hoop Legacy audition receipt names a different trial');
        }
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyRotationAuditionCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'rotation-audition',
          input: command,
          receipt,
        });

        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitPositionAssignment(
    input: HoopLegacyPositionAssignmentCommitInput,
  ): Promise<HoopLegacyPositionAssignmentCommitResult> {
    const validated = hoopLegacyPositionAssignmentCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyPositionAssignmentCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'position-assignment' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different position response`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy position assignment expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy position assignment must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null || career.positionAssignment == null) {
          throw corruptSave('position assignment is missing its career response');
        }
        if (career.positionAssignment.assignmentId !== receipt.offerId) {
          throw new SaveConflictError('Hoop Legacy position receipt names a different assignment');
        }
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyPositionAssignmentCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'position-assignment',
          input: command,
          receipt,
        });

        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitEarnedCapBreaker(
    input: HoopLegacyEarnedCapBreakerCommitInput,
  ): Promise<HoopLegacyEarnedCapBreakerCommitResult> {
    const validated = hoopLegacyEarnedCapBreakerCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyEarnedCapBreakerCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'earned-cap-breaker' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different earned cap-breaker request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy earned cap breaker expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (current.seasonKey !== command.seasonKey) {
          throw new SaveConflictError(
            'Hoop Legacy earned cap breaker must belong to the current season',
          );
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy earned cap breaker must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        if (!canonicalEquals(current.league, universe.league)) {
          throw new SaveConflictError('Hoop Legacy earned cap breaker cannot change the league');
        }
        const currentCareer = current.career ?? null;
        const nextCareer = universe.career ?? null;
        if (currentCareer === null || nextCareer === null) {
          throw corruptSave('earned cap breaker is missing its career state');
        }
        const currentGrants = currentCareer.capBreakerGrants ?? [];
        const nextGrants = nextCareer.capBreakerGrants ?? [];
        const newGrant = nextGrants.find((grant) => grant.grantId === receipt.grantId);
        if (
          newGrant === undefined ||
          newGrant.source.kind !== 'earned' ||
          newGrant.spent !== null ||
          currentGrants.some((grant) => grant.grantId === receipt.grantId) ||
          currentGrants.some((grant) => grant.source.kind === 'earned') ||
          nextGrants.length !== currentGrants.length + 1
        ) {
          throw new SaveConflictError(
            'Hoop Legacy earned cap breaker must store exactly one new earned grant',
          );
        }
        const expectedCareer = { ...nextCareer, capBreakerGrants: currentGrants };
        if (
          !canonicalEquals({ ...currentCareer, capBreakerGrants: currentGrants }, expectedCareer)
        ) {
          throw new SaveConflictError(
            'Hoop Legacy earned cap breaker cannot change other career facts',
          );
        }
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyEarnedCapBreakerCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'earned-cap-breaker',
          input: command,
          receipt,
        });
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitCapBreakerSpend(
    input: HoopLegacyCapBreakerSpendCommitInput,
  ): Promise<HoopLegacyCapBreakerSpendCommitResult> {
    const validated = hoopLegacyCapBreakerSpendCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyCapBreakerSpendCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'cap-breaker-spend' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different cap-breaker spend request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy cap-breaker spend expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy cap-breaker spend must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const currentCareer = current.career ?? null;
        const nextCareer = universe.career ?? null;
        if (currentCareer === null || nextCareer === null) {
          throw corruptSave('cap-breaker spend is missing its career state');
        }
        const player = cappedPlayerOf(current, currentCareer.controlledPlayerId);
        if (player.player === null || player.developmentCaps === undefined) {
          throw new SaveConflictError('Hoop Legacy career has no capped player');
        }
        const spend = spendHoopLegacyCapBreaker({
          player: { player: player.player, developmentCaps: player.developmentCaps },
          grants: currentCareer.capBreakerGrants ?? [],
          grantId: command.grantId,
          rating: command.rating,
          atIso: command.committedAtIso,
          commandId: command.commandId,
          revisionAfter: current.revision + 1,
        });
        if (!spend.ok) {
          throw new SaveConflictError(`Hoop Legacy cap breaker cannot be spent: ${spend.reason}`);
        }
        if (
          spend.capBefore !== receipt.capBefore ||
          spend.capAfter !== receipt.capAfter ||
          spend.current !== receipt.current ||
          spend.overall !== receipt.overall
        ) {
          throw new SaveConflictError(
            'Hoop Legacy cap-breaker receipt does not match the saved change',
          );
        }
        const expectedLeague = withControlledDevelopmentCaps(
          current,
          currentCareer.controlledPlayerId,
          spend.developmentCaps,
        ).league;
        const expectedCareer = {
          ...currentCareer,
          capBreakerGrants: (currentCareer.capBreakerGrants ?? []).map((grant) =>
            grant.grantId === command.grantId ? spend.grant : grant,
          ),
        };
        const expected = {
          ...current,
          revision: current.revision + 1,
          league: expectedLeague,
          career: expectedCareer,
        };
        if (!canonicalEquals(expected, universe)) {
          throw new SaveConflictError(
            'Hoop Legacy cap-breaker spend attempted to change unrelated facts',
          );
        }
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyCapBreakerSpendCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'cap-breaker-spend',
          input: command,
          receipt,
        });
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitPlaystyle(
    input: HoopLegacyPlaystyleCommitInput,
  ): Promise<HoopLegacyPlaystyleCommitResult> {
    const validated = hoopLegacyPlaystyleCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyCommands],
      async (): Promise<HoopLegacyPlaystyleCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'playstyle' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different playstyle request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy playstyle update expected revision ${String(command.expectedRevision)} but the universe is at ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (universe.revision !== current.revision + 1) {
          throw new SaveConflictError('Hoop Legacy playstyle update must advance one revision');
        }
        assertOnlyMutableFieldsChanged(current, universe);
        const currentCareer = current.career ?? null;
        if (
          currentCareer === null ||
          (currentCareer.status !== 'active' && currentCareer.status !== 'free-agent')
        ) {
          throw new SaveConflictError('Hoop Legacy playstyle update needs a signed career');
        }
        const player = cappedPlayerOf(current, currentCareer.controlledPlayerId).player;
        if (player === null) {
          throw new SaveConflictError('Hoop Legacy playstyle update is missing its athlete');
        }
        const change = hoopLegacyPlaystyleChangeOf({
          current: player.tendencies,
          tendencies: command.tendencies,
        });
        if (
          !canonicalEquals(change.before, receipt.tendenciesBefore) ||
          !canonicalEquals(change.after, receipt.tendenciesAfter)
        ) {
          throw new SaveConflictError(
            'Hoop Legacy playstyle receipt does not match the saved change',
          );
        }
        const expected = {
          ...current,
          revision: current.revision + 1,
          league: withControlledPlaystyleTendencies(
            current,
            currentCareer.controlledPlayerId,
            command.tendencies,
          ).league,
          career: current.career,
        };
        if (!canonicalEquals(expected, universe)) {
          throw new SaveConflictError(
            'Hoop Legacy playstyle update attempted to change unrelated facts',
          );
        }
        const checkpointRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: command.universeId,
          universe,
        });
        const commandRow = hoopLegacyPlaystyleCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: command.commandId,
          universeId: command.universeId,
          kind: 'playstyle',
          input: command,
          receipt,
        });
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async openSeason(universeId: string): Promise<HoopLegacySeasonCheckpoint | null> {
    const key = idSchema.parse(universeId);
    const row = await getParsedRecord(this.db.hoopLegacySeasons, key, parseSeasonRecord);
    return row?.checkpoint ?? null;
  }

  async getSeasonCommand(commandId: string): Promise<HoopLegacySeasonCommandLookup | null> {
    const key = commandIdSchema.parse(commandId);
    const row = await getParsedRecord(this.db.hoopLegacyCommands, key, parseCommandRow);
    if (
      row === null ||
      (row.kind !== 'season-batch' && row.kind !== 'pregame-choice' && row.kind !== 'playoff-batch')
    ) {
      return null;
    }
    return { kind: row.kind, command: row.input, receipt: row.receipt };
  }

  async getFixtureCommand(commandId: string): Promise<HoopLegacyFixtureCommandLookup | null> {
    const key = commandIdSchema.parse(commandId);
    const row = await getParsedRecord(this.db.hoopLegacyCommands, key, parseCommandRow);
    if (row === null || row.kind !== 'fixture') return null;
    return { command: row.input, receipt: row.receipt };
  }

  async commitSeasonBatch(
    input: HoopLegacySeasonBatchCommitInput,
  ): Promise<HoopLegacySeasonBatchCommitResult> {
    const validated = hoopLegacySeasonBatchCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons],
      async (): Promise<HoopLegacySeasonBatchCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'season-batch' ||
            !canonicalEquals(storedCommand.input, validated.command) ||
            storedCommand.payloadDigest !== hoopLegacyCommitDigest(validated)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${validated.command.commandId} was reused with a different season batch`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          validated.command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${validated.command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (
          current.revision !== validated.command.expectedRevision ||
          current.nextFixtureIndex !== validated.command.expectedFixtureIndex
        ) {
          throw new SaveStaleError(
            `Hoop Legacy season batch expected revision ${String(validated.command.expectedRevision)} at fixture ${String(validated.command.expectedFixtureIndex)} but found ${String(current.revision)} at ${String(current.nextFixtureIndex)}`,
            {
              expected: validated.command.expectedRevision,
              actual: current.revision,
            },
          );
        }
        assertSeasonUniverseTransition(current, validated.universe);
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        assertSeasonCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          allowInitial: true,
          allowPlayoffProgress: false,
        });
        assertRegularBatchFacts(current, validated.facts);
        assertHealthFold({
          current: currentSeason?.checkpoint.health ?? {},
          facts: validated.facts,
          next: validated.checkpoint.health ?? {},
        });
        for (const fact of validated.facts) {
          const existing = await hoopLegacyGameFacts.get([
            validated.command.universeId,
            fact.fixtureId,
          ]);
          if (existing !== undefined) {
            parseGameFactRecord(existing);
            throw new SaveConflictError(
              `Hoop Legacy fixture ${fact.fixtureId} already has stored game facts`,
            );
          }
        }
        const receipt = hoopLegacySeasonBatchReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + Math.max(1, validated.facts.length),
          fixtureIndexBefore: current.nextFixtureIndex,
          fixtureIndexAfter: validated.universe.nextFixtureIndex,
          fixtureIds: validated.facts.map((fact) => fact.fixtureId),
          pendingDecisionId: validated.checkpoint.pendingDecision?.decisionId ?? null,
          stage: validated.checkpoint.stage,
          committedAtIso: validated.command.committedAtIso,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          kind: 'season-batch',
          input: validated.command,
          payloadDigest: hoopLegacyCommitDigest(validated),
          receipt,
        });
        const universeRow = hoopLegacyUniverseRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: validated.command.universeId,
          universe: validated.universe,
        });
        const seasonRow = hoopLegacySeasonRecordSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          universeId: validated.command.universeId,
          checkpoint: validated.checkpoint,
        });
        await hoopLegacyGameFacts.bulkPut(
          validated.facts.map((facts) =>
            hoopLegacyGameFactRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId: validated.command.universeId,
              seasonKey: facts.seasonKey,
              fixtureId: facts.fixtureId,
              scheduleOrder: facts.scheduleOrder,
              facts,
            }),
          ),
        );
        await hoopLegacySeasons.put(seasonRow);
        await hoopLegacyUniverses.put(universeRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitPregameChoice(
    input: HoopLegacyPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult> {
    const validated = hoopLegacyPregameChoiceCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons],
      async (): Promise<HoopLegacyPregameChoiceCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'pregame-choice' ||
            !canonicalEquals(storedCommand.input, validated.command) ||
            storedCommand.payloadDigest !== hoopLegacyCommitDigest(validated)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${validated.command.commandId} was reused with a different pregame choice`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          validated.command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${validated.command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== validated.command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy choice expected revision ${String(validated.command.expectedRevision)} but found ${String(current.revision)}`,
            { expected: validated.command.expectedRevision, actual: current.revision },
          );
        }
        if (validated.decision.scheduleOrder !== current.nextFixtureIndex) {
          throw new SaveConflictError('Hoop Legacy choice is not the next scheduled fixture');
        }
        const scheduled = current.fixtures[validated.decision.scheduleOrder];
        if (
          scheduled === undefined ||
          scheduled.fixtureId !== validated.decision.fixtureId ||
          scheduled.homeFranchiseId !== validated.decision.homeFranchiseId ||
          scheduled.awayFranchiseId !== validated.decision.awayFranchiseId
        ) {
          throw corruptSave('Hoop Legacy choice does not match the saved schedule');
        }
        if (
          validated.facts.fixtureId !== scheduled.fixtureId ||
          validated.facts.scheduleOrder !== scheduled.scheduleOrder ||
          validated.facts.seasonKey !== current.seasonKey ||
          validated.facts.homeFranchiseId !== scheduled.homeFranchiseId ||
          validated.facts.awayFranchiseId !== scheduled.awayFranchiseId
        ) {
          throw corruptSave('Hoop Legacy choice facts do not match the scheduled fixture');
        }
        const existing = await hoopLegacyGameFacts.get([
          validated.command.universeId,
          validated.facts.fixtureId,
        ]);
        if (existing !== undefined) {
          parseGameFactRecord(existing);
          throw new SaveConflictError(
            `Hoop Legacy fixture ${validated.facts.fixtureId} already has stored game facts`,
          );
        }
        assertSeasonUniverseTransition(
          current,
          validated.universe,
          validated.development?.outcome ?? null,
        );
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        if (
          currentSeason === null ||
          currentSeason.checkpoint.pendingDecision === null ||
          !canonicalEquals(currentSeason.checkpoint.pendingDecision, validated.decision)
        ) {
          throw new SaveConflictError('Hoop Legacy choice does not match the pending decision');
        }
        const queuedDevelopment = currentSeason.checkpoint.pendingDevelopment ?? null;
        if (validated.development != null) {
          if (
            queuedDevelopment === null ||
            !canonicalEquals(queuedDevelopment, validated.development.offer)
          ) {
            throw new SaveConflictError('Hoop Legacy skill choice does not match the queued offer');
          }
        }
        if (
          validated.development == null &&
          validated.checkpoint.pendingDevelopment != null &&
          canonicalEquals(validated.checkpoint.pendingDevelopment, queuedDevelopment)
        ) {
          throw new SaveConflictError('Hoop Legacy choice kept a resolved skill offer');
        }
        assertChoiceCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          regular: true,
        });
        assertFactHealthRows([validated.facts]);
        assertHealthFold({
          current: currentSeason.checkpoint.health ?? {},
          facts: [validated.facts],
          next: validated.checkpoint.health ?? {},
        });
        const receipt = hoopLegacyPregameChoiceReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          decisionId: validated.decision.decisionId,
          phase: 'regular-season',
          fixtureId: validated.facts.fixtureId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          approach: validated.command.approach,
          playerId: validated.applied.playerId,
          franchiseId: validated.decision.franchiseId,
          applied: validated.applied,
          development: validated.development?.outcome ?? null,
          committedAtIso: validated.command.committedAtIso,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          kind: 'pregame-choice',
          input: validated.command,
          payloadDigest: hoopLegacyCommitDigest(validated),
          receipt,
        });
        await hoopLegacyGameFacts.put(
          hoopLegacyGameFactRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            seasonKey: validated.facts.seasonKey,
            fixtureId: validated.facts.fixtureId,
            scheduleOrder: validated.facts.scheduleOrder,
            facts: validated.facts,
          }),
        );
        await hoopLegacySeasons.put(
          hoopLegacySeasonRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            checkpoint: validated.checkpoint,
          }),
        );
        await hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            universe: validated.universe,
          }),
        );
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitPlayoffPregameChoice(
    input: HoopLegacyPlayoffPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult> {
    const validated = hoopLegacyPlayoffPregameChoiceCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyPlayoffGames, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyPlayoffGames, hoopLegacyCommands, hoopLegacySeasons],
      async (): Promise<HoopLegacyPregameChoiceCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'pregame-choice' ||
            !canonicalEquals(storedCommand.input, validated.command) ||
            storedCommand.payloadDigest !== hoopLegacyCommitDigest(validated)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${validated.command.commandId} was reused with a different pregame choice`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          validated.command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${validated.command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== validated.command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy playoff choice expected revision ${String(validated.command.expectedRevision)} but found ${String(current.revision)}`,
            { expected: validated.command.expectedRevision, actual: current.revision },
          );
        }
        if (
          validated.facts.seasonKey !== current.seasonKey ||
          validated.facts.gameId !== validated.decision.fixtureId ||
          validated.facts.round !== validated.decision.round ||
          validated.facts.seriesSlot !== validated.decision.seriesSlot ||
          validated.facts.gameOrdinal !== validated.decision.gameOrdinal
        ) {
          throw corruptSave('Hoop Legacy playoff choice facts do not match the decision');
        }
        const existing = await hoopLegacyPlayoffGames.get([
          validated.command.universeId,
          validated.facts.gameId,
        ]);
        if (existing !== undefined) {
          parsePlayoffGameRecord(existing);
          throw new SaveConflictError(
            `Hoop Legacy playoff game ${validated.facts.gameId} is already stored`,
          );
        }
        assertSeasonUniverseTransition(current, validated.universe);
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        if (
          currentSeason === null ||
          currentSeason.checkpoint.pendingDecision === null ||
          !canonicalEquals(currentSeason.checkpoint.pendingDecision, validated.decision)
        ) {
          throw new SaveConflictError('Hoop Legacy choice does not match the pending decision');
        }
        if (
          validated.checkpoint.playoffGamesPlayed !==
          currentSeason.checkpoint.playoffGamesPlayed + 1
        ) {
          throw new SaveConflictError('Hoop Legacy playoff choice must add one game');
        }
        assertChoiceCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          regular: false,
        });
        assertFactHealthRows([validated.facts]);
        assertHealthFold({
          current: currentSeason.checkpoint.health ?? {},
          facts: [validated.facts],
          next: validated.checkpoint.health ?? {},
        });
        const receipt = hoopLegacyPregameChoiceReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          decisionId: validated.decision.decisionId,
          phase: 'postseason',
          fixtureId: validated.facts.gameId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          approach: validated.command.approach,
          playerId: validated.applied.playerId,
          franchiseId: validated.decision.franchiseId,
          applied: validated.applied,
          committedAtIso: validated.command.committedAtIso,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          kind: 'pregame-choice',
          input: validated.command,
          payloadDigest: hoopLegacyCommitDigest(validated),
          receipt,
        });
        await hoopLegacyPlayoffGames.put(
          hoopLegacyPlayoffGameRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            seasonKey: validated.facts.seasonKey,
            gameId: validated.facts.gameId,
            facts: validated.facts,
          }),
        );
        await hoopLegacySeasons.put(
          hoopLegacySeasonRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            checkpoint: validated.checkpoint,
          }),
        );
        await hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            universe: validated.universe,
          }),
        );
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitPlayoffBatch(
    input: HoopLegacyPlayoffBatchCommitInput,
  ): Promise<HoopLegacyPlayoffBatchCommitResult> {
    const validated = hoopLegacyPlayoffBatchCommitInputSchema.parse(input);
    const {
      hoopLegacyUniverses,
      hoopLegacyPlayoffGames,
      hoopLegacyCommands,
      hoopLegacySeasons,
      hoopLegacySeasonSummaries,
    } = this.db;
    return this.db.transaction(
      'rw',
      [
        hoopLegacyUniverses,
        hoopLegacyPlayoffGames,
        hoopLegacyCommands,
        hoopLegacySeasons,
        hoopLegacySeasonSummaries,
      ],
      async (): Promise<HoopLegacyPlayoffBatchCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'playoff-batch' ||
            !canonicalEquals(storedCommand.input, validated.command) ||
            storedCommand.payloadDigest !== hoopLegacyCommitDigest(validated)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${validated.command.commandId} was reused with a different playoff batch`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          validated.command.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${validated.command.universeId} does not exist`);
        }
        const current = checkpoint.universe;
        if (current.revision !== validated.command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy playoff batch expected revision ${String(validated.command.expectedRevision)} but found ${String(current.revision)}`,
            { expected: validated.command.expectedRevision, actual: current.revision },
          );
        }
        if (current.nextFixtureIndex !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
          throw new SaveConflictError('Hoop Legacy regular season is not complete');
        }
        assertSeasonUniverseTransition(current, validated.universe);
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        const currentCheckpoint = currentSeason?.checkpoint ?? null;
        const beforePlayoffGames = currentCheckpoint?.playoffGamesPlayed ?? 0;
        if (beforePlayoffGames !== validated.command.expectedPlayoffGames) {
          throw new SaveStaleError(
            `Hoop Legacy playoff batch expected ${String(validated.command.expectedPlayoffGames)} games but found ${String(beforePlayoffGames)}`,
            {
              expected: validated.command.expectedPlayoffGames,
              actual: beforePlayoffGames,
            },
          );
        }
        if (currentCheckpoint !== null && currentCheckpoint.pendingDecision !== null) {
          throw new SaveConflictError('Hoop Legacy postseason still has a pending decision');
        }
        assertSeasonCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          allowInitial: true,
          allowPlayoffProgress: true,
        });
        assertFactHealthRows(validated.facts);
        assertHealthFold({
          current: currentCheckpoint?.health ?? {},
          facts: validated.facts,
          next: validated.checkpoint.health ?? {},
        });
        const seen = new Set<string>();
        for (const fact of validated.facts) {
          if (seen.has(fact.gameId)) {
            throw new SaveConflictError(`Hoop Legacy playoff game ${fact.gameId} is repeated`);
          }
          seen.add(fact.gameId);
          const existing = await hoopLegacyPlayoffGames.get([
            validated.command.universeId,
            fact.gameId,
          ]);
          if (existing !== undefined) {
            parsePlayoffGameRecord(existing);
            throw new SaveConflictError(
              `Hoop Legacy playoff game ${fact.gameId} is already stored`,
            );
          }
        }
        if (validated.summary !== null) {
          const existingSummary = await getParsedRecord(
            hoopLegacySeasonSummaries,
            [validated.command.universeId, validated.summary.seasonKey],
            parseSeasonSummaryRecord,
          );
          if (
            existingSummary !== null &&
            !canonicalEquals(existingSummary.summary, validated.summary)
          ) {
            throw new SaveConflictError('Hoop Legacy season summary already exists');
          }
        }
        const receipt = hoopLegacyPlayoffBatchReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          playoffGamesBefore: beforePlayoffGames,
          playoffGamesAfter: validated.checkpoint.playoffGamesPlayed,
          gameIds: validated.facts.map((fact) => fact.gameId),
          pendingDecisionId: validated.checkpoint.pendingDecision?.decisionId ?? null,
          championFranchiseId: validated.checkpoint.championFranchiseId,
          summaryId: validated.checkpoint.summaryId,
          stage: validated.checkpoint.stage,
          committedAtIso: validated.command.committedAtIso,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          kind: 'playoff-batch',
          input: validated.command,
          payloadDigest: hoopLegacyCommitDigest(validated),
          receipt,
        });
        await hoopLegacyPlayoffGames.bulkPut(
          validated.facts.map((facts) =>
            hoopLegacyPlayoffGameRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId: validated.command.universeId,
              seasonKey: facts.seasonKey,
              gameId: facts.gameId,
              facts,
            }),
          ),
        );
        if (validated.summary !== null) {
          await hoopLegacySeasonSummaries.put(
            hoopLegacySeasonSummaryRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId: validated.command.universeId,
              seasonKey: validated.summary.seasonKey,
              summaryId: validated.summary.summaryId,
              summary: validated.summary,
            }),
          );
        }
        await hoopLegacySeasons.put(
          hoopLegacySeasonRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            checkpoint: validated.checkpoint,
          }),
        );
        await hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
            universe: validated.universe,
          }),
        );
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async commitOffseason(
    input: HoopLegacyOffseasonCommitInput,
  ): Promise<HoopLegacyOffseasonCommitResult> {
    const validated = hoopLegacyOffseasonCommitInputSchema.parse(input);
    const { command, universe, checkpoint, edition } = validated;
    const {
      hoopLegacyUniverses,
      hoopLegacyCommands,
      hoopLegacySeasons,
      hoopLegacySeasonSummaries,
      hoopLegacySeasonEditions,
      hoopLegacyGameFacts,
    } = this.db;
    return this.db.transaction(
      'rw',
      [
        hoopLegacyUniverses,
        hoopLegacyCommands,
        hoopLegacySeasons,
        hoopLegacySeasonSummaries,
        hoopLegacySeasonEditions,
        hoopLegacyGameFacts,
      ],
      async (): Promise<HoopLegacyOffseasonCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          command.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null) {
          if (
            storedCommand.kind !== 'offseason' ||
            !canonicalEquals(storedCommand.input, command)
          ) {
            throw new SaveConflictError(
              `Hoop Legacy command ${command.commandId} was reused with a different offseason request`,
            );
          }
          return { status: 'replayed', receipt: storedCommand.receipt };
        }
        const checkpointRow = await getParsedRecord(
          hoopLegacyUniverses,
          command.universeId,
          parseUniverseRecord,
        );
        if (checkpointRow === null) {
          throw corruptSave(`universe ${command.universeId} does not exist`);
        }
        const current = checkpointRow.universe;
        if (current.revision !== command.expectedRevision) {
          throw new SaveStaleError(
            `Hoop Legacy offseason expected revision ${String(command.expectedRevision)} but found ${String(current.revision)}`,
            { expected: command.expectedRevision, actual: current.revision },
          );
        }
        if (current.seasonKey !== command.expectedSeasonKey) {
          throw new SaveConflictError(
            `Hoop Legacy offseason expected season ${command.expectedSeasonKey} but found ${current.seasonKey}`,
          );
        }
        if (edition.seasonNumber !== (current.seasonNumber ?? 1)) {
          throw new SaveConflictError('Hoop Legacy offseason edition is out of season order');
        }
        const currentSeasonRow = await getParsedRecord(
          hoopLegacySeasons,
          command.universeId,
          parseSeasonRecord,
        );
        if (currentSeasonRow === null || currentSeasonRow.checkpoint.stage !== 'complete') {
          throw new SaveConflictError('Hoop Legacy season must be complete before the offseason');
        }
        const summaryRow = await getParsedRecord(
          hoopLegacySeasonSummaries,
          [command.universeId, command.expectedSeasonKey],
          parseSeasonSummaryRecord,
        );
        if (summaryRow === null || summaryRow.summary.summaryId !== edition.summaryId) {
          throw new SaveConflictError(
            'Hoop Legacy offseason is missing the completed season recap',
          );
        }
        if (
          edition.championFranchiseId !== summaryRow.summary.championFranchiseId ||
          edition.runnerUpFranchiseId !== summaryRow.summary.runnerUpFranchiseId
        ) {
          throw new SaveConflictError('Hoop Legacy offseason edition disagrees with the recap');
        }
        const existingEdition = await getParsedRecord(
          hoopLegacySeasonEditions,
          [command.universeId, command.expectedSeasonKey],
          parseSeasonEditionRecord,
        );
        if (existingEdition !== null) {
          throw new SaveConflictError('Hoop Legacy season edition already exists');
        }
        for (const fixture of universe.fixtures) {
          const existingFact = await hoopLegacyGameFacts.get([
            command.universeId,
            fixture.fixtureId,
          ]);
          if (existingFact !== undefined) {
            parseGameFactRecord(existingFact);
            throw new SaveConflictError(
              `Hoop Legacy fixture ${fixture.fixtureId} already has stored game facts`,
            );
          }
        }
        const receipt = hoopLegacyOffseasonReceiptSchema.parse({
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: universe.revision,
          completedSeasonKey: edition.seasonKey,
          nextSeasonKey: edition.nextSeasonKey,
          editionId: edition.editionId,
          summaryId: edition.summaryId,
          championFranchiseId: edition.championFranchiseId,
          careerOutcome:
            universe.career === null || universe.career === undefined
              ? null
              : universe.career.status === 'retired'
                ? 'retired'
                : universe.career.status === 'active'
                  ? 'active'
                  : 'free-agent',
          movedPlayerIds: edition.moves.map((move) => move.playerId),
          retiredPlayerIds: edition.retirements.map((retirement) => retirement.playerId),
          rookiePlayerIds: edition.rookies.map((rookie) => rookie.playerId),
          committedAtIso: command.committedAtIso,
        });
        await hoopLegacySeasonEditions.put(
          hoopLegacySeasonEditionRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: command.universeId,
            seasonKey: edition.seasonKey,
            editionId: edition.editionId,
            edition,
          }),
        );
        await hoopLegacyUniverses.put(
          hoopLegacyUniverseRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: command.universeId,
            universe,
          }),
        );
        await hoopLegacySeasons.put(
          hoopLegacySeasonRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: command.universeId,
            checkpoint,
          }),
        );
        await hoopLegacyCommands.put(
          hoopLegacyOffseasonCommandRowSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            commandId: command.commandId,
            universeId: command.universeId,
            kind: 'offseason',
            input: command,
            receipt,
          }),
        );
        return { status: 'committed', receipt };
      },
    );
  }

  async getOffseasonCommand(commandId: string): Promise<HoopLegacyOffseasonCommandLookup | null> {
    const key = commandIdSchema.parse(commandId);
    const row = await getParsedRecord(this.db.hoopLegacyCommands, key, parseCommandRow);
    if (row === null || row.kind !== 'offseason') return null;
    return { kind: 'offseason', command: row.input, receipt: row.receipt };
  }

  async listPlayoffGames(
    universeId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyPlayoffGameFacts[]> {
    const key = idSchema.parse(universeId);
    const season = seasonKey === undefined ? null : seasonKeySchema.parse(seasonKey);
    const rows = await this.db.hoopLegacyPlayoffGames.where('universeId').equals(key).toArray();
    return rows
      .map((raw) => parsePlayoffGameRecord(raw).facts)
      .filter((facts) => season === null || facts.seasonKey === season)
      .sort(
        (left, right) =>
          left.round - right.round ||
          left.seriesSlot - right.seriesSlot ||
          left.gameOrdinal - right.gameOrdinal,
      );
  }

  async getSeasonSummary(
    universeId: string,
    seasonKey: string,
  ): Promise<HoopLegacySeasonSummary | null> {
    const key = idSchema.parse(universeId);
    const season = seasonKeySchema.parse(seasonKey);
    const row = await getParsedRecord(
      this.db.hoopLegacySeasonSummaries,
      [key, season],
      parseSeasonSummaryRecord,
    );
    if (row === null) return null;
    return hoopLegacySeasonSummarySchema.parse(row.summary);
  }

  async getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null> {
    const key = idSchema.parse(universeId);
    const fixtureKey = idSchema.parse(fixtureId);
    const universe = await this.open(key);
    if (universe === null) return null;
    const row = await getParsedRecord(
      this.db.hoopLegacyGameFacts,
      [key, fixtureKey],
      parseGameFactRecord,
    );
    if (row === null) return null;
    if (row.facts.seasonKey === universe.seasonKey) {
      verifyFactsMatchSchedule(universe, row.facts);
    }
    return row.facts;
  }

  async listGameFacts(
    universeId: string,
    offset = 0,
    limit = 50,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]> {
    const key = idSchema.parse(universeId);
    if (!Number.isInteger(offset) || offset < 0 || offset > HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
      throw new RangeError('Hoop Legacy game fact offset must be a nonnegative schedule index');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GAME_FACT_PAGE_SIZE) {
      throw new RangeError(
        `Hoop Legacy game fact page size must be between 1 and ${String(MAX_GAME_FACT_PAGE_SIZE)}`,
      );
    }
    const universe = await this.open(key);
    if (universe === null) return [];
    const season = seasonKey === undefined ? universe.seasonKey : seasonKeySchema.parse(seasonKey);
    const end = offset + limit - 1;
    const rows = await this.db.hoopLegacyGameFacts
      .where('[universeId+seasonKey+scheduleOrder]')
      .between([key, season, offset], [key, season, end], true, true)
      .toArray();
    return rows.map((raw) => {
      const row = parseGameFactRecord(raw);
      if (row.facts.seasonKey === universe.seasonKey) {
        verifyFactsMatchSchedule(universe, row.facts);
      }
      return row.facts;
    });
  }

  /**
   * Reads the committed boxes of the saved season that credit one player.
   *
   * A season records the controlled athlete's roster moves with the completed
   * edition, so an in-progress season keeps no stint row to narrow the schedule
   * by. This read instead takes one indexed range over the fixtures already
   * committed this season and keeps the boxes that name the player, so a line
   * that spans two franchises inside one season still reads every game while the
   * work stays inside the saved season rather than scanning career history.
   *
   * The player check runs on the raw row before the full record parse, so a
   * season where most boxes belong to other players pays for the range read and
   * a cheap filter rather than 1,230 schema validations.
   */
  async listGameFactsForPlayer(
    universeId: string,
    playerId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]> {
    const key = idSchema.parse(universeId);
    const player = playerIdSchema.parse(playerId);
    const universe = await this.open(key);
    if (universe === null) return [];
    const season = seasonKey === undefined ? universe.seasonKey : seasonKeySchema.parse(seasonKey);
    if (season !== universe.seasonKey) {
      throw new RangeError('Hoop Legacy player game facts are limited to the saved season');
    }
    return listPlayerSeasonGameFacts(this.db, universe, player);
  }

  async readPlayerSeasonFacts(
    universeId: string,
    playerId: string,
  ): Promise<{
    readonly universe: HoopLegacyUniverse;
    readonly regularSeasonGames: HoopLegacyGameFacts[];
    readonly playoffGames: HoopLegacyPlayoffGameFacts[];
  } | null> {
    const key = idSchema.parse(universeId);
    const player = playerIdSchema.parse(playerId);
    // One read transaction pins the season identity and its committed cursor to
    // the facts it returns, so a rollover from another tab cannot split them.
    return this.db.transaction(
      'r',
      [this.db.hoopLegacyUniverses, this.db.hoopLegacyGameFacts, this.db.hoopLegacyPlayoffGames],
      async (): Promise<{
        readonly universe: HoopLegacyUniverse;
        readonly regularSeasonGames: HoopLegacyGameFacts[];
        readonly playoffGames: HoopLegacyPlayoffGameFacts[];
      } | null> => {
        const universe = await this.open(key);
        if (universe === null) return null;
        const [regularSeasonGames, playoffGames] = await Promise.all([
          listPlayerSeasonGameFacts(this.db, universe, player),
          this.listPlayoffGames(key, universe.seasonKey),
        ]);
        return { universe, regularSeasonGames, playoffGames };
      },
    );
  }

  async getSeasonEdition(
    universeId: string,
    seasonKey: string,
  ): Promise<HoopLegacySeasonEdition | null> {
    const key = idSchema.parse(universeId);
    const season = seasonKeySchema.parse(seasonKey);
    const row = await getParsedRecord(
      this.db.hoopLegacySeasonEditions,
      [key, season],
      parseSeasonEditionRecord,
    );
    return row?.edition ?? null;
  }

  async listSeasonEditions(
    universeId: string,
    offset = 0,
    limit = 20,
  ): Promise<HoopLegacySeasonEdition[]> {
    const key = idSchema.parse(universeId);
    if (!Number.isInteger(offset) || offset < 0) {
      throw new RangeError('Hoop Legacy season edition offset must be nonnegative');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new RangeError('Hoop Legacy season edition page size must be between 1 and 50');
    }
    const rows = await this.db.hoopLegacySeasonEditions.where('universeId').equals(key).toArray();
    return rows
      .map((raw) => parseSeasonEditionRecord(raw).edition)
      .sort((left, right) => (left.seasonKey < right.seasonKey ? -1 : 1))
      .slice(offset, offset + limit);
  }
}

export function createHoopLegacyUniverseRepository(
  db: HoopRushDatabase,
): DexieHoopLegacyUniverseRepository {
  return new DexieHoopLegacyUniverseRepository(db);
}
