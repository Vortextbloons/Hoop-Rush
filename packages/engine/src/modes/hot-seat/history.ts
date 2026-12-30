import {
  hotSeatReportCardSchema,
  type HotSeatAwardWinner,
  type HotSeatGrade,
  type HotSeatPlayerLeader,
  type HotSeatReportCard,
  type HotSeatSeasonArchive,
  type HotSeatState,
  type HotSeatStandingRow,
  type StarPlayoffResult,
} from '@hoop-rush/data-contracts';
import { computeHotSeatStandings } from './projections.ts';
import { formatStatLine, hotSeatPlayerStatsMap } from './phases/game-sim.ts';
import { clamp, compareIds, round1 } from './util.ts';

function playoffFinishCount(state: HotSeatState): {
  titles: number;
  finals: number;
  conferenceFinals: number;
  playoffBerths: number;
  totalWins: number;
  totalLosses: number;
} {
  let titles = 0;
  let finals = 0;
  let conferenceFinals = 0;
  let playoffBerths = 0;
  let totalWins = 0;
  let totalLosses = 0;
  for (const archive of state.history) {
    totalWins += archive.userRegularWins;
    totalLosses += archive.userRegularLosses;
    if (archive.championTeamId === state.userTeamId) titles += 1;
    if (archive.userPlayoffFinish === 'champion') finals += 1;
    else if (archive.userPlayoffFinish === 'finals') finals += 1;
    if (
      archive.userPlayoffFinish === 'conference-finals' ||
      archive.userPlayoffFinish === 'finals' ||
      archive.userPlayoffFinish === 'champion'
    ) {
      conferenceFinals += 1;
    }
    if (archive.userPlayoffFinish !== 'missed') playoffBerths += 1;
  }
  return { titles, finals, conferenceFinals, playoffBerths, totalWins, totalLosses };
}

function awardsForState(state: HotSeatState): HotSeatAwardWinner[] {
  const statsByPlayer = hotSeatPlayerStatsMap(state);
  const playersById = new Map(state.players.map((player) => [player.playerId, player]));
  const teamsById = new Map(state.teams.map((team) => [team.teamId, team]));
  const standings = computeHotSeatStandings(state);
  const standingsByTeam = new Map(
    [...standings.east, ...standings.west].map((row) => [row.teamId, row]),
  );
  const maxGames = Math.max(
    0,
    ...[...standings.east, ...standings.west].map((row) => row.gamesPlayed),
  );
  const qualification = Math.max(1, Math.min(50, Math.round(0.6 * maxGames)));
  const qualified = state.season.playerStats.filter(
    (row) => row.gamesPlayed > 0 && row.gamesPlayed >= qualification,
  );
  const perGame = (value: number, games: number): number => (games === 0 ? 0 : value / games);
  const mvpScore = (row: (typeof qualified)[number]): number => {
    const games = row.gamesPlayed;
    const winPct = standingsByTeam.get(row.teamId)?.winPct ?? 0.5;
    return (
      perGame(row.points, games) +
      perGame(row.rebounds, games) * 0.8 +
      perGame(row.assists, games) * 0.9 +
      (winPct - 0.5) * 14
    );
  };
  const defensiveScore = (row: (typeof qualified)[number]): number => {
    const games = row.gamesPlayed;
    const winPct = standingsByTeam.get(row.teamId)?.winPct ?? 0.5;
    const player = playersById.get(row.playerId);
    const defenseRating =
      player === undefined
        ? 70
        : (player.detailedRatings.perimeterDefense + player.detailedRatings.interiorDefense) / 2;
    return (
      perGame(row.steals, games) * 1.8 +
      perGame(row.blocks, games) * 1.7 +
      perGame(row.rebounds, games) * 0.15 +
      defenseRating * 0.1 +
      winPct * 3
    );
  };
  const winnerOf = (
    awardId: string,
    title: string,
    pool: typeof qualified,
    scoreOf: (row: (typeof qualified)[number]) => number,
  ): HotSeatAwardWinner | null => {
    const sorted = [...pool].sort(
      (left, right) => scoreOf(right) - scoreOf(left) || compareIds(left.playerId, right.playerId),
    );
    const winner = sorted[0];
    if (winner === undefined) return null;
    const player = playersById.get(winner.playerId);
    const team = teamsById.get(winner.teamId);
    return {
      awardId,
      title,
      playerId: winner.playerId,
      displayName: player?.displayName ?? winner.playerId,
      teamId: winner.teamId,
      teamName: team?.displayName ?? winner.teamId,
      statLine: formatStatLine(winner),
    };
  };
  const awards: HotSeatAwardWinner[] = [];
  const mvp = winnerOf('mvp', 'League MVP', qualified, mvpScore);
  if (mvp !== null) awards.push(mvp);
  const dpoy = winnerOf('dpoy', 'Defensive Player of the Year', qualified, defensiveScore);
  if (dpoy !== null) awards.push(dpoy);
  const rookies = qualified.filter((row) => playersById.get(row.playerId)?.isRookie === true);
  const roy = winnerOf('rookie-of-the-year', 'Rookie of the Year', rookies, mvpScore);
  if (roy !== null) awards.push(roy);
  const championId = state.playoffs?.championTeamId ?? null;
  if (championId !== null) {
    const championRosterIds = new Set(
      state.players
        .filter((player) => player.teamId === championId)
        .map((player) => player.playerId),
    );
    const finalsPool = qualified.filter((row) => championRosterIds.has(row.playerId));
    const finalsMvp = winnerOf('finals-mvp', 'Finals MVP', finalsPool, mvpScore);
    if (finalsMvp !== null) awards.push(finalsMvp);
  }
  return awards;
}

function leadersForState(state: HotSeatState): HotSeatPlayerLeader[] {
  const teamsById = new Map(state.teams.map((team) => [team.teamId, team]));
  const playersById = new Map(state.players.map((player) => [player.playerId, player]));
  const rows = state.season.playerStats.filter((row) => row.gamesPlayed > 0);
  const leaders: HotSeatPlayerLeader[] = [];
  for (const category of ['points', 'rebounds', 'assists'] as const) {
    const field =
      category === 'points' ? 'points' : category === 'rebounds' ? 'rebounds' : 'assists';
    const sorted = [...rows].sort(
      (left, right) =>
        right[field] / right.gamesPlayed - left[field] / left.gamesPlayed ||
        compareIds(left.playerId, right.playerId),
    );
    for (const row of sorted.slice(0, 3)) {
      const value = round1(row[field] / row.gamesPlayed);
      leaders.push({
        category,
        playerId: row.playerId,
        displayName: playersById.get(row.playerId)?.displayName ?? row.playerId,
        teamId: row.teamId,
        teamName: teamsById.get(row.teamId)?.displayName ?? row.teamId,
        value,
        displayValue: value.toFixed(1),
      });
    }
  }
  return leaders;
}

export function buildHotSeatSeasonArchive(state: HotSeatState): HotSeatSeasonArchive {
  const standings = computeHotSeatStandings(state);
  const standingRows: HotSeatStandingRow[] = [...standings.east, ...standings.west].map((row) => ({
    teamId: row.teamId as HotSeatStandingRow['teamId'],
    displayName: row.displayName,
    abbreviation: row.abbreviation,
    conference: row.conference,
    wins: row.wins,
    losses: row.losses,
    pointsFor: row.pointsFor,
    pointsAgainst: row.pointsAgainst,
    seed: row.seed,
    qualified: row.qualified,
  }));
  const userRow = standingRows.find((row) => row.teamId === state.userTeamId);
  const championTeamId = state.playoffs?.championTeamId ?? null;
  const championTeam =
    championTeamId === null
      ? undefined
      : state.teams.find((team) => team.teamId === championTeamId);
  const userPlayoffFinish = state.playoffs?.userFinish ?? 'missed';
  return {
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    championTeamId,
    championTeamName: championTeam?.displayName ?? null,
    userTeamId: state.userTeamId,
    userRegularWins: userRow?.wins ?? 0,
    userRegularLosses: userRow?.losses ?? 0,
    userPlayoffFinish,
    standings: standingRows,
    playoffs: state.playoffs === null ? null : structuredClone(state.playoffs),
    awards: awardsForState(state),
    leaders: leadersForState(state),
    retirements: state.progression?.retirements ?? [],
  };
}

export function archiveHotSeatSeason(state: HotSeatState): HotSeatSeasonArchive {
  const archive = buildHotSeatSeasonArchive(state);
  state.history.push(archive);
  return archive;
}

function mandateMetAndEvidence(state: HotSeatState): {
  met: boolean;
  evidence: string;
} {
  const mandate = state.header.ownerMandate;
  const totals = playoffFinishCount(state);
  switch (mandate.kind) {
    case 'win-championship': {
      const met = totals.titles > 0;
      return {
        met,
        evidence: met
          ? `${String(totals.titles)} championship(s) raised`
          : 'No championship raised',
      };
    }
    case 'reach-conference-finals': {
      const met = totals.conferenceFinals > 0;
      return {
        met,
        evidence: met
          ? `Reached the conference finals ${String(totals.conferenceFinals)} time(s)`
          : 'Never reached the conference finals',
      };
    }
    case 'win-total': {
      const target = mandate.targetWins ?? 0;
      return {
        met: totals.totalWins >= target,
        evidence: `${String(totals.totalWins)} wins against a ${String(target)}-win target`,
      };
    }
    case 'make-playoffs': {
      const target = mandate.targetPlayoffs ?? 0;
      return {
        met: totals.playoffBerths >= target,
        evidence: `${String(totals.playoffBerths)} playoff berth(s) against a ${String(target)}-berth target`,
      };
    }
  }
}

function gradeFor(score: number): HotSeatGrade {
  if (score >= 95) return 'A+';
  if (score >= 88) return 'A';
  if (score >= 82) return 'A-';
  if (score >= 76) return 'B+';
  if (score >= 70) return 'B';
  if (score >= 64) return 'B-';
  if (score >= 58) return 'C+';
  if (score >= 52) return 'C';
  if (score >= 46) return 'C-';
  if (score >= 35) return 'D';
  return 'F';
}

function expectedOverallForPick(pickNumber: number): number {
  return clamp(80 - Math.max(0, pickNumber - 1) * 0.5, 55, 80);
}

/**
 * Derives the A+..F Hot Seat report card from stored archives, header
 * mandate, and the tiny GM ledger. Pure read helper; nothing duplicated in save.
 */
export function buildHotSeatReportCard(state: HotSeatState): HotSeatReportCard {
  const mandate = mandateMetAndEvidence(state);
  const totals = playoffFinishCount(state);
  const games = totals.totalWins + totals.totalLosses;
  const winPct = games === 0 ? 0 : totals.totalWins / games;
  const achievement = Math.min(
    35,
    totals.titles * 22 +
      totals.finals * 10 +
      totals.conferenceFinals * 6 +
      totals.playoffBerths * 3,
  );
  const score = round1(clamp(winPct * 45 + achievement + (mandate.met ? 20 : 0), 0, 100));
  const grade = gradeFor(score);
  const receipts: HotSeatReportCard['receipts'] = [];
  const mandateLabel = mandate.met ? 'Mandate Met' : 'Mandate Missed';
  receipts.push({
    id: 'mandate',
    label: mandateLabel,
    detail: `${state.header.ownerMandate.label}: ${mandate.evidence}`,
    stat: `${String(totals.totalWins)}-${String(totals.totalLosses)}`,
  });
  const draftEntries = state.gmLedger.filter((entry) => entry.kind === 'draft-pick');
  if (draftEntries.length > 0) {
    const best = [...draftEntries].sort((left, right) => {
      const leftScore = left.trueOverall - expectedOverallForPick(left.pickNumber);
      const rightScore = right.trueOverall - expectedOverallForPick(right.pickNumber);
      return rightScore - leftScore || compareIds(left.entryId, right.entryId);
    })[0];
    if (best !== undefined) {
      const stealScore =
        Math.round((best.trueOverall - expectedOverallForPick(best.pickNumber)) * 10) / 10;
      receipts.push({
        id: 'best-draft-steal',
        label: 'Best Draft Steal',
        detail: `${best.prospectName} (Pick #${String(best.pickNumber)}, Round ${String(best.round)}) hit ${String(best.trueOverall)} OVR — ${best.seasonKey}.`,
        stat: `${stealScore >= 0 ? '+' : ''}${stealScore.toFixed(1)}`,
      });
    }
  } else {
    receipts.push({
      id: 'best-draft-steal',
      label: 'Best Draft Steal',
      detail: 'No draft picks on record.',
      stat: '—',
    });
  }
  const tradeEntries = state.gmLedger.filter((entry) => entry.kind === 'trade');
  if (tradeEntries.length > 0) {
    const fleece = [...tradeEntries].sort(
      (left, right) =>
        right.netValueGain - left.netValueGain || compareIds(left.entryId, right.entryId),
    )[0];
    if (fleece !== undefined) {
      const incoming =
        fleece.incomingPlayerNames.length > 0
          ? fleece.incomingPlayerNames.join(', ')
          : fleece.incomingAssetLabels.join(', ') || 'no incoming assets';
      const outgoing =
        fleece.outgoingPlayerNames.length > 0
          ? fleece.outgoingPlayerNames.join(', ')
          : fleece.outgoingAssetLabels.join(', ') || 'no outgoing assets';
      receipts.push({
        id: 'biggest-fleece',
        label: 'Biggest Fleece',
        detail: `${fleece.seasonKey} with ${fleece.partnerTeamName}: got ${incoming}; sent ${outgoing}.`,
        stat: `${fleece.netValueGain >= 0 ? '+' : ''}${round1(fleece.netValueGain).toFixed(1)}`,
      });
    }
  } else {
    receipts.push({
      id: 'biggest-fleece',
      label: 'Biggest Fleece',
      detail: 'No trades on record.',
      stat: '—',
    });
  }
  const summary = `${String(totals.totalWins)}-${String(totals.totalLosses)} across ${String(state.history.length)} season(s), ${String(totals.playoffBerths)} playoff berth(s), ${String(totals.titles)} title(s).`;
  return hotSeatReportCardSchema.parse({
    grade,
    score,
    mandateMet: mandate.met,
    headline: `${grade} — ${mandate.met ? 'Mandate Met' : 'Mandate Missed'}`,
    summary: summary.slice(0, 320),
    receipts,
  });
}

export function championHistoryOf(state: HotSeatState): Array<{
  seasonKey: string;
  teamId: string;
  teamName: string;
}> {
  return state.history
    .filter((archive) => archive.championTeamId !== null)
    .map((archive) => ({
      seasonKey: archive.seasonKey,
      teamId: archive.championTeamId as string,
      teamName: archive.championTeamName ?? (archive.championTeamId as string),
    }));
}

export type { StarPlayoffResult };
