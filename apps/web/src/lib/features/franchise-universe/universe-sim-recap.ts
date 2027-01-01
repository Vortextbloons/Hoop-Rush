import type { UniverseState } from '@hoop-rush/data-contracts';
import { computeUniverseStandings } from '@hoop-rush/engine';
import { promiseTrackerForRun } from './universe-promise-tracker.ts';
import { buildUniverseCalendar } from './universe-calendar.ts';

/**
 * Post-simulation recap: a factual diff between the state before a batch
 * and the state after it. Everything here is computed from recorded
 * facts (results, transactions, injury events, offers, stats) — no new
 * simulation state. The controller captures the two snapshots around a
 * batch; this builder turns them into the "everything that changed"
 * card shown on the Overview.
 */

export interface SimRecapResult {
  readonly won: boolean;
  readonly opponentAbbreviation: string;
  readonly userPoints: number;
  readonly opponentPoints: number;
  readonly gameId: string;
}

/** One recap note with optional player/team identity for headshot or logo rendering. */
export interface SimRecapNote {
  readonly playerId: string | null;
  readonly teamId: string | null;
  readonly line: string;
}

export interface SimRecapPlayerOfStretch {
  readonly playerId: string;
  readonly displayName: string;
  readonly pointsPerGame: number;
  readonly reboundsPerGame: number;
  readonly assistsPerGame: number;
}

export interface UniverseSimRecap {
  readonly kind: 'sim-recap';
  readonly gamesSimulated: number;
  /**
   * The batch contained something worth stopping a deep sim for: a fresh
   * pending trade offer, a 10+ game injury, a promise falling behind, a
   * watched player in rumors, or the trade deadline within five slots.
   * The "No fires" filler never sets this. See `simRecapShouldAutoShow`.
   */
  readonly urgent: boolean;
  readonly recordLine: string;
  readonly seedLine: string | null;
  readonly results: readonly SimRecapResult[];
  readonly playerOfStretch: SimRecapPlayerOfStretch | null;
  readonly biggestWinLine: string | null;
  readonly nextGameLine: string | null;
  readonly trending: readonly SimRecapNote[];
  readonly rotation: readonly string[];
  readonly medical: readonly SimRecapNote[];
  readonly aroundLeague: readonly SimRecapNote[];
  readonly offers: readonly SimRecapNote[];
  readonly attention: readonly SimRecapNote[];
}

function standingsRowOf(state: UniverseState): { seed: number; wins: number; losses: number; conference: 'east' | 'west' } | null {
  const standings = computeUniverseStandings(state);
  for (const [conference, rows] of [
    ['east', standings.east],
    ['west', standings.west],
  ] as const) {
    const row = rows.find((entry) => entry.teamId === state.userTeamId);
    if (row !== undefined) return { seed: row.seed, wins: row.wins, losses: row.losses, conference };
  }
  return null;
}

function statsByPlayer(state: UniverseState): Map<string, { games: number; points: number; seconds: number }> {
  const map = new Map<string, { games: number; points: number; seconds: number }>();
  for (const row of state.season.playerStats) {
    map.set(row.playerId, { games: row.gamesPlayed, points: row.points, seconds: row.seconds });
  }
  return map;
}

function userResultStreakAfter(state: UniverseState): number {
  let streak = 0;
  for (let index = state.season.games.length - 1; index >= 0; index -= 1) {
    const game = state.season.games[index];
    if (game === undefined || game.phase !== 'regular') continue;
    const isHome = game.homeTeamId === state.userTeamId;
    if (!isHome && game.awayTeamId !== state.userTeamId) continue;
    const won = isHome ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (streak === 0) streak = won ? 1 : -1;
    else if (won && streak > 0) streak += 1;
    else if (!won && streak < 0) streak -= 1;
    else break;
  }
  return streak;
}

export function buildUniverseSimRecap(
  before: UniverseState,
  after: UniverseState,
  options: { readonly watchedPlayerIds?: ReadonlySet<string> } = {},
): UniverseSimRecap | null {
  if (before.runId !== after.runId || before.seasonYear !== after.seasonYear) return null;
  const slots = after.season.completedRegularSlots - before.season.completedRegularSlots;
  const newGames = after.season.games.filter((game) => game.slot > before.season.completedRegularSlots && game.phase === 'regular');
  const userGames = newGames.filter((game) => game.homeTeamId === after.userTeamId || game.awayTeamId === after.userTeamId);
  if (slots <= 0 && userGames.length === 0) return null;

  const beforeRow = standingsRowOf(before);
  const afterRow = standingsRowOf(after);
  const recordLine =
    afterRow === null || beforeRow === null
      ? `${String(userGames.length)} game${userGames.length === 1 ? '' : 's'} simulated`
      : `${String(afterRow.wins - beforeRow.wins)}–${String(afterRow.losses - beforeRow.losses)} in the stretch · now ${String(afterRow.wins)}–${String(afterRow.losses)}`;
  const seedLine =
    afterRow === null || beforeRow === null
      ? null
      : beforeRow.seed === afterRow.seed
        ? `${afterRow.conference === 'east' ? 'East' : 'West'} #${String(afterRow.seed)} — holding seed`
        : `${beforeRow.conference === 'east' ? 'East' : 'West'} #${String(beforeRow.seed)} → #${String(afterRow.seed)}`;

  // Trending: segment scoring vs prior scoring for your players.
  const beforeStats = statsByPlayer(before);
  const afterStats = statsByPlayer(after);
  const trending: SimRecapNote[] = [];
  const climbers: Array<{ playerId: string; text: string; delta: number }> = [];
  for (const player of after.players.filter((entry) => entry.teamId === after.userTeamId)) {
    const b = beforeStats.get(player.playerId) ?? { games: 0, points: 0, seconds: 0 };
    const a = afterStats.get(player.playerId) ?? { games: 0, points: 0, seconds: 0 };
    const segGames = a.games - b.games;
    if (segGames < 3 || a.games < 5) continue;
    const beforePpg = b.games > 0 ? b.points / b.games : 0;
    const segPpg = (a.points - b.points) / segGames;
    const delta = segPpg - beforePpg;
    if (delta >= 2.5) {
      climbers.push({
        playerId: String(player.playerId),
        text: `${player.displayName} averaged ${segPpg.toFixed(1)} PPG in the stretch (was ${beforePpg.toFixed(1)})`,
        delta,
      });
    }
  }
  climbers.sort((left, right) => right.delta - left.delta);
  trending.push(...climbers.slice(0, 2).map((entry) => ({ playerId: entry.playerId, teamId: null, line: entry.text })));

  // Rotation feel: bench scoring in your window games (top-5 seconds = starters).
  const rotation: string[] = [];
  let benchWins = 0;
  let benchGames = 0;
  for (const game of userGames) {
    const lines = game.boxScore ?? [];
    const mine = lines.filter((line) => line.teamId === after.userTeamId);
    const theirs = lines.filter((line) => line.teamId !== after.userTeamId);
    if (mine.length < 6 || theirs.length < 6) continue;
    const benchPoints = (side: typeof mine): number => {
      const sorted = [...side].sort((x, y) => y.seconds - x.seconds || x.displayName.localeCompare(y.displayName));
      return sorted.slice(5).reduce((sum, line) => sum + line.points, 0);
    };
    benchGames += 1;
    if (benchPoints(mine) > benchPoints(theirs)) benchWins += 1;
  }
  if (benchGames >= 3) {
    rotation.push(
      benchWins * 2 >= benchGames
        ? `Your bench outscored the opponent's in ${String(benchWins)} of ${String(benchGames)} games.`
        : `Opposing benches got the better of yours in ${String(benchGames - benchWins)} of ${String(benchGames)} games.`,
    );
  }
  const streak = userResultStreakAfter(after);
  if (Math.abs(streak) >= 4) {
    rotation.push(
      streak > 0 ? `You are on a ${String(streak)}-game win streak.` : `You have lost ${String(-streak)} straight — something has to give.`,
    );
  }

  // Medical: new injury events + returns + imminent returns.
  const medical: SimRecapNote[] = [];
  let urgent = false;
  const beforeInjuryIds = new Set(before.injuryEvents.map((event) => event.eventId));
  for (const event of after.injuryEvents) {
    if (event.teamId !== after.userTeamId || beforeInjuryIds.has(event.eventId)) continue;
    if (event.gamesOut >= 10) urgent = true;
    medical.push({
      playerId: String(event.playerId),
      teamId: null,
      line:
        event.gamesOut >= 10
          ? `${event.displayName} is out ~${String(event.gamesOut)} games (${event.injuryLabel}).`
          : `${event.displayName} picked up a ${event.injuryLabel} — ~${String(event.gamesOut)} games out.`,
    });
  }
  const beforeHealth = before.season.health[after.userTeamId]?.players ?? {};
  const afterHealth = after.season.health[after.userTeamId]?.players ?? {};
  for (const player of after.players.filter((entry) => entry.teamId === after.userTeamId)) {
    const wasOut = (beforeHealth[player.playerId]?.injuryGamesRemaining ?? 0) > 0;
    const nowOut = afterHealth[player.playerId]?.injuryGamesRemaining ?? 0;
    if (wasOut && nowOut === 0)
      medical.push({ playerId: String(player.playerId), teamId: null, line: `${player.displayName} is back and available.` });
    else if (nowOut > 0 && nowOut <= 2 && !wasOut) {
      // newly near return tracked loosely; skip noise
    }
  }

  // Around the league: every AI deal in the window.
  const aroundLeague: SimRecapNote[] = [];
  const beforeTxIds = new Set(before.leagueTransactions.map((tx) => tx.transactionId));
  for (const tx of after.leagueTransactions.slice().reverse()) {
    if (beforeTxIds.has(tx.transactionId)) continue;
    aroundLeague.push({ playerId: null, teamId: String(tx.teamAId), line: tx.summary });
    if (aroundLeague.length >= 3) break;
  }
  // Notebook novelty: executed rumors landing in the window.
  const beforeRumorStatus = new Map(before.tradeRumors.map((rumor) => [rumor.rumorId, rumor.status]));
  for (const rumor of after.tradeRumors) {
    if (rumor.status !== 'executed' || beforeRumorStatus.get(rumor.rumorId) !== 'open') continue;
    const line = `The Wire called it: ${rumor.headline}`;
    if (!aroundLeague.some((note) => note.line === line)) {
      aroundLeague.unshift({ playerId: rumor.playerId === null ? null : String(rumor.playerId), teamId: null, line });
    }
    break;
  }

  // Offers: fresh pending ones, plus any that were created and expired inside the batch.
  const offers: SimRecapNote[] = [];
  const beforeOfferIds = new Set(before.incomingTradeOffers.map((offer) => offer.offerId));
  for (const offer of after.incomingTradeOffers) {
    if (beforeOfferIds.has(offer.offerId)) continue;
    if (offer.status === 'pending') {
      urgent = true;
      offers.push({
        playerId: null,
        teamId: String(offer.partnerTeamId),
        line: `New offer from ${offer.partnerTeamName}${offer.expiresSlot !== null ? ` — expires after G${String(offer.expiresSlot)}` : ''}.`,
      });
    } else if (offer.status === 'expired' && offer.createdSlot !== null && offer.createdSlot > before.season.completedRegularSlots) {
      offers.push({
        playerId: null,
        teamId: String(offer.partnerTeamId),
        line: `A ${offer.partnerTeamName} offer came and went during the sim (expired untouched).`,
      });
    }
  }

  // Needs attention: promise risk, watched players in fresh rumors, deadline.
  const attention: SimRecapNote[] = [];
  for (const row of promiseTrackerForRun(after)) {
    if (row.status === 'falling-behind' || row.status === 'at-risk') {
      urgent = true;
      attention.push({
        playerId: row.playerId,
        teamId: null,
        line: `${row.playerName}'s role promise is ${row.status === 'falling-behind' ? 'falling behind' : 'at risk'}: ${row.actualMinutes?.toFixed(1) ?? '—'} MPG vs ${String(row.promisedMinutes)} promised.`,
      });
    }
  }
  const watched = options.watchedPlayerIds ?? new Set<string>();
  if (watched.size > 0) {
    const beforeRumorIds = new Set(before.tradeRumors.map((rumor) => rumor.rumorId));
    for (const rumor of after.tradeRumors) {
      if (rumor.status !== 'open' || beforeRumorIds.has(rumor.rumorId) || rumor.playerId === null || !watched.has(rumor.playerId)) continue;
      urgent = true;
      attention.push({
        playerId: String(rumor.playerId),
        teamId: null,
        line: `Watched player in the rumor mill: ${rumor.playerName ?? 'your watchlist player'} — ${rumor.headline}`,
      });
    }
  }
  const deadlineIn = after.header.tradeDeadlineSlot - after.season.completedRegularSlots;
  if (deadlineIn > 0 && deadlineIn <= 5) {
    urgent = true;
    attention.push({
      playerId: null,
      teamId: null,
      line: `Trade deadline in ${String(deadlineIn)} slot${deadlineIn === 1 ? '' : 's'} — the market is about to lock.`,
    });
  }
  if (slots >= 5 && attention.length === 0 && offers.length === 0) {
    attention.push({ playerId: null, teamId: null, line: 'No fires. The league held its shape while you simmed.' });
  }

  // Structured highlights for the visual recap: per-game results, the
  // stretch's top performer (segment box-score sums), biggest win, and
  // the next opponent — all from recorded facts in the window.
  const teamAbbrOf = (teamId: string): string =>
    after.teams.find((team) => team.teamId === teamId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
  const userAbbr = teamAbbrOf(after.userTeamId);
  const results: SimRecapResult[] = [...userGames]
    .sort((left, right) => left.slot - right.slot)
    .map((game) => {
      const isHome = game.homeTeamId === after.userTeamId;
      const userPoints = isHome ? game.homePoints : game.awayPoints;
      const opponentPoints = isHome ? game.awayPoints : game.homePoints;
      return {
        won: userPoints > opponentPoints,
        opponentAbbreviation: teamAbbrOf(isHome ? game.awayTeamId : game.homeTeamId),
        userPoints,
        opponentPoints,
        gameId: game.gameId,
      };
    });
  const biggestWin = results
    .filter((result) => result.won)
    .sort((left, right) => right.userPoints - right.opponentPoints - (left.userPoints - left.opponentPoints))[0];
  const biggestWinLine =
    biggestWin === undefined
      ? null
      : `Biggest win · ${userAbbr} ${String(biggestWin.userPoints)}–${String(biggestWin.opponentPoints)} ${biggestWin.opponentAbbreviation}`;

  const segmentByPlayer = new Map<string, { displayName: string; points: number; rebounds: number; assists: number; games: number }>();
  for (const game of userGames) {
    const seenInGame = new Set<string>();
    for (const line of game.boxScore ?? []) {
      if (line.teamId !== after.userTeamId) continue;
      const entry = segmentByPlayer.get(line.playerId) ?? { displayName: line.displayName, points: 0, rebounds: 0, assists: 0, games: 0 };
      entry.points += line.points;
      entry.rebounds += line.rebounds;
      entry.assists += line.assists;
      if (!seenInGame.has(line.playerId)) {
        entry.games += 1;
        seenInGame.add(line.playerId);
      }
      segmentByPlayer.set(line.playerId, entry);
    }
  }
  let playerOfStretch: SimRecapPlayerOfStretch | null = null;
  for (const [playerId, entry] of segmentByPlayer) {
    if (entry.games === 0) continue;
    const candidate: SimRecapPlayerOfStretch = {
      playerId,
      displayName: entry.displayName,
      pointsPerGame: entry.points / entry.games,
      reboundsPerGame: entry.rebounds / entry.games,
      assistsPerGame: entry.assists / entry.games,
    };
    if (
      playerOfStretch === null ||
      candidate.pointsPerGame > playerOfStretch.pointsPerGame ||
      (candidate.pointsPerGame === playerOfStretch.pointsPerGame &&
        candidate.reboundsPerGame + candidate.assistsPerGame > playerOfStretch.reboundsPerGame + playerOfStretch.assistsPerGame)
    ) {
      playerOfStretch = candidate;
    }
  }

  const nextGame = buildUniverseCalendar(after).nextGame;
  const nextGameLine = nextGame === null ? null : `Next: ${nextGame.isHome === true ? 'vs' : '@'} ${teamAbbrOf(nextGame.opponentTeamId)}`;

  return {
    kind: 'sim-recap',
    gamesSimulated: userGames.length,
    urgent,
    recordLine,
    seedLine,
    results,
    playerOfStretch,
    biggestWinLine,
    nextGameLine,
    trending: trending.slice(0, 2),
    rotation: rotation.slice(0, 2),
    medical: medical.slice(0, 3),
    aroundLeague: aroundLeague.slice(0, 3),
    offers: offers.slice(0, 3),
    attention: attention.slice(0, 3),
  };
}

/**
 * Whether a finished sim batch should interrupt with the recap dialog.
 * Step-by-step simming (two or fewer user games) always surfaces — the
 * recap is the point of the click. Deep sims stay quiet unless the batch
 * was urgent, was itself stopped by a pause condition, or crossed a phase
 * boundary (regular season into playoffs). Suppressed recaps are retained
 * by the controller and remain reopenable from the hub marquee.
 */
export function simRecapShouldAutoShow(
  recap: UniverseSimRecap,
  context: { readonly pausedByCondition: boolean; readonly phaseChanged: boolean },
): boolean {
  if (recap.urgent || context.pausedByCondition || context.phaseChanged) return true;
  return recap.gamesSimulated <= 2;
}
