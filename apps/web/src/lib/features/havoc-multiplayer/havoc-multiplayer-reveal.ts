export const HAVOC_REVEAL_FLIP_MS = 300;
export const HAVOC_REVEAL_STAGGER_MS = 80;
export const HAVOC_REVEAL_SELECTION_MS = 300;

export interface HavocRevealState {
  readonly offerId: string | null;
  readonly cardIds: readonly string[];
  readonly pendingCardId: string | null;
}

export function havocRevealDelayMs(index: number, reducedMotion = false): number {
  if (reducedMotion) return 0;
  return Math.max(0, index) * HAVOC_REVEAL_STAGGER_MS;
}

export function havocRevealBeginOffer(
  offerId: string | null,
  cardIds: readonly string[],
): HavocRevealState {
  return { offerId, cardIds: [...cardIds], pendingCardId: null };
}

export function havocRevealSelect(
  state: HavocRevealState,
  cardId: string,
): HavocRevealState | null {
  if (state.pendingCardId !== null) return null;
  if (!state.cardIds.includes(cardId)) return null;
  return { ...state, pendingCardId: cardId };
}

export function havocRevealResolve(
  state: HavocRevealState,
  accepted: boolean,
): HavocRevealResolution {
  if (state.pendingCardId === null) return { state, acceptedCardId: null };
  return {
    state: { ...state, pendingCardId: null },
    acceptedCardId: accepted ? state.pendingCardId : null,
  };
}

export interface HavocRevealResolution {
  readonly state: HavocRevealState;
  readonly acceptedCardId: string | null;
}
