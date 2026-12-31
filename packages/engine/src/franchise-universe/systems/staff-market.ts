import {
  FRANCHISE_SCHEMES,
  FRANCHISE_STAFF_ROLES,
  type FranchiseSchemeId,
  type FranchiseStaffBudget,
  type FranchiseStaffMember,
  type FranchiseStaffRole,
  type FranchiseTimeline,
  type HotSeatStaffSnapshot,
  type HotSeatState,
  type HotSeatTrainingStaffQuality,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { franchiseSeed, clamp, compareIds, round1 } from './util.ts';
import type { FranchiseEventSink } from './events.ts';

const FIRST_NAMES = [
  'Adrian',
  'Amara',
  'Andre',
  'Avery',
  'Beatrice',
  'Caleb',
  'Camille',
  'Cedric',
  'Dahlia',
  'Darius',
  'Delia',
  'Desmond',
  'Elena',
  'Elias',
  'Fiona',
  'Gideon',
  'Hana',
  'Hector',
  'Imani',
  'Isaiah',
  'Jada',
  'Jalen',
  'June',
  'Kai',
  'Keon',
  'Lana',
  'Leon',
  'Maeve',
  'Malik',
  'Maren',
  'Mateo',
  'Nadia',
  'Nolan',
  'Odette',
  'Omar',
  'Priya',
  'Quinn',
  'Rafael',
  'Reese',
  'Sanaa',
  'Silas',
  'Talia',
  'Tariq',
  'Theo',
  'Uma',
  'Victor',
  'Wren',
  'Xavier',
  'Yara',
  'Zane',
] as const;

const LAST_NAMES = [
  'Alvarez',
  'Baptiste',
  'Barlow',
  'Bellamy',
  'Bennett',
  'Bhatt',
  'Brennan',
  'Calloway',
  'Castellanos',
  'Chen',
  'Clarke',
  'Coleman',
  'Dalton',
  'Dawson',
  'Diallo',
  'Ellison',
  'Emerson',
  'Fairbanks',
  'Fletcher',
  'Fontaine',
  'Gallagher',
  'Grayson',
  'Harlow',
  'Hayes',
  'Ibrahim',
  'Iverson',
  'Jensen',
  'Kendrick',
  'Kowalski',
  'Larkin',
  'Lawson',
  'Lindqvist',
  'Maddox',
  'Mahoney',
  'Mercer',
  'Monroe',
  'Nakamura',
  'Navarro',
  'Okafor',
  'Osei',
  'Palmer',
  'Parker',
  'Quintero',
  'Ramos',
  'Reeves',
  'Rivers',
  'Sato',
  'Sinclair',
  'Sullivan',
  'Vargas',
] as const;

const HEAD_COACH_PERSONALITIES = [
  'championship-or-bust',
  'ego-driven',
  'development-first',
  'mad-scientist',
  'player-friendly',
  'old-school',
  'analytics',
] as const;

const ASSISTANT_PERSONALITIES = [
  'defensive-mind',
  'offensive-architect',
  'player-friendly',
  'details-nerd',
] as const;
const DEVELOPMENT_PERSONALITIES = ['gym-rat', 'skills-teacher', 'mentor', 'tough-love'] as const;
const PERFORMANCE_PERSONALITIES = [
  'prevention-first',
  'recovery-scientist',
  'load-manager',
] as const;
const SCOUT_PERSONALITIES = [
  'film-junkie',
  'numbers-analyst',
  'road-warrior',
  'international-eye',
] as const;

export interface StaffTeamState {
  readonly teamId: string;
  budgetDollars: number;
  staff: Record<FranchiseStaffRole, FranchiseStaffMember | null>;
}

export interface StaffMarketState {
  readonly baseSeasonYear: number;
  readonly teams: Map<string, StaffTeamState>;
  readonly freeAgents: FranchiseStaffMember[];
  readonly takenNames: Set<string>;
  readonly history: FranchiseStaffBudget[];
  readonly hireLog: Array<{
    readonly teamId: string;
    readonly role: FranchiseStaffRole;
    readonly staffId: string;
    readonly displayName: string;
    readonly salaryDollars: number;
    readonly seasonYear: number;
    readonly kind: 'hire' | 'fire';
  }>;
  /** Fired coaches cannot return to the same team until this season year. */
  readonly coachCooldowns: Map<string, number>;
  lastRolledSeasonYear: number | null;
  nextStaffIndex: number;
}

const SALARY_BY_ROLE: Readonly<Record<FranchiseStaffRole, { base: number; span: number }>> = {
  'head-coach': { base: 2_500_000, span: 10_000_000 },
  'assistant-coach': { base: 900_000, span: 3_000_000 },
  'development-coach': { base: 700_000, span: 2_500_000 },
  'performance-staff': { base: 600_000, span: 2_100_000 },
  scout: { base: 450_000, span: 1_450_000 },
};

export const STAFF_ROLE_LABELS: Readonly<Record<FranchiseStaffRole, string>> = {
  'head-coach': 'Head Coach',
  'assistant-coach': 'Assistant Coach',
  'development-coach': 'Player Development',
  'performance-staff': 'Performance Staff',
  scout: 'Scout',
};

function roundToHundredThousands(value: number): number {
  return Math.round(value / 100_000) * 100_000;
}

export function staffSalaryFor(
  role: FranchiseStaffRole,
  quality: number,
  seasonYear: number,
  baseSeasonYear: number,
): number {
  const scale = Math.pow(1.04, Math.max(0, seasonYear - baseSeasonYear));
  const table = SALARY_BY_ROLE[role];
  const q = clamp(quality, 0, 100) / 100;
  return roundToHundredThousands((table.base + table.span * q) * scale);
}

function pickName(rng: ReturnType<typeof createRng>, taken: Set<string>): string {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const first = rng.pick(FIRST_NAMES);
    const last = rng.pick(LAST_NAMES);
    const name = `${first} ${last}`;
    if (!taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  let suffix = 2;
  let name = `Coach ${String(taken.size + suffix)}`;
  while (taken.has(name)) {
    suffix += 1;
    name = `Coach ${String(taken.size + suffix)}`;
  }
  taken.add(name);
  return name;
}

function attributesForRole(
  role: FranchiseStaffRole,
  quality: number,
  rng: ReturnType<typeof createRng>,
): FranchiseStaffMember['attributes'] {
  const jitter = (spread: number): number => rng.nextInt(-spread, spread);
  const q = clamp(quality, 0, 100);
  if (role === 'head-coach') {
    return {
      development: clamp(Math.round(q * 0.58 + jitter(10)), 5, 99),
      tactics: clamp(Math.round(q * 0.8 + jitter(9)), 5, 99),
      crunchIq: clamp(Math.round(q * 0.82 + jitter(10)), 5, 99),
      ego: clamp(Math.round(30 + rng.nextInt(0, 55) + (q > 75 ? 8 : 0)), 5, 99),
      adaptability: clamp(Math.round(q * 0.65 + jitter(12)), 5, 99),
      scouting: clamp(Math.round(q * 0.45 + jitter(10)), 5, 99),
      prevention: clamp(Math.round(q * 0.4 + jitter(10)), 5, 99),
      recovery: clamp(Math.round(q * 0.4 + jitter(10)), 5, 99),
    };
  }
  if (role === 'assistant-coach') {
    return {
      development: clamp(Math.round(q * 0.55 + jitter(12)), 5, 99),
      tactics: clamp(Math.round(q * 0.88 + jitter(8)), 5, 99),
      crunchIq: clamp(Math.round(q * 0.55 + jitter(10)), 5, 99),
      ego: clamp(Math.round(22 + rng.nextInt(0, 35)), 5, 99),
      adaptability: clamp(Math.round(q * 0.7 + jitter(10)), 5, 99),
      scouting: clamp(Math.round(q * 0.55 + jitter(10)), 5, 99),
      prevention: clamp(Math.round(q * 0.3 + jitter(8)), 5, 99),
      recovery: clamp(Math.round(q * 0.3 + jitter(8)), 5, 99),
    };
  }
  if (role === 'development-coach') {
    return {
      development: clamp(Math.round(q * 0.92 + jitter(7)), 5, 99),
      tactics: clamp(Math.round(q * 0.5 + jitter(10)), 5, 99),
      crunchIq: clamp(Math.round(q * 0.35 + jitter(8)), 5, 99),
      ego: clamp(Math.round(18 + rng.nextInt(0, 25)), 5, 99),
      adaptability: clamp(Math.round(q * 0.72 + jitter(10)), 5, 99),
      scouting: clamp(Math.round(q * 0.42 + jitter(10)), 5, 99),
      prevention: clamp(Math.round(q * 0.35 + jitter(8)), 5, 99),
      recovery: clamp(Math.round(q * 0.35 + jitter(8)), 5, 99),
    };
  }
  if (role === 'performance-staff') {
    return {
      development: clamp(Math.round(q * 0.35 + jitter(10)), 5, 99),
      tactics: clamp(Math.round(q * 0.3 + jitter(8)), 5, 99),
      crunchIq: clamp(Math.round(q * 0.3 + jitter(8)), 5, 99),
      ego: clamp(Math.round(18 + rng.nextInt(0, 25)), 5, 99),
      adaptability: clamp(Math.round(q * 0.5 + jitter(10)), 5, 99),
      scouting: clamp(Math.round(q * 0.25 + jitter(8)), 5, 99),
      prevention: clamp(Math.round(q * 0.9 + jitter(8)), 5, 99),
      recovery: clamp(Math.round(q * 0.88 + jitter(9)), 5, 99),
    };
  }
  return {
    development: clamp(Math.round(q * 0.35 + jitter(10)), 5, 99),
    tactics: clamp(Math.round(q * 0.45 + jitter(10)), 5, 99),
    crunchIq: clamp(Math.round(q * 0.35 + jitter(8)), 5, 99),
    ego: clamp(Math.round(20 + rng.nextInt(0, 30)), 5, 99),
    adaptability: clamp(Math.round(q * 0.75 + jitter(10)), 5, 99),
    scouting: clamp(Math.round(q * 0.92 + jitter(8)), 5, 99),
    prevention: clamp(Math.round(q * 0.25 + jitter(8)), 5, 99),
    recovery: clamp(Math.round(q * 0.25 + jitter(8)), 5, 99),
  };
}

function personalityFor(
  role: FranchiseStaffRole,
  attributes: FranchiseStaffMember['attributes'],
  rng: ReturnType<typeof createRng>,
): string {
  if (role === 'head-coach') {
    if (attributes.crunchIq >= 78 && attributes.ego >= 68) return 'championship-or-bust';
    if (attributes.ego >= 72) return 'ego-driven';
    if (attributes.development >= 68) return 'development-first';
    if (attributes.adaptability >= 68) return 'mad-scientist';
    if (attributes.tactics >= 70) return 'analytics';
    return rng.pick(HEAD_COACH_PERSONALITIES);
  }
  if (role === 'assistant-coach') return rng.pick(ASSISTANT_PERSONALITIES);
  if (role === 'development-coach') return rng.pick(DEVELOPMENT_PERSONALITIES);
  if (role === 'performance-staff') return rng.pick(PERFORMANCE_PERSONALITIES);
  return rng.pick(SCOUT_PERSONALITIES);
}

function preferredSchemeFor(
  attributes: FranchiseStaffMember['attributes'],
  rng: ReturnType<typeof createRng>,
): FranchiseSchemeId {
  if (attributes.development >= 70 && attributes.ego < 60)
    return rng.chance(0.65) ? 'modern' : 'motion-read-react';
  if (attributes.tactics >= 74 && attributes.adaptability >= 65)
    return rng.chance(0.5) ? 'pace-and-space' : 'motion-read-react';
  if (attributes.ego >= 68) return rng.chance(0.55) ? 'heliocentric' : 'pace-and-space';
  const index = rng.nextInt(0, FRANCHISE_SCHEMES.length - 1);
  return FRANCHISE_SCHEMES[index] ?? 'pace-and-space';
}

function makeStaffMember(input: {
  readonly role: FranchiseStaffRole;
  readonly quality: number;
  readonly teamId: string | null;
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly runSeed: Seed;
  readonly staffIndex: number;
  readonly takenNames: Set<string>;
}): FranchiseStaffMember {
  const seed = franchiseSeed(
    input.runSeed,
    'staff',
    input.seasonYear,
    input.role,
    input.staffIndex,
  );
  const rng = createRng(seed);
  const quality = clamp(Math.round(input.quality), 25, 96);
  const attributes = attributesForRole(input.role, quality, rng);
  const displayName = pickName(rng, input.takenNames);
  const personality = personalityFor(input.role, attributes, rng);
  const age = input.role === 'head-coach' ? rng.nextInt(38, 66) : rng.nextInt(30, 62);
  return {
    staffId: `staff-${String(input.seasonYear)}-${input.role}-${String(input.staffIndex)}`,
    role: input.role,
    displayName,
    age,
    quality,
    salaryDollars: staffSalaryFor(input.role, quality, input.seasonYear, input.baseSeasonYear),
    yearsRemaining: rng.nextInt(2, 4),
    teamId: input.teamId as FranchiseStaffMember['teamId'],
    ...(input.role === 'head-coach'
      ? { preferredScheme: preferredSchemeFor(attributes, rng) }
      : {}),
    personality,
    attributes,
  };
}

function defaultBudgetForTeam(
  teamId: string,
  seasonYear: number,
  baseSeasonYear: number,
  runSeed: Seed,
  timelineBonus: number,
): number {
  const rng = createRng(franchiseSeed(runSeed, 'staff-budget', teamId));
  const marketBase = 17_000_000 + rng.nextInt(0, 5) * 1_000_000;
  const scale = Math.pow(1.04, Math.max(0, seasonYear - baseSeasonYear));
  return roundToHundredThousands((marketBase + timelineBonus) * scale);
}

function committedDollars(team: StaffTeamState): number {
  return FRANCHISE_STAFF_ROLES.reduce(
    (sum, role) => sum + (team.staff[role]?.salaryDollars ?? 0),
    0,
  );
}

export function staffBudgetFor(status: StaffTeamState, seasonYear: number): FranchiseStaffBudget {
  return {
    teamId: status.teamId as FranchiseStaffBudget['teamId'],
    seasonYear,
    budgetDollars: status.budgetDollars,
    committedDollars: committedDollars(status),
  };
}

export function headCoachFor(
  staffState: StaffMarketState,
  teamId: string,
): FranchiseStaffMember | null {
  return staffState.teams.get(teamId)?.staff['head-coach'] ?? null;
}

export function staffMemberFor(
  staffState: StaffMarketState,
  teamId: string,
  role: FranchiseStaffRole,
): FranchiseStaffMember | null {
  return staffState.teams.get(teamId)?.staff[role] ?? null;
}

export function performanceStaffQualityTier(quality: number): HotSeatTrainingStaffQuality {
  if (quality >= 80) return 'elite';
  if (quality >= 62) return 'advanced';
  if (quality >= 44) return 'standard';
  return 'basic';
}

export function staffPerformanceForTeam(
  staffState: StaffMarketState,
  teamId: string,
): { quality: number; tier: HotSeatTrainingStaffQuality; prevention: number; recovery: number } {
  const performance = staffMemberFor(staffState, teamId, 'performance-staff');
  if (performance === null) {
    return { quality: 50, tier: 'standard', prevention: 50, recovery: 50 };
  }
  return {
    quality: performance.quality,
    tier: performanceStaffQualityTier(performance.quality),
    prevention: performance.attributes.prevention,
    recovery: performance.attributes.recovery,
  };
}

export function staffDevelopmentMultiplier(staffState: StaffMarketState, teamId: string): number {
  const head = headCoachFor(staffState, teamId);
  const development = staffMemberFor(staffState, teamId, 'development-coach');
  const headPart = (head?.attributes.development ?? 50) * 0.3;
  const devPart = (development?.attributes.development ?? 50) * 0.7;
  return 1 + ((headPart + devPart) / 100) * 0.16;
}

export function staffPrepBonus(
  staffState: StaffMarketState,
  teamId: string,
): { prepSkillDelta: number; leverIqDelta: number } {
  const assistant = staffMemberFor(staffState, teamId, 'assistant-coach');
  const scout = staffMemberFor(staffState, teamId, 'scout');
  return {
    prepSkillDelta: Math.round(
      ((assistant?.attributes.tactics ?? 50) - 55) * 0.16 +
        ((scout?.attributes.scouting ?? 50) - 55) * 0.08,
    ),
    leverIqDelta: Math.round(((assistant?.attributes.tactics ?? 50) - 55) * 0.08),
  };
}

export function applyStaffQualityToHealthSettings(
  state: HotSeatState,
  staffState: StaffMarketState,
): void {
  const tier = staffPerformanceForTeam(staffState, state.userTeamId).tier;
  state.healthSettings = {
    injuryFrequency: state.healthSettings?.injuryFrequency ?? 55,
    trainingStaffQuality: tier,
  };
}

export function createStaffMarketState(input: {
  readonly state: HotSeatState;
  readonly runSeed: Seed;
  readonly emit: FranchiseEventSink;
}): StaffMarketState {
  const seasonYear = input.state.seasonYear;
  const baseSeasonYear = input.state.header.startedSeasonYear;
  const takenNames = new Set<string>();
  const teams = new Map<string, StaffTeamState>();
  let staffIndex = 0;
  const rng = createRng(franchiseSeed(input.runSeed, 'staff-initial', seasonYear));
  for (const team of [...input.state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    const budgetDollars = defaultBudgetForTeam(
      team.teamId,
      seasonYear,
      baseSeasonYear,
      input.runSeed,
      0,
    );
    const staff: Record<FranchiseStaffRole, FranchiseStaffMember | null> = {
      'head-coach': null,
      'assistant-coach': null,
      'development-coach': null,
      'performance-staff': null,
      scout: null,
    };
    let remaining = budgetDollars;
    const orderedRoles: FranchiseStaffRole[] = [
      'head-coach',
      'assistant-coach',
      'development-coach',
      'performance-staff',
      'scout',
    ];
    for (const role of orderedRoles) {
      const reserveForRest =
        role === 'head-coach'
          ? 4_500_000
          : role === 'assistant-coach'
            ? 2_800_000
            : role === 'development-coach'
              ? 2_200_000
              : role === 'performance-staff'
                ? 800_000
                : 0;
      const maxAffordable = Math.max(0, remaining - reserveForRest);
      let quality = clamp(Math.round(62 + rng.nextInt(-16, 18)), 30, 94);
      // Fit the initial staff inside the owner's budget.
      while (
        staffIndex < 10_000 &&
        staffSalaryFor(role, quality, seasonYear, baseSeasonYear) > maxAffordable &&
        quality > 28
      ) {
        quality -= 4;
      }
      staffIndex += 1;
      const member = makeStaffMember({
        role,
        quality,
        teamId: team.teamId,
        seasonYear,
        baseSeasonYear,
        runSeed: input.runSeed,
        staffIndex,
        takenNames,
      });
      if (member.salaryDollars > maxAffordable && maxAffordable > 0) {
        const affordableQuality = Math.max(
          20,
          Math.floor(
            ((maxAffordable / Math.pow(1.04, Math.max(0, seasonYear - baseSeasonYear)) -
              SALARY_BY_ROLE[role].base) /
              SALARY_BY_ROLE[role].span) *
              100,
          ),
        );
        staffIndex += 1;
        const cheap = makeStaffMember({
          role,
          quality: affordableQuality,
          teamId: team.teamId,
          seasonYear,
          baseSeasonYear,
          runSeed: input.runSeed,
          staffIndex,
          takenNames,
        });
        staff[role] = cheap;
        remaining -= cheap.salaryDollars;
      } else {
        staff[role] = member;
        remaining -= member.salaryDollars;
      }
    }
    teams.set(team.teamId, { teamId: team.teamId, budgetDollars, staff });
  }
  const freeAgents: FranchiseStaffMember[] = [];
  for (const role of FRANCHISE_STAFF_ROLES) {
    for (let index = 0; index < 6; index += 1) {
      staffIndex += 1;
      const quality = clamp(Math.round(45 + rng.nextInt(0, 48)), 30, 95);
      freeAgents.push(
        makeStaffMember({
          role,
          quality,
          teamId: null,
          seasonYear,
          baseSeasonYear,
          runSeed: input.runSeed,
          staffIndex,
          takenNames,
        }),
      );
    }
  }
  const state: StaffMarketState = {
    baseSeasonYear,
    teams,
    freeAgents,
    takenNames,
    history: [],
    hireLog: [],
    coachCooldowns: new Map(),
    lastRolledSeasonYear: null,
    nextStaffIndex: staffIndex + 1,
  };
  for (const team of input.state.teams) {
    const head = staffMemberFor(state, team.teamId, 'head-coach');
    const perf = staffPerformanceForTeam(state, team.teamId);
    state.history.push(staffBudgetFor(teams.get(team.teamId)!, seasonYear));
    input.emit({
      kind: 'staff-budget',
      teamId: team.teamId,
      headline: `${team.displayName} staff budget $${(teams.get(team.teamId)?.budgetDollars ?? 0 / 1_000_000).toFixed(1)}M`,
      detail: `Head coach ${head?.displayName ?? 'vacant'} (${head?.preferredScheme ?? 'no scheme'}) · ${STAFF_ROLE_LABELS['performance-staff']} tier ${perf.tier} (${String(perf.quality)}).`,
      importance: 1,
    });
  }
  return state;
}

function roleValueForTimeline(
  member: FranchiseStaffMember,
  timeline: FranchiseTimeline,
  seasonYear: number,
  baseSeasonYear: number,
): number {
  const a = member.attributes;
  const salaryPenalty =
    (member.salaryDollars / Math.pow(1.04, Math.max(0, seasonYear - baseSeasonYear)) / 1_000_000) *
    1.2;
  if (member.role === 'head-coach') {
    const timelineWeights: Record<FranchiseTimeline, number> = {
      'all-in-contender':
        a.crunchIq * 0.45 + a.tactics * 0.35 + a.adaptability * 0.1 + a.development * 0.1,
      'playoff-hopeful':
        a.tactics * 0.35 + a.crunchIq * 0.3 + a.development * 0.2 + a.adaptability * 0.15,
      'stuck-in-the-middle':
        a.tactics * 0.35 + a.adaptability * 0.25 + a.development * 0.25 + a.crunchIq * 0.15,
      'soft-retool': a.development * 0.4 + a.adaptability * 0.25 + a.tactics * 0.2 + a.ego * -0.05,
      'full-tank': a.development * 0.45 + a.adaptability * 0.3 + a.tactics * 0.15 + a.ego * -0.1,
    };
    return timelineWeights[timeline] * 0.55 - salaryPenalty;
  }
  if (member.role === 'assistant-coach')
    return (a.tactics * 0.65 + a.development * 0.25 + a.scouting * 0.1) * 0.35 - salaryPenalty;
  if (member.role === 'development-coach')
    return (a.development * 0.8 + a.adaptability * 0.2) * 0.35 - salaryPenalty;
  if (member.role === 'performance-staff')
    return (a.prevention * 0.5 + a.recovery * 0.5) * 0.35 - salaryPenalty;
  return (a.scouting * 0.85 + a.adaptability * 0.15) * 0.3 - salaryPenalty;
}

export interface StaffSeasonRollInput {
  readonly state: HotSeatState;
  readonly staffState: StaffMarketState;
  readonly timelines: ReadonlyMap<string, FranchiseTimeline>;
  readonly winsByTeam: ReadonlyMap<string, { wins: number; losses: number }>;
  readonly emit: FranchiseEventSink;
}

/**
 * End-of-season staff carousel: expire contracts, fire underperforming head
 * coaches, grow budgets with the cap, and let teams bid within their budget.
 */
export function advanceStaffMarket(input: StaffSeasonRollInput): {
  fired: number;
  hired: number;
  expired: number;
} {
  const { state, staffState, emit } = input;
  const nextSeasonYear = state.seasonYear + 1;
  const seasonYear = state.seasonYear;
  const baseSeasonYear = staffState.baseSeasonYear;
  let fired = 0;
  let hired = 0;
  let expired = 0;

  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    const teamState = staffState.teams.get(team.teamId);
    if (teamState === undefined) continue;
    const record = input.winsByTeam.get(team.teamId) ?? { wins: 0, losses: 0 };
    const total = record.wins + record.losses;
    const winPct = total === 0 ? 0.5 : record.wins / total;
    const timeline = input.timelines.get(team.teamId) ?? 'stuck-in-the-middle';
    const head = teamState.staff['head-coach'];
    if (head !== null) {
      const minimumWinPct =
        timeline === 'all-in-contender'
          ? 0.56
          : timeline === 'playoff-hopeful'
            ? 0.46
            : timeline === 'stuck-in-the-middle'
              ? 0.34
              : 0;
      const failed = total >= 20 && winPct < minimumWinPct;
      const contractDone = head.yearsRemaining <= 1 && winPct < minimumWinPct + 0.08;
      if (failed || contractDone) {
        const wasContractExpiry = !failed;
        teamState.staff['head-coach'] = null;
        staffState.freeAgents.push({ ...head, teamId: null });
        if (!wasContractExpiry) {
          staffState.coachCooldowns.set(`${team.teamId}:${head.staffId}`, nextSeasonYear + 2);
        }
        fired += 1;
        if (!wasContractExpiry) expired += 1;
        staffState.hireLog.push({
          teamId: team.teamId,
          role: 'head-coach',
          staffId: head.staffId,
          displayName: head.displayName,
          salaryDollars: head.salaryDollars,
          seasonYear,
          kind: 'fire',
        });
        emit({
          kind: 'staff-fire',
          teamId: team.teamId,
          headline: `${team.displayName} fire ${head.displayName}${wasContractExpiry ? ' (contract not renewed)' : ''}`,
          detail: `${String(record.wins)}-${String(record.losses)} in ${seasonYear}; ${timeline} expectations missed. Owner budget ${'$'}${(teamState.budgetDollars / 1_000_000).toFixed(1)}M.`,
          importance: timeline === 'all-in-contender' ? 3 : 2,
        });
      }
    }
    // Expire assistant/development/performance/scout contracts.
    for (const role of [
      'assistant-coach',
      'development-coach',
      'performance-staff',
      'scout',
    ] as const) {
      const member = teamState.staff[role];
      if (member === null) continue;
      const remaining = member.yearsRemaining - 1;
      if (remaining <= 0) {
        teamState.staff[role] = null;
        staffState.freeAgents.push({ ...member, teamId: null });
        expired += 1;
      } else {
        teamState.staff[role] = { ...member, yearsRemaining: remaining };
      }
    }
    const headNow = teamState.staff['head-coach'];
    if (headNow !== null && headNow.yearsRemaining > 1) {
      teamState.staff['head-coach'] = { ...headNow, yearsRemaining: headNow.yearsRemaining - 1 };
    }
    // Budget grows with the cap.
    teamState.budgetDollars = roundToHundredThousands(teamState.budgetDollars * 1.04);
    // Refresh the free-agent pool each year with fresh faces.
    for (const role of FRANCHISE_STAFF_ROLES) {
      const index = staffState.nextStaffIndex;
      staffState.nextStaffIndex += 1;
      const rng = createRng(
        franchiseSeed(state.runSeed, 'staff-refresh', nextSeasonYear, role, index),
      );
      const quality = clamp(Math.round(40 + rng.nextInt(0, 50)), 28, 95);
      staffState.freeAgents.push(
        makeStaffMember({
          role,
          quality,
          teamId: null,
          seasonYear: nextSeasonYear,
          baseSeasonYear,
          runSeed: state.runSeed,
          staffIndex: index,
          takenNames: staffState.takenNames,
        }),
      );
    }
  }

  // Fill vacancies: teams sorted deterministically; each picks the best value
  // it can afford while reserving a floor for remaining roles.
  for (const team of [...state.teams].sort((left, right) =>
    compareIds(left.teamId, right.teamId),
  )) {
    const teamState = staffState.teams.get(team.teamId);
    if (teamState === undefined) continue;
    const timeline = input.timelines.get(team.teamId) ?? 'stuck-in-the-middle';
    const roles: FranchiseStaffRole[] = [
      'head-coach',
      'assistant-coach',
      'development-coach',
      'performance-staff',
      'scout',
    ];
    for (const role of roles) {
      if (teamState.staff[role] !== null) continue;
      const remainingAfterOthers =
        teamState.budgetDollars -
        FRANCHISE_STAFF_ROLES.reduce(
          (sum, otherRole) =>
            sum + (otherRole === role ? 0 : (teamState.staff[otherRole]?.salaryDollars ?? 0)),
          0,
        );
      const reserveForLater = roles
        .filter((otherRole) => otherRole !== role && teamState.staff[otherRole] === null)
        .reduce(
          (sum, otherRole) =>
            sum +
            SALARY_BY_ROLE[otherRole].base *
              Math.pow(1.04, Math.max(0, nextSeasonYear - baseSeasonYear)),
          0,
        );
      const affordable = Math.max(0, remainingAfterOthers - reserveForLater);
      const candidates = staffState.freeAgents
        .filter(
          (candidate) =>
            candidate.role === role &&
            candidate.salaryDollars <= remainingAfterOthers &&
            !(
              role === 'head-coach' &&
              (staffState.coachCooldowns.get(`${team.teamId}:${candidate.staffId}`) ?? 0) >
                nextSeasonYear
            ),
        )
        .sort(
          (left, right) =>
            roleValueForTimeline(right, timeline, nextSeasonYear, baseSeasonYear) -
              roleValueForTimeline(left, timeline, nextSeasonYear, baseSeasonYear) ||
            left.salaryDollars - right.salaryDollars ||
            compareIds(left.staffId, right.staffId),
        );
      let chosen = candidates[0];
      if (chosen !== undefined && chosen.salaryDollars > affordable && affordable > 0) {
        const affordableCandidate = candidates.find(
          (candidate) => candidate.salaryDollars <= affordable,
        );
        if (affordableCandidate !== undefined) chosen = affordableCandidate;
      }
      if (chosen === undefined) {
        const index = staffState.nextStaffIndex;
        staffState.nextStaffIndex += 1;
        const scale = Math.pow(1.04, Math.max(0, nextSeasonYear - baseSeasonYear));
        const maxSalary = Math.max(400_000, remainingAfterOthers);
        const table = SALARY_BY_ROLE[role];
        const quality = clamp(
          Math.floor(((maxSalary / scale - table.base) / table.span) * 100),
          28,
          80,
        );
        chosen = makeStaffMember({
          role,
          quality,
          teamId: team.teamId,
          seasonYear: nextSeasonYear,
          baseSeasonYear,
          runSeed: state.runSeed,
          staffIndex: index,
          takenNames: staffState.takenNames,
        });
        chosen = {
          ...chosen,
          salaryDollars: Math.min(chosen.salaryDollars, maxSalary),
        };
      } else {
        staffState.freeAgents.splice(
          staffState.freeAgents.findIndex((candidate) => candidate.staffId === chosen!.staffId),
          1,
        );
        chosen = { ...chosen, teamId: team.teamId as FranchiseStaffMember['teamId'] };
      }
      teamState.staff[role] = chosen;
      hired += 1;
      staffState.hireLog.push({
        teamId: team.teamId,
        role,
        staffId: chosen.staffId,
        displayName: chosen.displayName,
        salaryDollars: chosen.salaryDollars,
        seasonYear: state.seasonYear,
        kind: 'hire',
      });
      if (role === 'head-coach') {
        emit({
          kind: 'staff-hire',
          teamId: team.teamId,
          headline: `${team.displayName} hire ${chosen.displayName} as head coach`,
          detail: `${chosen.personality} · preferred ${chosen.preferredScheme ?? 'balanced'} · $${(chosen.salaryDollars / 1_000_000).toFixed(1)}M/yr for ${String(chosen.yearsRemaining)} years · budget $${(teamState.budgetDollars / 1_000_000).toFixed(1)}M.`,
          importance: 2,
        });
      }
    }
    teamState.budgetDollars = Math.max(teamState.budgetDollars, committedDollars(teamState));
    staffState.history.push(staffBudgetFor(teamState, seasonYear));
  }
  applyStaffQualityToHealthSettings(state, staffState);
  return { fired, hired, expired };
}

export function staffBudgetRows(
  state: HotSeatState,
  staffState: StaffMarketState,
): Array<{
  teamId: string;
  teamName: string;
  budgetDollars: number;
  committedDollars: number;
  headCoach: string;
  preferredScheme: string | null;
  personality: string | null;
  performanceTier: string;
  developmentSkill: number;
  crunchIq: number;
}> {
  return [...state.teams]
    .sort((left, right) => compareIds(left.teamId, right.teamId))
    .map((team) => {
      const teamState = staffState.teams.get(team.teamId);
      const head = staffMemberFor(staffState, team.teamId, 'head-coach');
      const perf = staffPerformanceForTeam(staffState, team.teamId);
      return {
        teamId: team.teamId,
        teamName: team.displayName,
        budgetDollars: teamState?.budgetDollars ?? 0,
        committedDollars: teamState === undefined ? 0 : committedDollars(teamState),
        headCoach: head?.displayName ?? 'vacant',
        preferredScheme: head?.preferredScheme ?? null,
        personality: head?.personality ?? null,
        performanceTier: perf.tier,
        developmentSkill: head?.attributes.development ?? 0,
        crunchIq: head?.attributes.crunchIq ?? 0,
      };
    });
}

export function staffSummary(
  state: HotSeatState,
  staffState: StaffMarketState,
): {
  teams: number;
  averageBudget: number;
  averageCommitted: number;
  totalHires: number;
  totalFires: number;
  userHeadCoach: string | null;
  userTrainingTier: string;
  averageDevelopment: number;
  averageCrunchIq: number;
} {
  const rows = staffBudgetRows(state, staffState);
  const avg = (values: number[]): number =>
    values.length === 0 ? 0 : round1(values.reduce((sum, value) => sum + value, 0) / values.length);
  return {
    teams: rows.length,
    averageBudget: avg(rows.map((row) => row.budgetDollars)),
    averageCommitted: avg(rows.map((row) => row.committedDollars)),
    totalHires: staffState.hireLog.filter((entry) => entry.kind === 'hire').length,
    totalFires: staffState.hireLog.filter((entry) => entry.kind === 'fire').length,
    userHeadCoach: headCoachFor(staffState, state.userTeamId)?.displayName ?? null,
    userTrainingTier: staffPerformanceForTeam(staffState, state.userTeamId).tier,
    averageDevelopment: avg(rows.map((row) => row.developmentSkill)),
    averageCrunchIq: avg(rows.map((row) => row.crunchIq)),
  };
}

function emptyStaffRecord(): Record<FranchiseStaffRole, FranchiseStaffMember | null> {
  return {
    'head-coach': null,
    'assistant-coach': null,
    'development-coach': null,
    'performance-staff': null,
    scout: null,
  };
}

export function serializeStaffMarketState(state: StaffMarketState): HotSeatStaffSnapshot {
  return {
    version: 1,
    baseSeasonYear: state.baseSeasonYear,
    teams: [...state.teams.values()]
      .sort((left, right) => compareIds(left.teamId, right.teamId))
      .map((team) => ({
        teamId: team.teamId as HotSeatStaffSnapshot['teams'][number]['teamId'],
        budgetDollars: team.budgetDollars,
        staff: {
          'head-coach': team.staff['head-coach'] ?? null,
          'assistant-coach': team.staff['assistant-coach'] ?? null,
          'development-coach': team.staff['development-coach'] ?? null,
          'performance-staff': team.staff['performance-staff'] ?? null,
          scout: team.staff['scout'] ?? null,
        },
      })),
    freeAgents: boundedStaffFreeAgents(state),
    takenNames: boundedStaffTakenNames(state),
    history: state.history.slice(-300).map((entry) => ({ ...entry })),
    hireLog: state.hireLog.slice(-200).map((entry) => ({
      ...entry,
      teamId: entry.teamId as HotSeatStaffSnapshot['hireLog'][number]['teamId'],
    })),
    coachCooldowns: [...state.coachCooldowns.entries()]
      .sort(([left], [right]) => compareIds(left, right))
      .slice(-400)
      .map(([key, untilSeasonYear]) => ({ key, untilSeasonYear })),
    nextStaffIndex: state.nextStaffIndex,
    lastRolledSeasonYear: state.lastRolledSeasonYear,
  };
}

function boundedStaffFreeAgents(state: StaffMarketState): FranchiseStaffMember[] {
  if (state.freeAgents.length <= 600) return state.freeAgents.map((member) => ({ ...member }));
  return FRANCHISE_STAFF_ROLES.flatMap((role) =>
    state.freeAgents
      .filter((member) => member.role === role)
      .sort(
        (left, right) => right.quality - left.quality || compareIds(left.staffId, right.staffId),
      )
      .slice(0, 80)
      .map((member) => ({ ...member })),
  );
}

function boundedStaffTakenNames(state: StaffMarketState): string[] {
  if (state.takenNames.size <= 4000) return [...state.takenNames].sort();
  const names = new Set<string>();
  for (const team of state.teams.values()) {
    for (const role of FRANCHISE_STAFF_ROLES) {
      const member = team.staff[role];
      if (member !== null && member !== undefined) names.add(member.displayName);
    }
  }
  for (const member of state.freeAgents.slice(-600)) names.add(member.displayName);
  for (const entry of state.hireLog.slice(-200)) names.add(entry.displayName);
  return [...names].sort();
}

export function hydrateStaffMarketState(snapshot: HotSeatStaffSnapshot): StaffMarketState {
  const teams = new Map<string, StaffTeamState>();
  for (const team of snapshot.teams) {
    const staff = emptyStaffRecord();
    staff['head-coach'] = team.staff['head-coach'] ?? null;
    staff['assistant-coach'] = team.staff['assistant-coach'] ?? null;
    staff['development-coach'] = team.staff['development-coach'] ?? null;
    staff['performance-staff'] = team.staff['performance-staff'] ?? null;
    staff.scout = team.staff.scout ?? null;
    teams.set(team.teamId, {
      teamId: team.teamId,
      budgetDollars: team.budgetDollars,
      staff,
    });
  }
  return {
    baseSeasonYear: snapshot.baseSeasonYear,
    teams,
    freeAgents: snapshot.freeAgents.map((member) => ({ ...member })),
    takenNames: new Set(snapshot.takenNames),
    history: snapshot.history.map((entry) => ({ ...entry })),
    hireLog: snapshot.hireLog.map((entry) => ({ ...entry })),
    coachCooldowns: new Map(
      snapshot.coachCooldowns.map((entry) => [entry.key, entry.untilSeasonYear]),
    ),
    lastRolledSeasonYear: snapshot.lastRolledSeasonYear,
    nextStaffIndex: snapshot.nextStaffIndex,
  };
}

/** Effective training-staff tier for a team from the persisted staff snapshot. */
export function hotSeatStaffQualityForTeam(
  state: Pick<HotSeatState, 'franchiseSystems'>,
  teamId: string,
): HotSeatTrainingStaffQuality | null {
  const snapshot = state.franchiseSystems?.staff;
  if (snapshot === undefined) return null;
  const team = snapshot.teams.find((entry) => entry.teamId === teamId);
  const performance = team?.staff['performance-staff'] ?? null;
  return performance === null ? 'standard' : performanceStaffQualityTier(performance.quality);
}
