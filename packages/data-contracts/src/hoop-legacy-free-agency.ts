import { z } from 'zod';
import { commandIdSchema, idSchema } from './ids.ts';
import { hoopLegacyFreeAgentOfferSchema, hoopLegacyUniverseSchema } from './hoop-legacy.ts';

/**
 * A durable acceptance of one deterministic veteran free-agent offer. The
 * command carries the whole offer so replay never depends on regenerated
 * terms, while the commit validates the resulting canonical roster.
 */
export const hoopLegacyFreeAgentSigningCommandSchema = z
  .object({
    universeId: idSchema,
    /** Revision of the unsigned free-agent checkpoint the command was issued against. */
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    offer: hoopLegacyFreeAgentOfferSchema,
    signedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyFreeAgentSigningCommand = z.infer<
  typeof hoopLegacyFreeAgentSigningCommandSchema
>;

export const hoopLegacyFreeAgentSigningCommitInputSchema = z
  .object({
    command: hoopLegacyFreeAgentSigningCommandSchema,
    universe: hoopLegacyUniverseSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe } = input;
    const { offer } = command;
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
        message: 'a free-agent signing must advance exactly one revision',
      });
    }
    const career = universe.career ?? null;
    if (
      career === null ||
      career.status !== 'active' ||
      career.placement?.kind !== 'free-agent' ||
      career.placement.franchiseId !== offer.franchiseId ||
      career.role === null ||
      career.role.assignment !== offer.role.assignment ||
      career.role.minutesPerGame !== offer.role.minutesPerGame
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a free-agent signing must leave an active career on the offered terms',
      });
      return;
    }
    if ((career.freeAgentOffers ?? []).length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'freeAgentOffers'],
        message: 'a signed career must clear its free-agent offers',
      });
    }
    const league = universe.league;
    if (league === undefined || league.version !== 2) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'a free-agent signing requires the canonical league roster',
      });
      return;
    }
    const team = league.teams.find((candidate) => candidate.franchiseId === offer.franchiseId);
    const player = team?.roster.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (team === undefined || player === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'teams'],
        message: 'the signed player must join the offered franchise',
      });
      return;
    }
    const contractPerk = (career.capBreakerGrants ?? []).filter(
      (grant) => grant.source.kind === 'contract' && grant.source.offerId === offer.offerId,
    );
    const cappedStandard =
      universe.universeKind === 'standard' && player.developmentCaps !== undefined;
    if (offer.perk === 'cap-breaker' && cappedStandard) {
      if (contractPerk.length !== 1 || contractPerk[0]?.spent !== null) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career', 'capBreakerGrants'],
          message: 'an accepted cap-breaker perk must grant exactly one unspent breaker',
        });
      }
    } else if (contractPerk.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'capBreakerGrants'],
        message: 'an ordinary contract cannot grant a cap breaker',
      });
    }
    if (
      player.contract.yearsRemaining !== offer.yearsRemaining ||
      player.contract.annualSalary !== offer.annualSalary
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'teams'],
        message: 'the signed contract must match the accepted offer terms',
      });
    }
    if (
      league.freeAgents.some((candidate) => candidate.player.playerId === career.controlledPlayerId)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'freeAgents'],
        message: 'a signed player cannot remain in free agency',
      });
    }
    if (player.player.playerVersionId !== career.controlledPlayerVersionId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'controlledPlayerVersionId'],
        message: 'the signing must keep the controlled player identity',
      });
    }
  });
export type HoopLegacyFreeAgentSigningCommitInput = z.infer<
  typeof hoopLegacyFreeAgentSigningCommitInputSchema
>;
