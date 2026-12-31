import type { HotSeatCommand, HotSeatAutomationSettings } from '@hoop-rush/data-contracts';
import { isHistoricalMyNbaRun } from '../run-variant.ts';
import { ok, type CommandContext, type CommandHandlerResult } from './command-support.ts';

function activeDutyLabels(settings: HotSeatAutomationSettings): string[] {
  const active: string[] = [];
  if (settings.offseasonOptions) active.push('team options');
  if (settings.offseasonExtensions) active.push('extensions');
  if (settings.offseasonFreeAgency) active.push('free agency');
  if (settings.autoCompleteOffseason) active.push('offseason step');
  if (settings.autoProgression) active.push('progression');
  if (settings.autoNextSeason) active.push('next season');
  if (settings.incomingOffers === 'decline-all') active.push('decline all offers');
  else if (settings.incomingOffers === 'decline-unneeded') active.push('filter offers by need');
  if (!settings.pauseOnLiveOffer) active.push('no offer pause');
  if (settings.autoDraft) active.push('rookie draft');
  if (settings.autoRotation) active.push('rotation & game plan');
  if (settings.autoHealth) active.push('health & rest');
  return active;
}

/**
 * Run-level staff/trade policy update. The command itself only stores the
 * policy; applyHotSeatCommand then runs any newly enabled duties through the
 * normal engine automation path.
 */
export function handleSetAutomationSettings(
  ctx: CommandContext<Extract<HotSeatCommand, { type: 'set-hot-seat-automation-settings' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const settings: HotSeatAutomationSettings = isHistoricalMyNbaRun(next)
    ? { ...command.settings, autoNextSeason: false }
    : { ...command.settings };
  next.automation = settings;
  if (next.offseason !== null && next.offseason.delegated) {
    // The run-level policy supersedes the legacy mid-session delegation flag.
    next.offseason = { ...next.offseason, delegated: false };
  }
  const active = activeDutyLabels(settings);
  return ok(
    active.length === 0
      ? 'Staff duties set to manual. Incoming offers wait for your review.'
      : `Staff duties updated: ${active.join(', ')}.`,
    [
      'Staff never accept trades; declined offers stay in the Trade Room log.',
      'Every duty can be taken back from the staff settings panel.',
    ],
  );
}
