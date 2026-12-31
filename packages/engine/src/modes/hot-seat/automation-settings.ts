import {
  HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS,
  type HotSeatAutomationSettings,
  type HotSeatState,
} from '@hoop-rush/data-contracts';

/**
 * Effective run-level automation policy. Older saves omit the field, so every
 * reader falls back to the manual defaults without rewriting the save.
 */
export function hotSeatAutomationSettingsOf(
  state: Pick<HotSeatState, 'automation'> | { readonly automation?: Partial<HotSeatAutomationSettings> },
): HotSeatAutomationSettings {
  return {
    ...HOT_SEAT_DEFAULT_AUTOMATION_SETTINGS,
    ...(state.automation ?? {}),
  };
}
