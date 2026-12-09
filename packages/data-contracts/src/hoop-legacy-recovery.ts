import { z } from 'zod';
import { commandIdSchema, franchiseIdSchema, idSchema } from './ids.ts';
import { hoopLegacyRiseRatingKeySchema } from './hoop-legacy-career-entry.ts';
import {
  hoopLegacyUnsignedRecoveryReceiptSchema,
  hoopLegacyUniverseSchema,
} from './hoop-legacy.ts';

/**
 * One unsigned-recovery tryout command. The athlete names only the team and
 * the specialist skill to work on; the application recomputes the fit, the
 * evidence, the gain, and any offer from the saved league, so a retry cannot
 * invent a signing or a skill point.
 */
export const hoopLegacyUnsignedRecoveryCommandSchema = z
  .object({
    universeId: idSchema,
    /** Revision of the unsigned checkpoint the command was issued against. */
    expectedRevision: z.number().int().nonnegative(),
    commandId: commandIdSchema,
    franchiseId: franchiseIdSchema,
    focusRating: hoopLegacyRiseRatingKeySchema,
    committedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyUnsignedRecoveryCommand = z.infer<
  typeof hoopLegacyUnsignedRecoveryCommandSchema
>;

export const hoopLegacyUnsignedRecoveryCommitInputSchema = z
  .object({
    command: hoopLegacyUnsignedRecoveryCommandSchema,
    universe: hoopLegacyUniverseSchema,
    receipt: hoopLegacyUnsignedRecoveryReceiptSchema,
  })
  .strict()
  .superRefine((input, context) => {
    const { command, universe, receipt } = input;
    if (command.universeId !== universe.universeId || receipt.universeId !== universe.universeId) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'universeId'],
        message: 'the command, receipt, and universe must name the same universe',
      });
    }
    if (universe.revision !== command.expectedRevision + 1) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'revision'],
        message: 'an unsigned-recovery tryout must advance exactly one revision',
      });
    }
    if (
      receipt.commandId !== command.commandId ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== command.expectedRevision + 1
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the receipt must record this command and its one-revision advance',
      });
    }
    const career = universe.career ?? null;
    if (career === null || career.status !== 'free-agent') {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career'],
        message: 'a recovery tryout requires an unsigned free-agent career',
      });
      return;
    }
    const attempt = (career.unsignedRecoveryAttempts ?? []).find(
      (candidate) => candidate.attemptId === receipt.attemptId,
    );
    if (
      attempt === undefined ||
      attempt.commandId !== command.commandId ||
      attempt.seasonKey !== receipt.seasonKey ||
      attempt.franchiseId !== command.franchiseId ||
      attempt.focusRating !== command.focusRating ||
      attempt.outcome !== receipt.outcome ||
      attempt.offerId !== receipt.offerId ||
      attempt.ratingBefore !== receipt.ratingBefore ||
      attempt.ratingAfter !== receipt.ratingAfter ||
      attempt.cap !== receipt.cap ||
      attempt.overallBefore !== receipt.overallBefore ||
      attempt.overallAfter !== receipt.overallAfter
    ) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'unsignedRecoveryAttempts'],
        message: 'the saved attempt must match the receipt exactly',
      });
      return;
    }
    const league = universe.league;
    if (league?.version !== 2) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league'],
        message: 'a recovery tryout requires the canonical league',
      });
      return;
    }
    const player = league.freeAgents.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (player === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'freeAgents'],
        message: 'the unsigned athlete must stay in free agency after the tryout',
      });
      return;
    }
    if (player.player.ratings[receipt.focusRating] !== receipt.ratingAfter) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'league', 'freeAgents'],
        message: 'the free-agent rating must match the tryout evidence',
      });
    }
    const offers = career.freeAgentOffers ?? [];
    if (attempt.outcome === 'offer') {
      if (!offers.some((offer) => offer.offerId === attempt.offerId)) {
        context.addIssue({
          code: 'custom',
          path: ['universe', 'career', 'freeAgentOffers'],
          message: 'an accepted tryout must store the offer it earned',
        });
      }
    } else if (offers.some((offer) => offer.franchiseId === attempt.franchiseId)) {
      context.addIssue({
        code: 'custom',
        path: ['universe', 'career', 'freeAgentOffers'],
        message: 'a declined team cannot keep an offer on the saved market',
      });
    }
  });
export type HoopLegacyUnsignedRecoveryCommitInput = z.infer<
  typeof hoopLegacyUnsignedRecoveryCommitInputSchema
>;
