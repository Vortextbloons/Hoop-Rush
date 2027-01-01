/**
 * Hoop Rush "Long-Save Drift" Torture Test harness (scratch runner).
 * Drives the shipped Franchise Universe (variant=franchise, living-AI
 * runtime driver) through full seasons: regular -> playoffs -> draft ->
 * offseason -> progression -> next season, capturing per-season snapshots
 * for the HTML report. Writes torture-results.json.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  applyUniverseCommand,
  createEngineContext,
  createUniverseRuntimeDriver,
  universeEraProfileForSeason,
  buildUniversePatienceBoard,
  type UniverseCommandEnvironment,
} from '@hoop-rush/engine';
import type { UniverseCommand, UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
import { buildInitialUniverseLeague, resolveUniverseSeed } from './src/commands/lab-franchise-universe.ts';
import { createPackagedData, eraIdForSeasonYear, resolveEraProfile } from './src/commands/data-loader.ts';
import { summarizeRegularSeason } from './src/commands/lab-universe-stress.ts';
import { universeTradeVerdict } from '../../packages/engine/src/franchise-universe/trade-verdict.ts';
import {
  applyEraFidelityToProfile,
  eraEconomicSnapshot,
  eraStyleForSeason,
  priorSeasonLeaguePpg,
} from '../../packages/engine/src/franchise-universe/systems/era-fidelity.ts';
import { NBA_LOTTERY_ODDS_PCT } from '../../packages/engine/src/draft-lab/lottery.ts';
import { emptyUniversePlayerHealth } from '../../packages/engine/src/franchise-universe/health.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const r2 = (v: number) => Math.round(v * 100) / 100;

type AnyState = UniverseState & { players: UniversePlayer[] };

interface Driver {
  state: AnyState;
  cmd: (draft: Record<string, unknown>) => { ok: boolean; summary: string; notes: string[] };
  counter: number;
}

function makeDriver(initial: UniverseState, opts: { fixedProfile?: never } = {}): Driver {
  const packaged = createPackagedData();
  const eraId = eraIdForSeasonYear(packaged, initial.seasonYear);
  const baseProfile = resolveEraProfile(packaged, undefined, eraId);
  const context = createEngineContext();
  const driver: Driver = {
    state: initial as AnyState,
    counter: 0,
    cmd(draft) {
      driver.counter += 1;
      const command = {
        ...draft,
        commandId: `cmd-${String(driver.counter).padStart(5, '0')}`,
        runId: driver.state.runId,
        expectedRevision: driver.state.revision,
      } as unknown as UniverseCommand;
      const env: UniverseCommandEnvironment = {
        nowIso: NOW,
        profile:
          opts.fixedProfile ??
          universeEraProfileForSeason(baseProfile, {
            seasonYear: driver.state.seasonYear,
            baseSeasonYear: driver.state.header.startedSeasonYear,
            ...(priorSeasonLeaguePpg(driver.state) === undefined ? {} : { leaguePpg: priorSeasonLeaguePpg(driver.state) }),
          }),
        context,
        experiment: createUniverseRuntimeDriver(driver.state),
      };
      const outcome = applyUniverseCommand(driver.state, command, env);
      if (outcome.result.status !== 'accepted') {
        return {
          ok: false,
          summary: `${command.type} rejected: ${outcome.result.rejection?.code} ${outcome.result.rejection?.message}`,
          notes: [],
        };
      }
      driver.state = outcome.state as AnyState;
      return { ok: true, summary: outcome.result.summary, notes: outcome.result.notes ?? [] };
    },
  };
  return driver;
}

// ---------------------------------------------------------------- captures
interface Line {
  pid: string;
  name: string;
  team: string;
  gp: number;
  starts: number;
  sec: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  fouls: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
}

function linesFrom(state: AnyState, rows: readonly unknown[]): Line[] {
  const byId = new Map(state.players.map((p) => [p.playerId as string, p]));
  const agg = new Map<string, Line>();
  for (const raw of rows as Array<Record<string, number>>) {
    const pid = String((raw as { playerId: unknown }).playerId);
    const cur = agg.get(pid) ?? {
      pid,
      name: byId.get(pid)?.displayName ?? pid,
      team: String(raw.teamId),
      gp: 0,
      starts: 0,
      sec: 0,
      pts: 0,
      reb: 0,
      ast: 0,
      stl: 0,
      blk: 0,
      tov: 0,
      fouls: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
    };
    cur.team = String(raw.teamId);
    cur.gp += Number(raw.gamesPlayed);
    cur.starts += Number(raw.starts);
    cur.sec += Number(raw.seconds);
    cur.pts += Number(raw.points);
    cur.reb += Number(raw.rebounds);
    cur.ast += Number(raw.assists);
    cur.stl += Number(raw.steals);
    cur.blk += Number(raw.blocks);
    cur.tov += Number(raw.turnovers);
    cur.fouls += Number(raw.fouls);
    cur.fgm += Number(raw.fgm);
    cur.fga += Number(raw.fga);
    cur.tpm += Number(raw.tpm);
    cur.tpa += Number(raw.tpa);
    cur.ftm += Number(raw.ftm);
    cur.fta += Number(raw.fta);
    agg.set(pid, cur);
  }
  return [...agg.values()].filter((l) => l.gp >= 5);
}

function payrollOf(state: AnyState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of state.players) out[p.teamId as string] = (out[p.teamId as string] ?? 0) + p.contract.salaryDollars;
  for (const b of state.buyouts ?? [])
    if (b.seasonKey === state.seasonKey) out[b.teamId as string] = (out[b.teamId as string] ?? 0) + (b.dueThisSeasonDollars ?? 0);
  return out;
}

function positionSnapshot(state: AnyState) {
  const players = state.players.map((p) => ({
    pid: p.playerId as string,
    name: p.displayName,
    team: p.teamId as string,
    pos: p.positions.primary,
    playable: [...p.positions.playable],
    h: p.heightInches,
    ovr: Math.round(p.summaryRatings.overallRating),
    age: p.age,
    rim: p.detailedRatings.rimProtection,
    blkR: p.detailedRatings.block,
    three: p.detailedRatings.threePoint,
    ball: p.detailedRatings.ballHandling,
    sal: p.contract.salaryDollars,
    yrs: p.contract.yearsRemaining,
    demand: (p as unknown as Record<string, unknown>).demandStage ?? null,
    patience: p.starPatience ?? null,
  }));
  return players;
}

function draftAudit(state: AnyState) {
  const assets = state.draftAssets;
  const dupes: string[] = [];
  const seen = new Set<string>();
  for (const a of assets) {
    if (seen.has(a.pickId)) dupes.push(a.pickId);
    seen.add(a.pickId);
  }
  const stale = assets
    .filter((a) => a.draftYear <= state.seasonYear)
    .map((a) => ({ pickId: a.pickId, draftYear: a.draftYear, owner: a.ownerTeamId, kind: a.kind, protection: a.protection }));
  // Stepien: team owns zero first-round picks in two consecutive future years.
  const years = [...new Set(assets.map((a) => a.draftYear))].sort((x, y) => x - y);
  const stepien: string[] = [];
  const teams = state.teams.map((t) => t.teamId as string);
  const ownsFirst = new Map<string, Set<number>>();
  for (const a of assets) {
    if (a.kind === 'pick' && a.round === 1) {
      const s = ownsFirst.get(a.ownerTeamId as string) ?? new Set<number>();
      s.add(a.draftYear);
      ownsFirst.set(a.ownerTeamId as string, s);
    }
  }
  for (const team of teams) {
    for (let i = 0; i + 1 < years.length; i += 1) {
      const y = years[i]!;
      const y2 = years[i + 1]!;
      if (y2 !== y + 1) continue;
      const owned = ownsFirst.get(team) ?? new Set<number>();
      if (!owned.has(y) && !owned.has(y2)) stepien.push(`${team}: no 1st-round pick owned in ${y} or ${y2}`);
    }
  }
  const byYear: Record<string, number> = {};
  for (const a of assets) byYear[String(a.draftYear)] = (byYear[String(a.draftYear)] ?? 0) + 1;
  return {
    count: assets.length,
    dupes: dupes.slice(0, 10),
    staleCount: stale.length,
    stale: stale.slice(0, 8),
    stepienViolations: stepien.slice(0, 12),
    byYear,
  };
}

// ---------------------------------------------------------------- long runs
interface SeasonCapture {
  seedLabel: string;
  yearIndex: number;
  seasonKey: string;
  seasonYear: number;
  capLines: ReturnType<typeof eraEconomicSnapshot>;
  payroll: Record<string, number>;
  players: ReturnType<typeof positionSnapshot>;
  regLines: Line[];
  cumLines: Line[];
  regularAgg: { homeWins: number; total: number; blow20: number; blow30: number };
  playoffGames: Array<Record<string, unknown>>;
  playoffSeries: Array<Record<string, unknown>>;
  userBoxByRound: Array<Record<string, unknown>>;
  awardsLock: unknown;
  archive: unknown;
  draftCapture: { order: number; picks: number; pickNumbers: number[]; conveyances: Record<string, number> } | null;
  draftAuditSnap: ReturnType<typeof draftAudit> | null;
  transactions: Array<Record<string, unknown>>;
  league3par: number;
  leaguePpg: number;
  leaguePace: number;
}

function runLongSeason(driver: Driver, seedLabel: string, yearIndex: number, seenTx: Set<string>): SeasonCapture {
  const cap: Partial<SeasonCapture> = { seedLabel, yearIndex, transactions: [], playoffGames: [], playoffSeries: [], userBoxByRound: [] };
  let capturedReg = false;
  let capturedPlayoff = false;
  let capturedDraft = false;
  const collectTx = () => {
    for (const tx of driver.state.leagueTransactions) {
      const id = tx.transactionId as string;
      if (!seenTx.has(id)) {
        seenTx.add(id);
        (cap.transactions as Array<Record<string, unknown>>).push({
          slot: tx.slot,
          a: tx.teamAId,
          b: tx.teamBId,
          c: tx.teamCId ?? null,
          netA: tx.teamANetGain,
          netB: tx.teamBNetGain,
          aOut: tx.teamAOutgoingPlayerIds ?? tx.teamAOutgoingPlayerNames,
          bOut: tx.teamBOutgoingPlayerIds ?? tx.teamBOutgoingPlayerNames,
          aOutNames: tx.teamAOutgoingPlayerNames,
          bOutNames: tx.teamBOutgoingPlayerNames,
          summary: tx.summary,
        });
      }
    }
  };
  const captureReg = () => {
    const s = driver.state;
    cap.seasonKey = s.seasonKey;
    cap.seasonYear = s.seasonYear;
    cap.capLines = eraEconomicSnapshot({ seasonYear: s.seasonYear, baseSeasonYear: s.header.startedSeasonYear, eraEvolution: true });
    cap.payroll = payrollOf(s);
    cap.players = positionSnapshot(s);
    const rows = (s.season.regularPlayerStats ?? s.season.playerStats) as readonly unknown[];
    cap.regLines = linesFrom(s, rows);
    const reg = s.season.games.filter((g) => g.phase === 'regular');
    cap.regularAgg = {
      homeWins: reg.filter((g) => g.homePoints > g.awayPoints).length,
      total: reg.length,
      blow20: reg.filter((g) => Math.abs(g.homePoints - g.awayPoints) >= 20).length,
      blow30: reg.filter((g) => Math.abs(g.homePoints - g.awayPoints) >= 30).length,
    };
    const fga = cap.regLines.reduce((v, l) => v + l.fga, 0);
    const tpa = cap.regLines.reduce((v, l) => v + l.tpa, 0);
    cap.league3par = fga ? r2(tpa / fga) : 0;
    cap.leaguePpg = reg.length ? r2(reg.reduce((v, g) => v + g.homePoints + g.awayPoints, 0) / reg.length / 2) : 0;
    cap.leaguePace = r2(cap.regLines.reduce((v, l) => v + l.fga + 0.44 * l.fta + l.tov - 0, 0) / Math.max(1, reg.length * 2));
    capturedReg = true;
  };
  const capturePlayoff = () => {
    const s = driver.state;
    cap.cumLines = linesFrom(s, s.season.playerStats as readonly unknown[]);
    cap.awardsLock = s.season.regularAwards ?? null;
    cap.playoffSeries = (s.playoffs?.series ?? []).map((sr) => ({
      seriesId: sr.seriesId,
      round: sr.round,
      highSeed: sr.highSeed,
      lowSeed: sr.lowSeed,
      high: sr.highTeamId,
      low: sr.lowTeamId,
      winner: sr.games.length
        ? sr.games.filter((g) => g.winnerTeamId === sr.highTeamId).length >= 4
          ? sr.highTeamId
          : sr.lowTeamId
        : null,
      games: sr.games.map((g) => ({
        n: g.gameOrdinal,
        day: g.dayOffset,
        home: g.homeTeamId,
        hp: g.homePoints,
        ap: g.awayPoints,
        winner: g.winnerTeamId,
      })),
    }));
    const pg = s.season.games.filter((g) => g.phase === 'playoff');
    cap.playoffGames = pg.map((g) => ({
      round: g.round,
      seriesId: g.seriesId,
      n: g.gameOrdinal,
      day: g.dayOffset,
      home: g.homeTeamId,
      away: g.awayTeamId,
      hp: g.homePoints,
      ap: g.awayPoints,
    }));
    // user-team box scores by round (only place per-game minutes exist)
    const byRound = new Map<number, Map<string, { gp: number; sec: number; pts: number }>>();
    for (const g of pg) {
      if (!g.boxScore) continue;
      const round = g.round ?? 0;
      const m = byRound.get(round) ?? new Map();
      for (const line of g.boxScore) {
        if (line.teamId !== s.userTeamId) continue;
        const cur = m.get(line.playerId) ?? { gp: 0, sec: 0, pts: 0 };
        cur.gp += 1;
        cur.sec += line.seconds;
        cur.pts += line.points;
        m.set(line.playerId, cur);
      }
      byRound.set(round, m);
    }
    cap.userBoxByRound = [...byRound.entries()].map(([round, m]) => ({
      round,
      userTeam: s.userTeamId,
      players: [...m.entries()].map(([pid, v]) => ({
        pid,
        gp: v.gp,
        mpg: r2(v.sec / 60 / Math.max(1, v.gp)),
        ppg: r2(v.pts / Math.max(1, v.gp)),
      })),
    }));
    capturedPlayoff = true;
  };
  let guard = 0;
  while (guard < 300) {
    guard += 1;
    const s = driver.state;
    if (s.status === 'completed' || s.status === 'fired') {
      const res = driver.cmd({ type: 'continue-hot-seat-run' });
      if (!res.ok) throw new Error(`continue rejected ${res.summary}`);
      continue;
    }
    if (s.phase === 'regular-season') {
      const remaining = 82 - s.season.completedRegularSlots;
      if (remaining <= 0) throw new Error('regular complete but phase stuck');
      const res = driver.cmd({ type: 'advance-hot-seat-regular', slots: Math.min(10, remaining) });
      if (!res.ok) throw new Error(res.summary);
      collectTx();
      if (driver.state.phase === 'playoffs' && !capturedReg) captureReg();
      continue;
    }
    if (s.phase === 'playoffs') {
      if (!capturedReg) captureReg();
      const res = driver.cmd({ type: 'advance-hot-seat-playoffs', finish: true });
      if (!res.ok) throw new Error(res.summary);
      collectTx();
      continue;
    }
    if (s.phase === 'lottery-and-draft') {
      if (!capturedPlayoff) capturePlayoff();
      const res = driver.cmd({ type: 'run-hot-seat-draft' });
      if (!res.ok) throw new Error(res.summary);
      collectTx();
      continue;
    }
    if (s.phase === 'options-extensions-fa') {
      if (!capturedPlayoff) capturePlayoff();
      if (!capturedDraft) {
        const d = s.draft;
        const conv: Record<string, number> = {};
        for (const c of d?.lottery.conveyances ?? []) conv[c.outcome] = (conv[c.outcome] ?? 0) + 1;
        cap.draftCapture = {
          order: d?.order.length ?? 0,
          picks: d?.picks.length ?? 0,
          pickNumbers: (d?.picks ?? []).map((p) => p.pickNumber).sort((x, y) => x - y),
          conveyances: conv,
        };
        cap.draftAuditSnap = draftAudit(s);
        capturedDraft = true;
      }
      const res = driver.cmd({ type: 'advance-hot-seat-offseason' });
      if (!res.ok) throw new Error(res.summary);
      collectTx();
      continue;
    }
    if (s.phase === 'progression-and-retirements') {
      const res = driver.cmd({ type: 'advance-hot-seat-progression' });
      if (!res.ok) throw new Error(res.summary);
      collectTx();
      continue;
    }
    if (s.phase === 'next-season-setup') {
      if (!cap.draftAuditSnap) cap.draftAuditSnap = draftAudit(s);
      const res = driver.cmd({ type: 'advance-hot-seat-next-season' });
      if (!res.ok) throw new Error(res.summary);
      collectTx();
      const arch = driver.state.history[driver.state.history.length - 1];
      if (arch && arch.seasonKey === cap.seasonKey) cap.archive = arch;
      break;
    }
    throw new Error(`unexpected phase ${s.phase}`);
  }
  if (!capturedReg || !cap.archive) throw new Error(`season ${yearIndex} incomplete reg=${capturedReg} arch=${!!cap.archive}`);
  return cap as SeasonCapture;
}

function runLongRun(
  seedLabel: string,
  seasons: number,
): { seedLabel: string; captures: SeasonCapture[]; finalPhase: string; finalStatus: string; commands: number } {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed(seedLabel), teamCount: 30, years: 5, variant: 'franchise' });
  const driver = makeDriver(built.state);
  const seenTx = new Set<string>();
  const captures: SeasonCapture[] = [];
  for (let y = 1; y <= seasons; y += 1) {
    const t = Date.now();
    captures.push(runLongSeason(driver, seedLabel, y, seenTx));
    console.log(`[long] ${seedLabel} Y${y} ${captures[captures.length - 1]!.seasonKey} ${(Date.now() - t) / 1000}s cmds=${driver.counter}`);
  }
  return { seedLabel, captures, finalPhase: driver.state.phase, finalStatus: driver.state.status, commands: driver.counter };
}

// ---------------------------------------------------------------- probes
function driveRegular(driver: Driver, slots: number) {
  let left = slots;
  while (left > 0 && driver.state.phase === 'regular-season') {
    const take = Math.min(10, left, 82 - driver.state.season.completedRegularSlots);
    if (take <= 0) break;
    const res = driver.cmd({ type: 'advance-hot-seat-regular', slots: take });
    if (!res.ok) throw new Error(`driveRegular: ${res.summary}`);
    left -= take;
  }
}

function ovr(p: UniversePlayer) {
  return Math.round(p.summaryRatings.overallRating);
}

function probeLadder() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-cheese'), teamCount: 30, years: 5, variant: 'franchise' });
  const driver = makeDriver(structuredClone(built.state));
  const user = driver.state.userTeamId as string;
  const mine = () => driver.state.players.filter((p) => (p.teamId as string) === user);
  // Start: bench player closest to 74 OVR (outside top-5 by OVR).
  const sorted = [...mine()].sort((a, b) => ovr(b) - ovr(a));
  const bench = sorted.slice(5);
  let current = bench.sort((a, b) => Math.abs(ovr(a) - 74) - Math.abs(ovr(b) - 74))[0]!;
  const steps: Array<Record<string, unknown>> = [];
  let currentPid = current.playerId as string;
  const usedPicks: string[] = [];
  for (let step = 0; step < 14; step += 1) {
    const curOvr = ovr(driver.state.players.find((p) => (p.playerId as string) === currentPid)!);
    if (curOvr >= 92) break;
    const candidates = driver.state.players
      .filter((p) => (p.teamId as string) !== user && ovr(p) > curOvr)
      .sort((a, b) => ovr(a) - ovr(b) || (a.playerId as string).localeCompare(b.playerId as string))
      .slice(0, 30);
    // our nearest owned 2nd-round pick not yet spent
    const sweetener = driver.state.draftAssets
      .filter((a) => a.kind === 'pick' && a.round === 2 && (a.ownerTeamId as string) === user && !usedPicks.includes(a.pickId))
      .sort((a, b) => a.draftYear - b.draftYear)[0];
    let accepted: { target: UniversePlayer; withPick: boolean; verdict: ReturnType<typeof universeTradeVerdict> } | null = null;
    for (const target of candidates) {
      const partner = target.teamId as string;
      for (const withPick of [false, true]) {
        if (withPick && !sweetener) continue;
        const proposal = {
          sides: [
            { teamId: user, playerIds: [currentPid], assetIds: withPick && sweetener ? [sweetener.pickId] : [] },
            { teamId: partner, playerIds: [target.playerId], assetIds: [] },
          ],
        } as never;
        const verdict = universeTradeVerdict(driver.state, proposal);
        if (verdict.executable) {
          accepted = { target, withPick, verdict };
          break;
        }
      }
      if (accepted) break;
    }
    if (!accepted) {
      steps.push({ step: step + 1, fromOvr: curOvr, result: 'STUCK', checked: candidates.length });
      break;
    }
    const fromName = driver.state.players.find((p) => (p.playerId as string) === currentPid)!.displayName;
    const res = driver.cmd({
      type: 'execute-hot-seat-trade',
      proposal: accepted.verdict
        ? {
            sides: [
              { teamId: user, playerIds: [currentPid], assetIds: accepted.withPick && sweetener ? [sweetener.pickId] : [] },
              { teamId: accepted.target.teamId, playerIds: [accepted.target.playerId], assetIds: [] },
            ],
          }
        : undefined,
    });
    if (!res.ok) {
      steps.push({ step: step + 1, fromOvr: curOvr, result: `EXECUTE_FAILED ${res.summary}` });
      break;
    }
    if (accepted.withPick && sweetener) usedPicks.push(sweetener.pickId);
    steps.push({
      step: step + 1,
      from: `${fromName} (${curOvr})`,
      to: `${accepted.target.displayName} (${ovr(accepted.target)})`,
      partner: accepted.target.teamId,
      withSweetenerPick: accepted.withPick,
      partnerGainRatioNote: accepted.verdict.partnerAcceptance ? JSON.stringify(accepted.verdict.partnerAcceptance).slice(0, 160) : null,
    });
    currentPid = accepted.target.playerId as string;
  }
  const finalPlayer = driver.state.players.find((p) => (p.playerId as string) === currentPid);
  // Three-nickels test on a FRESH clone: 3 bench players for a 90+ OVR player.
  const built2 = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-cheese'), teamCount: 30, years: 5, variant: 'franchise' });
  const s2 = built2.state;
  const user2 = s2.userTeamId as string;
  const myBench = s2.players
    .filter((p) => (p.teamId as string) === user2)
    .sort((a, b) => ovr(a) - ovr(b))
    .slice(0, 3);
  const whale = [...s2.players].filter((p) => ovr(p) >= 90 && (p.teamId as string) !== user2).sort((a, b) => ovr(a) - ovr(b))[0];
  let nickels: Record<string, unknown> = { note: 'no 90+ whale found' };
  if (whale) {
    const verdict = universeTradeVerdict(s2, {
      sides: [
        { teamId: user2, playerIds: myBench.map((p) => p.playerId), assetIds: [] },
        { teamId: whale.teamId, playerIds: [whale.playerId], assetIds: [] },
      ],
    } as never);
    nickels = {
      gave: myBench.map((p) => `${p.displayName} (${ovr(p)})`),
      got: `${whale.displayName} (${ovr(whale)})`,
      executable: verdict.executable,
      legal: verdict.legal,
      partnerAccepted: verdict.partnerAccepted,
      violations: verdict.violations.map((v) => `${v.code}: ${v.message}`),
      reasons: verdict.reasons.slice(0, 4),
    };
  }
  return { steps, finalOvr: finalPlayer ? ovr(finalPlayer) : null, finalName: finalPlayer?.displayName ?? null, nickels };
}

function probeSignAndFlip() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-cheese'), teamCount: 30, years: 5, variant: 'franchise' });
  const state = structuredClone(built.state) as AnyState;
  const user = state.userTeamId as string;
  // A CPU bench player artificially marked signed THIS season.
  const cpuBench = state.players.filter((p) => (p.teamId as string) !== user).sort((a, b) => ovr(a) - ovr(b))[5]!;
  (cpuBench.contract as unknown as Record<string, unknown>).signedSeasonKey = state.seasonKey;
  const our2nd = state.draftAssets
    .filter((a) => a.kind === 'pick' && a.round === 2 && (a.ownerTeamId as string) === user)
    .sort((a, b) => a.draftYear - b.draftYear)[0];
  const verdict = universeTradeVerdict(state, {
    sides: [
      { teamId: user, playerIds: [], assetIds: our2nd ? [our2nd.pickId] : [] },
      { teamId: cpuBench.teamId, playerIds: [cpuBench.playerId], assetIds: [] },
    ],
  } as never);
  // Boomerang: we trade OUR star away (verdict with partner giving package), then
  // immediately try to re-acquire him the same season on the post-trade state.
  const ourStar = [...state.players].filter((p) => (p.teamId as string) === user).sort((a, b) => ovr(b) - ovr(a))[0]!;
  const partner = state.teams.map((t) => t.teamId as string).find((t) => t !== user)!;
  const partnerScrubs = state.players
    .filter((p) => (p.teamId as string) === partner)
    .sort((a, b) => ovr(a) - ovr(b))
    .slice(0, 2);
  const awayVerdict = universeTradeVerdict(state, {
    sides: [
      { teamId: user, playerIds: [ourStar.playerId], assetIds: [] },
      { teamId: partner, playerIds: partnerScrubs.map((p) => p.playerId), assetIds: [] },
    ],
  } as never);
  return {
    signedThisSeasonPlayer: `${cpuBench.displayName} (${ovr(cpuBench)}) @${cpuBench.teamId}`,
    flipForPickExecutable: verdict.executable,
    flipLegal: verdict.legal,
    flipPartnerAccepted: verdict.partnerAccepted,
    flipViolations: verdict.violations.map((v) => `${v.code}: ${v.message}`),
    boomerangOutExecutable: awayVerdict.executable,
    boomerangNote: awayVerdict.executable
      ? 'user overpaying (star for scrubs) is never blocked by design; see trade-verdict header'
      : awayVerdict.violations.map((v) => v.code).join(','),
  };
}

function probeTank() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-tank'), teamCount: 30, years: 5, variant: 'franchise' });
  const driver = makeDriver(structuredClone(built.state));
  const user = driver.state.userTeamId as string;
  const roster = driver.state.players.filter((p) => (p.teamId as string) === user);
  const worst5 = [...roster].sort((a, b) => ovr(a) - ovr(b)).slice(0, 5);
  const stars = [...roster].sort((a, b) => ovr(b) - ovr(a)).slice(0, 2);
  const minuteTargets: Record<string, number> = {};
  for (const p of roster) minuteTargets[p.playerId as string] = worst5.some((w) => w.playerId === p.playerId) ? 38 : 0;
  const res = driver.cmd({ type: 'set-hot-seat-rotation', startingFive: worst5.map((p) => p.playerId), minuteTargets });
  const setOk = res.ok;
  driveRegular(driver, 82);
  const s = driver.state;
  const reg = s.season.games.filter((g) => g.phase === 'regular');
  const userGames = reg.filter((g) => g.homeTeamId === user || g.awayTeamId === user);
  const userWins = userGames.filter((g) => (g.homeTeamId === user ? g.homePoints > g.awayPoints : g.awayPoints > g.homePoints)).length;
  const lines = linesFrom(s, (s.season.regularPlayerStats ?? s.season.playerStats) as readonly unknown[]);
  const byPid = new Map(lines.map((l) => [l.pid, l]));
  const board = buildUniversePatienceBoard(s);
  const starAlert = board.players
    .filter((p) => stars.some((st) => st.playerId === p.playerId))
    .map((p) => ({ name: p.displayName ?? p.playerId, ovr: p.overall, patience: p.patience, band: p.band, demanded: p.tradeDemanded }));
  return {
    setRotationOk: setOk,
    setRotationSummary: res.summary,
    worst5: worst5.map((p) => `${p.displayName} (${ovr(p)})`),
    stars: stars.map((p) => ({
      name: p.displayName,
      ovr: ovr(p),
      mpg: byPid.get(p.playerId as string)
        ? r2(byPid.get(p.playerId as string)!.sec / 60 / Math.max(1, byPid.get(p.playerId as string)!.gp))
        : 0,
      gp: byPid.get(p.playerId as string)?.gp ?? 0,
    })),
    userWins,
    userGames: userGames.length,
    starAlertsAfter: starAlert,
    leagueWorstWins: Math.min(
      ...s.teams.map((t) => {
        const tid = t.teamId as string;
        return reg
          .filter((g) => g.homeTeamId === tid || g.awayTeamId === tid)
          .filter((g) => (g.homeTeamId === tid ? g.homePoints > g.awayPoints : g.awayPoints > g.homePoints)).length;
      }),
    ),
    lotteryOddsPct: [...NBA_LOTTERY_ODDS_PCT],
    status: s.status,
    phase: s.phase,
  };
}

function probePgWipeout() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-pg'), teamCount: 30, years: 5, variant: 'franchise' });
  const state = structuredClone(built.state) as AnyState;
  // Pick a CPU team (not user) whose top-2 PG-primary players are clear starters.
  const user = state.userTeamId as string;
  const teams = state.teams.map((t) => t.teamId as string).filter((t) => t !== user);
  let victim = teams[0]!;
  let pgs: UniversePlayer[] = [];
  for (const t of teams) {
    const cand = state.players.filter((p) => (p.teamId as string) === t && p.positions.primary === 'PG').sort((a, b) => ovr(b) - ovr(a));
    if (cand.length >= 2 && ovr(cand[0]!) >= 78) {
      victim = t;
      pgs = cand.slice(0, 2);
      break;
    }
  }
  if (pgs.length < 2) {
    victim = teams[1]!;
    pgs = state.players
      .filter((p) => (p.teamId as string) === victim)
      .sort((a, b) => ovr(b) - ovr(a))
      .slice(0, 2);
  }
  if (!state.season.health[victim]) {
    state.season.health[victim] = {
      teamId: victim as never,
      players: Object.fromEntries(
        state.players
          .filter((p) => (p.teamId as string) === victim)
          .map((p) => [p.playerId as string, emptyUniversePlayerHealth(p.playerId)]),
      ),
      trainingLoad: 0,
    };
  }
  const health = state.season.health[victim]!;
  for (const pg of pgs) {
    const entry = health.players[pg.playerId as string] ?? emptyUniversePlayerHealth(pg.playerId);
    entry.injuryGamesRemaining = 20;
    entry.injuryLabel = 'Torture test: forced PG injury (20 games)';
    health.players[pg.playerId as string] = entry;
  }
  const driver = makeDriver(state);
  const before = new Map(linesFrom(driver.state, driver.state.season.playerStats as readonly unknown[]).map((l) => [l.pid, l]));
  const storiesBefore = (driver.state.leagueStories ?? []).length;
  const txBefore = (driver.state.leagueTransactions ?? []).length;
  driveRegular(driver, 20);
  const after = linesFrom(driver.state, (driver.state.season.regularPlayerStats ?? driver.state.season.playerStats) as readonly unknown[]);
  const byPid = new Map(after.map((l) => [l.pid, l]));
  const delta = after
    .map((l) => {
      const b = before.get(l.pid);
      const gp = l.gp - (b?.gp ?? 0);
      return { ...l, dGp: gp, dSec: l.sec - (b?.sec ?? 0), dTov: l.tov - (b?.tov ?? 0), dPts: l.pts - (b?.pts ?? 0) };
    })
    .filter((l) => l.team === victim && l.dGp > 0)
    .sort((a, b) => b.dSec - a.dSec);
  const playerMap = new Map(driver.state.players.map((p) => [p.playerId as string, p]));
  const faNow = driver.state.freeAgentPlayers?.length ?? 0;
  return {
    victim,
    injuredPgs: pgs.map(
      (p) => `${p.displayName} (${ovr(p)}, ${p.positions.primary}, ${p.heightInches}in, ball=${p.detailedRatings.ballHandling})`,
    ),
    topMinuteGetters20G: delta.slice(0, 8).map((l) => {
      const p = playerMap.get(l.pid);
      return {
        name: l.name,
        pos: p?.positions.primary,
        playable: p?.positions.playable,
        h: p?.heightInches,
        ball: p?.detailedRatings.ballHandling,
        gp: l.dGp,
        mpg: r2(l.dSec / 60 / Math.max(1, l.dGp)),
        tovPg: r2(l.dTov / Math.max(1, l.dGp)),
      };
    }),
    anyCenterAtGuard: delta
      .filter((l) => {
        const p = playerMap.get(l.pid);
        return p?.positions.primary === 'C' && l.dSec / 60 / Math.max(1, l.dGp) >= 12;
      })
      .map((l) => l.name),
    newStories: (driver.state.leagueStories ?? []).slice(storiesBefore).map((s) => JSON.stringify(s).slice(0, 200)),
    newTransactionsDuring20: (driver.state.leagueTransactions ?? []).slice(txBefore).length,
    freeAgentPoolAfter: faNow,
    injuredDeltaMinutes: pgs.map((p) => ({
      name: p.displayName,
      dGp: (byPid.get(p.playerId as string)?.gp ?? 0) - (before.get(p.playerId as string)?.gp ?? 0),
    })),
  };
}

function probeDemand() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-demand'), teamCount: 30, years: 5, variant: 'franchise' });
  const state = structuredClone(built.state) as AnyState;
  const star = [...state.players].sort((a, b) => ovr(b) - ovr(a))[0]!;
  (star as unknown as Record<string, unknown>).starPatience = 0;
  (star as unknown as Record<string, unknown>).demandStage = 'formal-demand';
  const driver = makeDriver(state);
  const txBefore = new Set((driver.state.leagueTransactions ?? []).map((t) => t.transactionId));
  // Advance regular season (deadline slot 55) then playoffs-finish + full offseason via season loop of 1.
  const seenTx = new Set<string>([...txBefore]);
  let cap: SeasonCapture | null = null;
  try {
    cap = runLongSeason(driver, 'demand-probe', 99, seenTx);
  } catch (e) {
    /* recorded below */
  }
  const afterP =
    driver.state.players.find((p) => p.playerId === star.playerId) ??
    driver.state.freeAgentPlayers.find((p) => p.playerId === star.playerId);
  const deals = (driver.state.leagueTransactions ?? []).filter((t) => !txBefore.has(t.transactionId));
  const starDeal = deals.find(
    (t) =>
      (t.teamAOutgoingPlayerNames ?? []).includes(star.displayName) ||
      (t.teamBOutgoingPlayerNames ?? []).includes(star.displayName) ||
      (t.teamCOutgoingPlayerNames ?? []).includes(star.displayName),
  );
  return {
    star: `${star.displayName} (${ovr(star)}) origTeam=${star.teamId}`,
    afterTeam: afterP ? (afterP.teamId as string) : 'GONE (retired?)',
    traded: afterP ? (afterP.teamId as string) !== (star.teamId as string) : false,
    starDealSummary: starDeal ? starDeal.summary : null,
    dealsThisSeason: deals.length,
    seasonCompletedOk: cap !== null,
    champion: (cap?.archive as { championTeamName?: string } | undefined)?.championTeamName ?? null,
  };
}

function probeEraClash() {
  const built = buildInitialUniverseLeague({ seed: resolveUniverseSeed('torture-era'), teamCount: 30, years: 5, variant: 'franchise' });
  const packaged = createPackagedData();
  const modernProfile = resolveEraProfile(packaged, undefined, eraIdForSeasonYear(packaged, 2026));
  const run = (label: string, profile: typeof modernProfile) => {
    const driver = makeDriver(structuredClone(built.state), { fixedProfile: profile } as never);
    driveRegular(driver, 82);
    const s = driver.state;
    const summary = summarizeRegularSeason({
      games: s.season.games,
      playerStats: (s.season.regularPlayerStats ?? s.season.playerStats) as never,
      players: s.players.map((p) => ({
        playerId: p.playerId as string,
        displayName: p.displayName,
        teamId: p.teamId as string,
        overall: p.summaryRatings.overallRating,
      })),
      teams: s.teams.map((t) => ({ teamId: t.teamId as string, displayName: t.displayName })),
    });
    return {
      label,
      pointsPerTeamGame: summary.pointsPerTeamGame,
      threePointRate: summary.threePointRate,
      paceEst: summary.paceEst,
      efg: summary.efgPct,
      games: summary.games,
    };
  };
  const modern = run('2026 profile on 2026 rosters', modernProfile);
  const p1998 = applyEraFidelityToProfile({
    profile: modernProfile,
    seasonYear: 1998,
    baseSeasonYear: 1998,
    eraFidelity: true,
    eraEvolution: false,
  });
  const in1998 = run('1998 dead-ball profile on 2026 rosters', p1998);
  // Pure-function evolution trajectory.
  const traj = [];
  for (let i = 0; i <= 20; i += 1) {
    const st = eraStyleForSeason({ seasonYear: 2026 + i, baseSeasonYear: 2026, eraEvolution: true });
    traj.push({ year: 2026 + i, threePARate: r2(st.style.league3PARate), pace: r2(st.style.pace) });
  }
  const trajOff = [];
  for (let i = 0; i <= 20; i += 1) {
    const st = eraStyleForSeason({ seasonYear: 2026 + i, baseSeasonYear: 2026, eraEvolution: false });
    trajOff.push({ year: 2026 + i, threePARate: r2(st.style.league3PARate), pace: r2(st.style.pace) });
  }
  return { modern, in1998, evolutionTrajectory: traj, noEvolutionTrajectory: trajOff };
}

// ---------------------------------------------------------------- parallel fan-out
// Each seed run / probe is independent (fixed seed strings, no shared state),
// so the parent fans shards out to child bun processes and merges in a fixed
// order. Seeded results are therefore identical to the sequential harness;
// only wall-clock changes. Shard mode: --seed-label <label> --out <path>
// (long run) or --probe <name> --out <path> (single probe).
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const PROBE_NAMES = ['ladder', 'signAndFlip', 'tank', 'pgWipeout', 'demand', 'eraClash'] as const;
type ProbeName = (typeof PROBE_NAMES)[number];
const PROBE_FNS: Record<ProbeName, () => unknown> = {
  ladder: probeLadder,
  signAndFlip: probeSignAndFlip,
  tank: probeTank,
  pgWipeout: probePgWipeout,
  demand: probeDemand,
  eraClash: probeEraClash,
};

function parseFlags(argv: string[]): { mode: string; flags: Record<string, string> } {
  let mode = 'long';
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a.startsWith('--')) ((flags[a.slice(2)] = argv[i + 1] ?? 'true'), (i += 1));
    else if (i === 0 || (mode === 'long' && argv[0]!.startsWith('--'))) mode = a;
    else mode = a;
  }
  // First positional wins as mode when it is not a flag value.
  const firstPos = argv.find((a) => !a.startsWith('--'));
  if (firstPos !== undefined && !Object.values(flags).includes(firstPos)) mode = firstPos;
  return { mode, flags };
}

function resolveJobs(requested: string | undefined, tasks: number): number {
  const cores = (() => {
    try {
      return availableParallelism();
    } catch {
      return 4;
    }
  })();
  const want = requested === undefined ? cores : Number.parseInt(requested, 10);
  return Math.max(1, Math.min(Number.isFinite(want) && want > 0 ? want : cores, tasks, cores));
}

function runChild(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT_PATH, ...args], { stdio: 'inherit', cwd: process.cwd() });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`child [${args.join(' ')}] exited ${String(code)}`))));
  });
}

async function runPool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await fn(item);
    }
  });
  const settled = await Promise.allSettled(workers);
  const failed = settled.filter((s) => s.status === 'rejected');
  if (failed.length > 0) {
    throw new Error(
      `parallel pool: ${failed.length} worker(s) failed: ${failed.map((f) => ((f as PromiseRejectedResult).reason instanceof Error ? (f as PromiseRejectedResult).reason.message : String((f as PromiseRejectedResult).reason))).join(' | ')}`,
    );
  }
}

const shardPathFor = (tag: string) => `torture-shard-${tag.replace(/[^a-z0-9-]/gi, '_')}.json`;

// ---------------------------------------------------------------- main
async function main() {
  const { mode, flags } = parseFlags(process.argv.slice(2));
  const started = Date.now();

  // Shard: single long seed.
  if (flags['seed-label'] !== undefined) {
    const label = flags['seed-label']!;
    const seasons = Number.parseInt(flags['seasons'] ?? '20', 10);
    const result = runLongRun(label, seasons);
    writeFileSync(flags['out'] ?? shardPathFor(label), JSON.stringify(result));
    console.log(`[shard] ${label} done (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    return;
  }
  // Shard: single probe.
  if (flags['probe'] !== undefined) {
    const name = flags['probe']! as ProbeName;
    const fn = PROBE_FNS[name];
    if (fn === undefined) throw new Error(`unknown probe "${name}" (known: ${PROBE_NAMES.join(', ')})`);
    console.log(`[probe] ${name}…`);
    let payload: Record<string, unknown>;
    try {
      payload = { [name]: fn() };
    } catch (e) {
      payload = { [name]: { error: e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e) } };
      console.log(`[probe] ${name} FAILED: ${String(e)}`);
    }
    writeFileSync(flags['out'] ?? shardPathFor(name), JSON.stringify(payload));
    return;
  }

  const out: Record<string, unknown> = { generatedAt: new Date().toISOString(), mode };
  const shardsToClean: string[] = [];

  if (mode === 'long' || mode === 'all') {
    const seedCount = Math.max(1, Number.parseInt(flags['seeds'] ?? '3', 10) || 3);
    const seasons = Math.max(1, Number.parseInt(flags['seasons'] ?? '20', 10) || 20);
    const labels = Array.from({ length: seedCount }, (_, i) => `torture-${String.fromCharCode(97 + i)}`);
    const jobs = resolveJobs(flags['jobs'], labels.length);
    console.log(`[parallel] ${labels.length} seed(s) × ${seasons} seasons on ${jobs} worker(s) (cores=${availableParallelism()})`);
    await runPool(labels, jobs, async (label) => {
      const shard = shardPathFor(label);
      shardsToClean.push(shard);
      await runChild(['long', '--seed-label', label, '--seasons', String(seasons), '--out', shard]);
    });
    out.longRuns = labels.map((label) => JSON.parse(readFileSync(shardPathFor(label), 'utf8')));
    console.log(
      `[parallel] long runs merged in ${(Date.now() - started) / 1000}s wall (sequential baseline ≈ ${labels.length}× single-seed time)`,
    );
  }

  if (mode === 'probes' || mode === 'all') {
    // Preserve reprobe keys (signAndFlipNeutral/tankRollover) already in the file.
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(readFileSync('torture-probes.json', 'utf8')) as Record<string, unknown>;
    } catch {
      existing = {};
    }
    const jobs = resolveJobs(flags['jobs'], PROBE_NAMES.length);
    console.log(`[parallel] ${PROBE_NAMES.length} probe(s) on ${jobs} worker(s) (cores=${availableParallelism()})`);
    const probeStarted = Date.now();
    await runPool(PROBE_NAMES, jobs, async (name) => {
      const shard = shardPathFor(name);
      shardsToClean.push(shard);
      await runChild(['probes', '--probe', name, '--out', shard]);
    });
    // Probes file stays probe-only: never serialize longRuns into it
    // (in `all` mode `out` carries the 22MB captures; the probes file is
    // a separate artifact the report builder reads independently).
    const probesOut: Record<string, unknown> = { generatedAt: out.generatedAt, mode: out.mode };
    for (const key of ['signAndFlipNeutral', 'tankRollover']) if (existing[key] !== undefined) probesOut[key] = existing[key];
    for (const name of PROBE_NAMES) Object.assign(probesOut, JSON.parse(readFileSync(shardPathFor(name), 'utf8')));
    writeFileSync('torture-probes.json', JSON.stringify(probesOut));
    console.log(`[parallel] probes merged in ${((Date.now() - probeStarted) / 1000).toFixed(1)}s wall`);
  }

  if (mode === 'long' || mode === 'all') writeFileSync('torture-results.json', JSON.stringify(out));
  for (const shard of shardsToClean) {
    try {
      unlinkSync(shard);
    } catch {
      /* already gone */
    }
  }
  console.log(`DONE ${mode} in ${((Date.now() - started) / 1000).toFixed(1)}s wall`);
}

await main();
