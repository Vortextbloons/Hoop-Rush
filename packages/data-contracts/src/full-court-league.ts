import { z } from 'zod';
import {
  CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS,
  CAP_RUSH_CONFERENCE_SIZE,
  capRushConferenceSchema,
  capRushDivisionSchema,
  capRushLeagueScheduleEntrySchema,
} from './cap-rush-league.ts';
import { capRushCatalogSourceSchema } from './cap-rush-versions.ts';
import { capRushPlayoffAppliedSchema } from './cap-rush-playoff.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import {
  FULL_COURT_MAX_ROSTER_SIZE,
  FULL_COURT_MIN_ROSTER_SIZE,
  fullCourtCampFocusSchema,
  fullCourtFilmExploitSchema,
} from './full-court-draft.ts';
import {
  fullCourtCoachingRulesSchema,
  fullCourtOffensiveHierarchySchema,
  fullCourtTacticsSchema,
} from './full-court-coaching.ts';
import { fullCourtDefensiveMatchupsSchema } from './full-court-matchups.ts';
import { fullCourtHealthProfileSetSchema } from './full-court-health.ts';
import { idSchema, seedSchema, seasonKeySchema } from './ids.ts';
import { NBA_REGULAR_SEASON_GAMES_PER_TEAM, NBA_TEAM_COUNT } from './nba-league-format.ts';
import { simulationPlayerSchema } from './simulation.ts';

const FULL_COURT_LEAGUE_GAMES = (NBA_TEAM_COUNT * NBA_REGULAR_SEASON_GAMES_PER_TEAM) / 2;

export const fullCourtAvailabilityReasonSchema = z.enum(['injury', 'rest', 'suspension', 'other']);
export type FullCourtAvailabilityReason = z.infer<typeof fullCourtAvailabilityReasonSchema>;

/** Pregame availability, starting energy, and stamina supplied by health systems. */
export const fullCourtAvailabilitySchema = z.object({
  playerId: z.string().min(1).max(64),
  available: z.boolean(),
  reason: fullCourtAvailabilityReasonSchema.optional(),
  /** Starting energy in 0..1; defaults to 1. */
  energy: z.number().min(0).max(1).optional(),
  /** Catalog stamina rating, from the derived health profile. */
  staminaRating: z.number().min(0).max(100).optional(),
  /** Direct 0..1 stamina index; overrides `staminaRating`. */
  stamina: z.number().min(0).max(1).optional(),
});
export type FullCourtAvailabilityEntry = z.infer<typeof fullCourtAvailabilitySchema>;

export const fullCourtRotationUnitInputSchema = z.object({
  name: z.string().min(1).max(64),
  playerIds: z.array(z.string().min(1).max(64)).min(1).max(FULL_COURT_MAX_ROSTER_SIZE),
  plannedMinutes: z.number().int().min(0).optional(),
});
export type FullCourtRotationUnitInput = z.infer<typeof fullCourtRotationUnitInputSchema>;

export const fullCourtRotationPlanInputSchema = z.object({
  startingFive: z.array(z.string().min(1).max(64)).max(5).optional(),
  minuteTargets: z.record(z.string().min(1).max(64), z.number().nonnegative()).optional(),
  substitutionPriority: z.record(z.string().min(1).max(64), z.number()).optional(),
  closingFive: z.array(z.string().min(1).max(64)).max(5).optional(),
  units: z.array(fullCourtRotationUnitInputSchema).max(20).optional(),
  rules: fullCourtCoachingRulesSchema.optional(),
  staggerStars: z.boolean().optional(),
});
export type FullCourtRotationPlanInput = z.infer<typeof fullCourtRotationPlanInputSchema>;

export const fullCourtSeasonTeamSchema = z.object({
  teamId: z.string().min(1).max(64),
  displayName: z.string().min(1).max(96),
  anchorSeason: seasonKeySchema.nullable(),
  roster: z
    .array(simulationPlayerSchema)
    .min(FULL_COURT_MIN_ROSTER_SIZE)
    .max(FULL_COURT_MAX_ROSTER_SIZE),
  rotation: fullCourtRotationPlanInputSchema.optional(),
  tactics: fullCourtTacticsSchema.optional(),
  availability: z.array(fullCourtAvailabilitySchema).max(FULL_COURT_MAX_ROSTER_SIZE).optional(),
  hierarchy: fullCourtOffensiveHierarchySchema.optional(),
  defensiveMatchups: fullCourtDefensiveMatchupsSchema.optional(),
});
export type FullCourtSeasonTeam = z.infer<typeof fullCourtSeasonTeamSchema>;

export const fullCourtLeagueGameSchema = capRushLeagueScheduleEntrySchema.extend({
  dayOffset: z.number().int().nonnegative(),
});
export type FullCourtLeagueGame = z.infer<typeof fullCourtLeagueGameSchema>;

export const fullCourtSeasonSchema = z
  .object({
    runId: idSchema,
    runSeed: seedSchema,
    catalog: capRushCatalogSourceSchema,
    profile: eraSimulationProfileSchema,
    userTeamId: z.string().min(1).max(64),
    teams: z.array(fullCourtSeasonTeamSchema).length(NBA_TEAM_COUNT),
    games: z.array(fullCourtLeagueGameSchema).length(FULL_COURT_LEAGUE_GAMES),
    playoffEffects: z.record(z.string().min(1).max(64), capRushPlayoffAppliedSchema).optional(),
  })
  .superRefine((season, context) => {
    const teamIds = new Set<string>();
    for (const team of season.teams) {
      if (teamIds.has(team.teamId)) {
        context.addIssue({
          code: 'custom',
          path: ['teams'],
          message: `team ${team.teamId} appears twice`,
        });
      }
      teamIds.add(team.teamId);
    }
    if (!teamIds.has(season.userTeamId)) {
      context.addIssue({
        code: 'custom',
        path: ['userTeamId'],
        message: 'the user team must be part of the locked season',
      });
    }
    const gameIds = new Set<string>();
    for (const game of season.games) {
      if (gameIds.has(game.gameId)) {
        context.addIssue({
          code: 'custom',
          path: ['games'],
          message: `fixture ${game.gameId} appears twice`,
        });
      }
      gameIds.add(game.gameId);
      if (!teamIds.has(game.homeTeamId) || !teamIds.has(game.awayTeamId)) {
        context.addIssue({
          code: 'custom',
          path: ['games'],
          message: `fixture ${game.gameId} references an unknown team`,
        });
      }
    }
  });
export type FullCourtSeason = z.infer<typeof fullCourtSeasonSchema>;

export const fullCourtSeasonLockSchema = z.object({
  digest: seedSchema,
  season: fullCourtSeasonSchema,
  injuryProfiles: fullCourtHealthProfileSetSchema.optional(),
});
export type FullCourtSeasonLock = z.infer<typeof fullCourtSeasonLockSchema>;

export const fullCourtStandingsRowSchema = z.object({
  teamId: z.string().min(1).max(64),
  displayName: z.string().min(1).max(96),
  conference: capRushConferenceSchema,
  division: capRushDivisionSchema,
  wins: z.number().int().nonnegative(),
  losses: z.number().int().nonnegative(),
  conferenceWins: z.number().int().nonnegative(),
  conferenceLosses: z.number().int().nonnegative(),
  pointsFor: z.number().int().nonnegative(),
  pointsAgainst: z.number().int().nonnegative(),
  pointDifferential: z.number().int(),
  seed: z.number().int().min(1).max(CAP_RUSH_CONFERENCE_SIZE),
  qualified: z.boolean(),
});
export type FullCourtStandingsRow = z.infer<typeof fullCourtStandingsRowSchema>;

export const fullCourtStandingsSchema = z
  .object({
    west: z.array(fullCourtStandingsRowSchema).length(CAP_RUSH_CONFERENCE_SIZE),
    east: z.array(fullCourtStandingsRowSchema).length(CAP_RUSH_CONFERENCE_SIZE),
    qualifiedTeamIds: z
      .array(z.string().min(1).max(64))
      .length(CAP_RUSH_CONFERENCE_PLAYOFF_TEAMS * 2),
  })
  .superRefine((standings, context) => {
    const qualified = [...standings.west, ...standings.east]
      .filter((row) => row.qualified)
      .map((row) => row.teamId);
    if (
      qualified.length !== standings.qualifiedTeamIds.length ||
      qualified.some((teamId) => !standings.qualifiedTeamIds.includes(teamId))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['qualifiedTeamIds'],
        message: 'qualified teams must match the standings rows',
      });
    }
  });
export type FullCourtStandings = z.infer<typeof fullCourtStandingsSchema>;

export const fullCourtPerkEffectsSchema = z.object({
  campFocus: fullCourtCampFocusSchema.optional(),
  sportsScience: z.boolean().optional(),
  homeFortress: z.boolean().optional(),
  insurance: z.boolean().optional(),
  filmExploit: fullCourtFilmExploitSchema.optional(),
});
export type FullCourtPerkEffects = z.infer<typeof fullCourtPerkEffectsSchema>;

export const fullCourtTrainingCampOptionsSchema = z.object({
  rotation: fullCourtRotationPlanInputSchema.optional(),
  tactics: fullCourtTacticsSchema.optional(),
  rules: fullCourtCoachingRulesSchema.optional(),
  hierarchy: fullCourtOffensiveHierarchySchema.optional(),
  defensiveMatchups: fullCourtDefensiveMatchupsSchema.optional(),
});
export type FullCourtTrainingCampOptions = z.infer<typeof fullCourtTrainingCampOptionsSchema>;

export const fullCourtSeasonSlotOptionsSchema = fullCourtTrainingCampOptionsSchema.extend({
  restingPlayerIds: z.array(z.string().min(1).max(64)).max(FULL_COURT_MAX_ROSTER_SIZE).optional(),
  acceptForfeit: z.boolean().optional(),
  record: z.boolean().optional(),
  perkEffects: fullCourtPerkEffectsSchema.optional(),
});
export type FullCourtSeasonSlotOptions = z.infer<typeof fullCourtSeasonSlotOptionsSchema>;
