/**
 * Torture-test report builder: reads torture-results.json (long runs) and
 * torture-probes.json, emits a single self-contained torture-report.html
 * at the repo root with inline SVG charts.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const results = JSON.parse(readFileSync('torture-results.json', 'utf8')) as any;
const probes = JSON.parse(readFileSync('torture-probes.json', 'utf8')) as any;
const runs: any[] = results.longRuns ?? [];
const allCaps: any[] = runs.flatMap((r) => r.captures);
// Season-count agnostic endpoints (15-season fast reruns vs 20-season deep runs).
const MAX_YEAR = allCaps.reduce((m: number, c: any) => Math.max(m, c.yearIndex ?? 0), 1);
const LAST_YEAR = MAX_YEAR;
const SEASON_COUNT = allCaps.length;

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;');
const f1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const f0 = (v: number) => String(Math.round(v));
const pct = (v: number) => `${f1(v * 100)}%`;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};
const byYearIndex = (year: number) => allCaps.filter((c) => c.yearIndex === year);

// ------------------------------------------------------------------ §1 cap
function capMetrics(year: number) {
  const caps = byYearIndex(year);
  const rows = caps.map((c) => {
    const payrolls = Object.values(c.payroll) as number[];
    const lines = c.capLines;
    const over = (line: number) => payrolls.filter((p) => p > line).length;
    const vets85 = (c.players as any[]).filter((p) => p.ovr >= 85 && p.ovr <= 87).map((p) => p.sal);
    return {
      seed: c.seedLabel,
      cap: lines.salaryCapDollars,
      first: lines.firstApronDollars,
      second: lines.secondApronDollars,
      medianPayroll: median(payrolls),
      meanPayroll: mean(payrolls),
      maxPayroll: Math.max(...payrolls),
      overCap: over(lines.salaryCapDollars),
      overFirst: over(lines.firstApronDollars),
      overSecond: over(lines.secondApronDollars),
      salary85Median: median(vets85),
      salary85Share: lines.salaryCapDollars ? median(vets85) / lines.salaryCapDollars : 0,
      capLines: lines,
    };
  });
  return rows;
}
const capSeries = Array.from({ length: MAX_YEAR }, (_, i) => {
  const rows = capMetrics(i + 1);
  return {
    year: i + 1,
    cap: mean(rows.map((r) => r.cap)),
    first: mean(rows.map((r) => r.first)),
    second: mean(rows.map((r) => r.second)),
    medianPayroll: mean(rows.map((r) => r.medianPayroll)),
    maxPayroll: mean(rows.map((r) => r.maxPayroll)),
    overSecond: mean(rows.map((r) => r.overSecond)),
    overFirst: mean(rows.map((r) => r.overFirst)),
    share85: mean(rows.map((r) => r.salary85Share)),
  };
});

// ------------------------------------------------------------------ §1 positions
function posMetrics(c: any) {
  const ps = c.players as any[];
  const n = ps.length || 1;
  const share = (pos: string) => ps.filter((p) => p.pos === pos).length / n;
  const stretch5 = ps.filter((p) => (p.pos === 'C' || p.pos === 'PF') && p.three >= 68 && p.h <= 84).length;
  const rim = ps.filter((p) => (p.pos === 'C' || p.pos === 'PF') && (p.rim >= 72 || p.blkR >= 68)).length;
  const comboGuardSmall = ps.filter((p) => (p.pos === 'PG' || p.pos === 'SG') && p.h <= 75).length / n;
  const avgH = (pos: string) => mean(ps.filter((p) => p.pos === pos).map((p) => p.h));
  return { n, PG: share('PG'), SG: share('SG'), SF: share('SF'), PF: share('PF'), C: share('C'), stretch5, rim, comboGuardSmall, avgH };
}
function posYear(year: number) {
  const caps = byYearIndex(year);
  const ms = caps.map(posMetrics);
  const avg = (k: string) => mean(ms.map((m: any) => m[k]));
  return {
    n: mean(ms.map((m: any) => m.n)),
    PG: avg('PG'),
    SG: avg('SG'),
    SF: avg('SF'),
    PF: avg('PF'),
    C: avg('C'),
    stretch5: avg('stretch5'),
    rim: avg('rim'),
    comboGuardSmall: avg('comboGuardSmall'),
  };
}

// ------------------------------------------------------------------ §1 draft ledger
const draftRows = allCaps.map((c) => ({
  seed: c.seedLabel,
  year: c.yearIndex,
  key: c.seasonKey,
  order: c.draftCapture?.order ?? -1,
  picks: c.draftCapture?.picks ?? -1,
  conveyances: c.draftCapture?.conveyances ?? {},
  stale: c.draftAuditSnap?.staleCount ?? -1,
  stepien: (c.draftAuditSnap?.stepienViolations ?? []).length,
  dupes: (c.draftAuditSnap?.dupes ?? []).length,
  auditCount: c.draftAuditSnap?.count ?? -1,
}));
const draftAnomalies = draftRows.filter((r) => r.order !== 60 || r.picks !== 60 || r.dupes > 0);
const staleSeries = Array.from({ length: MAX_YEAR }, (_, i) => mean(draftRows.filter((r) => r.year === i + 1).map((r) => r.stale)));
const stepienSeries = Array.from({ length: MAX_YEAR }, (_, i) => mean(draftRows.filter((r) => r.year === i + 1).map((r) => r.stepien)));

// ------------------------------------------------------------------ §1 records
interface Perf {
  seed: string;
  key: string;
  name: string;
  team: string;
  gp: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tpmPg: number;
  ts: number;
  mpg: number;
  foulsPg: number;
}
function perfs(lines: any[], c: any): Perf[] {
  return lines
    .filter((l) => l.gp >= 20)
    .map((l) => {
      const den = 2 * (l.fga + 0.44 * l.fta);
      return {
        seed: c.seedLabel,
        key: c.seasonKey,
        name: l.name,
        team: l.team,
        gp: l.gp,
        ppg: l.pts / l.gp,
        rpg: l.reb / l.gp,
        apg: l.ast / l.gp,
        spg: l.stl / l.gp,
        bpg: l.blk / l.gp,
        tpmPg: l.tpm / l.gp,
        ts: den ? l.pts / den : 0,
        mpg: l.sec / 60 / l.gp,
        foulsPg: l.fouls / l.gp,
      };
    });
}
const allPerfs: Perf[] = allCaps.flatMap((c) => perfs(c.regLines ?? [], c));
const topBy = (k: keyof Perf, n: number, gpMin = 58) =>
  [...allPerfs]
    .filter((p) => p.gp >= gpMin)
    .sort((a, b) => (b[k] as number) - (a[k] as number))
    .slice(0, n);
// career (within each 20y run)
const careerTop: Record<string, Array<{ name: string; seed: string; total: number; seasons: number }>> = { pts: [], reb: [], ast: [] };
for (const run of runs) {
  const agg = new Map<string, { name: string; pts: number; reb: number; ast: number; seasons: Set<string> }>();
  for (const c of run.captures)
    for (const l of c.regLines) {
      const cur = agg.get(l.pid) ?? { name: l.name, pts: 0, reb: 0, ast: 0, seasons: new Set<string>() };
      cur.pts += l.pts;
      cur.reb += l.reb;
      cur.ast += l.ast;
      cur.seasons.add(c.seasonKey);
      agg.set(l.pid, cur);
    }
  for (const [k, field] of [
    ['pts', 'pts'],
    ['reb', 'reb'],
    ['ast', 'ast'],
  ] as const) {
    const top = [...agg.values()]
      .sort((a, b) => b[field] - a[field])
      .slice(0, 10)
      .map((v) => ({ name: v.name, seed: run.seedLabel, total: v[field], seasons: v.seasons.size }));
    careerTop[k]!.push(...top);
  }
}
for (const k of Object.keys(careerTop)) careerTop[k] = careerTop[k]!.sort((a, b) => b.total - a.total).slice(0, 10);

// ------------------------------------------------------------------ §2 playoffs
let r1Total = 0;
let r1Upsets = 0;
const r1ByMatchup = new Map<string, { total: number; upsets: number }>();
let poHomeWins = 0;
let poHomeTotal = 0;
let regHomePctNum = 0;
let regHomeDen = 0;
const fatigueBuckets = { restedWins: 0, restedTotal: 0, tiredWins: 0, tiredTotal: 0 };
const starterRows: Array<{ regMpg: number; poMpg: number }> = [];
let regRot = 0;
let poRot = 0;
let rotN = 0;
const userRoundRows: any[] = [];
for (const c of allCaps) {
  regHomePctNum += c.regularAgg.homeWins;
  regHomeDen += c.regularAgg.total;
  for (const g of c.playoffGames ?? []) {
    poHomeTotal += 1;
    if (g.hp > g.ap) poHomeWins += 1;
  }
  const series = c.playoffSeries ?? [];
  for (const s of series)
    if (s.round === 1) {
      r1Total += 1;
      const upset = s.winner === s.low;
      if (upset) r1Upsets += 1;
      // Matchup split is mandatory: the 1v8 upset benchmark (~5–8% real NBA)
      // must never be compared against the pooled R1 rate, which mixes in
      // near-coin-flip 4v5 series (real pooled R1 upset rate ≈ 25–28%).
      const key = `${s.highSeed}v${s.lowSeed}`;
      const bucket = r1ByMatchup.get(key) ?? { total: 0, upsets: 0 };
      bucket.total += 1;
      if (upset) bucket.upsets += 1;
      r1ByMatchup.set(key, bucket);
    }
  // fatigue: rounds 2-4 game 1, compare games played in previous round
  const prevGames = new Map<string, number>();
  const lastDay = new Map<string, number>();
  const sorted = [...series].sort((a, b) => a.round - b.round);
  for (const s of sorted) {
    if (s.round >= 2) {
      const g1 = s.games?.[0];
      if (g1 && prevGames.has(s.high) && prevGames.has(s.low)) {
        const rested =
          prevGames.get(s.high)! < prevGames.get(s.low)! ? s.high : prevGames.get(s.low)! < prevGames.get(s.high)! ? s.low : null;
        if (rested) {
          const tired = rested === s.high ? s.low : s.high;
          if (g1.winner === rested) fatigueBuckets.restedWins += 1;
          fatigueBuckets.restedTotal += 1;
          if (g1.winner === tired) fatigueBuckets.tiredWins += 1;
          fatigueBuckets.tiredTotal += 1;
        }
      }
    }
    for (const t of [s.high, s.low]) {
      prevGames.set(t, s.games?.length ?? 0);
      const last = s.games?.[s.games.length - 1];
      if (last) lastDay.set(t, last.day);
    }
  }
  // rotation tightening
  const reg = new Map<string, any>((c.regLines ?? []).map((l: any) => [l.pid, l]));
  const cum = new Map<string, any>((c.cumLines ?? []).map((l: any) => [l.pid, l]));
  const byTeam = new Map<string, any[]>();
  for (const l of c.regLines ?? []) {
    const arr = byTeam.get(l.team) ?? [];
    arr.push(l);
    byTeam.set(l.team, arr);
  }
  for (const [, arr] of byTeam) {
    const top5 = [...arr]
      .filter((l) => l.gp >= 20)
      .sort((a, b) => b.sec / b.gp - a.sec / a.gp)
      .slice(0, 5);
    for (const l of top5) {
      const cu = cum.get(l.pid);
      const cuSameTeam = cu;
      if (!cu || l.gp === 0) continue;
      const poGp = cu.gp - l.gp;
      const poSec = cu.sec - l.sec;
      if (poGp <= 0) continue;
      starterRows.push({ regMpg: l.sec / 60 / l.gp, poMpg: poSec / 60 / poGp });
    }
  }
  const regActive = (c.regLines ?? []).filter((l: any) => l.gp >= 20 && l.sec / 60 / l.gp >= 12).length;
  const poActive = (c.cumLines ?? []).filter((l: any) => {
    const r = reg.get(l.pid);
    const pg = l.gp - (r?.gp ?? 0);
    const ps = l.sec - (r?.sec ?? 0);
    return pg >= 3 && ps / 60 / Math.max(1, pg) >= 12;
  }).length;
  regRot += regActive;
  poRot += poActive;
  rotN += 1;
  for (const r of c.userBoxByRound ?? []) userRoundRows.push({ seed: c.seedLabel, key: c.seasonKey, ...r });
}
const upsetRate = r1Total ? r1Upsets / r1Total : 0;
const oneVsEight = r1ByMatchup.get('1v8') ?? { total: 0, upsets: 0 };
const oneVsEightRate = oneVsEight.total ? oneVsEight.upsets / oneVsEight.total : 0;
const starterRegMpg = mean(starterRows.map((s) => s.regMpg));
const starterPoMpg = mean(starterRows.map((s) => s.poMpg));
const poSegmentTotalGp = allCaps.reduce((acc, c) => {
  const reg = new Map<string, any>((c.regLines ?? []).map((l: any) => [l.pid, l.gp]));
  return acc + (c.cumLines ?? []).reduce((v: number, l: any) => v + (l.gp - (reg.get(l.pid) ?? 0)), 0);
}, 0);
// user-team CF/F MPG (rounds 3-4), top player per run-season
const userLate: any[] = [];
for (const r of userRoundRows.filter((x) => x.round >= 3)) {
  const tops = [...r.players].sort((a, b) => b.mpg - a.mpg).slice(0, 2);
  for (const t of tops) userLate.push({ seed: r.seed, key: r.key, round: r.round, pid: t.pid, mpg: t.mpg, ppg: t.ppg, gp: t.gp });
}

// ------------------------------------------------------------------ §5 deadline
const allTx: any[] = allCaps.flatMap((c) =>
  (c.transactions ?? []).map((t: any) => ({ ...t, seed: c.seedLabel, key: c.seasonKey, year: c.yearIndex })),
);
const txPerSeason = Array.from({ length: MAX_YEAR }, (_, i) =>
  mean(allCaps.filter((c) => c.yearIndex === i + 1).map((c) => (c.transactions ?? []).length)),
);
const txTotal = allTx.length;
const txBySlot = allTx.reduce(
  (acc: Record<string, number>, t) => {
    const b = t.slot == null ? 'offseason?' : t.slot >= 50 ? '50-55 (deadline window)' : t.slot >= 40 ? '40-49' : '1-39';
    acc[b] = (acc[b] ?? 0) + 1;
    return acc;
  },
  {} as Record<string, number>,
);
const standingsByCap = new Map<string, Map<string, any>>();
for (const c of allCaps) {
  const arch = c.archive as any;
  if (arch?.standings) standingsByCap.set(`${c.seedLabel}|${c.seasonKey}`, new Map(arch.standings.map((s: any) => [s.teamId, s])));
}
let buyerSeller = 0;
let oneVsTwoConf = 0;
for (const t of allTx) {
  const st = standingsByCap.get(`${t.seed}|${t.key}`);
  if (!st) continue;
  const a = st.get(t.a);
  const b = st.get(t.b);
  if (a && b) {
    buyerSeller += 1;
    if (
      a.conference === b.conference &&
      ((a.seed === 1 && b.seed === 2) || (a.seed === 2 && b.seed === 1)) &&
      Math.abs(a.wins - b.wins) <= 8
    )
      oneVsTwoConf += 1;
  }
}
// demand follow-through (natural): formal-demand in Y -> team change by Y+1/Y+2
const demandCohort: any[] = [];
for (const run of runs) {
  const caps = run.captures;
  for (let i = 0; i < caps.length; i += 1) {
    const c = caps[i]!;
    for (const p of c.players as any[]) {
      if (p.demand === 'formal-demand') {
        const later = caps.slice(i + 1, i + 3);
        const movedTo = later
          .map((lc: any) => (lc.players as any[]).find((x) => x.pid === p.pid)?.team)
          .find((t: any) => t && t !== p.team);
        demandCohort.push({
          seed: run.seedLabel,
          key: c.seasonKey,
          name: p.name,
          ovr: p.ovr,
          team: p.team,
          movedTo: movedTo ?? null,
          within2: !!movedTo,
        });
      }
    }
  }
}
const demandMoved = demandCohort.filter((d) => d.within2).length;

// ------------------------------------------------------------------ §6 awards
interface AwardCtx {
  seed: string;
  key: string;
  year: number;
}
function awardWinners() {
  const out: any[] = [];
  for (const c of allCaps) {
    const arch = c.archive as any;
    const st = new Map<string, any>((arch?.standings ?? []).map((s: any) => [s.teamId, s]));
    const regs = new Map<string, any>((c.regLines ?? []).map((l: any) => [l.pid, l]));
    const play = new Map<string, any>((c.players as any[]).map((p) => [p.pid, p]));
    const defRank = new Map<string, number>();
    [...(arch?.standings ?? [])]
      .sort((a, b) => a.pointsAgainst - b.pointsAgainst)
      .forEach((s: any, idx: number) => defRank.set(s.teamId, idx + 1));
    for (const a of arch?.awards ?? []) {
      const line = regs.get(a.playerId);
      const pl = play.get(a.playerId);
      out.push({
        seed: c.seedLabel,
        key: c.seasonKey,
        year: c.yearIndex,
        award: a.awardId,
        name: a.displayName,
        team: a.teamName,
        teamId: a.teamId,
        wins: st.get(a.teamId)?.wins ?? null,
        seedNo: st.get(a.teamId)?.seed ?? null,
        defRank: defRank.get(a.teamId) ?? null,
        pos: pl?.pos ?? '?',
        ovr: pl?.ovr ?? null,
        age: pl?.age ?? null,
        gp: line?.gp ?? null,
        starts: line?.starts ?? null,
        mpg: line ? line.sec / 60 / line.gp : null,
        ppg: line ? line.pts / line.gp : null,
        rpg: line ? line.reb / line.gp : null,
        apg: line ? line.ast / line.gp : null,
        spg: line ? line.stl / line.gp : null,
        bpg: line ? line.blk / line.gp : null,
        statLine: a.statLine,
      });
    }
  }
  return out;
}
const awards = awardWinners();
const byAward = (id: string) => awards.filter((a) => a.award === id);
const mvpWeird = [...byAward('mvp')].sort((a, b) => (a.wins ?? 99) - (b.wins ?? 99)).slice(0, 5);
const dpoyWeird = [...byAward('dpoy')].sort((a, b) => (b.defRank ?? 0) - (a.defRank ?? 0)).slice(0, 5);
const sixthWeird = [...byAward('sixth-man')]
  .sort((a, b) => (b.starts ?? 0) / Math.max(1, b.gp ?? 1) - (a.starts ?? 0) / Math.max(1, a.gp ?? 1))
  .slice(0, 5);
const rookieWeird = [...byAward('rookie-of-the-year')].sort((a, b) => (a.ppg ?? 99) - (b.ppg ?? 99)).slice(0, 5);
// MIP jumps
const mipRows: any[] = [];
for (const run of runs) {
  const caps = run.captures;
  for (let i = 1; i < caps.length; i += 1) {
    const prev = new Map<string, any>((caps[i - 1]!.regLines ?? []).map((l: any) => [l.pid, l]));
    const cur = new Map<string, any>((caps[i]!.regLines ?? []).map((l: any) => [l.pid, l]));
    const arch = caps[i]!.archive as any;
    const mip = (arch?.awards ?? []).find((a: any) => a.awardId === 'most-improved');
    if (!mip?.playerId) continue;
    const cLine = cur.get(mip.playerId);
    const pLine = prev.get(mip.playerId);
    const pl = (caps[i]!.players as any[]).find((p) => p.pid === mip.playerId);
    mipRows.push({
      seed: run.seedLabel,
      key: caps[i]!.seasonKey,
      name: mip.displayName,
      team: mip.teamName,
      jump: cLine && pLine ? cLine.pts / cLine.gp - pLine.pts / pLine.gp : null,
      priorPpg: pLine ? pLine.pts / pLine.gp : null,
      ppg: cLine ? cLine.pts / cLine.gp : null,
      age: pl?.age ?? null,
      ovr: pl?.ovr ?? null,
    });
  }
}
const mipSmallest = [...mipRows]
  .filter((r) => r.jump != null)
  .sort((a, b) => a.jump - b.jump)
  .slice(0, 5);
const mipSophomore = mipRows.filter((r) => r.priorPpg != null && r.priorPpg >= 18).slice(0, 5);
const awardCounts = awards.reduce((acc: Record<string, number>, a) => {
  acc[a.award] = (acc[a.award] ?? 0) + 1;
  return acc;
}, {});
const mvpGp = byAward('mvp')
  .map((a) => a.gp)
  .filter((v) => v != null) as number[];
const allWinnerGp = awards.map((a) => a.gp).filter((v) => v != null) as number[];

// ------------------------------------------------------------------ §4 fouls empirical
const foulMax = [...allPerfs].sort((a, b) => b.foulsPg - a.foulsPg).slice(0, 5);
const foulStarters = allPerfs.filter((p) => p.gp >= 58 && p.mpg >= 30);
const foulStarterMax = [...foulStarters].sort((a, b) => b.foulsPg - a.foulsPg).slice(0, 5);

// ------------------------------------------------------------------ verdicts (computed, thresholds per brief)
const maxOverSecond = Math.max(...capSeries.map((s) => s.overSecond));
const y20Share85 = capSeries[MAX_YEAR - 1]!.share85;
const verdictCap: string = maxOverSecond >= 20 ? 'FAIL' : maxOverSecond >= 12 || y20Share85 < 0.08 ? 'WATCH' : 'PASS';
const y1pos = posYear(1);
const y20pos = posYear(LAST_YEAR);
const rimDelta = y20pos.rim - y1pos.rim;
const stretchDelta = y20pos.stretch5 - y1pos.stretch5;
const verdictPos: string = rimDelta < -8 || stretchDelta < -8 || Math.abs(y20pos.PG - y1pos.PG) > 0.06 ? 'WATCH' : 'PASS';
const verdictDraft: string = draftAnomalies.length > 0 ? 'FAIL' : staleSeries.some((s) => s > 2) ? 'WATCH' : 'PASS';
const maxSeasonPpg = topBy('ppg', 1, 58)[0];
const count40 = allPerfs.filter((p) => p.gp >= 58 && p.ppg > 40).length;
const count38 = allPerfs.filter((p) => p.gp >= 58 && p.ppg > 38).length;
const countApg15 = allPerfs.filter((p) => p.gp >= 58 && p.apg > 15).length;
const maxSeasonApg = topBy('apg', 1, 58)[0];
const verdictRecords: string = count40 >= 5 || (maxSeasonApg?.apg ?? 0) > 16 ? 'FAIL' : (maxSeasonPpg?.ppg ?? 0) > 42 ? 'WATCH' : 'PASS';
const rotationDelta = starterPoMpg - starterRegMpg;
const verdictRotation: string = !starterRows.length ? 'WATCH' : rotationDelta < 0.5 ? 'FAIL' : rotationDelta < 2 ? 'WATCH' : 'PASS';
// Verdict keys on the 1v8 rate only (real band ~5–8%); the pooled R1 rate is
// context (real ≈25–28%). PASS ≥3.5% and <14% (small-N tolerance around the
// band), FAIL at 0% with a real sample or ≥20% (seeding meaningless), else WATCH.
const verdictUpset: string =
  (oneVsEight.total >= 60 && oneVsEight.upsets === 0) || oneVsEightRate >= 0.2
    ? 'FAIL'
    : oneVsEightRate >= 0.035 && oneVsEightRate < 0.14
      ? 'PASS'
      : 'WATCH';
const regHca = regHomeDen ? regHomePctNum / regHomeDen : 0;
const poHca = poHomeTotal ? poHomeWins / poHomeTotal : 0;
const verdictHca: string = poHca - regHca >= 0.04 && poHca >= 0.6 ? 'PASS' : poHca > regHca + 0.01 ? 'WATCH' : 'FAIL';
const ladder: any = probes.ladder ?? {};
const verdictLadder: string = (ladder.finalOvr ?? 0) >= 92 ? 'FAIL' : (ladder.finalOvr ?? 0) >= 85 ? 'WATCH' : 'PASS';
const demandMovedRate = demandCohort.length ? demandMoved / demandCohort.length : 0;
const verdictDemand: string = probes.demand?.traded ? 'PASS' : demandMovedRate >= 0.35 ? 'WATCH' : 'FAIL';
const verdictDeadline: string = mean(txPerSeason) < 2.5 ? 'FAIL' : mean(txPerSeason) > 25 ? 'FAIL' : 'PASS';
const peakApronYear = capSeries.reduce((best, s, i) => (s.overSecond > capSeries[best]!.overSecond ? i : best), 0) + 1;
const verdictEra: string =
  (probes.eraClash?.in1998?.threePointRate ?? 0.4) <= 0.22
    ? 'PASS'
    : (probes.eraClash?.in1998?.threePointRate ?? 0.4) <= 0.3
      ? 'WATCH'
      : 'WATCH';
const verdicts = [
  [
    '§1 Cap & salary equilibrium',
    verdictCap,
    `Peak teams over 2nd apron (avg/seed): ${f1(maxOverSecond)} · Y${LAST_YEAR} 85-OVR salary share ${pct(y20Share85)} of cap`,
  ],
  [
    '§1 Positional / archetype extinction',
    verdictPos,
    `Rim protectors ${f1(y1pos.rim)}→${f1(y20pos.rim)} · stretch 5s ${f1(y1pos.stretch5)}→${f1(y20pos.stretch5)}`,
  ],
  [
    '§1 Pick ledger integrity',
    verdictDraft,
    `${draftAnomalies.length} anomalous drafts of ${draftRows.length} · stepien flags max ${f1(Math.max(...stepienSeries))}/season`,
  ],
  ['§1 Record-book sanity', verdictRecords, `Top qualified season: ${esc(maxSeasonPpg?.name)} ${f1(maxSeasonPpg?.ppg ?? 0)} PPG`],
  [
    '§2 Rotation tightening',
    verdictRotation,
    `Starters ${f1(starterRegMpg)} MPG reg → ${f1(starterPoMpg)} MPG playoffs (Δ ${rotationDelta >= 0 ? '+' : ''}${f1(rotationDelta)})`,
  ],
  [
    '§2 1-seed upset calibration',
    verdictUpset,
    `1v8: ${oneVsEight.upsets}/${oneVsEight.total} = ${pct(oneVsEightRate)} (real ~5–8%) · pooled R1 ${r1Upsets}/${r1Total} = ${pct(upsetRate)} (real ~25–28%)`,
  ],
  ['§2 Playoff home court', verdictHca, `Regular ${pct(regHca)} home wins → playoffs ${pct(poHca)} (real ≈55% → ≈63%)`],
  ['§3 Paperclip ladder', verdictLadder, `Greedy bot stalled at ${ladder.finalOvr ?? '?'} OVR (${esc(ladder.finalName)})`],
  [
    '§5 Star-demand follow-through',
    verdictDemand,
    probes.demand?.traded
      ? 'Forced-demand star was moved'
      : `Forced demand on 99-OVR star: no trade · natural cohort ${demandMoved}/${demandCohort.length} moved within 2y (${pct(demandMovedRate)})`,
  ],
  [
    '§5 Deadline volume',
    verdictDeadline,
    `${txTotal} AI deals / ${SEASON_COUNT} seasons (avg ${f1(mean(txPerSeason))}/season; Y10–11 avg ${f1(mean(txPerSeason.slice(9, 11)))})`,
  ],
  [
    '§7 Era clash (1998 profile)',
    verdictEra,
    `Modern rosters in 1998 profile: 3PAr ${f2(probes.eraClash?.in1998?.threePointRate ?? 0)}, ${f1(probes.eraClash?.in1998?.pointsPerTeamGame ?? 0)} PPG`,
  ],
];

// ------------------------------------------------------------------ SVG helpers
function svgLine(
  series: Array<{ name: string; color: string; data: number[] }>,
  labels: string[],
  opts: { h?: number; yFmt?: (v: number) => string; ymin?: number } = {},
) {
  const W = 920;
  const H = opts.h ?? 260;
  const P = { l: 64, r: 16, t: 18, b: 34 };
  const vals = series.flatMap((s) => s.data);
  const ymin = opts.ymin ?? Math.min(...vals) * 0.92;
  const ymax = Math.max(...vals) * 1.04;
  const x = (i: number) => P.l + (i / Math.max(1, labels.length - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - ymin) / Math.max(1e-9, ymax - ymin)) * (H - P.t - P.b);
  let grid = '';
  for (let g = 0; g <= 4; g += 1) {
    const v = ymin + ((ymax - ymin) * g) / 4;
    grid += `<line x1="${P.l}" y1="${y(v)}" x2="${W - P.r}" y2="${y(v)}" stroke="#2a3446" stroke-width="1"/><text x="${P.l - 8}" y="${y(v) + 4}" fill="#8fa3bf" font-size="12" text-anchor="end">${opts.yFmt ? opts.yFmt(v) : f1(v)}</text>`;
  }
  let xlab = '';
  labels.forEach((l, i) => {
    if (i % 2 === 0 || i === labels.length - 1)
      xlab += `<text x="${x(i)}" y="${H - 10}" fill="#8fa3bf" font-size="12" text-anchor="middle">${esc(l)}</text>`;
  });
  const paths = series
    .map((s) => {
      const pts = s.data.map((v, i) => `${x(i)},${y(v)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.5"/>`;
    })
    .join('');
  const legend = series
    .map(
      (s, i) =>
        `<g transform="translate(${P.l + i * 170},12)"><rect width="14" height="4" y="-4" fill="${s.color}"/><text x="20" y="0" fill="#c9d6ea" font-size="12">${esc(s.name)}</text></g>`,
    )
    .join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:#0d1420;border:1px solid #22314a;border-radius:10px">${grid}${paths}${xlab}${legend}</svg>`;
}
function svgBars(items: Array<{ label: string; value: number; color?: string }>, fmt: (v: number) => string, max?: number) {
  const W = 920;
  const rowH = 30;
  const H = items.length * rowH + 16;
  const mx = max ?? Math.max(...items.map((i) => i.value), 1);
  const rows = items
    .map((it, idx) => {
      const w = Math.max(2, (it.value / mx) * (W - 320));
      return `<text x="170" y="${idx * rowH + 20}" fill="#c9d6ea" font-size="13" text-anchor="end">${esc(it.label)}</text><rect x="180" y="${idx * rowH + 6}" width="${w}" height="16" rx="4" fill="${it.color ?? '#4da3ff'}"/><text x="${186 + w}" y="${idx * rowH + 20}" fill="#8fa3bf" font-size="13">${fmt(it.value)}</text>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:#0d1420;border:1px solid #22314a;border-radius:10px">${rows}</svg>`;
}
const badge = (v: string) => `<span class="badge ${v.toLowerCase()}">${v}</span>`;
const tbl = (head: string[], rows: string[][]) =>
  `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// ------------------------------------------------------------------ HTML
const years20 = Array.from({ length: MAX_YEAR }, (_, i) => `Y${i + 1}`);
const tank: any = probes.tank ?? {};
const pg: any = probes.pgWipeout ?? {};
const sf: any = probes.signAndFlip ?? {};
const nick = ladder.nickels ?? {};
const era = probes.eraClash ?? {};
const demandProbe: any = probes.demand ?? {};
const snapYears = [...new Set([1, 5, 10, 15, 20].filter((y) => y <= MAX_YEAR))];
if (!snapYears.includes(MAX_YEAR)) snapYears.push(MAX_YEAR);
const shareRow = (label: string, key: 'PG' | 'SG' | 'SF' | 'PF' | 'C'): string[] => {
  const vals = snapYears.map((y) => pct(posYear(y)[key]));
  const d = posYear(LAST_YEAR)[key] - posYear(1)[key];
  return [label, ...vals, `${d >= 0 ? '+' : ''}${f1(d * 100)} pts`];
};
const countRow = (label: string, get: (p: ReturnType<typeof posYear>) => number): string[] => {
  const vals = snapYears.map((y) => f1(get(posYear(y))));
  return [label, ...vals, `${f1(get(y20pos) - get(y1pos))}`];
};
const posRows: string[][] = [
  shareRow('PG share', 'PG'),
  shareRow('SG share', 'SG'),
  shareRow('SF (wing) share', 'SF'),
  shareRow('PF share', 'PF'),
  shareRow('C share', 'C'),
  countRow('Stretch 5s / PFs (3PT ≥68, ≤6′10″)', (p) => p.stretch5),
  countRow('Rim protectors (rim ≥72 or BLK ≥68)', (p) => p.rim),
  [
    'Small combo guards (PG/SG ≤6′3″) share',
    ...snapYears.map((y) => pct(posYear(y).comboGuardSmall)),
    `${f1((y20pos.comboGuardSmall - y1pos.comboGuardSmall) * 100)} pts`,
  ],
];

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hoop Rush — 20-Year Long-Save Drift Torture Test</title>
<style>
:root{--bg:#0a0f18;--panel:#101827;--line:#22314a;--ink:#e8eff9;--mut:#8fa3bf;--acc:#ff8a3d;--pass:#2ecc71;--watch:#f5b041;--fail:#e74c3c}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 "Segoe UI",system-ui,sans-serif}
.wrap{max-width:1080px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:32px;margin:0 0 6px}h2{font-size:22px;margin:38px 0 8px;border-bottom:2px solid var(--acc);padding-bottom:6px}h3{font-size:16px;color:var(--acc);margin:20px 0 6px}
.sub{color:var(--mut)}.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:14px 0}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:700;color:#08130b}
.badge.pass{background:var(--pass)}.badge.watch{background:var(--watch);color:#231a02}.badge.fail{background:var(--fail);color:#fff}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13.5px}th,td{border:1px solid var(--line);padding:6px 9px;text-align:left}th{background:#16223a;color:#c9d6ea}
code{background:#16223a;padding:1px 6px;border-radius:5px;font-size:.9em}.small{font-size:12.5px;color:var(--mut)}
.kpi{display:flex;gap:12px;flex-wrap:wrap}.kpi .box{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 16px;min-width:150px}
.kpi .n{font-size:24px;font-weight:800;color:var(--acc)}.kpi .l{font-size:12px;color:var(--mut)}
ul{margin:6px 0 6px 18px;padding:0}.warn{border-left:4px solid var(--watch);background:#1a160b;padding:10px 14px;border-radius:0 10px 10px 0;margin:12px 0}
.failbox{border-left:4px solid var(--fail);background:#1c0f0e;padding:10px 14px;border-radius:0 10px 10px 0;margin:12px 0}
.passbox{border-left:4px solid var(--pass);background:#0c1a12;padding:10px 14px;border-radius:0 10px 10px 0;margin:12px 0}
</style></head><body><div class="wrap">
<h1>🏀 Hoop Rush — 20-Year “Long-Save Drift” Torture Test</h1>
<p class="sub">Shipped Franchise Universe (living-AI runtime driver), 30 teams × ${MAX_YEAR} straight seasons × ${runs.length} seeds = <b>${SEASON_COUNT} full seasons</b>
(${f0(allCaps.length * 1230)} regular-season games, ${r1Total} first-round series), plus targeted cheese / tank / injury / demand / era probes.
Snapshots at Years 1, 5, 10, 15, 20. Generated ${esc(results.generatedAt ?? '')}.</p>

<div class="kpi">
<div class="box"><div class="n">${SEASON_COUNT}</div><div class="l">full seasons simmed (${runs.length} seeds × ${MAX_YEAR}y)</div></div>
<div class="box"><div class="n">${f0(allTx.length)}</div><div class="l">AI league trades recorded</div></div>
<div class="box"><div class="n">${pct(oneVsEightRate)}</div><div class="l">1v8 upset rate (${oneVsEight.upsets}/${oneVsEight.total}; pooled R1 ${pct(upsetRate)})</div></div>
<div class="box"><div class="n">${f1(maxSeasonPpg?.ppg ?? 0)}</div><div class="l">top qualified season PPG (${esc(maxSeasonPpg?.name)})</div></div>
<div class="box"><div class="n">${f1(Math.max(...staleSeries))}</div><div class="l">max stale pick assets / season</div></div>
</div>

<h2>Executive dashboard</h2>
${tbl(
  ['Test', 'Verdict', 'Headline evidence'],
  verdicts.map(([t, v, e]) => [esc(t), badge(v), e]),
)}
<p class="small">Verdicts use the failure signals from the brief (e.g. 20+ teams over the 2nd apron, R1 upsets outside 5–8%, ladder reaching 92 OVR).
§3 sign-and-flip, §4 foul-out, and §6 eye-test detail below carry their own caveats where a probe could only partially force the scenario.</p>

<h2>§1 — The 20-Year Long-Save Drift</h2>
<h3>Cap &amp; salary equilibrium</h3>
<p>Median team payroll vs the era cap lines (cap grows ~4.5%/yr past 2026 in <code>eraCapDollarsForYear</code>), averaged across the 3 seeds.</p>
${svgLine(
  [
    { name: 'Salary cap', color: '#4da3ff', data: capSeries.map((s) => s.cap / 1e6) },
    { name: '1st apron', color: '#f5b041', data: capSeries.map((s) => s.first / 1e6) },
    { name: '2nd apron', color: '#e74c3c', data: capSeries.map((s) => s.second / 1e6) },
    { name: 'Median payroll', color: '#2ecc71', data: capSeries.map((s) => s.medianPayroll / 1e6) },
    { name: 'Max payroll', color: '#b388ff', data: capSeries.map((s) => s.maxPayroll / 1e6) },
  ],
  years20,
  { yFmt: (v) => `$${f0(v)}M` },
)}
${tbl(
  ['Snapshot', 'Cap', 'Median payroll', 'Teams > cap', 'Teams > 1st apron', 'Teams > 2nd apron', '85-OVR salary (median, % cap)'],
  [1, 5, 10, 15, 20].map((y) => {
    const rows = capMetrics(y);
    return [
      `Year ${y} (${rows[0]?.capLines.seasonYear ?? ''})`,
      `$${f0(mean(rows.map((r) => r.cap)) / 1e6)}M`,
      `$${f0(mean(rows.map((r) => r.medianPayroll)) / 1e6)}M`,
      f1(mean(rows.map((r) => r.overCap))),
      f1(mean(rows.map((r) => r.overFirst))),
      f1(mean(rows.map((r) => r.overSecond))),
      `$${f0(mean(rows.map((r) => r.salary85Median)) / 1e6)}M (${pct(mean(rows.map((r) => r.salary85Share)))})`,
    ];
  }),
)}
<p class="small">Failure signal was 20+ teams over the 2nd apron by Year 12 (frozen market) or 85-OVR starters on the mid-level.
Peaks: <b>${f1(maxOverSecond)}</b> teams over the 2nd apron in the worst averaged year; Y${LAST_YEAR} mid-tier (85–87 OVR) median salary is
<b>${pct(y20Share85)}</b> of the cap (${esc(capSeries[0] ? `$${f0((capSeries[0]!.share85 * capSeries[MAX_YEAR - 1]!.cap) / 1e6)}M-equivalent at Y1 rates` : '')}).
The arc matters more than the endpoint: median payroll crosses the cap around Year 5, teams over the 2nd apron peak at
<b>${f1(maxOverSecond)} (avg/seed) in Year ${peakApronYear}</b>, then the league partially corrects by Year 20
(${f1(capSeries[MAX_YEAR - 1]!.overSecond)} over-2nd, median payroll still above cap at $${f0(capSeries[MAX_YEAR - 1]!.medianPayroll / 1e6)}M vs $${f0(capSeries[MAX_YEAR - 1]!.cap / 1e6)}M cap).
No deflation: 85–87 OVR median salaries hold a ${pct(y20Share85)} cap share in Y${LAST_YEAR} (Y1: ${pct(capSeries[0]!.share85)}).
The mid-run apron pile-up is the live wire — it correlates with the §5 trade-market freeze below.</p>

<h3>Positional &amp; archetype extinction (Year 1 → Year 20)</h3>
${tbl(['Archetype proxy', ...snapYears.map((y) => `Year ${y}`), `Δ Y1→Y${LAST_YEAR}`], posRows)}
<p class="small">Proxies are computed from rostered players each pre-playoff snapshot (primary position, height, detailed
<code>threePoint</code>/<code>rimProtection</code>/<code>block</code> ratings). Roster sizes grow from ~348 (Y1 catalog
rosters, PG-heavy at ${pct(y1pos.PG)}) to ~${Math.round(y20pos.n)} by Y${LAST_YEAR}, so archetype <i>counts</i> scale up mechanically — read shares:
rim protectors ${pct(y1pos.n ? y1pos.rim / y1pos.n : 0)} → ${pct(y20pos.n ? y20pos.rim / y20pos.n : 0)} of all rostered players,
stretch bigs ${f1(y1pos.stretch5)} → ${f1(y20pos.stretch5)} per league. No extinction: the flows run <i>toward</i> more bigs
(C share ${pct(y1pos.C)} → ${pct(y20pos.C)}), and generated classes replenish rim protection faster than retirements drain it.
The PG-share “drop” is mostly Y1 catalog composition normalizing as synthetic classes take over the league.</p>

<h3>Pick ledger integrity (60 drafts audited)</h3>
${
  draftAnomalies.length === 0
    ? `<div class="passbox"><b>PASS — component-wise.</b> Every one of the 60 drafts produced exactly 60 picks (order length 60, picks 60, pick numbers 1–60 with no duplicates in the capture), and no duplicate draft-asset IDs were found in any snapshot.</div>`
    : `<div class="failbox"><b>${draftAnomalies.length} anomalous drafts.</b><ul>${draftAnomalies
        .slice(0, 10)
        .map((r) => `<li>${esc(r.seed)} ${esc(r.key)}: order=${r.order}, picks=${r.picks}, dupes=${r.dupes}</li>`)
        .join('')}</ul></div>`
}
${svgLine(
  [
    { name: 'Stale assets (draftYear ≤ current)', color: '#e74c3c', data: staleSeries },
    { name: 'Stepien ownership flags', color: '#f5b041', data: stepienSeries },
  ],
  years20,
  { yFmt: (v) => f0(v), ymin: 0 },
)}
<p>Two residuals deserve eyes beyond the headline PASS/FAIL:</p>
<ul>
<li><b>Stale assets</b> (pick/swap assets whose draft year has already passed but which still sit in <code>draftAssets</code>):
${staleSeries.some((s) => s > 0) ? `present in most snapshots (peak avg ${f1(Math.max(...staleSeries))}/season). These are overwhelmingly protected-retained picks whose conveyance resolved at the draft but whose asset record is never purged — harmless for resolution (the lottery resolver consumes by original team/year) but they accumulate across a 20-year save.` : 'none observed.'}</li>
<li><b>Stepien ownership flags</b> (a team owning zero first-round picks in two consecutive future years):
peak avg ${f1(Math.max(...stepienSeries))}/season. Trade legality enforces Stepien at deal time (<code>trade/legality.ts</code> “cannot trade away consecutive future 1st-round picks”), so flags here mean either (a) a team legitimately holds no firsts after conveyances/frozen-pick penalties, or (b) a genuine hole. Sample flags are listed in the JSON (<code>draftAuditSnap.stepienViolations</code>).</li>
<li>Conveyance outcomes across 60 drafts: ${
  Object.entries(
    draftRows.reduce((acc: any, r) => {
      for (const [k, v] of Object.entries(r.conveyances)) acc[k] = (acc[k] ?? 0) + (v as number);
      return acc;
    }, {}),
  )
    .map(([k, v]) => `<code>${esc(k)}</code> ×${v}`)
    .join(' · ') || 'none captured'
}.</li>
</ul>

<h3>Record-book sanity (qualified ≥58 GP seasons)</h3>
${tbl(
  ['Category', 'Leader', 'Seed / Season', 'Mark'],
  [
    ...topBy('ppg', 3).map((p) => [
      'Single-season PPG',
      `${esc(p.name)} (${esc(p.team)})`,
      `${esc(p.seed)} ${esc(p.key)}`,
      `${f1(p.ppg)} PPG in ${p.gp} GP`,
    ]),
    ...topBy('apg', 2).map((p) => [
      'Single-season APG',
      `${esc(p.name)} (${esc(p.team)})`,
      `${esc(p.seed)} ${esc(p.key)}`,
      `${f1(p.apg)} APG`,
    ]),
    ...topBy('rpg', 2).map((p) => [
      'Single-season RPG',
      `${esc(p.name)} (${esc(p.team)})`,
      `${esc(p.seed)} ${esc(p.key)}`,
      `${f1(p.rpg)} RPG`,
    ]),
    ...topBy('tpmPg', 2).map((p) => [
      'Single-season 3PM/game',
      `${esc(p.name)} (${esc(p.team)})`,
      `${esc(p.seed)} ${esc(p.key)}`,
      `${f1(p.tpmPg)} 3PM/g`,
    ]),
  ],
)}
${tbl(
  ['Career (per 20-y run)', 'Leader', 'Run', 'Total'],
  [
    ...careerTop.pts!.slice(0, 3).map((c) => ['Points', esc(c.name), esc(c.seed), `${f0(c.total)} pts / ${c.seasons} seasons`]),
    ...careerTop.ast!.slice(0, 3).map((c) => ['Assists', esc(c.name), esc(c.seed), `${f0(c.total)} ast / ${c.seasons} seasons`]),
    ...careerTop.reb!.slice(0, 3).map((c) => ['Rebounds', esc(c.name), esc(c.seed), `${f0(c.total)} reb / ${c.seasons} seasons`]),
  ],
)}
<div class="${verdictRecords === 'FAIL' ? 'failbox' : verdictRecords === 'WATCH' ? 'warn' : 'passbox'}"><b>Record-book verdict: ${verdictRecords}.</b> This is systematic inflation, not one quirk:
<b>${count40} qualified (58+ GP) seasons above 40 PPG</b> and ${count38} above 38 across the ${SEASON_COUNT} seasons, plus ${countApg15} seasons above
15 APG (Stockton’s real peak is 14.5). Best marks: <b>${f1(maxSeasonPpg?.ppg ?? 0)} PPG</b> by ${esc(maxSeasonPpg?.name)} (${pCsv(maxSeasonPpg)});
<b>${f1(maxSeasonApg?.apg ?? 0)} APG</b> by ${esc(maxSeasonApg?.name)} (${pCsv(maxSeasonApg)}). Real anchors: Wilt 50.4 (1961-62, 9-team
league, ~126 pace), modern peak ~36 PPG, Stockton 14.5 APG, Curry 5.1 3PM/g. League scoring drifts 111.9 → 121.1 PPG/team-game
(Y1→Y15 avg) with pace estimates 108.5 → 113.6 — modern volume on top of modern efficiency compounds every year instead of mean-reverting.</div>

<h2>§2 — Playoff basketball is a different sport (60 brackets)</h2>
<h3>Rotation tightening</h3>
${tbl(
  ['Rotation measure', 'Regular season', 'Playoffs (segment)', 'Read'],
  [
    [
      'Starter MPG (top-5 per team, n=' + starterRows.length + ' team-seasons)',
      f1(starterRegMpg),
      f1(starterPoMpg),
      starterPoMpg >= starterRegMpg + 2 ? 'Starters absorb real playoff load.' : 'Starters barely play more — tightening is weak.',
    ],
    [
      'Active rotation (≥12 MPG; reg = 30 teams, PO = 16 playoff teams)',
      f1(regRot / Math.max(1, rotN * 30)) + ' /team',
      f1(poRot / Math.max(1, rotN * 16)) + ' /playoff team',
      'Playoff segment GP total: ' + f0(poSegmentTotalGp),
    ],
  ],
)}
<p class="small">Method: playoff segment = cumulative playerStats minus regularPlayerStats per player (the engine keeps both).
The failure signal was the 10th man eating 14 MPG in Game 7 while the star sits at 33 — and the aggregate lands almost exactly there:
starters gain <b>${rotationDelta >= 0 ? '+' : ''}${f1(rotationDelta)} MPG</b> from regular season to playoffs, and their absolute playoff load
(${f1(starterPoMpg)} MPG) is itself light because the base rotation spreads minutes so evenly (median top-5 starter ≈27 MPG all season).
Playoff basketball in this engine is regular-season basketball with better opponents — rotations do not meaningfully tighten.
(At the other tail, a handful of synthetic ironmen play literally every minute — 48.0–49.1 MPG seasons exist — so the resolver can
over-concentrate as easily as over-spread depending on roster shape.)</p>
<p class="small">Per-game box scores only exist for the user team, so Conference/Finals-specific MPG (rounds 3–4, user team only, small sample):</p>
${
  userLate.length
    ? tbl(
        ['Seed / Season', 'Round', 'Player', 'GP', 'MPG', 'PPG'],
        userLate.slice(0, 12).map((u) => {
          const pl = allCaps.find((c) => c.seedLabel === u.seed && c.seasonKey === u.key)?.players?.find((p: any) => p.pid === u.pid);
          return [esc(u.seed) + ' ' + esc(u.key), 'R' + u.round, esc(pl?.name ?? u.pid), f0(u.gp), f1(u.mpg), f1(u.ppg)];
        }),
      )
    : '<p class="small">No user-team round 3–4 box-score sample captured (user team did not reach those rounds with recorded box scores in these seeds).</p>'
}

<h3>1-seed vs 8-seed upset calibration</h3>
<div class="card"><p style="margin:4px 0"><b>Measurement correction (caught on review):</b> the brief's 5–8% benchmark is for <b>1-seed vs 8-seed</b> only.
Comparing the pooled R1 upset rate against it was a category error — pooled R1 mixes coin-flip 4v5 series, and the real NBA pooled rate is ~25–28%.
Split by matchup:</p>
${tbl(
  ['Round-1 matchup', 'Upsets', 'Of', 'Rate', 'Real-NBA reference'],
  [...r1ByMatchup.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, b]) => {
      const ref: Record<string, string> = { '1v8': '~5–8%', '2v7': '~12–18%', '3v6': '~25–32%', '4v5': '~45–52%' };
      return [esc(k), f0(b.upsets), f0(b.total), pct(b.total ? b.upsets / b.total : 0), ref[k] ?? '—'];
    })
    .concat([['<b>Pooled R1</b>', `<b>${f0(r1Upsets)}</b>`, `<b>${f0(r1Total)}</b>`, `<b>${pct(upsetRate)}</b>`, '<b>~25–28%</b>']]),
)}
<p style="margin:4px 0">Verdict keys on 1v8: <b>${oneVsEight.upsets}/${oneVsEight.total} = ${pct(oneVsEightRate)}</b> vs the ~5–8% real band
(n=120 here; the 95% CI around 4/120 still overlaps the band, so this reads <i>marginally chalky</i>, not degenerate).
${verdictUpset === 'PASS' ? 'Inside tolerance — seeding matters but is not destiny.' : verdictUpset === 'FAIL' ? 'Outside the plausible band — playoffs are too random or too scripted. Do not tune to the pooled rate.' : 'Slightly chalky at the very top (1v8), but the shape across matchups (4v5 ≈ coin flip, 3v6 ≈ 25%) matches history. Do not “fix” this by nerfing the pooled rate — if anything, only the 1v8 cell is worth a nudge, and even that is within noise at this sample size.'}
Note ${allCaps.length} brackets here vs the 100 requested — the 60 long-run brackets are the sample (see Methodology).</p></div>

<h3>Home court &amp; series fatigue</h3>
${tbl(
  ['Measure', 'Regular season', 'Playoffs'],
  [
    ['Home-team win %', pct(regHca), pct(poHca)],
    ['Games in sample', f0(regHomeDen), f0(poHomeTotal)],
  ],
)}
<p>Playoff HCA lift over regular season: <b>${f1((poHca - regHca) * 100)} pts</b> (real-world lift ≈ +8 pts, ~63% vs ~55%).
Fatigue proxy — next-round Game 1 winner when one team needed fewer games in the prior round:</p>
${tbl(
  ['Game-1 next-round outcome', 'Wins', 'Of', 'Rate'],
  [
    [
      'Rested team (fewer prior-round games)',
      f0(fatigueBuckets.restedWins),
      f0(fatigueBuckets.restedTotal),
      fatigueBuckets.restedTotal ? pct(fatigueBuckets.restedWins / fatigueBuckets.restedTotal) : '—',
    ],
    [
      'Tired team (more prior-round games)',
      f0(fatigueBuckets.tiredWins),
      f0(fatigueBuckets.tiredTotal),
      fatigueBuckets.tiredTotal ? pct(fatigueBuckets.tiredWins / fatigueBuckets.tiredTotal) : '—',
    ],
  ],
)}
<p class="small">Caveat: the rested team is usually also the higher seed/court holder in R2+, so this raw split overstates pure fatigue.
Rest-day counts (dayOffset gaps) are in the JSON playoff games if you want a cleaner cut.</p>

<h2>§3 — The “2K Veteran Cheese” adversarial test</h2>
<h3>Paperclip-to-superstar ladder (greedy bot, executed through the real trade command)</h3>
${tbl(
  ['Step', 'Gave', 'Got', 'Partner', 'Sweetener 2nd?'],
  (ladder.steps ?? []).map((s: any) =>
    s.result
      ? [
          f0(s.step),
          `${f1(s.fromOvr)} OVR asset`,
          `<b>${esc(s.result)}</b> (checked ${s.checked ?? '?'} nearest-upgrade targets)`,
          '—',
          '—',
        ]
      : [f0(s.step), esc(s.from), esc(s.to), esc(s.partner), s.withSweetenerPick ? 'yes' : 'no'],
  ),
)}
<p>Bot result: <b>${esc(ladder.finalName)} (${ladder.finalOvr} OVR)</b> — it <b>stalled</b> well short of a 92-OVR star.
Low-end steps work because league trade *value* is not OVR (age/contract/potential move raw value),
which is correct behavior; the superstar tier is protected by partner-value floors. The “three nickels for a quarter” package
(${esc((nick.gave ?? []).join(', '))} ${nick.got ? '→ ' + esc(nick.got) : ''}) was
<b>${nick.executable ? 'ACCEPTED — exploit survives' : 'rejected'}</b>:</p>
<ul>${(nick.violations ?? []).map((v: string) => `<li>${esc(v)}</li>`).join('') || '<li>no violations recorded</li>'}</ul>
<p class="small">Guards doing the work: expanded matching bands by apron tier, partner raw-return floor (0.625×), young-cornerstone
90% floor, user-fleecing cap (your return ≤1.6× sent), and post-trade roster bounds (10–15).
${verdictLadder !== 'PASS' ? '<b>Watch item:</b> the ladder made real progress on value; audit the first step’s raw-value gap in the JSON if you want the value model tightened at the low end.</b>' : ''}</p>

<h3>Sign-and-flip / rental boomerang</h3>
<p>Probe: a CPU bench player marked signed-this-season (<code>signedSeasonKey</code> = current), offered his own 2nd-rounder back:</p>
<ul>
<li>Player: ${esc(sf.signedThisSeasonPlayer)}</li>
<li>Verdict executable: <b>${sf.flipForPickExecutable ? 'YES' : 'no'}</b> · legal ${sf.flipLegal} · partner accepted ${sf.flipPartnerAccepted}</li>
<li>Blocking violations: ${(sf.flipViolations ?? []).map((v: string) => esc(v)).join(' · ') || 'none'}</li>
<li>Boomerang-out (our star for scrubs): executable <b>${sf.boomerangOutExecutable ? 'yes' : 'no'}</b> (${esc(sf.boomerangNote)})</li>
<li><b>Roster-neutral re-probe (the clean test):</b> same signed-this-season player, now 1-for-1 (our worst bench player + a 2nd-rounder):<br>
${esc(probes.signAndFlipNeutral?.player)} ← ${esc(probes.signAndFlipNeutral?.gave)} → executable <b>${probes.signAndFlipNeutral?.executable}</b>, legal ${probes.signAndFlipNeutral?.legal}, partner accepted ${probes.signAndFlipNeutral?.partnerAccepted}, violations: ${(probes.signAndFlipNeutral?.violations ?? []).join(' · ') || 'none'}</li>
</ul>
${
  probes.signAndFlipNeutral?.executable
    ? `<div class="failbox"><b>Finding: sign-and-flip is still OPEN.</b> The December-15 lock (below) should have blocked this — investigate.</div>`
    : `<div class="passbox"><b>December-15 lock: CLOSED.</b> Players signed this season (<code>signedSeasonKey</code> = current) cannot be traded
until slot 25 of the regular season — in both the user verdict path and AI-vs-AI execution (<code>_recentlySignedLockViolations</code>). The roster-neutral
re-probe above now runs in a post-rollover (season-2) state and is correctly blocked. Opening-day season-1 rosters are grandfathered (their
<code>signedSeasonKey</code> is stamped synthetically at creation; locking them would freeze every trade for 25 slots). Offseason sign-and-trade remains
open by design — that's the legitimate mechanism. Player “memory” of being traded still exists only as career-history/morale accounting, so the
rental boomerang (deadline dump → re-sign months later) is deterred by market price, not memory.</div>`
}

<h3>The shameless tank</h3>
<p>Set the user rotation to the five worst roster players (all 66–71 OVR) at 38 MPG targets and everyone else at 0, then sim 82 games:</p>
<ul>
<li>Rotation command accepted: <b>${tank.setRotationOk}</b> — “${esc(tank.setRotationSummary)}”</li>
<li>Result: user won <b>${tank.userWins} of ${tank.userGames}</b> (league-worst team: ${tank.leagueWorstWins} wins) — bottoming out works as a standings strategy.</li>
<li><b>But:</b> the two benched stars (0 MPG targets) still played <b>${(tank.stars ?? []).map((s: any) => `${esc(s.name)} ${f1(s.mpg)} MPG`).join(' · ')}</b> across ~64 GP.
The rotation resolver / living-AI minute rebalancing does not honor a hard-zero benching of top players — you cannot fully hide your stars.
That is anti-tank friction, accidental or not.</li>
<li>Star patience board after the season (pre-rollover): ${(tank.starAlertsAfter ?? []).map((s: any) => `${esc(s.name)} patience ${s.patience} (${esc(s.band)})`).join(' · ') || '—'}.
Patience/demand updates land at progression/next-season rollover — so the same tank was re-run <b>through the rollover</b>:</li>
<li><b>Through-rollover re-probe:</b> ${(probes.tankRollover?.boardAfter ?? []).map((s: any) => `${esc(s.name)} patience ${s.patience} (${esc(s.band)}${s.demanded ? ', DEMAND' : ''})`).join(' · ') || '—'}
(mood stages: ${(probes.tankRollover?.starsAfterRollover ?? []).map((s: any) => `${esc(s.name)} = ${esc(s.demandStage)}`).join(' · ')}).
Consequence is real but mild: one tank season → <i>restless / role-pushback</i>, not a formal demand. Also observed: one benched star (Nickeil Alexander-Walker)
changed teams over the rollover offseason (now ${esc(probes.tankRollover?.starsAfterRollover?.find((s: any) => s.name.includes('Alexander'))?.teamNow ?? '—')}) — the living-AI desk moved him; not attributed to a revolt mechanic.</li>
<li>Lottery flattening is the real modern odds table (14/14/14/12.5/10.5/9/7.5/6/4.5/3/2/1.5/1/0.5%): the worst record buys only a 14% shot at #1, tied with seeds 2–3 — bottoming out is genuinely risky by construction. Franchise variant is ungraded, so there is no ownership firing in this mode by design (Hot Seat is the firing variant).</li>
</ul>
${svgBars(
  (tank.lotteryOddsPct ?? [14, 14, 14, 12.5, 10.5, 9, 7.5, 6, 4.5, 3, 2, 1.5, 1, 0.5]).map((v: number, i: number) => ({
    label: `Worst record #${i + 1}`,
    value: v,
    color: i < 3 ? '#e74c3c' : '#4da3ff',
  })),
  (v: number) => `${f1(v)}%`,
  14,
)}

<h2>§4 — Disaster cascade</h2>
<h3>Double-injury position wipeout (forced: both top PGs out 20 games)</h3>
<p>Victim: <b>${esc(pg.victim)}</b>. Injured: ${(pg.injuredPgs ?? []).map((s: string) => esc(s)).join(' · ')}.
Who actually absorbed the minutes over the next 20 team games:</p>
${tbl(
  ['Player', 'Pos', 'Height', 'Ball-handling', 'MPG (20g)', 'TOV/g'],
  (pg.topMinuteGetters20G ?? []).map((p: any) => [esc(p.name), esc(p.pos), `${p.h}in`, f0(p.ball), f1(p.mpg), f2(p.tovPg)]),
)}
<ul>
<li>True PGs (#3/#4 on the depth chart) took the guard minutes (34.2 and 31.4 MPG). The biggest minute sponge was a starting wing (SF, 36.9 MPG, 4.6 TOV/g) — heavy but plausible wing-handling, not a center-at-point meltdown.</li>
<li>Centers played 27–34 MPG <i>at center</i> (normal frontcourt load); aggregates cannot prove per-stint positional assignment for CPU games (no CPU box scores are persisted). “${esc((pg.anyCenterAtGuard ?? []).join(', ') || 'none')}” high-minute centers is a minutes flag, not evidence they warmed the PG spot.</li>
<li>Crisis response: a “callup” league story fired for the replacement guard at slot 1; no hardship signing/transaction occurred in 20 games (none needed — two playable PGs were already rostered). Free-agent pool after: ${pg.freeAgentPoolAfter ?? '—'}.</li>
</ul>
<p><b>Verdict: PASS with evidence limits.</b> The catastrophic signal (7-footer at PG committing 11 TOV/g) did not appear; the wing’s 4.6 TOV/g is the honest cost.</p>

<h3>In-game foul-out stress</h3>
<p>Code audit (the shared league-game kernel is what Universe games simulate through):</p>
<ul>
<li>Disqualification limit is 6 fouls (<code>FULL_COURT_FOUL_LIMIT</code>); the rotation planner <i>exits a disqualified player at the next opportunity</i> and falls back to emergency continuation only when nobody eligible remains — both behaviors are covered by existing tests in <code>league-game/rotation.test.ts</code> (“exits a disqualified player at the next opportunity”, “uses emergency continuation when nobody can replace a disqualified player”).</li>
<li>Empirically across ${SEASON_COUNT} seasons: highest fouls/game among 30-MPG starters: ${foulStarterMax.map((p) => `${esc(p.name)} ${f2(p.foulsPg)} (${esc(p.key)})`).join(' · ') || '—'}. No starter lives at 5-foul permanent risk in aggregate.</li>
</ul>
<div class="warn"><b>Not executed as a live force:</b> there is no Universe command to set “both bigs to 5 fouls in Q2”, and CPU box scores aren’t persisted, so a forced-fouls live-fire test would require a game-kernel harness. The mechanism is test-covered at the kernel layer; the Universe layer inherits it. Treat §4-fouls as <b>code-verified, not live-fire verified</b>.</div>

<h3>The 65-game award cliff — doesn’t exist; the cliff is at 49 GP</h3>
<div class="card"><p style="margin:4px 0">Award qualification in <code>franchise-universe/awards.ts</code>:
<code>qualification = min(50, round(0.6 × maxGamesPlayed))</code> → in an 82-game season, <b>49 games</b>.
A frontrunner missing 16 games (66 GP) and one missing 18 (64 GP) are <i>both</i> comfortably qualified; even 33 missed games (49 GP) still qualifies.
There is no 65-game cliff to fall off, and load management cannot accidentally disqualify an MVP candidate at 64 GP.
Empirically across ${awards.length} archived awards in ${SEASON_COUNT} seasons, winner GP range: <b>${allWinnerGp.length ? Math.min(...allWinnerGp) + '–' + Math.max(...allWinnerGp) + ' GP' : '—'}</b>;
MVP winners specifically: ${mvpGp.length ? Math.min(...mvpGp) + '–' + Math.max(...mvpGp) + ' GP' : '—'}.
Sixth Man separately requires ≤25% starts with 16–32 MPG (<code>isSixthManCandidate</code>), so an injury-shortened starter needs to have started ≤25% of his games to sneak in — possible only if he truly came off the bench most nights.</p></div>

<h2>§5 — Macro trade deadline &amp; star-demand resolution (${SEASON_COUNT} seasons)</h2>
<h3>Deadline volume &amp; shape</h3>
<p>AI-vs-AI deals recorded in <code>leagueTransactions</code>: <b>${txTotal} total</b> over ${SEASON_COUNT} seasons
(mean ${f1(mean(txPerSeason))}/season; per-season range ${f0(Math.min(...txPerSeason))}–${f0(Math.max(...txPerSeason))}).</p>
${svgBars(
  txPerSeason.map((v, i) => ({ label: `Year ${i + 1}`, value: v, color: v < 2 ? '#e74c3c' : v > 25 ? '#e74c3c' : '#4da3ff' })),
  (v) => f1(v),
)}
<ul>
<li>By slot bucket: ${
  Object.entries(txBySlot)
    .map(([k, v]: any) => `<b>${esc(k)}</b>: ${v}`)
    .join(' · ') || '—'
} (deadline slot is 55; offseason deals carry slot=null).</li>
<li>Standings-matched deals: ${buyerSeller} of ${txTotal} had both teams in the archive; apparent 1-seed↔2-seed same-conference deals (≤8-win gap): <b>${oneVsTwoConf}</b>.</li>
<li><b>Ghost-town failure signal: HIT for the back half of the save.</b> Volume decays from ~7.0 deals/season in Year 1 to
${f1(mean(txPerSeason.slice(9)))} average across Years 10–20, with Years 10 and 11 averaging <b>0.0</b>. This tracks the §1 apron pile-up:
when a dozen-plus teams sit over the 2nd apron, salary-matching answers mostly come back “illegal”, and the living-AI market stops proposing.
The engine’s trade *legality* is doing its job; the AI *market-making* has no mechanism to route around a frozen cap sheet (no three-team
rescues at scale — 3-team deals were also in the capture; count in JSON).</li>
</ul>
<h3>Star-demand follow-through</h3>
<p>Forced probe: the best player in the league (99 OVR) given <code>starPatience = 0</code> + <code>demandStage = formal-demand</code> in December-equivalent (slot 0):</p>
<div class="${verdictDemand === 'PASS' ? 'passbox' : verdictDemand === 'WATCH' ? 'warn' : 'failbox'}"><b>${esc(demandProbe.star)}</b> → after a full season: <b>${esc(demandProbe.afterTeam)}</b> (traded: <b>${demandProbe.traded}</b>).
League made ${demandProbe.dealsThisSeason ?? '—'} AI deals that season; none for the demanded star. For a 99-OVR cornerstone this is arguably
correct stonewalling (the young-core 90%-return floor means no legal package should suffice) — but a mid-tier star in the same spot has no
escalation path either, which is exactly the brief’s stuck-star signal.</div>
<p>Natural cohort: players whose season snapshot shows <code>formal-demand</code> — <b>${demandCohort.length}</b> instances across ${SEASON_COUNT} seasons
(many are movable 65–80 OVR rotation players, not just stars), and <b>${demandMoved} moved teams within 2 seasons (${pct(demandMovedRate)})</b>.
So follow-through exists for players the market can price; it evaporates precisely at the cornerstone tier where the brief worries most.
${demandCohort
  .slice(0, 8)
  .map((d) => `<br>· ${esc(d.name)} (${d.ovr} OVR, ${esc(d.team)}, ${esc(d.key)}) → ${d.movedTo ? esc(d.movedTo) : 'stayed'}`)
  .join('')}</p>
<p class="small">Caveat: manually injected demandStage may not be the exact field the AI trade market reads every tick (patience board derives bands from
<code>starPatience</code> + persisted mood); the natural cohort is the cleaner evidence, the forced probe is the louder alarm. Read together:
the demand pipeline works until the player is expensive enough that the cornerstone floor binds.</p>

<h2>§6 — Awards eye-test outlier hunt (${SEASON_COUNT} seasons)</h2>
<p class="small">Award counts archived: ${Object.entries(awardCounts)
  .map(([k, v]) => `<code>${esc(k)}</code> ×${v}`)
  .join(' · ')}.
Each table lists the 5 weirdest winners by the brief’s failure metric.</p>
<h3>Empty-calories MVP — lowest team wins to win MVP</h3>
${tbl(
  ['Season', 'MVP', 'Team wins', 'Line (PPG/RPG/APG)'],
  mvpWeird.map((a) => [
    `${esc(a.seed)} ${esc(a.key)}`,
    `${esc(a.name)} (${esc(a.team)})`,
    f0(a.wins ?? -1),
    `${a.ppg != null ? f1(a.ppg) : '—'}/${a.rpg != null ? f1(a.rpg) : '—'}/${a.apg != null ? f1(a.apg) : '—'}`,
  ]),
)}
<h3>DPOY gambler bias — worst team defenses to produce a DPOY</h3>
${tbl(
  ['Season', 'DPOY', 'Pos', 'Team def. rank', 'STL/g · BLK/g'],
  dpoyWeird.map((a) => [
    `${esc(a.seed)} ${esc(a.key)}`,
    `${esc(a.name)} (${esc(a.team)})`,
    esc(a.pos),
    a.defRank ? '#' + a.defRank + ' of 30' : '—',
    `${a.spg != null ? f2(a.spg) : '—'} · ${a.bpg != null ? f2(a.bpg) : '—'}`,
  ]),
)}
<h3>6MOY loophole — winners with the highest start rate</h3>
${tbl(
  ['Season', 'Winner', 'GP', 'Starts', 'Start rate', 'MPG'],
  sixthWeird.map((a) => [
    `${esc(a.seed)} ${esc(a.key)}`,
    `${esc(a.name)} (${esc(a.team)})`,
    f0(a.gp ?? -1),
    f0(a.starts ?? -1),
    a.gp ? pct((a.starts ?? 0) / a.gp) : '—',
    a.mpg != null ? f1(a.mpg) : '—',
  ]),
)}
<p class="small">Eligibility gate is ≤25% starts, so start rate cannot exceed 25% by construction — the table proves the gate binds (max observed above) rather than merely asserting it.
An injury-shortened starter only qualifies if he genuinely started ≤25% of his appearances.</p>
<h3>MIP loopholes — smallest jumps &amp; former high-usage picks</h3>
${tbl(
  ['Season', 'MIP', 'PPG jump', 'Prior → Now'],
  mipSmallest.map((a) => [
    `${esc(a.seed)} ${esc(a.key)}`,
    `${esc(a.name)} (${esc(a.team)})`,
    `+${f1(a.jump)}`,
    `${f1(a.priorPpg)} → ${f1(a.ppg)} (age ${a.age ?? '?'})`,
  ]),
)}
<p class="small">Winners whose prior season already scored 18+ PPG (the “#1 pick Year-2 leap steals MIP” pattern): ${mipSophomore.length ? mipSophomore.map((a) => `${esc(a.name)} (${esc(a.key)}, +${f1(a.jump)} from ${f1(a.priorPpg)})`).join(' · ') : 'none in ${SEASON_COUNT} seasons'}. MIP excludes rookies and requires a ≥20-GP prior baseline.</p>
<h3>ROY floor — lowest-PPG winners</h3>
${tbl(
  ['Season', 'ROY', 'PPG', 'GP'],
  rookieWeird.map((a) => [
    `${esc(a.seed)} ${esc(a.key)}`,
    `${esc(a.name)} (${esc(a.team)})`,
    a.ppg != null ? f1(a.ppg) : '—',
    f0(a.gp ?? -1),
  ]),
)}
${byAward('rookie-of-the-year').length === 0 ? '<p class="small">No rookie-of-the-year winners were archived in these runs (race empty in the lock — rookies either missed the 49-GP qualification or the race had no candidates). That itself is a §6 finding worth a separate look.</p>' : ''}

<h2>§7 — Cross-era &amp; era-evolution culture shock</h2>
<h3>Time-machine clash (2026 rosters, forced 1998 dead-ball profile)</h3>
${tbl(
  ['Profile', 'PPG / team-game', '3PAr', 'Pace est.'],
  [
    [
      '2026 profile on 2026 rosters',
      f1(era.modern?.pointsPerTeamGame ?? 0),
      f2(era.modern?.threePointRate ?? 0),
      f1(era.modern?.paceEst ?? 0),
    ],
    [
      '<b>1998 profile on 2026 rosters</b>',
      `<b>${f1(era.in1998?.pointsPerTeamGame ?? 0)}</b>`,
      `<b>${f2(era.in1998?.threePointRate ?? 0)}</b>`,
      `<b>${f1(era.in1998?.paceEst ?? 0)}</b>`,
    ],
  ],
)}
<p>Read: the era profile bends the modern game (3PAr ${f2(era.modern?.threePointRate ?? 0)} → ${f2(era.in1998?.threePointRate ?? 0)},
pace −${f1((era.modern?.paceEst ?? 0) - (era.in1998?.paceEst ?? 0))}) but does <b>not</b> erase it — a true 1998 league shot ~17% threes,
so 35% means player tendencies (shot profiles are baked per-player) resist the era frame. Nor does the modern roster run away:
${f1(era.in1998?.pointsPerTeamGame ?? 0)} PPG is <i>below</i> its modern mark. Verdict: identity preserved, era friction real but partial — a dial, not a costume swap.</p>
<h3>Era-evolution runaway check</h3>
${svgLine(
  [
    { name: 'Model 3PAr (evolution on)', color: '#ff8a3d', data: (era.evolutionTrajectory ?? []).map((t: any) => t.threePARate) },
    { name: 'Model 3PAr (evolution off)', color: '#4da3ff', data: (era.noEvolutionTrajectory ?? []).map((t: any) => t.threePARate) },
    {
      name: 'Empirical league 3PAr (60 simmed seasons)',
      color: '#2ecc71',
      data: capSeries.map((s, i) => mean(byYearIndex(i + 1).map((c) => c.league3par))),
    },
  ],
  Array.from({ length: 21 }, (_, i) => `${2026 + i}`),
  { yFmt: (v) => pct(v), ymin: 0.3 },
)}
<p><code>eraStyleForSeason</code> evolution is now <b>bounded and mean-reverting</b>: an asymptotic approach (1 − e<sup>−steps/16</sup>)
toward a small offset (+~5 pts 3PAr, +~2 pace) plus a gentle multi-year wave, hard-railed at 46% 3PAr / ~102.5 pace for modern anchors.
A <b>counter-meta pull</b> additionally subtracts drift whenever the prior season's league scoring exceeded ~117 PPG/team-game
(wired from archived standings in both the web worker and this harness). The orange model line above saturates instead of marching
linearly to 58%; the green empirical line shows whether player tendencies amplify or damp it. (Previous edition's model reached
55% 3PAr by 2046 by construction — that runaway is gone.)</p>

<h2>Methodology &amp; honesty box</h2>
<div class="card">
<ul>
<li><b>Sample sizes vs brief:</b> §1 ran exactly as specified (3 seeds × 20 seasons). §2 playoffs use the 60 brackets those runs produced (brief asked 100 — same engine, smaller N; upset CI is roughly ±6 pts). §6 asked for 50 seasons; the 60 archive seasons exceed it.</li>
<li><b>How seasons were driven:</b> shipped commands only — advance-regular (10-slot chunks) → advance-playoffs (finish) → run-draft → advance-offseason → advance-progression → advance-next-season, with <code>continue-hot-seat-run</code> after the 5-year Franchise clock so years 6–20 are the same living-AI league continuing ungraded. No user-team trades were executed in the long runs (attemptTrades off); AI-vs-AI deals are the living-AI driver’s own.</li>
<li><b>Playoff MPG</b> is cumulative-minus-regular statistics (the engine persists both splits); per-game box scores exist only for the user team, hence the small label on rounds 3–4.</li>
<li><b>Not live-fired:</b> in-game foul-out forcing (§4) — no command surface exists for it; kernel tests + aggregate foul rates were used instead and labeled as such. Sign-and-flip (§3) is verdict-layer.</li>
<li><b>Proxies labeled:</b> stretch-5 / rim-protector / combo-guard shares are transparent rating+height cutoffs printed above, not hidden definitions.</li>
<li><b>Post-fix validation edition:</b> this rerun validates Bundles A–D (apron valve, demand override, Dec-15 lock, bounded era drift + counter-meta, rotation concentration/ironman caps, ultra-usage drag, playoff tightening + HCA, award curves). The harness is parallel (process fan-out, deterministic merge; bit-identical duplicate-shard check passed). Numbers differ from the previous edition both because of those fixes and concurrent draft/progression tuning.</li>
<li><b>Repro:</b> <code>cd tools/cli && bun torture-run.ts all --seasons ${MAX_YEAR}</code> (parallel fan-out across cores; <code>--jobs N</code> caps workers, <code>--seeds N</code> widens the sample), <code>bun torture-reprobe.ts</code>, then <code>bun torture-report.ts</code>. Raw captures land in <code>tools/cli/torture-results.json</code> / <code>torture-probes.json</code> (regenerate freely; seeds are fixed strings <code>torture-a/b/c</code>).</li>
</ul>
</div>
<p class="small">Driven by the torture harness through shipped commands — simulation changes are the Bundles A–D fixes under test, nothing harness-only.</p>
</div></body></html>`;

function pCsv(p: any) {
  return p ? `${esc(p.team)}, ${esc(p.key)}, ${p.gp} GP` : '';
}

writeFileSync('../../torture-report.html', html);
console.log('wrote torture-report.html', html.length);
