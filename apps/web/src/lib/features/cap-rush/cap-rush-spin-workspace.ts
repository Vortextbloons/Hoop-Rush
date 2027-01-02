import type { CapRushSourcePlayer, CapRushSpinPurchaseId, HavocMutationEntry, HavocTier } from '@hoop-rush/data-contracts';
import type { CapRushSpinReceipt } from '@hoop-rush/data-contracts';
import { mutationNameOf } from '#lib/components/basketball/mutation-presentation.js';

export function mutationNamesOf(receipt: CapRushSpinReceipt): string {
  return [receipt.entry, ...(receipt.additionalEntries ?? [])].map((entry) => mutationNameOf(entry.mutationId)).join(' / ');
}

export interface CapRushSpinTargetView {
  readonly key: string;
  readonly slotLabel: string | null;
  readonly name: string;
  readonly detail: string;
  readonly mutated: boolean;
  readonly facePlayer: CapRushSourcePlayer | null;
}

export interface CapRushSpinPurchaseView {
  readonly purchase: CapRushSpinPurchaseId;
  readonly eligible: boolean;
}

export interface CapRushSpinReceiptView {
  readonly key: string;
  readonly tier: HavocTier;
  readonly purchase: CapRushSpinPurchaseId;
  readonly priceDollars: number;
  readonly slot: string;
  readonly name: string;
  readonly facePlayer: CapRushSourcePlayer | null;
  readonly mutations: readonly HavocMutationEntry[];
  readonly mutationNames: string;
}

export interface CapRushSpinClosedMessage {
  readonly title: string;
  readonly body: string;
}
