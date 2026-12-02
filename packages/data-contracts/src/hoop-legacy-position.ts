import { z } from 'zod';
import { franchiseIdSchema, idSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { hoopLegacyCareerRoleSchema } from './hoop-legacy-league.ts';
import { hoopLegacyDepthCompetitorSchema } from './hoop-legacy-opportunity.ts';
import { positionSchema } from './positions.ts';

/**
 * V1.5 temporary position assignments. A coach can ask the controlled athlete
 * to cover an off-primary position for a short window; the saved response owns
 * the role and the rotation's starting slot until the window closes.
 */
export const HOOP_LEGACY_POSITION_NEEDS = [
  'injury-cover',
  'thin-rotation',
  'opponent-matchup',
] as const;
export const hoopLegacyPositionNeedSchema = z.enum(HOOP_LEGACY_POSITION_NEEDS);
export type HoopLegacyPositionNeed = z.infer<typeof hoopLegacyPositionNeedSchema>;

export const HOOP_LEGACY_POSITION_RESPONSES = [
  'accept-minutes',
  'request-other-role',
  'prefer-position',
] as const;
export const hoopLegacyPositionResponseSchema = z.enum(HOOP_LEGACY_POSITION_RESPONSES);
export type HoopLegacyPositionResponse = z.infer<typeof hoopLegacyPositionResponseSchema>;

export const hoopLegacyPositionAssignmentOptionSchema = z
  .object({
    response: hoopLegacyPositionResponseSchema,
    label: z.string().min(1).max(48),
    summary: z.string().min(1).max(240),
    tradeOff: z.string().min(1).max(280),
    /** The role this response would leave the athlete with. */
    role: hoopLegacyCareerRoleSchema,
    /** The effective position for the next window; null keeps the preferred spot. */
    assignedPosition: positionSchema.nullable(),
  })
  .strict();
export type HoopLegacyPositionAssignmentOption = z.infer<
  typeof hoopLegacyPositionAssignmentOptionSchema
>;

export const hoopLegacyPositionAssignmentOfferSchema = z
  .object({
    offerId: idSchema,
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    fixtureId: idSchema,
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(82 * 15),
    playerId: playerIdSchema,
    franchiseId: franchiseIdSchema,
    opponentFranchiseId: franchiseIdSchema,
    preferredPosition: positionSchema,
    assignedPosition: positionSchema,
    need: hoopLegacyPositionNeedSchema,
    reason: z.string().min(1).max(240),
    tradeOff: z.string().min(1).max(280),
    roleBefore: hoopLegacyCareerRoleSchema,
    /** The healthy or established players at the assigned position. */
    ahead: z.array(hoopLegacyDepthCompetitorSchema).max(8),
    options: z.array(hoopLegacyPositionAssignmentOptionSchema).length(3),
    createdAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((offer, context) => {
    if (offer.preferredPosition === offer.assignedPosition) {
      context.addIssue({
        code: 'custom',
        path: ['assignedPosition'],
        message: 'a temporary position assignment must be off the preferred position',
      });
    }
    if (new Set(offer.options.map((option) => option.response)).size !== offer.options.length) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'position assignment options cannot repeat a response',
      });
    }
    if (
      !offer.options.some(
        (option) =>
          option.response === 'accept-minutes' &&
          option.assignedPosition === offer.assignedPosition,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'the accepted assignment must name the proposed position',
      });
    }
  });
export type HoopLegacyPositionAssignmentOffer = z.infer<
  typeof hoopLegacyPositionAssignmentOfferSchema
>;

/** The persisted response, including the short window it applies to. */
export const hoopLegacyPositionAssignmentSchema = z
  .object({
    assignmentId: idSchema,
    offer: hoopLegacyPositionAssignmentOfferSchema,
    response: hoopLegacyPositionResponseSchema,
    coachResponse: z.string().min(1).max(280),
    /** The position the next games use; null when the athlete kept their spot. */
    assignedPosition: positionSchema.nullable(),
    roleBefore: hoopLegacyCareerRoleSchema,
    roleAfter: hoopLegacyCareerRoleSchema,
    startedAtScheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(82 * 15),
    throughScheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(82 * 15),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((assignment, context) => {
    if (assignment.assignmentId !== assignment.offer.offerId) {
      context.addIssue({
        code: 'custom',
        path: ['assignmentId'],
        message: 'the assignment must keep its offer identity',
      });
    }
    if (
      assignment.startedAtScheduleOrder !== assignment.offer.scheduleOrder ||
      assignment.throughScheduleOrder < assignment.startedAtScheduleOrder
    ) {
      context.addIssue({
        code: 'custom',
        path: ['throughScheduleOrder'],
        message: 'the assignment window must start at its offer and move forward',
      });
    }
    if (
      assignment.assignedPosition !== null &&
      assignment.assignedPosition !== assignment.offer.assignedPosition
    ) {
      context.addIssue({
        code: 'custom',
        path: ['assignedPosition'],
        message: 'an applied assignment must use the proposed position',
      });
    }
  });
export type HoopLegacyPositionAssignment = z.infer<typeof hoopLegacyPositionAssignmentSchema>;
