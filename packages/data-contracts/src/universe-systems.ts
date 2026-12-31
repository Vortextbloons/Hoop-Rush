import { z } from 'zod';
import { franchiseIdSchema } from './ids.ts';

export const FRANCHISE_SCHEMES = [
  'pace-and-space',
  'grit-and-grind',
  'heliocentric',
  'motion-read-react',
  'inside-out',
  'modern',
] as const;
export const franchiseSchemeIdSchema = z.enum(FRANCHISE_SCHEMES);
export type FranchiseSchemeId = z.infer<typeof franchiseSchemeIdSchema>;

export const FRANCHISE_PREPS = [
  'blitz-the-alpha',
  'stay-home-on-shooters',
  'pack-the-paint',
  'attack-weak-link',
] as const;
export const franchisePrepIdSchema = z.enum(FRANCHISE_PREPS);
export type FranchisePrepId = z.infer<typeof franchisePrepIdSchema>;

export const FRANCHISE_TIMELINES = [
  'all-in-contender',
  'playoff-hopeful',
  'stuck-in-the-middle',
  'soft-retool',
  'full-tank',
] as const;
export const franchiseTimelineSchema = z.enum(FRANCHISE_TIMELINES);
export type FranchiseTimeline = z.infer<typeof franchiseTimelineSchema>;

export const FRANCHISE_STAFF_ROLES = [
  'head-coach',
  'assistant-coach',
  'development-coach',
  'performance-staff',
  'scout',
] as const;
export const franchiseStaffRoleSchema = z.enum(FRANCHISE_STAFF_ROLES);
export type FranchiseStaffRole = z.infer<typeof franchiseStaffRoleSchema>;

export const franchiseStaffAttributesSchema = z.object({
  development: z.number().int().min(0).max(100),
  tactics: z.number().int().min(0).max(100),
  crunchIq: z.number().int().min(0).max(100),
  ego: z.number().int().min(0).max(100),
  adaptability: z.number().int().min(0).max(100),
  scouting: z.number().int().min(0).max(100),
  prevention: z.number().int().min(0).max(100),
  recovery: z.number().int().min(0).max(100),
});
export type FranchiseStaffAttributes = z.infer<typeof franchiseStaffAttributesSchema>;

export const franchiseStaffMemberSchema = z.object({
  staffId: z.string().min(1).max(80),
  role: franchiseStaffRoleSchema,
  displayName: z.string().min(1).max(80),
  age: z.number().int().min(28).max(72),
  quality: z.number().int().min(0).max(100),
  salaryDollars: z.number().int().nonnegative(),
  yearsRemaining: z.number().int().min(1).max(5),
  teamId: franchiseIdSchema.nullable(),
  preferredScheme: franchiseSchemeIdSchema.nullable().optional(),
  personality: z.string().min(1).max(40),
  attributes: franchiseStaffAttributesSchema,
});
export type FranchiseStaffMember = z.infer<typeof franchiseStaffMemberSchema>;

export const franchiseStaffBudgetSchema = z.object({
  teamId: franchiseIdSchema,
  seasonYear: z.number().int().min(1900).max(2100),
  budgetDollars: z.number().int().nonnegative(),
  committedDollars: z.number().int().nonnegative(),
});
export type FranchiseStaffBudget = z.infer<typeof franchiseStaffBudgetSchema>;

export const FRANCHISE_CRISIS_LEVELS = ['stable', 'short-handed', 'crisis', 'hardship'] as const;
export const franchiseCrisisLevelSchema = z.enum(FRANCHISE_CRISIS_LEVELS);
export type FranchiseCrisisLevel = z.infer<typeof franchiseCrisisLevelSchema>;

export const franchiseEraSnapshotSchema = z.object({
  seasonYear: z.number().int().min(1900).max(2100),
  salaryCapDollars: z.number().int().nonnegative(),
  taxLineDollars: z.number().int().nonnegative(),
  firstApronDollars: z.number().int().nonnegative(),
  secondApronDollars: z.number().int().nonnegative(),
  maxSalaryDollars: z.number().int().nonnegative(),
  veteranMinimumDollars: z.number().int().nonnegative(),
  capLineSimulationDollars: z.number().int().nonnegative(),
  capGrowthFactorFromOpening: z.number().positive(),
  pace: z.number().positive(),
  threePointRate: z.number().min(0).max(0.6),
  freeThrowAttemptRate: z.number().min(0).max(0.6),
  assistRate: z.number().min(0).max(1),
  offensiveReboundRate: z.number().min(0).max(0.6),
  evolved: z.boolean(),
});
export type FranchiseEraSnapshot = z.infer<typeof franchiseEraSnapshotSchema>;

const snapshotIdSchema = z.string().min(1).max(96);

const staffMemberSlotSchema = z.object({
  'head-coach': franchiseStaffMemberSchema.nullable(),
  'assistant-coach': franchiseStaffMemberSchema.nullable(),
  'development-coach': franchiseStaffMemberSchema.nullable(),
  'performance-staff': franchiseStaffMemberSchema.nullable(),
  scout: franchiseStaffMemberSchema.nullable(),
});

export const universeStaffTeamSnapshotSchema = z.object({
  teamId: snapshotIdSchema,
  budgetDollars: z.number().int().nonnegative(),
  staff: staffMemberSlotSchema,
});
export type UniverseStaffTeamSnapshot = z.infer<typeof universeStaffTeamSnapshotSchema>;

export const universeStaffHireLogEntrySchema = z.object({
  teamId: snapshotIdSchema,
  role: franchiseStaffRoleSchema,
  staffId: snapshotIdSchema,
  displayName: z.string().min(1).max(80),
  salaryDollars: z.number().int().nonnegative(),
  seasonYear: z.number().int().min(1900).max(2200),
  kind: z.enum(['hire', 'fire']),
});
export type UniverseStaffHireLogEntry = z.infer<typeof universeStaffHireLogEntrySchema>;

export const universeStaffSnapshotSchema = z.object({
  version: z.literal(1),
  baseSeasonYear: z.number().int().min(1900).max(2200),
  teams: z.array(universeStaffTeamSnapshotSchema).max(64),
  freeAgents: z.array(franchiseStaffMemberSchema).max(1200),
  takenNames: z.array(z.string().min(1).max(96)).max(4000),
  history: z.array(franchiseStaffBudgetSchema).max(1200),
  hireLog: z.array(universeStaffHireLogEntrySchema).max(500),
  coachCooldowns: z
    .array(
      z.object({
        key: z.string().min(1).max(200),
        untilSeasonYear: z.number().int().min(1900).max(2300),
      }),
    )
    .max(400),
  nextStaffIndex: z.number().int().nonnegative(),
  lastRolledSeasonYear: z.number().int().min(1900).max(2300).nullable(),
});
export type UniverseStaffSnapshot = z.infer<typeof universeStaffSnapshotSchema>;

export const universeCrisisTeamSnapshotSchema = z.object({
  teamId: snapshotIdSchema,
  level: franchiseCrisisLevelSchema,
  sinceSlot: z.number().int().min(0).max(500).nullable(),
  crisisGames: z.number().int().nonnegative(),
  hardshipSignings: z.number().int().nonnegative(),
  disabledExceptionPlayerId: snapshotIdSchema.nullable(),
  disabledExceptionAllowanceDollars: z.number().int().nonnegative(),
  disabledExceptionSeasonYear: z.number().int().min(1900).max(2300).nullable(),
  disabledExceptionUsed: z.boolean(),
  loadManagedGames: z.number().int().nonnegative(),
  crisisEpisodes: z.number().int().nonnegative(),
  coveredKeys: z.array(z.string().min(1).max(1000)).max(400),
  lastSeasonYear: z.number().int().min(1900).max(2300),
});
export type UniverseCrisisTeamSnapshot = z.infer<typeof universeCrisisTeamSnapshotSchema>;

export const universeCrisisSnapshotSchema = z.object({
  version: z.literal(1),
  teams: z.array(universeCrisisTeamSnapshotSchema).max(64),
  takenNames: z.array(z.string().min(1).max(96)).max(5000),
  injuryOwnerByPlayer: z.array(z.tuple([snapshotIdSchema, snapshotIdSchema])).max(500),
  disabledExceptionByPlayer: z
    .array(z.tuple([z.string().min(1).max(200), snapshotIdSchema]))
    .max(300),
  candidatesGenerated: z.number().int().nonnegative(),
  totalHardshipSignings: z.number().int().nonnegative(),
  totalDisabledExceptions: z.number().int().nonnegative(),
  totalLoadManagedGames: z.number().int().nonnegative(),
  totalCrisisEpisodes: z.number().int().nonnegative(),
});
export type UniverseCrisisSnapshot = z.infer<typeof universeCrisisSnapshotSchema>;

export const universeFranchiseSystemsSchema = z.object({
  era: z
    .object({
      repriced: z.boolean().default(false),
    })
    .optional(),
  staff: universeStaffSnapshotSchema.optional(),
  crisis: universeCrisisSnapshotSchema.optional(),
});
export type UniverseFranchiseSystems = z.infer<typeof universeFranchiseSystemsSchema>;
