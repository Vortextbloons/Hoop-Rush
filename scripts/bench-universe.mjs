#!/usr/bin/env bun
/**
 * Reproducible performance benchmark for Hoop Rush Universe (five-player arcade).
 *
 * Measures matched workloads on the real packaged catalog
 * (`apps/universe/assets/data/draft-catalog.json`) with the fixed `2010s` era
 * simulation profile, fixed seeds, and production engine/persistence code:
 * league creation, sandbox draft, CPU precompute (1148 games), lock, time to
 * first result, full 82-round season, playoffs, summary/projection, a
 * sequential 1230-game comparison, state sizes, Dexie persistence over
 * fake-indexeddb, and a structured-clone worker-overhead proxy.
 *
 * Usage:
 *   bun scripts/bench-universe.mjs [--samples N]
 *
 * `--samples N` is the number of warm samples per workload (default 3). One
 * additional cold sample runs first and is reported separately. Output is a
 * single JSON report on stdout. Nothing is persisted outside a throwaway
 * fake-indexeddb database that is deleted before exit.
 *
 * Caveats: numbers reflect this machine/process only. The persistence section
 * uses fake-indexeddb (in-memory), not a browser IndexedDB. The worker
 * section is a structuredClone/JSON proxy, not an actual browser worker
 * round-trip.
 */
import { readFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  eraSimulationProfileSchema,
  franchiseIdSchema,
  idSchema,
  seasonDraftCatalogSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
} from '../packages/data-contracts/src/index.ts';
import {
  applyUniverseEditionArcadeCommand,
  buildUniverseCpuTeams,
  buildUniverseRegularSchedule,
  canPlay,
  createEngineContext,
  createUniverseEditionArcadeRun,
  pickUniverseUserFranchise,
  precomputeUniverseEditionArcadeCpu,
  projectUniverseLeague,
  resolveUniverseRules,
  simulateUniverseLeagueSequential,
  slotRequirement,
  summarizeUniverseEditionArcade,
} from '../packages/engine/src/index.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_PATH = join(ROOT, 'apps/universe/assets/data/draft-catalog.json');
const PROFILE_PATH = join(ROOT, 'apps/universe/assets/data/era-sim/2010s.json');
const ERA_ID = '2010s';
const RUN_SEED_TEXT = 'hoop-rush-universe-bench-v1';
const NOW_ISO = '2026-01-01T00:00:00.000Z';
const LATER_ISO = '2026-01-02T00:00:00.000Z';
const CLONE_ITERATIONS = 25;

function parseArgs(argv) {
  let samples = 3;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--samples') {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < 1) throw new Error('--samples requires a positive integer');
      samples = value;
      i += 1;
    } else if (arg.startsWith('--samples=')) {
      const value = Number(arg.slice('--samples='.length));
      if (!Number.isInteger(value) || value < 1) throw new Error('--samples requires a positive integer');
      samples = value;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: bun scripts/bench-universe.mjs [--samples N]');
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { samples };
}

const round3 = (value) => Math.round(value * 1000) / 1000;

function stats(samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    samples: sorted.length,
    medianMs: round3(median),
    minMs: round3(sorted[0]),
    maxMs: round3(sorted[sorted.length - 1]),
    meanMs: round3(samplesMs.reduce((sum, value) => sum + value, 0) / samplesMs.length),
  };
}

/** Reports a workload as { coldMs, warm: stats } from per-sample timings. */
function summarizeWorkload(allSamplesMs) {
  return { coldMs: round3(allSamplesMs[0]), warm: stats(allSamplesMs.slice(1)) };
}

function measure(fn) {
  const started = performance.now();
  const value = fn();
  return { value, ms: performance.now() - started };
}

async function measureAsync(fn) {
  const started = performance.now();
  const value = await fn();
  return { value, ms: performance.now() - started };
}

const encoder = new TextEncoder();
const jsonBytes = (value) => encoder.encode(JSON.stringify(value)).byteLength;

function accept(outcome) {
  if (!outcome.ok) throw new Error(`arcade command rejected (${outcome.code}): ${outcome.message}`);
  return outcome.state;
}

function command(state, cmd, catalog, context) {
  return accept(applyUniverseEditionArcadeCommand(state, cmd, catalog, context));
}

/** Deterministic greedy picks: best overall rating per slot, id tie-break. */
function pickLineup(catalog) {
  const sorted = [...catalog.candidates].sort(
    (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating || a.playerVersionId.localeCompare(b.playerVersionId),
  );
  const used = new Set();
  const picks = [];
  for (let slotIndex = 0; slotIndex < 5; slotIndex += 1) {
    const requirement = slotRequirement(slotIndex);
    const candidate = sorted.find((entry) => !used.has(entry.playerVersionId) && canPlay(entry.positions.playable, requirement));
    if (candidate === undefined) throw new Error(`no catalog candidate can play slot ${slotIndex}`);
    used.add(candidate.playerVersionId);
    picks.push({ playerVersionId: candidate.playerVersionId, slotIndex });
  }
  return picks;
}

function seasonKeyOf(profile) {
  const first = profile.seasons?.[0];
  if (typeof first === 'string') return first;
  if (first !== null && typeof first === 'object' && typeof first.seasonKey === 'string') return first.seasonKey;
  return '2010-11';
}

/**
 * One full engine pipeline sample. Returns per-step timings (ms) plus the
 * intermediate states later sections (sizes, persistence) need.
 */
function runEnginePipeline({ catalog, profile, context, runSeed, picks, leagueProbe }) {
  const timings = {};
  const totalStarted = performance.now();

  const schedule = measure(() => buildUniverseRegularSchedule({ runSeed, userTeamId: leagueProbe.userTeamId }));
  const cpuTeams = measure(() => buildUniverseCpuTeams({ runSeed, userTeamId: leagueProbe.userTeamId, catalog }));
  timings.leagueCreationScheduleMs = schedule.ms;
  timings.leagueCreationCpuTeamsMs = cpuTeams.ms;
  timings.leagueCreationMs = schedule.ms + cpuTeams.ms;
  if (schedule.value.length !== 1230) throw new Error(`expected 1230 scheduled games, got ${schedule.value.length}`);
  if (cpuTeams.value.length !== 29) throw new Error(`expected 29 CPU teams, got ${cpuTeams.value.length}`);

  const created = measure(() =>
    createUniverseEditionArcadeRun(
      {
        runId: idSchema.parse(leagueProbe.runId),
        presetId: 'sandbox',
        runSeed,
        seasonKey: seasonKeySchema.parse(seasonKeyOf(profile)),
        dataVersion: profile.dataVersion,
        userTeamId: franchiseIdSchema.parse(leagueProbe.userTeamId),
        profile,
        rules: resolveUniverseRules('sandbox'),
      },
      catalog,
      context,
    ),
  );
  timings.createSandboxRunMs = created.ms;

  let state = created.value;
  const firstPick = picks[0];
  const firstAdd = measure(() =>
    command(state, { kind: 'sandbox-add', playerVersionId: firstPick.playerVersionId, slotIndex: firstPick.slotIndex }, catalog, context),
  );
  timings.draftFirstPickMs = firstAdd.ms;
  state = firstAdd.value;
  const restStarted = performance.now();
  for (const pick of picks.slice(1)) {
    state = command(state, { kind: 'sandbox-add', playerVersionId: pick.playerVersionId, slotIndex: pick.slotIndex }, catalog, context);
  }
  timings.draftRemainingPicksMs = performance.now() - restStarted;
  timings.draftFivePicksMs = timings.draftFirstPickMs + timings.draftRemainingPicksMs;
  const draftedState = state;

  const precompute = measure(() => precomputeUniverseEditionArcadeCpu(state, catalog, context));
  timings.cpuPrecomputeMs = precompute.ms;
  state = precompute.value;
  if (state.cpuPrecompute?.games.length !== 1148) {
    throw new Error(`expected 1148 CPU precompute games, got ${state.cpuPrecompute?.games.length}`);
  }
  const precomputedState = state;

  const lock = measure(() => command(state, { kind: 'sandbox-lock' }, catalog, context));
  timings.sandboxLockWithPrecomputeMs = lock.ms;
  state = lock.value;
  const lockedState = state;

  const firstRound = measure(() => command(state, { kind: 'advance-rounds', rounds: 1 }, catalog, context));
  timings.advanceRounds1Ms = firstRound.ms;
  const firstResultState = firstRound.value;

  timings.timeToFirstResultMs = performance.now() - totalStarted;
  timings.timeToFirstResultComponentsMs = round3(
    timings.createSandboxRunMs +
      timings.draftFivePicksMs +
      timings.cpuPrecomputeMs +
      timings.sandboxLockWithPrecomputeMs +
      timings.advanceRounds1Ms,
  );

  const fullSeason = measure(() => command(lockedState, { kind: 'advance-rounds', rounds: 82 }, catalog, context));
  timings.advanceRounds82Ms = fullSeason.ms;
  const regularCompleteState = fullSeason.value;
  if (regularCompleteState.userResults.length !== 82) {
    throw new Error(`expected 82 user results, got ${regularCompleteState.userResults.length}`);
  }

  const playoffs = measure(() => command(regularCompleteState, { kind: 'advance-playoffs', rounds: 4 }, catalog, context));
  timings.advancePlayoffs4Ms = playoffs.ms;
  const completeState = playoffs.value;

  const summary = measure(() => summarizeUniverseEditionArcade(completeState));
  timings.summarizeMs = summary.ms;

  const projection = measure(() =>
    projectUniverseLeague({
      lock: lockedState.league,
      results: [...(lockedState.cpuPrecompute?.games ?? []), ...completeState.userResults, ...completeState.playoffResults],
      revealedThroughRound: 82,
      revealedThroughPlayoffRound: 4,
    }),
  );
  timings.projectLeagueMs = projection.ms;

  return {
    timings,
    draftedState,
    precomputedState,
    lockedState,
    firstResultState,
    regularCompleteState,
    completeState,
    summary: summary.value,
  };
}

function stateSizes(state, stripState) {
  const stripped = stripState(state);
  return {
    fullStateJsonBytes: jsonBytes(state),
    cpuPrecomputeGamesJsonBytes: jsonBytes(state.cpuPrecompute?.games ?? []),
    cpuPrecomputeGameCount: state.cpuPrecompute?.games.length ?? 0,
    userResultsJsonBytes: jsonBytes(state.userResults),
    userResultsCount: state.userResults.length,
    playoffResultsJsonBytes: jsonBytes(state.playoffResults),
    playoffResultsCount: state.playoffResults.length,
    strippedHeaderJsonBytes: jsonBytes(stripped),
  };
}

/** structuredClone / JSON proxy for worker message overhead (not a real worker). */
function workerProxy(lockedState) {
  const tokenPayload = {
    schemaVersion: 1,
    requestId: 'bench-request-1',
    stateToken: 'arcade-state-1',
    command: { kind: 'advance-rounds', rounds: 1 },
  };
  const cloneFullMs = [];
  const cloneTokenMs = [];
  const stringifyFullMs = [];
  const parseFullMs = [];
  let sink = 0;
  for (let i = 0; i < CLONE_ITERATIONS; i += 1) {
    cloneFullMs.push(measure(() => structuredClone(lockedState)).ms);
    cloneTokenMs.push(measure(() => structuredClone(tokenPayload)).ms);
    const stringified = measure(() => JSON.stringify(lockedState));
    stringifyFullMs.push(stringified.ms);
    sink += stringified.value.length;
    parseFullMs.push(measure(() => JSON.parse(stringified.value)).ms);
  }
  return {
    label: 'structuredClone + JSON proxy measured in-process; not a browser worker round-trip',
    iterations: CLONE_ITERATIONS,
    fullStateJsonBytes: jsonBytes(lockedState),
    tokenPayloadJsonBytes: jsonBytes(tokenPayload),
    structuredCloneFullState: stats(cloneFullMs),
    structuredCloneTokenPayload: stats(cloneTokenMs),
    jsonStringifyFullState: stats(stringifyFullMs),
    jsonParseFullState: stats(parseFullMs),
    sink,
  };
}

/**
 * Installs fake-indexeddb globals before Dexie loads. Bare resolution works
 * inside packages/persistence; from the repo root we fall back to that
 * package's installed copy by relative path.
 */
async function installFakeIndexedDb() {
  const candidates = ['fake-indexeddb', '../packages/persistence/node_modules/fake-indexeddb/build/esm/index.js'];
  let lastError;
  for (const specifier of candidates) {
    try {
      const fake = await import(specifier);
      globalThis.indexedDB = fake.indexedDB;
      globalThis.IDBKeyRange = fake.IDBKeyRange;
      return specifier;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`fake-indexeddb is not resolvable from this checkout (${lastError?.message ?? 'unknown error'})`);
}

/** Real Dexie repository over a throwaway fake-indexeddb database. */
async function runPersistenceBenchmark({ draftedState, precomputedState, lockedState, firstResultState, persistence, fakeSpecifier }) {
  const dbName = `hoop-rush-universe-bench-${String(process.pid)}-${String(Date.now())}`;
  const db = new persistence.UniverseEditionDatabase(dbName);
  const repository = new persistence.DexieUniverseEditionRepository(db);
  const timings = {};
  try {
    timings.createRunMs = (
      await measureAsync(() => repository.createRun({ name: 'Bench Sandbox', kind: 'sandbox', state: draftedState, nowIso: NOW_ISO }))
    ).ms;

    timings.precomputeAttachCommitMs = (
      await measureAsync(() =>
        repository.commitArcadeRun({
          state: precomputedState,
          expectedRevision: draftedState.revision,
          command: { commandId: 'bench-cmd-precompute', commandType: 'precompute-cpu', result: { ok: true } },
          nowIso: LATER_ISO,
        }),
      )
    ).ms;

    timings.sandboxLockCommitMs = (
      await measureAsync(() =>
        repository.commitArcadeRun({
          state: lockedState,
          expectedRevision: precomputedState.revision,
          command: { commandId: 'bench-cmd-lock', commandType: 'sandbox-lock', result: { ok: true } },
          nowIso: LATER_ISO,
        }),
      )
    ).ms;

    timings.oneUserRoundCommitMs = (
      await measureAsync(() =>
        repository.commitArcadeRun({
          state: firstResultState,
          expectedRevision: lockedState.revision,
          command: { commandId: 'bench-cmd-first-round', commandType: 'advance-rounds', result: { ok: true } },
          nowIso: LATER_ISO,
        }),
      )
    ).ms;

    const loadedRun = measureAsync(() => repository.loadRun(draftedState.runId));
    const loaded = (await loadedRun).value;
    timings.loadRunMs = (await loadedRun).ms;
    if (loaded?.mode !== 'arcade') throw new Error('persistence loadRun did not return an arcade run');
    if (loaded.state.cpuPrecompute?.games.length !== 1148) {
      throw new Error(`expected 1148 rehydrated CPU games, got ${loaded.state.cpuPrecompute?.games.length}`);
    }
    if (loaded.state.userResults.length !== 1) {
      throw new Error(`expected 1 rehydrated user result, got ${loaded.state.userResults.length}`);
    }

    const listed = measureAsync(() => repository.listSummaries({ kind: 'sandbox' }));
    const summaries = (await listed).value;
    timings.listSummariesMs = (await listed).ms;

    const runRow = await db.runs.get(draftedState.runId);
    const gameRows = await db.leagueGames.where('runId').equals(draftedState.runId).toArray();
    const byScope = {};
    for (const row of gameRows) {
      byScope[row.scope] ??= { rows: 0, jsonBytes: 0 };
      byScope[row.scope].rows += 1;
      byScope[row.scope].jsonBytes += jsonBytes(row);
    }

    for (const key of Object.keys(timings)) timings[key] = round3(timings[key]);
    return {
      backend: 'Dexie over fake-indexeddb (in-memory; not browser IndexedDB)',
      fakeIndexedDbSpecifier: fakeSpecifier,
      databaseName: dbName,
      timingsMs: timings,
      summariesListed: summaries.length,
      rehydratedCpuGames: loaded.state.cpuPrecompute?.games.length ?? 0,
      rehydratedUserResults: loaded.state.userResults.length,
      runsRowJsonBytes: runRow === undefined ? 0 : jsonBytes(runRow),
      leagueGamesRowCount: gameRows.length,
      leagueGamesRowsJsonBytes: jsonBytes(gameRows),
      leagueGamesByScope: byScope,
    };
  } finally {
    db.close();
    await db.delete();
  }
}

async function loadInputs() {
  const [catalogRaw, profileRaw] = await Promise.all([
    readFile(CATALOG_PATH, 'utf8').then((text) => JSON.parse(text)),
    readFile(PROFILE_PATH, 'utf8').then((text) => JSON.parse(text)),
  ]);
  return { catalog: seasonDraftCatalogSchema.parse(catalogRaw), profile: eraSimulationProfileSchema.parse(profileRaw) };
}

async function main() {
  const { samples } = parseArgs(process.argv.slice(2));
  const startedAt = new Date();
  const { catalog, profile } = await loadInputs();
  const context = createEngineContext();
  const runSeed = seedSchema.parse(seedFromString(RUN_SEED_TEXT));
  const userTeamId = pickUniverseUserFranchise(runSeed);
  const picks = pickLineup(catalog);
  const leagueProbe = { runId: 'bench-sandbox-1', userTeamId };

  const pipelineSamples = [];
  let lastResult;
  for (let i = 0; i < samples + 1; i += 1) {
    lastResult = runEnginePipeline({ catalog, profile, context, runSeed, picks, leagueProbe });
    pipelineSamples.push(lastResult.timings);
  }

  const workloads = {};
  for (const key of Object.keys(pipelineSamples[0])) {
    if (key === 'timeToFirstResultComponentsMs') {
      workloads[key] = { coldMs: pipelineSamples[0][key], warm: stats(pipelineSamples.slice(1).map((s) => s[key])) };
    } else {
      workloads[key] = summarizeWorkload(pipelineSamples.map((s) => s[key]));
    }
  }

  const sequential = measure(() => simulateUniverseLeagueSequential(lastResult.lockedState.league, context));
  if (sequential.value.length !== 1230) {
    throw new Error(`expected 1230 sequential games, got ${sequential.value.length}`);
  }

  // fake-indexeddb must be installed before Dexie (via persistence) loads.
  let persistenceModule = null;
  let persistence = null;
  let persistenceError = null;
  try {
    const fakeSpecifier = await installFakeIndexedDb();
    persistenceModule = await import('../packages/persistence/src/index.ts');
    persistence = await runPersistenceBenchmark({
      draftedState: lastResult.draftedState,
      precomputedState: lastResult.precomputedState,
      lockedState: lastResult.lockedState,
      firstResultState: lastResult.firstResultState,
      persistence: persistenceModule,
      fakeSpecifier,
    });
  } catch (error) {
    persistenceError = error instanceof Error ? error.message : String(error);
  }
  const stripState = persistenceModule?.stripUniverseEditionArcadeState;

  const cpuInfo = cpus();
  const report = {
    tool: 'scripts/bench-universe.mjs',
    generatedAt: startedAt.toISOString(),
    environment: {
      bunVersion: globalThis.Bun?.version ?? null,
      nodeVersion: process.versions.node ?? null,
      platform: process.platform,
      arch: process.arch,
      cpuModel: cpuInfo[0]?.model ?? null,
      cpuCount: cpuInfo.length,
      totalMemoryBytes: totalmem(),
    },
    config: {
      eraId: ERA_ID,
      profilePath: 'apps/universe/assets/data/era-sim/2010s.json',
      profileVersion: profile.profileVersion,
      catalogPath: 'apps/universe/assets/data/draft-catalog.json',
      catalogCandidates: catalog.candidates.length,
      catalogDataVersion: catalog.dataVersion,
      runSeed: RUN_SEED_TEXT,
      userTeamId,
      seasonKey: seasonKeyOf(profile),
      warmSamples: samples,
      coldSamples: 1,
      picks: picks.map((pick) => ({ playerVersionId: pick.playerVersionId, slotIndex: pick.slotIndex })),
    },
    workloadsMs: workloads,
    sequentialLeague1230: {
      samples: 1,
      medianMs: round3(sequential.ms),
      games: sequential.value.length,
      note: 'simulateUniverseLeagueSequential over the locked league (all 30 teams, no CPU precompute)',
    },
    sizes: {
      lockedWithPrecompute: stripState ? stateSizes(lastResult.lockedState, stripState) : null,
      completeAfterPlayoffs: stripState ? stateSizes(lastResult.completeState, stripState) : null,
    },
    persistence: persistence ?? { skipped: true, error: persistenceError },
    workerProxy: workerProxy(lastResult.lockedState),
    summary: { phase: lastResult.summary.phase, revision: lastResult.summary.revision },
    notes: [
      'First pipeline sample is the cold sample; statistics summarize the remaining warm samples.',
      'Time-to-first-result excludes catalog/profile loading and candidate selection (fixtures prepared once).',
      'Persistence uses fake-indexeddb in memory; the worker section is a structuredClone/JSON proxy, not a browser worker.',
      'Havoc comparison is not measured: it needs a separately drafted Havoc run; the sequential 1230-game league is the comparison baseline.',
    ],
  };
  console.log(JSON.stringify(report, null, 2));
}

await main();
