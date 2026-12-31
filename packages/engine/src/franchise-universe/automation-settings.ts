import {
  UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
  type UniverseAutomationSettings,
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
    return {
      ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
      ...state.automation,
    };
  }
  if (state.offseason?.delegated === true) {
    return {
      ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
      offseasonOptions: true,
      offseasonExtensions: true,
      offseasonFreeAgency: true,
    };
  }
  return { ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS };
}
