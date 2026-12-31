import { z } from 'zod';
import { addIssue } from './validation-issue.ts';export const FULL_COURT_MAX_COACHING_RULES = 8;
export const FULL_COURT_MAX_NAMED_UNITS = 6;
export const FULL_COURT_UNIT_MINUTE_BUDGET = 12;
export const FULL_COURT_MINUTE_TOTAL = 240;
export const FULL_COURT_MIN_ROTATION_PLAYERS = 5;
export const FULL_COURT_MAX_ROTATION_PLAYERS = 12;
export const FULL_COURT_MAX_PLAYER_MINUTES = 48;
export const FULL_COURT_REGULATION_SECONDS = FULL_COURT_MAX_PLAYER_MINUTES * 60;
export const FULL_COURT_REGULATION_TEAM_SECONDS = FULL_COURT_MINUTE_TOTAL * 60;
export const FULL_COURT_MAX_RULE_SCORE_MARGIN = 40;
export const FULL_COURT_MAX_RULE_ID_LENGTH = 32;
export const FULL_COURT_MAX_RULE_FOUL_LIMIT = 5;

const playerRefSchema = z.string().min(1).max(64);

export const fullCourtTacticsSchema = z.object({
  pace: z.enum(['slow', 'balanced', 'fast']),
  offense: z.enum(['balanced', 'perimeter', 'interior', 'ball-movement']),
  defense: z.enum(['balanced', 'pressure', 'protect-paint']),
  ballMovement: z.literal(true).optional(),
});
export type FullCourtTactics = z.infer<typeof fullCourtTacticsSchema>;

export const FULL_COURT_DEFAULT_TACTICS: FullCourtTactics = fullCourtTacticsSchema.parse({
  pace: 'balanced',
  offense: 'balanced',
  defense: 'balanced',
});

function hasDuplicates(ids: readonly string[]): boolean {
  return new Set(ids).size !== ids.length;
}const fullCourtClosingLineupRuleSchema = z.object({
  ruleId: z.string().trim().min(1).max(FULL_COURT_MAX_RULE_ID_LENGTH),
  kind: z.literal('closing-lineup'),
  secondsRemainingMax: z.number().int().min(0).max(FULL_COURT_REGULATION_SECONDS),
  scoreMarginMax: z.number().int().min(0).max(FULL_COURT_MAX_RULE_SCORE_MARGIN),
  lineup: z.array(playerRefSchema).length(FULL_COURT_MIN_ROTATION_PLAYERS),
});

const fullCourtFoulTroubleRuleSchema = z.object({
  ruleId: z.string().trim().min(1).max(FULL_COURT_MAX_RULE_ID_LENGTH),
  kind: z.literal('foul-trouble'),
  playerId: playerRefSchema,
  foulLimit: z.number().int().min(1).max(FULL_COURT_MAX_RULE_FOUL_LIMIT),
  replacementPlayerId: playerRefSchema.optional(),
});

export const fullCourtCoachingRuleSchema = z.discriminatedUnion('kind', [
  fullCourtClosingLineupRuleSchema,
  fullCourtFoulTroubleRuleSchema,
]);
export type FullCourtCoachingRule = z.infer<typeof fullCourtCoachingRuleSchema>;export const fullCourtCoachingRulesSchema = z
  .array(fullCourtCoachingRuleSchema)
  .max(FULL_COURT_MAX_COACHING_RULES)
  .superRefine((rules, context) => {
    const ids = new Set<string>();
    rules.forEach((rule, index) => {
      if (ids.has(rule.ruleId)) {
        addIssue(context, [index, 'ruleId'], 'rule ids must be unique');
      }
      ids.add(rule.ruleId);
      if (rule.kind === 'closing-lineup' && hasDuplicates(rule.lineup)) {
        addIssue(context, [index, 'lineup'], 'rule lineups must be unique');
      }
      if (
        rule.kind === 'foul-trouble' &&
        rule.replacementPlayerId !== undefined &&
        rule.replacementPlayerId === rule.playerId
      ) {
        addIssue(
          context,
          [index, 'replacementPlayerId'],
          'a foul-trouble replacement must differ from the player',
        );
      }
    });
  });export const fullCourtOffensiveHierarchySchema = z
  .object({
    primaryPlayerId: playerRefSchema.optional(),
    secondaryPlayerId: playerRefSchema.optional(),
    floorGeneralPlayerId: playerRefSchema.optional(),
    passingReads: z.record(playerRefSchema, z.array(playerRefSchema).min(1).max(2)).optional(),
    unitRoles: z
      .array(
        z.object({
          playerIds: z.array(playerRefSchema).length(FULL_COURT_MIN_ROTATION_PLAYERS),
          primaryPlayerId: playerRefSchema.optional(),
          floorGeneralPlayerId: playerRefSchema.optional(),
        }),
      )
      .max(FULL_COURT_MAX_NAMED_UNITS)
      .optional(),
  })
  .superRefine((hierarchy, context) => {
    if (
      hierarchy.primaryPlayerId !== undefined &&
      hierarchy.primaryPlayerId === hierarchy.secondaryPlayerId
    ) {
      addIssue(
        context,
        ['secondaryPlayerId'],
        'choose different primary and second scoring options',
      );
    }
    for (const [handler, targets] of Object.entries(hierarchy.passingReads ?? {})) {
      if (targets.includes(handler) || new Set(targets).size !== targets.length) {
        addIssue(context, ['passingReads', handler], 'Choose distinct teammates.');
      }
    }
    const units = new Set<string>();
    for (const unit of hierarchy.unitRoles ?? []) {
      const key = JSON.stringify([...unit.playerIds].sort());
      if (
        units.has(key) ||
        new Set(unit.playerIds).size !== FULL_COURT_MIN_ROTATION_PLAYERS ||
        [unit.primaryPlayerId, unit.floorGeneralPlayerId].some(
          (id) => id !== undefined && !unit.playerIds.includes(id),
        )
      ) {
        addIssue(
          context,
          ['unitRoles'],
          'Choose one set of roles per lineup, using players from that lineup.',
        );
      }
      units.add(key);
    }
    if (
      hierarchy.primaryPlayerId === undefined &&
      hierarchy.secondaryPlayerId === undefined &&
      hierarchy.floorGeneralPlayerId === undefined &&
      !Object.keys(hierarchy.passingReads ?? {}).length &&
      !units.size
    ) {
      addIssue(context, [], 'assign at least one offensive role or omit the hierarchy');
    }
  });
export type FullCourtOffensiveHierarchy = z.infer<typeof fullCourtOffensiveHierarchySchema>;