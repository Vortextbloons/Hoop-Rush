import type {
  UniverseInjurySeverity,
  UniversePlayer,
  UniversePlayerHealth,
  UniverseState,
  UniverseTrainingStaffQuality,
} from '@hoop-rush/data-contracts';
import {
  universeDurabilityProfile,
  universeHealthSettingsOf,
  universeInjurySeverityFromGames,
  universeInjurySeverityOf,
  universeLoadProfileFor,
  universeTrainingProfileOf,
} from '@hoop-rush/engine';
import { durabilityHistoryLabel, healthStatusLabel, healthStatusOf, type HealthStatus } from './universe-health-presentation.js';
import { buildUniverseCalendar } from './universe-calendar.ts';
import { userRosterOf, userTeamOf } from './universe-presentation.js';

export type MeterTone = 'positive' | 'warning' | 'negative';

export interface HealthBoardRow {
  readonly player: UniversePlayer;
  readonly health: UniversePlayerHealth | null;
  readonly status: HealthStatus;
  readonly severity: UniverseInjurySeverity | null;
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

export function durabilityRecordLabel(row: Pick<HealthBoardRow, 'historyTier' | 'historyNote'>): string {
  const label = durabilityHistoryLabel(row.historyTier);
  if (row.historyNote === null || row.historyNote === '' || row.historyNote === label) {
    return label;
  }
  return `${label} · ${row.historyNote}`;
}

export function returningConditionLabel(health: UniversePlayerHealth): string {
  const rust = Math.round(health.returnRust ?? 0);
  const limit = health.minutesLimit ?? 0;
  const games = health.returnGamesRemaining ?? 0;
  return `Return rust ${String(rust)} · ${String(limit)}m limit · ${String(games)}G left`;
}

export function staffCardProfile(quality: UniverseTrainingStaffQuality) {
  return universeTrainingProfileOf({
    coaching: { trainingIntensity: 'standard' },
    healthSettings: { injuryFrequency: 100, trainingStaffQuality: quality },
  });
}

export function severityOfInjuryEvent(event: {
  readonly severity?: UniverseInjurySeverity | undefined;
  readonly seasonEnding?: boolean | undefined;
  readonly gamesOut: number;
}): UniverseInjurySeverity {
  if (event.severity !== undefined) return event.severity;
  if (event.seasonEnding === true) return 'season-ending';
  return universeInjurySeverityFromGames(event.gamesOut);
}

function healthReferenceDayOf(run: UniverseState): number {
  let latest = 0;
  for (const game of run.season.games) latest = Math.max(latest, game.dayOffset);
  return latest + 3;
}

function buildHealthBoardRows(
  roster: readonly UniversePlayer[],
  healthPlayers: Readonly<Record<string, UniversePlayerHealth>>,
  referenceDay: number,
): HealthBoardRow[] {
  const statusRank: Record<HealthStatus, number> = { out: 0, resting: 1, returning: 2, 'load-watch': 3, available: 4 };
  const list = roster.map((player): HealthBoardRow => {
    const health = healthPlayers[player.playerId] ?? null;
    const durability = universeDurabilityProfile(player);
    const load = universeLoadProfileFor(player, health ?? undefined, referenceDay);
    const severity = health === null ? null : universeInjurySeverityOf(health);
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

function summarizeHealthBoard(rows: readonly HealthBoardRow[]): HealthSummaryEntry[] {
  const counts: Record<HealthStatus, number> = { out: 0, resting: 0, returning: 0, 'load-watch': 0, available: 0 };
  for (const row of rows) counts[row.status] += 1;
  const order: readonly HealthStatus[] = ['out', 'resting', 'returning', 'load-watch', 'available'];
  return order
    .filter((status) => counts[status] > 0)
    .map((status) => ({ status, label: healthStatusLabel(status), count: counts[status] }));
}

export interface RestDecision {
  readonly playerId: string;
  readonly displayName: string;
  readonly fatigue: number;
  readonly loadRisk: number;
  readonly nextGameLabel: string;
  readonly gamesInWindow: number;
  readonly headline: string;
  readonly detail: string;
}

/** Fatigue at/above this line is in the red zone of the medical chart. */
const REST_DECISION_FATIGUE_MIN = 68;
/** Only a rotation pillar's rest spot is a real decision, not a footnote. */
const REST_DECISION_OVERALL_MIN = 75;
/** Schedule density that turns tired into risky: three games inside four days. */
const REST_DECISION_WINDOW_DAYS = 4;

/**
 * The one rest call worth making loudly: a load-bearing player whose
 * fatigue is justified by the chart and whose upcoming schedule is about
 * to ask for even more. Pure presenter over the health board and the
 * seeded fixture list — resting itself stays the existing manual command.
 */
export function restDecisionForRun(run: UniverseState): RestDecision | null {
  const model = buildUniverseHealthBoardModel(run);
  const calendar = buildUniverseCalendar(run);
  const upcoming = calendar.games.filter((game) => game.playedGame === null);
  const next = upcoming[0];
  if (next === undefined) return null;
  const gamesInWindow = upcoming.filter((game) => game.dayOffset <= next.dayOffset + REST_DECISION_WINDOW_DAYS);
  if (gamesInWindow.length < 2) return null;

  const candidate = model.rows
    .filter(
      (row) =>
        (row.status === 'available' || row.status === 'load-watch') &&
        row.fatigue >= REST_DECISION_FATIGUE_MIN &&
        (row.fatigue >= 78 || row.loadRisk >= 1.25) &&
        row.player.summaryRatings.overallRating >= REST_DECISION_OVERALL_MIN,
    )
    .sort((left, right) => right.fatigue - left.fatigue || right.loadRisk - left.loadRisk)[0];
  if (candidate === undefined) return null;

  const nextGameLabel = `${next.isHome ? 'vs' : '@'} ${next.opponentDisplayName} · G${String(next.slot)}`;
  return {
    playerId: candidate.player.playerId,
    displayName: candidate.player.displayName,
    fatigue: Math.round(candidate.fatigue),
    loadRisk: candidate.loadRisk,
    nextGameLabel,
    gamesInWindow: gamesInWindow.length,
    headline: `Rest ${candidate.player.displayName} tonight?`,
    detail: `${candidate.player.displayName} is at ${String(Math.round(candidate.fatigue))} fatigue with ${String(gamesInWindow.length)} games in the next ${String(REST_DECISION_WINDOW_DAYS)} days (next: ${nextGameLabel}). One night off now beats a soft-tissue absence later.`,
  };
}

function recentUserInjuriesOf(run: UniverseState, limit = 5) {
  return [...run.injuryEvents]
    .filter((event) => event.teamId === run.userTeamId)
    .reverse()
    .slice(0, limit);
}

export function buildUniverseHealthBoardModel(run: UniverseState) {
  const team = userTeamOf(run);
  const roster = userRosterOf(run);
  const teamHealth = run.season.health[run.userTeamId];
  const healthPlayers = teamHealth?.players ?? {};
  const savedSettings = universeHealthSettingsOf(run);
  const staffSnapshot = run.franchiseSystems?.staff;
  const staffControlled = staffSnapshot !== undefined;
  const userStaffTeam = staffSnapshot?.teams.find((entry) => entry.teamId === run.userTeamId);
  const performanceStaff = userStaffTeam?.staff['performance-staff'] ?? null;
  const referenceDay = healthReferenceDayOf(run);
  const rows = buildHealthBoardRows(roster, healthPlayers, referenceDay);
  const statusSummary = summarizeHealthBoard(rows);
  const recentInjuries = recentUserInjuriesOf(run);
  // Triage partition for the Training Room header, in the same single pass
  // the summary counts use: out, limited (resting/returning/load-watch), available.
  const outRows: HealthBoardRow[] = [];
  const limitedRows: HealthBoardRow[] = [];
  let availableCount = 0;
  for (const row of rows) {
    if (row.status === 'out') outRows.push(row);
    else if (row.status === 'available') availableCount += 1;
    else limitedRows.push(row);
  }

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
    outRows,
    limitedRows,
    availableCount,
  };
}
