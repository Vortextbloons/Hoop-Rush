#!/usr/bin/env bun
/**
 * Import real headshots for the mock portrait deck (generated prospects).
 *
 * The prospect portrait deck (createMockPortraitDeckManifest) ships 328
 * metadata slots (pp-std-001..300, pp-hero-001..028) whose photos were
 * never imported, so generated rookies rendered as monogram wells. This
 * script fills every slot with a real NBA player's headshot, matched to
 * the slot by:
 *
 *   - region bucket, from the source player's Basketball-Reference
 *     birthplace country (mapped below to the game's heritage buckets,
 *     following the name-pool semantics in
 *     packages/engine/src/prospect-gen/name-pools.ts), and
 *   - build vibe, from the player's catalog height (guard <= 77in,
 *     wing 78-81in, big >= 82in).
 *
 * Source photos are consumed the same way real-player headshots already
 * are in this app: hotlinked NBA CDN headshots
 * (cdn.nba.com/headshots/.../{playerExternalId}.png) with
 * Basketball-Reference portraits as fallback. No image files are
 * committed; only the portraitId -> source-player mapping is generated
 * at apps/web/src/lib/features/portrait-creator/deck-photo-sources.ts.
 *
 * Candidate players are real catalog players (players-index.json),
 * ranked least-recognizable first within quality tiers (NBA CDN
 * headshot available, then modern peak, then lower peak overall) so
 * fictional rookies rarely wear a superstar's face. Every assigned
 * image URL is fetched and checked (status, magic bytes, minimum size
 * — the NBA CDN serves a ~5KB silhouette placeholder for player ids
 * with no headshot) before a slot keeps it.
 *
 * Birthplaces are scraped from each candidate's Basketball-Reference
 * player page and cached as JSON (default %TEMP%/hoop-rush-deck-birthplaces.json,
 * override with --cache=<path>) so reruns only fetch new candidates.
 * Scraping stops adaptively once every slot can be filled.
 *
 * Usage:
 *   bun scripts/import-deck-photos.mjs [--cache=<path>] [--concurrency=6]
 *   bun scripts/import-deck-photos.mjs --probe   # scrape + report only
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const probe = args.includes('--probe');
const concurrency = Math.max(
  1,
  Number(args.find((arg) => arg.startsWith('--concurrency='))?.slice('--concurrency='.length) ?? 6),
);
const cacheArg = args.find((arg) => arg.startsWith('--cache='));
const cachePath = cacheArg
  ? resolve(cacheArg.slice('--cache='.length))
  : join(tmpdir(), 'hoop-rush-deck-birthplaces.json');
const USER_AGENT = 'HoopRushDeckPhotoImport/1.0 (local-dev asset script; bun)';

// ---------------------------------------------------------------------------
// Region classification: Basketball-Reference birthplace country code ->
// portrait region bucket, mirroring name-pool heritage semantics:
//   us-*/canada -> north-american, balkans+greece -> mediterranean,
//   france/baltic-nordic/uk-europe (+ australia default) -> european,
//   west/central-africa -> african, spain-latam -> latino,
//   east-asia -> east-asian, australia-nz pacific surnames -> pacific-islander
//     (here: New Zealand and Pacific Island birthplaces).
// ---------------------------------------------------------------------------
const REGION_BY_CODE = {
  // north-american
  US: 'north-american',
  CA: 'north-american',
  // latino (Spain + Latin America / Caribbean, per the spain-latam pool)
  ES: 'latino',
  MX: 'latino',
  AR: 'latino',
  BR: 'latino',
  DO: 'latino',
  PR: 'latino',
  VE: 'latino',
  CO: 'latino',
  PA: 'latino',
  UY: 'latino',
  CL: 'latino',
  PE: 'latino',
  CU: 'latino',
  EC: 'latino',
  BO: 'latino',
  PY: 'latino',
  GT: 'latino',
  HN: 'latino',
  SV: 'latino',
  NI: 'latino',
  CR: 'latino',
  JM: 'latino',
  HT: 'latino',
  // african
  NG: 'african',
  CM: 'african',
  SN: 'african',
  ML: 'african',
  GH: 'african',
  CI: 'african',
  GN: 'african',
  SL: 'african',
  LR: 'african',
  TG: 'african',
  BJ: 'african',
  BF: 'african',
  GM: 'african',
  CD: 'african',
  CG: 'african',
  AO: 'african',
  GA: 'african',
  CF: 'african',
  TD: 'african',
  RW: 'african',
  BI: 'african',
  SS: 'african',
  SD: 'african',
  KE: 'african',
  UG: 'african',
  TZ: 'african',
  ET: 'african',
  ER: 'african',
  SO: 'african',
  MZ: 'african',
  ZW: 'african',
  ZM: 'african',
  MW: 'african',
  MG: 'african',
  NA: 'african',
  BW: 'african',
  LS: 'african',
  SZ: 'african',
  GQ: 'african',
  GW: 'african',
  NE: 'african',
  MR: 'african',
  CV: 'african',
  ST: 'african',
  EG: 'african',
  MA: 'african',
  TN: 'african',
  DZ: 'african',
  LY: 'african',
  ZA: 'african',
  // mediterranean (balkans + greece pools)
  GR: 'mediterranean',
  CY: 'mediterranean',
  RS: 'mediterranean',
  HR: 'mediterranean',
  SI: 'mediterranean',
  BA: 'mediterranean',
  ME: 'mediterranean',
  MK: 'mediterranean',
  XK: 'mediterranean',
  AL: 'mediterranean',
  MT: 'mediterranean',
  // european (france, baltic-nordic, uk-europe pools; australia default)
  FR: 'european',
  LT: 'european',
  LV: 'european',
  EE: 'european',
  SE: 'european',
  FI: 'european',
  NO: 'european',
  DK: 'european',
  IS: 'european',
  GB: 'european',
  UK: 'european',
  IE: 'european',
  DE: 'european',
  IT: 'european',
  NL: 'european',
  BE: 'european',
  CH: 'european',
  AT: 'european',
  PL: 'european',
  CZ: 'european',
  SK: 'european',
  HU: 'european',
  RO: 'european',
  BG: 'european',
  UA: 'european',
  GE: 'european',
  IL: 'european',
  TR: 'european',
  RU: 'european',
  BY: 'european',
  MD: 'european',
  PT: 'european',
  LU: 'european',
  AU: 'european',
  // east-asian (east-asia pool incl. Philippines)
  JP: 'east-asian',
  CN: 'east-asian',
  TW: 'east-asian',
  KR: 'east-asian',
  KP: 'east-asian',
  PH: 'east-asian',
  HK: 'east-asian',
  MN: 'east-asian',
  MO: 'east-asian',
  // pacific-islander (New Zealand + Pacific Island birthplaces)
  NZ: 'pacific-islander',
  PG: 'pacific-islander',
  FJ: 'pacific-islander',
  WS: 'pacific-islander',
  TO: 'pacific-islander',
  GU: 'pacific-islander',
  AS: 'pacific-islander',
  CK: 'pacific-islander',
  VU: 'pacific-islander',
  SB: 'pacific-islander',
  NC: 'pacific-islander',
  PF: 'pacific-islander',
  PW: 'pacific-islander',
  MH: 'pacific-islander',
  FM: 'pacific-islander',
  KI: 'pacific-islander',
};

function regionBucketForBirthplace(birthplace) {
  if (birthplace === null) return null;
  if (birthplace.countryCode !== null) {
    const region = REGION_BY_CODE[birthplace.countryCode.toUpperCase()];
    if (region !== undefined) return region;
  }
  return null;
}

function buildVibeForPlayer(player) {
  if (player.heightInches !== null && player.heightInches !== undefined) {
    if (player.heightInches <= 77) return 'guard';
    if (player.heightInches <= 81) return 'wing';
    return 'big';
  }
  const positions = player.positionsPlayable ?? [];
  if (positions.includes('C') || positions.includes('PF')) return 'big';
  if (positions.includes('SF')) return 'wing';
  return 'guard';
}

// ---------------------------------------------------------------------------
// Catalog loading / candidate pool
// ---------------------------------------------------------------------------
function loadCatalogPlayers() {
  const index = JSON.parse(
    readFileSync(join(rootDir, 'apps/web/static/data/players-index.json'), 'utf8'),
  );
  const details = JSON.parse(
    readFileSync(join(rootDir, 'apps/web/static/data/roster-details.json'), 'utf8'),
  );
  const heightById = new Map();
  for (const row of details.players) {
    if (row.heightInches !== undefined && !heightById.has(row.playerId)) {
      heightById.set(row.playerId, row.heightInches);
    }
  }
  const byId = new Map();
  for (const entry of index.players) {
    const current = byId.get(entry.playerId);
    if (current === undefined) {
      byId.set(entry.playerId, { ...entry });
      continue;
    }
    current.altIds = {
      bbref: current.altIds?.bbref ?? entry.altIds?.bbref ?? null,
      photoUrl: current.altIds?.photoUrl ?? entry.altIds?.photoUrl ?? null,
      nbaHeadshotAvailable:
        current.altIds?.nbaHeadshotAvailable === true ||
        entry.altIds?.nbaHeadshotAvailable === true,
    };
    if (entry.overall > current.overall) {
      const mergedAltIds = current.altIds;
      Object.assign(current, entry, { altIds: mergedAltIds });
    }
  }
  const players = [...byId.values()].map((entry) => ({
    playerId: entry.playerId,
    displayName: entry.displayName,
    playerExternalId: entry.playerExternalId,
    bbref: entry.altIds?.bbref ?? null,
    photoUrl: entry.altIds?.photoUrl ?? null,
    nbaAvailable: entry.altIds?.nbaHeadshotAvailable === true,
    overall: entry.overall,
    peakYear: Number(entry.seasonKey.slice(0, 4)),
    heightInches: heightById.get(entry.playerId) ?? null,
    positionsPlayable: entry.positionsPlayable ?? [],
  }));
  // Least-recognizable first within quality tiers: NBA-headshot-available
  // players before Basketball-Reference-only players; inside a tier,
  // most-recent peak first, then lowest peak overall, then name.
  players.sort((a, b) => {
    if (a.nbaAvailable !== b.nbaAvailable) return a.nbaAvailable ? -1 : 1;
    if (a.peakYear !== b.peakYear) return b.peakYear - a.peakYear;
    if (a.overall !== b.overall) return a.overall - b.overall;
    return a.displayName.localeCompare(b.displayName);
  });
  return players.filter(
    (player) => (player.nbaAvailable || player.bbref !== null) && player.bbref !== null,
  );
}

// ---------------------------------------------------------------------------
// Basketball-Reference birthplace scraping (cached)
// ---------------------------------------------------------------------------
function loadBirthplaceCache() {
  if (!existsSync(cachePath)) return new Map();
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
    return new Map(Object.entries(parsed));
  } catch {
    return new Map();
  }
}

function saveBirthplaceCache(cache) {
  mkdirSync(dirname(cachePath), { recursive: true });
  writeFileSync(cachePath, JSON.stringify(Object.fromEntries(cache), null, 2));
}

const BIRTHPLACE_RE = /birthplaces\.fcgi\?country=([A-Z]{2})[^>]*>([^<]+)<\/a>/;

async function fetchBirthplace(bbref) {
  const url = `https://www.basketball-reference.com/players/${bbref[0]}/${bbref}.html`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
      if (response.status === 429 || response.status >= 500) {
        await new Promise((resolveSleep) => setTimeout(resolveSleep, 1000 * (attempt + 1) * 2));
        continue;
      }
      if (response.status !== 200) return { result: null, cacheable: true };
      const html = await response.text();
      const match = html.match(BIRTHPLACE_RE);
      if (match === null) return { result: null, cacheable: true };
      return {
        result: { countryCode: match[1], countryName: match[2].trim() },
        cacheable: true,
      };
    } catch {
      await new Promise((resolveSleep) => setTimeout(resolveSleep, 500 * (attempt + 1)));
    }
  }
  return { result: null, cacheable: false };
}

async function scrapeBatch(players, cache) {
  const missing = players.filter((player) => !cache.has(player.bbref));
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, missing.length) }, async () => {
    while (cursor < missing.length) {
      const player = missing[cursor];
      cursor += 1;
      const { result, cacheable } = await fetchBirthplace(player.bbref);
      if (cacheable) cache.set(player.bbref, result);
    }
  });
  await Promise.all(workers);
  saveBirthplaceCache(cache);
}

// ---------------------------------------------------------------------------
// Image verification: the assigned photo must actually load decently.
// ---------------------------------------------------------------------------
function assertImageBytes(buffer, kind) {
  if (kind === 'png') {
    return (
      buffer.length >= 8000 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  return buffer.length >= 4000 && buffer[0] === 0xff && buffer[1] === 0xd8;
}

async function fetchImageOk(url, kind) {
  try {
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
    if (response.status !== 200) return false;
    return assertImageBytes(new Uint8Array(await response.arrayBuffer()), kind);
  } catch {
    return false;
  }
}

const nbaHeadshotUrl = (player, size) =>
  `https://cdn.nba.com/headshots/nba/latest/${size}/${player.playerExternalId}.png`;
const bbrefHeadshotUrl = (player) =>
  `https://www.basketball-reference.com/req/20200617/images/headshots/${player.bbref}.jpg`;

async function playerImageUsable(player, verifiedBad) {
  if (verifiedBad.has(player.playerId)) return false;
  let usable = false;
  if (player.nbaAvailable) {
    usable = await fetchImageOk(nbaHeadshotUrl(player, '260x190'), 'png');
  }
  if (!usable && player.bbref !== null) {
    usable = await fetchImageOk(bbrefHeadshotUrl(player), 'jpg');
  }
  if (!usable) verifiedBad.add(player.playerId);
  return usable;
}

// ---------------------------------------------------------------------------
// Slot assignment
// ---------------------------------------------------------------------------
function assignmentPlan(slots, classified) {
  // Returns Map<portraitId, classifiedPlayer> using exact + relaxed rules
  // (no image verification; used for the adaptive scrape stop check and by
  // the real assignment after verification filtering).
  const plan = new Map();
  const byRegionBuild = new Map();
  const byRegion = new Map();
  for (const candidate of classified) {
    const key = `${candidate.regionBucket}|${candidate.buildVibe}`;
    if (!byRegionBuild.has(key)) byRegionBuild.set(key, []);
    byRegionBuild.get(key).push(candidate);
    if (!byRegion.has(candidate.regionBucket)) byRegion.set(candidate.regionBucket, []);
    byRegion.get(candidate.regionBucket).push(candidate);
  }
  const taken = new Set();
  const takeFirst = (pool) => {
    for (const candidate of pool) {
      if (taken.has(candidate.player.playerId)) continue;
      taken.add(candidate.player.playerId);
      return candidate;
    }
    return null;
  };
  const heroSlots = slots.filter((slot) => slot.tier === 'hero');
  const standardSlots = slots.filter((slot) => slot.tier !== 'hero');
  const passes = [
    // [slots, bucket lookup]
    [heroSlots, (slot) => byRegionBuild.get(`${slot.regionBucket}|${slot.buildVibe}`) ?? []],
    [standardSlots, (slot) => byRegionBuild.get(`${slot.regionBucket}|${slot.buildVibe}`) ?? []],
    [heroSlots, (slot) => byRegion.get(slot.regionBucket) ?? []],
    [standardSlots, (slot) => byRegion.get(slot.regionBucket) ?? []],
    // pacific-islander slots may fall back to Australian-born players
    // (classified european), already the last resort in the pool order.
    [
      heroSlots,
      (slot) => (slot.regionBucket === 'pacific-islander' ? (byRegion.get('european') ?? []) : []),
    ],
    [
      standardSlots,
      (slot) => (slot.regionBucket === 'pacific-islander' ? (byRegion.get('european') ?? []) : []),
    ],
  ];
  for (const [passSlots, lookup] of passes) {
    for (const slot of passSlots) {
      if (plan.has(slot.portraitId)) continue;
      const candidate = takeFirst(lookup(slot));
      if (candidate !== null) plan.set(slot.portraitId, candidate);
    }
  }
  return plan;
}

function classifyPlayers(players, cache) {
  const classified = [];
  const unmappedCountries = new Map();
  for (const player of players) {
    const birthplace = cache.get(player.bbref) ?? null;
    const regionBucket = regionBucketForBirthplace(birthplace);
    if (regionBucket === null) {
      if (birthplace !== null) {
        const key = `${birthplace.countryCode ?? '?'} ${birthplace.countryName}`;
        unmappedCountries.set(key, (unmappedCountries.get(key) ?? 0) + 1);
      }
      continue;
    }
    classified.push({
      player,
      regionBucket,
      buildVibe: buildVibeForPlayer(player),
      birthplace,
    });
  }
  return { classified, unmappedCountries };
}

async function assignVerified(slots, classified) {
  const verifiedBad = new Set();
  let plan = assignmentPlan(slots, classified);
  // Drop assignments whose image does not load, then refill from the
  // remaining pool; repeat until stable (each round is bounded by the
  // number of bad images found).
  for (let round = 0; round < 64; round += 1) {
    const badPortraitIds = [];
    for (const [portraitId, candidate] of plan) {
      if (!(await playerImageUsable(candidate.player, verifiedBad))) {
        badPortraitIds.push(portraitId);
      }
    }
    if (badPortraitIds.length === 0) break;
    const remaining = classified.filter((candidate) => !verifiedBad.has(candidate.player.playerId));
    plan = assignmentPlan(slots, remaining);
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const { createMockPortraitDeckManifest } =
    await import('../packages/engine/src/prospect-gen/mock-deck.ts');
  const manifest = createMockPortraitDeckManifest();
  const slots = manifest.slots;
  const candidates = loadCatalogPlayers();
  const cache = loadBirthplaceCache();
  console.log(
    `deck slots: ${slots.length}; candidates: ${candidates.length}; cache hits: ${candidates.filter((p) => cache.has(p.bbref)).length}`,
  );

  let cursor = 0;

  if (probe) {
    // Scrape every NBA-available candidate battalion-style, then report.
    const queue = candidates.filter((player) => player.nbaAvailable && !cache.has(player.bbref));
    console.log(`probe: scraping ${queue.length} NBA-available candidates...`);
    for (let i = 0; i < queue.length; i += 96) {
      await scrapeBatch(queue.slice(i, i + 96), cache);
      console.log(`  scraped ${Math.min(i + 96, queue.length)}/${queue.length}`);
    }
  } else {
    while (cursor < candidates.length) {
      const { classified } = classifyPlayers(
        candidates.filter((player) => cache.has(player.bbref)),
        cache,
      );
      const plan = assignmentPlan(slots, classified);
      if (plan.size === slots.length) break;
      const batch = candidates
        .slice(cursor, cursor + 48)
        .filter((player) => !cache.has(player.bbref));
      if (batch.length > 0) await scrapeBatch(batch, cache);
      cursor += 48;
      if (cursor % 240 === 0 || cursor >= candidates.length) {
        console.log(`  scraped ~${cursor} candidates; plan fills ${plan.size}/${slots.length}`);
      }
    }
  }

  const scrapedPlayers = candidates.filter((player) => cache.has(player.bbref));
  classifiedResult = classifyPlayers(scrapedPlayers, cache);
  const { classified, unmappedCountries } = classifiedResult;

  const histogram = new Map();
  for (const candidate of classified) {
    const key = `${candidate.regionBucket}|${candidate.buildVibe}`;
    histogram.set(key, (histogram.get(key) ?? 0) + 1);
  }
  console.log('classified pool (region|build -> count):');
  for (const key of [...histogram.keys()].sort()) {
    console.log(`  ${key}: ${histogram.get(key)}`);
  }
  if (unmappedCountries.size > 0) {
    console.log('unmapped birthplace countries:');
    for (const [key, count] of [...unmappedCountries.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${key}: ${count}`);
    }
  }

  if (probe) {
    console.log(
      `probe complete: ${classified.length} classified from ${scrapedPlayers.length} scraped`,
    );
    return;
  }

  const plan = await assignVerified(slots, classified);
  const missing = slots.filter((slot) => !plan.has(slot.portraitId));
  if (missing.length > 0) {
    console.log(`unfilled slots (${missing.length}):`);
    for (const slot of missing) {
      console.log(`  ${slot.portraitId} ${slot.tier} ${slot.regionBucket} ${slot.buildVibe}`);
    }
  }

  const lines = [];
  lines.push('// Generated by scripts/import-deck-photos.mjs — do not edit by hand.');
  lines.push('// Regenerate: bun scripts/import-deck-photos.mjs');
  lines.push('//');
  lines.push('// Real-player headshot source for every mock portrait-deck slot. Sources are');
  lines.push('// catalog players matched to the slot by Basketball-Reference birthplace');
  lines.push('// region bucket and height build vibe, least-recognizable players first.');
  lines.push('// Photos are hotlinked (NBA CDN first, Basketball-Reference fallback) via');
  lines.push('// deckPortraitUrls in portrait-creator.ts; no image files are committed.');
  lines.push(
    "import type { PortraitBuildVibe, PortraitRegionBucket } from '@hoop-rush/data-contracts';",
  );
  lines.push('');
  lines.push('export interface DeckPhotoSource {');
  lines.push('  readonly displayName: string;');
  lines.push('  readonly playerExternalId: string | null;');
  lines.push('  readonly bbref: string | null;');
  lines.push('  readonly birthplaceCountry: string;');
  lines.push('  readonly regionBucket: PortraitRegionBucket;');
  lines.push('  readonly buildVibe: PortraitBuildVibe;');
  lines.push('}');
  lines.push('');
  lines.push('export const DECK_PHOTO_SOURCES: Readonly<Record<string, DeckPhotoSource>> = {');
  const relaxed = [];
  for (const slot of slots) {
    const candidate = plan.get(slot.portraitId);
    if (candidate === undefined) continue;
    const { player } = candidate;
    if (candidate.regionBucket !== slot.regionBucket || candidate.buildVibe !== slot.buildVibe) {
      relaxed.push(
        `${slot.portraitId} slot=${slot.regionBucket}/${slot.buildVibe} source=${candidate.regionBucket}/${candidate.buildVibe} (${player.displayName})`,
      );
    }
    lines.push(
      `  ${JSON.stringify(slot.portraitId)}: { displayName: ${JSON.stringify(player.displayName)}, playerExternalId: ${JSON.stringify(player.playerExternalId)}, bbref: ${JSON.stringify(player.bbref)}, birthplaceCountry: ${JSON.stringify(candidate.birthplace.countryName)}, regionBucket: ${JSON.stringify(candidate.regionBucket)}, buildVibe: ${JSON.stringify(candidate.buildVibe)} },`,
    );
  }
  lines.push('};');
  lines.push('');
  lines.push('export function deckPhotoSourceFor(portraitId: string): DeckPhotoSource | null {');
  lines.push('  return DECK_PHOTO_SOURCES[portraitId] ?? null;');
  lines.push('}');
  lines.push('');

  const outPath = join(rootDir, 'apps/web/src/lib/features/portrait-creator/deck-photo-sources.ts');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, lines.join('\n'));
  console.log(`wrote ${plan.size}/${slots.length} sources -> ${outPath}`);
  if (relaxed.length > 0) {
    console.log(`relaxed assignments (${relaxed.length}):`);
    for (const line of relaxed) console.log(`  ${line}`);
  }
  if (missing.length > 0) {
    console.error(`error: ${missing.length} deck slots have no usable headshot`);
    process.exit(1);
  }
}

await main();
