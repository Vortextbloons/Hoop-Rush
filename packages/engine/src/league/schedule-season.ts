import { havocInstanceSeed, type Seed } from '@hoop-rush/data-contracts';
import { createRng, shuffle, type Rng } from '../sim/rng.ts';
import { leaguePairKey, leftIsHomeAtOrdinal } from './schedule-league.ts';

export interface SeasonScheduleGame {
  gameId: string;
  slot: number;
  homeTeamId: string;
  awayTeamId: string;
  dayOffset: number;
}

export function seasonScheduleDayOffset(slot: number): number {
  return slot * 3 - (slot % 11 === 0 ? 2 : 0);
}

interface SeasonSchedulePairQuota {
  readonly left: string;
  readonly right: string;
  games: number;
  extraHomeTeamId: string | null;
}

export interface RoundRobinScheduleOptions {
  readonly teams: readonly { readonly teamId: string }[];
  readonly runSeed: Seed;
  readonly slots?: number;
  readonly gameIdPrefix?: string;
  readonly dayOffsetForSlot?: (slot: number) => number;
}

/**
 * Games per team for an odd-sized league squeezed into a fixed slot count.
 * One bye per slot is forced by parity, so the busiest possible calendar
 * averages `slots * (n - 1) / n` games per team; every team must sit out the
 * same number of slots, which needs an even game count (pair counts across
 * an odd field must sum to an even total per team). Extra byes land in a few
 * slots that idle three teams instead of one.
 */
function oddGamesPerTeam(teamCount: number, slots: number): number {
  const raw = Math.floor((slots * (teamCount - 1)) / teamCount);
  return raw % 2 === 0 ? raw : raw - 1;
}

/**
 * Orient every odd-game pair's extra home game along Eulerian circuits of
 * the odd-pair subgraph (every team has an even odd-pair degree, so circuits
 * exist and cyclic orientation gives each team exactly half of its extras).
 */
function assignBalancedOddExtraHomes(quotas: readonly SeasonSchedulePairQuota[]): void {
  const adjacency = new Map<string, Array<{ to: string; quota: SeasonSchedulePairQuota }>>();
  const ensure = (teamId: string): Array<{ to: string; quota: SeasonSchedulePairQuota }> => {
    let list = adjacency.get(teamId);
    if (list === undefined) {
      list = [];
      adjacency.set(teamId, list);
    }
    return list;
  };
  for (const quota of quotas) {
    if (quota.games % 2 === 0 || quota.games === 0) continue;
    ensure(quota.left).push({ to: quota.right, quota });
    ensure(quota.right).push({ to: quota.left, quota });
  }
  const used = new Set<SeasonSchedulePairQuota>();
  const nextUnusedEdge = (teamId: string): { to: string; quota: SeasonSchedulePairQuota } | undefined => {
    const edges = adjacency.get(teamId) ?? [];
    let edge = edges.pop();
    while (edge !== undefined && used.has(edge.quota)) edge = edges.pop();
    return edge;
  };
  for (const start of [...adjacency.keys()]) {
    while ((adjacency.get(start) ?? []).some((edge) => !used.has(edge.quota))) {
      const circuit: string[] = [];
      const stack: string[] = [start];
      while (stack.length > 0) {
        const current = stack[stack.length - 1] ?? '';
        const edge = nextUnusedEdge(current);
        if (edge === undefined) {
          circuit.push(current);
          stack.pop();
        } else {
          used.add(edge.quota);
          stack.push(edge.to);
        }
      }
      circuit.reverse();
      for (let index = 0; index + 1 < circuit.length; index += 1) {
        const from = circuit[index] ?? '';
        const to = circuit[index + 1] ?? '';
        const quota = quotas.find(
          (candidate) =>
            candidate.games % 2 === 1 &&
            ((candidate.left === from && candidate.right === to) || (candidate.left === to && candidate.right === from)),
        );
        if (quota !== undefined) quota.extraHomeTeamId = from;
      }
    }
  }
}

function buildOddPairQuotas(ordered: readonly string[], gamesPerTeam: number): SeasonSchedulePairQuota[] {
  const n = ordered.length;
  const base = Math.floor(gamesPerTeam / (n - 1));
  // Even by construction (gamesPerTeam is even, n - 1 is even), so the +1
  // meetings form a regular graph: circular offsets 1..extraDegree/2.
  const extraDegree = gamesPerTeam - base * (n - 1);
  const quotas: SeasonSchedulePairQuota[] = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const left = ordered[i] ?? '';
      const right = ordered[j] ?? '';
      const distance = Math.min(j - i, n - (j - i));
      const games = base + (distance <= extraDegree / 2 ? 1 : 0);
      quotas.push({ left, right, games, extraHomeTeamId: null });
    }
  }
  assignBalancedOddExtraHomes(quotas);
  return quotas;
}

function findOddRoundMatching(
  remaining: ReadonlyMap<string, number>,
  players: readonly string[],
  rng: Rng,
): Array<[string, string]> | null {
  const playerSet = new Set(players);
  const adjacency = new Map<string, string[]>(players.map((teamId) => [teamId, []]));
  for (const [key, games] of remaining) {
    if (games <= 0) continue;
    const [left, right] = key.split('|');
    if (left === undefined || right === undefined || !playerSet.has(left) || !playerSet.has(right)) continue;
    adjacency.get(left)?.push(right);
    adjacency.get(right)?.push(left);
  }
  for (const [teamId, neighbours] of adjacency) {
    adjacency.set(teamId, shuffle(neighbours, rng));
  }
  const used = new Set<string>();
  const pairing: Array<[string, string]> = [];
  let budget = 50_000;
  const solve = (): boolean => {
    if (used.size === players.length) return true;
    if (budget-- <= 0) return false;
    let chosen: string | null = null;
    let options: string[] = [];
    for (const teamId of players) {
      if (used.has(teamId)) continue;
      const available = (adjacency.get(teamId) ?? []).filter((other) => !used.has(other));
      if (available.length === 0) return false;
      if (chosen === null || available.length < options.length) {
        chosen = teamId;
        options = available;
        if (options.length === 1) break;
      }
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
      if (budget <= 0) return false;
    }
    return false;
  };
  return solve() ? pairing : null;
}

function planOddRounds(
  quotas: readonly SeasonSchedulePairQuota[],
  ordered: readonly string[],
  slots: number,
  gamesPerTeam: number,
  rng: Rng,
): Array<Array<[string, string]>> | null {
  const remaining = new Map<string, number>(quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota.games]));
  const degree = new Map<string, number>(ordered.map((teamId) => [teamId, gamesPerTeam]));
  const rounds: Array<Array<[string, string]>> = [];
  for (let slotIndex = 0; slotIndex < slots; slotIndex += 1) {
    const slotsLeft = slots - slotIndex;
    let totalByesLeft = 0;
    let mustIdleCount = 0;
    for (const teamId of ordered) {
      const played = degree.get(teamId) ?? 0;
      totalByesLeft += slotsLeft - played;
      if (played === 0) mustIdleCount += 1;
    }
    let minIdle = Math.max(1, mustIdleCount);
    if (minIdle % 2 === 0) minIdle += 1;
    const maxIdle = totalByesLeft - (slotsLeft - 1);
    if (maxIdle < minIdle) return null;
    const extraByes = totalByesLeft - slotsLeft;
    let idleCount = minIdle;
    if (extraByes >= 2 && rng.next() < Math.min(1, extraByes / Math.max(1, totalByesLeft))) {
      idleCount = minIdle + 2;
    }
    while (idleCount > maxIdle) idleCount -= 2;
    if (idleCount < minIdle) return null;
    // Only teams that can still sit out (degree below slots left) may idle;
    // prefer the teams holding the most byes so the load stays even.
    const tiebreak = new Map<string, number>(ordered.map((teamId) => [teamId, rng.next()]));
    const candidates = ordered
      .filter((teamId) => (degree.get(teamId) ?? 0) < slotsLeft)
      .sort((left, right) => {
        const slackDiff = slotsLeft - (degree.get(right) ?? 0) - (slotsLeft - (degree.get(left) ?? 0));
        return slackDiff !== 0 ? slackDiff : (tiebreak.get(left) ?? 0) - (tiebreak.get(right) ?? 0);
      });
    if (candidates.length < idleCount) return null;
    let matching: Array<[string, string]> | null = null;
    const order = [...candidates];
    for (let attempt = 0; attempt < 32 && matching === null; attempt += 1) {
      if (attempt > 0) {
        const idleIndex = Math.floor(rng.next() * idleCount);
        const poolIndex = idleCount + Math.floor(rng.next() * (order.length - idleCount));
        const idleTeam = order[idleIndex] ?? '';
        order[idleIndex] = order[poolIndex] ?? '';
        order[poolIndex] = idleTeam;
      }
      const idleSet = new Set(order.slice(0, idleCount));
      const players = ordered.filter((teamId) => !idleSet.has(teamId));
      matching = findOddRoundMatching(remaining, players, rng);
    }
    if (matching === null) return null;
    for (const [left, right] of matching) {
      const key = leaguePairKey(left, right);
      remaining.set(key, (remaining.get(key) ?? 0) - 1);
      degree.set(left, (degree.get(left) ?? 0) - 1);
      degree.set(right, (degree.get(right) ?? 0) - 1);
    }
    rounds.push(matching);
  }
  for (const value of remaining.values()) {
    if (value !== 0) return null;
  }
  return rounds;
}

function buildOddRoundRobinSeasonSchedule(options: RoundRobinScheduleOptions, ordered: readonly string[]): SeasonScheduleGame[] | null {
  const slots = options.slots ?? 82;
  const dayOffsetForSlot = options.dayOffsetForSlot ?? seasonScheduleDayOffset;
  const prefix = options.gameIdPrefix ?? 'hs';
  const preferred = oddGamesPerTeam(ordered.length, slots);
  for (const gamesPerTeam of [preferred, preferred - 2, preferred - 4]) {
    if (gamesPerTeam < 2) continue;
    const quotas = buildOddPairQuotas(ordered, gamesPerTeam);
    const quotaByPair = new Map(quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota]));
    const attempts = gamesPerTeam === preferred ? 40 : 12;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const rng = createRng(havocInstanceSeed(options.runSeed, 'round-robin-odd-v1', attempt));
      const rounds = planOddRounds(quotas, ordered, slots, gamesPerTeam, rng);
      if (rounds === null) continue;
      const seen = new Map<string, number>();
      const games: SeasonScheduleGame[] = [];
      rounds.forEach((matching, roundIndex) => {
        const slot = roundIndex + 1;
        for (const [left, right] of matching) {
          const key = leaguePairKey(left, right);
          const quota = quotaByPair.get(key);
          if (quota === undefined) continue;
          const ordinal = seen.get(key) ?? 0;
          seen.set(key, ordinal + 1);
          const leftHome =
            quota.games % 2 === 1
              ? quota.extraHomeTeamId === quota.left
                ? (quota.games + 1) / 2
                : (quota.games - 1) / 2
              : quota.games / 2;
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
  }
  return null;
}

export function buildRoundRobinSeasonSchedule(options: RoundRobinScheduleOptions): { games: SeasonScheduleGame[] } {
  const slots = options.slots ?? 82;
  const teamIds = options.teams.map((team) => team.teamId);
  if (teamIds.length < 2) {
    throw new Error(`league schedule: round-robin needs at least two teams (got ${String(teamIds.length)})`);
  }
  if (!Number.isInteger(slots) || slots < 1) {
    throw new Error(`league schedule: slots must be positive (got ${String(slots)})`);
  }
  const ordered = shuffle(teamIds, createRng(havocInstanceSeed(options.runSeed, 'round-robin-order-v1')));
  if (ordered.length % 2 === 1) {
    const oddGames = buildOddRoundRobinSeasonSchedule(options, ordered);
    if (oddGames !== null) return { games: oddGames };
  }
  // Odd-sized historical leagues (9, 17, 23, 27, 29 teams) fall back to a
  // rotating bye team: standard circle method with one null participant. Every
  // pairing still cycles through once per round-robin cycle; the bye rotates
  // evenly (uneven totals only if the equal-games planner above ever fails).
  const participants: Array<string | null> = ordered.length % 2 === 1 ? [...ordered, null] : ordered;
  const n = participants.length;
  const rounds = n - 1;
  const fixed = participants[0];
  if (fixed === undefined) throw new Error('league schedule: missing fixed team');
  const rotating = participants.slice(1);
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
      if (first === undefined || second === undefined || first === null || second === null) continue;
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
