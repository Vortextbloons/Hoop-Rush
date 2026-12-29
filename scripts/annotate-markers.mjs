import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import http from 'node:http';
import https from 'node:https';

const ROOT = process.cwd();
const POOLS_DIR = join(ROOT, 'apps', 'web', 'static', 'data', 'pools');
const CACHE_PATH = join(ROOT, '.raw_nba_cache', 'nba_headshot_status.json');
const PHOTO_CACHE_PATH = join(ROOT, '.raw_nba_cache', 'wikipedia_photos.json');
const wikipediaPhotos = existsSync(PHOTO_CACHE_PATH)
  ? JSON.parse(readFileSync(PHOTO_CACHE_PATH, 'utf8'))
  : {};
const FALLBACK_CACHE_PATH = join(ROOT, '.raw_nba_cache', 'fallback_photos.json');
const photos = {
  ...(existsSync(FALLBACK_CACHE_PATH) ? JSON.parse(readFileSync(FALLBACK_CACHE_PATH, 'utf8')) : {}),
  ...Object.fromEntries(Object.entries(wikipediaPhotos).filter(([, url]) => url)),
};
const PLACEHOLDER_BYTES = 12430;
const CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_ATTEMPTS = 3;
const HEADSHOT_URL = 'https://cdn.nba.com/headshots/nba/latest/1040x760/{id}.png';
const USER_AGENT =
  'HoopRush/1.0 (https://github.com/Vortextbloons/Hoop-Rush; build-time asset resolver)';
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: CONCURRENCY });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: CONCURRENCY });

const args = process.argv.slice(2);
const recheck = args.includes('--recheck');
const prefixes = args.filter((arg) => !arg.startsWith('--'));

function loadCache() {
  if (!existsSync(CACHE_PATH)) return {};
  try {
    return JSON.parse(readFileSync(CACHE_PATH, 'utf8'));
  } catch {
    return {};
  }
}
let cache = loadCache();
let dirty = 0;
function saveCache() {
  if (dirty === 0) return;
  writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 1));
  dirty = 0;
}

function requestOnce(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const isHttp = target.protocol === 'http:';
    const client = isHttp ? http : https;
    const req = client.request(
      target,
      {
        method: 'HEAD',
        agent: isHttp ? httpAgent : httpsAgent,
        headers: { 'User-Agent': USER_AGENT },
      },
      (res) => {
        res.resume();
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects < 5
        ) {
          const next = new URL(res.headers.location, target).toString();
          resolve(requestOnce(next, redirects + 1));
          return;
        }
        const rawLength = res.headers['content-length'];
        const contentLength =
          rawLength === undefined || Array.isArray(rawLength) ? null : Number(rawLength);
        resolve({ status: res.statusCode ?? 0, contentLength });
      },
    );
    req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function probeHeadshot(externalId) {
  let response;
  try {
    response = await requestOnce(HEADSHOT_URL.replace('{id}', encodeURIComponent(externalId)));
  } catch {
    return null;
  }
  if (response.status === 200) {
    if (response.contentLength === null || Number.isNaN(response.contentLength)) return true;
    return response.contentLength !== PLACEHOLDER_BYTES;
  }
  if (response.status === 404) return false;
  return null;
}

async function probeWithRetry(externalId) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const available = await probeHeadshot(externalId);
    if (available !== null) return available;
    if (attempt < MAX_ATTEMPTS - 1) {
      await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt));
    }
  }
  return null;
}

async function headAvailable(externalId, fresh) {
  if (!fresh && externalId in cache) return cache[externalId];
  const available = await probeWithRetry(externalId);
  if (available === null) {
    if (fresh && externalId in cache) return cache[externalId];
    return null;
  }
  cache[externalId] = available;
  dirty += 1;
  if (dirty >= 50) saveCache();
  return available;
}

async function mapLimit(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

function writeJsonRetry(path, value) {
  const text = JSON.stringify(value, null, 2);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      writeFileSync(path, text, 'utf8');
      return;
    } catch (error) {
      if (attempt === 11) throw error;
      const wait = 200 * (attempt + 1);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}

const recheckResults = new Map();

async function annotatePool(path) {
  const pool = JSON.parse(readFileSync(path, 'utf8'));
  const players = pool.players ?? [];
  const pending = players.filter((p) => (p.altIds ?? {}).nbaHeadshotAvailable === undefined);
  let addedPhotos = 0;
  for (const player of players) {
    const photo = photos[player.playerExternalId];
    if (photo && !player.altIds?.photoUrl) {
      player.altIds = { ...(player.altIds ?? {}), photoUrl: photo };
      addedPhotos += 1;
    }
  }
  const unknown = [];
  let flagsChanged = 0;
  const applyStatus = async (player, fresh) => {
    const externalId = player.playerExternalId;
    let available;
    if (fresh) {
      if (!recheckResults.has(externalId)) {
        recheckResults.set(externalId, headAvailable(externalId, true));
      }
      available = await recheckResults.get(externalId);
    } else {
      available = await headAvailable(externalId, false);
    }
    if (available === null) {
      unknown.push(externalId);
      return;
    }
    if (player.altIds?.nbaHeadshotAvailable !== available) {
      player.altIds = { ...(player.altIds ?? {}), nbaHeadshotAvailable: available };
      flagsChanged += 1;
    }
  };
  if (recheck) {
    await mapLimit(players, CONCURRENCY, (player) => applyStatus(player, true));
  } else if (pending.length > 0) {
    await mapLimit(pending, CONCURRENCY, (player) => applyStatus(player, false));
  }
  const stats = {
    players: players.length,
    pending: pending.length,
    flagsChanged,
    addedPhotos,
    unknown,
    changed: pending.length > 0 || flagsChanged > 0 || addedPhotos > 0,
  };
  if (stats.changed) {
    writeJsonRetry(path, pool);
  }
  return stats;
}

const files = readdirSync(POOLS_DIR)
  .filter((name) => name.endsWith('.json'))
  .filter((name) => prefixes.length === 0 || prefixes.some((p) => name.startsWith(p)))
  .sort();
let annotated = 0;
let upToDate = 0;
const unknownIds = new Set();
for (const name of files) {
  const path = join(POOLS_DIR, name);
  try {
    const result = await annotatePool(path);
    for (const id of result.unknown) unknownIds.add(id);
    if (result.changed) annotated += 1;
    else upToDate += 1;
    if (recheck) {
      process.stdout.write(
        `[${name}] rechecked ${result.players} players, ${result.flagsChanged} flags changed, ${result.addedPhotos} photos added (cache ${Object.keys(cache).length})\n`,
      );
    } else if (result.changed) {
      process.stdout.write(
        `[${name}] ${result.players - result.pending}/${result.players} kept, ${result.pending} annotated, ${result.addedPhotos} photos added (cache ${Object.keys(cache).length})\n`,
      );
    } else {
      process.stdout.write(`[${name}] up-to-date (cache ${Object.keys(cache).length})\n`);
    }
  } catch (error) {
    annotated += 1;
    process.stdout.write(`[${name}] ERROR ${error.message}\n`);
  }
}
saveCache();
if (unknownIds.size > 0) {
  process.stdout.write(
    `warning: ${unknownIds.size} player(s) could not be checked; existing flags left unchanged\n`,
  );
  process.exitCode = 1;
}
process.stdout.write(`done: ${annotated} pools annotated, ${upToDate} up-to-date\n`);
