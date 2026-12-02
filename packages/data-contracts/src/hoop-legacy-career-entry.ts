import { z } from 'zod';
import {
  contentHashSchema,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  seedSchema,
} from './ids.ts';
import { portraitIdSchema } from './portraits.ts';
import { REQUIRED_RATING_KEYS, simulationRatingsSchema } from './simulation.ts';

export const HOOP_LEGACY_SETUP_RULES_VERSION = 'hoop-legacy-setup-v1';
export const HOOP_LEGACY_ORIGIN_STORIES_VERSION = 'hoop-legacy-origin-stories-v1';
export const HOOP_LEGACY_PRE_DRAFT_RULES_VERSION = 'hoop-legacy-pre-draft-v1';

/**
 * V1.5 Rise builder facts. They describe how a prospect was built (path,
 * starting age, standout tool, breakers) and persist so a reload reproduces the
 * same caps. They are not simulation ratings.
 */
export const HOOP_LEGACY_RISE_BACKGROUNDS = [
  'high-school',
  'college',
  'g-league',
  'euroleague',
] as const;
export const hoopLegacyRiseBackgroundSchema = z.enum(HOOP_LEGACY_RISE_BACKGROUNDS);
export type HoopLegacyRiseBackgroundFacts = z.infer<typeof hoopLegacyRiseBackgroundSchema>;

export const hoopLegacyRiseRatingKeySchema = z.enum(REQUIRED_RATING_KEYS);
export type HoopLegacyRiseRatingKeyFacts = z.infer<typeof hoopLegacyRiseRatingKeySchema>;

/** Per-attribute development caps persisted with a roster or prospect record. */
export const hoopLegacyDevelopmentCapsSchema = simulationRatingsSchema;
export type HoopLegacyDevelopmentCaps = z.infer<typeof hoopLegacyDevelopmentCapsSchema>;

/**
 * Persisted Rise facts. Breakers may stack on the same attribute, so the array
 * length is the only allocation limit; entries are kept in input order so a
 * reload reproduces the exact caps.
 */
export const hoopLegacyRiseProfileFactSchema = z
  .object({
    rulesVersion: z.string().min(1).max(64),
    background: hoopLegacyRiseBackgroundSchema,
    age: z.number().int().min(1).max(99),
    standoutTool: hoopLegacyRiseRatingKeySchema,
    /** One entry per allocation; repeats are legal and raise the same cap. */
    capBreakers: z.array(hoopLegacyRiseRatingKeySchema).max(3),
    developmentCaps: hoopLegacyDevelopmentCapsSchema,
  })
  .strict();
export type HoopLegacyRiseProfileFactFacts = z.infer<typeof hoopLegacyRiseProfileFactSchema>;

/**
 * Persisted Origin Stories starting-breaker facts. A standard story receives
 * three breakers; the exact allocation is kept in input order. The effective
 * caps themselves live in the sibling `developmentCaps` field on the same
 * prospect or roster addition, so they are not stored twice.
 */
export const hoopLegacyOriginStoryProfileFactSchema = z
  .object({
    rulesVersion: z.string().min(1).max(64),
    storyId: z.string().min(1).max(96).nullable(),
    /** One entry per allocation; repeats are legal and raised the same cap. */
    capBreakers: z.array(hoopLegacyRiseRatingKeySchema).max(3),
  })
  .strict();
export type HoopLegacyOriginStoryProfileFactFacts = z.infer<
  typeof hoopLegacyOriginStoryProfileFactSchema
>;

export const hoopLegacyOriginStoryIdSchema = z.enum([
  'small-guard-big-stage',
  'second-look-lockdown-wing',
  'overseas-rim-anchor',
]);
export type HoopLegacyOriginStoryId = z.infer<typeof hoopLegacyOriginStoryIdSchema>;

export const hoopLegacyWorkoutFocusSchema = z.enum([
  'shooting',
  'finishing',
  'playmaking',
  'perimeter-defense',
  'interior-defense',
  'athleticism',
]);
export type HoopLegacyWorkoutFocus = z.infer<typeof hoopLegacyWorkoutFocusSchema>;

export const hoopLegacyInterviewRoleSchema = z.enum([
  'primary-creator',
  'scoring-wing',
  'three-and-d',
  'defensive-anchor',
  'stretch-big',
  'connector',
]);
export type HoopLegacyInterviewRole = z.infer<typeof hoopLegacyInterviewRoleSchema>;

/**
 * V1.5 pre-draft agent priority. The agent uses it to order team fits and to
 * decide which clubs get a close look; teams still make their own draft
 * decisions.
 */
export const HOOP_LEGACY_AGENT_PRIORITIES = [
  'early-minutes',
  'development-support',
  'contention',
] as const;
export const hoopLegacyAgentPrioritySchema = z.enum(HOOP_LEGACY_AGENT_PRIORITIES);
export type HoopLegacyAgentPriorityFacts = z.infer<typeof hoopLegacyAgentPrioritySchema>;

/** One skippable background showcase the prospect can use before the draft. */
export const HOOP_LEGACY_SHOWCASE_CHOICES = [
  'lead-the-second-unit',
  'guard-the-best-perimeter-threat',
  'space-the-floor',
  'protect-the-rim',
  'finish-through-contact',
  'run-the-break',
] as const;
export const hoopLegacyShowcaseChoiceSchema = z.enum(HOOP_LEGACY_SHOWCASE_CHOICES);
export type HoopLegacyShowcaseChoiceFacts = z.infer<typeof hoopLegacyShowcaseChoiceSchema>;

/** What the prospect asked for; an omitted choice or skip uses the path default. */
export const hoopLegacyShowcaseSelectionSchema = z
  .object({
    choiceId: hoopLegacyShowcaseChoiceSchema.optional(),
    skipped: z.boolean().optional(),
  })
  .strict();
export type HoopLegacyShowcaseSelection = z.infer<typeof hoopLegacyShowcaseSelectionSchema>;

export const hoopLegacyPreDraftChoicesSchema = z
  .object({
    workoutFocus: hoopLegacyWorkoutFocusSchema,
    interviewRole: hoopLegacyInterviewRoleSchema,
    /** Omitted by the legacy Rise, Origin Story, and Lab callers. */
    priority: hoopLegacyAgentPrioritySchema.optional(),
    /** Only a Rise prospect selects a background showcase. */
    showcase: hoopLegacyShowcaseSelectionSchema.optional(),
  })
  .strict();
export type HoopLegacyPreDraftChoices = z.infer<typeof hoopLegacyPreDraftChoicesSchema>;

export const hoopLegacyAgentPriorityFactSchema = z
  .object({
    id: hoopLegacyAgentPrioritySchema,
    label: z.string().min(1).max(64),
    note: z.string().min(1).max(240),
  })
  .strict();
export type HoopLegacyAgentPriorityFact = z.infer<typeof hoopLegacyAgentPriorityFactSchema>;

export const hoopLegacyCareerSetupSelectionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('rise') }).strict(),
  z.object({ mode: z.literal('lab') }).strict(),
  z
    .object({
      mode: z.literal('origin-stories'),
      storyId: hoopLegacyOriginStoryIdSchema,
      objectiveIds: z.array(idSchema).max(12).optional(),
    })
    .strict(),
]);
export type HoopLegacyCareerSetupSelection = z.input<typeof hoopLegacyCareerSetupSelectionSchema>;

const hoopLegacyCareerBuildProvenanceSchema = z
  .object({
    source: z.enum(['player-authored', 'origin-story']),
    buildDigest: contentHashSchema,
    portraitId: portraitIdSchema.nullable(),
  })
  .strict();

export const hoopLegacyCareerSetupSchema = z.discriminatedUnion('mode', [
  z
    .object({
      rulesVersion: z.literal(HOOP_LEGACY_SETUP_RULES_VERSION),
      mode: z.literal('rise'),
      universeClassification: z.literal('standard'),
      objectiveIds: z.array(idSchema).max(0),
      buildProvenance: hoopLegacyCareerBuildProvenanceSchema.extend({
        source: z.literal('player-authored'),
      }),
    })
    .strict(),
  z
    .object({
      rulesVersion: z.literal(HOOP_LEGACY_SETUP_RULES_VERSION),
      mode: z.literal('lab'),
      universeClassification: z.literal('custom'),
      objectiveIds: z.array(idSchema).max(0),
      buildProvenance: hoopLegacyCareerBuildProvenanceSchema.extend({
        source: z.literal('player-authored'),
      }),
    })
    .strict(),
  z
    .object({
      rulesVersion: z.literal(HOOP_LEGACY_SETUP_RULES_VERSION),
      originStoriesVersion: z.literal(HOOP_LEGACY_ORIGIN_STORIES_VERSION),
      mode: z.literal('origin-stories'),
      universeClassification: z.enum(['standard', 'custom']),
      story: z.object({ id: hoopLegacyOriginStoryIdSchema, version: z.literal(1) }).strict(),
      objectiveIds: z.array(idSchema).max(12),
      buildProvenance: hoopLegacyCareerBuildProvenanceSchema.extend({
        source: z.literal('origin-story'),
      }),
    })
    .strict(),
]);
export type HoopLegacyCareerSetup = z.infer<typeof hoopLegacyCareerSetupSchema>;

export const hoopLegacyPreDraftRatingEvidenceSchema = z
  .object({
    field: z.enum(REQUIRED_RATING_KEYS),
    value: z.number().int().min(0).max(100),
  })
  .strict();

export const hoopLegacyPreDraftTeamReadSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    roleNeed: z.number().int().min(0).max(40),
    roleFit: z.number().int().min(0).max(100),
    draftAdjustment: z.number().int().min(-2).max(2),
    /** How well the club matches the agent priority, 0–100. */
    priorityFit: z.number().int().min(0).max(100).optional(),
    /** True for the clubs the agent steered a close look toward. */
    closeLook: z.boolean().optional(),
    /** Basketball reason this club fits (or does not fit) the priority. */
    reason: z.string().min(1).max(160).optional(),
  })
  .strict();

/** The resolved showcase: the choice actually run, or the deterministic default. */
export const hoopLegacyShowcaseResultSchema = z
  .object({
    scenarioId: hoopLegacyRiseBackgroundSchema,
    scenarioLabel: z.string().min(1).max(96),
    scenarioNote: z.string().min(1).max(240),
    choiceId: hoopLegacyShowcaseChoiceSchema,
    choiceLabel: z.string().min(1).max(96),
    skipped: z.boolean(),
    score: z.number().int().min(0).max(100),
    evidence: z.array(hoopLegacyPreDraftRatingEvidenceSchema).min(1).max(4),
    note: z.string().min(1).max(240),
  })
  .strict();
export type HoopLegacyShowcaseResult = z.infer<typeof hoopLegacyShowcaseResultSchema>;

export const hoopLegacyPreDraftReportSchema = z
  .object({
    rulesVersion: z.literal(HOOP_LEGACY_PRE_DRAFT_RULES_VERSION),
    assessmentSeed: seedSchema,
    prospectSeed: seedSchema,
    prospectId: playerIdSchema,
    choices: hoopLegacyPreDraftChoicesSchema,
    workout: z
      .object({
        evidence: z.array(hoopLegacyPreDraftRatingEvidenceSchema).min(1).max(4),
        score: z.number().int().min(0).max(100),
      })
      .strict(),
    interview: z
      .object({
        role: hoopLegacyInterviewRoleSchema,
        roleFit: z.number().int().min(0).max(100),
        evidence: z.array(hoopLegacyPreDraftRatingEvidenceSchema).min(1).max(4),
      })
      .strict(),
    scoutingAdjustment: z.number().int().min(-2).max(2),
    teamReads: z.array(hoopLegacyPreDraftTeamReadSchema).max(64),
    /** Present only when the caller chose a V1.5 agent priority. */
    agentPriority: hoopLegacyAgentPriorityFactSchema.optional(),
    /** Present with the priority: the showcase actually run, or its default. */
    showcase: hoopLegacyShowcaseResultSchema.optional(),
  })
  .strict()
  .superRefine((report, context) => {
    if (report.interview.role !== report.choices.interviewRole) {
      context.addIssue({
        code: 'custom',
        path: ['interview', 'role'],
        message: 'the interview role must match the selected role',
      });
    }
    if ((report.agentPriority === undefined) !== (report.showcase === undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['showcase'],
        message: 'agent priority and its showcase are recorded together',
      });
    }
    if (
      report.agentPriority !== undefined &&
      report.choices.priority !== undefined &&
      report.choices.priority !== report.agentPriority.id
    ) {
      context.addIssue({
        code: 'custom',
        path: ['choices', 'priority'],
        message: 'the priority choice must match the recorded agent priority',
      });
    }
    const franchiseIds = new Set<string>();
    for (const read of report.teamReads) {
      if (franchiseIds.has(read.franchiseId)) {
        context.addIssue({
          code: 'custom',
          path: ['teamReads'],
          message: `pre-draft report repeats franchise ${read.franchiseId}`,
        });
      }
      franchiseIds.add(read.franchiseId);
    }
  });
export type HoopLegacyPreDraftReport = z.infer<typeof hoopLegacyPreDraftReportSchema>;
