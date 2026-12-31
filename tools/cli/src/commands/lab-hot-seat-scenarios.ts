import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Seed } from '@hoop-rush/data-contracts';
import {
  HOT_SEAT_SCENARIO_IDS,
  createEngineContext,
  createHotSeatScenarioState,
  hotSeatDisplayDollars,
  hotSeatScenarioDefinition,
  parseHotSeatHistoricalCatalog,
  type HotSeatCommandEnvironment,
  type HotSeatHistoricalCatalog,
  type HotSeatScenarioId,
} from '@hoop-rush/engine';
import { UsageError } from '../args.ts';
import { REPO_ROOT, createPackagedData, resolveEraProfile } from './data-loader.ts';

export { HOT_SEAT_SCENARIO_IDS };
export type HotSeatLabScenarioId = HotSeatScenarioId;

export const DEFAULT_HOT_SEAT_HISTORICAL_CATALOG_PATH = resolve(
  REPO_ROOT,
  'apps/web/static/data/hot-seat/catalog.json',
);

export function parseHotSeatLabScenarioId(raw: string): HotSeatLabScenarioId {
  const normalized = raw.trim().toLowerCase();
  const match = HOT_SEAT_SCENARIO_IDS.find((id) => id === normalized);
  if (match === undefined) {
    throw new UsageError(
      `--scenario must be one of ${HOT_SEAT_SCENARIO_IDS.join(', ')} (got "${raw}")`,
    );
  }
  return match;
}

export function eraIdForHotSeatScenarioYear(seasonYear: number): string {
  const decade = Math.floor(seasonYear / 10) * 10;
  return `${String(decade)}s`;
}

export function loadHotSeatHistoricalCatalogForLab(
  catalogPath: string = DEFAULT_HOT_SEAT_HISTORICAL_CATALOG_PATH,
): HotSeatHistoricalCatalog {
  let raw: string;
  try {
    raw = readFileSync(catalogPath, 'utf8');
  } catch (error) {
    throw new UsageError(
      `cannot read Hot Seat historical catalog at ${catalogPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new UsageError(
      `Hot Seat historical catalog at ${catalogPath} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    return parseHotSeatHistoricalCatalog(value);
  } catch (error) {
    throw new UsageError(
      `Hot Seat historical catalog at ${catalogPath} fails validation: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function formatHotSeatScenarioDollars(amountDollars: number, scenarioId?: string): string {
  return `$${(hotSeatDisplayDollars(amountDollars, scenarioId) / 1_000_000).toFixed(1)}M`;
}

export function goalLabelForHotSeatScenario(scenarioId: HotSeatLabScenarioId): string {
  const goal = hotSeatScenarioDefinition(scenarioId).goal;
  const parts: string[] = [];
  if (goal.championships !== undefined)
    parts.push(`${String(goal.championships)} championship${goal.championships === 1 ? '' : 's'}`);
  if (goal.finalsAppearances !== undefined)
    parts.push(
      `${String(goal.finalsAppearances)} Finals appearance${goal.finalsAppearances === 1 ? '' : 's'}`,
    );
  if (goal.conferenceFinalsAppearances !== undefined)
    parts.push(
      `${String(goal.conferenceFinalsAppearances)} conference finals appearance${goal.conferenceFinalsAppearances === 1 ? '' : 's'}`,
    );
  if (goal.playoffSeriesWins !== undefined)
    parts.push(
      `${String(goal.playoffSeriesWins)} playoff series win${goal.playoffSeriesWins === 1 ? '' : 's'}`,
    );
  if (goal.playoffBerths !== undefined)
    parts.push(`${String(goal.playoffBerths)} playoff berth${goal.playoffBerths === 1 ? '' : 's'}`);
  return parts.join(' + ');
}

export interface BuiltHotSeatScenarioRun {
  scenarioId: HotSeatLabScenarioId;
  eraId: string;
  catalogVersion: string;
  title: string;
  goalLabel: string;
  featuredPlayerNames: string[];
  initialState: ReturnType<typeof createHotSeatScenarioState>;
  env: HotSeatCommandEnvironment;
  protectedPlayerIds: string[];
  packaged: ReturnType<typeof createPackagedData>;
}

export function buildHotSeatScenarioRun(args: {
  scenarioId: HotSeatLabScenarioId;
  seed: Seed;
  nowIso: string;
  catalogPath?: string;
  manifest?: string;
}): BuiltHotSeatScenarioRun {
  const definition = hotSeatScenarioDefinition(args.scenarioId);
  const catalog = loadHotSeatHistoricalCatalogForLab(args.catalogPath);
  const eraId = eraIdForHotSeatScenarioYear(definition.seasonYear);
  const packaged = createPackagedData(args.manifest);
  const profile = resolveEraProfile(packaged, undefined, eraId);
  const initialState = createHotSeatScenarioState({
    scenarioId: args.scenarioId,
    runId: `hot-seat-${args.scenarioId}-${args.seed.slice(0, 12)}`,
    catalog,
    runSeed: args.seed,
    nowIso: args.nowIso,
  });
  const env: HotSeatCommandEnvironment = {
    nowIso: args.nowIso,
    profile,
    context: createEngineContext(),
    historicalCatalog: catalog,
  };
  const featured = new Set<string>(definition.featuredPlayerNames);
  const protectedPlayerIds = initialState.players
    .filter(
      (player) => player.teamId === initialState.userTeamId && featured.has(player.displayName),
    )
    .map((player) => player.playerId as string)
    .sort();
  return {
    scenarioId: args.scenarioId,
    eraId,
    catalogVersion: catalog.catalogVersion,
    title: definition.title,
    goalLabel: goalLabelForHotSeatScenario(args.scenarioId),
    featuredPlayerNames: [...definition.featuredPlayerNames],
    initialState,
    env,
    protectedPlayerIds,
    packaged,
  };
}
