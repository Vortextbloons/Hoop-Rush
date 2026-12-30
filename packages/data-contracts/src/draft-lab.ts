import { z } from 'zod';
import { franchiseIdSchema } from './ids.ts';
import { positionSchema, type Position } from './positions.ts';

const playablePositionsSchema = z
  .array(positionSchema)
  .min(1)
  .max(5)
  .transform((values): Position[] => [...new Set(values)].sort());

export const DRAFT_LAB_VERSION = 'draft-lab-v1' as const;

export const scoutingLevelSchema = z.enum(['unscouted', 'basic', 'full-workout']);
export type ScoutingLevel = z.infer<typeof scoutingLevelSchema>;

export const gmPersonalitySchema = z.enum(['win-now', 'youth-movement', 'balanced', 'chaos']);
export type GmPersonality = z.infer<typeof gmPersonalitySchema>;

export const pickProtectionSchema = z.enum(['unprotected', 'top-3', 'lottery']);
export type PickProtection = z.infer<typeof pickProtectionSchema>;

export const skillGradeSchema = z.enum([
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D',
  'F',
]);
export type SkillGrade = z.infer<typeof skillGradeSchema>;

export const prospectSkillRatingsSchema = z.object({
  shooting: z.number().int().min(0).max(100),
  creation: z.number().int().min(0).max(100),
  defense: z.number().int().min(0).max(100),
  rebounding: z.number().int().min(0).max(100),
  athleticism: z.number().int().min(0).max(100),
});
export type ProspectSkillRatings = z.infer<typeof prospectSkillRatingsSchema>;

export const draftProspectSchema = z
  .object({
    prospectId: z.string().min(1).max(64),
    displayName: z.string().min(1).max(96),
    primaryPosition: positionSchema,
    playablePositions: playablePositionsSchema,
    age: z.number().int().min(18).max(30),
    trueOverall: z.number().int().min(40).max(99),
    trueFloorOverall: z.number().int().min(40).max(99),
    trueCeilingOverall: z.number().int().min(40).max(99),
    skills: prospectSkillRatingsSchema,
    compArchetype: z.string().min(1).max(48),
  })
  .superRefine((prospect, ctx) => {
    if (prospect.trueFloorOverall > prospect.trueOverall) {
      ctx.addIssue({
        code: 'custom',
        message: 'trueFloorOverall must be <= trueOverall',
        path: ['trueFloorOverall'],
      });
    }
    if (prospect.trueOverall > prospect.trueCeilingOverall) {
      ctx.addIssue({
        code: 'custom',
        message: 'trueOverall must be <= trueCeilingOverall',
        path: ['trueCeilingOverall'],
      });
    }
  });
export type DraftProspect = z.infer<typeof draftProspectSchema>;

export const scoutedProspectSchema = z
  .object({
    prospectId: z.string().min(1).max(64),
    displayName: z.string().min(1).max(96),
    primaryPosition: positionSchema,
    playablePositions: playablePositionsSchema,
    age: z.number().int().min(18).max(30),
    scoutingLevel: scoutingLevelSchema,
    scoutedOverall: z.number().int().min(40).max(99),
    floorOverall: z.number().int().min(40).max(99),
    ceilingOverall: z.number().int().min(40).max(99),
    scoutedSkills: prospectSkillRatingsSchema,
    skillTiers: z.object({
      shooting: skillGradeSchema,
      creation: skillGradeSchema,
      defense: skillGradeSchema,
      rebounding: skillGradeSchema,
      athleticism: skillGradeSchema,
    }),
    compArchetype: z.string().min(1).max(48),
    blurb: z.string().min(1).max(280),
  })
  .superRefine((prospect, ctx) => {
    if (prospect.floorOverall > prospect.scoutedOverall) {
      ctx.addIssue({
        code: 'custom',
        message: 'floorOverall must be <= scoutedOverall',
        path: ['floorOverall'],
      });
    }
    if (prospect.scoutedOverall > prospect.ceilingOverall) {
      ctx.addIssue({
        code: 'custom',
        message: 'scoutedOverall must be <= ceilingOverall',
        path: ['ceilingOverall'],
      });
    }
  });
export type ScoutedProspect = z.infer<typeof scoutedProspectSchema>;

export const lotteryEntrySchema = z.object({
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  preLotterySlot: z.number().int().min(1).max(14),
  wins: z.number().int().min(0).max(82),
});
export type LotteryEntry = z.infer<typeof lotteryEntrySchema>;

export const draftPickObligationSchema = z.object({
  pickId: z.string().min(1).max(64),
  originalTeamId: franchiseIdSchema,
  currentHolderTeamId: franchiseIdSchema,
  currentHolderDisplayName: z.string().min(1).max(64).nullable().optional(),
  protection: pickProtectionSchema,
  swapCounterpartyTeamId: franchiseIdSchema.nullable().optional(),
});
export type DraftPickObligation = z.infer<typeof draftPickObligationSchema>;

export const lotteryRevealEntrySchema = z.object({
  finalPick: z.number().int().min(1).max(14),
  preLotterySlot: z.number().int().min(1).max(14),
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  oddsPct: z.number().min(0).max(100),
  // preLotterySlot - finalPick: positive means the team jumped up the board.
  movement: z.number().int(),
});
export type LotteryRevealEntry = z.infer<typeof lotteryRevealEntrySchema>;

export const pickConveyanceOutcomeSchema = z.enum([
  'conveyed',
  'protected-retained',
  'swapped',
  'swap-declined',
]);
export type PickConveyanceOutcome = z.infer<typeof pickConveyanceOutcomeSchema>;

export const pickConveyanceSchema = z.object({
  pickId: z.string().min(1).max(64),
  finalPick: z.number().int().min(1).max(14),
  originalTeamId: franchiseIdSchema,
  holderTeamId: franchiseIdSchema,
  outcome: pickConveyanceOutcomeSchema,
  note: z.string().min(1).max(320),
});
export type PickConveyance = z.infer<typeof pickConveyanceSchema>;

export const resolvedLotteryPickSchema = z.object({
  finalPick: z.number().int().min(1).max(14),
  originalTeamId: franchiseIdSchema,
  ownerTeamId: franchiseIdSchema,
});
export type ResolvedLotteryPick = z.infer<typeof resolvedLotteryPickSchema>;

export const draftLotteryResultSchema = z.object({
  reveal: z.array(lotteryRevealEntrySchema).length(14),
  conveyances: z.array(pickConveyanceSchema),
  resolvedPicks: z.array(resolvedLotteryPickSchema).length(14),
});
export type DraftLotteryResult = z.infer<typeof draftLotteryResultSchema>;

export const draftTeamSchema = z.object({
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  gmPersonality: gmPersonalitySchema,
  rosterPositions: z.array(positionSchema).max(20),
  hasFranchiseCenter: z.boolean(),
});
export type DraftTeam = z.infer<typeof draftTeamSchema>;

export const draftOrderSlotSchema = z.object({
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  teamId: franchiseIdSchema,
});
export type DraftOrderSlot = z.infer<typeof draftOrderSlotSchema>;

export const autoDraftPickSchema = z.object({
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  teamId: franchiseIdSchema,
  displayName: z.string().min(1).max(64),
  gmPersonality: gmPersonalitySchema,
  prospectId: z.string().min(1).max(64),
  prospectName: z.string().min(1).max(96),
  primaryPosition: positionSchema,
  age: z.number().int().min(18).max(30),
  scoutedOverall: z.number().int().min(40).max(99),
  floorOverall: z.number().int().min(40).max(99),
  ceilingOverall: z.number().int().min(40).max(99),
  score: z.number(),
  scoreComponents: z.object({
    bestPlayerAvailable: z.number(),
    positionalNeed: z.number(),
    personality: z.number(),
    centerAdjustment: z.number(),
  }),
  reasoning: z.string().min(1).max(320),
});
export type AutoDraftPick = z.infer<typeof autoDraftPickSchema>;

export const draftNightGradingEntrySchema = z.object({
  pickNumber: z.number().int().min(1).max(60),
  teamId: franchiseIdSchema,
  prospectId: z.string().min(1).max(64),
  displayName: z.string().min(1).max(96),
  trueRank: z.number().int().min(1),
  // Positive magnitude within its list: for reaches trueRank - pickNumber,
  // for steals pickNumber - trueRank.
  delta: z.number().int(),
});
export type DraftNightGradingEntry = z.infer<typeof draftNightGradingEntrySchema>;

export const draftNightResultSchema = z.object({
  version: z.literal(DRAFT_LAB_VERSION),
  seed: z.string().min(1).max(128),
  scoutingLevel: scoutingLevelSchema,
  lottery: draftLotteryResultSchema,
  scoutedBoard: z.array(scoutedProspectSchema),
  draftPicks: z.array(autoDraftPickSchema),
  grading: z.object({
    reaches: z.array(draftNightGradingEntrySchema),
    steals: z.array(draftNightGradingEntrySchema),
  }),
});
export type DraftNightResult = z.infer<typeof draftNightResultSchema>;

export const draftNightInputSchema = z
  .object({
    seed: z.string().min(1).max(128),
    scoutingLevel: scoutingLevelSchema,
    lotteryEntries: z.array(lotteryEntrySchema).length(14),
    pickObligations: z.array(draftPickObligationSchema),
    playoffTeamIds: z.array(franchiseIdSchema).length(16),
    teams: z.array(draftTeamSchema).min(30),
    prospects: z.array(draftProspectSchema).min(60),
  })
  .superRefine((input, ctx) => {
    const slots = new Set<number>();
    const lotteryTeams = new Set<string>();
    for (const entry of input.lotteryEntries) {
      slots.add(entry.preLotterySlot);
      if (lotteryTeams.has(entry.teamId)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate lottery team ${entry.teamId}`,
          path: ['lotteryEntries'],
        });
      }
      lotteryTeams.add(entry.teamId);
    }
    if (slots.size !== 14) {
      ctx.addIssue({
        code: 'custom',
        message: 'lotteryEntries preLotterySlot values must be a permutation of 1..14',
        path: ['lotteryEntries'],
      });
    }
    const playoffTeams = new Set<string>();
    for (const teamId of input.playoffTeamIds) {
      if (playoffTeams.has(teamId)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate playoff team ${teamId}`,
          path: ['playoffTeamIds'],
        });
      }
      playoffTeams.add(teamId);
      if (lotteryTeams.has(teamId)) {
        ctx.addIssue({
          code: 'custom',
          message: `playoff team ${teamId} is also a lottery team`,
          path: ['playoffTeamIds'],
        });
      }
    }
    const prospectIds = new Set<string>();
    for (const prospect of input.prospects) {
      if (prospectIds.has(prospect.prospectId)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate prospect ${prospect.prospectId}`,
          path: ['prospects'],
        });
      }
      prospectIds.add(prospect.prospectId);
    }
  });
export type DraftNightInput = z.infer<typeof draftNightInputSchema>;
