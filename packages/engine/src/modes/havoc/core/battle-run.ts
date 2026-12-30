import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
} from '@hoop-rush/data-contracts';
import {
  HAVOC_MUTATION_CATALOG_VERSION,
  HAVOC_RULES_VERSION,
  HAVOC_SCHEMA_VERSION,
} from '@hoop-rush/data-contracts';
import type { ApronRuntimeHooks } from '../../../sim/apron-runtime.ts';
import type { EngineContext } from '../../../sim/kernel.ts';
import type { HavocBattleAuditFacts } from './battle-audit.ts';
import { havocBattleGameInputDigest } from './battle-digests.ts';
import type { HavocBattleLedger } from './battle-ledger.ts';
import { HavocBattleWasmSimulation } from './battle-wasm.ts';

/**
 * Shared seeded-run construction for the unaudited (`battle-game.ts`) and
 * audited (`battle-game-audited.ts`) entrypoints. This module deliberately
 * has no semantic-audit import of its own beyond the facts *type*, so the
 * production solo path never pulls in `battle-audit-semantic.ts`.
 */

export interface HavocBattleOptions {
  readonly apron?: ApronRuntimeHooks;
}

export interface HavocBattleRun {
  readonly result: HavocBattleResult;
  readonly tape: HavocBattleTape;
  /** Facts the simulation already established; the audit reuses them. */
  readonly auditFacts: HavocBattleAuditFacts;
}

export interface HavocBattleCompactRun {
  readonly result: HavocBattleResult;
  readonly ledger: HavocBattleLedger;
  /** Facts the simulation already established; the audit reuses them. */
  readonly auditFacts: HavocBattleAuditFacts;
}

function runBattle(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions,
): { raw: ReturnType<HavocBattleWasmSimulation['run']>; inputDigest: string } {
  const apron = options.apron?.battleApronStates?.() ?? [];
  const simulation = new HavocBattleWasmSimulation(input, context, apron);
  try {
    return { raw: simulation.run(), inputDigest: havocBattleGameInputDigest(input) };
  } finally {
    options.apron?.completeBattle?.();
  }
}

function runBattleLedger(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions,
): { raw: ReturnType<HavocBattleWasmSimulation['runWithLedger']>; inputDigest: string } {
  const apron = options.apron?.battleApronStates?.() ?? [];
  const simulation = new HavocBattleWasmSimulation(input, context, apron);
  try {
    return { raw: simulation.runWithLedger(), inputDigest: havocBattleGameInputDigest(input) };
  } finally {
    options.apron?.completeBattle?.();
  }
}

function battleResultOf(
  input: HavocBattleInput,
  raw: Pick<
    ReturnType<HavocBattleWasmSimulation['run']>,
    'home' | 'away' | 'overtimePeriods' | 'rollups' | 'highlights'
  >,
  inputDigest: string,
  context: EngineContext,
): HavocBattleResult {
  // Engine-constructed from already-validated kernel output: building the
  // typed literal directly is byte-identical to the former redundant
  // `havocBattleResultSchema.parse(...)` and avoids re-validating it.
  return {
    schemaVersion: HAVOC_SCHEMA_VERSION,
    gameNumber: input.gameNumber,
    variant: input.variant,
    seed: input.seed,
    engineVersion: context.engineVersion,
    rulesVersion: HAVOC_RULES_VERSION,
    mutationCatalogVersion: HAVOC_MUTATION_CATALOG_VERSION,
    profileVersion: input.profile.profileVersion,
    dataVersion: input.versionSet.dataVersion,
    home: raw.home,
    away: raw.away,
    winner: raw.home.points > raw.away.points ? 'home' : 'away',
    overtimePeriods: raw.overtimePeriods,
    inputDigest,
    rollups: raw.rollups,
    highlights: raw.highlights,
  };
}

export function buildRun(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions,
): HavocBattleRun {
  const { raw, inputDigest } = runBattle(input, context, options);
  const result = battleResultOf(input, raw, inputDigest, context);
  const tape: HavocBattleTape = {
    schemaVersion: HAVOC_SCHEMA_VERSION,
    gameNumber: input.gameNumber,
    variant: input.variant,
    seed: input.seed,
    events: raw.events,
    scoring: raw.scoring,
  };
  return {
    result,
    tape,
    auditFacts: { inputDigest: result.inputDigest, resultValidated: true },
  };
}

export function buildCompactRun(
  input: HavocBattleInput,
  context: EngineContext,
  options: HavocBattleOptions,
): HavocBattleCompactRun {
  const { raw, inputDigest } = runBattleLedger(input, context, options);
  const result = battleResultOf(input, raw, inputDigest, context);
  return {
    result,
    ledger: raw.ledger,
    auditFacts: { inputDigest: result.inputDigest, resultValidated: true },
  };
}
