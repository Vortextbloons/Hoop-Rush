export const NBA_TEAM_COUNT = 30;
export const NBA_CONFERENCE_SIZE = 15;
export const NBA_CONFERENCE_PLAYOFF_TEAMS = 8;
export const NBA_REGULAR_SEASON_GAMES_PER_TEAM = 82;
export const NBA_PLAYOFF_ROUNDS = 4;
export const NBA_PLAYOFF_SERIES_WINS = 4;
export const NBA_PLAYOFF_TEAM_COUNT = 16;
export const NBA_PLAYOFF_SERIES_MAX_GAMES = NBA_PLAYOFF_SERIES_WINS * 2 - 1;
export const NBA_PLAYOFF_ROUND_NAMES = [
  'First round',
  'Quarterfinals',
  'Semifinals',
  'Finals',
] as const;
export const NBA_CONFERENCE_PLAYOFF_ROUND_NAMES = [
  'First round',
  'Conference semifinals',
  'Conference finals',
  'NBA Finals',
] as const;
