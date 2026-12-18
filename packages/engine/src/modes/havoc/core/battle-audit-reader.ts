import type { HavocBattleResult, HavocParticipantKind } from '@hoop-rush/data-contracts';
import type { SideIndex } from '../../../sim/recorder.ts';

export type AuditHandle = string | number;
export type AuditSide = string | number;
export type AuditResultLine = HavocBattleResult['home']['participants'][number];

export interface AuditParticipantRecord {
  readonly instanceId: string;
  readonly sideIndex: SideIndex;
  readonly kind: HavocParticipantKind;
  readonly slot: string;
  readonly ownerInstanceId: string | null;
  readonly sourcePlayerId: string;
  readonly sourcePlayerVersionId: string | null;
  readonly mutations: ReadonlySet<string>;
}

export interface AuditFoulState {
  committed: number;
  charged: number;
}

export interface BattleAuditReader {
  readonly eventCount: number;
  readonly scoringCount: number;

  eventKind(record: number): number | null;
  eventSequence(record: number): number;
  eventGameNumber(record: number): number;
  eventNumber(record: number, field: number): number;
  eventFlag(record: number, field: number): boolean;
  eventHandle(record: number, field: number): AuditHandle;
  eventSide(record: number, field: number): AuditSide;
  eventOutcome(record: number): string;
  substitutionReason(record: number): string;
  foulShootingShooter(record: number): AuditHandle | null;
  coldBloodedScoringSequence(record: number): number | null;
  possessionId(record: number): number | null;

  scoringSequence(record: number): number;
  scoringGameNumber(record: number): number;
  scoringSide(record: number): AuditSide;
  scoringIsBonus(record: number): boolean;
  scoringActor(record: number): AuditHandle;
  scoringOriginalEventSequence(record: number): number | null;
  scoringBeneficiary(record: number): AuditHandle | null;
  scoringNominal(record: number): number;
  scoringPoints(record: number): number;
  scoringPeriod(record: number): number;
  scoringAddendCount(record: number): number;
  scoringAddendSource(record: number, index: number): string;
  scoringAddendPoints(record: number, index: number): number;
  scoringMultiplierCount(record: number): number;
  scoringMultiplierSource(record: number, index: number): string;
  scoringMultiplierFactor(record: number, index: number): number;
  scoringOwnerCount(record: number): number;
  scoringOwner(record: number, index: number): AuditHandle;

  sideIndexOf(side: AuditSide): SideIndex | undefined;
  sideLabel(side: AuditSide): string;
  teamSide(side: 0 | 1): AuditSide;
  extraPossessionKey(side: AuditSide, owner: AuditHandle): string | number;
  describeExtraPossessionKey(key: string | number): string;

  participant(handle: AuditHandle): AuditParticipantRecord | undefined;
  instanceId(handle: AuditHandle): string;
  initializeActive(active: Set<AuditHandle>): void;
  substitutionOutRecord(
    handle: AuditHandle,
    activeParticipant: AuditParticipantRecord | undefined,
  ): AuditParticipantRecord | undefined;
  resultLineHandle(line: AuditResultLine): AuditHandle | undefined;
  foulResultLine(handle: AuditHandle): AuditResultLine | undefined;
  forEachFoulState(
    states: ReadonlyMap<AuditHandle, AuditFoulState>,
    visit: (handle: AuditHandle, state: AuditFoulState) => void,
  ): void;
}
