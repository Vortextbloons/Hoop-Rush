import {
  UNIVERSE_DEFAULT_SETTINGS,
  UNIVERSE_HISTORY_DRIFT_BY_DESTINY,
  type UniverseDestinyMode,
  type UniverseSettings,
} from '@hoop-rush/data-contracts';
import { clamp } from './util.ts';

/**
 * Shared neutral-point interpolation for 0–100 Universe sliders: linear
 * within each half, exact at 0, 50 and 100. Rule owners pick their stop
 * values; this helper only owns the curve shape.
 */
export function interpolateUniverseSlider(value: number, atMin: number, atNeutral: number, atMax: number): number {
  const slider = clamp(Math.round(value), 0, 100);
  if (slider <= 50) {
    const share = slider / 50;
    return atMin + (atNeutral - atMin) * share;
  }
  const share = (slider - 50) / 50;
  return atNeutral + (atMax - atNeutral) * share;
}

export interface ResolvedUniverseSettings {
  readonly values: UniverseSettings;
  /** False only on legacy saves that never recorded a history choice. */
  readonly historyDriftKnown: boolean;
}

interface UniverseSettingsStateLike {
  readonly universeSettings?: UniverseSettings | null;
  readonly healthSettings?: { readonly injuryFrequency?: number | null } | null;
}

/**
 * Effective run rules for any state shape (including pre-settings saves).
 * Stored `universeSettings` win; missing fields fall back to today's
 * behavior — injury frequency from the legacy health mirror (including
 * zero), everything else neutral. History drift on a legacy save is
 * reported through `historyDriftKnown` by the companion accessor, never
 * inferred from player ratings.
 */
export function resolveUniverseSettings(state: UniverseSettingsStateLike): ResolvedUniverseSettings {
  const stored = state.universeSettings ?? undefined;
  const legacyFrequency = state.healthSettings?.injuryFrequency;
  const values: UniverseSettings = {
    ...UNIVERSE_DEFAULT_SETTINGS,
    ...(stored ?? {}),
    ...(stored === undefined && legacyFrequency !== undefined && legacyFrequency !== null
      ? { injuryFrequency: clamp(Math.round(legacyFrequency), 0, 150) }
      : {}),
  };
  return { values, historyDriftKnown: stored !== undefined };
}

/** Effective settings values (see resolveUniverseSettings for legacy history handling). */
export function universeSettingsOf(state: UniverseSettingsStateLike): UniverseSettings {
  return resolveUniverseSettings(state).values;
}

/** Recorded history drift, or null on legacy saves whose choice was never stored. */
export function universeHistoryDriftOf(state: UniverseSettingsStateLike): number | null {
  return state.universeSettings?.historyDrift ?? null;
}

export interface UniverseSetupSettingsInput {
  readonly settings?: UniverseSettings;
  /** Legacy optional preset; must agree with settings.injuryFrequency when both are sent. */
  readonly injuryFrequency?: number;
  /** Legacy destiny dial; must agree with settings.historyDrift when both are sent. */
  readonly destiny?: UniverseDestinyMode;
}

/**
 * Resolve a creation setup to full run rules. Explicit settings win; legacy
 * fields fill the gaps they name. A legacy setup that omits destiny entirely
 * keeps the historic Wild Card fallback (100) so old callers/replays seed
 * exactly as before, while the current UI always sends explicit settings
 * (starting at the neutral 50).
 */
export function resolveUniverseSettingsForSetup(input: UniverseSetupSettingsInput): UniverseSettings {
  const { settings, injuryFrequency, destiny } = input;
  if (settings !== undefined && destiny !== undefined && settings.historyDrift !== UNIVERSE_HISTORY_DRIFT_BY_DESTINY[destiny]) {
    throw new Error('universe settings: settings.historyDrift conflicts with destiny');
  }
  if (settings !== undefined && injuryFrequency !== undefined && settings.injuryFrequency !== injuryFrequency) {
    throw new Error('universe settings: settings.injuryFrequency conflicts with injuryFrequency');
  }
  const historyDrift = settings?.historyDrift ?? (destiny === undefined ? 100 : UNIVERSE_HISTORY_DRIFT_BY_DESTINY[destiny]);
  return { ...UNIVERSE_DEFAULT_SETTINGS, ...(settings ?? {}), historyDrift, ...(injuryFrequency === undefined ? {} : { injuryFrequency }) };
}
