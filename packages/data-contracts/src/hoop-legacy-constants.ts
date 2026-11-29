import { NBA_REGULAR_SEASON_GAMES_PER_TEAM, NBA_TEAM_COUNT } from './nba-league-format.ts';

export const HOOP_LEGACY_SEASON_FIXTURE_COUNT =
  (NBA_TEAM_COUNT * NBA_REGULAR_SEASON_GAMES_PER_TEAM) / 2;
export const HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM = 20;
export const HOOP_LEGACY_CONTRACT_MAX_YEARS = 10;

/**
 * V1 uses the NBA's two-round, 30-team draft: 60 selections. The class is
 * deliberately larger so a genuine undrafted outcome exists for the controlled
 * prospect and the league still has undrafted players.
 */
export const HOOP_LEGACY_DRAFT_CLASS_SIZE = 75;
