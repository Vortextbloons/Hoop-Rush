import type { FranchiseUniverseTeam, UniversePlayer, UniverseRetiredPlayerRecord, UniverseState } from '@hoop-rush/data-contracts';
import { perGameOf, seasonLineOf, type PlayerPerGame } from './universe-league.ts';

/**
 * League-wide discovery over the run itself — active rosters, the free-agent
 * pool, and compact retired records. No separate search index: the save is
 * the index, normalized accent/punctuation-insensitively so "Jokic" finds
 * Jokić and "o'neil" finds O'Neal.
 */

export type UniverseSearchHit =
  | {
      readonly kind: 'player';
      readonly player: UniversePlayer;
      readonly team: FranchiseUniverseTeam | null;
      readonly perGame: PlayerPerGame | null;
    }
  | { readonly kind: 'retired'; readonly record: UniverseRetiredPlayerRecord; readonly team: FranchiseUniverseTeam | null };

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function matchScore(query: string, candidate: string): number {
  if (query === '') return 0;
  const normalized = normalizeSearchText(candidate);
  if (normalized === query) return 100;
  if (normalized.startsWith(query)) return 80;
  const words = normalized.split(' ');
  if (words.some((word) => word.startsWith(query))) return 70;
  if (normalized.includes(query)) return 50;
  // Every query token must appear somewhere (e.g. "jalen williams" reversed
  // or with a middle initial dropped).
  const tokens = query.split(' ').filter((token) => token !== '');
  if (tokens.length > 1 && tokens.every((token) => normalized.includes(token))) return 40;
  return -1;
}

export function searchUniversePlayers(run: UniverseState, query: string, limit = 8): readonly UniverseSearchHit[] {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery === '') return [];
  const teamById = new Map(run.teams.map((team) => [team.teamId, team]));
  const scored: { hit: UniverseSearchHit; score: number }[] = [];
  const consider = (player: UniversePlayer): void => {
    const team = teamById.get(player.teamId) ?? null;
    const nameScore = matchScore(normalizedQuery, player.displayName);
    const teamScore =
      team === null ? -1 : Math.max(matchScore(normalizedQuery, team.abbreviation), matchScore(normalizedQuery, team.displayName) - 10);
    const score = Math.max(nameScore, teamScore);
    if (score < 0) return;
    scored.push({
      hit: { kind: 'player', player, team, perGame: perGameOf(seasonLineOf(run.season.playerStats, player.playerId)) },
      score,
    });
  };
  for (const player of run.players) consider(player);
  for (const player of run.freeAgentPlayers) consider(player);
  for (const record of run.retiredPlayers ?? []) {
    const score = matchScore(normalizedQuery, record.displayName);
    if (score < 0) continue;
    scored.push({ hit: { kind: 'retired', record, team: teamById.get(record.teamId) ?? null }, score: score - 5 });
  }
  scored.sort(
    (left, right) =>
      right.score - left.score || hitOverall(right.hit) - hitOverall(left.hit) || hitName(left.hit).localeCompare(hitName(right.hit)),
  );
  return scored.slice(0, limit).map((entry) => entry.hit);
}

function hitName(hit: UniverseSearchHit): string {
  return hit.kind === 'player' ? hit.player.displayName : hit.record.displayName;
}

function hitOverall(hit: UniverseSearchHit): number {
  return hit.kind === 'player' ? hit.player.summaryRatings.overallRating : hit.record.overall;
}

export function searchUniverseTeams(
  run: UniverseState,
  query: string,
  limit = 4,
): readonly { readonly team: FranchiseUniverseTeam; readonly score: number }[] {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery === '') return [];
  return run.teams
    .map((team) => ({
      team,
      score: Math.max(matchScore(normalizedQuery, team.abbreviation), matchScore(normalizedQuery, team.displayName)),
    }))
    .filter((entry) => entry.score >= 0)
    .sort((left, right) => right.score - left.score || left.team.displayName.localeCompare(right.team.displayName))
    .slice(0, limit);
}

const RECENTS_KEY = 'hoop-rush.franchise-universe.search-recents';

/** Recent quick-search terms (view preference, newest first, capped). */
export function loadSearchRecents(): readonly string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(RECENTS_KEY);
    if (raw === null) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').slice(0, 5);
  } catch {
    return [];
  }
}

export function saveSearchRecent(term: string): readonly string[] {
  const trimmed = term.trim();
  if (trimmed === '') return loadSearchRecents();
  const next = [trimmed, ...loadSearchRecents().filter((entry) => entry.toLowerCase() !== trimmed.toLowerCase())].slice(0, 5);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Recents are best-effort.
  }
  return next;
}
