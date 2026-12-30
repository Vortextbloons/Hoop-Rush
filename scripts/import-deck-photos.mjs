#!/usr/bin/env bun
/**
 * Import real headshots for the mock portrait deck (generated prospects).
 *
 * The prospect portrait deck (createMockPortraitDeckManifest) ships 328
 * metadata slots (pp-std-001..300, pp-hero-001..028) whose photos were
 * never imported, so generated rookies rendered as monogram wells in the
 * draft auto-generator and in Photo Creator. This script fills every slot
 * with ONE real NBA player's existing catalog headshot (no age variants),
 * matched to the slot by:
 *
 *   - region bucket, from the source player's birthplace country
 *     (Wikipedia infobox `birth_place`, fetched in batches of 50 titles),
 *     mapped to the game's heritage buckets following the name-pool
 *     semantics in packages/engine/src/prospect-gen/name-pools.ts, and
 *   - build vibe, from the player's catalog height (guard <= 77in,
 *     wing 78-81in, big >= 82in).
 *
 * Photos are consumed the same way real-player headshots already are in
 * this app: hotlinked NBA CDN headshots
 * (cdn.nba.com/headshots/.../{playerExternalId}.png) with
 * Basketball-Reference portraits as fallback. No image files are
 * committed; only the portraitId -> source-player mapping is generated
 * at apps/web/src/lib/features/portrait-creator/deck-photo-sources.ts.
 *
 * Candidates are real catalog players (players-index.json), ranked
 * least-recognizable first within quality tiers (NBA CDN headshot
 * available, then most-recent peak, then lowest peak overall) so
 * fictional rookies rarely wear a superstar's face. Every assigned image
 * URL is fetched and checked (status, magic bytes, minimum size — the
 * NBA CDN serves a ~5KB silhouette placeholder for ids with no headshot)
 * before a slot keeps it.
 *
 * Birthplaces are cached as JSON (default
 * %TEMP%/hoop-rush-deck-birthplaces.json, override with --cache=<path>)
 * so reruns only fetch new candidates. Scraping stops adaptively once
 * every slot can be filled.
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
const cacheArg = args.find((arg) => arg.startsWith('--cache='));
const cachePath = cacheArg
  ? resolve(cacheArg.slice('--cache='.length))
  : join(tmpdir(), 'hoop-rush-deck-birthplaces-wiki.json');
const USER_AGENT = 'HoopRushDeckPhotoImport/1.0 (local-dev asset script; bun)';

// ---------------------------------------------------------------------------
// Region classification: birthplace country name -> portrait region bucket,
// mirroring name-pool heritage semantics:
//   us-*/canada -> north-american, balkans+greece -> mediterranean,
//   france/baltic-nordic/uk-europe (+ australia default) -> european,
//   west/central-africa -> african, spain-latam -> latino,
//   east-asia -> east-asian, australia-nz pacific -> pacific-islander
//     (here: New Zealand and Pacific Island birthplaces).
// ---------------------------------------------------------------------------
const REGION_BY_COUNTRY = {};
for (const [region, countries] of Object.entries({
  'north-american': ['United States', 'Canada'],
  latino: [
    'Spain',
    'Mexico',
    'Argentina',
    'Brazil',
    'Dominican Republic',
    'Puerto Rico',
    'Venezuela',
    'Colombia',
    'Panama',
    'Uruguay',
    'Chile',
    'Peru',
    'Cuba',
    'Ecuador',
    'Bolivia',
    'Paraguay',
    'Guatemala',
    'Honduras',
    'El Salvador',
    'Nicaragua',
    'Costa Rica',
    'Jamaica',
    'Haiti',
    'Bahamas',
    'Trinidad and Tobago',
    'Belize',
  ],
  african: [
    'Nigeria',
    'Cameroon',
    'Senegal',
    'Mali',
    'Ghana',
    'Ivory Coast',
    "Côte d'Ivoire",
    "Cote d'Ivoire",
    'Guinea',
    'Sierra Leone',
    'Liberia',
    'Togo',
    'Benin',
    'Burkina Faso',
    'Gambia',
    'DR Congo',
    'Democratic Republic of the Congo',
    'Congo',
    'Angola',
    'Gabon',
    'Central African Republic',
    'Chad',
    'Rwanda',
    'Burundi',
    'South Sudan',
    'Sudan',
    'Kenya',
    'Uganda',
    'Tanzania',
    'Ethiopia',
    'Eritrea',
    'Somalia',
    'Mozambique',
    'Zimbabwe',
    'Zambia',
    'Malawi',
    'Madagascar',
    'Namibia',
    'Botswana',
    'Lesotho',
    'Eswatini',
    'Equatorial Guinea',
    'Guinea-Bissau',
    'Niger',
    'Mauritania',
    'Cape Verde',
    'Cabo Verde',
    'South Africa',
    'Mauritius',
    'Egypt',
    'Morocco',
    'Tunisia',
    'Algeria',
    'Libya',
  ],
  mediterranean: [
    'Greece',
    'Cyprus',
    'Serbia',
    'Croatia',
    'Slovenia',
    'Bosnia and Herzegovina',
    'Bosnia',
    'Montenegro',
    'North Macedonia',
    'Macedonia',
    'Kosovo',
    'Albania',
    'Malta',
    'Yugoslavia',
  ],
  european: [
    'France',
    'Lithuania',
    'Latvia',
    'Estonia',
    'Sweden',
    'Finland',
    'Norway',
    'Denmark',
    'Iceland',
    'England',
    'Scotland',
    'Wales',
    'Northern Ireland',
    'Ireland',
    'Germany',
    'Italy',
    'Netherlands',
    'Belgium',
    'Switzerland',
    'Austria',
    'Poland',
    'Czechia',
    'Czech Republic',
    'Czechoslovakia',
    'Hungary',
    'Romania',
    'Bulgaria',
    'Ukraine',
    'Georgia',
    'Israel',
    'Turkey',
    'Türkiye',
    'Russia',
    'Soviet Union',
    'Belarus',
    'Moldova',
    'Slovakia',
    'Portugal',
    'Luxembourg',
    'Australia',
  ],
  'east-asian': [
    'Japan',
    'China',
    'Taiwan',
    'South Korea',
    'North Korea',
    'Korea',
    'Philippines',
    'Hong Kong',
    'Mongolia',
    'Macau',
  ],
  'pacific-islander': [
    'New Zealand',
    'Papua New Guinea',
    'Fiji',
    'Samoa',
    'Tonga',
    'Guam',
    'American Samoa',
    'Cook Islands',
    'Vanuatu',
    'Solomon Islands',
    'New Caledonia',
    'French Polynesia',
    'Palau',
    'Marshall Islands',
    'Micronesia',
    'Kiribati',
  ],
})) {
  for (const country of countries) REGION_BY_COUNTRY[country] = region;
}
// Longest names first so e.g. "Nigeria" wins over "Niger", "South Korea" over "Korea".
const COUNTRY_NAMES_SORTED = Object.keys(REGION_BY_COUNTRY).sort((a, b) => b.length - a.length);

const US_STATES = [
  'Alabama',
  'Alaska',
  'Arizona',
  'Arkansas',
  'California',
  'Colorado',
  'Connecticut',
  'Delaware',
  'District of Columbia',
  'Florida',
  'Hawaii',
  'Idaho',
  'Illinois',
  'Indiana',
  'Iowa',
  'Kansas',
  'Kentucky',
  'Louisiana',
  'Maine',
  'Maryland',
  'Massachusetts',
  'Michigan',
  'Minnesota',
  'Mississippi',
  'Missouri',
  'Montana',
  'Nebraska',
  'Nevada',
  'New Hampshire',
  'New Jersey',
  'New Mexico',
  'New York',
  'North Carolina',
  'North Dakota',
  'Ohio',
  'Oklahoma',
  'Oregon',
  'Pennsylvania',
  'Rhode Island',
  'South Carolina',
  'South Dakota',
  'Tennessee',
  'Texas',
  'Utah',
  'Vermont',
  'Virginia',
  'Washington',
  'West Virginia',
  'Wisconsin',
  'Wyoming',
  // Canadian provinces/territories (north-american, but not countries above)
  'Ontario',
  'Quebec',
  'British Columbia',
  'Alberta',
  'Manitoba',
  'Saskatchewan',
  'Nova Scotia',
  'New Brunswick',
  'Newfoundland',
  'Prince Edward Island',
  'Yukon',
];

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Classify a raw wikitext birth_place value. Returns
 * { country: string, regionBucket } or null when no known country, US
 * marker, or US/Canadian state/province is found.
 */
function classifyBirthplace(rawText) {
  if (rawText === null || rawText === undefined) return null;
  // [[Link|Display]] -> Display; drop templates {{...}}; keep plain text.
  const text = rawText
    .replace(/\{\{[^{}]*\}\}/g, ' ')
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[/g, '')
    .replace(/\]\]/g, '');
  const hasUsMarker = /\b(U\.S\.A\.|U\.S\.|USA|United States)(?![A-Za-z])/.test(text);
  if (hasUsMarker) return { country: 'United States', regionBucket: 'north-american' };
  for (const country of COUNTRY_NAMES_SORTED) {
    if (country === 'Georgia') continue; // ambiguous with the US state; handled below
    if (new RegExp(`\\b${escapeRegExp(country)}\\b`).test(text)) {
      return { country, regionBucket: REGION_BY_COUNTRY[country] };
    }
  }
  // "Georgia" as a country (Tbilisi etc.) vs the US state: state wins only
  // with a US marker (handled above) or a known US-state companion.
  if (/\bTbilisi\b|\bKutaisi\b|\bBatumi\b/.test(text)) {
    return { country: 'Georgia', regionBucket: 'european' };
  }
  for (const state of US_STATES) {
    if (new RegExp(`\\b${escapeRegExp(state)}\\b`).test(text)) {
      return { country: 'United States', regionBucket: 'north-american' };
    }
  }
  if (/\bGeorgia\b/.test(text)) return { country: 'Georgia', regionBucket: 'european' };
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
      byId.set(entry.playerId, { ...entry, altIds: { ...entry.altIds } });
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
  return players.filter((player) => player.nbaAvailable || player.bbref !== null);
}

// ---------------------------------------------------------------------------
// Wikipedia birthplace fetching (cached, batched 50 titles per request)
// ---------------------------------------------------------------------------
function loadBirthplaceCache() {
  if (!existsSync(cachePath)) return new Map();
  try {
    return new Map(Object.entries(JSON.parse(readFileSync(cachePath, 'utf8'))));
  } catch {
    return new Map();
  }
}

function saveBirthplaceCache(cache) {
  mkdirSync(dirname(cachePath), { recursive: true });
  writeFileSync(cachePath, JSON.stringify(Object.fromEntries(cache), null, 2));
}

function asciiFold(name) {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function birthPlaceFromWikitext(text) {
  const match = text.match(/birth_place\s*=\s*([^\n]+)/);
  return match === null ? null : match[1].trim();
}

async function fetchWikipediaBatch(players) {
  // Returns { results, settled }: results maps playerId -> classified|null;
  // settled holds playerIds whose chunk request succeeded (safe to cache,
  // including null for missing pages). Failed chunks stay unsettled so a
  // rerun retries them instead of caching a poisoned null.
  const titles = [];
  const titleOwner = new Map(); // requested title -> playerId
  for (const player of players) {
    for (const variant of new Set([player.displayName, asciiFold(player.displayName)])) {
      if (!titleOwner.has(variant)) {
        titleOwner.set(variant, player.playerId);
        titles.push(variant);
      }
    }
  }
  const results = new Map(players.map((player) => [player.playerId, null]));
  const settled = new Set();
  for (let i = 0; i < titles.length; i += 50) {
    const chunk = titles.slice(i, i + 50);
    const url =
      'https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main' +
      `&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(chunk.join('|'))}`;
    let json = null;
    for (let attempt = 0; attempt < 4 && json === null; attempt += 1) {
      try {
        const response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
        if (response.status === 200) {
          json = await response.json();
        } else if (attempt < 3) {
          await new Promise((resolveSleep) => setTimeout(resolveSleep, 1000 * 2 ** attempt));
        }
      } catch {
        if (attempt < 3) {
          await new Promise((resolveSleep) => setTimeout(resolveSleep, 1000 * 2 ** attempt));
        }
      }
    }
    if (json === null) continue;
    for (const variant of chunk) {
      const playerId = titleOwner.get(variant);
      if (playerId !== undefined) settled.add(playerId);
    }
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 150));
    // Map each final page title back to the requested variant that led there.
    const canonicalToVariant = new Map();
    for (const page of json.query?.pages ?? []) {
      canonicalToVariant.set(page.title, page.title);
    }
    for (const redirect of json.query?.redirects ?? []) {
      canonicalToVariant.set(redirect.from, redirect.to);
    }
    for (const normalized of json.query?.normalized ?? []) {
      canonicalToVariant.set(normalized.from, normalized.to);
    }
    const resolveVariant = (variant) => {
      let current = variant;
      for (let depth = 0; depth < 8; depth += 1) {
        const next = canonicalToVariant.get(current);
        if (next === undefined || next === current) return current;
        current = next;
      }
      return current;
    };
    for (const page of json.query?.pages ?? []) {
      if ('missing' in page) continue;
      const text = page.revisions?.[0]?.slots?.main?.content ?? '';
      const birthPlace = birthPlaceFromWikitext(text);
      if (birthPlace === null) continue;
      const classified = classifyBirthplace(birthPlace);
      if (classified === null) continue;
      for (const variant of chunk) {
        const playerId = titleOwner.get(variant);
        if (playerId === undefined) continue;
        if (resolveVariant(variant) !== page.title) continue;
        if (results.get(playerId) === null) {
          results.set(playerId, { ...classified, birthPlace });
        }
      }
    }
  }
  return { results, settled };
}

async function scrapeBatch(players, cache) {
  const missing = players.filter((player) => !cache.has(player.playerId));
  if (missing.length === 0) return;
  const { results, settled } = await fetchWikipediaBatch(missing);
  for (const player of missing) {
    if (settled.has(player.playerId)) {
      cache.set(player.playerId, results.get(player.playerId) ?? null);
    }
  }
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
    const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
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

async function playerImageUsable(player, verdicts) {
  if (verdicts.has(player.playerId)) return verdicts.get(player.playerId);
  let usable = false;
  if (player.nbaAvailable) {
    usable = await fetchImageOk(nbaHeadshotUrl(player, '260x190'), 'png');
  }
  if (!usable && player.bbref !== null) {
    usable = await fetchImageOk(bbrefHeadshotUrl(player), 'jpg');
  }
  verdicts.set(player.playerId, usable);
  return usable;
}

// ---------------------------------------------------------------------------
// Slot assignment
// ---------------------------------------------------------------------------
function assignmentPlan(slots, classified, unclassified, { includeFinalResort = true } = {}) {
  const plan = new Map();
  const byRegionBuild = new Map();
  const byRegion = new Map();
  const addToPools = (candidate, regionBucket) => {
    const key = `${regionBucket}|${candidate.buildVibe}`;
    if (!byRegionBuild.has(key)) byRegionBuild.set(key, []);
    byRegionBuild.get(key).push(candidate);
    if (!byRegion.has(regionBucket)) byRegion.set(regionBucket, []);
    byRegion.get(regionBucket).push(candidate);
  };
  for (const candidate of classified) addToPools(candidate, candidate.regionBucket);
  // Unclassified players (no Wikipedia birthplace found) only ever fill
  // north-american slots, after classified north-american players.
  for (const candidate of unclassified) addToPools(candidate, 'north-american');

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
    [heroSlots, (slot) => byRegionBuild.get(`${slot.regionBucket}|${slot.buildVibe}`) ?? []],
    [standardSlots, (slot) => byRegionBuild.get(`${slot.regionBucket}|${slot.buildVibe}`) ?? []],
    [heroSlots, (slot) => byRegion.get(slot.regionBucket) ?? []],
    [standardSlots, (slot) => byRegion.get(slot.regionBucket) ?? []],
    // pacific-islander slots may fall back to Australian-born players
    // (classified european), as a last resort.
    [
      heroSlots,
      (slot) => (slot.regionBucket === 'pacific-islander' ? (byRegion.get('european') ?? []) : []),
    ],
    [
      standardSlots,
      (slot) => (slot.regionBucket === 'pacific-islander' ? (byRegion.get('european') ?? []) : []),
    ],
    // Final resort for any still-unfilled slot (scarce-region pools can run
    // dry): any remaining north-american player. A face beats a monogram.
    // Excluded from the adaptive scrape stop check (includeFinalResort).
    ...(includeFinalResort
      ? [
          [heroSlots, () => byRegion.get('north-american') ?? []],
          [standardSlots, () => byRegion.get('north-american') ?? []],
        ]
      : []),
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
  const unclassified = [];
  for (const player of players) {
    const birthplace = cache.get(player.playerId) ?? null;
    const candidate = {
      player,
      buildVibe: buildVibeForPlayer(player),
      regionBucket: birthplace?.regionBucket ?? null,
      birthplace,
    };
    if (birthplace === null) unclassified.push(candidate);
    else classified.push(candidate);
  }
  return { classified, unclassified };
}

async function assignVerified(slots, classified, unclassified) {
  const verdicts = new Map();
  let plan = assignmentPlan(slots, classified, unclassified);
  for (let round = 0; round < 64; round += 1) {
    let foundBad = false;
    for (const candidate of plan.values()) {
      if (!(await playerImageUsable(candidate.player, verdicts))) {
        foundBad = true;
        break;
      }
    }
    if (!foundBad) return plan;
    // Replan without any player whose image failed verification.
    const usableClassified = classified.filter((c) => verdicts.get(c.player.playerId) !== false);
    const usableUnclassified = unclassified.filter(
      (c) => verdicts.get(c.player.playerId) !== false,
    );
    plan = assignmentPlan(slots, usableClassified, usableUnclassified);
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
    `deck slots: ${slots.length}; candidates: ${candidates.length}; cached birthplaces: ${candidates.filter((p) => cache.has(p.playerId)).length}`,
  );

  const planSize = () => {
    const { classified, unclassified } = classifyPlayers(
      candidates.filter((player) => cache.has(player.playerId)),
      cache,
    );
    return assignmentPlan(slots, classified, unclassified, { includeFinalResort: false }).size;
  };

  if (probe) {
    const queue = candidates.filter((player) => !cache.has(player.playerId));
    console.log(`probe: fetching Wikipedia birthplaces for ${queue.length} candidates...`);
    for (let i = 0; i < queue.length; i += 200) {
      await scrapeBatch(queue.slice(i, i + 200), cache);
      console.log(`  fetched ${Math.min(i + 200, queue.length)}/${queue.length}`);
    }
  } else {
    let cursor = 0;
    while (cursor < candidates.length) {
      if (planSize() === slots.length) break;
      await scrapeBatch(candidates.slice(cursor, cursor + 200), cache);
      cursor += 200;
      console.log(`  scraped ~${cursor} candidates; plan fills ${planSize()}/${slots.length}`);
    }
  }

  const scrapedPlayers = candidates.filter((player) => cache.has(player.playerId));
  const { classified, unclassified } = classifyPlayers(scrapedPlayers, cache);

  const histogram = new Map();
  for (const candidate of classified) {
    const key = `${candidate.regionBucket}|${candidate.buildVibe}`;
    histogram.set(key, (histogram.get(key) ?? 0) + 1);
  }
  console.log(`classified: ${classified.length}; unclassified: ${unclassified.length}`);
  console.log('classified pool (region|build -> count):');
  for (const key of [...histogram.keys()].sort()) {
    console.log(`  ${key}: ${histogram.get(key)}`);
  }

  if (probe) {
    console.log('probe complete');
    return;
  }

  const plan = await assignVerified(slots, classified, unclassified);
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
  lines.push('// catalog players matched to the slot by Wikipedia birthplace region bucket');
  lines.push('// and height build vibe, least-recognizable players first. Photos are');
  lines.push('// hotlinked (NBA CDN first, Basketball-Reference fallback) via');
  lines.push('// deckPortraitUrls in portrait-creator.ts; no image files are committed.');
  lines.push(
    "import type { PortraitBuildVibe, PortraitRegionBucket } from '@hoop-rush/data-contracts';",
  );
  lines.push('');
  lines.push('export interface DeckPhotoSource {');
  lines.push('  readonly displayName: string;');
  lines.push('  readonly playerExternalId: string | null;');
  lines.push('  readonly nbaHeadshotAvailable: boolean;');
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
    const sourceRegion = candidate.regionBucket ?? 'north-american (unclassified)';
    if (candidate.regionBucket !== slot.regionBucket || candidate.buildVibe !== slot.buildVibe) {
      relaxed.push(
        `${slot.portraitId} slot=${slot.regionBucket}/${slot.buildVibe} source=${sourceRegion}/${candidate.buildVibe} (${player.displayName})`,
      );
    }
    lines.push(
      `  ${JSON.stringify(slot.portraitId)}: { displayName: ${JSON.stringify(player.displayName)}, playerExternalId: ${JSON.stringify(player.playerExternalId)}, nbaHeadshotAvailable: ${player.nbaAvailable}, bbref: ${JSON.stringify(player.bbref)}, birthplaceCountry: ${JSON.stringify(candidate.birthplace?.country ?? 'Unknown')}, regionBucket: ${JSON.stringify(candidate.regionBucket ?? 'north-american')}, buildVibe: ${JSON.stringify(candidate.buildVibe)} },`,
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
