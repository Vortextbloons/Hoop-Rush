import {
  UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
  type UniverseAutomationSettings,
  type UniverseStaffAggressiveness,
} from '@hoop-rush/data-contracts';

/**
 * Effective run-level automation policy. Older saves omit the field, so every
 * reader falls back to the manual defaults without rewriting the save; a
 * legacy mid-offseason save with the old session delegation flag reads as the
 * three delegated offseason duties so the settings dialog can turn them off.
 */
export function universeAutomationSettingsOf(state: {
  readonly automation?: Partial<UniverseAutomationSettings>;
  readonly offseason?: { readonly delegated?: boolean } | null;
}): UniverseAutomationSettings {
  if (state.automation !== undefined) {
    return { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS, ...state.automation };
  }
  if (state.offseason?.delegated === true) {
    return { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS, offseasonOptions: true, offseasonExtensions: true, offseasonFreeAgency: true };
  }
  return { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS };
}

export interface StaffMinuteCapRule {
  readonly fatigueMin: number;
  readonly cap: number;
}

/**
 * The fuzzy staff thresholds, knobbed by one aggressiveness dial.
 * `balanced` reproduces the original constants exactly, so existing
 * saves and seeded paths keep their behavior until a player turns it.
 */
export interface StaffAggressivenessPreset {
  readonly rotationFatigueLight: number;
  readonly rotationFatigueLightDense: number;
  readonly restFatigue: number;
  readonly restFatigueWithLoadRisk: number;
  readonly restLoadRiskMin: number;
  readonly restTwoGameFatigue: number;
  readonly maxRests: number;
  readonly maxRestsDense: number;
  readonly minuteCaps: readonly StaffMinuteCapRule[];
  readonly needThreshold: number;
  readonly needValueFloor: number;
  readonly injuryCoverNeed: number;
  readonly bidNeedWeight: number;
  readonly autoAcceptRatioShift: number;
}

const STAFF_AGGRESSIVENESS_PRESETS: Readonly<Record<UniverseStaffAggressiveness, StaffAggressivenessPreset>> = {
  conservative: {
    rotationFatigueLight: 64,
    rotationFatigueLightDense: 56,
    restFatigue: 78,
    restFatigueWithLoadRisk: 74,
    restLoadRiskMin: 1.5,
    restTwoGameFatigue: 96,
    maxRests: 1,
    maxRestsDense: 2,
    minuteCaps: [
      { fatigueMin: 84, cap: 26 },
      { fatigueMin: 74, cap: 32 },
    ],
    needThreshold: 0.38,
    needValueFloor: -0.12,
    injuryCoverNeed: 0.4,
    bidNeedWeight: 6,
    autoAcceptRatioShift: 0.05,
  },
  balanced: {
    rotationFatigueLight: 58,
    rotationFatigueLightDense: 50,
    restFatigue: 72,
    restFatigueWithLoadRisk: 68,
    restLoadRiskMin: 1.35,
    restTwoGameFatigue: 93,
    maxRests: 2,
    maxRestsDense: 3,
    minuteCaps: [
      { fatigueMin: 88, cap: 22 },
      { fatigueMin: 78, cap: 28 },
    ],
    needThreshold: 0.3,
    needValueFloor: -0.18,
    injuryCoverNeed: 0.45,
    bidNeedWeight: 10,
    autoAcceptRatioShift: 0,
  },
  aggressive: {
    rotationFatigueLight: 52,
    rotationFatigueLightDense: 44,
    restFatigue: 68,
    restFatigueWithLoadRisk: 64,
    restLoadRiskMin: 1.25,
    restTwoGameFatigue: 90,
    maxRests: 2,
    maxRestsDense: 3,
    minuteCaps: [
      { fatigueMin: 90, cap: 20 },
      { fatigueMin: 81, cap: 25 },
    ],
    needThreshold: 0.24,
    needValueFloor: -0.26,
    injuryCoverNeed: 0.5,
    bidNeedWeight: 14,
    autoAcceptRatioShift: -0.05,
  },
};

export function staffAggressivenessOf(state: {
  readonly automation?: Partial<UniverseAutomationSettings>;
  readonly offseason?: { readonly delegated?: boolean } | null;
}): StaffAggressivenessPreset {
  return STAFF_AGGRESSIVENESS_PRESETS[universeAutomationSettingsOf(state).aggressiveness];
}
