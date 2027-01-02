import { describe, expect, test } from 'bun:test';
import {
  UNIVERSE_DEFAULT_SETTINGS,
  UNIVERSE_PRESETS,
  UNIVERSE_RULE_DEFINITIONS,
  UNIVERSE_RULE_IDS,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  universeRuleDefinitionOf,
  universeRuleSnapshotSchema,
  universeSetupSchema,
  universeStateSchema,
  validateUniverseRules,
  type UniverseRuleEditPolicy,
  type UniverseRuleEffectiveTiming,
  type UniverseRuleId,
  type UniverseSettings,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import {
  applyUniverseRulesEdit,
  createUniverseProspect,
  draftClassQualityOffsetFor,
  createUniverseState,
  rebuildRushDefinitionForState,
  resolveUniverseRules,
  resolveUniverseSettings,
  universeFatigueStrainScale,
  universeGrowthScale,
  universeIncomingOfferChance,
  universeTradeStandardsOf,
  type UniverseHistoricalCatalog,
  type UniverseHistoricalPlayer,
} from '@hoop-rush/engine';
import {
  fullRosterEditableRuleIdsForState,
  fullRosterLockedRuleIdsForState,
  fullRosterPresetIdForState,
  fullRosterRulesForSetup,
  fullRosterRulesForStateAtCreation,
  fullRosterRulesPatchForSettings,
  fullRosterRulesSnapshotForState,
  fullRosterSettingsForSnapshot,
  reconcileFullRosterStateWithRules,
  updatedFullRosterRulesSnapshot,
} from './full-roster.ts';

const RUN_SEED = seedSchema.parse(seedFromString('full-roster-rules-test'));
const NOW = '2026-01-01T00:00:00.000Z';

function makePlayer(input: { readonly name: string; readonly teamId: string; readonly index: number }): UniverseHistoricalPlayer {
  const seasonKey = '2026-27';
  const base = buildSeasonDraftCandidate({ franchiseId: input.teamId, eraId: '2020s', index: input.index });
  const playerId = playerIdSchema.parse(`p-fr-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  const overall = 66 + (input.index % 10);
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2020s', seasonKey),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(seasonKey),
    displayName: input.name,
    summaryRatings: { overallRating: overall, offenseRating: overall, defenseRating: overall },
    age: 25,
    draftYear: 2020,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function buildCatalog(): UniverseHistoricalCatalog {
  const seasonKey = '2026-27';
  const teamDefs: readonly [string, string, 'east' | 'west'][] = [
    ['pistons', 'DET', 'east'],
    ['hornets', 'CHA', 'east'],
    ['celtics', 'BOS', 'east'],
    ['kings', 'SAC', 'west'],
    ['lakers', 'LAL', 'west'],
    ['rockets', 'HOU', 'west'],
    ['heat', 'MIA', 'east'],
    ['suns', 'PHX', 'west'],
  ];
  return {
    schemaVersion: 1,
    catalogVersion: 'full-roster-rules-fixture-v1',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse(seasonKey),
        seasonYear: 2026,
        teams: teamDefs.map(([teamId, abbreviation, conference]) => ({
          teamId: franchiseIdSchema.parse(teamId),
          displayName: `${abbreviation} Club`,
          abbreviation,
          conference,
          roster: Array.from({ length: 12 }, (_, index) =>
            makePlayer({ name: `${abbreviation} Player ${String(index + 1)}`, teamId, index }),
          ),
        })),
      },
    ],
  };
}

const catalog = buildCatalog();

const CUSTOM_SETTINGS: UniverseSettings = {
  historyDrift: 25,
  injuryFrequency: 120,
  injurySeverity: 70,
  injuryDuration: 30,
  fatigueAccumulation: 80,
  incomingTradeOffers: 90,
  draftClassQuality: 20,
  playerGrowth: 75,
  rivalTradeStandards: 10,
};

function franchiseState(): UniverseState {
  return createUniverseState({
    setup: universeSetupSchema.parse({ kind: 'franchise', seasonKey: '2026-27', userTeamId: 'kings', settings: CUSTOM_SETTINGS }),
    catalog,
    runId: 'run-full-roster-rules-franchise',
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

function rebuildState(): UniverseState {
  return createUniverseState({
    setup: universeSetupSchema.parse({ kind: 'hot-seat', scenarioId: 'start-with-nothing' }),
    catalog,
    runId: 'run-full-roster-rules-rebuild',
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

const MAPPED_RULE_IDS: readonly UniverseRuleId[] = [
  'health.injuryFrequency',
  'health.injurySeverity',
  'health.injuryDuration',
  'health.fatigueAccumulation',
  'economy.incomingTradeOffers',
  'economy.rivalTradeStandards',
  'progression.historyDrift',
  'progression.playerGrowth',
  'progression.draftClassQuality',
];

describe('universe edition rules registry (new full-roster fields)', () => {
  test('every preset carries the new fields at default 50 and validates', () => {
    for (const presetId of ['franchise', 'classic', 'sandbox', 'havoc', 'rebuild-rush'] as const) {
      const snapshot = resolveUniverseRules(presetId);
      expect(snapshot.rules.economy.incomingTradeOffers).toBe(50);
      expect(snapshot.rules.economy.rivalTradeStandards).toBe(50);
      expect(snapshot.rules.progression.playerGrowth).toBe(50);
      expect(snapshot.rules.progression.draftClassQuality).toBe(50);
      expect(validateUniverseRules(snapshot.rules)).toEqual([]);
      expect(universeRuleSnapshotSchema.safeParse(snapshot).success).toBe(true);
      expect(snapshot.rules).toEqual(UNIVERSE_PRESETS[presetId].defaultRules);
    }
  });

  test('definitions for the new fields match legacy ranges, policies and preset visibility', () => {
    const expectations: readonly {
      readonly id: UniverseRuleId;
      readonly editPolicy: UniverseRuleEditPolicy;
      readonly effectiveTiming: UniverseRuleEffectiveTiming;
    }[] = [
      { id: 'economy.incomingTradeOffers', editPolicy: 'editable', effectiveTiming: 'next-game' },
      { id: 'economy.rivalTradeStandards', editPolicy: 'editable', effectiveTiming: 'next-game' },
      { id: 'progression.playerGrowth', editPolicy: 'editable', effectiveTiming: 'next-progression' },
      { id: 'progression.draftClassQuality', editPolicy: 'creation-only', effectiveTiming: 'creation-only' },
    ];
    for (const { id, editPolicy, effectiveTiming } of expectations) {
      const definition = universeRuleDefinitionOf(id);
      expect(definition.id).toBe(id);
      expect(definition.editPolicy).toBe(editPolicy);
      expect(definition.effectiveTiming).toBe(effectiveTiming);
      expect(definition.defaultValue).toBe(50);
      expect(definition.min).toBe(0);
      expect(definition.max).toBe(100);
      expect(definition.visibleInPresets).toContain('franchise');
      expect(definition.visibleInPresets).toContain('rebuild-rush');
      expect(definition.validation.length).toBeGreaterThan(0);
    }
    expect(UNIVERSE_RULE_DEFINITIONS.map((definition) => definition.id).sort()).toEqual([...UNIVERSE_RULE_IDS].sort());
  });

  test('patch validation rejects preset-locked overrides and out-of-range new fields', () => {
    expect(() => resolveUniverseRules('franchise', { roster: { mode: 'five-player' } })).toThrow(/locked by preset/);
    expect(() => resolveUniverseRules('franchise', { simulation: { cpuPrecompute: true } })).toThrow(/locked by preset/);
    expect(() => resolveUniverseRules('franchise', { economy: { incomingTradeOffers: 101 } })).toThrow();
    expect(() => resolveUniverseRules('franchise', { progression: { playerGrowth: -1 } })).toThrow();
    expect(() => resolveUniverseRules('franchise', { progression: { draftClassQuality: 50.5 } })).toThrow();
  });

  test('applyUniverseRulesEdit allows editable new fields and rejects creation-only ones', () => {
    const franchise = resolveUniverseRules('franchise');
    const edited = applyUniverseRulesEdit(franchise, {
      economy: { incomingTradeOffers: 80, rivalTradeStandards: 20 },
      progression: { playerGrowth: 90 },
    });
    expect(edited.rules.economy.incomingTradeOffers).toBe(80);
    expect(edited.rules.economy.rivalTradeStandards).toBe(20);
    expect(edited.rules.progression.playerGrowth).toBe(90);
    expect(() => applyUniverseRulesEdit(franchise, { progression: { draftClassQuality: 90 } })).toThrow(/cannot be edited/);
    expect(() => applyUniverseRulesEdit(franchise, { progression: { historyDrift: 90 } })).toThrow(/cannot be edited/);
  });

  test('settings patch maps all nine keys to rule paths', () => {
    expect(fullRosterRulesPatchForSettings(CUSTOM_SETTINGS)).toEqual({
      health: { injuryFrequency: 120, injurySeverity: 70, injuryDuration: 30, fatigueAccumulation: 80 },
      economy: { incomingTradeOffers: 90, rivalTradeStandards: 10 },
      progression: { historyDrift: 25, draftClassQuality: 20, playerGrowth: 75 },
    });
  });
});

describe('full-roster effective rules bridge (franchise)', () => {
  test('all nine settings round-trip through snapshot and reconcile after a JSON reload', () => {
    const state = franchiseState();
    expect(fullRosterPresetIdForState(state)).toBe('franchise');
    const snapshot = fullRosterRulesSnapshotForState(state);
    expect(fullRosterSettingsForSnapshot(snapshot)).toEqual(CUSTOM_SETTINGS);
    expect(fullRosterRulesForStateAtCreation(state)).toEqual(snapshot);

    // Simulate a reload whose stored state lost/tampered its settings: the
    // persisted snapshot, not preset defaults, restores the effective rules.
    const reloaded = JSON.parse(JSON.stringify(state)) as UniverseState;
    reloaded.universeSettings = { ...UNIVERSE_DEFAULT_SETTINGS };
    const reconciled = reconcileFullRosterStateWithRules(reloaded, snapshot);
    expect(resolveUniverseSettings(reconciled).values).toEqual(CUSTOM_SETTINGS);
    expect(reconciled.healthSettings?.injuryFrequency).toBe(CUSTOM_SETTINGS.injuryFrequency);
    expect(universeStateSchema.parse(reconciled)).toEqual(reconciled);
    // Input untouched by reconcile.
    expect(reloaded.universeSettings).toEqual({ ...UNIVERSE_DEFAULT_SETTINGS });
  });

  test('updated snapshot applies only editable changes and preserves creation-only snapshot values', () => {
    const state = franchiseState();
    const baseSnapshot = fullRosterRulesSnapshotForState(state);

    const editedState = structuredClone(state);
    editedState.universeSettings = {
      ...CUSTOM_SETTINGS,
      injuryFrequency: 10,
      incomingTradeOffers: 5,
      rivalTradeStandards: 95,
      playerGrowth: 15,
    };
    editedState.healthSettings = { ...(editedState.healthSettings ?? { trainingStaffQuality: 'standard' as const }), injuryFrequency: 10 };

    const updated = updatedFullRosterRulesSnapshot(baseSnapshot, editedState);
    // Creation-only values stay frozen from the base snapshot (not future defaults).
    expect(updated.rules.progression.historyDrift).toBe(CUSTOM_SETTINGS.historyDrift);
    expect(updated.rules.progression.draftClassQuality).toBe(CUSTOM_SETTINGS.draftClassQuality);
    // Editable values follow the state.
    expect(updated.rules.health.injuryFrequency).toBe(10);
    expect(updated.rules.economy.incomingTradeOffers).toBe(5);
    expect(updated.rules.economy.rivalTradeStandards).toBe(95);
    expect(updated.rules.progression.playerGrowth).toBe(15);
    // Preset-locked structural fields unchanged.
    expect(updated.rules.roster).toEqual(baseSnapshot.rules.roster);
    expect(updated.rules.simulation).toEqual(baseSnapshot.rules.simulation);

    // Reconciling the edited state from the updated snapshot yields the new rules.
    const reconciled = reconcileFullRosterStateWithRules(JSON.parse(JSON.stringify(editedState)) as UniverseState, updated);
    expect(resolveUniverseSettings(reconciled).values.incomingTradeOffers).toBe(5);
    expect(resolveUniverseSettings(reconciled).values.historyDrift).toBe(CUSTOM_SETTINGS.historyDrift);
  });

  test('updated snapshot rejects a differing creation-only state value', () => {
    const state = franchiseState();
    const baseSnapshot = fullRosterRulesSnapshotForState(state);
    const drifted = structuredClone(state);
    drifted.universeSettings = { ...CUSTOM_SETTINGS, historyDrift: 99 };
    expect(() => updatedFullRosterRulesSnapshot(baseSnapshot, drifted)).toThrow(/creation-only/);
    const qualityDrifted = structuredClone(state);
    qualityDrifted.universeSettings = { ...CUSTOM_SETTINGS, draftClassQuality: 99 };
    expect(() => updatedFullRosterRulesSnapshot(baseSnapshot, qualityDrifted)).toThrow(/creation-only/);
  });

  test('reconcile rejects a five-player snapshot on a franchise state', () => {
    const state = franchiseState();
    expect(() => reconcileFullRosterStateWithRules(state, resolveUniverseRules('classic'))).toThrow(/preset mismatch/);
  });

  test('locked vs editable rule ids for franchise', () => {
    const state = franchiseState();
    const locked = fullRosterLockedRuleIdsForState(state);
    expect(locked).toContain('progression.historyDrift');
    expect(locked).toContain('progression.draftClassQuality');
    expect(locked).toContain('roster.mode');
    const editable = fullRosterEditableRuleIdsForState(state);
    expect(editable).toEqual([
      'health.injuryFrequency',
      'health.injurySeverity',
      'health.injuryDuration',
      'health.fatigueAccumulation',
      'economy.incomingTradeOffers',
      'economy.rivalTradeStandards',
      'progression.playerGrowth',
    ]);
  });

  test('setup helper stores a full snapshot with defaults for omitted settings', () => {
    const defaults = fullRosterRulesForSetup('franchise');
    expect(fullRosterSettingsForSnapshot(defaults)).toEqual({
      ...UNIVERSE_DEFAULT_SETTINGS,
      injuryFrequency: defaults.rules.health.injuryFrequency,
    });
    const custom = fullRosterRulesForSetup('rebuild-rush', { incomingTradeOffers: 33, draftClassQuality: 66 });
    expect(custom.rules.economy.incomingTradeOffers).toBe(33);
    expect(custom.rules.progression.draftClassQuality).toBe(66);
    expect(custom.rules.economy.rivalTradeStandards).toBe(50);
  });
});

describe('full-roster effective rules bridge (Rebuild Rush)', () => {
  test('snapshot matches scenario lockedSettings and reconcile passes', () => {
    const state = rebuildState();
    const definition = rebuildRushDefinitionForState(state);
    expect(definition).not.toBeNull();
    const locked = definition!.lockedSettings;
    expect(fullRosterPresetIdForState(state)).toBe('rebuild-rush');
    const snapshot = fullRosterRulesSnapshotForState(state);
    expect(fullRosterSettingsForSnapshot(snapshot)).toEqual(locked);
    const reconciled = reconcileFullRosterStateWithRules(JSON.parse(JSON.stringify(state)) as UniverseState, snapshot);
    expect(resolveUniverseSettings(reconciled).values).toEqual(locked);
    expect(reconciled.healthSettings?.injuryFrequency).toBe(locked.injuryFrequency);
    expect(universeStateSchema.parse(reconciled)).toEqual(reconciled);
  });

  test('tampering a locked snapshot value makes reconcile throw', () => {
    const state = rebuildState();
    const definition = rebuildRushDefinitionForState(state)!;
    const snapshot = fullRosterRulesSnapshotForState(state);
    const tamperedValue = Math.min(150, definition.lockedSettings.injuryFrequency + 10);
    const tampered = applyUniverseRulesEdit(snapshot, { health: { injuryFrequency: tamperedValue } });
    expect(() => reconcileFullRosterStateWithRules(state, tampered)).toThrow(/locked settings/);
  });

  test('locked rule ids include all nine scenario locks; no mapped rule is editable', () => {
    const state = rebuildState();
    const locked = fullRosterLockedRuleIdsForState(state);
    for (const id of MAPPED_RULE_IDS) expect(locked).toContain(id);
    expect(fullRosterEditableRuleIdsForState(state)).toEqual([]);
  });

  test('updated snapshot cannot change locked fields', () => {
    const state = rebuildState();
    const definition = rebuildRushDefinitionForState(state)!;
    const snapshot = fullRosterRulesSnapshotForState(state);
    // Unchanged state returns the same snapshot.
    expect(updatedFullRosterRulesSnapshot(snapshot, state)).toEqual(snapshot);
    // Tampered state settings are rejected.
    const tamperedState = structuredClone(state);
    tamperedState.universeSettings = {
      ...definition.lockedSettings,
      playerGrowth: definition.lockedSettings.playerGrowth === 100 ? 0 : 100,
    };
    expect(() => updatedFullRosterRulesSnapshot(snapshot, tamperedState)).toThrow(/locked settings/);
    // Tampered snapshot is rejected too.
    const tamperedSnapshot = applyUniverseRulesEdit(snapshot, {
      economy: { incomingTradeOffers: definition.lockedSettings.incomingTradeOffers === 100 ? 0 : 100 },
    });
    expect(() => updatedFullRosterRulesSnapshot(tamperedSnapshot, state)).toThrow(/locked settings/);
  });

  test('unknown Rebuild Rush definition throws a clear config error on reconcile', () => {
    const state = rebuildState();
    const broken = structuredClone(state);
    broken.challenge = { ...broken.challenge!, scenarioId: 'start-with-nothing', contentVersion: 999 };
    const snapshot = fullRosterRulesSnapshotForState(state);
    expect(() => reconcileFullRosterStateWithRules(broken, snapshot)).toThrow(/unknown Rebuild Rush definition/);
  });
});

describe('effective rules change engine behavior after reload', () => {
  test('JSON reload + reconcile drives trade standards, offer chance, growth and fatigue scales', () => {
    const base = franchiseState();
    const lowSnapshot = fullRosterRulesForSetup('franchise', {
      ...CUSTOM_SETTINGS,
      incomingTradeOffers: 0,
      rivalTradeStandards: 0,
      playerGrowth: 0,
      fatigueAccumulation: 0,
      draftClassQuality: 0,
    });
    const highSnapshot = fullRosterRulesForSetup('franchise', {
      ...CUSTOM_SETTINGS,
      incomingTradeOffers: 100,
      rivalTradeStandards: 100,
      playerGrowth: 100,
      fatigueAccumulation: 100,
      draftClassQuality: 100,
    });

    // Exact check: serialize reconciled state to JSON (simulated reload),
    // parse it back, then run engine functions that read settings from
    // state internally (`universeTradeStandardsOf`) or from resolved
    // settings (`universeIncomingOfferChance`, `universeGrowthScale`,
    // `universeFatigueStrainScale`, `draftClassQualityOffsetFor` via
    // `createUniverseProspect`) and assert the outputs differ.
    const reload = (snapshot: ReturnType<typeof fullRosterRulesForSetup>): UniverseState =>
      JSON.parse(
        JSON.stringify(reconcileFullRosterStateWithRules(JSON.parse(JSON.stringify(base)) as UniverseState, snapshot)),
      ) as UniverseState;

    const low = reload(lowSnapshot);
    const high = reload(highSnapshot);

    expect(resolveUniverseSettings(low).values.rivalTradeStandards).toBe(0);
    expect(resolveUniverseSettings(high).values.rivalTradeStandards).toBe(100);
    expect(universeTradeStandardsOf(low)).not.toEqual(universeTradeStandardsOf(high));

    expect(universeIncomingOfferChance(0.05, resolveUniverseSettings(low).values.incomingTradeOffers)).toBe(0);
    expect(universeIncomingOfferChance(0.05, resolveUniverseSettings(high).values.incomingTradeOffers)).toBeCloseTo(0.2, 12);

    expect(universeGrowthScale(resolveUniverseSettings(low).values.playerGrowth)).toBe(0.5);
    expect(universeGrowthScale(resolveUniverseSettings(high).values.playerGrowth)).toBe(2);
    expect(universeFatigueStrainScale(resolveUniverseSettings(low).values.fatigueAccumulation)).toBe(0);
    expect(universeFatigueStrainScale(resolveUniverseSettings(high).values.fatigueAccumulation)).toBe(2);

    // Generated prospects shift with draftClassQuality read from the reloaded state,
    // using the same offset the draft pipeline derives from state settings.
    expect(resolveUniverseSettings(low).values.draftClassQuality).toBe(0);
    expect(resolveUniverseSettings(high).values.draftClassQuality).toBe(100);
    const lowProspect = createUniverseProspect({
      draftYear: 2027,
      index: 3,
      classSeed: RUN_SEED,
      profileSeed: RUN_SEED,
      qualityOffset: draftClassQualityOffsetFor(resolveUniverseSettings(low).values.draftClassQuality),
    });
    const highProspect = createUniverseProspect({
      draftYear: 2027,
      index: 3,
      classSeed: RUN_SEED,
      profileSeed: RUN_SEED,
      qualityOffset: draftClassQualityOffsetFor(resolveUniverseSettings(high).values.draftClassQuality),
    });
    expect(JSON.stringify(highProspect)).not.toBe(JSON.stringify(lowProspect));
  });
});
