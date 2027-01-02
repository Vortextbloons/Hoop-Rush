import { z } from 'zod';
import {
  UNIVERSE_CPU_PRECOMPUTE_VERSION,
  UNIVERSE_CPU_REGULAR_SEASON_GAMES,
  UNIVERSE_EDITION_SCHEMA_VERSION,
  UNIVERSE_STATE_SCHEMA_VERSION,
  canonicalJson,
  eraSimulationProfileSchema,
  franchiseIdSchema,
  hotSeatFrozenOutcomeSchema,
  hotSeatGradeSchema,
  idSchema,
  rebuildRushPersonalRecordSchema,
  seasonDigestHex,
  seasonKeySchema,
  seedSchema,
  universeDigestSchema,
  universeEditionArcadeDraftSchema,
  universeEditionHavocComparisonSchema,
  universeEditionHavocComparisonStatusSchema,
  universeLeagueLockSchema,
  universeGameResultSchema,
  universeRuleSnapshotSchema,
  universeScenarioIdSchema,
  universeStateSchema,
  type RebuildRushPersonalRecord,
  type UniverseScenarioId,
} from '@hoop-rush/data-contracts';

/** Fresh New-edition Universe database. Never the legacy `hoop-rush-saves-v3`. */
export const UNIVERSE_EDITION_DATABASE_NAME = 'hoop-rush-universe-v1';

export const universeEditionSaveSchemaVersionSchema = z.literal(UNIVERSE_EDITION_SCHEMA_VERSION);

const digest = universeDigestSchema;
const isoDateTime = z.string().min(1).max(64);
const nonnegativeInt = z.number().int().nonnegative();

/**
 * Deterministic 64-hex digest over canonical JSON. `seasonDigestHex` alone is
 * 32 hex, so two differently prefixed passes are concatenated to match the
 * 64-hex digest schemas used across the Universe edition contracts.
 */
export function universeEditionDigest(value: unknown): string {
  const material = canonicalJson(value);
  return seasonDigestHex(`universe-edition:a:${material}`) + seasonDigestHex(`universe-edition:b:${material}`);
}

/** Display name for a saved run slot. */
export const universeSlotNameSchema = z.string().trim().min(1).max(64);

const scenarioIdString = z.string().min(1).max(64);

export const universeBestRecordSchema = z
  .object({
    grade: hotSeatGradeSchema,
    score: z.number().min(0).max(100),
    runId: scenarioIdString,
    frozenOutcome: hotSeatFrozenOutcomeSchema,
  })
  .superRefine((best, context) => {
    if (best.frozenOutcome.reportCard.grade !== best.grade) {
      context.addIssue({ code: 'custom', path: ['grade'], message: 'stored hot seat best grade must match the frozen report card grade' });
    }
    if (best.frozenOutcome.reportCard.score !== best.score) {
      context.addIssue({ code: 'custom', path: ['score'], message: 'stored hot seat best score must match the frozen report card score' });
    }
  });
export type UniverseBestRecord = z.infer<typeof universeBestRecordSchema>;

export const universeFinalRecordSchema = z.object({
  runId: scenarioIdString,
  frozenOutcome: hotSeatFrozenOutcomeSchema,
  capturedAtIso: isoDateTime,
});
export type HotSeatFinalRecord = z.infer<typeof universeFinalRecordSchema>;

/**
 * Per-scenario durable record kept outside the run slots so a final report
 * and the best grade survive discarding a finished run, replaying the
 * scenario, and ungraded continued play.
 */
export const hotSeatScenarioRecordSchema = z
  .object({
    saveSchemaVersion: z.literal(UNIVERSE_STATE_SCHEMA_VERSION),
    scenarioId: universeScenarioIdSchema,
    best: universeBestRecordSchema.nullable(),
    final: universeFinalRecordSchema.nullable(),
    /** Rebuild Rush personal records; absent on legacy Hot Seat scenario rows. */
    rebuildRush: rebuildRushPersonalRecordSchema.optional(),
    updatedAtIso: isoDateTime,
  })
  .superRefine((record, context) => {
    // A best from an earlier run legitimately outscores a later final; only a
    // best attached to the final run itself must agree with that final.
    if (
      record.best !== null &&
      record.final !== null &&
      record.best.runId === record.final.runId &&
      record.best.score !== record.final.frozenOutcome.reportCard.score
    ) {
      context.addIssue({
        code: 'custom',
        path: ['best', 'score'],
        message: 'stored hot seat best must agree with the final of the same run',
      });
    }
  });
export type StoredHotSeatScenarioRecord = z.infer<typeof hotSeatScenarioRecordSchema>;

export const universeEditionSaveKindSchema = z.enum(['franchise', 'rebuild-rush', 'classic', 'sandbox', 'havoc']);
export type UniverseEditionSaveKind = z.infer<typeof universeEditionSaveKindSchema>;

/** Kinds this build can actually read and write. */
export const UNIVERSE_EDITION_SUPPORTED_SAVE_KINDS: readonly UniverseEditionSaveKind[] = [
  'franchise',
  'rebuild-rush',
  'classic',
  'sandbox',
  'havoc',
];

export const universeEditionActiveScopeSchema = z.enum(['full-roster', 'classic', 'sandbox', 'havoc']);
export type UniverseEditionActiveScope = z.infer<typeof universeEditionActiveScopeSchema>;

export function universeEditionScopeOfKind(kind: UniverseEditionSaveKind): UniverseEditionActiveScope {
  return kind === 'franchise' || kind === 'rebuild-rush' ? 'full-roster' : kind;
}

export function universeEditionActiveRecordId(scope: UniverseEditionActiveScope): string {
  return `active:${scope}`;
}

export const universeEditionCheckpointSchema = z.enum(['draft', 'preseason', 'regular-season', 'playoffs', 'complete']);
export type UniverseEditionCheckpoint = z.infer<typeof universeEditionCheckpointSchema>;

/** CPU header kept on the stripped arcade state; the 1148 games live in league-game rows. */
export const universeEditionCpuPrecomputeHeaderSchema = z
  .object({
    version: z.literal(UNIVERSE_CPU_PRECOMPUTE_VERSION),
    rulesVersion: z.string().min(1).max(64),
    rulesDigest: digest,
    scheduleDigest: digest,
    engineVersion: z.string().min(1).max(64),
    dataVersion: z.string().min(1).max(64),
    profileVersion: z.string().min(1).max(64),
    digest,
    gameCount: z.number().int().min(0).max(2000),
  })
  .strict();
export type UniverseEditionCpuPrecomputeHeader = z.infer<typeof universeEditionCpuPrecomputeHeaderSchema>;

/**
 * Havoc comparison state at rest: `baselineUserResults` are stripped into
 * `leagueGames` rows under the `havoc-baseline` scope (see the row schema),
 * leaving the comparison status/summary and the baseline count here.
 */
export const universeEditionArcadeStrippedHavocStateSchema = z
  .object({
    comparisonStatus: universeEditionHavocComparisonStatusSchema,
    baselineUserResultsCount: z.number().int().min(0).max(82),
    comparison: universeEditionHavocComparisonSchema.nullable(),
  })
  .strict()
  .superRefine((havoc, ctx) => {
    const fail = (path: readonly PropertyKey[], message: string): void => {
      ctx.addIssue({ code: 'custom', path: [...path], message });
    };
    if (havoc.comparisonStatus === 'complete') {
      if (havoc.baselineUserResultsCount !== 82) {
        fail(['baselineUserResultsCount'], 'completed comparisons require 82 baseline user results');
      }
      if (havoc.comparison === null) fail(['comparison'], 'completed comparisons require a comparison summary');
    } else {
      if (havoc.baselineUserResultsCount !== 0) {
        fail(['baselineUserResultsCount'], 'incomplete comparisons cannot store baseline results');
      }
      if (havoc.comparison !== null) fail(['comparison'], 'incomplete comparisons cannot carry a comparison summary');
    }
  });
export type UniverseEditionArcadeStrippedHavocState = z.infer<typeof universeEditionArcadeStrippedHavocStateSchema>;

/**
 * Arcade run state at rest: identical to `UniverseEditionArcadeRunState`
 * except `cpuPrecompute.games`, `userResults`, and `playoffResults` are
 * stripped into `leagueGames` rows and replaced here by counts (the Havoc
 * `baselineUserResults` array likewise, via `havoc.baselineUserResultsCount`).
 * Loading rehydrates the full state and re-validates the full contract schema.
 */
export const universeEditionArcadeStrippedStateSchema = z
  .object({
    schemaVersion: z.literal(1),
    runId: idSchema,
    revision: nonnegativeInt,
    presetId: z.enum(['classic', 'sandbox', 'havoc']),
    runSeed: seedSchema,
    seasonKey: seasonKeySchema,
    dataVersion: z.string().min(1).max(64),
    userTeamId: franchiseIdSchema,
    rules: universeRuleSnapshotSchema,
    profile: eraSimulationProfileSchema,
    phase: z.enum(['draft', 'regular-season', 'playoffs', 'complete']),
    draft: universeEditionArcadeDraftSchema,
    league: universeLeagueLockSchema.nullable(),
    cpuPrecompute: universeEditionCpuPrecomputeHeaderSchema.nullable(),
    userResultsCount: z.number().int().min(0).max(82),
    revealedThroughRound: z.number().int().min(0).max(82),
    playoffResultsCount: z.number().int().min(0).max(120),
    revealedThroughPlayoffRound: z.number().int().min(0).max(4),
    havoc: universeEditionArcadeStrippedHavocStateSchema.optional(),
  })
  .strict()
  .superRefine((state, ctx) => {
    if (state.draft.kind !== state.presetId) {
      ctx.addIssue({ code: 'custom', path: ['draft'], message: 'stripped draft kind must match the run preset' });
    }
    if (state.presetId === 'havoc') {
      if (state.havoc === undefined) {
        ctx.addIssue({ code: 'custom', path: ['havoc'], message: 'havoc runs require havoc comparison state' });
      } else if (state.havoc.comparisonStatus === 'complete' && state.revealedThroughRound !== 82) {
        ctx.addIssue({
          code: 'custom',
          path: ['havoc', 'comparisonStatus'],
          message: 'havoc comparison requires a completed regular season',
        });
      }
    } else if (state.havoc !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['havoc'], message: 'classic and sandbox runs cannot carry havoc comparison state' });
    }
    if (state.cpuPrecompute !== null) {
      if (state.cpuPrecompute.rulesDigest !== state.rules.digest) {
        ctx.addIssue({
          code: 'custom',
          path: ['cpuPrecompute', 'rulesDigest'],
          message: 'CPU precompute rules digest must match the run rules',
        });
      }
      if (state.cpuPrecompute.profileVersion !== state.profile.profileVersion) {
        ctx.addIssue({
          code: 'custom',
          path: ['cpuPrecompute', 'profileVersion'],
          message: 'CPU precompute profile version must match the run profile',
        });
      }
    }
    if (state.phase === 'draft') {
      if (state.league !== null) {
        ctx.addIssue({ code: 'custom', path: ['league'], message: 'draft-phase runs cannot carry a locked league' });
      }
      // CPU precompute may attach during drafting (before lock); the header
      // alone is kept here and the games live in league-game rows. Recorded
      // user/playoff results and revealed rounds still cannot exist yet.
      if (state.cpuPrecompute !== null && state.cpuPrecompute.gameCount > UNIVERSE_CPU_REGULAR_SEASON_GAMES) {
        ctx.addIssue({
          code: 'custom',
          path: ['cpuPrecompute', 'gameCount'],
          message: `draft-phase CPU precompute gameCount cannot exceed ${String(UNIVERSE_CPU_REGULAR_SEASON_GAMES)}`,
        });
      }
      if (state.userResultsCount !== 0) {
        ctx.addIssue({ code: 'custom', path: ['userResultsCount'], message: 'draft-phase runs cannot carry recorded user games' });
      }
      if (state.playoffResultsCount !== 0) {
        ctx.addIssue({ code: 'custom', path: ['playoffResultsCount'], message: 'draft-phase runs cannot carry recorded playoff games' });
      }
      if (state.revealedThroughRound !== 0) {
        ctx.addIssue({ code: 'custom', path: ['revealedThroughRound'], message: 'draft-phase runs cannot reveal regular-season games' });
      }
      if (state.revealedThroughPlayoffRound !== 0) {
        ctx.addIssue({ code: 'custom', path: ['revealedThroughPlayoffRound'], message: 'draft-phase runs cannot reveal playoff games' });
      }
      return;
    }
    if (state.league === null) {
      ctx.addIssue({ code: 'custom', path: ['league'], message: 'post-draft runs require a locked league' });
    }
    if (state.cpuPrecompute === null) {
      ctx.addIssue({ code: 'custom', path: ['cpuPrecompute'], message: 'post-draft runs require CPU precompute header' });
    }
    if (state.userResultsCount !== state.revealedThroughRound) {
      ctx.addIssue({ code: 'custom', path: ['userResultsCount'], message: 'stored user result count must cover every revealed round' });
    }
  });
export type UniverseEditionArcadeStrippedState = z.infer<typeof universeEditionArcadeStrippedStateSchema>;

export const universeEditionFullRosterPayloadSchema = z
  .object({
    mode: z.literal('full-roster'),
    presetId: z.enum(['franchise', 'rebuild-rush']),
    rules: universeRuleSnapshotSchema,
    state: universeStateSchema,
  })
  .strict();
export type UniverseEditionFullRosterPayload = z.infer<typeof universeEditionFullRosterPayloadSchema>;

export const universeEditionArcadePayloadSchema = z
  .object({ mode: z.literal('arcade'), state: universeEditionArcadeStrippedStateSchema })
  .strict();
export type UniverseEditionArcadePayload = z.infer<typeof universeEditionArcadePayloadSchema>;

export const universeEditionRunPayloadSchema = z.discriminatedUnion('mode', [
  universeEditionFullRosterPayloadSchema,
  universeEditionArcadePayloadSchema,
]);
export type UniverseEditionRunPayload = z.infer<typeof universeEditionRunPayloadSchema>;

/** Generic stored run envelope for every New-edition mode. Validated on read and write. */
export const universeEditionRunRecordSchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    edition: z.literal('universe'),
    kind: universeEditionSaveKindSchema,
    runId: idSchema,
    name: universeSlotNameSchema,
    presetId: universeEditionSaveKindSchema,
    createdAtIso: isoDateTime,
    updatedAtIso: isoDateTime,
    revision: nonnegativeInt,
    stateDigest: digest,
    rulesDigest: digest,
    rulesVersion: z.string().min(1).max(64),
    payload: universeEditionRunPayloadSchema,
  })
  .strict()
  .superRefine((record, ctx) => {
    const fail = (path: readonly PropertyKey[], message: string): void => {
      ctx.addIssue({ code: 'custom', path: [...path], message });
    };
    if (record.kind !== record.presetId) {
      fail(['presetId'], 'stored presetId must match the save kind');
    }
    if (record.payload.mode === 'full-roster') {
      if (record.kind !== 'franchise' && record.kind !== 'rebuild-rush') {
        fail(['kind'], 'full-roster payload requires a franchise or rebuild-rush kind');
      }
      if (record.payload.presetId !== record.kind) {
        fail(['payload', 'presetId'], 'full-roster payload preset must match the save kind');
      }
      const challenge = record.payload.state.challenge;
      const rebuild = record.kind === 'rebuild-rush';
      if (rebuild !== (challenge !== undefined)) {
        fail(
          ['payload', 'state', 'challenge'],
          rebuild ? 'rebuild-rush saves require a challenge scenario in state' : 'only rebuild-rush saves may carry a challenge scenario',
        );
      }
      if (record.payload.rules.rules.roster.mode !== 'full-roster') {
        fail(['payload', 'rules'], 'full-roster payload rules must use full-roster roster mode');
      }
      if (record.payload.rules.digest !== record.rulesDigest || record.payload.rules.version !== record.rulesVersion) {
        fail(['rulesDigest'], 'envelope rules digest/version must match the payload rules snapshot');
      }
      if (record.payload.state.runId !== record.runId) {
        fail(['payload', 'state', 'runId'], 'payload state runId must match the record runId');
      }
      if (record.payload.state.updatedAtIso !== record.updatedAtIso) {
        fail(['updatedAtIso'], 'record timestamp must match the payload state timestamp');
      }
      if (record.payload.state.revision !== record.revision) {
        fail(['revision'], 'record revision must match the payload state revision');
      }
    } else {
      if (record.kind !== 'classic' && record.kind !== 'sandbox' && record.kind !== 'havoc') {
        fail(['kind'], 'arcade payload requires a classic, sandbox, or havoc kind');
      }
      const stripped = record.payload.state;
      if (stripped.presetId !== record.kind) {
        fail(['payload', 'state', 'presetId'], 'arcade payload preset must match the save kind');
      }
      if (stripped.runId !== record.runId) {
        fail(['payload', 'state', 'runId'], 'payload state runId must match the record runId');
      }
      if (stripped.revision !== record.revision) {
        fail(['revision'], 'record revision must match the payload state revision');
      }
      if (stripped.rules.digest !== record.rulesDigest || stripped.rules.version !== record.rulesVersion) {
        fail(['rulesDigest'], 'envelope rules digest/version must match the payload rules snapshot');
      }
    }
  });
export type StoredUniverseEditionRun = z.infer<typeof universeEditionRunRecordSchema>;

/**
 * Lightweight slot summary. Listing the save shelf reads only these rows, so
 * a corrupt full payload can never hide healthy slots.
 */
export const universeEditionSlotSummarySchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    runId: idSchema,
    name: universeSlotNameSchema,
    kind: universeEditionSaveKindSchema,
    presetId: universeEditionSaveKindSchema,
    createdAtIso: isoDateTime,
    updatedAtIso: isoDateTime,
    revision: nonnegativeInt,
    checkpoint: universeEditionCheckpointSchema,
    statusLabel: z.string().min(1).max(64).optional(),
    seasonKey: seasonKeySchema.optional(),
    userTeamId: franchiseIdSchema.optional(),
    teamDisplayName: z.string().min(1).max(96).optional(),
    scenarioId: z.string().min(1).max(64).optional(),
    headline: z.string().min(1).max(160).optional(),
    userRecord: z.object({ wins: nonnegativeInt, losses: nonnegativeInt }).strict().optional(),
    cpuPrecomputeDigest: digest.optional(),
    revealedThroughRound: z.number().int().min(0).max(82).optional(),
    revealedThroughPlayoffRound: z.number().int().min(0).max(4).optional(),
    havocComparisonStatus: universeEditionHavocComparisonStatusSchema.optional(),
    rulesDigest: digest,
    stateDigest: digest,
    completedAtIso: isoDateTime.optional(),
  })
  .strict();
export type StoredUniverseEditionSummary = z.infer<typeof universeEditionSlotSummarySchema>;
export type UniverseEditionSlotSummary = StoredUniverseEditionSummary;

export const universeEditionLeagueGameScopeSchema = z.enum(['cpu', 'user', 'playoff', 'havoc-baseline']);
export type UniverseEditionLeagueGameScope = z.infer<typeof universeEditionLeagueGameScopeSchema>;

export function universeEditionScopeOfGame(result: { phase: 'regular' | 'playoff'; isUserGame: boolean }): UniverseEditionLeagueGameScope {
  if (result.phase === 'playoff') return 'playoff';
  return result.isUserGame ? 'user' : 'cpu';
}

/**
 * Storage id written into a league-game row's `gameId` (half of the Dexie
 * `[runId+gameId]` primary key). Havoc baseline results deliberately share
 * the mutated user game's `gameId` (same schedule/seed), so baseline rows
 * carry an `hb-` prefix to keep both rows addressable; `result.gameId`
 * everywhere else stays canonical.
 */
export const UNIVERSE_EDITION_HAVOC_BASELINE_GAME_ID_PREFIX = 'hb-';

export function universeEditionLeagueGameStorageIdOf(scope: UniverseEditionLeagueGameScope, gameId: string): string {
  return scope === 'havoc-baseline' ? `${UNIVERSE_EDITION_HAVOC_BASELINE_GAME_ID_PREFIX}${gameId}` : gameId;
}

/** One game result row, keyed `[runId+gameId]` in the fresh database. */
export const universeEditionLeagueGameRowSchema = z
  .object({
    runId: idSchema,
    gameId: z.string().min(1).max(80),
    scope: universeEditionLeagueGameScopeSchema,
    phase: z.enum(['regular', 'playoff']),
    round: z.number().int().min(1).max(82),
    slot: z.number().int().min(1).max(82),
    isUserGame: z.boolean(),
    resultDigest: digest,
    result: universeGameResultSchema,
  })
  .strict()
  .superRefine((row, ctx) => {
    const fail = (path: readonly PropertyKey[], message: string): void => {
      ctx.addIssue({ code: 'custom', path: [...path], message });
    };
    if (universeEditionLeagueGameStorageIdOf(row.scope, row.result.gameId) !== row.gameId) {
      fail(['gameId'], 'league game row gameId must be the storage id of its result (hb- prefixed for havoc-baseline rows)');
    }
    if (row.result.phase !== row.phase) fail(['phase'], 'league game row phase must match its result');
    if (row.result.round !== row.round) fail(['round'], 'league game row round must match its result');
    if (row.result.slot !== row.slot) fail(['slot'], 'league game row slot must match its result');
    if (row.result.isUserGame !== row.isUserGame) {
      fail(['isUserGame'], 'league game row user flag must match its result');
    }
    if (row.result.resultDigest !== row.resultDigest) {
      fail(['resultDigest'], 'league game row digest must match its result');
    }
    if (row.scope === 'havoc-baseline') {
      if (row.result.phase !== 'regular' || !row.result.isUserGame) {
        fail(['scope'], 'havoc-baseline rows must be regular-season user games');
      }
    } else if (universeEditionScopeOfGame(row.result) !== row.scope) {
      fail(['scope'], 'league game row scope must match its result phase and user flag');
    }
  });
export type StoredUniverseEditionLeagueGame = z.infer<typeof universeEditionLeagueGameRowSchema>;

export const universeEditionCommandRowSchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    commandId: idSchema,
    runId: idSchema,
    commandType: z.string().min(1).max(64),
    expectedRevision: nonnegativeInt,
    payloadDigest: digest,
    resultJson: z.unknown(),
    createdAtIso: isoDateTime,
  })
  .strict();
export type StoredUniverseEditionCommand = z.infer<typeof universeEditionCommandRowSchema>;

export const universeEditionHistoryRowSchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    runId: idSchema,
    kind: universeEditionSaveKindSchema,
    presetId: universeEditionSaveKindSchema,
    name: universeSlotNameSchema,
    completedAtIso: isoDateTime,
    checkpoint: z.literal('complete'),
    revision: nonnegativeInt,
    seasonKey: seasonKeySchema.optional(),
    userTeamId: franchiseIdSchema.optional(),
    teamDisplayName: z.string().min(1).max(96).optional(),
    scenarioId: z.string().min(1).max(64).optional(),
    headline: z.string().min(1).max(160).optional(),
    userRecord: z.object({ wins: nonnegativeInt, losses: nonnegativeInt }).strict().optional(),
    havocComparisonStatus: universeEditionHavocComparisonStatusSchema.optional(),
    rulesDigest: digest,
    stateDigest: digest,
  })
  .strict();
export type StoredUniverseEditionHistory = z.infer<typeof universeEditionHistoryRowSchema>;

export const universeEditionActiveRowSchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    recordId: z.string().min(1).max(64),
    scope: universeEditionActiveScopeSchema,
    runId: idSchema,
    updatedAtIso: isoDateTime,
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.recordId !== universeEditionActiveRecordId(row.scope)) {
      ctx.addIssue({ code: 'custom', path: ['recordId'], message: 'active record id must be active:<scope>' });
    }
  });
export type StoredUniverseEditionActive = z.infer<typeof universeEditionActiveRowSchema>;

/** Durable scenario record kept outside run slots, so it survives slot deletion. */
export const universeEditionRecordRowSchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    recordKey: z.string().min(1).max(128),
    scenarioId: universeScenarioIdSchema,
    record: hotSeatScenarioRecordSchema,
    updatedAtIso: isoDateTime,
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.record.scenarioId !== row.scenarioId) {
      ctx.addIssue({ code: 'custom', path: ['scenarioId'], message: 'record row scenario must match its payload' });
    }
    if (row.record.updatedAtIso !== row.updatedAtIso) {
      ctx.addIssue({ code: 'custom', path: ['updatedAtIso'], message: 'record row timestamp must match its payload' });
    }
  });
export type StoredUniverseEditionRecordRow = z.infer<typeof universeEditionRecordRowSchema>;

/** Domain view of a scenario record (the storage envelopes are stripped). */
export interface UniverseEditionScenarioRecordView {
  readonly scenarioId: UniverseScenarioId;
  readonly best: UniverseBestRecord | null;
  readonly final: HotSeatFinalRecord | null;
  readonly rebuildRush?: RebuildRushPersonalRecord;
  readonly updatedAtIso: string;
}

export function universeEditionScenarioRecordKey(scenarioId: UniverseScenarioId): string {
  return `scenario:${scenarioId}`;
}

export function universeEditionScenarioRecordViewOf(record: StoredHotSeatScenarioRecord): UniverseEditionScenarioRecordView {
  return {
    scenarioId: record.scenarioId,
    best: record.best,
    final: record.final,
    ...(record.rebuildRush === undefined ? {} : { rebuildRush: record.rebuildRush }),
    updatedAtIso: record.updatedAtIso,
  };
}

export const UNIVERSE_EDITION_PROFILE_ID = 'default';

export const universeEditionProfileSchema = z
  .object({
    saveSchemaVersion: universeEditionSaveSchemaVersionSchema,
    id: z.string().min(1).max(64),
    displayName: z.string().trim().min(1).max(64),
    createdAtIso: isoDateTime,
    updatedAtIso: isoDateTime,
  })
  .strict();
export type StoredUniverseEditionProfile = z.infer<typeof universeEditionProfileSchema>;
export type UniverseEditionProfile = StoredUniverseEditionProfile;
