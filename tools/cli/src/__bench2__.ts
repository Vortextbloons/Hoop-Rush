import { readFileSync } from 'node:fs';
import { parseSeasonDraftCatalog, franchiseEraPoolSchema } from '@hoop-rush/data-contracts';
import { createPackagedData } from './commands/data-loader.ts';
import { sha256Hex } from './io.ts';

function time(label: string, fn: () => unknown) {
  const t0 = performance.now();
  const r = fn();
  console.log(`${label}: ${(performance.now() - t0).toFixed(1)}ms`);
  return r;
}

const catalogPath = 'apps/web/static/data/draft-catalog.json';
const bytes = time('readFileSync draft-catalog (17.8MB)', () => readFileSync(catalogPath));
time('sha256Hex', () => sha256Hex(bytes as Buffer));
const json = time(
  'JSON.parse draft-catalog',
  () => JSON.parse((bytes as Buffer).toString('utf8')) as unknown,
);
const parsed = time('parseSeasonDraftCatalog (zod)', () => parseSeasonDraftCatalog(json));
time('structuredClone(parsed catalog)', () => structuredClone(parsed));
time('structuredClone(raw json)', () => structuredClone(json));

const packaged = time('createPackagedData (manifest parse)', () => createPackagedData());
time('eraProfile() first', () => packaged.eraProfile());
time('draftCatalog() first (cached instance)', () => packaged.draftCatalog());
time('draftCatalog() second (instance cache)', () => packaged.draftCatalog());
const fresh = createPackagedData();
time('draftCatalog() fresh instance', () => fresh.draftCatalog());
time('pool lakers/2010s first', () => packaged.pool('lakers', '2010s'));
const poolBytes = readFileSync('apps/web/static/data/pools/lakers-2010s.json');
const poolJson = JSON.parse(poolBytes.toString('utf8')) as unknown;
time('franchiseEraPoolSchema.safeParse (zod)', () => franchiseEraPoolSchema.safeParse(poolJson));
time('playersIndex() first', () => packaged.playersIndex());
