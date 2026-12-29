import type { Table } from 'dexie';
import { z } from 'zod';
import {
  HAVOC_GAME_BATCH_LIMIT,
  HAVOC_GAME_COUNT,
  HAVOC_SAVE_SCHEMA_VERSION,
  HavocLoadError,
  canonicalJson,
  freezeHavocLockedInputs,
  havocLockedSnapshotDigest,
  havocCommandResultSchema,
  havocCommandSchema,
  havocComparisonSchema,
  havocGameResultSchema,
  havocGameTapeSchema,
  havocReportSchema,
  havocRunStateSchema,
  havocRunProgressSchema,
  seasonDigestHex,
  type CommandId,
  type HavocAcceptGameCommand,
  type HavocAcceptNormalGameCommand,
  type HavocApplyGameBatchInput,
  type HavocApplyOutcomeInput,
  type HavocCommand,
  type HavocCommandResult,
  type HavocComparison,
  type HavocGameResult,
  type HavocGameTape,
  type HavocReport,
  type HavocRunState,
  type HavocVariant,
  type Id,
} from '@hoop-rush/data-contracts';
import { evaluateHavocAchievements, havocAchievementFactsFromRun } from '@hoop-rush/engine';
import {
  HAVOC_ACTIVE_RECORD_ID,
  havocDigestTextSchema,
  storedHavocActiveRunSchema,
  storedHavocLockedInputsSchema,
  type StoredHavocState,
  storedHavocCommandRowSchema,
  storedHavocCompletedRunSchema,
  storedHavocGameRowSchema,
  storedHavocHistoryRowSchema,
  storedHavocRetainedTapeSchema,
  type StoredHavocActiveRun,
  type StoredHavocCommandRow,
  type StoredHavocCompletedRun,
  type StoredHavocHistoryRow,
} from '../schemas/havoc-record.ts';
import { HoopRushDatabase } from './dexie.ts';
import { DexieProfileRepository } from './profile.ts';
import {
  assertExpectedRevision,
  assertOutcomeIdentity,
  assertOutcomeRevisions,
  classifyAdvance,
  readStoredCommand,
  SaveConflictError,
  SaveStaleError,
} from './save-envelope.ts';
import {
  assertSaveSchemaVersion,
  canonicalEquals,
  commandReceiptMatches,
  getParsedRecord,
  listCompletedHistory,
  parseOptionalRecord,
  parseRecord,
} from './support.ts';

export type {
  HavocApplyGameBatchInput,
  HavocApplyOutcomeInput,
  HavocCommandOutcome,
  HavocGameBatchCommit,
} from '@hoop-rush/data-contracts';

export type HavocHistoryEntry = Omit<StoredHavocHistoryRow, 'saveSchemaVersion' | 'runId'> & {
  runId: string;
};

export type { HavocLoadFailureCode } from '@hoop-rush/data-contracts';

export { HavocLoadError };

class HavocPersistenceLoadError extends HavocLoadError {
  readonly kind: 'corrupt' | 'unsupported';

  constructor(code: 'corrupt' | 'unsupported', diagnostics: readonly string[]) {
    super(code, diagnostics);
    this.kind = code;
  }
}

export class HavocOutcomeIntegrityError extends Error {
  readonly diagnostics: readonly string[];
  constructor(diagnostics: readonly string[]) {
    super(`havoc outcome rejected: ${diagnostics.join('; ')}`);
    this.name = 'HavocOutcomeIntegrityError';
    this.diagnostics = diagnostics;
  }
}

export class HavocCommandConflictError extends SaveConflictError {
  readonly commandId: string;
  constructor(commandId: string) {
    super(`havoc command ${commandId} was reused with a different payload`);
    this.name = 'HavocCommandConflictError';
    this.commandId = commandId;
  }
}

export class HavocStaleRevisionError extends SaveStaleError {
  readonly commandId: string;
  readonly expectedRevision: number;
  readonly actualRevision: number;
  constructor(commandId: string, expectedRevision: number, actualRevision: number) {
    super(
      `havoc command ${commandId} expected revision ${String(expectedRevision)} but the stored run is at ${String(actualRevision)}`,
      { expected: expectedRevision, actual: actualRevision },
    );
    this.name = 'HavocStaleRevisionError';
    this.commandId = commandId;
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class HavocActiveRunExistsError extends Error {
  readonly activeRunId: string | null;
  readonly requestedRunId: string;
  constructor(activeRunId: string | null, requestedRunId: string) {
    super(
      `havoc run ${requestedRunId} cannot start while ${activeRunId ?? 'another run'} is active`,
    );
    this.name = 'HavocActiveRunExistsError';
    this.activeRunId = activeRunId;
    this.requestedRunId = requestedRunId;
  }
}

export class HavocRunNotFoundError extends Error {
  readonly runId: string;
  constructor(runId: string) {
    super(`havoc run ${runId} is neither active nor completed`);
    this.name = 'HavocRunNotFoundError';
    this.runId = runId;
  }
}

interface ParsedOutcomeState {
  state: HavocRunState;
  draftAbandoned: boolean;
}

interface ParsedGameArtifact {
  result: HavocGameResult;
  inputDigest: string;
  resultDigest: string;
}

interface ParsedTapeArtifact {
  tape: HavocGameTape;
  tapeDigest: string;
  selectedRank: number | null;
}

interface ParsedGameCommit {
  command: HavocAcceptGameCommand | HavocAcceptNormalGameCommand;
  result: HavocCommandResult;
  state: HavocRunState;
  game: ParsedGameArtifact;
  outcomeDigest: string;
}

function HAVOC_SCOPED_TABLES(db: HoopRushDatabase): Table<unknown>[] {
  return [
    db.havocActiveRuns,
    db.havocLockedInputs,
    db.havocCommands,
    db.havocGames,
    db.havocRetainedTapes,
    db.havocCompletedRuns,
    db.havocHistory,
    db.profileBindings,
    db.profileGames,
    db.profiles,
    db.archivedProfiles,
  ] as Table<unknown>[];
}

interface ZodIssueLike {
  readonly code?: unknown;
  readonly values?: unknown;
  readonly expected?: unknown;
  readonly path?: unknown;
  readonly errors?: unknown;
}

function collectIssues(
  issues: readonly ZodIssueLike[],
  prefix: readonly unknown[],
  out: { issue: ZodIssueLike; path: readonly unknown[] }[],
): void {
  for (const issue of issues) {
    const path = [...prefix, ...(Array.isArray(issue.path) ? issue.path : [])];
    out.push({ issue, path });
    if (Array.isArray(issue.errors)) {
      collectIssues(issue.errors as ZodIssueLike[], path, out);
    }
  }
}

function valueAtPath(row: unknown, path: readonly unknown[]): unknown {
  let value: unknown = row;
  for (const segment of path) {
    if (typeof value !== 'object' || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment as string];
  }
  return value;
}

/**
 * Diagnostics for version-literal mismatches (for example a stale
 * `rulesVersion` or `mutationCatalogVersion`). Those mean a balance patch
 * changed scoring since the save was written, so the caller reports
 * `unsupported` instead of `corrupt`; every other failure stays corrupt.
 */
function versionLiteralDiagnostics(row: unknown, error: unknown): string[] {
  const issues = (error as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(issues)) return [];
  const collected: { issue: ZodIssueLike; path: readonly unknown[] }[] = [];
  collectIssues(issues as ZodIssueLike[], [], collected);
  const diagnostics = new Set<string>();
  for (const { issue, path } of collected) {
    if (issue.code !== 'invalid_value' && issue.code !== 'invalid_literal') continue;
    const leaf = path[path.length - 1];
    if (typeof leaf !== 'string' || !/version/i.test(leaf)) continue;
    const expectedValues = Array.isArray(issue.values)
      ? issue.values
      : issue.expected === undefined
        ? []
        : [issue.expected];
    for (const expected of expectedValues) {
      if (typeof expected !== 'string') continue;
      const received = valueAtPath(row, path);
      const at = path.map((segment) => String(segment)).join('.');
      diagnostics.add(
        `${at}: ${received === undefined ? 'missing' : String(received)} does not match current ${expected}`,
      );
    }
  }
  return [...diagnostics];
}

function parseStored<T>(schema: z.ZodType<T>, row: unknown, label: string): T {
  assertSaveSchemaVersion(
    row,
    HAVOC_SAVE_SCHEMA_VERSION,
    (message) => new HavocPersistenceLoadError('unsupported', [`${label}: ${message}`]),
  );
  const parsed = schema.safeParse(row);
  if (!parsed.success) {
    const stale = versionLiteralDiagnostics(row, parsed.error);
    if (stale.length > 0) {
      throw new HavocPersistenceLoadError('unsupported', [
        `${label}: stored version ${stale.join('; ')}; a balance patch changed scoring so older runs cannot be replayed — discard the stale active run to start fresh (${parsed.error.message})`,
      ]);
    }
    throw new HavocPersistenceLoadError('corrupt', [`${label}: ${parsed.error.message}`]);
  }
  return parsed.data;
}

function parseInput<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  return parseRecord(
    schema,
    value,
    label,
    (diagnostic) => new HavocOutcomeIntegrityError([diagnostic]),
  );
}

function integrityError(message: string): HavocOutcomeIntegrityError {
  return new HavocOutcomeIntegrityError([message]);
}

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw integrityError(message);
}

function asCommandId(commandId: string): CommandId {
  return commandId as CommandId;
}

function asRunId(runId: string): Id {
  return runId as Id;
}

function parseOutcomeState(
  rawState: HavocRunState,
  command: HavocCommand | null,
  accepted: boolean,
): ParsedOutcomeState {
  const direct = accepted
    ? havocRunProgressSchema.safeParse(rawState)
    : havocRunStateSchema.safeParse(rawState);
  if (direct.success) {
    const draftAbandoned =
      direct.data.phase === 'draft' &&
      direct.data.completionState === 'abandoned' &&
      (command === null || command.command === 'abandon-havoc-run');
    return { state: { ...direct.data, locked: rawState.locked }, draftAbandoned };
  }
  throw new HavocOutcomeIntegrityError([`outcome state: ${direct.error.message}`]);
}

function parseGameArtifact(artifact: {
  result: HavocGameResult;
  inputDigest: string;
  resultDigest: string;
}): ParsedGameArtifact {
  const result = parseInput(havocGameResultSchema, artifact.result, 'game result');
  const inputDigest = parseInput(havocDigestTextSchema, artifact.inputDigest, 'game input digest');
  const resultDigest = parseInput(
    havocDigestTextSchema,
    artifact.resultDigest,
    'game result digest',
  );
  invariant(
    result.inputDigest === inputDigest,
    'game artifact input digest does not match the game result',
  );
  return { result, inputDigest, resultDigest };
}

function storedGameOf(runId: Id, game: ParsedGameArtifact, updatedAtIso: string) {
  return parseInput(
    storedHavocGameRowSchema,
    {
      saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
      runId,
      variant: game.result.variant,
      gameNumber: game.result.gameNumber,
      ...game,
      updatedAtIso,
    },
    `game ${String(game.result.gameNumber)}`,
  );
}

function storedCommandRowOf(
  command: HavocCommand | null,
  result: HavocCommandResult,
  outcomeDigest: string,
  updatedAtIso: string,
): StoredHavocCommandRow {
  return parseInput(
    storedHavocCommandRowSchema,
    {
      saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
      commandId: result.commandId,
      runId: result.runId,
      command,
      result,
      outcomeDigest,
      updatedAtIso,
    },
    `command ${result.commandId}`,
  );
}

function parseTapeArtifact(artifact: {
  tape: HavocGameTape;
  tapeDigest: string;
  selectedRank?: number;
}): ParsedTapeArtifact {
  const tape = parseInput(havocGameTapeSchema, artifact.tape, 'retained tape');
  const tapeDigest = parseInput(havocDigestTextSchema, artifact.tapeDigest, 'tape digest');
  const selectedRank =
    artifact.selectedRank === undefined
      ? null
      : parseInput(z.number().int().nonnegative(), artifact.selectedRank, 'tape selected rank');
  return { tape, tapeDigest, selectedRank };
}

function assertCommandArtifacts(
  command: HavocCommand,
  game: ParsedGameArtifact | null,
  tape: ParsedTapeArtifact | null,
  comparison: HavocComparison | null,
  report: HavocReport | null,
): void {
  if (command.command === 'accept-havoc-game' || command.command === 'accept-havoc-normal-game') {
    const expectedVariant = command.command === 'accept-havoc-game' ? 'havoc' : 'normal';
    if (game !== null) {
      invariant(
        game.result.variant === expectedVariant,
        'game result variant does not match the accept command',
      );
      const summary = command.summary;
      const humanScore =
        game.result.humanSide === 'home' ? game.result.home.points : game.result.away.points;
      const opponentScore =
        game.result.humanSide === 'home' ? game.result.away.points : game.result.home.points;
      invariant(
        summary.gameNumber === game.result.gameNumber &&
          summary.variant === game.result.variant &&
          summary.seed === game.result.seed &&
          summary.humanSide === game.result.humanSide &&
          summary.resultDigest === game.resultDigest &&
          summary.inputDigest === game.inputDigest &&
          summary.humanScore === humanScore &&
          summary.opponentScore === opponentScore,
        'accept command summary does not match the game artifact',
      );
    }
    invariant(
      comparison === null && report === null,
      'comparison and report artifacts require a complete-havoc-comparison command',
    );
    return;
  }
  if (command.command === 'complete-havoc-comparison') {
    invariant(game === null && tape === null, 'game and tape artifacts require an accept command');
    invariant(
      comparison === null || canonicalEquals(command.mvp, comparison.mvp),
      'complete command mvp does not match the comparison mvp',
    );
    return;
  }
  invariant(
    game === null && tape === null && comparison === null && report === null,
    'outcome artifacts do not match the command kind',
  );
}

function parseGameBatch(input: HavocApplyGameBatchInput): ParsedGameCommit[] {
  invariant(
    input.games.length >= 1 && input.games.length <= HAVOC_GAME_BATCH_LIMIT,
    `game batches must contain 1-${String(HAVOC_GAME_BATCH_LIMIT)} games`,
  );
  const commits = input.games.map((entry): ParsedGameCommit => {
    const result = parseInput(havocCommandResultSchema, entry.outcome.result, 'batch game receipt');
    const command = parseInput(havocCommandSchema, entry.command, 'batch game command');
    invariant(
      command.command === 'accept-havoc-game' || command.command === 'accept-havoc-normal-game',
      'game batches may only carry accept-game commands',
    );
    const parsedState = parseOutcomeState(entry.outcome.state, command, true);
    invariant(!parsedState.draftAbandoned, 'game batches cannot abandon a draft');
    const state = parsedState.state;
    invariant(result.status === 'accepted', 'game batches require accepted receipts');
    invariant(
      result.commandId === command.commandId &&
        result.runId === command.runId &&
        result.runId === state.runId,
      'batch game receipt does not match its command and state',
    );
    invariant(
      result.revisionAfter === result.revisionBefore + 1,
      'each accepted game must advance the revision by one',
    );
    invariant(
      command.expectedRevision === result.revisionBefore,
      'batch game command revision does not match its receipt',
    );
    invariant(
      state.revision === result.revisionAfter,
      'batch game state revision does not match its receipt',
    );
    invariant(
      state.phase === 'run' && state.locked !== null,
      'game batches require a locked run state',
    );
    const game = parseGameArtifact(entry.game);
    assertCommandArtifacts(command, game, null, null, null);
    invariant(
      game.result.gameNumber === command.cursor,
      'game batch cursor does not match the game result',
    );
    invariant(
      command.command === 'accept-havoc-game'
        ? game.result.variant === 'havoc' && state.havocCursor === command.cursor
        : game.result.variant === 'normal' && state.normalCursor === command.cursor,
      'game batch command does not match the advanced cursor',
    );
    return {
      command,
      result,
      state,
      game,
      outcomeDigest: seasonDigestHex(canonicalJson(result)),
    };
  });
  const first = commits[0];
  if (first === undefined) return commits;
  invariant(
    input.expectedRevision === first.result.revisionBefore,
    'game batch expected revision does not match the first receipt',
  );
  const runId = first.result.runId;
  const commandIds = new Set<string>();
  commits.forEach((commit, index) => {
    invariant(commit.result.runId === runId, 'game batch spans more than one run');
    invariant(!commandIds.has(commit.result.commandId), 'game batch repeats a command id');
    commandIds.add(commit.result.commandId);
    if (index === 0) return;
    const previous = commits[index - 1];
    if (previous === undefined) return;
    invariant(
      commit.result.revisionBefore === previous.result.revisionAfter,
      'game batch revisions must be contiguous',
    );
    invariant(
      commit.command.cursor === previous.command.cursor + 1,
      'game batch cursors must be contiguous and ordered',
    );
    invariant(
      commit.command.command === first.command.command,
      'game batches cannot mix havoc and normal games',
    );
    invariant(
      first.command.command === 'accept-havoc-game'
        ? commit.state.normalCursor === previous.state.normalCursor
        : commit.state.havocCursor === previous.state.havocCursor,
      'game batches cannot advance the other season',
    );
  });
  return commits;
}

export class DexieHavocRepository {
  private readonly db: HoopRushDatabase;
  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  async loadActiveRun(): Promise<HavocRunState | null> {
    const stored = await getParsedRecord(this.db.havocActiveRuns, HAVOC_ACTIVE_RECORD_ID, (row) =>
      parseStored(storedHavocActiveRunSchema, row, 'active run'),
    );
    return stored === null ? null : this.hydrateState(stored.state);
  }

  async clearActiveRun(): Promise<void> {
    const { havocActiveRuns, havocCommands, havocGames, havocRetainedTapes, havocLockedInputs } =
      this.db;
    await this.db.transaction(
      'rw',
      [havocActiveRuns, havocCommands, havocGames, havocRetainedTapes, havocLockedInputs],
      async () => {
        const row: unknown = await havocActiveRuns.get(HAVOC_ACTIVE_RECORD_ID);
        const runId =
          typeof row === 'object' && row !== null ? (row as { runId?: unknown }).runId : undefined;
        if (typeof runId === 'string') {
          await havocGames.where('runId').equals(runId).delete();
          await havocCommands.where('runId').equals(runId).delete();
          await havocRetainedTapes.where('runId').equals(runId).delete();
          await havocLockedInputs.where('runId').equals(runId).delete();
        }
        await havocActiveRuns.delete(HAVOC_ACTIVE_RECORD_ID);
      },
    );
  }

  async loadCommandResult(commandId: string): Promise<HavocCommandResult | null> {
    const stored = await this.readCommandRow(commandId);
    return stored?.result ?? null;
  }

  async applyOutcome(input: HavocApplyOutcomeInput): Promise<HavocCommandResult> {
    const result = parseInput(havocCommandResultSchema, input.outcome.result, 'outcome result');
    assertExpectedRevision({
      expectedRevision: input.expectedRevision,
      revisionBefore: result.revisionBefore,
      fail: integrityError,
    });
    const command =
      input.command === undefined
        ? null
        : parseInput(havocCommandSchema, input.command, 'outcome command');
    const parsedState = parseOutcomeState(
      input.outcome.state,
      command,
      result.status === 'accepted',
    );
    const state = parsedState.state;
    assertOutcomeIdentity({
      result,
      commandId: command?.commandId ?? null,
      commandRunId: command?.runId ?? null,
      stateRunId: state.runId,
      messages: {
        envelope: 'command envelope does not match the outcome result',
        stateRun: 'outcome state run id does not match the outcome result',
      },
      fail: integrityError,
    });
    const accepted = assertOutcomeRevisions({
      result,
      stateRevision: state.revision,
      messages: {
        acceptedAdvance: 'accepted commands must advance the run revision',
        acceptedState: 'accepted outcome state revision does not match the outcome result',
        rejected: 'rejected commands must not change the run revision',
        rejectedState: 'rejected outcome state revision does not match the outcome result',
      },
      fail: integrityError,
    });
    const game = input.game === undefined ? null : parseGameArtifact(input.game);
    const tape = input.tape === undefined ? null : parseTapeArtifact(input.tape);
    const comparison = parseOptionalRecord(
      havocComparisonSchema,
      input.comparison,
      'comparison',
      (diagnostic) => new HavocOutcomeIntegrityError([diagnostic]),
    );
    const report = parseOptionalRecord(
      havocReportSchema,
      input.report,
      'report',
      (diagnostic) => new HavocOutcomeIntegrityError([diagnostic]),
    );
    invariant(
      accepted || (game === null && tape === null && comparison === null && report === null),
      'rejected outcomes cannot carry persisted artifacts',
    );
    invariant(
      comparison === null || comparison.runId === result.runId,
      'comparison belongs to another run',
    );
    invariant(report === null || report.runId === result.runId, 'report belongs to another run');
    invariant(
      game === null ||
        tape === null ||
        (tape.tape.gameNumber === game.result.gameNumber &&
          tape.tape.variant === game.result.variant),
      'retained tape does not match the game artifact',
    );
    if (command !== null) {
      assertCommandArtifacts(command, game, tape, comparison, report);
    }
    const outcomeDigest = seasonDigestHex(canonicalJson(result));
    const acceptedState = accepted ? state : null;

    return this.db.transaction('rw', HAVOC_SCOPED_TABLES(this.db), async () => {
      const now = new Date().toISOString();
      const existing = await this.readCommandRow(result.commandId);
      const { active, completed } = await this.readRunRecords(result.runId);
      const createShaped =
        command !== null ? command.command === 'create-havoc-draft' : result.revisionBefore === 0;
      const targetActive = !createShaped && active !== null && active.runId === result.runId;
      const targetCompleted = targetActive || createShaped ? null : completed;
      if (!createShaped && !targetActive && targetCompleted === null && existing === null) {
        throw new HavocRunNotFoundError(result.runId);
      }
      const currentHead = createShaped
        ? 0
        : targetActive
          ? active.state.revision
          : targetCompleted !== null
            ? targetCompleted.state.revision
            : result.revisionBefore;
      const decision = classifyAdvance({
        stored: existing,
        incoming: { command, result, outcomeDigest },
        expectedHead: result.revisionBefore,
        currentHead,
        payloadOf: (row) => [row.command, row.result, row.outcomeDigest],
        incomingPayloadOf: (incoming) => [
          incoming.command,
          incoming.result,
          incoming.outcomeDigest,
        ],
        resultOf: (row) => row.result,
        /*
         * Havoc replays on either a matching command envelope or a matching
         * outcome digest. The digest arm covers commands replayed without a
         * command payload, which Cap Rush has no equivalent for.
         */
        matches: (row, incoming) => {
          if (incoming.command !== null && row.command !== null) {
            return commandReceiptMatches(incoming.command, row.command);
          }
          return (
            row.outcomeDigest === incoming.outcomeDigest ||
            commandReceiptMatches(row.result, incoming.result)
          );
        },
      });
      if (decision.kind === 'replayed') return decision.result;
      if (decision.kind === 'conflict') throw new HavocCommandConflictError(result.commandId);

      if (createShaped) {
        if (active !== null || completed !== null) {
          throw new HavocActiveRunExistsError(
            active?.runId ?? completed?.runId ?? null,
            result.runId,
          );
        }
        invariant(result.revisionBefore === 0, 'create commands must start at revision zero');
        invariant(state.phase === 'draft', 'create commands must produce a draft-phase run');
      } else if (decision.kind === 'stale') {
        const actual = targetActive
          ? active.state.revision
          : (targetCompleted?.state.revision ?? 0);
        throw new HavocStaleRevisionError(result.commandId, result.revisionBefore, actual);
      }

      const archiveSnapshot =
        acceptedState !== null &&
        !parsedState.draftAbandoned &&
        (acceptedState.completionState === 'complete' ||
          acceptedState.completionState === 'abandoned' ||
          acceptedState.havocCursor === HAVOC_GAME_COUNT);
      const hasArtifacts = comparison !== null || report !== null;
      invariant(
        acceptedState === null || !hasArtifacts || archiveSnapshot || targetCompleted !== null,
        'comparison and report artifacts require a completed run',
      );
      invariant(
        !(targetActive && archiveSnapshot && completed !== null),
        'active run already has a completed snapshot',
      );

      if (acceptedState !== null) {
        await this.saveAcceptedState({
          state: acceptedState,
          stateDigest: result.stateDigest,
          active,
          completed: targetCompleted,
          archiveSnapshot,
          draftAbandoned: parsedState.draftAbandoned,
          comparison,
          report,
          now,
        });

        if (game !== null) {
          await this.db.havocGames.put(storedGameOf(result.runId, game, now));
          const bindingId = `havoc:${result.runId}`;
          if (game.result.variant === 'havoc' && (await this.db.profileBindings.get(bindingId))) {
            await this.recordProfileGame(
              new DexieProfileRepository(this.db),
              bindingId,
              game.result,
            );
          }
        }
        if (tape !== null) {
          const tapeRow = parseInput(
            storedHavocRetainedTapeSchema,
            {
              saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
              runId: result.runId,
              gameNumber: tape.tape.gameNumber,
              tape: tape.tape,
              tapeDigest: tape.tapeDigest,
              selectedRank: tape.selectedRank,
              updatedAtIso: now,
            },
            `retained tape ${String(tape.tape.gameNumber)}`,
          );
          await this.db.havocRetainedTapes.put(tapeRow);
        }
        const finishedHavoc =
          game?.result.variant === 'havoc' && game.result.gameNumber === HAVOC_GAME_COUNT;
        const completedComparison =
          acceptedState.comparisonStatus === 'complete' ? (comparison ?? report?.comparison) : null;
        if (finishedHavoc || completedComparison) {
          const bindingId = `havoc:${result.runId}`;
          if (await this.db.profileBindings.get(bindingId)) {
            await this.awardHavocCompletion({
              profiles: new DexieProfileRepository(this.db),
              bindingId,
              runId: result.runId,
              state: acceptedState,
              eventId: finishedHavoc ? 'season' : 'comparison',
              comparison: completedComparison,
              includeSeasonGames: finishedHavoc,
            });
          }
        }
        if (archiveSnapshot || targetCompleted !== null) {
          await this.putHistory(
            acceptedState,
            targetCompleted?.createdAtIso ?? active?.createdAtIso ?? now,
            now,
          );
        }
      }

      const commandRow = storedCommandRowOf(command, result, outcomeDigest, now);
      await this.db.havocCommands.put(commandRow);
      return result;
    });
  }

  async applyGameBatch(input: HavocApplyGameBatchInput): Promise<HavocCommandResult> {
    const commits = parseGameBatch(input);
    const last = commits[commits.length - 1];
    if (last === undefined) throw integrityError('game batch is empty');
    const runId = last.result.runId;

    return this.db.transaction('rw', HAVOC_SCOPED_TABLES(this.db), async () => {
      const now = new Date().toISOString();
      let existingCount = 0;
      let replayResult: HavocCommandResult | null = null;
      for (const commit of commits) {
        const existing = await this.readCommandRow(commit.result.commandId);
        if (existing === null) continue;
        const replay = classifyAdvance({
          stored: existing,
          incoming: commit,
          expectedHead: commit.result.revisionBefore,
          currentHead: existing.result.revisionBefore,
          payloadOf: (row) => [row.command, row.result],
          incomingPayloadOf: (incoming) => [incoming.command, incoming.result],
          resultOf: (row) => row.result,
          matches: (row, incoming) =>
            commandReceiptMatches(row.command, incoming.command) &&
            commandReceiptMatches(row.result, incoming.result),
        });
        if (replay.kind === 'new') {
          throw integrityError(`stored command ${commit.result.commandId} disappeared`);
        }
        if (replay.kind === 'conflict') {
          throw new HavocCommandConflictError(commit.result.commandId);
        }
        if (replay.kind === 'stale') {
          throw integrityError(`stored command ${commit.result.commandId} lost its revision`);
        }
        existingCount += 1;
        replayResult = replay.result;
      }
      if (existingCount > 0) {
        invariant(
          existingCount === commits.length && replayResult !== null,
          'game batch is only partially stored',
        );
        return replayResult;
      }

      const { active, completed } = await this.readRunRecords(runId);
      const targetActive = active !== null && active.runId === runId;
      const targetCompleted = targetActive ? null : completed;
      if (!targetActive && targetCompleted === null) {
        throw new HavocRunNotFoundError(runId);
      }
      const currentHead = targetActive
        ? active.state.revision
        : (targetCompleted?.state.revision ?? 0);
      const decision = classifyAdvance({
        stored: null,
        incoming: last,
        expectedHead: input.expectedRevision,
        currentHead,
        payloadOf: (row: typeof last) => row,
        incomingPayloadOf: (incoming) => incoming,
        resultOf: (row) => row.result,
      });
      if (decision.kind === 'stale') {
        throw new HavocStaleRevisionError(
          last.result.commandId,
          input.expectedRevision,
          currentHead,
        );
      }

      const acceptedState = last.state;
      const baseState = (targetCompleted ?? active)?.state;
      if (baseState === undefined) throw new HavocRunNotFoundError(runId);
      const variant = last.game.result.variant;
      const baseCursor = variant === 'havoc' ? baseState.havocCursor : baseState.normalCursor;
      const first = commits[0];
      if (first === undefined) throw integrityError('game batch is empty');
      invariant(
        first.command.cursor === baseCursor + 1,
        'game batch does not start at the next cursor',
      );
      const finalCursor =
        variant === 'havoc' ? acceptedState.havocCursor : acceptedState.normalCursor;
      invariant(
        finalCursor === last.command.cursor,
        'game batch state does not end at the last accepted cursor',
      );
      const otherBase = variant === 'havoc' ? baseState.normalCursor : baseState.havocCursor;
      const otherFinal =
        variant === 'havoc' ? acceptedState.normalCursor : acceptedState.havocCursor;
      invariant(otherFinal === otherBase, 'game batch advanced the other season');

      const archiveSnapshot =
        acceptedState.completionState === 'complete' ||
        acceptedState.completionState === 'abandoned' ||
        acceptedState.havocCursor === HAVOC_GAME_COUNT;
      invariant(
        !(targetActive && archiveSnapshot && completed !== null),
        'active run already has a completed snapshot',
      );

      await this.saveAcceptedState({
        state: acceptedState,
        stateDigest: last.result.stateDigest,
        active,
        completed: targetCompleted,
        archiveSnapshot,
        now,
      });

      await this.db.havocGames.bulkPut(commits.map(({ game }) => storedGameOf(runId, game, now)));
      const bindingId = `havoc:${runId}`;
      if (variant === 'havoc' && (await this.db.profileBindings.get(bindingId))) {
        const profiles = new DexieProfileRepository(this.db);
        for (const commit of commits) {
          await this.recordProfileGame(profiles, bindingId, commit.game.result);
        }
        if (finalCursor === HAVOC_GAME_COUNT) {
          await this.awardHavocCompletion({
            profiles,
            bindingId,
            runId,
            state: acceptedState,
            eventId: 'season',
            comparison: null,
            includeSeasonGames: true,
          });
        }
      }

      if (targetCompleted !== null || archiveSnapshot) {
        await this.putHistory(
          acceptedState,
          targetCompleted?.createdAtIso ?? active?.createdAtIso ?? now,
          now,
        );
      }

      await this.db.havocCommands.bulkPut(
        commits.map((commit) =>
          storedCommandRowOf(commit.command, commit.result, commit.outcomeDigest, now),
        ),
      );
      return last.result;
    });
  }

  async listRunGames(runId: string, variant: HavocVariant): Promise<HavocGameResult[]> {
    const rows = await this.db.havocGames
      .where('[runId+variant+gameNumber]')
      .between([runId, variant, 0], [runId, variant, Number.MAX_SAFE_INTEGER])
      .toArray();
    return rows
      .sort((a, b) => a.gameNumber - b.gameNumber)
      .map(
        (row) =>
          parseStored(storedHavocGameRowSchema, row, `game ${String(row.gameNumber)}`).result,
      );
  }

  async readRunGame(
    runId: string,
    variant: HavocVariant,
    gameNumber: number,
  ): Promise<{ result: HavocGameResult; resultDigest: string } | null> {
    const parsed = await getParsedRecord(this.db.havocGames, [runId, variant, gameNumber], (row) =>
      parseStored(storedHavocGameRowSchema, row, `game ${runId}/${variant}/${String(gameNumber)}`),
    );
    return parsed === null ? null : { result: parsed.result, resultDigest: parsed.resultDigest };
  }

  async readRetainedTape(runId: string, gameNumber: number): Promise<HavocGameTape | null> {
    const stored = await getParsedRecord(this.db.havocRetainedTapes, [runId, gameNumber], (row) =>
      parseStored(
        storedHavocRetainedTapeSchema,
        row,
        `retained tape ${runId}/${String(gameNumber)}`,
      ),
    );
    return stored?.tape ?? null;
  }

  async writeRetainedTape(
    runId: string,
    gameNumber: number,
    tape: HavocGameTape,
    tapeDigest: string,
    selectedRank: number,
  ): Promise<void> {
    const validatedTape = parseInput(havocGameTapeSchema, tape, 'retained tape');
    const validatedDigest = parseInput(havocDigestTextSchema, tapeDigest, 'tape digest');
    const validatedRank = parseInput(
      z.number().int().nonnegative(),
      selectedRank,
      'tape selected rank',
    );
    const row = parseInput(
      storedHavocRetainedTapeSchema,
      {
        saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
        runId,
        gameNumber,
        tape: validatedTape,
        tapeDigest: validatedDigest,
        selectedRank: validatedRank,
        updatedAtIso: new Date().toISOString(),
      },
      `retained tape ${runId}/${String(gameNumber)}`,
    );
    await this.db.havocRetainedTapes.put(row);
  }

  async readComparison(runId: string): Promise<HavocComparison | null> {
    const parsed = await this.readCompletedRecord(runId);
    return parsed?.comparison ?? parsed?.report?.comparison ?? null;
  }

  async readReport(runId: string): Promise<HavocReport | null> {
    const stored = await this.readCompletedRecord(runId);
    return stored?.report ?? null;
  }

  async listHistory(): Promise<HavocHistoryEntry[]> {
    const rows = await listCompletedHistory(this.db.havocHistory, 'updatedAtIso');
    return rows.map((row) => {
      const { saveSchemaVersion: _saveSchemaVersion, ...entry } = parseStored(
        storedHavocHistoryRowSchema,
        row,
        `history ${row.runId}`,
      );
      return entry;
    });
  }

  async readCompletedRun(
    runId: string,
  ): Promise<{ state: HavocRunState; report: HavocReport | null } | null> {
    const parsed = await this.readCompletedRecord(runId);
    return parsed === null
      ? null
      : { state: await this.hydrateState(parsed.state), report: parsed.report };
  }

  private async recordProfileGame(
    profiles: DexieProfileRepository,
    bindingId: string,
    result: HavocGameResult,
  ): Promise<void> {
    const side = result.humanSide;
    await profiles.recordGame(bindingId, String(result.gameNumber), {
      won: result.winner === side,
      multiplayer: false,
      players: result[side].participants,
    });
  }

  /**
   * Awards the season/comparison achievements for a finished Havoc run.
   * Season facts need the stored games (read inside the caller's transaction,
   * after the final game row was written); a comparison-only award evaluates
   * against the completed comparison alone.
   */
  private async awardHavocCompletion(input: {
    profiles: DexieProfileRepository;
    bindingId: string;
    runId: string;
    state: HavocRunState;
    eventId: 'season' | 'comparison';
    comparison: HavocComparison | null | undefined;
    includeSeasonGames: boolean;
  }): Promise<void> {
    const havocGames = input.includeSeasonGames
      ? await this.listRunGames(input.runId, 'havoc')
      : [];
    const facts = havocAchievementFactsFromRun({
      totals: input.state.havocAggregate,
      starters: input.includeSeasonGames ? (input.state.locked?.human.starters ?? []) : [],
      havocGames: havocGames.map((gameResult) => ({ result: gameResult })),
      comparison: input.comparison,
    });
    await input.profiles.awardAchievements(
      input.bindingId,
      input.eventId,
      evaluateHavocAchievements(facts),
    );
  }

  private readCommandRow(commandId: string): Promise<StoredHavocCommandRow | null> {
    return readStoredCommand({
      table: this.db.havocCommands,
      commandId: asCommandId(commandId),
      parse: (row) => parseStored(storedHavocCommandRowSchema, row, `command ${commandId}`),
    });
  }

  private readCompletedRecord(runId: string): Promise<StoredHavocCompletedRun | null> {
    return getParsedRecord(this.db.havocCompletedRuns, asRunId(runId), (row) =>
      parseStored(storedHavocCompletedRunSchema, row, `completed run ${runId}`),
    );
  }

  private async readRunRecords(runId: string): Promise<{
    active: StoredHavocActiveRun | null;
    completed: StoredHavocCompletedRun | null;
  }> {
    const active = await getParsedRecord(this.db.havocActiveRuns, HAVOC_ACTIVE_RECORD_ID, (row) =>
      parseStored(storedHavocActiveRunSchema, row, 'active run'),
    );
    return { active, completed: await this.readCompletedRecord(runId) };
  }

  private async saveAcceptedState(input: {
    state: HavocRunState;
    stateDigest: string;
    active: StoredHavocActiveRun | null;
    completed: StoredHavocCompletedRun | null;
    archiveSnapshot: boolean;
    now: string;
    draftAbandoned?: boolean;
    comparison?: HavocComparison | null;
    report?: HavocReport | null;
  }): Promise<void> {
    const { state, stateDigest, active, completed, archiveSnapshot, now } = input;
    const { runId, revision } = state;
    const storedState = await this.storeState(state, (completed ?? active)?.state.locked);
    if (input.draftAbandoned) {
      await this.db.havocActiveRuns.delete(HAVOC_ACTIVE_RECORD_ID);
    } else if (completed !== null || archiveSnapshot) {
      const row = parseInput(
        storedHavocCompletedRunSchema,
        {
          saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
          runId,
          state: storedState,
          comparison: input.comparison ?? completed?.comparison ?? input.report?.comparison ?? null,
          report: input.report ?? completed?.report ?? null,
          createdAtIso: completed?.createdAtIso ?? active?.createdAtIso ?? now,
          archivedAtIso: completed?.archivedAtIso ?? now,
          updatedAtIso: now,
        },
        `completed run ${runId}`,
      );
      await this.db.havocCompletedRuns.put(row);
      if (completed === null) await this.db.havocActiveRuns.delete(HAVOC_ACTIVE_RECORD_ID);
    } else {
      const row = parseInput(
        storedHavocActiveRunSchema,
        {
          saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
          recordId: HAVOC_ACTIVE_RECORD_ID,
          runId,
          revision,
          stateDigest,
          state: storedState,
          createdAtIso: active?.createdAtIso ?? now,
          updatedAtIso: now,
        },
        'active run',
      );
      await this.db.havocActiveRuns.put(row);
    }
  }

  private async storeState(
    state: HavocRunState,
    previousLocked: StoredHavocState['locked'] | undefined,
  ): Promise<StoredHavocState> {
    const hasSnapshot =
      previousLocked !== undefined && previousLocked !== null && 'digest' in previousLocked;
    state = hasSnapshot ? state : parseInput(havocRunStateSchema, state, 'outcome state');
    if (state.locked === null) return { ...state, locked: null };
    const digest = havocLockedSnapshotDigest(state.locked);
    if (hasSnapshot) {
      invariant(
        previousLocked.runId === state.runId && previousLocked.digest === digest,
        'locked inputs changed after the lineup was locked',
      );
    } else {
      const row = parseInput(
        storedHavocLockedInputsSchema,
        {
          saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
          runId: state.runId,
          digest,
          locked: state.locked,
        },
        'locked inputs',
      );
      await this.db.havocLockedInputs.put(row);
    }
    return { ...state, locked: { runId: state.runId, digest } };
  }

  private async hydrateState(state: StoredHavocState): Promise<HavocRunState> {
    if (state.locked === null) {
      return { ...state, locked: null };
    }
    const raw = await getParsedRecord(this.db.havocLockedInputs, asRunId(state.runId), (stored) =>
      parseStored(storedHavocLockedInputsSchema, stored, 'locked inputs'),
    );
    if (raw === null) throw new HavocPersistenceLoadError('corrupt', ['locked inputs are missing']);
    const canonical = canonicalJson(raw.locked);
    if (
      raw.runId !== state.locked.runId ||
      raw.digest !== state.locked.digest ||
      raw.digest !== seasonDigestHex(canonical)
    ) {
      throw new HavocPersistenceLoadError('corrupt', [
        'locked inputs digest does not match the saved run',
      ]);
    }
    freezeHavocLockedInputs(raw.locked, canonical);
    return { ...state, locked: raw.locked };
  }

  private async putHistory(
    state: HavocRunState,
    createdAtIso: string,
    updatedAtIso: string,
  ): Promise<void> {
    invariant(state.completionState !== 'draft', 'draft-phase runs cannot be written to history');
    const row = parseInput(
      storedHavocHistoryRowSchema,
      {
        saveSchemaVersion: HAVOC_SAVE_SCHEMA_VERSION,
        runId: state.runId,
        createdAtIso,
        updatedAtIso,
        havocWins: state.havocAggregate.wins,
        havocLosses: state.havocAggregate.losses,
        perfectSeason: state.perfectSeason,
        comparisonStatus: state.comparisonStatus,
        completionState: state.completionState,
      },
      `history ${state.runId}`,
    );
    await getParsedRecord(this.db.havocHistory, state.runId, (stored) =>
      parseStored(storedHavocHistoryRowSchema, stored, `history ${state.runId}`),
    );
    await this.db.havocHistory.put(row);
  }
}
