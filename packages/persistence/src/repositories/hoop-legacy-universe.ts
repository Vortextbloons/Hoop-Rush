import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  commandIdSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  seasonKeySchema,
  type HoopLegacyCareerCommandReceipt,
  type HoopLegacyDraftFacts,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffBatchCommitInput,
  type HoopLegacyPlayoffBatchReceipt,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPlayoffPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceReceipt,
  type HoopLegacySeasonBatchCommitInput,
  type HoopLegacySeasonBatchReceipt,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonSummary,
  type HoopLegacyStartCareerCommitInput,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedSigningCommitInput,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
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
  type ParseableSchema,
} from './support.ts';
import {
  hoopLegacyCommandRowSchema,
  hoopLegacyDraftRecordSchema,
  hoopLegacyGameFactRecordSchema,
  hoopLegacyPlayoffGameRecordSchema,
  hoopLegacySeasonRecordSchema,
  hoopLegacySeasonSummaryRecordSchema,
  hoopLegacyUniverseRecordSchema,
  type StoredHoopLegacyCommandRow,
  type StoredHoopLegacyDraft,
  type StoredHoopLegacyGameFact,
  type StoredHoopLegacyPlayoffGame,
  type StoredHoopLegacySeason,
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

export interface HoopLegacyCareerCommandLookup {
  readonly kind: 'start-career' | 'undrafted-signing';
  readonly command:
    HoopLegacyStartCareerCommitInput['command'] | HoopLegacyUndraftedSigningCommitInput['command'];
  readonly receipt: HoopLegacyCareerCommandReceipt;
}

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

function assertSeasonUniverseTransition(
  current: HoopLegacyUniverse,
  next: HoopLegacyUniverse,
): void {
  const expected = {
    ...current,
    revision: next.revision,
    nextFixtureIndex: next.nextFixtureIndex,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy season command changed pinned universe facts');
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
    playoffGamesPlayed: next.playoffGamesPlayed,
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
    const {
      hoopLegacyUniverses,
      hoopLegacyGameFacts,
      hoopLegacyCommands,
      hoopLegacyDrafts,
      hoopLegacySeasons,
      hoopLegacyPlayoffGames,
      hoopLegacySeasonSummaries,
    } = this.db;
    await this.db.transaction(
      'rw',
      [
        hoopLegacyUniverses,
        hoopLegacyGameFacts,
        hoopLegacyCommands,
        hoopLegacyDrafts,
        hoopLegacySeasons,
        hoopLegacyPlayoffGames,
        hoopLegacySeasonSummaries,
      ],
      async () => {
        await hoopLegacyGameFacts.where('universeId').equals(key).delete();
        await hoopLegacyCommands.where('universeId').equals(key).delete();
        await hoopLegacyDrafts.where('universeId').equals(key).delete();
        await hoopLegacySeasons.where('universeId').equals(key).delete();
        await hoopLegacyPlayoffGames.where('universeId').equals(key).delete();
        await hoopLegacySeasonSummaries.where('universeId').equals(key).delete();
        await hoopLegacyUniverses.delete(key);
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
    if (row === null || (row.kind !== 'start-career' && row.kind !== 'undrafted-signing')) {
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
    return { kind: row.kind, command: row.input.command, receipt: row.receipt };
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
            !canonicalEquals(storedCommand.input, validated)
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
          input: validated,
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
            !canonicalEquals(storedCommand.input, validated)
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
        assertChoiceCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          regular: true,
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
          committedAtIso: validated.command.committedAtIso,
        });
        const commandRow = hoopLegacyCommandRowSchema.parse({
          saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          kind: 'pregame-choice',
          input: validated,
          receipt,
        });
        await hoopLegacyGameFacts.put(
          hoopLegacyGameFactRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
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
            !canonicalEquals(storedCommand.input, validated)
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
          input: validated,
          receipt,
        });
        await hoopLegacyPlayoffGames.put(
          hoopLegacyPlayoffGameRecordSchema.parse({
            saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
            universeId: validated.command.universeId,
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
            !canonicalEquals(storedCommand.input, validated)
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
          input: validated,
          receipt,
        });
        await hoopLegacyPlayoffGames.bulkPut(
          validated.facts.map((facts) =>
            hoopLegacyPlayoffGameRecordSchema.parse({
              saveSchemaVersion: HOOP_LEGACY_SAVE_SCHEMA_VERSION,
              universeId: validated.command.universeId,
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

  async listPlayoffGames(universeId: string): Promise<HoopLegacyPlayoffGameFacts[]> {
    const key = idSchema.parse(universeId);
    const rows = await this.db.hoopLegacyPlayoffGames.where('universeId').equals(key).toArray();
    return rows
      .map((raw) => parsePlayoffGameRecord(raw).facts)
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
    verifyFactsMatchSchedule(universe, row.facts);
    return row.facts;
  }

  async listGameFacts(universeId: string, offset = 0, limit = 50): Promise<HoopLegacyGameFacts[]> {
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
    if (offset >= universe.nextFixtureIndex) return [];
    const end = Math.min(offset + limit - 1, universe.nextFixtureIndex - 1);
    const rows = await this.db.hoopLegacyGameFacts
      .where('[universeId+scheduleOrder]')
      .between([key, offset], [key, end], true, true)
      .toArray();
    return rows.map((raw) => {
      const row = parseGameFactRecord(raw);
      verifyFactsMatchSchedule(universe, row.facts);
      return row.facts;
    });
  }
}

export function createHoopLegacyUniverseRepository(
  db: HoopRushDatabase,
): DexieHoopLegacyUniverseRepository {
  return new DexieHoopLegacyUniverseRepository(db);
}
