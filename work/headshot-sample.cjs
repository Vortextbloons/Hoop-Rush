const fs = require('fs');
const cache = JSON.parse(fs.readFileSync('.raw_nba_cache/nba_headshot_status.json', 'utf8'));
const idx = JSON.parse(fs.readFileSync('apps/web/static/data/players-index.json', 'utf8')).players;
const uniq = [...new Set(idx.map((p) => String(p.playerExternalId)))];
const noCache = uniq.filter((id) => !(id in cache));
const flagOf = new Map();
for (const p of idx) flagOf.set(String(p.playerExternalId), p.altIds?.nbaHeadshotAvailable);
let ncTrue = 0,
  ncFalse = 0;
for (const id of noCache) {
  if (flagOf.get(id)) ncTrue++;
  else ncFalse++;
}
console.log('noCache uniq', noCache.length, 'true', ncTrue, 'false', ncFalse);
const falseIds = uniq.filter((id) => cache[id] === false);
const trueIds = uniq.filter((id) => cache[id] === true);
console.log('falseIds', falseIds.length, 'trueIds', trueIds.length);
function sample(arr, n) {
  const out = [];
  let tries = 0;
  while (out.length < n && tries < n * 5) {
    tries++;
    const v = arr[Math.floor(Math.random() * arr.length)];
    if (!out.includes(v)) out.push(v);
  }
  return out;
}
(async () => {
  const testIds = [...sample(falseIds, 50), ...sample(trueIds, 12)];
  let results = [];
  let i = 0;
  async function worker() {
    while (i < testIds.length) {
      const id = testIds[i++];
      try {
        const r = await fetch(`https://cdn.nba.com/headshots/nba/latest/1040x760/${id}.png`, {
          method: 'HEAD',
          redirect: 'follow',
        });
        const len = r.headers.get('content-length');
        const real = r.status === 200 && Number(len) !== 12430;
        results.push({ id, cached: cache[id], status: r.status, len: Number(len), real });
      } catch (e) {
        results.push({ id, cached: cache[id], err: String(e) });
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  results.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const cf = results.filter((r) => r.cached === false);
  const ct = results.filter((r) => r.cached === true);
  console.log('cached FALSE sampled', cf.length, 'actually REAL', cf.filter((r) => r.real).length);
  console.log(
    cf
      .map((r) => `${r.id}: cached=false status=${r.status} len=${r.len} real=${r.real}`)
      .join('\n'),
  );
  console.log(
    'cached TRUE sampled',
    ct.length,
    'actually placeholder/missing',
    ct.filter((r) => !r.real).length,
  );
  console.log(
    ct.map((r) => `${r.id}: cached=true status=${r.status} len=${r.len} real=${r.real}`).join('\n'),
  );
})();
