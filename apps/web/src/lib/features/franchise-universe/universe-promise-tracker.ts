import type { UniverseRoleExpectation, UniverseRolePromise, UniverseState } from '@hoop-rush/data-contracts';
import { ROLE_PROMISE_TEMPLATES } from '@hoop-rush/engine';

/**
 * Role-promise tracking for the rotation-facing surfaces: what was
 * promised (role/minutes, and the seasons it covers), what the player is
 * actually getting this season, and whether the commitment is on track.
 * Mirrors the engine morale verdict thresholds (judged only after a real
 * opportunity sample; lapsed promises are concluded, not broken).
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

export function promisedMinutesOf(promise: UniverseRolePromise): number {
  return promise.minutes ?? ROLE_PROMISE_TEMPLATES[promise.role].projectedMinutes;
}

export function isPromiseLapsed(run: UniverseState, promise: UniverseRolePromise): boolean {
  return promise.expiresSeasonYear !== undefined && run.seasonYear > promise.expiresSeasonYear;
}

function statusFor(actual: number | null, promised: number, gamesPlayed: number): PromiseTrackerStatus {
  if (actual === null) return 'pending';
  if (gamesPlayed < 8) return 'pending';
  const gap = promised - actual;
  if (gap <= 2) return 'on-track';
  if (gap <= 5) return 'at-risk';
  return 'falling-behind';
}

export function promiseTrackerForRun(run: UniverseState): PromiseTrackerRow[] {
  const promises = run.rolePromises ?? {};
  const rows: PromiseTrackerRow[] = [];
  for (const [playerId, promise] of Object.entries(promises)) {
    if (String(promise.teamId) !== String(run.userTeamId)) continue;
    const player = run.players.find((entry) => entry.playerId === playerId);
    if (player === undefined) continue;
    const lapsed = isPromiseLapsed(run, promise);
    const stats = run.season.playerStats.find((row) => row.playerId === playerId) ?? null;
    const gamesPlayed = stats?.gamesPlayed ?? 0;
    const actual = stats !== null && gamesPlayed > 0 ? stats.seconds / 60 / gamesPlayed : null;
    const promised = promisedMinutesOf(promise);
    rows.push({
      playerId,
      playerName: player.displayName,
      role: promise.role,
      promisedMinutes: promised,
      actualMinutes: actual === null ? null : Math.round(actual * 10) / 10,
      gamesPlayed,
      status: lapsed ? 'concluding' : statusFor(actual, promised, gamesPlayed),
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
