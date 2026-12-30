import type {
  BloodlineParent,
  PortraitHeritageBucket,
  Position,
  ProspectBloodlineRelation,
  ProspectRegion,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';
import {
  MONIKER_BIG_TEMPLATES,
  MONIKER_NOUNS,
  MONIKER_PLACE_SUFFIX_TEMPLATES,
  REAL_LEGEND_NAMES,
  REGION_NAME_POOLS,
  type RegionNamePool,
} from './name-pools.ts';

export function normalizeNameKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const LEGEND_NAME_KEYS: ReadonlySet<string> = new Set(
  REAL_LEGEND_NAMES.map((name) => normalizeNameKey(name)),
);

export function isRealLegendName(displayName: string): boolean {
  const key = normalizeNameKey(displayName);
  if (LEGEND_NAME_KEYS.has(key)) return true;
  const withoutSuffix = key.replace(/ (jr|ii|iii|iv)$/, '');
  return withoutSuffix !== key && LEGEND_NAME_KEYS.has(withoutSuffix);
}

export function regionNamePool(region: ProspectRegion): RegionNamePool {
  return REGION_NAME_POOLS[region];
}

export function heritageForName(region: ProspectRegion, lastName: string): PortraitHeritageBucket {
  const pool = REGION_NAME_POOLS[region];
  return pool.heritageOverrides?.[lastName] ?? pool.heritage;
}

export interface GeneratedProspectName {
  readonly firstName: string;
  readonly lastName: string;
  readonly suffix: string | null;
  readonly displayName: string;
  readonly region: ProspectRegion;
  readonly heritageBucket: PortraitHeritageBucket;
  readonly hometown: string;
  readonly country: string;
}

export interface GenerateNameInput {
  readonly rng: Rng;
  readonly region: ProspectRegion;
  readonly usedNameKeys: ReadonlySet<string>;
  readonly classSurnames: ReadonlyMap<string, number>;
  readonly bloodline?: {
    readonly parent: BloodlineParent;
    readonly relation: ProspectBloodlineRelation;
  };
}

function composeDisplayName(firstName: string, lastName: string, suffix: string | null): string {
  return [firstName, lastName, suffix ?? ''].filter((part) => part.length > 0).join(' ');
}

function pickSuffix(rng: Rng, bloodlineRelation?: ProspectBloodlineRelation): string | null {
  if (bloodlineRelation !== undefined) {
    if (bloodlineRelation === 'son') {
      const roll = rng.next();
      return roll < 0.62 ? 'Jr.' : roll < 0.86 ? 'II' : 'III';
    }
    if (bloodlineRelation === 'younger-brother') {
      const roll = rng.next();
      return roll < 0.55 ? 'II' : 'III';
    }
    const roll = rng.next();
    return roll < 0.5 ? 'II' : 'III';
  }
  const roll = rng.next();
  return roll < 0.42 ? 'Jr.' : roll < 0.76 ? 'II' : 'III';
}

function pickCity(pool: RegionNamePool, rng: Rng): { hometown: string; country: string } {
  const city = rng.pick(pool.cities);
  return { hometown: city.city, country: city.country };
}

export function generateProspectName(input: GenerateNameInput): GeneratedProspectName {
  const pool = regionNamePool(input.region);
  if (input.bloodline !== undefined) {
    const { parent, relation } = input.bloodline;
    const firstName = rngFirstName(input.rng, pool);
    const lastName = parent.surname;
    const suffix = pickSuffix(input.rng, relation);
    const displayName = composeDisplayName(firstName, lastName, suffix);
    const { hometown, country } = pickCity(pool, input.rng);
    return {
      firstName,
      lastName,
      suffix,
      displayName,
      region: input.region,
      heritageBucket: parent.regionBucket,
      hometown,
      country,
    };
  }

  let candidate: GeneratedProspectName | null = null;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const firstName = rngFirstName(input.rng, pool);
    const lastName = rngLastName(input.rng, pool);
    const suffix = input.rng.chance(pool.suffixRate) ? pickSuffix(input.rng) : null;
    const displayName = composeDisplayName(firstName, lastName, suffix);
    const key = normalizeNameKey(displayName);
    const surnameKey = normalizeNameKey(lastName);
    const surnameOverloaded = (input.classSurnames.get(surnameKey) ?? 0) >= 2;
    if (
      input.usedNameKeys.has(key) ||
      isRealLegendName(displayName) ||
      (attempt < 24 && surnameOverloaded)
    ) {
      continue;
    }
    const { hometown, country } = pickCity(pool, input.rng);
    candidate = {
      firstName,
      lastName,
      suffix,
      displayName,
      region: input.region,
      heritageBucket: heritageForName(input.region, lastName),
      hometown,
      country,
    };
    break;
  }
  if (candidate === null) {
    throw new Error(`prospect name generation exhausted retries for region ${input.region}`);
  }
  return candidate;
}

function rngFirstName(rng: Rng, pool: RegionNamePool): string {
  if (pool.initialFirstNames.length > 0 && rng.chance(pool.initialNicknameRate)) {
    return rng.pick(pool.initialFirstNames);
  }
  return rng.pick(pool.firstNames);
}

function rngLastName(rng: Rng, pool: RegionNamePool): string {
  if (rng.chance(pool.hyphenatedRate)) {
    const first = rng.pick(pool.lastNames);
    let second = rng.pick(pool.lastNames);
    if (second === first) {
      const index = (pool.lastNames.indexOf(first) + 1) % pool.lastNames.length;
      second = pool.lastNames[index] ?? second;
    }
    return `${first}-${second}`;
  }
  return rng.pick(pool.lastNames);
}

export interface HypeNicknameInput {
  readonly rng: Rng;
  readonly region: ProspectRegion;
  readonly primaryPosition: Position;
  readonly usedNicknames: ReadonlySet<string>;
}

export function generateHypeNickname(input: HypeNicknameInput): string {
  const pool = regionNamePool(input.region);
  const isBig = input.primaryPosition === 'C' || input.primaryPosition === 'PF';
  const templates = isBig ? MONIKER_BIG_TEMPLATES : MONIKER_PLACE_SUFFIX_TEMPLATES;
  let candidate = '';
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const place = input.rng.pick(pool.monikerPlaces);
    const noun = input.rng.pick(MONIKER_NOUNS);
    const template = input.rng.pick(templates);
    let built = template.replaceAll('{place}', place).replaceAll('{noun}', noun);
    if (template === 'Big {place}' && input.rng.chance(0.35)) {
      built = `${built} Jr.`;
    }
    candidate = built;
    if (!input.usedNicknames.has(normalizeNameKey(candidate))) {
      return candidate;
    }
  }
  return `${candidate} ${String(input.rng.nextInt(2, 9))}`;
}
