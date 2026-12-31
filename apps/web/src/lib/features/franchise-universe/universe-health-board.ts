import type {
  HotSeatInjurySeverity,
  HotSeatPlayer,
  HotSeatPlayerHealth,
  HotSeatState,
  HotSeatTrainingStaffQuality,
} from '@hoop-rush/data-contracts';
import {
  hotSeatDurabilityProfile,
  hotSeatHealthSettingsOf,
  hotSeatInjurySeverityFromGames,
  hotSeatInjurySeverityOf,
  hotSeatLoadProfileFor,
  hotSeatTrainingProfileOf,
} from '@hoop-rush/engine';
import {
  durabilityHistoryLabel,
  healthStatusLabel,
  healthStatusOf,
  type HealthStatus,
} from './universe-health-presentation.js';
import { userRosterOf, userTeamOf } from './universe-presentation.js';

export type MeterTone = 'positive' | 'warning' | 'negative';

export interface HealthBoardRow {
  readonly player: HotSeatPlayer;
  readonly health: HotSeatPlayerHealth | null;
  readonly status: HealthStatus;
  readonly severity: HotSeatInjurySeverity | null;
  readonly durabilityRating: number;
  readonly durabilityBase: number;
  readonly historyTier: string;
  readonly historyNote: string | null;
  readonly fatigue: number;
  readonly loadRisk: number;
  readonly acuteMinutes: number;
}

export interface HealthSummaryEntry {
  readonly status: HealthStatus;
  readonly label: string;
  readonly count: number;
}

export function fatigueTone(fatigue: number): MeterTone {
  if (fatigue >= 70) return 'negative';
  if (fatigue >= 45) return 'warning';
  return 'positive';
}

export function riskScaleLabel(scale: number): string {
  return `${scale.toFixed(2)}×`;
}

export function durabilityRecordLabel(
  row: Pick<HealthBoardRow, 'historyTier' | 'historyNote'>,
): string {
  const label = durabilityHistoryLabel(row.historyTier);
  if (row.historyNote === null || row.historyNote === '' || row.historyNote === label) {
    return label;
  }
  return `${label} · ${row.historyNote}`;
}

export function returningConditionLabel(health: HotSeatPlayerHealth): string {
  const rust = Math.round(health.returnRust ?? 0);
  const limit = health.minutesLimit ?? 0;
  const games = health.returnGamesRemaining ?? 0;
  return `Return rust ${String(rust)} · ${String(limit)}m limit · ${String(games)}G left`;
}

export function staffCardProfile(quality: HotSeatTrainingStaffQuality) {
  return hotSeatTrainingProfileOf({
    coaching: { trainingIntensity: 'standard' },
    healthSettings: { injuryFrequency: 100, trainingStaffQuality: quality },
  });
}

export function severityOfInjuryEvent(event: {
  readonly severity?: HotSeatInjurySeverity | undefined;
  readonly seasonEnding?: boolean | undefined;
  readonly gamesOut: number;
}): HotSeatInjurySeverity {
  if (event.severity !== undefined) return event.severity;
  if (event.seasonEnding === true) return 'season-ending';
  return hotSeatInjurySeverityFromGames(event.gamesOut);
}

export function healthReferenceDayOf(run: HotSeatState): number {
  let latest = 0;
  for (const game of run.season.games) latest = Math.max(latest, game.dayOffset);
  return latest + 3;
}

export function buildHealthBoardRows(
  roster: readonly HotSeatPlayer[],
  healthPlayers: Readonly<Record<string, HotSeatPlayerHealth>>,
  referenceDay: number,
): HealthBoardRow[] {
  const statusRank: Record<HealthStatus, number> = {
    out: 0,
    resting: 1,
    returning: 2,
    'load-watch': 3,
    available: 4,
  };
  const list = roster.map((player): HealthBoardRow => {
    const health = healthPlayers[player.playerId] ?? null;
    const durability = hotSeatDurabilityProfile(player);
    const load = hotSeatLoadProfileFor(player, health ?? undefined, referenceDay);
    const severity = health === null ? null : hotSeatInjurySeverityOf(health);
    return {
      player,
      health,
      status: healthStatusOf(health),
      severity,
      durabilityRating: durability.effectiveRating,
      durabilityBase: durability.baseRating,
      historyTier: durability.historyTier,
      historyNote: durability.historyNote,
      fatigue: health?.fatigue ?? 0,
      loadRisk: load.riskMultiplier,
      acuteMinutes: load.acuteMinutes,
    };
  });
  return list.sort(
    (left, right) =>
      statusRank[left.status] - statusRank[right.status] ||
      right.fatigue - left.fatigue ||
      left.player.displayName.localeCompare(right.player.displayName),
  );
}

export function summarizeHealthBoard(rows: readonly HealthBoardRow[]): HealthSummaryEntry[] {
  const counts: Record<HealthStatus, number> = {
    out: 0,
    resting: 0,
    returning: 0,
    'load-watch': 0,
    available: 0,
  };
  for (const row of rows) counts[row.status] += 1;
  const order: readonly HealthStatus[] = ['out', 'resting', 'returning', 'load-watch', 'available'];
  return order
    .filter((status) => counts[status] > 0)
    .map((status) => ({
      status,
      label: healthStatusLabel(status),
      count: counts[status],
    }));
}

export function recentUserInjuriesOf(run: HotSeatState, limit = 5) {
  return [...run.injuryEvents]
    .filter((event) => event.teamId === run.userTeamId)
    .reverse()
    .slice(0, limit);
}

export function buildHotSeatHealthBoardModel(run: HotSeatState) {
  const team = userTeamOf(run);
  const roster = userRosterOf(run);
  const teamHealth = run.season.health[run.userTeamId];
  const healthPlayers = teamHealth?.players ?? {};
  const savedSettings = hotSeatHealthSettingsOf(run);
  const staffSnapshot = run.franchiseSystems?.staff;
  const staffControlled = staffSnapshot !== undefined;
  const userStaffTeam = staffSnapshot?.teams.find((entry) => entry.teamId === run.userTeamId);
  const performanceStaff = userStaffTeam?.staff['performance-staff'] ?? null;
  const referenceDay = healthReferenceDayOf(run);
  const rows = buildHealthBoardRows(roster, healthPlayers, referenceDay);
  const statusSummary = summarizeHealthBoard(rows);
  const recentInjuries = recentUserInjuriesOf(run);

  return {
    team,
    roster,
    teamHealth,
    healthPlayers,
    savedSettings,
    staffSnapshot,
    staffControlled,
    userStaffTeam,
    performanceStaff,
    referenceDay,
    rows,
    statusSummary,
    recentInjuries,
  };
}
