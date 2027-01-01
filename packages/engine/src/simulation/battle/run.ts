import type { HavocBattleInput, HavocBattleResult, HavocBattleTape } from '@hoop-rush/data-contracts';
import { HAVOC_MUTATION_CATALOG_VERSION, HAVOC_RULES_VERSION, HAVOC_SCHEMA_VERSION } from '@hoop-rush/data-contracts';
import type { ApronRuntimeHooks } from '../../sim/apron-runtime.ts';
import type { EngineContext } from '../../sim/kernel.ts';
import type { HavocBattleAuditFacts } from './audit.ts';
import { battleGameInputDigest } from './digests.ts';
import type { HavocBattleLedger } from './ledger.ts';
import { HavocBattleWasmSimulation } from './wasm.ts';

export interface BattleOptions {
  readonly apron?: ApronRuntimeHooks;
}

export interface HavocBattleRun {
  readonly result: HavocBattleResult;
  readonly tape: HavocBattleTape;
  readonly auditFacts: HavocBattleAuditFacts;
}

export interface HavocBattleCompactRun {
  readonly result: HavocBattleResult;
  readonly ledger: HavocBattleLedger;
  readonly auditFacts: HavocBattleAuditFacts;
}

function runBattle(
  input: HavocBattleInput,
  context: EngineContext,
  options: BattleOptions,
): { raw: ReturnType<HavocBattleWasmSimulation['run']>; inputDigest: string } {
  const apron = options.apron?.battleApronStates?.() ?? [];
  const simulation = new HavocBattleWasmSimulation(input, context, apron);
  try {
    return { raw: simulation.run(), inputDigest: battleGameInputDigest(input) };
  } finally {
    options.apron?.completeBattle?.();
  }
}

function runBattleLedger(
  input: HavocBattleInput,
  context: EngineContext,
  options: BattleOptions,
): { raw: ReturnType<HavocBattleWasmSimulation['runWithLedger']>; inputDigest: string } {
  const apron = options.apron?.battleApronStates?.() ?? [];
  const simulation = new HavocBattleWasmSimulation(input, context, apron);
  try {
    return { raw: simulation.runWithLedger(), inputDigest: battleGameInputDigest(input) };
  } finally {
    options.apron?.completeBattle?.();
  }
}

function battleResultOf(
  input: HavocBattleInput,
  raw: Pick<ReturnType<HavocBattleWasmSimulation['run']>, 'home' | 'away' | 'overtimePeriods' | 'rollups' | 'highlights'>,
  inputDigest: string,
  context: EngineContext,
): HavocBattleResult {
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

export function buildRun(input: HavocBattleInput, context: EngineContext, options: BattleOptions): HavocBattleRun {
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
  return { result, tape, auditFacts: { inputDigest: result.inputDigest, resultValidated: true } };
}

export function buildCompactRun(input: HavocBattleInput, context: EngineContext, options: BattleOptions): HavocBattleCompactRun {
  const { raw, inputDigest } = runBattleLedger(input, context, options);
  const result = battleResultOf(input, raw, inputDigest, context);
  return { result, ledger: raw.ledger, auditFacts: { inputDigest: result.inputDigest, resultValidated: true } };
}
