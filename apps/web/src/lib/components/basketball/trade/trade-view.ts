/**
 * Neutral view models for the shared trade editor pieces. Modes map their
 * domain objects (players, picks, evaluations) into these plain shapes; the
 * components in this folder never import engine or data-contract types, so
 * Hot Seat, MyNBA, and future modes can share the same selection, totals,
 * and verdict presentation.
 */

import type { PlayerAppearanceConfig } from '@hoop-rush/data-contracts';

export type TradeVerdictTone = 'empty' | 'incomplete' | 'pending' | 'approved' | 'declined' | 'illegal' | 'locked' | 'error';

export interface TradeVerdictView {
  readonly tone: TradeVerdictTone;
  readonly label: string;
  readonly detail: string;
  readonly canExecute: boolean;
}

export type TradePieceKind = 'player' | 'pick' | 'swap' | 'live-pick';

export interface TradePieceOptionView {
  readonly id: string;
  readonly kind: TradePieceKind;
  /** Section the piece belongs to in a grouped picker (players, picks, live draft picks…). */
  readonly group: string;
  readonly label: string;
  readonly meta: string;
  readonly overall: number | null;
  readonly playerId: string | null;
  /** Permanent Faces.js appearance for generated players; wins over shared-art photos in the row fallback avatar. */
  readonly appearance?: PlayerAppearanceConfig | undefined;
  /** Hard-locked pieces render disabled with `lockLabel` (no-trade clause, draft-night swaps). */
  readonly locked: boolean;
  readonly lockLabel: string | null;
  readonly tags: readonly string[];
  /** Frozen by the second-apron penalty: still selectable in the regular builder, flagged illegal by the engine. */
  readonly frozen: boolean;
  /** Short trailing readout (pick year/round, counterparty…). */
  readonly trailingLabel: string | null;
  readonly salaryDollars: number;
  /** Optional compact season stat line (e.g. "21.4 / 5.2 / 4.8"). */
  readonly statLine?: string | null;
  /** Optional pick metadata used by the shared PickIcon crest. */
  readonly round?: 1 | 2 | null;
  readonly draftYear?: number | null;
}

export type TradeSalaryDeltaTone = 'increase' | 'decrease' | 'flat';

export function salaryDeltaToneOf(deltaSim: number): TradeSalaryDeltaTone {
  return deltaSim > 0 ? 'increase' : deltaSim < 0 ? 'decrease' : 'flat';
}
