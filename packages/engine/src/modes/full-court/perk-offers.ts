import {
  FULL_COURT_PERK_CATEGORIES,
  FULL_COURT_PERK_OFFER_SIZE,
  havocInstanceSeed,
  type FullCourtPerkCategory,
  type FullCourtPerkOffer,
  type FullCourtReportKind,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../../sim/rng.ts';

export const FULL_COURT_PERK_OFFER_SEED_PURPOSE = 'full-court-perk-offers-v1';

const PERK_KINDS = Object.keys(FULL_COURT_PERK_CATEGORIES) as FullCourtReportKind[];

/**
 * Draws one four-perk offer. The cap of two per category keeps every offer
 * mixed instead of stacking four draft-room reads. Rerolls use a different
 * named seed, so the same run can never repeat a board.
 */
export function drawFullCourtPerkOffers(runSeed: Seed, rerollIndex: number): FullCourtPerkOffer {
  if (!Number.isInteger(rerollIndex) || rerollIndex < 0) {
    throw new Error('Full Court perk rerolls must be a nonnegative integer');
  }
  const rng = createRng(
    havocInstanceSeed(runSeed, FULL_COURT_PERK_OFFER_SEED_PURPOSE, `reroll-${String(rerollIndex)}`),
  );
  const picks: FullCourtReportKind[] = [];
  const categoryCounts = new Map<FullCourtPerkCategory, number>();
  for (const kind of shuffle(PERK_KINDS, rng)) {
    if (picks.length >= FULL_COURT_PERK_OFFER_SIZE) break;
    const category = FULL_COURT_PERK_CATEGORIES[kind];
    const count = categoryCounts.get(category) ?? 0;
    if (count >= 2) continue;
    categoryCounts.set(category, count + 1);
    picks.push(kind);
  }
  if (picks.length !== FULL_COURT_PERK_OFFER_SIZE) {
    throw new Error('Full Court perk pool cannot fill a four-perk offer');
  }
  return picks as FullCourtPerkOffer;
}
