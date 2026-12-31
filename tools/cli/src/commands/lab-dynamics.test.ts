import { describe, expect, test } from 'bun:test';
import { createPackagedData } from './data-loader.ts';
import { resolveCatalogPlayer, runDynamicsLab } from './lab-dynamics.ts';

describe('lab dynamics resolution', () => {
  test('resolves an exact catalog season when present', () => {
    const data = createPackagedData();
    const cache = new Map();
    const hit = resolveCatalogPlayer(data, { name: 'LeBron James', season: '2008-09' }, cache);
    expect(String(hit.candidate.seasonKey)).toBe('2008-09');
    expect(hit.substituted).toBe(false);
  });

  test('falls back to the nearest catalog season and reports substitution', () => {
    const data = createPackagedData();
    const cache = new Map();
    const hit = resolveCatalogPlayer(data, { name: 'Anderson Varejao', season: '2008-09' }, cache);
    expect(hit.substituted).toBe(true);
    expect(String(hit.candidate.seasonKey)).not.toBe('2008-09');
  });

  test('unknown players fail loudly', () => {
    const data = createPackagedData();
    expect(() => resolveCatalogPlayer(data, { name: 'Nobody Real', season: '2020-21' }, new Map())).toThrow('no catalog player named');
  });
});

describe('lab dynamics tiny run', () => {
  test('runs paired variants with guardrail flagged unmet', () => {
    const { payload, failures } = runDynamicsLab({ games: '4', only: 'A' });
    expect(failures).toEqual([]);
    expect(payload.gamesPerVariant).toBe(4);
    expect(payload.pairedSeeds).toBe(true);
    expect(payload.guardrail.met).toBe(false);
    expect(payload.tests).toHaveLength(1);
    const testA = payload.tests[0]!;
    expect(testA.variants).toHaveLength(3);
    for (const variant of testA.variants) {
      expect(variant.team.games).toBe(4);
      expect(variant.players).toHaveLength(5);
      expect(Number.isFinite(variant.team.ortg)).toBe(true);
      expect(Number.isFinite(variant.team.netRtg)).toBe(true);
    }
    expect(testA.comparisons).toHaveLength(2);
    for (const comparison of testA.comparisons) {
      expect(comparison.margin.n).toBe(4);
      expect(Number.isFinite(comparison.teammateEfgPctPoints.se)).toBe(true);
    }
  });

  test('odd game counts are rejected (home/away pairing requires even)', () => {
    expect(() => runDynamicsLab({ games: '7', only: 'A' })).toThrow('--games must be an even number');
  });
});
