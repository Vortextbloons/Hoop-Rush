import {
  POSITIONS,
  havocInstanceSeed,
  type FullCourtChaosTheme,
  type FullCourtLeagueGame as FullCourtLeagueGameContract,
  type PlayerId,
  type PlayerVersionId,
  type SeasonDraftCandidate,
  type SeasonDraftCatalog,
  type SeasonKey,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../../sim/rng.ts';
import { NBA_LEAGUE_RULES } from '../../league/nba.ts';
import { buildLeagueSchedule, type LeagueFieldTeam } from '../../league/schedule.ts';
import {
  adjacentHistoricalPlayers,
  chooseHistoricalTeam,
  compareHistoricalMinutes,
  groupHistoricalRosters,
  historicalLeagueStrengthTarget,
  historicalLineupOf,
} from '../historical-rosters.ts';

const MIN_HISTORICAL_ROSTER_SIZE = 10;
const MAX_HISTORICAL_ROSTER_SIZE = 12;

export interface FullCourtHistoricalTeam extends LeagueFieldTeam {
  readonly seasonKey: SeasonKey;
  readonly players: readonly SeasonDraftCandidate[];
  readonly starterVersionIds: readonly PlayerVersionId[];
}

function projectedStrength(players: readonly SeasonDraftCandidate[]): number {
  let workload = 0;
  let weightedOverall = 0;
  for (const player of players) {
    const minutes = Math.max(1, player.stamina.historicalMpg);
    workload += minutes;
    weightedOverall += player.summaryRatings.overallRating * minutes;
  }
  return weightedOverall / workload;
}

function historicalDepth(
  starters: readonly SeasonDraftCandidate[],
  anchor: readonly SeasonDraftCandidate[],
  adjacent: readonly SeasonDraftCandidate[],
): SeasonDraftCandidate[] {
  const players = [...starters];
  const selected = new Set(players.map((player) => player.playerId));
  function addReserves(candidates: readonly SeasonDraftCandidate[], size: number): void {
    for (const player of [...candidates].sort(compareHistoricalMinutes)) {
      if (players.length >= size) break;
      if (selected.has(player.playerId)) continue;
      selected.add(player.playerId);
      players.push(player);
    }
  }
  addReserves(anchor, MAX_HISTORICAL_ROSTER_SIZE);
  addReserves(adjacent, MIN_HISTORICAL_ROSTER_SIZE);
  return players;
}

export function buildFullCourtHistoricalField(input: {
  readonly field: readonly LeagueFieldTeam[];
  readonly catalog: SeasonDraftCatalog;
  readonly runSeed: Seed;
  readonly variedStrength?: boolean;
}): readonly FullCourtHistoricalTeam[] {
  const { field, catalog, runSeed, variedStrength } = input;
  const seasons = groupHistoricalRosters(catalog);
  const strengthRng = createRng(havocInstanceSeed(runSeed, 'full-court-league-strength-v1'));
  const target = variedStrength
    ? 62 + strengthRng.next() * 30
    : historicalLeagueStrengthTarget(strengthRng);
  return field.map((team) => {
    const years = seasons.get(team.teamId) ?? new Map<SeasonKey, readonly SeasonDraftCandidate[]>();
    const choices = [...years]
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([seasonKey, anchor]) => {
        const adjacent = adjacentHistoricalPlayers(years, seasonKey);
        const pool = [...anchor, ...adjacent];
        const starters =
          historicalLineupOf(anchor, seasonKey) ??
          historicalLineupOf(pool, seasonKey, 1) ??
          historicalLineupOf(pool, seasonKey, 2);
        if (starters === null) return [];
        const players = historicalDepth(starters, anchor, adjacent);
        if (players.length < MIN_HISTORICAL_ROSTER_SIZE) return [];
        return [
          {
            seasonKey,
            players,
            starterVersionIds: starters.map((player) => player.playerVersionId),
            distance: Math.abs(projectedStrength(players) - target),
          },
        ];
      });
    if (choices.length === 0) {
      throw new Error(`Full Court has no historical rotation for ${team.teamId}`);
    }
    const rng = createRng(
      havocInstanceSeed(runSeed, 'full-court-historical-field-v1', team.teamId),
    );
    const nearest = Math.min(...choices.map((choice) => choice.distance));
    const { seasonKey, players, starterVersionIds } = variedStrength
      ? rng.weightedPick(
          choices,
          choices.map(({ distance }) => Math.exp(-(distance - nearest) / 4)),
        )
      : chooseHistoricalTeam(choices, rng);
    return { ...team, seasonKey, players, starterVersionIds };
  });
}

export interface FullCourtChaosTeam extends FullCourtHistoricalTeam {
  readonly theme: FullCourtChaosTheme;
}

const CHAOS_TARGET_MIN = 64;
const CHAOS_TARGET_MAX = 94;
const CHAOS_MAX_STARS = 3;
const CHAOS_STAR_OVERALL = 90;
const CHAOS_ATTEMPTS = 48;

function chaosThemeOf(roll: number): FullCourtChaosTheme {
  if (roll < 0.4) return 'balanced';
  if (roll < 0.55) return 'all-centers';
  if (roll < 0.7) return 'all-guards';
  if (roll < 0.85) return 'chuckers';
  return 'brick-wall';
}

function chaosDefenseScore(player: SeasonDraftCandidate): number {
  const ratings = player.detailedRatings;
  return (ratings.perimeterDefense + ratings.interiorDefense + ratings.steal + ratings.block) / 4;
}

function topChaosPool(
  representatives: readonly SeasonDraftCandidate[],
  score: (player: SeasonDraftCandidate) => number,
): SeasonDraftCandidate[] {
  const ranked = [...representatives].sort(
    (a, b) => score(b) - score(a) || a.playerId.localeCompare(b.playerId),
  );
  const size = Math.max(MIN_HISTORICAL_ROSTER_SIZE, Math.ceil(ranked.length * 0.4));
  return ranked.slice(0, size);
}

function chaosEligible(
  representatives: readonly SeasonDraftCandidate[],
  theme: FullCourtChaosTheme,
): SeasonDraftCandidate[] {
  switch (theme) {
    case 'all-centers':
      return representatives.filter((player) => player.positions.playable.includes('C'));
    case 'all-guards':
      return representatives.filter(
        (player) =>
          player.positions.playable.includes('PG') || player.positions.playable.includes('SG'),
      );
    case 'chuckers':
      return topChaosPool(representatives, (player) => player.tendencies.threePointRate);
    case 'brick-wall':
      return topChaosPool(representatives, chaosDefenseScore);
    case 'balanced':
      return [...representatives];
  }
}

function chaosStarters(players: readonly SeasonDraftCandidate[]): SeasonDraftCandidate[] {
  const ordered = [...players].sort(compareHistoricalMinutes);
  const byPosition = POSITIONS.map((position) =>
    ordered.filter((player) => player.positions.playable.includes(position)),
  );
  const selected: SeasonDraftCandidate[] = [];
  const used = new Set<string>();
  function assign(slot: number): boolean {
    const candidates = byPosition[slot];
    if (candidates === undefined) return true;
    for (const player of candidates) {
      if (used.has(player.playerId)) continue;
      selected.push(player);
      used.add(player.playerId);
      if (assign(slot + 1)) return true;
      selected.pop();
      used.delete(player.playerId);
    }
    return false;
  }
  return assign(0) ? selected : ordered.slice(0, 5);
}

function chaosSeasonKeyOf(players: readonly SeasonDraftCandidate[]): SeasonKey {
  const counts = new Map<SeasonKey, number>();
  for (const player of players)
    counts.set(player.seasonKey, (counts.get(player.seasonKey) ?? 0) + 1);
  let best: SeasonKey | undefined;
  let bestCount = -1;
  for (const seasonKey of [...counts.keys()].sort()) {
    const count = counts.get(seasonKey) ?? 0;
    if (count > bestCount) {
      best = seasonKey;
      bestCount = count;
    }
  }
  if (best === undefined) throw new Error('A chaos roster needs at least one player');
  return best;
}

/**
 * Chaos field: league-wide distinct people drawn from the whole catalog — any
 * franchise, any era — under a per-team theme and a wide per-team strength target.
 * The target band and star cap keep the extremes beatable; tendencies and ratings
 * do the rest. Seeded per team from the run seed, so a locked season rebuilds
 * identically on resume.
 */
export function buildFullCourtChaosField(input: {
  readonly field: readonly LeagueFieldTeam[];
  readonly catalog: SeasonDraftCatalog;
  readonly runSeed: Seed;
  readonly excludePlayerIds?: ReadonlySet<PlayerId>;
}): readonly FullCourtChaosTeam[] {
  const { field, catalog, runSeed } = input;
  const excluded = input.excludePlayerIds ?? new Set<PlayerId>();
  const versionsByPerson = new Map<PlayerId, SeasonDraftCandidate[]>();
  for (const candidate of catalog.candidates) {
    if (candidate.anchors === undefined || excluded.has(candidate.playerId)) continue;
    const versions = versionsByPerson.get(candidate.playerId);
    if (versions === undefined) versionsByPerson.set(candidate.playerId, [candidate]);
    else versions.push(candidate);
  }
  const versionRng = createRng(havocInstanceSeed(runSeed, 'full-court-chaos-versions-v1'));
  const representatives = [...versionsByPerson.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, versions]) => {
      const sorted = [...versions].sort((a, b) =>
        a.playerVersionId.localeCompare(b.playerVersionId),
      );
      return sorted.length === 1 ? sorted[0] : versionRng.pick(sorted);
    })
    .filter((player): player is SeasonDraftCandidate => player !== undefined);

  const used = new Set<PlayerId>(excluded);
  return field.map((team) => {
    const rng = createRng(havocInstanceSeed(runSeed, 'full-court-chaos-field-v1', team.teamId));
    let theme = chaosThemeOf(rng.next());
    const target = CHAOS_TARGET_MIN + rng.next() * (CHAOS_TARGET_MAX - CHAOS_TARGET_MIN);
    const rosterSize = MIN_HISTORICAL_ROSTER_SIZE + rng.nextInt(0, 2);
    let eligible = chaosEligible(representatives, theme).filter(
      (player) => !used.has(player.playerId),
    );
    if (eligible.length < rosterSize) {
      theme = 'balanced';
      eligible = representatives.filter((player) => !used.has(player.playerId));
    }
    if (eligible.length < rosterSize) {
      throw new Error(
        `Full Court chaos field cannot fill ${team.teamId}: the catalog has too few distinct players left`,
      );
    }

    let best: SeasonDraftCandidate[] | undefined;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let attempt = 0; attempt < CHAOS_ATTEMPTS; attempt += 1) {
      const drawn = shuffle(eligible, rng).slice(0, rosterSize);
      const stars = drawn.filter(
        (player) => player.summaryRatings.overallRating >= CHAOS_STAR_OVERALL,
      ).length;
      const score =
        Math.abs(projectedStrength(drawn) - target) + Math.max(0, stars - CHAOS_MAX_STARS) * 10;
      if (score < bestScore) {
        best = drawn;
        bestScore = score;
      }
      if (score <= 2) break;
    }
    if (best === undefined)
      throw new Error(`Full Court chaos field drew no roster for ${team.teamId}`);
    for (const player of best) used.add(player.playerId);

    const starters = chaosStarters(best);
    const starterIds = new Set(starters.map((player) => player.playerId));
    const reserves = [...best]
      .filter((player) => !starterIds.has(player.playerId))
      .sort(compareHistoricalMinutes);
    const players = [...starters, ...reserves];
    return {
      ...team,
      theme,
      seasonKey: chaosSeasonKeyOf(players),
      players,
      starterVersionIds: starters.map((player) => player.playerVersionId),
    };
  });
}

export type FullCourtLeagueGame = FullCourtLeagueGameContract;

export function buildFullCourtLeagueSchedule(input: {
  readonly field: readonly LeagueFieldTeam[];
  readonly runSeed: Seed;
}): readonly FullCourtLeagueGame[] {
  const { games } = buildLeagueSchedule({ ...input, rules: NBA_LEAGUE_RULES });
  return games.map((game) => {
    const slotIndex = game.slot - 1;
    const dayRng = createRng(
      havocInstanceSeed(input.runSeed, 'full-court-calendar-v1', game.gameId),
    );
    return {
      ...game,
      dayOffset: 2 * slotIndex + 2 * Math.floor(slotIndex / 20) + dayRng.nextInt(0, 1),
    };
  });
}
