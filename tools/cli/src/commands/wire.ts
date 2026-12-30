import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  advanceRewriteRegular,
  buildStorySparkReport,
  createEngineContext,
  createRewriteRun,
} from '@hoop-rush/engine';
import {
  parseRewriteCatalog,
  rewriteRunStateSchema,
  rewriteScenarioSchema,
  seedFromString,
  seedSchema,
  wireEraSchema,
  type RewriteCatalog,
  type RewriteRunState,
  type RewriteScenario,
  type Seed,
  type StorySparkReport,
  type WireEra,
} from '@hoop-rush/data-contracts';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { labWireReportSchema } from '../report-schemas.ts';
import {
  WireAiError,
  WireConfigError,
  resolveWireAiConfig,
  generateWireFeedWithAi,
  type WireFetchFn,
} from '../wire-ai.ts';
import { WireFeedValidationError, buildTemplateFeed, formatWireFeed } from '../wire-feed.ts';
import { REPO_ROOT, createPackagedData, resolveEraProfile } from './data-loader.ts';

export { UsageError };

export const DEFAULT_WIRE_SCENARIO_ID = '2015-16-warriors';
export const DEFAULT_WIRE_SLOTS = 10;
const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';
const REWRITE_CATALOG_PATH = resolve(REPO_ROOT, 'apps/web/static/data/rewrite/catalog.json');

/**
 * Accept the lab shorthand `--seed <n>` as well as a full hex seed:
 * decimal integers (and any other phrase) derive a deterministic
 * 64-hex seed; a value that already satisfies the seed schema passes
 * through untouched.
 */
export function parseWireSeed(raw: string | null | undefined, fallbackPhrase: string): Seed {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString(`hoop-wire:${fallbackPhrase}`));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  return seedSchema.parse(seedFromString(`hoop-wire-seed:${trimmed}`));
}

export function resolveWireScenario(
  catalog: RewriteCatalog,
  selection: { season?: string; scenario?: string },
): RewriteScenario {
  const { scenarios } = catalog;
  const ids = scenarios.map((scenario) => scenario.id).join(', ');
  if (selection.scenario !== undefined && selection.scenario.trim() !== '') {
    const found = scenarios.find((scenario) => scenario.id === selection.scenario);
    if (found === undefined) {
      throw new UsageError(`unknown --scenario "${selection.scenario}" (valid: ${ids})`);
    }
    return found;
  }
  if (selection.season !== undefined && selection.season.trim() !== '') {
    const wanted = selection.season.trim();
    const byId = scenarios.find((scenario) => scenario.id === wanted);
    if (byId !== undefined) return byId;
    const bySeasonKey = scenarios.filter((scenario) => scenario.seasonKey === wanted);
    if (bySeasonKey.length === 1) return bySeasonKey[0] as RewriteScenario;
    if (bySeasonKey.length > 1) {
      throw new UsageError(
        `--season "${wanted}" is ambiguous (${bySeasonKey.map((s) => s.id).join(', ')}); pass --scenario`,
      );
    }
    if (/^\d{4}$/.test(wanted)) {
      const byYear = scenarios.filter((scenario) => scenario.seasonKey.startsWith(`${wanted}-`));
      if (byYear.length === 1) return byYear[0] as RewriteScenario;
      if (byYear.length > 1) {
        throw new UsageError(
          `--season "${wanted}" is ambiguous (${byYear.map((s) => s.id).join(', ')}); pass --scenario`,
        );
      }
    }
    throw new UsageError(
      `unknown --season "${wanted}" (try a year like 2015, a season key like 2015-16, or --scenario; valid: ${ids})`,
    );
  }
  const fallback = scenarios.find((scenario) => scenario.id === DEFAULT_WIRE_SCENARIO_ID);
  if (fallback !== undefined) return fallback;
  const first = scenarios[0];
  if (first === undefined) throw new UsageError('rewrite catalog has no scenarios');
  return first;
}

export function loadRewriteCatalogFile(path: string = REWRITE_CATALOG_PATH): RewriteCatalog {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new UsageError(`rewrite catalog not found: ${path}`);
  }
  try {
    return parseRewriteCatalog(JSON.parse(raw) as unknown);
  } catch (error) {
    throw new UsageError(
      `rewrite catalog ${path} fails validation: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function loadWireInput(
  path: string,
  catalog: RewriteCatalog,
): { state: RewriteRunState; scenario: RewriteScenario } {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new UsageError(`wire input not found: ${path}`);
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    throw new UsageError(`wire input ${path} is not valid JSON`);
  }
  const record = (value ?? {}) as Record<string, unknown>;
  const stateCandidate = record['state'] ?? record['run'] ?? value;
  const state = rewriteRunStateSchema.safeParse(stateCandidate);
  if (!state.success) {
    throw new UsageError(
      `wire input ${path} is not a valid Rewrite run state: ${state.error.issues[0]?.message ?? 'unknown'}`,
    );
  }
  const embedded = record['scenario'];
  if (embedded !== undefined) {
    const scenario = rewriteScenarioSchema.safeParse(embedded);
    if (!scenario.success) {
      throw new UsageError(
        `wire input ${path} embedded scenario fails validation: ${scenario.error.issues[0]?.message ?? 'unknown'}`,
      );
    }
    return { state: state.data, scenario: scenario.data };
  }
  const scenario = catalog.scenarios.find((candidate) => candidate.id === state.data.scenarioId);
  if (scenario === undefined) {
    throw new UsageError(
      `wire input scenario "${state.data.scenarioId}" is not in the packaged catalog; embed the scenario in the input file`,
    );
  }
  return { state: state.data, scenario };
}

export interface LabWireArgs {
  season?: string;
  scenario?: string;
  /** Media era skin: modern | classic (not the simulation era). */
  era?: string;
  seed?: string;
  slots?: string;
  input?: string;
  profile?: string;
  manifest?: string;
  offline?: boolean;
  chaos?: boolean;
  model?: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  maxSparks?: string;
  /** Number of seeded blocks to sim and generate feeds for, in parallel (default 1, max 5). */
  count?: string;
}

function parseMediaEra(raw: string | undefined): WireEra {
  if (raw === undefined || raw === '') return 'modern';
  const parsed = wireEraSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UsageError(`--era must be modern or classic (got "${raw}")`);
  }
  return parsed.data;
}

export async function labWire(
  args: LabWireArgs & { env?: Record<string, string | undefined>; fetchFn?: WireFetchFn } = {},
): Promise<CliReport> {
  const started = performance.now();
  const era = parseMediaEra(args.era);
  const slotsWanted = parseCount(args.slots, '--slots', DEFAULT_WIRE_SLOTS);
  if (slotsWanted < 1 || slotsWanted > 82) {
    throw new UsageError(`--slots must be between 1 and 82 (got ${String(slotsWanted)})`);
  }
  const maxSparks = parseCount(args.maxSparks, '--max-sparks', 5);
  if (maxSparks < 1 || maxSparks > 5) {
    throw new UsageError(`--max-sparks must be between 1 and 5 (got ${String(maxSparks)})`);
  }
  const count = parseCount(args.count, '--count', 1);
  if (count < 1 || count > 5) {
    throw new UsageError(`--count must be between 1 and 5 (got ${String(count)})`);
  }
  if (count > 1 && args.input !== undefined && args.input !== '') {
    throw new UsageError('--count cannot be combined with --input (one loaded run makes one feed)');
  }

  const catalog = loadRewriteCatalogFile();
  let scenario: RewriteScenario;
  let loadNote: string | null = null;

  interface WireBlock {
    sparksReport: StorySparkReport;
    seedLabel: string;
    slotsSimulated: number;
  }
  const blocks: WireBlock[] = [];
  const makeBlock = (blockState: RewriteRunState): WireBlock => ({
    sparksReport: buildStorySparkReport(blockState, scenario, {
      maxSparks,
      includeChaosDeck: args.chaos !== false,
    }),
    seedLabel: blockState.runSeed,
    slotsSimulated: blockState.completedRegularSlots,
  });

  if (args.input !== undefined && args.input !== '') {
    const loaded = loadWireInput(args.input, catalog);
    scenario = loaded.scenario;
    loadNote = `loaded run ${loaded.state.runId} from ${args.input}`;
    blocks.push(makeBlock(loaded.state));
  } else {
    scenario = resolveWireScenario(catalog, { season: args.season, scenario: args.scenario });
    const profile = resolveEraProfile(
      createPackagedData(args.manifest),
      args.profile,
      scenario.eraId,
    );
    const context = createEngineContext();
    const baseSeed = parseWireSeed(args.seed, scenario.id);
    for (let index = 0; index < count; index += 1) {
      const seed =
        index === 0
          ? baseSeed
          : seedSchema.parse(seedFromString(`hoop-wire:${baseSeed}:${String(index)}`));
      let blockState = createRewriteRun({
        runId:
          index === 0
            ? `hoop-wire-${scenario.id}`
            : `hoop-wire-${scenario.id}-${String(index + 1)}`,
        runSeed: seed,
        scenario,
        nowIso: LAB_NOW_ISO,
      });
      while (blockState.completedRegularSlots < slotsWanted && blockState.status !== 'completed') {
        const chunk = Math.min(10, slotsWanted - blockState.completedRegularSlots);
        const advanced = advanceRewriteRegular(blockState, scenario, profile, context, chunk);
        blockState = advanced.state;
        if (advanced.simulatedSlots === 0) break;
      }
      blocks.push(makeBlock(blockState));
    }
  }

  const firstBlock = blocks[0];
  if (firstBlock === undefined) throw new UsageError('lab wire produced no blocks');

  let config: ReturnType<typeof resolveWireAiConfig> = null;
  let configNote: string | null = null;
  if (args.offline !== true) {
    try {
      config = resolveWireAiConfig(args.env ?? process.env, {
        apiKeyEnv: args.apiKeyEnv,
        baseUrl: args.baseUrl,
        model: args.model,
      });
    } catch (error) {
      if (error instanceof WireConfigError) throw new UsageError(error.message);
      throw error;
    }
    if (config === null) {
      configNote =
        'no API key configured (set HOOP_RUSH_WIRE_API_KEY, OPENAI_API_KEY, NVIDIA_API_KEY, or OPENCODE_API_KEY, or pass --api-key-env): deterministic template feed';
    }
  }

  // One model call per block, all running in parallel. Wall time for a
  // batch is roughly the slowest single call, not the sum.
  const generated = await Promise.all(
    blocks.map(async (block, index) => {
      const sparks = block.sparksReport.sparks;
      const template = () => buildTemplateFeed(sparks, era);
      if (sparks.length === 0) {
        return { feed: template(), note: 'no sparks cleared the bar: deterministic template feed' };
      }
      if (args.offline === true) {
        return { feed: template(), note: 'offline flag: deterministic template feed' };
      }
      const activeConfig = config;
      if (activeConfig === null) {
        return {
          feed: template(),
          note: configNote ?? 'no API key configured: deterministic template feed',
        };
      }
      try {
        const feed = await generateWireFeedWithAi({
          sparks,
          era,
          config: activeConfig,
          fetchFn: args.fetchFn,
          sessionId: `hoop-wire-${scenario.id}-${block.seedLabel.slice(0, 8)}-${String(index)}`,
        });
        return {
          feed,
          note: `AI feed via ${activeConfig.model} at ${activeConfig.baseUrl} (Chat Completions v1)`,
        };
      } catch (error) {
        if (error instanceof WireAiError || error instanceof WireFeedValidationError) {
          return {
            feed: template(),
            note: `AI feed unavailable (${error.message}): deterministic template feed`,
          };
        }
        throw error;
      }
    }),
  );
  const feeds = generated.map((entry) => entry.feed);
  const feed = feeds[0];
  if (feed === undefined) throw new UsageError('lab wire produced no feeds');

  const seedLabel = firstBlock.seedLabel;
  const payload = labWireReportSchema.parse({
    schemaVersion: 1,
    command: 'lab wire',
    scenarioId: scenario.id,
    seasonKey: scenario.seasonKey,
    eraId: scenario.eraId,
    mediaEra: era,
    seed: seedLabel,
    count,
    slotsSimulated: firstBlock.slotsSimulated,
    gamesScanned: firstBlock.sparksReport.gamesScanned,
    sparksReport: firstBlock.sparksReport,
    feed,
    feeds,
    timingMs: Math.round(performance.now() - started),
  });

  const details: string[] = [];
  for (const [index, block] of blocks.entries()) {
    const generatedEntry = generated[index];
    if (generatedEntry === undefined) throw new UsageError('lab wire lost a block result');
    if (count > 1) details.push(`Block ${String(index + 1)}/${String(count)}`);
    details.push(
      `${scenario.id} (${scenario.seasonKey} · sim era ${scenario.eraId}) · ${String(block.slotsSimulated)} slots · ${String(block.sparksReport.gamesScanned)} games scanned · seed ${block.seedLabel}`,
      `feed: ${generatedEntry.note}`,
    );
    if (loadNote !== null && index === 0) details.push(loadNote);
    details.push('', 'Story Sparks (JSON):');
    for (const line of JSON.stringify(block.sparksReport.sparks, null, 2).split('\n')) {
      details.push(line);
    }
    details.push('', ...formatWireFeed(generatedEntry.feed));
    if (index < blocks.length - 1) details.push('');
  }

  return makeReport(
    'lab wire',
    {
      scenario: scenario.id,
      season: scenario.seasonKey,
      era,
      seed: seedLabel,
      slots: firstBlock.slotsSimulated,
      count,
      offline: args.offline === true,
      feedSource: feed.source,
    },
    { details, payload },
  );
}
