import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { NBA_REGULAR_SEASON_GAMES_PER_TEAM, NBA_TEAM_COUNT } from './nba-league-format.ts';
import { fullCourtTeamHealthSchema } from './full-court-health.ts';
import { idSchema, seedSchema } from './ids.ts';
import { nonnegativeIntegerSchema, playerCountingTotalsShape } from './schema-primitives.ts';

export const FULL_COURT_SEASON_SAVE_SCHEMA_VERSION = 2;

/**
 * Perk charges that depend on games already played. The checkpoint is the owner
 * because it is committed once per slot and survives reload.
 */
export const fullCourtPerkRuntimeSchema = z.object({
  insuranceUsedSlot: z.number().int().nonnegative().optional(),
  insuranceUsedPlayoffGame: z.number().int().nonnegative().optional(),
  filmUsedSlot: z.number().int().nonnegative().optional(),
  filmUsedSeriesIds: z.array(z.string().min(1).max(64)).max(64).optional(),
});

export const fullCourtSeasonAiCheckpointSchema = z
  .object({
    schemaVersion: z.literal(FULL_COURT_SEASON_SAVE_SCHEMA_VERSION),
    runId: idSchema,
    lockDigest: seedSchema,
    completedThroughSlot: z.number().int().min(0).max(NBA_REGULAR_SEASON_GAMES_PER_TEAM),
    healthByTeam: z.record(z.string().min(1), fullCourtTeamHealthSchema),
    perkRuntime: fullCourtPerkRuntimeSchema.optional(),
  })
  .refine((checkpoint) => {
    const teams = Object.entries(checkpoint.healthByTeam);
    return (
      teams.length <= (checkpoint.completedThroughSlot === 0 ? 0 : NBA_TEAM_COUNT) &&
      teams.every(([teamId, health]) => health.teamId === teamId)
    );
  }, 'Full Court checkpoint health must match its team keys');

export const fullCourtSeasonCheckpointSchema = fullCourtSeasonAiCheckpointSchema.refine(
  (checkpoint) =>
    Object.keys(checkpoint.healthByTeam).length ===
    (checkpoint.completedThroughSlot === 0 ? 0 : NBA_TEAM_COUNT),
  'Full Court checkpoint health must cover the completed slot',
);
export type FullCourtSeasonCheckpoint = z.infer<typeof fullCourtSeasonCheckpointSchema>;

const sideSchema = z.enum(['home', 'away']);

export const FULL_COURT_LINEUP_SUMMARY_VERSION = 2;
/** Above this many distinct user lineups per game, the smallest groups are omitted and counted. */
export const FULL_COURT_MAX_GAME_LINEUP_FACTS = 64;
/** Distinct home/away five combinations retained for possession-level impact. */
export const FULL_COURT_MAX_GAME_LINEUP_PAIRS = 256;

const lineupTotalsShape = {
  seconds: nonnegativeIntegerSchema,
  offensivePossessions: nonnegativeIntegerSchema,
  defensivePossessions: nonnegativeIntegerSchema,
  /** Signed live points; technicals are recorded in tape order. */
  pointsFor: z.number().int(),
  pointsAgainst: z.number().int(),
};

/**
 * One actual five recorded for the user's game. `playerIds` is the canonical
 * sorted identity, so a unit that breaks and returns is the same fact. Players
 * are carried for display only.
 */
export const fullCourtLineupFactSchema = z
  .object({
    playerIds: z.array(z.string().min(1).max(64)).min(5).max(10),
    players: z
      .array(
        z.object({
          playerId: z.string().min(1).max(64),
          displayName: z.string().min(1).max(96),
        }),
      )
      .min(5)
      .max(10),
    ...lineupTotalsShape,
  })
  .superRefine((fact, context) => {
    const sorted = [...fact.playerIds].sort();
    if (fact.playerIds.some((playerId, index) => playerId !== sorted[index])) {
      addIssue(context, ['playerIds'], 'Lineup player ids must use canonical sorted order');
    }
    if (new Set(fact.playerIds).size !== fact.playerIds.length) {
      addIssue(context, ['playerIds'], 'Lineup player ids must be unique');
    }
    if (
      fact.players.length !== fact.playerIds.length ||
      fact.players.some((player, index) => player.playerId !== fact.playerIds[index])
    ) {
      addIssue(context, ['players'], 'Lineup players must match the canonical player ids in order');
    }
  });

export const fullCourtLineupOmittedSchema = z.object({
  lineups: nonnegativeIntegerSchema,
  ...lineupTotalsShape,
});

const lineupPairTotalsShape = {
  homePossessions: nonnegativeIntegerSchema,
  awayPossessions: nonnegativeIntegerSchema,
  homePoints: z.number().int(),
  awayPoints: z.number().int(),
  /** Possession events inside this unit pairing, used for mechanism breakdowns. */
  homeFga: nonnegativeIntegerSchema.default(0),
  awayFga: nonnegativeIntegerSchema.default(0),
  homeFta: nonnegativeIntegerSchema.default(0),
  awayFta: nonnegativeIntegerSchema.default(0),
  homeTurnovers: nonnegativeIntegerSchema.default(0),
  awayTurnovers: nonnegativeIntegerSchema.default(0),
  homeAssists: nonnegativeIntegerSchema.default(0),
  awayAssists: nonnegativeIntegerSchema.default(0),
};

/**
 * Ten players who shared the floor, with both sides' possessions and points.
 * This is the possession-level input for lineup-adjusted impact. The ids are
 * canonical so a pair that reassembles later is still one fact.
 */
export const fullCourtLineupPairFactSchema = z
  .object({
    homePlayerIds: z.array(z.string().min(1).max(64)).min(5).max(10),
    awayPlayerIds: z.array(z.string().min(1).max(64)).min(5).max(10),
    ...lineupPairTotalsShape,
  })
  .superRefine((fact, context) => {
    for (const [path, ids] of [
      ['homePlayerIds', fact.homePlayerIds],
      ['awayPlayerIds', fact.awayPlayerIds],
    ] as const) {
      const sorted = [...ids].sort();
      if (ids.some((id, index) => id !== sorted[index])) {
        addIssue(context, [path], 'Lineup pair ids must use canonical sorted order');
      }
      if (new Set(ids).size !== ids.length) {
        addIssue(context, [path], 'Lineup pair ids must be unique');
      }
    }
  });

export const fullCourtLineupPairOmittedSchema = z.object({
  pairs: nonnegativeIntegerSchema,
  ...lineupPairTotalsShape,
});

/**
 * Compact per-game lineup facts for the user fixture only. AI boxes and full
 * tapes are never retained in season scores. `omitted` keeps dropped rows
 * transparent so totals still reconcile.
 */
export const fullCourtGameLineupsSchema = z
  .object({
    version: z.literal(FULL_COURT_LINEUP_SUMMARY_VERSION),
    side: sideSchema,
    sampleThreshold: z.number().int().nonnegative(),
    lineups: z.array(fullCourtLineupFactSchema).max(FULL_COURT_MAX_GAME_LINEUP_FACTS),
    omitted: fullCourtLineupOmittedSchema,
    pairs: z.array(fullCourtLineupPairFactSchema).max(FULL_COURT_MAX_GAME_LINEUP_PAIRS),
    omittedPairs: fullCourtLineupPairOmittedSchema,
  })
  .superRefine((summary, context) => {
    const pairKeys = new Set<string>();
    for (const pair of summary.pairs) {
      const key = `${pair.homePlayerIds.join('|')}~${pair.awayPlayerIds.join('|')}`;
      if (pairKeys.has(key)) {
        addIssue(context, ['pairs'], `Lineup pair ${key} appears twice`);
      }
      pairKeys.add(key);
    }
    if (summary.pairs.length === 0 && summary.omittedPairs.pairs === 0) {
      addIssue(context, ['pairs'], 'A recorded lineup summary requires at least one lineup pair');
    }
    const keys = new Set<string>();
    for (const lineup of summary.lineups) {
      const key = lineup.playerIds.join('|');
      if (keys.has(key)) {
        addIssue(context, ['lineups'], `Lineup ${key} appears twice`);
      }
      keys.add(key);
    }
    if (summary.lineups.length === 0 && summary.omitted.lineups === 0) {
      addIssue(context, ['lineups'], 'A recorded lineup summary requires at least one lineup');
    }
  });
export type FullCourtGameLineups = z.infer<typeof fullCourtGameLineupsSchema>;

export const FULL_COURT_ACHIEVEMENT_FACTS_VERSION = 1;

const injuredPlayerIdsSchema = z
  .array(z.string().min(1).max(64))
  .max(12)
  .refine((ids) => new Set(ids).size === ids.length, 'injured players must be unique');

/**
 * Compact per-game facts that cannot be reconstructed from the persisted box
 * score. Kept beside the score so a season can evaluate its achievements
 * without re-simulating games or retaining a playback tape.
 */
export const fullCourtAchievementFactsSchema = z.object({
  version: z.literal(FULL_COURT_ACHIEVEMENT_FACTS_VERSION),
  possessions: z.object({
    home: z.number().int().nonnegative(),
    away: z.number().int().nonnegative(),
  }),
  overtimePeriods: z.number().int().min(0).max(8),
  largestDeficit: z.object({
    home: z.number().int().nonnegative(),
    away: z.number().int().nonnegative(),
  }),
  injuredPlayerIds: z.object({
    home: injuredPlayerIdsSchema,
    away: injuredPlayerIdsSchema,
  }),
  usedDefensiveMatchups: z.boolean().optional(),
});
export type FullCourtAchievementFacts = z.infer<typeof fullCourtAchievementFactsSchema>;

const signedSidePointsSchema = z.object({
  home: z.number().int(),
  away: z.number().int(),
});

const nonnegativeSidePointsSchema = z.object({
  home: z.number().int().nonnegative(),
  away: z.number().int().nonnegative(),
});

export const fullCourtPlayerGameStatsSchema = z.object({
  playerId: z.string().min(1).max(64),
  started: z.boolean(),
  seconds: z.number().int().nonnegative(),
  points: z.number().int(),
  ...playerCountingTotalsShape,
});
export type FullCourtPlayerGameStats = z.infer<typeof fullCourtPlayerGameStatsSchema>;

const fullCourtPlayerGameStatsSideSchema = z
  .array(fullCourtPlayerGameStatsSchema)
  .superRefine((lines, context) => {
    const ids = new Set<string>();
    for (const line of lines) {
      if (ids.has(line.playerId)) {
        addIssue(context, `player ${line.playerId} appears twice`);
      }
      ids.add(line.playerId);
    }
  });

export const fullCourtGamePlayerStatsSchema = z.object({
  home: fullCourtPlayerGameStatsSideSchema,
  away: fullCourtPlayerGameStatsSideSchema,
});
export type FullCourtGamePlayerStats = z.infer<typeof fullCourtGamePlayerStatsSchema>;

/**
 * Signed player-attributed scoring can make a bench or starter subtotal
 * negative. `starterPoints` is the explicit signed component contract for those
 * records; without it the legacy nonnegative accounting checks still apply.
 */
const playedScoreSchema = z
  .object({
    kind: z.literal('played'),
    homePoints: z.number().int().nonnegative(),
    awayPoints: z.number().int().nonnegative(),
    benchPoints: signedSidePointsSchema.optional(),
    benchPlayers: nonnegativeSidePointsSchema.optional(),
    teamBonusPoints: nonnegativeSidePointsSchema.optional(),
    starterPoints: signedSidePointsSchema.optional(),
    /** Present only on the user's played fixture; legacy scores omit it. */
    lineups: fullCourtGameLineupsSchema.optional(),
    /** Compact per-player box stats for season leaders, player averages, and awards. */
    playerStats: fullCourtGamePlayerStatsSchema.optional(),
    /** Additive facts for season achievements; legacy scores omit them. */
    achievementFacts: fullCourtAchievementFactsSchema.optional(),
  })
  .superRefine((score, context) => {
    if (score.starterPoints !== undefined && score.benchPoints === undefined) {
      addIssue(context, ['starterPoints'], 'Signed starter points require bench points');
      return;
    }
    if (score.lineups !== undefined) {
      const side = score.lineups.side;
      const teamPoints = side === 'home' ? score.homePoints : score.awayPoints;
      const opponentPoints = side === 'home' ? score.awayPoints : score.homePoints;
      const pointsFor =
        score.lineups.lineups.reduce((total, lineup) => total + lineup.pointsFor, 0) +
        score.lineups.omitted.pointsFor;
      const pointsAgainst =
        score.lineups.lineups.reduce((total, lineup) => total + lineup.pointsAgainst, 0) +
        score.lineups.omitted.pointsAgainst;
      if (pointsFor !== teamPoints) {
        addIssue(
          context,
          ['lineups', side, 'pointsFor'],
          'Lineup points for must match the team score',
        );
      }
      if (pointsAgainst !== opponentPoints) {
        addIssue(
          context,
          ['lineups', side, 'pointsAgainst'],
          'Lineup points against must match the opponent score',
        );
      }
    }
    for (const side of ['home', 'away'] as const) {
      const playerStats = score.playerStats?.[side];
      if (playerStats !== undefined) {
        const teamPoints = side === 'home' ? score.homePoints : score.awayPoints;
        const statPoints = playerStats.reduce((total, line) => total + line.points, 0);
        if (statPoints !== teamPoints) {
          addIssue(context, ['playerStats', side], 'Player points must sum to the team score');
        }
      }
      const benchPoints = score.benchPoints?.[side];
      if (benchPoints === undefined) continue;
      const teamPoints = side === 'home' ? score.homePoints : score.awayPoints;
      const teamBonusPoints = score.teamBonusPoints?.[side] ?? 0;
      const starterPoints = score.starterPoints?.[side];
      if (starterPoints !== undefined) {
        if (starterPoints + benchPoints + teamBonusPoints !== teamPoints) {
          addIssue(
            context,
            ['starterPoints', side],
            'Starter, bench, and team bonus points must sum to team points',
          );
        }
        continue;
      }
      if (benchPoints < 0) {
        addIssue(context, ['benchPoints', side], 'Signed bench points require starter points');
      } else if (benchPoints + teamBonusPoints > teamPoints) {
        addIssue(
          context,
          ['benchPoints', side],
          'Bench scoring and team bonus cannot exceed team scoring without signed starter points',
        );
      }
    }
    if (score.achievementFacts !== undefined) {
      if (score.achievementFacts.largestDeficit.home > score.awayPoints) {
        addIssue(
          context,
          ['achievementFacts', 'largestDeficit', 'home'],
          'The home deficit cannot exceed the away score',
        );
      }
      if (score.achievementFacts.largestDeficit.away > score.homePoints) {
        addIssue(
          context,
          ['achievementFacts', 'largestDeficit', 'away'],
          'The away deficit cannot exceed the home score',
        );
      }
    }
  });

export const fullCourtScoreOutcomeSchema = z.discriminatedUnion('kind', [
  playedScoreSchema,
  z.object({
    kind: z.literal('forfeit'),
    losingSides: z
      .array(sideSchema)
      .min(1)
      .max(2)
      .refine((sides) => new Set(sides).size === sides.length),
  }),
]);

export const fullCourtSeasonScoreSchema = z
  .object({
    gameId: z.string().min(1),
    slot: z.number().int().min(1).max(NBA_REGULAR_SEASON_GAMES_PER_TEAM),
    homeTeamId: z.string().min(1),
    awayTeamId: z.string().min(1),
    outcome: fullCourtScoreOutcomeSchema,
  })
  .refine(
    (score) =>
      score.homeTeamId !== score.awayTeamId &&
      (score.outcome.kind !== 'played' || score.outcome.homePoints !== score.outcome.awayPoints),
    'Full Court results require distinct teams and a winner in a played game',
  );
export type FullCourtSeasonScore = z.infer<typeof fullCourtSeasonScoreSchema>;
