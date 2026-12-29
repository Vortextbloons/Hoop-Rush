import {
  REWRITE_SYSTEMS,
  type RewriteCatalog,
  type RewriteCoaching,
  type RewriteEmphasis,
  type RewriteFidelityGrade,
  type RewriteFocus,
  type RewriteGameResult,
  type RewritePlayoffFinish,
  type RewritePlayer,
  type RewriteRunState,
  type RewriteScenario,
  type RewriteTeam,
  type RewriteTier,
} from '@hoop-rush/data-contracts';
import {
  computeRewriteMinutePlan,
  rewriteAwards,
  rewriteFidelity,
  rewriteGameplanPreview,
  rewriteLeaderboards,
  rewriteNextUserFixture,
  rewriteRealVsSim,
  rewriteStandings,
  rewriteStoryMoments,
  rewriteTeamStats,
} from '@hoop-rush/engine';

export {
  buildRewriteSchedule,
  computeRewriteMinutePlan,
  rewriteAwards,
  rewriteFidelity,
  rewriteGameplanPreview,
  rewriteHistoryTracker,
  rewriteLeaderboards,
  rewriteNextUserFixture,
  rewriteRealVsSim,
  rewriteStandings,
  rewriteStoryMoments,
  rewriteTeamStats,
} from '@hoop-rush/engine';

export type { RewriteScheduleGame } from '@hoop-rush/engine';

/** Convert a Rewrite season key ("1995-96") + dayOffset (0..250+) into an authentic NBA calendar date. */
export function rewriteCalendarDate(seasonKey: string, dayOffset: number): Date {
  const startYear = Number.parseInt(seasonKey.split('-')[0] ?? '2024', 10) || 2024;
  // Opening night falls around October 24 of the season start year.
  const date = new Date(Date.UTC(startYear, 9, 24));
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return date;
}

export function formatRewriteShortDate(seasonKey: string, dayOffset: number): string {
  const date = rewriteCalendarDate(seasonKey, dayOffset);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[date.getUTCMonth()] ?? 'Oct'} ${date.getUTCDate()}`;
}

export function formatRewriteMonthYear(seasonKey: string, dayOffset: number): string {
  const date = rewriteCalendarDate(seasonKey, dayOffset);
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return `${months[date.getUTCMonth()] ?? 'October'} ${date.getUTCFullYear()}`;
}

export function rewriteMonthKey(seasonKey: string, dayOffset: number): string {
  const date = rewriteCalendarDate(seasonKey, dayOffset);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function overallTone(ovr: number): 'elite' | 'star' | 'solid' | 'role' {
  if (ovr >= 90) return 'elite';
  if (ovr >= 82) return 'star';
  if (ovr >= 74) return 'solid';
  return 'role';
}

export function overallRingColor(ovr: number): string {
  if (ovr >= 90) return '#d4f536';
  if (ovr >= 82) return '#4ade80';
  if (ovr >= 74) return '#f5b82e';
  return '#94a3b8';
}

export type RewriteAwardBoard = ReturnType<typeof rewriteAwards>['awards'][number];
export type RewriteLeaderboard = ReturnType<typeof rewriteLeaderboards>[number];
export type RewriteStandingsTable = ReturnType<typeof rewriteStandings>;
export type RewriteFidelityResult = ReturnType<typeof rewriteFidelity>;
export type RewriteRealVsSimResult = ReturnType<typeof rewriteRealVsSim>;
export type RewriteStoryMoment = ReturnType<typeof rewriteStoryMoments>[number];
export type RewriteGameplanPreview = ReturnType<typeof rewriteGameplanPreview>;
export type RewriteMinutePlan = ReturnType<typeof computeRewriteMinutePlan>;
export type RewriteNextFixture = NonNullable<ReturnType<typeof rewriteNextUserFixture>>;
export type RewriteTeamStats = ReturnType<typeof rewriteTeamStats>;

export const REWRITE_EMPHASIS_OPTIONS: readonly {
  readonly value: RewriteEmphasis;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    value: 'balanced',
    label: 'Balanced',
    hint: 'Stay home, guard your own man, take what the game gives.',
  },
  {
    value: 'deny-top-shooter',
    label: 'Deny top shooter',
    hint: 'Chase their best scorer off the catch and make someone else beat you.',
  },
  {
    value: 'pack-paint',
    label: 'Pack the paint',
    hint: 'Shrink the floor, wall off drives, and concede kick-out threes.',
  },
  {
    value: 'pressure-ballhandler',
    label: 'Pressure ballhandler',
    hint: 'Pick up full court, gamble for steals, and risk fouls.',
  },
];

export const REWRITE_FOCUS_OPTIONS: readonly {
  readonly value: RewriteFocus;
  readonly label: string;
  readonly hint: string;
}[] = [
  {
    value: 'shooting',
    label: 'Shooting',
    hint: 'Lifts shot outcomes and Playbook Mastery. Heavy legs follow.',
  },
  {
    value: 'conditioning',
    label: 'Conditioning',
    hint: 'Slows fatigue build-up while keeping legs fresh.',
  },
  {
    value: 'film',
    label: 'Film Defense',
    hint: 'Sharpens team defense and mastery without heavy legs.',
  },
  {
    value: 'recovery',
    label: 'Light / Recovery',
    hint: 'Lets fatigue and training load fall fastest. Least sharp.',
  },
];

export const REWRITE_TIER_OPTIONS: readonly {
  readonly value: RewriteTier;
  readonly label: string;
}[] = [
  { value: 'star', label: 'Star' },
  { value: 'rotation', label: 'Rotation' },
  { value: 'bench', label: 'Bench' },
];

export const REWRITE_FIDELITY_COPY: Readonly<
  Record<
    RewriteFidelityGrade,
    { readonly label: string; readonly short: string; readonly blurb: string }
  >
> = {
  'fell-short': {
    label: 'Fell short of history',
    short: 'Fell short',
    blurb: 'Below the real team’s regular-season pace or playoff finish.',
  },
  matched: {
    label: 'Matched history',
    short: 'Matched',
    blurb: 'Within the real team’s win margin or same playoff tier.',
  },
  rewrote: {
    label: 'Rewrote history',
    short: 'Rewrote',
    blurb: 'Beat the real benchmark through a valid path.',
  },
};

export function systemName(id: string): string {
  return REWRITE_SYSTEMS.find((system) => system.id === id)?.name ?? id;
}

export function systemTagline(id: string): string {
  return REWRITE_SYSTEMS.find((system) => system.id === id)?.tagline ?? '';
}

export function emphasisLabel(value: RewriteEmphasis): string {
  return REWRITE_EMPHASIS_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

export function focusLabel(value: RewriteFocus): string {
  return REWRITE_FOCUS_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

export function tierLabel(value: RewriteTier): string {
  return REWRITE_TIER_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

export function playoffFinishLabel(finish: RewritePlayoffFinish): string {
  switch (finish) {
    case 'champion':
      return 'Champion';
    case 'finals':
      return 'Finals';
    case 'conference-finals':
      return 'Conference Finals';
    case 'semifinals':
      return 'Conference Semifinals';
    case 'first-round':
      return 'First Round';
    default:
      return 'Missed playoffs';
  }
}

export function scenarioYearParts(seasonKey: string): {
  readonly start: string;
  readonly end: string;
} {
  const [start = '', end = ''] = seasonKey.split('-');
  return { start, end: end.slice(-2) };
}

export function themeVars(scenario: Pick<RewriteScenario, 'colors'>): string {
  return `--rw-accent:${scenario.colors.primary};--rw-accent-2:${scenario.colors.secondary};`;
}

export function teamOf(scenario: RewriteScenario, teamId: string): RewriteTeam {
  const team = scenario.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`Rewrite team ${teamId} is missing from ${scenario.id}`);
  return team;
}

export function userTeamOf(scenario: RewriteScenario): RewriteTeam {
  return teamOf(scenario, scenario.teamId);
}

export function playerOf(team: RewriteTeam, playerId: string): RewritePlayer | undefined {
  return team.roster.find((player) => player.playerId === playerId);
}

export function findPlayer(
  scenario: RewriteScenario,
  playerId: string | null | undefined,
): { readonly player: RewritePlayer; readonly team: RewriteTeam } | null {
  if (playerId === null || playerId === undefined) return null;
  for (const team of scenario.teams) {
    const player = team.roster.find((entry) => entry.playerId === playerId);
    if (player !== undefined) return { player, team };
  }
  return null;
}

export function teamAccentStyle(team: Pick<RewriteTeam, 'colors'>): string {
  return `--rw-team-primary:${team.colors.primary};--rw-team-secondary:${team.colors.secondary};`;
}

export function realRecord(team: Pick<RewriteTeam, 'realWins' | 'realLosses'>): string {
  return `${String(team.realWins)}–${String(team.realLosses)}`;
}

export function simRecord(wins: number, losses: number): string {
  return `${String(wins)}–${String(losses)}`;
}

export function formatSigned(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(digits)}`;
}

export function formatOne(value: number): string {
  return value.toFixed(1);
}

export function formatPct(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function fatigueTone(fatigue: number): 'positive' | 'accent' | 'warning' | 'negative' {
  if (fatigue < 35) return 'positive';
  if (fatigue < 55) return 'accent';
  if (fatigue < 75) return 'warning';
  return 'negative';
}

export function freshnessLabel(fatigue: number): string {
  if (fatigue < 25) return 'Fresh';
  if (fatigue < 45) return 'Ready';
  if (fatigue < 65) return 'Working';
  if (fatigue < 82) return 'Heavy legs';
  return 'Cooked';
}

export function trainingLabel(load: number): string {
  if (load < 30) return 'Light camp load';
  if (load < 55) return 'Healthy training load';
  if (load < 75) return 'Cumulative load building';
  return 'Overloaded — rotate to recovery';
}

export function gradeTone(grade: RewriteFidelityGrade): 'positive' | 'accent' | 'negative' {
  if (grade === 'rewrote') return 'positive';
  if (grade === 'matched') return 'accent';
  return 'negative';
}

export function gradeFor(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteFidelityResult | null {
  return state.status === 'completed' ? rewriteFidelity(state, scenario) : null;
}

export function gameIsUserGame(game: RewriteGameResult, teamId: string): boolean {
  return game.homeTeamId === teamId || game.awayTeamId === teamId;
}

export function userSideOf(
  game: Pick<RewriteGameResult, 'homeTeamId' | 'awayTeamId'>,
  teamId: string,
): 'home' | 'away' | null {
  if (game.homeTeamId === teamId) return 'home';
  if (game.awayTeamId === teamId) return 'away';
  return null;
}

export function userGameResult(
  game: RewriteGameResult,
  teamId: string,
): { readonly won: boolean; readonly userPoints: number; readonly opponentPoints: number } | null {
  const side = userSideOf(game, teamId);
  if (side === null) return null;
  const userPoints = side === 'home' ? game.homePoints : game.awayPoints;
  const opponentPoints = side === 'home' ? game.awayPoints : game.homePoints;
  return { won: userPoints > opponentPoints, userPoints, opponentPoints };
}

export function recentUserGames(
  state: RewriteRunState,
  scenario: RewriteScenario,
  limit = 10,
): readonly RewriteGameResult[] {
  const teamId = scenario.teamId;
  return state.games
    .filter((game) => game.phase === 'regular' && gameIsUserGame(game, teamId))
    .slice(-limit)
    .reverse();
}

export function lastTenRecord(
  state: RewriteRunState,
  scenario: RewriteScenario,
): { readonly wins: number; readonly losses: number } {
  const games = recentUserGames(state, scenario, 10);
  let wins = 0;
  let losses = 0;
  for (const game of games) {
    const result = userGameResult(game, scenario.teamId);
    if (result === null) continue;
    if (result.won) wins += 1;
    else losses += 1;
  }
  return { wins, losses };
}

export function topPerformers(
  game: RewriteGameResult,
  teamId: string,
  scenario: RewriteScenario,
  limit = 3,
): readonly {
  readonly playerId: string;
  readonly displayName: string;
  readonly line: string;
  readonly points: number;
}[] {
  const side = userSideOf(game, teamId);
  if (side === null) return [];
  const box = side === 'home' ? game.home : game.away;
  return [...box.players]
    .sort((left, right) => right.points - left.points || right.rebounds - left.rebounds)
    .slice(0, limit)
    .map((line) => ({
      playerId: line.playerId,
      displayName: findPlayer(scenario, line.playerId)?.player.displayName ?? line.playerId,
      line: `${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST`,
      points: line.points,
    }));
}

export function playerName(scenario: RewriteScenario, playerId: string | null | undefined): string {
  return findPlayer(scenario, playerId)?.player.displayName ?? '—';
}

export function teamName(scenario: RewriteScenario, teamId: string | null | undefined): string {
  if (teamId === null || teamId === undefined) return '—';
  return scenario.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

export function opponentNameForFixture(
  fixture: RewriteNextFixture,
  scenario: RewriteScenario,
): string {
  return teamOf(scenario, fixture.opponentTeamId).displayName;
}

export function phaseLabel(state: RewriteRunState): string {
  if (state.status === 'completed') return 'Season complete';
  if (state.completedRegularSlots >= 82) return 'Postseason';
  return `Game ${String(state.completedRegularSlots + 1)} of 82`;
}

export function defaultCoachingEditable(coaching: RewriteCoaching): RewriteCoaching {
  return {
    ...coaching,
    gameplan: { ...coaching.gameplan },
    tiers: { ...coaching.tiers },
  };
}

export function minutePlanFor(
  scenario: RewriteScenario,
  coaching: RewriteCoaching,
): RewriteMinutePlan {
  return computeRewriteMinutePlan(scenario, coaching);
}

export function scenarioStampSummary(
  runs: readonly RewriteRunState[],
  scenario: RewriteScenario,
): {
  readonly state: 'unplayed' | 'in-progress' | 'matched' | 'rewrote' | 'fell-short';
  readonly revisionist: boolean;
  readonly best: RewriteRunState | null;
  readonly attemptCount: number;
  readonly grade: RewriteFidelityResult | null;
} {
  const attempts = runs.filter((run) => run.scenarioId === scenario.id);
  const completed = attempts.filter((run) => run.status === 'completed');
  if (completed.length === 0) {
    return {
      state: attempts.length > 0 ? 'in-progress' : 'unplayed',
      revisionist: false,
      best: attempts[0] ?? null,
      attemptCount: attempts.length,
      grade: null,
    };
  }
  const graded = completed
    .map((run) => ({ run, grade: rewriteFidelity(run, scenario) }))
    .sort((left, right) => {
      const score = (grade: RewriteFidelityResult): number =>
        grade.grade === 'rewrote' ? 3 : grade.grade === 'matched' ? 2 : 1;
      return score(right.grade) - score(left.grade);
    });
  const best = graded.at(0);
  if (best === undefined) {
    return {
      state: 'unplayed',
      revisionist: false,
      best: null,
      attemptCount: attempts.length,
      grade: null,
    };
  }
  const revisionist = graded.some((entry) => entry.grade.revisionist);
  const state =
    best.grade.grade === 'rewrote'
      ? 'rewrote'
      : best.grade.grade === 'matched'
        ? 'matched'
        : attempts.some((run) => run !== best.run && run.status !== 'completed')
          ? 'in-progress'
          : 'fell-short';
  return {
    state,
    revisionist,
    best: best.run,
    attemptCount: attempts.length,
    grade: best.grade,
  };
}

export function catalogScenario(
  catalog: RewriteCatalog | null,
  scenarioId: string,
): RewriteScenario | null {
  return catalog?.scenarios.find((scenario) => scenario.id === scenarioId) ?? null;
}

export function boxForTeam(
  game: RewriteGameResult,
  teamId: string,
): {
  readonly side: 'home' | 'away';
  readonly points: number;
  readonly quarters: readonly number[];
  readonly players: RewriteGameResult['home']['players'];
} | null {
  if (game.homeTeamId === teamId) {
    return {
      side: 'home',
      points: game.homePoints,
      quarters: game.home.quarters,
      players: game.home.players,
    };
  }
  if (game.awayTeamId === teamId) {
    return {
      side: 'away',
      points: game.awayPoints,
      quarters: game.away.quarters,
      players: game.away.players,
    };
  }
  return null;
}

export function statLineForCandidate(statLine: string): string {
  return statLine.length > 0 ? statLine : '—';
}
