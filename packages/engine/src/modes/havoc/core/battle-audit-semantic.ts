import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocHomeAway,
  HavocParticipantKind,
  HavocScoringSource,
} from '@hoop-rush/data-contracts';
import { HAVOC_PERSONAL_FOUL_LIMIT, havocScoringSourceSchema } from '@hoop-rush/data-contracts';
import type { SideIndex } from '../../../sim/recorder.ts';
import { BATTLE_LEDGER_EVENT } from './battle-ledger.ts';
import {
  BATTLE_EVENT_KIND_NAMES,
  BATTLE_EVENT_KINDS,
  BATTLE_EVENT_PAYLOAD0,
  BATTLE_EVENT_PAYLOAD1,
  BATTLE_EVENT_PAYLOAD2,
  BATTLE_EVENT_PAYLOAD3,
  BATTLE_EVENT_PAYLOAD4,
  BATTLE_EVENT_PAYLOAD5,
} from '../../../sim/wasm/possession-layout.gen.ts';
import { HAVOC_SCORING_SOURCE_MUTATION } from './battle-scoring.ts';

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

class TapeAuditReader {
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

const SCORING_SOURCES: ReadonlySet<string> = new Set(havocScoringSourceSchema.options);
const NOT_BONUS = Symbol('not-bonus');

interface PlayerCounts {
  turnovers: number;
  cancelledTurnovers: number;
  assists: number;
  steals: number;
  blocks: number;
  fouls: number;
  rebounds: number;
  oreb: number;
  dreb: number;
}

interface TeamCounts {
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  assists: number;
  steals: number;
  blocks: number;
  fouls: number;
}

interface AttemptRecord {
  made: boolean;
  shooter: AuditHandle;
}

function isScoringSource(value: string): value is HavocScoringSource {
  return SCORING_SOURCES.has(value);
}

function ownsAnyScoringSource(owner: AuditParticipantRecord, sources: readonly string[]): boolean {
  for (const source of sources) {
    if (owner.mutations.has(HAVOC_SCORING_SOURCE_MUTATION[source as HavocScoringSource])) {
      return true;
    }
  }
  return false;
}

/**
 * Independent semantic replay of a recorded battle tape.
 */
export function auditBattleSemanticStream(
  input: HavocBattleInput,
  result: HavocBattleResult,
  tape: HavocBattleTape,
  participants: ReadonlyMap<string, AuditParticipantRecord>,
  fail: (code: string, message: string) => void,
): void {
  const reader = new TapeAuditReader(input, tape, result, participants);
  const resultLines = [...result.home.participants, ...result.away.participants];
  const sidePoints: [number, number] = [0, 0];
  const periodPoints: [number[], number[]] = [
    Array.from({ length: result.home.periods.length }, () => 0),
    Array.from({ length: result.home.periods.length }, () => 0),
  ];
  const actorPoints = new Map<AuditHandle, number>();
  const scoringSideBySequence = new Map<number | null, AuditSide | typeof NOT_BONUS>();
  const freeThrowAttempts = new Map<number, AttemptRecord>();
  const shotAttempts = new Map<number, AttemptRecord>();
  const possessionOffense = new Map<number, AuditSide>();

  for (let record = 0; record < reader.eventCount; record += 1) {
    const kind = reader.eventKind(record);
    if (kind === BATTLE_LEDGER_EVENT.freeThrowAttempt) {
      freeThrowAttempts.set(reader.eventSequence(record), {
        made: reader.eventFlag(record, BATTLE_EVENT_PAYLOAD2),
        shooter: reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0),
      });
    } else if (kind === BATTLE_LEDGER_EVENT.shotAttempt) {
      shotAttempts.set(reader.eventSequence(record), {
        made: reader.eventFlag(record, BATTLE_EVENT_PAYLOAD4),
        shooter: reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0),
      });
    }
    if (kind === BATTLE_LEDGER_EVENT.possessionStart) {
      possessionOffense.set(
        reader.eventNumber(record, BATTLE_EVENT_PAYLOAD0),
        reader.eventSide(record, BATTLE_EVENT_PAYLOAD1),
      );
    }
  }

  const scoringSources: string[] = [];
  let lastScore = -1;
  for (let record = 0; record < reader.scoringCount; record += 1) {
    const sequence = reader.scoringSequence(record);
    if (sequence <= lastScore) fail('scoring-order', 'scoring sequences must strictly increase');
    lastScore = sequence;
    const scoringSideToken = reader.scoringSide(record);
    const sideIndex = reader.sideIndexOf(scoringSideToken);
    const isBonus = reader.scoringIsBonus(record);
    if (!scoringSideBySequence.has(sequence)) {
      scoringSideBySequence.set(sequence, isBonus ? scoringSideToken : NOT_BONUS);
    }
    if (reader.scoringGameNumber(record) !== input.gameNumber) {
      fail('scoring-entry', 'scoring entry game number mismatch');
    }
    const actorHandle = reader.scoringActor(record);
    const actor = reader.participant(actorHandle);
    if (actor === undefined) {
      fail(
        'actor-eligibility',
        `scoring entry actor ${reader.instanceId(actorHandle)} is not a participant`,
      );
      continue;
    }
    const originalSequence = reader.scoringOriginalEventSequence(record);
    const bonusOrigin =
      isBonus && originalSequence !== null
        ? (shotAttempts.get(originalSequence) ?? freeThrowAttempts.get(originalSequence))
        : undefined;
    if (isBonus) {
      if (sideIndex === undefined || actor.sideIndex === sideIndex) {
        fail('actor-eligibility', 'bonus scoring actor is not opposing the scoring side');
      }
      if (bonusOrigin === undefined) {
        fail('scoring-entry', 'bonus scoring entry references no shot attempt');
      } else if (bonusOrigin.made || bonusOrigin.shooter !== actorHandle) {
        fail('scoring-entry', 'bonus scoring entry does not reference its own missed attempt');
      }
    } else if (sideIndex === undefined || actor.sideIndex !== sideIndex) {
      fail('actor-eligibility', `scoring entry actor ${actor.instanceId} is on the wrong side`);
    }
    const beneficiary = reader.scoringBeneficiary(record);
    if (beneficiary !== null && reader.participant(beneficiary) === undefined) {
      fail(
        'actor-eligibility',
        `scoring beneficiary ${reader.instanceId(beneficiary)} is not a participant`,
      );
    }
    const entryPoints = reader.scoringPoints(record);
    let points = reader.scoringNominal(record);
    let dunkBonus = 0;
    scoringSources.length = 0;
    const addendCount = reader.scoringAddendCount(record);
    for (let index = 0; index < addendCount; index += 1) {
      const source = reader.scoringAddendSource(record, index);
      scoringSources.push(source);
      if (!isScoringSource(source)) fail('scoring-entry', `unknown scoring source ${source}`);
      const addendPoints = reader.scoringAddendPoints(record, index);
      if (source === 'four-point-dunk') dunkBonus += addendPoints;
      else points += addendPoints;
    }
    const multiplierCount = reader.scoringMultiplierCount(record);
    for (let index = 0; index < multiplierCount; index += 1) {
      const source = reader.scoringMultiplierSource(record, index);
      scoringSources.push(source);
      if (!isScoringSource(source)) fail('scoring-entry', `unknown scoring source ${source}`);
      points *= reader.scoringMultiplierFactor(record, index);
    }
    points += dunkBonus;
    if (points !== entryPoints) {
      fail(
        'points-ledger',
        `scoring entry ${String(sequence)} points ${String(entryPoints)} != resolved ${String(points)}`,
      );
    }
    const ownerCount = reader.scoringOwnerCount(record);
    for (let index = 0; index < ownerCount; index += 1) {
      const ownerHandle = reader.scoringOwner(record, index);
      const owner = reader.participant(ownerHandle);
      if (owner === undefined) {
        fail(
          'scoring-entry',
          `scoring owner ${reader.instanceId(ownerHandle)} is not a participant`,
        );
        continue;
      }
      if (!ownsAnyScoringSource(owner, scoringSources)) {
        fail(
          'scoring-entry',
          `owner ${owner.instanceId} does not own any scoring source on entry ${String(sequence)}`,
        );
      }
      if (isBonus) {
        if (owner.sideIndex !== actor.sideIndex) {
          fail('scoring-entry', `bonus owner ${owner.instanceId} is not on the actor's side`);
        }
      } else if (owner.sideIndex !== sideIndex) {
        fail('scoring-entry', `owner ${owner.instanceId} is not on the scoring side`);
      }
    }
    if (scoringSources.length > 0 && ownerCount === 0) {
      fail('scoring-entry', `scoring entry ${String(sequence)} has no owners for its sources`);
    }
    const sideBucket = sideIndex ?? 0;
    sidePoints[sideBucket] += entryPoints;
    const periodIndex = reader.scoringPeriod(record) - 1;
    const bucket = periodPoints[sideBucket];
    if (periodIndex >= 0 && periodIndex < bucket.length) {
      bucket[periodIndex] = (bucket[periodIndex] ?? 0) + entryPoints;
    } else {
      fail('period-ledger', `scoring entry ${String(sequence)} period out of range`);
    }
    if (!isBonus) {
      actorPoints.set(actorHandle, (actorPoints.get(actorHandle) ?? 0) + entryPoints);
    }
  }

  for (const side of [0, 1] as const) {
    const team = side === 0 ? result.home : result.away;
    if (sidePoints[side] !== team.points) {
      fail(
        'points-ledger',
        `${team.side} ledger points ${String(sidePoints[side])} != result ${String(team.points)}`,
      );
    }
    for (let index = 0; index < team.periods.length; index += 1) {
      const ledgerPeriod = periodPoints[side][index] ?? 0;
      if (ledgerPeriod !== team.periods[index]) {
        fail(
          'period-ledger',
          `${team.side} period ${String(index + 1)} ledger ${String(ledgerPeriod)} != result ${String(team.periods[index])}`,
        );
      }
    }
  }
  for (const line of resultLines) {
    const handle = reader.resultLineHandle(line);
    const points = handle === undefined ? 0 : (actorPoints.get(handle) ?? 0);
    if (points !== line.points) {
      fail(
        'points-ledger',
        `${line.instanceId} ledger points ${String(points)} != line ${String(line.points)}`,
      );
    }
  }

  const active = new Set<AuditHandle>();
  reader.initializeActive(active);
  const playerCounts = new Map<AuditHandle, PlayerCounts>();
  const playerOf = (handle: AuditHandle): PlayerCounts => {
    let counts = playerCounts.get(handle);
    if (counts === undefined) {
      counts = {
        turnovers: 0,
        cancelledTurnovers: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        fouls: 0,
        rebounds: 0,
        oreb: 0,
        dreb: 0,
      };
      playerCounts.set(handle, counts);
    }
    return counts;
  };
  const teamCounts = new Map<AuditSide, TeamCounts>();
  const teamOf = (side: AuditSide): TeamCounts => {
    let counts = teamCounts.get(side);
    if (counts === undefined) {
      counts = {
        fgm: 0,
        fga: 0,
        tpm: 0,
        tpa: 0,
        ftm: 0,
        fta: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        fouls: 0,
      };
      teamCounts.set(side, counts);
    }
    return counts;
  };
  const foulStates = new Map<AuditHandle, AuditFoulState>();
  const turnedOver = new Set<number>();
  const cancelled = new Set<number>();
  const turnoverSide = new Map<AuditSide, number>();
  const cancelledTurnoverSide = new Map<AuditSide, number>();
  const turnoversBySequence = new Map<number, { side: AuditSide; player: AuditHandle }>();
  const clockViolationSide = new Map<AuditSide, number>();
  const cloneEntered = new Set<AuditHandle>();
  const cloneExited = new Set<AuditHandle>();
  const queued = new Map<string | number, number>();
  const queuedCounts = new Map<string | number, number>();
  const grantCounts = new Map<string | number, number>();
  const foulOwners = new Map<number, { side: AuditSide; hasDoubleOwner: boolean }>();
  const doubleGiftCounts = new Map<number, number>();
  const addCount = <K>(counts: Map<K, number>, key: K, amount = 1): void => {
    counts.set(key, (counts.get(key) ?? 0) + amount);
  };
  const requireActive = (handle: AuditHandle, code: string): AuditParticipantRecord | null => {
    const participant = reader.participant(handle);
    if (participant === undefined || !active.has(handle)) {
      fail(code, `${reader.instanceId(handle)} is not an active actor at its event`);
      return null;
    }
    return participant;
  };

  let lastEvent = -1;
  for (let record = 0; record < reader.eventCount; record += 1) {
    const sequence = reader.eventSequence(record);
    if (sequence <= lastEvent) fail('event-order', 'event sequences must strictly increase');
    lastEvent = sequence;
    if (reader.eventGameNumber(record) !== input.gameNumber) {
      fail('event', 'event game number mismatch');
    }
    switch (reader.eventKind(record)) {
      case BATTLE_LEDGER_EVENT.periodStart:
      case BATTLE_LEDGER_EVENT.periodEnd:
      case BATTLE_LEDGER_EVENT.gameEnd:
        break;
      case BATTLE_LEDGER_EVENT.possessionStart:
        if (reader.sideIndexOf(reader.eventSide(record, BATTLE_EVENT_PAYLOAD1)) === undefined) {
          fail('event', 'possession offense side unknown');
        }
        break;
      case BATTLE_LEDGER_EVENT.shotAttempt: {
        const shooterHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const shooter = requireActive(shooterHandle, 'actor-eligibility');
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        if (shooter !== null && shooter.sideIndex !== reader.sideIndexOf(sideToken)) {
          fail('actor-eligibility', 'shot shooter is on the wrong side');
        }
        const made = reader.eventFlag(record, BATTLE_EVENT_PAYLOAD4);
        const team = teamOf(sideToken);
        team.fga += 1;
        if (made) team.fgm += 1;
        if (reader.eventNumber(record, BATTLE_EVENT_PAYLOAD5) === 3) {
          team.tpa += 1;
          if (made) team.tpm += 1;
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.freeThrowAttempt: {
        const shooter = requireActive(
          reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0),
          'actor-eligibility',
        );
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        if (shooter !== null && shooter.sideIndex !== reader.sideIndexOf(sideToken)) {
          fail('actor-eligibility', 'free-throw shooter is on the wrong side');
        }
        const made = reader.eventFlag(record, BATTLE_EVENT_PAYLOAD2);
        const team = teamOf(sideToken);
        team.fta += 1;
        if (made) team.ftm += 1;
        break;
      }
      case BATTLE_LEDGER_EVENT.rebound: {
        const handle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const rebounder = requireActive(handle, 'actor-eligibility');
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        if (rebounder !== null && rebounder.sideIndex !== reader.sideIndexOf(sideToken)) {
          fail('actor-eligibility', 'rebounder is on the wrong side');
        }
        const counts = playerOf(handle);
        counts.rebounds += 1;
        if (reader.eventFlag(record, BATTLE_EVENT_PAYLOAD2)) counts.oreb += 1;
        else counts.dreb += 1;
        break;
      }
      case BATTLE_LEDGER_EVENT.assist: {
        const assisterHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const scorerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        requireActive(assisterHandle, 'actor-eligibility');
        requireActive(scorerHandle, 'actor-eligibility');
        if (assisterHandle === scorerHandle) fail('assists', 'assist credited to the scorer');
        playerOf(assisterHandle).assists += 1;
        teamOf(reader.eventSide(record, BATTLE_EVENT_PAYLOAD2)).assists += 1;
        break;
      }
      case BATTLE_LEDGER_EVENT.steal: {
        const handle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        requireActive(handle, 'actor-eligibility');
        playerOf(handle).steals += 1;
        teamOf(reader.eventSide(record, BATTLE_EVENT_PAYLOAD1)).steals += 1;
        break;
      }
      case BATTLE_LEDGER_EVENT.block: {
        const blockerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        requireActive(blockerHandle, 'actor-eligibility');
        requireActive(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1), 'actor-eligibility');
        playerOf(blockerHandle).blocks += 1;
        teamOf(reader.eventSide(record, BATTLE_EVENT_PAYLOAD2)).blocks += 1;
        break;
      }
      case BATTLE_LEDGER_EVENT.turnover: {
        const handle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        requireActive(handle, 'actor-eligibility');
        turnedOver.add(sequence);
        playerOf(handle).turnovers += 1;
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        turnoversBySequence.set(sequence, { side: sideToken, player: handle });
        addCount(turnoverSide, sideToken);
        if (cancelled.has(sequence)) {
          addCount(cancelledTurnoverSide, sideToken);
          playerOf(handle).cancelledTurnovers += 1;
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.turnoverCancelled: {
        const originalSequence = reader.eventNumber(record, BATTLE_EVENT_PAYLOAD2);
        if (!turnedOver.has(originalSequence)) {
          fail('turnovers', 'turnover cancellation references no recorded turnover');
        }
        if (!cancelled.has(originalSequence)) {
          cancelled.add(originalSequence);
          const prior = turnoversBySequence.get(originalSequence);
          if (prior !== undefined) {
            addCount(cancelledTurnoverSide, prior.side);
            playerOf(prior.player).cancelledTurnovers += 1;
          }
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.foul: {
        const foulerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const fouler = reader.participant(foulerHandle);
        if (fouler === undefined) {
          fail(
            'actor-eligibility',
            `foul fouler ${reader.instanceId(foulerHandle)} is not a participant`,
          );
          break;
        }
        requireActive(foulerHandle, 'actor-eligibility');
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        const sideIndex = reader.sideIndexOf(sideToken);
        if (fouler.sideIndex !== sideIndex) {
          fail('fouls', 'fouler is on the wrong side');
        }
        let state = foulStates.get(foulerHandle);
        if (state === undefined) {
          state = { committed: 0, charged: 0 };
          foulStates.set(foulerHandle, state);
        }
        state.committed += 1;
        state.charged += 1;
        if (reader.eventNumber(record, BATTLE_EVENT_PAYLOAD5) === 1) {
          if (state.committed < HAVOC_PERSONAL_FOUL_LIMIT) {
            fail('fouls', 'technical free throw before the sixth personal foul');
          }
          if (fouler.kind !== 'replacement') {
            fail('fouls', 'technical free throw by a non-replacement');
          }
        }
        const shootingShooter = reader.foulShootingShooter(record);
        if (shootingShooter !== null) requireActive(shootingShooter, 'actor-eligibility');
        playerOf(foulerHandle).fouls += 1;
        teamOf(sideToken).fouls += 1;
        let hasDoubleOwner = false;
        if (sideIndex !== undefined) {
          for (const activeHandle of active) {
            const activeParticipant = reader.participant(activeHandle);
            if (
              activeParticipant !== undefined &&
              activeParticipant.sideIndex === sideIndex &&
              activeParticipant.mutations.has('double-or-nothing')
            ) {
              hasDoubleOwner = true;
              break;
            }
          }
        }
        foulOwners.set(sequence, { side: sideToken, hasDoubleOwner });
        break;
      }
      case BATTLE_LEDGER_EVENT.foulRelief: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const state = foulStates.get(ownerHandle);
        if (state === undefined) {
          fail('fouls', 'foul relief without a prior foul');
          break;
        }
        if (state.charged > 0) state.charged -= 1;
        if (state.charged !== reader.eventNumber(record, BATTLE_EVENT_PAYLOAD3)) {
          fail('fouls', 'foul relief charge count disagrees with the replay');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.substitution: {
        const outHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const activeOut = active.has(outHandle) ? reader.participant(outHandle) : undefined;
        if (activeOut === undefined) {
          fail('actor-eligibility', 'substitution removes an inactive participant');
        } else {
          active.delete(outHandle);
        }
        const inHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        const incoming = reader.participant(inHandle);
        if (incoming === undefined) {
          fail('actor-eligibility', 'substitution adds an unknown participant');
        } else {
          active.add(inHandle);
        }
        if (reader.substitutionReason(record) === 'foul-out') {
          const state = foulStates.get(outHandle);
          if ((state?.charged ?? 0) < HAVOC_PERSONAL_FOUL_LIMIT) {
            fail('fouls', 'foul-out substitution before six charged fouls');
          }
          const outRecord = reader.substitutionOutRecord(outHandle, activeOut);
          if (incoming !== undefined && outRecord !== undefined) {
            if (incoming.kind !== 'replacement') {
              fail('clones', 'foul-out substitution did not use a replacement');
            }
            if (incoming.ownerInstanceId !== outRecord.instanceId) {
              fail('clones', 'replacement owner does not match the fouled-out starter');
            }
          }
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.clone: {
        const outcome = reader.eventOutcome(record);
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        const cloneHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD2);
        if (outcome === 'entered') {
          if (cloneEntered.has(cloneHandle)) fail('clones', 'clone entered twice');
          cloneEntered.add(cloneHandle);
          const clone = reader.participant(cloneHandle);
          if (clone === undefined || clone.kind !== 'clone') {
            fail('clones', 'clone event references a non-clone participant');
          } else {
            active.add(cloneHandle);
          }
          const owner = reader.participant(ownerHandle);
          if (owner === undefined || !owner.mutations.has('clone-army')) {
            fail('clones', 'clone owner does not own clone-army');
          }
        } else {
          if (cloneExited.has(cloneHandle)) fail('clones', 'clone exited twice');
          cloneExited.add(cloneHandle);
          if (!cloneEntered.has(cloneHandle)) fail('clones', 'clone exited without entering');
          active.delete(cloneHandle);
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.shotClockViolation: {
        const limit = reader.eventNumber(record, BATTLE_EVENT_PAYLOAD2);
        if (limit < 1 || limit > 60) fail('clock', 'invalid shot clock limit');
        addCount(clockViolationSide, reader.eventSide(record, BATTLE_EVENT_PAYLOAD1));
        break;
      }
      case BATTLE_LEDGER_EVENT.extraPossession: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD2);
        const key = reader.extraPossessionKey(sideToken, ownerHandle);
        const outcome = reader.eventOutcome(record);
        if (outcome === 'queued') {
          addCount(queued, key);
          addCount(queuedCounts, key);
        } else if (outcome === 'started') {
          if ((queued.get(key) ?? 0) <= 0) {
            fail('extra-possessions', 'extra possession started without a grant');
          }
          queued.set(key, Math.max(0, (queued.get(key) ?? 0) - 1));
          const possessionId = reader.possessionId(record);
          if (possessionId === null) {
            fail('extra-possessions', 'started extra possession has no possession id');
          } else if (possessionOffense.get(possessionId) !== sideToken) {
            fail('extra-possessions', 'started extra possession has no matching possession-start');
          }
        } else if ((queued.get(key) ?? 0) <= 0) {
          fail('extra-possessions', 'extra possession expired without a grant');
        } else {
          queued.set(key, Math.max(0, (queued.get(key) ?? 0) - 1));
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.reboundLoop: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        const key = reader.extraPossessionKey(sideToken, ownerHandle);
        addCount(grantCounts, key, reader.eventNumber(record, BATTLE_EVENT_PAYLOAD3));
        const owner = reader.participant(ownerHandle);
        if (owner === undefined || !owner.mutations.has('rebound-loop')) {
          fail('extra-possessions', 'rebound loop owner does not own rebound-loop');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.timeLord: {
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD0);
        const sideIndex = reader.sideIndexOf(sideToken);
        if (sideIndex === undefined) {
          fail('time-lord', 'time-lord event side is unknown');
          break;
        }
        let ownOwner = false;
        let opposingOwner = false;
        for (const activeHandle of active) {
          const participant = reader.participant(activeHandle);
          if (participant === undefined || !participant.mutations.has('time-lord')) continue;
          if (participant.sideIndex === sideIndex) ownOwner = true;
          else opposingOwner = true;
        }
        const expected = ownOwner ? 30 : opposingOwner ? 12 : 24;
        const fullSeconds = reader.eventNumber(record, BATTLE_EVENT_PAYLOAD1);
        if (fullSeconds !== expected) {
          fail(
            'time-lord',
            `${reader.sideLabel(sideToken)} time-lord clock ${String(fullSeconds)} != expected ${String(expected)} (own owner ${String(ownOwner)}, opposing owner ${String(opposingOwner)})`,
          );
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.bodySnatcher: {
        const owner = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1));
        const target = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD2));
        if (owner === undefined || !owner.mutations.has('body-snatcher')) {
          fail('body-snatcher', 'body-snatcher owner does not own the mutation');
        }
        if (target === undefined || target.kind !== 'starter') {
          fail('body-snatcher', 'body-snatcher target is not a starter');
        }
        if (owner !== undefined && target !== undefined && owner.sideIndex === target.sideIndex) {
          fail('body-snatcher', 'body-snatcher target is not an opponent');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.greatEqualizer: {
        const owner = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1));
        if (owner === undefined || !owner.mutations.has('the-great-equalizer')) {
          fail('equalizer', 'equalizer owner does not own the mutation');
        }
        const cappedCount = reader.eventNumber(record, BATTLE_EVENT_PAYLOAD2);
        for (let index = 0; index < cappedCount; index += 1) {
          const cappedHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD3 + index);
          const capped = reader.participant(cappedHandle);
          if (capped === undefined) {
            fail('equalizer', `capped participant ${reader.instanceId(cappedHandle)} unknown`);
          } else if (owner !== undefined && capped.sideIndex === owner.sideIndex) {
            fail('equalizer', 'equalizer capped a teammate');
          }
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.fourPointDunk:
      case BATTLE_LEDGER_EVENT.andOneBonus:
        requireActive(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0), 'actor-eligibility');
        break;
      case BATTLE_LEDGER_EVENT.doubleOrNothingFoul: {
        const foulSequence = reader.eventNumber(record, BATTLE_EVENT_PAYLOAD2);
        const sideToken = reader.eventSide(record, BATTLE_EVENT_PAYLOAD1);
        const foul = foulOwners.get(foulSequence);
        if (foul === undefined) {
          fail('double-or-nothing', 'extra free throw references no recorded foul');
        } else {
          if (foul.side !== sideToken) {
            fail('double-or-nothing', 'extra free throw side differs from its foul');
          }
          if (!foul.hasDoubleOwner) {
            fail('double-or-nothing', 'extra free throw without an active Double or Nothing owner');
          }
        }
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const owner = requireActive(ownerHandle, 'actor-eligibility');
        if (owner !== null) {
          if (!owner.mutations.has('double-or-nothing')) {
            fail('double-or-nothing', 'extra free throw owner does not own Double or Nothing');
          }
          if (owner.sideIndex !== reader.sideIndexOf(sideToken)) {
            fail('double-or-nothing', 'extra free throw owner is not on the fouling side');
          }
        }
        addCount(doubleGiftCounts, foulSequence);
        break;
      }
      case BATTLE_LEDGER_EVENT.goldenAssist:
        requireActive(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0), 'actor-eligibility');
        break;
      case BATTLE_LEDGER_EVENT.heatCheck:
      case BATTLE_LEDGER_EVENT.putback:
      case BATTLE_LEDGER_EVENT.bounty:
        requireActive(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1), 'actor-eligibility');
        break;
      case BATTLE_LEDGER_EVENT.possessionRefund:
      case BATTLE_LEDGER_EVENT.roulette:
        requireActive(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0), 'actor-eligibility');
        break;
      case BATTLE_LEDGER_EVENT.buzzerBandit: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        const shooterHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD2);
        const owner = requireActive(ownerHandle, 'actor-eligibility');
        requireActive(shooterHandle, 'actor-eligibility');
        if (owner !== null && !owner.mutations.has('buzzer-bandit')) {
          fail('buzzer-bandit', 'buzzer bandit event without the mutation');
        }
        if (ownerHandle !== shooterHandle) {
          fail('buzzer-bandit', 'buzzer bandit event does not reference its owner');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.charityCasino: {
        const owner = requireActive(
          reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1),
          'actor-eligibility',
        );
        if (owner !== null && !owner.mutations.has('charity-casino')) {
          fail('charity-casino', 'charity casino event without the mutation');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.fusionDance: {
        const owner = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1));
        const donor = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD2));
        if (owner === undefined || !owner.mutations.has('fusion-dance')) {
          fail('fusion-dance', 'fusion dance owner does not own the mutation');
        }
        if (donor === undefined || donor.kind !== 'starter') {
          fail('fusion-dance', 'fusion dance donor is not a starter');
        }
        if (owner !== undefined && donor !== undefined && owner.sideIndex !== donor.sideIndex) {
          fail('fusion-dance', 'fusion dance donor is not a teammate');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.darwinism: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD0);
        const owner = requireActive(ownerHandle, 'actor-eligibility');
        if (owner !== null && !owner.mutations.has('basketball-darwinism')) {
          fail('darwinism', 'darwinism event without the mutation');
        }
        requireActive(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD2), 'actor-eligibility');
        break;
      }
      case BATTLE_LEDGER_EVENT.coldBlooded: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        const owner = reader.participant(ownerHandle);
        if (owner === undefined || !owner.mutations.has('cold-blooded')) {
          fail('cold-blooded', 'cold blooded event without the mutation');
          break;
        }
        const outcome = reader.eventOutcome(record);
        if (outcome === 'consumed') requireActive(ownerHandle, 'actor-eligibility');
        if (outcome === 'penalty') {
          const penaltySequence = reader.coldBloodedScoringSequence(record);
          const hasPenaltyEntry = scoringSideBySequence.has(penaltySequence);
          const penaltySide = scoringSideBySequence.get(penaltySequence);
          if (
            !hasPenaltyEntry ||
            penaltySide === NOT_BONUS ||
            penaltySide === reader.eventSide(record, BATTLE_EVENT_PAYLOAD2)
          ) {
            fail('cold-blooded', 'cold blooded penalty is not an opposing bonus');
          }
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.tripleThreat: {
        const ownerHandle = reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1);
        const owner = reader.participant(ownerHandle);
        if (owner === undefined || !owner.mutations.has('triple-threat')) {
          fail('triple-threat', 'triple threat event without the mutation');
          break;
        }
        if (reader.eventOutcome(record) === 'earned') {
          requireActive(ownerHandle, 'actor-eligibility');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.oopsAllCenters: {
        const owner = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1));
        if (owner === undefined || !owner.mutations.has('oops-all-centers')) {
          fail('oops-all-centers', 'oops all centers event without the mutation');
        }
        if (reader.eventNumber(record, BATTLE_EVENT_PAYLOAD3) !== 5) {
          fail('oops-all-centers', 'oops all centers must resize all five starters');
        }
        break;
      }
      case BATTLE_LEDGER_EVENT.hostileTakeover: {
        const owner = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD1));
        if (owner === undefined || !owner.mutations.has('hostile-takeover')) {
          fail('hostile-takeover', 'hostile takeover event without the mutation');
        }
        const from = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD3));
        const to = reader.participant(reader.eventHandle(record, BATTLE_EVENT_PAYLOAD4));
        if (from === undefined || to === undefined) {
          fail('hostile-takeover', 'hostile takeover references an unknown participant');
        } else if (owner !== undefined) {
          if (from.sideIndex !== owner.sideIndex) {
            fail('hostile-takeover', 'hostile takeover source is not a teammate');
          }
          if (to.sideIndex === owner.sideIndex) {
            fail('hostile-takeover', 'hostile takeover target is not an opponent');
          }
        }
        break;
      }
      default:
        break;
    }
  }

  for (const [sequence, foul] of foulOwners) {
    const gifts = doubleGiftCounts.get(sequence) ?? 0;
    if (foul.hasDoubleOwner && gifts !== 1) {
      fail(
        'double-or-nothing',
        `foul ${String(sequence)} should grant exactly one extra free throw`,
      );
    } else if (!foul.hasDoubleOwner && gifts !== 0) {
      fail(
        'double-or-nothing',
        `foul ${String(sequence)} grants extra free throws without a Double or Nothing owner`,
      );
    }
  }
  reader.forEachFoulState(foulStates, (handle, state) => {
    const line = reader.foulResultLine(handle);
    if (line === undefined) return;
    if (line.fouls !== state.committed) {
      fail(
        'fouls',
        `${reader.instanceId(handle)} committed fouls ${String(state.committed)} != line ${String(line.fouls)}`,
      );
    }
    if (line.chargedFouls !== state.charged) {
      fail(
        'fouls',
        `${reader.instanceId(handle)} charged fouls ${String(state.charged)} != line ${String(line.chargedFouls)}`,
      );
    }
  });
  for (const line of resultLines) {
    const handle = reader.resultLineHandle(line);
    if ((handle === undefined || !foulStates.has(handle)) && line.fouls !== 0) {
      fail('fouls', `${line.instanceId} has recorded fouls but no foul events`);
    }
  }

  for (const side of [0, 1] as const) {
    const team = side === 0 ? result.home : result.away;
    const teamToken = reader.teamSide(side);
    const counts = teamCounts.get(teamToken);
    const total = (field: keyof TeamCounts): number => counts?.[field] ?? 0;
    if (total('fgm') !== team.fieldGoals.made) {
      fail('counts', `${team.side} made field goals disagree with the tape`);
    }
    if (total('fga') !== team.fieldGoals.attempted) {
      fail('counts', `${team.side} field-goal attempts disagree with the tape`);
    }
    if (total('tpm') !== team.threes.made) {
      fail('counts', `${team.side} made threes disagree with the tape`);
    }
    if (total('tpa') !== team.threes.attempted) {
      fail('counts', `${team.side} three attempts disagree with the tape`);
    }
    if (total('ftm') !== team.freeThrows.made) {
      fail('counts', `${team.side} made free throws disagree with the tape`);
    }
    if (total('fta') !== team.freeThrows.attempted) {
      fail('counts', `${team.side} free-throw attempts disagree with the tape`);
    }
    if (total('assists') !== team.assists) {
      fail('counts', `${team.side} assists disagree with the tape`);
    }
    if (total('steals') !== team.steals) {
      fail('counts', `${team.side} steals disagree with the tape`);
    }
    if (total('blocks') !== team.blocks) {
      fail('counts', `${team.side} blocks disagree with the tape`);
    }
    if (total('fouls') !== team.fouls) {
      fail('counts', `${team.side} fouls disagree with the tape`);
    }
    const officialTurnovers =
      (turnoverSide.get(teamToken) ?? 0) - (cancelledTurnoverSide.get(teamToken) ?? 0);
    const violations = clockViolationSide.get(teamToken) ?? 0;
    if (officialTurnovers + violations !== team.turnovers) {
      fail(
        'turnovers',
        `${team.side} official turnovers ${String(officialTurnovers)} + clock violations ${String(violations)} != result ${String(team.turnovers)}`,
      );
    }
  }
  for (const line of resultLines) {
    const handle = reader.resultLineHandle(line);
    const counts = handle === undefined ? undefined : playerCounts.get(handle);
    const official =
      (handle === undefined ? 0 : (counts?.turnovers ?? 0)) -
      (handle === undefined ? 0 : (counts?.cancelledTurnovers ?? 0));
    if (official > line.turnovers) {
      fail(
        'turnovers',
        `${line.instanceId} official turnover events ${String(official)} exceed line ${String(line.turnovers)}`,
      );
    }
    if (handle === undefined) continue;
    if ((counts?.assists ?? 0) !== line.assists) {
      fail('counts', `${line.instanceId} assists disagree with the tape`);
    }
    if ((counts?.steals ?? 0) !== line.steals) {
      fail('counts', `${line.instanceId} steals disagree with the tape`);
    }
    if ((counts?.blocks ?? 0) !== line.blocks) {
      fail('counts', `${line.instanceId} blocks disagree with the tape`);
    }
    if ((counts?.fouls ?? 0) !== line.fouls) {
      fail('counts', `${line.instanceId} fouls disagree with the tape`);
    }
    if ((counts?.rebounds ?? 0) !== line.rebounds.total) {
      fail('counts', `${line.instanceId} rebounds disagree with the tape`);
    }
    if ((counts?.oreb ?? 0) !== line.rebounds.offensive) {
      fail('counts', `${line.instanceId} offensive rebounds disagree with the tape`);
    }
    if ((counts?.dreb ?? 0) !== line.rebounds.defensive) {
      fail('counts', `${line.instanceId} defensive rebounds disagree with the tape`);
    }
  }

  for (const [key, pending] of queued) {
    if (pending === 0) continue;
    fail(
      'extra-possessions',
      `unexpired extra possessions remain for ${reader.describeExtraPossessionKey(key)}`,
    );
  }
  for (const [key, granted] of grantCounts) {
    if ((queuedCounts.get(key) ?? 0) !== granted) {
      fail(
        'extra-possessions',
        `rebound loop grants ${String(granted)} != queued extra possessions ${String(queuedCounts.get(key) ?? 0)}`,
      );
    }
  }
}
