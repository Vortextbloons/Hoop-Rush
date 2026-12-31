import type {
  HotSeatGameBoxScoreLine,
  HotSeatGameSummary,
  HotSeatStandingRowView,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';
import type { SeasonSimLatestResult } from '#lib/components/basketball/season-calendar.ts';
import { buildHotSeatCalendar, type HotSeatCalendarGame } from './hot-seat-calendar.js';
import { regularSeasonPacingOf, userRecordOf, userTeamOf } from './hot-seat-presentation.js';

export interface HotSeatGameDayStandings {
  readonly east: readonly HotSeatStandingRowView[];
  readonly west: readonly HotSeatStandingRowView[];
}

export interface HotSeatGameDayModelInput {
  readonly run: HotSeatState;
  readonly standings: HotSeatGameDayStandings | null;
  readonly busy: boolean;
  readonly selectedEntryKey: string | null;
  readonly inspectorDismissed: boolean;
}

export interface HotSeatTeamRecord {
  wins: number;
  losses: number;
}

export interface HotSeatLatestRegularMeta {
  readonly game: HotSeatGameSummary;
  readonly won: boolean;
  readonly isHome: boolean;
  readonly opponent: HotSeatTeam;
  readonly scoreLabel: string;
  readonly ot: string | null;
  readonly standout: HotSeatGameBoxScoreLine | null;
}

export interface HotSeatSelectedUserResult {
  readonly won: boolean;
  readonly userPts: number;
  readonly oppPts: number;
  readonly ot: string | null;
  readonly userStandout: HotSeatGameBoxScoreLine | null;
  readonly oppStandout: HotSeatGameBoxScoreLine | null;
}

export interface HotSeatCalendarGameView extends HotSeatCalendarGame {
  readonly selected: boolean;
  readonly inPreview: boolean;
  readonly justPlayed: boolean;
}

export interface HotSeatGameDayModel {
  readonly teamById: ReadonlyMap<string, HotSeatTeam>;
  readonly userTeam: HotSeatTeam;
  readonly record: { readonly wins: number; readonly losses: number };
  readonly pacing: ReturnType<typeof regularSeasonPacingOf>;
  readonly calendar: ReturnType<typeof buildHotSeatCalendar>;
  readonly teamRecords: ReadonlyMap<string, HotSeatTeamRecord>;
  readonly seedByTeamId: ReadonlyMap<string, number>;
  readonly userRegularGames: readonly HotSeatGameSummary[];
  readonly regularSummaryByGameId: ReadonlyMap<string, HotSeatGameSummary>;
  readonly playoffSummaryByKey: ReadonlyMap<string, HotSeatGameSummary>;
  readonly latestRegular: HotSeatGameSummary | null;
  readonly latestRegularEntry: HotSeatCalendarGame | null;
  readonly latestRegularSummary: HotSeatGameSummary | null;
  readonly latestRegularMeta: HotSeatLatestRegularMeta | null;
  readonly selectedKey: string | null;
  readonly selectedEntry: HotSeatCalendarGame | null;
  readonly selectedSummary: HotSeatGameSummary | null;
  readonly previewCeiling: number;
  readonly previewTargetSlot: number | null;
  readonly calendarGames: readonly HotSeatCalendarGameView[];
  readonly nextGame: HotSeatCalendarGame | null;
  readonly nextOpponent: HotSeatTeam | null;
  readonly nextAwayTeam: HotSeatTeam | null;
  readonly nextHomeTeam: HotSeatTeam | null;
  readonly nextMonthKey: string | null;
  readonly nextMonth: ReturnType<typeof buildHotSeatCalendar>['months'][number] | null;
  readonly rawLastSlotInNextMonth: number;
  readonly monthTargetSlot: number;
  readonly monthCappedByDeadline: boolean;
  readonly simMonthRemaining: number;
  readonly selectedOpponent: HotSeatTeam | null;
  readonly selectedUserResult: HotSeatSelectedUserResult | null;
  readonly simLatest: SeasonSimLatestResult | null;
  readonly simEyebrow: string;
  readonly simTitle: string;
  readonly selectedCrossesDeadline: boolean;
}

export function hotSeatOtTag(periods: number): string | null {
  if (periods <= 0) return null;
  return periods === 1 ? 'OT' : `${String(periods)}OT`;
}

export function hotSeatUserWinOf(
  game: HotSeatGameSummary,
  userTeamId: HotSeatState['userTeamId'],
): boolean {
  const home = game.homeTeamId === userTeamId;
  return home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
}

export function hotSeatTeamOf(
  teamById: ReadonlyMap<string, HotSeatTeam>,
  teamId: string,
): HotSeatTeam {
  return (
    teamById.get(teamId) ?? {
      teamId: teamId as HotSeatTeam['teamId'],
      displayName: teamId,
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      conference: 'west',
      gmPersonality: 'balanced',
    }
  );
}

export function hotSeatRecordText(
  teamRecords: ReadonlyMap<string, HotSeatTeamRecord>,
  teamId: string,
): string {
  const rec = teamRecords.get(teamId) ?? { wins: 0, losses: 0 };
  return `${String(rec.wins)}–${String(rec.losses)}`;
}

export function hotSeatStandoutOf(
  game: HotSeatGameSummary | null,
  preferTeamId?: string,
): HotSeatGameBoxScoreLine | null {
  const lines = game?.boxScore;
  if (!lines || lines.length === 0) return null;
  const pool =
    preferTeamId !== undefined ? lines.filter((line) => line.teamId === preferTeamId) : lines;
  const candidates = pool.length > 0 ? pool : lines;
  const scoreOf = (line: HotSeatGameBoxScoreLine): number =>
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

export function hotSeatFormatStandout(line: HotSeatGameBoxScoreLine): string {
  return `${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST`;
}

export function buildHotSeatGameDayModel(input: HotSeatGameDayModelInput): HotSeatGameDayModel {
  const { run, standings, busy, selectedEntryKey, inspectorDismissed } = input;

  const teamById = new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team]));
  const userTeam = userTeamOf(run);
  const record = userRecordOf(run);
  const pacing = regularSeasonPacingOf(run);
  const calendar = buildHotSeatCalendar(run);

  const teamRecords = new Map<string, HotSeatTeamRecord>();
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

  const regularSummaryByGameId = new Map<string, HotSeatGameSummary>();
  for (const game of run.season.games) {
    if (game.phase === 'regular') regularSummaryByGameId.set(game.gameId, game);
  }

  const playoffSummaryByKey = new Map<string, HotSeatGameSummary>();
  for (const game of run.season.games) {
    if (game.phase !== 'playoff') continue;
    playoffSummaryByKey.set(game.gameId, game);
    if (game.seriesId !== null && game.gameOrdinal !== null) {
      playoffSummaryByKey.set(`${game.seriesId}|${String(game.gameOrdinal)}`, game);
    }
  }

  const teamOf = (teamId: string): HotSeatTeam => hotSeatTeamOf(teamById, teamId);
  const recordText = (teamId: string): string => hotSeatRecordText(teamRecords, teamId);

  const latestRegular = userRegularGames.at(-1) ?? null;
  const latestRegularEntry = calendar.latestGame;
  const latestRegularSummary = latestRegularEntry?.playedGame ?? latestRegular ?? null;
  const latestRegularMeta: HotSeatLatestRegularMeta | null = (() => {
    const game = latestRegularSummary;
    if (game === null) return null;
    const isHome = game.homeTeamId === run.userTeamId;
    const opp = teamOf(isHome ? game.awayTeamId : game.homeTeamId);
    const userPts = isHome ? game.homePoints : game.awayPoints;
    const oppPts = isHome ? game.awayPoints : game.homePoints;
    return {
      game,
      won: hotSeatUserWinOf(game, run.userTeamId),
      isHome,
      opponent: opp,
      scoreLabel: `${String(userPts)}–${String(oppPts)}`,
      ot: hotSeatOtTag(game.overtimePeriods),
      standout: hotSeatStandoutOf(game, run.userTeamId),
    };
  })();

  const selectedKey = inspectorDismissed
    ? null
    : (selectedEntryKey ?? calendar.nextGame?.key ?? calendar.latestGame?.key ?? null);

  const selectedEntry =
    selectedKey === null
      ? null
      : (calendar.games.find((entry) => entry.key === selectedKey) ?? null);

  const selectedSummary = ((): HotSeatGameSummary | null => {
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

  const calendarGames: HotSeatCalendarGameView[] = calendar.games.map((entry) => ({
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
  const nextOpponent = nextGame === null ? null : teamOf(nextGame.opponentTeamId);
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

  const selectedOpponent = selectedEntry === null ? null : teamOf(selectedEntry.opponentTeamId);
  const selectedUserResult: HotSeatSelectedUserResult | null = (() => {
    const game = selectedSummary;
    if (game === null) return null;
    const isHome = game.homeTeamId === run.userTeamId;
    const userPts = isHome ? game.homePoints : game.awayPoints;
    const oppPts = isHome ? game.awayPoints : game.homePoints;
    return {
      won: hotSeatUserWinOf(game, run.userTeamId),
      userPts,
      oppPts,
      ot: hotSeatOtTag(game.overtimePeriods),
      userStandout: hotSeatStandoutOf(game, run.userTeamId),
      oppStandout: hotSeatStandoutOf(game, isHome ? game.awayTeamId : game.homeTeamId),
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
