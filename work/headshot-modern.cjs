const fs = require('fs');
const cache = JSON.parse(fs.readFileSync('.raw_nba_cache/nba_headshot_status.json', 'utf8'));
const idx = JSON.parse(fs.readFileSync('apps/web/static/data/players-index.json', 'utf8')).players;
const modernIds = [
  ...new Set(
    idx
      .filter((p) => p.seasonKey >= '2010-00' || p.seasonKey >= '2010-01')
      .map((p) => String(p.playerExternalId)),
  ),
];
const falseModern = modernIds.filter((id) => cache[id] === false);
console.log('modern unique ids', modernIds.length, 'cached false', falseModern.length);
console.log('2544 cache=', cache['2544']);
(async () => {
  const ids = [
    ...new Set([
      ...falseModern.slice(0, 60),
      '2544',
      '2548',
      '201939',
      '203999',
      '1629029',
      '1630162',
    ]),
  ];
  let i = 0,
    results = [];
  async function worker() {
    while (i < ids.length) {
      const id = ids[i++];
      try {
        const r = await fetch(`https://cdn.nba.com/headshots/nba/latest/1040x760/${id}.png`, {
          method: 'HEAD',
          redirect: 'follow',
        });
        const len = Number(r.headers.get('content-length'));
        const real = r.status === 200 && len !== 12430;
        results.push({ id, cached: cache[id], status: r.status, len, real });
      } catch (e) {
        results.push({ id, cached: cache[id], err: String(e) });
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  results.sort((a, b) => (b.real ? 1 : 0) - (a.real ? 1 : 0));
  console.log(
    'tested',
    results.length,
    'real despite cached false:',
    results.filter((r) => r.real).length,
  );
  console.log(
    results
      .filter((r) => r.real)
      .map((r) => `${r.id} cached=${r.cached} len=${r.len}`)
      .join('\n'),
  );
  console.log('placeholder count', results.filter((r) => !r.real && !r.err).length);
})();
