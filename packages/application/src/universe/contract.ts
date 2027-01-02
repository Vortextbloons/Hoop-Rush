import type {
  FranchiseId,
  SeasonKey,
  Seed,
  UniverseEditionArcadeRunState,
  UniverseEditionArcadeSummary,
  UniverseRuleSnapshot,
} from '@hoop-rush/data-contracts';
import { ModeServiceError } from '../runtime/index.ts';

export type UniverseEditionServiceErrorCode =
  | 'no-active-run'
  | 'invalid-command'
  | 'invalid-phase'
  | 'worker'
  | 'storage'
  | 'unsupported-version'
  | 'corrupt-save'
  | 'stale-save'
  | 'conflict'
  | 'cancelled'
  | 'configuration';

export class UniverseEditionServiceError extends ModeServiceError<UniverseEditionServiceErrorCode> {
  constructor(code: UniverseEditionServiceErrorCode, message: string) {
    super(code, message, 'UniverseEditionServiceError');
  }
}

/** Arcade presets this session layer drives (Classic, Sandbox, Havoc). */
export type UniverseArcadePresetId = 'classic' | 'sandbox' | 'havoc';

export type UniverseArcadePrecomputeStatus = 'idle' | 'running' | 'complete' | 'cancelled' | 'error';

export interface UniverseArcadePrecomputeProgress {
  readonly status: UniverseArcadePrecomputeStatus;
  readonly completed: number;
  readonly total: number;
  readonly message?: string;
}

/**
 * Synchronous snapshot for the web presenter. `summary` is always the engine
 * projection derived from `state` (never the repository slot summary), and
 * both are null when no run has been loaded or started.
 */
export interface UniverseArcadeSnapshot {
  readonly state: UniverseEditionArcadeRunState | null;
  readonly summary: UniverseEditionArcadeSummary | null;
  readonly precompute: UniverseArcadePrecomputeProgress;
  readonly error: string | null;
  readonly loading: boolean;
}

export type UniverseArcadeSnapshotListener = (snapshot: UniverseArcadeSnapshot) => void;

/**
 * Everything the session needs to start a run. The session mints `runId`
 * from the id port and freezes `rules` (preset defaults unless a validated
 * snapshot is supplied); the worker owns catalog/profile assets and builds
 * the initial revision-0 state.
 */
export interface UniverseArcadeStartSetup {
  readonly presetId: UniverseArcadePresetId;
  readonly seasonKey: SeasonKey;
  readonly runSeed: Seed;
  readonly userTeamId?: FranchiseId;
  readonly classicVariant?: 'ratings' | 'ball-knowledge';
  readonly name?: string;
  readonly rules?: UniverseRuleSnapshot;
}

/**
 * Structural mirror of the persistence slot summary
 * (`StoredUniverseEditionSummary`). Application cannot depend on
 * persistence, so the repository port returns this shape and the Dexie
 * repository satisfies it structurally.
 */
export interface UniverseEditionSaveSummary {
  readonly runId: string;
  readonly name: string;
  readonly kind: 'franchise' | 'rebuild-rush' | 'classic' | 'sandbox' | 'havoc';
  readonly presetId: 'franchise' | 'rebuild-rush' | 'classic' | 'sandbox' | 'havoc';
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
  readonly revision: number;
  readonly checkpoint: 'draft' | 'preseason' | 'regular-season' | 'playoffs' | 'complete';
  readonly statusLabel?: string;
  readonly seasonKey?: SeasonKey;
  readonly userTeamId?: FranchiseId;
  readonly teamDisplayName?: string;
  readonly scenarioId?: string;
  readonly headline?: string;
  readonly userRecord?: { readonly wins: number; readonly losses: number };
  readonly cpuPrecomputeDigest?: string;
  readonly revealedThroughRound?: number;
  readonly revealedThroughPlayoffRound?: number;
  readonly havocComparisonStatus?: 'not-started' | 'complete' | 'unavailable';
  readonly rulesDigest: string;
  readonly stateDigest: string;
  readonly completedAtIso?: string;
}
