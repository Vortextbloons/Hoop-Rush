/**
 * Reprobes for the torture report (§3 sign-and-flip neutral package, tank
 * through rollover). Parallel by default: each block is an independent
 * shard run in its own bun process, merged back into torture-probes.json.
 * Shard mode: --probe <signFlipNeutral|tankRollover> --out <path>.
 */
import { spawn } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  applyUniverseCommand,
  createEngineContext,
  createUniverseRuntimeDriver,
  seasonKeyForYear,
  universeEraProfileForSeason,
  buildUniversePatienceBoard,
  type UniverseCommandEnvironment,
} from '@hoop-rush/engine';
import type { UniverseCommand, UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './src/commands/lab-franchise-universe.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile } from './src/commands/data-loader.ts';
import { universeTradeVerdict } from '../../packages/engine/src/franchise-universe/trade-verdict.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const ovr = (p: UniversePlayer) => Math.round(p.summaryRatings.overallRating);

function makeDriver(initial: UniverseState) {
  const packaged = createPackagedData();
  const baseProfile = resolveEraProfile(packaged, undefined, eraIdForSeasonYear(packaged, initial.seasonYear));
  const context = createEngineContext();
  const d = {
    state: initial as UniverseState & { players: UniversePlayer[] },
    n: 0,
    cmd(draft: Record<string, unknown>) {
      d.n += 1;
      const command = {
        ...draft,
        commandId: `cmd-${String(d.n).padStart(5, '0')}`,
        runId: d.state.runId,
        expectedRevision: d.state.revision,
      } as unknown as UniverseCommand;
      const env: UniverseCommandEnvironment = {
        nowIso: NOW,
        profile: universeEraProfileForSeason(baseProfile, {
          seasonYear: d.state.seasonYear,
          baseSeasonYear: d.state.header.startedSeasonYear,
        }),
        context,
        experiment: createUniverseRuntimeDriver(d.state),
      };
      const outcome = applyUniverseCommand(d.state, command, env);
      if (outcome.result.status !== 'accepted')
        return { ok: false, summary: `${command.type}: ${outcome.result.rejection?.code} ${outcome.result.rejection?.message}` };
      d.state = outcome.state as typeof d.state;
      return { ok: true, summary: outcome.result.summary };
    },
  };
  return d;
}

// --- roster-neutral sign-and-flip: signed-this-season CPU player, 1-for-1 + pick
function probeSignFlipNeutral() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-cheese'), teamCount: 30, years: 5, variant: 'franchise' });
  const state = structuredClone(built.state);
  // Roll the calendar to season 2: opening-day rosters are grandfathered
  // from the December-15 lock (their signedSeasonKey is synthetic), so the
  // lock only bites on real in-save signings after the first rollover.
  state.seasonYear += 1;
  state.seasonKey = seasonKeyForYear(state.seasonYear);
  const user = state.userTeamId as string;
  const cpuBench = state.players.filter((p) => (p.teamId as string) !== user).sort((a, b) => ovr(a) - ovr(b))[5]!;
  (cpuBench.contract as unknown as Record<string, unknown>).signedSeasonKey = state.seasonKey;
  const ourWorst = state.players.filter((p) => (p.teamId as string) === user).sort((a, b) => ovr(a) - ovr(b))[0]!;
  const our2nd = state.draftAssets
    .filter((a) => a.kind === 'pick' && a.round === 2 && (a.ownerTeamId as string) === user)
    .sort((a, b) => a.draftYear - b.draftYear)[0];
  const verdict = universeTradeVerdict(state, {
    sides: [
      { teamId: user, playerIds: [ourWorst.playerId], assetIds: our2nd ? [our2nd.pickId] : [] },
      { teamId: cpuBench.teamId, playerIds: [cpuBench.playerId], assetIds: [] },
    ],
  } as never);
  const result = {
    player: `${cpuBench.displayName} (${ovr(cpuBench)}) @${cpuBench.teamId}, signedSeasonKey=${cpuBench.contract.signedSeasonKey}`,
    gave: `${ourWorst.displayName} (${ovr(ourWorst)}) + 2nd`,
    executable: verdict.executable,
    legal: verdict.legal,
    partnerAccepted: verdict.partnerAccepted,
    violations: verdict.violations.map((v) => `${v.code}: ${v.message}`),
  };
  console.log('signFlipNeutral', JSON.stringify(result));
  return result;
}

// --- tank through rollover: patience/demand after progression + next-season
function probeTankRollover() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-tank'), teamCount: 30, years: 5, variant: 'franchise' });
  const driver = makeDriver(structuredClone(built.state));
  const user = driver.state.userTeamId as string;
  const roster = driver.state.players.filter((p) => (p.teamId as string) === user);
  const worst5 = [...roster].sort((a, b) => ovr(a) - ovr(b)).slice(0, 5);
  const stars = [...roster].sort((a, b) => ovr(b) - ovr(a)).slice(0, 3);
  const minuteTargets: Record<string, number> = {};
  for (const p of roster) minuteTargets[p.playerId as string] = worst5.some((w) => w.playerId === p.playerId) ? 38 : 0;
  driver.cmd({ type: 'set-hot-seat-rotation', startingFive: worst5.map((p) => p.playerId), minuteTargets });
  const boardBefore = buildUniversePatienceBoard(driver.state).players.filter((p) => stars.some((s) => s.playerId === p.playerId));
  let guard = 0;
  while (driver.state.history.length < 1 && guard < 200) {
    guard += 1;
    const s = driver.state;
    if (s.phase === 'regular-season')
      driver.cmd({ type: 'advance-hot-seat-regular', slots: Math.min(10, 82 - s.season.completedRegularSlots) });
    else if (s.phase === 'playoffs') driver.cmd({ type: 'advance-hot-seat-playoffs', finish: true });
    else if (s.phase === 'lottery-and-draft') driver.cmd({ type: 'run-hot-seat-draft' });
    else if (s.phase === 'options-extensions-fa') driver.cmd({ type: 'advance-hot-seat-offseason' });
    else if (s.phase === 'progression-and-retirements') driver.cmd({ type: 'advance-hot-seat-progression' });
    else if (s.phase === 'next-season-setup') driver.cmd({ type: 'advance-hot-seat-next-season' });
    else break;
  }
  const s = driver.state;
  const boardAfter = buildUniversePatienceBoard(s).players.filter((p) => stars.some((st) => st.playerId === p.playerId));
  const starState = stars.map((st) => {
    const now = s.players.find((p) => p.playerId === st.playerId) ?? s.freeAgentPlayers.find((p) => p.playerId === st.playerId);
    return {
      name: st.displayName,
      ovr: ovr(st),
      teamNow: now ? (now.teamId as string) : 'GONE',
      starPatience: now?.starPatience ?? null,
      demandStage: (now as unknown as Record<string, unknown> | undefined)?.demandStage ?? null,
    };
  });
  const result = {
    boardBefore: boardBefore.map((p) => ({ name: (p as any).displayName, patience: p.patience, band: p.band })),
    boardAfter: boardAfter.map((p) => ({
      name: (p as any).displayName,
      patience: p.patience,
      band: p.band,
      demanded: p.tradeDemanded,
      summary: p.summary,
    })),
    starsAfterRollover: starState,
    historySeasons: s.history.length,
    userWinsY1: s.history[0]?.standings.find((r) => r.teamId === user)?.wins ?? null,
  };
  console.log('tankRollover', JSON.stringify(result, null, 1));
  return result;
}

// ---------------------------------------------------------------- parallel fan-out
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPROBES = { signFlipNeutral: probeSignFlipNeutral, tankRollover: probeTankRollover } as const;
type ReprobeName = keyof typeof REPROBES;

async function main() {
  const argv = process.argv.slice(2);
  const probeIdx = argv.indexOf('--probe');
  const started = Date.now();
  if (probeIdx >= 0) {
    const name = argv[probeIdx + 1]! as ReprobeName;
    const outIdx = argv.indexOf('--out');
    const fn = REPROBES[name];
    if (fn === undefined) throw new Error(`unknown reprobe "${name}"`);
    writeFileSync(outIdx >= 0 ? argv[outIdx + 1]! : `torture-shard-${name}.json`, JSON.stringify({ [name]: fn() }));
    return;
  }
  const jobsIdx = argv.indexOf('--jobs');
  const cores = availableParallelism();
  const jobs = Math.max(1, Math.min(cores, 2, jobsIdx >= 0 ? Number.parseInt(argv[jobsIdx + 1]!, 10) || cores : cores));
  const names = Object.keys(REPROBES) as ReprobeName[];
  console.log(`[parallel] ${names.length} reprobe(s) on ${jobs} worker(s) (cores=${cores})`);
  const shards = names.map((n) => `torture-shard-${n}.json`);
  if (jobs === 1) {
    names.forEach((name, i) => writeFileSync(shards[i]!, JSON.stringify({ [name]: REPROBES[name]() })));
  } else {
    await Promise.all(
      names.map(
        (name, i) =>
          new Promise<void>((resolve, reject) => {
            const child = spawn(process.execPath, [SCRIPT_PATH, '--probe', name, '--out', shards[i]!], {
              stdio: 'inherit',
              cwd: process.cwd(),
            });
            child.on('error', reject);
            child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`reprobe ${name} exited ${String(code)}`))));
          }),
      ),
    );
  }
  const out: Record<string, unknown> = JSON.parse(readFileSync('torture-probes.json', 'utf8'));
  for (const name of names) Object.assign(out, JSON.parse(readFileSync(`torture-shard-${name}.json`, 'utf8')));
  for (const shard of shards) {
    try {
      unlinkSync(shard);
    } catch {
      /* already gone */
    }
  }
  writeFileSync('torture-probes.json', JSON.stringify(out, null, 1));
  console.log(`DONE reprobe in ${((Date.now() - started) / 1000).toFixed(1)}s wall`);
}

await main();
