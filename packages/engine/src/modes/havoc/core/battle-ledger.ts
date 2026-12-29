import type { HavocParticipantKind } from '@hoop-rush/data-contracts';
import {
  BATTLE_EVENT_FIELDS,
  BATTLE_EVENT_KINDS,
  BATTLE_SCORING_FIELDS,
  BATTLE_SCORING_KINDS,
  BATTLE_SCORING_SOURCES,
} from '../../../sim/wasm/possession-layout.gen.ts';

/**
 * Numeric layout of the shared possession kernel's event and scoring records.
 * `battle-wasm.ts` decodes these into typed tape objects for playback; games
 * without playback audit the same records in place instead. The widths and
 * identifiers are single-sourced in `sim/wasm/possession-layout.ts` and
 * generated into `possession-layout.gen.ts`; this module re-exports them
 * under the ledger names its audit readers already use.
 */
export const BATTLE_LEDGER_EVENT_FIELDS = BATTLE_EVENT_FIELDS;
export const BATTLE_LEDGER_SCORING_FIELDS = BATTLE_SCORING_FIELDS;

/** Kernel event kind numbers, matching `decodeEvents` in `battle-wasm.ts`. */
export const BATTLE_LEDGER_EVENT = BATTLE_EVENT_KINDS;

/** Kernel scoring entry kinds, matching `decodeScoring` in `battle-wasm.ts`. */
export const BATTLE_LEDGER_SCORING_KIND = BATTLE_SCORING_KINDS;

/** Kernel scoring source index order, matching `decodeScoring`. */
export const BATTLE_LEDGER_SCORING_SOURCES = BATTLE_SCORING_SOURCES;

/**
 * Participant identity exactly as the kernel indexes it in the numeric ledger:
 * all home starters, replacements, and clones, then the same away order.
 */
export interface HavocBattleLedgerParticipant {
  readonly instanceId: string;
  readonly sideIndex: 0 | 1;
  readonly kind: HavocParticipantKind;
  readonly slot: string;
  readonly ownerInstanceId: string | null;
  readonly sourcePlayerId: string;
  readonly sourcePlayerVersionId: string | null;
  readonly mutations: ReadonlySet<string>;
}

/**
 * Compact, playback-free view of a battle: the kernel's own numeric event and
 * scoring records plus the participant index they refer to. Every accounting
 * check that a full tape audit performs reads only these fields.
 */
export interface HavocBattleLedger {
  readonly participants: readonly HavocBattleLedgerParticipant[];
  readonly events: Float64Array;
  readonly eventCount: number;
  readonly scoring: Float64Array;
  readonly scoringCount: number;
}
