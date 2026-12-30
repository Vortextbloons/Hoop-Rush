import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';

/**
 * Headless franchise-prototype contracts. These schemas describe the opt-in
 * experiment suite and its inspectable outputs; they are deliberately separate
 * from the shipped Hot Seat save schema so all-off runs stay bit-for-bit
 * identical to baseline behavior.
 */

export const FRANCHISE_LAB_SYSTEMS = [
  'coaching',
  'livingAi',
  'moraleIdentity',
  'staffMarket',
  'crisisRoster',
  'eraFidelity',
] as const;
export const franchiseLabSystemSchema = z.enum(FRANCHISE_LAB_SYSTEMS);
export type FranchiseLabSystem = z.infer<typeof franchiseLabSystemSchema>;

export const franchiseLabConfigSchema = z.object({
  coaching: z.boolean().default(false),
  livingAi: z.boolean().default(false),
  moraleIdentity: z.boolean().default(false),
  staffMarket: z.boolean().default(false),
  crisisRoster: z.boolean().default(false),
  eraFidelity: z.boolean().default(false),
  eraEvolution: z.boolean().default(false),
});
export type FranchiseLabConfig = z.infer<typeof franchiseLabConfigSchema>;

export const FRANCHISE_LAB_CONFIG_OFF: FranchiseLabConfig = {
  coaching: false,
  livingAi: false,
  moraleIdentity: false,
  staffMarket: false,
  crisisRoster: false,
  eraFidelity: false,
  eraEvolution: false,
};

export function normalizeFranchiseLabConfig(
  partial: Partial<FranchiseLabConfig> = {},
): FranchiseLabConfig {
  return franchiseLabConfigSchema.parse({ ...FRANCHISE_LAB_CONFIG_OFF, ...partial });
}

export function franchiseLabConfigIsAllOff(config: FranchiseLabConfig): boolean {
  return (
    !config.coaching &&
    !config.livingAi &&
    !config.moraleIdentity &&
    !config.staffMarket &&
    !config.crisisRoster &&
    !config.eraFidelity &&
    !config.eraEvolution
  );
}

export function franchiseLabConfigLabels(config: FranchiseLabConfig): string[] {
  const labels: string[] = [];
  if (config.coaching) labels.push('coaching');
  if (config.livingAi) labels.push('livingAi');
  if (config.moraleIdentity) labels.push('moraleIdentity');
  if (config.staffMarket) labels.push('staffMarket');
  if (config.crisisRoster) labels.push('crisisRoster');
  if (config.eraFidelity) labels.push('eraFidelity');
  if (config.eraEvolution) labels.push('eraEvolution');
  return labels;
}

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

export const FRANCHISE_DEMAND_STAGES = [
  'content',
  'grumbling',
  'role-pushback',
  'press-leak',
  'formal-demand',
] as const;
export const franchiseDemandStageSchema = z.enum(FRANCHISE_DEMAND_STAGES);
export type FranchiseDemandStage = z.infer<typeof franchiseDemandStageSchema>;

export const FRANCHISE_HISTORICAL_ARCHETYPES = [
  'ironman-floor-raiser',
  'fiery-alpha',
  'quiet-craft-vet',
  'fragile-high-ceiling',
  'late-blooming-craft',
  'volatile-spark',
  'steady-pro',
] as const;
export const franchiseHistoricalArchetypeSchema = z.enum(FRANCHISE_HISTORICAL_ARCHETYPES);
export type FranchiseHistoricalArchetype = z.infer<typeof franchiseHistoricalArchetypeSchema>;

export const FRANCHISE_GROWTH_CURVES = [
  'early-peak',
  'standard-peak',
  'late-bloom',
  'ageless-plateau',
  'boom-or-bust',
] as const;
export const franchiseGrowthCurveSchema = z.enum(FRANCHISE_GROWTH_CURVES);
export type FranchiseGrowthCurve = z.infer<typeof franchiseGrowthCurveSchema>;

export const franchiseHistoricalIdentityProfileSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  catalogSeasons: z.number().int().nonnegative(),
  workEthicScore: z.number().int().min(0).max(100),
  egoScore: z.number().int().min(0).max(100),
  volatilityScore: z.number().int().min(0).max(100),
  mentorAuraScore: z.number().int().min(0).max(100),
  durabilityScore: z.number().int().min(0).max(100),
  injuryPronenessScore: z.number().int().min(0).max(100),
  clutchPoiseScore: z.number().int().min(0).max(100),
  coachabilityScore: z.number().int().min(0).max(100),
  competitivenessScore: z.number().int().min(0).max(100),
  characterScore: z.number().int().min(0).max(100),
  archetype: franchiseHistoricalArchetypeSchema,
  growthCurve: franchiseGrowthCurveSchema,
  derivationNotes: z.array(z.string().min(1).max(160)).max(8),
});
export type FranchiseHistoricalIdentityProfile = z.infer<
  typeof franchiseHistoricalIdentityProfileSchema
>;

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

export const franchiseLabEventSchema = z.object({
  eventId: z.string().min(1).max(120),
  kind: z.enum([
    'scheme-assigned',
    'scheme-fit-growth',
    'coaching-prep',
    'coaching-timeout',
    'coaching-closing-lineup',
    'coaching-challenge',
    'coaching-identity',
    'living-timeline',
    'living-timeline-pivot',
    'living-star-rest',
    'living-training-focus',
    'living-injury-cover',
    'living-deadline-drama',
    'living-trade',
    'morale-identity',
    'morale-shift',
    'morale-demand',
    'morale-trade-demand',
    'staff-hire',
    'staff-fire',
    'staff-budget',
    'crisis-level',
    'crisis-hardship-signing',
    'crisis-disabled-exception',
    'crisis-load-management',
    'era-reprice',
    'era-style',
    'era-evolution',
  ]),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int(),
  slot: z.number().int().min(0).max(200).nullable(),
  teamId: franchiseIdSchema.nullable(),
  playerId: playerIdSchema.nullable().optional(),
  headline: z.string().min(1).max(180),
  detail: z.string().min(1).max(400),
  importance: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});
export type FranchiseLabEvent = z.infer<typeof franchiseLabEventSchema>;
