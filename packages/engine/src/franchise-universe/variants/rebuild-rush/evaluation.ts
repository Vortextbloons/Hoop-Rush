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
  type RebuildRushRivalrySeason,
  type UniversePlayer,
  type UniverseSeasonArchive,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { computeUniverseStandings } from '../../projections.ts';
import { buildUniverseCapSummary } from '../../insights.ts';
import { rebuildRushDraftInfoForPlayer, buildRebuildRushRestrictionStatuses, rebuildRushRosterIsLegal } from './restrictions.ts';
import { rebuildRushDefinitionForState } from './catalog.ts';
import { universeRegularStatsRows, universeRegularStatsStintRows } from '../../stats-rows.ts';
import { buildUniverseAwardsView } from '../../awards.ts';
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
    if (entry.pickId.startsWith('udfa-')) continue;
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
  const rows = universeRegularStatsRows(state);
  const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
  const row = rows.find((entry) => entry.playerId === playerId);
  if (row === undefined || row.gamesPlayed === 0) {
    return { met: false, value: 0, detail: 'No regular-season sample yet.' };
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

function contentNameOf(definition: RebuildRushScenarioDefinition, contentId: string): string {
  return definition.roster.players.find((player) => player.id === contentId)?.displayName ?? contentId;
}

function onUserRoster(state: Pick<UniverseState, 'players' | 'userTeamId'>, playerId: string): boolean {
  return state.players.some((player) => player.teamId === state.userTeamId && String(player.playerId) === playerId);
}

function targetPlayerIdsFor(
  challenge: Pick<RebuildRushChallengeState, 'originalPlayers'>,
  definition: RebuildRushScenarioDefinition,
  target: { readonly playerId?: string | undefined; readonly group?: string | undefined },
): Set<string> {
  if (target.playerId !== undefined) return new Set([rebuildRushOriginalPlayerId(definition, target.playerId)]);
  if (target.group !== undefined) {
    return new Set(challenge.originalPlayers.filter((player) => player.group === target.group).map((player) => String(player.playerId)));
  }
  return new Set();
}

function targetLabelFor(
  challenge: Pick<RebuildRushChallengeState, 'originalPlayers'>,
  definition: RebuildRushScenarioDefinition,
  target: { readonly playerId?: string | undefined; readonly group?: string | undefined },
): string {
  if (target.playerId !== undefined) return contentNameOf(definition, target.playerId);
  if (target.group !== undefined) {
    const names = challenge.originalPlayers.filter((player) => player.group === target.group).map((player) => player.displayName);
    return names.join(', ') || target.group;
  }
  return 'User players';
}

interface ChampionshipSnapshot {
  readonly seasonKey: SeasonKey;
  readonly rosterIds: ReadonlySet<string> | null;
  readonly starters: readonly string[] | null;
}

function championshipSnapshots(state: UniverseState, challenge: RebuildRushChallengeState): ChampionshipSnapshot[] {
  const snapshots: ChampionshipSnapshot[] = [];
  for (const archive of state.history) {
    if (archive.championTeamId !== state.userTeamId) continue;
    const rosterIds = archive.playoffs?.championRosterPlayerIds;
    snapshots.push({
      seasonKey: archive.seasonKey,
      rosterIds: rosterIds === undefined ? null : new Set(rosterIds.map(String)),
      starters: null,
    });
  }
  if (state.playoffs?.championTeamId === state.userTeamId && !snapshots.some((entry) => entry.seasonKey === state.seasonKey)) {
    const rosterIds = state.playoffs.championRosterPlayerIds;
    const starters = (() => {
      const saved = (state.coaching.startingFive ?? []).map(String);
      if (saved.length >= 5) return saved.slice(0, 5);
      const playoffGames = state.season.games.filter(
        (game) =>
          game.phase === 'playoff' &&
          game.boxScore !== undefined &&
          (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId),
      );
      const last = playoffGames[playoffGames.length - 1];
      if (last?.boxScore === undefined) return [];
      return [...last.boxScore]
        .filter((line) => line.teamId === state.userTeamId)
        .sort((left, right) => right.seconds - left.seconds || String(left.playerId).localeCompare(String(right.playerId)))
        .slice(0, 5)
        .map((line) => String(line.playerId));
    })();
    snapshots.push({
      seasonKey: state.seasonKey,
      rosterIds:
        rosterIds === undefined
          ? new Set(state.players.filter((player) => player.teamId === state.userTeamId).map((player) => String(player.playerId)))
          : new Set(rosterIds.map(String)),
      starters,
    });
  }
  void challenge;
  return snapshots;
}

function bestSingleGameStat(
  state: UniverseState,
  targetIds: ReadonlySet<string>,
  stat: 'points' | 'rebounds' | 'assists',
): { readonly best: number; readonly seasonKey: SeasonKey | null } {
  let best = 0;
  let seasonKey: SeasonKey | null = null;
  for (const game of state.season.games) {
    for (const line of game.boxScore ?? []) {
      if (!targetIds.has(String(line.playerId))) continue;
      const value = stat === 'points' ? line.points : stat === 'rebounds' ? line.rebounds : line.assists;
      if (value > best) {
        best = value;
        seasonKey = state.seasonKey;
      }
    }
  }
  return { best, seasonKey };
}

function countDoubleDoubles(
  state: UniverseState,
  targetIds: ReadonlySet<string>,
): { readonly count: number; readonly best: number; readonly seasonKey: SeasonKey | null } {
  let count = 0;
  let best = 0;
  let seasonKey: SeasonKey | null = null;
  for (const game of state.season.games) {
    for (const line of game.boxScore ?? []) {
      if (!targetIds.has(String(line.playerId))) continue;
      const tens = [line.points >= 10, line.rebounds >= 10, line.assists >= 10].filter(Boolean).length;
      if (tens >= 2) {
        count += 1;
        seasonKey = state.seasonKey;
        best = Math.max(best, tens);
      }
    }
  }
  return { count, best, seasonKey };
}

function groupPpgProgress(
  state: UniverseState,
  challenge: RebuildRushChallengeState,
  definition: RebuildRushScenarioDefinition,
  group: string,
  minCount: number,
  ppg: number,
  minGames: number,
  minMpg: number,
): { readonly met: boolean; readonly value: number; readonly detail: string } {
  const targetIds = targetPlayerIdsFor(challenge, definition, { group });
  const rows = universeRegularStatsRows(state);
  const qualifiers: string[] = [];
  const summaries: string[] = [];
  for (const playerId of targetIds) {
    const row = rows.find((entry) => String(entry.playerId) === playerId);
    const player = challenge.originalPlayers.find((entry) => String(entry.playerId) === playerId);
    const name = player?.displayName ?? playerId;
    if (!onUserRoster(state, playerId)) {
      summaries.push(`${name}: not on roster`);
      continue;
    }
    if (row === undefined || row.gamesPlayed === 0) {
      summaries.push(`${name}: no sample`);
      continue;
    }
    const playerPpg = round1(row.points / row.gamesPlayed);
    const playerMpg = round1(row.seconds / 60 / row.gamesPlayed);
    const qualified = row.gamesPlayed >= minGames && playerMpg >= minMpg && playerPpg >= ppg;
    if (qualified) qualifiers.push(name);
    summaries.push(`${name}: ${String(playerPpg)} PPG (${String(row.gamesPlayed)} GP)`);
  }
  return {
    met: qualifiers.length >= minCount,
    value: qualifiers.length,
    detail: `${String(qualifiers.length)} of ${String(minCount)} ${group} players at ${String(ppg)}+ PPG (${String(minGames)}+ GP, ${String(minMpg)}+ MPG) — ${summaries.join('; ')}.`,
  };
}

function awardsForState(
  state: UniverseState,
): {
  readonly seasonKey: SeasonKey;
  readonly winners: readonly {
    readonly awardId: string;
    readonly playerId: string | null;
    readonly teamId: string;
    readonly title: string;
    readonly displayName: string | null;
  }[];
}[] {
  const results: {
    seasonKey: SeasonKey;
    winners: { awardId: string; playerId: string | null; teamId: string; title: string; displayName: string | null }[];
  }[] = [];
  for (const archive of state.history) {
    results.push({
      seasonKey: archive.seasonKey,
      winners: [
        ...archive.awards.map((award) => ({
          awardId: award.awardId,
          playerId: award.playerId === null ? null : String(award.playerId),
          teamId: String(award.teamId),
          title: award.title,
          displayName: award.displayName,
        })),
        ...(archive.honorTeams ?? []).flatMap((team) =>
          team.players.map((award) => ({
            awardId: team.id,
            playerId: award.playerId === null ? null : String(award.playerId),
            teamId: String(award.teamId),
            title: team.title,
            displayName: award.displayName,
          })),
        ),
      ],
    });
  }
  const view = buildUniverseAwardsView(state);
  const currentWinners = [
    ...view.winners.map((award) => ({
      awardId: award.awardId,
      playerId: award.playerId === null ? null : String(award.playerId),
      teamId: String(award.teamId),
      title: award.title,
      displayName: award.displayName,
    })),
    ...view.teams.flatMap((team) =>
      team.players.map((award) => ({
        awardId: team.id,
        playerId: award.playerId === null ? null : String(award.playerId),
        teamId: String(award.teamId),
        title: team.title,
        displayName: award.displayName,
      })),
    ),
  ];
  if (currentWinners.length > 0 && !results.some((entry) => entry.seasonKey === state.seasonKey)) {
    results.push({ seasonKey: state.seasonKey, winners: currentWinners });
  }
  return results;
}

function leaderForCategory(
  state: UniverseState,
  category: 'points' | 'rebounds' | 'assists',
): { readonly playerId: string; readonly displayName: string; readonly value: number; readonly seasonKey: SeasonKey } | null {
  const rows = universeRegularStatsRows(state).filter((row) => row.gamesPlayed >= 10);
  if (state.season.completedRegularSlots >= 82 && rows.length > 0) {
    const sorted = [...rows].sort((left, right) => {
      const leftValue = left[category] / left.gamesPlayed;
      const rightValue = right[category] / right.gamesPlayed;
      return rightValue - leftValue || String(left.playerId).localeCompare(String(right.playerId));
    });
    const top = sorted[0];
    if (top !== undefined) {
      return {
        playerId: String(top.playerId),
        displayName: state.players.find((player) => player.playerId === top.playerId)?.displayName ?? String(top.playerId),
        value: round1(top[category] / top.gamesPlayed),
        seasonKey: state.seasonKey,
      };
    }
  }
  for (const archive of [...state.history].reverse()) {
    const leaders = archive.leaders.filter((entry) => entry.category === category);
    const top = [...leaders].sort((left, right) => right.value - left.value)[0];
    if (top !== undefined) {
      return { playerId: String(top.playerId), displayName: top.displayName, value: top.value, seasonKey: archive.seasonKey };
    }
  }
  return null;
}

function rivalrySummaryFor(
  challenge: RebuildRushChallengeState,
  rivalTeamId: string,
): {
  readonly seasons: readonly RebuildRushRivalrySeason[];
  readonly regularWins: number;
  readonly regularLosses: number;
  readonly largestVictoryMargin: number;
  readonly playoffEliminations: number;
  readonly allTimeWins: number;
  readonly allTimeLosses: number;
} {
  const seasons = challenge.rivalrySeasons.filter((entry) => entry.rivalTeamId === rivalTeamId);
  return {
    seasons,
    regularWins: seasons.reduce((sum, entry) => sum + entry.regularWins, 0),
    regularLosses: seasons.reduce((sum, entry) => sum + entry.regularLosses, 0),
    largestVictoryMargin: Math.max(0, ...seasons.map((entry) => entry.largestVictoryMargin)),
    playoffEliminations: seasons.filter((entry) => entry.eliminatedRival).length,
    allTimeWins: seasons.reduce((sum, entry) => sum + entry.regularWins + entry.playoffWins, 0),
    allTimeLosses: seasons.reduce((sum, entry) => sum + entry.regularLosses + entry.playoffLosses, 0),
  };
}

export function syncRebuildRushRivalryState(state: UniverseState, definition: RebuildRushScenarioDefinition): void {
  const challenge = state.challenge;
  if (challenge === undefined) return;
  const rivalIds = new Set<string>();
  if (definition.rivalry !== undefined) rivalIds.add(definition.rivalry.teamId);
  for (const condition of [
    ...definition.objectives.map((objective) => objective.condition),
    ...definition.bonuses.map((bonus) => bonus.condition),
  ]) {
    if ('rivalTeamId' in condition) rivalIds.add(condition.rivalTeamId);
  }
  if (rivalIds.size === 0) return;
  const existing = [...(challenge.rivalrySeasons ?? [])];
  const next = existing.filter((entry) => !(entry.seasonKey === state.seasonKey && rivalIds.has(entry.rivalTeamId)));
  for (const rivalTeamId of rivalIds) {
    if (rivalTeamId === state.userTeamId) continue;
    let regularWins = 0;
    let regularLosses = 0;
    let largestVictoryMargin = 0;
    let gamesPlayed = 0;
    for (const game of state.season.games) {
      const userHome = game.homeTeamId === state.userTeamId;
      const userAway = game.awayTeamId === state.userTeamId;
      const rivalHome = game.homeTeamId === rivalTeamId;
      const rivalAway = game.awayTeamId === rivalTeamId;
      if (!((userHome && rivalAway) || (userAway && rivalHome))) continue;
      gamesPlayed += 1;
      const userPoints = userHome ? game.homePoints : game.awayPoints;
      const rivalPoints = userHome ? game.awayPoints : game.homePoints;
      if (game.phase === 'regular') {
        if (userPoints > rivalPoints) regularWins += 1;
        else if (rivalPoints > userPoints) regularLosses += 1;
      }
      if (userPoints > rivalPoints) largestVictoryMargin = Math.max(largestVictoryMargin, userPoints - rivalPoints);
    }
    let playoffWins = 0;
    let playoffLosses = 0;
    let eliminatedRival = false;
    let playoffSeriesCount = 0;
    for (const series of state.playoffs?.series ?? []) {
      const userIn = series.highTeamId === state.userTeamId || series.lowTeamId === state.userTeamId;
      const rivalIn = series.highTeamId === rivalTeamId || series.lowTeamId === rivalTeamId;
      if (!userIn || !rivalIn) continue;
      playoffSeriesCount += 1;
      const winner = seriesWinnerOf(series, SERIES_WINS_NEEDED);
      if (winner === state.userTeamId) {
        playoffWins += 1;
        eliminatedRival = true;
      } else if (winner === rivalTeamId) {
        playoffLosses += 1;
      }
    }
    if (gamesPlayed === 0 && playoffSeriesCount === 0) continue;
    next.push({
      rivalTeamId: rivalTeamId as RebuildRushRivalrySeason['rivalTeamId'],
      seasonKey: state.seasonKey,
      regularWins,
      regularLosses,
      largestVictoryMargin,
      playoffWins,
      playoffLosses,
      eliminatedRival,
    });
  }
  challenge.rivalrySeasons = next.slice(-200);
}

export function syncRebuildRushDevelopmentState(state: UniverseState, definition: RebuildRushScenarioDefinition): void {
  const challenge = state.challenge;
  if (challenge === undefined) return;
  const records = [...(challenge.developmentPlayers ?? [])];
  const tradeIncomingNames = new Set(
    state.gmLedger.filter((entry) => entry.kind === 'trade').flatMap((entry) => (entry.kind === 'trade' ? entry.incomingPlayerNames : [])),
  );
  for (const player of state.players.filter((entry) => entry.teamId === state.userTeamId)) {
    const overall = clamp(Math.round(player.summaryRatings.overallRating), 0, 100);
    const playerId = String(player.playerId);
    const index = records.findIndex((entry) => String(entry.playerId) === playerId);
    const draftInfo = rebuildRushDraftInfoForPlayer(state, playerId);
    if (index < 0) {
      const acquisition = draftInfo !== null ? 'draft' : tradeIncomingNames.has(player.displayName) ? 'trade' : 'other';
      records.push({
        playerId: player.playerId,
        displayName: player.displayName,
        acquisition,
        acquiredSeasonKey: draftInfo?.seasonKey ?? state.seasonKey,
        acquiredOverall: overall,
        draftRound: draftInfo?.round ?? null,
        draftSeasonKey: draftInfo?.seasonKey ?? null,
        peakOverall: overall,
        peakSeasonKey: state.seasonKey,
      });
      continue;
    }
    const existing = records[index]!;
    const updated = {
      ...existing,
      displayName: player.displayName,
      ...(draftInfo !== null && existing.draftRound === null
        ? {
            acquisition: 'draft' as const,
            draftRound: draftInfo.round,
            draftSeasonKey: draftInfo.seasonKey,
            acquiredSeasonKey: draftInfo.seasonKey,
          }
        : {}),
      ...(overall > existing.peakOverall ? { peakOverall: overall, peakSeasonKey: state.seasonKey } : {}),
    };
    records[index] = updated;
  }
  void definition;
  challenge.developmentPlayers = records.slice(0, 500);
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
    case 'single-game-stat': {
      const targetIds = new Set(
        [...targetPlayerIdsFor(challenge, definition, condition)].filter((playerId) => onUserRoster(state, playerId)),
      );
      const targetLabel = targetLabelFor(challenge, definition, condition);
      const best = bestSingleGameStat(state, targetIds, condition.stat);
      const met = best.best >= condition.min;
      return progress(
        met,
        best.best,
        condition.min,
        best.best > 0
          ? `${targetLabel}: best ${condition.stat} game ${String(best.best)} (need ${String(condition.min)}${met ? '' : '; not yet achieved'}).`
          : `${targetLabel}: no ${condition.stat} sample yet (need ${String(condition.min)} in one game).`,
        met ? (input.previousAchievedSeasonKey ?? best.seasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'player-double-double': {
      const targetIds = new Set(
        [...targetPlayerIdsFor(challenge, definition, condition)].filter((playerId) => onUserRoster(state, playerId)),
      );
      const targetLabel = targetLabelFor(challenge, definition, condition);
      const result = countDoubleDoubles(state, targetIds);
      const met = result.count >= condition.count;
      return progress(
        met,
        result.count,
        condition.count,
        result.count > 0
          ? `${targetLabel}: ${String(result.count)} double-double game${result.count === 1 ? '' : 's'} (need ${String(condition.count)}).`
          : `${targetLabel}: no double-double yet (need ${String(condition.count)}).`,
        met ? (input.previousAchievedSeasonKey ?? result.seasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'win-championship-with-player': {
      const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
      const contentName = contentNameOf(definition, condition.playerId);
      const snapshots = championshipSnapshots(state, challenge);
      const matched = [...snapshots].reverse().find((snapshot) => snapshot.rosterIds?.has(playerId) === true);
      const met = matched !== undefined;
      return progress(
        met,
        met ? 1 : 0,
        1,
        met
          ? `${contentName} won a championship with you in ${matched.seasonKey}.`
          : `Win a championship with ${contentName} on the title roster.`,
        met ? (input.previousAchievedSeasonKey ?? matched.seasonKey) : null,
      );
    }
    case 'win-championship-with-group': {
      const targetIds = targetPlayerIdsFor(challenge, definition, { group: condition.group });
      const snapshots = championshipSnapshots(state, challenge);
      let bestCount = 0;
      let matchedSeason: SeasonKey | null = null;
      for (const snapshot of snapshots) {
        const count =
          snapshot.rosterIds === null ? 0 : [...targetIds].filter((playerId) => snapshot.rosterIds?.has(playerId) === true).length;
        if (count > bestCount) {
          bestCount = count;
          if (count >= condition.minCount) matchedSeason = snapshot.seasonKey;
        }
      }
      const met = matchedSeason !== null;
      return progress(
        met,
        bestCount,
        condition.minCount,
        met
          ? `Won the ${matchedSeason} championship with ${String(bestCount)} original ${condition.group} player${bestCount === 1 ? '' : 's'} on the title roster.`
          : `Win a championship with at least ${String(condition.minCount)} original ${condition.group} players (best title-roster count ${String(bestCount)}).`,
        met ? (input.previousAchievedSeasonKey ?? matchedSeason) : null,
      );
    }
    case 'group-player-ppg': {
      const result = groupPpgProgress(
        state,
        challenge,
        definition,
        condition.group,
        condition.minCount,
        condition.ppg,
        condition.minGames,
        condition.minMpg ?? 0,
      );
      return progress(
        result.met,
        result.value,
        condition.minCount,
        result.detail,
        result.met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'player-award': {
      const targetIds = targetPlayerIdsFor(challenge, definition, condition);
      const targetsByPlayer = targetIds.size > 0;
      const awards = awardsForState(state);
      let matched: { readonly seasonKey: SeasonKey; readonly displayName: string; readonly title: string } | null = null;
      for (const season of [...awards].reverse()) {
        for (const award of season.winners) {
          if (award.awardId !== condition.awardId) continue;
          const targetMatch = targetsByPlayer
            ? award.playerId !== null && targetIds.has(award.playerId)
            : condition.teamScope === 'user'
              ? award.teamId === state.userTeamId
              : false;
          if (condition.teamScope === 'user' && award.teamId !== state.userTeamId) continue;
          if (targetMatch) {
            matched = { seasonKey: season.seasonKey, displayName: award.displayName ?? award.playerId ?? 'Player', title: award.title };
            break;
          }
        }
        if (matched !== null) break;
      }
      return progress(
        matched !== null,
        matched !== null ? 1 : 0,
        1,
        matched !== null
          ? `${matched.displayName} won ${matched.title} in ${matched.seasonKey}.`
          : `No qualifying ${condition.awardId} winner yet.`,
        matched !== null ? (input.previousAchievedSeasonKey ?? matched.seasonKey) : null,
      );
    }
    case 'player-leads-league': {
      const targetIds = targetPlayerIdsFor(challenge, definition, condition);
      const leader = leaderForCategory(state, condition.category);
      const met = leader !== null && targetIds.has(leader.playerId);
      const targetLabel = targetLabelFor(challenge, definition, condition);
      return progress(
        met,
        met ? 1 : 0,
        1,
        leader === null
          ? 'Regular season leaderboards are not final yet.'
          : met
            ? `${leader.displayName} led the league in ${condition.category} in ${leader.seasonKey} at ${String(leader.value)} per game.`
            : `${targetLabel} do not lead the league in ${condition.category}; current leader is ${leader.displayName} (${String(leader.value)}).`,
        met && leader !== null ? (input.previousAchievedSeasonKey ?? leader.seasonKey) : null,
      );
    }
    case 'rival-regular-season-wins': {
      const summary = rivalrySummaryFor(challenge, condition.rivalTeamId);
      const rivalName = state.teams.find((team) => team.teamId === condition.rivalTeamId)?.displayName ?? condition.rivalTeamId;
      const met = summary.regularWins >= condition.count;
      return progress(
        met,
        summary.regularWins,
        condition.count,
        `${String(summary.regularWins)} regular-season win${summary.regularWins === 1 ? '' : 's'} against ${rivalName} (target ${String(condition.count)}).`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'finish-above-rival': {
      const rivalName = state.teams.find((team) => team.teamId === condition.rivalTeamId)?.displayName ?? condition.rivalTeamId;
      let matched: { seasonKey: SeasonKey; userWins: number; userLosses: number; rivalWins: number; rivalLosses: number } | null = null;
      for (const archive of state.history) {
        const userRow = archive.standings.find((row) => row.teamId === state.userTeamId);
        const rivalRow = archive.standings.find((row) => row.teamId === condition.rivalTeamId);
        if (userRow === undefined || rivalRow === undefined) continue;
        if (userRow.wins > rivalRow.wins || (userRow.wins === rivalRow.wins && userRow.losses < rivalRow.losses)) {
          matched = {
            seasonKey: archive.seasonKey,
            userWins: userRow.wins,
            userLosses: userRow.losses,
            rivalWins: rivalRow.wins,
            rivalLosses: rivalRow.losses,
          };
        }
      }
      const regularComplete = state.season.completedRegularSlots >= 82 || state.phase !== 'regular-season';
      let currentLine = '';
      if (regularComplete) {
        const standings = computeUniverseStandings(state);
        const userRow = [...standings.east, ...standings.west].find((row) => row.teamId === state.userTeamId);
        const rivalRow = [...standings.east, ...standings.west].find((row) => row.teamId === condition.rivalTeamId);
        if (userRow !== undefined && rivalRow !== undefined) {
          currentLine = `Current season: you ${String(userRow.wins)}-${String(userRow.losses)}, ${rivalName} ${String(rivalRow.wins)}-${String(rivalRow.losses)}.`;
          if (userRow.wins > rivalRow.wins || (userRow.wins === rivalRow.wins && userRow.losses < rivalRow.losses)) {
            matched = {
              seasonKey: state.seasonKey,
              userWins: userRow.wins,
              userLosses: userRow.losses,
              rivalWins: rivalRow.wins,
              rivalLosses: rivalRow.losses,
            };
          }
        }
      } else {
        const row = liveRecord(state);
        currentLine = `Current season in progress: ${String(row.wins)}-${String(row.losses)}; finish the regular season to lock the comparison.`;
      }
      const matchedResult = matched;
      const met = matchedResult !== null;
      return progress(
        met,
        met ? 1 : 0,
        1,
        matchedResult !== null
          ? `Finished above ${rivalName} in ${matchedResult.seasonKey} (${String(matchedResult.userWins)}-${String(matchedResult.userLosses)} vs ${String(matchedResult.rivalWins)}-${String(matchedResult.rivalLosses)}).`
          : `Finish a season above ${rivalName} in the standings. ${currentLine}`.trim(),
        matchedResult !== null ? (input.previousAchievedSeasonKey ?? matchedResult.seasonKey) : null,
      );
    }
    case 'beat-rival-by-margin': {
      const summary = rivalrySummaryFor(challenge, condition.rivalTeamId);
      const rivalName = state.teams.find((team) => team.teamId === condition.rivalTeamId)?.displayName ?? condition.rivalTeamId;
      const met = summary.largestVictoryMargin >= condition.margin;
      return progress(
        met,
        summary.largestVictoryMargin,
        condition.margin,
        `Largest victory over ${rivalName}: ${String(summary.largestVictoryMargin)} point${summary.largestVictoryMargin === 1 ? '' : 's'} (target ${String(condition.margin)}).`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'sweep-rival': {
      const summary = rivalrySummaryFor(challenge, condition.rivalTeamId);
      const rivalName = state.teams.find((team) => team.teamId === condition.rivalTeamId)?.displayName ?? condition.rivalTeamId;
      const minWins = condition.minWins ?? 3;
      const sweepSeason = [...summary.seasons].reverse().find((entry) => entry.regularLosses === 0 && entry.regularWins >= minWins);
      const best = [...summary.seasons].sort(
        (left, right) => Number(right.regularLosses === 0) - Number(left.regularLosses === 0) || right.regularWins - left.regularWins,
      )[0];
      return progress(
        sweepSeason !== undefined,
        sweepSeason?.regularWins ?? best?.regularWins ?? 0,
        minWins,
        sweepSeason !== undefined
          ? `Swept ${rivalName} in ${sweepSeason.seasonKey}: ${String(sweepSeason.regularWins)}-0.`
          : best === undefined
            ? `No regular-season meetings with ${rivalName} yet (sweep needs ${String(minWins)}+ wins and zero losses).`
            : `Best season series vs ${rivalName}: ${String(best.regularWins)}-${String(best.regularLosses)} in ${best.seasonKey} (sweep needs ${String(minWins)}+ wins and zero losses).`,
        sweepSeason !== undefined ? (input.previousAchievedSeasonKey ?? sweepSeason.seasonKey) : null,
      );
    }
    case 'rival-playoff-eliminations': {
      const summary = rivalrySummaryFor(challenge, condition.rivalTeamId);
      const rivalName = state.teams.find((team) => team.teamId === condition.rivalTeamId)?.displayName ?? condition.rivalTeamId;
      const met = summary.playoffEliminations >= condition.count;
      return progress(
        met,
        summary.playoffEliminations,
        condition.count,
        `${String(summary.playoffEliminations)} playoff elimination${summary.playoffEliminations === 1 ? '' : 's'} of ${rivalName} (target ${String(condition.count)}).`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'own-first-round-picks-single-draft': {
      const counts = new Map<number, number>();
      for (const asset of state.draftAssets) {
        if (asset.kind !== 'pick' || asset.round !== 1) continue;
        if (asset.ownerTeamId !== state.userTeamId || asset.draftYear <= state.seasonYear) continue;
        counts.set(asset.draftYear, (counts.get(asset.draftYear) ?? 0) + 1);
      }
      const bestYear = [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0];
      const value = bestYear?.[1] ?? 0;
      const met = value >= condition.count;
      return progress(
        met,
        value,
        condition.count,
        bestYear === undefined
          ? `No future first-round picks owned (need ${String(condition.count)} in one draft).`
          : `Most first-round picks in one upcoming draft: ${String(value)} in ${String(bestYear[0])} (target ${String(condition.count)}).`,
        met ? (input.previousAchievedSeasonKey ?? null) : null,
      );
    }
    case 'cap-space-at-least': {
      const cap = buildUniverseCapSummary(state);
      const met = cap.capSpaceDollars >= condition.dollars;
      return progress(
        met,
        cap.capSpaceDollars,
        condition.dollars,
        `$${(cap.capSpaceDollars / 1_000_000).toFixed(1)}M cap space on $${(cap.payrollDollars / 1_000_000).toFixed(1)}M payroll (target $${(condition.dollars / 1_000_000).toFixed(1)}M).`,
        met ? (input.previousAchievedSeasonKey ?? null) : null,
      );
    }
    case 'legal-roster': {
      const legal = rebuildRushRosterIsLegal(state);
      const roster = state.players.filter((player) => player.teamId === state.userTeamId);
      const standard = roster.filter((player) => (player.rosterSlot ?? 'standard') !== 'two-way').length;
      const twoWay = roster.length - standard;
      return progress(
        legal,
        legal ? 1 : 0,
        1,
        `Roster: ${String(standard)} standard-slot player${standard === 1 ? '' : 's'} and ${String(twoWay)} two-way player${twoWay === 1 ? '' : 's'} — ${legal ? 'legal.' : 'not legal.'}`,
        null,
      );
    }
    case 'developed-players-overall': {
      const qualified = challenge.developmentPlayers.filter(
        (record) => record.acquiredOverall < condition.maxAcquiredOverall && record.peakOverall >= condition.targetOverall,
      );
      const met = qualified.length >= condition.count;
      return progress(
        met,
        qualified.length,
        condition.count,
        `${String(qualified.length)} of ${String(condition.count)} player${condition.count === 1 ? '' : 's'} developed from below ${String(condition.maxAcquiredOverall)} OVR to ${String(condition.targetOverall)}+ OVR${qualified.length > 0 ? `: ${qualified.map((entry) => `${entry.displayName} (${String(entry.acquiredOverall)}→${String(entry.peakOverall)})`).join(', ')}` : ''}.`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'drafted-players-overall-count': {
      const qualified = challenge.developmentPlayers.filter(
        (record) =>
          record.acquisition === 'draft' &&
          (condition.round === undefined || record.draftRound === condition.round) &&
          record.peakOverall >= condition.overall,
      );
      const met = qualified.length >= condition.count;
      return progress(
        met,
        qualified.length,
        condition.count,
        `${String(qualified.length)} of ${String(condition.count)} drafted player${condition.count === 1 ? '' : 's'}${condition.round === undefined ? '' : ` (round ${String(condition.round)})`} developed to ${String(condition.overall)}+ OVR${qualified.length > 0 ? `: ${qualified.map((entry) => `${entry.displayName} (${String(entry.peakOverall)})`).join(', ')}` : ''}.`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'cumulative-regular-season-wins': {
      const archivedWins = state.history.reduce((sum, archive) => sum + archive.userRegularWins, 0);
      const currentWins = liveRecord(state).wins;
      const total = archivedWins + currentWins;
      const met = total >= condition.wins;
      return progress(
        met,
        total,
        condition.wins,
        `${String(total)} regular-season wins during the challenge (${String(archivedWins)} prior + ${String(currentWins)} this season; target ${String(condition.wins)}).`,
        met ? (input.previousAchievedSeasonKey ?? currentSeasonKey) : null,
      );
    }
    case 'win-championship-with-drafted-starters': {
      const draftedIds = new Set(rebuildRushDraftedIdsOf(state));
      for (const record of challenge.developmentPlayers) {
        if (record.acquisition === 'draft') draftedIds.add(String(record.playerId));
      }
      const snapshots = championshipSnapshots(state, challenge);
      let bestCount = 0;
      let matchedSeason: SeasonKey | null = null;
      for (const snapshot of snapshots) {
        if (snapshot.starters === null) continue;
        const count = snapshot.starters.filter((playerId) => draftedIds.has(playerId)).length;
        if (count > bestCount) {
          bestCount = count;
          if (count >= condition.count) matchedSeason = snapshot.seasonKey;
        }
      }
      const met = matchedSeason !== null;
      return progress(
        met,
        bestCount,
        condition.count,
        met
          ? `Won the ${matchedSeason} championship with ${String(bestCount)} drafted starters.`
          : `Win a championship with at least ${String(condition.count)} drafted starters in the starting lineup (best title run: ${String(bestCount)}).`,
        met ? (input.previousAchievedSeasonKey ?? matchedSeason) : null,
      );
    }
    case 'retain-group': {
      const originalIds = new Set(targetPlayerIdsFor(challenge, definition, { group: condition.group }));
      const retained = state.players.filter((player) => player.teamId === state.userTeamId && originalIds.has(String(player.playerId)));
      const met = retained.length >= condition.minCount;
      return progress(
        met,
        retained.length,
        condition.minCount,
        `Retained ${String(retained.length)} of ${String(originalIds.size)} original ${condition.group} player${originalIds.size === 1 ? '' : 's'} (minimum ${String(condition.minCount)}).`,
        null,
      );
    }
  }
}

function isCurrentStateCondition(condition: RebuildRushCondition): boolean {
  return (
    condition.type === 'retain-player' ||
    condition.type === 'own-first-round-picks' ||
    condition.type === 'retain-original-player' ||
    condition.type === 'own-first-round-picks-single-draft' ||
    condition.type === 'cap-space-at-least' ||
    condition.type === 'legal-roster' ||
    condition.type === 'retain-group'
  );
}

function isRestrictionCondition(condition: RebuildRushCondition): boolean {
  return condition.type === 'never-trade-first-round-pick';
}

/**
 * Completion waits for the season's playoffs to finish. Simulating a season in
 * one batch or in incremental commands then freezes the exact same state and
 * grades the same evidence. Immediate challenges (e.g. The Pawn Shop) may
 * freeze outside season boundaries once every simultaneous requirement holds.
 */
export function rebuildRushDefersCompletion(
  state: UniverseState,
  definition?: Pick<RebuildRushScenarioDefinition, 'completion'> | null,
): boolean {
  const resolved = definition === undefined ? (state.challenge === undefined ? null : rebuildRushDefinitionForState(state)) : definition;
  if (resolved?.completion === 'immediate') return false;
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
    case 'win-championship-with-player': {
      const playerId = rebuildRushOriginalPlayerId(definition, condition.playerId);
      return !onUserRoster(state, playerId);
    }
    case 'win-championship-with-group': {
      const targetIds = targetPlayerIdsFor(challenge, definition, { group: condition.group });
      const onRoster = [...targetIds].filter((playerId) => onUserRoster(state, playerId)).length;
      return onRoster < condition.minCount;
    }
    case 'single-game-stat':
    case 'player-double-double': {
      if (condition.playerId === undefined && condition.group === undefined) return false;
      const targetIds = targetPlayerIdsFor(challenge, definition, condition);
      return ![...targetIds].some((playerId) => onUserRoster(state, playerId));
    }
    case 'group-player-ppg': {
      const targetIds = targetPlayerIdsFor(challenge, definition, { group: condition.group });
      const onRoster = [...targetIds].filter((playerId) => onUserRoster(state, playerId)).length;
      return onRoster < condition.minCount;
    }
    case 'player-award':
    case 'player-leads-league': {
      if (condition.playerId === undefined && condition.group === undefined) return false;
      const targetIds = targetPlayerIdsFor(challenge, definition, condition);
      return ![...targetIds].some((playerId) => onUserRoster(state, playerId));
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
  const restrictionProgress: RebuildRushRestriction[] = buildRebuildRushRestrictionStatuses(state, definition).map((status) => {
    const previous = next.restrictions.find((entry) => entry.id === status.id);
    const violated = previous?.violated === true || !status.satisfied;
    return {
      id: status.id,
      label: status.label,
      violated,
      detail: violated && status.satisfied ? (previous?.detail ?? status.detail) : status.detail,
      seasonKey: violated ? (previous?.seasonKey ?? state.seasonKey) : null,
    };
  });
  const bonusRestrictions: RebuildRushRestriction[] = definition.bonuses
    .filter((bonus) => isRestrictionCondition(bonus.condition))
    .map((bonus) => {
      const previous = next.restrictions.find((entry) => entry.id === bonus.id);
      const evaluated = evaluateCondition({ state, definition, challenge: next, condition: bonus.condition });
      const violated = previous?.violated === true || !evaluated.met;
      return {
        id: bonus.id,
        label: bonus.label,
        violated,
        detail: violated ? `Restriction violated: ${evaluated.detail}` : (previous?.detail ?? evaluated.detail),
        seasonKey: violated ? (previous?.seasonKey ?? state.seasonKey) : null,
      };
    });
  const restrictions = [...restrictionProgress, ...bonusRestrictions];
  next.objectives = objectives;
  next.bonuses = bonuses;
  next.restrictions = restrictions;
  const allMandatoryMet = objectives.every((objective) => objective.met);
  const defersCompletion = allMandatoryMet && rebuildRushDefersCompletion(state, definition);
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
    case 'single-game-stat':
      return condition.min;
    case 'player-double-double':
      return condition.count;
    case 'win-championship-with-player':
    case 'finish-above-rival':
    case 'player-leads-league':
      return 1;
    case 'win-championship-with-group':
      return condition.minCount;
    case 'group-player-ppg':
      return condition.minCount;
    case 'player-award':
      return 1;
    case 'rival-regular-season-wins':
      return condition.count;
    case 'beat-rival-by-margin':
      return condition.margin;
    case 'sweep-rival':
      return condition.minWins ?? 3;
    case 'rival-playoff-eliminations':
      return condition.count;
    case 'own-first-round-picks-single-draft':
      return condition.count;
    case 'cap-space-at-least':
      return condition.dollars;
    case 'legal-roster':
      return 1;
    case 'developed-players-overall':
      return condition.count;
    case 'drafted-players-overall-count':
      return condition.count;
    case 'cumulative-regular-season-wins':
      return condition.wins;
    case 'win-championship-with-drafted-starters':
      return condition.count;
    case 'retain-group':
      return condition.minCount;
  }
}
