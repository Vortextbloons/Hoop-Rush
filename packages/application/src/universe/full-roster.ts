import {
  UNIVERSE_PRESETS,
  UNIVERSE_RULE_DEFINITIONS,
  UNIVERSE_RULE_IDS,
  universeRuleDefinitionOf,
  universeRuleSnapshotSchema,
  universeStateSchema,
  type UniverseRuleId,
  type UniverseRuleSnapshot,
  type UniverseRules,
  type UniverseRulesPatch,
  type UniverseSettings,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import {
  applyUniverseRulesEdit,
  rebuildRushDefinitionForState,
  resolveUniverseRules,
  resolveUniverseSettings,
  universeHealthSettingsOf,
} from '@hoop-rush/engine';

export type FullRosterPresetId = 'franchise' | 'rebuild-rush';

/** All nine legacy Universe settings; each has a shared-rules counterpart. */
export type FullRosterMappedSettings = UniverseSettings;

/** Setting key -> shared rule id. Inverse mapping derives the nine values from a snapshot. */
const SETTING_TO_RULE_ID: Readonly<Record<keyof UniverseSettings, UniverseRuleId>> = {
  historyDrift: 'progression.historyDrift',
  injuryFrequency: 'health.injuryFrequency',
  injurySeverity: 'health.injurySeverity',
  injuryDuration: 'health.injuryDuration',
  fatigueAccumulation: 'health.fatigueAccumulation',
  incomingTradeOffers: 'economy.incomingTradeOffers',
  draftClassQuality: 'progression.draftClassQuality',
  playerGrowth: 'progression.playerGrowth',
  rivalTradeStandards: 'economy.rivalTradeStandards',
};

const RULE_ID_TO_SETTING: Readonly<Record<UniverseRuleId, keyof UniverseSettings | null>> = Object.fromEntries(
  UNIVERSE_RULE_IDS.map((id) => [
    id,
    (Object.entries(SETTING_TO_RULE_ID).find(([, ruleId]) => ruleId === id)?.[0] ?? null) as keyof UniverseSettings | null,
  ]),
) as Record<UniverseRuleId, keyof UniverseSettings | null>;

function ruleValueAt(rules: UniverseRules, id: UniverseRuleId): boolean | number | string {
  const [category, key] = id.split('.') as [keyof UniverseRules, string];
  return (rules[category] as Record<string, boolean | number | string>)[key] as boolean | number | string;
}

function setRuleValue(patch: UniverseRulesPatch, id: UniverseRuleId, value: number): void {
  const [category, key] = id.split('.') as [keyof UniverseRulesPatch, string];
  const bucket = (patch[category] ?? {}) as Record<string, number>;
  bucket[key] = value;
  (patch as Record<string, unknown>)[category] = bucket;
}

/**
 * Maps all nine legacy settings onto the shared rules patch. Preset-locked
 * structural fields (roster mode, draft format, CPU precompute, arcade
 * flags, health/economy/progression enabled) are never emitted.
 */
export function fullRosterRulesPatchForSettings(settings: Partial<FullRosterMappedSettings>): UniverseRulesPatch {
  const patch: UniverseRulesPatch = {};
  for (const [key, ruleId] of Object.entries(SETTING_TO_RULE_ID) as [keyof UniverseSettings, UniverseRuleId][]) {
    const value = settings[key];
    if (value !== undefined) setRuleValue(patch, ruleId, value);
  }
  return patch;
}

/** The nine legacy settings carried by a rules snapshot. */
export function fullRosterSettingsForRules(rules: UniverseRules): UniverseSettings {
  const settings = {} as Record<keyof UniverseSettings, number>;
  for (const id of UNIVERSE_RULE_IDS) {
    const setting = RULE_ID_TO_SETTING[id];
    if (setting !== null) settings[setting] = ruleValueAt(rules, id) as number;
  }
  return settings as UniverseSettings;
}

export function fullRosterSettingsForSnapshot(snapshot: UniverseRuleSnapshot): UniverseSettings {
  return fullRosterSettingsForRules(universeRuleSnapshotSchema.parse(snapshot).rules);
}

/** `rebuild-rush` when the state carries a challenge scenario, else `franchise`. */
export function fullRosterPresetIdForState(state: Pick<UniverseState, 'challenge'>): FullRosterPresetId {
  return state.challenge != null ? 'rebuild-rush' : 'franchise';
}

export function fullRosterSaveKindForState(state: Pick<UniverseState, 'challenge'>): FullRosterPresetId {
  return fullRosterPresetIdForState(state);
}

function lockedSettingsMismatches(actual: UniverseSettings, locked: UniverseSettings): (keyof UniverseSettings)[] {
  return (Object.keys(SETTING_TO_RULE_ID) as (keyof UniverseSettings)[]).filter((key) => actual[key] !== locked[key]);
}

function assertSnapshotPresetMatchesState(state: UniverseState, snapshot: UniverseRuleSnapshot): void {
  const expectedPreset = fullRosterPresetIdForState(state);
  const presetRules = UNIVERSE_PRESETS[expectedPreset].defaultRules;
  const mismatches: string[] = [];
  for (const definition of UNIVERSE_RULE_DEFINITIONS) {
    if (definition.editPolicy !== 'preset-locked') continue;
    if (ruleValueAt(snapshot.rules, definition.id) !== ruleValueAt(presetRules, definition.id)) {
      mismatches.push(definition.id);
    }
  }
  if (mismatches.length > 0) {
    throw new Error(
      `full-roster rules: snapshot preset mismatch for ${expectedPreset} (preset-locked ${mismatches.join(', ')}); snapshot is not a ${expectedPreset} full-roster snapshot`,
    );
  }
}

function assertRebuildLockedMatches(
  definition: NonNullable<ReturnType<typeof rebuildRushDefinitionForState>>,
  settings: UniverseSettings,
  source: string,
): void {
  const mismatches = lockedSettingsMismatches(settings, definition.lockedSettings);
  if (mismatches.length > 0) {
    const detail = mismatches
      .map((key) => `${key} (${String(settings[key])} != locked ${String(definition.lockedSettings[key])})`)
      .join(', ');
    throw new Error(
      `full-roster rules: ${source} does not match Rebuild Rush locked settings for ${definition.id} v${String(definition.contentVersion)}: ${detail}`,
    );
  }
}

/**
 * Creation-time snapshot for a legacy state with no prior snapshot: the
 * matching preset plus all nine resolved legacy settings. For Rebuild Rush
 * with a resolvable definition the locked settings must match the state
 * exactly; an unresolvable legacy stub falls back to resolved settings so
 * old callers keep working (strict paths are `reconcileFullRosterStateWithRules`
 * and `updatedFullRosterRulesSnapshot`).
 */
export function fullRosterInitialRulesSnapshotForState(state: UniverseState): UniverseRuleSnapshot {
  const presetId = fullRosterPresetIdForState(state);
  const resolved = resolveUniverseSettings(state).values;
  if (presetId === 'rebuild-rush') {
    const definition = rebuildRushDefinitionForState(state);
    if (definition !== null) {
      assertRebuildLockedMatches(definition, resolved, 'state settings');
      return resolveUniverseRules(presetId, fullRosterRulesPatchForSettings(definition.lockedSettings));
    }
  }
  return resolveUniverseRules(presetId, fullRosterRulesPatchForSettings(resolved));
}

/** Alias kept for the at-creation call sites. */
export function fullRosterRulesForStateAtCreation(state: UniverseState): UniverseRuleSnapshot {
  return fullRosterInitialRulesSnapshotForState(state);
}

/**
 * Effective-rule snapshot for a legacy full-roster state. Now the source of
 * truth: callers persist this snapshot and reconcile state from it after
 * load (see `reconcileFullRosterStateWithRules`), rather than re-resolving
 * preset defaults. When no prior snapshot exists it derives the initial
 * snapshot from the state (the creation path above).
 */
export function fullRosterRulesSnapshotForState(state: UniverseState): UniverseRuleSnapshot {
  return fullRosterInitialRulesSnapshotForState(state);
}

/** Shared-rules snapshot for a new full-roster run from optional legacy settings. */
export function fullRosterRulesForSetup(presetId: FullRosterPresetId, settings?: Partial<FullRosterMappedSettings>): UniverseRuleSnapshot {
  return resolveUniverseRules(presetId, settings === undefined ? {} : fullRosterRulesPatchForSettings(settings));
}

/**
 * Rule ids a UI must render read-only for this state: every preset-locked
 * and creation-only rule, plus — for Rebuild Rush — all nine mapped
 * settings locked by the scenario. Franchise editable ids are the mapped
 * rules whose definition editPolicy is `editable`.
 */
export function fullRosterLockedRuleIdsForState(state: Pick<UniverseState, 'challenge'>): readonly UniverseRuleId[] {
  const isRebuild = state.challenge != null;
  return UNIVERSE_RULE_IDS.filter((id) => {
    const definition = universeRuleDefinitionOf(id);
    if (definition.editPolicy !== 'editable') return true;
    return isRebuild && RULE_ID_TO_SETTING[id] !== null;
  });
}

export function fullRosterEditableRuleIdsForState(state: Pick<UniverseState, 'challenge'>): readonly UniverseRuleId[] {
  const locked = new Set(fullRosterLockedRuleIdsForState(state));
  return UNIVERSE_RULE_IDS.filter((id) => !locked.has(id) && RULE_ID_TO_SETTING[id] !== null);
}

/**
 * Folds current state settings onto an existing snapshot without
 * reapplying preset defaults.
 *
 * Franchise: only editable mapped settings change (via
 * `applyUniverseRulesEdit`). Creation-only fields (`progression.historyDrift`,
 * `progression.draftClassQuality`) must equal the snapshot — a differing
 * state value throws instead of silently overwriting the frozen creation
 * choice.
 *
 * Rebuild Rush: the exact-version definition must resolve, state and
 * snapshot must both match its locked settings, and no locked field can
 * change; the previous snapshot is returned unchanged when they match.
 */
export function updatedFullRosterRulesSnapshot(previousSnapshot: UniverseRuleSnapshot, state: UniverseState): UniverseRuleSnapshot {
  const parsed = universeRuleSnapshotSchema.parse(previousSnapshot);
  assertSnapshotPresetMatchesState(state, parsed);
  const resolved = resolveUniverseSettings(state).values;
  const presetId = fullRosterPresetIdForState(state);

  if (presetId === 'rebuild-rush') {
    const definition = rebuildRushDefinitionForState(state);
    if (definition === null) {
      throw new Error(
        `full-roster rules: unknown Rebuild Rush definition for scenario ${String(state.challenge?.scenarioId)} v${String(state.challenge?.contentVersion)}`,
      );
    }
    assertRebuildLockedMatches(definition, resolved, 'state settings');
    const snapshotSettings = fullRosterSettingsForSnapshot(parsed);
    assertRebuildLockedMatches(definition, snapshotSettings, 'snapshot');
    const changed = lockedSettingsMismatches(resolved, snapshotSettings);
    if (changed.length > 0) {
      throw new Error(`full-roster rules: Rebuild Rush locked settings cannot be changed: ${changed.join(', ')}`);
    }
    return parsed;
  }

  const snapshotSettings = fullRosterSettingsForSnapshot(parsed);
  const creationOnlyKeys = (Object.keys(SETTING_TO_RULE_ID) as (keyof UniverseSettings)[]).filter(
    (key) => universeRuleDefinitionOf(SETTING_TO_RULE_ID[key]).editPolicy === 'creation-only',
  );
  const creationOnlyDrift = creationOnlyKeys.filter((key) => resolved[key] !== snapshotSettings[key]);
  if (creationOnlyDrift.length > 0) {
    const detail = creationOnlyDrift
      .map((key) => `${SETTING_TO_RULE_ID[key]} (${String(resolved[key])} != snapshot ${String(snapshotSettings[key])})`)
      .join(', ');
    throw new Error(`full-roster rules: creation-only settings cannot change after creation: ${detail}`);
  }

  const editablePatch: UniverseRulesPatch = {};
  for (const [key, ruleId] of Object.entries(SETTING_TO_RULE_ID) as [keyof UniverseSettings, UniverseRuleId][]) {
    if (universeRuleDefinitionOf(ruleId).editPolicy !== 'editable') continue;
    if (resolved[key] !== undefined) setRuleValue(editablePatch, ruleId, resolved[key]);
  }
  return applyUniverseRulesEdit(parsed, editablePatch);
}

/**
 * Materializes state from a persisted snapshot: the snapshot is the
 * effective source of truth, so a later preset-default change cannot alter
 * an old save. Validates the snapshot preset matches the state
 * (`rebuild-rush` iff challenge, else `franchise` — checked via
 * preset-locked fields) and, for Rebuild Rush, that all nine snapshot
 * values match the exact-version scenario locks. Returns a new validated
 * state (input untouched) with all nine `universeSettings` from the
 * snapshot and the `healthSettings.injuryFrequency` mirror synced.
 */
export function reconcileFullRosterStateWithRules(state: UniverseState, snapshot: UniverseRuleSnapshot): UniverseState {
  const parsed = universeRuleSnapshotSchema.parse(snapshot);
  assertSnapshotPresetMatchesState(state, parsed);
  const settings = fullRosterSettingsForSnapshot(parsed);

  if (state.challenge != null) {
    const definition = rebuildRushDefinitionForState(state);
    if (definition === null) {
      throw new Error(
        `full-roster rules: unknown Rebuild Rush definition for scenario ${String(state.challenge.scenarioId)} v${String(state.challenge.contentVersion)}`,
      );
    }
    assertRebuildLockedMatches(definition, settings, 'snapshot');
  }

  const cloned = structuredClone(state) as UniverseState;
  cloned.universeSettings = { ...settings };
  cloned.healthSettings = { ...universeHealthSettingsOf(cloned), injuryFrequency: settings.injuryFrequency };
  return universeStateSchema.parse(cloned);
}
