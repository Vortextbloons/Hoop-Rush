import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { createRewriteRun } from '@hoop-rush/engine';
import { seedSchema } from '@hoop-rush/data-contracts';
import {
  UsageError,
  labWire,
  loadRewriteCatalogFile,
  loadWireInput,
  parseWireSeed,
  resolveWireScenario,
} from './wire.ts';
import { labWireReportSchema } from '../report-schemas.ts';

describe('parseWireSeed', () => {
  test('accepts integer shorthand, full hex, and defaults deterministically', () => {
    const numeric = parseWireSeed('42', 'fallback');
    expect(seedSchema.parse(numeric)).toBe(numeric);
    expect(parseWireSeed('42', 'fallback')).toBe(numeric);
    expect(parseWireSeed('7', 'fallback')).not.toBe(numeric);
    const hex = '0123456789abcdef0123456789abcdef';
    expect(parseWireSeed(hex, 'fallback')).toBe(seedSchema.parse(hex));
    expect(parseWireSeed(undefined, 'scenario-a')).toBe(parseWireSeed(null, 'scenario-a'));
    expect(parseWireSeed(undefined, 'scenario-a')).not.toBe(parseWireSeed(undefined, 'scenario-b'));
  });
});

describe('resolveWireScenario', () => {
  test('resolves year, season key, and scenario id; rejects ambiguity', () => {
    const catalog = loadRewriteCatalogFile();
    expect(resolveWireScenario(catalog, { season: '2015' }).id).toBe('2015-16-warriors');
    expect(resolveWireScenario(catalog, { season: '2015-16' }).id).toBe('2015-16-warriors');
    expect(String(resolveWireScenario(catalog, { scenario: '1995-96-bulls' }).seasonKey)).toBe(
      '1995-96',
    );
    expect(resolveWireScenario(catalog, {}).id).toBe('2015-16-warriors');
    expect(() => resolveWireScenario(catalog, { season: '2010' })).toThrow(/ambiguous/);
    expect(() => resolveWireScenario(catalog, { season: '1800' })).toThrow(UsageError);
    expect(() => resolveWireScenario(catalog, { scenario: 'nope' })).toThrow(UsageError);
  });
});

describe('loadWireInput', () => {
  test('loads a bare run state (scenario from catalog) and a wrapped file', () => {
    const catalog = loadRewriteCatalogFile();
    const scenario = resolveWireScenario(catalog, { scenario: '2015-16-warriors' });
    const state = createRewriteRun({
      runId: 'wire-input-run',
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      scenario,
      nowIso: '2026-01-01T00:00:00.000Z',
    });
    const dir = mkdtempSync(join(tmpdir(), 'hoop-rush-wire-'));
    try {
      const barePath = join(dir, 'bare.json');
      writeFileSync(barePath, JSON.stringify(state));
      const bare = loadWireInput(barePath, catalog);
      expect(bare.state.runId).toBe('wire-input-run');
      expect(bare.scenario.id).toBe('2015-16-warriors');

      const wrappedPath = join(dir, 'wrapped.json');
      writeFileSync(wrappedPath, JSON.stringify({ state, scenario }));
      expect(loadWireInput(wrappedPath, catalog).scenario.id).toBe('2015-16-warriors');

      const badPath = join(dir, 'bad.json');
      writeFileSync(badPath, JSON.stringify({ nope: true }));
      expect(() => loadWireInput(badPath, catalog)).toThrow(UsageError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('lab wire command', () => {
  test('sims a short block offline and prints sparks JSON plus the template feed', async () => {
    const report = await labWire({ slots: '2', seed: '42', offline: true, era: 'modern' });
    expect(report.ok).toBe(true);
    expect(report.command).toBe('lab wire');
    const payload = labWireReportSchema.parse(report.payload);
    expect(payload.slotsSimulated).toBe(2);
    expect(payload.gamesScanned).toBeGreaterThan(0);
    expect(payload.sparksReport.sparks.length).toBeLessThanOrEqual(5);
    expect(payload.feed.source).toBe('template');
    expect(payload.mediaEra).toBe('modern');
    expect(report.details.some((line) => line.includes('Story Sparks (JSON):'))).toBe(true);
    expect(report.details.some((line) => line.includes('Hoop Wire'))).toBe(true);
    const personas = new Set(payload.feed.posts.map((post) => post.persona));
    if (payload.sparksReport.sparks.length > 0) {
      expect(personas.size).toBe(5);
    }
  }, 60_000);

  test('count generates multiple seeded feeds in one run', async () => {
    const report = await labWire({ slots: '1', seed: '42', offline: true, count: '2' });
    expect(report.ok).toBe(true);
    const payload = labWireReportSchema.parse(report.payload);
    expect(payload.count).toBe(2);
    expect(payload.feeds).toHaveLength(2);
    expect(payload.feeds.every((feed) => feed.source === 'template')).toBe(true);
    expect(report.details.some((line) => line.includes('Block 1/2'))).toBe(true);
    expect(report.details.some((line) => line.includes('Block 2/2'))).toBe(true);
  }, 60_000);

  test('count above one cannot combine with --input', async () => {
    const catalog = loadRewriteCatalogFile();
    const scenario = resolveWireScenario(catalog, { scenario: '2015-16-warriors' });
    const state = createRewriteRun({
      runId: 'wire-count-input-run',
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      scenario,
      nowIso: '2026-01-01T00:00:00.000Z',
    });
    const dir = mkdtempSync(join(tmpdir(), 'hoop-rush-wire-count-'));
    try {
      const path = join(dir, 'state.json');
      writeFileSync(path, JSON.stringify(state));
      await expect(labWire({ input: path, count: '2', offline: true })).rejects.toThrow(UsageError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
