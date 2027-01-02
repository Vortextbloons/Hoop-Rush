import type { UniverseRoleExpectation, UniverseRolePromise, UniverseState } from '@hoop-rush/data-contracts';
import { ROLE_PROMISE_TEMPLATES } from '@hoop-rush/engine';
import { moraleBoardOf } from './universe-snapshot-cache.ts';

/**
 * Role-promise tracking for the rotation-facing surfaces. Status comes
 * from the morale engine's own promise assessment (opportunity games,
 * healthy scratches, injury absences, role fulfillment) — the tracker
 * never re-derives a second verdict with different thresholds.
 */

export type PromiseTrackerStatus = 'on-track' | 'at-risk' | 'falling-behind' | 'pending' | 'concluding';

export interface PromiseTrackerRow {
  readonly playerId: string;
  readonly playerName: string;
  readonly role: UniverseRoleExpectation;
  readonly promisedMinutes: number;
  readonly actualMinutes: number | null;
  readonly gamesPlayed: number;
  readonly status: PromiseTrackerStatus;
  readonly overrideText: string;
  readonly expiresSeasonYear: number | null;
}

function promisedMinutesOf(promise: UniverseRolePromise): number {
  return promise.minutes ?? ROLE_PROMISE_TEMPLATES[promise.role].projectedMinutes;
}

function isPromiseLapsed(run: UniverseState, promise: UniverseRolePromise): boolean {
  return promise.expiresSeasonYear !== undefined && run.seasonYear > promise.expiresSeasonYear;
}

export function promiseTrackerForRun(run: UniverseState): PromiseTrackerRow[] {
  const promises = run.rolePromises ?? {};
  const assessments = new Map(moraleBoardOf(run, run.userTeamId).players.map((assessment) => [assessment.playerId, assessment]));
  const rows: PromiseTrackerRow[] = [];
  for (const [playerId, promise] of Object.entries(promises)) {
    if (String(promise.teamId) !== String(run.userTeamId)) continue;
    const player = run.players.find((entry) => entry.playerId === playerId);
    if (player === undefined) continue;
    const lapsed = isPromiseLapsed(run, promise);
    const assessment = assessments.get(playerId) ?? null;
    const stats = run.season.playerStats.find((row) => row.playerId === playerId) ?? null;
    const gamesPlayed = stats?.gamesPlayed ?? 0;
    const promised = assessment?.promisedMinutes ?? promisedMinutesOf(promise);
    let status: PromiseTrackerStatus = 'pending';
    if (lapsed) status = 'concluding';
    else if (assessment?.promiseStatus === 'kept') status = 'on-track';
    else if (assessment?.promiseStatus === 'broken') {
      status = assessment.minutesRatio < 0.75 ? 'falling-behind' : 'at-risk';
    }
    rows.push({
      playerId,
      playerName: player.displayName,
      role: promise.role,
      promisedMinutes: promised,
      actualMinutes:
        assessment === null ? null : assessment.minutesSource === 'actual' ? Math.round(assessment.actualMinutes * 10) / 10 : null,
      gamesPlayed,
      status,
      overrideText: lapsed
        ? 'Window closed — commitment concluded, outcome kept in career history.'
        : promise.expiresSeasonYear === undefined
          ? 'Open commitment'
          : `Covers through ${String(promise.expiresSeasonYear)}`,
      expiresSeasonYear: promise.expiresSeasonYear ?? null,
    });
  }
  return rows.sort((left, right) => {
    const rank = (row: PromiseTrackerRow): number =>
      row.status === 'falling-behind'
        ? 0
        : row.status === 'at-risk'
          ? 1
          : row.status === 'pending'
            ? 2
            : row.status === 'concluding'
              ? 3
              : 4;
    return rank(left) - rank(right) || left.playerName.localeCompare(right.playerName);
  });
}

/** Compact badge text for minutes-board rows: `{{32m promised}}` style status. */
export function promiseBadgeForRow(row: PromiseTrackerRow): { readonly label: string; readonly kind: 'warn' | 'accent' | 'muted' } {
  if (row.status === 'concluding') return { label: 'Promise done', kind: 'muted' };
  if (row.status === 'falling-behind') return { label: `Promise ${String(row.promisedMinutes)}m · behind`, kind: 'warn' };
  if (row.status === 'at-risk') return { label: `Promise ${String(row.promisedMinutes)}m · slipping`, kind: 'warn' };
  if (row.status === 'on-track') return { label: `Promise ${String(row.promisedMinutes)}m · kept pace`, kind: 'accent' };
  return { label: `Promise ${String(row.promisedMinutes)}m`, kind: 'muted' };
}
