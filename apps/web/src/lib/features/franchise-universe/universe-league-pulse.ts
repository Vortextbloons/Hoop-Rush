import type { UniverseState } from '@hoop-rush/data-contracts';
import { lockerPressureForRun } from './universe-locker-pressure.ts';
import { rivalIntelByTeamId } from './universe-rival-intel.ts';
import { watchoutsForRun } from './universe-watchouts.ts';
import { wireLeagueRumors } from './universe-wire-rumors.ts';

/**
 * The league at a glance: one digest line per signal desk (your watch-outs,
 * the locker room, the trade market, and the wire's loudest storylines),
 * composed from the same presenters those surfaces already use — the pulse
 * adds no facts of its own, it just reads every desk at once.
 */

export type LeaguePulseTone = 'danger' | 'warning' | 'note' | 'positive';

export interface LeaguePulseItem {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly tone: LeaguePulseTone;
}

const TONE_RANK: Readonly<Record<LeaguePulseTone, number>> = { danger: 0, warning: 1, note: 2, positive: 3 };
const PULSE_LIMIT = 6;

export function leaguePulseForRun(run: UniverseState): LeaguePulseItem[] {
  const items: LeaguePulseItem[] = [];

  const watchouts = watchoutsForRun(run);
  const dangers = watchouts.filter((watchout) => watchout.severity === 'danger');
  const warnings = watchouts.filter((watchout) => watchout.severity === 'warning');
  if (dangers.length > 0) {
    items.push({
      id: 'your-desk',
      label: 'Your desk',
      detail: `${String(dangers.length)} danger watch-out${dangers.length === 1 ? '' : 's'} — top: ${dangers[0]?.title ?? ''}.`,
      tone: 'danger',
    });
  } else if (warnings.length > 0) {
    items.push({
      id: 'your-desk',
      label: 'Your desk',
      detail: `${String(warnings.length)} thing${warnings.length === 1 ? '' : 's'} need${warnings.length === 1 ? 's' : ''} a decision — top: ${warnings[0]?.title ?? ''}.`,
      tone: 'warning',
    });
  } else if (watchouts.length > 0) {
    items.push({ id: 'your-desk', label: 'Your desk', detail: watchouts[0]?.title ?? 'Minor flags only.', tone: 'note' });
  } else {
    items.push({
      id: 'your-desk',
      label: 'Your desk',
      detail: 'All clear — no watch-outs flagged before the next advance.',
      tone: 'positive',
    });
  }

  const pressure = lockerPressureForRun(run);
  const topPressure = pressure.find((item) => item.severity === 'danger' || item.severity === 'warning') ?? pressure[0];
  if (topPressure !== undefined) {
    items.push({
      id: 'locker-room',
      label: 'Locker room',
      detail: `${topPressure.title} — ${topPressure.detail}`,
      tone: topPressure.severity === 'positive' ? 'positive' : topPressure.severity,
    });
  }

  const intel = rivalIntelByTeamId(run);
  if (intel.size > 0) {
    const sellers = [...intel.values()].filter((entry) => entry.urgency === 'seller').length;
    const buyers = [...intel.values()].filter((entry) => entry.urgency === 'buyer').length;
    items.push({
      id: 'trade-market',
      label: 'Trade market',
      detail: `${String(sellers)} likely seller${sellers === 1 ? '' : 's'} · ${String(buyers)} likely buyer${buyers === 1 ? '' : 's'} around the league.`,
      tone: sellers >= 3 ? 'warning' : 'note',
    });
  }

  const rumors = wireLeagueRumors(run, 10);
  const awardRace = rumors.find((rumor) => rumor.tag === 'Award race');
  if (awardRace !== undefined) {
    items.push({ id: 'award-race', label: 'Award race', detail: awardRace.text, tone: 'note' });
  }
  const hotSeat = rumors.find((rumor) => rumor.tag === 'Coaching');
  if (hotSeat !== undefined) {
    items.push({ id: 'hot-seat', label: 'Hot seat', detail: hotSeat.text, tone: 'warning' });
  }
  const lottery = rumors.find((rumor) => rumor.tag === 'Lottery watch');
  if (lottery !== undefined) {
    items.push({ id: 'lottery-watch', label: 'Lottery watch', detail: lottery.text, tone: 'note' });
  }

  return items.sort((left, right) => TONE_RANK[left.tone] - TONE_RANK[right.tone] || left.id.localeCompare(right.id)).slice(0, PULSE_LIMIT);
}
