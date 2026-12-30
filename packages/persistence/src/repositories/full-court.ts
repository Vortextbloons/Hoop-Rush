import {
  FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DRAFT_SCHEMA_VERSION,
  FULL_COURT_HISTORY_SCHEMA_VERSION,
  FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
  FULL_COURT_PLAYOFFS_VERSION,
  FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
  NBA_TEAM_COUNT,
  capRushLeagueGameId,
  fullCourtBlueprintNameKey,
  fullCourtCoachingPlanSchema,
  fullCourtHistoryRecordSchema,
  fullCourtNextGamePlanSchema,
  fullCourtPlayoffCheckpointSchema,
  fullCourtSeasonCheckpointSchema,
  fullCourtSeasonScoreSchema,
  idSchema,
  normalizeFullCourtBlueprint,
  type FullCourtBlueprint,
  type FullCourtCoachingPlan,
  type FullCourtCommand,
  type FullCourtCommandResult,
  type FullCourtDraftState,
  type FullCourtHistoryRecord,
  type FullCourtNextGamePlan,
  type FullCourtPlayoffCheckpoint,
  type FullCourtSeasonCheckpoint,
  type FullCourtSeasonScore,
  type Id,
} from '@hoop-rush/data-contracts';
import {
  fullCourtSalaryDollarsOf,
  fullCourtStateDigest,
  type FullCourtPurchasePhase,
} from '@hoop-rush/engine';
import {
  FULL_COURT_ACTIVE_RECORD_ID,
  fullCourtActiveRunRecordSchema,
  fullCourtBlueprintRecordSchema,
  fullCourtCoachingRecordSchema,
  fullCourtDraftCommandRecordSchema,
  fullCourtDraftRecordSchema,
  fullCourtHistoryStoredRecordSchema,
  fullCourtNextGamePlanRecordSchema,
  fullCourtPlayoffRecordSchema,
  fullCourtSeasonCheckpointRecordSchema,
  fullCourtSeasonScoreRecordSchema,
  type StoredFullCourtActive,
  type StoredFullCourtBlueprint,
  type StoredFullCourtCoaching,
  type StoredFullCourtDraft,
  type StoredFullCourtHistory,
  type StoredFullCourtNextGamePlan,
  type StoredFullCourtSeasonCheckpoint,
  type StoredFullCourtSeasonScore,
} from '../schemas/full-court-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import {
  classifyAdvance,
  SaveConflictError,
  SaveLoadError,
  SaveStaleError,
  settledAdvanceResult,
} from './save-envelope.ts';
import {
  assertSaveSchemaVersion,
  canonicalEquals,
  commandReceiptMatches,
  getParsedRecord,
  loadActiveRunId as loadActivePointerRunId,
  parseRecord,
  readParsedHistory,
  type ParseableSchema,
} from './support.ts';

/**
 * Full Court repositories: draft, regular season, playoffs, coaching,
 * blueprints, completed-run history, and the pinned next-game plan. Every
 * adapter follows the same record discipline — assert the envelope version,
 * Zod-parse on read, throw through the area's invalid-save factory — so the
 * parse step is shared here and only the version, label, and error type
 * differ per table.
 */

function parseFullCourtRow<T>(
  schema: ParseableSchema<T>,
  row: unknown,
  version: number,
  label: string,
  invalid: (message: string) => Error,
): T {
  assertSaveSchemaVersion(row, version, invalid);
  return parseRecord(schema, row, label, invalid);
}

function corruptSave(prefix: string) {
  return (message: string): SaveLoadError =>
    new SaveLoadError('corrupt', [message], `Invalid Full Court ${prefix} save: ${message}`);
}

function plainInvalidSave(prefix: string) {
  return (message: string): Error => new Error(`Invalid Full Court ${prefix} save: ${message}`);
}

// Draft

function invalidDraftSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], message);
}

function parseDraftRecord<T>(schema: ParseableSchema<T>, row: unknown): T {
  return parseFullCourtRow(
    schema,
    row,
    FULL_COURT_DRAFT_SCHEMA_VERSION,
    'Invalid Full Court save',
    invalidDraftSave,
  );
}

const invalidSeasonSave = corruptSave('season');
const invalidPlayoffSave = corruptSave('playoff');

function validateDraftState(row: StoredFullCourtDraft): StoredFullCourtDraft {
  for (const pick of row.state.picks) {
    if (pick.salaryDollars !== fullCourtSalaryDollarsOf(pick.player)) {
      throw new SaveLoadError(
        'corrupt',
        ['roster salary differs from the salary curve'],
        'Invalid Full Court save: roster salary differs from the salary curve',
      );
    }
  }
  if (row.stateDigest !== fullCourtStateDigest(row.state)) {
    throw new SaveLoadError(
      'corrupt',
      ['draft digest differs from its state'],
      'Invalid Full Court save: draft digest differs from its state',
    );
  }
  return row;
}

/**
 * Optional durable checks the repository runs inside its own write transaction,
 * so a purchase cannot slip past a phase change committed by another tab.
 */
export interface FullCourtDraftCommitOptions {
  /**
   * Re-checks a purchase against the durable phase. Returning a rejection keeps
   * the draft, War Chest, and command log untouched.
   */
  readonly guard?: (phase: FullCourtPurchasePhase) => FullCourtCommandResult | null;
}

export class DexieFullCourtDraftRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private getDraftRecord(runId: string): Promise<StoredFullCourtDraft | null> {
    return getParsedRecord(this.db.fullCourtDrafts, runId, (value) =>
      validateDraftState(parseDraftRecord(fullCourtDraftRecordSchema, value)),
    );
  }

  async load(runId: string): Promise<FullCourtDraftState | null> {
    const row = await this.getDraftRecord(runId);
    return row?.state ?? null;
  }

  async loadActiveRunId(): Promise<string | null> {
    return loadActivePointerRunId(this.db.fullCourtActive, FULL_COURT_ACTIVE_RECORD_ID, (value) =>
      parseRecord<StoredFullCourtActive>(
        fullCourtActiveRunRecordSchema,
        value,
        'Invalid Full Court active run save',
        (message) => new SaveLoadError('corrupt', [message], message),
      ),
    );
  }

  async saveActiveRunId(runId: string): Promise<void> {
    await this.db.fullCourtActive.put(
      fullCourtActiveRunRecordSchema.parse({
        recordId: FULL_COURT_ACTIVE_RECORD_ID,
        runId,
        updatedAtIso: new Date().toISOString(),
      }),
    );
  }

  async clearActiveRunId(): Promise<void> {
    await this.db.fullCourtActive.delete(FULL_COURT_ACTIVE_RECORD_ID);
  }

  async getReceipt(command: FullCourtCommand): Promise<FullCourtCommandResult | null> {
    const row = await getParsedRecord(
      this.db.fullCourtDraftCommands,
      [command.runId, command.commandId],
      (value) => parseDraftRecord(fullCourtDraftCommandRecordSchema, value),
    );
    if (row === null) return null;
    if (!commandReceiptMatches(row.command, command)) {
      throw new SaveConflictError(
        `Full Court command ${command.commandId} was reused with a different payload`,
      );
    }
    return row.result;
  }

  /**
   * Reads the durable season phase inside the purchase transaction. The season
   * checkpoint, its score rows, and the playoff checkpoint are locked by that
   * transaction, so a concurrent opener commit is either fully visible here or
   * waits until the purchase commits.
   */
  private async purchasePhase(runId: Id): Promise<FullCourtPurchasePhase> {
    const [checkpointRow, playoffRow, scoreKeys] = await Promise.all([
      this.db.fullCourtSeasonCheckpoints.get(runId),
      this.db.fullCourtPlayoffs.get(runId),
      this.db.fullCourtSeasonScores.where('runId').equals(runId).primaryKeys(),
    ]);
    const checkpoint =
      checkpointRow === undefined
        ? null
        : parseFullCourtRow(
            fullCourtSeasonCheckpointRecordSchema,
            checkpointRow,
            FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
            'checkpoint',
            invalidSeasonSave,
          );
    const playoffs =
      playoffRow === undefined
        ? null
        : parseFullCourtRow(
            fullCourtPlayoffRecordSchema,
            playoffRow,
            FULL_COURT_PLAYOFFS_VERSION,
            'checkpoint',
            invalidPlayoffSave,
          );
    const playedGameIds = new Set(scoreKeys.map(([, gameId]) => gameId));
    for (const game of playoffs?.checkpoint.games ?? []) playedGameIds.add(game.gameId);
    return {
      completedThroughSlot: checkpoint?.checkpoint.completedThroughSlot ?? null,
      postseasonStarted: playoffs !== null,
      playedGameIds,
    };
  }

  async commit(
    command: FullCourtCommand,
    state: FullCourtDraftState,
    result: FullCourtCommandResult,
    options?: FullCourtDraftCommitOptions,
  ): Promise<FullCourtCommandResult> {
    const { fullCourtDrafts, fullCourtDraftCommands, fullCourtActive } = this.db;
    const guard = options?.guard;
    return this.db.transaction(
      'rw',
      guard === undefined
        ? [fullCourtDrafts, fullCourtDraftCommands, fullCourtActive]
        : [
            fullCourtDrafts,
            fullCourtDraftCommands,
            fullCourtActive,
            this.db.fullCourtSeasonCheckpoints,
            this.db.fullCourtSeasonScores,
            this.db.fullCourtPlayoffs,
          ],
      async () => {
        const previous = await this.getDraftRecord(command.runId);
        const stored = await getParsedRecord(
          fullCourtDraftCommands,
          [command.runId, command.commandId],
          (value) => parseDraftRecord(fullCourtDraftCommandRecordSchema, value),
        );
        const decision = classifyAdvance({
          stored,
          incoming: command,
          expectedHead: command.command === 'create-full-court-draft' ? 0 : result.revisionBefore,
          currentHead: previous?.state.revision ?? 0,
          payloadOf: (row) => row.command,
          incomingPayloadOf: (incoming) => incoming,
          resultOf: (row) => row.result,
        });
        const replayed = settledAdvanceResult(
          decision,
          () =>
            new SaveConflictError(
              `Full Court command ${command.commandId} was reused with a different payload`,
            ),
        );
        if (replayed !== null) return replayed;
        if (decision.kind === 'stale') {
          throw new SaveStaleError('Full Court draft changed before the command could be saved', {
            expected: decision.expectedHead,
            actual: decision.currentHead,
          });
        }
        if (command.command === 'create-full-court-draft') {
          if (previous !== null) {
            throw new SaveStaleError('Full Court draft changed before the command could be saved', {
              expected: 0,
              actual: previous.state.revision,
            });
          }
        } else if (previous === null) {
          throw new SaveStaleError('Full Court draft changed before the command could be saved', {
            expected: result.revisionBefore,
            actual: null,
          });
        }
        if (guard !== undefined && result.status === 'accepted') {
          const blocked = guard(await this.purchasePhase(command.runId));
          if (blocked !== null) return blocked;
        }
        const next = validateDraftState(
          fullCourtDraftRecordSchema.parse({
            saveSchemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
            runId: command.runId,
            state,
            stateDigest: result.stateDigest,
          }),
        );
        const row = fullCourtDraftCommandRecordSchema.parse({
          saveSchemaVersion: FULL_COURT_DRAFT_SCHEMA_VERSION,
          runId: command.runId,
          commandId: command.commandId,
          command,
          result,
        });
        if (result.revisionAfter !== next.state.revision) {
          throw new SaveLoadError(
            'corrupt',
            ['receipt does not match the committed draft'],
            'Full Court receipt does not match the committed draft',
          );
        }
        if (result.status === 'accepted') {
          await fullCourtDrafts.put(next);
          await fullCourtActive.put(
            fullCourtActiveRunRecordSchema.parse({
              recordId: FULL_COURT_ACTIVE_RECORD_ID,
              runId: command.runId,
              updatedAtIso: new Date().toISOString(),
            }),
          );
        } else if (previous?.stateDigest !== next.stateDigest) {
          throw new SaveLoadError(
            'corrupt',
            ['rejection must leave the draft unchanged'],
            'Full Court rejection must leave the draft unchanged',
          );
        }
        await fullCourtDraftCommands.add(row);
        return row.result;
      },
    );
  }
}

// Regular season

const GAMES_PER_SLOT = NBA_TEAM_COUNT / 2;

export type FullCourtSeasonCommitResult =
  { readonly status: 'committed' } | { readonly status: 'replayed' };

type SlotCommitOutcome =
  | { readonly kind: 'committed' }
  | { readonly kind: 'replayed' }
  | { readonly kind: 'rejected'; readonly error: Error };

function rejected(message: string): SlotCommitOutcome {
  return { kind: 'rejected', error: new Error(message) };
}

function parseSeasonCheckpointRecord(row: unknown): StoredFullCourtSeasonCheckpoint {
  return parseFullCourtRow(
    fullCourtSeasonCheckpointRecordSchema,
    row,
    FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
    'checkpoint',
    invalidSeasonSave,
  );
}

function parseScoreRecord(row: unknown): StoredFullCourtSeasonScore {
  return parseFullCourtRow(
    fullCourtSeasonScoreRecordSchema,
    row,
    FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
    'score',
    invalidSeasonSave,
  );
}

function sortScores(scores: readonly FullCourtSeasonScore[]): FullCourtSeasonScore[] {
  return [...scores].sort(
    (left, right) => left.slot - right.slot || left.gameId.localeCompare(right.gameId),
  );
}

function validateSlotScores(
  checkpoint: FullCourtSeasonCheckpoint,
  scores: readonly FullCourtSeasonScore[],
  previous: FullCourtSeasonCheckpoint | null,
): void {
  if (scores.length !== GAMES_PER_SLOT) {
    throw new Error(
      `Full Court season slot ${String(checkpoint.completedThroughSlot)} requires ${String(GAMES_PER_SLOT)} scores`,
    );
  }
  const gameIds = new Set<string>();
  const teamIds = new Set<string>();
  for (const score of scores) {
    if (score.slot !== checkpoint.completedThroughSlot) {
      throw new Error(
        `Full Court season score ${score.gameId} does not belong to committed slot ${String(checkpoint.completedThroughSlot)}`,
      );
    }
    if (score.gameId !== capRushLeagueGameId(score.slot, score.homeTeamId, score.awayTeamId)) {
      throw new Error(`Full Court season score ${score.gameId} does not match its slot and teams`);
    }
    if (gameIds.has(score.gameId)) {
      throw new Error(`Full Court season slot ${String(score.slot)} repeats game ${score.gameId}`);
    }
    gameIds.add(score.gameId);
    for (const teamId of [score.homeTeamId, score.awayTeamId]) {
      if (teamIds.has(teamId)) {
        throw new Error(`Full Court season slot ${String(score.slot)} repeats team ${teamId}`);
      }
      teamIds.add(teamId);
    }
  }
  const healthTeams = Object.keys(checkpoint.healthByTeam);
  if (healthTeams.length !== NBA_TEAM_COUNT) {
    throw new Error(`Full Court season checkpoint requires ${String(NBA_TEAM_COUNT)} health rows`);
  }
  for (const teamId of healthTeams) {
    if (!teamIds.has(teamId)) {
      throw new Error(`Full Court season health row ${teamId} does not match a committed fixture`);
    }
    const prior = previous?.healthByTeam[teamId];
    const health = checkpoint.healthByTeam[teamId];
    if (previous !== null && previous.completedThroughSlot > 0 && health !== undefined) {
      if (prior === undefined) {
        throw new Error(`Full Court season checkpoint is missing prior health for ${teamId}`);
      }
      if (health.throughDay <= prior.throughDay) {
        throw new Error(
          `Full Court season health for ${teamId} does not advance past day ${String(prior.throughDay)}`,
        );
      }
    }
  }
}

export class DexieFullCourtSeasonRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private getCheckpointRecord(runId: string): Promise<StoredFullCourtSeasonCheckpoint | null> {
    return getParsedRecord(this.db.fullCourtSeasonCheckpoints, runId, (row) =>
      parseSeasonCheckpointRecord(row),
    );
  }

  private slotScoreRange(runId: string, slot: number) {
    const prefix = `crl-${String(slot).padStart(2, '0')}-`;
    return this.db.fullCourtSeasonScores
      .where('[runId+gameId]')
      .between([runId, prefix], [runId, `${prefix}\uffff`]);
  }

  private async scoresOfSlot(runId: string, slot: number): Promise<FullCourtSeasonScore[]> {
    const rows = await this.slotScoreRange(runId, slot).toArray();
    return sortScores(
      rows.filter((row) => row.score.slot === slot).map((row) => parseScoreRecord(row).score),
    );
  }

  async load(runId: string): Promise<FullCourtSeasonCheckpoint | null> {
    const row = await this.getCheckpointRecord(runId);
    return row?.checkpoint ?? null;
  }

  async listScores(runId: string): Promise<FullCourtSeasonScore[]> {
    const rows = await this.db.fullCourtSeasonScores.where('runId').equals(runId).toArray();
    return sortScores(rows.map((row) => parseScoreRecord(row).score));
  }

  async create(checkpoint: FullCourtSeasonCheckpoint): Promise<void> {
    const validated = fullCourtSeasonCheckpointSchema.parse(checkpoint);
    if (validated.completedThroughSlot !== 0) {
      throw new Error('Full Court season must start from an empty checkpoint');
    }
    const { fullCourtSeasonCheckpoints, fullCourtSeasonScores } = this.db;
    const failure = await this.db.transaction(
      'rw',
      [fullCourtSeasonCheckpoints, fullCourtSeasonScores],
      async (): Promise<Error | null> => {
        const existing = await this.getCheckpointRecord(validated.runId);
        if (existing !== null) {
          return canonicalEquals(existing.checkpoint, validated)
            ? null
            : new SaveConflictError(
                `Full Court season checkpoint for ${validated.runId} already exists`,
              );
        }
        if ((await fullCourtSeasonScores.where('runId').equals(validated.runId).count()) > 0) {
          return new SaveLoadError(
            'corrupt',
            ['season scores have no checkpoint'],
            `Full Court season scores for ${validated.runId} have no checkpoint`,
          );
        }
        await fullCourtSeasonCheckpoints.put(
          fullCourtSeasonCheckpointRecordSchema.parse({
            saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
            runId: validated.runId,
            checkpoint: validated,
          }),
        );
        return null;
      },
    );
    if (failure !== null) throw failure;
  }

  async commitSlot(
    checkpoint: FullCourtSeasonCheckpoint,
    scores: readonly FullCourtSeasonScore[],
  ): Promise<FullCourtSeasonCommitResult> {
    const validated = fullCourtSeasonCheckpointSchema.parse(checkpoint);
    const validatedScores = scores.map((score) => fullCourtSeasonScoreSchema.parse(score));
    if (validated.completedThroughSlot === 0) {
      throw new Error('Full Court season slot commits must advance past the initial checkpoint');
    }
    const { fullCourtSeasonCheckpoints, fullCourtSeasonScores } = this.db;
    const outcome = await this.db.transaction(
      'rw',
      [fullCourtSeasonCheckpoints, fullCourtSeasonScores],
      async (): Promise<SlotCommitOutcome> => {
        const existing = await this.getCheckpointRecord(validated.runId);
        if (existing === null) {
          return rejected(
            `Full Court season checkpoint for ${validated.runId} has not been created`,
          );
        }
        const previous = existing.checkpoint;
        if (previous.lockDigest !== validated.lockDigest) {
          return rejected(
            `Full Court season lock digest does not match the checkpoint for ${validated.runId}`,
          );
        }
        const sameSlot = validated.completedThroughSlot === previous.completedThroughSlot;
        const storedScores = sameSlot
          ? await this.scoresOfSlot(validated.runId, validated.completedThroughSlot)
          : [];
        const storedScoreCount = sameSlot
          ? storedScores.length
          : await this.slotScoreRange(validated.runId, validated.completedThroughSlot).count();
        const decision = classifyAdvance({
          stored: sameSlot ? existing : null,
          incoming: { checkpoint: validated, scores: validatedScores },
          expectedHead: validated.completedThroughSlot - 1,
          currentHead: previous.completedThroughSlot,
          payloadOf: (row) => ({
            checkpoint: row.checkpoint,
            scores: sortScores(storedScores),
          }),
          incomingPayloadOf: (incoming) => ({
            checkpoint: incoming.checkpoint,
            scores: sortScores(incoming.scores),
          }),
          resultOf: () => undefined,
        });
        if (decision.kind === 'replayed') return { kind: 'replayed' };
        if (decision.kind === 'conflict') {
          return {
            kind: 'rejected',
            error: new SaveConflictError(
              `Full Court season slot ${String(validated.completedThroughSlot)} was already committed with different results`,
            ),
          };
        }
        if (decision.kind === 'stale') {
          return {
            kind: 'rejected',
            error:
              validated.completedThroughSlot < previous.completedThroughSlot
                ? new SaveStaleError(
                    `Full Court season slot ${String(validated.completedThroughSlot)} is stale; ${validated.runId} is committed through ${String(previous.completedThroughSlot)}`,
                    {
                      expected: validated.completedThroughSlot,
                      actual: previous.completedThroughSlot,
                    },
                  )
                : new SaveStaleError(
                    `Full Court season slot ${String(validated.completedThroughSlot)} is out of order; expected ${String(previous.completedThroughSlot + 1)}`,
                    {
                      expected: previous.completedThroughSlot + 1,
                      actual: validated.completedThroughSlot,
                    },
                  ),
          };
        }
        try {
          validateSlotScores(validated, validatedScores, previous);
        } catch (error) {
          return {
            kind: 'rejected',
            error: error instanceof Error ? error : new Error(String(error)),
          };
        }
        if (storedScoreCount > 0) {
          return {
            kind: 'rejected',
            error: new SaveConflictError(
              `Full Court season slot ${String(validated.completedThroughSlot)} already has stored scores`,
            ),
          };
        }
        await fullCourtSeasonScores.bulkPut(
          validatedScores.map((score) => ({
            saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
            runId: validated.runId,
            gameId: score.gameId,
            score,
          })),
        );
        await fullCourtSeasonCheckpoints.put({
          saveSchemaVersion: FULL_COURT_SEASON_SAVE_SCHEMA_VERSION,
          runId: validated.runId,
          checkpoint: validated,
        });
        return { kind: 'committed' };
      },
    );
    if (outcome.kind === 'rejected') throw outcome.error;
    return { status: outcome.kind };
  }
}

export function createFullCourtSeasonRepository(
  db: HoopRushDatabase,
): DexieFullCourtSeasonRepository {
  return new DexieFullCourtSeasonRepository(db);
}

// Playoffs

export function createFullCourtPlayoffRepository(db: HoopRushDatabase) {
  const table = db.fullCourtPlayoffs;
  async function load(runId: string) {
    const row = await getParsedRecord(table, runId, (data) => {
      const parsed = parseFullCourtRow(
        fullCourtPlayoffRecordSchema,
        data,
        FULL_COURT_PLAYOFFS_VERSION,
        'checkpoint',
        invalidPlayoffSave,
      );
      if (parsed.runId !== runId) throw invalidPlayoffSave('checkpoint key mismatch');
      return parsed;
    });
    return row?.checkpoint ?? null;
  }
  async function write(checkpoint: FullCourtPlayoffCheckpoint): Promise<void> {
    await table.put({
      saveSchemaVersion: FULL_COURT_PLAYOFFS_VERSION,
      runId: checkpoint.runId,
      checkpoint,
    });
  }
  return {
    load,
    async create(input: FullCourtPlayoffCheckpoint): Promise<void> {
      const checkpoint = fullCourtPlayoffCheckpointSchema.parse(input);
      if (checkpoint.games.length !== 0)
        throw invalidPlayoffSave('initial checkpoint already has games');
      await db.transaction('rw', table, async () => {
        const current = await load(checkpoint.runId);
        if (current === null) await write(checkpoint);
        else if (current.lockDigest !== checkpoint.lockDigest)
          throw new SaveConflictError('Invalid Full Court playoff save: playoff lock mismatch');
      });
    },
    async commitGame(input: FullCourtPlayoffCheckpoint): Promise<void> {
      const checkpoint = fullCourtPlayoffCheckpointSchema.parse(input);
      const game = checkpoint.games.at(-1);
      if (game === undefined) throw invalidPlayoffSave('missing playoff game');
      await db.transaction('rw', table, async () => {
        const current = await load(checkpoint.runId);
        if (current === null || current.lockDigest !== checkpoint.lockDigest)
          throw invalidPlayoffSave('playoff lock mismatch');
        const sameLength = checkpoint.games.length === current.games.length;
        const decision = classifyAdvance({
          stored: sameLength ? current : null,
          incoming: checkpoint,
          expectedHead: checkpoint.games.length - 1,
          currentHead: current.games.length,
          payloadOf: (row) => row,
          incomingPayloadOf: (incoming) => incoming,
          resultOf: () => current,
        });
        const replayed = settledAdvanceResult(
          decision,
          () =>
            new SaveConflictError(
              'Invalid Full Court playoff save: game does not append to the saved playoff results',
            ),
        );
        if (replayed !== null) return;
        if (decision.kind === 'stale') {
          throw new SaveStaleError(
            'Invalid Full Court playoff save: game does not append to the saved playoff results',
            { expected: decision.expectedHead, actual: decision.currentHead },
          );
        }
        if (
          checkpoint.games.length !== current.games.length + 1 ||
          !canonicalEquals(checkpoint.games.slice(0, -1), current.games) ||
          current.games.some((entry) => entry.gameId === game.gameId)
        ) {
          throw invalidPlayoffSave('game does not append to the saved playoff results');
        }
        for (const [id, previous] of Object.entries(current.healthByTeam)) {
          const health = checkpoint.healthByTeam[id];
          const played = id === game.homeTeamId || id === game.awayTeamId;
          if (
            played
              ? health?.throughDay !== game.dayOffset || game.dayOffset <= previous.throughDay
              : !canonicalEquals(previous, health)
          ) {
            throw invalidPlayoffSave(`health does not match the game for ${id}`);
          }
        }
        if (
          current.healthByTeam[game.homeTeamId] === undefined ||
          current.healthByTeam[game.awayTeamId] === undefined ||
          game.homeTeamId === game.awayTeamId
        ) {
          throw invalidPlayoffSave('game does not match the playoff teams');
        }
        await write(checkpoint);
      });
    },
  };
}

// Coaching

const invalidCoachingSave = plainInvalidSave('coaching');

export class DexieFullCourtCoachingRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseRecord(row: unknown): StoredFullCourtCoaching {
    return parseFullCourtRow(
      fullCourtCoachingRecordSchema,
      row,
      FULL_COURT_COACHING_SCHEMA_VERSION,
      'coaching plan',
      invalidCoachingSave,
    );
  }

  async load(runId: string): Promise<FullCourtCoachingPlan | null> {
    const record = await getParsedRecord(this.db.fullCourtCoaching, runId, (row) =>
      this.parseRecord(row),
    );
    return record?.plan ?? null;
  }

  async save(runId: string, plan: FullCourtCoachingPlan): Promise<void> {
    const validated = fullCourtCoachingPlanSchema.parse(plan);
    await this.db.fullCourtCoaching.put(
      fullCourtCoachingRecordSchema.parse({
        saveSchemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
        runId,
        plan: validated,
      }),
    );
  }
}

export function createFullCourtCoachingRepository(
  db: HoopRushDatabase,
): DexieFullCourtCoachingRepository {
  return new DexieFullCourtCoachingRepository(db);
}

// Tactics blueprints

const invalidBlueprintSave = plainInvalidSave('blueprint');

export class DexieFullCourtBlueprintRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseRecord(row: unknown): StoredFullCourtBlueprint {
    const parsed = parseFullCourtRow(
      fullCourtBlueprintRecordSchema,
      row,
      FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
      'blueprint',
      invalidBlueprintSave,
    );
    if (parsed.key !== fullCourtBlueprintNameKey(parsed.blueprint.name)) {
      throw invalidBlueprintSave('blueprint key mismatch');
    }
    return parsed;
  }

  async list(): Promise<FullCourtBlueprint[]> {
    const rows = await this.db.fullCourtBlueprints.orderBy('key').toArray();
    return rows.map((row) => this.parseRecord(row).blueprint);
  }

  async create(blueprint: FullCourtBlueprint): Promise<void> {
    const validated = normalizeFullCourtBlueprint(blueprint);
    const record = fullCourtBlueprintRecordSchema.parse({
      saveSchemaVersion: FULL_COURT_BLUEPRINT_SCHEMA_VERSION,
      key: fullCourtBlueprintNameKey(validated.name),
      blueprint: validated,
    });
    try {
      await this.db.fullCourtBlueprints.add(record);
    } catch (error) {
      if (error instanceof Error && error.name === 'ConstraintError') {
        throw new Error(`A saved strategy named "${validated.name}" already exists.`);
      }
      throw error;
    }
  }

  async remove(name: string): Promise<void> {
    const key = fullCourtBlueprintNameKey(name);
    if (key.length === 0) return;
    await this.db.fullCourtBlueprints.delete(key);
  }
}

export function createFullCourtBlueprintRepository(
  db: HoopRushDatabase,
): DexieFullCourtBlueprintRepository {
  return new DexieFullCourtBlueprintRepository(db);
}

// Completed-run history

const invalidHistorySave = plainInvalidSave('history');

export class DexieFullCourtHistoryRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseRow(row: unknown, expectedRunId?: string): StoredFullCourtHistory {
    const parsed = parseFullCourtRow(
      fullCourtHistoryStoredRecordSchema,
      row,
      FULL_COURT_HISTORY_SCHEMA_VERSION,
      'history',
      invalidHistorySave,
    );
    if (expectedRunId !== undefined && parsed.runId !== expectedRunId) {
      throw invalidHistorySave('history key mismatch');
    }
    return parsed;
  }

  private getRecord(runId: string): Promise<StoredFullCourtHistory | null> {
    return getParsedRecord(this.db.fullCourtHistory, runId, (row) => this.parseRow(row, runId));
  }

  async load(runId: string): Promise<FullCourtHistoryRecord | null> {
    const row = await this.getRecord(runId);
    return row?.record ?? null;
  }

  async list(limit?: number): Promise<FullCourtHistoryRecord[]> {
    return readParsedHistory(this.db.fullCourtHistory, (row) => this.parseRow(row).record, {
      index: 'completedAtIso',
      limit,
    });
  }

  async save(record: FullCourtHistoryRecord): Promise<'saved' | 'existing'> {
    const validated = fullCourtHistoryRecordSchema.parse(record);
    const outcome = await this.db.transaction('rw', this.db.fullCourtHistory, async () => {
      const existing = await this.getRecord(validated.runId);
      if (existing !== null) {
        if (
          canonicalEquals(
            { ...existing.record, completedAtIso: '' },
            { ...validated, completedAtIso: '' },
          )
        ) {
          return 'existing' as const;
        }
        return 'conflict' as const;
      }
      const row = fullCourtHistoryStoredRecordSchema.parse({
        saveSchemaVersion: FULL_COURT_HISTORY_SCHEMA_VERSION,
        runId: validated.runId,
        completedAtIso: validated.completedAtIso,
        record: validated,
      });
      await this.db.fullCourtHistory.put(row);
      return 'saved' as const;
    });
    if (outcome === 'conflict') {
      throw invalidHistorySave(
        `history for ${validated.runId} was already recorded with different data`,
      );
    }
    return outcome;
  }
}

export function createFullCourtHistoryRepository(
  db: HoopRushDatabase,
): DexieFullCourtHistoryRepository {
  return new DexieFullCourtHistoryRepository(db);
}

// Pinned next-game plan

const invalidNextGamePlanSave = plainInvalidSave('next-game plan');

export class DexieFullCourtNextGamePlanRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseRecord(row: unknown, expectedRunId?: string): StoredFullCourtNextGamePlan {
    const parsed = parseFullCourtRow(
      fullCourtNextGamePlanRecordSchema,
      row,
      FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
      'next-game plan',
      invalidNextGamePlanSave,
    );
    if (expectedRunId !== undefined && parsed.runId !== expectedRunId) {
      throw invalidNextGamePlanSave('next-game plan key mismatch');
    }
    return parsed;
  }

  async load(runId: string): Promise<FullCourtNextGamePlan | null> {
    const record = await getParsedRecord(this.db.fullCourtNextGamePlans, runId, (row) =>
      this.parseRecord(row, runId),
    );
    return record?.plan ?? null;
  }

  async save(runId: string, plan: FullCourtNextGamePlan): Promise<void> {
    const validated = fullCourtNextGamePlanSchema.parse(plan);
    await this.db.fullCourtNextGamePlans.put(
      fullCourtNextGamePlanRecordSchema.parse({
        saveSchemaVersion: FULL_COURT_NEXT_GAME_PLAN_SCHEMA_VERSION,
        runId,
        plan: validated,
      }),
    );
  }

  /**
   * Clears the run's plan. When `gameId` is supplied the stored fixture must
   * still match it at delete time, so a stale game's cleanup cannot remove a
   * newer fixture's plan saved by another tab.
   */
  async clear(runId: string, gameId?: string): Promise<void> {
    const key = idSchema.parse(runId);
    if (gameId === undefined) {
      await this.db.fullCourtNextGamePlans.delete(key);
      return;
    }
    await this.db.transaction('rw', this.db.fullCourtNextGamePlans, async () => {
      const row = await this.db.fullCourtNextGamePlans.get(key);
      if (row === undefined) return;
      const stored = this.parseRecord(row, runId);
      if (stored.plan.gameId !== gameId) return;
      await this.db.fullCourtNextGamePlans.delete(key);
    });
  }
}

export function createFullCourtNextGamePlanRepository(
  db: HoopRushDatabase,
): DexieFullCourtNextGamePlanRepository {
  return new DexieFullCourtNextGamePlanRepository(db);
}
