import { havocInstanceSeed, type Seed } from '@hoop-rush/data-contracts';
import { createRng, shuffle, type Rng } from '../sim/rng.ts';
import type { LeagueAlignment, LeagueFieldTeam, LeagueFranchiseAssignment } from './types.ts';

export type { LeagueAlignment, LeagueFieldTeam, LeagueFranchiseAssignment } from './types.ts';

export interface LeagueFieldRules<Conference extends string, Division extends string> {
  readonly teamCount: number;
  readonly teamIds: readonly string[];
  readonly alignmentOf: (teamId: string) => LeagueAlignment<Conference, Division>;
  readonly label?: string;
}

export interface LeagueScheduleRules<
  Conference extends string,
  Division extends string,
> extends LeagueFieldRules<Conference, Division> {
  readonly gamesPerTeam: number;
  readonly divisionGamesPerTeam: number;
  readonly conferenceGamesPerTeam: number;
  readonly conferences: readonly Conference[];
  readonly divisions: Readonly<Record<Division, readonly string[]>>;
  readonly conferenceDivisions: Readonly<Record<Conference, readonly Division[]>>;
  readonly oppositeConferencePairs: readonly (readonly [Conference, Conference])[];
  readonly gameIdOf: (slot: number, homeTeamId: string, awayTeamId: string) => string;
  readonly scheduleSeed: (runSeed: Seed) => Seed;
  readonly assignmentSeed: (runSeed: Seed) => Seed;
}

export interface LeagueScheduleEntry {
  readonly gameId: string;
  readonly slot: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
}

export interface LeagueSchedule {
  readonly teams: readonly LeagueFieldTeam[];
  readonly games: readonly LeagueScheduleEntry[];
}

function labelOf(rules: { readonly label?: string }): string {
  return rules.label ?? 'league';
}

export function assignLeagueFranchise<Conference extends string, Division extends string>(input: {
  readonly runSeed: Seed;
  readonly field: readonly LeagueFieldTeam[];
  readonly rules: LeagueScheduleRules<Conference, Division>;
}): LeagueFranchiseAssignment<Conference, Division> {
  const { field, rules } = input;
  const label = labelOf(rules);
  const ordered = [...field].sort((left, right) =>
    left.teamId < right.teamId ? -1 : left.teamId > right.teamId ? 1 : 0,
  );
  if (ordered.length !== rules.teamCount) {
    throw new Error(
      `${label} takeover requires ${String(rules.teamCount)} franchises (got ${String(ordered.length)})`,
    );
  }
  for (const team of ordered) rules.alignmentOf(team.teamId);
  const rng = createRng(rules.assignmentSeed(input.runSeed));
  const assigned = rng.pick(ordered);
  const alignment = rules.alignmentOf(assigned.teamId);
  return {
    franchiseId: assigned.teamId,
    displayName: assigned.displayName,
    conference: alignment.conference,
    division: alignment.division,
  };
}

export function validateLeagueField<Conference extends string, Division extends string>(
  field: readonly LeagueFieldTeam[],
  rules: LeagueFieldRules<Conference, Division>,
): void {
  const label = labelOf(rules);
  if (field.length !== rules.teamCount) {
    throw new Error(
      `${label} league field requires ${String(rules.teamCount)} franchises (got ${String(field.length)})`,
    );
  }
  const seen = new Set<string>();
  for (const team of field) {
    if (seen.has(team.teamId)) {
      throw new Error(`${label} league field repeats franchise ${team.teamId}`);
    }
    seen.add(team.teamId);
    rules.alignmentOf(team.teamId);
  }
  for (const teamId of rules.teamIds) {
    if (!seen.has(teamId)) {
      throw new Error(`${label} league field is missing franchise ${teamId}`);
    }
  }
}

export function leagueFieldOf<Conference extends string, Division extends string>(
  bracket: { readonly opponents: readonly LeagueFieldTeam[] },
  rules: LeagueFieldRules<Conference, Division>,
): LeagueFieldTeam[] {
  const field = bracket.opponents.map((opponent) => ({
    teamId: opponent.teamId,
    displayName: opponent.displayName,
  }));
  validateLeagueField(field, rules);
  return field;
}

/** Canonical unordered pair key shared by every league schedule builder. */
export function leaguePairKey(left: string, right: string): string {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

function pairKey(left: string, right: string): string {
  return leaguePairKey(left, right);
}

function pairOf(key: string): [string, string] {
  const [left, right] = key.split('|');
  if (left === undefined || right === undefined)
    throw new Error(`league schedule: bad pair ${key}`);
  return [left, right];
}

interface PairQuota {
  readonly left: string;
  readonly right: string;
  readonly games: number;
  leftHome: number;
}

function divisionTeams<Conference extends string, Division extends string>(
  rules: LeagueScheduleRules<Conference, Division>,
  division: Division,
): readonly string[] {
  return rules.divisions[division];
}

function conferenceTeams<Conference extends string, Division extends string>(
  rules: LeagueScheduleRules<Conference, Division>,
  conference: Conference,
): readonly string[] {
  return rules.conferenceDivisions[conference].flatMap((division) =>
    divisionTeams(rules, division),
  );
}

function conferenceDivisions<Conference extends string, Division extends string>(
  rules: LeagueScheduleRules<Conference, Division>,
  conference: Conference,
): readonly Division[] {
  return rules.conferenceDivisions[conference];
}

function threeGameOrientation<Conference extends string, Division extends string>(
  conference: Conference,
  pairs: readonly PairQuota[],
  rules: LeagueScheduleRules<Conference, Division>,
): Map<string, boolean> {
  const three = pairs.filter((pair) => pair.games === 3);
  const adjacency = new Map<string, string[]>();
  for (const team of conferenceTeams(rules, conference)) {
    adjacency.set(team, []);
  }
  for (const pair of three) {
    adjacency.get(pair.left)?.push(pair.right);
    adjacency.get(pair.right)?.push(pair.left);
  }
  const remaining = new Map<string, string[]>();
  for (const [team, neighbours] of adjacency) remaining.set(team, [...neighbours]);
  const first = [...adjacency.keys()].sort()[0];
  if (first === undefined)
    throw new Error(`${labelOf(rules)} schedule: an empty conference has no teams`);
  const circuit: string[] = [];
  const stack: string[] = [first];
  while (stack.length > 0) {
    const team = stack[stack.length - 1];
    if (team === undefined) break;
    const neighbours = remaining.get(team) ?? [];
    if (neighbours.length === 0) {
      stack.pop();
      circuit.push(team);
      continue;
    }
    const next = neighbours.pop();
    if (next === undefined) continue;
    const reverse = remaining.get(next) ?? [];
    const index = reverse.indexOf(team);
    if (index >= 0) reverse.splice(index, 1);
    remaining.set(next, reverse);
    stack.push(next);
  }
  if (circuit.length !== three.length + 1) {
    throw new Error(`${labelOf(rules)} schedule: the three-game graph is not Eulerian`);
  }
  const oriented = new Map<string, boolean>();
  const edges = [...circuit].reverse();
  for (let index = 0; index + 1 < edges.length; index += 1) {
    const from = edges[index];
    const to = edges[index + 1];
    if (from === undefined || to === undefined) continue;
    const pair = pairOf(pairKey(from, to));
    oriented.set(pairKey(from, to), pair[0] === from);
  }
  return oriented;
}

function buildPairQuotas<Conference extends string, Division extends string>(
  rng: Rng,
  rules: LeagueScheduleRules<Conference, Division>,
): PairQuota[] {
  const quotas = new Map<string, number>();
  const set = (left: string, right: string, games: number): void => {
    quotas.set(pairKey(left, right), games);
  };
  for (const conference of rules.conferences) {
    for (const division of conferenceDivisions(rules, conference)) {
      const teams = divisionTeams(rules, division);
      for (let left = 0; left < teams.length; left += 1) {
        for (let right = left + 1; right < teams.length; right += 1) {
          set(teams[left] ?? '', teams[right] ?? '', 4);
        }
      }
    }
  }
  for (const conference of rules.conferences) {
    const divisions = conferenceDivisions(rules, conference);
    for (let left = 0; left < divisions.length; left += 1) {
      for (let right = left + 1; right < divisions.length; right += 1) {
        const firstDivision = divisions[left];
        const secondDivision = divisions[right];
        if (firstDivision === undefined || secondDivision === undefined) continue;
        const first = divisionTeams(rules, firstDivision);
        const second = divisionTeams(rules, secondDivision);
        const shift = rng.nextInt(0, second.length - 1);
        for (let index = 0; index < first.length; index += 1) {
          for (let offset = 0; offset < 3; offset += 1) {
            quotas.set(
              pairKey(first[index] ?? '', second[(index + shift + offset) % second.length] ?? ''),
              4,
            );
          }
        }
        for (const leftTeam of first) {
          for (const rightTeam of second) {
            const key = pairKey(leftTeam, rightTeam);
            if (!quotas.has(key)) quotas.set(key, 3);
          }
        }
      }
    }
  }
  for (const [leftConference, rightConference] of rules.oppositeConferencePairs) {
    const left = conferenceTeams(rules, leftConference);
    const right = conferenceTeams(rules, rightConference);
    for (const leftTeam of left) {
      for (const rightTeam of right) quotas.set(pairKey(leftTeam, rightTeam), 2);
    }
  }
  const pairs: PairQuota[] = [...quotas.entries()].map(([key, games]) => {
    const [left, right] = pairOf(key);
    return { left, right, games, leftHome: 0 };
  });
  const oriented = new Map<string, boolean>();
  for (const conference of rules.conferences) {
    const conferencePairs = pairs.filter(
      (pair) =>
        rules.alignmentOf(pair.left).conference === conference &&
        rules.alignmentOf(pair.right).conference === conference,
    );
    for (const [key, value] of threeGameOrientation(conference, conferencePairs, rules)) {
      oriented.set(key, value);
    }
  }
  for (const pair of pairs) {
    if (pair.games === 3) {
      const firstGetsTwo = oriented.get(pairKey(pair.left, pair.right));
      if (firstGetsTwo === undefined) {
        throw new Error(
          `${labelOf(rules)} schedule: missing orientation for ${pair.left} vs ${pair.right}`,
        );
      }
      pair.leftHome = firstGetsTwo ? 2 : 1;
    } else {
      pair.leftHome = pair.games / 2;
    }
  }
  return pairs;
}

function findPerfectMatching(
  remaining: ReadonlyMap<string, number>,
  teams: readonly string[],
  rng: Rng,
): Array<[string, string]> | null {
  const adjacency = new Map<string, string[]>();
  for (const team of teams) adjacency.set(team, []);
  for (const [key, games] of remaining) {
    if (games <= 0) continue;
    const [left, right] = pairOf(key);
    adjacency.get(left)?.push(right);
    adjacency.get(right)?.push(left);
  }
  for (const [team, neighbours] of adjacency) {
    const shuffled: string[] = [];
    const pool = [...neighbours];
    while (pool.length > 0) {
      const index = rng.nextInt(0, pool.length - 1);
      const picked = pool.splice(index, 1)[0];
      if (picked !== undefined) shuffled.push(picked);
    }
    adjacency.set(team, shuffled);
  }
  const used = new Set<string>();
  const pairing: Array<[string, string]> = [];
  const solve = (): boolean => {
    let chosen: string | null = null;
    let options: string[] = [];
    for (const team of teams) {
      if (used.has(team)) continue;
      const available = (adjacency.get(team) ?? []).filter((other) => !used.has(other));
      if (available.length === 0) return false;
      if (chosen === null || available.length < options.length) {
        chosen = team;
        options = available;
      }
      if (options.length === 1) break;
    }
    if (chosen === null) return true;
    for (const other of options) {
      used.add(chosen);
      used.add(other);
      pairing.push([chosen, other]);
      if (solve()) return true;
      pairing.pop();
      used.delete(chosen);
      used.delete(other);
    }
    return false;
  };
  return solve() ? pairing : null;
}

function planRounds(
  pairs: readonly PairQuota[],
  teams: readonly string[],
  gamesPerTeam: number,
  rng: Rng,
) {
  const remaining = new Map<string, number>();
  for (const pair of pairs) remaining.set(pairKey(pair.left, pair.right), pair.games);
  const rounds: Array<Array<[string, string]>> = [];
  for (let round = 0; round < gamesPerTeam; round += 1) {
    const matching = findPerfectMatching(remaining, teams, rng);
    if (matching === null) return null;
    for (const [left, right] of matching) {
      const key = pairKey(left, right);
      remaining.set(key, (remaining.get(key) ?? 0) - 1);
    }
    rounds.push(matching);
  }
  for (const value of remaining.values()) if (value !== 0) return null;
  return rounds;
}

function findPerfectMatchingShuffled(
  remaining: ReadonlyMap<string, number>,
  teams: readonly string[],
  rng: Rng,
): Array<[string, string]> | null {
  const adjacency = new Map<string, string[]>();
  for (const team of teams) adjacency.set(team, []);
  for (const [key, games] of remaining) {
    if (games <= 0) continue;
    const [left, right] = key.split('|');
    if (left === undefined || right === undefined) continue;
    adjacency.get(left)?.push(right);
    adjacency.get(right)?.push(left);
  }
  for (const [team, neighbours] of adjacency) {
    adjacency.set(team, shuffle(neighbours, rng));
  }
  const used = new Set<string>();
  const pairing: Array<[string, string]> = [];
  const solve = (): boolean => {
    if (used.size === teams.length) return true;
    let chosen: string | null = null;
    let options: string[] = [];
    for (const team of teams) {
      if (used.has(team)) continue;
      const available = (adjacency.get(team) ?? []).filter((other) => !used.has(other));
      if (available.length === 0) return false;
      if (chosen === null || available.length < options.length) {
        chosen = team;
        options = available;
      }
      if (options.length === 1) break;
    }
    if (chosen === null) return true;
    for (const other of options) {
      used.add(chosen);
      used.add(other);
      pairing.push([chosen, other]);
      if (solve()) return true;
      pairing.pop();
      used.delete(chosen);
      used.delete(other);
    }
    return false;
  };
  return solve() ? pairing : null;
}

/**
 * Plans `rounds` perfect-matching rounds that consume every entry of
 * `pairGames` (keyed by `leaguePairKey`), or returns null when no complete
 * plan exists. Neighbour order is shuffled with `rng` across all rounds.
 *
 * This shuffle-based planner serves builders whose seeded schedules were
 * generated with it (Rewrite); `buildLeagueSchedule` keeps its own matcher
 * so Cap Rush and Full Court schedules stay byte-identical.
 */
export function planPerfectMatchingRounds(input: {
  readonly pairGames: ReadonlyMap<string, number>;
  readonly teams: readonly string[];
  readonly rounds: number;
  readonly rng: Rng;
}): Array<Array<[string, string]>> | null {
  const remaining = new Map(input.pairGames);
  const rounds: Array<Array<[string, string]>> = [];
  for (let round = 0; round < input.rounds; round += 1) {
    const matching = findPerfectMatchingShuffled(remaining, input.teams, input.rng);
    if (matching === null) return null;
    for (const [left, right] of matching) {
      const key = leaguePairKey(left, right);
      remaining.set(key, (remaining.get(key) ?? 0) - 1);
    }
    rounds.push(matching);
  }
  for (const value of remaining.values()) {
    if (value !== 0) return null;
  }
  return rounds;
}

/**
 * Whether the left side of a pair hosts the ordinal-th (0-based) meeting,
 * spreading `leftHome` home games as evenly as possible across the pair's
 * `games` meetings.
 */
export function leftIsHomeAtOrdinal(ordinal: number, leftHome: number, games: number): boolean {
  return Math.floor(((ordinal + 1) * leftHome) / games) > Math.floor((ordinal * leftHome) / games);
}

function assignHomeCourt(
  rounds: ReadonlyArray<Array<[string, string]>>,
  pairs: readonly PairQuota[],
  gameIdOf: (slot: number, homeTeamId: string, awayTeamId: string) => string,
): LeagueScheduleEntry[] {
  const byPair = new Map(pairs.map((pair) => [pairKey(pair.left, pair.right), pair]));
  const seen = new Map<string, number>();
  const entries: LeagueScheduleEntry[] = [];
  for (let index = 0; index < rounds.length; index += 1) {
    const slot = index + 1;
    for (const [first, second] of rounds[index] ?? []) {
      const key = pairKey(first, second);
      const pair = byPair.get(key);
      if (pair === undefined) throw new Error(`league schedule: unknown pairing ${key}`);
      const ordinal = seen.get(key) ?? 0;
      seen.set(key, ordinal + 1);
      const leftIsHome = leftIsHomeAtOrdinal(ordinal, pair.leftHome, pair.games);
      const home = leftIsHome ? pair.left : pair.right;
      const away = leftIsHome ? pair.right : pair.left;
      entries.push({
        gameId: gameIdOf(slot, home, away),
        slot,
        homeTeamId: home,
        awayTeamId: away,
      });
    }
  }
  return entries;
}

export function buildLeagueSchedule<Conference extends string, Division extends string>(input: {
  readonly runSeed: Seed;
  readonly field: readonly LeagueFieldTeam[];
  readonly rules: LeagueScheduleRules<Conference, Division>;
}): LeagueSchedule {
  const { rules } = input;
  validateLeagueField(input.field, rules);
  const teams = [...input.field].map((team) => team.teamId).sort();
  const seed = rules.scheduleSeed(input.runSeed);
  let lastFailures: string[] = [];
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const rng = createRng(seed, attempt);
    const pairs = buildPairQuotas(rng, rules);
    const rounds = planRounds(pairs, teams, rules.gamesPerTeam, rng);
    if (rounds === null) {
      lastFailures = ['round planning failed'];
      continue;
    }
    const games = assignHomeCourt(rounds, pairs, rules.gameIdOf);
    const failures = validateLeagueSchedule(games, input.field, rules);
    if (failures.length === 0) return { teams: input.field, games };
    lastFailures = failures;
  }
  throw new Error(
    `${labelOf(rules)} schedule: failed to generate a valid ${String(rules.gamesPerTeam)}-game league schedule: ${lastFailures.slice(0, 6).join('; ')}`,
  );
}

export function validateLeagueSchedule<Conference extends string, Division extends string>(
  games: readonly LeagueScheduleEntry[],
  field: readonly LeagueFieldTeam[],
  rules: LeagueScheduleRules<Conference, Division>,
): string[] {
  const failures: string[] = [];
  const ids = new Set(field.map((team) => team.teamId));
  const expectedGames = (rules.teamCount * rules.gamesPerTeam) / 2;
  if (games.length !== expectedGames) {
    failures.push(`schedule must hold ${String(expectedGames)} games`);
  }
  const half = rules.gamesPerTeam / 2;
  const home = new Map<string, number>();
  const away = new Map<string, number>();
  const pairCounts = new Map<string, number>();
  const slots = new Map<number, Set<string>>();
  for (const game of games) {
    if (!ids.has(game.homeTeamId) || !ids.has(game.awayTeamId)) {
      failures.push(`game ${game.gameId} references an unknown team`);
      continue;
    }
    if (game.homeTeamId === game.awayTeamId) {
      failures.push(`game ${game.gameId} plays a team against itself`);
    }
    const slotTeams = slots.get(game.slot) ?? new Set<string>();
    if (slotTeams.has(game.homeTeamId) || slotTeams.has(game.awayTeamId)) {
      failures.push(`slot ${String(game.slot)} double-books a team`);
    }
    slotTeams.add(game.homeTeamId);
    slotTeams.add(game.awayTeamId);
    slots.set(game.slot, slotTeams);
    home.set(game.homeTeamId, (home.get(game.homeTeamId) ?? 0) + 1);
    away.set(game.awayTeamId, (away.get(game.awayTeamId) ?? 0) + 1);
    const key = pairKey(game.homeTeamId, game.awayTeamId);
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
  }
  for (let slot = 1; slot <= rules.gamesPerTeam; slot += 1) {
    if ((slots.get(slot)?.size ?? 0) !== rules.teamCount) {
      failures.push(`slot ${String(slot)} does not schedule every team`);
    }
  }
  for (const team of field) {
    const homeGames = home.get(team.teamId) ?? 0;
    const awayGames = away.get(team.teamId) ?? 0;
    if (homeGames !== half || awayGames !== half) {
      failures.push(`${team.teamId} plays ${String(homeGames)} home and ${String(awayGames)} away`);
    }
  }
  for (const team of field) {
    const alignment = rules.alignmentOf(team.teamId);
    let divisionGames = 0;
    let conferenceGames = 0;
    for (const [key, count] of pairCounts) {
      const [left, right] = pairOf(key);
      if (left !== team.teamId && right !== team.teamId) continue;
      const other = left === team.teamId ? right : left;
      const otherAlignment = rules.alignmentOf(other);
      if (otherAlignment.division === alignment.division) divisionGames += count;
      else if (otherAlignment.conference === alignment.conference) conferenceGames += count;
    }
    if (divisionGames !== rules.divisionGamesPerTeam) {
      failures.push(`${team.teamId} plays ${String(divisionGames)} division games`);
    }
    if (conferenceGames !== rules.conferenceGamesPerTeam) {
      failures.push(`${team.teamId} plays ${String(conferenceGames)} conference games`);
    }
  }
  if (pairCounts.size !== (rules.teamCount * (rules.teamCount - 1)) / 2) {
    failures.push('schedule must pair every franchise');
  }
  return failures;
}

export function leagueUserScheduleOf(input: {
  readonly games: readonly LeagueScheduleEntry[];
  readonly userTeamId: string;
  readonly gamesPerTeam: number;
  readonly label?: string;
}): Array<{ gameNumber: number; opponentId: string; humanHome: boolean }> {
  const label = input.label ?? 'league';
  const entries = input.games
    .filter((game) => game.homeTeamId === input.userTeamId || game.awayTeamId === input.userTeamId)
    .sort((left, right) => left.slot - right.slot);
  if (entries.length !== input.gamesPerTeam) {
    throw new Error(`${label} schedule: user team plays ${String(entries.length)} games`);
  }
  return entries.map((game, index) => {
    if (game.slot !== index + 1) {
      throw new Error(`${label} schedule: the user must play one game per slot`);
    }
    const humanHome = game.homeTeamId === input.userTeamId;
    const opponentId = humanHome ? game.awayTeamId : game.homeTeamId;
    return { gameNumber: index + 1, opponentId, humanHome };
  });
}

export interface SeasonScheduleTeam {
  readonly teamId: string;
  readonly conference: string;
}

export interface SeasonScheduleGame {
  gameId: string;
  slot: number;
  homeTeamId: string;
  awayTeamId: string;
  dayOffset: number;
}

export interface SeasonScheduleSeedNamespace {
  readonly order: string;
  readonly slots: string;
  readonly even: string;
}

export const REWRITE_SCHEDULE_SEED_NAMESPACE: SeasonScheduleSeedNamespace = {
  order: 'rewrite-schedule-v1',
  slots: 'rewrite-slots-v1',
  even: 'rewrite-even-schedule-v1',
};

export function seasonScheduleDayOffset(slot: number): number {
  return slot * 3 - (slot % 11 === 0 ? 2 : 0);
}

interface SeasonSchedulePairQuota {
  readonly left: string;
  readonly right: string;
  games: number;
  extraHomeTeamId: string | null;
}

interface ResolvedSeasonScheduleOptions extends SeasonScheduleOptions {
  readonly seedNamespace: SeasonScheduleSeedNamespace;
}

/**
 * Per-pair game quotas on a circulant skeleton: every pair gets 2 games, then
 * whole distance classes get +2 or +1 until each team reaches 82 games. The
 * +1 classes are chosen so every team has an even number of 3-game series,
 * which keeps a 41/41 home/away split reachable by an Eulerian orientation.
 */
function seasonBuildPairQuotas(teamIds: readonly string[]): SeasonSchedulePairQuota[] {
  const n = teamIds.length;
  const extraNeeded = 84 - 2 * n;
  if (extraNeeded < 0) {
    throw new Error(`league schedule: ${String(n)} teams cannot fit 82 games with base quotas`);
  }
  const classes: { distance: number; degree: number; pairs: Array<[string, string]> }[] = [];
  const maxDistance = Math.floor(n / 2);
  for (let distance = 1; distance <= maxDistance; distance += 1) {
    const pairs: Array<[string, string]> = [];
    if (2 * distance === n) {
      for (let i = 0; i < n / 2; i += 1) {
        pairs.push([teamIds[i] ?? '', teamIds[i + distance] ?? '']);
      }
      classes.push({ distance, degree: 1, pairs });
    } else {
      const seen = new Set<string>();
      for (let i = 0; i < n; i += 1) {
        const j = (i + distance) % n;
        const key = i < j ? `${String(i)}|${String(j)}` : `${String(j)}|${String(i)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push([teamIds[i] ?? '', teamIds[j] ?? '']);
      }
      classes.push({ distance, degree: 2, pairs });
    }
  }
  const extraByDistance = new Map<number, number>();
  let remaining = extraNeeded;
  let oddNeighbors = 0;
  for (const cls of classes) {
    if (remaining <= 0) {
      extraByDistance.set(cls.distance, 0);
      continue;
    }
    const costDouble = 2 * cls.degree;
    if (remaining >= costDouble) {
      extraByDistance.set(cls.distance, 2);
      remaining -= costDouble;
    } else if (remaining >= cls.degree) {
      extraByDistance.set(cls.distance, 1);
      remaining -= cls.degree;
      oddNeighbors += cls.degree;
    } else {
      extraByDistance.set(cls.distance, 0);
    }
  }
  if (remaining !== 0) {
    for (const cls of [...classes].reverse()) {
      if (remaining <= 0) break;
      const current = extraByDistance.get(cls.distance) ?? 0;
      if (current < 2 && remaining >= cls.degree) {
        extraByDistance.set(cls.distance, current + 1);
        remaining -= cls.degree;
        oddNeighbors += cls.degree;
      }
    }
  }
  if (remaining !== 0) {
    throw new Error(
      `league schedule: could not distribute ${String(extraNeeded)} extra games for ${String(n)} teams`,
    );
  }
  if (oddNeighbors % 2 !== 0) {
    const antipodal = classes[classes.length - 1];
    const nearest = classes[classes.length - 2];
    if (
      antipodal !== undefined &&
      nearest !== undefined &&
      2 * antipodal.degree === nearest.degree
    ) {
      const antiExtra = extraByDistance.get(antipodal.distance) ?? 0;
      const nearExtra = extraByDistance.get(nearest.distance) ?? 0;
      if (antiExtra === 0 && nearExtra >= 1) {
        extraByDistance.set(antipodal.distance, 2);
        extraByDistance.set(nearest.distance, nearExtra - 1);
      } else if (antiExtra === 2 && nearExtra < 2) {
        extraByDistance.set(antipodal.distance, 0);
        extraByDistance.set(nearest.distance, nearExtra + 1);
      }
    }
  }
  const quotas = new Map<string, SeasonSchedulePairQuota>();
  for (const cls of classes) {
    const games = 2 + (extraByDistance.get(cls.distance) ?? 0);
    for (const [a, b] of cls.pairs) {
      quotas.set(leaguePairKey(a, b), { left: a, right: b, games, extraHomeTeamId: null });
    }
  }
  seasonAssignExtraHomes(quotas);
  return [...quotas.values()];
}

/** Orient each 3-game pair so every team hosts exactly half its odd-series extras. */
function seasonAssignExtraHomes(quotas: Map<string, SeasonSchedulePairQuota>): void {
  const oddPairs = [...quotas.values()].filter((quota) => quota.games % 2 === 1);
  const adjacency = new Map<string, Array<{ to: string; key: string }>>();
  const ensure = (teamId: string): Array<{ to: string; key: string }> => {
    let list = adjacency.get(teamId);
    if (list === undefined) {
      list = [];
      adjacency.set(teamId, list);
    }
    return list;
  };
  for (const quota of oddPairs) {
    const key = leaguePairKey(quota.left, quota.right);
    ensure(quota.left).push({ to: quota.right, key });
    ensure(quota.right).push({ to: quota.left, key });
  }
  const used = new Set<string>();
  for (const quota of oddPairs) {
    const startKey = leaguePairKey(quota.left, quota.right);
    if (used.has(startKey)) continue;
    let current = quota.left;
    for (;;) {
      const edge = ensure(current).find((candidate) => !used.has(candidate.key));
      if (edge === undefined) break;
      used.add(edge.key);
      const usedQuota = quotas.get(edge.key);
      if (usedQuota !== undefined) usedQuota.extraHomeTeamId = current;
      current = edge.to;
      if (current === quota.left) break;
    }
  }
}

interface SeasonOrientedGame {
  homeTeamId: string;
  awayTeamId: string;
}

function seasonHomeSequence(quota: SeasonSchedulePairQuota): SeasonOrientedGame[] {
  const { left, right } = quota;
  const sequence: SeasonOrientedGame[] = [];
  if (quota.games === 2) {
    sequence.push({ homeTeamId: left, awayTeamId: right });
    sequence.push({ homeTeamId: right, awayTeamId: left });
  } else if (quota.games === 4) {
    sequence.push({ homeTeamId: left, awayTeamId: right });
    sequence.push({ homeTeamId: right, awayTeamId: left });
    sequence.push({ homeTeamId: left, awayTeamId: right });
    sequence.push({ homeTeamId: right, awayTeamId: left });
  } else {
    const extra = quota.extraHomeTeamId ?? left;
    const other = extra === left ? right : left;
    sequence.push({ homeTeamId: extra, awayTeamId: other });
    sequence.push({ homeTeamId: other, awayTeamId: extra });
    sequence.push({ homeTeamId: extra, awayTeamId: other });
  }
  return sequence;
}

function seasonBuildCycleSchedule(options: ResolvedSeasonScheduleOptions): {
  games: SeasonScheduleGame[];
} {
  const teamIds = options.teams.map((team) => team.teamId);
  const rng = createRng(havocInstanceSeed(options.runSeed, options.seedNamespace.order));
  const ordered = shuffle(teamIds, rng);
  const quotas = seasonBuildPairQuotas(ordered);
  const quotaByPair = new Map(
    quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota]),
  );
  const copyIndexByPair = new Map<string, number>();
  const orientedFor = (a: string, b: string): SeasonOrientedGame => {
    const key = leaguePairKey(a, b);
    const quota = quotaByPair.get(key);
    if (quota === undefined) throw new Error(`league schedule: missing quota for ${key}`);
    const copy = copyIndexByPair.get(key) ?? 0;
    copyIndexByPair.set(key, copy + 1);
    const sequence = seasonHomeSequence(quota);
    const game = sequence[copy];
    if (game === undefined) throw new Error(`league schedule: copy overflow for ${key}`);
    return game;
  };

  const n = ordered.length;
  const slotsGames: SeasonOrientedGame[][] = [];
  const maxDistance = Math.floor(n / 2);
  for (let distance = 1; distance <= maxDistance; distance += 1) {
    const gamesForDistance = 2 + seasonDistanceExtra(ordered, quotas, distance);
    const isAntipodal = 2 * distance === n;
    for (let copy = 0; copy < gamesForDistance; copy += 1) {
      if (isAntipodal) {
        const slot: SeasonOrientedGame[] = [];
        for (let i = 0; i < n / 2; i += 1) {
          slot.push(orientedFor(ordered[i] ?? '', ordered[i + distance] ?? ''));
        }
        slotsGames.push(slot);
        continue;
      }
      const visited = new Set<string>();
      const slotA: SeasonOrientedGame[] = [];
      const slotB: SeasonOrientedGame[] = [];
      for (const start of ordered) {
        if (visited.has(start)) continue;
        const cycle: string[] = [];
        let current: string = start;
        while (!visited.has(current)) {
          visited.add(current);
          cycle.push(current);
          const index = ordered.indexOf(current);
          current = ordered[(index + distance) % n] ?? '';
        }
        for (let edge = 0; edge < cycle.length; edge += 1) {
          const a = cycle[edge] ?? '';
          const b = cycle[(edge + 1) % cycle.length] ?? '';
          const oriented = orientedFor(a, b);
          if (edge % 2 === 0) slotA.push(oriented);
          else slotB.push(oriented);
        }
      }
      slotsGames.push(slotA, slotB);
    }
  }
  const shuffledSlots = shuffle(
    slotsGames,
    createRng(havocInstanceSeed(options.runSeed, options.seedNamespace.slots)),
  );
  if (shuffledSlots.length !== 82) {
    throw new Error(
      `league schedule: built ${String(shuffledSlots.length)} slots, expected 82 for ${String(n)} teams`,
    );
  }
  const dayOffsetForSlot = options.dayOffsetForSlot ?? seasonScheduleDayOffset;
  const prefix = options.gameIdPrefix ?? 'rw';
  const games: SeasonScheduleGame[] = [];
  shuffledSlots.forEach((slotGames, index) => {
    const slot = index + 1;
    for (const game of slotGames) {
      games.push({
        gameId: `${prefix}-${String(slot)}-${game.homeTeamId}-${game.awayTeamId}`,
        slot,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        dayOffset: dayOffsetForSlot(slot),
      });
    }
  });
  return { games };
}

function seasonDistanceExtra(
  ordered: readonly string[],
  quotas: readonly SeasonSchedulePairQuota[],
  distance: number,
): number {
  const n = ordered.length;
  const a = ordered[0] ?? '';
  const b = ordered[distance % n] ?? '';
  const quota = quotas.find(
    (candidate) => leaguePairKey(candidate.left, candidate.right) === leaguePairKey(a, b),
  );
  if (quota === undefined) throw new Error('league schedule: distance quota missing');
  return quota.games - 2;
}

function seasonBuildEvenQuotas(
  options: ResolvedSeasonScheduleOptions,
  ordered: readonly string[],
): SeasonSchedulePairQuota[] | null {
  const n = ordered.length;
  const extraNeeded = 84 - 2 * n;
  if (extraNeeded < 0) return null;
  const conferenceOf = new Map<string, string>(
    options.teams.map((team) => [team.teamId, team.conference]),
  );
  const quotas = new Map<string, SeasonSchedulePairQuota>();
  const east = ordered.filter((teamId) => conferenceOf.get(teamId) === 'east');
  const west = ordered.filter((teamId) => conferenceOf.get(teamId) === 'west');
  if (east.length + west.length !== n) return null;
  for (const a of east) {
    for (const b of west) {
      const key = leaguePairKey(a, b);
      const [left, right] = a < b ? [a, b] : [b, a];
      quotas.set(key, { left, right, games: 2, extraHomeTeamId: null });
    }
  }
  for (const conferenceTeams of [east, west]) {
    const m = conferenceTeams.length;
    if (m < 2) return null;
    const classes: { distance: number; degree: number; pairs: Array<[string, string]> }[] = [];
    const maxDistance = Math.floor(m / 2);
    for (let distance = 1; distance <= maxDistance; distance += 1) {
      const pairs: Array<[string, string]> = [];
      if (2 * distance === m) {
        for (let i = 0; i < m / 2; i += 1) {
          pairs.push([conferenceTeams[i] ?? '', conferenceTeams[i + distance] ?? '']);
        }
        classes.push({ distance, degree: 1, pairs });
      } else {
        const seen = new Set<string>();
        for (let i = 0; i < m; i += 1) {
          const j = (i + distance) % m;
          const key = i < j ? `${String(i)}|${String(j)}` : `${String(j)}|${String(i)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          pairs.push([conferenceTeams[i] ?? '', conferenceTeams[j] ?? '']);
        }
        classes.push({ distance, degree: 2, pairs });
      }
    }
    const extraByClass = new Map<number, number>();
    let remaining = extraNeeded;
    let oddDegree = 0;
    classes.forEach((cls, classIndex) => {
      if (remaining <= 0) {
        extraByClass.set(classIndex, 0);
        return;
      }
      if (remaining >= 2 * cls.degree) {
        extraByClass.set(classIndex, 2);
        remaining -= 2 * cls.degree;
      } else if (remaining >= cls.degree) {
        extraByClass.set(classIndex, 1);
        remaining -= cls.degree;
        oddDegree += cls.degree;
      } else {
        extraByClass.set(classIndex, 0);
      }
    });
    if (remaining !== 0) return null;
    if (oddDegree % 2 !== 0) {
      const antipodalIndex = classes.length - 1;
      const antipodal = classes[antipodalIndex];
      const beforeLast = classes[antipodalIndex - 1];
      if (antipodal === undefined || beforeLast === undefined) return null;
      if (2 * antipodal.degree !== beforeLast.degree) return null;
      const antiExtra = extraByClass.get(antipodalIndex) ?? 0;
      const nearExtra = extraByClass.get(antipodalIndex - 1) ?? 0;
      if (antiExtra === 0 && nearExtra >= 1) {
        extraByClass.set(antipodalIndex, 2);
        extraByClass.set(antipodalIndex - 1, nearExtra - 1);
        if (nearExtra - 1 === 1) oddDegree += beforeLast.degree;
      } else if (antiExtra === 2 && nearExtra < 2) {
        extraByClass.set(antipodalIndex, 0);
        extraByClass.set(antipodalIndex - 1, nearExtra + 1);
        if (nearExtra + 1 === 1) oddDegree += beforeLast.degree;
      }
      if (oddDegree % 2 !== 0) return null;
    }
    classes.forEach((cls, classIndex) => {
      const games = 2 + (extraByClass.get(classIndex) ?? 0);
      for (const [a, b] of cls.pairs) {
        const key = leaguePairKey(a, b);
        const [left, right] = a < b ? [a, b] : [b, a];
        quotas.set(key, { left, right, games, extraHomeTeamId: null });
      }
    });
  }
  if (quotas.size !== (n * (n - 1)) / 2) return null;
  seasonAssignExtraHomes(quotas);
  const perTeam = new Map<string, number>();
  const homePerTeam = new Map<string, number>();
  for (const quota of quotas.values()) {
    perTeam.set(quota.left, (perTeam.get(quota.left) ?? 0) + quota.games);
    perTeam.set(quota.right, (perTeam.get(quota.right) ?? 0) + quota.games);
    const leftHome =
      quota.games === 3 ? (quota.extraHomeTeamId === quota.left ? 2 : 1) : quota.games / 2;
    homePerTeam.set(quota.left, (homePerTeam.get(quota.left) ?? 0) + leftHome);
    homePerTeam.set(quota.right, (homePerTeam.get(quota.right) ?? 0) + (quota.games - leftHome));
  }
  for (const teamId of ordered) {
    if (perTeam.get(teamId) !== 82 || homePerTeam.get(teamId) !== 41) return null;
  }
  return [...quotas.values()];
}

function seasonBuildEvenSchedule(
  options: ResolvedSeasonScheduleOptions,
  ordered: readonly string[],
): SeasonScheduleGame[] | null {
  const quotas = seasonBuildEvenQuotas(options, ordered);
  if (quotas === null) return null;
  const quotaByPair = new Map(
    quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota]),
  );
  const dayOffsetForSlot = options.dayOffsetForSlot ?? seasonScheduleDayOffset;
  const prefix = options.gameIdPrefix ?? 'rw';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rng = createRng(
      havocInstanceSeed(options.runSeed, options.seedNamespace.even, attempt),
      attempt,
    );
    const pairGames = new Map<string, number>(
      quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota.games]),
    );
    const rounds = planPerfectMatchingRounds({ pairGames, teams: ordered, rounds: 82, rng });
    if (rounds === null) continue;
    const seen = new Map<string, number>();
    const games: SeasonScheduleGame[] = [];
    rounds.forEach((matching, roundIndex) => {
      const slot = roundIndex + 1;
      for (const [a, b] of matching) {
        const key = leaguePairKey(a, b);
        const quota = quotaByPair.get(key);
        if (quota === undefined) continue;
        const ordinal = seen.get(key) ?? 0;
        seen.set(key, ordinal + 1);
        const leftHome =
          quota.games === 3 ? (quota.extraHomeTeamId === quota.left ? 2 : 1) : quota.games / 2;
        const leftIsHome = leftIsHomeAtOrdinal(ordinal, leftHome, quota.games);
        const homeTeamId = leftIsHome ? quota.left : quota.right;
        const awayTeamId = leftIsHome ? quota.right : quota.left;
        games.push({
          gameId: `${prefix}-${String(slot)}-${homeTeamId}-${awayTeamId}`,
          slot,
          homeTeamId,
          awayTeamId,
          dayOffset: dayOffsetForSlot(slot),
        });
      }
    });
    return games;
  }
  return null;
}

export interface SeasonScheduleOptions {
  readonly teams: readonly SeasonScheduleTeam[];
  readonly runSeed: Seed;
  readonly gameIdPrefix?: string;
  readonly dayOffsetForSlot?: (slot: number) => number;
  readonly seedNamespace?: SeasonScheduleSeedNamespace;
}

/**
 * Shared 82-slot schedule builder extracted from Rewrite's circulant design.
 * Roster/team IDs and conference alignment drive every pairing; callers can
 * pin their own seed namespace, prefix, and day-offset rule.
 */
export function buildLeagueSeasonSchedule(options: SeasonScheduleOptions): {
  games: SeasonScheduleGame[];
} {
  const seedNamespace = options.seedNamespace ?? REWRITE_SCHEDULE_SEED_NAMESPACE;
  const withNamespace: ResolvedSeasonScheduleOptions = { ...options, seedNamespace };
  const teamIds = withNamespace.teams.map((team) => team.teamId);
  const ordered = shuffle(
    teamIds,
    createRng(havocInstanceSeed(withNamespace.runSeed, seedNamespace.order)),
  );
  const games =
    withNamespace.teams.length % 2 === 0
      ? (seasonBuildEvenSchedule(withNamespace, ordered) ??
        seasonBuildCycleSchedule(withNamespace).games)
      : seasonBuildCycleSchedule(withNamespace).games;
  return { games };
}

export interface RoundRobinScheduleOptions {
  readonly teams: readonly { readonly teamId: string }[];
  readonly runSeed: Seed;
  readonly slots?: number;
  readonly gameIdPrefix?: string;
  readonly dayOffsetForSlot?: (slot: number) => number;
}

/**
 * Flexible even-team 82-slot schedule using a circle round-robin skeleton,
 * with greedy home/away balancing to 41/41. Works for small headless leagues
 * as well as 30-team play, with a deterministic seeded team order.
 */
export function buildRoundRobinSeasonSchedule(options: RoundRobinScheduleOptions): {
  games: SeasonScheduleGame[];
} {
  const slots = options.slots ?? 82;
  const teamIds = options.teams.map((team) => team.teamId);
  if (teamIds.length < 2 || teamIds.length % 2 !== 0) {
    throw new Error(
      `league schedule: round-robin needs an even team count >= 2 (got ${String(teamIds.length)})`,
    );
  }
  if (!Number.isInteger(slots) || slots < 1) {
    throw new Error(`league schedule: slots must be positive (got ${String(slots)})`);
  }
  const ordered = shuffle(
    teamIds,
    createRng(havocInstanceSeed(options.runSeed, 'round-robin-order-v1')),
  );
  const n = ordered.length;
  const rounds = n - 1;
  const fixed = ordered[0];
  if (fixed === undefined) throw new Error('league schedule: missing fixed team');
  const rotating = ordered.slice(1);
  const homeCount = new Map<string, number>(ordered.map((teamId) => [teamId, 0]));
  const dayOffsetForSlot = options.dayOffsetForSlot ?? seasonScheduleDayOffset;
  const prefix = options.gameIdPrefix ?? 'hs';
  const games: SeasonScheduleGame[] = [];
  for (let slot = 1; slot <= slots; slot += 1) {
    const round = (slot - 1) % rounds;
    const rotation = rotating.map((_, index) => rotating[(index + round) % rotating.length]);
    const arrangement = [fixed, ...rotation];
    for (let index = 0; index < n / 2; index += 1) {
      const first = arrangement[index];
      const second = arrangement[n - 1 - index];
      if (first === undefined || second === undefined) continue;
      const firstHome = homeCount.get(first) ?? 0;
      const secondHome = homeCount.get(second) ?? 0;
      let home: string;
      if (firstHome !== secondHome) home = firstHome < secondHome ? first : second;
      else home = (slot + index) % 2 === 0 ? first : second;
      const away = home === first ? second : first;
      homeCount.set(home, (homeCount.get(home) ?? 0) + 1);
      games.push({
        gameId: `${prefix}-${String(slot)}-${home}-${away}`,
        slot,
        homeTeamId: home,
        awayTeamId: away,
        dayOffset: dayOffsetForSlot(slot),
      });
    }
  }
  return { games };
}
