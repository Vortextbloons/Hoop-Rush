import { describe, expect, test } from 'bun:test';
import { buildCapRushTestCatalog, capRushTestCatalogSource } from '@hoop-rush/test-fixtures';
import { adaptCapRushCatalog } from './catalog.ts';

describe('cap rush catalog adaptation', () => {
  test('drops candidates whose overall falls outside the draft range', () => {
    const catalog = buildCapRushTestCatalog();
    const source = capRushTestCatalogSource(catalog);
    const adapted = adaptCapRushCatalog(catalog, source);
    expect(adapted.candidates.length).toBeGreaterThan(0);
    for (const candidate of adapted.candidates) {
      expect(candidate.originalOverall).toBeGreaterThanOrEqual(40);
      expect(candidate.originalOverall).toBeLessThanOrEqual(99);
    }
  });
});
