import Dexie, { type EntityTable, type Table } from 'dexie';
import {
  UNIVERSE_CPU_PRECOMPUTE_VERSION,
  UNIVERSE_EDITION_SCHEMA_VERSION,
  UNIVERSE_STATE_SCHEMA_VERSION,
  canonicalJson,
  universeEditionArcadeRunStateSchema,
  universeEditionFranchiseOf,
  universeRuleDefinitionOf,
  universeRuleSnapshotSchema,
  universeScenarioIdSchema,
  universeStateSchema,
  type UniverseEditionArcadeRunState,
  type UniverseGameResult,
  type UniverseRuleId,
  type UniverseRuleSnapshot,
  type UniverseScenarioId,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import {
  UNIVERSE_EDITION_DATABASE_NAME,
  UNIVERSE_EDITION_PROFILE_ID,
  UNIVERSE_EDITION_SUPPORTED_SAVE_KINDS,
  universeEditionActiveRecordId,
  universeEditionArcadeStrippedStateSchema,
  universeEditionActiveRowSchema,
  universeEditionCommandRowSchema,
  universeEditionCpuPrecomputeHeaderSchema,
  hotSeatScenarioRecordSchema,
  universeEditionDigest,
  universeEditionHistoryRowSchema,
  universeEditionLeagueGameRowSchema,
  universeEditionLeagueGameStorageIdOf,
  universeEditionProfileSchema,
  universeEditionRecordRowSchema,
  universeEditionRunRecordSchema,
  universeEditionScenarioRecordKey,
  universeEditionScenarioRecordViewOf,
  universeEditionScopeOfGame,
  universeEditionScopeOfKind,
  universeEditionSlotSummarySchema,
  universeSlotNameSchema,
  type StoredUniverseEditionActive,
  type StoredUniverseEditionCommand,
  type StoredUniverseEditionHistory,
  type StoredUniverseEditionLeagueGame,
  type StoredUniverseEditionProfile,
  type StoredUniverseEditionRecordRow,
  type StoredUniverseEditionRun,
  type StoredUniverseEditionSummary,
  type UniverseEditionActiveScope,
  type UniverseEditionArcadeStrippedState,
  type UniverseEditionCheckpoint,
  type UniverseEditionLeagueGameScope,
  type UniverseEditionSaveKind,
  type UniverseEditionScenarioRecordView,
} from '../schemas/universe-edition-record.ts';
import { universeDigest, universeGameResultDigest, universeRulesDiff, universeRulesDigest } from '@hoop-rush/engine';
import { SaveConflictError, SaveLoadError, SaveStaleError } from './save-envelope.ts';
import { getParsedRecord, parseRecord, parseVersionedRecord } from './support.ts';

export { UNIVERSE_EDITION_DATABASE_NAME };
export type { UniverseEditionScenarioRecordView };

const SAVE_VERSION = UNIVERSE_EDITION_SCHEMA_VERSION;

function corruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Universe edition save: ${message}`);
}

function unsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Unsupported Universe edition save: ${message}`);
}

type IntegrityErrorFactory = (message: string) => Error;

function conflictError(message: string): SaveConflictError {
  return new SaveConflictError(message);
}

/** Engine rules digest must match the snapshot's stored digest. */
function assertRulesSnapshotDigest(rules: UniverseRuleSnapshot, makeError: IntegrityErrorFactory): void {
  if (universeRulesDigest(rules.rules) !== rules.digest) {
    throw makeError('universe rules digest does not match the rules snapshot');
  }
}

/** Engine game-result digest must match the stored result digest. */
function assertGameResultDigest(result: UniverseGameResult, makeError: IntegrityErrorFactory): void {
  if (universeGameResultDigest(result) !== result.resultDigest) {
    throw makeError(`league game ${result.gameId} result digest does not match its contents`);
  }
}

/**
 * Recomputes the CPU precompute digest exactly as the engine does
 * (`precomputeUniverseCpuGames` in game.ts): header fields plus the
 * (gameId, resultDigest) pairs in slot/gameId order.
 */
function cpuPrecomputeDigestOf(
  header: {
    readonly rulesVersion: string;
    readonly rulesDigest: string;
    readonly scheduleDigest: string;
    readonly engineVersion: string;
    readonly dataVersion: string;
    readonly profileVersion: string;
  },
  games: readonly UniverseGameResult[],
): string {
  const ordered = [...games].sort((a, b) => a.slot - b.slot || (a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : 0));
  return universeDigest(
    canonicalJson({
      version: UNIVERSE_CPU_PRECOMPUTE_VERSION,
      rulesVersion: header.rulesVersion,
      rulesDigest: header.rulesDigest,
      scheduleDigest: header.scheduleDigest,
      engineVersion: header.engineVersion,
      dataVersion: header.dataVersion,
      profileVersion: header.profileVersion,
      games: ordered.map((game) => ({ gameId: game.gameId, resultDigest: game.resultDigest })),
    }),
  );
}

function assertCpuPrecomputeDigest(
  cpu: { readonly digest: string } & Parameters<typeof cpuPrecomputeDigestOf>[0],
  games: readonly UniverseGameResult[],
  makeError: IntegrityErrorFactory,
): void {
  if (cpuPrecomputeDigestOf(cpu, games) !== cpu.digest) {
    throw makeError('CPU precompute digest does not match its header and games');
  }
}

/**
 * Storage ids (`[runId+gameId]` primary-key half, `hb-` prefixed for havoc
 * baseline rows) must be unique across every scope: a CPU game and a user
 * game sharing a gameId (or a baseline `hb-` collision) would otherwise
 * silently overwrite each other in `leagueGames`.
 */
function assertArcadeStorageIdsUnique(
  entries: readonly { readonly game: UniverseGameResult; readonly scope: UniverseEditionLeagueGameScope }[],
  makeError: IntegrityErrorFactory,
): void {
  const seen = new Set<string>();
  for (const { game, scope } of entries) {
    const storageId = universeEditionLeagueGameStorageIdOf(scope, game.gameId);
    if (seen.has(storageId)) {
      throw makeError(`duplicate league game storage id ${storageId} across scopes`);
    }
    seen.add(storageId);
  }
}

/** Validates a scenario-record view and builds its durable record row. */
function scenarioRecordRowOf(input: UniverseEditionScenarioRecordView): StoredUniverseEditionRecordRow {
  const scenarioId = universeScenarioIdSchema.parse(input.scenarioId);
  const record = hotSeatScenarioRecordSchema.parse({
    saveSchemaVersion: UNIVERSE_STATE_SCHEMA_VERSION,
    scenarioId,
    best: input.best,
    final: input.final,
    ...(input.rebuildRush === undefined ? {} : { rebuildRush: input.rebuildRush }),
    updatedAtIso: input.updatedAtIso,
  });
  return universeEditionRecordRowSchema.parse({
    saveSchemaVersion: SAVE_VERSION,
    recordKey: universeEditionScenarioRecordKey(scenarioId),
    scenarioId,
    record,
    updatedAtIso: record.updatedAtIso,
  });
}

/**
 * Fresh New-edition Universe database (`hoop-rush-universe-v1`). This class
 * never instantiates the legacy `HoopRushDatabase` and never touches
 * `hoop-rush-saves-v3`; legacy saves are frozen on their own branch.
 */
export class UniverseEditionDatabase extends Dexie {
  runs!: EntityTable<StoredUniverseEditionRun, 'runId'>;
  summaries!: EntityTable<StoredUniverseEditionSummary, 'runId'>;
  active!: EntityTable<StoredUniverseEditionActive, 'recordId'>;
  commands!: EntityTable<StoredUniverseEditionCommand, 'commandId'>;
  leagueGames!: Table<StoredUniverseEditionLeagueGame, [string, string]>;
  history!: EntityTable<StoredUniverseEditionHistory, 'runId'>;
  records!: EntityTable<StoredUniverseEditionRecordRow, 'recordKey'>;
  profile!: EntityTable<StoredUniverseEditionProfile, 'id'>;

  constructor(name: string = UNIVERSE_EDITION_DATABASE_NAME) {
    super(name);
    this.version(1).stores({
      runs: 'runId, kind, updatedAtIso',
      summaries: 'runId, kind, updatedAtIso',
      active: 'recordId',
      commands: 'commandId, runId',
      leagueGames: '[runId+gameId], runId, [runId+phase+round]',
      history: 'runId, completedAtIso, kind',
      records: 'recordKey',
      profile: 'id',
    });
  }
}

export type UniverseEditionLoadedRun =
  | {
      readonly mode: 'full-roster';
      readonly kind: 'franchise' | 'rebuild-rush';
      readonly summary: StoredUniverseEditionSummary;
      readonly state: UniverseState;
      readonly rules: UniverseRuleSnapshot;
    }
  | {
      readonly mode: 'arcade';
      readonly kind: 'classic' | 'sandbox' | 'havoc';
      readonly summary: StoredUniverseEditionSummary;
      readonly state: UniverseEditionArcadeRunState;
      readonly rules: UniverseRuleSnapshot;
    };

export interface UniverseEditionCreateFullRosterInput {
  readonly name: string;
  readonly kind: 'franchise' | 'rebuild-rush';
  readonly presetId?: 'franchise' | 'rebuild-rush';
  readonly state: UniverseState;
  readonly rules: UniverseRuleSnapshot;
  readonly nowIso?: string;
  readonly activate?: boolean;
  /** Written atomically in the creation transaction; untouched when creation fails. */
  readonly scenarioRecord?: UniverseEditionScenarioRecordView;
}

export interface UniverseEditionCreateArcadeInput {
  readonly name: string;
  readonly kind: 'classic' | 'sandbox' | 'havoc';
  readonly presetId?: 'classic' | 'sandbox' | 'havoc';
  readonly state: UniverseEditionArcadeRunState;
  readonly nowIso?: string;
  readonly activate?: boolean;
}

export type UniverseEditionCreateRunInput = UniverseEditionCreateFullRosterInput | UniverseEditionCreateArcadeInput;

export interface UniverseEditionArcadeCommandInput {
  readonly commandId: string;
  readonly commandType: string;
  readonly payloadDigest?: string;
  readonly result?: unknown;
}

export interface UniverseEditionCommitArcadeResult {
  readonly summary: StoredUniverseEditionSummary;
  readonly replayed: boolean;
  readonly result?: unknown;
}

export interface UniverseEditionListGamesFilter {
  readonly phase?: 'regular' | 'playoff';
  readonly scope?: UniverseEditionLeagueGameScope;
  readonly upToRound?: number;
  readonly userOnly?: boolean;
}

function franchiseDisplayName(franchiseId: string): string {
  try {
    return universeEditionFranchiseOf(franchiseId).displayName;
  } catch {
    return franchiseId;
  }
}

/** Splits a validated arcade state into its at-rest header (no game arrays). */
export function stripUniverseEditionArcadeState(state: UniverseEditionArcadeRunState): UniverseEditionArcadeStrippedState {
  const validated = universeEditionArcadeRunStateSchema.parse(state);
  assertRulesSnapshotDigest(validated.rules, conflictError);
  assertArcadeStorageIdsUnique(
    [
      ...(validated.cpuPrecompute?.games ?? []).map((game) => ({ game, scope: 'cpu' as const })),
      ...validated.userResults.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
      ...validated.playoffResults.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
      ...(validated.havoc?.baselineUserResults ?? []).map((game) => ({ game, scope: 'havoc-baseline' as const })),
    ],
    conflictError,
  );
  const cpu = validated.cpuPrecompute;
  if (cpu !== null) assertCpuPrecomputeDigest(cpu, cpu.games, conflictError);
  return universeEditionArcadeStrippedStateSchema.parse({
    schemaVersion: validated.schemaVersion,
    runId: validated.runId,
    revision: validated.revision,
    presetId: validated.presetId,
    runSeed: validated.runSeed,
    seasonKey: validated.seasonKey,
    dataVersion: validated.dataVersion,
    userTeamId: validated.userTeamId,
    rules: validated.rules,
    profile: validated.profile,
    phase: validated.phase,
    draft: validated.draft,
    league: validated.league,
    cpuPrecompute:
      cpu === null
        ? null
        : universeEditionCpuPrecomputeHeaderSchema.parse({
            version: cpu.version,
            rulesVersion: cpu.rulesVersion,
            rulesDigest: cpu.rulesDigest,
            scheduleDigest: cpu.scheduleDigest,
            engineVersion: cpu.engineVersion,
            dataVersion: cpu.dataVersion,
            profileVersion: cpu.profileVersion,
            digest: cpu.digest,
            gameCount: cpu.games.length,
          }),
    userResultsCount: validated.userResults.length,
    revealedThroughRound: validated.revealedThroughRound,
    playoffResultsCount: validated.playoffResults.length,
    revealedThroughPlayoffRound: validated.revealedThroughPlayoffRound,
    ...(validated.havoc === undefined
      ? {}
      : {
          havoc: {
            comparisonStatus: validated.havoc.comparisonStatus,
            baselineUserResultsCount: validated.havoc.baselineUserResults.length,
            comparison: validated.havoc.comparison,
          },
        }),
  });
}

/** Builds one validated `leagueGames` row for a single game result. */
function leagueGameRowOf(
  runId: UniverseEditionArcadeRunState['runId'],
  result: UniverseGameResult,
  scope?: UniverseEditionLeagueGameScope,
): StoredUniverseEditionLeagueGame {
  assertGameResultDigest(result, conflictError);
  const resolvedScope = scope ?? universeEditionScopeOfGame(result);
  return universeEditionLeagueGameRowSchema.parse({
    runId,
    gameId: universeEditionLeagueGameStorageIdOf(resolvedScope, result.gameId),
    scope: resolvedScope,
    phase: result.phase,
    round: result.round,
    slot: result.slot,
    isUserGame: result.isUserGame,
    resultDigest: result.resultDigest,
    result,
  });
}

/**
 * Builds the `leagueGames` rows for a validated arcade state, rejecting
 * duplicate storage game ids across scopes (the `[runId+gameId]` primary
 * key would otherwise silently overwrite one scope's row with another's).
 */
export function universeEditionLeagueGameRowsOf(state: UniverseEditionArcadeRunState): StoredUniverseEditionLeagueGame[] {
  const validated = universeEditionArcadeRunStateSchema.parse(state);
  assertRulesSnapshotDigest(validated.rules, conflictError);
  if (validated.cpuPrecompute !== null) assertCpuPrecomputeDigest(validated.cpuPrecompute, validated.cpuPrecompute.games, conflictError);
  const rows: StoredUniverseEditionLeagueGame[] = [];
  const seen = new Set<string>();
  const add = (result: UniverseGameResult, scope?: UniverseEditionLeagueGameScope): void => {
    const resolvedScope = scope ?? universeEditionScopeOfGame(result);
    const storageId = universeEditionLeagueGameStorageIdOf(resolvedScope, result.gameId);
    if (seen.has(storageId)) {
      throw new SaveConflictError(`duplicate league game storage id ${storageId} across scopes`);
    }
    seen.add(storageId);
    rows.push(leagueGameRowOf(validated.runId, result, resolvedScope));
  };
  for (const game of validated.cpuPrecompute?.games ?? []) add(game);
  for (const game of validated.userResults) add(game);
  for (const game of validated.playoffResults) add(game);
  // Baseline user games share gameIds with the mutated user results; the
  // `havoc-baseline` scope (and its hb- storage prefix) keeps them distinct.
  for (const game of validated.havoc?.baselineUserResults ?? []) add(game, 'havoc-baseline');
  return rows;
}

/** Field-wise CPU header equality (digest + schedule + counts + versions). */
function cpuPrecomputeHeaderEqual(
  left: NonNullable<UniverseEditionArcadeStrippedState['cpuPrecompute']>,
  right: NonNullable<UniverseEditionArcadeStrippedState['cpuPrecompute']>,
): boolean {
  return (
    left.version === right.version &&
    left.rulesVersion === right.rulesVersion &&
    left.rulesDigest === right.rulesDigest &&
    left.scheduleDigest === right.scheduleDigest &&
    left.engineVersion === right.engineVersion &&
    left.dataVersion === right.dataVersion &&
    left.profileVersion === right.profileVersion &&
    left.digest === right.digest &&
    left.gameCount === right.gameCount
  );
}

interface ArcadeSummaryFields {
  readonly checkpoint: UniverseEditionCheckpoint;
  readonly statusLabel: string;
  readonly seasonKey: StoredUniverseEditionSummary['seasonKey'];
  readonly userTeamId: StoredUniverseEditionSummary['userTeamId'];
  readonly teamDisplayName: string;
  readonly headline: string;
  readonly userRecord: { readonly wins: number; readonly losses: number };
  readonly cpuPrecomputeDigest?: string;
  readonly revealedThroughRound: number;
  readonly revealedThroughPlayoffRound: number;
  readonly havocComparisonStatus?: StoredUniverseEditionSummary['havocComparisonStatus'];
}

/** Pure aggregate summary fields for an arcade state (wins/losses, checkpoint, headline). */
export function universeEditionArcadeSummaryFields(state: UniverseEditionArcadeRunState): ArcadeSummaryFields {
  const validated = universeEditionArcadeRunStateSchema.parse(state);
  let wins = 0;
  let losses = 0;
  for (const result of validated.userResults) {
    if (result.winnerTeamId === validated.userTeamId) wins += 1;
    else losses += 1;
  }
  const teamDisplayName =
    validated.league?.teams.find((team) => team.teamId === validated.userTeamId)?.displayName ?? franchiseDisplayName(validated.userTeamId);
  const checkpoint: UniverseEditionCheckpoint =
    validated.phase === 'draft'
      ? 'draft'
      : validated.phase === 'regular-season'
        ? 'regular-season'
        : validated.phase === 'playoffs'
          ? 'playoffs'
          : 'complete';
  const headline =
    validated.phase === 'draft'
      ? `Draft · ${teamDisplayName}`
      : validated.phase === 'complete'
        ? `Season complete · ${wins}W ${losses}L`
        : `${teamDisplayName} · ${wins}W ${losses}L`;
  return {
    checkpoint,
    statusLabel: validated.phase,
    seasonKey: validated.seasonKey,
    userTeamId: validated.userTeamId,
    teamDisplayName,
    headline,
    userRecord: { wins, losses },
    ...(validated.cpuPrecompute === null ? {} : { cpuPrecomputeDigest: validated.cpuPrecompute.digest }),
    revealedThroughRound: validated.revealedThroughRound,
    revealedThroughPlayoffRound: validated.revealedThroughPlayoffRound,
    // Reflective of the mutated user record only; the baseline arm is
    // reachable through state.havoc on load, never through this record.
    ...(validated.havoc === undefined ? {} : { havocComparisonStatus: validated.havoc.comparisonStatus }),
  };
}

function fullRosterIsComplete(state: UniverseState): boolean {
  return state.status === 'completed' || state.status === 'fired' || state.challenge?.frozenResult != null;
}

function fullRosterCheckpointOf(state: UniverseState): UniverseEditionCheckpoint {
  if (fullRosterIsComplete(state)) return 'complete';
  if (state.phase === 'playoffs') return 'playoffs';
  if (state.phase === 'regular-season') return 'regular-season';
  return 'preseason';
}

/** Career regular-season record for the shelf (mirrors the legacy slot summary). */
function fullRosterRecordOf(state: UniverseState): { readonly wins: number; readonly losses: number } {
  let wins = 0;
  let losses = 0;
  for (const archive of state.history) {
    wins += archive.userRegularWins;
    losses += archive.userRegularLosses;
  }
  if (!state.history.some((archive) => archive.seasonKey === state.seasonKey)) {
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      const userWon = game.homeTeamId === state.userTeamId ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
      if (userWon) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses };
}

function historyRowOf(summary: StoredUniverseEditionSummary): StoredUniverseEditionHistory {
  return universeEditionHistoryRowSchema.parse({
    saveSchemaVersion: SAVE_VERSION,
    runId: summary.runId,
    kind: summary.kind,
    presetId: summary.presetId,
    name: summary.name,
    completedAtIso: summary.completedAtIso ?? summary.updatedAtIso,
    checkpoint: 'complete',
    revision: summary.revision,
    ...(summary.seasonKey === undefined ? {} : { seasonKey: summary.seasonKey }),
    ...(summary.userTeamId === undefined ? {} : { userTeamId: summary.userTeamId }),
    ...(summary.teamDisplayName === undefined ? {} : { teamDisplayName: summary.teamDisplayName }),
    ...(summary.scenarioId === undefined ? {} : { scenarioId: summary.scenarioId }),
    ...(summary.headline === undefined ? {} : { headline: summary.headline }),
    ...(summary.userRecord === undefined ? {} : { userRecord: summary.userRecord }),
    ...(summary.havocComparisonStatus === undefined ? {} : { havocComparisonStatus: summary.havocComparisonStatus }),
    rulesDigest: summary.rulesDigest,
    stateDigest: summary.stateDigest,
  });
}

/**
 * Validates a replacement full-roster rules snapshot against the stored
 * one and returns the parsed next snapshot. Franchise saves may change
 * only rules whose definition `editPolicy` is `editable`; Rebuild Rush
 * rules are fully locked at creation. A tampered digest (one that does
 * not match the engine digest of the next rules) or a version change is
 * rejected, except that resubmitting the exact stored snapshot is always
 * accepted. Throws `SaveConflictError` naming the offending rule ids.
 */
export function assertEditableFullRosterRulesTransition(
  previous: UniverseRuleSnapshot,
  next: UniverseRuleSnapshot,
  kind: 'franchise' | 'rebuild-rush',
): UniverseRuleSnapshot {
  let parsedPrevious: UniverseRuleSnapshot;
  let parsedNext: UniverseRuleSnapshot;
  try {
    parsedPrevious = universeRuleSnapshotSchema.parse(previous);
    parsedNext = universeRuleSnapshotSchema.parse(next);
  } catch (cause) {
    throw new SaveConflictError(`invalid universe rules snapshot: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (parsedPrevious.rules.roster.mode !== 'full-roster' || parsedNext.rules.roster.mode !== 'full-roster') {
    throw new SaveConflictError('full-roster saves require full-roster rules');
  }
  if (parsedNext.version !== parsedPrevious.version) {
    throw new SaveConflictError(`universe rules version cannot change (${parsedPrevious.version} -> ${parsedNext.version})`);
  }
  const changed = universeRulesDiff(parsedPrevious.rules, parsedNext.rules);
  // The digest is verified even when the snapshot is resubmitted unchanged:
  // an unchanged-but-tampered digest must never ride through on identity.
  assertRulesSnapshotDigest(parsedNext, conflictError);
  if (kind === 'rebuild-rush') {
    if (changed.length > 0) {
      throw new SaveConflictError(`rebuild-rush rules are locked at creation and cannot change: ${changed.join(', ')}`);
    }
    return parsedNext;
  }
  const forbidden = changed.filter((id) => universeRuleDefinitionOf(id as UniverseRuleId).editPolicy !== 'editable');
  if (forbidden.length > 0) {
    throw new SaveConflictError(
      `franchise rules cannot change locked fields after creation: ${forbidden.join(', ')} (changed: ${changed.join(', ')})`,
    );
  }
  return parsedNext;
}

/**
 * Shared repository for every New-edition Universe mode in the fresh
 * `hoop-rush-universe-v1` database. Full-roster saves (Franchise, Rebuild
 * Rush) store the validated legacy `UniverseState` payload with a strict
 * exactly-one-step CAS. Arcade saves (Classic, Sandbox) store a stripped
 * header in the run row and every game result in `leagueGames` rows, with a
 * command ledger for idempotent commits. Summaries are the only rows read
 * for listing, so one corrupt save cannot hide healthy slots. Scenario
 * records and the profile live outside run slots and survive slot deletion.
 */
export class DexieUniverseEditionRepository {
  private readonly db: UniverseEditionDatabase;

  constructor(db: UniverseEditionDatabase = new UniverseEditionDatabase()) {
    this.db = db;
  }

  private parseRunRow(row: unknown, expectedRunId?: string): StoredUniverseEditionRun {
    if (typeof row === 'object' && row !== null) {
      const kind = (row as { kind?: unknown }).kind;
      if (typeof kind === 'string' && !(UNIVERSE_EDITION_SUPPORTED_SAVE_KINDS as readonly string[]).includes(kind)) {
        throw unsupportedSave(`universe edition save kind ${kind} is not supported by this build`);
      }
    }
    const parsed = parseVersionedRecord({
      schema: universeEditionRunRecordSchema,
      row,
      label: 'universe edition run',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
    if (expectedRunId !== undefined && parsed.runId !== expectedRunId) {
      throw corruptSave('universe edition run key mismatch');
    }
    if (universeEditionDigest(parsed.payload) !== parsed.stateDigest) {
      throw corruptSave('universe edition run state digest mismatch');
    }
    if (parsed.payload.mode === 'full-roster') {
      assertRulesSnapshotDigest(parsed.payload.rules, corruptSave);
    } else {
      assertRulesSnapshotDigest(parsed.payload.state.rules, corruptSave);
    }
    return parsed;
  }

  private parseSummaryRow(row: unknown, expectedRunId?: string): StoredUniverseEditionSummary {
    const parsed = parseVersionedRecord({
      schema: universeEditionSlotSummarySchema,
      row,
      label: 'universe edition slot summary',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
    if (expectedRunId !== undefined && parsed.runId !== expectedRunId) {
      throw corruptSave('universe edition slot summary key mismatch');
    }
    return parsed;
  }

  private parseActiveRow(row: unknown): StoredUniverseEditionActive {
    return parseVersionedRecord({
      schema: universeEditionActiveRowSchema,
      row,
      label: 'universe edition active pointer',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
  }

  private parseCommandRow(row: unknown): StoredUniverseEditionCommand {
    return parseVersionedRecord({
      schema: universeEditionCommandRowSchema,
      row,
      label: 'universe edition command',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
  }

  private parseHistoryRow(row: unknown): StoredUniverseEditionHistory {
    return parseVersionedRecord({
      schema: universeEditionHistoryRowSchema,
      row,
      label: 'universe edition history',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
  }

  private parseGameRow(row: unknown): StoredUniverseEditionLeagueGame {
    return parseRecord(universeEditionLeagueGameRowSchema, row, 'universe edition league game', corruptSave);
  }

  private parseRecordRow(row: unknown): StoredUniverseEditionRecordRow {
    return parseVersionedRecord({
      schema: universeEditionRecordRowSchema,
      row,
      label: 'universe edition scenario record',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
  }

  private parseProfileRow(row: unknown): StoredUniverseEditionProfile {
    return parseVersionedRecord({
      schema: universeEditionProfileSchema,
      row,
      label: 'universe edition profile',
      expectedVersion: SAVE_VERSION,
      unsupported: unsupportedSave,
      corrupt: corruptSave,
    });
  }

  private buildFullRosterRecords(input: {
    readonly name: string;
    readonly kind: 'franchise' | 'rebuild-rush';
    readonly createdAtIso: string;
    readonly state: UniverseState;
    readonly rules: UniverseRuleSnapshot;
  }): { readonly run: StoredUniverseEditionRun; readonly summary: StoredUniverseEditionSummary } {
    const state = universeStateSchema.parse(input.state);
    const rules = universeRuleSnapshotSchema.parse(input.rules);
    assertRulesSnapshotDigest(rules, conflictError);
    if (rules.rules.roster.mode !== 'full-roster') {
      throw new SaveConflictError('full-roster saves require full-roster rules');
    }
    const rebuild = input.kind === 'rebuild-rush';
    if (rebuild !== (state.challenge !== undefined)) {
      throw new SaveConflictError(
        rebuild ? 'rebuild-rush saves require a challenge scenario in state' : 'franchise saves cannot carry a challenge scenario',
      );
    }
    const payload = { mode: 'full-roster' as const, presetId: input.kind, rules, state };
    const stateDigest = universeEditionDigest(payload);
    const run = universeEditionRunRecordSchema.parse({
      saveSchemaVersion: SAVE_VERSION,
      edition: 'universe',
      kind: input.kind,
      runId: state.runId,
      name: input.name,
      presetId: input.kind,
      createdAtIso: input.createdAtIso,
      updatedAtIso: state.updatedAtIso,
      revision: state.revision,
      stateDigest,
      rulesDigest: rules.digest,
      rulesVersion: rules.version,
      payload,
    });
    const record = fullRosterRecordOf(state);
    const scenarioId = state.header.scenarioId ?? state.challenge?.scenarioId;
    const complete = fullRosterIsComplete(state);
    const summary = universeEditionSlotSummarySchema.parse({
      saveSchemaVersion: SAVE_VERSION,
      runId: state.runId,
      name: input.name,
      kind: input.kind,
      presetId: input.kind,
      createdAtIso: input.createdAtIso,
      updatedAtIso: state.updatedAtIso,
      revision: state.revision,
      checkpoint: fullRosterCheckpointOf(state),
      statusLabel: state.status,
      seasonKey: state.seasonKey,
      userTeamId: state.userTeamId,
      teamDisplayName: state.teams.find((team) => team.teamId === state.userTeamId)?.displayName ?? franchiseDisplayName(state.userTeamId),
      ...(scenarioId === undefined ? {} : { scenarioId }),
      headline: `${record.wins}W ${record.losses}L`,
      userRecord: record,
      rulesDigest: rules.digest,
      stateDigest,
      ...(complete ? { completedAtIso: state.updatedAtIso } : {}),
    });
    return { run, summary };
  }

  private buildArcadeRecords(input: {
    readonly name: string;
    readonly kind: 'classic' | 'sandbox' | 'havoc';
    readonly createdAtIso: string;
    readonly updatedAtIso: string;
    readonly state: UniverseEditionArcadeRunState;
  }): {
    readonly run: StoredUniverseEditionRun;
    readonly summary: StoredUniverseEditionSummary;
    readonly stripped: UniverseEditionArcadeStrippedState;
  } {
    const state = universeEditionArcadeRunStateSchema.parse(input.state);
    if (state.presetId !== input.kind) {
      throw new SaveConflictError(`arcade state preset ${state.presetId} does not match save kind ${input.kind}`);
    }
    if (state.rules.rules.roster.mode !== 'five-player') {
      throw new SaveConflictError('arcade saves require five-player rules');
    }
    const stripped = stripUniverseEditionArcadeState(state);
    const payload = { mode: 'arcade' as const, state: stripped };
    const stateDigest = universeEditionDigest(payload);
    const run = universeEditionRunRecordSchema.parse({
      saveSchemaVersion: SAVE_VERSION,
      edition: 'universe',
      kind: input.kind,
      runId: state.runId,
      name: input.name,
      presetId: input.kind,
      createdAtIso: input.createdAtIso,
      updatedAtIso: input.updatedAtIso,
      revision: state.revision,
      stateDigest,
      rulesDigest: state.rules.digest,
      rulesVersion: state.rules.version,
      payload,
    });
    const fields = universeEditionArcadeSummaryFields(state);
    const summary = universeEditionSlotSummarySchema.parse({
      saveSchemaVersion: SAVE_VERSION,
      runId: state.runId,
      name: input.name,
      kind: input.kind,
      presetId: input.kind,
      createdAtIso: input.createdAtIso,
      updatedAtIso: input.updatedAtIso,
      revision: state.revision,
      checkpoint: fields.checkpoint,
      statusLabel: fields.statusLabel,
      seasonKey: fields.seasonKey,
      userTeamId: fields.userTeamId,
      teamDisplayName: fields.teamDisplayName,
      headline: fields.headline,
      userRecord: fields.userRecord,
      ...(fields.cpuPrecomputeDigest === undefined ? {} : { cpuPrecomputeDigest: fields.cpuPrecomputeDigest }),
      revealedThroughRound: fields.revealedThroughRound,
      revealedThroughPlayoffRound: fields.revealedThroughPlayoffRound,
      ...(fields.havocComparisonStatus === undefined ? {} : { havocComparisonStatus: fields.havocComparisonStatus }),
      rulesDigest: state.rules.digest,
      stateDigest,
      ...(fields.checkpoint === 'complete' ? { completedAtIso: input.updatedAtIso } : {}),
    });
    return { run, summary, stripped };
  }

  private activeRowFor(scope: UniverseEditionActiveScope, runId: string, updatedAtIso: string): StoredUniverseEditionActive {
    return universeEditionActiveRowSchema.parse({
      saveSchemaVersion: SAVE_VERSION,
      recordId: universeEditionActiveRecordId(scope),
      scope,
      runId,
      updatedAtIso,
    });
  }

  private rehydrateArcadeState(
    stripped: UniverseEditionArcadeStrippedState,
    rows: readonly StoredUniverseEditionLeagueGame[],
  ): UniverseEditionArcadeRunState {
    const byScope = (scope: UniverseEditionLeagueGameScope): UniverseGameResult[] =>
      rows
        .filter((row) => row.scope === scope)
        .map((row) => row.result)
        .sort(
          (a, b) =>
            a.round - b.round ||
            a.slot - b.slot ||
            (a.seriesSlot ?? 0) - (b.seriesSlot ?? 0) ||
            (a.gameOrdinal ?? 1) - (b.gameOrdinal ?? 1) ||
            (a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : 0),
        );
    const cpuGames = byScope('cpu');
    const userResults = byScope('user');
    const playoffResults = byScope('playoff');
    const baselineUserResults = byScope('havoc-baseline');
    if (stripped.cpuPrecompute !== null && cpuGames.length !== stripped.cpuPrecompute.gameCount) {
      throw corruptSave(
        `arcade run ${stripped.runId} stores ${String(cpuGames.length)} CPU games, header claims ${String(stripped.cpuPrecompute.gameCount)}`,
      );
    }
    if (stripped.cpuPrecompute === null && cpuGames.length !== 0) {
      throw corruptSave(`arcade run ${stripped.runId} stores CPU games without a precompute header`);
    }
    if (userResults.length !== stripped.userResultsCount) {
      throw corruptSave(`arcade run ${stripped.runId} user result count mismatch`);
    }
    if (playoffResults.length !== stripped.playoffResultsCount) {
      throw corruptSave(`arcade run ${stripped.runId} playoff result count mismatch`);
    }
    if (baselineUserResults.length !== (stripped.havoc?.baselineUserResultsCount ?? 0)) {
      throw corruptSave(`arcade run ${stripped.runId} havoc baseline result count mismatch`);
    }
    assertRulesSnapshotDigest(stripped.rules, corruptSave);
    assertArcadeStorageIdsUnique(
      [
        ...cpuGames.map((game) => ({ game, scope: 'cpu' as const })),
        ...userResults.map((game) => ({ game, scope: 'user' as const })),
        ...playoffResults.map((game) => ({ game, scope: 'playoff' as const })),
        ...baselineUserResults.map((game) => ({ game, scope: 'havoc-baseline' as const })),
      ],
      corruptSave,
    );
    for (const game of [...cpuGames, ...userResults, ...playoffResults, ...baselineUserResults]) {
      assertGameResultDigest(game, corruptSave);
    }
    if (stripped.cpuPrecompute !== null) {
      assertCpuPrecomputeDigest(stripped.cpuPrecompute, cpuGames, corruptSave);
    }
    const { gameCount: _gameCount, ...cpuHeader } = stripped.cpuPrecompute ?? {
      version: 'universe-cpu-precompute-v1' as const,
      rulesVersion: '',
      rulesDigest: '',
      scheduleDigest: '',
      engineVersion: '',
      dataVersion: '',
      profileVersion: '',
      digest: '',
      gameCount: 0,
    };
    const { userResultsCount: _userCount, playoffResultsCount: _playoffCount, havoc: strippedHavoc, ...rest } = stripped;
    try {
      return universeEditionArcadeRunStateSchema.parse({
        ...rest,
        cpuPrecompute: stripped.cpuPrecompute === null ? null : { ...cpuHeader, games: cpuGames },
        userResults,
        playoffResults,
        ...(strippedHavoc === undefined
          ? {}
          : { havoc: { comparisonStatus: strippedHavoc.comparisonStatus, baselineUserResults, comparison: strippedHavoc.comparison } }),
      });
    } catch (cause) {
      throw corruptSave(cause instanceof Error ? cause.message : 'rehydrated arcade state is invalid');
    }
  }

  /**
   * Creates a run slot atomically (run row, summary, arcade game rows, and
   * the active pointer unless `activate` is false). Rejects duplicate run
   * ids and, for arcade states, duplicate game ids.
   */
  async createRun(input: UniverseEditionCreateRunInput): Promise<StoredUniverseEditionSummary> {
    const name = universeSlotNameSchema.parse(input.name);
    const nowIso = input.nowIso ?? new Date().toISOString();
    const kind = input.kind as string;
    if (!(UNIVERSE_EDITION_SUPPORTED_SAVE_KINDS as readonly string[]).includes(kind)) {
      throw unsupportedSave(`universe edition save kind ${kind} is not supported by this build`);
    }
    if (kind === 'franchise' || kind === 'rebuild-rush') {
      const full = input as UniverseEditionCreateFullRosterInput;
      if (full.rules === undefined) {
        throw new SaveConflictError('full-roster creation requires a rules snapshot');
      }
      if (full.presetId !== undefined && full.presetId !== full.kind) {
        throw new SaveConflictError('presetId must match the save kind');
      }
      const { run, summary } = this.buildFullRosterRecords({
        name,
        kind: full.kind,
        createdAtIso: nowIso,
        state: full.state,
        rules: full.rules,
      });
      const scenarioRecordRow = full.scenarioRecord === undefined ? null : scenarioRecordRowOf(full.scenarioRecord);
      await this.db.transaction('rw', [this.db.runs, this.db.summaries, this.db.active, this.db.history, this.db.records], async () => {
        if ((await this.db.runs.get(run.runId)) !== undefined || (await this.db.summaries.get(run.runId)) !== undefined) {
          throw new SaveConflictError(`a universe edition save with run ${run.runId} already exists`);
        }
        await this.db.runs.put(run);
        await this.db.summaries.put(summary);
        if (summary.checkpoint === 'complete') await this.db.history.put(historyRowOf(summary));
        if (full.activate !== false) {
          await this.db.active.put(this.activeRowFor(universeEditionScopeOfKind(full.kind), run.runId, summary.updatedAtIso));
        }
        // Atomic with the slot creation: a failed/duplicate create attempt
        // record never lands, and a landed record always has its slot write.
        if (scenarioRecordRow !== null) await this.db.records.put(scenarioRecordRow);
      });
      return summary;
    }
    const arcade = input as UniverseEditionCreateArcadeInput;
    if (arcade.presetId !== undefined && arcade.presetId !== arcade.kind) {
      throw new SaveConflictError('presetId must match the save kind');
    }
    const { run, summary } = this.buildArcadeRecords({
      name,
      kind: arcade.kind,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      state: arcade.state,
    });
    const gameRows = universeEditionLeagueGameRowsOf(arcade.state);
    await this.db.transaction('rw', [this.db.runs, this.db.summaries, this.db.active, this.db.history, this.db.leagueGames], async () => {
      if ((await this.db.runs.get(run.runId)) !== undefined || (await this.db.summaries.get(run.runId)) !== undefined) {
        throw new SaveConflictError(`a universe edition save with run ${run.runId} already exists`);
      }
      await this.db.runs.put(run);
      await this.db.summaries.put(summary);
      if (gameRows.length > 0) await this.db.leagueGames.bulkPut(gameRows);
      if (summary.checkpoint === 'complete') await this.db.history.put(historyRowOf(summary));
      if (arcade.activate !== false) {
        await this.db.active.put(this.activeRowFor(universeEditionScopeOfKind(arcade.kind), run.runId, summary.updatedAtIso));
      }
    });
    return summary;
  }

  /** Convenience for full-roster creation; kind derives from the challenge flag when omitted. */
  async createFullRosterSlot(
    state: UniverseState,
    name: string,
    rules: UniverseRuleSnapshot,
    options: {
      readonly kind?: 'franchise' | 'rebuild-rush';
      readonly nowIso?: string;
      readonly activate?: boolean;
      readonly scenarioRecord?: UniverseEditionScenarioRecordView;
    } = {},
  ): Promise<StoredUniverseEditionSummary> {
    const validated = universeStateSchema.parse(state);
    const kind = options.kind ?? (validated.challenge !== undefined ? 'rebuild-rush' : 'franchise');
    return this.createRun({ name, kind, presetId: kind, state: validated, rules, ...options });
  }

  /**
   * Loads and strictly revalidates one run. Arcade states are rehydrated
   * from `leagueGames` rows and re-validated against the full contract
   * schema. Damaged rows throw `SaveLoadError('corrupt')`, unsupported
   * versions/kinds throw `SaveLoadError('unsupported')`; nothing is deleted
   * or rewritten on read.
   */
  async loadRun(runId: string): Promise<UniverseEditionLoadedRun | null> {
    const runKey = runId as StoredUniverseEditionRun['runId'];
    const runRow = await this.db.runs.get(runKey);
    if (runRow === undefined) return null;
    const run = this.parseRunRow(runRow, runId);
    const summaryRow = await this.db.summaries.get(runKey);
    if (summaryRow === undefined) {
      throw corruptSave(`universe edition slot ${runId} summary is missing`);
    }
    const summary = this.parseSummaryRow(summaryRow, runId);
    if (summary.revision !== run.revision || summary.stateDigest !== run.stateDigest || summary.rulesDigest !== run.rulesDigest) {
      throw corruptSave(`universe edition slot ${runId} summary does not match its run row`);
    }
    if (run.payload.mode === 'full-roster') {
      return {
        mode: 'full-roster',
        kind: run.kind as 'franchise' | 'rebuild-rush',
        summary,
        state: run.payload.state,
        rules: run.payload.rules,
      };
    }
    const gameRows = await this.db.leagueGames.where('runId').equals(runId).toArray();
    const parsedGames = gameRows.map((row) => this.parseGameRow(row));
    const state = this.rehydrateArcadeState(run.payload.state, parsedGames);
    return { mode: 'arcade', kind: run.kind as 'classic' | 'sandbox' | 'havoc', summary, state, rules: state.rules };
  }

  /** Loads the run the active pointer for a scope references, or null when unset. */
  async loadActiveRun(scope: UniverseEditionActiveScope): Promise<UniverseEditionLoadedRun | null> {
    const pointerRow = await this.db.active.get(universeEditionActiveRecordId(scope));
    if (pointerRow === undefined) return null;
    const pointer = this.parseActiveRow(pointerRow);
    const loaded = await this.loadRun(pointer.runId);
    if (loaded === null) {
      throw corruptSave(`active universe edition pointer references missing run ${pointer.runId}`);
    }
    if (universeEditionScopeOfKind(loaded.kind) !== scope) {
      throw corruptSave(`active universe edition pointer for ${scope} references a ${loaded.kind} run`);
    }
    return loaded;
  }

  /** Moves a scope's active pointer to an existing healthy run. */
  async selectActiveRun(scope: UniverseEditionActiveScope, runId: string, options: { readonly nowIso?: string } = {}): Promise<void> {
    const runKey = runId as StoredUniverseEditionRun['runId'];
    await this.db.transaction('rw', [this.db.runs, this.db.summaries, this.db.active], async () => {
      const runRow = await this.db.runs.get(runKey);
      if (runRow === undefined) {
        throw new SaveConflictError(`universe edition save ${runId} does not exist`);
      }
      const run = this.parseRunRow(runRow, runId);
      const summaryRow = await this.db.summaries.get(runKey);
      if (summaryRow === undefined) {
        throw corruptSave(`universe edition slot ${runId} summary is missing`);
      }
      this.parseSummaryRow(summaryRow, runId);
      if (universeEditionScopeOfKind(run.kind) !== scope) {
        throw new SaveConflictError(`universe edition save ${runId} is not a ${scope} run`);
      }
      await this.db.active.put(this.activeRowFor(scope, runId, options.nowIso ?? new Date().toISOString()));
    });
  }

  /**
   * Lists slot summaries only (never full payloads), newest first. Corrupt
   * or unsupported summary rows are skipped without hiding healthy slots.
   */
  async listSummaries(
    filter: { readonly kind?: UniverseEditionSaveKind; readonly scope?: UniverseEditionActiveScope } = {},
  ): Promise<StoredUniverseEditionSummary[]> {
    const rows = await this.db.summaries.orderBy('updatedAtIso').reverse().toArray();
    const summaries: StoredUniverseEditionSummary[] = [];
    for (const row of rows) {
      let summary: StoredUniverseEditionSummary;
      try {
        summary = this.parseSummaryRow(row);
      } catch {
        continue;
      }
      if (filter.kind !== undefined && summary.kind !== filter.kind) continue;
      if (filter.scope !== undefined && universeEditionScopeOfKind(summary.kind) !== filter.scope) continue;
      summaries.push(summary);
    }
    return summaries;
  }

  /** Alias for `listSummaries()` with no filter. */
  async listSlots(): Promise<StoredUniverseEditionSummary[]> {
    return this.listSummaries();
  }

  /** Renames a slot in the run row, summary, and history row (when present) atomically. */
  async renameRun(runId: string, name: string): Promise<void> {
    const validatedName = universeSlotNameSchema.parse(name);
    const runKey = runId as StoredUniverseEditionRun['runId'];
    await this.db.transaction('rw', [this.db.runs, this.db.summaries, this.db.history], async () => {
      const summaryRow = await this.db.summaries.get(runKey);
      if (summaryRow === undefined) {
        throw new SaveConflictError(`universe edition save ${runId} does not exist`);
      }
      const summary = this.parseSummaryRow(summaryRow, runId);
      const runRow = await this.db.runs.get(runKey);
      if (runRow === undefined) {
        throw corruptSave(`universe edition slot ${runId} run row is missing`);
      }
      const run = this.parseRunRow(runRow, runId);
      await this.db.runs.put({ ...run, name: validatedName });
      await this.db.summaries.put({ ...summary, name: validatedName });
      const historyRow = await this.db.history.get(runKey);
      if (historyRow !== undefined) {
        try {
          await this.db.history.put({ ...this.parseHistoryRow(historyRow), name: validatedName });
        } catch {
          // A corrupt history row does not block renaming the live slot.
        }
      }
    });
  }

  /**
   * Deletes a run's row, summary, league games, command ledger rows, history
   * row, and any active pointers referencing it. Scenario records and the
   * profile are retained.
   */
  async deleteRun(runId: string): Promise<void> {
    const runKey = runId as StoredUniverseEditionRun['runId'];
    await this.db.transaction(
      'rw',
      [this.db.runs, this.db.summaries, this.db.active, this.db.commands, this.db.leagueGames, this.db.history],
      async () => {
        await this.db.runs.delete(runKey);
        await this.db.summaries.delete(runKey);
        await this.db.history.delete(runKey);
        await this.db.leagueGames.where('runId').equals(runKey).delete();
        await this.db.commands.where('runId').equals(runKey).delete();
        const pointers = await this.db.active.toArray();
        for (const row of pointers) {
          try {
            const pointer = this.parseActiveRow(row);
            if (pointer.runId === runId) await this.db.active.delete(pointer.recordId);
          } catch {
            // Leave corrupt pointers intact; selecting a healthy slot overwrites them.
          }
        }
      },
    );
  }

  /**
   * Strict CAS save for full-roster runs, mirroring the legacy session: the
   * stored revision must equal `expectedRevision` (else `SaveStaleError`)
   * and the incoming state must be exactly one revision ahead (else
   * `SaveConflictError`). When `options.rules` is given it replaces the
   * stored snapshot atomically: Franchise saves may change only
   * `editable` rules, Rebuild Rush rules never change, and a tampered
   * digest conflicts (see `assertEditableFullRosterRulesTransition`).
   * When omitted, the stored snapshot is kept. State, summary, and history capture commit in one
   * transaction. `options.nowIso`, when given, must match the state's own
   * timestamp (enforced by the envelope schema).
   */
  async saveFullRosterRun(
    state: UniverseState,
    expectedRevision: number,
    options: {
      readonly name?: string;
      readonly nowIso?: string;
      readonly rules?: UniverseRuleSnapshot;
      /** Upserted in the same transaction, only after revision/rules checks pass. */
      readonly scenarioRecord?: UniverseEditionScenarioRecordView;
    } = {},
  ): Promise<StoredUniverseEditionSummary> {
    const validated = universeStateSchema.parse(state);
    if (validated.revision !== expectedRevision + 1) {
      throw new SaveConflictError(
        `universe edition save must advance revision ${String(expectedRevision)} by exactly one (got ${String(validated.revision)})`,
      );
    }
    if (options.nowIso !== undefined && options.nowIso !== validated.updatedAtIso) {
      throw new SaveConflictError('save timestamp must match the state timestamp');
    }
    const requestedRules = options.rules === undefined ? undefined : universeRuleSnapshotSchema.parse(options.rules);
    if (requestedRules !== undefined && requestedRules.rules.roster.mode !== 'full-roster') {
      throw new SaveConflictError('full-roster saves require full-roster rules');
    }
    const scenarioRecordRow = options.scenarioRecord === undefined ? null : scenarioRecordRowOf(options.scenarioRecord);
    let saved: StoredUniverseEditionSummary | null = null;
    await this.db.transaction('rw', [this.db.runs, this.db.summaries, this.db.history, this.db.records], async () => {
      const summaryRow = await this.db.summaries.get(validated.runId);
      if (summaryRow === undefined) {
        throw new SaveConflictError(`universe edition save ${validated.runId} does not exist`);
      }
      const existingSummary = this.parseSummaryRow(summaryRow, validated.runId);
      if (existingSummary.revision !== expectedRevision) {
        throw new SaveStaleError(
          `universe edition save is stale: expected revision ${String(expectedRevision)}, stored ${String(existingSummary.revision)}`,
          { expected: expectedRevision, actual: existingSummary.revision },
        );
      }
      const runRow = await this.db.runs.get(validated.runId);
      if (runRow === undefined) {
        throw corruptSave(`universe edition slot ${validated.runId} run row is missing`);
      }
      const existingRun = this.parseRunRow(runRow, validated.runId);
      if (existingRun.payload.mode !== 'full-roster') {
        throw new SaveConflictError(`universe edition save ${validated.runId} is not a full-roster run`);
      }
      const kind = existingRun.kind as 'franchise' | 'rebuild-rush';
      const rules =
        requestedRules === undefined
          ? existingRun.payload.rules
          : assertEditableFullRosterRulesTransition(existingRun.payload.rules, requestedRules, kind);
      const { run, summary } = this.buildFullRosterRecords({
        name: options.name === undefined ? existingSummary.name : universeSlotNameSchema.parse(options.name),
        kind,
        createdAtIso: existingRun.createdAtIso,
        state: validated,
        rules,
      });
      await this.db.runs.put(run);
      await this.db.summaries.put(summary);
      if (summary.checkpoint === 'complete') {
        const existingHistory = await this.db.history.get(validated.runId);
        const row = historyRowOf(summary);
        await this.db.history.put(
          existingHistory === undefined ? row : { ...row, completedAtIso: this.parseHistoryRow(existingHistory).completedAtIso },
        );
      }
      // Atomic with the CAS write: stale/conflict failures above throw
      // before this point, so a rejected save never mutates scenario records.
      if (scenarioRecordRow !== null) await this.db.records.put(scenarioRecordRow);
      saved = summary;
    });
    if (saved === null) throw corruptSave('universe edition save produced no summary');
    return saved;
  }

  /**
   * Commits one arcade command outcome with CAS and ledger idempotency.
   * A replayed `commandId` with the same payload digest returns the stored
   * result without writing; a different digest is a `SaveConflictError`.
   * Otherwise the stored revision must equal `expectedRevision`
   * (`SaveStaleError`) and the incoming state must be exactly one revision
   * ahead.
   *
   * League-game writes are delta-only against the prior stripped header:
   * CPU rows are immutable once stored (matching headerDigest/count skips
   * extraction and `bulkPut` entirely, a differing header conflicts, a
   * first CPU batch `bulkPut`s once), and user/playoff results append —
   * prior prefixes are verified and only new rows are written, checked
   * with a single `bulkGet` of prior+new keys (never per-game `get`s).
   * Shrinking result counts are conflicts.
   */
  async commitArcadeRun(input: {
    readonly state: UniverseEditionArcadeRunState;
    readonly expectedRevision: number;
    readonly command?: UniverseEditionArcadeCommandInput;
    readonly nowIso?: string;
  }): Promise<UniverseEditionCommitArcadeResult> {
    const state = universeEditionArcadeRunStateSchema.parse(input.state);
    if (state.revision !== input.expectedRevision + 1) {
      throw new SaveConflictError(
        `arcade commit must advance revision ${String(input.expectedRevision)} by exactly one (got ${String(state.revision)})`,
      );
    }
    const nowIso = input.nowIso ?? new Date().toISOString();
    const command = input.command;
    const payloadDigest =
      command?.payloadDigest ??
      universeEditionDigest({
        commandId: command?.commandId ?? null,
        commandType: command?.commandType ?? null,
        expectedRevision: input.expectedRevision,
        runId: state.runId,
      });
    let outcome: UniverseEditionCommitArcadeResult | null = null;
    await this.db.transaction('rw', [this.db.runs, this.db.summaries, this.db.commands, this.db.leagueGames, this.db.history], async () => {
      if (command !== undefined) {
        const existingCommandRow = await this.db.commands.get(command.commandId as never);
        if (existingCommandRow !== undefined) {
          const existingCommand = this.parseCommandRow(existingCommandRow);
          if (existingCommand.runId !== state.runId) {
            throw new SaveConflictError(`command ${command.commandId} belongs to a different run`);
          }
          if (existingCommand.payloadDigest !== payloadDigest) {
            throw new SaveConflictError(`command ${command.commandId} was already committed with a different payload`);
          }
          const summaryRow = await this.db.summaries.get(state.runId);
          if (summaryRow === undefined) {
            throw corruptSave(`universe edition slot ${state.runId} summary is missing`);
          }
          outcome = { summary: this.parseSummaryRow(summaryRow, state.runId), replayed: true, result: existingCommand.resultJson };
          return;
        }
      }
      const summaryRow = await this.db.summaries.get(state.runId);
      if (summaryRow === undefined) {
        throw new SaveConflictError(`universe edition save ${state.runId} does not exist`);
      }
      const existingSummary = this.parseSummaryRow(summaryRow, state.runId);
      if (existingSummary.revision !== input.expectedRevision) {
        throw new SaveStaleError(
          `universe edition save is stale: expected revision ${String(input.expectedRevision)}, stored ${String(existingSummary.revision)}`,
          { expected: input.expectedRevision, actual: existingSummary.revision },
        );
      }
      const runRow = await this.db.runs.get(state.runId);
      if (runRow === undefined) {
        throw corruptSave(`universe edition slot ${state.runId} run row is missing`);
      }
      const existingRun = this.parseRunRow(runRow, state.runId);
      if (existingRun.payload.mode !== 'arcade') {
        throw new SaveConflictError(`universe edition save ${state.runId} is not an arcade run`);
      }
      if (state.rules.digest !== existingRun.rulesDigest) {
        throw new SaveConflictError('universe edition rules are fixed at creation and cannot change');
      }
      // --- Delta game writes against the prior stripped header ---
      const prior = existingRun.payload.state;
      const incoming = stripUniverseEditionArcadeState(state);
      // Stored row total must match the prior header before trusting the
      // skip-CPU fast path below (one count query, no per-game reads).
      const expectedPriorRows =
        (prior.cpuPrecompute?.gameCount ?? 0) +
        prior.userResultsCount +
        prior.playoffResultsCount +
        (prior.havoc?.baselineUserResultsCount ?? 0);
      const storedRowCount = await this.db.leagueGames
        .where('runId')
        .equals(state.runId as never)
        .count();
      if (storedRowCount !== expectedPriorRows) {
        throw corruptSave(
          `arcade run ${state.runId} stores ${String(storedRowCount)} league games, header claims ${String(expectedPriorRows)}`,
        );
      }
      const newRows: StoredUniverseEditionLeagueGame[] = [];
      const priorCpu = prior.cpuPrecompute;
      const incomingCpu = incoming.cpuPrecompute;
      if (priorCpu !== null && incomingCpu !== null) {
        if (!cpuPrecomputeHeaderEqual(priorCpu, incomingCpu)) {
          throw new SaveConflictError('CPU precompute is immutable once stored and cannot change');
        }
        // Unchanged CPU batch: skip extraction and bulkPut entirely.
      } else if (priorCpu === null && incomingCpu !== null) {
        for (const game of state.cpuPrecompute?.games ?? []) newRows.push(leagueGameRowOf(state.runId, game));
      } else if (priorCpu !== null && incomingCpu === null) {
        throw new SaveConflictError('CPU precompute cannot be removed once stored');
      }
      if (state.userResults.length < prior.userResultsCount) {
        throw new SaveConflictError('user results cannot shrink below the stored count');
      }
      if (state.playoffResults.length < prior.playoffResultsCount) {
        throw new SaveConflictError('playoff results cannot shrink below the stored count');
      }
      const incomingBaseline = state.havoc?.baselineUserResults ?? [];
      const priorBaselineCount = prior.havoc?.baselineUserResultsCount ?? 0;
      if (incomingBaseline.length < priorBaselineCount) {
        throw new SaveConflictError('havoc baseline results cannot shrink below the stored count');
      }
      const priorUser = state.userResults.slice(0, prior.userResultsCount);
      const priorPlayoff = state.playoffResults.slice(0, prior.playoffResultsCount);
      const priorBaseline = incomingBaseline.slice(0, priorBaselineCount);
      const newUser = state.userResults.slice(prior.userResultsCount);
      const newPlayoff = state.playoffResults.slice(prior.playoffResultsCount);
      const newBaseline = incomingBaseline.slice(priorBaselineCount);
      // Duplicate ids anywhere in the incoming state conflict (string-only
      // pass). Baseline games share gameIds with mutated user games, so the
      // duplicate key includes the scope.
      const seenIds = new Set<string>();
      const seenGames: { readonly game: UniverseGameResult; readonly scope: UniverseEditionLeagueGameScope }[] = [
        ...(state.cpuPrecompute?.games ?? []).map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...state.userResults.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...state.playoffResults.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...incomingBaseline.map((game) => ({ game, scope: 'havoc-baseline' as const })),
      ];
      for (const { game, scope } of seenGames) {
        const key = universeEditionLeagueGameStorageIdOf(scope, game.gameId);
        if (seenIds.has(key)) {
          throw new SaveConflictError(`duplicate league game storage id ${key} across scopes`);
        }
        seenIds.add(key);
      }
      // ONE bulk fetch of prior-prefix + new keys verifies history and
      // detects idempotent/conflicting replays without per-game gets.
      const checkEntries: { readonly game: UniverseGameResult; readonly scope: UniverseEditionLeagueGameScope }[] = [
        ...priorUser.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...priorPlayoff.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...priorBaseline.map((game) => ({ game, scope: 'havoc-baseline' as const })),
        ...newUser.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...newPlayoff.map((game) => ({ game, scope: universeEditionScopeOfGame(game) })),
        ...newBaseline.map((game) => ({ game, scope: 'havoc-baseline' as const })),
      ];
      const priorEntries = checkEntries.slice(0, priorUser.length + priorPlayoff.length + priorBaseline.length);
      const newEntries = checkEntries.slice(priorEntries.length);
      const existingByStorageKey = new Map<string, StoredUniverseEditionLeagueGame>();
      const storageKeyOf = (scope: UniverseEditionLeagueGameScope, game: UniverseGameResult): string =>
        `${scope}:${universeEditionLeagueGameStorageIdOf(scope, game.gameId)}`;
      if (checkEntries.length > 0) {
        const keys = checkEntries.map(
          ({ game, scope }) => [state.runId, universeEditionLeagueGameStorageIdOf(scope, game.gameId)] as [string, string],
        );
        const fetched = await this.db.leagueGames.bulkGet(keys as never);
        checkEntries.forEach(({ game, scope }, index) => {
          const row = fetched[index];
          if (row !== undefined) existingByStorageKey.set(storageKeyOf(scope, game), this.parseGameRow(row));
        });
      }
      for (const { game, scope } of priorEntries) {
        const existing = existingByStorageKey.get(storageKeyOf(scope, game));
        if (existing === undefined) {
          throw corruptSave(`arcade run ${state.runId} is missing stored league game ${game.gameId}`);
        }
        if (existing.resultDigest !== game.resultDigest) {
          throw new SaveConflictError(`league game ${game.gameId} already stored with a different result`);
        }
      }
      for (const { game, scope } of newEntries) {
        const existing = existingByStorageKey.get(storageKeyOf(scope, game));
        if (existing !== undefined) {
          if (existing.resultDigest !== game.resultDigest) {
            throw new SaveConflictError(`league game ${game.gameId} already stored with a different result`);
          }
          continue; // same digest already stored: idempotent skip
        }
        newRows.push(leagueGameRowOf(state.runId, game, scope));
      }
      const kind = existingRun.kind as 'classic' | 'sandbox' | 'havoc';
      const { run, summary } = this.buildArcadeRecords({
        name: existingSummary.name,
        kind,
        createdAtIso: existingRun.createdAtIso,
        updatedAtIso: nowIso,
        state,
      });
      await this.db.runs.put(run);
      await this.db.summaries.put(summary);
      if (newRows.length > 0) await this.db.leagueGames.bulkPut(newRows);
      if (command !== undefined) {
        await this.db.commands.put(
          universeEditionCommandRowSchema.parse({
            saveSchemaVersion: SAVE_VERSION,
            commandId: command.commandId,
            runId: state.runId,
            commandType: command.commandType,
            expectedRevision: input.expectedRevision,
            payloadDigest,
            resultJson: command.result ?? null,
            createdAtIso: nowIso,
          }),
        );
      }
      if (summary.checkpoint === 'complete') {
        const existingHistory = await this.db.history.get(state.runId);
        const row = historyRowOf(summary);
        await this.db.history.put(
          existingHistory === undefined ? row : { ...row, completedAtIso: this.parseHistoryRow(existingHistory).completedAtIso },
        );
      }
      outcome = { summary, replayed: false, ...(command?.result === undefined ? {} : { result: command.result }) };
    });
    if (outcome === null) throw corruptSave('arcade commit produced no outcome');
    return outcome;
  }

  /** Lists stored league-game rows for a run in deterministic order (phase, round, slot, game id). */
  async listLeagueGames(runId: string, filter: UniverseEditionListGamesFilter = {}): Promise<StoredUniverseEditionLeagueGame[]> {
    const rows = await this.db.leagueGames
      .where('runId')
      .equals(runId as never)
      .toArray();
    const parsed = rows.map((row) => this.parseGameRow(row));
    return parsed
      .filter((row) => filter.phase === undefined || row.phase === filter.phase)
      .filter((row) => filter.scope === undefined || row.scope === filter.scope)
      .filter((row) => filter.upToRound === undefined || row.round <= filter.upToRound)
      .filter((row) => filter.userOnly !== true || row.isUserGame)
      .sort(
        (a, b) =>
          (a.phase === 'playoff' ? 1 : 0) - (b.phase === 'playoff' ? 1 : 0) ||
          a.round - b.round ||
          a.slot - b.slot ||
          (a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : 0),
      );
  }

  /**
   * Games safe to show the player: regular-season rows through the summary's
   * `revealedThroughRound` and playoff rows through
   * `revealedThroughPlayoffRound`. Hidden future CPU results are excluded, so
   * callers must not read `leagueGames` directly for display. Havoc baseline
   * rows are never visible here (the comparison UI reads
   * `state.havoc.baselineUserResults` from a loaded run); use
   * `listLeagueGames(runId, { scope: 'havoc-baseline' })` for the raw rows.
   */
  async listVisibleGames(runId: string): Promise<StoredUniverseEditionLeagueGame[]> {
    const summaryRow = await this.db.summaries.get(runId as never);
    if (summaryRow === undefined) {
      throw new SaveConflictError(`universe edition save ${runId} does not exist`);
    }
    const summary = this.parseSummaryRow(summaryRow, runId);
    if (summary.kind === 'franchise' || summary.kind === 'rebuild-rush') return [];
    const revealedRegular = summary.revealedThroughRound ?? 0;
    const revealedPlayoff = summary.revealedThroughPlayoffRound ?? 0;
    const rows = await this.listLeagueGames(runId);
    return rows.filter(
      (row) => row.scope !== 'havoc-baseline' && (row.phase === 'regular' ? row.round <= revealedRegular : row.round <= revealedPlayoff),
    );
  }

  /** Completed-run history, newest completion first. Corrupt rows are skipped. */
  async listHistory(limit?: number): Promise<StoredUniverseEditionHistory[]> {
    const rows = await this.db.history.orderBy('completedAtIso').reverse().toArray();
    const history: StoredUniverseEditionHistory[] = [];
    for (const row of rows) {
      try {
        history.push(this.parseHistoryRow(row));
      } catch {
        continue;
      }
    }
    return limit === undefined ? history : history.slice(0, limit);
  }

  async readHistory(runId: string): Promise<StoredUniverseEditionHistory | null> {
    return getParsedRecord(this.db.history, runId as never, (row) => this.parseHistoryRow(row));
  }

  /** Loads one durable scenario record (survives slot deletion), or null. */
  async loadScenarioRecord(scenarioId: UniverseScenarioId): Promise<UniverseEditionScenarioRecordView | null> {
    const parsedId = universeScenarioIdSchema.parse(scenarioId);
    const row = await getParsedRecord(this.db.records, universeEditionScenarioRecordKey(parsedId), (value) => this.parseRecordRow(value));
    return row === null ? null : universeEditionScenarioRecordViewOf(row.record);
  }

  async listScenarioRecords(): Promise<UniverseEditionScenarioRecordView[]> {
    const rows = await this.db.records.toArray();
    return rows
      .map((row) => universeEditionScenarioRecordViewOf(this.parseRecordRow(row).record))
      .sort((a, b) => (a.scenarioId < b.scenarioId ? -1 : a.scenarioId > b.scenarioId ? 1 : 0));
  }

  /** Upserts a durable scenario record outside any run slot. */
  async upsertScenarioRecord(input: UniverseEditionScenarioRecordView): Promise<UniverseEditionScenarioRecordView> {
    const row = scenarioRecordRowOf(input);
    await this.db.records.put(row);
    return universeEditionScenarioRecordViewOf(row.record);
  }

  /** The fresh profile record, or null when none has been created yet. */
  async loadProfile(): Promise<StoredUniverseEditionProfile | null> {
    return getParsedRecord(this.db.profile, UNIVERSE_EDITION_PROFILE_ID, (row) => this.parseProfileRow(row));
  }

  /** Loads the profile, creating it with `displayName` (default `Player`) on first use. */
  async loadOrCreateProfile(
    displayName?: string,
    options: { readonly nowIso?: string; readonly id?: string } = {},
  ): Promise<StoredUniverseEditionProfile> {
    const existing = await this.loadProfile();
    if (existing !== null) return existing;
    const nowIso = options.nowIso ?? new Date().toISOString();
    const profile = universeEditionProfileSchema.parse({
      saveSchemaVersion: SAVE_VERSION,
      id: options.id ?? UNIVERSE_EDITION_PROFILE_ID,
      displayName: displayName ?? 'Player',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });
    await this.db.profile.put(profile);
    return profile;
  }

  /** Renames the fresh profile. Throws `SaveConflictError` when no profile exists yet. */
  async updateProfile(displayName: string, options: { readonly nowIso?: string } = {}): Promise<StoredUniverseEditionProfile> {
    const existing = await this.loadProfile();
    if (existing === null) {
      throw new SaveConflictError('no universe edition profile exists yet');
    }
    const updated = universeEditionProfileSchema.parse({
      ...existing,
      displayName: universeSlotNameSchema.parse(displayName),
      updatedAtIso: options.nowIso ?? new Date().toISOString(),
    });
    await this.db.profile.put(updated);
    return updated;
  }
}
