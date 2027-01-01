import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seedSchema } from './ids.ts';
import { positionSchema } from './positions.ts';
import { lotteryRevealEntrySchema, pickConveyanceSchema, resolvedLotteryPickSchema, scoutingLevelSchema } from './draft-lab.ts';
import { leaguePlayoffFinishSchema, leaguePlayoffSeriesSchema } from './league-playoffs.ts';
import { UNIVERSE_MAX_INJURY_GAMES, universeInjurySeveritySchema, universeRecentLoadSchema } from './universe-health.ts';
import { _assetIdSchema, _idString, _nonnegativeInt, _shortName } from './universe-core.ts';
import {
  UNIVERSE_DRAFT_CLASS_VERSION,
  UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS,
  UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
} from './universe-versions.ts';
import { universeProspectSchema } from './universe-roster.ts';
import {
  universeAwardWinnerSchema,
  universeAwardsLockSchema,
  universeGameSummarySchema,
  universeHonorTeamSchema,
  universePlayerSeasonStatsSchema,
} from './universe-game.ts';

export const universePlayerHealthSchema = z.object({
  playerId: playerIdSchema,
  fatigue: z.number().min(0).max(100),
  injuryGamesRemaining: _nonnegativeInt.max(UNIVERSE_MAX_INJURY_GAMES),
  injuryLabel: z.string().min(1).max(64).nullable(),
  injurySeverity: universeInjurySeveritySchema.nullable().optional(),
  careerEnding: z.boolean().optional(),
  gamesMissed: _nonnegativeInt,
  totalMinutes: z.number().min(0),
  gamesPlayed: _nonnegativeInt,
  returnGamesRemaining: _nonnegativeInt.max(10).optional(),
  returnRust: z.number().min(0).max(100).optional(),
  minutesLimit: z.number().int().min(0).max(48).nullable().optional(),
  restUntilDay: _nonnegativeInt.max(400).nullable().optional(),
  recentLoads: z.array(universeRecentLoadSchema).max(30).optional(),
});
export type UniversePlayerHealth = z.infer<typeof universePlayerHealthSchema>;

export const universeTeamHealthSchema = z.object({
  teamId: franchiseIdSchema,
  players: z.record(_idString, universePlayerHealthSchema),
  trainingLoad: z.number().min(0).max(100),
});
export type UniverseTeamHealth = z.infer<typeof universeTeamHealthSchema>;

export const universeSeasonStateSchema = z.object({
  completedRegularSlots: z.number().int().min(0).max(82),
  games: z.array(universeGameSummarySchema),
  playerStats: z.array(universePlayerSeasonStatsSchema),
  health: z.record(_idString, universeTeamHealthSchema),
  regularPlayerStats: z.array(universePlayerSeasonStatsSchema).optional(),
  priorRegularStats: z.array(universePlayerSeasonStatsSchema).optional(),
  allStarTeams: z.array(universeHonorTeamSchema).max(4).optional(),
  regularAwards: universeAwardsLockSchema.optional(),
  finalsPlayerStats: z.array(universePlayerSeasonStatsSchema).optional(),
  finalsMvp: universeAwardWinnerSchema.optional(),
});
export type UniverseSeasonState = z.infer<typeof universeSeasonStateSchema>;

export const universePlayoffStateSchema = z.object({
  totalRounds: z.number().int().min(1).max(4),
  series: z.array(leaguePlayoffSeriesSchema).max(15),
  championTeamId: franchiseIdSchema.nullable(),
  userFinish: leaguePlayoffFinishSchema.nullable(),
  /**
   * Roster snapshot captured the moment the Finals conclude, before any
   * offseason transactions. Permanent championship accounting reads this
   * immutable list — never the post-offseason roster, which would credit
   * incoming signings/draftees and erase departing champions.
   */
  championRosterPlayerIds: z.array(playerIdSchema).max(40).optional(),
});
export type UniversePlayoffState = z.infer<typeof universePlayoffStateSchema>;

export const universeLotteryResultSchema = z.object({
  reveal: z.array(lotteryRevealEntrySchema).min(1).max(14),
  conveyances: z.array(pickConveyanceSchema),
  resolvedPicks: z.array(resolvedLotteryPickSchema).min(1).max(14),
});
export type UniverseLotteryResult = z.infer<typeof universeLotteryResultSchema>;

export const universeDraftOrderSlotSchema = z.object({
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  pickId: _assetIdSchema,
  originalTeamId: franchiseIdSchema,
  teamId: franchiseIdSchema,
});
export type UniverseDraftOrderSlot = z.infer<typeof universeDraftOrderSlotSchema>;

export const universeDraftPickResultSchema = z.object({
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
export type UniverseDraftPickResult = z.infer<typeof universeDraftPickResultSchema>;

/** One summer-league line for an invited prospect (deterministic showcase). */
export const universeSummerLeagueLineSchema = z.object({
  prospectId: _assetIdSchema,
  displayName: _shortName,
  primaryPosition: positionSchema,
  pointsPerGame: z.number().min(0).max(45),
  reboundsPerGame: z.number().min(0).max(25),
  assistsPerGame: z.number().min(0).max(20),
  standout: z.boolean(),
  note: z.string().min(1).max(240),
});
export type UniverseSummerLeagueLine = z.infer<typeof universeSummerLeagueLineSchema>;

export const universeDraftStateSchema = z
  .object({
    draftYear: z.number().int().min(1900).max(2100),
    classSeed: seedSchema,
    /**
     * Generator version this class was started under. Absent on saves from
     * before class versioning — those drafts were underway under the
     * pre-audit generator, so they resolve to the legacy version and keep
     * generating/scouting exactly as the user last saw them.
     */
    classVersion: z
      .enum([UNIVERSE_DRAFT_CLASS_VERSION_LEGACY, UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS, UNIVERSE_DRAFT_CLASS_VERSION])
      .optional(),
    scoutingLevel: scoutingLevelSchema,
    lottery: universeLotteryResultSchema,
    order: z.array(universeDraftOrderSlotSchema).min(2).max(60),
    picks: z.array(universeDraftPickResultSchema),
    completed: z.boolean(),
    lotteryRevealCount: z.number().int().min(0).max(14).optional(),
    workoutProspectIds: z.array(_assetIdSchema).max(3).optional(),
    /**
     * Each CPU team's persisted full-workout targets for this draft. A
     * team's budget is cumulative across the whole draft (like the user's
     * persisted workout budget): selections are made once, against the
     * board as it stood, and never refreshed as prospects come off it.
     */
    cpuWorkoutsByTeam: z.record(_idString, z.array(_assetIdSchema).max(5)).optional(),
    summerLeagueInviteIds: z.array(_assetIdSchema).max(10).optional(),
    summerLeagueLines: z.array(universeSummerLeagueLineSchema).max(10).optional(),
    udfaSignedProspectIds: z.array(_assetIdSchema).max(3).optional(),
    /**
     * UDFA pool frozen at draft completion. Persisting the pool keeps every
     * prospect's name/body stable across signings and reloads; drafts
     * completed before this field existed regenerate it deterministically
     * (signed UDFAs excluded from name collisions) and freeze it on the
     * next signing or summer-league invite.
     */
    udfaProspects: z.array(universeProspectSchema).max(15).optional(),
  })
  .superRefine((draft, ctx) => {
    if (draft.lotteryRevealCount !== undefined && draft.lotteryRevealCount > draft.lottery.reveal.length) {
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
    classVersion: draft.classVersion ?? UNIVERSE_DRAFT_CLASS_VERSION_LEGACY,
    lotteryRevealCount: draft.lotteryRevealCount ?? draft.lottery.reveal.length,
    workoutProspectIds: draft.workoutProspectIds ?? [],
    cpuWorkoutsByTeam: draft.cpuWorkoutsByTeam ?? {},
    summerLeagueInviteIds: draft.summerLeagueInviteIds ?? [],
    summerLeagueLines: draft.summerLeagueLines ?? [],
    udfaSignedProspectIds: draft.udfaSignedProspectIds ?? [],
  }));
export type UniverseDraftState = z.infer<typeof universeDraftStateSchema>;
