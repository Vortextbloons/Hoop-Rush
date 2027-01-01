import { readFileSync } from "node:fs";
const R = JSON.parse(readFileSync("torture-results.json","utf8"));
const caps = R.longRuns.flatMap(r=>r.captures);
const buckets = {};
let tot=0, up=0;
for (const c of caps) for (const s of c.playoffSeries??[]) if (s.round===1) {
  const k = `${s.highSeed}v${s.lowSeed}`;
  buckets[k] ??= {t:0,u:0};
  buckets[k].t++; tot++; const upset = s.winner===s.low; if (upset){buckets[k].u++; up++;}
}
console.log("overall", up, "/", tot, (100*up/tot).toFixed(1)+"%");
for (const [k,v] of Object.entries(buckets).sort()) console.log(k, `${v.u}/${v.t}`, (100*v.u/v.t).toFixed(1)+"%");
