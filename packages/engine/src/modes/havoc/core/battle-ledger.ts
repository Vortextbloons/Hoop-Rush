import type { HavocParticipantKind } from '@hoop-rush/data-contracts';
import {
  BATTLE_EVENT_FIELDS,
  BATTLE_EVENT_KINDS,
  BATTLE_SCORING_FIELDS,
  BATTLE_SCORING_KINDS,
  BATTLE_SCORING_SOURCES,
} from '../../../sim/wasm/possession-layout.gen.ts';

export const BATTLE_LEDGER_EVENT_FIELDS = BATTLE_EVENT_FIELDS;
export const BATTLE_LEDGER_SCORING_FIELDS = BATTLE_SCORING_FIELDS;

export const BATTLE_LEDGER_EVENT = BATTLE_EVENT_KINDS;

export const BATTLE_LEDGER_SCORING_KIND = BATTLE_SCORING_KINDS;

export const BATTLE_LEDGER_SCORING_SOURCES = BATTLE_SCORING_SOURCES;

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

export interface HavocBattleLedger {
  readonly participants: readonly HavocBattleLedgerParticipant[];
  readonly events: Float64Array;
  readonly eventCount: number;
  readonly scoring: Float64Array;
  readonly scoringCount: number;
}
