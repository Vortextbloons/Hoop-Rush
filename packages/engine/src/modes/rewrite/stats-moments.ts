import type {
  RewriteGameResult,
  RewriteLeagueTeam,
  RewriteRunState,
  RewriteScenario,
} from '@hoop-rush/data-contracts';
import { playerById, rewriteTeamOf, seriesWinner } from './internal.ts';
import { perGame, rewritePlayerAggregates } from './stats-aggregates.ts';

export type RewriteStoryKind =
  | 'comeback'
  | 'injury-crisis'
  | 'breakout'
  | 'record-chase'
  | 'streak'
  | 'shootout'
  | 'playoff'
  | 'championship';

export interface RewriteStoryMoment {
  gameId: string;
  slot: number;
  round: number | null;
  kind: RewriteStoryKind;
  title: string;
  detail: string;
  gameLabel: string;
}

export function rewriteStoryMoments(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteStoryMoment[] {
  const userTeamId = scenario.teamId;
  const userGames = state.games.filter(
    (game) => game.homeTeamId === userTeamId || game.awayTeamId === userTeamId,
  );
  if (userGames.length === 0) return [];
  const userTeam = rewriteTeamOf(scenario, userTeamId);
  const opponentOf = (game: RewriteGameResult): RewriteLeagueTeam =>
    rewriteTeamOf(scenario, game.homeTeamId === userTeamId ? game.awayTeamId : game.homeTeamId);
  const labelOf = (game: RewriteGameResult): string => {
    const opponent = opponentOf(game);
    const at = game.homeTeamId === userTeamId ? 'vs' : 'at';
    return game.phase === 'regular'
      ? `Game ${String(game.slot)} · ${at} ${opponent.displayName}`
      : `Round ${String(game.round)} Game ${String(game.gameOrdinal)} · ${at} ${opponent.displayName}`;
  };
  const userWon = (game: RewriteGameResult): boolean =>
    game.homeTeamId === userTeamId
      ? game.homePoints > game.awayPoints
      : game.awayPoints > game.homePoints;
  const userPoints = (game: RewriteGameResult): number =>
    game.homeTeamId === userTeamId ? game.homePoints : game.awayPoints;
  const oppPoints = (game: RewriteGameResult): number =>
    game.homeTeamId === userTeamId ? game.awayPoints : game.homePoints;

  interface Candidate extends RewriteStoryMoment {
    order: number;
  }
  const candidates: Candidate[] = [];
  const seenKindGame = new Set<string>();
  const push = (
    kind: RewriteStoryKind,
    game: RewriteGameResult,
    title: string,
    detail: string,
  ): void => {
    const key = `${kind}:${game.gameId}`;
    if (seenKindGame.has(key)) return;
    seenKindGame.add(key);
    candidates.push({
      gameId: game.gameId,
      slot: game.slot,
      round: game.round,
      kind,
      title,
      detail,
      gameLabel: labelOf(game),
      order: state.games.indexOf(game),
    });
  };

  // Biggest comeback in a user win.
  let bestComeback: { game: RewriteGameResult; deficit: number } | null = null;
  for (const game of userGames) {
    if (!userWon(game)) continue;
    const deficit =
      game.homeTeamId === userTeamId ? game.largestDeficit.home : game.largestDeficit.away;
    if (bestComeback === null || deficit > bestComeback.deficit) bestComeback = { game, deficit };
  }
  if (bestComeback !== null && bestComeback.deficit >= 8) {
    push(
      'comeback',
      bestComeback.game,
      `${userTeam.displayName} comeback`,
      `Trailed by ${String(bestComeback.deficit)} points and won ${String(userPoints(bestComeback.game))}-${String(oppPoints(bestComeback.game))} against ${opponentOf(bestComeback.game).displayName}.`,
    );
  }
  // Largest win.
  let largestWin: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (!userWon(game)) continue;
    if (
      largestWin === null ||
      userPoints(game) - oppPoints(game) > userPoints(largestWin) - oppPoints(largestWin)
    ) {
      largestWin = game;
    }
  }
  if (largestWin !== null) {
    push(
      'record-chase',
      largestWin,
      'Largest win of the season',
      `Beat ${opponentOf(largestWin).displayName} by ${String(userPoints(largestWin) - oppPoints(largestWin))} points, ${String(userPoints(largestWin))}-${String(oppPoints(largestWin))}.`,
    );
  }
  // Longest win streak.
  let streakBest: { length: number; endGame: RewriteGameResult | null } = {
    length: 0,
    endGame: null,
  };
  let currentStreak = 0;
  let currentEnd: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (userWon(game)) {
      currentStreak += 1;
      currentEnd = game;
      if (currentStreak > streakBest.length) {
        streakBest = { length: currentStreak, endGame: game };
      }
    } else {
      currentStreak = 0;
      currentEnd = null;
    }
  }
  void currentEnd;
  if (streakBest.length >= 3 && streakBest.endGame !== null) {
    push(
      'streak',
      streakBest.endGame,
      `${String(streakBest.length)}-game win streak`,
      `Won ${String(streakBest.length)} straight games, capped by ${String(userPoints(streakBest.endGame))}-${String(oppPoints(streakBest.endGame))} against ${opponentOf(streakBest.endGame).displayName}.`,
    );
  }
  // Season-high team scoring.
  let teamHigh: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (teamHigh === null || userPoints(game) > userPoints(teamHigh)) teamHigh = game;
  }
  if (teamHigh !== null) {
    push(
      'record-chase',
      teamHigh,
      'Season-high team scoring',
      `Scored ${String(userPoints(teamHigh))} points against ${opponentOf(teamHigh).displayName}.`,
    );
  }
  // 40-point nights by user players.
  let fortyNight: { game: RewriteGameResult; playerId: string; points: number } | null = null;
  for (const game of userGames) {
    const box = game.homeTeamId === userTeamId ? game.home : game.away;
    for (const line of box.players) {
      if (line.points >= 40 && (fortyNight === null || line.points > fortyNight.points)) {
        fortyNight = { game, playerId: line.playerId, points: line.points };
      }
    }
  }
  if (fortyNight !== null) {
    const known = playerById(scenario, fortyNight.playerId)?.player;
    push(
      'record-chase',
      fortyNight.game,
      '40-point night',
      `${known?.displayName ?? fortyNight.playerId} scored ${String(fortyNight.points)} points against ${opponentOf(fortyNight.game).displayName}.`,
    );
  }
  // Breakout: best non-star user scoring night well above his season average.
  const regularAgg = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  let breakout: { game: RewriteGameResult; playerId: string; points: number } | null = null;
  for (const game of userGames) {
    const box = game.homeTeamId === userTeamId ? game.home : game.away;
    for (const line of box.players) {
      if (line.playerId === scenario.realStar.playerId) continue;
      if (line.points < 25) continue;
      const agg = regularAgg.find(
        (entry) => entry.playerId === line.playerId && entry.teamId === userTeamId,
      );
      const seasonPpg = agg === undefined ? 0 : perGame(agg, 'points');
      if (line.points < seasonPpg + 10) continue;
      if (breakout === null || line.points > breakout.points) {
        breakout = { game, playerId: line.playerId, points: line.points };
      }
    }
  }
  if (breakout !== null) {
    const known = playerById(scenario, breakout.playerId)?.player;
    push(
      'breakout',
      breakout.game,
      'Breakout performance',
      `${known?.displayName ?? breakout.playerId} erupted for ${String(breakout.points)} points against ${opponentOf(breakout.game).displayName}.`,
    );
  }
  // Shootout.
  let shootout: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (
      shootout === null ||
      game.homePoints + game.awayPoints > shootout.homePoints + shootout.awayPoints
    ) {
      shootout = game;
    }
  }
  if (shootout !== null && shootout.homePoints + shootout.awayPoints >= 235) {
    push(
      'shootout',
      shootout,
      'Shootout',
      `${String(shootout.homePoints)}-${String(shootout.awayPoints)} against ${opponentOf(shootout).displayName} cleared ${String(shootout.homePoints + shootout.awayPoints)} combined points.`,
    );
  }
  // Injury-crisis win: won while the real star didn't appear.
  let crisisWin: RewriteGameResult | null = null;
  for (const game of userGames) {
    if (!userWon(game)) continue;
    const box = game.homeTeamId === userTeamId ? game.home : game.away;
    const starLine = box.players.find((line) => line.playerId === scenario.realStar.playerId);
    if (starLine !== undefined && starLine.seconds > 0) continue;
    if (
      crisisWin === null ||
      userPoints(game) - oppPoints(game) > userPoints(crisisWin) - oppPoints(crisisWin)
    ) {
      crisisWin = game;
    }
  }
  if (crisisWin !== null) {
    push(
      'injury-crisis',
      crisisWin,
      'Won short-handed',
      `Beat ${opponentOf(crisisWin).displayName} ${String(userPoints(crisisWin))}-${String(oppPoints(crisisWin))} with ${scenario.realStar.displayName} unavailable.`,
    );
  }
  // Playoff clinchers and the championship.
  for (const series of state.playoffs.series) {
    if (series.highTeamId !== userTeamId && series.lowTeamId !== userTeamId) continue;
    if (seriesWinner(scenario, series) !== userTeamId) continue;
    const clincher = series.games[series.games.length - 1];
    if (clincher === undefined) continue;
    const game = state.games.find((entry) => entry.gameId === clincher.gameId);
    if (game === undefined) continue;
    if (series.round === 4) {
      push(
        'championship',
        game,
        'Championship clincher',
        `${userTeam.displayName} closed out ${opponentOf(game).displayName} to win the title.`,
      );
    } else {
      push(
        'playoff',
        game,
        'Series clincher',
        `Closed out the ${opponentOf(game).displayName} series in round ${String(series.round)}.`,
      );
    }
  }

  let selected = candidates;
  if (selected.length > 16) {
    const priority = [...selected]
      .sort((left, right) => {
        const rank = (kind: RewriteStoryKind): number =>
          kind === 'championship' ? 0 : kind === 'playoff' ? 1 : 2;
        return rank(left.kind) - rank(right.kind) || left.order - right.order;
      })
      .slice(0, 16);
    selected = priority.sort((left, right) => left.order - right.order);
  } else {
    selected = [...selected].sort((left, right) => left.order - right.order);
  }
  return selected.map((candidate) => ({
    gameId: candidate.gameId,
    slot: candidate.slot,
    round: candidate.round,
    kind: candidate.kind,
    title: candidate.title,
    detail: candidate.detail,
    gameLabel: candidate.gameLabel,
  }));
}
