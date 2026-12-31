import type {
  UniverseGameBoxScoreLine,
  UniverseGameSummary,
  UniverseStandingRowView,
  UniverseState,
  FranchiseUniverseTeam,
} from '@hoop-rush/data-contracts';
import { teamOf } from './universe-presentation-teams.js';
import type { SeasonSimLatestResult } from '#lib/components/basketball/season-calendar.ts';
import { buildUniverseCalendar, type UniverseCalendarGame } from './universe-calendar.js';
import { regularSeasonPacingOf, userRecordOf, userTeamOf } from './universe-presentation.js';

export interface UniverseGameDayStandings {
  readonly east: readonly UniverseStandingRowView[];
  readonly west: readonly UniverseStandingRowView[];
}

export interface UniverseGameDayModelInput {
  readonly run: UniverseState;
  readonly standings: UniverseGameDayStandings | null;
  readonly busy: boolean;
  readonly selectedEntryKey: string | null;
  readonly inspectorDismissed: boolean;
}

export interface UniverseTeamRecord {
  wins: number;
  losses: number;
}

export interface UniverseLatestRegularMeta {
  readonly game: UniverseGameSummary;
  readonly won: boolean;
  readonly isHome: boolean;
  readonly opponent: FranchiseUniverseTeam;
  readonly scoreLabel: string;
  readonly ot: string | null;
  readonly standout: UniverseGameBoxScoreLine | null;
}

export interface UniverseSelectedUserResult {
  readonly won: boolean;
  readonly userPts: number;
  readonly oppPts: number;
  readonly ot: string | null;
  readonly userStandout: UniverseGameBoxScoreLine | null;
  readonly oppStandout: UniverseGameBoxScoreLine | null;
}

export interface UniverseCalendarGameView extends UniverseCalendarGame {
  readonly selected: boolean;
  readonly inPreview: boolean;
  readonly justPlayed: boolean;
}

export interface UniverseGameDayModel {
  readonly teamById: ReadonlyMap<string, FranchiseUniverseTeam>;
  readonly userTeam: FranchiseUniverseTeam;
  readonly record: { readonly wins: number; readonly losses: number };
  readonly pacing: ReturnType<typeof regularSeasonPacingOf>;
  readonly calendar: ReturnType<typeof buildUniverseCalendar>;
  readonly teamRecords: ReadonlyMap<string, UniverseTeamRecord>;
  readonly seedByTeamId: ReadonlyMap<string, number>;
  readonly userRegularGames: readonly UniverseGameSummary[];
  readonly regularSummaryByGameId: ReadonlyMap<string, UniverseGameSummary>;
  readonly playoffSummaryByKey: ReadonlyMap<string, UniverseGameSummary>;
  readonly latestRegular: UniverseGameSummary | null;
  readonly latestRegularEntry: UniverseCalendarGame | null;
  readonly latestRegularSummary: UniverseGameSummary | null;
  readonly latestRegularMeta: UniverseLatestRegularMeta | null;
  readonly selectedKey: string | null;
  readonly selectedEntry: UniverseCalendarGame | null;
  readonly selectedSummary: UniverseGameSummary | null;
  readonly previewCeiling: number;
  readonly previewTargetSlot: number | null;
  readonly calendarGames: readonly UniverseCalendarGameView[];
  readonly nextGame: UniverseCalendarGame | null;
  readonly nextOpponent: FranchiseUniverseTeam | null;
  readonly nextAwayTeam: FranchiseUniverseTeam | null;
  readonly nextHomeTeam: FranchiseUniverseTeam | null;
  readonly nextMonthKey: string | null;
  readonly nextMonth: ReturnType<typeof buildUniverseCalendar>['months'][number] | null;
  readonly rawLastSlotInNextMonth: number;
  readonly monthTargetSlot: number;
  readonly monthCappedByDeadline: boolean;
  readonly simMonthRemaining: number;
  readonly selectedOpponent: FranchiseUniverseTeam | null;
  readonly selectedUserResult: UniverseSelectedUserResult | null;
  readonly simLatest: SeasonSimLatestResult | null;
  readonly simEyebrow: string;
  readonly simTitle: string;
  readonly selectedCrossesDeadline: boolean;
}

export function universeOtTag(periods: number): string | null {
  if (periods <= 0) return null;
  return periods === 1 ? 'OT' : `${String(periods)}OT`;
}

export function universeUserWinOf(
  game: UniverseGameSummary,
  userTeamId: UniverseState['userTeamId'],
): boolean {
  const home = game.homeTeamId === userTeamId;
  return home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
}

export { teamOf as universeTeamOf };

export function universeRecordText(
  teamRecords: ReadonlyMap<string, UniverseTeamRecord>,
  teamId: string,
): string {
  const rec = teamRecords.get(teamId) ?? { wins: 0, losses: 0 };
  return `${String(rec.wins)}–${String(rec.losses)}`;
}

export function universeStandoutOf(
  game: UniverseGameSummary | null,
  preferTeamId?: string,
): UniverseGameBoxScoreLine | null {
  const lines = game?.boxScore;
  if (!lines || lines.length === 0) return null;
  const pool =
    preferTeamId !== undefined ? lines.filter((line) => line.teamId === preferTeamId) : lines;
  const candidates = pool.length > 0 ? pool : lines;
  const scoreOf = (line: UniverseGameBoxScoreLine): number =>
    line.points +
    line.rebounds * 1.2 +
    line.assists * 1.5 +
    line.steals * 2 +
    line.blocks * 2 -
    line.turnovers;
  let best = candidates[0] ?? null;
  let bestScore = best === null ? -Infinity : scoreOf(best);
  for (const line of candidates.slice(1)) {
    const value = scoreOf(line);
    if (
      value > bestScore ||
      (value === bestScore &&
        best !== null &&
        (line.points > best.points || (line.points === best.points && line.seconds > best.seconds)))
    ) {
      best = line;
      bestScore = value;
    }
  }
  return best;
}

export function universeFormatStandout(line: UniverseGameBoxScoreLine): string {
  return `${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST`;
}

export function buildUniverseGameDayModel(input: UniverseGameDayModelInput): UniverseGameDayModel {
  const { run, standings, busy, selectedEntryKey, inspectorDismissed } = input;

  const teamById = new Map<string, FranchiseUniverseTeam>(
    run.teams.map((team) => [team.teamId, team]),
  );
  const userTeam = userTeamOf(run);
  const record = userRecordOf(run);
  const pacing = regularSeasonPacingOf(run);
  const calendar = buildUniverseCalendar(run);

  const teamRecords = new Map<string, UniverseTeamRecord>();
  for (const team of run.teams) teamRecords.set(team.teamId, { wins: 0, losses: 0 });
  for (const game of run.season.games) {
    if (game.phase !== 'regular') continue;
    const home = teamRecords.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
    const away = teamRecords.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
    if (game.homePoints > game.awayPoints) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
    teamRecords.set(game.homeTeamId, home);
    teamRecords.set(game.awayTeamId, away);
  }

  const seedByTeamId = new Map<string, number>();
  if (standings !== null) {
    for (const row of [...standings.west, ...standings.east]) {
      seedByTeamId.set(row.teamId, row.seed);
    }
  }

  const userRegularGames = run.season.games
    .filter(
      (game) =>
        game.phase === 'regular' &&
        (game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId),
    )
    .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset);

  const regularSummaryByGameId = new Map<string, UniverseGameSummary>();
  for (const game of run.season.games) {
    if (game.phase === 'regular') regularSummaryByGameId.set(game.gameId, game);
  }

  const playoffSummaryByKey = new Map<string, UniverseGameSummary>();
  for (const game of run.season.games) {
    if (game.phase !== 'playoff') continue;
    playoffSummaryByKey.set(game.gameId, game);
    if (game.seriesId !== null && game.gameOrdinal !== null) {
      playoffSummaryByKey.set(`${game.seriesId}|${String(game.gameOrdinal)}`, game);
    }
  }

  const teamForId = (teamId: string): FranchiseUniverseTeam => teamOf(teamById, teamId);
  const recordText = (teamId: string): string => universeRecordText(teamRecords, teamId);

  const latestRegular = userRegularGames.at(-1) ?? null;
  const latestRegularEntry = calendar.latestGame;
  const latestRegularSummary = latestRegularEntry?.playedGame ?? latestRegular ?? null;
  const latestRegularMeta: UniverseLatestRegularMeta | null = (() => {
    const game = latestRegularSummary;
    if (game === null) return null;
    const isHome = game.homeTeamId === run.userTeamId;
    const opp = teamForId(isHome ? game.awayTeamId : game.homeTeamId);
    const userPts = isHome ? game.homePoints : game.awayPoints;
    const oppPts = isHome ? game.awayPoints : game.homePoints;
    return {
      game,
      won: universeUserWinOf(game, run.userTeamId),
      isHome,
      opponent: opp,
      scoreLabel: `${String(userPts)}–${String(oppPts)}`,
      ot: universeOtTag(game.overtimePeriods),
      standout: universeStandoutOf(game, run.userTeamId),
    };
  })();

  const selectedKey = inspectorDismissed
    ? null
    : (selectedEntryKey ?? calendar.nextGame?.key ?? calendar.latestGame?.key ?? null);

  const selectedEntry =
    selectedKey === null
      ? null
      : (calendar.games.find((entry) => entry.key === selectedKey) ?? null);

  const selectedSummary = ((): UniverseGameSummary | null => {
    if (selectedEntry === null) return null;
    if (selectedEntry.playedGame !== null) {
      return (
        regularSummaryByGameId.get(selectedEntry.playedGame.gameId) ?? selectedEntry.playedGame
      );
    }
    return null;
  })();

  const previewCeiling = pacing.beforeDeadline ? pacing.lastOpenTradeGame : pacing.totalGames;
  const previewTargetSlot = (() => {
    if (busy || selectedEntry === null) return null;
    if (selectedEntry.playedGame !== null || selectedEntry.isNextGame) return null;
    if (pacing.atLastChance) return null;
    return Math.min(selectedEntry.slot, previewCeiling);
  })();

  const calendarGames: UniverseCalendarGameView[] = calendar.games.map((entry) => ({
    ...entry,
    selected: selectedKey === entry.key,
    inPreview:
      previewTargetSlot !== null &&
      entry.playedGame === null &&
      entry.slot > pacing.gamesPlayed &&
      entry.slot <= previewTargetSlot,
    justPlayed: latestRegular?.gameId === entry.key,
  }));

  const nextGame = calendar.nextGame;
  const nextOpponent = nextGame === null ? null : teamForId(nextGame.opponentTeamId);
  const nextAwayTeam =
    nextGame === null || nextOpponent === null ? null : nextGame.isHome ? nextOpponent : userTeam;
  const nextHomeTeam =
    nextGame === null || nextOpponent === null ? null : nextGame.isHome ? userTeam : nextOpponent;

  const nextMonthKey = nextGame?.monthKey ?? null;
  const nextMonth = calendar.months.find((month) => month.key === nextMonthKey) ?? null;
  const rawLastSlotInNextMonth =
    nextMonthKey === null
      ? 0
      : (calendar.games.filter((entry) => entry.monthKey === nextMonthKey).at(-1)?.slot ?? 0);
  const monthTargetSlot = pacing.beforeDeadline
    ? Math.min(rawLastSlotInNextMonth, pacing.lastOpenTradeGame)
    : rawLastSlotInNextMonth;
  const monthCappedByDeadline =
    pacing.beforeDeadline && rawLastSlotInNextMonth > pacing.lastOpenTradeGame;
  const simMonthRemaining =
    nextMonthKey === null || pacing.atLastChance
      ? 0
      : Math.max(0, monthTargetSlot - pacing.gamesPlayed);

  const selectedOpponent = selectedEntry === null ? null : teamForId(selectedEntry.opponentTeamId);
  const selectedUserResult: UniverseSelectedUserResult | null = (() => {
    const game = selectedSummary;
    if (game === null) return null;
    const isHome = game.homeTeamId === run.userTeamId;
    const userPts = isHome ? game.homePoints : game.awayPoints;
    const oppPts = isHome ? game.awayPoints : game.homePoints;
    return {
      won: universeUserWinOf(game, run.userTeamId),
      userPts,
      oppPts,
      ot: universeOtTag(game.overtimePeriods),
      userStandout: universeStandoutOf(game, run.userTeamId),
      oppStandout: universeStandoutOf(game, isHome ? game.awayTeamId : game.homeTeamId),
    };
  })();

  const simLatest: SeasonSimLatestResult | null =
    latestRegularMeta === null
      ? null
      : {
          won: latestRegularMeta.won,
          label: latestRegularMeta.opponent.abbreviation,
          scoreLabel: `${latestRegularMeta.scoreLabel}${latestRegularMeta.ot ? ` ${latestRegularMeta.ot}` : ''}`,
        };

  const simEyebrow = pacing.atLastChance
    ? `Trade deadline · G${String(pacing.gamesPlayed)}/${String(pacing.totalGames)}`
    : nextGame !== null
      ? `${nextGame.dateLabel} · G${String(nextGame.slot)} of ${String(pacing.totalGames)} · ${nextGame.isHome ? 'Home' : 'Away'}`
      : 'Regular season complete';

  const simTitle = (() => {
    if (nextAwayTeam === null || nextHomeTeam === null) {
      return `${userTeam.displayName} ${run.seasonKey}`;
    }
    const awaySeed = seedByTeamId.get(nextAwayTeam.teamId);
    const homeSeed = seedByTeamId.get(nextHomeTeam.teamId);
    const awayTag = awaySeed !== undefined ? `#${String(awaySeed)} ` : '';
    const homeTag = homeSeed !== undefined ? `#${String(homeSeed)} ` : '';
    return `${awayTag}${nextAwayTeam.abbreviation} ${recordText(nextAwayTeam.teamId)} @ ${homeTag}${nextHomeTeam.abbreviation} ${recordText(nextHomeTeam.teamId)}`;
  })();

  const selectedCrossesDeadline =
    selectedEntry !== null &&
    selectedEntry.playedGame === null &&
    pacing.beforeDeadline &&
    selectedEntry.slot > pacing.lastOpenTradeGame;

  return {
    teamById,
    userTeam,
    record,
    pacing,
    calendar,
    teamRecords,
    seedByTeamId,
    userRegularGames,
    regularSummaryByGameId,
    playoffSummaryByKey,
    latestRegular,
    latestRegularEntry,
    latestRegularSummary,
    latestRegularMeta,
    selectedKey,
    selectedEntry,
    selectedSummary,
    previewCeiling,
    previewTargetSlot,
    calendarGames,
    nextGame,
    nextOpponent,
    nextAwayTeam,
    nextHomeTeam,
    nextMonthKey,
    nextMonth,
    rawLastSlotInNextMonth,
    monthTargetSlot,
    monthCappedByDeadline,
    simMonthRemaining,
    selectedOpponent,
    selectedUserResult,
    simLatest,
    simEyebrow,
    simTitle,
    selectedCrossesDeadline,
  };
}
