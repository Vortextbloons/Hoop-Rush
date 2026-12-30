import {
  hotSeatReportCardSchema,
  type HotSeatAwardWinner,
  type HotSeatPlayerLeader,
  type HotSeatReportCard,
  type HotSeatSeasonArchive,
  type HotSeatState,
  type HotSeatStandingRow,
  type HotSeatScoreComponent,
  type StarPlayoffResult,
} from '@hoop-rush/data-contracts';
import { computeHotSeatStandings } from './projections.ts';
import { formatStatLine } from './phases/game-sim.ts';
import {
  applyHotSeatMandateGradePolicy,
  buildHotSeatCapSummary,
  collectHotSeatRunMetrics,
  describeTradePieces,
  draftLedgerStats,
  evaluateHotSeatMandate,
  tradeLedgerStats,
} from './insights.ts';
import { hotSeatDisplayDollars } from './scenarios/economics.ts';
import { getHotSeatScenarioRule } from './scenario-rules.ts';
import { compareIds, round1 } from './util.ts';

function awardsForState(state: HotSeatState): HotSeatAwardWinner[] {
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
  const existingIndex = state.history.findIndex((entry) => entry.seasonKey === archive.seasonKey);
  if (existingIndex >= 0) {
    state.history[existingIndex] = archive;
  } else {
    state.history.push(archive);
  }
  return archive;
}

function formatMoneyCompact(dollars: number, scenarioId?: string): string {
  const displayDollars = hotSeatDisplayDollars(dollars, scenarioId);
  return `$${(displayDollars / 1_000_000).toFixed(1)}M`;
}

function truncate(text: string, max = 320): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function tradeSidesDetail(entry: {
  readonly incomingPlayerNames: readonly string[];
  readonly incomingAssetLabels: readonly string[];
  readonly outgoingPlayerNames: readonly string[];
  readonly outgoingAssetLabels: readonly string[];
}): { incoming: string; outgoing: string } {
  return {
    incoming: describeTradePieces(entry.incomingPlayerNames, entry.incomingAssetLabels, 'nothing'),
    outgoing: describeTradePieces(entry.outgoingPlayerNames, entry.outgoingAssetLabels, 'nothing'),
  };
}

export function buildHotSeatReportCard(state: HotSeatState): HotSeatReportCard {
  if (state.frozenOutcome !== null) return structuredClone(state.frozenOutcome.reportCard);
  const rule = getHotSeatScenarioRule(state.header.scenarioId);
  const metrics = collectHotSeatRunMetrics(state);
  const mandate = evaluateHotSeatMandate(state, metrics);
  const games = metrics.totalWins + metrics.totalLosses;
  const winPct = games === 0 ? 0 : metrics.totalWins / games;
  const scoreBreakdown: HotSeatScoreComponent[] = [];
  let total = 0;
  const addComponent = (id: string, label: string, points: number, detail: string): number => {
    const rounded = round1(points);
    scoreBreakdown.push({
      id,
      label: label.slice(0, 96),
      points: rounded,
      detail: truncate(detail, 240),
    });
    total += rounded;
    return rounded;
  };
  addComponent('baseline', 'Baseline', 50, 'Neutral starting score.');
  addComponent(
    'record',
    'Regular-season record',
    (winPct - 0.5) * 80,
    `${String(metrics.totalWins)}-${String(metrics.totalLosses)} (${(winPct * 100).toFixed(1)}% win rate).`,
  );
  const achievement =
    metrics.titles * 20 +
    Math.max(0, metrics.finals - metrics.titles) * 10 +
    Math.max(0, metrics.conferenceFinals - metrics.finals) * 5 +
    Math.max(0, metrics.playoffBerths - metrics.conferenceFinals) * 2 +
    metrics.seriesWins;
  addComponent(
    'achievements',
    'Playoff achievements',
    Math.min(42, achievement),
    `${String(metrics.titles)} title(s), ${String(metrics.finals)} Finals appearance(s), ${String(metrics.conferenceFinals)} conference finals, ${String(metrics.playoffBerths)} playoff berth(s), ${String(metrics.seriesWins)} series win(s).`,
  );
  addComponent(
    'mandate',
    mandate.met ? 'Mandate fulfilled' : 'Mandate missed',
    mandate.met ? 15 : -10,
    `${mandate.label}: ${mandate.evidence}`,
  );
  if (state.header.scenarioId !== undefined) {
    const rebuild = rule?.buildThroughDraft === true;
    const youngBonus = rebuild
      ? Math.min(
          8,
          metrics.blueChipYoungCoreCount * 1.5 +
            metrics.draftedYoungCoreCount * 1 +
            Math.max(0, metrics.youngCoreCount - 2) * 0.5,
        )
      : Math.min(
          5,
          metrics.blueChipYoungCoreCount * 1.5 + Math.max(0, metrics.youngCoreCount - 2) * 0.5,
        );
    addComponent(
      'young-core',
      'Young core',
      youngBonus,
      `${String(metrics.youngCoreCount)} player(s) age 25 or younger; ${String(metrics.blueChipYoungCoreCount)} blue-chip; ${String(metrics.draftedYoungCoreCount)} drafted and retained.`,
    );
    if (rebuild && mandate.met) {
      addComponent(
        'rebuild-payoff',
        'Rebuild payoff',
        12,
        'Draft-built young core converted into a fulfilled mandate.',
      );
    }
    if (rule !== null && rule.corePlayers.length > 0 && metrics.coreRetained) {
      addComponent(
        'core-retained',
        'Core retained',
        2,
        `${rule.corePlayers.map((player) => player.label).join(', ')} stayed on the roster.`,
      );
    }
  }
  const clamped = round1(Math.max(0, Math.min(100, total)));
  if (clamped !== round1(total)) {
    addComponent(
      'score-clamp',
      'Score range clamp',
      clamped - total,
      'Score is bounded to the 0-100 scale.',
    );
  }
  const policy = applyHotSeatMandateGradePolicy(clamped, mandate.met);
  if (policy.adjustment !== 0) {
    addComponent(
      'grade-policy',
      'Grade policy adjustment',
      policy.adjustment,
      policy.gradeNote ?? 'Grade policy applied.',
    );
  }
  const score = policy.score;
  const grade = policy.grade;
  const scenarioId = state.header.scenarioId;
  const receipts: HotSeatReportCard['receipts'] = [];
  receipts.push({
    id: 'mandate',
    label: mandate.met ? 'Mandate Met' : 'Mandate Missed',
    detail: truncate(`${mandate.label}: ${mandate.evidence}`),
    stat: `${String(metrics.totalWins)}-${String(metrics.totalLosses)}`,
  });
  const draftStats = draftLedgerStats(state);
  if (draftStats.best !== null) {
    const best = draftStats.best;
    receipts.push({
      id: 'best-draft-steal',
      label: 'Best Draft Steal',
      detail: truncate(
        `${best.entry.prospectName} (Pick #${String(best.entry.pickNumber)}, Round ${String(best.entry.round)}) hit ${String(best.entry.trueOverall)} OVR (${best.stealScore >= 0 ? '+' : ''}${best.stealScore.toFixed(1)} vs slot) — ${best.entry.seasonKey}.`,
      ),
      stat: `${best.stealScore >= 0 ? '+' : ''}${best.stealScore.toFixed(1)}`,
    });
  } else {
    receipts.push({
      id: 'best-draft-steal',
      label: 'Best Draft Steal',
      detail: 'No draft steals on record.',
      stat: '—',
    });
  }
  if (draftStats.worst !== null) {
    const worst = draftStats.worst;
    receipts.push({
      id: 'draft-bust',
      label: 'Draft Bust',
      detail: truncate(
        `${worst.entry.prospectName} (Pick #${String(worst.entry.pickNumber)}, Round ${String(worst.entry.round)}) landed at ${String(worst.entry.trueOverall)} OVR (${worst.bustScore.toFixed(1)} vs slot) — ${worst.entry.seasonKey}.`,
      ),
      stat: `${worst.bustScore >= 0 ? '+' : ''}${worst.bustScore.toFixed(1)}`,
    });
  } else {
    receipts.push({
      id: 'draft-bust',
      label: 'Draft Bust',
      detail: 'No draft busts on record.',
      stat: '—',
    });
  }
  const tradeStats = tradeLedgerStats(state);
  if (tradeStats.best !== null) {
    const fleece = tradeStats.best;
    const { incoming, outgoing } = tradeSidesDetail(fleece);
    receipts.push({
      id: 'biggest-fleece',
      label: 'Biggest Fleece',
      detail: truncate(
        `${fleece.seasonKey} with ${fleece.partnerTeamName}: got ${incoming}; sent ${outgoing}.`,
      ),
      stat: `${fleece.netValueGain >= 0 ? '+' : ''}${round1(fleece.netValueGain).toFixed(1)}`,
    });
  } else {
    receipts.push({
      id: 'biggest-fleece',
      label: 'Biggest Fleece',
      detail: 'No favorable trades on record.',
      stat: '—',
    });
  }
  if (tradeStats.worst !== null) {
    const worst = tradeStats.worst;
    const { incoming, outgoing } = tradeSidesDetail(worst);
    receipts.push({
      id: 'worst-trade',
      label: 'Worst Trade',
      detail: truncate(
        `Overpaid: ${worst.seasonKey} with ${worst.partnerTeamName}: got ${incoming}; sent ${outgoing}.`,
      ),
      stat: `${worst.netValueGain >= 0 ? '+' : ''}${round1(worst.netValueGain).toFixed(1)}`,
    });
  } else {
    receipts.push({
      id: 'worst-trade',
      label: 'Worst Trade',
      detail: 'No overpays on record.',
      stat: '—',
    });
  }
  const cap = buildHotSeatCapSummary(state);
  receipts.push({
    id: 'cap-sheet',
    label: 'Cap Sheet',
    detail: truncate(
      `${formatMoneyCompact(cap.payrollDollars, scenarioId)} payroll · ${cap.tier.replaceAll('-', ' ')} · ${formatMoneyCompact(cap.capSpaceDollars, scenarioId)} cap space · ${String(cap.expiringPlayerIds.length)} expiring.`,
    ),
    stat: formatMoneyCompact(cap.payrollDollars, scenarioId),
  });
  receipts.push({
    id: 'young-core',
    label: 'Young Core',
    detail: truncate(
      `${String(metrics.youngCoreCount)} player(s) age 25 or younger (${String(metrics.blueChipYoungCoreCount)} blue-chip); ${String(metrics.draftedYoungCoreCount)} drafted and retained.`,
    ),
    stat: `${String(metrics.youngCoreCount)} young`,
  });
  if (state.header.stretchBadges.length > 0) {
    const badges = state.header.stretchBadges.slice(-6);
    receipts.push({
      id: 'stretch-badges',
      label: 'Stretch Badges',
      detail: truncate(badges.map((badge) => badge.label).join(' · ')),
      stat: `${String(state.header.stretchBadges.length)} earned`,
    });
  }
  const summary = `${String(metrics.totalWins)}-${String(metrics.totalLosses)} across ${String(state.history.length)} season(s), ${String(metrics.playoffBerths)} playoff berth(s), ${String(metrics.seriesWins)} series win(s), ${String(metrics.titles)} title(s).`;
  return hotSeatReportCardSchema.parse({
    grade,
    score,
    mandateMet: mandate.met,
    headline: `${grade} — ${mandate.met ? 'Mandate Met' : 'Mandate Missed'}`,
    summary: truncate(summary),
    receipts: receipts.slice(0, 8),
    mandateEvidence: truncate(mandate.evidence),
    scoreBreakdown,
    ...(policy.gradeNote === null ? {} : { gradeNote: policy.gradeNote }),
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
