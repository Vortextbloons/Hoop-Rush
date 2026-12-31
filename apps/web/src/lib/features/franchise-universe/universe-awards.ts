import type {
  UniverseAwardWinner,
  UniverseHonorTeam,
  UniverseSeasonArchive,
  UniverseState,
  FranchiseUniverseTeam,
} from '@hoop-rush/data-contracts';
import {
  buildUniverseAwardsView,
  type UniverseAwardRaceView,
  type UniverseAwardsView,
  type UniverseHonorTeamView,
} from '@hoop-rush/engine';
import { teamMapOf } from './universe-presentation-teams.ts';

export type { UniverseAwardRaceView, UniverseAwardsView, UniverseHonorTeamView };

export interface UniverseStatChip {
  readonly value: string;
  readonly label: string;
}

export interface UniverseAllStarConferenceGroup {
  readonly conference: 'east' | 'west';
  readonly label: string;
  readonly starters: readonly UniverseAwardWinner[];
  readonly reserves: readonly UniverseAwardWinner[];
  readonly starterTitle: string;
  readonly reserveTitle: string;
}

export interface UniverseUserHighlight {
  readonly key: string;
  readonly playerId: string | null;
  readonly displayName: string;
  readonly label: string;
  readonly isLocked: boolean;
  readonly teamId: string;
  readonly statLine: string;
}

export interface UniverseCategorizedAwards {
  readonly postseasonRaces: readonly UniverseAwardRaceView[];
  readonly majorRaces: readonly UniverseAwardRaceView[];
  readonly allStars: readonly UniverseAllStarConferenceGroup[];
  readonly allLeagueTeams: readonly UniverseHonorTeam[];
  readonly otherTeams: readonly UniverseHonorTeam[];
  readonly finalsMvpWinner: UniverseAwardWinner | null;
  readonly userWinnerCount: number;
  readonly userTeamSpotCount: number;
  readonly userHighlights: readonly UniverseUserHighlight[];
}

export const AWARDS_NIGHT_STORAGE_PREFIX = 'hoop-rush:hot-seat:awards-night:v1:';

const FINALS_MVP_ID = 'finals-mvp';

const RACE_ORDER = new Map<string, number>([
  ['mvp', 0],
  ['dpoy', 1],
  ['rookie-of-the-year', 2],
  ['most-improved', 3],
  ['sixth-man', 4],
]);

const CEREMONY_ORDER = new Map<string, number>([
  ['sixth-man', 1],
  ['most-improved', 2],
  ['rookie-of-the-year', 3],
  ['dpoy', 4],
  ['mvp', 5],
]);

const ALL_STAR_SPEC_IDS = {
  eastStarters: 'all-star-east-starters',
  eastReserves: 'all-star-east-reserves',
  westStarters: 'all-star-west-starters',
  westReserves: 'all-star-west-reserves',
} as const;

interface AwardsViewCacheEntry {
  readonly revision: number;
  readonly seasonKey: string;
  readonly view: UniverseAwardsView;
}

const awardsViewCache = new WeakMap<UniverseState, AwardsViewCacheEntry>();

export function resolveUniverseAwardsView(run: UniverseState): UniverseAwardsView {
  const cached = awardsViewCache.get(run);
  if (cached !== undefined && cached.revision === run.revision && cached.seasonKey === run.seasonKey) {
    return cached.view;
  }
  const view = buildUniverseAwardsView(run);
  awardsViewCache.set(run, { revision: run.revision, seasonKey: run.seasonKey, view });
  return view;
}

export function archiveHonorTeamsOf(archive: UniverseSeasonArchive): readonly UniverseHonorTeam[] {
  return archive.honorTeams ?? [];
}

export function isFinalsMvpAward(awardId: string): boolean {
  return awardId === FINALS_MVP_ID;
}

export function isAllStarTeam(team: UniverseHonorTeam): boolean {
  return team.id.startsWith('all-star-');
}

export function isAllLeagueTeam(team: UniverseHonorTeam): boolean {
  return team.id.startsWith('all-nba-') || team.id.startsWith('all-defense-') || team.id.startsWith('all-rookie-');
}

export function shortBadgeForAward(awardId: string): string | null {
  switch (awardId) {
    case 'most-improved':
      return 'MIP';
    case 'sixth-man':
      return '6MOY';
    case 'rookie-of-the-year':
      return 'ROY';
    case 'dpoy':
      return 'DPOY';
    case 'mvp':
      return 'MVP';
    default:
      return null;
  }
}

export function sortMajorRaces(races: readonly UniverseAwardRaceView[]): readonly UniverseAwardRaceView[] {
  return [...races].sort((left, right) => {
    const lp = RACE_ORDER.get(left.awardId) ?? 99;
    const rp = RACE_ORDER.get(right.awardId) ?? 99;
    return lp - rp;
  });
}

export function splitAllStarTeams(teams: readonly UniverseHonorTeam[]): readonly UniverseAllStarConferenceGroup[] {
  const byId = new Map(teams.filter(isAllStarTeam).map((team) => [team.id, team]));
  if (byId.size === 0) return [];

  const groups: UniverseAllStarConferenceGroup[] = [];
  for (const conference of ['east', 'west'] as const) {
    const starterTeam = byId.get(conference === 'east' ? ALL_STAR_SPEC_IDS.eastStarters : ALL_STAR_SPEC_IDS.westStarters);
    const reserveTeam = byId.get(conference === 'east' ? ALL_STAR_SPEC_IDS.eastReserves : ALL_STAR_SPEC_IDS.westReserves);
    if (starterTeam === undefined && reserveTeam === undefined) continue;

    const label = conference === 'east' ? 'Eastern Conference' : 'Western Conference';
    groups.push({
      conference,
      label,
      starters: starterTeam?.players ?? [],
      reserves: reserveTeam?.players ?? [],
      starterTitle: starterTeam?.title ?? `${label} Starters`,
      reserveTitle: reserveTeam?.title ?? `${label} Reserves`,
    });
  }

  return groups;
}

export function categorizeUniverseAwards(view: UniverseAwardsView, userTeamId: string, hasChampion: boolean): UniverseCategorizedAwards {
  const winnerIds = new Set(view.winners.map((winner) => winner.awardId));
  const postseasonRaces = view.races.filter((race) => isFinalsMvpAward(race.awardId));
  const majorRaces = sortMajorRaces(view.races.filter((race) => !isFinalsMvpAward(race.awardId)));
  const allStars = splitAllStarTeams(view.teams);
  const allLeagueTeams = view.teams.filter(isAllLeagueTeam);
  const otherTeams = view.teams.filter((team) => !isAllStarTeam(team) && !isAllLeagueTeam(team));

  const finalsMvpWinner = hasChampion ? (view.winners.find((winner) => isFinalsMvpAward(winner.awardId)) ?? null) : null;

  const userHighlights: UniverseUserHighlight[] = [];
  let userWinnerCount = 0;

  for (const winner of view.winners) {
    if (winner.teamId !== userTeamId || !winner.displayName) continue;
    if (isFinalsMvpAward(winner.awardId) && !hasChampion) continue;
    userWinnerCount += 1;
    userHighlights.push({
      key: `winner:${winner.awardId}:${winner.playerId ?? winner.displayName}`,
      playerId: winner.playerId,
      displayName: winner.displayName,
      label: winner.title,
      isLocked: true,
      teamId: winner.teamId,
      statLine: winner.statLine,
    });
  }

  for (const race of majorRaces) {
    if (winnerIds.has(race.awardId)) continue;
    const leader = race.candidates[0];
    if (leader && leader.teamId === userTeamId && leader.displayName) {
      userHighlights.push({
        key: `race:${race.awardId}:${leader.playerId ?? leader.displayName}`,
        playerId: leader.playerId,
        displayName: leader.displayName,
        label: `${race.title} leader`,
        isLocked: false,
        teamId: leader.teamId,
        statLine: leader.statLine,
      });
    }
  }

  let userTeamSpotCount = 0;
  for (const team of view.teams) {
    for (const player of team.players) {
      if (player.teamId !== userTeamId || !player.displayName) continue;
      userTeamSpotCount += 1;
      if (userHighlights.some((h) => h.playerId === player.playerId && h.label === team.title)) {
        continue;
      }
      userHighlights.push({
        key: `team:${team.id}:${player.playerId ?? player.displayName}`,
        playerId: player.playerId,
        displayName: player.displayName,
        label: team.title,
        isLocked: isAllStarTeam(team) ? view.allStarsFinal : view.regularFinal,
        teamId: player.teamId,
        statLine: player.statLine,
      });
    }
  }

  return {
    postseasonRaces,
    majorRaces,
    allStars,
    allLeagueTeams,
    otherTeams,
    finalsMvpWinner,
    userWinnerCount,
    userTeamSpotCount,
    userHighlights,
  };
}

export function archiveToAwardsView(archive: UniverseSeasonArchive): UniverseAwardsView {
  const honorTeams = archiveHonorTeamsOf(archive);
  return {
    races: archive.awards
      .filter((award) => !isFinalsMvpAward(award.awardId))
      .map((award) => ({ awardId: award.awardId, title: award.title, candidates: [award] })),
    teams: honorTeams.map((team) => ({ id: team.id, title: team.title, players: [...team.players] })),
    regularFinal: true,
    allStarsFinal: honorTeams.some(isAllStarTeam),
    winners: [...archive.awards],
  };
}

export function parseStatChips(statLine: string, maxChips = 5): readonly UniverseStatChip[] {
  if (!statLine || statLine.trim() === '' || statLine.trim() === '—') return [];
  return statLine
    .split(/[·|/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, maxChips)
    .map((part) => {
      const match = part.match(/^([+-]?\d+(?:\.\d+)?%?)\s+(.+)$/);
      if (match) {
        return { value: match[1] ?? part, label: (match[2] ?? '').trim() };
      }
      return { value: part, label: '' };
    });
}

export function compactStatLine(statLine: string, maxParts = 3): string {
  if (!statLine || statLine.trim() === '') return '—';
  const parts = statLine
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, maxParts);
  return parts.length > 0 ? parts.join(' · ') : statLine.trim();
}

export function slotLabelForHonorTeam(team: UniverseHonorTeam, index: number): string {
  if (isAllStarTeam(team)) {
    return team.id.endsWith('-reserves') ? 'R' : (['G', 'G', 'F', 'F', 'C'][index] ?? 'S');
  }
  return ['G', 'G', 'F', 'F', 'C'][index] ?? String(index + 1);
}

export function teamLookupOf(run: Pick<UniverseState, 'teams'>): Map<string, FranchiseUniverseTeam> {
  return teamMapOf(run.teams);
}

export function playoffGamesPlayedCount(run: UniverseState): number {
  const fromSeries = (run.playoffs?.series ?? []).reduce((sum, series) => sum + series.games.length, 0);
  const fromSeasonGames = run.season.games.filter((game) => game.phase === 'playoff').length;
  return Math.max(fromSeries, fromSeasonGames);
}

export function awardsNightStorageKey(runId: string, seasonKey: string): string {
  return `${AWARDS_NIGHT_STORAGE_PREFIX}${runId}:${seasonKey}`;
}

export function isAwardsNightSeen(
  runId: string,
  seasonKey: string,
  storage: Pick<Storage, 'getItem'> | null = safeLocalStorage(),
): boolean {
  if (!storage || !runId || !seasonKey) return false;
  try {
    return storage.getItem(awardsNightStorageKey(runId, seasonKey)) === '1';
  } catch {
    return false;
  }
}

export function markAwardsNightSeen(runId: string, seasonKey: string, storage: Pick<Storage, 'setItem'> | null = safeLocalStorage()): void {
  if (!storage || !runId || !seasonKey) return;
  try {
    storage.setItem(awardsNightStorageKey(runId, seasonKey), '1');
  } catch {
    // Private browsing or quota errors must never block dismissal.
  }
}

/** Cheap guards checked before building the full awards view. */
export function awardsNightAutoOpenReady(run: UniverseState, storage: Pick<Storage, 'getItem'> | null = safeLocalStorage()): boolean {
  if (run.status === 'fired' || run.status === 'completed') return false;
  if (run.phase !== 'playoffs') return false;
  if (run.playoffs?.championTeamId != null) return false;
  if (playoffGamesPlayedCount(run) > 0) return false;
  if (isAwardsNightSeen(run.runId, run.seasonKey, storage)) return false;
  return true;
}

export function shouldAutoOpenAwardsNight(
  run: UniverseState,
  view: UniverseAwardsView,
  storage: Pick<Storage, 'getItem'> | null = safeLocalStorage(),
): boolean {
  if (!awardsNightAutoOpenReady(run, storage)) return false;
  const regularDone = view.regularFinal || run.season.completedRegularSlots >= 82;
  if (!regularDone) return false;
  const hasRealContent = view.winners.length > 0 || view.teams.some((t) => t.players.length > 0);
  if (!hasRealContent) return false;
  return true;
}

export function isReplayAvailableForRun(run: UniverseState, view: UniverseAwardsView): boolean {
  if (view.winners.length > 0) return true;
  if (view.teams.some((team) => team.players.length > 0)) return true;
  return run.history.some((entry) => entry.awards.length > 0 || archiveHonorTeamsOf(entry).length > 0);
}

export interface UniversePostseasonHonorRow {
  readonly seasonKey: string;
  readonly championTeamId: string | null;
  readonly championTeamName: string | null;
  readonly userWonTitle: boolean;
  readonly finalsMvp: UniverseAwardWinner | null;
  readonly regularAwards: readonly UniverseAwardWinner[];
  readonly honorTeams: readonly UniverseHonorTeam[];
}

export function collectPostseasonHonors(run: UniverseState): readonly UniversePostseasonHonorRow[] {
  return run.history.map((archive) => {
    const finalsMvp = archive.awards.find((award) => isFinalsMvpAward(award.awardId)) ?? null;
    const regularAwards = archive.awards.filter((award) => !isFinalsMvpAward(award.awardId));
    return {
      seasonKey: archive.seasonKey,
      championTeamId: archive.championTeamId,
      championTeamName: archive.championTeamName,
      userWonTitle: archive.championTeamId === run.userTeamId,
      finalsMvp,
      regularAwards,
      honorTeams: archiveHonorTeamsOf(archive),
    };
  });
}

export type AwardsNightSlide =
  | {
      readonly id: string;
      readonly kind: 'intro';
      readonly label: string;
      readonly seasonKey: string;
      readonly winnerCount: number;
      readonly userHighlightCount: number;
      readonly isReplay: boolean;
      readonly isArchive: boolean;
    }
  | {
      readonly id: string;
      readonly kind: 'winner';
      readonly label: string;
      readonly award: UniverseAwardWinner;
      readonly isUserTeam: boolean;
      readonly isFinalsMvp: boolean;
    }
  | {
      readonly id: string;
      readonly kind: 'all-stars';
      readonly label: string;
      readonly conferences: readonly UniverseAllStarConferenceGroup[];
      readonly allStarsFinal: boolean;
    }
  | { readonly id: string; readonly kind: 'honor-teams'; readonly label: string; readonly teams: readonly UniverseHonorTeam[] }
  | {
      readonly id: string;
      readonly kind: 'finale';
      readonly label: string;
      readonly seasonKey: string;
      readonly isArchive: boolean;
      readonly winnerCount: number;
      readonly userHighlightCount: number;
      readonly hasChampion: boolean;
    };

export function buildAwardsNightSlides(input: {
  readonly seasonKey: string;
  readonly view: UniverseAwardsView;
  readonly userTeamId: string;
  readonly hasChampion: boolean;
  readonly isReplay: boolean;
  readonly isArchive: boolean;
}): readonly AwardsNightSlide[] {
  const { seasonKey, view, userTeamId, hasChampion, isReplay, isArchive } = input;
  const categorized = categorizeUniverseAwards(view, userTeamId, hasChampion);

  const lockedWinners = view.winners.filter((winner) => {
    if (!winner.displayName) return false;
    if (isFinalsMvpAward(winner.awardId) && !hasChampion) return false;
    return true;
  });

  const sortedWinners = [...lockedWinners].sort((left, right) => {
    const lFinals = isFinalsMvpAward(left.awardId) ? 1 : 0;
    const rFinals = isFinalsMvpAward(right.awardId) ? 1 : 0;
    if (lFinals !== rFinals) return lFinals - rFinals;
    return (CEREMONY_ORDER.get(left.awardId) ?? 3) - (CEREMONY_ORDER.get(right.awardId) ?? 3);
  });

  const slides: AwardsNightSlide[] = [
    {
      id: `intro:${seasonKey}`,
      kind: 'intro',
      label: 'Opening',
      seasonKey,
      winnerCount: sortedWinners.length,
      userHighlightCount: categorized.userHighlights.length,
      isReplay,
      isArchive,
    },
  ];

  for (const award of sortedWinners) {
    slides.push({
      id: `winner:${seasonKey}:${award.awardId}`,
      kind: 'winner',
      label: award.title,
      award,
      isUserTeam: award.teamId === userTeamId,
      isFinalsMvp: isFinalsMvpAward(award.awardId),
    });
  }

  if (categorized.allStars.length > 0) {
    slides.push({
      id: `all-stars:${seasonKey}`,
      kind: 'all-stars',
      label: 'All-Stars',
      conferences: categorized.allStars,
      allStarsFinal: view.allStarsFinal,
    });
  }

  const leagueTeams = [...categorized.allLeagueTeams, ...categorized.otherTeams].filter((team) => team.players.length > 0);
  if (leagueTeams.length > 0) {
    slides.push({ id: `honor-teams:${seasonKey}`, kind: 'honor-teams', label: 'All-League', teams: leagueTeams });
  }

  slides.push({
    id: `finale:${seasonKey}`,
    kind: 'finale',
    label: isArchive ? 'Recap' : 'Tipoff',
    seasonKey,
    isArchive,
    winnerCount: sortedWinners.length,
    userHighlightCount: categorized.userHighlights.length,
    hasChampion,
  });

  return slides;
}

/**
 * How long each Awards Night slide stays on stage during auto-play before
 * advancing to the next beat. Bigger boards (All-Stars, All-League) and
 * headline honors get extra time; the finale rolls into the recap dialog.
 */
export function awardsNightSlideHoldMs(slide: AwardsNightSlide): number {
  switch (slide.kind) {
    case 'intro':
      return 3000;
    case 'winner':
      if (slide.isFinalsMvp) return 5600;
      if (slide.isUserTeam) return 5000;
      return 4200;
    case 'all-stars':
      return 5200;
    case 'honor-teams':
      return 5200;
    case 'finale':
      return 3200;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}
