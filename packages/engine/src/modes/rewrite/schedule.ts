import type { RewriteScenario, Seed } from '@hoop-rush/data-contracts';
import { havocInstanceSeed } from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../../sim/rng.ts';

export interface RewriteScheduleGame {
  gameId: string;
  slot: number;
  homeTeamId: string;
  awayTeamId: string;
  dayOffset: number;
}

export function rewriteDayOffsetForSlot(slot: number): number {
  return slot * 3 - (slot % 11 === 0 ? 2 : 0);
}

export function rewritePlayoffDayOffset(round: number, ordinal: number): number {
  return 246 + (round - 1) * 20 + ordinal * 3;
}

interface PairQuota {
  left: string;
  right: string;
  games: number;
  /** Team that hosts the extra home game when games is odd (3). */
  extraHomeTeamId: string | null;
}

function pairKey(left: string, right: string): string {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

/**
 * Per-pair game quotas on a circulant skeleton: every pair gets 2 games, then
 * whole distance classes get +2 or +1 until each team reaches 82 games. The
 * +1 classes are chosen so every team has an even number of 3-game series,
 * which keeps a 41/41 home/away split reachable by an Eulerian orientation.
 */
function buildPairQuotas(teamIds: readonly string[]): PairQuota[] {
  const n = teamIds.length;
  const extraNeeded = 84 - 2 * n;
  if (extraNeeded < 0) {
    throw new Error(`rewrite schedule: ${String(n)} teams cannot fit 82 games with base quotas`);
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
    // Fallback: distribute any remainder as +1 on the largest classes.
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
      `rewrite schedule: could not distribute ${String(extraNeeded)} extra games for ${String(n)} teams`,
    );
  }
  if (oddNeighbors % 2 !== 0) {
    // Flip the antipodal class between 0 and 2 (degree 1 pairs): keeps the
    // degree sum by compensating on the nearest full class.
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
  const quotas = new Map<string, PairQuota>();
  for (const cls of classes) {
    const games = 2 + (extraByDistance.get(cls.distance) ?? 0);
    for (const [a, b] of cls.pairs) {
      quotas.set(pairKey(a, b), { left: a, right: b, games, extraHomeTeamId: null });
    }
  }
  assignExtraHomes(quotas);
  return [...quotas.values()];
}

/** Orient each 3-game pair so every team hosts exactly half its odd-series extras. */
function assignExtraHomes(quotas: Map<string, PairQuota>): void {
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
    const key = pairKey(quota.left, quota.right);
    ensure(quota.left).push({ to: quota.right, key });
    ensure(quota.right).push({ to: quota.left, key });
  }
  const used = new Set<string>();
  // Extract one directed circuit at a time and orient along it; every vertex
  // gains one in- and one out-edge per circuit, so balances compose.
  for (const quota of oddPairs) {
    const startKey = pairKey(quota.left, quota.right);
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

interface OrientedGame {
  homeTeamId: string;
  awayTeamId: string;
}

/** Home sequence for one pair across its copies, in copy order. */
function homeSequence(quota: PairQuota): OrientedGame[] {
  const { left, right } = quota;
  const sequence: OrientedGame[] = [];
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

/**
 * Builds the 82-slot regular-season schedule. Each distance-class copy is a
 * 2-regular cycle cover; alternating its cycle edges yields two slots where
 * every team plays once (even cycles) or one team doubles up while another
 * rests (odd cycles, which odd-sized leagues require). Antipodal copies for
 * even leagues are perfect matchings and form one slot each.
 */
function buildCycleSchedule(
  scenario: RewriteScenario,
  runSeed: Seed,
): { games: RewriteScheduleGame[] } {
  const teamIds: string[] = scenario.teams.map((team) => team.teamId);
  const rng = createRng(havocInstanceSeed(runSeed, 'rewrite-schedule-v1'));
  const ordered = shuffle(teamIds, rng);
  const quotas = buildPairQuotas(ordered);
  const quotaByPair = new Map(quotas.map((quota) => [pairKey(quota.left, quota.right), quota]));
  const copyIndexByPair = new Map<string, number>();
  const orientedFor = (a: string, b: string): OrientedGame => {
    const key = pairKey(a, b);
    const quota = quotaByPair.get(key);
    if (quota === undefined) throw new Error(`rewrite schedule: missing quota for ${key}`);
    const copy = copyIndexByPair.get(key) ?? 0;
    copyIndexByPair.set(key, copy + 1);
    const sequence = homeSequence(quota);
    const game = sequence[copy];
    if (game === undefined) throw new Error(`rewrite schedule: copy overflow for ${key}`);
    return game;
  };

  const n = ordered.length;
  const slotsGames: OrientedGame[][] = [];
  const maxDistance = Math.floor(n / 2);
  for (let distance = 1; distance <= maxDistance; distance += 1) {
    const gamesForDistance = 2 + distanceExtra(ordered, quotas, distance);
    const isAntipodal = 2 * distance === n;
    for (let copy = 0; copy < gamesForDistance; copy += 1) {
      if (isAntipodal) {
        const slot: OrientedGame[] = [];
        for (let i = 0; i < n / 2; i += 1) {
          slot.push(orientedFor(ordered[i] ?? '', ordered[i + distance] ?? ''));
        }
        slotsGames.push(slot);
        continue;
      }
      // Cycles of the circulant step for this distance class.
      const visited = new Set<string>();
      const slotA: OrientedGame[] = [];
      const slotB: OrientedGame[] = [];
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
    createRng(havocInstanceSeed(runSeed, 'rewrite-slots-v1')),
  );
  if (shuffledSlots.length !== 82) {
    throw new Error(
      `rewrite schedule: built ${String(shuffledSlots.length)} slots, expected 82 for ${String(n)} teams`,
    );
  }
  const games: RewriteScheduleGame[] = [];
  shuffledSlots.forEach((slotGames, index) => {
    const slot = index + 1;
    for (const game of slotGames) {
      games.push({
        gameId: `rw-${String(slot)}-${game.homeTeamId}-${game.awayTeamId}`,
        slot,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        dayOffset: rewriteDayOffsetForSlot(slot),
      });
    }
  });
  return { games };
}

function distanceExtra(
  ordered: readonly string[],
  quotas: readonly PairQuota[],
  distance: number,
): number {
  const n = ordered.length;
  const a = ordered[0] ?? '';
  const b = ordered[distance % n] ?? '';
  const quota = quotas.find(
    (candidate) => pairKey(candidate.left, candidate.right) === pairKey(a, b),
  );
  if (quota === undefined) throw new Error('rewrite schedule: distance quota missing');
  return quota.games - 2;
}

/**
 * Even-league quotas with a 1-factorization: cross-conference pairs meet
 * twice, conference pairs meet 2-4 times on a within-conference circulant
 * skeleton. Returns null when the shape cannot reach 82 games per team with
 * an even 3-game-series degree (the caller then falls back to cycle slots).
 */
function buildEvenQuotas(
  scenario: RewriteScenario,
  ordered: readonly string[],
): PairQuota[] | null {
  const n = ordered.length;
  const extraNeeded = 84 - 2 * n;
  if (extraNeeded < 0) return null;
  const conferenceOf = new Map<string, string>(
    scenario.teams.map((team) => [team.teamId, team.conference]),
  );
  const quotas = new Map<string, PairQuota>();
  const east = ordered.filter((teamId) => conferenceOf.get(teamId) === 'east');
  const west = ordered.filter((teamId) => conferenceOf.get(teamId) === 'west');
  if (east.length + west.length !== n) return null;
  for (const a of east) {
    for (const b of west) {
      const key = pairKey(a, b);
      const [left, right] = a < b ? [a, b] : [b, a];
      quotas.set(key, { left, right, games: 2, extraHomeTeamId: null });
    }
  }
  for (const conferenceTeams of [east, west]) {
    const m = conferenceTeams.length;
    if (m < 2) return null;
    const classes: { degree: number; pairs: Array<[string, string]> }[] = [];
    const maxDistance = Math.floor(m / 2);
    for (let distance = 1; distance <= maxDistance; distance += 1) {
      const pairs: Array<[string, string]> = [];
      if (2 * distance === m) {
        for (let i = 0; i < m / 2; i += 1) {
          pairs.push([conferenceTeams[i] ?? '', conferenceTeams[i + distance] ?? '']);
        }
        classes.push({ degree: 1, pairs });
      } else {
        const seen = new Set<string>();
        for (let i = 0; i < m; i += 1) {
          const j = (i + distance) % m;
          const key = i < j ? `${String(i)}|${String(j)}` : `${String(j)}|${String(i)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          pairs.push([conferenceTeams[i] ?? '', conferenceTeams[j] ?? '']);
        }
        classes.push({ degree: 2, pairs });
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
      // Swap one +2 class to +1 and the antipodal +0 class to +2 (or the
      // reverse) to restore even 3-game degree while keeping the sum.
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
        const key = pairKey(a, b);
        const [left, right] = a < b ? [a, b] : [b, a];
        quotas.set(key, { left, right, games, extraHomeTeamId: null });
      }
    });
  }
  if (quotas.size !== (n * (n - 1)) / 2) return null;
  assignExtraHomes(quotas);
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

function findPerfectMatching(
  remaining: ReadonlyMap<string, number>,
  teams: readonly string[],
  rng: ReturnType<typeof createRng>,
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
    const shuffled = shuffle(neighbours, rng);
    adjacency.set(team, shuffled);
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

function buildEvenSchedule(scenario: RewriteScenario, runSeed: Seed): RewriteScheduleGame[] | null {
  const teamIds: string[] = scenario.teams.map((team) => team.teamId);
  const ordered = shuffle(teamIds, createRng(havocInstanceSeed(runSeed, 'rewrite-schedule-v1')));
  const quotas = buildEvenQuotas(scenario, ordered);
  if (quotas === null) return null;
  const quotaByPair = new Map(quotas.map((quota) => [pairKey(quota.left, quota.right), quota]));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rng = createRng(havocInstanceSeed(runSeed, 'rewrite-even-schedule-v1', attempt), attempt);
    const remaining = new Map<string, number>(
      quotas.map((quota) => [pairKey(quota.left, quota.right), quota.games]),
    );
    const rounds: Array<Array<[string, string]>> = [];
    let ok = true;
    for (let round = 0; round < 82; round += 1) {
      const matching = findPerfectMatching(remaining, ordered, rng);
      if (matching === null) {
        ok = false;
        break;
      }
      for (const [left, right] of matching) {
        const key = pairKey(left, right);
        remaining.set(key, (remaining.get(key) ?? 0) - 1);
      }
      rounds.push(matching);
    }
    if (!ok) continue;
    for (const value of remaining.values()) {
      if (value !== 0) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const seen = new Map<string, number>();
    const games: RewriteScheduleGame[] = [];
    rounds.forEach((matching, roundIndex) => {
      const slot = roundIndex + 1;
      for (const [a, b] of matching) {
        const key = pairKey(a, b);
        const quota = quotaByPair.get(key);
        if (quota === undefined) continue;
        const ordinal = seen.get(key) ?? 0;
        seen.set(key, ordinal + 1);
        const leftHome =
          quota.games === 3 ? (quota.extraHomeTeamId === quota.left ? 2 : 1) : quota.games / 2;
        const leftIsHome =
          Math.floor(((ordinal + 1) * leftHome) / quota.games) >
          Math.floor((ordinal * leftHome) / quota.games);
        const homeTeamId = leftIsHome ? quota.left : quota.right;
        const awayTeamId = leftIsHome ? quota.right : quota.left;
        games.push({
          gameId: `rw-${String(slot)}-${homeTeamId}-${awayTeamId}`,
          slot,
          homeTeamId,
          awayTeamId,
          dayOffset: rewriteDayOffsetForSlot(slot),
        });
      }
    });
    return games;
  }
  return null;
}

const scheduleCache = new WeakMap<object, Map<string, RewriteScheduleGame[]>>();

/**
 * Builds the 82-slot schedule for a scenario and run seed. Even leagues use
 * perfect-matching rounds (every team plays once per slot); odd leagues use
 * cycle slots where one team doubles up and another rests. Results are
 * deterministic for a (scenario object, run seed) pair and cached per caller
 * object, since the simulation rebuilds the schedule on every advance.
 */
export function buildRewriteSchedule(
  scenario: RewriteScenario,
  runSeed: Seed,
): { games: RewriteScheduleGame[] } {
  let bySeed = scheduleCache.get(scenario);
  if (bySeed === undefined) {
    bySeed = new Map();
    scheduleCache.set(scenario, bySeed);
  }
  const cacheKey = `${runSeed}|${scenario.teams.map((team) => `${team.teamId}:${team.conference}`).join(',')}`;
  const cached = bySeed.get(cacheKey);
  if (cached !== undefined) {
    return { games: cached.map((game) => ({ ...game })) };
  }
  const games =
    scenario.teams.length % 2 === 0
      ? (buildEvenSchedule(scenario, runSeed) ?? buildCycleSchedule(scenario, runSeed).games)
      : buildCycleSchedule(scenario, runSeed).games;
  bySeed.set(cacheKey, games);
  return { games: games.map((game) => ({ ...game })) };
}
