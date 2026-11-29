import { z } from 'zod';
import { fullCourtTeamHealthSchema } from './full-court-health.ts';
import { franchiseIdSchema, playerIdSchema } from './ids.ts';

/** One durable time-loss injury, recorded with the game that caused it. */
export const hoopLegacyInjuryEventSchema = z
  .object({
    teamId: franchiseIdSchema,
    playerId: playerIdSchema,
    playerVersionId: z.string().min(1),
    cohortId: z.string().min(1),
    onsetDay: z.number().int().nonnegative(),
    gamesMissed: z.number().int().min(1).max(27),
    availableFromDay: z.number().int().nonnegative(),
    projected: z.boolean(),
    inGame: z.boolean().optional(),
    period: z.number().int().nonnegative().max(11).optional(),
    clockSeconds: z.number().int().nonnegative().max(3_600).optional(),
  })
  .strict()
  .superRefine((injury, context) => {
    if (injury.availableFromDay <= injury.onsetDay) {
      context.addIssue({
        code: 'custom',
        path: ['availableFromDay'],
        message: 'an injury must keep the player out after its onset day',
      });
    }
    if (injury.inGame === true && injury.period === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['period'],
        message: 'an in-game injury must record its period',
      });
    }
  });
export type HoopLegacyInjuryEvent = z.infer<typeof hoopLegacyInjuryEventSchema>;

/** Current bounded health for every franchise that has played this season. */
export const hoopLegacyTeamHealthMapSchema = z
  .record(franchiseIdSchema, fullCourtTeamHealthSchema)
  .superRefine((health, context) => {
    for (const [franchiseId, team] of Object.entries(health)) {
      if (team.teamId !== franchiseId) {
        context.addIssue({
          code: 'custom',
          path: [franchiseId, 'teamId'],
          message: `health row ${franchiseId} names a different team`,
        });
      }
    }
  });
export type HoopLegacyTeamHealthMap = z.infer<typeof hoopLegacyTeamHealthMapSchema>;

/** Both sides' postgame health snapshots, stored with the game outcome. */
export const hoopLegacyFixtureHealthSchema = z
  .object({
    home: fullCourtTeamHealthSchema,
    away: fullCourtTeamHealthSchema,
  })
  .strict();
export type HoopLegacyFixtureHealth = z.infer<typeof hoopLegacyFixtureHealthSchema>;

/**
 * Drops the per-player load window from an archived game. After a season
 * closes, live health lives in the current checkpoint and every game keeps its
 * own injury events, so published history never reads these player rows.
 */
export function hoopLegacyArchivedFixtureHealth(
  health: HoopLegacyFixtureHealth,
): HoopLegacyFixtureHealth {
  return {
    home: { ...health.home, players: {} },
    away: { ...health.away, players: {} },
  };
}

interface HoopLegacyArchivableGameFacts {
  readonly seasonKey: string;
  readonly health: HoopLegacyFixtureHealth;
}

/** Keeps full health for the active season and the compact envelope for older games. */
export function hoopLegacyArchivedGameFacts<T extends HoopLegacyArchivableGameFacts>(
  facts: T,
  activeSeasonKey: string,
): T {
  if (facts.seasonKey === activeSeasonKey) return facts;
  return { ...facts, health: hoopLegacyArchivedFixtureHealth(facts.health) };
}

export const hoopLegacyGameOutcomeSchema = z.enum(['played', 'forfeit']);
export type HoopLegacyGameOutcome = z.infer<typeof hoopLegacyGameOutcomeSchema>;
