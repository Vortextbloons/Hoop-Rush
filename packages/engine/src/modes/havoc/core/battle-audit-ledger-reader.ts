import type { HavocBattleResult, HavocScoringSource } from '@hoop-rush/data-contracts';
import type { SideIndex } from '../../../sim/recorder.ts';
import {
  BATTLE_LEDGER_EVENT,
  BATTLE_LEDGER_EVENT_FIELDS,
  BATTLE_LEDGER_SCORING_FIELDS,
  BATTLE_LEDGER_SCORING_KIND,
  BATTLE_LEDGER_SCORING_SOURCES,
  type HavocBattleLedger,
} from './battle-ledger.ts';
import type {
  AuditFoulState,
  AuditHandle,
  AuditParticipantRecord,
  AuditResultLine,
  AuditSide,
  BattleAuditReader,
} from './battle-audit-reader.ts';

function ledgerSide(value: number): 0 | 1 {
  return value === 0 ? 0 : 1;
}

function ledgerScoringSourceName(source: number): HavocScoringSource {
  return BATTLE_LEDGER_SCORING_SOURCES[source] ?? 'roulette';
}

export function createLedgerAuditReader(
  ledger: HavocBattleLedger,
  result: HavocBattleResult,
): BattleAuditReader {
  const participants = ledger.participants;
  const events = ledger.events;
  const scoring = ledger.scoring;
  const eventCount = ledger.eventCount;
  const scoringCount = ledger.scoringCount;
  const participantCount = participants.length;
  const resultLines = [...result.home.participants, ...result.away.participants];
  const resultLineById = new Map(resultLines.map((line) => [line.instanceId, line]));
  const participantIndexById = new Map(
    participants.map((participant, index) => [participant.instanceId, index]),
  );

  return {
    eventCount,
    scoringCount,
    eventKind: (record) => events[record * BATTLE_LEDGER_EVENT_FIELDS] ?? 0,
    eventSequence: (record) => events[record * BATTLE_LEDGER_EVENT_FIELDS + 1] ?? 0,
    eventGameNumber: (record) => events[record * BATTLE_LEDGER_EVENT_FIELDS + 2] ?? 0,
    eventNumber: (record, field) => events[record * BATTLE_LEDGER_EVENT_FIELDS + field] ?? 0,
    eventFlag: (record, field) => (events[record * BATTLE_LEDGER_EVENT_FIELDS + field] ?? 0) !== 0,
    eventHandle: (record, field) => events[record * BATTLE_LEDGER_EVENT_FIELDS + field] ?? 0,
    eventSide: (record, field) =>
      ledgerSide(events[record * BATTLE_LEDGER_EVENT_FIELDS + field] ?? 0),
    eventOutcome: (record) => {
      const kind = events[record * BATTLE_LEDGER_EVENT_FIELDS] ?? 0;
      const outcome = events[record * BATTLE_LEDGER_EVENT_FIELDS + 5] ?? 0;
      switch (kind) {
        case BATTLE_LEDGER_EVENT.clone:
          return outcome === 0 ? 'entered' : 'exited';
        case BATTLE_LEDGER_EVENT.extraPossession:
          return outcome === 0 ? 'queued' : outcome === 1 ? 'started' : 'expired';
        case BATTLE_LEDGER_EVENT.coldBlooded:
          return outcome === 0
            ? 'armed'
            : outcome === 1
              ? 'consumed'
              : outcome === 2
                ? 'reset'
                : outcome === 3
                  ? 'penalty'
                  : 'unknown';
        case BATTLE_LEDGER_EVENT.tripleThreat:
          return outcome === 0
            ? 'progress'
            : outcome === 1
              ? 'earned'
              : outcome === 2
                ? 'consumed'
                : outcome === 3
                  ? 'reset'
                  : 'unknown';
        default:
          return '';
      }
    },
    substitutionReason: () => 'foul-out',
    foulShootingShooter: (record) => {
      const shooting = (events[record * BATTLE_LEDGER_EVENT_FIELDS + 7] ?? 0) !== 0;
      const shooterIndex = events[record * BATTLE_LEDGER_EVENT_FIELDS + 8] ?? 0;
      return shooting && shooterIndex >= 0 ? shooterIndex : null;
    },
    coldBloodedScoringSequence: (record) => events[record * BATTLE_LEDGER_EVENT_FIELDS + 9] ?? 0,
    possessionId: (record) => {
      const possessionId = events[record * BATTLE_LEDGER_EVENT_FIELDS + 8] ?? 0;
      return possessionId < 0 ? null : possessionId;
    },
    scoringSequence: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS] ?? 0,
    scoringGameNumber: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 1] ?? 0,
    scoringSide: (record) => ledgerSide(scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 5] ?? 0),
    scoringIsBonus: (record) =>
      (scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 6] ?? 0) ===
      BATTLE_LEDGER_SCORING_KIND.bonus,
    scoringActor: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 7] ?? 0,
    scoringOriginalEventSequence: (record) => {
      const originalSequence = scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 11] ?? 0;
      return originalSequence >= 0 ? originalSequence : null;
    },
    scoringBeneficiary: (record) => {
      const beneficiaryIndex = scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 8] ?? 0;
      return beneficiaryIndex >= 0 ? beneficiaryIndex : null;
    },
    scoringNominal: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 9] ?? 0,
    scoringPoints: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 10] ?? 0,
    scoringPeriod: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 2] ?? 0,
    scoringAddendCount: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 12] ?? 0,
    scoringAddendSource: (record, index) =>
      ledgerScoringSourceName(scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 20 + index * 2] ?? 0),
    scoringAddendPoints: (record, index) =>
      scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 21 + index * 2] ?? 0,
    scoringMultiplierCount: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 13] ?? 0,
    scoringMultiplierSource: (record, index) =>
      ledgerScoringSourceName(scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 36 + index * 2] ?? 0),
    scoringMultiplierFactor: (record, index) =>
      (scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 37 + index * 2] ?? 0) === 3 ? 3 : 2,
    scoringOwnerCount: (record) => scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 14] ?? 0,
    scoringOwner: (record, index) =>
      scoring[record * BATTLE_LEDGER_SCORING_FIELDS + 15 + index] ?? 0,
    sideIndexOf: (side: AuditSide): SideIndex | undefined => (side === 0 ? 0 : 1),
    sideLabel: (side) => (side === 0 ? 'home' : 'away'),
    teamSide: (side) => side,
    extraPossessionKey: (side, owner) => (side as number) * participantCount + (owner as number),
    describeExtraPossessionKey: (key) => {
      const numericKey = key as number;
      const side = numericKey >= participantCount ? 1 : 0;
      const ownerIndex = numericKey - side * participantCount;
      return `${side === 0 ? 'home' : 'away'}:${participants[ownerIndex]?.instanceId ?? ''}`;
    },
    participant: (handle): AuditParticipantRecord | undefined => participants[handle as number],
    instanceId: (handle) => participants[handle as number]?.instanceId ?? '',
    initializeActive: (active) => {
      for (let index = 0; index < participantCount; index += 1) {
        if (participants[index]?.kind === 'starter') active.add(index);
      }
    },
    substitutionOutRecord: (handle) => participants[handle as number],
    resultLineHandle: (line) => participantIndexById.get(line.instanceId),
    foulResultLine: (handle): AuditResultLine | undefined =>
      resultLineById.get(participants[handle as number]?.instanceId ?? ''),
    forEachFoulState: (states: ReadonlyMap<AuditHandle, AuditFoulState>, visit) => {
      for (let index = 0; index < participantCount; index += 1) {
        const state = states.get(index);
        if (state !== undefined) visit(index, state);
      }
    },
  };
}
