import { z } from 'zod';
import { addIssue } from './validation-issue.ts';

const nullableId = z.string().min(1).max(64).nullable();
const nullableName = z.string().min(1).max(96).nullable();
const nonnegativeInt = z.number().int().nonnegative();

export const STORY_SPARK_KINDS = [
  'triple-double',
  'empty-stats',
  'monster-night',
  'revenge-game',
  'bench-heater',
  'slump',
  'minutes-drama',
  'timeline-divergence',
  'chaos-deck',
] as const;
export const storySparkKindSchema = z.enum(STORY_SPARK_KINDS);
export type StorySparkKind = z.infer<typeof storySparkKindSchema>;

export const storySparkFactValueSchema = z.union([
  z.number(),
  z.string().min(1).max(256),
  z.boolean(),
]);
export type StorySparkFactValue = z.infer<typeof storySparkFactValueSchema>;

/**
 * One compact, factual drama event extracted from simmed games.
 * `facts` carries only flat values already present in the sim record
 * (plus, for chaos-deck sparks, an explicitly labelled flavor hook);
 * downstream writers must not invent numbers beyond them.
 */
export const storySparkSchema = z
  .object({
    schemaVersion: z.literal(1),
    sparkId: z.string().min(1).max(128),
    kind: storySparkKindSchema,
    dramaScore: z.number().int().min(0).max(100),
    title: z.string().min(1).max(160),
    summary: z.string().min(1).max(320),
    playerId: nullableId,
    playerName: nullableName,
    teamId: nullableId,
    teamName: nullableName,
    opponentTeamId: nullableId,
    opponentTeamName: nullableName,
    gameIds: z.array(z.string().min(1).max(80)).min(1).max(12),
    slotRange: z
      .object({
        first: nonnegativeInt,
        last: nonnegativeInt,
      })
      .nullable(),
    facts: z.record(z.string().min(1).max(48), storySparkFactValueSchema),
  })
  .superRefine((spark, context) => {
    if (spark.slotRange !== null && spark.slotRange.first > spark.slotRange.last) {
      addIssue(context, ['slotRange', 'last'], 'slotRange.last must be >= slotRange.first');
    }
    if (spark.playerId === null && spark.teamId === null) {
      addIssue(context, ['teamId'], 'a spark needs a player or a team subject');
    }
  });
export type StorySpark = z.infer<typeof storySparkSchema>;

export const storySparkReportSchema = z.object({
  schemaVersion: z.literal(1),
  scenarioId: z.string().min(1).max(64).nullable(),
  seasonKey: z.string().min(1).max(16).nullable(),
  eraId: z.string().min(1).max(64).nullable(),
  runSeed: z.string().min(1).max(64).nullable(),
  gamesScanned: nonnegativeInt,
  slotsScanned: nonnegativeInt,
  sparks: z.array(storySparkSchema).max(5),
});
export type StorySparkReport = z.infer<typeof storySparkReportSchema>;

export const WIRE_ERAS = ['modern', 'classic'] as const;
export const wireEraSchema = z.enum(WIRE_ERAS);
export type WireEra = z.infer<typeof wireEraSchema>;

export const WIRE_PERSONAS = [
  'insider',
  'hot-take',
  'stat-nerd',
  'petty-fan',
  'player-quote',
  'captain-obvious',
] as const;
export const wirePersonaSchema = z.enum(WIRE_PERSONAS);
export type WirePersona = z.infer<typeof wirePersonaSchema>;

export const wireFeedPostSchema = z.object({
  persona: wirePersonaSchema,
  era: wireEraSchema,
  sparkId: z.string().min(1).max(128).nullable(),
  playerName: nullableName,
  teamName: nullableName,
  headline: z.string().min(1).max(160),
  body: z.string().min(1).max(360),
});
export type WireFeedPost = z.infer<typeof wireFeedPostSchema>;

export const wireFeedSchema = z.object({
  schemaVersion: z.literal(1),
  era: wireEraSchema,
  source: z.enum(['ai', 'template', 'mixed']),
  model: z.string().min(1).max(96).nullable(),
  posts: z.array(wireFeedPostSchema).min(1).max(12),
});
export type WireFeed = z.infer<typeof wireFeedSchema>;

export const wireAiFeedResponseSchema = z.object({
  posts: z
    .array(
      z.object({
        persona: wirePersonaSchema,
        sparkId: z.string().min(1).max(128).nullable(),
        playerName: nullableName,
        teamName: nullableName,
        headline: z.string().min(1).max(160),
        body: z.string().min(1).max(360),
      }),
    )
    .min(1)
    .max(12),
});
export type WireAiFeedResponse = z.infer<typeof wireAiFeedResponseSchema>;
