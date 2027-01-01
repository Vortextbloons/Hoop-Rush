import {
  type LeaguePlayoffFinish,
  type RebuildRushBonusDefinition,
  type RebuildRushBonusProgress,
  type RebuildRushBonusStatus,
  type RebuildRushChallengeState,
  type RebuildRushCondition,
  type RebuildRushObjectiveDefinition,
  type RebuildRushObjectiveProgress,
  type RebuildRushResult,
  type RebuildRushRestriction,
  type RebuildRushScenarioDefinition,
  type RebuildRushSnapshot,
  type RebuildRushSnapshotPick,
  type RebuildRushTimelineEntry,
  type SeasonKey,
  type UniversePlayer,
  type UniverseSeasonArchive,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { computeUniverseStandings } from '../../projections.ts';
import { buildUniverseCapSummary } from '../../insights.ts';
import { universeRegularStatsStintRows } from '../../stats-rows.ts';
import { seriesWinnerOf, winsNeededForBestOf } from '../../../league/playoffs.ts';
import { clamp, round1 } from '../../util.ts';
import { rebuildRushPlayerId } from './players.ts';
import { freezeRebuildRushChallenge } from './lifecycle.ts';

const SERIES_WINS_NEEDED = winsNeededForBestOf(7);

export function rebuildRushSeasonIndexOf(state: Pick<UniverseState, 'seasonYear' | 'header'>): number {
  return Math.max(1, state.seasonYear - state.header.startedSeasonYear + 1);
}

export function rebuildRushDraftedIdsOf(state: UniverseState): Set<string> {
  const ids = new Set<string>();
  for (const entry of state.gmLedger) {
    if (entry.kind !== 'draft-pick' || entry.teamId !== state.userTeamId) continue;
    ids.add(entry.prospectId);
    if (entry.historicalPlayerId !== undefined) ids.add(entry.historicalPlayerId);
  }
  return ids;
}

export function rebuildRushDraftedPlayerSummary(state: UniverseState): {
  readonly bestOverall: number;
  readonly bestName: string | null;
  readonly rotationCount: number;
} {
  const draftedIds = rebuildRushDraftedIdsOf(state);
  // Homegrown credit follows drafted players who are still on your roster:
  // a star traded away or sitting in the free-agent pool no longer develops
  // for your franchise or counts toward rotation depth.
  const drafted = state.players.filter((player) => player.teamId === state.userTeamId && draftedIds.has(player.playerId));
  let bestOverall = 0;
  let bestName: string | null = null;
  let rotationCount = 0;
  for (const player of drafted) {
    const overall = player.summaryRatings.overallRating;
    if (overall > bestOverall) {
      bestOverall = overall;
      bestName = player.displayName;
    }
    if (overall >= 70) rotationCount += 1;
  }
  return { bestOverall, bestName, rotationCount };
}

export function rebuildRushPlayoffSeriesWinsFor(playoffs: UniverseState['playoffs'], teamId: string): number {
  if (playoffs === null) return 0;
  let wins = 0;
  for (const series of playoffs.series) {
    if (series.highTeamId !== teamId && series.lowTeamId !== teamId) continue;
    if (seriesWinnerOf(series, SERIES_WINS_NEEDED) === teamId) wins += 1;
  }
  return wins;
}

export function rebuildRushArchiveSeriesWins(archive: UniverseSeasonArchive): number {
  if (archive.playoffs !== null) {
    const actual = rebuildRushPlayoffSeriesWinsFor(archive.playoffs, archive.userTeamId);
    if (actual > 0 || archive.userPlayoffFinish === 'first-round' || archive.userPlayoffFinish === 'missed') return actual;
  }
  const totalRounds = archive.playoffs?.totalRounds ?? 4;
  const finish = archive.userPlayoffFinish;
  if (finish === 'champion') return totalRounds;
  if (finish === 'finals') return Math.max(0, totalRounds - 1);
  if (finish === 'conference-finals') return Math.max(0, totalRounds - 2);
  if (finish === 'semifinals') return Math.max(0, totalRounds - 3);
  return 0;
}

export function rebuildRushCareerSeriesWins(state: UniverseState): number {
  let total = 0;
  for (const archive of state.history) total += rebuildRushArchiveSeriesWins(archive);
  if (state.seasonYear === state.header.startedSeasonYear || state.history.every((archive) => archive.seasonKey !== state.seasonKey)) {
    total += rebuildRushPlayoffSeriesWinsFor(state.playoffs, state.userTeamId);
  }
  return total;
}

function liveRecord(state: UniverseState): { readonly wins: number; readonly losses: number } {
  const standings = computeUniverseStandings(state);
  const row = [...standings.east, ...standings.west].find((entry) => entry.teamId === state.userTeamId);
  return { wins: row?.wins ?? 0, losses: row?.losses ?? 0 };
}

export function rebuildRushTeamReboundingStandings(state: UniverseState): { readonly rank: number; readonly average: number } | null {
  // Stint rows credit each rebound to the team it was recorded for, so
  // acquiring (or trading away) a rebounder mid-season cannot move another
  // club's accumulated rebounds into this team's challenge standing.
  const rows = universeRegularStatsStintRows(state);
  if (rows.length === 0) return null;
  const reboundsByTeam = new Map<string, number>();
  const gamesByTeam = new Map<string, number>();
  for (const team of state.teams) {
    reboundsByTeam.set(team.teamId, 0);
    gamesByTeam.set(team.teamId, 0);
  }
  for (const row of rows) {
    if (!reboundsByTeam.has(row.teamId)) continue;
    reboundsByTeam.set(row.teamId, (reboundsByTeam.get(row.teamId) ?? 0) + row.rebounds);
  }
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    for (const teamId of [game.homeTeamId, game.awayTeamId]) {
      if (gamesByTeam.has(teamId)) gamesByTeam.set(teamId, (gamesByTeam.get(teamId) ?? 0) + 1);
    }
  }
  const entries = [...state.teams].map((team) => {
    const total = reboundsByTeam.get(team.teamId) ?? 0;
    const games = gamesByTeam.get(team.teamId) ?? 0;
    return { teamId: team.teamId, average: games > 0 ? total / games : 0 };
  });
  entries.sort((left, right) => right.average - left.average || left.teamId.localeCompare(right.teamId));
  const index = entries.findIndex((entry) => entry.teamId === state.userTeamId);
  if (index < 0) return null;
  return { rank: index + 1, average: round1(entries[index]?.average ?? 0) };
}

function finishLabel(finish: LeaguePlayoffFinish, champion: boolean): string {
  if (champion || finish === 'champion') return 'NBA champion';
  if (finish === 'finals') return 'NBA Finals';
  if (finish === 'conference-finals') return 'conference finals';
  if (finish === 'semifinals') return 'conference semifinals';
  if (finish === 'first-round') return 'first round';
  return 'missed playoffs';
}

function activeRoundFinish(state: UniverseState): LeaguePlayoffFinish {
  const playoffs = state.playoffs;
  if (playoffs === null) return 'missed';
  if (playoffs.userFinish !== null) return playoffs.userFinish;
  const userSeries = playoffs.series.filter((series) => series.highTeamId === state.userTeamId || series.lowTeamId === state.userTeamId);
  if (userSeries.length === 0) return 'missed';
  const maxRound = Math.max(...userSeries.map((series) => series.round));
  if (maxRound >= playoffs.totalRounds) return 'finals';
  if (maxRound === playoffs.totalRounds - 1) return 'conference-finals';
  if (maxRound === playoffs.totalRounds - 2) return 'semifinals';
  return 'first-round';
}

export function buildRebuildRushTimelineEntry(state: UniverseState): RebuildRushTimelineEntry {
  const record = liveRecord(state);
  const cap = buildUniverseCapSummary(state);
  const rebounding = rebuildRushTeamReboundingStandings(state);
  const finish = activeRoundFinish(state);
  const champion = state.playoffs?.championTeamId === state.userTeamId || finish === 'champion';
  const playoffFinish: LeaguePlayoffFinish = champion ? 'champion' : finish;
  const playoffBerth = playoffFinish !== 'missed';
  const seriesWins =
    rebuildRushCareerSeriesWins(state) - state.history.reduce((sum, archive) => sum + rebuildRushArchiveSeriesWins(archive), 0);
  const capLineDollars = cap.capLineDollars ?? 0;
  const taxLineDollars = cap.taxLineDollars ?? 0;
  const belowTax = cap.payrollDollars < taxLineDollars;
  const belowCap = cap.payrollDollars < capLineDollars;
  const headline = `${String(record.wins)}-${String(record.losses)}, ${finishLabel(playoffFinish, champion)}`;
  return {
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    wins: record.wins,
    losses: record.losses,
    playoffFinish,
    playoffBerth,
    seriesWins: Math.max(0, seriesWins),
    titles: champion ? 1 : 0,
    champion,
    belowTax,
    belowCap,
    payrollDollars: cap.payrollDollars,
    salaryCapDollars: capLineDollars,
    taxLineDollars,
    reboundingRank: rebounding?.rank ?? null,
    reboundingAverage: rebounding?.average ?? null,
    headline,
  };
}

export function rebuildRushOwnedFirstRoundPicks(state: UniverseState, withinYears = 5): RebuildRushSnapshotPick[] {
  const lastYear = state.seasonYear + withinYears;
  return state.draftAssets
    .filter(
      (asset): asset is Extract<typeof asset, { kind: 'pick' }> =>
        asset.kind === 'pick' &&
        asset.round === 1 &&
        asset.ownerTeamId === state.userTeamId &&
        asset.draftYear > state.seasonYear &&
        asset.draftYear <= lastYear,
    )
    .map((asset) => {
      const team = state.teams.find((entry) => entry.teamId === asset.originalTeamId);
      return {
        draftYear: asset.draftYear,
        originalTeamId: asset.originalTeamId,
        label: `${String(asset.draftYear)} 1st (${team?.abbreviation ?? asset.originalTeamId})`,
      };
    })
    .sort((left, right) => left.draftYear - right.draftYear || left.originalTeamId.localeCompare(right.originalTeamId));
}

export function buildRebuildRushSnapshot(
  state: UniverseState,
  challenge: Pick<RebuildRushChallengeState, 'originalPlayers'>,
): RebuildRushSnapshot {
  const cap = buildUniverseCapSummary(state);
  const roster = state.players
    .filter((player) => player.teamId === state.userTeamId)
    .sort(
      (left, right) =>
        right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
    );
  const originalIds = new Set(challenge.originalPlayers.map((player) => player.playerId as string));
  const picks = rebuildRushOwnedFirstRoundPicks(state, 5);
  const averageOverall =
    roster.length === 0 ? 0 : round1(roster.reduce((sum, player) => sum + player.summaryRatings.overallRating, 0) / roster.length);
  const currentRecord = liveRecord(state);
  return {
    seasonKey: state.seasonKey,
    seasonYear: state.seasonYear,
    wins: currentRecord.wins,
    losses: currentRecord.losses,
    payrollDollars: cap.payrollDollars,
    capSpaceDollars: cap.capSpaceDollars,
    capLineDollars: cap.capLineDollars ?? 0,
    taxLineDollars: cap.taxLineDollars ?? 0,
    tier: cap.tier,
    averageOverall,
    firstRoundPickCount: picks.length,
    firstRoundPicks: picks,
    roster: roster.map((player) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      age: clamp(Math.round(player.age), 18, 45),
      overall: clamp(Math.round(player.summaryRatings.overallRating), 0, 100),
      salaryDollars: Math.max(0, Math.round(player.contract.salaryDollars)),
      yearsRemaining: clamp(Math.round(player.contract.yearsRemaining), 1, 5),
      position: player.positions.primary,
      heightInches: player.heightInches,
      isOriginal: originalIds.has(player.playerId as string),
    })),
  };
}

export function rebuildRushOriginalPlayerId(definition: RebuildRushScenarioDefinition, contentId: string): string {
  return rebuildRushPlayerId(definition.id, contentId);
}

function userWonSeries(
  state: UniverseState,
): { readonly series: NonNullable<UniverseState['playoffs']>['series'][number]; readonly games: UniverseState['season']['games'] }[] {
  if (state.playoffs === null) return [];
  const won = [];
  for (const series of state.playoffs.series) {
    if (series.highTeamId !== state.userTeamId && series.lowTeamId !== state.userTeamId) continue;
    if (seriesWinnerOf(series, SERIES_WINS_NEEDED) !== state.userTeamId) continue;
    const games = state.season.games.filter((game) => game.phase === 'playoff' && game.seriesId === series.seriesId);
    won.push({ series, games });
  }
  return won;
}

function tradeHasFirstRoundOutgoing(
  state: UniverseState,
  challenge: RebuildRushChallengeState,
): { readonly violated: boolean; readonly detail: string } {
  const violations: string[] = [];
  for (const entry of state.gmLedger) {
    if (entry.kind !== 'trade') continue;
    const firstRound = entry.outgoingAssetLabels.filter((label) => /1st-round/i.test(label));
    if (firstRound.length > 0) {
      violations.push(`${entry.seasonKey}: ${firstRound.join(', ')}`);
    }
  }
  if (violations.length === 0 && challenge.tradeAudit?.firstRoundPickTraded === true) {
    violations.push('a draft-night or sign-and-trade first-round asset');
  }
  return violations.length > 0
    ? { violated: true, detail: `Traded away a first-round asset (${violations[0] ?? 'pick'}).` }
    : { violated: false, detail: 'No first-round pick or swap has been traded away.' };
}

function cleanBadContractTrades(state: UniverseState, challenge: RebuildRushChallengeState): { count: number; names: string[] } {
  const badNames = new Map(
    challenge.originalPlayers.filter((player) => player.isBadContract).map((player) => [player.displayName, player.displayName] as const),
  );
  const clean = new Set<string>(challenge.tradeAudit?.cleanBadContractPlayers ?? []);
  const draftPattern = /(1st|2nd)-round|\bround\b.*(pick|swap)/i;
  for (const entry of state.gmLedger) {
    if (entry.kind !== 'trade') continue;
    if (entry.outgoingAssetLabels.some((label) => draftPattern.test(label))) continue;
    for (const name of entry.outgoingPlayerNames) {
      if (badNames.has(name)) clean.add(name);
    }
  }
  return { count: clean.size, names: [...clean].sort() };
}

function retainPlayerProgress(
  state: UniverseState,
  definition: RebuildRushScenarioDefinition,
  contentId: string,
): { met: boolean; detail: string } {
  const playerId = rebuildRushOriginalPlayerId(definition, contentId);
  const player = state.players.find((entry) => entry.teamId === state.userTeamId && (entry.playerId as string) === playerId);
  const contentName = definition.roster.players.find((entry) => entry.id === contentId)?.displayName ?? contentId;
  return player === undefined
    ? { met: false, detail: `${contentName} is no longer on the roster.` }
    : {
        met: true,
        detail: `${contentName} is on the roster — his contract is guaranteed while this objective is active and renews for a year instead of letting him enter free agency.`,
      };
}

function playerPpgProgress(
  state: UniverseState,
  definition: RebuildRushScenarioDefinition,
  condition: Extract<RebuildRushCondition, { type: 'player-ppg' }>,
): { met: boolean; value: number; detail: string } {
  const rows = state.season.regularPlayerStats ?? (state.season.completedRegularSlots >= 82 ? state.season.playerStats : []);
  const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
  const row = rows.find((entry) => entry.playerId === playerId);
  if (row === undefined || row.gamesPlayed === 0) {
    return { met: false, value: 0, detail: 'No completed regular-season sample yet.' };
  }
  const ppg = round1(row.points / row.gamesPlayed);
  const mpg = round1(row.seconds / 60 / row.gamesPlayed);
  const met = row.gamesPlayed >= condition.minGames && mpg >= condition.minMpg && ppg >= condition.ppg;
  return {
    met,
    value: ppg,
    detail: `${String(ppg)} PPG in ${String(row.gamesPlayed)} games (${String(mpg)} MPG; need ${String(condition.ppg)} PPG, ${String(condition.minGames)} GP, ${String(condition.minMpg)} MPG).`,
  };
}

interface ConditionResult {
  readonly met: boolean;
  readonly value: number;
  readonly target: number;
  readonly detail: string;
  readonly achievedSeasonKey?: SeasonKey | null;
}

function evaluateCondition(input: {
  readonly state: UniverseState;
  readonly definition: RebuildRushScenarioDefinition;
  readonly challenge: RebuildRushChallengeState;
  readonly condition: RebuildRushCondition;
  readonly previousAchievedSeasonKey?: SeasonKey | null;
}): ConditionResult {
  const { state, definition, challenge, condition } = input;
  const logs = challenge.seasonLog;
  const live = liveRecord(state);
  const maxSeasonWins = Math.max(live.wins, ...logs.map((entry) => entry.wins));
  const bestWinsEntry = [...logs].sort((a, b) => b.wins - a.wins)[0];
  const currentSeasonKey = state.seasonKey;
  const progress = (
    met: boolean,
    value: number,
    target: number,
    detail: string,
    achievedSeasonKey?: SeasonKey | null,
  ): ConditionResult => ({ met, value, target, detail, ...(achievedSeasonKey === undefined ? {} : { achievedSeasonKey }) });
  switch (condition.type) {
    case 'season-wins': {
      const achievedKey =
        live.wins >= condition.wins
          ? currentSeasonKey
          : bestWinsEntry !== undefined && bestWinsEntry.wins >= condition.wins
            ? bestWinsEntry.seasonKey
            : (input.previousAchievedSeasonKey ?? null);
      return progress(
        maxSeasonWins >= condition.wins,
        maxSeasonWins,
        condition.wins,
        `Best regular season: ${String(maxSeasonWins)} wins (target ${String(condition.wins)}).`,
        achievedKey,
      );
    }
    case 'make-playoffs': {
      const made =
        state.playoffs !== null && state.playoffs.userFinish !== 'missed'
          ? true
          : state.playoffs !== null &&
            state.playoffs.series.some((series) => series.highTeamId === state.userTeamId || series.lowTeamId === state.userTeamId);
      const archived = [...state.history].reverse().find((archive) => archive.userPlayoffFinish !== 'missed');
      const seasonLogBerth = [...logs].reverse().find((entry) => entry.playoffBerth);
      const met = made || archived !== undefined || seasonLogBerth !== undefined;
      const achievedKey = made
        ? currentSeasonKey
        : (archived?.seasonKey ?? seasonLogBerth?.seasonKey ?? input.previousAchievedSeasonKey ?? null);
      return progress(met, met ? 1 : 0, 1, met ? `Qualified in ${achievedKey ?? currentSeasonKey}.` : 'No playoff berth yet.', achievedKey);
    }
    case 'win-playoff-series': {
      const count = rebuildRushCareerSeriesWins(state);
      return progress(
        count >= condition.count,
        count,
        condition.count,
        `${String(count)} playoff series win(s) (target ${String(condition.count)}).`,
        count >= condition.count ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'reach-conference-finals': {
      const playoffs = state.playoffs;
      const cfRound = playoffs === null ? null : Math.max(1, playoffs.totalRounds - 1);
      const reachedNow =
        playoffs !== null &&
        ((playoffs.userFinish !== null && ['conference-finals', 'finals', 'champion'].includes(playoffs.userFinish)) ||
          (cfRound !== null &&
            playoffs.series.some(
              (series) => (series.highTeamId === state.userTeamId || series.lowTeamId === state.userTeamId) && series.round >= cfRound,
            )));
      const archived = [...state.history]
        .reverse()
        .find(
          (archive) =>
            archive.championTeamId === state.userTeamId || ['conference-finals', 'finals', 'champion'].includes(archive.userPlayoffFinish),
        );
      const met = reachedNow || archived !== undefined;
      const achievedKey = reachedNow ? currentSeasonKey : (archived?.seasonKey ?? input.previousAchievedSeasonKey ?? null);
      return progress(
        met,
        met ? 1 : 0,
        1,
        met ? `Reached the conference finals in ${achievedKey ?? currentSeasonKey}.` : 'Have not reached the conference finals yet.',
        achievedKey,
      );
    }
    case 'season-below-luxury-tax': {
      const entry = [...logs].reverse().find((log) => log.belowTax);
      const achievedKey = entry?.seasonKey ?? input.previousAchievedSeasonKey ?? null;
      const cap = buildUniverseCapSummary(state);
      const detail = entry
        ? `Finished ${entry.seasonKey} below the tax with $${(entry.payrollDollars / 1_000_000).toFixed(1)}M payroll (tax line $${(entry.taxLineDollars / 1_000_000).toFixed(1)}M).`
        : `Current payroll $${(cap.payrollDollars / 1_000_000).toFixed(1)}M vs. tax line $${((cap.taxLineDollars ?? 0) / 1_000_000).toFixed(1)}M — finish a season to lock it in.`;
      return progress(entry !== undefined, entry !== undefined ? 1 : 0, 1, detail, achievedKey);
    }
    case 'season-winning-record': {
      const entry = [...logs].reverse().find((log) => log.wins > log.losses);
      const achievedKey = entry?.seasonKey ?? input.previousAchievedSeasonKey ?? null;
      return progress(
        entry !== undefined,
        entry?.wins ?? 0,
        Math.max(1, live.wins),
        entry ? `Winning record in ${entry.seasonKey}: ${String(entry.wins)}-${String(entry.losses)}.` : 'No completed winning season yet.',
        achievedKey,
      );
    }
    case 'own-first-round-picks': {
      const picks = rebuildRushOwnedFirstRoundPicks(state, condition.withinYears);
      const met = picks.length >= condition.count;
      return progress(
        met,
        picks.length,
        condition.count,
        `${String(picks.length)} first-round pick(s) owned in the next ${String(condition.withinYears)} drafts${picks.length > 0 ? `: ${picks.map((pick) => pick.label).join(', ')}` : ''}.`,
        met ? (input.previousAchievedSeasonKey ?? null) : null,
      );
    }
    case 'playoff-series-below-tax': {
      // Financial checks read only the finalized season log. Live payroll or
      // mid-series state never award or deny a completed-season financial feat.
      const bestBelowTax = logs
        .filter((log) => log.belowTax)
        .sort((left, right) => right.seriesWins - left.seriesWins || right.seasonYear - left.seasonYear)[0];
      const met = bestBelowTax !== undefined && bestBelowTax.seriesWins >= condition.count;
      const achievedKey = met ? (bestBelowTax?.seasonKey ?? input.previousAchievedSeasonKey ?? null) : null;
      return progress(
        met,
        bestBelowTax?.seriesWins ?? 0,
        condition.count,
        met
          ? `Won ${String(bestBelowTax?.seriesWins ?? 0)} playoff series while below the tax in ${bestBelowTax?.seasonKey ?? 'a finalized season'}.`
          : bestBelowTax === undefined
            ? `Need ${String(condition.count)} playoff series win(s) in a season finalized below the tax — no finalized below-tax season yet.`
            : `Best finalized below-tax season won ${String(bestBelowTax.seriesWins)} playoff series (${bestBelowTax.seasonKey}); need ${String(condition.count)}.`,
        achievedKey,
      );
    }
    case 'never-trade-first-round-pick': {
      const result = tradeHasFirstRoundOutgoing(state, challenge);
      return progress(!result.violated, result.violated ? 1 : 0, 0, result.detail, null);
    }
    case 'trade-original-bad-contract-clean': {
      const clean = cleanBadContractTrades(state, challenge);
      const met = clean.count >= condition.count;
      return progress(
        met,
        clean.count,
        condition.count,
        met
          ? `Traded ${clean.names.join(', ')} without attaching draft assets.`
          : `${String(clean.count)} of ${String(condition.count)} original bad contract(s) moved without attaching draft assets.`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'season-wins-below-cap': {
      const entry = [...logs].reverse().find((log) => log.belowCap && log.wins >= condition.wins);
      const achievedKey = entry?.seasonKey ?? input.previousAchievedSeasonKey ?? null;
      return progress(
        entry !== undefined,
        entry?.wins ?? 0,
        condition.wins,
        entry
          ? `${String(entry.wins)} wins below the cap in ${entry.seasonKey}.`
          : `Need ${String(condition.wins)} wins in a season finished below the salary cap.`,
        achievedKey,
      );
    }
    case 'season-rebounding-rank': {
      const ranked = logs.filter((log) => log.reboundingRank !== null);
      const best = [...ranked].sort((a, b) => (a.reboundingRank ?? 30) - (b.reboundingRank ?? 30))[0];
      const met = best !== undefined && (best.reboundingRank ?? 30) <= condition.rank;
      const achievedKey = met ? (best?.seasonKey ?? input.previousAchievedSeasonKey ?? null) : null;
      return progress(
        met,
        best?.reboundingRank ?? 31,
        condition.rank,
        best === undefined
          ? 'No completed season rebounding rank yet.'
          : `Best team rebounding rank: #${String(best.reboundingRank)} (${String(best.reboundingAverage ?? 0)} RPG) in ${best.seasonKey} — target top ${String(condition.rank)}.`,
        achievedKey,
      );
    }
    case 'retain-player': {
      const result = retainPlayerProgress(state, definition, condition.playerId);
      return progress(result.met, result.met ? 1 : 0, 1, result.detail, null);
    }
    case 'retain-original-player': {
      const retained = state.players.filter(
        (player) =>
          player.teamId === state.userTeamId && challenge.originalPlayers.some((original) => original.playerId === player.playerId),
      );
      const met = retained.length > 0;
      return progress(
        met,
        retained.length,
        1,
        met
          ? `Original player(s) still on roster: ${retained.map((player) => player.displayName).join(', ')}.`
          : 'No original players remain on the roster.',
        null,
      );
    }
    case 'drafted-player-overall': {
      const drafted = rebuildRushDraftedPlayerSummary(state);
      const met = drafted.bestOverall >= condition.overall;
      return progress(
        met,
        drafted.bestOverall,
        condition.overall,
        drafted.bestName === null
          ? 'No drafted player on record yet.'
          : `Best drafted player: ${drafted.bestName} at ${String(drafted.bestOverall)} OVR (target ${String(condition.overall)}).`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'player-ppg': {
      const result = playerPpgProgress(state, definition, condition);
      return progress(
        result.met,
        result.value,
        condition.ppg,
        result.detail,
        result.met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'playoff-series-win-original-position': {
      const originalIds = new Set(
        challenge.originalPlayers
          .filter(
            (player) =>
              condition.positions.includes(player.position) &&
              player.playablePositions.some((position) => condition.positions.includes(position)),
          )
          .map((player) => player.playerId as string),
      );
      let met = false;
      let qualifiedNames: string[] = [];
      for (const { games } of userWonSeries(state)) {
        const secondsByPlayer = new Map<string, number>();
        for (const game of games) {
          for (const line of game.boxScore ?? []) {
            secondsByPlayer.set(line.playerId, (secondsByPlayer.get(line.playerId) ?? 0) + line.seconds);
          }
        }
        const qualified = [...originalIds]
          .filter((playerId) => (secondsByPlayer.get(playerId) ?? 0) >= condition.minMinutes * 60)
          .map((playerId) => challenge.originalPlayers.find((player) => (player.playerId as string) === playerId)?.displayName ?? playerId);
        if (qualified.length >= condition.count) {
          met = true;
          qualifiedNames = qualified;
          break;
        }
      }
      const currentKey = state.seasonKey;
      return progress(
        met,
        qualifiedNames.length,
        condition.count,
        met
          ? `Won a playoff series with ${qualifiedNames.join(', ')} logging minutes.`
          : `Need ${String(condition.count)} original guards logging ${String(condition.minMinutes)}+ total series minutes in a playoff series win.`,
        met ? (input.previousAchievedSeasonKey ?? currentKey) : null,
      );
    }
    case 'playoff-series-win-player-minutes': {
      const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
      const contentName = definition.roster.players.find((player) => player.id === condition.playerId)?.displayName ?? condition.playerId;
      let bestGames = 0;
      let bestMpg = 0;
      let met = false;
      for (const { games } of userWonSeries(state)) {
        let totalSeconds = 0;
        let appearances = 0;
        for (const game of games) {
          const line = (game.boxScore ?? []).find((entry) => (entry.playerId as string) === playerId);
          if (line !== undefined && line.seconds > 0) {
            appearances += 1;
            totalSeconds += line.seconds;
          }
        }
        const mpg = appearances > 0 ? totalSeconds / 60 / appearances : 0;
        if (mpg > bestMpg || (mpg === bestMpg && appearances > bestGames)) {
          bestGames = appearances;
          bestMpg = mpg;
        }
        if (appearances >= condition.minGames && mpg >= condition.minMpg) {
          met = true;
          break;
        }
      }
      return progress(
        met,
        round1(bestMpg),
        condition.minMpg,
        met
          ? `${contentName} averaged ${round1(bestMpg).toFixed(1)} MPG across ${String(bestGames)} games in a won series.`
          : `${contentName}: best won-series line ${round1(bestMpg).toFixed(1)} MPG in ${String(bestGames)} game(s) (need ${String(condition.minMpg)} MPG in ${String(condition.minGames)}+ games).`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
  }
}

function isCurrentStateCondition(condition: RebuildRushCondition): boolean {
  return condition.type === 'retain-player' || condition.type === 'own-first-round-picks' || condition.type === 'retain-original-player';
}

function isRestrictionCondition(condition: RebuildRushCondition): boolean {
  return condition.type === 'never-trade-first-round-pick';
}

/**
 * Completion waits for the season's playoffs to finish. Simulating a season in
 * one batch or in incremental commands then freezes the exact same state and
 * grades the same evidence.
 */
export function rebuildRushDefersCompletion(state: UniverseState): boolean {
  if (state.phase === 'regular-season') return true;
  if (state.phase !== 'playoffs') return false;
  return state.playoffs === null || state.playoffs.championTeamId === null;
}

function activeOriginalPlayers(state: UniverseState, challenge: RebuildRushChallengeState): UniversePlayer[] {
  const originalIds = new Set(challenge.originalPlayers.map((player) => player.playerId as string));
  const byId = new Map<string, UniversePlayer>();
  for (const player of [...state.players, ...state.freeAgentPlayers]) {
    if (originalIds.has(player.playerId)) byId.set(player.playerId, player);
  }
  return [...byId.values()];
}

function permanentlyMissedBonus(input: {
  readonly state: UniverseState;
  readonly definition: RebuildRushScenarioDefinition;
  readonly challenge: RebuildRushChallengeState;
  readonly bonus: RebuildRushBonusDefinition;
}): boolean {
  const { state, definition, challenge, bonus } = input;
  const condition = bonus.condition;
  const activeOriginalIds = new Set(activeOriginalPlayers(state, challenge).map((player) => player.playerId as string));
  switch (condition.type) {
    case 'never-trade-first-round-pick': {
      const violation = tradeHasFirstRoundOutgoing(state, challenge);
      return violation.violated;
    }
    case 'retain-original-player':
      return challenge.originalPlayers.every((player) => !activeOriginalIds.has(player.playerId));
    case 'playoff-series-win-original-position': {
      const eligible = challenge.originalPlayers.filter(
        (player) =>
          condition.positions.includes(player.position) &&
          player.playablePositions.some((position) => condition.positions.includes(position)) &&
          activeOriginalIds.has(player.playerId),
      );
      return eligible.length < condition.count;
    }
    case 'playoff-series-win-player-minutes': {
      const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
      return !activeOriginalIds.has(playerId);
    }
    case 'player-ppg': {
      const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
      return !activeOriginalIds.has(playerId);
    }
    case 'trade-original-bad-contract-clean': {
      const badNames = new Set(challenge.originalPlayers.filter((player) => player.isBadContract).map((player) => player.displayName));
      const activeBad = [...state.players, ...state.freeAgentPlayers].filter((player) => badNames.has(player.displayName));
      return activeBad.length < condition.count;
    }
    default:
      return false;
  }
}

export interface RebuildRushReconcileResult {
  readonly completed: boolean;
  readonly newlyEarnedBonusIds: readonly string[];
  readonly result: RebuildRushResult | null;
}

export function reconcileRebuildRushProgress(input: {
  readonly state: UniverseState;
  readonly definition: RebuildRushScenarioDefinition;
  readonly persist: boolean;
}): RebuildRushReconcileResult {
  const { state, definition, persist } = input;
  const challenge = state.challenge;
  if (challenge === undefined || challenge.scenarioId !== definition.id) {
    return { completed: false, newlyEarnedBonusIds: [], result: null };
  }
  if (challenge.frozenResult !== null) {
    return { completed: false, newlyEarnedBonusIds: [], result: challenge.frozenResult };
  }
  const next: RebuildRushChallengeState = persist ? challenge : structuredClone(challenge);
  const existingObjectives = new Map(next.objectives.map((entry) => [entry.id, entry]));
  const existingBonuses = new Map(next.bonuses.map((entry) => [entry.id, entry]));
  const objectives: RebuildRushObjectiveProgress[] = definition.objectives.map((objective: RebuildRushObjectiveDefinition) => {
    const previous = existingObjectives.get(objective.id);
    const evaluated = evaluateCondition({
      state,
      definition,
      challenge: next,
      condition: objective.condition,
      previousAchievedSeasonKey: previous?.achievedSeasonKey ?? null,
    });
    if (!isCurrentStateCondition(objective.condition) && previous?.met === true) {
      return {
        id: objective.id,
        met: true,
        value: Math.max(previous.value, evaluated.value),
        target: evaluated.target,
        detail: evaluated.met ? evaluated.detail : previous.detail,
        achievedSeasonKey: previous.achievedSeasonKey,
      };
    }
    return {
      id: objective.id,
      met: evaluated.met,
      value: evaluated.value,
      target: evaluated.target,
      detail: evaluated.detail,
      achievedSeasonKey: evaluated.met ? (evaluated.achievedSeasonKey ?? previous?.achievedSeasonKey ?? null) : null,
    };
  });
  const newlyEarnedBonusIds: string[] = [];
  const bonusEvaluations = new Map<string, ReturnType<typeof evaluateCondition>>();
  const bonuses: RebuildRushBonusProgress[] = definition.bonuses.map((bonus: RebuildRushBonusDefinition) => {
    const previous = existingBonuses.get(bonus.id);
    const evaluated = evaluateCondition({
      state,
      definition,
      challenge: next,
      condition: bonus.condition,
      previousAchievedSeasonKey: previous?.earnedSeasonKey ?? null,
    });
    bonusEvaluations.set(bonus.id, evaluated);
    const restriction = isRestrictionCondition(bonus.condition);
    const currentState = isCurrentStateCondition(bonus.condition);
    let earned: boolean;
    let earnedSeasonKey: SeasonKey | null;
    let status: RebuildRushBonusStatus;
    let detail = evaluated.detail;
    let value = evaluated.value;
    if (restriction || currentState) {
      // Current-state requirements and continuous restrictions only lock in
      // when the challenge freezes at completion.
      if (evaluated.met) {
        earned = false;
        earnedSeasonKey = null;
        status = 'on-track';
        detail = `On track (locked in at completion): ${evaluated.detail}`.slice(0, 320);
      } else {
        const missed = restriction || permanentlyMissedBonus({ state, definition, challenge: next, bonus });
        earned = false;
        earnedSeasonKey = null;
        status = missed ? 'permanently-missed' : 'unmet';
        detail = (missed ? `No longer achievable: ${evaluated.detail}` : evaluated.detail).slice(0, 320);
      }
    } else if (previous?.earned === true) {
      earned = true;
      earnedSeasonKey = previous.earnedSeasonKey;
      status = 'earned';
      value = Math.max(previous.value, evaluated.value);
      detail = evaluated.met ? evaluated.detail : previous.detail;
    } else if (evaluated.met) {
      earned = true;
      earnedSeasonKey = evaluated.achievedSeasonKey ?? state.seasonKey;
      status = 'earned';
    } else {
      earned = false;
      earnedSeasonKey = null;
      const missed = permanentlyMissedBonus({ state, definition, challenge: next, bonus });
      status = missed ? 'permanently-missed' : 'unmet';
      detail = (missed ? `No longer achievable: ${evaluated.detail}` : evaluated.detail).slice(0, 320);
    }
    if (earned && previous?.earned !== true) newlyEarnedBonusIds.push(bonus.id);
    return { id: bonus.id, earned, status, points: bonus.points, value, target: evaluated.target, detail, earnedSeasonKey };
  });
  const restrictions: RebuildRushRestriction[] = definition.bonuses
    .filter((bonus) => isRestrictionCondition(bonus.condition))
    .map((bonus) => {
      const previous = next.restrictions.find((entry) => entry.id === bonus.id);
      const evaluated = evaluateCondition({ state, definition, challenge: next, condition: bonus.condition });
      const violated = previous?.violated === true || !evaluated.met;
      return {
        id: bonus.id,
        violated,
        detail: violated ? `Restriction violated: ${evaluated.detail}` : (previous?.detail ?? evaluated.detail),
        seasonKey: violated ? (previous?.seasonKey ?? state.seasonKey) : null,
      };
    });
  next.objectives = objectives;
  next.bonuses = bonuses;
  next.restrictions = restrictions;
  const allMandatoryMet = objectives.every((objective) => objective.met);
  const defersCompletion = allMandatoryMet && rebuildRushDefersCompletion(state);
  if (!persist) {
    return {
      completed: allMandatoryMet && !defersCompletion,
      newlyEarnedBonusIds,
      result: allMandatoryMet && !defersCompletion ? challenge.frozenResult : null,
    };
  }
  const stateChallenge = state.challenge as RebuildRushChallengeState;
  stateChallenge.objectives = objectives;
  stateChallenge.bonuses = bonuses;
  stateChallenge.restrictions = restrictions;
  if (allMandatoryMet && !defersCompletion) {
    const finalizedBonuses = bonuses.map((bonus, index) => {
      const definitionBonus = definition.bonuses[index]!;
      if (!isCurrentStateCondition(definitionBonus.condition) && !isRestrictionCondition(definitionBonus.condition)) return bonus;
      const evaluated = bonusEvaluations.get(bonus.id)!;
      const earned = evaluated.met;
      const status: RebuildRushBonusStatus = earned
        ? 'earned'
        : isRestrictionCondition(definitionBonus.condition) ||
            permanentlyMissedBonus({ state, definition, challenge: next, bonus: definitionBonus })
          ? 'permanently-missed'
          : 'unmet';
      if (earned && existingBonuses.get(bonus.id)?.earned !== true) newlyEarnedBonusIds.push(bonus.id);
      return {
        ...bonus,
        earned,
        status,
        value: evaluated.value,
        target: evaluated.target,
        earnedSeasonKey: earned ? state.seasonKey : null,
        detail: earned
          ? evaluated.detail
          : (status === 'permanently-missed' ? `No longer achievable: ${evaluated.detail}` : evaluated.detail).slice(0, 320),
      };
    });
    stateChallenge.bonuses = finalizedBonuses;
    const result = freezeRebuildRushChallenge(state, definition);
    return { completed: true, newlyEarnedBonusIds, result };
  }
  return { completed: false, newlyEarnedBonusIds, result: null };
}

export function rebuildRushConditionTarget(condition: RebuildRushCondition): number {
  switch (condition.type) {
    case 'season-wins':
      return condition.wins;
    case 'win-playoff-series':
      return condition.count;
    case 'own-first-round-picks':
      return condition.count;
    case 'playoff-series-below-tax':
      return condition.count;
    case 'trade-original-bad-contract-clean':
      return condition.count;
    case 'season-wins-below-cap':
      return condition.wins;
    case 'season-rebounding-rank':
      return condition.rank;
    case 'retain-player':
    case 'retain-original-player':
    case 'make-playoffs':
    case 'reach-conference-finals':
    case 'season-below-luxury-tax':
    case 'season-winning-record':
    case 'never-trade-first-round-pick':
      return 1;
    case 'drafted-player-overall':
      return condition.overall;
    case 'player-ppg':
      return condition.ppg;
    case 'playoff-series-win-original-position':
      return condition.count;
    case 'playoff-series-win-player-minutes':
      return condition.minMpg;
  }
}

export function userRosterPlayersOf(state: UniverseState): UniversePlayer[] {
  return state.players.filter((player) => player.teamId === state.userTeamId);
}
