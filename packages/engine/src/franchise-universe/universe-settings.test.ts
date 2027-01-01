import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_DEFAULT_SETTINGS,
  UNIVERSE_INJURY_FREQUENCY_DEFAULT,
  UNIVERSE_SETTING_DEFINITIONS,
  UNIVERSE_SETTING_KEYS,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeSettingDefinitionFor,
  universeSettingsPatchSchema,
  universeSettingsSchema,
  universeSettingsStorageSchema,
  universeSetupSchema,
  universeStateSchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE, buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import { createRng } from '../sim/rng.ts';
import {
  applyUniverseCommand,
  createUniverseBaseState,
  createUniverseProspect,
  createUniverseState,
  createSyntheticUniversePlayer,
  draftClassQualityOffsetFor,
  generateUniverseProspects,
  historyDriftCoefficients,
  resolvePlayerDestiny,
  resolveUniverseSettings,
  runProactiveAiTrades,
  resolveUniverseSettingsForSetup,
  universeFatigueStrainScale,
  universeGrowthScale,
  universeHealthSettingsOf,
  universeHistoryDriftOf,
  universeIncomingOfferChance,
  universeInjuryGamesForDurationSetting,
  universeInjuryProbabilityFor,
  universeInjurySeverityMultiplier,
  universeSettingsOf,
  universeTradeStandardsForValue,
  universeTradeStandardsOf,
  sampleUniverseInjury,
  type UniverseCommandEnvironment,
  type UniverseHistoricalCatalog,
  type UniverseHistoricalPlayer,
} from './index.ts';
import { universeInGameInjuryHazardFor } from './health.ts';
import { evaluateTeamTradeSide } from '../trade/gm.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { ensureHealthForRoster, scheduleForState, simulateUniverseGame } from './phases/game-sim.ts';
import type { CareerArc } from './career-destiny.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`universe-settings-test:${label}`));
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new Error(`universe-settings test: expected ${label} to be defined`);
  return value;
}

function buildLeague(): UniverseState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    { teamId: USER_TEAM, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25 + (index % 6),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 1 + (index % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  const state = createUniverseBaseState({
    runId: 'universe-settings-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
  ensureHealthForRoster(state);
  return state;
}

const ENV: UniverseCommandEnvironment = { nowIso: NOW, profile: DEFAULT_ERA_SIM_PROFILE, context: createEngineContext() };

function apply(state: UniverseState, payload: Record<string, unknown>) {
  return applyUniverseCommand(
    state,
    { ...payload, commandId: `cmd-${String(state.revision + 1)}`, runId: state.runId, expectedRevision: state.revision } as never,
    ENV,
  );
}

function makePlayer(input: {
  readonly name: string;
  readonly teamId: string;
  readonly seasonKey: string;
  readonly index: number;
  readonly draftYear?: number;
}): UniverseHistoricalPlayer {
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const base = buildSeasonDraftCandidate({ franchiseId: input.teamId, eraId: '2010s', index: input.index });
  const playerId = playerIdSchema.parse(`p-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  const primary = positions[input.index % positions.length] ?? 'PG';
  const overall = 66 + (input.index % 14);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2010s', input.seasonKey),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(input.seasonKey),
    displayName: input.name,
    positions: { primary, secondary: [], playable: [primary], normalizationVersion: base.positions.normalizationVersion },
    summaryRatings: { overallRating: overall, offenseRating: overall, defenseRating: overall },
    age: 24 + (input.index % 7),
    draftYear: input.draftYear ?? 2008,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function buildCatalog(draftYear?: number): UniverseHistoricalCatalog {
  const seasonKey = seasonKeySchema.parse('2012-13');
  const teamDefs: readonly [string, string, 'east' | 'west'][] = [
    ['thunder', 'OKC', 'west'],
    ['rockets', 'HOU', 'west'],
    ['kings', 'SAC', 'west'],
    ['celtics', 'BOS', 'east'],
    ['nets', 'BKN', 'east'],
    ['sixers', 'PHI', 'east'],
  ];
  return {
    schemaVersion: 1,
    catalogVersion: 'universe-settings-fixture-v1',
    seasons: [
      {
        seasonKey,
        seasonYear: 2012,
        teams: teamDefs.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${teamId} display`,
          abbreviation,
          conference,
          roster: Array.from({ length: 8 }, (_, index) =>
            makePlayer({
              name: `${abbreviation} Player ${String(index + 1)}`,
              teamId,
              seasonKey: String(seasonKey),
              index,
              ...(draftYear === undefined ? {} : { draftYear }),
            }),
          ),
        })),
      },
    ],
  };
}

describe('universe settings registry and schemas', () => {
  test('registry owns one definition per key, with defaults matching the resolved defaults', () => {
    expect(UNIVERSE_SETTING_DEFINITIONS.map((definition) => definition.key)).toEqual([...UNIVERSE_SETTING_KEYS]);
    for (const definition of UNIVERSE_SETTING_DEFINITIONS) {
      expect(UNIVERSE_DEFAULT_SETTINGS[definition.key]).toBe(definition.default);
      expect(definition.min).toBeLessThan(definition.default);
      expect(definition.default).toBeLessThanOrEqual(definition.max);
    }
    expect(universeSettingDefinitionFor('injuryFrequency').default).toBe(UNIVERSE_INJURY_FREQUENCY_DEFAULT);
    expect(universeSettingDefinitionFor('historyDrift').editPolicy).toBe('creation-only');
    expect(universeSettingDefinitionFor('draftClassQuality').editPolicy).toBe('creation-only');
    expect(universeSettingDefinitionFor('injurySeverity').editPolicy).toBe('editable');
  });

  test('full settings schema accepts every boundary and rejects unknown, fractional, and out-of-range values', () => {
    expect(universeSettingsSchema.parse(UNIVERSE_DEFAULT_SETTINGS)).toEqual(UNIVERSE_DEFAULT_SETTINGS);
    for (const definition of UNIVERSE_SETTING_DEFINITIONS) {
      expect(universeSettingsSchema.safeParse({ ...UNIVERSE_DEFAULT_SETTINGS, [definition.key]: definition.min }).success).toBe(true);
      expect(universeSettingsSchema.safeParse({ ...UNIVERSE_DEFAULT_SETTINGS, [definition.key]: definition.max }).success).toBe(true);
      expect(universeSettingsSchema.safeParse({ ...UNIVERSE_DEFAULT_SETTINGS, [definition.key]: definition.min - 1 }).success).toBe(false);
      expect(universeSettingsSchema.safeParse({ ...UNIVERSE_DEFAULT_SETTINGS, [definition.key]: definition.max + 1 }).success).toBe(false);
      expect(universeSettingsSchema.safeParse({ ...UNIVERSE_DEFAULT_SETTINGS, [definition.key]: definition.default + 0.5 }).success).toBe(
        false,
      );
    }
    expect(universeSettingsSchema.safeParse({ ...UNIVERSE_DEFAULT_SETTINGS, bogus: 1 }).success).toBe(false);
    expect(universeSettingsPatchSchema.safeParse({}).success).toBe(false);
    expect(universeSettingsPatchSchema.safeParse({ injuryDuration: 12 }).success).toBe(true);
    expect(universeSettingsPatchSchema.safeParse({ nope: 12 }).success).toBe(false);
  });

  test('setup resolution maps legacy destiny, preserves the omitted-destiny Wild Card fallback, and rejects conflicts', () => {
    expect(resolveUniverseSettingsForSetup({}).historyDrift).toBe(100);
    expect(resolveUniverseSettingsForSetup({ destiny: 'true-history' }).historyDrift).toBe(0);
    expect(resolveUniverseSettingsForSetup({ destiny: 'alternate-timeline' }).historyDrift).toBe(50);
    expect(resolveUniverseSettingsForSetup({ destiny: 'wild-card' }).historyDrift).toBe(100);
    expect(resolveUniverseSettingsForSetup({ settings: { ...UNIVERSE_DEFAULT_SETTINGS } }).historyDrift).toBe(50);
    expect(resolveUniverseSettingsForSetup({ injuryFrequency: 0 }).injuryFrequency).toBe(0);
    expect(() =>
      resolveUniverseSettingsForSetup({ destiny: 'true-history', settings: { ...UNIVERSE_DEFAULT_SETTINGS, historyDrift: 50 } }),
    ).toThrow(/conflicts/);
    expect(() =>
      resolveUniverseSettingsForSetup({ injuryFrequency: 55, settings: { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: 100 } }),
    ).toThrow(/conflicts/);

    const conflicting = universeSetupSchema.safeParse({
      kind: 'hot-seat',
      scenarioId: 'okc-2012',
      destiny: 'true-history',
      settings: { ...UNIVERSE_DEFAULT_SETTINGS, historyDrift: 50 },
    });
    expect(conflicting.success).toBe(false);
    const agreeing = universeSetupSchema.safeParse({
      kind: 'hot-seat',
      scenarioId: 'okc-2012',
      destiny: 'alternate-timeline',
      settings: UNIVERSE_DEFAULT_SETTINGS,
    });
    expect(agreeing.success).toBe(true);
  });

  test('legacy saves resolve defaults with frequency from the old mirror (including zero) and unknown history', () => {
    const state = buildLeague();
    expect(state.universeSettings).toBeUndefined();
    expect(resolveUniverseSettings(state)).toEqual({ values: { ...UNIVERSE_DEFAULT_SETTINGS }, historyDriftKnown: false });
    expect(universeHistoryDriftOf(state)).toBeNull();

    const zeroed = structuredClone(state);
    zeroed.healthSettings = { injuryFrequency: 0, trainingStaffQuality: 'elite' };
    expect(universeSettingsOf(zeroed).injuryFrequency).toBe(0);
    expect(universeHealthSettingsOf(zeroed)).toEqual({ injuryFrequency: 0, trainingStaffQuality: 'elite' });

    const stored = structuredClone(state);
    stored.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: 120, historyDrift: 25 };
    stored.healthSettings = { injuryFrequency: 55, trainingStaffQuality: 'standard' };
    // Stored run settings win over a stale legacy mirror.
    expect(universeSettingsOf(stored).injuryFrequency).toBe(120);
    expect(universeHistoryDriftOf(stored)).toBe(25);
    expect(universeStateSchema.parse(stored)).toEqual(stored);
  });
});

describe('history drift', () => {
  test('coefficients hit the legacy stops exactly and interpolate each half', () => {
    const at = (drift: number) => historyDriftCoefficients(drift);
    expect(at(0)).toMatchObject({
      anchorChance: 0.9,
      anchoredHeadroomShare: 1,
      formulaHeadroomShare: 0.58,
      leapChance: 0,
      wildCard: false,
    });
    expect(at(50)).toMatchObject({ anchorChance: 0.55, anchoredHeadroomShare: 0.7, formulaHeadroomShare: 0.78, wildCard: false });
    expect(at(50).leapChance).toBeCloseTo(1 / 15, 12);
    expect(at(100).wildCard).toBe(true);
    expect(at(100).anchorChance).toBe(0);
    expect(at(25).anchorChance).toBeCloseTo(0.725, 12);
    expect(at(75).anchorChance).toBeCloseTo(0.275, 12);
    expect(at(25).anchoredHeadroomShare).toBeCloseTo(0.85, 12);
    expect(at(75).formulaHeadroomShare).toBeCloseTo(0.89, 12);
    // Formula (arc-less) headroom is monotonic in drift: no mid-slider dip.
    const formulaShares = [0, 25, 50, 75, 99].map((drift) => at(drift).formulaHeadroomShare);
    for (let index = 1; index < formulaShares.length; index += 1) {
      expect(formulaShares[index] ?? 0).toBeGreaterThan(formulaShares[index - 1] ?? 0);
    }
    expect(at(25).leapChance).toBeCloseTo(1 / 30, 12);
    const anchors = [0, 25, 50, 75, 99].map((drift) => at(drift).anchorChance);
    for (let index = 1; index < anchors.length; index += 1) {
      expect(anchors[index] ?? 0).toBeLessThan(anchors[index - 1] ?? 0);
    }
  });

  test('resolver matches the legacy modes exactly at 0/50/100 across arc shapes', () => {
    const arcOf = (ovrs: readonly number[]): CareerArc => ({
      playerId: playerIdSchema.parse('arc-player'),
      seasons: ovrs.map((ovr, index) => ({ seasonYear: 2019 + index, ovr, gamesPlayed: 70, minutesPerGame: 30 })),
    });
    const cases: readonly { readonly age: number; readonly overall: number; readonly seasonYear: number; readonly arc?: CareerArc }[] = [
      // Young riser still below his real peak.
      { age: 21, overall: 72, seasonYear: 2023, arc: arcOf([70, 74, 79, 84, 86, 85]) },
      // Post-peak veteran.
      { age: 31, overall: 82, seasonYear: 2026, arc: arcOf([78, 84, 88, 87, 84, 81]) },
      // Pre-peak with a long arc.
      { age: 19, overall: 66, seasonYear: 2021, arc: arcOf([66, 70, 76, 82, 86, 88, 87]) },
      // Short arc (low classification confidence).
      { age: 24, overall: 75, seasonYear: 2024, arc: arcOf([73, 76]) },
      // No arc at all.
      { age: 27, overall: 79, seasonYear: 2024 },
    ];
    const stops = [
      { drift: 0, destiny: 'true-history' as const },
      { drift: 50, destiny: 'alternate-timeline' as const },
      { drift: 100, destiny: 'wild-card' as const },
    ];
    for (const testCase of cases) {
      for (const stop of stops) {
        const base = {
          runSeed: RUN_SEED,
          playerId: playerIdSchema.parse('arc-player'),
          age: testCase.age,
          overall: testCase.overall,
          seasonYear: testCase.seasonYear,
          ...(testCase.arc === undefined ? {} : { arc: testCase.arc }),
        };
        expect(resolvePlayerDestiny({ ...base, historyDrift: stop.drift })).toEqual(
          resolvePlayerDestiny({ ...base, destiny: stop.destiny }),
        );
        // When both are supplied, the slider wins.
        expect(resolvePlayerDestiny({ ...base, destiny: 'wild-card', historyDrift: stop.drift })).toEqual(
          resolvePlayerDestiny({ ...base, destiny: stop.destiny }),
        );
      }
    }
  });

  test('pinned pre-change fixture outcomes at the legacy stops', () => {
    // Literal expectations captured from the legacy resolver's behavior:
    // these guard the stops against future refactors in a way that
    // comparing two new-code paths cannot.
    const arcOf = (playerId: string, ovrs: readonly number[]): CareerArc => ({
      playerId: playerIdSchema.parse(playerId),
      seasons: ovrs.map((ovr, index) => ({ seasonYear: 2019 + index, ovr, gamesPlayed: 70, minutesPerGame: 30 })),
    });
    const riser = [70, 74, 79, 84, 86, 85];
    // Anchored at True History: peak-year ceiling is the player's own overall.
    expect(
      resolvePlayerDestiny({
        runSeed: RUN_SEED,
        playerId: playerIdSchema.parse('arc-player-0'),
        age: 21,
        overall: 72,
        seasonYear: 2023,
        arc: arcOf('arc-player-0', riser),
        historyDrift: 0,
      }),
    ).toEqual({
      trajectory: 'Late Bloomer',
      potentialOverall: 72,
      boomOrBustOutcome: null,
      hiddenArc: 'Late Bloomer',
      destinyWeight: 0.9,
      leap: false,
    });
    // Unanchored at True History: formula potential (79.77) tempered by the
    // 0.58 True History share and rounded.
    expect(
      resolvePlayerDestiny({
        runSeed: RUN_SEED,
        playerId: playerIdSchema.parse('arc-player'),
        age: 21,
        overall: 72,
        seasonYear: 2023,
        arc: arcOf('arc-player', riser),
        historyDrift: 0,
      }).potentialOverall,
    ).toBe(77);
    // Alternate Timeline tempers less (0.78 share) and rounds that same formula.
    expect(
      resolvePlayerDestiny({
        runSeed: RUN_SEED,
        playerId: playerIdSchema.parse('arc-player'),
        age: 21,
        overall: 72,
        seasonYear: 2023,
        arc: arcOf('arc-player', riser),
        historyDrift: 50,
      }),
    ).toEqual({ trajectory: 'Steady', potentialOverall: 78, boomOrBustOutcome: null, hiddenArc: null, destinyWeight: 0, leap: false });
    // Post-peak veteran at True History: formula potential tempered (0.58 share) and rounded.
    expect(
      resolvePlayerDestiny({
        runSeed: RUN_SEED,
        playerId: playerIdSchema.parse('arc-player'),
        age: 31,
        overall: 82,
        seasonYear: 2026,
        arc: arcOf('arc-player', [78, 84, 88, 87, 84, 81]),
        historyDrift: 0,
      }).potentialOverall,
    ).toBe(82);
    // Wild Card with no arc is the untouched legacy formula.
    expect(
      resolvePlayerDestiny({
        runSeed: RUN_SEED,
        playerId: playerIdSchema.parse('arc-player'),
        age: 27,
        overall: 79,
        seasonYear: 2024,
        historyDrift: 100,
      }).potentialOverall,
    ).toBe(79.2551186255021);
  });

  test('anchor rate on a fixed cohort falls as drift rises', () => {
    const arc: CareerArc = {
      playerId: playerIdSchema.parse('cohort-arc'),
      seasons: [70, 74, 79, 84, 86, 85].map((ovr, index) => ({ seasonYear: 2019 + index, ovr, gamesPlayed: 70, minutesPerGame: 30 })),
    };
    const anchoredAt = (drift: number): number => {
      let anchored = 0;
      for (let index = 0; index < 200; index += 1) {
        const outcome = resolvePlayerDestiny({
          runSeed: RUN_SEED,
          playerId: playerIdSchema.parse(`cohort-${String(index)}`),
          age: 24,
          overall: 75,
          seasonYear: 2023,
          arc,
          historyDrift: drift,
        });
        if (outcome.hiddenArc !== null) anchored += 1;
      }
      return anchored;
    };
    expect(anchoredAt(25)).toBeGreaterThan(anchoredAt(75));
  });

  test('variant creation with explicit neutral settings matches legacy alternate-timeline players, and omitted destiny matches Wild Card', () => {
    const catalog = buildCatalog();
    const legacy = createUniverseState({
      setup: universeSetupSchema.parse({
        kind: 'franchise',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        destiny: 'alternate-timeline',
        injuryFrequency: 55,
      }),
      catalog,
      runId: 'run-drift-legacy',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    const explicit = createUniverseState({
      setup: universeSetupSchema.parse({
        kind: 'franchise',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        settings: UNIVERSE_DEFAULT_SETTINGS,
      }),
      catalog,
      runId: 'run-drift-legacy',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(explicit.players).toEqual(legacy.players);
    expect(legacy.universeSettings?.historyDrift).toBe(50);
    expect(explicit.universeSettings).toEqual(UNIVERSE_DEFAULT_SETTINGS);

    const omitted = createUniverseState({
      setup: universeSetupSchema.parse({ kind: 'franchise', seasonKey: '2012-13', userTeamId: 'thunder' }),
      catalog,
      runId: 'run-drift-legacy',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(omitted.universeSettings?.historyDrift).toBe(100);
    const wildExplicit = createUniverseState({
      setup: universeSetupSchema.parse({
        kind: 'franchise',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        settings: { ...UNIVERSE_DEFAULT_SETTINGS, historyDrift: 100 },
      }),
      catalog,
      runId: 'run-drift-legacy',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    expect(wildExplicit.players).toEqual(omitted.players);
  });
});

describe('health rules', () => {
  test('frequency zero disables both injury paths and 150 scales uncapped risk by 150/55', () => {
    const base = buildLeague();
    const player = must(
      base.players.find((entry) => entry.teamId === base.userTeamId),
      'user player',
    );
    const health = must(base.season.health[base.userTeamId]?.players[player.playerId], 'health entry');
    const contextFor = (frequency: number) => ({
      state: { ...base, universeSettings: { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: frequency } },
      player,
      health: { ...health, fatigue: 10 },
      minutes: 28,
      gapDays: 2,
      trainingLoadHigh: false,
      dayOffset: 10,
    });
    expect(universeInjuryProbabilityFor(contextFor(0))).toBe(0);
    expect(universeInGameInjuryHazardFor(contextFor(0))).toBe(0);
    const atDefault = universeInjuryProbabilityFor(contextFor(55));
    const atMax = universeInjuryProbabilityFor(contextFor(150));
    expect(atDefault).toBeGreaterThan(0);
    expect(atMax).toBeLessThan(0.2);
    expect(atMax / atDefault).toBeCloseTo(150 / 55, 8);
  });

  test('severity multiplier stops and sampled major-injury shares land on the calculated distribution', () => {
    expect(universeInjurySeverityMultiplier(0)).toBe(0.35);
    expect(universeInjurySeverityMultiplier(50)).toBe(1);
    expect(universeInjurySeverityMultiplier(100)).toBe(2.5);
    expect(universeInjurySeverityMultiplier(25)).toBeCloseTo(0.675, 12);

    const player = createSyntheticUniversePlayer({
      playerId: playerIdSchema.parse('severity-neutral'),
      playerVersionId: playerVersionId(playerIdSchema.parse('severity-neutral'), USER_TEAM, 'hot-seat', seasonKeySchema.parse('2026-27')),
      displayName: 'Neutral Player',
      teamId: USER_TEAM,
      age: 26,
      primaryPosition: 'SF',
      playablePositions: ['SF'],
      overall: 72,
      seed: testSeed('severity-profile'),
      trajectorySeed: testSeed('severity-career'),
      contract: {
        salaryDollars: 2_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        signedSeasonKey: seasonKeySchema.parse('2026-27'),
      },
      isRookie: false,
      draftYear: null,
    });
    const stateFor = (severity: number): UniverseState =>
      ({
        coaching: { trainingIntensity: 'standard' },
        healthSettings: { injuryFrequency: 55, trainingStaffQuality: 'standard' },
        universeSettings: { ...UNIVERSE_DEFAULT_SETTINGS, injurySeverity: severity },
      }) as unknown as UniverseState;

    for (const stop of [0, 50, 100]) {
      const rng = createRng(`severity-sample-${String(stop)}`);
      const counts = { 'day-to-day': 0, 'short-term': 0, 'long-term': 0, 'season-ending': 0 } as Record<string, number>;
      const samples = 10_000;
      for (let index = 0; index < samples; index += 1) {
        const outcome = sampleUniverseInjury(rng, { state: stateFor(stop), player, phase: 'regular', teamControlled: false });
        counts[outcome.severity] = (counts[outcome.severity] ?? 0) + 1;
      }
      const scale = universeInjurySeverityMultiplier(stop);
      const weights = [56, 28 * scale, 13 * scale ** 1.35, 3 * scale ** 2];
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      const expectedMajor = ((weights[2] ?? 0) + (weights[3] ?? 0)) / total;
      const actualMajor = ((counts['long-term'] ?? 0) + (counts['season-ending'] ?? 0)) / samples;
      expect(Math.abs(actualMajor - expectedMajor)).toBeLessThan(0.02);
    }
  });

  test('duration moves games missed within the band, is exact at neutral, and never shortens season-ending injuries', () => {
    const games = universeInjuryGamesForDurationSetting;
    // The documented 14-game long-term example.
    expect(games(14, 'long-term', 0)).toBe(8);
    expect(games(14, 'long-term', 25)).toBe(11);
    expect(games(14, 'long-term', 50)).toBe(14);
    expect(games(14, 'long-term', 75)).toBe(19);
    expect(games(14, 'long-term', 100)).toBe(24);
    // Day-to-day band (1–2).
    expect(games(1, 'day-to-day', 0)).toBe(1);
    expect(games(2, 'day-to-day', 0)).toBe(1);
    expect(games(1, 'day-to-day', 100)).toBe(2);
    expect(games(2, 'day-to-day', 100)).toBe(2);
    expect(games(2, 'day-to-day', 50)).toBe(2);
    // Short-term band (3–7).
    expect(games(5, 'short-term', 0)).toBe(3);
    expect(games(5, 'short-term', 25)).toBe(4);
    expect(games(5, 'short-term', 75)).toBe(6);
    expect(games(5, 'short-term', 100)).toBe(7);
    expect(games(5, 'short-term', 50)).toBe(5);
    // Season-ending is never adjusted.
    expect(games(82, 'season-ending', 0)).toBe(82);
    expect(games(82, 'season-ending', 100)).toBe(82);
  });

  test('fatigue scale maps the stops and a zero-strain sim adds no game fatigue', () => {
    expect(universeFatigueStrainScale(0)).toBe(0);
    expect(universeFatigueStrainScale(50)).toBe(1);
    expect(universeFatigueStrainScale(100)).toBe(2);

    const base = buildLeague();
    const descriptor = must(
      scheduleForState(base).find(
        (game) =>
          game.slot > base.season.completedRegularSlots && (game.homeTeamId === base.userTeamId || game.awayTeamId === base.userTeamId),
      ),
      'user fixture',
    );
    const gameDescriptor = {
      gameId: descriptor.gameId,
      phase: 'regular' as const,
      slot: descriptor.slot,
      round: null,
      seriesId: null,
      gameOrdinal: null,
      dayOffset: descriptor.dayOffset,
      homeTeamId: descriptor.homeTeamId,
      awayTeamId: descriptor.awayTeamId,
    };
    const fatigueByPlayer = (fatigueAccumulation: number): Map<string, number> => {
      const state = structuredClone(base);
      state.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: 0, fatigueAccumulation };
      const simulated = simulateUniverseGame(state, gameDescriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
      const played = new Set<string>();
      for (const box of [simulated.result.home, simulated.result.away]) {
        for (const line of box.players) if (line.seconds > 0) played.add(line.playerId);
      }
      const fatigue = new Map<string, number>();
      for (const teamHealth of Object.values(state.season.health)) {
        for (const [playerId, entry] of Object.entries(teamHealth.players)) {
          if (played.has(playerId)) fatigue.set(playerId, entry.fatigue);
        }
      }
      return fatigue;
    };
    const none = fatigueByPlayer(0);
    const normal = fatigueByPlayer(50);
    expect(none.size).toBeGreaterThan(0);
    for (const [playerId, value] of none) expect(value, playerId).toBe(0);
    for (const value of normal.values()) {
      expect(value).toBeGreaterThanOrEqual(0);
    }
    expect([...normal.values()].some((value) => value > 0)).toBe(true);
  });

  test('all health extremes combined still simulate cleanly with injuries and fatigue', () => {
    const state = buildLeague();
    state.universeSettings = {
      ...UNIVERSE_DEFAULT_SETTINGS,
      injuryFrequency: 150,
      injurySeverity: 100,
      injuryDuration: 100,
      fatigueAccumulation: 100,
    };
    const schedule = scheduleForState(state);
    for (let i = 0; i < 8; i += 1) {
      const fixture = must(
        schedule.find(
          (g) => g.slot > state.season.completedRegularSlots && (g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId),
        ),
        'user fixture',
      );
      simulateUniverseGame(
        state,
        {
          gameId: fixture.gameId,
          phase: 'regular',
          slot: fixture.slot,
          round: null,
          seriesId: null,
          gameOrdinal: null,
          dayOffset: fixture.dayOffset,
          homeTeamId: fixture.homeTeamId,
          awayTeamId: fixture.awayTeamId,
        },
        DEFAULT_ERA_SIM_PROFILE,
        createEngineContext(),
      );
      state.season.completedRegularSlots = fixture.slot;
    }
    expect(state.season.games).toHaveLength(8);
    expect(state.status).toBe('active');
    expect(state.injuryEvents.length).toBeGreaterThan(0);
    const maxFatigue = Math.max(
      0,
      ...Object.values(state.season.health).flatMap((team) => Object.values(team.players).map((entry) => entry.fatigue)),
    );
    expect(maxFatigue).toBeGreaterThan(50);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });
});

describe('incoming trade offers', () => {
  test('attempt chances scale through 0x/1x/4x and cap at 100% in every window', () => {
    const table: readonly { readonly base: number; readonly at100: number }[] = [
      { base: 0.05, at100: 0.2 },
      { base: 0.09, at100: 0.36 },
      { base: 0.2, at100: 0.8 },
      { base: 0.55, at100: 1 },
    ];
    for (const row of table) {
      expect(universeIncomingOfferChance(row.base, 0)).toBe(0);
      expect(universeIncomingOfferChance(row.base, 50)).toBeCloseTo(row.base, 12);
      expect(universeIncomingOfferChance(row.base, 100)).toBeCloseTo(row.at100, 12);
    }
    expect(universeIncomingOfferChance(0.05, 75)).toBeCloseTo(0.125, 12);
    expect(universeIncomingOfferChance(0.05, 25)).toBeCloseTo(0.025, 12);
  });

  test('delivered offers across a matched season rise with the slider and vanish at zero', () => {
    const deliveredAt = (incomingTradeOffers: number): number => {
      const state = buildLeague();
      state.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS, incomingTradeOffers };
      let delivered = 0;
      for (let slot = 1; slot <= state.header.tradeDeadlineSlot; slot += 1) {
        delivered += runProactiveAiTrades(state, slot, { onlyOffers: true }).offersCreated;
      }
      return delivered;
    };
    const none = deliveredAt(0);
    const normal = deliveredAt(50);
    const max = deliveredAt(100);
    expect(none).toBe(0);
    expect(normal).toBeGreaterThan(0);
    expect(max).toBeGreaterThan(normal);
  });
});

describe('draft class quality', () => {
  test('offset helper maps the slider to ±6 target OVR', () => {
    expect(draftClassQualityOffsetFor(0)).toBe(-6);
    expect(draftClassQualityOffsetFor(50)).toBe(0);
    expect(draftClassQualityOffsetFor(100)).toBe(6);
  });

  test('ordinary generated prospects move with the offset while neutral is exact', () => {
    const classSeed = testSeed('draft-class');
    const build = (qualityOffset: number, index: number) =>
      createUniverseProspect({
        draftYear: 2030,
        index,
        classSeed,
        profileSeed: testSeed(`draft-prospect-${String(index)}`),
        qualityOffset,
      });
    expect(build(0, 10)).toEqual(
      createUniverseProspect({ draftYear: 2030, index: 10, classSeed, profileSeed: testSeed('draft-prospect-10') }),
    );
    const meanOvr = (qualityOffset: number): number => {
      let total = 0;
      for (let index = 5; index < 25; index += 1) total += build(qualityOffset, index).trueOverall;
      return total / 20;
    };
    expect(meanOvr(6) - meanOvr(-6)).toBeGreaterThanOrEqual(8);
    expect(build(6, 10).trueOverall).toBeGreaterThan(build(-6, 10).trueOverall);
  });

  test('exceptional unicorn prospects ignore the offset', () => {
    let unicorn: ReturnType<typeof createUniverseProspect> | null = null;
    let unicornSeed = RUN_SEED;
    for (let attempt = 0; attempt < 200 && unicorn === null; attempt += 1) {
      const seed = testSeed(`unicorn-${String(attempt)}`);
      const candidate = createUniverseProspect({ draftYear: 2030, index: 0, classSeed: seed, profileSeed: testSeed('unicorn-profile') });
      if (candidate.isGenerationalUnicorn === true) {
        unicorn = candidate;
        unicornSeed = seed;
      }
    }
    expect(unicorn).not.toBeNull();
    const low = createUniverseProspect({
      draftYear: 2030,
      index: 0,
      classSeed: unicornSeed,
      profileSeed: testSeed('unicorn-profile'),
      qualityOffset: -6,
    });
    const high = createUniverseProspect({
      draftYear: 2030,
      index: 0,
      classSeed: unicornSeed,
      profileSeed: testSeed('unicorn-profile'),
      qualityOffset: 6,
    });
    expect(low.trueOverall).toBe(high.trueOverall);
    expect(low).toEqual(high);
  });

  test('historical classes (with filler) are unchanged by draft quality; a fully generated year shifts', () => {
    const catalog = buildCatalog(2012);
    const prospectsFor = (draftClassQuality: number, draftYear: number) => {
      const state = buildLeague();
      state.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS, draftClassQuality };
      return generateUniverseProspects(state, draftYear, testSeed(`class-${String(draftYear)}`), catalog);
    };
    // 2012 has real catalog members: extremes produce the identical board,
    // filler included.
    expect(prospectsFor(100, 2012)).toEqual(prospectsFor(0, 2012));
    // 2099 has no real members: the fully generated class moves.
    const low = prospectsFor(0, 2099);
    const high = prospectsFor(100, 2099);
    const mean = (list: readonly { readonly trueOverall: number }[]) =>
      list.reduce((sum, prospect) => sum + prospect.trueOverall, 0) / list.length;
    expect(mean(high) - mean(low)).toBeGreaterThan(4);
  });
});

describe('settings commands', () => {
  test('live edits apply atomically, locked rules reject, and the legacy health command shares the owner', () => {
    const state = buildLeague();
    state.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS };

    const edited = apply(state, {
      type: 'set-hot-seat-universe-settings',
      settings: { injurySeverity: 100, fatigueAccumulation: 0, incomingTradeOffers: 25 },
    });
    expect(edited.result.status).toBe('accepted');
    expect(edited.state.universeSettings).toEqual({
      ...UNIVERSE_DEFAULT_SETTINGS,
      injurySeverity: 100,
      fatigueAccumulation: 0,
      incomingTradeOffers: 25,
    });
    expect(edited.state.revision).toBe(state.revision + 1);
    expect(universeStateSchema.parse(edited.state)).toEqual(edited.state);

    for (const locked of [{ historyDrift: 0 }, { draftClassQuality: 100 }, { historyDrift: 0, injurySeverity: 10 }]) {
      const rejected = apply(edited.state, { type: 'set-hot-seat-universe-settings', settings: locked });
      expect(rejected.result.status).toBe('rejected');
      expect(rejected.result.rejection?.code).toBe('settings-locked');
      expect(rejected.state).toBe(edited.state);
    }

    const legacy = apply(edited.state, { type: 'set-hot-seat-health-settings', injuryFrequency: 25, trainingStaffQuality: 'elite' });
    expect(legacy.result.status).toBe('accepted');
    expect(legacy.state.universeSettings?.injuryFrequency).toBe(25);
    expect(legacy.state.healthSettings).toEqual({ injuryFrequency: 25, trainingStaffQuality: 'elite' });
    expect(universeSettingsOf(legacy.state).injuryFrequency).toBe(25);
    expect(universeHealthSettingsOf(legacy.state).injuryFrequency).toBe(25);

    // Fractional values never reach the handler.
    expect(() =>
      applyUniverseCommand(
        legacy.state,
        {
          type: 'set-hot-seat-universe-settings',
          settings: { injurySeverity: 50.5 },
          commandId: 'cmd-fractional',
          runId: legacy.state.runId,
          expectedRevision: legacy.state.revision,
        } as never,
        ENV,
      ),
    ).toThrow();
  });

  test('a settings edit on a legacy save materializes editable rules but preserves unknown history', () => {
    const state = buildLeague();
    state.healthSettings = { injuryFrequency: 0, trainingStaffQuality: 'advanced' };
    const edited = apply(state, { type: 'set-hot-seat-universe-settings', settings: { fatigueAccumulation: 75 } });
    expect(edited.result.status).toBe('accepted');
    // History was never recorded on this save: it stays absent in storage
    // rather than being materialized as a fictional recorded drift.
    expect(edited.state.universeSettings?.historyDrift).toBeUndefined();
    expect(edited.state.universeSettings?.fatigueAccumulation).toBe(75);
    expect(edited.state.universeSettings?.injuryFrequency).toBe(0);
    expect(edited.state.healthSettings).toEqual({ injuryFrequency: 0, trainingStaffQuality: 'advanced' });
    expect(universeHistoryDriftOf(edited.state)).toBeNull();
    expect(resolveUniverseSettings(edited.state).historyDriftKnown).toBe(false);

    // The legacy health command follows the same rule.
    const legacyEdited = apply(edited.state, { type: 'set-hot-seat-health-settings', injuryFrequency: 30 });
    expect(legacyEdited.result.status).toBe('accepted');
    expect(legacyEdited.state.universeSettings?.historyDrift).toBeUndefined();
    expect(resolveUniverseSettings(legacyEdited.state).historyDriftKnown).toBe(false);
    expect(universeSettingsOf(legacyEdited.state).injuryFrequency).toBe(30);

    // And the unknown status survives a save/reload-shaped round trip.
    const reloaded = universeStateSchema.parse(JSON.parse(JSON.stringify(legacyEdited.state)) as UniverseState);
    expect(reloaded.universeSettings?.historyDrift).toBeUndefined();
    expect(resolveUniverseSettings(reloaded).historyDriftKnown).toBe(false);
    expect(universeHistoryDriftOf(reloaded)).toBeNull();
  });
});

describe('settings storage compatibility, isolation, and rollover', () => {
  test('persisted schema accepts partial objects (future sliders) and resolution fills registry defaults', () => {
    expect(universeSettingsStorageSchema.safeParse({}).success).toBe(true);
    expect(universeSettingsStorageSchema.safeParse({ injuryFrequency: 0 }).success).toBe(true);
    expect(universeSettingsStorageSchema.safeParse({ bogus: 1 }).success).toBe(false);
    expect(universeSettingsStorageSchema.safeParse({ fatigueAccumulation: 101 }).success).toBe(false);

    const state = buildLeague();
    state.universeSettings = { injuryFrequency: 0 };
    const parsed = universeStateSchema.parse(structuredClone(state));
    expect(parsed.universeSettings).toEqual({ injuryFrequency: 0 });
    expect(resolveUniverseSettings(parsed)).toEqual({
      values: { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: 0 },
      historyDriftKnown: false,
    });

    // A save written before a field existed resolves that field to its default.
    const older = structuredClone(state);
    older.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: 90 };
    delete older.universeSettings.fatigueAccumulation;
    delete older.universeSettings.historyDrift;
    const reparsed = universeStateSchema.parse(older);
    expect(universeSettingsOf(reparsed).fatigueAccumulation).toBe(UNIVERSE_DEFAULT_SETTINGS.fatigueAccumulation);
    expect(universeSettingsOf(reparsed).injuryFrequency).toBe(90);
    expect(resolveUniverseSettings(reparsed).historyDriftKnown).toBe(false);
  });

  test('custom values survive a reload-shaped round trip and stay isolated per save slot', () => {
    const catalog = buildCatalog();
    const makeState = (runId: string, fatigueAccumulation: number) =>
      createUniverseState({
        setup: universeSetupSchema.parse({
          kind: 'franchise',
          seasonKey: '2012-13',
          userTeamId: 'thunder',
          settings: { ...UNIVERSE_DEFAULT_SETTINGS, fatigueAccumulation, injuryFrequency: 70 },
        }),
        catalog,
        runId,
        runSeed: RUN_SEED,
        nowIso: NOW,
      });
    const roundTrip = (state: UniverseState): UniverseState =>
      universeStateSchema.parse(JSON.parse(JSON.stringify(state)) as UniverseState);

    const a = roundTrip(makeState('run-iso-a', 10));
    const b = roundTrip(makeState('run-iso-b', 90));
    expect(a.universeSettings?.fatigueAccumulation).toBe(10);
    expect(b.universeSettings?.fatigueAccumulation).toBe(90);
    expect(universeSettingsOf(a).injuryFrequency).toBe(70);
    expect(resolveUniverseSettings(a).historyDriftKnown).toBe(true);
    expect(universeHistoryDriftOf(b)).toBe(UNIVERSE_DEFAULT_SETTINGS.historyDrift);
  });

  test('settings are retained through a full season rollover', () => {
    const catalog = buildCatalog();
    const env: UniverseCommandEnvironment = { ...ENV, historicalCatalog: catalog };
    const applyEnv = (state: UniverseState, payload: Record<string, unknown>) =>
      applyUniverseCommand(
        state,
        { ...payload, commandId: `cmd-roll-${String(state.revision + 1)}`, runId: state.runId, expectedRevision: state.revision } as never,
        env,
      );
    const mustAccepted = (outcome: ReturnType<typeof applyEnv>): UniverseState => {
      if (outcome.result.status !== 'accepted') {
        throw new Error(`rollover command rejected: ${outcome.result.rejection?.message ?? 'unknown'}`);
      }
      return outcome.state;
    };

    let state = createUniverseState({
      setup: universeSetupSchema.parse({
        kind: 'franchise',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        settings: { ...UNIVERSE_DEFAULT_SETTINGS, injuryFrequency: 70, fatigueAccumulation: 80 },
      }),
      catalog,
      runId: 'run-rollover-settings',
      runSeed: RUN_SEED,
      nowIso: NOW,
    });
    state = mustAccepted(applyEnv(state, { type: 'set-hot-seat-universe-settings', settings: { incomingTradeOffers: 90 } }));

    // Synthesize a completed regular season, then run the real phase chain.
    const userTeamId = state.userTeamId;
    const opponent = must(
      state.teams.find((team) => team.teamId !== userTeamId),
      'opponent team',
    ).teamId;
    state.season.completedRegularSlots = 82;
    state.season.games = Array.from({ length: 82 }, (_, index) => {
      const slot = index + 1;
      const userHome = slot % 2 === 0;
      const userWon = slot <= 44;
      return {
        gameId: `synth-settings-${String(slot)}`,
        phase: 'regular' as const,
        slot,
        round: null,
        seriesId: null,
        gameOrdinal: null,
        dayOffset: slot * 3,
        homeTeamId: userHome ? userTeamId : opponent,
        awayTeamId: userHome ? opponent : userTeamId,
        homePoints: userHome === userWon ? 108 : 98,
        awayPoints: userHome === userWon ? 98 : 108,
        overtimePeriods: 0,
      };
    });
    state.phase = 'playoffs';
    state.playoffs = null;

    state = mustAccepted(applyEnv(state, { type: 'advance-hot-seat-playoffs', finish: true }));
    state = mustAccepted(applyEnv(state, { type: 'run-hot-seat-draft' }));
    state = mustAccepted(applyEnv(state, { type: 'advance-hot-seat-offseason' }));
    if (state.phase === 'options-extensions-fa') {
      state = mustAccepted(applyEnv(state, { type: 'advance-hot-seat-offseason' }));
    }
    state = mustAccepted(applyEnv(state, { type: 'advance-hot-seat-progression' }));
    state = mustAccepted(applyEnv(state, { type: 'advance-hot-seat-next-season' }));

    expect(state.seasonYear).toBe(2013);
    expect(state.universeSettings).toEqual({
      ...UNIVERSE_DEFAULT_SETTINGS,
      injuryFrequency: 70,
      fatigueAccumulation: 80,
      incomingTradeOffers: 90,
    });
    expect(resolveUniverseSettings(state).historyDriftKnown).toBe(true);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });
});

describe('player growth and rival trade standards sliders', () => {
  test('growth scale hits its stops exactly, neutral included', () => {
    expect(universeGrowthScale(0)).toBe(0.5);
    expect(universeGrowthScale(25)).toBe(0.75);
    expect(universeGrowthScale(50)).toBe(1);
    expect(universeGrowthScale(75)).toBe(1.5);
    expect(universeGrowthScale(100)).toBe(2);
  });

  test('trade standards hold a tighter neutral band at neutral and widen/narrow around it', () => {
    expect(universeTradeStandardsForValue(50)).toEqual({ gainRatioLimit: 1.6, neutralMinRatio: 0.85, neutralMaxRatio: 1.18 });
    const loose = universeTradeStandardsForValue(0);
    expect(loose.gainRatioLimit).toBeGreaterThan(1.6);
    expect(loose.neutralMinRatio).toBeLessThan(0.85);
    expect(loose.neutralMaxRatio).toBeGreaterThan(1.18);
    const strict = universeTradeStandardsForValue(100);
    expect(strict.gainRatioLimit).toBeLessThan(1.6);
    expect(strict.neutralMinRatio).toBeGreaterThan(0.85);
    expect(strict.neutralMaxRatio).toBeLessThan(1.18);
  });

  test('rival standards shift the soft acceptance threshold, neutral exact', () => {
    const thresholdAt = (rivalTradeStandards: number): number => {
      const state = buildLeague();
      state.universeSettings = { rivalTradeStandards };
      const index = toTradeLeagueIndex(state);
      const teamA = state.teams[1]!;
      const teamB = state.players.find((player) => player.teamId === state.teams[0]!.teamId)!;
      const mine = state.players.find((player) => player.teamId === teamA.teamId)!;
      return evaluateTeamTradeSide(
        index,
        String(teamA.teamId),
        { playerIds: [String(teamB.playerId)], assetIds: [] },
        { playerIds: [String(mine.playerId)], assetIds: [] },
      ).threshold;
    };
    const loose = thresholdAt(0);
    const neutral = thresholdAt(50);
    const strict = thresholdAt(100);
    expect(loose).toBeLessThan(neutral);
    expect(strict).toBeGreaterThan(neutral);
    // Neutral stop reproduces the personality threshold/keyed chaos roll
    // shifted by exactly zero.
    expect(neutral - loose).toBeGreaterThanOrEqual(0.05);
    expect(strict - neutral).toBeGreaterThanOrEqual(0.03);
  });

  test('both new sliders resolve to neutral on saves that predate them', () => {
    const resolved = resolveUniverseSettings({});
    expect(resolved.values.playerGrowth).toBe(50);
    expect(resolved.values.rivalTradeStandards).toBe(50);
    expect(universeGrowthScale(resolved.values.playerGrowth)).toBe(1);
    expect(universeTradeStandardsOf({})).toEqual(universeTradeStandardsForValue(50));
    expect(universeTradeStandardsOf({ universeSettings: { rivalTradeStandards: 0 } }).gainRatioLimit).toBeGreaterThan(1.6);
    expect(universeTradeStandardsOf({ universeSettings: { rivalTradeStandards: 100 } }).gainRatioLimit).toBeLessThan(1.6);
  });

  test('both new sliders are editable live rules with their own timing', () => {
    expect(universeSettingDefinitionFor('playerGrowth')).toMatchObject({
      default: 50,
      editPolicy: 'editable',
      effectiveTiming: 'next-progression',
    });
    expect(universeSettingDefinitionFor('rivalTradeStandards')).toMatchObject({
      default: 50,
      editPolicy: 'editable',
      effectiveTiming: 'next-market-check',
    });
  });
});
