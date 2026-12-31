import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UsageError } from '../args.ts';
import { labCommands } from '../registry/lab.ts';
import { hotSeatDisplayDollars, hotSeatScenarioDefinition } from '@hoop-rush/engine';
import {
  buildHotSeatScenarioRun,
  eraIdForHotSeatScenarioYear,
  formatHotSeatScenarioDollars,
  goalLabelForHotSeatScenario,
  loadHotSeatHistoricalCatalogForLab,
  parseHotSeatLabScenarioId,
} from './lab-franchise-universe-scenarios.ts';
import { labHotSeat, resolveHotSeatSeed } from './lab-franchise-universe.ts';

describe('lab hot seat scenario ids and eras', () => {
  test('accepts the four historical scenarios and rejects others', () => {
    expect(parseHotSeatLabScenarioId('okc-2012')).toBe('okc-2012');
    expect(parseHotSeatLabScenarioId(' DET-2023 ')).toBe('det-2023');
    expect(parseHotSeatLabScenarioId('bkn-2013')).toBe('bkn-2013');
    expect(parseHotSeatLabScenarioId('sas-2023')).toBe('sas-2023');
    expect(() => parseHotSeatLabScenarioId('lal-2020')).toThrow(UsageError);
    expect(() => parseHotSeatLabScenarioId('lal-2020')).toThrow(/okc-2012/);
  });

  test('labels each scenario goal from its definition', () => {
    expect(goalLabelForHotSeatScenario('okc-2012')).toBe('2 championships');
    expect(goalLabelForHotSeatScenario('det-2023')).toBe('1 playoff series win');
    expect(goalLabelForHotSeatScenario('bkn-2013')).toBe('1 Finals appearance');
    expect(goalLabelForHotSeatScenario('sas-2023')).toBe('1 playoff series win');
  });

  test('maps scenario season years to manifest era profiles', () => {
    expect(eraIdForHotSeatScenarioYear(2012)).toBe('2010s');
    expect(eraIdForHotSeatScenarioYear(2013)).toBe('2010s');
    expect(eraIdForHotSeatScenarioYear(2023)).toBe('2020s');
  });

  test('lab command rejects flags that conflict with a scenario run', () => {
    expect(() => labHotSeat({ scenario: 'okc-2012', team: 'thunder' })).toThrow(UsageError);
    expect(() => labHotSeat({ scenario: 'okc-2012', teams: '6' })).toThrow(UsageError);
    expect(() => labHotSeat({ scenario: 'okc-2012', years: '5' })).toThrow(UsageError);
    expect(() => labHotSeat({ scenario: 'nope-2000' })).toThrow(UsageError);
  });
});

describe('lab hot seat historical catalog', () => {
  test('loads the packaged catalog with every scenario season', () => {
    const catalog = loadHotSeatHistoricalCatalogForLab();
    expect(catalog.catalogVersion.length).toBeGreaterThan(0);
    const seasonKeys = catalog.seasons.map((season) => String(season.seasonKey));
    expect(seasonKeys).toContain('2012-13');
    expect(seasonKeys).toContain('2013-14');
    expect(seasonKeys).toContain('2023-24');
    for (const season of catalog.seasons) {
      expect(season.teams).toHaveLength(30);
    }
  });

  test('rejects missing and malformed catalog files as usage errors', () => {
    expect(() => loadHotSeatHistoricalCatalogForLab('/nope/hot-seat/catalog.json')).toThrow(
      UsageError,
    );
    const dir = mkdtempSync(join(tmpdir(), 'hot-seat-catalog-'));
    try {
      const path = join(dir, 'catalog.json');
      writeFileSync(path, '{"schemaVersion": 99}');
      expect(() => loadHotSeatHistoricalCatalogForLab(path)).toThrow(UsageError);
      expect(() => loadHotSeatHistoricalCatalogForLab(path)).toThrow(/fails validation/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('lab hot seat scenario run construction', () => {
  test('builds the real OKC scenario state with its featured core protected', () => {
    const seed = resolveHotSeatSeed('1');
    const built = buildHotSeatScenarioRun({
      scenarioId: 'okc-2012',
      seed,
      nowIso: '2026-01-01T00:00:00.000Z',
    });
    const definition = hotSeatScenarioDefinition('okc-2012');
    expect(built.eraId).toBe('2010s');
    expect(String(built.initialState.userTeamId)).toBe('thunder');
    expect(built.initialState.seasonYear).toBe(2012);
    expect(built.initialState.teams).toHaveLength(30);
    expect(built.initialState.header.clockYears).toBe(4);
    expect(built.env.historicalCatalog?.catalogVersion).toBe(built.catalogVersion);
    expect(built.goalLabel).toBe('2 championships');
    expect(built.featuredPlayerNames).toEqual([...definition.featuredPlayerNames]);
    const protectedNames = built.initialState.players
      .filter((player) => built.protectedPlayerIds.includes(player.playerId))
      .map((player) => player.displayName)
      .sort();
    expect(protectedNames).toEqual([...definition.featuredPlayerNames].sort());
    expect(protectedNames).toContain('Kevin Durant');
    expect(protectedNames).toContain('James Harden');
  });

  test('formats scenario dollars through the engine display conversion', () => {
    const expected = `$${(hotSeatDisplayDollars(125_000_000, 'okc-2012') / 1_000_000).toFixed(1)}M`;
    expect(formatHotSeatScenarioDollars(125_000_000, 'okc-2012')).toBe(expected);
    expect(formatHotSeatScenarioDollars(125_000_000)).toBe('$125.0M');
  });
});

describe('lab hot-seat registration', () => {
  test('help documents scenarios, the catalog flag, and the 5-seed audit sweep', () => {
    const spec = labCommands.find((command) => command.name === 'lab hot-seat');
    expect(spec).toBeDefined();
    expect(spec?.help).toContain('--scenario');
    expect(spec?.help).toContain('--scenario-catalog');
    expect(spec?.help).toContain('okc-2012');
    expect(spec?.help).toContain('sas-2023');
    expect(spec?.help).toContain('--seed $s');
    expect(spec?.options.scenario).toBe('string');
    expect(spec?.options['scenario-catalog']).toBe('string');
  });
});
