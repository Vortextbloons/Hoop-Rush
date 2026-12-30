import {
  advanceRewriteRegular,
  buildRewriteSchedule,
  canPlay,
  classic,
  createEngineContext,
  createRewriteRun,
  fnv1a32,
  hex32,
  slotRequirement,
  toSimulationPlayer,
  validateLineup,
} from '@hoop-rush/engine';
import {
  seedSchema,
  simulationPlayerSchema,
  slotIndexSchema,
  type ClassicDraftCatalog,
  type Seed,
} from '@hoop-rush/data-contracts';
import { parseCount, parseSeed } from '../args.ts';
import { makeReport, EXIT_USAGE_OR_DATA_ERROR, type CliReport } from '../report.ts';
import {
  classicAuditReportSchema,
  rewriteAuditReportSchema,
  sandboxAuditReportSchema,
} from '../report-schemas.ts';
import { createPackagedData, resolveEraProfile, type PackagedData } from './data-loader.ts';
import { loadRewriteCatalogFile } from './wire.ts';

export interface ModeAuditArgs {
  seed?: string;
  samples?: string;
  slots?: string;
  manifest?: string;
}

const AUDIT_NOW_ISO = '2026-01-01T00:00:00.000Z';
const MAX_FAILURE_LINES = 20;

function auditSeed(raw: string | undefined, phrase: string): Seed {
  if (raw !== undefined && raw.trim() !== '')
    return parseSeed(raw.trim(), `--seed must be hex (got "${raw}")`);
  return seedSchema.parse(hex32(fnv1a32(`mode-audit:${phrase}`)).repeat(4));
}

function limitOf(samples: string | undefined): number {
  const parsed = parseCount(samples, '--samples', 0);
  return parsed === 0 ? Number.POSITIVE_INFINITY : parsed;
}

function capped(failures: string[]): string[] {
  return failures.slice(0, MAX_FAILURE_LINES);
}

function packData(manifest: string | undefined): PackagedData {
  return createPackagedData(manifest);
}

export function classicAudit(args: ModeAuditArgs): CliReport {
  const failures: string[] = [];
  const details: string[] = [];
  let data: PackagedData;
  try {
    data = packData(args.manifest);
  } catch (error) {
    return makeReport(
      'classic audit',
      {},
      { failures: [(error as Error).message], exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
  const limit = limitOf(args.samples);
  const entries = [...data.manifest.pools].slice(
    0,
    limit === Number.POSITIVE_INFINITY ? undefined : limit,
  );
  const catalog: ClassicDraftCatalog = [];
  const overallByPool = new Map<string, Map<string, number>>();
  let minSlotCoverage = Number.POSITIVE_INFINITY;
  for (const entry of data.manifest.pools) {
    const pool = data.pool(entry.franchiseId, entry.eraId);
    overallByPool.set(
      `${entry.franchiseId}|${entry.eraId}`,
      new Map(pool.players.map((player) => [player.playerId, player.summaryRatings.overallRating])),
    );
    catalog.push({
      franchiseId: entry.franchiseId,
      eraId: entry.eraId,
      players: pool.players.map((player) => ({
        playerId: player.playerId,
        positions: player.positions.playable,
      })),
    });
  }
  const sorted = classic.sortClassicCatalog(catalog);
  const sortedByKey = new Map(
    sorted.map((entry) => [`${entry.franchiseId}|${entry.eraId}`, entry] as const),
  );
  for (const entry of entries) {
    const full = sortedByKey.get(`${entry.franchiseId}|${entry.eraId}`);
    if (full === undefined) {
      failures.push(`catalog missing entry ${entry.franchiseId}/${entry.eraId}`);
      continue;
    }
    if (full.players.length < 5) {
      failures.push(
        `${entry.franchiseId}/${entry.eraId}: only ${String(full.players.length)} players`,
      );
    }
    const ids = new Set<string>();
    for (const player of full.players) {
      if (ids.has(player.playerId))
        failures.push(`${entry.franchiseId}/${entry.eraId}: duplicate ${player.playerId}`);
      ids.add(player.playerId);
    }
    for (let slot = 0; slot < 5; slot += 1) {
      const requirement = slotRequirement(slotIndexSchema.parse(slot));
      const coverage = full.players.filter((p) => canPlay(p.positions, requirement)).length;
      minSlotCoverage = Math.min(minSlotCoverage, coverage);
      if (coverage === 0)
        failures.push(
          `${entry.franchiseId}/${entry.eraId}: no player can fill slot ${String(slot)} (${requirement})`,
        );
    }
  }
  if (minSlotCoverage === Number.POSITIVE_INFINITY) minSlotCoverage = 0;

  const seed = auditSeed(args.seed, 'classic');
  const runDraft = () => {
    const context = createEngineContext();
    let state = classic.createClassicDraft(
      {
        draftId: 'classic-audit',
        variant: 'ratings',
        seed,
        dataVersion: data.manifest.dataVersion,
        catalog: sorted,
      },
      context,
    );
    const rolls: Array<{ round: number; franchiseId: string; eraId: string }> = [];
    while (state.status === 'drafting') {
      const roll = state.roll;
      if (roll === null) throw new Error('drafting state lost its roll');
      rolls.push({ round: state.round, franchiseId: roll.franchiseId, eraId: roll.eraId });
      const entry = sortedByKey.get(`${roll.franchiseId}|${roll.eraId}`);
      if (entry === undefined)
        throw new Error(`no catalog entry for roll ${roll.franchiseId}/${roll.eraId}`);
      const requirement = slotRequirement(slotIndexSchema.parse(state.round - 1));
      const taken = new Set(state.picks.map((p) => p.playerId));
      const overall = overallByPool.get(`${roll.franchiseId}|${roll.eraId}`);
      const choice = entry.players
        .filter((p) => !taken.has(p.playerId) && canPlay(p.positions, requirement))
        .sort((a, b) => (overall?.get(b.playerId) ?? 0) - (overall?.get(a.playerId) ?? 0))[0];
      if (choice === undefined)
        throw new Error(`no legal pick for round ${String(state.round)} (${requirement})`);
      state = classic.draftClassicPlayer(
        state,
        sorted,
        { playerId: choice.playerId, slotIndex: slotIndexSchema.parse(state.round - 1) },
        context,
      );
    }
    return { state, rolls };
  };

  let rolls: Array<{ round: number; franchiseId: string; eraId: string }> = [];
  let picks: Array<{ round: number; playerId: string; slotIndex: number }> = [];
  let deterministic = false;
  try {
    const first = runDraft();
    const second = runDraft();
    rolls = first.rolls;
    picks = first.state.picks.map((p) => ({
      round: p.round,
      playerId: p.playerId,
      slotIndex: p.slotIndex,
    }));
    deterministic =
      JSON.stringify(first.state.picks.map((p) => p.playerId)) ===
        JSON.stringify(second.state.picks.map((p) => p.playerId)) &&
      JSON.stringify(first.rolls) === JSON.stringify(second.rolls);
    if (!deterministic) failures.push('seeded classic draft is not deterministic across replays');
    const positionsOf = new Map<string, readonly string[]>();
    for (const entry of sorted)
      for (const player of entry.players) positionsOf.set(player.playerId, player.positions);
    const validation = validateLineup({
      assignments: first.state.picks.map((pick) => ({
        slotIndex: pick.slotIndex,
        playerId: pick.playerId,
        positions: [...(positionsOf.get(pick.playerId) ?? [])] as never,
      })),
    } as never);
    if (!validation.ok)
      failures.push(
        `drafted lineup invalid: ${validation.issues.map((i) => i.message).join('; ')}`,
      );
    details.push(
      `seeded draft complete: ${String(picks.length)} picks across ${String(rolls.length)} rolls`,
    );
  } catch (error) {
    failures.push(`seeded draft failed: ${(error as Error).message}`);
  }

  const pass = failures.length === 0;
  const payload = classicAuditReportSchema.parse({
    schemaVersion: 1,
    command: 'classic audit',
    dataVersion: data.manifest.dataVersion,
    catalogEntries: sorted.length,
    poolsChecked: entries.length,
    minSlotCoverage,
    rolls,
    picks,
    deterministic,
    pass,
  });
  return makeReport(
    'classic audit',
    { poolsChecked: entries.length },
    { failures: capped(failures), details, payload },
  );
}

export function sandboxAudit(args: ModeAuditArgs): CliReport {
  let data: PackagedData;
  try {
    data = packData(args.manifest);
  } catch (error) {
    return makeReport(
      'sandbox audit',
      {},
      { failures: [(error as Error).message], exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
  const limit = limitOf(args.samples);
  const entries = data.manifest.pools.slice(
    0,
    limit === Number.POSITIVE_INFINITY ? undefined : limit,
  );
  const failures: string[] = [];
  const perPool = new Map<string, number>();
  let playersChecked = 0;
  for (const entry of entries) {
    const pool = data.pool(entry.franchiseId, entry.eraId);
    const label = `${entry.franchiseId}/${entry.eraId}`;
    for (const player of pool.players) {
      playersChecked += 1;
      const converted = toSimulationPlayer(player);
      const parsed = simulationPlayerSchema.safeParse(converted);
      if (!parsed.success) {
        perPool.set(label, (perPool.get(label) ?? 0) + 1);
        if (failures.length < MAX_FAILURE_LINES)
          failures.push(
            `${label} ${player.playerId}: ${parsed.error.issues[0]?.message ?? 'invalid'}`,
          );
      } else if (parsed.data.positions.length === 0) {
        perPool.set(label, (perPool.get(label) ?? 0) + 1);
        if (failures.length < MAX_FAILURE_LINES)
          failures.push(`${label} ${player.playerId}: no playable positions`);
      }
    }
  }
  const totalFailures = [...perPool.values()].reduce((sum, n) => sum + n, 0);
  const worstPools = [...perPool.entries()]
    .map(([pool, count]) => ({ pool, failures: count }))
    .sort((a, b) => b.failures - a.failures)
    .slice(0, 5);
  const pass = totalFailures === 0;
  const payload = sandboxAuditReportSchema.parse({
    schemaVersion: 1,
    command: 'sandbox audit',
    dataVersion: data.manifest.dataVersion,
    poolsChecked: entries.length,
    playersChecked,
    failures: totalFailures,
    worstPools,
    pass,
  });
  return makeReport(
    'sandbox audit',
    { poolsChecked: entries.length, playersChecked },
    {
      failures: pass ? [] : failures,
      details: [
        `converted ${String(playersChecked)} players across ${String(entries.length)} pools`,
      ],
      payload,
    },
  );
}

export function rewriteAudit(args: ModeAuditArgs): CliReport {
  const failures: string[] = [];
  const details: string[] = [];
  let data: PackagedData;
  try {
    data = packData(args.manifest);
  } catch (error) {
    return makeReport(
      'rewrite audit',
      {},
      { failures: [(error as Error).message], exitCode: EXIT_USAGE_OR_DATA_ERROR },
    );
  }
  const catalog = loadRewriteCatalogFile();
  const slots = Math.min(10, parseCount(args.slots, '--slots', 1));
  const limit = limitOf(args.samples);
  const scenarios = catalog.scenarios.slice(
    0,
    limit === Number.POSITIVE_INFINITY ? undefined : limit,
  );
  const rows: Array<{
    scenarioId: string;
    eraId: string;
    gamesSimulated: number;
    userGames: number;
    wins: number;
    losses: number;
    deterministic: boolean;
  }> = [];

  for (const scenario of scenarios) {
    const seed = auditSeed(args.seed, `rewrite:${scenario.id}`);
    const profile = resolveEraProfile(data, undefined, scenario.eraId);
    const simulate = () => {
      const context = createEngineContext();
      const run = createRewriteRun({
        runId: `rewrite-audit-${scenario.id}`,
        runSeed: seed,
        scenario,
        nowIso: AUDIT_NOW_ISO,
      });
      const advanced = advanceRewriteRegular(run, scenario, profile, context, slots);
      return advanced.state;
    };
    try {
      const state = simulate();
      const replay = simulate();
      const digest = (games: typeof state.games) =>
        JSON.stringify(games.map((g) => [g.homeTeamId, g.awayTeamId, g.homePoints, g.awayPoints]));
      const deterministic = digest(state.games) === digest(replay.games);
      if (!deterministic) failures.push(`${scenario.id}: seeded advance is not deterministic`);
      const schedule = buildRewriteSchedule(scenario, seed);
      const expected = schedule.games.filter((g) => g.slot <= state.completedRegularSlots).length;
      if (state.games.length !== expected) {
        failures.push(
          `${scenario.id}: simulated ${String(state.games.length)} games, schedule expects ${String(expected)}`,
        );
      }
      const teamIds = new Set<string>(scenario.teams.map((t) => t.teamId));
      let userGames = 0;
      let wins = 0;
      let losses = 0;
      for (const game of state.games) {
        if (
          game.homeTeamId === game.awayTeamId ||
          !teamIds.has(game.homeTeamId) ||
          !teamIds.has(game.awayTeamId)
        ) {
          if (failures.length < MAX_FAILURE_LINES)
            failures.push(`${scenario.id}: game ${game.gameId} has illegal teams`);
        }
        const winnerTeamId = game.homePoints > game.awayPoints ? game.homeTeamId : game.awayTeamId;
        if (winnerTeamId === scenario.teamId) wins += 1;
        if (
          winnerTeamId !== scenario.teamId &&
          (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId)
        )
          losses += 1;
        if (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId)
          userGames += 1;
      }
      rows.push({
        scenarioId: scenario.id,
        eraId: scenario.eraId,
        gamesSimulated: state.games.length,
        userGames,
        wins,
        losses,
        deterministic,
      });
    } catch (error) {
      if (failures.length < MAX_FAILURE_LINES)
        failures.push(`${scenario.id}: ${(error as Error).message}`);
      rows.push({
        scenarioId: scenario.id,
        eraId: scenario.eraId,
        gamesSimulated: 0,
        userGames: 0,
        wins: 0,
        losses: 0,
        deterministic: false,
      });
    }
  }
  if (rows.length > 0)
    details.push(`advanced ${String(rows.length)} scenarios × ${String(slots)} slot(s)`);

  const pass = failures.length === 0;
  const payload = rewriteAuditReportSchema.parse({
    schemaVersion: 1,
    command: 'rewrite audit',
    dataVersion: data.manifest.dataVersion,
    slotsPerScenario: slots,
    scenarios: rows,
    pass,
  });
  return makeReport(
    'rewrite audit',
    { scenarios: rows.length, slots },
    { failures: capped(failures), details, payload },
  );
}
