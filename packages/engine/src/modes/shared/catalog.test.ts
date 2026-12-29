import { describe, expect, it } from 'bun:test';
import { buildCapRushTestCatalog, capRushTestCatalogSource } from '@hoop-rush/test-fixtures';
import { adaptSourceCatalog, assertCatalogSourceMatches, buildCatalogIndex } from './catalog.ts';

describe('shared catalog adaptation', () => {
  it('drops out-of-range overalls by default and keeps them with catalog overalls', () => {
    const base = buildCapRushTestCatalog();
    const source = capRushTestCatalogSource(base);
    const catalog = {
      ...base,
      candidates: base.candidates.map((candidate, index) =>
        index === 0
          ? {
              ...candidate,
              summaryRatings: { ...candidate.summaryRatings, overallRating: 101 },
            }
          : candidate,
      ),
    };
    const filtered = adaptSourceCatalog(catalog, source);
    expect(filtered.candidates.some((player) => player.originalOverall > 99)).toBe(false);
    const kept = adaptSourceCatalog(catalog, source, true);
    expect(kept.candidates.some((player) => player.originalOverall === 101)).toBe(true);
  });

  it('rejects a mismatched catalog source', () => {
    const catalog = buildCapRushTestCatalog();
    const source = capRushTestCatalogSource(catalog);
    expect(() =>
      assertCatalogSourceMatches(source, { ...source, catalogHash: 'f'.repeat(64) }),
    ).toThrow(/catalog source mismatch/);
    expect(() => assertCatalogSourceMatches(source, source)).not.toThrow();
  });

  it('indexes players by version with salaries sorted per slot', () => {
    const catalog = buildCapRushTestCatalog();
    const source = capRushTestCatalogSource(catalog);
    const adapted = adaptSourceCatalog(catalog, source);
    const index = buildCatalogIndex(adapted);
    expect(index.byVersionId.size).toBe(adapted.candidates.length);
    const pgSalaries = index.salaryOptionsBySlot.get('PG') ?? [];
    const amounts = pgSalaries.map((entry) => entry.salaryDollars);
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
  });
});
