import { z } from 'zod';
import { eraIdSchema, franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import { simulationPlayerSchema } from './simulation.ts';
import { addIssue } from './validation-issue.ts';

/**
 * Per-run participant ID. Structurally the same branded string as legacy
 * `PlayerId` so it can be passed directly to `SimulationPlayer.playerId`.
 * Minted deterministically as `up-<32 hex>` over the full occurrence identity
 * (no truncation), so duplicates of the same historical player on another
 * team, in another season, or cloned/mutated on the same team never collide.
 */
export const universeParticipantIdSchema = z
  .string()
  .regex(/^up-[0-9a-f]{32}$/)
  .brand<'PlayerId'>();
export type UniverseParticipantId = z.infer<typeof universeParticipantIdSchema>;

export const universeMutationIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/);
export type UniverseMutationId = z.infer<typeof universeMutationIdSchema>;

export const universeParticipantSchema = z
  .object({
    participantId: universeParticipantIdSchema,
    teamId: franchiseIdSchema,
    sourcePlayerId: playerIdSchema,
    playerVersionId: playerVersionIdSchema,
    franchiseId: franchiseIdSchema,
    eraId: eraIdSchema,
    seasonKey: seasonKeySchema,
    displayName: z.string().min(1).max(96),
    mutationIds: z.array(universeMutationIdSchema).max(12).default([]),
    /** Resolved immutable player snapshot used by the game kernel. */
    player: simulationPlayerSchema,
  })
  .strict()
  .superRefine((participant, ctx) => {
    if (new Set(participant.mutationIds).size !== participant.mutationIds.length) {
      addIssue(ctx, ['mutationIds'], 'participant mutation ids must be unique');
    }
    if (participant.player.playerId !== participant.participantId) {
      addIssue(ctx, ['player', 'playerId'], 'snapshot playerId must equal the participantId');
    }
    if (participant.player.playerVersionId !== undefined && participant.player.playerVersionId !== participant.playerVersionId) {
      addIssue(ctx, ['player', 'playerVersionId'], 'snapshot playerVersionId must match participant metadata');
    }
  });
export type UniverseParticipant = z.infer<typeof universeParticipantSchema>;

export const universeParticipantKeyOf = (participant: Pick<UniverseParticipant, 'participantId'>): string => participant.participantId;
