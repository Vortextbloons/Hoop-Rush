import { calibrateLeague } from './tools/cli/src/commands/calibrate-league.ts';
const report = calibrateLeague({ teams: '30', seeds: '1', slots: '82', seed: 'cal-league-post-fix' });
const p = report.payload as any;
const rows = p.perGame as any[];
const raw = rows.map(r => r.homePoints - r.awayPoints);
const meanRaw = raw.reduce((a,b)=>a+b,0)/raw.length;
console.log('games', rows.length, 'homeWin', p.league.homeWinPct, 'rawHomeMean', meanRaw.toFixed(2), 'beta', p.variance.homeCourtAdvantagePoints, 'dfWithin', p.variance.dfWithin);
// compute sxx, sxy
const groups = new Map();
for (const g of rows) {
  const aIsHome = g.homeTeamId < g.awayTeamId;
  const teamA = aIsHome ? g.homeTeamId : g.awayTeamId;
  const teamB = aIsHome ? g.awayTeamId : g.homeTeamId;
  const m = aIsHome ? g.homePoints - g.awayPoints : g.awayPoints - g.homePoints;
  const h = aIsHome ? 1 : -1;
  const key = teamA + '|' + teamB;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push([m,h]);
}
let sxx=0,sxy=0;
for (const arr of groups.values()) {
  const mh = arr.reduce((s,x)=>s+x[1],0)/arr.length;
  const mm = arr.reduce((s,x)=>s+x[0],0)/arr.length;
  for (const [m,h] of arr) { sxx += (h-mh)**2; sxy += (h-mh)*(m-mm); }
}
console.log('pairs', groups.size, 'sxx', sxx.toFixed(1), 'beta', (sxy/sxx).toFixed(3));
