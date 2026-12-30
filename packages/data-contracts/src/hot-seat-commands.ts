import { z } from 'zod';
import { commandIdSchema, idSchema, playerIdSchema } from './ids.ts';
import { runCommandIdentityShape } from './command-envelope.ts';
import { tradeProposalSchema } from './trade.ts';
import {
  HOT_SEAT_MAX_PLAYER_MINUTES,
  HOT_SEAT_STARTING_FIVE_SIZE,
  hotSeatPhaseSchema,
  hotSeatStatusSchema,
  hotSeatTrainingIntensitySchema,
} from './hot-seat.ts';
import { offseasonContractOptionSchema, offseasonContractTypeSchema } from './offseason.ts';
import { fullCourtGameResultSchema, fullCourtTapeEventSchema } from './full-court-tape.ts';
import { addIssue } from './validation-issue.ts';

export const HOT_SEAT_COMMAND_SCHEMA_VERSION = 1 as const;

export const advanceHotSeatRegularCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-regular'),
  slots: z.number().int().min(1).max(10),
  // Record the simmed user game(s) so the client can open the read-only
  // GameCast replay. Transient: carried on the command result, never saved.
  record: z.boolean().optional(),
});

export const advanceHotSeatPlayoffsCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-playoffs'),
  // Total playoff games to simulate in this dispatch. Omit (with no
  // finish flag) for the legacy single step: one game per active series.
  maxGames: z.number().int().min(1).max(105).optional(),
  // Sim every remaining game through the champion in one dispatch.
  // Takes precedence over maxGames when true.
  finish: z.boolean().optional(),
  // Record the simmed user playoff game for read-only GameCast replay.
  // Transient: carried on the command result, never saved.
  record: z.boolean().optional(),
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

export const setHotSeatRotationCommandSchema = z
  .object({
    ...runCommandIdentityShape,
    type: z.literal('set-hot-seat-rotation'),
    startingFive: z.array(playerIdSchema).length(HOT_SEAT_STARTING_FIVE_SIZE).nullable().optional(),
    minuteTargets: z
      .record(playerIdSchema, z.number().int().min(0).max(HOT_SEAT_MAX_PLAYER_MINUTES))
      .nullable()
      .optional(),
  })
  .superRefine((command, ctx) => {
    if (command.startingFive === undefined && command.minuteTargets === undefined) {
      addIssue(ctx, ['startingFive'], 'rotation update needs startingFive or minuteTargets');
    }
    if (
      command.startingFive !== undefined &&
      command.startingFive !== null &&
      new Set(command.startingFive).size !== command.startingFive.length
    ) {
      addIssue(ctx, ['startingFive'], 'startingFive cannot repeat a player');
    }
  });

export const setHotSeatCoachingCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-coaching'),
  developmentPlayerId: playerIdSchema.nullable().optional(),
  trainingIntensity: hotSeatTrainingIntensitySchema.optional(),
});

export const revealHotSeatLotteryCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('reveal-hot-seat-lottery'),
  entries: z.number().int().min(1).max(14),
});

export const scoutHotSeatProspectCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('scout-hot-seat-prospect'),
  prospectId: z.string().min(1).max(64),
});

export const simulateHotSeatDraftPicksCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('simulate-hot-seat-draft-picks'),
});

export const startHotSeatOffseasonCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('start-hot-seat-offseason'),
});

export const decideHotSeatOptionCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('decide-hot-seat-option'),
  playerId: playerIdSchema,
  exercise: z.boolean(),
});

export const offerHotSeatExtensionCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('offer-hot-seat-extension'),
  playerId: playerIdSchema,
  salaryDollars: z.number().int().positive().optional(),
  yearsRemaining: z.number().int().min(1).max(5).optional(),
});

export const submitHotSeatFreeAgentBidCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('submit-hot-seat-free-agent-bid'),
  playerId: playerIdSchema,
  contractType: offseasonContractTypeSchema,
  firstYearSalaryDollars: z.number().int().positive(),
  years: z.number().int().min(1).max(4),
  option: offseasonContractOptionSchema,
});

export const withdrawHotSeatFreeAgentBidCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('withdraw-hot-seat-free-agent-bid'),
  playerId: playerIdSchema,
});

export const advanceHotSeatOffseasonStepCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-offseason-step'),
});

export const setHotSeatOffseasonDelegationCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-offseason-delegation'),
  delegated: z.boolean(),
});

export const continueHotSeatRunCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('continue-hot-seat-run'),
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
  setHotSeatRotationCommandSchema,
  setHotSeatCoachingCommandSchema,
  revealHotSeatLotteryCommandSchema,
  scoutHotSeatProspectCommandSchema,
  simulateHotSeatDraftPicksCommandSchema,
  startHotSeatOffseasonCommandSchema,
  decideHotSeatOptionCommandSchema,
  offerHotSeatExtensionCommandSchema,
  submitHotSeatFreeAgentBidCommandSchema,
  withdrawHotSeatFreeAgentBidCommandSchema,
  advanceHotSeatOffseasonStepCommandSchema,
  setHotSeatOffseasonDelegationCommandSchema,
  continueHotSeatRunCommandSchema,
]);
export type HotSeatCommand = z.infer<typeof hotSeatCommandSchema>;

export const hotSeatCommandRejectionSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().min(1).max(320),
});
export type HotSeatCommandRejection = z.infer<typeof hotSeatCommandRejectionSchema>;

/**
 * A recorded user game for read-only GameCast replay: the full engine result
 * plus its possession tape. Carried transiently on sim command results so
 * the web client can watch the game back; never written into the save.
 */
export const hotSeatGamePlaybackSchema = z.object({
  result: fullCourtGameResultSchema,
  tape: z.array(fullCourtTapeEventSchema).min(1).max(4096),
});
export type HotSeatGamePlayback = z.infer<typeof hotSeatGamePlaybackSchema>;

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
    playback: hotSeatGamePlaybackSchema.optional(),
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
