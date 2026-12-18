import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocHomeAway,
} from '@hoop-rush/data-contracts';
import type { SideIndex } from '../../../sim/recorder.ts';
import { BATTLE_LEDGER_EVENT } from './battle-ledger.ts';
import type {
  AuditFoulState,
  AuditHandle,
  AuditParticipantRecord,
  AuditResultLine,
  AuditSide,
  BattleAuditReader,
} from './battle-audit-reader.ts';

type TapeEvent = HavocBattleTape['events'][number];
type TapeScoring = HavocBattleTape['scoring'][number];

const TAPE_KIND_CODES: ReadonlyMap<string, number> = new Map<string, number>([
  ['period-start', BATTLE_LEDGER_EVENT.periodStart],
  ['period-end', BATTLE_LEDGER_EVENT.periodEnd],
  ['possession-start', BATTLE_LEDGER_EVENT.possessionStart],
  ['shot-attempt', BATTLE_LEDGER_EVENT.shotAttempt],
  ['free-throw-attempt', BATTLE_LEDGER_EVENT.freeThrowAttempt],
  ['rebound', BATTLE_LEDGER_EVENT.rebound],
  ['assist', BATTLE_LEDGER_EVENT.assist],
  ['steal', BATTLE_LEDGER_EVENT.steal],
  ['block', BATTLE_LEDGER_EVENT.block],
  ['turnover', BATTLE_LEDGER_EVENT.turnover],
  ['turnover-cancelled', BATTLE_LEDGER_EVENT.turnoverCancelled],
  ['foul', BATTLE_LEDGER_EVENT.foul],
  ['substitution', BATTLE_LEDGER_EVENT.substitution],
  ['shot-clock-violation', BATTLE_LEDGER_EVENT.shotClockViolation],
  ['extra-possession', BATTLE_LEDGER_EVENT.extraPossession],
  ['clone', BATTLE_LEDGER_EVENT.clone],
  ['time-lord', BATTLE_LEDGER_EVENT.timeLord],
  ['body-snatcher', BATTLE_LEDGER_EVENT.bodySnatcher],
  ['great-equalizer', BATTLE_LEDGER_EVENT.greatEqualizer],
  ['four-point-dunk', BATTLE_LEDGER_EVENT.fourPointDunk],
  ['golden-assist', BATTLE_LEDGER_EVENT.goldenAssist],
  ['heat-check', BATTLE_LEDGER_EVENT.heatCheck],
  ['putback', BATTLE_LEDGER_EVENT.putback],
  ['and-one-bonus', BATTLE_LEDGER_EVENT.andOneBonus],
  ['double-or-nothing-foul', BATTLE_LEDGER_EVENT.doubleOrNothingFoul],
  ['possession-refund', BATTLE_LEDGER_EVENT.possessionRefund],
  ['rebound-loop', BATTLE_LEDGER_EVENT.reboundLoop],
  ['bounty', BATTLE_LEDGER_EVENT.bounty],
  ['foul-relief', BATTLE_LEDGER_EVENT.foulRelief],
  ['roulette', BATTLE_LEDGER_EVENT.roulette],
  ['buzzer-bandit', BATTLE_LEDGER_EVENT.buzzerBandit],
  ['charity-casino', BATTLE_LEDGER_EVENT.charityCasino],
  ['fusion-dance', BATTLE_LEDGER_EVENT.fusionDance],
  ['darwinism', BATTLE_LEDGER_EVENT.darwinism],
  ['cold-blooded', BATTLE_LEDGER_EVENT.coldBlooded],
  ['triple-threat', BATTLE_LEDGER_EVENT.tripleThreat],
  ['oops-all-centers', BATTLE_LEDGER_EVENT.oopsAllCenters],
  ['hostile-takeover', BATTLE_LEDGER_EVENT.hostileTakeover],
  ['game-end', BATTLE_LEDGER_EVENT.gameEnd],
]);

export function createTapeAuditReader(
  input: HavocBattleInput,
  tape: HavocBattleTape,
  result: HavocBattleResult,
  participants: ReadonlyMap<string, AuditParticipantRecord>,
): BattleAuditReader {
  return new TapeAuditReader(input, tape, result, participants);
}

class TapeAuditReader implements BattleAuditReader {
  readonly eventCount: number;
  readonly scoringCount: number;
  private readonly input: HavocBattleInput;
  private readonly tape: HavocBattleTape;
  private readonly result: HavocBattleResult;
  private readonly participants: ReadonlyMap<string, AuditParticipantRecord>;
  private readonly sideIndexBySide: ReadonlyMap<HavocHomeAway, SideIndex>;

  constructor(
    input: HavocBattleInput,
    tape: HavocBattleTape,
    result: HavocBattleResult,
    participants: ReadonlyMap<string, AuditParticipantRecord>,
  ) {
    this.input = input;
    this.tape = tape;
    this.result = result;
    this.participants = participants;
    this.eventCount = tape.events.length;
    this.scoringCount = tape.scoring.length;
    this.sideIndexBySide = new Map<HavocHomeAway, SideIndex>([
      [input.home.side, 0],
      [input.away.side, 1],
    ]);
  }

  eventKind(record: number): number | null {
    return TAPE_KIND_CODES.get((this.tape.events[record] as TapeEvent).kind) ?? null;
  }

  eventSequence(record: number): number {
    return (this.tape.events[record] as TapeEvent).sequence;
  }

  eventGameNumber(record: number): number {
    return (this.tape.events[record] as TapeEvent).gameNumber;
  }

  eventNumber(record: number, field: number): number {
    const event = this.tape.events[record] as TapeEvent;
    switch (event.kind) {
      case 'possession-start':
        return field === 5 ? event.possessionId : 0;
      case 'shot-attempt':
        return field === 10 ? event.nominalPoints : 0;
      case 'turnover-cancelled':
        return field === 7 ? event.originalSequence : 0;
      case 'foul':
        return field === 10 ? event.technicalFreeThrows : 0;
      case 'foul-relief':
        return field === 8 ? event.chargedFoulsAfter : 0;
      case 'shot-clock-violation':
        return field === 7 ? event.limitSeconds : 0;
      case 'time-lord':
        return field === 6 ? event.fullSeconds : 0;
      case 'great-equalizer':
        return field === 7 ? event.cappedInstanceIds.length : 0;
      case 'rebound-loop':
        return field === 8 ? event.granted : 0;
      case 'double-or-nothing-foul':
        return field === 7 ? event.foulSequence : 0;
      case 'oops-all-centers': {
        return field === 8 ? event.resizedInstanceIds.length : 0;
      }
      default:
        return 0;
    }
  }

  eventFlag(record: number, field: number): boolean {
    const event = this.tape.events[record] as TapeEvent;
    switch (event.kind) {
      case 'shot-attempt':
        return field === 9 ? event.made : false;
      case 'free-throw-attempt':
        return field === 7 ? event.made : false;
      case 'rebound':
        return field === 7 ? event.offensive : false;
      default:
        return false;
    }
  }

  eventHandle(record: number, field: number): AuditHandle {
    const event = this.tape.events[record] as TapeEvent;
    switch (event.kind) {
      case 'shot-attempt':
        return event.shooterInstanceId;
      case 'free-throw-attempt':
        return event.shooterInstanceId;
      case 'rebound':
        return event.playerInstanceId;
      case 'assist':
        return field === 5 ? event.assisterInstanceId : event.scorerInstanceId;
      case 'steal':
        return event.stealerInstanceId;
      case 'block':
        return field === 5 ? event.blockerInstanceId : event.shooterInstanceId;
      case 'turnover':
        return event.playerInstanceId;
      case 'foul':
        return event.foulerInstanceId;
      case 'substitution':
        return field === 5 ? event.outInstanceId : event.inInstanceId;
      case 'extra-possession':
        return event.ownerInstanceId;
      case 'clone':
        return field === 6 ? event.ownerInstanceId : event.cloneInstanceId;
      case 'body-snatcher':
        return field === 6 ? event.ownerInstanceId : event.targetInstanceId;
      case 'great-equalizer': {
        if (field === 6) return event.ownerInstanceId;
        return event.cappedInstanceIds[field - 8] as AuditHandle;
      }
      case 'four-point-dunk':
        return event.shooterInstanceId;
      case 'golden-assist':
        return event.assisterInstanceId;
      case 'heat-check':
        return event.ownerInstanceId;
      case 'putback':
        return event.ownerInstanceId;
      case 'and-one-bonus':
        return event.shooterInstanceId;
      case 'foul-relief':
        return event.ownerInstanceId;
      case 'double-or-nothing-foul':
        return event.ownerInstanceId;
      case 'possession-refund':
        return event.ownerInstanceId;
      case 'rebound-loop':
        return event.ownerInstanceId;
      case 'bounty':
        return event.ownerInstanceId;
      case 'roulette':
        return event.ownerInstanceId;
      case 'buzzer-bandit':
        return field === 6 ? event.ownerInstanceId : event.shooterInstanceId;
      case 'charity-casino':
        return event.ownerInstanceId;
      case 'fusion-dance':
        return field === 6 ? event.ownerInstanceId : event.donorInstanceId;
      case 'darwinism':
        return field === 5 ? event.ownerInstanceId : event.shooterInstanceId;
      case 'cold-blooded':
        return event.ownerInstanceId;
      case 'triple-threat':
        return event.ownerInstanceId;
      case 'oops-all-centers':
        return event.ownerInstanceId;
      case 'hostile-takeover':
        return field === 6
          ? event.ownerInstanceId
          : field === 8
            ? event.fromInstanceId
            : event.toInstanceId;
      default:
        return '';
    }
  }

  eventSide(record: number, field: number): AuditSide {
    const event = this.tape.events[record] as TapeEvent;
    if (field === 5) return event.kind === 'time-lord' ? event.side : '';
    if (field === 6) {
      switch (event.kind) {
        case 'possession-start':
          return event.offenseSide;
        case 'shot-attempt':
        case 'free-throw-attempt':
        case 'rebound':
        case 'steal':
        case 'turnover':
        case 'foul':
        case 'rebound-loop':
        case 'double-or-nothing-foul':
          return event.side;
        case 'shot-clock-violation':
          return event.offenseSide;
        default:
          return '';
      }
    }
    if (field === 7) {
      switch (event.kind) {
        case 'assist':
        case 'block':
        case 'extra-possession':
        case 'cold-blooded':
          return event.side;
        default:
          return '';
      }
    }
    return '';
  }

  eventOutcome(record: number): string {
    const event = this.tape.events[record] as TapeEvent;
    return 'outcome' in event ? event.outcome : '';
  }

  substitutionReason(record: number): string {
    const event = this.tape.events[record] as TapeEvent;
    return event.kind === 'substitution' ? event.reason : '';
  }

  foulShootingShooter(record: number): AuditHandle | null {
    const event = this.tape.events[record] as TapeEvent;
    if (event.kind !== 'foul') return null;
    return event.shooting && event.shooterInstanceId !== null ? event.shooterInstanceId : null;
  }

  coldBloodedScoringSequence(record: number): number | null {
    const event = this.tape.events[record] as TapeEvent;
    return event.kind === 'cold-blooded' ? event.scoringSequence : null;
  }

  possessionId(record: number): number | null {
    const event = this.tape.events[record] as TapeEvent;
    return event.kind === 'extra-possession' ? event.possessionId : null;
  }

  scoringSequence(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).sequence;
  }

  scoringGameNumber(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).gameNumber;
  }

  scoringSide(record: number): AuditSide {
    return (this.tape.scoring[record] as TapeScoring).side;
  }

  scoringIsBonus(record: number): boolean {
    return (this.tape.scoring[record] as TapeScoring).kind === 'bonus';
  }

  scoringActor(record: number): AuditHandle {
    return (this.tape.scoring[record] as TapeScoring).actorInstanceId;
  }

  scoringOriginalEventSequence(record: number): number | null {
    return (this.tape.scoring[record] as TapeScoring).originalEventSequence;
  }

  scoringBeneficiary(record: number): AuditHandle | null {
    return (this.tape.scoring[record] as TapeScoring).beneficiaryInstanceId;
  }

  scoringNominal(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).nominalPoints;
  }

  scoringPoints(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).points;
  }

  scoringPeriod(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).period;
  }

  scoringAddendCount(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).addends.length;
  }

  scoringAddendSource(record: number, index: number): string {
    const addend = (this.tape.scoring[record] as TapeScoring).addends[
      index
    ] as TapeScoring['addends'][number];
    return addend.source;
  }

  scoringAddendPoints(record: number, index: number): number {
    const addend = (this.tape.scoring[record] as TapeScoring).addends[
      index
    ] as TapeScoring['addends'][number];
    return addend.points;
  }

  scoringMultiplierCount(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).multipliers.length;
  }

  scoringMultiplierSource(record: number, index: number): string {
    const multiplier = (this.tape.scoring[record] as TapeScoring).multipliers[
      index
    ] as TapeScoring['multipliers'][number];
    return multiplier.source;
  }

  scoringMultiplierFactor(record: number, index: number): number {
    const multiplier = (this.tape.scoring[record] as TapeScoring).multipliers[
      index
    ] as TapeScoring['multipliers'][number];
    return multiplier.factor;
  }

  scoringOwnerCount(record: number): number {
    return (this.tape.scoring[record] as TapeScoring).owners.length;
  }

  scoringOwner(record: number, index: number): AuditHandle {
    const owner = (this.tape.scoring[record] as TapeScoring).owners[index] as string;
    return owner;
  }

  sideIndexOf(side: AuditSide): SideIndex | undefined {
    return this.sideIndexBySide.get(side as HavocHomeAway);
  }

  sideLabel(side: AuditSide): string {
    return String(side);
  }

  teamSide(side: 0 | 1): AuditSide {
    return side === 0 ? this.input.home.side : this.input.away.side;
  }

  extraPossessionKey(side: AuditSide, owner: AuditHandle): string | number {
    return `${String(side)}:${String(owner)}`;
  }

  describeExtraPossessionKey(key: string | number): string {
    return String(key);
  }

  participant(handle: AuditHandle): AuditParticipantRecord | undefined {
    return this.participants.get(handle as string);
  }

  instanceId(handle: AuditHandle): string {
    return handle as string;
  }

  initializeActive(active: Set<AuditHandle>): void {
    for (const starter of this.input.home.starters) {
      const participant = this.participants.get(starter.instanceId);
      if (participant !== undefined) active.add(participant.instanceId);
    }
    for (const starter of this.input.away.starters) {
      const participant = this.participants.get(starter.instanceId);
      if (participant !== undefined) active.add(participant.instanceId);
    }
  }

  substitutionOutRecord(
    _handle: AuditHandle,
    activeParticipant: AuditParticipantRecord | undefined,
  ): AuditParticipantRecord | undefined {
    return activeParticipant;
  }

  resultLineHandle(line: AuditResultLine): AuditHandle | undefined {
    return line.instanceId;
  }

  foulResultLine(handle: AuditHandle): AuditResultLine | undefined {
    const instanceId = handle as string;
    for (const line of this.result.home.participants) {
      if (line.instanceId === instanceId) return line;
    }
    for (const line of this.result.away.participants) {
      if (line.instanceId === instanceId) return line;
    }
    return undefined;
  }

  forEachFoulState(
    states: ReadonlyMap<AuditHandle, AuditFoulState>,
    visit: (handle: AuditHandle, state: AuditFoulState) => void,
  ): void {
    for (const [handle, state] of states) visit(handle, state);
  }
}
