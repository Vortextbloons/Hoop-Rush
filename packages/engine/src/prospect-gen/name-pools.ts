import type { PortraitHeritageBucket, ProspectRegion } from '@hoop-rush/data-contracts';
import poolsData from './data/name-pools.json';

export interface RegionCity {
  readonly city: string;
  readonly country: string;
}

export interface RegionNamePool {
  readonly region: ProspectRegion;
  readonly label: string;
  readonly heritage: PortraitHeritageBucket;
  readonly heritageOverrides?: Readonly<Record<string, PortraitHeritageBucket>>;
  readonly cities: readonly RegionCity[];
  readonly firstNames: readonly string[];
  readonly lastNames: readonly string[];
  readonly initialFirstNames: readonly string[];
  readonly initialNicknameRate: number;
  readonly hyphenatedRate: number;
  readonly suffixRate: number;
  readonly monikerPlaces: readonly string[];
}

export const REGION_NAME_POOLS = poolsData.regionNamePools as unknown as Readonly<
  Record<ProspectRegion, RegionNamePool>
>;

export const MONIKER_NOUNS: readonly string[] = poolsData.monikerNouns;

export const MONIKER_PLACE_SUFFIX_TEMPLATES: readonly string[] =
  poolsData.monikerPlaceSuffixTemplates;

export const MONIKER_BIG_TEMPLATES: readonly string[] = poolsData.monikerBigTemplates;

export const REAL_LEGEND_NAMES: readonly string[] = poolsData.realLegendNames;
