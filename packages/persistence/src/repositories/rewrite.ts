import {
  REWRITE_RUN_SCHEMA_VERSION,
  rewriteRunStateSchema,
  type RewriteFidelityGrade,
  type RewriteRunState,
} from '@hoop-rush/data-contracts';
import {
  rewriteActiveRecordSchema,
  rewriteRunRecordSchema,
  rewriteRunSummarySchema,
  type RewriteRunSummary,
  type StoredRewriteActive,
  type StoredRewriteRun,
} from '../schemas/rewrite-record.ts';
import type { HoopRushDatabase } from './dexie.ts';
import { SaveLoadError } from './save-envelope.ts';
import { assertSaveSchemaVersion, getParsedRecord, parseRecord } from './support.ts';

/**
 * Scenario-derived facts the repository cannot recompute from state alone
 * (it never sees the packaged scenario catalog). The web writer, which owns
 * the scenario, supplies these when it saves; every other summary field is
 * derived from the validated state here so the stored summary cannot drift
 * from the run it describes.
 */
export interface RewriteRunSummaryHint {
  readonly userTeamId?: string;
  readonly regularWins?: number;
  readonly regularLosses?: number;
  readonly grade?: RewriteFidelityGrade | null;
  readonly directiveMet?: boolean | null;
  readonly revisionist?: boolean | null;
  readonly champion?: boolean | null;
}

function corruptSave(message: string): SaveLoadError {
  return new SaveLoadError('corrupt', [message], `Invalid Rewrite save: ${message}`);
}

function unsupportedSave(message: string): SaveLoadError {
  return new SaveLoadError('unsupported', [message], `Invalid Rewrite save: ${message}`);
}

export function buildRewriteRunSummary(
  state: RewriteRunState,
  hint: RewriteRunSummaryHint = {},
): RewriteRunSummary {
  const completed = state.status === 'completed';
  const userTeamId = hint.userTeamId ?? null;
  return rewriteRunSummarySchema.parse({
    runId: state.runId,
    scenarioId: state.scenarioId,
    status: state.status,
    createdAtIso: state.createdAtIso,
    updatedAtIso: state.updatedAtIso,
    completedAtIso: state.completedAtIso,
    completedRegularSlots: state.completedRegularSlots,
    systemId: state.coaching.systemId,
    userTeamId,
    regularWins: hint.regularWins ?? null,
    regularLosses: hint.regularLosses ?? null,
    playoffFinish: state.playoffs.userFinish,
    champion:
      hint.champion ?? (userTeamId === null ? null : state.playoffs.championTeamId === userTeamId),
    grade: completed ? (hint.grade ?? null) : null,
    directiveMet: completed ? (hint.directiveMet ?? null) : null,
    revisionist: completed ? (hint.revisionist ?? null) : null,
  });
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

  private summaryFromRecord(record: StoredRewriteRun): RewriteRunSummary {
    // Stored summaries are validated by the record schema; legacy rows saved
    // before summaries existed derive the identity fields from their state.
    return record.summary ?? buildRewriteRunSummary(record.state);
  }

  private recordForState(state: RewriteRunState, hint?: RewriteRunSummaryHint): StoredRewriteRun {
    const validated = rewriteRunStateSchema.parse(state);
    return rewriteRunRecordSchema.parse({
      saveSchemaVersion: REWRITE_RUN_SCHEMA_VERSION,
      runId: validated.runId,
      updatedAtIso: validated.updatedAtIso,
      summary: buildRewriteRunSummary(validated, hint),
      state: validated,
    });
  }

  private activeRecord(runId: string, summary?: RewriteRunSummary): StoredRewriteActive {
    return rewriteActiveRecordSchema.parse({
      saveSchemaVersion: REWRITE_RUN_SCHEMA_VERSION,
      recordId: 'active',
      runId,
      ...(summary === undefined ? {} : { summary }),
    });
  }

  async loadActiveRunId(): Promise<string | null> {
    const record = await getParsedRecord(this.db.rewriteActive, 'active', (row) =>
      this.parseActiveRecord(row),
    );
    return record?.runId ?? null;
  }

  /**
   * Compact active summary for the home card. Reads only the pointer row when
   * it carries a summary; legacy pointers without one fall back to deriving
   * the summary from the pointed run (read-only — the next save persists it).
   */
  async loadActiveSummary(): Promise<RewriteRunSummary | null> {
    const record = await getParsedRecord(this.db.rewriteActive, 'active', (row) =>
      this.parseActiveRecord(row),
    );
    if (record === null) return null;
    if (record.summary !== undefined) return record.summary;
    const run = await this.loadRun(record.runId);
    return run === null ? null : buildRewriteRunSummary(run);
  }

  private async listRecords(): Promise<StoredRewriteRun[]> {
    const rows = await this.db.rewriteRuns.orderBy('updatedAtIso').reverse().toArray();
    return rows.map((row) => this.parseRunRecord(row));
  }

  /**
   * One read pass over every stored run. Runs saved before summaries existed
   * project the scenario-derived fields from their validated state via
   * `hintFor` (read-only; the next save persists the completed summary), and
   * runs with a stored summary keep it exactly as saved.
   */
  async listRunSummaries(
    hintFor?: (state: RewriteRunState) => RewriteRunSummaryHint,
  ): Promise<RewriteRunSummary[]> {
    const records = await this.listRecords();
    return records.map(
      (record) => record.summary ?? buildRewriteRunSummary(record.state, hintFor?.(record.state)),
    );
  }

  /** Kept for the report route's resume action; missing runs are a no-op. */
  async setActiveRunId(runId: string | null): Promise<void> {
    if (runId === null) {
      await this.db.rewriteActive.delete('active');
      return;
    }
    await this.activateExistingRun(runId);
  }

  /**
   * Points the active pointer at an existing run and returns its freshest
   * stored state, in one transaction. A run deleted before the transaction
   * reads as missing: nothing is written and the caller gets null, so a
   * stale in-memory copy can never resurrect it.
   */
  async activateExistingRun(runId: string): Promise<RewriteRunState | null> {
    let opened: RewriteRunState | null = null;
    await this.db.transaction('rw', this.db.rewriteRuns, this.db.rewriteActive, async () => {
      const row = await this.db.rewriteRuns.get(runId);
      if (row === undefined) return;
      const record = this.parseRunRecord(row, runId);
      opened = record.state;
      await this.db.rewriteActive.put(this.activeRecord(runId, this.summaryFromRecord(record)));
    });
    return opened;
  }

  async saveRun(state: RewriteRunState, hint?: RewriteRunSummaryHint): Promise<void> {
    const record = this.recordForState(state, hint);
    await this.db.transaction('rw', this.db.rewriteRuns, this.db.rewriteActive, async () => {
      await this.db.rewriteRuns.put(record);
      const active = await this.db.rewriteActive.get('active');
      if (active !== undefined && this.parseActiveRecord(active).runId === record.runId) {
        await this.db.rewriteActive.put(this.activeRecord(record.runId, record.summary));
      }
    });
  }

  /** Saves a new run and points the active pointer at it in one transaction. */
  async activateNewRun(state: RewriteRunState, hint?: RewriteRunSummaryHint): Promise<void> {
    const record = this.recordForState(state, hint);
    await this.db.transaction('rw', this.db.rewriteRuns, this.db.rewriteActive, async () => {
      await this.db.rewriteRuns.put(record);
      await this.db.rewriteActive.put(this.activeRecord(record.runId, record.summary));
    });
  }

  async loadRun(runId: string): Promise<RewriteRunState | null> {
    const record = await getParsedRecord(this.db.rewriteRuns, runId, (row) =>
      this.parseRunRecord(row, runId),
    );
    return record?.state ?? null;
  }

  async listRuns(): Promise<RewriteRunState[]> {
    return (await this.listRecords()).map((record) => record.state);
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
