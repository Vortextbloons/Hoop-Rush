import { createHash } from 'node:crypto';
import { parsePlayersIndex, resolveHeadshotUrls } from './packages/data-contracts/src/index.ts';

const manifestBytes = await Bun.file('apps/web/static/data/manifest.json').arrayBuffer();
const indexBytes = await Bun.file('apps/web/static/data/players-index.json').arrayBuffer();
const gz = (b: ArrayBuffer) => Bun.gzipSync(new Uint8Array(b)).length;
console.log('manifest raw/gz:', manifestBytes.byteLength, gz(manifestBytes));
console.log('players-index raw/gz:', indexBytes.byteLength, gz(indexBytes));

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
async function timeit(label: string, fn: () => unknown, runs = 5) {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  console.log(label, 'median ms:', median(times).toFixed(1));
}

await timeit('sha256(players-index)', () => createHash('sha256').update(new Uint8Array(indexBytes)).digest());
await timeit('JSON.parse(players-index)', () => JSON.parse(new TextDecoder().decode(indexBytes)));
const parsedJson = JSON.parse(new TextDecoder().decode(indexBytes)) as unknown;
await timeit('zod parsePlayersIndex', () => parsePlayersIndex(parsedJson));
const index = parsePlayersIndex(parsedJson);
await timeit('build 3 face maps (8064)', () => {
  const byVersion = new Map();
  const byPlayerId = new Map();
  const byName = new Map();
  for (const e of index.players) {
    if (!byVersion.has(e.playerId)) byVersion.set(e.playerId, e);
    if (!byPlayerId.has(e.playerId)) byPlayerId.set(e.playerId, e);
    if (!byName.has(e.displayName)) byName.set(e.displayName, e);
  }
  return [byVersion.size, byPlayerId.size, byName.size];
});

const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as any;
const samples: Record<string, string> = {
  kyrie: '202681',
  adelman: '76015',
};
const byExt = new Map(index.players.map((p) => [p.playerExternalId, p]));
for (const [name, ext] of Object.entries(samples)) {
  const p = byExt.get(ext);
  if (!p) continue;
  const urls = resolveHeadshotUrls(manifest, p);
  console.log(`chain[${name}] nbaAvail=${p.altIds?.nbaHeadshotAvailable} len=${urls.length}`, urls.map((u) => u.includes('1040x760') ? 'NBA-1040' : u.includes('260x190') ? 'NBA-260' : u.includes('basketball-reference') ? 'BBREF' : 'PHOTO'));
}
const noPhoto = index.players.find((p) => p.altIds?.nbaHeadshotAvailable !== true && !p.altIds?.bbref);
console.log('no-nba-no-bbref example:', noPhoto?.displayName, noPhoto ? resolveHeadshotUrls(manifest, noPhoto) : null);
const counts = {
  total: index.players.length,
  nbaAvail: index.players.filter((p) => p.altIds?.nbaHeadshotAvailable).length,
  bbref: index.players.filter((p) => p.altIds?.bbref).length,
  photoOnly: index.players.filter((p) => !p.altIds?.nbaHeadshotAvailable && !p.altIds?.bbref && p.altIds?.photoUrl).length,
  nothing: index.players.filter((p) => !p.altIds?.nbaHeadshotAvailable && !p.altIds?.bbref && !p.altIds?.photoUrl).length,
};
console.log('coverage:', counts);
