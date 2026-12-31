// TEMPORARY probe (delete after use): one franchise-variant universe season.
import { labUniverse } from './src/commands/lab-franchise-universe.ts';

const started = performance.now();
const out = labUniverse({ variant: 'franchise', years: '1', seed: process.argv[2] ?? '1' });
const state = (out as { state: { season: { games: Array<{ phase: string; homePoints: number; awayPoints: number; overtimePeriods: number }>; regularPlayerStats?: Array<Record<string, number>>; playerStats: Array<Record<string, number>> } } }).state;
const games = state.season.games.filter((g) => g.phase === 'regular');
const margins = games.map((g) => g.homePoints - g.awayPoints);
const mean = margins.reduce((s, v) => s + v, 0) / margins.length;
const sd = Math.sqrt(margins.reduce((s, v) => s + (v - mean) ** 2, 0) / (margins.length - 1));
const stats = state.season.regularPlayerStats ?? state.season.playerStats;
const sum = (key: string): number => stats.reduce((s, p) => s + (p[key] ?? 0), 0);
const teamGames = games.length * 2;
const ppg = (games.reduce((s, g) => s + g.homePoints + g.awayPoints, 0) / teamGames);
console.log(JSON.stringify({
  games: games.length,
  durationSec: ((performance.now() - started) / 1000).toFixed(1),
  ppg: ppg.toFixed(1),
  fgPct: (sum('fgm') / Math.max(1, sum('fga'))).toFixed(4),
  threePct: (sum('tpm') / Math.max(1, sum('tpa'))).toFixed(4),
  threeRate: (sum('tpa') / Math.max(1, sum('fga'))).toFixed(4),
  tovPerGame: (sum('turnovers') / teamGames).toFixed(1),
  marginSd: sd.toFixed(2),
  blow20: (margins.filter((m) => Math.abs(m) >= 20).length / margins.length).toFixed(3),
  blow30: (margins.filter((m) => Math.abs(m) >= 30).length / margins.length).toFixed(3),
  otPct: (games.filter((g) => g.overtimePeriods > 0).length / games.length).toFixed(4),
  homeWinPct: (games.filter((g) => g.homePoints > g.awayPoints).length / games.length).toFixed(3),
}, null, 1));
