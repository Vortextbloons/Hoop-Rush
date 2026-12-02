import { z } from 'zod';
import { fullCourtStandingsSchema } from './full-court-league.ts';
import { fullCourtPlayerGameStatsSchema } from './full-court-season.ts';
import {
  hoopLegacyDevelopmentOfferSchema,
  hoopLegacyDevelopmentRecapSchema,
  hoopLegacyDevelopmentSelectionSchema,
} from './hoop-legacy-development.ts';
import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  hoopLegacyGameFactsSchema,
  hoopLegacyUniverseSchema,
} from './hoop-legacy.ts';
import { hoopLegacyCareerRoleSchema } from './hoop-legacy-league.ts';
import {
  hoopLegacyFixtureHealthSchema,
  hoopLegacyGameOutcomeSchema,
  hoopLegacyInjuryEventSchema,
  hoopLegacyTeamHealthMapSchema,
} from './hoop-legacy-health.ts';
import { hoopLegacyPlayerTotalsSchema } from './hoop-legacy-totals.ts';
import {
  HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_SCHEMA_VERSION,
  HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
} from './hoop-legacy-versions.ts';
import {
  commandIdSchema,
  franchiseIdSchema,
  idSchema,
  playerIdSchema,
  seasonKeySchema,
} from './ids.ts';
import { NBA_PLAYOFF_ROUNDS, NBA_PLAYOFF_SERIES_MAX_GAMES } from './nba-league-format.ts';
import { canonicalJson, seasonDigestHex } from './season-hash.ts';

/**
 * Hoop Legacy season decisions.
 *
 * A pregame decision is the only V1 in-game agency. It is limited to the
 * controlled athlete's meaningful games so routine fixtures keep simulating in
 * bounded batches. The decision stores the exact fixture it belongs to, which
 * lets the repository reject a choice for any other game. A V1.5 in-season
 * skill offer rides the same decision: selecting it adds no extra stop and the
 * committed rating block is saved with the fixture's choice.
 */
export const HOOP_LEGACY_APPROACHES = [
  'scoring-load',
  'creation-load',
  'defensive-assignment',
] as const;
export const hoopLegacyApproachSchema = z.enum(HOOP_LEGACY_APPROACHES);
export type HoopLegacyApproachChoice = z.infer<typeof hoopLegacyApproachSchema>;

export const hoopLegacyApproachNoteSchema = z.enum([
  'applied',
  'not-dressed',
  'unavailable',
  'no-minutes',
  'no-opponent-target',
]);
export type HoopLegacyApproachNote = z.infer<typeof hoopLegacyApproachNoteSchema>;

/** The engine's resolved approach plan, retained with a choice receipt. */
export const hoopLegacyAppliedApproachSchema = z
  .object({
    playerId: playerIdSchema,
    approach: hoopLegacyApproachSchema,
    applied: z.boolean(),
    note: hoopLegacyApproachNoteSchema,
    requestedMinutes: z.number().min(0).max(48),
    assignedOpponentPlayerId: playerIdSchema.nullable(),
  })
  .strict();
export type HoopLegacyAppliedApproach = z.infer<typeof hoopLegacyAppliedApproachSchema>;

export const hoopLegacySeasonStageSchema = z.enum(['regular-season', 'postseason', 'complete']);
export type HoopLegacySeasonStage = z.infer<typeof hoopLegacySeasonStageSchema>;

const hoopLegacyPregameFixtureFields = {
  fixtureId: idSchema,
  homeFranchiseId: franchiseIdSchema,
  awayFranchiseId: franchiseIdSchema,
};

export const hoopLegacyPregameDecisionSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_SEASON_SCHEMA_VERSION),
    decisionId: idSchema,
    kind: z.literal('pregame-approach'),
    phase: z.enum(['regular-season', 'postseason']),
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    ...hoopLegacyPregameFixtureFields,
    /** Regular-season schedule order. Null for a postseason game. */
    scheduleOrder: z
      .number()
      .int()
      .min(0)
      .max(HOOP_LEGACY_SEASON_FIXTURE_COUNT - 1)
      .nullable(),
    round: z.number().int().min(1).max(NBA_PLAYOFF_ROUNDS).nullable(),
    seriesSlot: z.number().int().min(0).max(7).nullable(),
    gameOrdinal: z.number().int().min(1).max(NBA_PLAYOFF_SERIES_MAX_GAMES).nullable(),
    franchiseId: franchiseIdSchema,
    opponentFranchiseId: franchiseIdSchema,
    side: z.enum(['home', 'away']),
    playerId: playerIdSchema,
    role: hoopLegacyCareerRoleSchema,
    options: z.array(hoopLegacyApproachSchema).length(HOOP_LEGACY_APPROACHES.length),
    createdAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((decision, context) => {
    if (decision.homeFranchiseId === decision.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['awayFranchiseId'],
        message: 'a pregame decision needs two distinct franchises',
      });
    }
    const expectedFranchise =
      decision.side === 'home' ? decision.homeFranchiseId : decision.awayFranchiseId;
    const expectedOpponent =
      decision.side === 'home' ? decision.awayFranchiseId : decision.homeFranchiseId;
    if (decision.franchiseId !== expectedFranchise) {
      context.addIssue({
        code: 'custom',
        path: ['franchiseId'],
        message: 'the controlled franchise must match the chosen side',
      });
    }
    if (decision.opponentFranchiseId !== expectedOpponent) {
      context.addIssue({
        code: 'custom',
        path: ['opponentFranchiseId'],
        message: 'the opponent must match the chosen side',
      });
    }
    const hasScheduleOrder = decision.scheduleOrder !== null;
    const hasSeriesFields =
      decision.round !== null && decision.seriesSlot !== null && decision.gameOrdinal !== null;
    if (decision.phase === 'regular-season') {
      if (!hasScheduleOrder || hasSeriesFields) {
        context.addIssue({
          code: 'custom',
          path: ['phase'],
          message: 'a regular-season decision needs only its schedule order',
        });
      }
    } else if (hasScheduleOrder || !hasSeriesFields) {
      context.addIssue({
        code: 'custom',
        path: ['phase'],
        message: 'a postseason decision needs its round, series slot, and game ordinal',
      });
    }
    if (new Set(decision.options).size !== decision.options.length) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'pregame options cannot repeat an approach',
      });
    }
  });
export type HoopLegacyPregameDecision = z.infer<typeof hoopLegacyPregameDecisionSchema>;

/**
 * Durable season cursor. It lives beside the universe so the universe schema
 * keeps its shipped shape, while the season and decision formats stay versioned
 * on their own.
 */
export const hoopLegacySeasonCheckpointSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_SEASON_SCHEMA_VERSION),
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    stage: hoopLegacySeasonStageSchema,
    pendingDecision: hoopLegacyPregameDecisionSchema.nullable(),
    /**
     * V1.5 durable in-season skill offer. Optional so saves written before
     * development was queued still parse. It always belongs to the same queued
     * pregame decision, so growth adds no extra simulation stop.
     */
    pendingDevelopment: hoopLegacyDevelopmentOfferSchema.nullable().optional(),
    /** The last committed in-season skill block, kept for the progression recap. */
    lastDevelopment: hoopLegacyDevelopmentRecapSchema.nullable().optional(),
    playoffGamesPlayed: z.number().int().nonnegative(),
    championFranchiseId: franchiseIdSchema.nullable(),
    runnerUpFranchiseId: franchiseIdSchema.nullable(),
    summaryId: idSchema.nullable(),
    completedAtIso: z.iso.datetime().nullable(),
    updatedAtIso: z.iso.datetime(),
    /** Current bounded team health. Optional for saves written before injuries. */
    health: hoopLegacyTeamHealthMapSchema.optional(),
  })
  .strict()
  .superRefine((checkpoint, context) => {
    const decision = checkpoint.pendingDecision;
    if (decision !== null) {
      if (checkpoint.stage === 'complete') {
        context.addIssue({
          code: 'custom',
          path: ['pendingDecision'],
          message: 'a completed season cannot keep a pending decision',
        });
      }
      if (decision.universeId !== checkpoint.universeId) {
        context.addIssue({
          code: 'custom',
          path: ['pendingDecision', 'universeId'],
          message: 'a pending decision must belong to the checkpoint universe',
        });
      }
      if (decision.seasonKey !== checkpoint.seasonKey) {
        context.addIssue({
          code: 'custom',
          path: ['pendingDecision', 'seasonKey'],
          message: 'a pending decision must belong to the checkpoint season',
        });
      }
      if (decision.phase === 'regular-season' && checkpoint.stage !== 'regular-season') {
        context.addIssue({
          code: 'custom',
          path: ['pendingDecision', 'phase'],
          message: 'a regular-season decision requires the regular-season stage',
        });
      }
      if (decision.phase === 'postseason' && checkpoint.stage !== 'postseason') {
        context.addIssue({
          code: 'custom',
          path: ['pendingDecision', 'phase'],
          message: 'a postseason decision requires the postseason stage',
        });
      }
    }
    const development = checkpoint.pendingDevelopment ?? null;
    if (development !== null) {
      if (checkpoint.stage !== 'regular-season') {
        context.addIssue({
          code: 'custom',
          path: ['pendingDevelopment'],
          message: 'an in-season skill offer requires the regular-season stage',
        });
      }
      if (checkpoint.pendingDecision === null) {
        context.addIssue({
          code: 'custom',
          path: ['pendingDevelopment'],
          message: 'an in-season skill offer must ride with a queued pregame decision',
        });
      } else {
        const decision = checkpoint.pendingDecision;
        if (
          development.fixtureId !== decision.fixtureId ||
          development.scheduleOrder !== decision.scheduleOrder ||
          development.playerId !== decision.playerId ||
          development.seasonKey !== decision.seasonKey
        ) {
          context.addIssue({
            code: 'custom',
            path: ['pendingDevelopment'],
            message: 'an in-season skill offer must match its queued pregame decision',
          });
        }
      }
    }
    const completeFields = [
      checkpoint.championFranchiseId,
      checkpoint.runnerUpFranchiseId,
      checkpoint.summaryId,
      checkpoint.completedAtIso,
    ];
    if (checkpoint.stage === 'complete') {
      if (completeFields.some((field) => field === null)) {
        context.addIssue({
          code: 'custom',
          path: ['stage'],
          message: 'a completed season must store its champion and summary',
        });
      }
    } else if (completeFields.some((field) => field !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['stage'],
        message: 'an unfinished season cannot store a champion or summary',
      });
    }
    if (checkpoint.stage === 'regular-season' && checkpoint.playoffGamesPlayed !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['playoffGamesPlayed'],
        message: 'a regular season cannot have playoff games',
      });
    }
  });
export type HoopLegacySeasonCheckpoint = z.infer<typeof hoopLegacySeasonCheckpointSchema>;

const hoopLegacyPlayoffTeamGameStatsSchema = z
  .object({
    franchiseId: franchiseIdSchema,
    points: z.number().int().nonnegative(),
    possessions: z.number().int().nonnegative(),
    periods: z.array(z.number().int().nonnegative()).min(4).max(12),
  })
  .strict();

const hoopLegacyPlayoffPlayerStatsSideSchema = z
  .array(fullCourtPlayerGameStatsSchema)
  .max(HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM)
  .superRefine((players, context) => {
    const ids = new Set<string>();
    for (const [index, player] of players.entries()) {
      if (ids.has(player.playerId)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'playerId'],
          message: `player ${player.playerId} appears more than once on one side`,
        });
      }
      ids.add(player.playerId);
    }
  });

/** One settled postseason game with the same compact box the regular season stores. */
export const hoopLegacyPlayoffGameFactsSchema = z
  .object({
    factsVersion: z.literal(HOOP_LEGACY_PLAYOFF_GAME_FACTS_SCHEMA_VERSION),
    gameId: idSchema,
    seasonKey: seasonKeySchema,
    round: z.number().int().min(1).max(NBA_PLAYOFF_ROUNDS),
    seriesSlot: z.number().int().min(0).max(7),
    gameOrdinal: z.number().int().min(1).max(NBA_PLAYOFF_SERIES_MAX_GAMES),
    homeFranchiseId: franchiseIdSchema,
    awayFranchiseId: franchiseIdSchema,
    winnerFranchiseId: franchiseIdSchema,
    homePoints: z.number().int().nonnegative(),
    awayPoints: z.number().int().nonnegative(),
    overtimePeriods: z.number().int().min(0).max(8),
    /** Absolute league day for this game, continuing after the regular season. */
    dayOffset: z.number().int().nonnegative(),
    outcome: hoopLegacyGameOutcomeSchema,
    forfeitFranchiseIds: z.array(franchiseIdSchema).max(2),
    health: hoopLegacyFixtureHealthSchema,
    injuries: z.array(hoopLegacyInjuryEventSchema),
    teamStats: z
      .object({
        home: hoopLegacyPlayoffTeamGameStatsSchema,
        away: hoopLegacyPlayoffTeamGameStatsSchema,
      })
      .strict(),
    playerStats: z
      .object({
        home: hoopLegacyPlayoffPlayerStatsSideSchema,
        away: hoopLegacyPlayoffPlayerStatsSideSchema,
      })
      .strict(),
    /** The controlled athlete's resolved pregame plan when one was supplied. */
    approach: hoopLegacyAppliedApproachSchema.nullable(),
  })
  .strict()
  .superRefine((facts, context) => {
    if (facts.homeFranchiseId === facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        message: 'a playoff game cannot include the same franchise twice',
      });
    }
    if (facts.homePoints === facts.awayPoints) {
      context.addIssue({ code: 'custom', message: 'a completed playoff game cannot end tied' });
    }
    const winner =
      facts.homePoints > facts.awayPoints ? facts.homeFranchiseId : facts.awayFranchiseId;
    if (facts.winnerFranchiseId !== winner) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'playoff winner disagrees with the score',
      });
    }
    if (
      facts.teamStats.home.franchiseId !== facts.homeFranchiseId ||
      facts.teamStats.away.franchiseId !== facts.awayFranchiseId ||
      facts.teamStats.home.points !== facts.homePoints ||
      facts.teamStats.away.points !== facts.awayPoints
    ) {
      context.addIssue({
        code: 'custom',
        path: ['teamStats'],
        message: 'playoff team facts must match the fixture and score',
      });
    }
    for (const side of ['home', 'away'] as const) {
      const team = facts.teamStats[side];
      if (
        team.periods.length !== 4 + facts.overtimePeriods ||
        team.periods.reduce((sum, points) => sum + points, 0) !== team.points
      ) {
        context.addIssue({
          code: 'custom',
          path: ['teamStats', side, 'periods'],
          message: 'playoff period scoring must reconcile with the team score',
        });
      }
      if (facts.outcome === 'played') {
        const playerPoints = facts.playerStats[side].reduce((sum, line) => sum + line.points, 0);
        if (facts.playerStats[side].length < 5) {
          context.addIssue({
            code: 'custom',
            path: ['playerStats', side],
            message: 'a played playoff game needs at least five player lines per side',
          });
        }
        if (playerPoints !== team.points) {
          context.addIssue({
            code: 'custom',
            path: ['playerStats', side],
            message: 'playoff player points must reconcile with the team score',
          });
        }
      } else if (facts.playerStats[side].length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['playerStats', side],
          message: 'a playoff forfeit does not create player box stats',
        });
      }
    }
    const playerIds = [...facts.playerStats.home, ...facts.playerStats.away].map(
      (player) => player.playerId,
    );
    if (new Set(playerIds).size !== playerIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['playerStats'],
        message: 'a player cannot appear on both sides of one playoff game',
      });
    }
    if (facts.health.home.teamId !== facts.homeFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['health', 'home', 'teamId'],
        message: 'home health must belong to the home franchise',
      });
    }
    if (facts.health.away.teamId !== facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['health', 'away', 'teamId'],
        message: 'away health must belong to the away franchise',
      });
    }
    for (const side of ['home', 'away'] as const) {
      if (facts.health[side].throughDay !== facts.dayOffset) {
        context.addIssue({
          code: 'custom',
          path: ['health', side, 'throughDay'],
          message: 'health must be current through the playoff game day',
        });
      }
    }
    for (const [index, injury] of facts.injuries.entries()) {
      if (injury.teamId !== facts.homeFranchiseId && injury.teamId !== facts.awayFranchiseId) {
        context.addIssue({
          code: 'custom',
          path: ['injuries', index, 'teamId'],
          message: 'an injury must belong to one of the playoff teams',
        });
      }
      if (injury.onsetDay !== facts.dayOffset) {
        context.addIssue({
          code: 'custom',
          path: ['injuries', index, 'onsetDay'],
          message: 'an injury must occur on the playoff game day',
        });
      }
    }
    const forfeiting = new Set(facts.forfeitFranchiseIds);
    if (forfeiting.size !== facts.forfeitFranchiseIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['forfeitFranchiseIds'],
        message: 'a forfeit cannot repeat the same franchise',
      });
    }
    for (const forfeitId of forfeiting) {
      if (forfeitId !== facts.homeFranchiseId && forfeitId !== facts.awayFranchiseId) {
        context.addIssue({
          code: 'custom',
          path: ['forfeitFranchiseIds'],
          message: `forfeit references unknown franchise ${forfeitId}`,
        });
      }
    }
    if (facts.outcome === 'played') {
      if (facts.forfeitFranchiseIds.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['forfeitFranchiseIds'],
          message: 'a played playoff game cannot record a forfeit',
        });
      }
      return;
    }
    if (facts.forfeitFranchiseIds.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['forfeitFranchiseIds'],
        message: 'a playoff forfeit must name the short-handed side',
      });
    }
    if (facts.injuries.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['injuries'],
        message: 'a playoff forfeit does not draw new injuries',
      });
    }
    const homeForfeited = forfeiting.has(facts.homeFranchiseId);
    const awayForfeited = forfeiting.has(facts.awayFranchiseId);
    if (homeForfeited && awayForfeited) {
      if (facts.winnerFranchiseId !== facts.homeFranchiseId) {
        context.addIssue({
          code: 'custom',
          path: ['winnerFranchiseId'],
          message: 'a double forfeit is settled by the home side',
        });
      }
    } else if (homeForfeited && facts.winnerFranchiseId !== facts.awayFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'the non-forfeiting side must win',
      });
    } else if (awayForfeited && facts.winnerFranchiseId !== facts.homeFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['winnerFranchiseId'],
        message: 'the non-forfeiting side must win',
      });
    }
    const loserPoints =
      facts.winnerFranchiseId === facts.homeFranchiseId ? facts.awayPoints : facts.homePoints;
    if (loserPoints !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['homePoints'],
        message: 'a forfeit awards no points to the short-handed side',
      });
    }
  });
export type HoopLegacyPlayoffGameFacts = z.infer<typeof hoopLegacyPlayoffGameFactsSchema>;

export { hoopLegacyPlayerTotalsSchema };
export type { HoopLegacyPlayerTotals } from './hoop-legacy-totals.ts';

export const hoopLegacyAwardWinnerSchema = z
  .object({
    awardId: z.enum(['mvp', 'dpoy', 'sixth-man', 'scoring-champ', 'finals-mvp']),
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    franchiseId: franchiseIdSchema,
    score: z.number(),
    summary: z.string().min(1).max(256),
  })
  .strict();
export type HoopLegacyAwardWinner = z.infer<typeof hoopLegacyAwardWinnerSchema>;

export const hoopLegacyAwardLeaderSchema = z
  .object({
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    franchiseId: franchiseIdSchema,
    value: z.number(),
  })
  .strict();
export type HoopLegacyAwardLeader = z.infer<typeof hoopLegacyAwardLeaderSchema>;

export const hoopLegacySeasonAwardsSchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION),
    mvp: hoopLegacyAwardWinnerSchema.nullable(),
    defensivePlayerOfTheYear: hoopLegacyAwardWinnerSchema.nullable(),
    sixthManOfTheYear: hoopLegacyAwardWinnerSchema.nullable(),
    scoringChampion: hoopLegacyAwardWinnerSchema.nullable(),
    finalsMvp: hoopLegacyAwardWinnerSchema.nullable(),
    allLeagueFirst: z.array(playerIdSchema).max(5),
    allLeagueSecond: z.array(playerIdSchema).max(5),
    leaders: z
      .object({
        scoring: z.array(hoopLegacyAwardLeaderSchema).max(5),
        rebounding: z.array(hoopLegacyAwardLeaderSchema).max(5),
        assists: z.array(hoopLegacyAwardLeaderSchema).max(5),
        steals: z.array(hoopLegacyAwardLeaderSchema).max(5),
        blocks: z.array(hoopLegacyAwardLeaderSchema).max(5),
        threes: z.array(hoopLegacyAwardLeaderSchema).max(5),
      })
      .strict(),
  })
  .strict();
export type HoopLegacySeasonAwards = z.infer<typeof hoopLegacySeasonAwardsSchema>;

export const hoopLegacyPlayerSeasonSummarySchema = z
  .object({
    playerId: playerIdSchema,
    displayName: z.string().min(1).max(96),
    franchiseId: franchiseIdSchema.nullable(),
    role: hoopLegacyCareerRoleSchema.nullable(),
    seasonKey: seasonKeySchema,
    regularSeason: hoopLegacyPlayerTotalsSchema,
    playoffs: hoopLegacyPlayerTotalsSchema,
    totals: hoopLegacyPlayerTotalsSchema,
    career: z
      .object({
        regularSeason: hoopLegacyPlayerTotalsSchema,
        playoffs: hoopLegacyPlayerTotalsSchema,
        totals: hoopLegacyPlayerTotalsSchema,
      })
      .strict(),
  })
  .strict();
export type HoopLegacyPlayerSeasonSummary = z.infer<typeof hoopLegacyPlayerSeasonSummarySchema>;

export const hoopLegacySeasonSummarySchema = z
  .object({
    schemaVersion: z.literal(HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION),
    summaryId: idSchema,
    universeId: idSchema,
    seasonKey: seasonKeySchema,
    completedAtIso: z.iso.datetime(),
    championFranchiseId: franchiseIdSchema,
    runnerUpFranchiseId: franchiseIdSchema,
    standings: fullCourtStandingsSchema,
    awards: hoopLegacySeasonAwardsSchema,
    controlledPlayer: hoopLegacyPlayerSeasonSummarySchema.nullable(),
    teamRecord: z
      .object({
        franchiseId: franchiseIdSchema,
        wins: z.number().int().nonnegative(),
        losses: z.number().int().nonnegative(),
        seed: z.number().int().min(1).max(15),
        qualified: z.boolean(),
        playoffWins: z.number().int().nonnegative(),
        playoffLosses: z.number().int().nonnegative(),
      })
      .strict()
      .nullable(),
  })
  .strict()
  .superRefine((summary, context) => {
    if (summary.championFranchiseId === summary.runnerUpFranchiseId) {
      context.addIssue({
        code: 'custom',
        path: ['runnerUpFranchiseId'],
        message: 'the champion and runner-up must be different franchises',
      });
    }
    if (summary.controlledPlayer !== null) {
      if (summary.controlledPlayer.seasonKey !== summary.seasonKey) {
        context.addIssue({
          code: 'custom',
          path: ['controlledPlayer', 'seasonKey'],
          message: 'the controlled player summary must belong to the season',
        });
      }
      if (summary.teamRecord !== null && summary.controlledPlayer.franchiseId !== null) {
        if (summary.teamRecord.franchiseId !== summary.controlledPlayer.franchiseId) {
          context.addIssue({
            code: 'custom',
            path: ['teamRecord', 'franchiseId'],
            message: 'the team record must belong to the controlled player',
          });
        }
      }
    }
  });
export type HoopLegacySeasonSummary = z.infer<typeof hoopLegacySeasonSummarySchema>;

/**
 * Stable digest of a validated commit input. A season command row keeps the
 * original typed command and this digest instead of a second copy of the
 * universe, facts, and checkpoint the commit produced. Replay conflict checks
 * still compare the exact commit input through the digest.
 */
export const hoopLegacyCommitDigestSchema = z.string().regex(/^[0-9a-f]{32}$/);
export type HoopLegacyCommitDigest = z.infer<typeof hoopLegacyCommitDigestSchema>;

export function hoopLegacyCommitDigest(input: unknown): string {
  return seasonDigestHex(canonicalJson(input));
}

export const hoopLegacySeasonBatchCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    expectedFixtureIndex: z.number().int().min(0).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    commandId: commandIdSchema,
    maxFixtures: z.number().int().min(1).max(64),
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacySeasonBatchCommand = z.infer<typeof hoopLegacySeasonBatchCommandSchema>;

export const hoopLegacySeasonBatchReceiptSchema = z
  .object({
    commandId: commandIdSchema,
    universeId: idSchema,
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().positive(),
    fixtureIndexBefore: z.number().int().nonnegative(),
    fixtureIndexAfter: z.number().int().nonnegative(),
    fixtureIds: z.array(idSchema).max(64),
    pendingDecisionId: idSchema.nullable(),
    stage: hoopLegacySeasonStageSchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((receipt, context) => {
    if (receipt.revisionAfter !== receipt.revisionBefore + Math.max(1, receipt.fixtureIds.length)) {
      context.addIssue({
        code: 'custom',
        path: ['revisionAfter'],
        message: 'a season batch must advance by its committed fixture count',
      });
    }
    if (receipt.fixtureIndexAfter !== receipt.fixtureIndexBefore + receipt.fixtureIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['fixtureIndexAfter'],
        message: 'a season batch must advance by its committed fixture count',
      });
    }
  });
export type HoopLegacySeasonBatchReceipt = z.infer<typeof hoopLegacySeasonBatchReceiptSchema>;

export const hoopLegacyPregameChoiceCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    decisionId: idSchema,
    approach: hoopLegacyApproachSchema,
    /** V1.5 queued skill selection; omitted or null when the offer is skipped. */
    development: hoopLegacyDevelopmentSelectionSchema.nullable().optional(),
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyPregameChoiceCommand = z.infer<typeof hoopLegacyPregameChoiceCommandSchema>;

export const hoopLegacyPregameChoiceReceiptSchema = z
  .object({
    commandId: commandIdSchema,
    universeId: idSchema,
    decisionId: idSchema,
    phase: z.enum(['regular-season', 'postseason']),
    fixtureId: idSchema,
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().positive(),
    approach: hoopLegacyApproachSchema,
    playerId: playerIdSchema,
    franchiseId: franchiseIdSchema,
    applied: hoopLegacyAppliedApproachSchema,
    /** Present when the choice also resolved a queued in-season skill block. */
    development: hoopLegacyDevelopmentRecapSchema.nullable().optional(),
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((receipt, context) => {
    if (receipt.revisionAfter !== receipt.revisionBefore + 1) {
      context.addIssue({
        code: 'custom',
        path: ['revisionAfter'],
        message: 'a pregame choice must advance one revision',
      });
    }
    if (
      receipt.playerId !== receipt.applied.playerId ||
      receipt.approach !== receipt.applied.approach
    ) {
      context.addIssue({
        code: 'custom',
        path: ['applied'],
        message: 'a choice receipt must describe the applied approach',
      });
    }
    if (receipt.development != null && receipt.development.playerId !== receipt.playerId) {
      context.addIssue({
        code: 'custom',
        path: ['development'],
        message: 'a development recap must belong to the chosen athlete',
      });
    }
  });
export type HoopLegacyPregameChoiceReceipt = z.infer<typeof hoopLegacyPregameChoiceReceiptSchema>;

export const hoopLegacySeasonBatchCommitInputSchema = z
  .object({
    command: hoopLegacySeasonBatchCommandSchema,
    universe: hoopLegacyUniverseSchema,
    checkpoint: hoopLegacySeasonCheckpointSchema,
    facts: z.array(hoopLegacyGameFactsSchema).max(64),
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, checkpoint, facts } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + Math.max(1, facts.length)) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a season batch must advance by its committed fixture count',
      });
    }
    if (
      universe.nextFixtureIndex !== command.expectedFixtureIndex + facts.length ||
      command.expectedFixtureIndex > universe.nextFixtureIndex
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'nextFixtureIndex'],
        message: 'a season batch must commit the contiguous fixtures it names',
      });
    }
    if (
      checkpoint.universeId !== universe.universeId ||
      checkpoint.seasonKey !== universe.seasonKey
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint'],
        message: 'the season checkpoint must belong to the universe and season',
      });
    }
    if (
      checkpoint.pendingDecision !== null &&
      checkpoint.pendingDecision.phase !== 'regular-season'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'pendingDecision', 'phase'],
        message: 'a season batch may only stop at a regular-season decision',
      });
    }
    if (
      checkpoint.pendingDecision !== null &&
      checkpoint.pendingDecision.scheduleOrder !== universe.nextFixtureIndex
    ) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'pendingDecision', 'scheduleOrder'],
        message: 'a pending decision must point at the next scheduled fixture',
      });
    }
    const pendingDevelopment = checkpoint.pendingDevelopment ?? null;
    if (pendingDevelopment !== null) {
      if (checkpoint.pendingDecision === null) {
        context.addIssue({
          code: 'custom',
          path: ['checkpoint', 'pendingDevelopment'],
          message: 'a queued skill offer must ride with a pending pregame decision',
        });
      } else if (
        pendingDevelopment.scheduleOrder !== universe.nextFixtureIndex ||
        pendingDevelopment.fixtureId !== checkpoint.pendingDecision.fixtureId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['checkpoint', 'pendingDevelopment'],
          message: 'a queued skill offer must point at the next scheduled fixture',
        });
      }
    }
    facts.forEach((fact, index) => {
      if (fact.scheduleOrder !== command.expectedFixtureIndex + index) {
        context.addIssue({
          code: 'custom',
          path: ['facts', index, 'scheduleOrder'],
          message: 'committed facts must be in contiguous schedule order',
        });
      }
    });
  });
export type HoopLegacySeasonBatchCommitInput = z.infer<
  typeof hoopLegacySeasonBatchCommitInputSchema
>;

export const hoopLegacyPregameChoiceCommitInputSchema = z
  .object({
    command: hoopLegacyPregameChoiceCommandSchema,
    universe: hoopLegacyUniverseSchema,
    checkpoint: hoopLegacySeasonCheckpointSchema,
    decision: hoopLegacyPregameDecisionSchema,
    facts: hoopLegacyGameFactsSchema,
    applied: hoopLegacyAppliedApproachSchema,
    /**
     * The queued offer and its committed recap, present only when the player
     * selected a skill. Omitting it clears the offer without a rating change.
     */
    development: z
      .object({
        offer: hoopLegacyDevelopmentOfferSchema,
        outcome: hoopLegacyDevelopmentRecapSchema,
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((input, context) => {
    const { universe, checkpoint, decision, facts, applied, development } = input;
    if (decision.phase !== 'regular-season') {
      context.addIssue({
        code: 'custom',
        path: ['decision', 'phase'],
        message: 'a regular-season choice needs a regular-season decision',
      });
    }
    if (applied.playerId !== decision.playerId || applied.approach !== input.command.approach) {
      context.addIssue({
        code: 'custom',
        path: ['applied'],
        message: 'the applied approach must match the chosen decision and option',
      });
    }
    if (input.command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== input.command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a pregame choice must advance one revision',
      });
    }
    if (universe.nextFixtureIndex !== (decision.scheduleOrder ?? -1) + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'nextFixtureIndex'],
        message: 'a regular-season choice must commit its scheduled fixture',
      });
    }
    if (facts.fixtureId !== decision.fixtureId || facts.scheduleOrder !== decision.scheduleOrder) {
      context.addIssue({
        code: 'custom',
        path: ['facts'],
        message: 'committed facts must describe the chosen fixture',
      });
    }
    if (checkpoint.pendingDecision !== null) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'pendingDecision'],
        message: 'resolving a choice must clear the pending decision',
      });
    }
    if (checkpoint.pendingDevelopment != null) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'pendingDevelopment'],
        message: 'resolving a choice must clear the queued skill offer',
      });
    }
    const selected = input.command.development ?? null;
    if (selected === null) {
      if (development != null) {
        context.addIssue({
          code: 'custom',
          path: ['development'],
          message: 'a development recap needs a selected skill in the command',
        });
      }
    } else if (development == null) {
      context.addIssue({
        code: 'custom',
        path: ['development'],
        message: 'a selected skill must commit its development recap',
      });
    } else {
      const { offer, outcome } = development;
      const option = offer.options.find((candidate) => candidate.rating === selected.rating);
      if (selected.offerId !== offer.offerId || option === undefined) {
        context.addIssue({
          code: 'custom',
          path: ['development', 'offer'],
          message: 'the committed development recap must use the queued offer',
        });
      } else if (
        outcome.offerId !== offer.offerId ||
        outcome.playerId !== offer.playerId ||
        outcome.rating !== selected.rating ||
        outcome.before !== option.current ||
        outcome.cap !== option.cap
      ) {
        context.addIssue({
          code: 'custom',
          path: ['development', 'outcome'],
          message: 'the development recap must describe the selected queued skill',
        });
      }
      if (
        offer.fixtureId !== decision.fixtureId ||
        offer.scheduleOrder !== decision.scheduleOrder ||
        offer.playerId !== decision.playerId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['development', 'offer'],
          message: 'the queued skill offer must belong to the chosen fixture',
        });
      }
    }
  });
export type HoopLegacyPregameChoiceCommitInput = z.infer<
  typeof hoopLegacyPregameChoiceCommitInputSchema
>;

export const hoopLegacyPlayoffBatchCommandSchema = z
  .object({
    universeId: idSchema,
    expectedRevision: z.number().int().nonnegative(),
    expectedPlayoffGames: z.number().int().nonnegative().max(120),
    commandId: commandIdSchema,
    maxGames: z.number().int().min(1).max(30),
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyPlayoffBatchCommand = z.infer<typeof hoopLegacyPlayoffBatchCommandSchema>;

export const hoopLegacyPlayoffBatchReceiptSchema = z
  .object({
    commandId: commandIdSchema,
    universeId: idSchema,
    revisionBefore: z.number().int().nonnegative(),
    revisionAfter: z.number().int().positive(),
    playoffGamesBefore: z.number().int().nonnegative(),
    playoffGamesAfter: z.number().int().nonnegative(),
    gameIds: z.array(idSchema).max(30),
    pendingDecisionId: idSchema.nullable(),
    championFranchiseId: franchiseIdSchema.nullable(),
    summaryId: idSchema.nullable(),
    stage: hoopLegacySeasonStageSchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict()
  .superRefine((receipt, context) => {
    if (receipt.revisionAfter !== receipt.revisionBefore + 1) {
      context.addIssue({
        code: 'custom',
        path: ['revisionAfter'],
        message: 'a playoff batch must advance one revision',
      });
    }
    if (receipt.playoffGamesAfter !== receipt.playoffGamesBefore + receipt.gameIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['playoffGamesAfter'],
        message: 'a playoff batch must advance by its committed game count',
      });
    }
  });
export type HoopLegacyPlayoffBatchReceipt = z.infer<typeof hoopLegacyPlayoffBatchReceiptSchema>;

export const hoopLegacyPlayoffBatchCommitInputSchema = z
  .object({
    command: hoopLegacyPlayoffBatchCommandSchema,
    universe: hoopLegacyUniverseSchema,
    checkpoint: hoopLegacySeasonCheckpointSchema,
    facts: z.array(hoopLegacyPlayoffGameFactsSchema).max(30),
    /** Written in the same transaction as the season's final playoff game. */
    summary: hoopLegacySeasonSummarySchema.nullable(),
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, checkpoint, facts, summary } = input;
    if (command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a playoff batch must advance one revision',
      });
    }
    if (universe.nextFixtureIndex !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'nextFixtureIndex'],
        message: 'the postseason requires a complete regular season',
      });
    }
    if (checkpoint.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint'],
        message: 'the season checkpoint must belong to the universe',
      });
    }
    if (checkpoint.playoffGamesPlayed !== command.expectedPlayoffGames + facts.length) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'playoffGamesPlayed'],
        message: 'a playoff batch must advance by its committed game count',
      });
    }
    if (checkpoint.stage === 'complete') {
      if (summary === null) {
        context.addIssue({
          code: 'custom',
          path: ['summary'],
          message: 'a completed season must write its summary in the same transaction',
        });
      } else if (
        summary.universeId !== universe.universeId ||
        summary.seasonKey !== universe.seasonKey ||
        summary.championFranchiseId !== checkpoint.championFranchiseId ||
        summary.summaryId !== checkpoint.summaryId ||
        summary.runnerUpFranchiseId !== checkpoint.runnerUpFranchiseId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['summary'],
          message: 'the season summary must match the completed checkpoint',
        });
      }
    } else if (summary !== null) {
      context.addIssue({
        code: 'custom',
        path: ['summary'],
        message: 'an unfinished postseason cannot write a season summary',
      });
    }
    if (checkpoint.pendingDecision !== null) {
      if (checkpoint.pendingDecision.phase !== 'postseason') {
        context.addIssue({
          code: 'custom',
          path: ['checkpoint', 'pendingDecision', 'phase'],
          message: 'a playoff batch may only stop at a postseason decision',
        });
      }
      if (checkpoint.pendingDecision.round === null) {
        context.addIssue({
          code: 'custom',
          path: ['checkpoint', 'pendingDecision', 'round'],
          message: 'a postseason decision needs a round',
        });
      }
    }
    facts.forEach((fact, index) => {
      if (fact.seasonKey !== universe.seasonKey) {
        context.addIssue({
          code: 'custom',
          path: ['facts', index, 'seasonKey'],
          message: 'playoff facts must belong to the universe season',
        });
      }
    });
  });
export type HoopLegacyPlayoffBatchCommitInput = z.infer<
  typeof hoopLegacyPlayoffBatchCommitInputSchema
>;

export const hoopLegacyPlayoffPregameChoiceCommitInputSchema = z
  .object({
    command: hoopLegacyPregameChoiceCommandSchema,
    universe: hoopLegacyUniverseSchema,
    checkpoint: hoopLegacySeasonCheckpointSchema,
    decision: hoopLegacyPregameDecisionSchema,
    facts: hoopLegacyPlayoffGameFactsSchema,
    applied: hoopLegacyAppliedApproachSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { universe, checkpoint, decision, facts, applied } = input;
    if (decision.phase !== 'postseason') {
      context.addIssue({
        code: 'custom',
        path: ['decision', 'phase'],
        message: 'a playoff choice needs a postseason decision',
      });
    }
    if (applied.playerId !== decision.playerId || applied.approach !== input.command.approach) {
      context.addIssue({
        code: 'custom',
        path: ['applied'],
        message: 'the applied approach must match the chosen decision and option',
      });
    }
    if (input.command.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command and universe must name the same universe',
      });
    }
    if (universe.revision !== input.command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'a playoff choice must advance one revision',
      });
    }
    if (universe.nextFixtureIndex !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'nextFixtureIndex'],
        message: 'a playoff choice requires a complete regular season',
      });
    }
    if (
      facts.gameId !== decision.fixtureId ||
      facts.round !== decision.round ||
      facts.seriesSlot !== decision.seriesSlot ||
      facts.gameOrdinal !== decision.gameOrdinal
    ) {
      context.addIssue({
        code: 'custom',
        path: ['facts'],
        message: 'committed playoff facts must describe the chosen game',
      });
    }
    if (checkpoint.pendingDecision !== null) {
      context.addIssue({
        code: 'custom',
        path: ['checkpoint', 'pendingDecision'],
        message: 'resolving a choice must clear the pending decision',
      });
    }
  });
export type HoopLegacyPlayoffPregameChoiceCommitInput = z.infer<
  typeof hoopLegacyPlayoffPregameChoiceCommitInputSchema
>;
