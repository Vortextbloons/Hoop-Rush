import {
  REWRITE_RUN_SCHEMA_VERSION,
  rewriteRunStateSchema,
  type RewriteRunState,
} from '@hoop-rush/data-contracts';
import {
  rewriteActiveRecordSchema,
  rewriteRunRecordSchema,
  type StoredRewriteActive,
  type StoredRewriteRun,
} from '../schemas/rewrite-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import { SaveLoadError } from './save-envelope.ts';
import { assertSaveSchemaVersion, getParsedRecord, parseRecord } from './support.ts';

function corruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Rewrite save: ${message}`);
}

function unsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Invalid Rewrite save: ${message}`);
}

export class DexieRewriteRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  private parseRunRecord(row: unknown, expectedRunId?: string): StoredRewriteRun {
    assertSaveSchemaVersion(row, REWRITE_RUN_SCHEMA_VERSION, unsupportedSave);
    const parsed = parseRecord(rewriteRunRecordSchema, row, 'rewrite run', corruptSave);
    if (expectedRunId !== undefined && parsed.runId !== expectedRunId) {
      throw corruptSave('rewrite run key mismatch');
    }
    return parsed;
  }

  private parseActiveRecord(row: unknown): StoredRewriteActive {
    assertSaveSchemaVersion(row, REWRITE_RUN_SCHEMA_VERSION, unsupportedSave);
    return parseRecord(rewriteActiveRecordSchema, row, 'rewrite active run', corruptSave);
  }

  async loadActiveRunId(): Promise<string | null> {
    const record = await getParsedRecord(this.db.rewriteActive, 'active', (row) =>
      this.parseActiveRecord(row),
    );
    return record?.runId ?? null;
  }

  async setActiveRunId(runId: string | null): Promise<void> {
    if (runId === null) {
      await this.db.rewriteActive.delete('active');
      return;
    }
    const validated = rewriteActiveRecordSchema.parse({
      saveSchemaVersion: REWRITE_RUN_SCHEMA_VERSION,
      recordId: 'active',
      runId,
    });
    await this.db.rewriteActive.put(validated);
  }

  async saveRun(state: RewriteRunState): Promise<void> {
    const validated = rewriteRunStateSchema.parse(state);
    const record = rewriteRunRecordSchema.parse({
      saveSchemaVersion: REWRITE_RUN_SCHEMA_VERSION,
      runId: validated.runId,
      updatedAtIso: validated.updatedAtIso,
      state: validated,
    });
    await this.db.rewriteRuns.put(record);
  }

  async loadRun(runId: string): Promise<RewriteRunState | null> {
    const record = await getParsedRecord(this.db.rewriteRuns, runId, (row) =>
      this.parseRunRecord(row, runId),
    );
    return record?.state ?? null;
  }

  async listRuns(): Promise<RewriteRunState[]> {
    const rows = await this.db.rewriteRuns.orderBy('updatedAtIso').reverse().toArray();
    return rows
      .map((row) => this.parseRunRecord(row))
      .sort((left, right) =>
        left.updatedAtIso < right.updatedAtIso
          ? 1
          : left.updatedAtIso > right.updatedAtIso
            ? -1
            : 0,
      )
      .map((record) => record.state);
  }

  async deleteRun(runId: string): Promise<void> {
    await this.db.transaction('rw', this.db.rewriteRuns, this.db.rewriteActive, async () => {
      await this.db.rewriteRuns.delete(runId);
      const active = await this.db.rewriteActive.get('active');
      if (active !== undefined && this.parseActiveRecord(active).runId === runId) {
        await this.db.rewriteActive.delete('active');
      }
    });
  }
}

export function createRewriteRepository(db: HoopRushDatabase): DexieRewriteRepository {
  return new DexieRewriteRepository(db);
}
