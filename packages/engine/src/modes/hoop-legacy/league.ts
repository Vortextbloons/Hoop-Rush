import { HOOP_LEGACY_SEASON_FIXTURE_COUNT, type Seed } from '@hoop-rush/data-contracts';
import { NBA_LEAGUE_RULES } from '../../league/nba.ts';
import {
  buildLeagueSchedule,
  validateLeagueField,
  validateLeagueSchedule,
  type LeagueFieldTeam,
  type LeagueScheduleEntry,
} from '../../league/schedule.ts';

export type HoopLegacyLeagueField = LeagueFieldTeam;

const HOOP_LEGACY_LEAGUE_RULES = {
  ...NBA_LEAGUE_RULES,
  label: 'hoop legacy',
  gameIdOf: (slot: number, homeTeamId: string, awayTeamId: string): string =>
    `hll-${String(slot).padStart(2, '0')}-${homeTeamId}-${awayTeamId}`,
};

/** Number of games in one simultaneous regular-season slate. */
export const HOOP_LEGACY_GAMES_PER_SLATE = NBA_LEAGUE_RULES.teamCount / 2;

/**
 * The shared schedule's entries are emitted slot by slot. Persisted Hoop Legacy
 * fixtures keep their global array order, so this recovers the source slate
 * without changing fixture ids or the saved fixture row shape.
 */
export function hoopLegacyScheduleSlotForOrder(scheduleOrder: number): number {
  if (
    !Number.isSafeInteger(scheduleOrder) ||
    scheduleOrder < 0 ||
    scheduleOrder >= HOOP_LEGACY_SEASON_FIXTURE_COUNT
  ) {
    throw new Error('hoop legacy: schedule order is outside the regular season');
  }
  return Math.floor(scheduleOrder / HOOP_LEGACY_GAMES_PER_SLATE) + 1;
}

export interface HoopLegacyLeagueSchedule {
  readonly teams: readonly HoopLegacyLeagueField[];
  readonly games: readonly LeagueScheduleEntry[];
}

export function validateHoopLegacyLeagueField(field: readonly HoopLegacyLeagueField[]): void {
  validateLeagueField(field, HOOP_LEGACY_LEAGUE_RULES);
}

/** Builds the shared 30-team, 82-game NBA schedule for a universe's active field. */
export function buildHoopLegacyLeagueSchedule(input: {
  readonly runSeed: Seed;
  readonly field: readonly HoopLegacyLeagueField[];
}): HoopLegacyLeagueSchedule {
  return buildLeagueSchedule({ ...input, rules: HOOP_LEGACY_LEAGUE_RULES });
}

export function validateHoopLegacyLeagueSchedule(
  games: readonly LeagueScheduleEntry[],
  field: readonly HoopLegacyLeagueField[],
): string[] {
  return validateLeagueSchedule(games, field, HOOP_LEGACY_LEAGUE_RULES);
}
