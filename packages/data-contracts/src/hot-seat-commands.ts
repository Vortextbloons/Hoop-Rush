import { z } from 'zod';
import { commandIdSchema, idSchema } from './ids.ts';
import { runCommandIdentityShape } from './command-envelope.ts';
import { tradeProposalSchema } from './trade.ts';
import { hotSeatPhaseSchema, hotSeatStatusSchema } from './hot-seat.ts';
import { addIssue } from './validation-issue.ts';

export const HOT_SEAT_COMMAND_SCHEMA_VERSION = 1 as const;

export const advanceHotSeatRegularCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-regular'),
  slots: z.number().int().min(1).max(10),
});

export const advanceHotSeatPlayoffsCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-playoffs'),
});

export const runHotSeatDraftCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('run-hot-seat-draft'),
});

export const makeHotSeatDraftPickCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('make-hot-seat-draft-pick'),
  prospectId: z.string().min(1).max(64),
});

export const advanceHotSeatOffseasonCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-offseason'),
});

export const advanceHotSeatProgressionCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-progression'),
});

export const advanceHotSeatNextSeasonCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-next-season'),
});

export const executeHotSeatTradeCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('execute-hot-seat-trade'),
  proposal: tradeProposalSchema,
});

export const hotSeatCommandSchema = z.discriminatedUnion('type', [
  advanceHotSeatRegularCommandSchema,
  advanceHotSeatPlayoffsCommandSchema,
  runHotSeatDraftCommandSchema,
  makeHotSeatDraftPickCommandSchema,
  advanceHotSeatOffseasonCommandSchema,
  advanceHotSeatProgressionCommandSchema,
  advanceHotSeatNextSeasonCommandSchema,
  executeHotSeatTradeCommandSchema,
]);
export type HotSeatCommand = z.infer<typeof hotSeatCommandSchema>;

export const hotSeatCommandRejectionSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().min(1).max(320),
});
export type HotSeatCommandRejection = z.infer<typeof hotSeatCommandRejectionSchema>;

export const hotSeatCommandResultSchema = z
  .object({
    schemaVersion: z.literal(HOT_SEAT_COMMAND_SCHEMA_VERSION),
    commandId: commandIdSchema,
    runId: idSchema,
    commandType: z.string().min(1).max(64),
    status: z.enum(['accepted', 'rejected']),
    rejection: hotSeatCommandRejectionSchema.nullable(),
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().nonnegative(),
    phaseAfter: hotSeatPhaseSchema.nullable(),
    seasonYearAfter: z.number().int().nullable(),
    statusAfter: hotSeatStatusSchema.nullable(),
    summary: z.string().min(1).max(320),
    notes: z.array(z.string().min(1).max(320)).max(32),
  })
  .superRefine((result, ctx) => {
    if (result.status === 'accepted' && result.rejection !== null) {
      addIssue(ctx, ['rejection'], 'accepted commands carry no rejection');
    }
    if (result.status === 'rejected' && result.rejection === null) {
      addIssue(ctx, ['rejection'], 'rejected commands require a rejection');
    }
  });
export type HotSeatCommandResult = z.infer<typeof hotSeatCommandResultSchema>;
