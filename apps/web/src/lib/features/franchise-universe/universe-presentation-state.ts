import type {
  UniversePlayer,
  HotSeatSeatStatus,
  UniverseState,
  FranchiseUniverseTeam,
} from '@hoop-rush/data-contracts';
import { getHotSeatScenarioRule, userRosterOf } from '@hoop-rush/engine';
import { scenarioMetaForId } from './universe-presentation-theme.ts';

export function userRecordOf(state: UniverseState): {
  readonly wins: number;
  readonly losses: number;
} {
  let wins = 0;
  let losses = 0;
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    if (game.homeTeamId === state.userTeamId) {
      if (game.homePoints > game.awayPoints) wins += 1;
      else losses += 1;
    } else if (game.awayTeamId === state.userTeamId) {
      if (game.awayPoints > game.homePoints) wins += 1;
      else losses += 1;
    }
  }
  return { wins, losses };
}

export function userTeamOf(state: UniverseState): FranchiseUniverseTeam {
  const found = state.teams.find((team) => team.teamId === state.userTeamId);
  if (found !== undefined) return found;
  // Defensive only (real runs always carry their user team): stay neutral
  // about the actual franchise instead of borrowing another team's name.
  return {
    teamId: state.userTeamId,
    displayName: state.userTeamId,
    abbreviation: state.userTeamId.slice(0, 3).toUpperCase(),
    conference: 'west',
    gmPersonality: 'balanced',
  };
}

export function seasonIndexOf(state: UniverseState): number {
  return state.seasonYear - state.header.startedSeasonYear + 1;
}

export function titlesWonByUser(state: UniverseState): number {
  return state.history.filter((archive) => archive.championTeamId === state.userTeamId).length;
}

export function finalsMadeByUser(state: UniverseState): number {
  return state.history.filter(
    (archive) => archive.userPlayoffFinish === 'finals' || archive.userPlayoffFinish === 'champion',
  ).length;
}

export function seriesWinsByUser(state: UniverseState): number {
  let total = 0;
  for (const archive of state.history) {
    for (const s of archive.playoffs?.series ?? []) {
      if (s.highTeamId !== state.userTeamId && s.lowTeamId !== state.userTeamId) continue;
      const userWins = s.games.filter((g) => g.winnerTeamId === state.userTeamId).length;
      const oppWins = s.games.length - userWins;
      if (userWins > oppWins) total += 1;
    }
  }
  for (const s of state.playoffs?.series ?? []) {
    if (s.highTeamId !== state.userTeamId && s.lowTeamId !== state.userTeamId) continue;
    const userWins = s.games.filter((g) => g.winnerTeamId === state.userTeamId).length;
    const oppWins = s.games.length - userWins;
    if (userWins >= 4 && userWins > oppWins) total += 1;
  }
  return total;
}

export function mandateProgressOf(state: UniverseState): {
  readonly label: string;
  readonly current: number;
  readonly target: number;
  readonly unit: string;
} {
  const mandate = state.header.ownerMandate;
  if (mandate.kind === 'win-titles') {
    return {
      label: 'Championship progress',
      current: titlesWonByUser(state),
      target: mandate.targetTitles ?? 2,
      unit: 'banners',
    };
  }
  if (mandate.kind === 'reach-finals') {
    return {
      label: 'NBA Finals target',
      current: finalsMadeByUser(state),
      target: 1,
      unit: 'trip',
    };
  }
  if (mandate.kind === 'win-playoff-series') {
    return {
      label: 'Playoff series target',
      current: seriesWinsByUser(state),
      target: mandate.targetSeriesWins ?? 1,
      unit: 'series win',
    };
  }
  return {
    label: 'Championship progress',
    current: titlesWonByUser(state),
    target: 1,
    unit: 'banner',
  };
}

export function scenarioCoreCards(state: UniverseState): {
  readonly label: string;
  readonly mandatory: boolean;
  readonly cards: readonly {
    readonly name: string;
    readonly onTeam: boolean;
    readonly player: UniversePlayer | null;
  }[];
} {
  const roster = userRosterOf(state);
  const scenarioId = state.header.scenarioId;
  const meta = scenarioMetaForId(scenarioId);
  if (meta === null) {
    // Ordinary franchise/Fantasy runs have no scripted core:
    // spotlight the roster's top-rated players as-skated today.
    const top = [...roster]
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating)
      .slice(0, 3);
    return {
      label: 'Roster core',
      mandatory: false,
      cards: top.map((player) => ({
        name: player.displayName,
        onTeam: true,
        player,
      })),
    };
  }
  const rule = getHotSeatScenarioRule(scenarioId);
  if (rule !== null && rule.corePlayers.length > 0) {
    return {
      label: rule.corePlayers.length > 1 ? 'Mandatory core' : 'Franchise cornerstone',
      mandatory: true,
      cards: rule.corePlayers.map((core) => {
        const player =
          roster.find((entry) =>
            core.tokens.some((tok) => entry.displayName.toLowerCase().includes(tok)),
          ) ?? null;
        return { name: core.label, onTeam: player !== null, player };
      }),
    };
  }
  const names = meta.featuredPlayerNames.slice(0, 3);
  return {
    label: scenarioId === 'phi-2013' ? 'Young core watch' : 'Veteran window core',
    mandatory: false,
    cards: names.map((name) => {
      const player = roster.find((entry) => entry.displayName === name) ?? null;
      return { name, onTeam: player !== null, player };
    }),
  };
}

export function seatHeatMeta(
  status: HotSeatSeatStatus,
  ungraded = false,
): {
  readonly label: string;
  readonly color: string;
  readonly bg: string;
  readonly border: string;
  readonly level: 1 | 2 | 3 | 4;
  readonly pipColors: readonly [string, string, string, string];
} {
  const pipColors = ['#38bdf8', '#22c55e', '#f59e0b', '#ef4444'] as const;
  if (ungraded) {
    return {
      label: 'Cool · Ungraded',
      color: '#7dd3fc',
      bg: 'rgb(56 189 248 / 0.14)',
      border: 'rgb(56 189 248 / 0.45)',
      level: 1,
      pipColors,
    };
  }
  switch (status) {
    case 'safe':
      return {
        label: 'Seat safe',
        color: '#4ade80',
        bg: 'rgb(34 197 94 / 0.14)',
        border: 'rgb(34 197 94 / 0.45)',
        level: 2,
        pipColors,
      };
    case 'warm':
      return {
        label: 'Seat warm',
        color: '#fcd34d',
        bg: 'rgb(245 158 11 / 0.16)',
        border: 'rgb(245 158 11 / 0.5)',
        level: 3,
        pipColors,
      };
    case 'hot':
      return {
        label: 'Hot seat',
        color: '#fb923c',
        bg: 'rgb(249 115 22 / 0.18)',
        border: 'rgb(249 115 22 / 0.55)',
        level: 4,
        pipColors,
      };
    case 'final-warning':
      return {
        label: 'Final warning',
        color: '#fca5a5',
        bg: 'rgb(239 68 68 / 0.2)',
        border: 'rgb(239 68 68 / 0.62)',
        level: 4,
        pipColors,
      };
    case 'fired':
      return {
        label: 'Fired',
        color: '#fca5a5',
        bg: 'rgb(239 68 68 / 0.22)',
        border: 'rgb(239 68 68 / 0.65)',
        level: 4,
        pipColors,
      };
  }
}

export function isDarkLogoTeam(teamId: string): boolean {
  return teamId === 'spurs' || teamId === 'nets';
}

export function formatPlayerStatsShort(state: UniverseState, playerId: string): string {
  const line = state.season.playerStats.find((entry) => entry.playerId === playerId);
  if (line === undefined || line.gamesPlayed === 0) return '0 GP';
  const g = line.gamesPlayed;
  return `${(line.points / g).toFixed(1)} / ${(line.rebounds / g).toFixed(1)} / ${(line.assists / g).toFixed(1)}`;
}

export function prospectInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return (parts[0] ?? '').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
}

export function assetShortLabel(
  asset: UniverseState['draftAssets'][number],
  teamAbbr: (id: string) => string,
): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round} swap vs ${teamAbbr(asset.counterpartyTeamId)}`;
  }
  return `${String(asset.draftYear)} ${round} (${teamAbbr(asset.originalTeamId)})`;
}

export function friendlyErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const colonIdx = raw.indexOf(': ');
  if (colonIdx > 0 && colonIdx < 28 && !raw.includes(' ')) return raw.slice(colonIdx + 2);
  return raw;
}
