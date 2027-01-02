/**
 * Hoop Havoc controller: the shared arcade composition (persistence +
 * worker transport + UniverseArcadeSession) bound to the 'havoc' preset,
 * plus the typed mutation-draft and power-off comparison actions.
 * Construct inside onMount (browser only), dispose on teardown.
 */
import { ArcadeController } from '../arcade/arcade-controller.svelte.ts';
import { havocDraftOf } from './havoc-view-models.ts';

export class HavocController extends ArcadeController {
  constructor() {
    super('havoc');
  }

  /** Current havoc draft state, or null outside the draft phase. */
  get havocDraft() {
    return havocDraftOf(this.state);
  }

  async rerollOffer(): Promise<void> {
    const offerId = this.havocDraft?.offerId;
    await this.attempt(async () => {
      await this.dispatch({ kind: 'havoc-reroll-offer', ...(offerId ? { offerId } : {}) });
    });
  }

  async pickCard(cardId: string): Promise<void> {
    const offerId = this.havocDraft?.offerId;
    await this.attempt(async () => {
      await this.dispatch({ kind: 'havoc-pick-card', cardId: cardId as never, ...(offerId ? { offerId } : {}) });
    });
  }

  async lockLineup(): Promise<void> {
    await this.attempt(async () => {
      await this.dispatch({ kind: 'havoc-lock-lineup' });
    });
  }

  /** Power-off comparison; engine rejects duplicates/out-of-phase calls. */
  async runPowerOffComparison(): Promise<void> {
    await this.attempt(async () => {
      await this.runComparison();
    });
  }
}

export function createHavocController(): HavocController {
  return new HavocController();
}
