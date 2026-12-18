import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { hoopLegacyCommandIdentityShape } from './command-envelope.ts';
import {
  checkHoopCommandUniverseMatches,
  checkHoopUniverseRevisionAdvance,
} from './hoop-legacy-commit-checks.ts';
import { hoopLegacyFreeAgentOfferSchema, hoopLegacyUniverseSchema } from './hoop-legacy.ts';

/**
 * A durable acceptance of one deterministic veteran free-agent offer. The
 * command carries the whole offer so replay never depends on regenerated
 * terms, while the commit validates the resulting canonical roster.
 */
export const hoopLegacyFreeAgentSigningCommandSchema = z
  .object({
    ...hoopLegacyCommandIdentityShape,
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
    checkHoopCommandUniverseMatches(context, command, universe);
    checkHoopUniverseRevisionAdvance(
      context,
      command,
      universe,
      'a free-agent signing must advance exactly one revision',
    );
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
      addIssue(
        context,
        ['universe', 'career'],
        'a free-agent signing must leave an active career on the offered terms',
      );
      return;
    }
    if ((career.freeAgentOffers ?? []).length > 0) {
      addIssue(
        context,
        ['universe', 'career', 'freeAgentOffers'],
        'a signed career must clear its free-agent offers',
      );
    }
    const league = universe.league;
    if (league === undefined || league.version !== 2) {
      addIssue(
        context,
        ['universe', 'league'],
        'a free-agent signing requires the canonical league roster',
      );
      return;
    }
    const team = league.teams.find((candidate) => candidate.franchiseId === offer.franchiseId);
    const player = team?.roster.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (team === undefined || player === undefined) {
      addIssue(
        context,
        ['universe', 'league', 'teams'],
        'the signed player must join the offered franchise',
      );
      return;
    }
    const contractPerk = (career.capBreakerGrants ?? []).filter(
      (grant) => grant.source.kind === 'contract' && grant.source.offerId === offer.offerId,
    );
    const cappedStandard =
      universe.universeKind === 'standard' && player.developmentCaps !== undefined;
    if (offer.perk === 'cap-breaker' && cappedStandard) {
      if (contractPerk.length !== 1 || contractPerk[0]?.spent !== null) {
        addIssue(
          context,
          ['universe', 'career', 'capBreakerGrants'],
          'an accepted cap-breaker perk must grant exactly one unspent breaker',
        );
      }
    } else if (contractPerk.length > 0) {
      addIssue(
        context,
        ['universe', 'career', 'capBreakerGrants'],
        'an ordinary contract cannot grant a cap breaker',
      );
    }
    if (
      player.contract.yearsRemaining !== offer.yearsRemaining ||
      player.contract.annualSalary !== offer.annualSalary
    ) {
      addIssue(
        context,
        ['universe', 'league', 'teams'],
        'the signed contract must match the accepted offer terms',
      );
    }
    if (
      league.freeAgents.some((candidate) => candidate.player.playerId === career.controlledPlayerId)
    ) {
      addIssue(
        context,
        ['universe', 'league', 'freeAgents'],
        'a signed player cannot remain in free agency',
      );
    }
    if (player.player.playerVersionId !== career.controlledPlayerVersionId) {
      addIssue(
        context,
        ['universe', 'career', 'controlledPlayerVersionId'],
        'the signing must keep the controlled player identity',
      );
    }
  });
export type HoopLegacyFreeAgentSigningCommitInput = z.infer<
  typeof hoopLegacyFreeAgentSigningCommitInputSchema
>;
