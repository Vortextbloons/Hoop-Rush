import type {
  PickProtection,
  Position,
  SeasonDraftCatalog,
  Seed,
  TradeLeagueSnapshot,
  TradePickRound,
} from '@hoop-rush/data-contracts';
import {
  NBA_REGULAR_SEASON_GAMES_PER_TEAM,
  tradeLeagueSnapshotSchema,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { fairSalaryDollarsFor, tradeSeasonKey } from './valuation.ts';

export interface TradeSnapshotProspect {
  readonly playerId: string;
  readonly displayName: string;
  readonly franchiseId: string;
  readonly seasonKey: string;
  readonly overall: number;
  readonly positions: readonly Position[];
}

export interface TradeSnapshotTeamInput {
  readonly teamId: string;
  readonly displayName: string;
}

export interface BuildTradeLeagueSnapshotInput {
  readonly seasonYear: number;
  readonly seed: Seed;
  readonly teams: readonly TradeSnapshotTeamInput[];
  readonly prospects: readonly TradeSnapshotProspect[];
  readonly rosterSize?: number;
}

export const TRADE_SNAPSHOT_DEFAULT_ROSTER_SIZE = 10;
const TRADE_SNAPSHOT_MAX_ROSTER_SIZE = 20;
const MAX_CONTRACT_SALARY_DOLLARS = 60_000_000;
const MIN_CONTRACT_SALARY_DOLLARS = 1_000_000;

export function tradeProspectsFromDraftCatalog(
  catalog: SeasonDraftCatalog,
): TradeSnapshotProspect[] {
  return catalog.candidates.map((candidate) => ({
    playerId: candidate.playerId,
    displayName: candidate.displayName,
    franchiseId: candidate.franchiseId,
    seasonKey: candidate.seasonKey,
    overall: candidate.summaryRatings.overallRating,
    positions: [...new Set(candidate.positions.playable)],
  }));
}

function seasonStartYear(seasonKey: string): number {
  const year = Number(seasonKey.slice(0, 4));
  if (!Number.isInteger(year)) {
    throw new Error(`trade snapshot: invalid season key ${seasonKey}`);
  }
  return year;
}

function compareIds(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function protectionForRoll(roll: number): PickProtection {
  if (roll < 0.55) return 'unprotected';
  if (roll < 0.8) return 'top-3';
  return 'lottery';
}

interface RawContract {
  salaryDollars: number;
  yearsRemaining: number;
  rookieScale: boolean;
  option: boolean;
  birdRights: boolean;
}

interface RawPlayer {
  playerId: string;
  displayName: string;
  teamId: string;
  age: number;
  overall: number;
  positions: Position[];
  contract: RawContract;
}

interface RawDraftAsset {
  assetId: string;
  kind: 'pick';
  originalTeamId: string;
  round: TradePickRound;
  year: number;
  protection: PickProtection;
}

interface RawSwapAsset {
  assetId: string;
  kind: 'swap';
  counterpartyTeamId: string;
  round: TradePickRound;
  year: number;
  protection: PickProtection;
}

type RawDraftAssetOrSwap = RawDraftAsset | RawSwapAsset;

interface RawTeam {
  teamId: string;
  displayName: string;
  wins: number;
  losses: number;
  draftAssets: RawDraftAssetOrSwap[];
}

interface TeamBuild {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: TradeSnapshotProspect[];
  wins: number;
  losses: number;
  strength: number;
}

function pickHighestVersion(
  existing: TradeSnapshotProspect | undefined,
  candidate: TradeSnapshotProspect,
): TradeSnapshotProspect {
  if (existing === undefined) return candidate;
  const existingYear = seasonStartYear(existing.seasonKey);
  const candidateYear = seasonStartYear(candidate.seasonKey);
  if (candidateYear !== existingYear) {
    return candidateYear > existingYear ? candidate : existing;
  }
  if (candidate.overall !== existing.overall) {
    return candidate.overall > existing.overall ? candidate : existing;
  }
  if (candidate.franchiseId !== existing.franchiseId) {
    return candidate.franchiseId < existing.franchiseId ? candidate : existing;
  }
  return compareIds(candidate.playerId, existing.playerId) < 0 ? candidate : existing;
}

function selectRosters(
  input: BuildTradeLeagueSnapshotInput,
  rosterSize: number,
): {
  readonly rosters: ReadonlyMap<string, readonly TradeSnapshotProspect[]>;
  readonly earliestSeasonYear: ReadonlyMap<string, number>;
} {
  const teams = [...input.teams].sort((left, right) => compareIds(left.teamId, right.teamId));
  const teamIds = new Set(teams.map((team) => team.teamId));
  const earliestSeasonYear = new Map<string, number>();
  for (const prospect of input.prospects) {
    const startYear = seasonStartYear(prospect.seasonKey);
    const current = earliestSeasonYear.get(prospect.playerId);
    if (current === undefined || startYear < current) {
      earliestSeasonYear.set(prospect.playerId, startYear);
    }
  }

  const candidates = input.prospects.filter(
    (prospect) =>
      teamIds.has(prospect.franchiseId) && seasonStartYear(prospect.seasonKey) <= input.seasonYear,
  );
  const latestByPlayer = new Map<string, TradeSnapshotProspect>();
  for (const candidate of candidates) {
    const existing = latestByPlayer.get(candidate.playerId);
    latestByPlayer.set(candidate.playerId, pickHighestVersion(existing, candidate));
  }

  const byTeam = new Map<string, TradeSnapshotProspect[]>();
  for (const team of teams) byTeam.set(team.teamId, []);
  for (const prospect of latestByPlayer.values()) {
    byTeam.get(prospect.franchiseId)?.push(prospect);
  }

  const selected = new Map<string, TradeSnapshotProspect[]>();
  const usedPlayers = new Set<string>();
  for (const team of teams) {
    const list = byTeam.get(team.teamId) ?? [];
    list.sort((left, right) => {
      const leftYear = seasonStartYear(left.seasonKey);
      const rightYear = seasonStartYear(right.seasonKey);
      if (rightYear !== leftYear) return rightYear - leftYear;
      if (right.overall !== left.overall) return right.overall - left.overall;
      return compareIds(left.playerId, right.playerId);
    });
    const roster = list.slice(0, rosterSize);
    for (const prospect of roster) usedPlayers.add(prospect.playerId);
    selected.set(team.teamId, roster);
  }

  for (const team of teams) {
    const roster = selected.get(team.teamId) ?? [];
    if (roster.length >= rosterSize) continue;
    const historical = new Map<string, TradeSnapshotProspect>();
    for (const prospect of candidates) {
      if (prospect.franchiseId !== team.teamId || usedPlayers.has(prospect.playerId)) continue;
      const existing = historical.get(prospect.playerId);
      historical.set(prospect.playerId, pickHighestVersion(existing, prospect));
    }
    const backfill = [...historical.values()].sort((left, right) => {
      const leftYear = seasonStartYear(left.seasonKey);
      const rightYear = seasonStartYear(right.seasonKey);
      if (rightYear !== leftYear) return rightYear - leftYear;
      if (right.overall !== left.overall) return right.overall - left.overall;
      return compareIds(left.playerId, right.playerId);
    });
    for (const prospect of backfill) {
      if (roster.length >= rosterSize) break;
      if (usedPlayers.has(prospect.playerId)) continue;
      roster.push(prospect);
      usedPlayers.add(prospect.playerId);
    }
    selected.set(team.teamId, roster);
  }

  for (const team of teams) {
    const roster = selected.get(team.teamId) ?? [];
    if (roster.length === 0) {
      throw new Error(
        `trade snapshot: team ${team.teamId} has no prospects on or before ${String(input.seasonYear)}`,
      );
    }
  }

  return { rosters: selected, earliestSeasonYear };
}

function assignWins(builds: TeamBuild[], seed: Seed, seasonYear: number): void {
  const ordered = [...builds].sort((left, right) => {
    if (right.strength !== left.strength) return right.strength - left.strength;
    return compareIds(left.teamId, right.teamId);
  });
  const rng = createRng(`${seed}:trade-snapshot:wins:${String(seasonYear)}`);
  const teamCount = ordered.length;
  let total = 0;
  for (let rank = 0; rank < teamCount; rank += 1) {
    const build = ordered[rank];
    if (build === undefined) continue;
    const base = 63 - (45 * rank) / Math.max(1, teamCount - 1);
    const jitter = rng.nextInt(-4, 4);
    build.wins = clamp(Math.round(base + jitter), 10, 72);
    total += build.wins;
  }
  const targetTotal = (NBA_REGULAR_SEASON_GAMES_PER_TEAM / 2) * teamCount;
  let difference = targetTotal - total;
  let guard = 0;
  while (difference !== 0 && guard < 100_000) {
    guard += 1;
    const order = [...builds].sort((left, right) => {
      if (difference > 0) return left.wins - right.wins || compareIds(left.teamId, right.teamId);
      return right.wins - left.wins || compareIds(left.teamId, right.teamId);
    });
    let progressed = false;
    for (const build of order) {
      if (difference === 0) break;
      if (difference > 0 && build.wins < NBA_REGULAR_SEASON_GAMES_PER_TEAM) {
        build.wins += 1;
        difference -= 1;
        progressed = true;
      } else if (difference < 0 && build.wins > 0) {
        build.wins -= 1;
        difference += 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  for (const build of builds) {
    build.losses = NBA_REGULAR_SEASON_GAMES_PER_TEAM - build.wins;
  }
}

function roundSalaryToHundredThousands(value: number): number {
  return Math.round(value / 100_000) * 100_000;
}

function selectBloatTargets(
  players: readonly RawPlayer[],
  seasonYear: number,
): ReadonlySet<string> {
  const candidates = players
    .filter((player) => player.age >= 31 && player.overall >= 70)
    .sort((left, right) => {
      const leftFair = fairSalaryDollarsFor(left.overall, seasonYear);
      const rightFair = fairSalaryDollarsFor(right.overall, seasonYear);
      if (rightFair !== leftFair) return rightFair - leftFair;
      if (right.age !== left.age) return right.age - left.age;
      return compareIds(left.playerId, right.playerId);
    });
  const targets = new Set(candidates.slice(0, 4).map((player) => player.playerId));
  if (targets.size === 0) {
    const fallback = [...players].sort((left, right) => {
      if (right.age !== left.age) return right.age - left.age;
      if (right.overall !== left.overall) return right.overall - left.overall;
      return compareIds(left.playerId, right.playerId);
    })[0];
    if (fallback !== undefined) targets.add(fallback.playerId);
  }
  return targets;
}

function buildPlayers(
  input: BuildTradeLeagueSnapshotInput,
  rosters: ReadonlyMap<string, readonly TradeSnapshotProspect[]>,
  earliestSeasonYear: ReadonlyMap<string, number>,
  winsByTeam: ReadonlyMap<string, number>,
): RawPlayer[] {
  const rawPlayers: RawPlayer[] = [];
  for (const team of [...input.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    const roster = rosters.get(team.teamId) ?? [];
    for (const prospect of roster) {
      const debutYear = earliestSeasonYear.get(prospect.playerId) ?? input.seasonYear;
      const experienceYears = Math.max(0, input.seasonYear - debutYear);
      const age = clamp(19 + experienceYears, 19, 40);
      const positions = [...new Set(prospect.positions)].sort();
      rawPlayers.push({
        playerId: prospect.playerId,
        displayName: prospect.displayName,
        teamId: team.teamId,
        age,
        overall: prospect.overall,
        positions,
        contract: {
          salaryDollars: 0,
          yearsRemaining: 1,
          rookieScale: false,
          option: false,
          birdRights: false,
        },
      });
    }
  }

  const bloatTargets = selectBloatTargets(rawPlayers, input.seasonYear);
  const winsByTeamMap = new Map(winsByTeam);
  for (const player of rawPlayers) {
    const wins = winsByTeamMap.get(player.teamId) ?? 41;
    const winPct = wins / NBA_REGULAR_SEASON_GAMES_PER_TEAM;
    const teamSpendingFactor = 0.74 + 0.68 * winPct;
    const experienceYears = Math.max(
      0,
      input.seasonYear - (earliestSeasonYear.get(player.playerId) ?? input.seasonYear),
    );
    const rng = createRng(
      `${input.seed}:trade-snapshot:contract:${String(input.seasonYear)}:${player.playerId}`,
    );
    const rookieScale = player.age <= 23 && experienceYears <= 3;
    const option = rookieScale || (player.age <= 28 && rng.chance(0.25));
    const birdRights = experienceYears >= 4 || rng.chance(0.35);
    const fairSalary = fairSalaryDollarsFor(player.overall, input.seasonYear);

    let salaryFactor: number;
    let yearsRemaining: number;
    if (bloatTargets.has(player.playerId)) {
      salaryFactor = (1.55 + rng.next() * 0.5) * Math.sqrt(teamSpendingFactor);
      yearsRemaining = 3 + rng.nextInt(0, 1);
    } else if (rookieScale) {
      salaryFactor = (0.82 + rng.next() * 0.14) * teamSpendingFactor;
      yearsRemaining = 2 + rng.nextInt(0, 2);
    } else if (player.age >= 30 && player.overall >= 70 && rng.chance(0.3)) {
      salaryFactor = (1.5 + rng.next() * 0.55) * Math.sqrt(teamSpendingFactor);
      yearsRemaining = 3 + rng.nextInt(0, 1);
    } else {
      salaryFactor = (0.9 + rng.next() * 0.24) * teamSpendingFactor;
      yearsRemaining = 1 + rng.nextInt(0, 3);
    }
    const salaryDollars = clamp(
      roundSalaryToHundredThousands(fairSalary * salaryFactor),
      MIN_CONTRACT_SALARY_DOLLARS,
      MAX_CONTRACT_SALARY_DOLLARS,
    );
    player.contract = {
      salaryDollars,
      yearsRemaining: clamp(yearsRemaining, 1, 5),
      rookieScale,
      option,
      birdRights,
    };
  }
  return rawPlayers;
}

function buildDraftAssets(
  input: BuildTradeLeagueSnapshotInput,
  builds: readonly TeamBuild[],
): Map<string, RawDraftAssetOrSwap[]> {
  const assetsByTeam = new Map<string, RawDraftAssetOrSwap[]>();
  for (const build of builds) assetsByTeam.set(build.teamId, []);
  const orderedBuilds = [...builds].sort((left, right) => {
    if (right.strength !== left.strength) return right.strength - left.strength;
    return compareIds(left.teamId, right.teamId);
  });

  for (const build of orderedBuilds) {
    const assets = assetsByTeam.get(build.teamId);
    if (assets === undefined) continue;
    for (let offset = 1; offset <= 5; offset += 1) {
      const year = input.seasonYear + offset;
      const rng = createRng(
        `${input.seed}:trade-snapshot:picks:${String(input.seasonYear)}:${build.teamId}:${String(year)}`,
      );
      const firstProtection = protectionForRoll(rng.next());
      assets.push({
        assetId: `pick-${build.teamId}-${String(year)}-r1`,
        kind: 'pick',
        originalTeamId: build.teamId,
        round: 1,
        year,
        protection: firstProtection,
      });
      const secondProtection: PickProtection = rng.chance(0.9) ? 'unprotected' : 'top-3';
      assets.push({
        assetId: `pick-${build.teamId}-${String(year)}-r2`,
        kind: 'pick',
        originalTeamId: build.teamId,
        round: 2,
        year,
        protection: secondProtection,
      });
    }
  }

  const pairCount = Math.min(4, Math.floor(orderedBuilds.length / 2));
  for (let offset = 2; offset <= 4; offset += 1) {
    const year = input.seasonYear + offset;
    for (let index = 0; index < pairCount; index += 1) {
      const owner = orderedBuilds[index];
      const counterparty = orderedBuilds[orderedBuilds.length - 1 - index];
      if (owner === undefined || counterparty === undefined) continue;
      if (owner.teamId === counterparty.teamId) continue;
      const rng = createRng(
        `${input.seed}:trade-snapshot:swaps:${String(input.seasonYear)}:${String(year)}:${owner.teamId}:${counterparty.teamId}`,
      );
      const protection: PickProtection = rng.chance(0.7) ? 'unprotected' : 'top-3';
      assetsByTeam.get(owner.teamId)?.push({
        assetId: `swap-${owner.teamId}-${counterparty.teamId}-${String(year)}-r1`,
        kind: 'swap',
        counterpartyTeamId: counterparty.teamId,
        round: 1,
        year,
        protection,
      });
    }
  }
  return assetsByTeam;
}

/**
 * Builds a 30-team trade snapshot from packaged player-season rows. Rosters
 * prefer the most recent season on or before `seasonYear` and backfill from
 * recent franchise history; ages come from each player's first catalog season
 * (the dataset has no birth dates); contracts, records, and future picks are
 * synthesized deterministically from the injected seed.
 */
export function buildTradeLeagueSnapshot(
  input: BuildTradeLeagueSnapshotInput,
): TradeLeagueSnapshot {
  if (!Number.isInteger(input.seasonYear) || input.seasonYear < 1900 || input.seasonYear > 2100) {
    throw new Error(
      `trade snapshot: seasonYear must be a four-digit year (got ${String(input.seasonYear)})`,
    );
  }
  const rosterSize = input.rosterSize ?? TRADE_SNAPSHOT_DEFAULT_ROSTER_SIZE;
  if (
    !Number.isInteger(rosterSize) ||
    rosterSize < 1 ||
    rosterSize > TRADE_SNAPSHOT_MAX_ROSTER_SIZE
  ) {
    throw new Error(
      `trade snapshot: rosterSize must be 1..${String(TRADE_SNAPSHOT_MAX_ROSTER_SIZE)} (got ${String(rosterSize)})`,
    );
  }
  const teamIds = new Set<string>();
  for (const team of input.teams) {
    if (teamIds.has(team.teamId)) {
      throw new Error(`trade snapshot: duplicate team ${team.teamId}`);
    }
    teamIds.add(team.teamId);
  }
  if (input.teams.length < 2 || input.teams.length > 30) {
    throw new Error(`trade snapshot: needs 2..30 teams (got ${String(input.teams.length)})`);
  }
  if (input.prospects.length === 0) {
    throw new Error('trade snapshot: needs at least one prospect');
  }

  const { rosters, earliestSeasonYear } = selectRosters(input, rosterSize);
  const builds: TeamBuild[] = [...input.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => {
      const roster = [...(rosters.get(team.teamId) ?? [])];
      const overalls = roster.map((prospect) => prospect.overall).sort((a, b) => b - a);
      const topFive = overalls.slice(0, 5).reduce((total, overall) => total + overall, 0);
      const depth = overalls.slice(5).reduce((total, overall) => total + overall, 0) * 0.15;
      return {
        teamId: team.teamId,
        displayName: team.displayName,
        roster,
        wins: 41,
        losses: 41,
        strength: topFive + depth,
      };
    });
  assignWins(builds, input.seed, input.seasonYear);
  const winsByTeam = new Map(builds.map((build) => [build.teamId, build.wins]));
  const rawPlayers = buildPlayers(input, rosters, earliestSeasonYear, winsByTeam);
  const assetsByTeam = buildDraftAssets(input, builds);

  const rawTeams: RawTeam[] = [...input.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => {
      const build = builds.find((entry) => entry.teamId === team.teamId);
      const wins = build?.wins ?? 41;
      return {
        teamId: team.teamId,
        displayName: team.displayName,
        wins,
        losses: NBA_REGULAR_SEASON_GAMES_PER_TEAM - wins,
        draftAssets: [...(assetsByTeam.get(team.teamId) ?? [])].sort((left, right) =>
          compareIds(left.assetId, right.assetId),
        ),
      };
    });
  rawPlayers.sort((left, right) => {
    if (left.teamId !== right.teamId) return compareIds(left.teamId, right.teamId);
    return compareIds(left.playerId, right.playerId);
  });

  return tradeLeagueSnapshotSchema.parse({
    schemaVersion: 1,
    seasonYear: input.seasonYear,
    teams: rawTeams,
    players: rawPlayers,
  });
}

export function tradeSnapshotSeasonKey(seasonYear: number): string {
  return tradeSeasonKey(seasonYear);
}
