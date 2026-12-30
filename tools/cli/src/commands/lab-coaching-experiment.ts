import { z } from 'zod';
import {
  seedFromString,
  seedSchema,
  type EraSimulationProfile,
  type Seed,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  fnv1a32,
  hex32,
  simulateRecordedFullCourtGame,
  type FullCourtGameInput,
  type FullCourtGameResult,
  type FullCourtTapeEvent,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, resolveEraProfile } from './data-loader.ts';
import {
  LAB_COACH_IDENTITIES,
  LAB_PREP_COUNTERS,
  LAB_PREP_DEFINITIONS,
  LAB_PREP_IDS,
  LAB_PREP_LABELS,
  LAB_SCHEME_DEFINITIONS,
  LAB_SCHEME_IDS,
  LAB_SCHEME_LABELS,
  LAB_SCHEME_TAGLINES,
  buildLabMatchupPlan,
  labCoachIdentitySchema,
  labPrepIdSchema,
  labSchemeIdSchema,
  playerOverall,
  selectPrepForIdentity,
  selectSchemeForIdentity,
  type LabCoachIdentity,
  type LabPrepId,
  type LabSchemeId,
} from './lab-coaching-schemes.ts';
import {
  closingStyleFromRequests,
  createLabCoachPolicy,
  type LabChallengeEvent,
  type LabClosingRequestEvent,
  type LabCoachEvent,
  type LabSide,
  type LabTimeoutEvent,
} from './lab-coaching-policy.ts';

const LAB_COMMAND = 'lab coaching-experiment';
const LAB_NOW_SEED_DOMAIN = 'lab-coaching-experiment';

export const LAB_ARMS = ['baseline', 'scheme-prep', 'schemes-levers'] as const;
export type LabArmId = (typeof LAB_ARMS)[number];

export const LAB_ARM_LABELS: Readonly<Record<LabArmId, string>> = {
  baseline: 'Baseline (engine defaults)',
  'scheme-prep': 'Scheme + Prep Only',
  'schemes-levers': 'Schemes + In-Game Levers',
};

export const LAB_SCHEME_SHORT: Readonly<Record<LabSchemeId, string>> = {
  'pace-and-space': 'PaceSp',
  'grit-and-grind': 'Grit',
  heliocentric: 'Helio',
  motion: 'Motion',
  'inside-out': 'Inside',
};

export const LAB_PREP_SHORT_LABELS: Readonly<Record<LabPrepId, string>> = {
  'blitz-the-alpha': 'BL',
  'stay-home-on-shooters': 'SH',
  'pack-the-paint': 'PP',
  'attack-weak-link': 'AW',
};

function clampRound(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function fmtPct(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

function fmtSigned(value: number, digits = 1): string {
  const fixed = value.toFixed(digits);
  return value >= 0 ? `+${fixed}` : fixed;
}

function fmtClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const minutes = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  return `${String(minutes)}:${String(secs).padStart(2, '0')}`;
}

function periodLabel(period: number): string {
  if (period < 4) return `Q${String(period + 1)}`;
  return `OT${String(period - 3)}`;
}

export function resolveCoachingLabSeed(raw: string | undefined): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString(`${LAB_NOW_SEED_DOMAIN}:1`));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  if (/^\d+$/.test(trimmed)) {
    return seedSchema.parse(seedFromString(`${LAB_NOW_SEED_DOMAIN}:${trimmed}`));
  }
  throw new UsageError(
    `--seed must be a nonnegative integer or a 16-64 char hex seed (got "${raw}")`,
  );
}

export function deriveLabSeed(material: string): Seed {
  return seedSchema.parse(hex32(fnv1a32(material)).repeat(4));
}

// ---------------------------------------------------------------------------
// Real league builder from packaged catalog
// ---------------------------------------------------------------------------

export interface LabLeagueTeam {
  readonly teamId: string;
  readonly displayName: string;
  readonly abbreviation: string;
  readonly roster: readonly SimulationPlayer[];
  readonly strength: number;
  readonly identity: LabCoachIdentity;
  readonly rank: number;
}

export interface CoachingLabLeague {
  readonly teams: readonly LabLeagueTeam[];
  readonly profile: EraSimulationProfile;
  readonly eraId: string;
  readonly dataVersion: string;
}

const NBA_TEAM_ABBREVIATIONS: Readonly<Record<string, string>> = {
  hawks: 'ATL',
  celtics: 'BOS',
  nets: 'BKN',
  hornets: 'CHA',
  bulls: 'CHI',
  cavaliers: 'CLE',
  mavericks: 'DAL',
  nuggets: 'DEN',
  pistons: 'DET',
  warriors: 'GSW',
  rockets: 'HOU',
  pacers: 'IND',
  clippers: 'LAC',
  lakers: 'LAL',
  grizzlies: 'MEM',
  heat: 'MIA',
  bucks: 'MIL',
  timberwolves: 'MIN',
  pelicans: 'NOP',
  knicks: 'NYK',
  thunder: 'OKC',
  magic: 'ORL',
  sixers: 'PHI',
  suns: 'PHX',
  blazers: 'POR',
  kings: 'SAC',
  spurs: 'SAS',
  raptors: 'TOR',
  jazz: 'UTA',
  wizards: 'WAS',
};

function teamAbbreviation(teamId: string): string {
  return NBA_TEAM_ABBREVIATIONS[teamId] ?? teamId.slice(0, 3).toUpperCase();
}

function seasonKeyAfterYear(year: number): string {
  return `${String(year)}-${String((year + 1) % 100).padStart(2, '0')}`;
}

function candidateToSimulationPlayer(candidate: {
  playerId: string;
  playerVersionId: string;
  displayName: string;
  positions: { playable: readonly string[] };
  heightInches: number | null;
  weightLbs: number | null;
  detailedRatings: SimulationPlayer['ratings'];
  tendencies: SimulationPlayer['tendencies'];
  anchors?: SimulationPlayer['anchors'];
  reconstructedThreePoint?: SimulationPlayer['reconstructedThreePoint'];
  summaryRatings: { overallRating: number };
}): SimulationPlayer {
  return {
    playerId: candidate.playerId as SimulationPlayer['playerId'],
    playerVersionId: candidate.playerVersionId as SimulationPlayer['playerVersionId'],
    displayName: candidate.displayName,
    positions: [...candidate.positions.playable] as SimulationPlayer['positions'],
    heightInches: candidate.heightInches,
    weightLbs: candidate.weightLbs,
    ratings: { ...candidate.detailedRatings },
    tendencies: { ...candidate.tendencies },
    ...(candidate.anchors === undefined ? {} : { anchors: { ...candidate.anchors } }),
    ...(candidate.reconstructedThreePoint === undefined
      ? {}
      : { reconstructedThreePoint: { ...candidate.reconstructedThreePoint } }),
    overall: candidate.summaryRatings.overallRating,
  };
}

function buildRosterForFranchise(players: readonly SimulationPlayer[]): SimulationPlayer[] {
  const sorted = [...players].sort(
    (a, b) => playerOverall(b) - playerOverall(a) || a.playerId.localeCompare(b.playerId),
  );
  const picked = sorted.slice(0, Math.min(10, sorted.length));
  const hasGuard = (player: SimulationPlayer): boolean =>
    player.positions.some((position) => position === 'PG' || position === 'SG');
  const hasBig = (player: SimulationPlayer): boolean =>
    player.positions.some((position) => position === 'C' || position === 'PF');
  const ensureShape = (
    predicate: (player: SimulationPlayer) => boolean,
    replacement: (player: SimulationPlayer) => boolean,
  ): void => {
    if (picked.some(predicate)) return;
    const candidate = sorted.find((player) => !picked.includes(player) && predicate(player));
    if (candidate === undefined) return;
    for (let index = picked.length - 1; index >= 0; index -= 1) {
      const current = picked[index];
      if (current !== undefined && !replacement(current)) {
        picked[index] = candidate;
        return;
      }
    }
  };
  ensureShape(hasGuard, (player) => !hasGuard(player));
  ensureShape(hasBig, (player) => !hasBig(player));
  return picked.length === 10 ? picked : sorted.slice(0, 10);
}

export function buildCoachingLabLeague(
  packaged: ReturnType<typeof createPackagedData>,
  eraId: string,
): CoachingLabLeague {
  const profile = resolveEraProfile(packaged, undefined, eraId);
  const catalog = packaged.draftCatalog();
  let latestYear = 2026;
  for (const candidate of catalog.candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latestYear) latestYear = year;
  }
  const seasonKeys = new Set([
    seasonKeyAfterYear(latestYear),
    seasonKeyAfterYear(latestYear - 1),
    seasonKeyAfterYear(latestYear - 2),
  ]);
  const candidatesByFranchise = new Map<string, Map<string, (typeof catalog.candidates)[number]>>();
  for (const candidate of catalog.candidates) {
    if (!seasonKeys.has(candidate.seasonKey)) continue;
    let byPlayer = candidatesByFranchise.get(candidate.franchiseId);
    if (byPlayer === undefined) {
      byPlayer = new Map();
      candidatesByFranchise.set(candidate.franchiseId, byPlayer);
    }
    const existing = byPlayer.get(candidate.playerId);
    if (
      existing === undefined ||
      candidate.seasonKey > existing.seasonKey ||
      (candidate.seasonKey === existing.seasonKey &&
        candidate.summaryRatings.overallRating > existing.summaryRatings.overallRating)
    ) {
      byPlayer.set(candidate.playerId, candidate);
    }
  }
  const baseTeams = packaged.manifest.modernFranchiseSlots.map((slot) => {
    const byPlayer = candidatesByFranchise.get(slot.franchiseId);
    if (byPlayer === undefined || byPlayer.size < 5) {
      throw new UsageError(`lab ${LAB_COMMAND}: no recent catalog players for ${slot.franchiseId}`);
    }
    const roster = buildRosterForFranchise(
      [...byPlayer.values()].map((candidate) =>
        candidateToSimulationPlayer(candidate as Parameters<typeof candidateToSimulationPlayer>[0]),
      ),
    );
    const top = [...roster]
      .map((player) => playerOverall(player))
      .sort((a, b) => b - a)
      .slice(0, 8);
    const strength = top.length === 0 ? 0 : top.reduce((sum, value) => sum + value, 0) / top.length;
    return {
      teamId: slot.franchiseId,
      displayName: slot.displayName,
      abbreviation: teamAbbreviation(slot.franchiseId),
      roster,
      strength: clampRound(strength, 2),
    };
  });
  baseTeams.sort((a, b) => b.strength - a.strength || a.teamId.localeCompare(b.teamId));
  const tierSize = Math.max(2, Math.round(baseTeams.length * 0.2));
  const teams: LabLeagueTeam[] = baseTeams.map((team, index) => ({
    ...team,
    rank: index,
    identity:
      index < tierSize ? 'contender' : index >= baseTeams.length - tierSize ? 'tanker' : 'balanced',
  }));
  return {
    teams,
    profile,
    eraId,
    dataVersion: packaged.manifest.dataVersion,
  };
}

// ---------------------------------------------------------------------------
// Game specifications (same seeds/schedule across arms)
// ---------------------------------------------------------------------------

export interface LabGameSpec {
  readonly index: number;
  readonly kind: 'sample' | 'season';
  readonly key: string;
  readonly label: string;
  readonly seed: Seed;
  readonly gameNumber: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homeIdentity: LabCoachIdentity;
  readonly awayIdentity: LabCoachIdentity;
  readonly homeScheme: LabSchemeId | null;
  readonly awayScheme: LabSchemeId | null;
  readonly homePrep: LabPrepId | null;
  readonly awayPrep: LabPrepId | null;
  readonly seasonRound?: number;
}

const LAB_PREP_PAIRS: readonly (readonly [LabPrepId, LabPrepId])[] = LAB_PREP_IDS.flatMap(
  (homePrep) => LAB_PREP_IDS.map((awayPrep) => [homePrep, awayPrep] as const),
);

export function buildSampleGameSpecs(
  league: CoachingLabLeague,
  seed: Seed,
  games: number,
): LabGameSpec[] {
  const teams = league.teams;
  const pairCount = Math.floor(teams.length / 2);
  if (pairCount < 1) throw new UsageError('lab coaching: not enough teams');
  const specs: LabGameSpec[] = [];
  const logicalCount = Math.ceil(games / 2);
  for (let descriptorIndex = 0; descriptorIndex < logicalCount; descriptorIndex += 1) {
    const pairIndex = descriptorIndex % 25;
    const rep = Math.floor(descriptorIndex / 25);
    const schemeH = LAB_SCHEME_IDS[pairIndex % 5] ?? 'motion';
    const schemeA = LAB_SCHEME_IDS[Math.floor(pairIndex / 5) % 5] ?? 'motion';
    const prepCode = fnv1a32(`${seed}:prep-pair:${String(descriptorIndex)}`) % 16;
    const prepPair = LAB_PREP_PAIRS[prepCode] ?? (['pack-the-paint', 'pack-the-paint'] as const);
    const prepH = prepPair[0];
    const prepA = prepPair[1];
    const strengthPair = (pairIndex * 7 + rep * 4 + 3) % pairCount;
    const first = teams[strengthPair * 2];
    const second = teams[strengthPair * 2 + 1];
    if (first === undefined || second === undefined) {
      throw new UsageError('lab coaching: team pairing out of range');
    }
    const swap = (descriptorIndex + pairIndex + prepCode) % 2 === 1;
    const home = swap ? second : first;
    const away = swap ? first : second;
    // Paired mirrored games: same two teams, each team plays both schemes once,
    // while each scheme plays once at home and once on the road. This cancels
    // roster-quality and home-court bias in scheme/prep comparisons.
    for (let mirror = 0; mirror < 2 && specs.length < games; mirror += 1) {
      const index = specs.length;
      const homeScheme = mirror === 0 ? schemeH : schemeA;
      const awayScheme = mirror === 0 ? schemeA : schemeH;
      const homePrep = mirror === 0 ? prepH : prepA;
      const awayPrep = mirror === 0 ? prepA : prepH;
      specs.push({
        index,
        kind: 'sample',
        key: `sample:${String(descriptorIndex)}:${String(mirror)}`,
        label: `Sample ${String(index + 1)}`,
        seed: deriveLabSeed(`${seed}:sample:${String(descriptorIndex)}`),
        gameNumber: (index % 82) + 1,
        homeTeamId: home.teamId,
        awayTeamId: away.teamId,
        homeIdentity: home.identity,
        awayIdentity: away.identity,
        homeScheme,
        awayScheme,
        homePrep,
        awayPrep,
      });
    }
  }
  return specs;
}

function pickEvenly<T>(items: readonly T[], count: number): T[] {
  if (count <= 0) return [];
  if (count >= items.length) return [...items];
  if (count === 1) return [items[Math.floor(items.length / 2)] as T];
  const picked: T[] = [];
  const used = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    let index = Math.round((i * (items.length - 1)) / (count - 1));
    while (used.has(index) && index < items.length - 1) index += 1;
    while (used.has(index) && index > 0) index -= 1;
    used.add(index);
    const item = items[index];
    if (item !== undefined) picked.push(item);
  }
  return picked;
}

export interface SeasonScheduleGame {
  readonly slot: number;
  readonly round: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
}

export function buildSeasonSchedule(
  teamIds: readonly string[],
  rounds: number,
): SeasonScheduleGame[] {
  const n = teamIds.length;
  if (n < 4 || n % 2 !== 0) {
    throw new UsageError('season schedule requires an even team count of at least 4');
  }
  const fixed = teamIds[0];
  if (fixed === undefined) return [];
  let rotating = teamIds.slice(1);
  const games: SeasonScheduleGame[] = [];
  for (let round = 0; round < rounds; round += 1) {
    const ordered = [fixed, ...rotating];
    for (let i = 0; i < n / 2; i += 1) {
      const left = ordered[i];
      const right = ordered[n - 1 - i];
      if (left === undefined || right === undefined) continue;
      const swap = (round + i) % 2 === 1;
      games.push({
        slot: round * (n / 2) + i,
        round,
        homeTeamId: swap ? right : left,
        awayTeamId: swap ? left : right,
      });
    }
    if (rotating.length > 1) {
      rotating = [rotating[rotating.length - 1] as string, ...rotating.slice(0, -1)];
    }
  }
  return games;
}

export function selectSeasonTeams(league: CoachingLabLeague, count: number): LabLeagueTeam[] {
  if (count < 4 || count > 18 || count % 2 !== 0) {
    throw new UsageError(
      `--season-teams must be an even number from 4 to 18 (got ${String(count)})`,
    );
  }
  const contenders = league.teams.filter((team) => team.identity === 'contender');
  const balanced = league.teams.filter((team) => team.identity === 'balanced');
  const tankers = league.teams.filter((team) => team.identity === 'tanker');
  const contenderCount = Math.max(1, Math.floor(count / 3));
  const tankerCount = Math.max(1, Math.floor(count / 3));
  const balancedCount = count - contenderCount - tankerCount;
  if (
    contenderCount > contenders.length ||
    tankerCount > tankers.length ||
    balancedCount > balanced.length
  ) {
    throw new UsageError(`--season-teams ${String(count)} cannot be stratified from this league`);
  }
  return [
    ...pickEvenly(contenders, contenderCount),
    ...pickEvenly(balanced, balancedCount),
    ...pickEvenly(tankers, tankerCount),
  ];
}

export function buildSeasonGameSpecs(
  league: CoachingLabLeague,
  seed: Seed,
  teamCount: number,
  gamesPerTeam: number,
): { readonly specs: LabGameSpec[]; readonly selectedTeams: readonly LabLeagueTeam[] } {
  const selectedTeams = selectSeasonTeams(league, teamCount);
  const schemeByTeam = new Map<string, LabSchemeId>();
  for (const team of selectedTeams) {
    schemeByTeam.set(
      team.teamId,
      selectSchemeForIdentity({
        identity: team.identity,
        roster: team.roster,
        seedMaterial: `${seed}:season-scheme:${team.teamId}`,
      }),
    );
  }
  const schedule = buildSeasonSchedule(
    selectedTeams.map((team) => team.teamId),
    gamesPerTeam,
  );
  const teamById = new Map(selectedTeams.map((team) => [team.teamId, team]));
  const specs: LabGameSpec[] = schedule.map((game) => {
    const home = teamById.get(game.homeTeamId);
    const away = teamById.get(game.awayTeamId);
    if (home === undefined || away === undefined) {
      throw new Error('lab coaching: season schedule references unknown team');
    }
    const homeScheme = schemeByTeam.get(home.teamId) ?? null;
    const awayScheme = schemeByTeam.get(away.teamId) ?? null;
    const homePrep = selectPrepForIdentity({
      identity: home.identity,
      opponentScheme: awayScheme,
      seedMaterial: `${seed}:season-prep:${String(game.slot)}:${home.teamId}`,
    });
    const awayPrep = selectPrepForIdentity({
      identity: away.identity,
      opponentScheme: homeScheme,
      seedMaterial: `${seed}:season-prep:${String(game.slot)}:${away.teamId}`,
    });
    return {
      index: game.slot,
      kind: 'season',
      key: `season:${String(game.slot)}`,
      label: `Season R${String(game.round + 1)} ${home.abbreviation} vs ${away.abbreviation}`,
      seed: deriveLabSeed(`${seed}:season:${String(game.slot)}`),
      gameNumber: (game.slot % 82) + 1,
      homeTeamId: home.teamId,
      awayTeamId: away.teamId,
      homeIdentity: home.identity,
      awayIdentity: away.identity,
      homeScheme,
      awayScheme,
      homePrep,
      awayPrep,
      seasonRound: game.round,
    };
  });
  return { specs, selectedTeams };
}

// ---------------------------------------------------------------------------
// Game execution + compact analysis
// ---------------------------------------------------------------------------

export interface LabTeamGameStats {
  readonly teamId: string;
  readonly points: number;
  readonly opponentPoints: number;
  readonly possessions: number;
  readonly fieldGoalsMade: number;
  readonly fieldGoalsAttempted: number;
  readonly threesMade: number;
  readonly threesAttempted: number;
  readonly freeThrowsMade: number;
  readonly freeThrowsAttempted: number;
  readonly assists: number;
  readonly turnovers: number;
  readonly fouls: number;
  readonly offensiveRebounds: number;
  readonly defensiveRebounds: number;
  readonly paintAttempts: number;
  readonly pace: number;
  readonly offRtg: number;
  readonly netRtg: number;
  readonly efgPct: number;
  readonly tsPct: number;
  readonly threePointRate: number;
  readonly assistRate: number;
  readonly paintShare: number;
  readonly turnoversPer100: number;
  readonly foulsPer100: number;
  readonly top5MinuteShare: number;
  readonly lineupCount: number;
  readonly topUsageShare: number;
  readonly isolationShare: number;
}

export interface TimeoutCoolingRecord {
  readonly event: LabTimeoutEvent;
  readonly oppPossessionsAfter: number;
  readonly oppPointsAfter: number;
  readonly oppPppAfter: number;
  readonly cooled: boolean;
}

export interface LabClosingSwap {
  readonly side: LabSide;
  readonly period: number;
  readonly clockSeconds: number;
  readonly style: string;
  readonly outPlayerIds: readonly string[];
  readonly inPlayerIds: readonly string[];
  readonly homeScore: number;
  readonly awayScore: number;
  readonly marginForSide: number;
  readonly inFinalThreeMinutes: boolean;
  readonly trailedOrTied: boolean;
  readonly wonGame: boolean;
  readonly flippedFinalThreeMinutes: boolean;
  readonly postSwapPointDifferential: number;
}

export interface LabGameRecord {
  readonly spec: LabGameSpec;
  readonly arm: LabArmId;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly winner: 'home' | 'away';
  readonly overtimePeriods: number;
  readonly totalSeconds: number;
  readonly home: LabTeamGameStats;
  readonly away: LabTeamGameStats;
  readonly timeouts: readonly LabTimeoutEvent[];
  readonly timeoutCooling: readonly TimeoutCoolingRecord[];
  readonly challenges: readonly LabChallengeEvent[];
  readonly closingRequests: readonly LabClosingRequestEvent[];
  readonly closingSwaps: readonly LabClosingSwap[];
  readonly accountingFailures: readonly string[];
}

function teamStatsOf(
  result: FullCourtGameResult,
  side: 'home' | 'away',
  teamId: string,
  baseRoster: readonly SimulationPlayer[],
  compiledRoster: readonly SimulationPlayer[],
): LabTeamGameStats {
  const team = result[side];
  const box = team.box;
  const opponent = result[side === 'home' ? 'away' : 'home'];
  const seconds = team.players.reduce((sum, player) => sum + player.seconds, 0);
  const homePoss = result.home.box.possessions;
  const awayPoss = result.away.box.possessions;
  const averagePoss = (homePoss + awayPoss) / 2;
  const pace = result.totalSeconds > 0 ? (averagePoss * 2880) / result.totalSeconds : 0;
  const top5Ids = new Set(
    [...baseRoster]
      .sort((a, b) => playerOverall(b) - playerOverall(a) || a.playerId.localeCompare(b.playerId))
      .slice(0, 5)
      .map((player) => player.playerId),
  );
  const top5Seconds = team.players
    .filter((player) => top5Ids.has(player.playerId))
    .reduce((sum, player) => sum + player.seconds, 0);
  const lineupKeys = new Set(team.stints.map((stint) => [...stint.playerIds].sort().join('|')));
  const paintAttempts = team.players.reduce((sum, player) => {
    const zones = player.diagnostics.shotZones.filter(
      (zone) => zone.zone === 'rim' || zone.zone === 'shortMid',
    );
    return sum + zones.reduce((zoneSum, zone) => zoneSum + zone.attempts, 0);
  }, 0);
  const points = box.points;
  const opponentPoints = opponent.box.points;
  const usageValues = team.players.map((player) => Math.max(0, player.diagnostics?.usage ?? 0));
  const totalUsage = usageValues.reduce((sum, value) => sum + value, 0);
  const topUsage = usageValues.length > 0 ? Math.max(...usageValues) : 0;
  const compiledById = new Map(compiledRoster.map((player) => [player.playerId, player]));
  let isoWeighted = 0;
  let isoWeightTotal = 0;
  for (const player of team.players) {
    const compiled = compiledById.get(player.playerId);
    const weight = Math.max(0, player.diagnostics?.usage ?? 0);
    if (compiled === undefined || weight <= 0) continue;
    const tendencies = compiled.tendencies;
    const actionTotal =
      tendencies.isolationRate +
      tendencies.pickAndRollBallHandlerRate +
      tendencies.pickAndRollRollManRate +
      tendencies.postUpRate +
      tendencies.spotUpRate +
      tendencies.cutRate +
      tendencies.transitionRate;
    const isolationShare = actionTotal > 0 ? tendencies.isolationRate / actionTotal : 0;
    isoWeighted += weight * isolationShare;
    isoWeightTotal += weight;
  }
  return {
    teamId,
    points,
    opponentPoints,
    possessions: box.possessions,
    fieldGoalsMade: box.fieldGoals.made,
    fieldGoalsAttempted: box.fieldGoals.attempted,
    threesMade: box.threes.made,
    threesAttempted: box.threes.attempted,
    freeThrowsMade: box.freeThrows.made,
    freeThrowsAttempted: box.freeThrows.attempted,
    assists: box.assists,
    turnovers: box.turnovers,
    fouls: box.fouls,
    offensiveRebounds: box.rebounds.offensive,
    defensiveRebounds: box.rebounds.defensive,
    paintAttempts,
    pace: clampRound(pace, 2),
    offRtg: clampRound(box.possessions > 0 ? (points / box.possessions) * 100 : 0, 2),
    netRtg: clampRound(averagePoss > 0 ? ((points - opponentPoints) / averagePoss) * 100 : 0, 2),
    efgPct: clampRound(
      box.fieldGoals.attempted > 0
        ? (box.fieldGoals.made + 0.5 * box.threes.made) / box.fieldGoals.attempted
        : 0,
      4,
    ),
    tsPct: clampRound(
      box.fieldGoals.attempted + 0.44 * box.freeThrows.attempted > 0
        ? points / (2 * (box.fieldGoals.attempted + 0.44 * box.freeThrows.attempted))
        : 0,
      4,
    ),
    threePointRate: clampRound(
      box.fieldGoals.attempted > 0 ? box.threes.attempted / box.fieldGoals.attempted : 0,
      4,
    ),
    assistRate: clampRound(box.fieldGoals.made > 0 ? box.assists / box.fieldGoals.made : 0, 4),
    paintShare: clampRound(
      box.fieldGoals.attempted > 0 ? paintAttempts / box.fieldGoals.attempted : 0,
      4,
    ),
    turnoversPer100: clampRound(
      box.possessions > 0 ? (box.turnovers / box.possessions) * 100 : 0,
      2,
    ),
    foulsPer100: clampRound(box.possessions > 0 ? (box.fouls / box.possessions) * 100 : 0, 2),
    top5MinuteShare: clampRound(seconds > 0 ? top5Seconds / seconds : 0, 4),
    lineupCount: lineupKeys.size,
    topUsageShare: clampRound(totalUsage > 0 ? topUsage / totalUsage : 0, 4),
    isolationShare: clampRound(isoWeightTotal > 0 ? isoWeighted / isoWeightTotal : 0, 4),
  };
}

function tripDeltasByOffense(tape: readonly FullCourtTapeEvent[]): {
  readonly trips: readonly {
    readonly homeScore: number;
    readonly awayScore: number;
    readonly offense: 0 | 1;
    readonly homeDelta: number;
    readonly awayDelta: number;
    readonly event: Extract<FullCourtTapeEvent, { kind: 'trip' }>;
  }[];
} {
  const trips: Array<{
    homeScore: number;
    awayScore: number;
    offense: 0 | 1;
    homeDelta: number;
    awayDelta: number;
    event: Extract<FullCourtTapeEvent, { kind: 'trip' }>;
  }> = [];
  let prevHome = 0;
  let prevAway = 0;
  for (const event of tape) {
    if (event.kind === 'period') {
      prevHome = event.homeScore;
      prevAway = event.awayScore;
      continue;
    }
    if (event.kind !== 'trip') continue;
    const homeDelta = Math.max(0, event.homeScore - prevHome);
    const awayDelta = Math.max(0, event.awayScore - prevAway);
    prevHome = event.homeScore;
    prevAway = event.awayScore;
    trips.push({
      homeScore: event.homeScore,
      awayScore: event.awayScore,
      offense: event.offense,
      homeDelta,
      awayDelta,
      event,
    });
  }
  return { trips };
}

function analyzeClosingSwaps(input: {
  readonly tape: readonly FullCourtTapeEvent[];
  readonly result: FullCourtGameResult;
  readonly coachEvents: readonly LabCoachEvent[];
  readonly fallbackStyle: string;
}): LabClosingSwap[] {
  interface Group {
    side: LabSide;
    period: number;
    clockSeconds: number;
    homeScore: number;
    awayScore: number;
    out: string[];
    in: string[];
  }
  const groups = new Map<string, Group>();
  let homeScore = 0;
  let awayScore = 0;
  for (const event of input.tape) {
    if (event.kind === 'period') {
      homeScore = event.homeScore;
      awayScore = event.awayScore;
      continue;
    }
    if (event.kind === 'trip') {
      homeScore = event.homeScore;
      awayScore = event.awayScore;
      continue;
    }
    if (event.kind === 'technical' && event.made) {
      if (event.side === 0) homeScore += 1;
      else awayScore += 1;
      continue;
    }
    if (event.kind !== 'substitution' || event.reason !== 'closing-five') continue;
    const side: LabSide = event.side === 0 ? 'home' : 'away';
    const key = `${side}:${String(event.period)}:${event.clockSeconds.toFixed(3)}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        side,
        period: event.period,
        clockSeconds: event.clockSeconds,
        homeScore,
        awayScore,
        out: [],
        in: [],
      };
      groups.set(key, group);
    }
    group.out.push(event.outPlayerId);
    group.in.push(event.inPlayerId);
  }
  const homeWon = input.result.winner === 'home';
  const finalHome = input.result.home.box.points;
  const finalAway = input.result.away.box.points;
  const swaps: LabClosingSwap[] = [];
  for (const group of groups.values()) {
    const marginForSide =
      group.side === 'home' ? group.homeScore - group.awayScore : group.awayScore - group.homeScore;
    const finalMarginForSide =
      group.side === 'home' ? finalHome - finalAway : finalAway - finalHome;
    const wonGame = group.side === 'home' ? homeWon : !homeWon;
    const inFinalThreeMinutes = group.period >= 3 && group.clockSeconds <= 180;
    const trailedOrTied = marginForSide <= 0;
    const style =
      closingStyleFromRequests(input.coachEvents, group.side, group.period, group.clockSeconds) ??
      input.fallbackStyle;
    swaps.push({
      side: group.side,
      period: group.period,
      clockSeconds: clampRound(group.clockSeconds, 2),
      style,
      outPlayerIds: group.out,
      inPlayerIds: group.in,
      homeScore: group.homeScore,
      awayScore: group.awayScore,
      marginForSide,
      inFinalThreeMinutes,
      trailedOrTied,
      wonGame,
      flippedFinalThreeMinutes: inFinalThreeMinutes && trailedOrTied && wonGame,
      postSwapPointDifferential: finalMarginForSide - marginForSide,
    });
  }
  return swaps.sort((a, b) => a.period - b.period || b.clockSeconds - a.clockSeconds);
}

function analyzeTimeoutCooling(
  tape: readonly FullCourtTapeEvent[],
  timeouts: readonly LabTimeoutEvent[],
): TimeoutCoolingRecord[] {
  const { trips } = tripDeltasByOffense(tape);
  const records: TimeoutCoolingRecord[] = [];
  for (const event of timeouts) {
    const opponentOffense = event.side === 'home' ? 1 : 0;
    let possessions = 0;
    let points = 0;
    for (let index = event.tripOrdinal + 1; index < trips.length && possessions < 5; index += 1) {
      const trip = trips[index];
      if (trip === undefined || trip.offense !== opponentOffense) continue;
      possessions += 1;
      points += event.side === 'home' ? trip.awayDelta : trip.homeDelta;
    }
    const ppp = possessions > 0 ? points / possessions : 0;
    records.push({
      event,
      oppPossessionsAfter: possessions,
      oppPointsAfter: points,
      oppPppAfter: clampRound(ppp, 3),
      cooled: possessions >= 3 && ppp <= 1.0,
    });
  }
  return records;
}

export interface LabArmRun {
  readonly result: FullCourtGameResult;
  readonly tape: readonly FullCourtTapeEvent[];
  readonly coachEvents: readonly LabCoachEvent[];
  readonly accountingFailures: readonly string[];
  readonly homeRosterUsed: readonly SimulationPlayer[];
  readonly awayRosterUsed: readonly SimulationPlayer[];
}

function gameInputFor(
  spec: LabGameSpec,
  profile: EraSimulationProfile,
  home: FullCourtGameInput['home'],
  away: FullCourtGameInput['away'],
): FullCourtGameInput {
  return {
    schemaVersion: 1,
    seed: spec.seed,
    gameNumber: spec.gameNumber,
    dataVersion: profile.dataVersion,
    profile,
    home,
    away,
  };
}

function validateLabAccounting(result: FullCourtGameResult): string[] {
  const failures: string[] = [];
  if (result.home.teamId === result.away.teamId) failures.push('home and away team ids match');
  if (result.home.box.points === result.away.box.points) failures.push('tied final score');
  const expectedWinner = result.home.box.points > result.away.box.points ? 'home' : 'away';
  if (result.winner !== expectedWinner) failures.push('winner disagrees with final score');
  for (const side of ['home', 'away'] as const) {
    const team = result[side];
    const box = team.box;
    const sumPlayers = (pick: (player: (typeof team.players)[number]) => number): number =>
      team.players.reduce((sum, player) => sum + pick(player), 0);
    if (sumPlayers((player) => player.points) !== box.points) {
      failures.push(`${side}: player points do not match team points`);
    }
    if (sumPlayers((player) => player.fieldGoals.made) !== box.fieldGoals.made) {
      failures.push(`${side}: player FGM does not match team FGM`);
    }
    if (sumPlayers((player) => player.fieldGoals.attempted) !== box.fieldGoals.attempted) {
      failures.push(`${side}: player FGA does not match team FGA`);
    }
    if (sumPlayers((player) => player.threes.made) !== box.threes.made) {
      failures.push(`${side}: player 3PM does not match team 3PM`);
    }
    if (sumPlayers((player) => player.freeThrows.made) !== box.freeThrows.made) {
      failures.push(`${side}: player FTM does not match team FTM`);
    }
    if (sumPlayers((player) => player.assists) !== box.assists) {
      failures.push(`${side}: player assists do not match team assists`);
    }
    if (sumPlayers((player) => player.turnovers) !== box.turnovers) {
      failures.push(`${side}: player turnovers do not match team turnovers`);
    }
    if (sumPlayers((player) => player.fouls) !== box.fouls) {
      failures.push(`${side}: player fouls do not match team fouls`);
    }
    if (box.fieldGoals.made > box.fieldGoals.attempted) failures.push(`${side}: FGM exceeds FGA`);
    if (box.threes.made > box.threes.attempted) failures.push(`${side}: 3PM exceeds 3PA`);
    if (box.freeThrows.made > box.freeThrows.attempted) failures.push(`${side}: FTM exceeds FTA`);
    if (box.threes.made > box.fieldGoals.made) failures.push(`${side}: 3PM exceeds FGM`);
    if (box.assists > box.fieldGoals.made) failures.push(`${side}: assists exceed FGM`);
    const identity =
      2 * (box.fieldGoals.made - box.threes.made) + 3 * box.threes.made + box.freeThrows.made;
    if (identity !== box.points) failures.push(`${side}: points identity mismatch`);
    const periodTotal = result.periodScores[side].reduce((sum, value) => sum + value, 0);
    if (periodTotal !== box.points) failures.push(`${side}: period scores do not match points`);
    const playerSeconds = sumPlayers((player) => player.seconds);
    if (playerSeconds !== team.teamSeconds) {
      failures.push(`${side}: player seconds do not match team seconds`);
    }
  }
  return failures;
}

export function runCoachingLabArm(input: {
  readonly league: CoachingLabLeague;
  readonly spec: LabGameSpec;
  readonly arm: LabArmId;
  readonly context: ReturnType<typeof createEngineContext>;
  readonly baseProfile: EraSimulationProfile;
}): LabArmRun {
  const homeTeam = input.league.teams.find((team) => team.teamId === input.spec.homeTeamId);
  const awayTeam = input.league.teams.find((team) => team.teamId === input.spec.awayTeamId);
  if (homeTeam === undefined || awayTeam === undefined) {
    throw new UsageError('lab coaching: game spec references an unknown team');
  }
  if (input.arm === 'baseline') {
    const homeInput: FullCourtGameInput['home'] = {
      teamId: homeTeam.teamId,
      displayName: homeTeam.displayName,
      roster: homeTeam.roster,
    };
    const awayInput: FullCourtGameInput['away'] = {
      teamId: awayTeam.teamId,
      displayName: awayTeam.displayName,
      roster: awayTeam.roster,
    };
    const output = simulateRecordedFullCourtGame(
      gameInputFor(input.spec, input.baseProfile, homeInput, awayInput),
      input.context,
    );
    return {
      result: output.result,
      tape: output.tape,
      coachEvents: [],
      accountingFailures: validateLabAccounting(output.result),
      homeRosterUsed: homeTeam.roster,
      awayRosterUsed: awayTeam.roster,
    };
  }
  const homeSetup = {
    teamId: homeTeam.teamId,
    displayName: homeTeam.displayName,
    roster: homeTeam.roster,
    identity: input.spec.homeIdentity,
    scheme: input.spec.homeScheme,
    prep: input.spec.homePrep,
  };
  const awaySetup = {
    teamId: awayTeam.teamId,
    displayName: awayTeam.displayName,
    roster: awayTeam.roster,
    identity: input.spec.awayIdentity,
    scheme: input.spec.awayScheme,
    prep: input.spec.awayPrep,
  };
  const plan = buildLabMatchupPlan({
    home: homeSetup,
    away: awaySetup,
    baseProfile: input.baseProfile,
    seed: input.spec.seed,
    gameNumber: input.spec.gameNumber,
    gameKey: input.spec.key,
  });
  const gameInput = gameInputFor(input.spec, plan.profile, plan.homeInput, plan.awayInput);
  if (input.arm === 'scheme-prep') {
    const output = simulateRecordedFullCourtGame(gameInput, input.context, {
      effects: plan.effects,
    });
    return {
      result: output.result,
      tape: output.tape,
      coachEvents: [],
      accountingFailures: validateLabAccounting(output.result),
      homeRosterUsed: plan.homeInput.roster,
      awayRosterUsed: plan.awayInput.roster,
    };
  }
  const policy = createLabCoachPolicy({ plan, seed: input.spec.seed, gameKey: input.spec.key });
  const output = simulateRecordedFullCourtGame(gameInput, input.context, {
    effects: plan.effects,
    coach: policy.coach,
  });
  return {
    result: output.result,
    tape: output.tape,
    coachEvents: [...policy.events],
    accountingFailures: validateLabAccounting(output.result),
    homeRosterUsed: plan.homeInput.roster,
    awayRosterUsed: plan.awayInput.roster,
  };
}

export function analyzeCoachingLabGame(input: {
  readonly league: CoachingLabLeague;
  readonly spec: LabGameSpec;
  readonly arm: LabArmId;
  readonly run: LabArmRun;
}): LabGameRecord {
  const { league, spec, arm, run } = input;
  const homeTeam = league.teams.find((team) => team.teamId === spec.homeTeamId);
  const awayTeam = league.teams.find((team) => team.teamId === spec.awayTeamId);
  if (homeTeam === undefined || awayTeam === undefined) {
    throw new Error('lab coaching: unknown team in game result');
  }
  const homeStats = teamStatsOf(
    run.result,
    'home',
    homeTeam.teamId,
    homeTeam.roster,
    run.homeRosterUsed,
  );
  const awayStats = teamStatsOf(
    run.result,
    'away',
    awayTeam.teamId,
    awayTeam.roster,
    run.awayRosterUsed,
  );
  const timeouts = run.coachEvents.filter(
    (event): event is LabTimeoutEvent => event.kind === 'timeout',
  );
  const challenges = run.coachEvents.filter(
    (event): event is LabChallengeEvent => event.kind === 'challenge',
  );
  const closingRequests = run.coachEvents.filter(
    (event): event is LabClosingRequestEvent => event.kind === 'closing-request',
  );
  return {
    spec,
    arm,
    homePoints: run.result.home.box.points,
    awayPoints: run.result.away.box.points,
    winner: run.result.winner,
    overtimePeriods: run.result.overtimePeriods,
    totalSeconds: run.result.totalSeconds,
    home: homeStats,
    away: awayStats,
    timeouts,
    timeoutCooling: analyzeTimeoutCooling(run.tape, timeouts),
    challenges,
    closingRequests,
    closingSwaps: analyzeClosingSwaps({
      tape: run.tape,
      result: run.result,
      coachEvents: run.coachEvents,
      fallbackStyle: arm === 'scheme-prep' ? 'pregame-closing-five' : 'dynamic-closing-five',
    }),
    accountingFailures: run.accountingFailures,
  };
}

// ---------------------------------------------------------------------------
// Aggregations
// ---------------------------------------------------------------------------

export interface MatchupCell {
  readonly games: number;
  readonly wins: number;
  readonly winPct: number;
  readonly netRtg: number;
  readonly avgMargin: number;
}

export interface SchemeMatrix {
  readonly rows: readonly LabSchemeId[];
  readonly columns: readonly (LabSchemeId | LabPrepId)[];
  readonly cells: readonly (readonly MatchupCell[])[];
}

export interface SchemeSummaryRow {
  readonly scheme: LabSchemeId;
  readonly games: number;
  readonly winPct: number;
  readonly netRtg: number;
  readonly bestPrep: LabPrepId | null;
  readonly bestPrepNetRtg: number | null;
  readonly worstPrep: LabPrepId | null;
  readonly worstPrepNetRtg: number | null;
  readonly dominantCheese: boolean;
}

export interface RpsSummary {
  readonly schemePrep: {
    readonly matchups: SchemeMatrix;
    readonly vsPrep: SchemeMatrix;
    readonly schemes: readonly SchemeSummaryRow[];
  };
  readonly schemesLevers: {
    readonly matchups: SchemeMatrix;
    readonly vsPrep: SchemeMatrix;
    readonly schemes: readonly SchemeSummaryRow[];
  };
  readonly baselineControl: readonly {
    readonly scheme: LabSchemeId;
    readonly games: number;
    readonly winPct: number;
    readonly netRtg: number;
  }[];
  readonly dominantCheese: readonly string[];
}

interface CellAccumulator {
  games: number;
  wins: number;
  netRtgSum: number;
  marginSum: number;
}

function emptyCell(): CellAccumulator {
  return { games: 0, wins: 0, netRtgSum: 0, marginSum: 0 };
}

function addCell(cell: CellAccumulator, won: boolean, netRtg: number, margin: number): void {
  cell.games += 1;
  if (won) cell.wins += 1;
  cell.netRtgSum += netRtg;
  cell.marginSum += margin;
}

function finishCell(cell: CellAccumulator | undefined): MatchupCell {
  const value = cell ?? emptyCell();
  return {
    games: value.games,
    wins: value.wins,
    winPct: value.games > 0 ? clampRound(value.wins / value.games, 4) : 0,
    netRtg: value.games > 0 ? clampRound(value.netRtgSum / value.games, 2) : 0,
    avgMargin: value.games > 0 ? clampRound(value.marginSum / value.games, 2) : 0,
  };
}

function teamObservations(records: readonly LabGameRecord[]): Array<{
  readonly record: LabGameRecord;
  readonly side: LabSide;
  readonly stats: LabTeamGameStats;
  readonly ownScheme: LabSchemeId | null;
  readonly oppScheme: LabSchemeId | null;
  readonly oppPrep: LabPrepId | null;
  readonly ownPrep: LabPrepId | null;
  readonly won: boolean;
  readonly margin: number;
}> {
  const observations: Array<{
    record: LabGameRecord;
    side: LabSide;
    stats: LabTeamGameStats;
    ownScheme: LabSchemeId | null;
    oppScheme: LabSchemeId | null;
    oppPrep: LabPrepId | null;
    ownPrep: LabPrepId | null;
    won: boolean;
    margin: number;
  }> = [];
  for (const record of records) {
    const homeObs = {
      record,
      side: 'home' as const,
      stats: record.home,
      ownScheme: record.spec.homeScheme,
      oppScheme: record.spec.awayScheme,
      oppPrep: record.spec.awayPrep,
      ownPrep: record.spec.homePrep,
      won: record.homePoints > record.awayPoints,
      margin: record.homePoints - record.awayPoints,
    };
    const awayObs = {
      record,
      side: 'away' as const,
      stats: record.away,
      ownScheme: record.spec.awayScheme,
      oppScheme: record.spec.homeScheme,
      oppPrep: record.spec.homePrep,
      ownPrep: record.spec.awayPrep,
      won: record.awayPoints > record.homePoints,
      margin: record.awayPoints - record.homePoints,
    };
    observations.push(homeObs, awayObs);
  }
  return observations;
}

function buildMatrix(
  records: readonly LabGameRecord[],
  option: 'scheme-matchup' | 'prep',
): SchemeMatrix {
  if (option === 'scheme-matchup') {
    const rows = LAB_SCHEME_IDS;
    const columns = LAB_SCHEME_IDS;
    const cells = rows.map(() => columns.map(() => emptyCell()));
    for (const obs of teamObservations(records)) {
      if (obs.ownScheme === null || obs.oppScheme === null) continue;
      const rowIndex = rows.indexOf(obs.ownScheme);
      const columnIndex = columns.indexOf(obs.oppScheme);
      const row = cells[rowIndex];
      const cell = row?.[columnIndex];
      if (cell !== undefined) addCell(cell, obs.won, obs.stats.netRtg, obs.margin);
    }
    return {
      rows,
      columns,
      cells: cells.map((row) => row.map((cell) => finishCell(cell))),
    };
  }
  const rows = LAB_SCHEME_IDS;
  const columns = LAB_PREP_IDS;
  const cells = rows.map(() => columns.map(() => emptyCell()));
  for (const obs of teamObservations(records)) {
    if (obs.ownScheme === null || obs.oppPrep === null) continue;
    const rowIndex = rows.indexOf(obs.ownScheme);
    const columnIndex = columns.indexOf(obs.oppPrep);
    const row = cells[rowIndex];
    const cell = row?.[columnIndex];
    if (cell !== undefined) addCell(cell, obs.won, obs.stats.netRtg, obs.margin);
  }
  return {
    rows,
    columns,
    cells: cells.map((row) => row.map((cell) => finishCell(cell))),
  };
}

function schemeSummaries(records: readonly LabGameRecord[]): SchemeSummaryRow[] {
  const observations = teamObservations(records).filter((obs) => obs.ownScheme !== null);
  return LAB_SCHEME_IDS.map((scheme) => {
    const own = observations.filter((obs) => obs.ownScheme === scheme);
    const games = own.length;
    const wins = own.filter((obs) => obs.won).length;
    const winPct = games > 0 ? wins / games : 0;
    const netRtg = games > 0 ? own.reduce((sum, obs) => sum + obs.stats.netRtg, 0) / games : 0;
    const byPrep = LAB_PREP_IDS.map((prep) => {
      const list = own.filter((obs) => obs.oppPrep === prep);
      return {
        prep,
        games: list.length,
        netRtg:
          list.length > 0 ? list.reduce((sum, obs) => sum + obs.stats.netRtg, 0) / list.length : 0,
      };
    });
    const sorted = [...byPrep].sort((a, b) => b.netRtg - a.netRtg);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const worstNet = worst?.netRtg ?? 0;
    // Below ~120 team-games per scheme, win% and net-rating swings are dominated by
    // sample noise (a single prep cell is only a handful of games), so only call
    // dominant cheese once the sample can support it.
    const dominantCheese =
      games >= 120 && ((winPct >= 0.62 && netRtg >= 5) || (winPct >= 0.6 && worstNet >= 2.5));
    return {
      scheme,
      games,
      winPct: clampRound(winPct, 4),
      netRtg: clampRound(netRtg, 2),
      bestPrep: best?.prep ?? null,
      bestPrepNetRtg: best === undefined ? null : clampRound(best.netRtg, 2),
      worstPrep: worst?.prep ?? null,
      worstPrepNetRtg: worst === undefined ? null : clampRound(worst.netRtg, 2),
      dominantCheese,
    };
  });
}

function buildRpsSummary(
  baselineRecords: readonly LabGameRecord[],
  schemePrepRecords: readonly LabGameRecord[],
  leversRecords: readonly LabGameRecord[],
): RpsSummary {
  const schemePrepSchemes = schemeSummaries(schemePrepRecords);
  const leversSchemes = schemeSummaries(leversRecords);
  const baselineTribes = LAB_SCHEME_IDS.map((scheme) => {
    const obs = teamObservations(baselineRecords).filter((entry) => entry.ownScheme === scheme);
    const games = obs.length;
    const wins = obs.filter((entry) => entry.won).length;
    const netRtg = games > 0 ? obs.reduce((sum, entry) => sum + entry.stats.netRtg, 0) / games : 0;
    return {
      scheme,
      games,
      winPct: games > 0 ? clampRound(wins / games, 4) : 0,
      netRtg: clampRound(netRtg, 2),
    };
  });
  const dominant = [
    ...schemePrepSchemes
      .filter((row) => row.dominantCheese)
      .map(
        (row) =>
          `${LAB_SCHEME_LABELS[row.scheme]} (Scheme+Prep: ${fmtPct(row.winPct)} win, ${fmtSigned(row.netRtg)} net)`,
      ),
    ...leversSchemes
      .filter((row) => row.dominantCheese)
      .map(
        (row) =>
          `${LAB_SCHEME_LABELS[row.scheme]} (Schemes+Levers: ${fmtPct(row.winPct)} win, ${fmtSigned(row.netRtg)} net)`,
      ),
  ];
  return {
    schemePrep: {
      matchups: buildMatrix(schemePrepRecords, 'scheme-matchup'),
      vsPrep: buildMatrix(schemePrepRecords, 'prep'),
      schemes: schemePrepSchemes,
    },
    schemesLevers: {
      matchups: buildMatrix(leversRecords, 'scheme-matchup'),
      vsPrep: buildMatrix(leversRecords, 'prep'),
      schemes: leversSchemes,
    },
    baselineControl: baselineTribes,
    dominantCheese: dominant,
  };
}

export interface LeagueStatsSummary {
  readonly games: number;
  readonly avgPointsPerTeam: number;
  readonly avgPossessionsPerTeam: number;
  readonly pace: number;
  readonly offRtg: number;
  readonly efgPct: number;
  readonly tsPct: number;
  readonly threePointRate: number;
  readonly assistRate: number;
  readonly paintShare: number;
  readonly turnoversPerGame: number;
  readonly foulsPerGame: number;
  readonly homeWinRate: number;
  readonly overtimeRate: number;
  readonly avgMargin: number;
}

export function summarizeLeague(records: readonly LabGameRecord[]): LeagueStatsSummary {
  const games = records.length;
  let points = 0;
  let possessions = 0;
  let fgm = 0;
  let fga = 0;
  let tpm = 0;
  let tpa = 0;
  let fta = 0;
  let assists = 0;
  let turnovers = 0;
  let fouls = 0;
  let paintAttempts = 0;
  let paceSum = 0;
  let homeWins = 0;
  let overtimes = 0;
  let marginSum = 0;
  for (const record of records) {
    for (const stats of [record.home, record.away]) {
      points += stats.points;
      possessions += stats.possessions;
      fgm += stats.fieldGoalsMade;
      fga += stats.fieldGoalsAttempted;
      tpm += stats.threesMade;
      tpa += stats.threesAttempted;
      fta += stats.freeThrowsAttempted;
      assists += stats.assists;
      turnovers += stats.turnovers;
      fouls += stats.fouls;
      paintAttempts += stats.paintAttempts;
    }
    paceSum += (record.home.pace + record.away.pace) / 2;
    if (record.winner === 'home') homeWins += 1;
    if (record.overtimePeriods > 0) overtimes += 1;
    marginSum += Math.abs(record.homePoints - record.awayPoints);
  }
  const teamGames = games * 2;
  const totalPoints = points;
  const totalPossessions = possessions;
  return {
    games,
    avgPointsPerTeam: teamGames > 0 ? clampRound(totalPoints / teamGames, 2) : 0,
    avgPossessionsPerTeam: teamGames > 0 ? clampRound(totalPossessions / teamGames, 2) : 0,
    pace: games > 0 ? clampRound(paceSum / games, 2) : 0,
    offRtg: totalPossessions > 0 ? clampRound((totalPoints / totalPossessions) * 100, 2) : 0,
    efgPct: fga > 0 ? clampRound((fgm + 0.5 * tpm) / fga, 4) : 0,
    tsPct: fga + 0.44 * fta > 0 ? clampRound(totalPoints / (2 * (fga + 0.44 * fta)), 4) : 0,
    threePointRate: fga > 0 ? clampRound(tpa / fga, 4) : 0,
    assistRate: fgm > 0 ? clampRound(assists / fgm, 4) : 0,
    paintShare: fga > 0 ? clampRound(paintAttempts / fga, 4) : 0,
    turnoversPerGame: teamGames > 0 ? clampRound(turnovers / teamGames, 2) : 0,
    foulsPerGame: teamGames > 0 ? clampRound(fouls / teamGames, 2) : 0,
    homeWinRate: games > 0 ? clampRound(homeWins / games, 4) : 0,
    overtimeRate: games > 0 ? clampRound(overtimes / games, 4) : 0,
    avgMargin: games > 0 ? clampRound(marginSum / games, 2) : 0,
  };
}

export interface FingerprintRow {
  readonly identity: string;
  readonly games: number;
  readonly pace: number;
  readonly threePointRate: number;
  readonly assistRate: number;
  readonly paintShare: number;
  readonly turnoversPer100: number;
  readonly foulsPer100: number;
  readonly efgPct: number;
  readonly topUsageShare: number;
  readonly isolationShare: number;
}

export interface FingerprintCheck {
  readonly id: string;
  readonly pass: boolean;
  readonly evaluated: boolean;
  readonly detail: string;
}

function fingerprintRowFromObservations(
  identity: string,
  observations: ReturnType<typeof teamObservations>,
): FingerprintRow {
  const games = observations.length;
  const avg = (selector: (stats: LabTeamGameStats) => number): number =>
    games > 0
      ? clampRound(observations.reduce((sum, obs) => sum + selector(obs.stats), 0) / games, 4)
      : 0;
  return {
    identity,
    games,
    pace: avg((stats) => stats.pace),
    threePointRate: avg((stats) => stats.threePointRate),
    assistRate: avg((stats) => stats.assistRate),
    paintShare: avg((stats) => stats.paintShare),
    turnoversPer100: avg((stats) => stats.turnoversPer100),
    foulsPer100: avg((stats) => stats.foulsPer100),
    efgPct: avg((stats) => stats.efgPct),
    topUsageShare: avg((stats) => stats.topUsageShare),
    isolationShare: avg((stats) => stats.isolationShare),
  };
}

function buildFingerprint(
  baselineRecords: readonly LabGameRecord[],
  schemePrepRecords: readonly LabGameRecord[],
  leversRecords: readonly LabGameRecord[],
): { baseline: FingerprintRow; schemes: FingerprintRow[]; checks: FingerprintCheck[] } {
  const baseline = fingerprintRowFromObservations('Baseline', teamObservations(baselineRecords));
  const combined = [...teamObservations(schemePrepRecords), ...teamObservations(leversRecords)];
  const schemes = LAB_SCHEME_IDS.map((scheme) =>
    fingerprintRowFromObservations(
      LAB_SCHEME_LABELS[scheme],
      combined.filter((obs) => obs.ownScheme === scheme),
    ),
  );
  const byScheme = new Map(
    LAB_SCHEME_IDS.map((scheme, index) => [scheme, schemes[index] as FingerprintRow]),
  );
  const p = byScheme.get('pace-and-space') as FingerprintRow;
  const g = byScheme.get('grit-and-grind') as FingerprintRow;
  const h = byScheme.get('heliocentric') as FingerprintRow;
  const m = byScheme.get('motion') as FingerprintRow;
  const i = byScheme.get('inside-out') as FingerprintRow;
  const sufficientSample = schemes.every((row) => row.games >= 25);
  const checks: FingerprintCheck[] = [
    {
      id: 'pace-separation',
      pass: !sufficientSample || p.pace - g.pace >= 2.0,
      evaluated: sufficientSample,
      detail: `Pace-and-Space pace ${p.pace.toFixed(1)} vs Grit-and-Grind ${g.pace.toFixed(1)} (need >= +2.0)`,
    },
    {
      id: 'three-point-volume',
      pass: !sufficientSample || p.threePointRate - g.threePointRate >= 0.06,
      evaluated: sufficientSample,
      detail: `P&S 3PA/FGA ${fmtPct(p.threePointRate)} vs G&G ${fmtPct(g.threePointRate)} (need >= +6.0 pts)`,
    },
    {
      id: 'paint-share',
      pass: !sufficientSample || Math.max(i.paintShare, g.paintShare) - p.paintShare >= 0.04,
      evaluated: sufficientSample,
      detail: `Paint share Inside-Out ${fmtPct(i.paintShare)} / G&G ${fmtPct(g.paintShare)} vs P&S ${fmtPct(p.paintShare)} (need >= +4.0 pts)`,
    },
    {
      id: 'ball-movement',
      pass: !sufficientSample || m.assistRate - h.assistRate >= 0.03,
      evaluated: sufficientSample,
      detail: `Assist rate Motion ${fmtPct(m.assistRate)} vs Heliocentric ${fmtPct(h.assistRate)} (need >= +3.0 pts)`,
    },
    {
      id: 'turnover-floor',
      pass:
        !sufficientSample ||
        m.turnoversPer100 <= Math.min(p.turnoversPer100, h.turnoversPer100) - 0.5,
      evaluated: sufficientSample,
      detail: `Motion turnovers/100 ${m.turnoversPer100.toFixed(1)} vs P&S ${p.turnoversPer100.toFixed(1)} / Helio ${h.turnoversPer100.toFixed(1)} (need >= 0.5 lower)`,
    },
    {
      id: 'physical-fouls',
      pass: !sufficientSample || g.foulsPer100 >= Math.max(m.foulsPer100, p.foulsPer100) + 0.8,
      evaluated: sufficientSample,
      detail: `G&G fouls/100 ${g.foulsPer100.toFixed(1)} vs Motion ${m.foulsPer100.toFixed(1)} / P&S ${p.foulsPer100.toFixed(1)} (need >= +0.8)`,
    },
    {
      id: 'star-usage-share',
      pass: !sufficientSample || h.topUsageShare - baseline.topUsageShare >= 0.05,
      evaluated: sufficientSample,
      detail: `Heliocentric top usage share ${fmtPct(h.topUsageShare)} vs Baseline ${fmtPct(baseline.topUsageShare)} (need >= +5.0 pts)`,
    },
    {
      id: 'isolation-share',
      pass:
        !sufficientSample ||
        (h.isolationShare - baseline.isolationShare >= 0.01 &&
          h.isolationShare - m.isolationShare >= 0.02),
      evaluated: sufficientSample,
      detail: `Heliocentric isolation share ${fmtPct(h.isolationShare)} vs Baseline ${fmtPct(baseline.isolationShare)} / Motion ${fmtPct(m.isolationShare)} (need >= +1.0 vs Baseline and >= +2.0 vs Motion)`,
    },
  ];
  return { baseline, schemes, checks };
}

export interface ClosingImpactSummary {
  readonly swaps: number;
  readonly gamesWithSwap: number;
  readonly finalThreeMinuteSwaps: number;
  readonly finalThreeMinuteTrailingOrTiedSwaps: number;
  readonly flippedWins: number;
  readonly flipRate: number;
  readonly outscoredAfterSwap: number;
  readonly outscoredRate: number;
  readonly avgPostSwapPointDifferential: number;
  readonly styleCounts: Readonly<Record<string, number>>;
}

interface TaggedClosingSwap {
  readonly recordIndex: number;
  readonly identity: LabCoachIdentity;
  readonly swap: LabClosingSwap;
}

function taggedClosingSwaps(records: readonly LabGameRecord[]): TaggedClosingSwap[] {
  return records.flatMap((record) =>
    record.closingSwaps.map((swap) => ({
      recordIndex: record.spec.index,
      identity: swap.side === 'home' ? record.spec.homeIdentity : record.spec.awayIdentity,
      swap,
    })),
  );
}

function summarizeClosingSwaps(entries: readonly TaggedClosingSwap[]): ClosingImpactSummary {
  const swaps = entries.map((entry) => entry.swap);
  const gamesWithSwap = new Set(entries.map((entry) => entry.recordIndex)).size;
  const finalThree = swaps.filter((swap) => swap.inFinalThreeMinutes);
  const trailing = finalThree.filter((swap) => swap.trailedOrTied);
  const flipped = trailing.filter((swap) => swap.flippedFinalThreeMinutes).length;
  const outscored = trailing.filter((swap) => swap.postSwapPointDifferential > 0).length;
  const styleCounts: Record<string, number> = {};
  for (const swap of swaps) {
    styleCounts[swap.style] = (styleCounts[swap.style] ?? 0) + 1;
  }
  const avgDiff =
    trailing.length > 0
      ? trailing.reduce((sum, swap) => sum + swap.postSwapPointDifferential, 0) / trailing.length
      : 0;
  return {
    swaps: swaps.length,
    gamesWithSwap,
    finalThreeMinuteSwaps: finalThree.length,
    finalThreeMinuteTrailingOrTiedSwaps: trailing.length,
    flippedWins: flipped,
    flipRate: trailing.length > 0 ? clampRound(flipped / trailing.length, 4) : 0,
    outscoredAfterSwap: outscored,
    outscoredRate: trailing.length > 0 ? clampRound(outscored / trailing.length, 4) : 0,
    avgPostSwapPointDifferential: clampRound(avgDiff, 2),
    styleCounts,
  };
}

function summarizeClosingImpact(records: readonly LabGameRecord[]): ClosingImpactSummary {
  return summarizeClosingSwaps(taggedClosingSwaps(records));
}

function summarizeClosingByRole(
  records: readonly LabGameRecord[],
): Readonly<Record<LabCoachIdentity, ClosingImpactSummary>> {
  const tagged = taggedClosingSwaps(records);
  return {
    contender: summarizeClosingSwaps(tagged.filter((entry) => entry.identity === 'contender')),
    balanced: summarizeClosingSwaps(tagged.filter((entry) => entry.identity === 'balanced')),
    tanker: summarizeClosingSwaps(tagged.filter((entry) => entry.identity === 'tanker')),
  };
}

export interface LeverImpactSummary {
  readonly timeoutEvents: number;
  readonly timeoutGames: number;
  readonly timeoutCoolingMeasured: number;
  readonly timeoutCooled: number;
  readonly timeoutCoolingRate: number;
  readonly timeoutAvgOppPppAfter: number;
  readonly timeoutAvgTimeoutsRemaining: number;
  readonly closing: ClosingImpactSummary;
  readonly closingByRole: Readonly<Record<LabCoachIdentity, ClosingImpactSummary>>;
  readonly schemePrepClosing: ClosingImpactSummary;
  readonly challenges: {
    readonly attempts: number;
    readonly wins: number;
    readonly losses: number;
    readonly winRate: number;
    readonly failedTimeoutCost: number;
    readonly starFoulTroubleChallenges: number;
    readonly lateCloseChallenges: number;
    readonly outOfBoundsChallenges: number;
    readonly otherFoulChallenges: number;
    readonly gamesWithChallenge: number;
    readonly avgPostChallengeDiffWon: number;
    readonly avgPostChallengeDiffLost: number;
    readonly avgMarginWhenWon: number;
    readonly avgMarginWhenLost: number;
    readonly winRateWhenWon: number;
    readonly winRateWhenLost: number;
    readonly marginSwing: number;
  };
}

function teamMargin(record: LabGameRecord, side: LabSide): number {
  return side === 'home'
    ? record.homePoints - record.awayPoints
    : record.awayPoints - record.homePoints;
}

function buildLeverImpact(
  schemePrepRecords: readonly LabGameRecord[],
  leversRecords: readonly LabGameRecord[],
): LeverImpactSummary {
  const schemePrepByIndex = new Map(schemePrepRecords.map((record) => [record.spec.index, record]));
  const timeoutRecords = leversRecords.flatMap((record) => record.timeoutCooling);
  const timeoutRecordsMeasured = timeoutRecords.filter((record) => record.oppPossessionsAfter >= 3);
  const cooled = timeoutRecordsMeasured.filter((record) => record.cooled).length;
  const avgPpp =
    timeoutRecordsMeasured.length > 0
      ? timeoutRecordsMeasured.reduce((sum, record) => sum + record.oppPppAfter, 0) /
        timeoutRecordsMeasured.length
      : 0;
  const timeoutGames = leversRecords.filter((record) => record.timeouts.length > 0).length;
  const challengeEvents = leversRecords.flatMap((record) =>
    record.challenges.map((event) => ({ record, event })),
  );
  const won = challengeEvents.filter((entry) => entry.event.won);
  const lost = challengeEvents.filter((entry) => !entry.event.won);
  const marginStats = (
    entries: typeof challengeEvents,
  ): { avgMargin: number; winRate: number; avgPostDiff: number } => {
    if (entries.length === 0) return { avgMargin: 0, winRate: 0, avgPostDiff: 0 };
    const margins: number[] = [];
    const postDiffs: number[] = [];
    for (const entry of entries) {
      const finalMargin = teamMargin(entry.record, entry.event.side);
      const marginAtCall =
        entry.event.side === 'home'
          ? entry.event.homeScore - entry.event.awayScore
          : entry.event.awayScore - entry.event.homeScore;
      margins.push(finalMargin);
      postDiffs.push(finalMargin - marginAtCall);
    }
    const wins = margins.filter((margin) => margin > 0).length;
    return {
      avgMargin: margins.reduce((sum, value) => sum + value, 0) / margins.length,
      winRate: wins / margins.length,
      avgPostDiff: postDiffs.reduce((sum, value) => sum + value, 0) / postDiffs.length,
    };
  };
  const wonStats = marginStats(won);
  const lostStats = marginStats(lost);
  void schemePrepByIndex;
  const attempts = challengeEvents.length;
  const closing = summarizeClosingImpact(leversRecords);
  return {
    timeoutEvents: timeoutRecords.length,
    timeoutGames,
    timeoutCoolingMeasured: timeoutRecordsMeasured.length,
    timeoutCooled: cooled,
    timeoutCoolingRate:
      timeoutRecordsMeasured.length > 0 ? clampRound(cooled / timeoutRecordsMeasured.length, 4) : 0,
    timeoutAvgOppPppAfter: clampRound(avgPpp, 3),
    timeoutAvgTimeoutsRemaining: clampRound(
      leversRecords.length > 0
        ? leversRecords.reduce((sum, record) => {
            const used = record.timeouts.length + record.challenges.filter((c) => !c.won).length;
            return sum + Math.max(0, 6 - used);
          }, 0) /
            (leversRecords.length * 2)
        : 0,
      2,
    ),
    closing,
    closingByRole: summarizeClosingByRole(leversRecords),
    schemePrepClosing: summarizeClosingImpact(schemePrepRecords),
    challenges: {
      attempts,
      wins: won.length,
      losses: lost.length,
      winRate: attempts > 0 ? clampRound(won.length / attempts, 4) : 0,
      failedTimeoutCost: lost.length,
      starFoulTroubleChallenges: challengeEvents.filter(
        (entry) => entry.event.trigger === 'star-foul-trouble',
      ).length,
      lateCloseChallenges: challengeEvents.filter((entry) => entry.event.trigger === 'late-close')
        .length,
      outOfBoundsChallenges: challengeEvents.filter(
        (entry) => entry.event.trigger === 'out-of-bounds',
      ).length,
      otherFoulChallenges: challengeEvents.filter((entry) => entry.event.trigger === 'foul').length,
      gamesWithChallenge: new Set(challengeEvents.map((entry) => entry.record.spec.index)).size,
      avgPostChallengeDiffWon: clampRound(wonStats.avgPostDiff, 2),
      avgPostChallengeDiffLost: clampRound(lostStats.avgPostDiff, 2),
      avgMarginWhenWon: clampRound(wonStats.avgMargin, 2),
      avgMarginWhenLost: clampRound(lostStats.avgMargin, 2),
      winRateWhenWon: clampRound(wonStats.winRate, 4),
      winRateWhenLost: clampRound(lostStats.winRate, 4),
      marginSwing: clampRound(wonStats.avgPostDiff - lostStats.avgPostDiff, 2),
    },
  };
}

export interface GuardrailMetricCheck {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly target: number;
  readonly min: number;
  readonly max: number;
  readonly ok: boolean;
}

export interface GuardrailArmResult {
  readonly arm: LabArmId;
  readonly metrics: readonly GuardrailMetricCheck[];
  readonly violations: readonly string[];
}

export interface GuardrailSummary {
  readonly profileTargets: Readonly<Record<string, number>>;
  readonly arms: readonly GuardrailArmResult[];
}

function guardrailFor(
  arm: LabArmId,
  summary: LeagueStatsSummary,
  profile: EraSimulationProfile,
): GuardrailArmResult {
  const targets = profile.targets;
  interface Spec {
    id: string;
    label: string;
    value: number;
    target: number;
    tolerance: number;
    absoluteMin: number;
    absoluteMax: number;
  }
  const specs: Spec[] = [
    {
      id: 'pointsPerGame',
      label: 'Points / team / game',
      value: summary.avgPointsPerTeam,
      target: targets.pointsPerGame.value,
      tolerance: targets.pointsPerGame.value * 0.14,
      absoluteMin: 78,
      absoluteMax: 142,
    },
    {
      id: 'possessionsPerGame',
      label: 'Possessions / team / game',
      value: summary.avgPossessionsPerTeam,
      target: targets.possessionsPerGame.value,
      tolerance: targets.possessionsPerGame.value * 0.12,
      absoluteMin: 74,
      absoluteMax: 122,
    },
    {
      id: 'offensiveRating',
      label: 'Offensive rating / 100 (points / possessions)',
      value: summary.offRtg,
      target:
        targets.possessionsPerGame.value > 0
          ? (targets.pointsPerGame.value / targets.possessionsPerGame.value) * 100
          : targets.offensiveRating.value,
      tolerance:
        (targets.possessionsPerGame.value > 0
          ? (targets.pointsPerGame.value / targets.possessionsPerGame.value) * 100
          : targets.offensiveRating.value) * 0.1,
      absoluteMin: 86,
      absoluteMax: 136,
    },
    {
      id: 'efgPct',
      label: 'eFG%',
      value: summary.efgPct,
      target: targets.efgPct.value,
      tolerance: 0.045,
      absoluteMin: 0.4,
      absoluteMax: 0.63,
    },
    {
      id: 'tsPct',
      label: 'TS%',
      value: summary.tsPct,
      target: targets.tsPct.value,
      tolerance: 0.045,
      absoluteMin: 0.46,
      absoluteMax: 0.67,
    },
    {
      id: 'threePointRate',
      label: '3PA / FGA',
      value: summary.threePointRate,
      target: targets.threePointRate.value,
      tolerance: 0.12,
      absoluteMin: 0.05,
      absoluteMax: 0.6,
    },
    {
      id: 'turnoversPerGame',
      label: 'Turnovers / team / game',
      value: summary.turnoversPerGame,
      target: targets.turnoversPerGame.value,
      tolerance: targets.turnoversPerGame.value * 0.25,
      absoluteMin: 7,
      absoluteMax: 25,
    },
    {
      id: 'personalFoulsPerGame',
      label: 'Fouls / team / game',
      value: summary.foulsPerGame,
      target: targets.personalFoulsPerGame.value,
      tolerance: targets.personalFoulsPerGame.value * 0.22,
      absoluteMin: 11,
      absoluteMax: 33,
    },
  ];
  // Small samples swing league averages a few points in either direction; keep the
  // full tight bounds at regular sample sizes and soften them below 60 games/arm.
  const fullSampleThreshold = 60;
  const smallSamplePadding =
    summary.games < fullSampleThreshold
      ? 0.45 * Math.sqrt(fullSampleThreshold / Math.max(1, summary.games) - 1)
      : 0;
  const metrics: GuardrailMetricCheck[] = specs.map((spec) => {
    const tolerance = spec.tolerance * (1 + smallSamplePadding);
    const min = Math.max(spec.absoluteMin, spec.target - tolerance);
    const max = Math.min(spec.absoluteMax, spec.target + tolerance);
    const ok = spec.value >= min && spec.value <= max;
    return {
      id: spec.id,
      label: spec.label,
      value: spec.value,
      target: clampRound(spec.target, 4),
      min: clampRound(min, 4),
      max: clampRound(max, 4),
      ok,
    };
  });
  const violations = metrics
    .filter((metric) => !metric.ok)
    .map(
      (metric) =>
        `${arm}: ${metric.label} ${metric.value} outside guardrail ${metric.min}..${metric.max} (profile target ${metric.target})`,
    );
  return { arm, metrics, violations };
}

function buildGuardrails(
  profile: EraSimulationProfile,
  baselineRecords: readonly LabGameRecord[],
  schemePrepRecords: readonly LabGameRecord[],
  leversRecords: readonly LabGameRecord[],
): GuardrailSummary {
  return {
    profileTargets: {
      pointsPerGame: profile.targets.pointsPerGame.value,
      possessionsPerGame: profile.targets.possessionsPerGame.value,
      offensiveRating: profile.targets.offensiveRating.value,
      efgPct: profile.targets.efgPct.value,
      tsPct: profile.targets.tsPct.value,
      threePointRate: profile.targets.threePointRate.value,
      turnoversPerGame: profile.targets.turnoversPerGame.value,
      personalFoulsPerGame: profile.targets.personalFoulsPerGame.value,
    },
    arms: [
      guardrailFor('baseline', summarizeLeague(baselineRecords), profile),
      guardrailFor('scheme-prep', summarizeLeague(schemePrepRecords), profile),
      guardrailFor('schemes-levers', summarizeLeague(leversRecords), profile),
    ],
  };
}

// ---------------------------------------------------------------------------
// Full-season spot check aggregates
// ---------------------------------------------------------------------------

export interface SeasonTeamRow {
  readonly teamId: string;
  readonly displayName: string;
  readonly identity: LabCoachIdentity;
  readonly scheme: LabSchemeId | null;
  readonly baselineRecord: string;
  readonly schemePrepRecord: string;
  readonly leversRecord: string;
  readonly baselinePointDiff: number;
  readonly schemePrepPointDiff: number;
  readonly leversPointDiff: number;
  readonly leversPace: number;
  readonly leversPrepCounterRate: number;
  readonly leversLineups: number;
  readonly leversTop5MinuteShare: number;
  readonly leversClosingSwaps: number;
  readonly leversTimeouts: number;
  readonly leversChallenges: number;
}

export interface SeasonIdentityRow {
  readonly identity: LabCoachIdentity;
  readonly teams: number;
  readonly avgBaselineWins: number;
  readonly avgSchemePrepWins: number;
  readonly avgLeversWins: number;
  readonly avgLeversPace: number;
  readonly avgLeversLineups: number;
  readonly avgLeversTop5MinuteShare: number;
  readonly leversPrepCounterRate: number;
  readonly avgLeversClosingSwaps: number;
  readonly avgLeversTimeouts: number;
  readonly avgLeversChallenges: number;
}

export interface SeasonSummary {
  readonly teams: readonly SeasonTeamRow[];
  readonly identities: readonly SeasonIdentityRow[];
}

function recordFor(records: readonly LabGameRecord[], teamId: string): string {
  let wins = 0;
  let losses = 0;
  for (const record of records) {
    const isHome = record.spec.homeTeamId === teamId;
    const own = isHome ? record.homePoints : record.awayPoints;
    const opp = isHome ? record.awayPoints : record.homePoints;
    if (own > opp) wins += 1;
    else losses += 1;
  }
  return `${String(wins)}-${String(losses)}`;
}

function pointDiffFor(records: readonly LabGameRecord[], teamId: string): number {
  let diff = 0;
  for (const record of records) {
    const isHome = record.spec.homeTeamId === teamId;
    const own = isHome ? record.homePoints : record.awayPoints;
    const opp = isHome ? record.awayPoints : record.homePoints;
    diff += own - opp;
  }
  return diff;
}

function buildSeasonSummary(input: {
  readonly league: CoachingLabLeague;
  readonly selectedTeams: readonly LabLeagueTeam[];
  readonly baselineRecords: readonly LabGameRecord[];
  readonly schemePrepRecords: readonly LabGameRecord[];
  readonly leversRecords: readonly LabGameRecord[];
}): SeasonSummary {
  const { selectedTeams, baselineRecords, schemePrepRecords, leversRecords } = input;
  const teamRows: SeasonTeamRow[] = selectedTeams.map((team) => {
    const baseline = baselineRecords.filter(
      (record) => record.spec.homeTeamId === team.teamId || record.spec.awayTeamId === team.teamId,
    );
    const schemePrep = schemePrepRecords.filter(
      (record) => record.spec.homeTeamId === team.teamId || record.spec.awayTeamId === team.teamId,
    );
    const levers = leversRecords.filter(
      (record) => record.spec.homeTeamId === team.teamId || record.spec.awayTeamId === team.teamId,
    );
    const teamStats = (record: LabGameRecord): LabTeamGameStats =>
      record.spec.homeTeamId === team.teamId ? record.home : record.away;
    const opponentSchemeFor = (record: LabGameRecord): LabSchemeId | null =>
      record.spec.homeTeamId === team.teamId ? record.spec.awayScheme : record.spec.homeScheme;
    const ownPrepFor = (record: LabGameRecord): LabPrepId | null =>
      record.spec.homeTeamId === team.teamId ? record.spec.homePrep : record.spec.awayPrep;
    const counterGames = levers.filter((record) => {
      const oppScheme = opponentSchemeFor(record);
      const ownPrep = ownPrepFor(record);
      return oppScheme !== null && ownPrep === LAB_PREP_COUNTERS[oppScheme];
    }).length;
    const ownIn = (record: LabGameRecord): 'home' | 'away' =>
      record.spec.homeTeamId === team.teamId ? 'home' : 'away';
    const avg = (values: readonly number[]): number =>
      values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
    const leversPace = avg(levers.map((record) => teamStats(record).pace));
    const leversLineups = avg(levers.map((record) => teamStats(record).lineupCount));
    const leversTop5 = avg(levers.map((record) => teamStats(record).top5MinuteShare));
    const swaps = levers.flatMap((record) =>
      record.closingSwaps.filter((swap) => swap.side === ownIn(record)),
    ).length;
    const timeouts = levers.flatMap((record) =>
      record.timeouts.filter((event) => event.side === ownIn(record)),
    ).length;
    const challenges = levers.flatMap((record) =>
      record.challenges.filter((event) => event.side === ownIn(record)),
    ).length;
    const anyGame = levers[0] ?? schemePrep[0] ?? baseline[0];
    const schemeOfTeam =
      anyGame === undefined
        ? null
        : anyGame.spec.homeTeamId === team.teamId
          ? anyGame.spec.homeScheme
          : anyGame.spec.awayScheme;
    return {
      teamId: team.teamId,
      displayName: team.displayName,
      identity: team.identity,
      scheme: schemeOfTeam,
      baselineRecord: recordFor(baseline, team.teamId),
      schemePrepRecord: recordFor(schemePrep, team.teamId),
      leversRecord: recordFor(levers, team.teamId),
      baselinePointDiff: pointDiffFor(baseline, team.teamId),
      schemePrepPointDiff: pointDiffFor(schemePrep, team.teamId),
      leversPointDiff: pointDiffFor(levers, team.teamId),
      leversPace: clampRound(leversPace, 2),
      leversPrepCounterRate: levers.length > 0 ? clampRound(counterGames / levers.length, 4) : 0,
      leversLineups: clampRound(leversLineups, 2),
      leversTop5MinuteShare: clampRound(leversTop5, 4),
      leversClosingSwaps: swaps,
      leversTimeouts: timeouts,
      leversChallenges: challenges,
    };
  });
  const identityRows: SeasonIdentityRow[] = LAB_COACH_IDENTITIES.map((identity) => {
    const rows = teamRows.filter((row) => row.identity === identity);
    const teamCount = rows.length;
    const parseWins = (record: string): number => Number(record.split('-')[0] ?? 0);
    const avg = (values: readonly number[]): number =>
      values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
    return {
      identity,
      teams: teamCount,
      avgBaselineWins: clampRound(avg(rows.map((row) => parseWins(row.baselineRecord))), 2),
      avgSchemePrepWins: clampRound(avg(rows.map((row) => parseWins(row.schemePrepRecord))), 2),
      avgLeversWins: clampRound(avg(rows.map((row) => parseWins(row.leversRecord))), 2),
      avgLeversPace: clampRound(avg(rows.map((row) => row.leversPace)), 2),
      avgLeversLineups: clampRound(avg(rows.map((row) => row.leversLineups)), 2),
      avgLeversTop5MinuteShare: clampRound(avg(rows.map((row) => row.leversTop5MinuteShare)), 4),
      leversPrepCounterRate: clampRound(avg(rows.map((row) => row.leversPrepCounterRate)), 4),
      avgLeversClosingSwaps: clampRound(avg(rows.map((row) => row.leversClosingSwaps)), 2),
      avgLeversTimeouts: clampRound(avg(rows.map((row) => row.leversTimeouts)), 2),
      avgLeversChallenges: clampRound(avg(rows.map((row) => row.leversChallenges)), 2),
    };
  });
  return { teams: teamRows, identities: identityRows };
}

// ---------------------------------------------------------------------------
// Spotlight trace
// ---------------------------------------------------------------------------

interface TripSummary {
  readonly points: number;
  readonly fgm: number;
  readonly fga: number;
  readonly tpm: number;
  readonly tpa: number;
  readonly ftm: number;
  readonly fta: number;
  readonly ast: number;
  readonly tov: number;
  readonly pf: number;
  readonly oreb: number;
}

function summarizeTripDelta(
  trip: Extract<FullCourtTapeEvent, { kind: 'trip' }>,
  side: 'home' | 'away',
): TripSummary {
  let points = 0;
  let fgm = 0;
  let fga = 0;
  let tpm = 0;
  let tpa = 0;
  let ftm = 0;
  let fta = 0;
  let ast = 0;
  let tov = 0;
  let pf = 0;
  let oreb = 0;
  const deltas = trip.deltas ?? [];
  for (const delta of deltas) {
    const player = delta.playerId;
    const team = teamOfPlayerInUnit(trip, player);
    if (team !== side) continue;
    const line = delta.line;
    points += line[0] ?? 0;
    fgm += line[1] ?? 0;
    fga += line[2] ?? 0;
    tpm += line[3] ?? 0;
    tpa += line[4] ?? 0;
    ftm += line[5] ?? 0;
    fta += line[6] ?? 0;
    oreb += line[7] ?? 0;
    ast += line[9] ?? 0;
    tov += line[12] ?? 0;
    pf += line[13] ?? 0;
  }
  return { points, fgm, fga, tpm, tpa, ftm, fta, ast, tov, pf, oreb };
}

function teamOfPlayerInUnit(
  trip: Extract<FullCourtTapeEvent, { kind: 'trip' }>,
  playerId: string,
): 'home' | 'away' | null {
  if (trip.homeUnit.includes(playerId)) return 'home';
  if (trip.awayUnit.includes(playerId)) return 'away';
  return null;
}

function describeTrip(
  trip: Extract<FullCourtTapeEvent, { kind: 'trip' }>,
  offense: 'home' | 'away',
  teamAbbr: (side: 'home' | 'away') => string,
): string {
  const summary = summarizeTripDelta(trip, offense);
  const bits: string[] = [];
  if (summary.tpm > 0)
    bits.push(summary.tpm === 1 ? 'made 3PT' : `made ${String(summary.tpm)} 3PT`);
  else if (summary.fgm > 0) {
    bits.push(summary.fgm === 1 ? 'made 2PT' : `made ${String(summary.fgm)} 2PT`);
  }
  if (summary.fta > 0) bits.push(`FT ${String(summary.ftm)}/${String(summary.fta)}`);
  if (summary.points === 0 && summary.tov > 0) bits.push('turnover');
  if (summary.points === 0 && summary.fga > 0 && summary.tov === 0) {
    bits.push(summary.tpa > 0 ? 'missed 3PT' : 'missed 2PT');
  }
  if (summary.points === 0 && summary.fga === 0 && summary.fta === 0 && summary.tov === 0) {
    bits.push('empty trip');
  }
  if (bits.length === 0) bits.push(`${String(summary.points)} pts`);
  if (summary.ast > 0) bits.push('assist');
  if (summary.oreb > 0) bits.push('OReb');
  if (summary.pf > 0) bits.push(`${String(summary.pf)} PF`);
  const clock = fmtClock(trip.clockSeconds);
  return `${periodLabel(trip.period)} ${clock} [${teamAbbr(offense)} ball] ${bits.join(', ')} | ${String(trip.homeScore)}-${String(trip.awayScore)}`;
}

function describeCoachEvent(
  event: LabCoachEvent,
  teamAbbr: (side: LabSide) => string,
  lookupName: (side: LabSide, playerId: string) => string,
): string {
  const clock = fmtClock(event.secondsRemaining);
  if (event.kind === 'timeout') {
    return `${periodLabel(event.period)} ${clock} [COACH] TIMEOUT ${teamAbbr(event.side)} - opponent run ${String(event.windowPointsAgainst)}-${String(event.windowPointsFor)} over recent trips`;
  }
  if (event.kind === 'closing-request') {
    const names = event.playerIds.map((id) => lookupName(event.side, id)).join(', ');
    return `${periodLabel(event.period)} ${clock} [COACH] CLOSING FIVE ${teamAbbr(event.side)} -> ${event.style} (${names})`;
  }
  if (event.outOfBounds) {
    return `${periodLabel(event.period)} ${clock} [COACH] CHALLENGE ${teamAbbr(event.side)} - out-of-bounds call${event.lateClose ? ', late/close' : ''} -> ${event.won ? 'OVERTURNED' : 'UPHELD'}`;
  }
  return `${periodLabel(event.period)} ${clock} [COACH] CHALLENGE ${teamAbbr(event.side)} - ${event.playerName} foul #${String(event.foulCountAfter)}${event.starFoulTrouble ? ', star foul trouble' : ''}${event.lateClose ? ', late/close' : ''} -> ${event.won ? 'OVERTURNED' : 'UPHELD'}`;
}

function buildTraceLines(input: {
  readonly tape: readonly FullCourtTapeEvent[];
  readonly coachEvents: readonly LabCoachEvent[];
  readonly includeCoachEvents: boolean;
  readonly teamAbbr: (side: LabSide) => string;
  readonly playerName: (side: LabSide, playerId: string) => string;
}): string[] {
  const items: Array<{ readonly orderKey: number; readonly text: string }> = [];
  let tripIndex = -1;
  for (const event of input.tape) {
    if (event.kind !== 'trip') continue;
    tripIndex += 1;
    const inClutch = event.period >= 3 && (event.period >= 4 || event.clockSeconds <= 300);
    if (!inClutch) continue;
    const offense: 'home' | 'away' = event.offense === 0 ? 'home' : 'away';
    items.push({
      orderKey: tripIndex,
      text: describeTrip(event, offense, input.teamAbbr),
    });
  }
  if (input.includeCoachEvents) {
    for (const event of input.coachEvents) {
      if (event.orderKey * 1 < 0) continue;
      const inClutch = event.period >= 3 && (event.period >= 4 || event.secondsRemaining <= 300);
      if (!inClutch && event.kind !== 'closing-request') continue;
      if (event.kind === 'closing-request') {
        const policyClockOk =
          event.period >= 4 || (event.period === 3 && event.secondsRemaining <= 300);
        if (!policyClockOk) continue;
      }
      items.push({
        orderKey: event.orderKey,
        text: describeCoachEvent(event, input.teamAbbr, input.playerName),
      });
    }
  }
  items.sort((a, b) => a.orderKey - b.orderKey);
  return items.map((item) => item.text);
}

export interface SpotlightGame {
  readonly spec: LabGameSpec;
  readonly homeName: string;
  readonly awayName: string;
  readonly baseline: {
    readonly homePoints: number;
    readonly awayPoints: number;
    readonly overtimePeriods: number;
  };
  readonly schemePrep: {
    readonly homePoints: number;
    readonly awayPoints: number;
    readonly overtimePeriods: number;
  };
  readonly schemesLevers: {
    readonly homePoints: number;
    readonly awayPoints: number;
    readonly overtimePeriods: number;
  };
  readonly baselineTrace: readonly string[];
  readonly leversTrace: readonly string[];
}

function pickSpotlightSpecs(
  baselineRecords: readonly LabGameRecord[],
  schemePrepRecords: readonly LabGameRecord[],
  leversRecords: readonly LabGameRecord[],
): LabGameSpec[] {
  const bMap = new Map(baselineRecords.map((record) => [record.spec.index, record]));
  const spMap = new Map(schemePrepRecords.map((record) => [record.spec.index, record]));
  const scored: Array<{ score: number; spec: LabGameSpec }> = [];
  for (const levers of leversRecords) {
    if (levers.spec.kind !== 'sample') continue;
    const base = bMap.get(levers.spec.index);
    const sp = spMap.get(levers.spec.index);
    if (base === undefined || sp === undefined) continue;
    const leversMargin = Math.abs(levers.homePoints - levers.awayPoints);
    const baseMargin = Math.abs(base.homePoints - base.awayPoints);
    const close = leversMargin <= 6 || levers.overtimePeriods > 0;
    if (!close) continue;
    const closingSwap = levers.closingSwaps.some((swap) => swap.inFinalThreeMinutes);
    const score =
      (leversMargin <= 3 ? 4 : 2) +
      (levers.overtimePeriods > 0 ? 2 : 0) +
      (base.winner !== levers.winner ? 3 : 0) +
      (sp.winner !== levers.winner ? 1 : 0) +
      (levers.timeouts.length > 0 ? 3 : 0) +
      (levers.challenges.length > 0 ? 3 : 0) +
      (closingSwap ? 4 : 0) +
      (baseMargin <= 8 ? 2 : baseMargin <= 12 ? 0 : -12);
    scored.push({ score, spec: levers.spec });
  }
  scored.sort((a, b) => b.score - a.score || a.spec.index - b.spec.index);
  const picked: LabGameSpec[] = [];
  for (const entry of scored) {
    if (picked.length >= 2) break;
    if (picked.some((spec) => spec.index === entry.spec.index)) continue;
    if (picked.some((spec) => spec.seed === entry.spec.seed)) continue;
    picked.push(entry.spec);
  }
  if (picked.length === 0) {
    // Fallback: closest sample games even without lever events.
    const fallback = [...leversRecords]
      .filter((record) => record.spec.kind === 'sample')
      .sort(
        (a, b) =>
          Math.abs(a.homePoints - a.awayPoints) - Math.abs(b.homePoints - b.awayPoints) ||
          a.spec.index - b.spec.index,
      )
      .slice(0, 2)
      .map((record) => record.spec);
    return fallback;
  }
  return picked;
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

export interface LabCoachingExperimentArgs {
  readonly seed?: string;
  readonly games?: string;
  readonly era?: string;
  readonly seasonTeams?: string;
  readonly seasonGames?: string;
  readonly manifest?: string;
}

const DEFAULT_SAMPLE_GAMES = 400;
const DEFAULT_SEASON_TEAMS = 6;
const DEFAULT_SEASON_GAMES = 82;
const MAX_SAMPLE_GAMES = 400;

export function labCoachingExperiment(args: LabCoachingExperimentArgs = {}): CliReport {
  const seed = resolveCoachingLabSeed(args.seed);
  const sampleGames = parseCount(args.games, '--games', DEFAULT_SAMPLE_GAMES);
  if (sampleGames < 20 || sampleGames > MAX_SAMPLE_GAMES) {
    throw new UsageError(
      `--games must be between 20 and ${String(MAX_SAMPLE_GAMES)} (got ${String(sampleGames)})`,
    );
  }
  const seasonTeams = parseCount(args.seasonTeams, '--season-teams', DEFAULT_SEASON_TEAMS);
  if (seasonTeams < 4 || seasonTeams > 18 || seasonTeams % 2 !== 0) {
    throw new UsageError(
      `--season-teams must be an even number from 4 to 18 (got ${String(seasonTeams)})`,
    );
  }
  const seasonGames = parseCount(args.seasonGames, '--season-games', DEFAULT_SEASON_GAMES);
  if (seasonGames < 2 || seasonGames > 164) {
    throw new UsageError(`--season-games must be between 2 and 164 (got ${String(seasonGames)})`);
  }
  const packaged = createPackagedData(args.manifest);
  const eraId = args.era?.trim() || '2020s';
  if (!packaged.manifest.eraSimulationProfiles.some((entry) => entry.eraId === eraId)) {
    throw new UsageError(
      `--era must be one of ${packaged.manifest.eraSimulationProfiles.map((entry) => entry.eraId).join(', ')} (got "${eraId}")`,
    );
  }
  const league = buildCoachingLabLeague(packaged, eraId);
  const context = createEngineContext();
  const baseProfile = league.profile;

  const sampleSpecs = buildSampleGameSpecs(league, seed, sampleGames);
  const seasonBuilt = buildSeasonGameSpecs(league, seed, seasonTeams, seasonGames);
  const seasonSpecs = seasonBuilt.specs;

  const sampleRecords: Record<LabArmId, LabGameRecord[]> = {
    baseline: [],
    'scheme-prep': [],
    'schemes-levers': [],
  };
  for (const spec of sampleSpecs) {
    for (const arm of LAB_ARMS) {
      const run = runCoachingLabArm({
        league,
        spec,
        arm,
        context,
        baseProfile,
      });
      sampleRecords[arm].push(analyzeCoachingLabGame({ league, spec, arm, run }));
    }
  }
  const seasonRecords: Record<LabArmId, LabGameRecord[]> = {
    baseline: [],
    'scheme-prep': [],
    'schemes-levers': [],
  };
  for (const spec of seasonSpecs) {
    for (const arm of LAB_ARMS) {
      const run = runCoachingLabArm({
        league,
        spec,
        arm,
        context,
        baseProfile,
      });
      seasonRecords[arm].push(analyzeCoachingLabGame({ league, spec, arm, run }));
    }
  }

  const baselineSample = sampleRecords.baseline;
  const schemePrepSample = sampleRecords['scheme-prep'];
  const leversSample = sampleRecords['schemes-levers'];

  const leagueSummary = {
    baseline: summarizeLeague(baselineSample),
    schemePrep: summarizeLeague(schemePrepSample),
    schemesLevers: summarizeLeague(leversSample),
  };
  const pairedOutcomes = {
    baselineVsSchemePrep: pairedFlipSummary(baselineSample, schemePrepSample),
    baselineVsLevers: pairedFlipSummary(baselineSample, leversSample),
    schemePrepVsLevers: pairedFlipSummary(schemePrepSample, leversSample),
  };
  const rps = buildRpsSummary(baselineSample, schemePrepSample, leversSample);
  const fingerprint = buildFingerprint(baselineSample, schemePrepSample, leversSample);
  const levers = buildLeverImpact(schemePrepSample, leversSample);
  const season = buildSeasonSummary({
    league,
    selectedTeams: seasonBuilt.selectedTeams,
    baselineRecords: seasonRecords.baseline,
    schemePrepRecords: seasonRecords['scheme-prep'],
    leversRecords: seasonRecords['schemes-levers'],
  });
  const guardrails = buildGuardrails(baseProfile, baselineSample, schemePrepSample, leversSample);

  const spotlightSpecs = pickSpotlightSpecs(baselineSample, schemePrepSample, leversSample);
  const teamById = new Map(league.teams.map((team) => [team.teamId, team]));
  const baselineByIndex = new Map(baselineSample.map((record) => [record.spec.index, record]));
  const schemePrepByIndex = new Map(schemePrepSample.map((record) => [record.spec.index, record]));
  const leversByIndex = new Map(leversSample.map((record) => [record.spec.index, record]));
  const spotlights: SpotlightGame[] = [];
  for (const spec of spotlightSpecs) {
    const baselineRun = runCoachingLabArm({
      league,
      spec,
      arm: 'baseline',
      context,
      baseProfile,
    });
    const leversRun = runCoachingLabArm({
      league,
      spec,
      arm: 'schemes-levers',
      context,
      baseProfile,
    });
    const homeTeam = teamById.get(spec.homeTeamId);
    const awayTeam = teamById.get(spec.awayTeamId);
    if (homeTeam === undefined || awayTeam === undefined) continue;
    const abbr: Record<LabSide, string> = {
      home: homeTeam.abbreviation,
      away: awayTeam.abbreviation,
    };
    const teamAbbr = (side: LabSide): string => abbr[side];
    const playerName = (side: LabSide, playerId: string): string => {
      const team = side === 'home' ? homeTeam : awayTeam;
      return team.roster.find((player) => player.playerId === playerId)?.displayName ?? playerId;
    };
    const baselineRecord = baselineByIndex.get(spec.index);
    const schemePrepRecord = schemePrepByIndex.get(spec.index);
    const leversRecord = leversByIndex.get(spec.index);
    if (
      baselineRecord === undefined ||
      schemePrepRecord === undefined ||
      leversRecord === undefined
    ) {
      continue;
    }
    spotlights.push({
      spec,
      homeName: homeTeam.displayName,
      awayName: awayTeam.displayName,
      baseline: {
        homePoints: baselineRecord.homePoints,
        awayPoints: baselineRecord.awayPoints,
        overtimePeriods: baselineRecord.overtimePeriods,
      },
      schemePrep: {
        homePoints: schemePrepRecord.homePoints,
        awayPoints: schemePrepRecord.awayPoints,
        overtimePeriods: schemePrepRecord.overtimePeriods,
      },
      schemesLevers: {
        homePoints: leversRecord.homePoints,
        awayPoints: leversRecord.awayPoints,
        overtimePeriods: leversRecord.overtimePeriods,
      },
      baselineTrace: buildTraceLines({
        tape: baselineRun.tape,
        coachEvents: [],
        includeCoachEvents: false,
        teamAbbr,
        playerName,
      }),
      leversTrace: buildTraceLines({
        tape: leversRun.tape,
        coachEvents: leversRun.coachEvents,
        includeCoachEvents: true,
        teamAbbr,
        playerName,
      }),
    });
  }

  const failures: string[] = [];
  for (const arm of LAB_ARMS) {
    for (const record of sampleRecords[arm]) {
      for (const failure of record.accountingFailures) {
        failures.push(`${arm} sample game ${String(record.spec.index + 1)} accounting: ${failure}`);
      }
    }
    for (const record of seasonRecords[arm]) {
      for (const failure of record.accountingFailures) {
        failures.push(`${arm} season game ${String(record.spec.index + 1)} accounting: ${failure}`);
      }
    }
  }
  failures.push(...rps.dominantCheese.map((entry) => `dominant cheese flag: ${entry}`));
  for (const arm of guardrails.arms) failures.push(...arm.violations);
  for (const check of fingerprint.checks) {
    if (check.evaluated && !check.pass) failures.push(`fingerprint check failed: ${check.detail}`);
  }

  const payload = buildPayload({
    seed,
    eraId,
    dataVersion: packaged.manifest.dataVersion,
    profile: baseProfile,
    leagueTeamCount: league.teams.length,
    sampleGames,
    seasonTeams,
    seasonGames,
    baselineSample,
    leagueSummary,
    pairedOutcomes,
    rps,
    fingerprint,
    levers,
    season,
    guardrails,
    spotlights,
  });

  const details = buildTextReport({
    seed,
    eraId,
    profileVersion: baseProfile.profileVersion,
    dataVersion: packaged.manifest.dataVersion,
    sampleGames,
    seasonTeams,
    seasonGames,
    leagueSummary,
    pairedOutcomes,
    rps,
    fingerprint,
    levers,
    season,
    guardrails,
    spotlights,
    teamCount: league.teams.length,
    ledger: {
      baselineGames: baselineSample.length,
      schemePrepGames: schemePrepSample.length,
      leversGames: leversSample.length,
    },
  });

  return makeReport(
    LAB_COMMAND,
    {
      seed,
      games: sampleGames,
      era: eraId,
      seasonTeams,
      seasonGames,
    },
    { details, failures, payload },
  );
}

interface PairedFlipSummary {
  readonly games: number;
  readonly sameWinner: number;
  readonly winnersFlipped: number;
  readonly homeWinsFirst: number;
  readonly homeWinsSecond: number;
}

function pairedFlipSummary(
  first: readonly LabGameRecord[],
  second: readonly LabGameRecord[],
): PairedFlipSummary {
  const secondByIndex = new Map(second.map((record) => [record.spec.index, record]));
  let games = 0;
  let sameWinner = 0;
  let winnersFlipped = 0;
  let homeWinsFirst = 0;
  let homeWinsSecond = 0;
  for (const a of first) {
    const b = secondByIndex.get(a.spec.index);
    if (b === undefined) continue;
    games += 1;
    if (a.winner === 'home') homeWinsFirst += 1;
    if (b.winner === 'home') homeWinsSecond += 1;
    if (a.winner === b.winner) sameWinner += 1;
    else winnersFlipped += 1;
  }
  return { games, sameWinner, winnersFlipped, homeWinsFirst, homeWinsSecond };
}

// ---------------------------------------------------------------------------
// Payload schema + text report
// ---------------------------------------------------------------------------

const matchupCellSchema = z.object({
  games: z.number().int().nonnegative(),
  wins: z.number().int().nonnegative(),
  winPct: z.number(),
  netRtg: z.number(),
  avgMargin: z.number(),
});

const schemeMatrixSchema = z.object({
  rows: z.array(labSchemeIdSchema),
  columns: z.array(z.union([labSchemeIdSchema, labPrepIdSchema])),
  cells: z.array(z.array(matchupCellSchema)),
});

const schemeSummaryRowSchema = z.object({
  scheme: labSchemeIdSchema,
  games: z.number().int().nonnegative(),
  winPct: z.number(),
  netRtg: z.number(),
  bestPrep: labPrepIdSchema.nullable(),
  bestPrepNetRtg: z.number().nullable(),
  worstPrep: labPrepIdSchema.nullable(),
  worstPrepNetRtg: z.number().nullable(),
  dominantCheese: z.boolean(),
});

const leagueStatsSchema = z.object({
  games: z.number().int().nonnegative(),
  avgPointsPerTeam: z.number(),
  avgPossessionsPerTeam: z.number(),
  pace: z.number(),
  offRtg: z.number(),
  efgPct: z.number(),
  tsPct: z.number(),
  threePointRate: z.number(),
  assistRate: z.number(),
  paintShare: z.number(),
  turnoversPerGame: z.number(),
  foulsPerGame: z.number(),
  homeWinRate: z.number(),
  overtimeRate: z.number(),
  avgMargin: z.number(),
});

const fingerprintRowSchema = z.object({
  identity: z.string(),
  games: z.number().int().nonnegative(),
  pace: z.number(),
  threePointRate: z.number(),
  assistRate: z.number(),
  paintShare: z.number(),
  turnoversPer100: z.number(),
  foulsPer100: z.number(),
  efgPct: z.number(),
  topUsageShare: z.number(),
  isolationShare: z.number(),
});

const fingerprintCheckSchema = z.object({
  id: z.string(),
  pass: z.boolean(),
  evaluated: z.boolean(),
  detail: z.string(),
});

const closingSummarySchema = z.object({
  swaps: z.number().int().nonnegative(),
  gamesWithSwap: z.number().int().nonnegative(),
  finalThreeMinuteSwaps: z.number().int().nonnegative(),
  finalThreeMinuteTrailingOrTiedSwaps: z.number().int().nonnegative(),
  flippedWins: z.number().int().nonnegative(),
  flipRate: z.number(),
  outscoredAfterSwap: z.number().int().nonnegative(),
  outscoredRate: z.number(),
  avgPostSwapPointDifferential: z.number(),
  styleCounts: z.record(z.string(), z.number().int().nonnegative()),
});

const leverImpactSchema = z.object({
  timeoutEvents: z.number().int().nonnegative(),
  timeoutGames: z.number().int().nonnegative(),
  timeoutCoolingMeasured: z.number().int().nonnegative(),
  timeoutCooled: z.number().int().nonnegative(),
  timeoutCoolingRate: z.number(),
  timeoutAvgOppPppAfter: z.number(),
  timeoutAvgTimeoutsRemaining: z.number(),
  closing: closingSummarySchema,
  closingByRole: z.object({
    contender: closingSummarySchema,
    balanced: closingSummarySchema,
    tanker: closingSummarySchema,
  }),
  schemePrepClosing: closingSummarySchema,
  challenges: z.object({
    attempts: z.number().int().nonnegative(),
    wins: z.number().int().nonnegative(),
    losses: z.number().int().nonnegative(),
    winRate: z.number(),
    failedTimeoutCost: z.number().int().nonnegative(),
    starFoulTroubleChallenges: z.number().int().nonnegative(),
    lateCloseChallenges: z.number().int().nonnegative(),
    outOfBoundsChallenges: z.number().int().nonnegative(),
    otherFoulChallenges: z.number().int().nonnegative(),
    gamesWithChallenge: z.number().int().nonnegative(),
    avgPostChallengeDiffWon: z.number(),
    avgPostChallengeDiffLost: z.number(),
    avgMarginWhenWon: z.number(),
    avgMarginWhenLost: z.number(),
    winRateWhenWon: z.number(),
    winRateWhenLost: z.number(),
    marginSwing: z.number(),
  }),
});

const seasonTeamRowSchema = z.object({
  teamId: z.string(),
  displayName: z.string(),
  identity: labCoachIdentitySchema,
  scheme: labSchemeIdSchema.nullable(),
  baselineRecord: z.string(),
  schemePrepRecord: z.string(),
  leversRecord: z.string(),
  baselinePointDiff: z.number(),
  schemePrepPointDiff: z.number(),
  leversPointDiff: z.number(),
  leversPace: z.number(),
  leversPrepCounterRate: z.number(),
  leversLineups: z.number(),
  leversTop5MinuteShare: z.number(),
  leversClosingSwaps: z.number().int().nonnegative(),
  leversTimeouts: z.number().int().nonnegative(),
  leversChallenges: z.number().int().nonnegative(),
});

const seasonIdentityRowSchema = z.object({
  identity: labCoachIdentitySchema,
  teams: z.number().int().nonnegative(),
  avgBaselineWins: z.number(),
  avgSchemePrepWins: z.number(),
  avgLeversWins: z.number(),
  avgLeversPace: z.number(),
  avgLeversLineups: z.number(),
  avgLeversTop5MinuteShare: z.number(),
  leversPrepCounterRate: z.number(),
  avgLeversClosingSwaps: z.number(),
  avgLeversTimeouts: z.number(),
  avgLeversChallenges: z.number(),
});

const guardrailMetricSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.number(),
  target: z.number(),
  min: z.number(),
  max: z.number(),
  ok: z.boolean(),
});

const spotlightSchema = z.object({
  label: z.string(),
  seed: z.string(),
  homeTeamId: z.string(),
  awayTeamId: z.string(),
  homeName: z.string(),
  awayName: z.string(),
  homeIdentity: labCoachIdentitySchema,
  awayIdentity: labCoachIdentitySchema,
  homeScheme: labSchemeIdSchema.nullable(),
  awayScheme: labSchemeIdSchema.nullable(),
  homePrep: labPrepIdSchema.nullable(),
  awayPrep: labPrepIdSchema.nullable(),
  baseline: z.object({
    homePoints: z.number().int(),
    awayPoints: z.number().int(),
    overtimePeriods: z.number().int().nonnegative(),
  }),
  schemePrep: z.object({
    homePoints: z.number().int(),
    awayPoints: z.number().int(),
    overtimePeriods: z.number().int().nonnegative(),
  }),
  schemesLevers: z.object({
    homePoints: z.number().int(),
    awayPoints: z.number().int(),
    overtimePeriods: z.number().int().nonnegative(),
  }),
  baselineTrace: z.array(z.string()),
  leversTrace: z.array(z.string()),
});

export const labCoachingExperimentPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal(LAB_COMMAND),
  seed: seedSchema,
  eraId: z.string(),
  dataVersion: z.string(),
  profileVersion: z.string(),
  teamCount: z.number().int().positive(),
  sampleGames: z.number().int().positive(),
  seasonTeams: z.number().int().positive(),
  seasonGamesPerTeam: z.number().int().positive(),
  schemes: z.array(
    z.object({
      id: labSchemeIdSchema,
      name: z.string(),
      tagline: z.string(),
      paceFactor: z.number(),
    }),
  ),
  preps: z.array(
    z.object({
      id: labPrepIdSchema,
      name: z.string(),
      note: z.string(),
    }),
  ),
  leagueSummary: z.object({
    baseline: leagueStatsSchema,
    schemePrep: leagueStatsSchema,
    schemesLevers: leagueStatsSchema,
  }),
  pairedOutcomes: z.object({
    baselineVsSchemePrep: z.object({
      games: z.number().int(),
      sameWinner: z.number().int(),
      winnersFlipped: z.number().int(),
      homeWinsFirst: z.number().int(),
      homeWinsSecond: z.number().int(),
    }),
    baselineVsLevers: z.object({
      games: z.number().int(),
      sameWinner: z.number().int(),
      winnersFlipped: z.number().int(),
      homeWinsFirst: z.number().int(),
      homeWinsSecond: z.number().int(),
    }),
    schemePrepVsLevers: z.object({
      games: z.number().int(),
      sameWinner: z.number().int(),
      winnersFlipped: z.number().int(),
      homeWinsFirst: z.number().int(),
      homeWinsSecond: z.number().int(),
    }),
  }),
  rps: z.object({
    schemePrep: z.object({
      matchups: schemeMatrixSchema,
      vsPrep: schemeMatrixSchema,
      schemes: z.array(schemeSummaryRowSchema),
    }),
    schemesLevers: z.object({
      matchups: schemeMatrixSchema,
      vsPrep: schemeMatrixSchema,
      schemes: z.array(schemeSummaryRowSchema),
    }),
    baselineControl: z.array(
      z.object({
        scheme: labSchemeIdSchema,
        games: z.number().int().nonnegative(),
        winPct: z.number(),
        netRtg: z.number(),
      }),
    ),
    dominantCheese: z.array(z.string()),
  }),
  fingerprint: z.object({
    baseline: fingerprintRowSchema,
    schemes: z.array(fingerprintRowSchema),
    checks: z.array(fingerprintCheckSchema),
  }),
  levers: leverImpactSchema,
  season: z.object({
    teams: z.array(seasonTeamRowSchema),
    identities: z.array(seasonIdentityRowSchema),
  }),
  guardrails: z.object({
    profileTargets: z.record(z.string(), z.number()),
    arms: z.array(
      z.object({
        arm: z.enum(LAB_ARMS),
        metrics: z.array(guardrailMetricSchema),
        violations: z.array(z.string()),
      }),
    ),
  }),
  spotlights: z.array(spotlightSchema),
});

export type LabCoachingExperimentPayload = z.infer<typeof labCoachingExperimentPayloadSchema>;

interface BuildPayloadInput {
  readonly seed: Seed;
  readonly eraId: string;
  readonly dataVersion: string;
  readonly profile: EraSimulationProfile;
  readonly leagueTeamCount: number;
  readonly sampleGames: number;
  readonly seasonTeams: number;
  readonly seasonGames: number;
  readonly baselineSample: readonly LabGameRecord[];
  readonly leagueSummary: {
    readonly baseline: LeagueStatsSummary;
    readonly schemePrep: LeagueStatsSummary;
    readonly schemesLevers: LeagueStatsSummary;
  };
  readonly pairedOutcomes: {
    readonly baselineVsSchemePrep: PairedFlipSummary;
    readonly baselineVsLevers: PairedFlipSummary;
    readonly schemePrepVsLevers: PairedFlipSummary;
  };
  readonly rps: RpsSummary;
  readonly fingerprint: {
    readonly baseline: FingerprintRow;
    readonly schemes: readonly FingerprintRow[];
    readonly checks: readonly FingerprintCheck[];
  };
  readonly levers: LeverImpactSummary;
  readonly season: SeasonSummary;
  readonly guardrails: GuardrailSummary;
  readonly spotlights: readonly SpotlightGame[];
}

function buildPayload(input: BuildPayloadInput): LabCoachingExperimentPayload {
  return labCoachingExperimentPayloadSchema.parse({
    schemaVersion: 1,
    command: LAB_COMMAND,
    seed: input.seed,
    eraId: input.eraId,
    dataVersion: input.dataVersion,
    profileVersion: input.profile.profileVersion,
    teamCount: input.leagueTeamCount,
    sampleGames: input.sampleGames,
    seasonTeams: input.seasonTeams,
    seasonGamesPerTeam: input.seasonGames,
    schemes: LAB_SCHEME_IDS.map((id) => ({
      id,
      name: LAB_SCHEME_LABELS[id],
      tagline: LAB_SCHEME_TAGLINES[id],
      paceFactor: LAB_SCHEME_DEFINITIONS[id].paceFactor,
    })),
    preps: LAB_PREP_IDS.map((id) => ({
      id,
      name: LAB_PREP_LABELS[id],
      note: LAB_PREP_DEFINITIONS[id].note,
    })),
    leagueSummary: input.leagueSummary,
    pairedOutcomes: input.pairedOutcomes,
    rps: input.rps,
    fingerprint: input.fingerprint,
    levers: input.levers,
    season: input.season,
    guardrails: input.guardrails,
    spotlights: input.spotlights.map((spotlight) => ({
      label: spotlight.spec.label,
      seed: spotlight.spec.seed,
      homeTeamId: spotlight.spec.homeTeamId,
      awayTeamId: spotlight.spec.awayTeamId,
      homeName: spotlight.homeName,
      awayName: spotlight.awayName,
      homeIdentity: spotlight.spec.homeIdentity,
      awayIdentity: spotlight.spec.awayIdentity,
      homeScheme: spotlight.spec.homeScheme,
      awayScheme: spotlight.spec.awayScheme,
      homePrep: spotlight.spec.homePrep,
      awayPrep: spotlight.spec.awayPrep,
      baseline: spotlight.baseline,
      schemePrep: spotlight.schemePrep,
      schemesLevers: spotlight.schemesLevers,
      baselineTrace: [...spotlight.baselineTrace],
      leversTrace: [...spotlight.leversTrace],
    })),
  });
}

interface BuildTextInput {
  readonly seed: Seed;
  readonly eraId: string;
  readonly profileVersion: string;
  readonly dataVersion: string;
  readonly sampleGames: number;
  readonly seasonTeams: number;
  readonly seasonGames: number;
  readonly leagueSummary: {
    readonly baseline: LeagueStatsSummary;
    readonly schemePrep: LeagueStatsSummary;
    readonly schemesLevers: LeagueStatsSummary;
  };
  readonly pairedOutcomes: {
    readonly baselineVsSchemePrep: PairedFlipSummary;
    readonly baselineVsLevers: PairedFlipSummary;
    readonly schemePrepVsLevers: PairedFlipSummary;
  };
  readonly rps: RpsSummary;
  readonly fingerprint: {
    readonly baseline: FingerprintRow;
    readonly schemes: readonly FingerprintRow[];
    readonly checks: readonly FingerprintCheck[];
  };
  readonly levers: LeverImpactSummary;
  readonly season: SeasonSummary;
  readonly guardrails: GuardrailSummary;
  readonly spotlights: readonly SpotlightGame[];
  readonly teamCount: number;
  readonly ledger: {
    readonly baselineGames: number;
    readonly schemePrepGames: number;
    readonly leversGames: number;
  };
}

function formatMatrix(
  matrix: SchemeMatrix,
  rowLabels: readonly string[],
  colLabels: readonly string[],
): string[] {
  const width = 15;
  const header = `${''.padEnd(8)} | ${colLabels.map((label) => label.padStart(width)).join(' | ')}`;
  const lines = [header];
  matrix.rows.forEach((row, rowIndex) => {
    const cells = matrix.cells[rowIndex] ?? [];
    const rowText = cells
      .map((cell) =>
        `${fmtPct(cell.winPct, 0).padStart(4)} ${fmtSigned(cell.netRtg, 1)}`.padStart(width),
      )
      .join(' | ');
    lines.push(`${(rowLabels[rowIndex] ?? row).padEnd(8)} | ${rowText}`);
  });
  return lines;
}

function formatMatrixByLabels(
  matrix: SchemeMatrix,
  rowLabels: readonly string[],
  colLabels: readonly string[],
): string[] {
  return formatMatrix(matrix, rowLabels, colLabels);
}

function buildTextReport(input: BuildTextInput): string[] {
  const lines: string[] = [];
  lines.push(
    `Coaching Lab A/B Experiment — ${LAB_COMMAND} · seed ${input.seed} · era ${input.eraId} · profile ${input.profileVersion} · data ${input.dataVersion}`,
  );
  lines.push(
    `Sample: ${String(input.sampleGames)} games/arm × 3 arms (${String(input.ledger.baselineGames + input.ledger.schemePrepGames + input.ledger.leversGames)} total) · Full-season spot check: ${String(input.seasonTeams)} stratified teams × ${String(input.seasonGames)} games/team`,
  );
  lines.push(
    'Method: same teams/seeds/schedule across arms. Baseline = shipped Full Court defaults (no schemes, preps, rotation overlays, effects, or coach hook). Scheme+Prep = scheme/prep compiled into real possession inputs (tactics, hierarchy, pace profile, cloned player tendencies/anchors, rotation, effects hook) + identity rotation. Schemes+Levers adds the coach hook (momentum timeout, dynamic closing five duel, coach challenge). No shipped defaults, UI, or persistence were changed.',
  );
  lines.push('');

  lines.push('SIDE-BY-SIDE LEAGUE SUMMARY (sample games)');
  lines.push(
    '  Arm | Avg pts/team | Pace | ORtg | eFG% | 3PA/FGA | TOV/g | PF/g | Home win% | OT%',
  );
  for (const arm of LAB_ARMS) {
    const summary =
      arm === 'baseline'
        ? input.leagueSummary.baseline
        : arm === 'scheme-prep'
          ? input.leagueSummary.schemePrep
          : input.leagueSummary.schemesLevers;
    lines.push(
      `  ${LAB_ARM_LABELS[arm]} | ${summary.avgPointsPerTeam.toFixed(1)} | ${summary.pace.toFixed(1)} | ${summary.offRtg.toFixed(1)} | ${fmtPct(summary.efgPct)} | ${fmtPct(summary.threePointRate)} | ${summary.turnoversPerGame.toFixed(1)} | ${summary.foulsPerGame.toFixed(1)} | ${fmtPct(summary.homeWinRate)} | ${fmtPct(summary.overtimeRate)}`,
    );
  }
  lines.push(
    `  Paired outcomes: Baseline→Scheme+Prep flipped ${String(input.pairedOutcomes.baselineVsSchemePrep.winnersFlipped)}/${String(input.pairedOutcomes.baselineVsSchemePrep.games)} winners · Baseline→Levers flipped ${String(input.pairedOutcomes.baselineVsLevers.winnersFlipped)}/${String(input.pairedOutcomes.baselineVsLevers.games)} · Scheme+Prep→Levers flipped ${String(input.pairedOutcomes.schemePrepVsLevers.winnersFlipped)}/${String(input.pairedOutcomes.schemePrepVsLevers.games)}`,
  );
  lines.push(
    `  Home win% note: baseline mirrors reuse the same seed and teams (${String(Math.ceil(input.sampleGames / 2))} unique baseline outcomes counted twice), while scheme/prep mirrors diverge; cross-arm home win% deltas are sampling noise unless they repeat across seeds.`,
  );
  lines.push('');

  const schemeOrder = LAB_SCHEME_IDS;
  const schemeLabels = schemeOrder.map((scheme) => LAB_SCHEME_SHORT[scheme]);
  const prepOrder = LAB_PREP_IDS;
  const prepLabels = prepOrder.map((prep) => LAB_PREP_SHORT_LABELS[prep]);
  lines.push(
    'ROCK-PAPER-SCISSORS — legend: PaceSp=Pace-and-Space, Grit=Grit-and-Grind, Helio=Heliocentric, Motion=Motion/Read-and-React, Inside=Inside-Out; BL=Blitz Alpha, SH=Stay Home, PP=Pack Paint, AW=Attack Weak Link. Cells = win% / net rating from row team perspective.',
  );
  lines.push(
    '  Sign guide: rows = own scheme; columns = opponent scheme or OPPONENT prep choice. Positive net = own scheme beats that opponent look; negative net = that opponent look (e.g. Pack Paint) counters the own scheme.',
  );
  lines.push('  Baseline control (no schemes active; roster/schedule assignment only):');
  lines.push(
    `    ${input.rps.baselineControl
      .map(
        (row) =>
          `${LAB_SCHEME_SHORT[row.scheme]} ${fmtPct(row.winPct, 0)} (${fmtSigned(row.netRtg, 1)}, ${String(row.games)} team-g)`,
      )
      .join(' · ')}`,
  );
  for (const [label, key] of [
    ['SCHEME + PREP ONLY', 'schemePrep'],
    ['SCHEMES + IN-GAME LEVERS', 'schemesLevers'],
  ] as const) {
    const arm = input.rps[key];
    lines.push(`  ${label}`);
    lines.push('    Scheme matchup matrix (rows = own scheme, columns = opponent scheme):');
    for (const line of formatMatrixByLabels(arm.matchups, schemeLabels, schemeLabels)) {
      lines.push(`      ${line}`);
    }
    lines.push('    Opponent prep matrix (rows = own scheme, columns = opponent prep):');
    for (const line of formatMatrixByLabels(arm.vsPrep, schemeLabels, prepLabels)) {
      lines.push(`      ${line}`);
    }
    lines.push(
      `    Scheme balance: ${arm.schemes
        .map(
          (row) =>
            `${LAB_SCHEME_SHORT[row.scheme]} ${fmtPct(row.winPct)}/${fmtSigned(row.netRtg, 1)} · best vs opp prep ${row.bestPrep === null ? 'n/a' : LAB_PREP_SHORT_LABELS[row.bestPrep]} (${row.bestPrepNetRtg === null ? 'n/a' : fmtSigned(row.bestPrepNetRtg, 1)}) · worst vs opp prep ${row.worstPrep === null ? 'n/a' : LAB_PREP_SHORT_LABELS[row.worstPrep]} (${row.worstPrepNetRtg === null ? 'n/a' : fmtSigned(row.worstPrepNetRtg, 1)})`,
        )
        .join(' | ')}`,
    );
  }
  lines.push(
    `  Dominant cheese flag: ${input.rps.dominantCheese.length === 0 ? 'none detected (no scheme clears the crush-everything thresholds)' : input.rps.dominantCheese.join('; ')}`,
  );
  lines.push('');

  lines.push(
    'STYLISTIC FINGERPRINT (per scheme identity, combined upgraded arms; baseline reference row)',
  );
  lines.push(
    '  Identity | Team-g | Pace | 3PA/FGA | AST/FGM | Paint share | TOV/100 | PF/100 | eFG% | Top usage% | Iso share%',
  );
  for (const row of [input.fingerprint.baseline, ...input.fingerprint.schemes]) {
    lines.push(
      `  ${row.identity} | ${String(row.games)} | ${row.pace.toFixed(1)} | ${fmtPct(row.threePointRate)} | ${fmtPct(row.assistRate)} | ${fmtPct(row.paintShare)} | ${row.turnoversPer100.toFixed(1)} | ${row.foulsPer100.toFixed(1)} | ${fmtPct(row.efgPct)} | ${fmtPct(row.topUsageShare)} | ${fmtPct(row.isolationShare)}`,
    );
  }
  lines.push('  Differentiation checks:');
  for (const check of input.fingerprint.checks) {
    const verdict = !check.evaluated ? 'INFO' : check.pass ? 'PASS' : 'FAIL';
    lines.push(
      `    [${verdict}] ${check.detail}${check.evaluated ? '' : ' — low-sample, informational only'}`,
    );
  }
  lines.push('');

  lines.push('IN-GAME LEVER IMPACT (Schemes + In-Game Levers vs Scheme + Prep Only)');
  lines.push(
    `  Momentum timeout: ${String(input.levers.timeoutEvents)} calls across ${String(input.levers.timeoutGames)} games · cooled (opponent <= 1.0 PPP over next 5 opponent possessions) ${String(input.levers.timeoutCooled)}/${String(input.levers.timeoutCoolingMeasured)} measured (${fmtPct(input.levers.timeoutCoolingRate)}) · avg opponent PPP after timeout ${input.levers.timeoutAvgOppPppAfter.toFixed(2)} (league ${(input.leagueSummary.schemesLevers.offRtg / 100).toFixed(2)}) · avg timeouts left per team at final ${input.levers.timeoutAvgTimeoutsRemaining.toFixed(1)}`,
  );
  const closing = input.levers.closing;
  lines.push(
    `  Closing lineup duel: ${String(closing.swaps)} actual closing-five swaps in ${String(closing.gamesWithSwap)} games (${String(closing.finalThreeMinuteSwaps)} in final 3:00) · trailing/tied swaps in final 3:00: ${String(closing.finalThreeMinuteTrailingOrTiedSwaps)} · flipped to win: ${String(closing.flippedWins)} (${fmtPct(closing.flipRate)}) · outscored opponent after swap: ${String(closing.outscoredAfterSwap)} (${fmtPct(closing.outscoredRate)}) · avg post-swap swing ${fmtSigned(closing.avgPostSwapPointDifferential, 1)} pts`,
  );
  lines.push(
    `    Style mix: ${
      Object.entries(closing.styleCounts)
        .map(([style, count]) => `${style} ${String(count)}`)
        .join(' · ') || 'none'
    } · Scheme+Prep pregame-closing baseline swaps: ${String(input.levers.schemePrepClosing.swaps)} total / ${String(input.levers.schemePrepClosing.flippedWins)} flipped (${fmtPct(input.levers.schemePrepClosing.flipRate)})`,
  );
  lines.push(
    `    Closing by identity: ${LAB_COACH_IDENTITIES.map((identity) => {
      const row = input.levers.closingByRole[identity];
      return `${identity} ${row.swaps} swaps / ${row.finalThreeMinuteTrailingOrTiedSwaps} trailing final-3:00 · flip ${fmtPct(row.flipRate)} · outscored ${fmtPct(row.outscoredRate)} · avg ${fmtSigned(row.avgPostSwapPointDifferential, 1)} pts`;
    }).join(' | ')}`,
  );
  const challenges = input.levers.challenges;
  lines.push(
    `  Coach's challenge: ${String(challenges.attempts)} attempts in ${String(challenges.gamesWithChallenge)} games · won ${String(challenges.wins)} / lost ${String(challenges.losses)} (${fmtPct(challenges.winRate)}) · failed-challenge timeout cost ${String(challenges.failedTimeoutCost)} · star foul-trouble ${String(challenges.starFoulTroubleChallenges)} · late/close fouls ${String(challenges.lateCloseChallenges)} · out-of-bounds ${String(challenges.outOfBoundsChallenges)} · other fouls ${String(challenges.otherFoulChallenges)}`,
  );
  lines.push(
    `    Challenge win/loss swing: post-call point differential ${fmtSigned(challenges.avgPostChallengeDiffWon, 2)} when won vs ${fmtSigned(challenges.avgPostChallengeDiffLost, 2)} when lost (swing ${fmtSigned(challenges.marginSwing, 2)} pts) · final margin ${fmtSigned(challenges.avgMarginWhenWon, 2)} (${fmtPct(challenges.winRateWhenWon)} win) when won vs ${fmtSigned(challenges.avgMarginWhenLost, 2)} (${fmtPct(challenges.winRateWhenLost)} win) when lost`,
  );
  lines.push('');

  lines.push(
    'SPOTLIGHT GAME TRACE — Baseline vs Schemes + In-Game Levers (clutch: Q4 last 5:00 + OT)',
  );
  if (input.spotlights.length === 0) {
    lines.push('  No close sample game available for spotlight.');
  }
  input.spotlights.forEach((spotlight, index) => {
    const spec = spotlight.spec;
    lines.push(
      `  Game ${String(index + 1)} · ${spotlight.homeName} (${spec.homeIdentity}, ${spec.homeScheme === null ? 'no scheme' : LAB_SCHEME_LABELS[spec.homeScheme]}, ${spec.homePrep === null ? 'no prep' : LAB_PREP_LABELS[spec.homePrep]}) vs ${spotlight.awayName} (${spec.awayIdentity}, ${spec.awayScheme === null ? 'no scheme' : LAB_SCHEME_LABELS[spec.awayScheme]}, ${spec.awayPrep === null ? 'no prep' : LAB_PREP_LABELS[spec.awayPrep]}) · seed ${spec.seed}`,
    );
    lines.push(
      `    Final: Baseline ${String(spotlight.baseline.homePoints)}-${String(spotlight.baseline.awayPoints)}${spotlight.baseline.overtimePeriods > 0 ? ` (${String(spotlight.baseline.overtimePeriods)} OT)` : ''} · Scheme+Prep ${String(spotlight.schemePrep.homePoints)}-${String(spotlight.schemePrep.awayPoints)}${spotlight.schemePrep.overtimePeriods > 0 ? ` (${String(spotlight.schemePrep.overtimePeriods)} OT)` : ''} · Schemes+Levers ${String(spotlight.schemesLevers.homePoints)}-${String(spotlight.schemesLevers.awayPoints)}${spotlight.schemesLevers.overtimePeriods > 0 ? ` (${String(spotlight.schemesLevers.overtimePeriods)} OT)` : ''}`,
    );
    lines.push('    Baseline clutch possessions:');
    lines.push(...spotlight.baselineTrace.map((line) => `      ${line}`));
    lines.push('    Schemes + In-Game Levers clutch possessions:');
    lines.push(...spotlight.leversTrace.map((line) => `      ${line}`));
    lines.push('');
  });

  lines.push(
    `FULL-SEASON SPOT CHECK (${String(input.seasonTeams)} stratified teams, ${String(input.seasonGames)} games/team, complete round-robin; same seeds across arms)`,
  );
  lines.push(
    '  Team | Identity | Scheme | Baseline W-L (diff) | Scheme+Prep W-L (diff) | Schemes+Levers W-L (diff) | Levers pace | Prep counter% | Lineups/g | Top-5 min% | Close swaps | TOs | Challenges',
  );
  for (const row of input.season.teams) {
    lines.push(
      `  ${row.displayName} | ${row.identity} | ${row.scheme === null ? 'n/a' : LAB_SCHEME_LABELS[row.scheme]} | ${row.baselineRecord} (${fmtSigned(row.baselinePointDiff, 0)}) | ${row.schemePrepRecord} (${fmtSigned(row.schemePrepPointDiff, 0)}) | ${row.leversRecord} (${fmtSigned(row.leversPointDiff, 0)}) | ${row.leversPace.toFixed(1)} | ${fmtPct(row.leversPrepCounterRate, 0)} | ${row.leversLineups.toFixed(1)} | ${fmtPct(row.leversTop5MinuteShare)} | ${String(row.leversClosingSwaps)} | ${String(row.leversTimeouts)} | ${String(row.leversChallenges)}`,
    );
  }
  lines.push('  AI coaching identity rollup:');
  lines.push(
    '    Identity | Teams | Avg wins B/SP/L | Levers pace | Lineups/g | Top-5 min% | Prep counter% | Closing swaps | TOs | Challenges',
  );
  for (const row of input.season.identities) {
    lines.push(
      `    ${row.identity} | ${String(row.teams)} | ${row.avgBaselineWins.toFixed(1)}/${row.avgSchemePrepWins.toFixed(1)}/${row.avgLeversWins.toFixed(1)} | ${row.avgLeversPace.toFixed(1)} | ${row.avgLeversLineups.toFixed(1)} | ${fmtPct(row.avgLeversTop5MinuteShare)} | ${fmtPct(row.leversPrepCounterRate, 0)} | ${row.avgLeversClosingSwaps.toFixed(1)} | ${row.avgLeversTimeouts.toFixed(1)} | ${row.avgLeversChallenges.toFixed(1)}`,
    );
  }
  lines.push('');

  lines.push(
    'CALIBRATION GUARDRAIL CHECK (sample league averages vs packaged era profile targets + absolute basketball bounds)',
  );
  const baselineGuard = input.guardrails.arms.find((arm) => arm.arm === 'baseline');
  const baselineOrtg = baselineGuard?.metrics.find((metric) => metric.id === 'offensiveRating');
  const baselineTs = baselineGuard?.metrics.find((metric) => metric.id === 'tsPct');
  if (
    baselineOrtg !== undefined &&
    baselineTs !== undefined &&
    (baselineOrtg.value > baselineOrtg.target * 1.04 || baselineTs.value > baselineTs.target + 0.02)
  ) {
    lines.push(
      `  Baseline drift note: shipped-defaults Baseline runs warm vs profile targets (ORtg ${baselineOrtg.value.toFixed(1)} vs ${baselineOrtg.target.toFixed(1)}, TS% ${fmtPct(baselineTs.value)} vs ${fmtPct(baselineTs.target)}); scheme arms inherit this baseline bias.`,
    );
  }
  if (input.sampleGames < 60) {
    lines.push(
      `  Note: small-sample tolerance padding applied at ${String(input.sampleGames)} games/arm; full tight bounds apply from 60 games/arm.`,
    );
  }
  for (const arm of input.guardrails.arms) {
    lines.push(
      `  ${LAB_ARM_LABELS[arm.arm]}: ${arm.violations.length === 0 ? 'PASS' : `${String(arm.violations.length)} FLAG(S)`}`,
    );
    lines.push(
      `    ${arm.metrics
        .map(
          (metric) =>
            `${metric.label} ${metric.value} [${metric.min}..${metric.max}] ${metric.ok ? 'OK' : 'FLAG'}`,
        )
        .join(' · ')}`,
    );
    for (const violation of arm.violations) {
      lines.push(`    FLAG ${violation}`);
    }
  }
  lines.push('');
  lines.push(
    'Note: this is a temporary headless lab command. It writes no saves, touches no UI, and leaves shipped simulation defaults unchanged; experimental schemes, preps, AI identities, and levers live only in this process.',
  );
  return lines;
}
