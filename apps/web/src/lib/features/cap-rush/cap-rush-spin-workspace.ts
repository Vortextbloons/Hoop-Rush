import type {
  CapRushSourcePlayer,
  CapRushSpinPurchaseId,
  HavocMutationEntry,
  HavocTier,
} from '@hoop-rush/data-contracts';

/**
 * Mode-normalized views for the Cap Roulette mutation workspace. The solo
 * draft board and the multiplayer preparation room both buy mutations with
 * the same cap math; each parent maps its own domain objects (spin targets,
 * locked picks, market players) into these shapes once, and
 * `CapRushSpinDecision` / `CapRushSpinReceipts` own the shared markup.
 */
export interface CapRushSpinTargetView {
  /** Selection key handed back to the parent's buy command. */
  readonly key: string;
  /** Slot chip shown before the name, or null when the detail line already carries it. */
  readonly slotLabel: string | null;
  readonly name: string;
  /** Parent-formatted salary/overall or slot/position/money line. */
  readonly detail: string;
  readonly mutated: boolean;
  readonly facePlayer: CapRushSourcePlayer | null;
}

export interface CapRushSpinPurchaseView {
  readonly purchase: CapRushSpinPurchaseId;
  readonly eligible: boolean;
}

export interface CapRushSpinReceiptView {
  /** Receipt digest, stable across renders. */
  readonly key: string;
  readonly tier: HavocTier;
  readonly purchase: CapRushSpinPurchaseId;
  readonly priceDollars: number;
  readonly slot: string;
  readonly name: string;
  readonly facePlayer: CapRushSourcePlayer | null;
  readonly mutations: readonly HavocMutationEntry[];
  /** Joined mutation names for the collapsed previous-receipt rows. */
  readonly mutationNames: string;
}

export interface CapRushSpinClosedMessage {
  readonly title: string;
  readonly body: string;
}
