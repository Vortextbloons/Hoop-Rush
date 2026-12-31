import type { HotSeatPlayer } from '@hoop-rush/data-contracts';

export type LeaderScope = 'players' | 'teams' | 'games' | 'rookies' | 'sophomores' | 'records';

export type LeaderCategory =
  | 'points'
  | 'rebounds'
  | 'assists'
  | 'steals'
  | 'blocks'
  | 'threes'
  | 'fgPct'
  | 'tpPct'
  | 'ftPct'
  | 'efficiency'
  | 'impact'
  | 'oppPoints'
  | 'turnovers'
  | 'ladder'
  | 'leap'
  | 'seasonPoints'
  | 'seasonRebounds'
  | 'seasonAssists'
  | 'gamePoints'
  | 'gameRebounds'
  | 'gameAssists'
  | 'gameSteals'
  | 'gameBlocks'
  | 'gameThrees';

export type LeaderValueMode = 'per-game' | 'totals';

export interface LeaderCategoryMeta {
  readonly key: LeaderCategory;
  readonly label: string;
  readonly chipLabel: string;
  readonly perGameUnit: string;
  readonly totalsUnit: string | null;
  readonly percentage: boolean;
  readonly lowerIsBetter: boolean;
  readonly blurb: string;
}

export const LEADER_CATEGORY_META: Readonly<Record<LeaderCategory, LeaderCategoryMeta>> = {
  points: {
    key: 'points',
    label: 'Points',
    chipLabel: 'Points',
    perGameUnit: 'PPG',
    totalsUnit: 'PTS',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Scoring average across the regular season.',
  },
  rebounds: {
    key: 'rebounds',
    label: 'Rebounds',
    chipLabel: 'Rebounds',
    perGameUnit: 'RPG',
    totalsUnit: 'REB',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Total boards pulled down per game.',
  },
  assists: {
    key: 'assists',
    label: 'Assists',
    chipLabel: 'Assists',
    perGameUnit: 'APG',
    totalsUnit: 'AST',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Passing production per game.',
  },
  steals: {
    key: 'steals',
    label: 'Steals',
    chipLabel: 'Steals',
    perGameUnit: 'SPG',
    totalsUnit: 'STL',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Takeaways created per game.',
  },
  blocks: {
    key: 'blocks',
    label: 'Blocks',
    chipLabel: 'Blocks',
    perGameUnit: 'BPG',
    totalsUnit: 'BLK',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Shots rejected per game.',
  },
  threes: {
    key: 'threes',
    label: '3-Pointers',
    chipLabel: '3-Pointers',
    perGameUnit: '3PM/G',
    totalsUnit: '3PM',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Threes made per game.',
  },
  fgPct: {
    key: 'fgPct',
    label: 'Field Goal %',
    chipLabel: 'FG%',
    perGameUnit: 'FG%',
    totalsUnit: null,
    percentage: true,
    lowerIsBetter: false,
    blurb: 'Field-goal percentage with a minimum attempts qualifier.',
  },
  tpPct: {
    key: 'tpPct',
    label: '3-Point %',
    chipLabel: '3P%',
    perGameUnit: '3P%',
    totalsUnit: null,
    percentage: true,
    lowerIsBetter: false,
    blurb: 'Three-point percentage with a minimum attempts qualifier.',
  },
  ftPct: {
    key: 'ftPct',
    label: 'Free Throw %',
    chipLabel: 'FT%',
    perGameUnit: 'FT%',
    totalsUnit: null,
    percentage: true,
    lowerIsBetter: false,
    blurb: 'Free-throw percentage with a minimum attempts qualifier.',
  },
  efficiency: {
    key: 'efficiency',
    label: 'Efficiency',
    chipLabel: 'Efficiency',
    perGameUnit: 'EFF/G',
    totalsUnit: 'EFF',
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Points + rebounds + assists + steals + blocks, minus missed shots and turnovers.',
  },
  impact: {
    key: 'impact',
    label: 'Impact',
    chipLabel: 'Impact',
    perGameUnit: 'IMPACT',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb:
      'Points added or lost per 100 possessions versus an average rotation player (EPM · LEBRON · DARKO).',
  },
  oppPoints: {
    key: 'oppPoints',
    label: 'Points Allowed',
    chipLabel: 'Points allowed',
    perGameUnit: 'OPP PPG',
    totalsUnit: 'OPP PTS',
    percentage: false,
    lowerIsBetter: true,
    blurb: 'Fewest points allowed per game; lower is better.',
  },
  turnovers: {
    key: 'turnovers',
    label: 'Turnovers',
    chipLabel: 'Turnovers',
    perGameUnit: 'TO/G',
    totalsUnit: 'TO',
    percentage: false,
    lowerIsBetter: true,
    blurb: 'Fewest giveaways per game; lower is better.',
  },
  ladder: {
    key: 'ladder',
    label: 'Rookie ladder',
    chipLabel: 'Ladder',
    perGameUnit: 'LADDER',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb:
      'Composite rookie ladder score built from efficiency, scoring, playmaking, defense, and minutes.',
  },
  leap: {
    key: 'leap',
    label: 'Sophomore leap',
    chipLabel: 'Leap',
    perGameUnit: 'EFF Δ',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Year-over-year efficiency improvement per game against last season.',
  },
  seasonPoints: {
    key: 'seasonPoints',
    label: 'Single-season scoring',
    chipLabel: 'Season PPG',
    perGameUnit: 'PPG',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Best single-season scoring averages in franchise record-book history.',
  },
  seasonRebounds: {
    key: 'seasonRebounds',
    label: 'Single-season rebounds',
    chipLabel: 'Season RPG',
    perGameUnit: 'RPG',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Best single-season rebounding averages in franchise record-book history.',
  },
  seasonAssists: {
    key: 'seasonAssists',
    label: 'Single-season assists',
    chipLabel: 'Season APG',
    perGameUnit: 'APG',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Best single-season assist averages in franchise record-book history.',
  },
  gamePoints: {
    key: 'gamePoints',
    label: 'Single-game points',
    chipLabel: 'Game PTS',
    perGameUnit: 'PTS',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game scoring marks across recorded box scores.',
  },
  gameRebounds: {
    key: 'gameRebounds',
    label: 'Single-game rebounds',
    chipLabel: 'Game REB',
    perGameUnit: 'REB',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game rebound totals across recorded box scores.',
  },
  gameAssists: {
    key: 'gameAssists',
    label: 'Single-game assists',
    chipLabel: 'Game AST',
    perGameUnit: 'AST',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game assist totals across recorded box scores.',
  },
  gameSteals: {
    key: 'gameSteals',
    label: 'Single-game steals',
    chipLabel: 'Game STL',
    perGameUnit: 'STL',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game steal totals across recorded box scores.',
  },
  gameBlocks: {
    key: 'gameBlocks',
    label: 'Single-game blocks',
    chipLabel: 'Game BLK',
    perGameUnit: 'BLK',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Highest single-game block totals across recorded box scores.',
  },
  gameThrees: {
    key: 'gameThrees',
    label: 'Single-game 3-pointers',
    chipLabel: 'Game 3PM',
    perGameUnit: '3PM',
    totalsUnit: null,
    percentage: false,
    lowerIsBetter: false,
    blurb: 'Most threes made in a single recorded game.',
  },
};

const CLASS_STAT_CATEGORIES: readonly LeaderCategory[] = [
  'points',
  'rebounds',
  'assists',
  'steals',
  'blocks',
  'threes',
  'fgPct',
  'tpPct',
  'ftPct',
  'efficiency',
];

export const LEADER_CATEGORIES_BY_SCOPE: Readonly<Record<LeaderScope, readonly LeaderCategory[]>> =
  {
    players: [...CLASS_STAT_CATEGORIES, 'impact'],
    teams: [
      'points',
      'oppPoints',
      'rebounds',
      'assists',
      'steals',
      'blocks',
      'threes',
      'fgPct',
      'tpPct',
      'ftPct',
      'turnovers',
      'efficiency',
    ],
    games: ['points', 'rebounds', 'assists', 'steals', 'blocks', 'threes'],
    rookies: ['ladder', ...CLASS_STAT_CATEGORIES],
    sophomores: ['leap', ...CLASS_STAT_CATEGORIES],
    records: [
      'seasonPoints',
      'seasonRebounds',
      'seasonAssists',
      'gamePoints',
      'gameRebounds',
      'gameAssists',
      'gameSteals',
      'gameBlocks',
      'gameThrees',
    ],
  };

export interface LeaderBoardEntry {
  readonly key: string;
  readonly rank: number;
  readonly primaryId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly teamName: string;
  readonly gamesPlayed: number | null;
  readonly detail: string;
  readonly value: number;
  readonly displayValue: string;
  readonly barPercent: number;
  readonly isUserTeam: boolean;
  readonly player: HotSeatPlayer | null;
}

export interface LeaderBoardView {
  readonly scope: LeaderScope;
  readonly category: LeaderCategory;
  readonly mode: LeaderValueMode;
  readonly entries: readonly LeaderBoardEntry[];
  readonly userBest: LeaderBoardEntry | null;
  readonly note: string;
  readonly emptyMessage: string | null;
  readonly totalCount: number;
}

export interface ArchiveLeaderRow {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamName: string;
  readonly value: number;
  readonly displayValue: string;
}

export interface ArchiveLeaderGroup {
  readonly category: 'points' | 'rebounds' | 'assists';
  readonly label: string;
  readonly unit: string;
  readonly leaders: readonly ArchiveLeaderRow[];
}
