import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seedSchema } from './ids.ts';
import { positionSchema } from './positions.ts';
import {
  lotteryRevealEntrySchema,
  pickConveyanceSchema,
  resolvedLotteryPickSchema,
  scoutingLevelSchema,
} from './draft-lab.ts';
import { leaguePlayoffFinishSchema, leaguePlayoffSeriesSchema } from './league-playoffs.ts';
import {
  HOT_SEAT_MAX_INJURY_GAMES,
  hotSeatInjurySeveritySchema,
  hotSeatRecentLoadSchema,
} from './hot-seat-health.ts';
import { _assetIdSchema, _idString, _nonnegativeInt, _shortName } from './hot-seat-core.ts';
import { hotSeatProspectSchema } from './hot-seat-roster.ts';
import {
  hotSeatAwardWinnerSchema,
  hotSeatAwardsLockSchema,
  hotSeatGameSummarySchema,
  hotSeatHonorTeamSchema,
  hotSeatPlayerSeasonStatsSchema,
} from './hot-seat-game.ts';

export const hotSeatPlayerHealthSchema = z.object({
  playerId: playerIdSchema,
  fatigue: z.number().min(0).max(100),
  injuryGamesRemaining: _nonnegativeInt.max(HOT_SEAT_MAX_INJURY_GAMES),
  injuryLabel: z.string().min(1).max(64).nullable(),
  injurySeverity: hotSeatInjurySeveritySchema.nullable().optional(),
  careerEnding: z.boolean().optional(),
  gamesMissed: _nonnegativeInt,
  totalMinutes: z.number().min(0),
  gamesPlayed: _nonnegativeInt,
  returnGamesRemaining: _nonnegativeInt.max(10).optional(),
  returnRust: z.number().min(0).max(100).optional(),
  minutesLimit: z.number().int().min(0).max(48).nullable().optional(),
  restUntilDay: _nonnegativeInt.max(400).nullable().optional(),
  recentLoads: z.array(hotSeatRecentLoadSchema).max(30).optional(),
});
export type HotSeatPlayerHealth = z.infer<typeof hotSeatPlayerHealthSchema>;

export const hotSeatTeamHealthSchema = z.object({
  teamId: franchiseIdSchema,
  players: z.record(_idString, hotSeatPlayerHealthSchema),
  trainingLoad: z.number().min(0).max(100),
});
export type HotSeatTeamHealth = z.infer<typeof hotSeatTeamHealthSchema>;

export const hotSeatSeasonStateSchema = z.object({
  completedRegularSlots: z.number().int().min(0).max(82),
  games: z.array(hotSeatGameSummarySchema),
  playerStats: z.array(hotSeatPlayerSeasonStatsSchema),
  health: z.record(_idString, hotSeatTeamHealthSchema),
  regularPlayerStats: z.array(hotSeatPlayerSeasonStatsSchema).optional(),
  priorRegularStats: z.array(hotSeatPlayerSeasonStatsSchema).optional(),
  allStarTeams: z.array(hotSeatHonorTeamSchema).max(4).optional(),
  regularAwards: hotSeatAwardsLockSchema.optional(),
  finalsPlayerStats: z.array(hotSeatPlayerSeasonStatsSchema).optional(),
  finalsMvp: hotSeatAwardWinnerSchema.optional(),
});
export type HotSeatSeasonState = z.infer<typeof hotSeatSeasonStateSchema>;

export const hotSeatPlayoffStateSchema = z.object({
  totalRounds: z.number().int().min(1).max(4),
  series: z.array(leaguePlayoffSeriesSchema).max(15),
  championTeamId: franchiseIdSchema.nullable(),
  userFinish: leaguePlayoffFinishSchema.nullable(),
});
export type HotSeatPlayoffState = z.infer<typeof hotSeatPlayoffStateSchema>;

export const hotSeatLotteryResultSchema = z.object({
  reveal: z.array(lotteryRevealEntrySchema).min(1).max(14),
  conveyances: z.array(pickConveyanceSchema),
  resolvedPicks: z.array(resolvedLotteryPickSchema).min(1).max(14),
});
export type HotSeatLotteryResult = z.infer<typeof hotSeatLotteryResultSchema>;

export const hotSeatDraftOrderSlotSchema = z.object({
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  pickId: _assetIdSchema,
  originalTeamId: franchiseIdSchema,
  teamId: franchiseIdSchema,
});
export type HotSeatDraftOrderSlot = z.infer<typeof hotSeatDraftOrderSlotSchema>;

export const hotSeatDraftPickResultSchema = z.object({
  pickId: _assetIdSchema,
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  teamId: franchiseIdSchema,
  teamName: _shortName,
  prospectId: _assetIdSchema,
  prospectName: _shortName,
  primaryPosition: positionSchema,
  age: z.number().int().min(18).max(30),
  scoutedOverall: z.number().int().min(40).max(99),
  trueOverall: z.number().int().min(40).max(99),
  historicalPlayerId: z.string().min(1).max(80).optional(),
});
export type HotSeatDraftPickResult = z.infer<typeof hotSeatDraftPickResultSchema>;

/** One summer-league line for an invited prospect (deterministic showcase). */
export const hotSeatSummerLeagueLineSchema = z.object({
  prospectId: _assetIdSchema,
  displayName: _shortName,
  primaryPosition: positionSchema,
  pointsPerGame: z.number().min(0).max(45),
  reboundsPerGame: z.number().min(0).max(25),
  assistsPerGame: z.number().min(0).max(20),
  standout: z.boolean(),
  note: z.string().min(1).max(240),
});
export type HotSeatSummerLeagueLine = z.infer<typeof hotSeatSummerLeagueLineSchema>;

export const hotSeatDraftStateSchema = z
  .object({
    draftYear: z.number().int().min(1900).max(2100),
    classSeed: seedSchema,
    scoutingLevel: scoutingLevelSchema,
    lottery: hotSeatLotteryResultSchema,
    order: z.array(hotSeatDraftOrderSlotSchema).min(2).max(60),
    picks: z.array(hotSeatDraftPickResultSchema),
    completed: z.boolean(),
    lotteryRevealCount: z.number().int().min(0).max(14).optional(),
    workoutProspectIds: z.array(_assetIdSchema).max(3).optional(),
    summerLeagueInviteIds: z.array(_assetIdSchema).max(10).optional(),
    summerLeagueLines: z.array(hotSeatSummerLeagueLineSchema).max(10).optional(),
    udfaSignedProspectIds: z.array(_assetIdSchema).max(3).optional(),
    /**
     * UDFA pool frozen at draft completion. Persisting the pool keeps every
     * prospect's name/body stable across signings and reloads; drafts
     * completed before this field existed regenerate it deterministically
     * (signed UDFAs excluded from name collisions) and freeze it on the
     * next signing or summer-league invite.
     */
    udfaProspects: z.array(hotSeatProspectSchema).max(15).optional(),
  })
  .superRefine((draft, ctx) => {
    if (
      draft.lotteryRevealCount !== undefined &&
      draft.lotteryRevealCount > draft.lottery.reveal.length
    ) {
      addIssue(ctx, ['lotteryRevealCount'], 'lotteryRevealCount cannot exceed revealed entries');
    }
    const inviteIds = draft.summerLeagueInviteIds ?? [];
    if (new Set(inviteIds).size !== inviteIds.length) {
      addIssue(ctx, ['summerLeagueInviteIds'], 'summer-league invites cannot repeat a prospect');
    }
    const signedIds = draft.udfaSignedProspectIds ?? [];
    if (new Set(signedIds).size !== signedIds.length) {
      addIssue(ctx, ['udfaSignedProspectIds'], 'UDFA signings cannot repeat a prospect');
    }
  })
  .transform((draft) => ({
    ...draft,
    lotteryRevealCount: draft.lotteryRevealCount ?? draft.lottery.reveal.length,
    workoutProspectIds: draft.workoutProspectIds ?? [],
    summerLeagueInviteIds: draft.summerLeagueInviteIds ?? [],
    summerLeagueLines: draft.summerLeagueLines ?? [],
    udfaSignedProspectIds: draft.udfaSignedProspectIds ?? [],
  }));
export type HotSeatDraftState = z.infer<typeof hotSeatDraftStateSchema>;
