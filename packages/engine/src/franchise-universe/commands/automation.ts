import type { UniverseCommand, UniverseAutomationSettings } from '@hoop-rush/data-contracts';
import { ok, type CommandContext, type CommandHandlerResult } from './command-support.ts';

function activeDutyLabels(settings: UniverseAutomationSettings): string[] {
  const active: string[] = [];
  if (settings.offseasonOptions) active.push('team options');
  if (settings.offseasonExtensions) active.push('extensions');
  if (settings.offseasonFreeAgency) active.push('free agency');
  if (settings.autoCompleteOffseason) active.push('offseason step');
  if (settings.autoProgression) active.push('progression');
  if (settings.autoNextSeason) active.push('next season');
  if (settings.incomingOffers === 'decline-all') active.push('decline all offers');
  else if (settings.incomingOffers === 'decline-unneeded') active.push('filter offers by need');
  else if (settings.incomingOffers === 'auto-accept') active.push('auto-accept bargain offers');
  if (!settings.pauseOnLiveOffer) active.push('no offer pause');
  if (settings.autoDraft) active.push('rookie draft');
  if (settings.autoWorkouts) active.push('draft workouts');
  if (settings.autoUdfaSignings) active.push('undrafted signings');
  if (settings.autoSummerLeagueInvites) active.push('summer-league invites');
  if (settings.autoRotation) active.push('rotation & game plan');
  if (settings.autoDevelopmentFocus) active.push('development focus');
  if (settings.autoCoachingPlan) active.push('practice plan');
  if (settings.autoHealth) active.push('health & rest');
  if (settings.aggressiveness !== 'balanced') active.push(`${settings.aggressiveness} staff`);
  return active;
}

/**
 * Run-level staff/trade policy update. The command itself only stores the
 * policy; applyUniverseCommand then runs any newly enabled duties through the
 * normal engine automation path.
 */
export function handleSetAutomationSettings(
  ctx: CommandContext<Extract<UniverseCommand, { type: 'set-hot-seat-automation-settings' }>>,
): CommandHandlerResult {
  const { next, command } = ctx;
  const settings: UniverseAutomationSettings = { ...command.settings };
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
      settings.incomingOffers === 'auto-accept'
        ? 'Staff execute only clear bargains on the auto-accept policy; everything staff touches stays in the Trade Room log.'
        : 'Staff never accept trades; declined offers stay in the Trade Room log.',
      'Every duty can be taken back from the staff settings panel.',
    ],
  );
}
