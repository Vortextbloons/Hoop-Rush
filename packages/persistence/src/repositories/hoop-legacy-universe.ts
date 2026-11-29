import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyGameFacts,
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
  hoopLegacyGameFactRecordSchema,
  hoopLegacyUniverseRecordSchema,
  type StoredHoopLegacyCommandRow,
  type StoredHoopLegacyGameFact,
  type StoredHoopLegacyUniverse,
} from '../schemas/hoop-legacy-record.ts';

export type HoopLegacyFixtureCommitResult =
  | { readonly status: 'committed'; readonly receipt: HoopLegacyFixtureCommitReceipt }
  | { readonly status: 'replayed'; readonly receipt: HoopLegacyFixtureCommitReceipt };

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
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands } = this.db;
    const outcome = await this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands],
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
          (await hoopLegacyCommands.where('universeId').equals(validated.universeId).count()) > 0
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
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands } = this.db;
    await this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands],
      async () => {
        await hoopLegacyGameFacts.where('universeId').equals(key).delete();
        await hoopLegacyCommands.where('universeId').equals(key).delete();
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
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands } = this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands],
      async (): Promise<HoopLegacyFixtureCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.commandId,
          parseCommandRow,
        );
        const checkpoint = await getParsedRecord(
          hoopLegacyUniverses,
          validated.universeId,
          parseUniverseRecord,
        );
        if (checkpoint === null) {
          throw corruptSave(`universe ${validated.universeId} does not exist`);
        }
        const universe = checkpoint.universe;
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
