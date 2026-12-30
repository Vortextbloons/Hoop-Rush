import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocHomeAway,
  HavocParticipantKind,
} from '@hoop-rush/data-contracts';
import type { SideIndex } from '../../../sim/recorder.ts';
import {
  BATTLE_EVENT_KIND_NAMES,
  BATTLE_EVENT_KINDS,
} from '../../../sim/wasm/possession-layout.gen.ts';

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

type TapeEvent = HavocBattleTape['events'][number];
type TapeScoring = HavocBattleTape['scoring'][number];

const TAPE_EVENT_KIND_IDS = Object.values(BATTLE_EVENT_KINDS);
const TAPE_KIND_CODES: ReadonlyMap<string, number> = new Map<string, number>(
  BATTLE_EVENT_KIND_NAMES.map((name, index) => [name, TAPE_EVENT_KIND_IDS[index] ?? index + 1]),
);

export class TapeAuditReader {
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
