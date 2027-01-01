import { havocInstanceSeed, type Seed } from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../sim/rng.ts';
import { leaguePairKey, leftIsHomeAtOrdinal, planPerfectMatchingRounds } from './schedule-league.ts';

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
    throw new Error(`league schedule: could not distribute ${String(extraNeeded)} extra games for ${String(n)} teams`);
  }
  if (oddNeighbors % 2 !== 0) {
    const antipodal = classes[classes.length - 1];
    const nearest = classes[classes.length - 2];
    if (antipodal !== undefined && nearest !== undefined && 2 * antipodal.degree === nearest.degree) {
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

function seasonBuildCycleSchedule(options: ResolvedSeasonScheduleOptions): { games: SeasonScheduleGame[] } {
  const teamIds = options.teams.map((team) => team.teamId);
  const rng = createRng(havocInstanceSeed(options.runSeed, options.seedNamespace.order));
  const ordered = shuffle(teamIds, rng);
  const quotas = seasonBuildPairQuotas(ordered);
  const quotaByPair = new Map(quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota]));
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
  const shuffledSlots = shuffle(slotsGames, createRng(havocInstanceSeed(options.runSeed, options.seedNamespace.slots)));
  if (shuffledSlots.length !== 82) {
    throw new Error(`league schedule: built ${String(shuffledSlots.length)} slots, expected 82 for ${String(n)} teams`);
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

function seasonDistanceExtra(ordered: readonly string[], quotas: readonly SeasonSchedulePairQuota[], distance: number): number {
  const n = ordered.length;
  const a = ordered[0] ?? '';
  const b = ordered[distance % n] ?? '';
  const quota = quotas.find((candidate) => leaguePairKey(candidate.left, candidate.right) === leaguePairKey(a, b));
  if (quota === undefined) throw new Error('league schedule: distance quota missing');
  return quota.games - 2;
}

function seasonBuildEvenQuotas(options: ResolvedSeasonScheduleOptions, ordered: readonly string[]): SeasonSchedulePairQuota[] | null {
  const n = ordered.length;
  const extraNeeded = 84 - 2 * n;
  if (extraNeeded < 0) return null;
  const conferenceOf = new Map<string, string>(options.teams.map((team) => [team.teamId, team.conference]));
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
    const leftHome = quota.games === 3 ? (quota.extraHomeTeamId === quota.left ? 2 : 1) : quota.games / 2;
    homePerTeam.set(quota.left, (homePerTeam.get(quota.left) ?? 0) + leftHome);
    homePerTeam.set(quota.right, (homePerTeam.get(quota.right) ?? 0) + (quota.games - leftHome));
  }
  for (const teamId of ordered) {
    if (perTeam.get(teamId) !== 82 || homePerTeam.get(teamId) !== 41) return null;
  }
  return [...quotas.values()];
}

function seasonBuildEvenSchedule(options: ResolvedSeasonScheduleOptions, ordered: readonly string[]): SeasonScheduleGame[] | null {
  const quotas = seasonBuildEvenQuotas(options, ordered);
  if (quotas === null) return null;
  const quotaByPair = new Map(quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota]));
  const dayOffsetForSlot = options.dayOffsetForSlot ?? seasonScheduleDayOffset;
  const prefix = options.gameIdPrefix ?? 'rw';
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const rng = createRng(havocInstanceSeed(options.runSeed, options.seedNamespace.even, attempt), attempt);
    const pairGames = new Map<string, number>(quotas.map((quota) => [leaguePairKey(quota.left, quota.right), quota.games]));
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
        const leftHome = quota.games === 3 ? (quota.extraHomeTeamId === quota.left ? 2 : 1) : quota.games / 2;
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

export function buildLeagueSeasonSchedule(options: SeasonScheduleOptions): { games: SeasonScheduleGame[] } {
  const seedNamespace = options.seedNamespace ?? REWRITE_SCHEDULE_SEED_NAMESPACE;
  const withNamespace: ResolvedSeasonScheduleOptions = { ...options, seedNamespace };
  const teamIds = withNamespace.teams.map((team) => team.teamId);
  const ordered = shuffle(teamIds, createRng(havocInstanceSeed(withNamespace.runSeed, seedNamespace.order)));
  const games =
    withNamespace.teams.length % 2 === 0
      ? (seasonBuildEvenSchedule(withNamespace, ordered) ?? seasonBuildCycleSchedule(withNamespace).games)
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
  // Odd-sized historical leagues (9, 17, 23, 27, 29 teams) use a rotating
  // bye team: standard circle method with one null participant. Every pairing
  // still cycles through once per round-robin cycle; the bye rotates evenly.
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
