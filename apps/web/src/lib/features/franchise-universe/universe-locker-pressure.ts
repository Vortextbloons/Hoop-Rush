import type { UniverseState } from '@hoop-rush/data-contracts';
import { universityMentorshipForRoster } from '@hoop-rush/engine';
import { promiseTrackerForRun } from './universe-promise-tracker.ts';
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
  /** Player this item is about, when the surface can act on them directly. */
  readonly playerId?: string | null;
  /** One-click minutes target offered alongside the item (promise/request fixes). */
  readonly raiseMinutesTo?: number | null;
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

  // --- Requests before demands, promise risks, rotation battles ---
  // The middle ground between contentment and a press leak: a young
  // player producing in buried minutes asks for a bigger role before he
  // makes demands. One click raises his target minutes toward the ask.
  const statsOf = (playerId: string) => run.season.playerStats.find((row) => row.playerId === playerId) ?? null;
  const hasItemFor = (playerId: string): boolean => items.some((item) => item.id.endsWith(`:${playerId}`));

  for (const row of promiseTrackerForRun(run)) {
    if (row.status !== 'at-risk' && row.status !== 'falling-behind') continue;
    items.push({
      id: `promise-risk:${row.playerId}`,
      severity: row.status === 'falling-behind' ? 'danger' : 'warning',
      title: `${row.playerName}'s role promise is ${row.status === 'falling-behind' ? 'falling behind' : 'at risk'}`,
      detail: `Promised the ${row.role} role at ${String(row.promisedMinutes)} MPG through ${row.expiresSeasonYear === null ? 'this window' : String(row.expiresSeasonYear)} — actual ${row.actualMinutes?.toFixed(1) ?? '—'} MPG over ${String(row.gamesPlayed)} games. Restore the minutes or the room hears about it.`,
      actionLabel: `Restore ${String(row.promisedMinutes)} MPG`,
      teamSection: 'rotation',
      frontOfficeSection: null,
      playerId: row.playerId,
      raiseMinutesTo: row.promisedMinutes,
    });
  }

  for (const player of roster) {
    const injuredNow = (health[player.playerId]?.injuryGamesRemaining ?? 0) > 0;
    if (injuredNow || hasItemFor(player.playerId)) continue;
    const row = statsOf(player.playerId);
    if (row === null || row.gamesPlayed < 10) continue;
    const mpg = row.seconds / 60 / row.gamesPlayed;
    const ppg = row.points / row.gamesPlayed;
    const benchHeavy = row.starts < row.gamesPlayed * 0.5;
    if (player.age <= 24 && ppg >= 13 && mpg < 22) {
      const target = Math.min(30, Math.round(mpg) + 8);
      items.push({
        id: `role-request:${player.playerId}`,
        severity: 'warning',
        title: `Agent request: ${player.displayName} wants a bigger role`,
        detail: `Averaging ${ppg.toFixed(1)} PPG in just ${mpg.toFixed(1)} MPG at age ${String(player.age)} — his camp is asking for a real opportunity before it becomes a problem.`,
        actionLabel: `Raise to ${String(target)} MPG`,
        teamSection: 'rotation',
        frontOfficeSection: null,
        playerId: player.playerId,
        raiseMinutesTo: target,
      });
      continue;
    }
    if (benchHeavy && player.age <= 28 && ppg >= 14 && mpg < 24) {
      const target = Math.min(30, Math.round(mpg) + 6);
      items.push({
        id: `earning-minutes:${player.playerId}`,
        severity: 'positive',
        title: `${player.displayName} is earning more minutes`,
        detail: `${ppg.toFixed(1)} PPG off the bench in ${mpg.toFixed(1)} MPG — production says the rotation battle is his to lose.`,
        actionLabel: `Raise to ${String(target)} MPG`,
        teamSection: 'rotation',
        frontOfficeSection: null,
        playerId: player.playerId,
        raiseMinutesTo: target,
      });
    }
  }

  // Mentorship made visible: a veteran actually lifting a young player's
  // development environment (engine rule) is a roster-building reason to
  // keep him, and the room should say so.
  const mentor = [...roster]
    .filter((player) => player.age >= 32 && player.summaryRatings.overallRating >= 72)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
  if (mentor !== undefined) {
    const mentees = roster.filter(
      (player) =>
        player.playerId !== mentor.playerId &&
        player.age <= 23 &&
        player.positions.playable.some((pos) => mentor.positions.playable.includes(pos)) &&
        universityMentorshipForRoster(roster, player) !== 'none',
    );
    const [firstMentee] = mentees;
    if (firstMentee !== undefined) {
      items.push({
        id: `mentorship:${mentor.playerId}`,
        severity: 'positive',
        title: `${mentor.displayName} is bringing the kids along`,
        detail: `His presence lifts the development environment for ${firstMentee.displayName}${mentees.length > 1 ? ` and ${String(mentees.length - 1)} more` : ''} — the kind of value that never shows in his own line.`,
        actionLabel: null,
        teamSection: null,
        frontOfficeSection: null,
        playerId: mentor.playerId,
        raiseMinutesTo: null,
      });
    }
  }

  // Injuries create opportunities: name the next man up while the starter
  // is out, instead of leaving the hole abstract.
  const majorOut = [...roster]
    .filter((player) => (health[player.playerId]?.injuryGamesRemaining ?? 0) >= 12)
    .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
  if (majorOut !== undefined) {
    const replacement = roster
      .filter(
        (player) =>
          player.playerId !== majorOut.playerId &&
          (health[player.playerId]?.injuryGamesRemaining ?? 0) === 0 &&
          player.positions.playable.includes(majorOut.positions.primary),
      )
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)[0];
    if (replacement !== undefined) {
      items.push({
        id: `next-man-up:${majorOut.playerId}`,
        severity: 'note',
        title: `Next man up: ${replacement.displayName}`,
        detail: `${majorOut.displayName} is out ~${String(health[majorOut.playerId]?.injuryGamesRemaining ?? 0)} games. ${replacement.displayName} (${String(Math.round(replacement.summaryRatings.overallRating))} OVR) is the cleanest cover at his spot — his minutes are the opportunity.`,
        actionLabel: 'Open the rotation',
        teamSection: 'rotation',
        frontOfficeSection: null,
        playerId: replacement.playerId,
        raiseMinutesTo: null,
      });
    }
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
