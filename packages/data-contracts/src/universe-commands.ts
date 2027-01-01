import { z } from 'zod';
import { commandIdSchema, idSchema, playerIdSchema } from './ids.ts';
import { runCommandIdentityShape } from './command-envelope.ts';
import { tradeProposalSchema } from './trade.ts';
import {
  UNIVERSE_MAX_PLAYER_MINUTES,
  UNIVERSE_STARTING_FIVE_SIZE,
  universeOffseasonProgramSchema,
  universePhaseSchema,
  universeRoleExpectationSchema,
  universeStatusSchema,
  universeTrainingFocusSchema,
  universeTrainingIntensitySchema,
} from './universe.ts';
import { UNIVERSE_INJURY_FREQUENCY_MAX, UNIVERSE_MAX_REST_DAYS, universeTrainingStaffQualitySchema } from './universe-health.ts';
import { offseasonContractOptionSchema, offseasonContractTypeSchema } from './offseason.ts';
import { fullCourtGameResultSchema, fullCourtTapeEventSchema } from './full-court-tape.ts';
import { addIssue } from './validation-issue.ts';
import { franchisePrepIdSchema, franchiseSchemeIdSchema } from './universe-systems.ts';
import { universeAutomationSettingsSchema } from './universe-automation.ts';
import { universeSettingsPatchSchema } from './universe-settings.ts';

export const UNIVERSE_COMMAND_SCHEMA_VERSION = 1 as const;

export const advanceUniverseRegularCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-regular'),
  slots: z.number().int().min(1).max(10),
  // Record the simmed user game(s) so the client can open the read-only
  // GameCast replay. Transient: carried on the command result, never saved.
  record: z.boolean().optional(),
  // Interactive batches (web quick sim) opt in to stopping the batch as
  // soon as a fresh rival offer lands, so its clock cannot run out inside
  // a multi-slot chunk. Absent/false keeps legacy bulk callers simulating
  // every requested slot.
  pauseForNewOffers: z.boolean().optional(),
  // Gameplay pause conditions evaluated inside the engine loop per slot
  // (major injury, deadline approach, clinch math, ...). Conditions are
  // keyed by the engine's pause-condition ids; incoming-offer pausing
  // stays owned by the automation setting via pauseForNewOffers above.
  pausePolicy: z
    .object({ conditions: z.record(z.string(), z.boolean()).default({}), watchedPlayerIds: z.array(playerIdSchema).max(24).default([]) })
    .optional(),
});

export const advanceUniversePlayoffsCommandSchema = z.object({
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

export const runUniverseDraftCommandSchema = z.object({ ...runCommandIdentityShape, type: z.literal('run-hot-seat-draft') });

export const makeUniverseDraftPickCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('make-hot-seat-draft-pick'),
  prospectId: z.string().min(1).max(64),
});

export const advanceUniverseOffseasonCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-offseason'),
});

export const advanceUniverseProgressionCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-progression'),
});

export const advanceUniverseNextSeasonCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-next-season'),
});

export const executeUniverseTradeCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('execute-hot-seat-trade'),
  proposal: tradeProposalSchema,
});

export const respondUniverseIncomingOfferCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('respond-hot-seat-incoming-offer'),
  offerId: z.string().min(1).max(96),
  action: z.enum(['accept', 'decline']),
});

export const editUniverseIncomingOfferCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('edit-hot-seat-incoming-offer'),
  offerId: z.string().min(1).max(96),
  proposal: tradeProposalSchema,
});

export const setUniverseRotationCommandSchema = z
  .object({
    ...runCommandIdentityShape,
    type: z.literal('set-hot-seat-rotation'),
    startingFive: z.array(playerIdSchema).length(UNIVERSE_STARTING_FIVE_SIZE).nullable().optional(),
    minuteTargets: z.record(playerIdSchema, z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES)).nullable().optional(),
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

export const setUniverseCoachingCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-coaching'),
  developmentPlayerId: playerIdSchema.nullable().optional(),
  trainingIntensity: universeTrainingIntensitySchema.optional(),
  trainingFocus: universeTrainingFocusSchema.nullable().optional(),
  offseasonProgram: universeOffseasonProgramSchema.nullable().optional(),
  schemeId: franchiseSchemeIdSchema.nullable().optional(),
  prepId: franchisePrepIdSchema.nullable().optional(),
});

export const universeRosterMoveKindSchema = z.enum(['standard-minimum', 'ten-day', 'two-way']);
/**
 * Waive a user roster player. `negotiated: true` is a buyout (the player
 * accepts a discount and the dead-money remainder is recorded); false is a
 * straight waive at full remaining guaranteed money.
 */
export const waiveUniversePlayerCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('waive-hot-seat-player'),
  playerId: playerIdSchema,
  negotiated: z.boolean().default(false),
});

/**
 * Sign an unsigned player from the free-agent pool. `standard-minimum` uses
 * the veteran-minimum exception for `years` seasons; `ten-day` is a short
 * expiring deal; `two-way` takes one of the two two-way slots.
 */
export const signUniverseFreeAgentCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('sign-hot-seat-free-agent'),
  playerId: playerIdSchema,
  contractKind: universeRosterMoveKindSchema,
  years: z.number().int().min(1).max(2).optional(),
});

/** Move a rostered player between standard and two-way slots. */
export const convertUniverseRosterSlotCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('convert-hot-seat-roster-slot'),
  playerId: playerIdSchema,
  toSlot: z.enum(['standard', 'two-way']),
});

export const revealUniverseLotteryCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('reveal-hot-seat-lottery'),
  entries: z.number().int().min(1).max(14),
});

export const scoutUniverseProspectCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('scout-hot-seat-prospect'),
  prospectId: z.string().min(1).max(64),
});

export const simulateUniverseDraftPicksCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('simulate-hot-seat-draft-picks'),
});

/** Live draft-night trade: pick swaps / pick-for-player via trade machinery. */
export const executeUniverseDraftTradeCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('execute-hot-seat-draft-trade'),
  proposal: tradeProposalSchema,
});

export const inviteUniverseSummerLeagueCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('invite-hot-seat-summer-league'),
  prospectId: z.string().min(1).max(80),
});

export const signUniverseUdfaCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('sign-hot-seat-udfa'),
  prospectId: z.string().min(1).max(80),
  /** `standard` (default) is a veteran-minimum roster deal; `two-way` takes a two-way slot. */
  contractKind: z.enum(['standard', 'two-way']).optional(),
});

export const startUniverseOffseasonCommandSchema = z.object({ ...runCommandIdentityShape, type: z.literal('start-hot-seat-offseason') });

export const decideUniverseOptionCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('decide-hot-seat-option'),
  playerId: playerIdSchema,
  exercise: z.boolean(),
});

export const offerUniverseExtensionCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('offer-hot-seat-extension'),
  playerId: playerIdSchema,
  salaryDollars: z.number().int().positive().optional(),
  yearsRemaining: z.number().int().min(1).max(5).optional(),
});

export const submitUniverseFreeAgentBidCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('submit-hot-seat-free-agent-bid'),
  playerId: playerIdSchema,
  contractType: offseasonContractTypeSchema,
  firstYearSalaryDollars: z.number().int().positive(),
  years: z.number().int().min(1).max(5),
  option: offseasonContractOptionSchema,
  role: universeRoleExpectationSchema.optional(),
  minutes: z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES).optional(),
  raisePercent: z.number().min(0).max(8).optional(),
  noTradeClause: z.boolean().optional(),
});

export const meetUniverseFreeAgentCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('meet-hot-seat-free-agent'),
  playerId: playerIdSchema,
});

export const advanceUniverseFreeAgencyDayCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-free-agency-day'),
});

export const executeUniverseSignAndTradeCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('execute-hot-seat-sign-and-trade'),
  playerId: playerIdSchema,
  firstYearSalaryDollars: z.number().int().positive(),
  years: z.number().int().min(1).max(4),
  option: offseasonContractOptionSchema,
  outgoingPlayerIds: z.array(playerIdSchema).max(12),
  outgoingAssetIds: z.array(z.string().min(1).max(80)).max(12),
  role: universeRoleExpectationSchema.optional(),
  minutes: z.number().int().min(0).max(UNIVERSE_MAX_PLAYER_MINUTES).optional(),
});

export const withdrawUniverseFreeAgentBidCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('withdraw-hot-seat-free-agent-bid'),
  playerId: playerIdSchema,
});

export const advanceUniverseOffseasonStepCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('advance-hot-seat-offseason-step'),
});

export const setUniverseOffseasonDelegationCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-offseason-delegation'),
  delegated: z.boolean(),
});

export const setUniverseAutomationSettingsCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-automation-settings'),
  settings: universeAutomationSettingsSchema,
});

export const continueUniverseRunCommandSchema = z.object({ ...runCommandIdentityShape, type: z.literal('continue-hot-seat-run') });

export const setUniverseHealthSettingsCommandSchema = z
  .object({
    ...runCommandIdentityShape,
    type: z.literal('set-hot-seat-health-settings'),
    injuryFrequency: z.number().int().min(0).max(UNIVERSE_INJURY_FREQUENCY_MAX).optional(),
    trainingStaffQuality: universeTrainingStaffQualitySchema.optional(),
  })
  .superRefine((command, ctx) => {
    if (command.injuryFrequency === undefined && command.trainingStaffQuality === undefined) {
      addIssue(ctx, ['injuryFrequency'], 'health settings update needs a field to change');
    }
  });

/**
 * Live Universe Settings edit: changed values only. Creation-only rules
 * (history drift, draft class quality) are rejected by the engine handler;
 * unknown keys, fractional and out-of-range values fail schema validation.
 */
export const setUniverseSettingsCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-universe-settings'),
  settings: universeSettingsPatchSchema,
});

export const setUniverseRestCommandSchema = z.object({
  ...runCommandIdentityShape,
  type: z.literal('set-hot-seat-rest'),
  playerId: playerIdSchema,
  restDays: z.number().int().min(0).max(UNIVERSE_MAX_REST_DAYS),
});

export const universeCommandSchema = z.discriminatedUnion('type', [
  advanceUniverseRegularCommandSchema,
  advanceUniversePlayoffsCommandSchema,
  runUniverseDraftCommandSchema,
  makeUniverseDraftPickCommandSchema,
  advanceUniverseOffseasonCommandSchema,
  advanceUniverseProgressionCommandSchema,
  advanceUniverseNextSeasonCommandSchema,
  executeUniverseTradeCommandSchema,
  respondUniverseIncomingOfferCommandSchema,
  editUniverseIncomingOfferCommandSchema,
  setUniverseRotationCommandSchema,
  setUniverseCoachingCommandSchema,
  setUniverseHealthSettingsCommandSchema,
  setUniverseSettingsCommandSchema,
  setUniverseRestCommandSchema,
  waiveUniversePlayerCommandSchema,
  signUniverseFreeAgentCommandSchema,
  convertUniverseRosterSlotCommandSchema,
  revealUniverseLotteryCommandSchema,
  scoutUniverseProspectCommandSchema,
  simulateUniverseDraftPicksCommandSchema,
  executeUniverseDraftTradeCommandSchema,
  inviteUniverseSummerLeagueCommandSchema,
  signUniverseUdfaCommandSchema,
  startUniverseOffseasonCommandSchema,
  decideUniverseOptionCommandSchema,
  offerUniverseExtensionCommandSchema,
  submitUniverseFreeAgentBidCommandSchema,
  meetUniverseFreeAgentCommandSchema,
  advanceUniverseFreeAgencyDayCommandSchema,
  executeUniverseSignAndTradeCommandSchema,
  withdrawUniverseFreeAgentBidCommandSchema,
  advanceUniverseOffseasonStepCommandSchema,
  setUniverseOffseasonDelegationCommandSchema,
  setUniverseAutomationSettingsCommandSchema,
  continueUniverseRunCommandSchema,
]);
export type UniverseCommand = z.infer<typeof universeCommandSchema>;

export const universeCommandRejectionSchema = z.object({ code: z.string().min(1).max(64), message: z.string().min(1).max(320) });
export type UniverseCommandRejection = z.infer<typeof universeCommandRejectionSchema>;

/**
 * A recorded user game for read-only GameCast replay: the full engine result
 * plus its possession tape. Carried transiently on sim command results so
 * the web client can watch the game back; never written into the save.
 */
export const universeGamePlaybackSchema = z.object({
  result: fullCourtGameResultSchema,
  tape: z.array(fullCourtTapeEventSchema).min(1).max(4096),
});
export type UniverseGamePlayback = z.infer<typeof universeGamePlaybackSchema>;

export const universeCommandResultSchema = z
  .object({
    schemaVersion: z.literal(UNIVERSE_COMMAND_SCHEMA_VERSION),
    commandId: commandIdSchema,
    runId: idSchema,
    commandType: z.string().min(1).max(64),
    status: z.enum(['accepted', 'rejected']),
    rejection: universeCommandRejectionSchema.nullable(),
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().nonnegative(),
    phaseAfter: universePhaseSchema.nullable(),
    seasonYearAfter: z.number().int().nullable(),
    statusAfter: universeStatusSchema.nullable(),
    summary: z.string().min(1).max(320),
    notes: z.array(z.string().min(1).max(320)).max(32),
    playback: universeGamePlaybackSchema.optional(),
  })
  .superRefine((result, ctx) => {
    if (result.status === 'accepted' && result.rejection !== null) {
      addIssue(ctx, ['rejection'], 'accepted commands carry no rejection');
    }
    if (result.status === 'rejected' && result.rejection === null) {
      addIssue(ctx, ['rejection'], 'rejected commands require a rejection');
    }
  });
export type UniverseCommandResult = z.infer<typeof universeCommandResultSchema>;
