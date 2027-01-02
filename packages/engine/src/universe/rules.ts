import {
  UNIVERSE_PRESETS,
  UNIVERSE_RULES_VERSION,
  canonicalJson,
  universePresetOf,
  universePresetIdSchema,
  universeRulesPatchSchema,
  universeRulesSchema,
  universeRuleSnapshotSchema,
  universeRuleDefinitionOf,
  validateUniverseRules,
  type UniversePresetId,
  type UniverseRules,
  type UniverseRulesPatch,
  type UniverseRuleSnapshot,
} from '@hoop-rush/data-contracts';
import { universeDigest } from './digest.ts';

export { UNIVERSE_PRESETS, universePresetOf };

function cloneRules(rules: UniverseRules): UniverseRules {
  return JSON.parse(JSON.stringify(rules)) as UniverseRules;
}

export function universeRulesDigest(rules: UniverseRules): string {
  return universeDigest(canonicalJson({ version: UNIVERSE_RULES_VERSION, rules }));
}

export function createUniverseRuleSnapshot(rules: UniverseRules): UniverseRuleSnapshot {
  const parsed = universeRulesSchema.parse(rules);
  return universeRuleSnapshotSchema.parse({ version: UNIVERSE_RULES_VERSION, rules: parsed, digest: universeRulesDigest(parsed) });
}

function applyPatchToRules(base: UniverseRules, patch: UniverseRulesPatch): { rules: UniverseRules; changed: string[] } {
  const parsedPatch = universeRulesPatchSchema.parse(patch);
  const merged: Record<string, Record<string, unknown>> = cloneRules(base) as unknown as Record<string, Record<string, unknown>>;
  const changed: string[] = [];
  for (const [category, values] of Object.entries(parsedPatch)) {
    if (values === undefined) continue;
    const target = merged[category];
    if (target === undefined) throw new Error(`universe rules: unknown category ${category}`);
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      if (target[key] !== value) changed.push(`${category}.${key}`);
      target[key] = value;
    }
  }
  return { rules: merged as unknown as UniverseRules, changed };
}

export function resolveUniverseRules(presetId: UniversePresetId | string, overrides: UniverseRulesPatch = {}): UniverseRuleSnapshot {
  const parsedPresetId = universePresetIdSchema.parse(presetId);
  const preset = universePresetOf(parsedPresetId);
  const { rules, changed } = applyPatchToRules(preset.defaultRules, overrides);
  for (const id of changed) {
    const definition = universeRuleDefinitionOf(id as Parameters<typeof universeRuleDefinitionOf>[0]);
    if (definition.editPolicy === 'preset-locked') {
      throw new Error(`universe rules: ${id} is locked by preset ${parsedPresetId}`);
    }
  }
  const parsed = universeRulesSchema.parse(rules);
  return createUniverseRuleSnapshot(parsed);
}

export function applyUniverseRulesEdit(snapshot: UniverseRuleSnapshot, patch: UniverseRulesPatch): UniverseRuleSnapshot {
  const parsedSnapshot = universeRuleSnapshotSchema.parse(snapshot);
  const parsedPatch = universeRulesPatchSchema.parse(patch);
  const { rules, changed } = applyPatchToRules(parsedSnapshot.rules, parsedPatch);
  for (const id of changed) {
    const definition = universeRuleDefinitionOf(id as Parameters<typeof universeRuleDefinitionOf>[0]);
    if (definition.editPolicy !== 'editable') {
      throw new Error(`universe rules: ${id} cannot be edited after creation (policy ${definition.editPolicy})`);
    }
  }
  const parsed = universeRulesSchema.parse(rules);
  const issues = validateUniverseRules(parsed);
  if (issues.length > 0) throw new Error(`universe rules: ${issues.map((issue) => issue.message).join('; ')}`);
  return createUniverseRuleSnapshot(parsed);
}

export function universeRulesDiff(left: UniverseRules, right: UniverseRules): string[] {
  const changed: string[] = [];
  const leftRecord = left as unknown as Record<string, Record<string, unknown>>;
  const rightRecord = right as unknown as Record<string, Record<string, unknown>>;
  for (const [category, values] of Object.entries(rightRecord)) {
    for (const [key, value] of Object.entries(values)) {
      if (leftRecord[category]?.[key] !== value) changed.push(`${category}.${key}`);
    }
  }
  return changed.sort();
}
