import type {
  EraSimulationProfile,
  HavocBattleEvent,
  HavocBattleInput,
  HavocBattleMutationRollup,
  HavocBattleScoringEntry,
  HavocHighlight,
  HavocTeamResult,
  HavocScoringSource,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import { HAVOC_MUTATION_IDS } from '@hoop-rush/data-contracts';
import type { HavocEvidence } from '../../../sim/havoc-runtime.ts';
import { eraPossEstimatePerTrip, turnoverProbability } from '../../../sim/security.ts';
import {
  BATTLE_LEDGER_EVENT,
  BATTLE_LEDGER_EVENT_FIELDS,
  BATTLE_LEDGER_SCORING_FIELDS,
  BATTLE_LEDGER_SCORING_SOURCES,
} from './battle-ledger.ts';
import type { HavocBattleLedger, HavocBattleLedgerParticipant } from './battle-ledger.ts';
import { SHOT_ZONES } from '../../../domain/zones.ts';
import {
  BATTLE_EVENT_FIELDS,
  BATTLE_SCORING_FIELDS,
  BATTLE_PARTICIPANT_RECORD_FIELDS,
  BATTLE_TEAM_RECORD_FIELDS,
  BATTLE_ROLLUP_FIELDS,
  BATTLE_HIGHLIGHT_FIELDS,
  BATTLE_OUTPUT_HEADER_DOUBLES,
  BATTLE_SCRATCH_DOUBLES,
  POSSESSION_STAT_FIELD_GOAL_MAKES,
  POSSESSION_STAT_FIELD_GOAL_ATTEMPTS,
  POSSESSION_STAT_THREE_MAKES,
  POSSESSION_STAT_THREE_ATTEMPTS,
  POSSESSION_STAT_FREE_THROW_MAKES,
  POSSESSION_STAT_FREE_THROW_ATTEMPTS,
  POSSESSION_STAT_OFFENSIVE_REBOUNDS,
  POSSESSION_STAT_DEFENSIVE_REBOUNDS,
  POSSESSION_STAT_ASSISTS,
  POSSESSION_STAT_STEALS,
  POSSESSION_STAT_BLOCKS,
  POSSESSION_STAT_TURNOVERS,
  POSSESSION_STAT_FOULS,
  POSSESSION_STAT_TEAM_REBOUNDS,
  BATTLE_OUTPUT_TEAM_COUNT,
  BATTLE_OUTPUT_PARTICIPANT_COUNT,
  BATTLE_OUTPUT_ROLLUP_COUNT,
  BATTLE_OUTPUT_HIGHLIGHT_COUNT,
  BATTLE_EVENT_KIND,
  BATTLE_EVENT_SEQUENCE,
  BATTLE_EVENT_GAME_NUMBER,
  BATTLE_EVENT_PERIOD,
  BATTLE_EVENT_CLOCK_SECONDS,
  BATTLE_EVENT_PAYLOAD0,
  BATTLE_EVENT_PAYLOAD1,
  BATTLE_EVENT_PAYLOAD2,
  BATTLE_EVENT_PAYLOAD3,
  BATTLE_EVENT_PAYLOAD4,
  BATTLE_EVENT_PAYLOAD5,
  BATTLE_EVENT_POSSESSION_ID,
  BATTLE_SCORING_SEQUENCE,
  BATTLE_SCORING_GAME_NUMBER,
  BATTLE_SCORING_PERIOD,
  BATTLE_SCORING_CLOCK_SECONDS,
  BATTLE_SCORING_POSSESSION_ID,
  BATTLE_SCORING_SIDE,
  BATTLE_SCORING_KIND,
  BATTLE_SCORING_ACTOR_INDEX,
  BATTLE_SCORING_BENEFICIARY_INDEX,
  BATTLE_SCORING_NOMINAL_POINTS,
  BATTLE_SCORING_POINTS,
  BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE,
  BATTLE_SCORING_ADDEND_COUNT,
  BATTLE_SCORING_MULTIPLIER_COUNT,
  BATTLE_SCORING_OWNER_COUNT,
  BATTLE_SCORING_OWNERS,
  BATTLE_SCORING_ADDENDS,
  BATTLE_SCORING_MULTIPLIERS,
  BATTLE_PARTICIPANT_RECORD_ACTIVE_SECONDS,
  BATTLE_PARTICIPANT_RECORD_CHARGED_FOULS,
  BATTLE_PARTICIPANT_RECORD_STARTED,
  BATTLE_PARTICIPANT_RECORD_POINTS,
  BATTLE_PARTICIPANT_RECORD_STATS,
  BATTLE_TEAM_RECORD_POINTS,
  BATTLE_TEAM_RECORD_STATS,
  BATTLE_TEAM_RECORD_TEAM_BONUS_POINTS,
  BATTLE_TEAM_RECORD_COURT_SECONDS,
  BATTLE_ROLLUP_RECORD_OWNER_INDEX,
  BATTLE_ROLLUP_RECORD_MUTATION_INDEX,
  BATTLE_ROLLUP_RECORD_SIDE,
  BATTLE_ROLLUP_RECORD_COUNTERS,
  BATTLE_ROLLUP_RECORD_SWAP_SECONDS,
  BATTLE_ROLLUP_RECORD_CAP_SECONDS,
  BATTLE_ROLLUP_RECORD_ACTIVE_SECONDS,
  BATTLE_ROLLUP_COUNTER_TRIGGERS,
  BATTLE_ROLLUP_COUNTER_POINTS_DELTA,
  BATTLE_ROLLUP_COUNTER_FREE_THROWS,
  BATTLE_ROLLUP_COUNTER_TURNOVERS_CANCELLED,
  BATTLE_ROLLUP_COUNTER_EXTRA_EARNED,
  BATTLE_ROLLUP_COUNTER_EXTRA_USED,
  BATTLE_ROLLUP_COUNTER_EXTRA_EXPIRED,
  BATTLE_ROLLUP_COUNTER_SWAP_POINTS,
  BATTLE_ROLLUP_COUNTER_RATING_CHANGES,
  BATTLE_HIGHLIGHT_RECORD_KIND,
  BATTLE_HIGHLIGHT_RECORD_PERIOD,
  BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS,
  BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX,
  BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX,
  BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA,
  BATTLE_SCORING_KIND_NAMES,
  BATTLE_HIGHLIGHT_KIND_NAMES,
} from '../../../sim/wasm/possession-layout.gen.ts';
import { _memoryView, battleKernel } from './battle-wasm.ts';
import type { _ParticipantBinding } from './battle-wasm.ts';

export function _turnoverProbabilityFor(
  player: SimulationPlayer,
  pressure: number,
  profile: EraSimulationProfile,
  evidence: HavocEvidence | undefined,
): number {
  return turnoverProbability(
    player,
    pressure,
    eraPossEstimatePerTrip(profile) ?? 1,
    profile,
    0,
    0,
    evidence,
  );
}
function sideName(side: number): 'home' | 'away' {
  return side === 0 ? 'home' : 'away';
}

function shotZoneName(zone: number): (typeof SHOT_ZONES)[number] {
  return SHOT_ZONES[zone] ?? 'rim';
}

function shotKindName(kind: number): 'layup' | 'dunk' | 'jumper' {
  return kind === 2 ? 'dunk' : kind === 1 ? 'layup' : 'jumper';
}

function scoringSourceName(source: number): HavocScoringSource {
  return BATTLE_LEDGER_SCORING_SOURCES[source] ?? 'roulette';
}

function decodeEvents(
  handle: number,
  bindings: readonly _ParticipantBinding[],
): HavocBattleEvent[] {
  const count = battleKernel().battle_event_count(handle);
  const pointer = battleKernel().battle_event_ptr(handle);
  const records = _memoryView(pointer, count * BATTLE_EVENT_FIELDS, Float64Array);
  const instance = (index: number): string => {
    const binding = bindings[index];
    return binding?.participant.instanceId ?? '';
  };
  const side = (value: number): 'home' | 'away' => sideName(value);
  const events: HavocBattleEvent[] = [];
  for (let record = 0; record < count; record += 1) {
    const base = record * BATTLE_EVENT_FIELDS;
    const value = (field: number): number => records[base + field] ?? 0;
    const kind = value(BATTLE_EVENT_KIND);
    const common = {
      sequence: value(BATTLE_EVENT_SEQUENCE),
      gameNumber: value(BATTLE_EVENT_GAME_NUMBER),
      period: value(BATTLE_EVENT_PERIOD),
      clockSeconds: value(BATTLE_EVENT_CLOCK_SECONDS),
    };
    let event: HavocBattleEvent;
    switch (kind) {
      case BATTLE_LEDGER_EVENT.periodStart:
        event = { ...common, kind: 'period-start' };
        break;
      case BATTLE_LEDGER_EVENT.periodEnd:
        event = {
          ...common,
          kind: 'period-end',
          homeScore: value(BATTLE_EVENT_PAYLOAD0),
          awayScore: value(BATTLE_EVENT_PAYLOAD1),
        };
        break;
      case BATTLE_LEDGER_EVENT.possessionStart:
        event = {
          ...common,
          kind: 'possession-start',
          possessionId: value(BATTLE_EVENT_PAYLOAD0),
          offenseSide: side(value(BATTLE_EVENT_PAYLOAD1)),
        };
        break;
      case BATTLE_LEDGER_EVENT.shotAttempt:
        event = {
          ...common,
          kind: 'shot-attempt',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          zone: shotZoneName(value(BATTLE_EVENT_PAYLOAD2)),
          shotKind: shotKindName(value(BATTLE_EVENT_PAYLOAD3)),
          made: value(BATTLE_EVENT_PAYLOAD4) !== 0,
          nominalPoints: value(BATTLE_EVENT_PAYLOAD5) === 3 ? 3 : 2,
        };
        break;
      case BATTLE_LEDGER_EVENT.freeThrowAttempt:
        event = {
          ...common,
          kind: 'free-throw-attempt',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          made: value(BATTLE_EVENT_PAYLOAD2) !== 0,
          bonus: value(BATTLE_EVENT_PAYLOAD3) !== 0,
        };
        break;
      case BATTLE_LEDGER_EVENT.rebound:
        event = {
          ...common,
          kind: 'rebound',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          playerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          offensive: value(BATTLE_EVENT_PAYLOAD2) !== 0,
        };
        break;
      case BATTLE_LEDGER_EVENT.assist:
        event = {
          ...common,
          kind: 'assist',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          assisterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          scorerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
        };
        break;
      case BATTLE_LEDGER_EVENT.steal:
        event = {
          ...common,
          kind: 'steal',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          stealerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
        };
        break;
      case BATTLE_LEDGER_EVENT.block:
        event = {
          ...common,
          kind: 'block',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          blockerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
        };
        break;
      case BATTLE_LEDGER_EVENT.turnover:
        event = {
          ...common,
          kind: 'turnover',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          playerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
        };
        break;
      case BATTLE_LEDGER_EVENT.turnoverCancelled:
        event = {
          ...common,
          kind: 'turnover-cancelled',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          playerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          originalSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.foul:
        event = {
          ...common,
          kind: 'foul',
          possessionId: value(BATTLE_EVENT_POSSESSION_ID),
          foulerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          shooting: value(BATTLE_EVENT_PAYLOAD2) !== 0,
          shooterInstanceId:
            value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : instance(value(BATTLE_EVENT_PAYLOAD3)),
          freeThrowsAwarded: value(BATTLE_EVENT_PAYLOAD4),
          technicalFreeThrows: value(BATTLE_EVENT_PAYLOAD5),
        };
        break;
      case BATTLE_LEDGER_EVENT.substitution:
        event = {
          ...common,
          kind: 'substitution',
          outInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          inInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          reason: 'foul-out',
        };
        break;
      case BATTLE_LEDGER_EVENT.shotClockViolation:
        event = {
          ...common,
          kind: 'shot-clock-violation',
          possessionId: value(BATTLE_EVENT_PAYLOAD0),
          offenseSide: side(value(BATTLE_EVENT_PAYLOAD1)),
          limitSeconds: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.extraPossession:
        event = {
          ...common,
          kind: 'extra-possession',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'queued'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'started'
                : 'expired',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          possessionId: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.clone:
        event = {
          ...common,
          kind: 'clone',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'entered' : 'exited',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          cloneInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
          reason:
            value(BATTLE_EVENT_PAYLOAD4) < 0
              ? null
              : value(BATTLE_EVENT_PAYLOAD4) === 0
                ? 'owner-exited'
                : 'fouled-out',
        };
        break;
      case BATTLE_LEDGER_EVENT.timeLord:
        event = {
          ...common,
          kind: 'time-lord',
          side: side(value(BATTLE_EVENT_PAYLOAD0)),
          fullSeconds: value(BATTLE_EVENT_PAYLOAD1),
          reboundSeconds: value(BATTLE_EVENT_PAYLOAD2),
          source: value(BATTLE_EVENT_PAYLOAD3) === 0 ? 'tipoff' : 'owner-exit',
        };
        break;
      case BATTLE_LEDGER_EVENT.bodySnatcher:
        event = {
          ...common,
          kind: 'body-snatcher',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'applied' : 'ended',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          targetInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
        };
        break;
      case BATTLE_LEDGER_EVENT.greatEqualizer: {
        const capped = Array.from({ length: value(BATTLE_EVENT_PAYLOAD2) }, (_v, index) =>
          instance(value(BATTLE_EVENT_PAYLOAD3 + index)),
        );
        event = {
          ...common,
          kind: 'great-equalizer',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'applied' : 'updated',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          cappedInstanceIds: capped,
        };
        break;
      }
      case BATTLE_LEDGER_EVENT.fourPointDunk:
        event = {
          ...common,
          kind: 'four-point-dunk',
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.goldenAssist:
        event = {
          ...common,
          kind: 'golden-assist',
          assisterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.heatCheck:
        event = {
          ...common,
          kind: 'heat-check',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : 'expired',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.putback:
        event = {
          ...common,
          kind: 'putback',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : 'lost',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          reboundSequence: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.andOneBonus:
        event = {
          ...common,
          kind: 'and-one-bonus',
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          foulSequence: value(BATTLE_EVENT_PAYLOAD2),
          bonusFreeThrows: value(BATTLE_EVENT_PAYLOAD3) === 2 ? 2 : 1,
        };
        break;
      case BATTLE_LEDGER_EVENT.doubleOrNothingFoul:
        event = {
          ...common,
          kind: 'double-or-nothing-foul',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          foulSequence: value(BATTLE_EVENT_PAYLOAD2),
          freeThrowsGranted: 1,
        };
        break;
      case BATTLE_LEDGER_EVENT.possessionRefund:
        event = {
          ...common,
          kind: 'possession-refund',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          turnoverSequence: value(BATTLE_EVENT_PAYLOAD2),
        };
        break;
      case BATTLE_LEDGER_EVENT.reboundLoop:
        event = {
          ...common,
          kind: 'rebound-loop',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          reboundOrdinal: value(BATTLE_EVENT_PAYLOAD2),
          granted: value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.bounty:
        event = {
          ...common,
          kind: 'bounty',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : 'expired',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          blockedInstanceId:
            value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : instance(value(BATTLE_EVENT_PAYLOAD3)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.foulRelief:
        event = {
          ...common,
          kind: 'foul-relief',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          foulSequence: value(BATTLE_EVENT_PAYLOAD2),
          chargedFoulsAfter: value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.roulette:
        event = {
          ...common,
          kind: 'roulette',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          attemptOrdinal: value(BATTLE_EVENT_PAYLOAD2),
          rolled: value(BATTLE_EVENT_PAYLOAD3),
          nominal: value(BATTLE_EVENT_PAYLOAD4) === 3 ? 3 : 2,
          scoringSequence: value(BATTLE_EVENT_PAYLOAD5) < 0 ? null : value(BATTLE_EVENT_PAYLOAD5),
        };
        break;
      case BATTLE_LEDGER_EVENT.buzzerBandit:
        event = {
          ...common,
          kind: 'buzzer-bandit',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'doubled' : 'penalized',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
          shotClockTenths: value(BATTLE_EVENT_PAYLOAD4),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD5) < 0 ? null : value(BATTLE_EVENT_PAYLOAD5),
        };
        break;
      case BATTLE_LEDGER_EVENT.charityCasino:
        event = {
          ...common,
          kind: 'charity-casino',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'made' : 'missed',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD3) < 0 ? null : value(BATTLE_EVENT_PAYLOAD3),
          bonusSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.fusionDance:
        event = {
          ...common,
          kind: 'fusion-dance',
          outcome: value(BATTLE_EVENT_PAYLOAD0) === 0 ? 'applied' : 'ended',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          donorInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          side: side(value(BATTLE_EVENT_PAYLOAD3)),
        };
        break;
      case BATTLE_LEDGER_EVENT.darwinism:
        event = {
          ...common,
          kind: 'darwinism',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD0)),
          side: side(value(BATTLE_EVENT_PAYLOAD1)),
          shooterInstanceId: instance(value(BATTLE_EVENT_PAYLOAD2)),
          shooterDecayAfter: value(BATTLE_EVENT_PAYLOAD3),
        };
        break;
      case BATTLE_LEDGER_EVENT.coldBlooded:
        event = {
          ...common,
          kind: 'cold-blooded',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'armed'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'consumed'
                : value(BATTLE_EVENT_PAYLOAD0) === 2
                  ? 'reset'
                  : 'penalty',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          missStreak: value(BATTLE_EVENT_PAYLOAD3),
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.tripleThreat:
        event = {
          ...common,
          kind: 'triple-threat',
          outcome:
            value(BATTLE_EVENT_PAYLOAD0) === 0
              ? 'progress'
              : value(BATTLE_EVENT_PAYLOAD0) === 1
                ? 'earned'
                : value(BATTLE_EVENT_PAYLOAD0) === 2
                  ? 'consumed'
                  : 'reset',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          shotClass:
            value(BATTLE_EVENT_PAYLOAD3) < 0
              ? null
              : value(BATTLE_EVENT_PAYLOAD3) === 0
                ? 'rim'
                : value(BATTLE_EVENT_PAYLOAD3) === 1
                  ? 'midrange'
                  : 'three',
          scoringSequence: value(BATTLE_EVENT_PAYLOAD4) < 0 ? null : value(BATTLE_EVENT_PAYLOAD4),
        };
        break;
      case BATTLE_LEDGER_EVENT.oopsAllCenters: {
        const resized = Array.from({ length: value(BATTLE_EVENT_PAYLOAD3) }, (_v, index) =>
          instance(value(BATTLE_EVENT_PAYLOAD4 + index)),
        );
        event = {
          ...common,
          kind: 'oops-all-centers',
          outcome: 'applied',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          resizedInstanceIds: resized,
        };
        break;
      }
      case BATTLE_LEDGER_EVENT.hostileTakeover:
        event = {
          ...common,
          kind: 'hostile-takeover',
          outcome: 'applied',
          ownerInstanceId: instance(value(BATTLE_EVENT_PAYLOAD1)),
          side: side(value(BATTLE_EVENT_PAYLOAD2)),
          fromInstanceId: instance(value(BATTLE_EVENT_PAYLOAD3)),
          toInstanceId: instance(value(BATTLE_EVENT_PAYLOAD4)),
        };
        break;
      case BATTLE_LEDGER_EVENT.gameEnd:
        event = {
          ...common,
          kind: 'game-end',
          homeScore: value(BATTLE_EVENT_PAYLOAD0),
          awayScore: value(BATTLE_EVENT_PAYLOAD1),
          winner: value(BATTLE_EVENT_PAYLOAD2) === 0 ? 'home' : 'away',
        };
        break;
      default:
        throw new Error(`havoc battle: unknown event kind ${String(kind)}`);
    }
    events.push(event);
  }
  return events;
}

function decodeScoring(
  handle: number,
  bindings: readonly _ParticipantBinding[],
): HavocBattleScoringEntry[] {
  const count = battleKernel().battle_scoring_count(handle);
  const pointer = battleKernel().battle_scoring_ptr(handle);
  const records = _memoryView(pointer, count * BATTLE_SCORING_FIELDS, Float64Array);
  const instance = (index: number): string => bindings[index]?.participant.instanceId ?? '';
  const entries: HavocBattleScoringEntry[] = [];
  for (let record = 0; record < count; record += 1) {
    const base = record * BATTLE_SCORING_FIELDS;
    const value = (field: number): number => records[base + field] ?? 0;
    const kinds = BATTLE_SCORING_KIND_NAMES;
    const addends = Array.from({ length: value(BATTLE_SCORING_ADDEND_COUNT) }, (_v, index) => ({
      source: scoringSourceName(value(BATTLE_SCORING_ADDENDS + index * 2)),
      points: value(BATTLE_SCORING_ADDENDS + 1 + index * 2),
    }));
    const multipliers: HavocBattleScoringEntry['multipliers'] = Array.from(
      { length: value(BATTLE_SCORING_MULTIPLIER_COUNT) },
      (_v, index) => ({
        source: scoringSourceName(value(BATTLE_SCORING_MULTIPLIERS + index * 2)),
        factor: value(BATTLE_SCORING_MULTIPLIERS + 1 + index * 2) === 3 ? 3 : 2,
      }),
    );
    const owners = Array.from({ length: value(BATTLE_SCORING_OWNER_COUNT) }, (_v, index) =>
      instance(value(BATTLE_SCORING_OWNERS + index)),
    );
    entries.push({
      sequence: value(BATTLE_SCORING_SEQUENCE),
      gameNumber: value(BATTLE_SCORING_GAME_NUMBER),
      period: value(BATTLE_SCORING_PERIOD),
      clockSeconds: value(BATTLE_SCORING_CLOCK_SECONDS),
      possessionId: value(BATTLE_SCORING_POSSESSION_ID),
      side: sideName(value(BATTLE_SCORING_SIDE)),
      kind: kinds[value(BATTLE_SCORING_KIND)] ?? 'adjustment',
      actorInstanceId: instance(value(BATTLE_SCORING_ACTOR_INDEX)),
      beneficiaryInstanceId:
        value(BATTLE_SCORING_BENEFICIARY_INDEX) < 0
          ? null
          : instance(value(BATTLE_SCORING_BENEFICIARY_INDEX)),
      nominalPoints: value(BATTLE_SCORING_NOMINAL_POINTS),
      addends,
      multipliers,
      points: value(BATTLE_SCORING_POINTS),
      owners,
      originalEventSequence:
        value(BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE) < 0
          ? null
          : value(BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE),
    });
  }
  return entries;
}

interface BattleCoreOutput {
  readonly home: HavocTeamResult;
  readonly away: HavocTeamResult;
  readonly rollups: HavocBattleMutationRollup[];
  readonly highlights: HavocHighlight[];
  readonly overtimePeriods: number;
}

export interface _BattleRawOutput extends BattleCoreOutput {
  readonly events: HavocBattleEvent[];
  readonly scoring: HavocBattleScoringEntry[];
}

export interface BattleLedgerOutput extends BattleCoreOutput {
  readonly ledger: HavocBattleLedger;
}

function decodeTeam(
  input: HavocBattleInput,
  bindings: readonly _ParticipantBinding[],
  side: 0 | 1,
  teamRecord: Float64Array,
  participantRecords: Float64Array,
  periods: number[][],
): HavocTeamResult {
  const value = (field: number): number => teamRecord[field] ?? 0;
  const stats = (field: number): number => value(BATTLE_TEAM_RECORD_STATS + field);
  const points = value(BATTLE_TEAM_RECORD_POINTS);
  const fgm = stats(POSSESSION_STAT_FIELD_GOAL_MAKES);
  const fga = stats(POSSESSION_STAT_FIELD_GOAL_ATTEMPTS);
  const tpm = stats(POSSESSION_STAT_THREE_MAKES);
  const tpa = stats(POSSESSION_STAT_THREE_ATTEMPTS);
  const ftm = stats(POSSESSION_STAT_FREE_THROW_MAKES);
  const fta = stats(POSSESSION_STAT_FREE_THROW_ATTEMPTS);
  const nominal = (fgm - tpm) * 2 + tpm * 3 + ftm;
  const teamInput = side === 0 ? input.home : input.away;
  const lines = [];
  for (
    let record = 0;
    record < participantRecords.length / BATTLE_PARTICIPANT_RECORD_FIELDS;
    record += 1
  ) {
    const base = record * BATTLE_PARTICIPANT_RECORD_FIELDS;
    const participant = bindings[record]?.participant;
    if (participant === undefined || bindings[record]?.side !== side) continue;
    if ((participantRecords[base + BATTLE_PARTICIPANT_RECORD_STARTED] ?? 0) === 0) continue;
    const stat = (field: number): number =>
      participantRecords[base + BATTLE_PARTICIPANT_RECORD_STATS + field] ?? 0;
    const playerPoints = participantRecords[base + BATTLE_PARTICIPANT_RECORD_POINTS] ?? 0;
    const playerFgm = stat(POSSESSION_STAT_FIELD_GOAL_MAKES);
    const playerTpm = stat(POSSESSION_STAT_THREE_MAKES);
    const playerFtm = stat(POSSESSION_STAT_FREE_THROW_MAKES);
    const playerNominal = (playerFgm - playerTpm) * 2 + playerTpm * 3 + playerFtm;
    const secondsPlayed = participantRecords[base + BATTLE_PARTICIPANT_RECORD_ACTIVE_SECONDS] ?? 0;
    lines.push({
      instanceId: participant.instanceId,
      kind: participant.kind,
      slot: participant.slot,
      ownerInstanceId: participant.ownerInstanceId,
      sourcePlayerId: participant.source.playerId,
      sourcePlayerVersionId: participant.source.playerVersionId,
      displayName: participant.source.displayName,
      secondsPlayed,
      minutes: Math.round(secondsPlayed / 60),
      points: playerPoints,
      fieldGoals: { made: playerFgm, attempted: stat(POSSESSION_STAT_FIELD_GOAL_ATTEMPTS) },
      threes: { made: playerTpm, attempted: stat(POSSESSION_STAT_THREE_ATTEMPTS) },
      freeThrows: {
        made: stat(POSSESSION_STAT_FREE_THROW_MAKES),
        attempted: stat(POSSESSION_STAT_FREE_THROW_ATTEMPTS),
      },
      rebounds: {
        total: stat(POSSESSION_STAT_OFFENSIVE_REBOUNDS) + stat(POSSESSION_STAT_DEFENSIVE_REBOUNDS),
        offensive: stat(POSSESSION_STAT_OFFENSIVE_REBOUNDS),
        defensive: stat(POSSESSION_STAT_DEFENSIVE_REBOUNDS),
      },
      assists: stat(POSSESSION_STAT_ASSISTS),
      steals: stat(POSSESSION_STAT_STEALS),
      blocks: stat(POSSESSION_STAT_BLOCKS),
      turnovers: stat(POSSESSION_STAT_TURNOVERS),
      fouls: stat(POSSESSION_STAT_FOULS),
      chargedFouls: participantRecords[base + BATTLE_PARTICIPANT_RECORD_CHARGED_FOULS] ?? 0,
      adjustments: playerPoints - playerNominal,
    });
  }
  return {
    side: side === 0 ? 'home' : 'away',
    teamId: teamInput.teamId,
    displayName: teamInput.displayName,
    points,
    fieldGoals: { made: fgm, attempted: fga },
    threes: { made: tpm, attempted: tpa },
    freeThrows: { made: ftm, attempted: fta },
    rebounds: {
      total:
        stats(POSSESSION_STAT_OFFENSIVE_REBOUNDS) +
        stats(POSSESSION_STAT_DEFENSIVE_REBOUNDS) +
        stats(POSSESSION_STAT_TEAM_REBOUNDS),
      offensive: stats(POSSESSION_STAT_OFFENSIVE_REBOUNDS),
      defensive: stats(POSSESSION_STAT_DEFENSIVE_REBOUNDS),
      team: stats(POSSESSION_STAT_TEAM_REBOUNDS),
    },
    assists: stats(POSSESSION_STAT_ASSISTS),
    steals: stats(POSSESSION_STAT_STEALS),
    blocks: stats(POSSESSION_STAT_BLOCKS),
    turnovers: stats(POSSESSION_STAT_TURNOVERS),
    fouls: stats(POSSESSION_STAT_FOULS),
    adjustments: points - nominal,
    teamBonusPoints: value(BATTLE_TEAM_RECORD_TEAM_BONUS_POINTS),
    periods: periods[side] ?? [],
    courtSeconds: value(BATTLE_TEAM_RECORD_COURT_SECONDS),
    participants: lines,
  };
}

function decodeCoreOutput(
  input: HavocBattleInput,
  bindings: readonly _ParticipantBinding[],
  overtimePeriods: number,
): BattleCoreOutput {
  const pointer = battleKernel().battle_output_ptr();
  const output = _memoryView(pointer, BATTLE_SCRATCH_DOUBLES, Float64Array);
  const header = (field: number): number => output[field] ?? 0;
  const teamCount = header(BATTLE_OUTPUT_TEAM_COUNT);
  const participantCount = header(BATTLE_OUTPUT_PARTICIPANT_COUNT);
  const rollupCount = header(BATTLE_OUTPUT_ROLLUP_COUNT);
  const highlightCount = header(BATTLE_OUTPUT_HIGHLIGHT_COUNT);
  let cursor = BATTLE_OUTPUT_HEADER_DOUBLES;
  const teamRecords = output.subarray(cursor, cursor + teamCount * BATTLE_TEAM_RECORD_FIELDS);
  cursor += teamCount * BATTLE_TEAM_RECORD_FIELDS;
  const participantRecords = output.subarray(
    cursor,
    cursor + participantCount * BATTLE_PARTICIPANT_RECORD_FIELDS,
  );
  cursor += participantCount * BATTLE_PARTICIPANT_RECORD_FIELDS;
  const rollupRecords = output.subarray(cursor, cursor + rollupCount * BATTLE_ROLLUP_FIELDS);
  cursor += rollupCount * BATTLE_ROLLUP_FIELDS;
  const highlightRecords = output.subarray(
    cursor,
    cursor + highlightCount * BATTLE_HIGHLIGHT_FIELDS,
  );
  cursor += highlightCount * BATTLE_HIGHLIGHT_FIELDS;
  const periods: number[][] = [[], []];
  for (let side = 0; side < 2; side += 1) {
    const sideIndex = output[cursor] ?? 0;
    cursor += 1;
    const count = output[cursor] ?? 0;
    cursor += 1;
    const values = Array.from({ length: count }, (_value, index) => output[cursor + index] ?? 0);
    cursor += count;
    periods[sideIndex === 0 ? 0 : 1] = values;
  }
  const rollups: HavocBattleMutationRollup[] = [];
  for (let record = 0; record < rollupCount; record += 1) {
    const base = record * BATTLE_ROLLUP_FIELDS;
    const value = (field: number): number => rollupRecords[base + field] ?? 0;
    const owner = bindings[value(BATTLE_ROLLUP_RECORD_OWNER_INDEX)]?.participant;
    if (owner === undefined) continue;
    rollups.push({
      ownerInstanceId: owner.instanceId,
      mutationId: HAVOC_MUTATION_IDS[value(BATTLE_ROLLUP_RECORD_MUTATION_INDEX)] ?? 'growth-spurt',
      side: sideName(value(BATTLE_ROLLUP_RECORD_SIDE)),
      triggers: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_TRIGGERS),
      pointsDelta: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_POINTS_DELTA),
      freeThrowsGranted: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_FREE_THROWS),
      turnoversCancelled: value(
        BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_TURNOVERS_CANCELLED,
      ),
      extraPossessionsEarned: value(
        BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_EXTRA_EARNED,
      ),
      extraPossessionsUsed: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_EXTRA_USED),
      extraPossessionsExpired: value(
        BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_EXTRA_EXPIRED,
      ),
      swapPoints: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_SWAP_POINTS),
      swapSeconds: value(BATTLE_ROLLUP_RECORD_SWAP_SECONDS),
      capSeconds: value(BATTLE_ROLLUP_RECORD_CAP_SECONDS),
      activeSeconds: value(BATTLE_ROLLUP_RECORD_ACTIVE_SECONDS),
      ratingChanges: value(BATTLE_ROLLUP_RECORD_COUNTERS + BATTLE_ROLLUP_COUNTER_RATING_CHANGES),
    });
  }
  const highlightKinds = BATTLE_HIGHLIGHT_KIND_NAMES;
  const highlights: HavocHighlight[] = [];
  for (let record = 0; record < highlightCount; record += 1) {
    const base = record * BATTLE_HIGHLIGHT_FIELDS;
    const value = (field: number): number => highlightRecords[base + field] ?? 0;
    highlights.push({
      kind: highlightKinds[value(BATTLE_HIGHLIGHT_RECORD_KIND)] ?? 'mutation',
      period: value(BATTLE_HIGHLIGHT_RECORD_PERIOD),
      clockSeconds: value(BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS),
      instanceId:
        value(BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX) < 0
          ? null
          : (bindings[value(BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX)]?.participant.instanceId ??
            null),
      mutationId:
        value(BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX) < 0
          ? null
          : (HAVOC_MUTATION_IDS[value(BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX)] ?? null),
      pointsDelta: value(BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA),
    });
  }
  const homeRecord = teamRecords.subarray(0, BATTLE_TEAM_RECORD_FIELDS);
  const awayRecord = teamRecords.subarray(BATTLE_TEAM_RECORD_FIELDS, BATTLE_TEAM_RECORD_FIELDS * 2);
  return {
    home: decodeTeam(input, bindings, 0, homeRecord, participantRecords, periods),
    away: decodeTeam(input, bindings, 1, awayRecord, participantRecords, periods),
    rollups,
    highlights,
    overtimePeriods,
  };
}

export function _decodeOutput(
  input: HavocBattleInput,
  handle: number,
  bindings: readonly _ParticipantBinding[],
  overtimePeriods: number,
): _BattleRawOutput {
  return {
    ...decodeCoreOutput(input, bindings, overtimePeriods),
    events: decodeEvents(handle, bindings),
    scoring: decodeScoring(handle, bindings),
  };
}

function ledgerParticipants(
  bindings: readonly _ParticipantBinding[],
): HavocBattleLedgerParticipant[] {
  return bindings.map((binding) => ({
    instanceId: binding.participant.instanceId,
    sideIndex: binding.side,
    kind: binding.participant.kind,
    slot: binding.participant.slot,
    ownerInstanceId: binding.participant.ownerInstanceId,
    sourcePlayerId: binding.participant.source.playerId,
    sourcePlayerVersionId: binding.participant.source.playerVersionId,
    mutations: new Set(binding.participant.mutationPackage.map((entry) => entry.mutationId)),
  }));
}

export function _decodeLedgerOutput(
  input: HavocBattleInput,
  handle: number,
  bindings: readonly _ParticipantBinding[],
  overtimePeriods: number,
): BattleLedgerOutput {
  const eventCount = battleKernel().battle_event_count(handle);
  const events = new Float64Array(
    _memoryView(
      battleKernel().battle_event_ptr(handle),
      eventCount * BATTLE_LEDGER_EVENT_FIELDS,
      Float64Array,
    ),
  );
  const scoringCount = battleKernel().battle_scoring_count(handle);
  const scoring = new Float64Array(
    _memoryView(
      battleKernel().battle_scoring_ptr(handle),
      scoringCount * BATTLE_LEDGER_SCORING_FIELDS,
      Float64Array,
    ),
  );
  return {
    ...decodeCoreOutput(input, bindings, overtimePeriods),
    ledger: {
      participants: ledgerParticipants(bindings),
      events,
      eventCount,
      scoring,
      scoringCount,
    },
  };
}
