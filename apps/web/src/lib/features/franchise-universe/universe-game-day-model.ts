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
  readonly selectedOpponent: FranchiseUniverseTeam | null;
  readonly selectedUserResult: UniverseSelectedUserResult | null;
  readonly nextStorylines: readonly string[];
  readonly selectedStorylines: readonly string[];
  readonly simLatest: SeasonSimLatestResult | null;
  readonly simEyebrow: string;
  readonly simTitle: string;
  readonly selectedCrossesDeadline: boolean;
}

export function universeOtTag(periods: number): string | null {
  if (periods <= 0) return null;
  return periods === 1 ? 'OT' : `${String(periods)}OT`;
}

export function universeUserWinOf(game: UniverseGameSummary, userTeamId: UniverseState['userTeamId']): boolean {
  const home = game.homeTeamId === userTeamId;
  return home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
}

export { teamOf as universeTeamOf };

export function universeRecordText(teamRecords: ReadonlyMap<string, UniverseTeamRecord>, teamId: string): string {
  const rec = teamRecords.get(teamId) ?? { wins: 0, losses: 0 };
  return `${String(rec.wins)}–${String(rec.losses)}`;
}

export function universeStandoutOf(game: UniverseGameSummary | null, preferTeamId?: string): UniverseGameBoxScoreLine | null {
  const lines = game?.boxScore;
  if (!lines || lines.length === 0) return null;
  const pool = preferTeamId !== undefined ? lines.filter((line) => line.teamId === preferTeamId) : lines;
  const candidates = pool.length > 0 ? pool : lines;
  const scoreOf = (line: UniverseGameBoxScoreLine): number =>
    line.points + line.rebounds * 1.2 + line.assists * 1.5 + line.steals * 2 + line.blocks * 2 - line.turnovers;
  let best = candidates[0] ?? null;
  let bestScore = best === null ? -Infinity : scoreOf(best);
  for (const line of candidates.slice(1)) {
    const value = scoreOf(line);
    if (
      value > bestScore ||
      (value === bestScore && best !== null && (line.points > best.points || (line.points === best.points && line.seconds > best.seconds)))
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

  const teamById = new Map<string, FranchiseUniverseTeam>(run.teams.map((team) => [team.teamId, team]));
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
    .filter((game) => game.phase === 'regular' && (game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId))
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

  const selectedKey = inspectorDismissed ? null : (selectedEntryKey ?? calendar.nextGame?.key ?? calendar.latestGame?.key ?? null);

  const selectedEntry = selectedKey === null ? null : (calendar.games.find((entry) => entry.key === selectedKey) ?? null);

  const selectedSummary = ((): UniverseGameSummary | null => {
    if (selectedEntry === null) return null;
    if (selectedEntry.playedGame !== null) {
      return regularSummaryByGameId.get(selectedEntry.playedGame.gameId) ?? selectedEntry.playedGame;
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
      previewTargetSlot !== null && entry.playedGame === null && entry.slot > pacing.gamesPlayed && entry.slot <= previewTargetSlot,
    justPlayed: latestRegular?.gameId === entry.key,
  }));

  const nextGame = calendar.nextGame;
  const nextOpponent = nextGame === null ? null : teamForId(nextGame.opponentTeamId);
  const nextAwayTeam = nextGame === null || nextOpponent === null ? null : nextGame.isHome ? nextOpponent : userTeam;
  const nextHomeTeam = nextGame === null || nextOpponent === null ? null : nextGame.isHome ? userTeam : nextOpponent;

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
    selectedEntry !== null && selectedEntry.playedGame === null && pacing.beforeDeadline && selectedEntry.slot > pacing.lastOpenTradeGame;

  // Factual storylines for a matchup: former teams and title teammates
  // (career memory), pick ownership, seed races, streaks, scoring duels,
  // and the last meeting's margin. No invented stakes.
  const streakOf = (teamId: string): number => {
    let streak = 0;
    for (let index = run.season.games.length - 1; index >= 0; index -= 1) {
      const game = run.season.games[index];
      if (game === undefined || game.phase !== 'regular') continue;
      const isHome = game.homeTeamId === teamId;
      if (!isHome && game.awayTeamId !== teamId) continue;
      const won = isHome ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
      if (streak === 0) streak = won ? 1 : -1;
      else if (won && streak > 0) streak += 1;
      else if (!won && streak < 0) streak -= 1;
      else break;
    }
    return streak;
  };
  const pointsForByTeam = new Map<string, number>();
  const pointsAgainstByTeam = new Map<string, number>();
  const gamesByTeam = new Map<string, number>();
  for (const game of run.season.games) {
    if (game.phase !== 'regular') continue;
    pointsForByTeam.set(game.homeTeamId, (pointsForByTeam.get(game.homeTeamId) ?? 0) + game.homePoints);
    pointsAgainstByTeam.set(game.homeTeamId, (pointsAgainstByTeam.get(game.homeTeamId) ?? 0) + game.awayPoints);
    gamesByTeam.set(game.homeTeamId, (gamesByTeam.get(game.homeTeamId) ?? 0) + 1);
    if (game.awayTeamId === game.homeTeamId) continue;
    pointsForByTeam.set(game.awayTeamId, (pointsForByTeam.get(game.awayTeamId) ?? 0) + game.awayPoints);
    pointsAgainstByTeam.set(game.awayTeamId, (pointsAgainstByTeam.get(game.awayTeamId) ?? 0) + game.homePoints);
    gamesByTeam.set(game.awayTeamId, (gamesByTeam.get(game.awayTeamId) ?? 0) + 1);
  }
  const pointsPerGameOf = (totals: ReadonlyMap<string, number>, teamId: string): number => {
    const games = gamesByTeam.get(teamId) ?? 0;
    return games === 0 ? 0 : (totals.get(teamId) ?? 0) / games;
  };
  const rankedTeamIds = (totals: ReadonlyMap<string, number>, ascending: boolean): readonly string[] =>
    run.teams
      .filter((team) => (gamesByTeam.get(team.teamId) ?? 0) > 0)
      .map((team) => ({ teamId: team.teamId, value: pointsPerGameOf(totals, team.teamId) }))
      .sort((a, b) => (ascending ? a.value - b.value : b.value - a.value) || a.teamId.localeCompare(b.teamId))
      .map((entry) => entry.teamId);
  const offensiveRankOrder = rankedTeamIds(pointsForByTeam, false);
  const defensiveRankOrder = rankedTeamIds(pointsAgainstByTeam, true);
  const teamRankBy = (teamId: string, scored: boolean): number =>
    (scored ? offensiveRankOrder : defensiveRankOrder).findIndex((entry) => entry === teamId) + 1;

  const storylinesFor = (opponent: FranchiseUniverseTeam | null, includeRematch: boolean): string[] => {
    if (opponent === null) return [];
    const lines: string[] = [];
    const opponentName = opponent.displayName;
    const userRoster = run.players.filter((player) => player.teamId === run.userTeamId);
    const opponentRoster = run.players.filter((player) => player.teamId === opponent.teamId);

    const formerFace = [...userRoster]
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)
      .find((player) =>
        (player.careerEvents ?? []).some(
          (event) => event.teamId === opponent.teamId && (event.kind === 'traded' || event.kind === 'drafted' || event.kind === 'signed'),
        ),
      );
    if (formerFace !== undefined) {
      const event = (formerFace.careerEvents ?? []).find(
        (entry) => entry.teamId === opponent.teamId && (entry.kind === 'traded' || entry.kind === 'drafted' || entry.kind === 'signed'),
      );
      lines.push(
        event?.kind === 'drafted'
          ? `${formerFace.displayName} faces ${opponentName} — ${event.summary}.`
          : `${formerFace.displayName} faces ${opponentName}, a former home.`,
      );
    }

    const championPair = userRoster
      .flatMap((mine) =>
        opponentRoster.flatMap((theirs) =>
          (mine.careerEvents ?? [])
            .filter((event) => event.kind === 'champion')
            .flatMap((event) =>
              (theirs.careerEvents ?? [])
                .filter((other) => other.kind === 'champion' && other.seasonKey === event.seasonKey && other.teamId === event.teamId)
                .map((_other) => ({ mine, theirs, seasonKey: event.seasonKey })),
            ),
        ),
      )
      .sort((a, b) => b.mine.summaryRatings.overallRating - a.mine.summaryRatings.overallRating)[0];
    if (championPair !== undefined && formerFace === undefined) {
      lines.push(
        `Former teammates reunite: ${championPair.mine.displayName} and ${championPair.theirs.displayName} won a title together in ${championPair.seasonKey}.`,
      );
    }

    const nextFirstYear = run.seasonYear + 1;
    const rivalOwnsMine = run.draftAssets.find(
      (asset) =>
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.draftYear === nextFirstYear &&
        asset.originalTeamId === run.userTeamId &&
        asset.ownerTeamId === opponent.teamId,
    );
    const mineOwnsTheirs = run.draftAssets.find(
      (asset) =>
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.draftYear === nextFirstYear &&
        asset.originalTeamId === opponent.teamId &&
        asset.ownerTeamId === run.userTeamId,
    );
    if (rivalOwnsMine !== undefined) {
      lines.push(`${opponentName} own your ${String(nextFirstYear)} first-rounder — tonight moves its value.`);
    } else if (mineOwnsTheirs !== undefined) {
      lines.push(`You own ${opponentName}'s ${String(nextFirstYear)} first-rounder — their wins cost you position.`);
    }

    const userSeed = seedByTeamId.get(run.userTeamId);
    const oppSeed = seedByTeamId.get(opponent.teamId);
    const userRecord = teamRecords.get(run.userTeamId);
    const oppRecord = teamRecords.get(opponent.teamId);
    if (
      userSeed !== undefined &&
      oppSeed !== undefined &&
      userRecord !== undefined &&
      oppRecord !== undefined &&
      Math.abs(userSeed - oppSeed) <= 1 &&
      Math.abs(userRecord.wins - oppRecord.wins) <= 3
    ) {
      lines.push(`Seed battle: #${String(userSeed)} vs #${String(oppSeed)} with almost nothing between you.`);
    }

    const myStreak = streakOf(run.userTeamId);
    const oppStreak = streakOf(opponent.teamId);
    if (myStreak >= 4) lines.push(`You have won ${String(myStreak)} straight.`);
    else if (oppStreak >= 4) lines.push(`${opponentName} arrive on a ${String(oppStreak)}-game win streak.`);
    else if (myStreak <= -4) lines.push(`You have lost ${String(-myStreak)} straight — this one matters.`);
    else if (oppStreak <= -4) lines.push(`${opponentName} are reeling after ${String(-oppStreak)} straight losses.`);

    if (includeRematch) {
      const meetings = run.season.games.filter(
        (game) =>
          game.phase === 'regular' &&
          ((game.homeTeamId === run.userTeamId && game.awayTeamId === opponent.teamId) ||
            (game.awayTeamId === run.userTeamId && game.homeTeamId === opponent.teamId)),
      );
      const lastMeeting = meetings.at(-1);
      if (lastMeeting !== undefined) {
        const userPts = lastMeeting.homeTeamId === run.userTeamId ? lastMeeting.homePoints : lastMeeting.awayPoints;
        const oppPts = lastMeeting.homeTeamId === run.userTeamId ? lastMeeting.awayPoints : lastMeeting.homePoints;
        if (oppPts - userPts >= 18) {
          lines.push(`Revenge spot: ${opponentName} handed you a ${String(oppPts - userPts)}-point loss last meeting.`);
        }
      }
    }

    const bestPpgOf = (players: typeof userRoster): { name: string; ppg: number } | null => {
      let best: { name: string; ppg: number } | null = null;
      for (const player of players) {
        const row = run.season.playerStats.find((entry) => entry.playerId === player.playerId);
        if (row === undefined || row.gamesPlayed < 10) continue;
        const ppg = row.points / row.gamesPlayed;
        if (best === null || ppg > best.ppg) best = { name: player.displayName, ppg };
      }
      return best;
    };
    const mine = bestPpgOf(userRoster);
    const theirs = bestPpgOf(opponentRoster);
    if (mine !== null && theirs !== null && mine.ppg >= 24 && theirs.ppg >= 24) {
      lines.push(`Scoring-title duel: ${mine.name} (${mine.ppg.toFixed(1)}) vs ${theirs.name} (${theirs.ppg.toFixed(1)}).`);
    }

    const userOffRank = teamRankBy(run.userTeamId, true);
    const oppDefRank = teamRankBy(opponent.teamId, false);
    const oppOffRank = teamRankBy(opponent.teamId, true);
    const userDefRank = teamRankBy(run.userTeamId, false);
    if (userOffRank >= 1 && userOffRank <= 3 && oppDefRank >= 1 && oppDefRank <= 3) {
      lines.push(`Elite offense vs elite defense: your attack draws ${opponentName}'s wall.`);
    } else if (oppOffRank >= 1 && oppOffRank <= 3 && userDefRank >= 1 && userDefRank <= 3) {
      lines.push(`Elite offense vs elite defense: your defense has to solve ${opponentName}.`);
    }

    return lines.slice(0, 3);
  };

  const nextStorylines = storylinesFor(nextOpponent, true);
  const selectedStorylines = storylinesFor(selectedOpponent, selectedEntry?.playedGame === null);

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
    selectedOpponent,
    selectedUserResult,
    nextStorylines,
    selectedStorylines,
    simLatest,
    simEyebrow,
    simTitle,
    selectedCrossesDeadline,
  };
}
