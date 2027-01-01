import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import {
  compactUniverseLineups,
  expandUniverseLineups,
  universeStateSchema,
  type UniverseCommand,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import {
  applyUniverseCommand,
  buildUniverseReportCard,
  createEngineContext,
  createUniverseRuntimeDriver,
  universeEraProfileForSeason,
  universeTradeOffersForUserBestPlayer,
  type UniverseCommandEnvironment,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { compareTimedBaselines, timingStats, type TimedMetric } from '../benchmark-support.ts';
import { EXIT_USAGE_OR_DATA_ERROR, makeReport, type CliReport } from '../report.ts';
import { perfUniverseReportSchema, type PerfUniversePhases } from '../report-schemas.ts';
import { REPO_ROOT, resolveEraProfile } from './data-loader.ts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './lab-franchise-universe.ts';

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const PHASE_KEYS = [
  'createLeague',
  'serializeSave',
  'deserializeSave',
  'cloneState',
  'advanceRegular10',
  'tradeOffers',
  'reportCard',
  'seasonRegular',
  'seasonPlayoffs',
  'seasonDraft',
  'seasonOffseason',
  'seasonProgression',
  'seasonNextSeason',
  'seasonTotal',
] as const;
type PhaseKey = (typeof PHASE_KEYS)[number];

const BASELINE_METRICS = [
  { id: 'createLeague', label: 'create league', noiseMs: 50 },
  { id: 'serializeSave', label: 'serialize save', noiseMs: 10 },
  { id: 'deserializeSave', label: 'deserialize + validate save', noiseMs: 25 },
  { id: 'cloneState', label: 'clone state (worker transfer proxy)', noiseMs: 25 },
  // Universe phases run 10-40x longer than Cap Rush phases and the advance /
  // offseason costs swing with the seed (which players hit free agency), so
  // allowances scale with phase size; single-sample runs are smoke-only (see
  // the samples<3 demotion at the comparison site).
  { id: 'advanceRegular10', label: 'advance 10 regular-season slots', noiseMs: 750 },
  { id: 'tradeOffers', label: 'trade offers for user best player', noiseMs: 25 },
  { id: 'reportCard', label: 'build report card', noiseMs: 25 },
  { id: 'seasonRegular', label: 'season regular-season remainder', noiseMs: 2000 },
  { id: 'seasonPlayoffs', label: 'season playoffs', noiseMs: 750 },
  { id: 'seasonDraft', label: 'season draft', noiseMs: 100 },
  { id: 'seasonOffseason', label: 'season offseason (options/extensions/FA)', noiseMs: 750 },
  { id: 'seasonProgression', label: 'season progression + retirements', noiseMs: 250 },
  { id: 'seasonNextSeason', label: 'season next-season setup', noiseMs: 100 },
  { id: 'seasonTotal', label: 'full season lifecycle', noiseMs: 2000 },
] as const;

function resolveBaselinePath(value: string): string {
  return isAbsolute(value) ? value : resolve(REPO_ROOT, value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function byteStats(samples: readonly number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    sampleCount: samples.length,
    medianBytes: sorted[Math.floor(sorted.length / 2)] ?? 0,
    p95Bytes: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? sorted[sorted.length - 1] ?? 0,
    minBytes: sorted[0] ?? 0,
    maxBytes: sorted[sorted.length - 1] ?? 0,
  };
}

type CommandDraft =
  | { type: 'advance-hot-seat-regular'; slots: number }
  | { type: 'advance-hot-seat-playoffs' }
  | { type: 'run-hot-seat-draft' }
  | { type: 'advance-hot-seat-offseason' }
  | { type: 'advance-hot-seat-progression' }
  | { type: 'advance-hot-seat-next-season' };

interface LeagueEnv {
  base: UniverseCommandEnvironment;
  baseProfile: UniverseCommandEnvironment['profile'];
}

function makeLeagueEnv(args: {
  manifest?: string;
  packaged: ReturnType<typeof buildInitialUniverseLeague>['packaged'];
  eraId: string;
}): LeagueEnv {
  const profile = resolveEraProfile(args.packaged, undefined, args.eraId);
  return { base: { nowIso: LAB_NOW_ISO, profile, context: createEngineContext() }, baseProfile: profile };
}

function envForState(env: LeagueEnv, state: UniverseState): UniverseCommandEnvironment {
  return {
    ...env.base,
    profile: universeEraProfileForSeason(env.baseProfile, { seasonYear: state.seasonYear, baseSeasonYear: state.header.startedSeasonYear }),
    experiment: createUniverseRuntimeDriver(state),
  };
}

let commandCounter = 0;
function runCommand(state: UniverseState, draft: CommandDraft, env: LeagueEnv): { state: UniverseState; ms: number } {
  commandCounter += 1;
  const command = {
    ...draft,
    commandId: `perf-universe-${String(commandCounter).padStart(5, '0')}`,
    runId: state.runId,
    expectedRevision: state.revision,
  } as UniverseCommand;
  const started = performance.now();
  const outcome = applyUniverseCommand(state, command, envForState(env, state));
  const ms = performance.now() - started;
  if (outcome.result.status !== 'accepted') {
    throw new Error(
      `perf universe: command ${command.type} rejected (${outcome.result.rejection?.code ?? 'unknown'}): ${outcome.result.rejection?.message ?? 'no message'}`,
    );
  }
  return { state: outcome.state, ms };
}

function advanceRegularChunk(state: UniverseState, env: LeagueEnv): { state: UniverseState; ms: number } {
  const remaining = 82 - state.season.completedRegularSlots;
  return runCommand(state, { type: 'advance-hot-seat-regular', slots: Math.max(1, Math.min(10, remaining)) }, env);
}

/** Plays one season from the current phase to the next regular season (or run end). */
function playOneSeason(
  initialState: UniverseState,
  env: LeagueEnv,
): { state: UniverseState; buckets: Partial<Record<PhaseKey, number>>; lateSeasonState: UniverseState | null } {
  const buckets: Partial<Record<PhaseKey, number>> = {};
  const add = (key: PhaseKey, ms: number) => {
    buckets[key] = (buckets[key] ?? 0) + ms;
  };
  let lateSeasonState: UniverseState | null = null;
  let state = initialState;
  const startYear = state.seasonYear;
  let guard = 0;
  while (guard < 200) {
    guard += 1;
    if (state.status !== 'active') break;
    if (state.phase === 'regular-season' && state.seasonYear !== startYear && state.season.completedRegularSlots === 0) {
      break;
    }
    switch (state.phase) {
      case 'regular-season': {
        const step = advanceRegularChunk(state, env);
        state = step.state;
        add('seasonRegular', step.ms);
        // First state with every regular-season slot recorded is the
        // late-season payload the save path has to carry and validate.
        if (lateSeasonState === null && state.season.completedRegularSlots >= 82) {
          lateSeasonState = state;
        }
        break;
      }
      case 'playoffs': {
        const step = runCommand(state, { type: 'advance-hot-seat-playoffs' }, env);
        state = step.state;
        add('seasonPlayoffs', step.ms);
        break;
      }
      case 'lottery-and-draft': {
        const step = runCommand(state, { type: 'run-hot-seat-draft' }, env);
        state = step.state;
        add('seasonDraft', step.ms);
        break;
      }
      case 'options-extensions-fa': {
        const step = runCommand(state, { type: 'advance-hot-seat-offseason' }, env);
        state = step.state;
        add('seasonOffseason', step.ms);
        break;
      }
      case 'progression-and-retirements': {
        const step = runCommand(state, { type: 'advance-hot-seat-progression' }, env);
        state = step.state;
        add('seasonProgression', step.ms);
        break;
      }
      case 'next-season-setup': {
        const step = runCommand(state, { type: 'advance-hot-seat-next-season' }, env);
        state = step.state;
        add('seasonNextSeason', step.ms);
        break;
      }
      default:
        guard = 200;
        break;
    }
  }
  return { state, buckets, lateSeasonState };
}

export function universeBenchmark(args: {
  samples?: string;
  teams?: string;
  baseline?: string;
  'write-baseline'?: string;
  manifest?: string;
}): CliReport {
  const samples = parseCount(args.samples, '--samples', 3);
  const teamCount = parseCount(args.teams, '--teams', 30);
  if (teamCount < 6 || teamCount > 30 || teamCount % 2 !== 0) {
    throw new UsageError(`--teams must be an even number from 6 to 30 (got ${String(teamCount)})`);
  }
  const context = createEngineContext();
  const phaseSamples = Object.fromEntries(PHASE_KEYS.map((key) => [key, [] as number[]])) as unknown as Record<PhaseKey, number[]>;
  const saveSizeSamples: number[] = [];
  const lateSeasonSizeSamples: number[] = [];
  const lateSeasonLineupSamples: number[] = [];
  const lateSeasonCompactSamples: number[] = [];
  const lateSeasonValidateSamples: number[] = [];
  const lateSeasonCompactValidateSamples: number[] = [];
  const lateSeasonCompactEncodeSamples: number[] = [];
  const lateSeasonCompactDecodeSamples: number[] = [];
  const lateSeasonCloneSamples: number[] = [];
  let playerCount = 0;
  let tradeOffersFound = 0;
  let dataVersion = 'unknown';

  // Untimed warmup so JIT/module costs do not land in the first sample.
  {
    const warm = buildInitialUniverseLeague({
      manifest: args.manifest,
      seed: resolveUniverseSeed('perf-universe-warmup'),
      teamCount,
      years: 4,
    });
    const env = makeLeagueEnv({ manifest: args.manifest, packaged: warm.packaged, eraId: warm.eraId });
    void runCommand(warm.state, { type: 'advance-hot-seat-regular', slots: 10 }, env);
  }

  const heapBeforeMb = process.memoryUsage().heapUsed / 1024 / 1024;
  for (let i = 0; i < samples; i += 1) {
    commandCounter = 0;
    const seed = resolveUniverseSeed(`perf-universe-${String(i)}`);
    let started = performance.now();
    const built = buildInitialUniverseLeague({ manifest: args.manifest, seed, teamCount, years: 4 });
    phaseSamples.createLeague.push(performance.now() - started);
    dataVersion = built.packaged.manifest.dataVersion;
    playerCount = built.state.players.length;
    const env = makeLeagueEnv({ manifest: args.manifest, packaged: built.packaged, eraId: built.eraId });

    started = performance.now();
    const json = JSON.stringify(built.state);
    phaseSamples.serializeSave.push(performance.now() - started);
    saveSizeSamples.push(new TextEncoder().encode(json).length);

    started = performance.now();
    const parsed = universeStateSchema.parse(JSON.parse(json) as unknown);
    phaseSamples.deserializeSave.push(performance.now() - started);

    started = performance.now();
    void structuredClone(parsed);
    phaseSamples.cloneState.push(performance.now() - started);

    let state = parsed;
    const advance = runCommand(state, { type: 'advance-hot-seat-regular', slots: 10 }, env);
    state = advance.state;
    phaseSamples.advanceRegular10.push(advance.ms);

    started = performance.now();
    const offers = universeTradeOffersForUserBestPlayer(state);
    phaseSamples.tradeOffers.push(performance.now() - started);
    if (i === 0) tradeOffersFound = offers.length;

    started = performance.now();
    void buildUniverseReportCard(state);
    phaseSamples.reportCard.push(performance.now() - started);

    const lifecycleStarted = performance.now();
    const played = playOneSeason(state, env);
    const lifecycleMs = performance.now() - lifecycleStarted;
    for (const key of PHASE_KEYS) {
      if (!key.startsWith('season') || key === 'seasonTotal') continue;
      const bucket = played.buckets[key];
      if (bucket !== undefined) phaseSamples[key].push(bucket);
    }
    phaseSamples.seasonTotal.push(lifecycleMs);

    const lateState = played.lateSeasonState;
    if (lateState !== null) {
      const lateJson = JSON.stringify(lateState);
      lateSeasonSizeSamples.push(new TextEncoder().encode(lateJson).length);
      const lineupJson = JSON.stringify(lateState.season.games.map((game) => game.lineups ?? null));
      lateSeasonLineupSamples.push(new TextEncoder().encode(lineupJson).length);
      started = performance.now();
      universeStateSchema.parse(JSON.parse(lateJson) as unknown);
      lateSeasonValidateSamples.push(performance.now() - started);

      started = performance.now();
      const compacted = compactUniverseLineups(lateState);
      lateSeasonCompactEncodeSamples.push(performance.now() - started);

      started = performance.now();
      void expandUniverseLineups(compacted.state, compacted.playerIds, { strict: true });
      lateSeasonCompactDecodeSamples.push(performance.now() - started);

      started = performance.now();
      void structuredClone(lateState);
      lateSeasonCloneSamples.push(performance.now() - started);

      const compactJson = JSON.stringify({ state: compacted.state, playerIds: compacted.playerIds });
      lateSeasonCompactSamples.push(new TextEncoder().encode(compactJson).length);
      started = performance.now();
      const expanded = expandUniverseLineups((JSON.parse(compactJson) as { state: unknown }).state, compacted.playerIds);
      universeStateSchema.parse(expanded);
      lateSeasonCompactValidateSamples.push(performance.now() - started);
    }
  }
  const heapAfterMb = process.memoryUsage().heapUsed / 1024 / 1024;

  const phases = Object.fromEntries(PHASE_KEYS.map((key) => [key, timingStats(phaseSamples[key])])) as unknown as PerfUniversePhases;
  const fingerprint = [
    process.version,
    process.platform,
    process.arch,
    String(cpus().length),
    context.engineVersion,
    dataVersion,
    'perf-universe-v1',
    `teams:${String(teamCount)}`,
  ].join('|');
  const sizes = byteStats(saveSizeSamples);
  const payload = perfUniverseReportSchema.parse({
    schemaVersion: 1,
    command: 'perf universe',
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpus: cpus().length, fingerprint },
    engineVersion: context.engineVersion,
    dataVersion,
    fixture: `universe-${String(teamCount)}-team`,
    samples,
    counts: { teamCount, playerCount, tradeOffersFound },
    saveSizeBytes: sizes,
    lateSeasonSizeBytes: byteStats(lateSeasonSizeSamples),
    lateSeasonLineupBytes: byteStats(lateSeasonLineupSamples),
    lateSeasonCompactBytes: byteStats(lateSeasonCompactSamples),
    lateSeasonValidate: timingStats(lateSeasonValidateSamples),
    lateSeasonCompactValidate: timingStats(lateSeasonCompactValidateSamples),
    lateSeasonCompactEncode: timingStats(lateSeasonCompactEncodeSamples),
    lateSeasonCompactDecode: timingStats(lateSeasonCompactDecodeSamples),
    lateSeasonClone: timingStats(lateSeasonCloneSamples),
    phases,
    heap: {
      beforeMb: Math.round(heapBeforeMb * 100) / 100,
      afterMb: Math.round(heapAfterMb * 100) / 100,
      deltaMb: heapAfterMb - heapBeforeMb,
    },
    baselineComparison: { status: 'not-requested', fingerprintMatched: false, baselineFingerprint: null, regressions: [], deltas: [] },
  });

  const failures: string[] = [];
  for (const key of PHASE_KEYS) {
    if (phases[key].sampleCount === 0) {
      failures.push(`season lifecycle produced no ${key} samples (did the run reach that phase?)`);
    }
  }
  if (sizes.medianBytes <= 0) failures.push('serialized save size is zero');
  if (payload.lateSeasonSizeBytes.sampleCount === 0) failures.push('season lifecycle produced no late-season samples');

  const fmt = (key: PhaseKey) => `${phases[key].medianMs.toFixed(2)} ms med · p95 ${phases[key].p95Ms.toFixed(2)} ms`;
  const details = [
    `environment: node ${payload.environment.node} · ${payload.environment.platform}/${payload.environment.arch} · ${String(payload.environment.cpus)} cpus`,
    `environment fingerprint: ${payload.environment.fingerprint}`,
    `engine ${payload.engineVersion} · data ${payload.dataVersion} · ${String(teamCount)} teams · ${String(playerCount)} players · first-sample trade offers ${String(tradeOffersFound)}`,
    `save size (${String(samples)} samples): median ${(sizes.medianBytes / 1024).toFixed(0)} KB · p95 ${(sizes.p95Bytes / 1024).toFixed(0)} KB (JSON payload the browser writes to IndexedDB)`,
    `create league (${String(samples)} samples): ${fmt('createLeague')}`,
    `serialize save: ${fmt('serializeSave')} · deserialize + validate: ${fmt('deserializeSave')} · clone state: ${fmt('cloneState')}`,
    `advance 10 regular-season slots: ${fmt('advanceRegular10')}`,
    `trade offers for user best player: ${fmt('tradeOffers')} · report card: ${fmt('reportCard')}`,
    `full season lifecycle: ${fmt('seasonTotal')}`,
    `  regular remainder ${fmt('seasonRegular')} · playoffs ${fmt('seasonPlayoffs')}`,
    `  draft ${fmt('seasonDraft')} · offseason ${fmt('seasonOffseason')} · progression ${fmt('seasonProgression')} · next-season setup ${fmt('seasonNextSeason')}`,
    `heap used ${String(payload.heap.afterMb)} MB · delta ${payload.heap.deltaMb.toFixed(2)} MB`,
    `late-season save: median ${(payload.lateSeasonSizeBytes.medianBytes / 1024 / 1024).toFixed(2)} MB · lineup pairs ${(payload.lateSeasonLineupBytes.medianBytes / 1024 / 1024).toFixed(2)} MB · compact tuples ${(payload.lateSeasonCompactBytes.medianBytes / 1024 / 1024).toFixed(2)} MB`,
    `late-season validate: ${payload.lateSeasonValidate.medianMs.toFixed(2)} ms med · p95 ${payload.lateSeasonValidate.p95Ms.toFixed(2)} ms · compact expand+validate: ${payload.lateSeasonCompactValidate.medianMs.toFixed(2)} ms med · p95 ${payload.lateSeasonCompactValidate.p95Ms.toFixed(2)} ms`,
    `late-season compact encode: ${payload.lateSeasonCompactEncode.medianMs.toFixed(2)} ms med · decode: ${payload.lateSeasonCompactDecode.medianMs.toFixed(2)} ms med · structured clone (worker-transfer proxy): ${payload.lateSeasonClone.medianMs.toFixed(2)} ms med`,
  ];

  if (args['write-baseline']) {
    const path = resolveBaselinePath(args['write-baseline']);
    try {
      writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      details.push(`baseline written to ${path}`);
    } catch (error) {
      return makeReport(
        'perf universe',
        { samples },
        {
          details,
          failures: [...failures, `cannot write baseline ${path}: ${errorMessage(error)}`],
          exitCode: EXIT_USAGE_OR_DATA_ERROR,
          payload,
        },
      );
    }
  }
  if (args.baseline) {
    const path = resolveBaselinePath(args.baseline);
    try {
      const baseline = perfUniverseReportSchema.parse(JSON.parse(readFileSync(path, 'utf8')) as unknown);
      const comparison = compareTimedBaselines({
        currentFingerprint: payload.environment.fingerprint,
        baselineFingerprint: baseline.environment.fingerprint,
        current: payload.phases as unknown as Record<string, TimedMetric>,
        baseline: baseline.phases as unknown as Record<string, TimedMetric>,
        metrics: [...BASELINE_METRICS],
        details,
      });
      payload.baselineComparison = comparison.comparison;
      if (samples < 3) {
        // Medians from 1-2 samples are seed/machine noise (observed swings of
        // ±35% on advance/offseason with an identical season total); report
        // them without failing. Regression-gate runs use the default 3+.
        for (const failure of comparison.failures) {
          details.push(`baseline warning (samples < 3, not gating): ${failure}`);
        }
      } else {
        failures.push(...comparison.failures);
      }
    } catch (error) {
      return makeReport(
        'perf universe',
        { samples, baseline: path },
        {
          details,
          failures: [...failures, `cannot read baseline ${path}: ${errorMessage(error)}`],
          exitCode: EXIT_USAGE_OR_DATA_ERROR,
          payload,
        },
      );
    }
  }

  return makeReport('perf universe', { samples }, { details, failures, payload });
}
