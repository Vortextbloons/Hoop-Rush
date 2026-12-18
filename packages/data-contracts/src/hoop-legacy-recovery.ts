import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { hoopLegacyCommandIdentityShape } from './command-envelope.ts';
import { checkHoopUniverseRevisionAdvance } from './hoop-legacy-commit-checks.ts';
import { franchiseIdSchema } from './ids.ts';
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
    ...hoopLegacyCommandIdentityShape,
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
      addIssue(
        context,
        ['universe', 'universeId'],
        'the command, receipt, and universe must name the same universe',
      );
    }
    checkHoopUniverseRevisionAdvance(
      context,
      command,
      universe,
      'an unsigned-recovery tryout must advance exactly one revision',
    );
    if (
      receipt.commandId !== command.commandId ||
      receipt.revisionBefore !== command.expectedRevision ||
      receipt.revisionAfter !== command.expectedRevision + 1
    ) {
      addIssue(
        context,
        ['receipt'],
        'the receipt must record this command and its one-revision advance',
      );
    }
    const career = universe.career ?? null;
    if (career === null || career.status !== 'free-agent') {
      addIssue(
        context,
        ['universe', 'career'],
        'a recovery tryout requires an unsigned free-agent career',
      );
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
      addIssue(
        context,
        ['universe', 'career', 'unsignedRecoveryAttempts'],
        'the saved attempt must match the receipt exactly',
      );
      return;
    }
    const league = universe.league;
    if (league?.version !== 2) {
      addIssue(context, ['universe', 'league'], 'a recovery tryout requires the canonical league');
      return;
    }
    const player = league.freeAgents.find(
      (candidate) => candidate.player.playerId === career.controlledPlayerId,
    );
    if (player === undefined) {
      addIssue(
        context,
        ['universe', 'league', 'freeAgents'],
        'the unsigned athlete must stay in free agency after the tryout',
      );
      return;
    }
    if (player.player.ratings[receipt.focusRating] !== receipt.ratingAfter) {
      addIssue(
        context,
        ['universe', 'league', 'freeAgents'],
        'the free-agent rating must match the tryout evidence',
      );
    }
    const offers = career.freeAgentOffers ?? [];
    if (attempt.outcome === 'offer') {
      if (!offers.some((offer) => offer.offerId === attempt.offerId)) {
        addIssue(
          context,
          ['universe', 'career', 'freeAgentOffers'],
          'an accepted tryout must store the offer it earned',
        );
      }
    } else if (offers.some((offer) => offer.franchiseId === attempt.franchiseId)) {
      addIssue(
        context,
        ['universe', 'career', 'freeAgentOffers'],
        'a declined team cannot keep an offer on the saved market',
      );
    }
  });
export type HoopLegacyUnsignedRecoveryCommitInput = z.infer<
  typeof hoopLegacyUnsignedRecoveryCommitInputSchema
>;
