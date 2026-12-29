const fs = require('fs');
const cache = JSON.parse(fs.readFileSync('.raw_nba_cache/nba_headshot_status.json', 'utf8'));
const idx = JSON.parse(fs.readFileSync('apps/web/static/data/players-index.json', 'utf8')).players;
const rows = idx.filter((p) => p.seasonKey === '2026-27');
const falseRows = rows.filter((p) => p.altIds?.nbaHeadshotAvailable === false);
const trueRows = rows.filter((p) => p.altIds?.nbaHeadshotAvailable === true);
const keySet = new Set();
let buckets = {
  falseInCacheFalse: 0,
  falseInCacheTrue: 0,
  falseMissingCache: 0,
  trueInCacheFalse: 0,
  trueInCacheTrue: 0,
  trueMissingCache: 0,
};
for (const p of falseRows) {
  const c = cache[p.playerExternalId];
  if (c === false) buckets.falseInCacheFalse++;
  else if (c === true) buckets.falseInCacheTrue++;
  else buckets.falseMissingCache++;
}
for (const p of trueRows) {
  const c = cache[p.playerExternalId];
  if (c === false) buckets.trueInCacheFalse++;
  else if (c === true) buckets.trueInCacheTrue++;
  else buckets.trueMissingCache++;
}
console.log(
  '2026-27 rows',
  rows.length,
  'false',
  falseRows.length,
  'true',
  trueRows.length,
  buckets,
);
const testIds = [...new Set(falseRows.map((p) => String(p.playerExternalId)))];
(async () => {
  let i = 0,
    real = [],
    fake = [],
    errs = [];
  async function worker() {
    while (i < testIds.length) {
      const id = testIds[i++];
      try {
        const r = await fetch(`https://cdn.nba.com/headshots/nba/latest/1040x760/${id}.png`, {
          method: 'HEAD',
          redirect: 'follow',
        });
        const len = Number(r.headers.get('content-length'));
        (r.status === 200 && len !== 12430 ? real : fake).push([id, len, r.status]);
      } catch (e) {
        errs.push([id, String(e)]);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(
    'tested',
    testIds.length,
    'real',
    real.length,
    'placeholder',
    fake.length,
    'err',
    errs.length,
  );
  console.log('placeholder ids', fake.map((x) => x.join(':')).join(', '));
})();
