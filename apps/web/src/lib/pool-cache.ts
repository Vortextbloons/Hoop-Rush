import type Dexie from 'dexie';
import type { EntityTable } from 'dexie';
import { franchiseEraPoolSchema, type FranchiseEraPool } from '@hoop-rush/data-contracts';
import { isLiteMode } from './device-capabilities';
interface CachedPoolRecord {
  key: string;
  contentHash: string;
  pool: FranchiseEraPool;
  savedAt: number;
  cacheVersion?: number;
}
interface CachedAssetRecord {
  key: string;
  value: unknown;
  savedAt: number;
  cacheVersion?: number;
}
// Bump these when a cached domain schema or parser changes; older records are
// re-parsed once before being trusted again.
const PARSED_POOL_CACHE_VERSION = 1;
const PARSED_ASSET_CACHE_VERSION = 1;
const POOL_CACHE_MAX_POOLS_DEFAULT = 60;
const POOL_CACHE_MAX_POOLS_LITE = 10;
const POOL_CACHE_MAX_ASSETS_DEFAULT = 24;
const POOL_CACHE_MAX_ASSETS_LITE = 8;
const PRUNE_EVERY_WRITES = 8;
const PRUNE_HARD_SLACK = 8;
let poolWritesSincePrune = 0;
let assetWritesSincePrune = 0;
function poolCacheMaxPools(): number {
  return isLiteMode() ? POOL_CACHE_MAX_POOLS_LITE : POOL_CACHE_MAX_POOLS_DEFAULT;
}
function poolCacheMaxAssets(): number {
  return isLiteMode() ? POOL_CACHE_MAX_ASSETS_LITE : POOL_CACHE_MAX_ASSETS_DEFAULT;
}
type HoopRushCacheDb = Dexie & {
  pools: EntityTable<CachedPoolRecord, 'key'>;
  assets: EntityTable<CachedAssetRecord, 'key'>;
};
let dbPromise: Promise<HoopRushCacheDb> | null = null;
const parsedPoolCache = new Map<string, { hash: string; pool: FranchiseEraPool }>();
const PARSED_POOL_CACHE_MAX = 16;
function rememberParsedPool(key: string, hash: string, pool: FranchiseEraPool): void {
  parsedPoolCache.delete(key);
  parsedPoolCache.set(key, { hash, pool });
  while (parsedPoolCache.size > PARSED_POOL_CACHE_MAX) {
    const oldest = parsedPoolCache.keys().next().value;
    if (oldest === undefined) break;
    parsedPoolCache.delete(oldest);
  }
}
async function openDb(): Promise<HoopRushCacheDb> {
  // Imported on demand so pages that never touch the cache (home, roster) do not
  // load Dexie on their critical path.
  const { default: Dexie } = await import('dexie');
  const db = new Dexie('hoop-rush') as HoopRushCacheDb;
  db.version(1).stores({
    pools: 'key',
  });
  db.version(2).stores({
    pools: 'key',
    assets: 'key',
  });
  db.version(3).stores({
    pools: 'key, savedAt',
    assets: 'key, savedAt',
  });
  return db;
}
function getDb(): Promise<HoopRushCacheDb> {
  if (dbPromise === null) {
    dbPromise = openDb().catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}
async function pruneCache<T extends { key: string; savedAt: number }>(
  table: EntityTable<T, 'key'>,
  count: number,
  max: number,
): Promise<void> {
  if (count <= max) return;
  const victims = await table
    .orderBy('savedAt')
    .limit(count - max)
    .primaryKeys();
  if (victims.length > 0) await table.bulkDelete(victims);
}
export async function readCachedPool(
  key: string,
  expectedHash: string,
): Promise<FranchiseEraPool | null> {
  const remembered = parsedPoolCache.get(key);
  if (remembered && remembered.hash === expectedHash) {
    parsedPoolCache.delete(key);
    parsedPoolCache.set(key, remembered);
    return remembered.pool;
  }
  try {
    const db = await getDb();
    const record = await db.pools.get(key);
    if (!record) return null;
    if (record.contentHash !== expectedHash) {
      console.warn(
        `[pool-cache] hash mismatch for ${key}: expected ${expectedHash}, got ${record.contentHash}`,
      );
      return null;
    }
    if (record.cacheVersion === PARSED_POOL_CACHE_VERSION) {
      rememberParsedPool(key, expectedHash, record.pool);
      return record.pool;
    }
    const pool = franchiseEraPoolSchema.parse(record.pool);
    rememberParsedPool(key, expectedHash, pool);
    void db.pools.put({ ...record, pool, cacheVersion: PARSED_POOL_CACHE_VERSION }).catch(() => {});
    return pool;
  } catch (error) {
    console.warn('[pool-cache] readCachedPool failed', error);
    return null;
  }
}
export async function writeCachedPool(
  key: string,
  contentHash: string,
  pool: FranchiseEraPool,
): Promise<void> {
  try {
    const db = await getDb();
    await db.pools.put({
      key,
      contentHash,
      pool,
      savedAt: Date.now(),
      cacheVersion: PARSED_POOL_CACHE_VERSION,
    });
    rememberParsedPool(key, contentHash, pool);
    poolWritesSincePrune += 1;
    const max = poolCacheMaxPools();
    const count = await db.pools.count();
    if (poolWritesSincePrune >= PRUNE_EVERY_WRITES || count > max + PRUNE_HARD_SLACK) {
      poolWritesSincePrune = 0;
      await pruneCache(db.pools, count, max);
    }
  } catch (error) {
    console.warn('[pool-cache] writeCachedPool failed', error);
  }
}
export async function readCachedAsset<T>(
  contentHash: string,
  parse: (value: unknown) => T,
): Promise<T | null> {
  try {
    const db = await getDb();
    const record = await db.assets.get(contentHash);
    if (!record) return null;
    if (record.cacheVersion === PARSED_ASSET_CACHE_VERSION) {
      return record.value as T;
    }
    const parsed = parse(record.value);
    void db.assets
      .put({
        ...record,
        value: parsed,
        cacheVersion: PARSED_ASSET_CACHE_VERSION,
      })
      .catch(() => {});
    return parsed;
  } catch (error) {
    console.warn('[pool-cache] readCachedAsset failed', error);
    return null;
  }
}
export async function writeCachedAsset(contentHash: string, value: unknown): Promise<void> {
  try {
    const db = await getDb();
    await db.assets.put({
      key: contentHash,
      value,
      savedAt: Date.now(),
      cacheVersion: PARSED_ASSET_CACHE_VERSION,
    });
    assetWritesSincePrune += 1;
    const max = poolCacheMaxAssets();
    const count = await db.assets.count();
    if (assetWritesSincePrune >= PRUNE_EVERY_WRITES || count > max + PRUNE_HARD_SLACK) {
      assetWritesSincePrune = 0;
      await pruneCache(db.assets, count, max);
    }
  } catch (error) {
    console.warn('[pool-cache] writeCachedAsset failed', error);
  }
}
