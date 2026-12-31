import type { UniverseState } from '@hoop-rush/data-contracts';
import type { UniverseFrontOfficeSection, UniverseTeamSection } from './universe-presentation-theme.ts';

/**
 * The locker room's pressure points, ranked so the player can intervene
 * before a grumble becomes a press leak. Persisted counters
 * (`shortMinutesBlocks`, `pressLeakBlocks`, `losingSlots`) are facts the
 * engine recorded; demand stage and mood are the player's own persisted
 * state. On legacy saves without the persisted-morale store the report
 * falls back to demand stage and patience alone — no migration involved.
 */

export type LockerPressureSeverity = 'danger' | 'warning' | 'note' | 'positive';

export interface LockerPressureItem {
  readonly id: string;
  readonly severity: LockerPressureSeverity;
  readonly title: string;
  readonly detail: string;
  readonly actionLabel: string | null;
  readonly teamSection: UniverseTeamSection | null;
  readonly frontOfficeSection: UniverseFrontOfficeSection | null;
}

const SEVERITY_RANK: Readonly<Record<LockerPressureSeverity, number>> = { danger: 0, warning: 1, note: 2, positive: 3 };
const SHORT_MINUTES_ESCALATING_BLOCKS = 2;
const SHORT_MINUTES_DANGER_BLOCKS = 4;
const MOOD_FRACTURED_MAX = 38;
const MOOD_RESTLESS_MAX = 45;
const LOSING_SLOTS_FRICTION = 2;
const HIGH_USAGE_RATE = 27;

export function lockerPressureForRun(run: UniverseState): LockerPressureItem[] {
  const store = run.persistedMorale;
  const roster = run.players.filter((player) => player.teamId === run.userTeamId);
  const health = run.season.health[run.userTeamId]?.players ?? {};
  const items: LockerPressureItem[] = [];

  for (const player of roster) {
    const injured = (health[player.playerId]?.injuryGamesRemaining ?? 0) > 0;
    const mood = player.persistedMood ?? null;
    const shortBlocks = store?.shortMinutesBlocks[player.playerId] ?? 0;
    const pressBlocks = store?.pressLeakBlocks[player.playerId] ?? 0;

    if (player.demandStage === 'formal-demand') {
      items.push({
        id: `formal-demand:${player.playerId}`,
        severity: 'danger',
        title: `${player.displayName} has made a formal demand`,
        detail: `Patience is ${String(player.starPatience)}${mood === null ? '' : ` and mood ${String(mood)}`}. This only cools if the situation that caused it changes.`,
        actionLabel: 'Open the trade room',
        teamSection: null,
        frontOfficeSection: 'trade',
      });
      continue;
    }
    if (player.demandStage === 'press-leak' || pressBlocks >= 2) {
      items.push({
        id: `press-leak:${player.playerId}`,
        severity: 'danger',
        title: `Press leak brewing around ${player.displayName}`,
        detail: `His camp is talking${pressBlocks > 0 ? ` (${String(pressBlocks)} straight blocks)` : ''} — patience ${String(player.starPatience)}${mood === null ? '' : `, mood ${String(mood)}`}. Losing games will feed it.`,
        actionLabel: 'Open the trade room',
        teamSection: null,
        frontOfficeSection: 'trade',
      });
      continue;
    }
    if (!injured && shortBlocks >= SHORT_MINUTES_ESCALATING_BLOCKS && player.age <= 28) {
      const danger = shortBlocks >= SHORT_MINUTES_DANGER_BLOCKS || (mood !== null && mood < MOOD_FRACTURED_MAX);
      items.push({
        id: `short-minutes:${player.playerId}`,
        severity: danger ? 'danger' : 'warning',
        title: danger ? `${player.displayName}'s minutes are a problem` : `${player.displayName} is short on minutes`,
        detail: `He has come in well under his expected minutes for ${String(shortBlocks)} straight blocks${mood === null ? '' : ` — mood is down to ${String(mood)}`}. Young players remember this in July.`,
        actionLabel: 'Fix the rotation',
        teamSection: 'rotation',
        frontOfficeSection: null,
      });
      continue;
    }
    if ((player.demandStage === 'role-pushback' || player.demandStage === 'grumbling') && mood !== null && mood < MOOD_RESTLESS_MAX) {
      items.push({
        id: `restless:${player.playerId}`,
        severity: 'warning',
        title: `${player.displayName} is getting restless`,
        detail: `Mood ${String(mood)} and patience ${String(player.starPatience)} — not a demand yet, but the trajectory is wrong. Minutes, winning, or a straight conversation can still turn it.`,
        actionLabel: 'Open the rotation',
        teamSection: 'rotation',
        frontOfficeSection: null,
      });
    }
  }

  const losingSlots = store?.losingSlots[run.userTeamId] ?? 0;
  const spotlight = roster.filter((player) => player.tendencies.usageRate >= HIGH_USAGE_RATE && (player.persistedMood ?? 100) < 50);
  if (losingSlots >= LOSING_SLOTS_FRICTION && spotlight.length >= 2) {
    items.push({
      id: 'spotlight-friction',
      severity: 'warning',
      title: 'Locker-room friction',
      detail: `${spotlight.map((player) => player.displayName).join(' and ')} are competing for touches during a losing stretch (${String(losingSlots)} straight blocks under .400). Somebody's role needs naming.`,
      actionLabel: 'Open the rotation',
      teamSection: 'rotation',
      frontOfficeSection: null,
    });
  }

  const chemistry = store?.teamChemistry[run.userTeamId] ?? null;
  const hasPressure = items.some((item) => item.severity === 'danger' || item.severity === 'warning');
  const veteranAnchor = roster
    .filter((player) => player.age >= 30 && player.summaryRatings.overallRating >= 75 && (player.identity?.characterScore ?? 0) >= 60)
    .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)[0];
  if (hasPressure && veteranAnchor !== undefined && (chemistry === null || chemistry >= 55)) {
    items.push({
      id: 'stabilizing-presence',
      severity: 'positive',
      title: `${veteranAnchor.displayName} is holding the room together`,
      detail: `Veteran leadership is keeping chemistry ${chemistry === null ? 'steady' : `at ${String(Math.round(chemistry))}`} while the pressure builds elsewhere.`,
      actionLabel: null,
      teamSection: null,
      frontOfficeSection: null,
    });
  }

  // The calm report: when nothing is brewing and the room's recorded
  // chemistry (when the save keeps it) agrees, say so plainly instead of
  // leaving the player to guess whether silence means health or neglect.
  if (items.length === 0 && (chemistry === null || chemistry >= 55) && losingSlots < LOSING_SLOTS_FRICTION) {
    items.push({
      id: 'room-calm',
      severity: 'positive',
      title: 'The room is calm',
      detail:
        chemistry === null
          ? 'No minutes grievances, no leaks, no demands — the basketball is the only storyline right now.'
          : `Chemistry is holding at ${String(Math.round(chemistry))} with no minutes grievances or leaks — the basketball is the only storyline.`,
      actionLabel: null,
      teamSection: null,
      frontOfficeSection: null,
    });
  }

  return items.sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] || left.id.localeCompare(right.id));
}
