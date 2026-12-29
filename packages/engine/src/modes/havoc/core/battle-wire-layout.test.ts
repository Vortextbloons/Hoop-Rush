import { describe, expect, it } from 'bun:test';
import {
  BATTLE_EVENT_FIELDS,
  BATTLE_EVENT_FIELD_OFFSETS,
  BATTLE_EVENT_KIND_NAMES,
  BATTLE_EVENT_KINDS,
  BATTLE_HIGHLIGHT_FIELDS,
  BATTLE_HIGHLIGHT_KIND_NAMES,
  BATTLE_HIGHLIGHT_RECORD_FIELD_OFFSETS,
  BATTLE_MAGIC,
  BATTLE_MAX_PARTICIPANTS,
  BATTLE_MUTATION_COUNT,
  BATTLE_OUTPUT_FIELD_OFFSETS,
  BATTLE_OUTPUT_HEADER_DOUBLES,
  BATTLE_PARTICIPANT_KINDS,
  BATTLE_PARTICIPANT_RECORD_FIELDS,
  BATTLE_PARTICIPANT_RECORD_FIELD_OFFSETS,
  BATTLE_PARTICIPANT_SPEC_FIELDS,
  BATTLE_PARTICIPANT_SPEC_FIELD_OFFSETS,
  BATTLE_ROLLUP_COUNTER_OFFSETS,
  BATTLE_ROLLUP_FIELDS,
  BATTLE_ROLLUP_RECORD_FIELD_OFFSETS,
  BATTLE_SCORING_FIELDS,
  BATTLE_SCORING_FIELD_OFFSETS,
  BATTLE_SCORING_KIND_NAMES,
  BATTLE_SCORING_KINDS,
  BATTLE_SCORING_SOURCE_ALL_OWNERS,
  BATTLE_SCORING_SOURCE_INDEX,
  BATTLE_SCORING_SOURCE_MUTATION_IDS,
  BATTLE_SCORING_SOURCE_MUTATION_INDICES,
  BATTLE_SCORING_SOURCE_OWNERS,
  BATTLE_SCORING_SOURCES,
  BATTLE_SCRATCH_DOUBLES,
  BATTLE_TEAM_RECORD_FIELDS,
  BATTLE_TEAM_RECORD_FIELD_OFFSETS,
  BATTLE_VERSION,
} from '../../../sim/wasm/possession-layout.gen.ts';
import {
  BATTLE_LEDGER_EVENT,
  BATTLE_LEDGER_EVENT_FIELDS,
  BATTLE_LEDGER_SCORING_FIELDS,
  BATTLE_LEDGER_SCORING_KIND,
  BATTLE_LEDGER_SCORING_SOURCES,
} from './battle-ledger.ts';
import { HAVOC_SCORING_SOURCE_MUTATION } from './battle-scoring.ts';

// Every literal below is the previous hand-written battle wire value from
// `possession.rs` (EVENT_FIELDS=25, SCORING_FIELDS=44, EV_* ids, rollup
// counters, mutation_of_source) and `battle-wasm.ts` / `battle-ledger.ts`
// (record widths, decode offsets, scoring sources/kinds, participant spec).
// If a wire change is intentional, update the pinned values here first and
// regenerate with generate-possession-layout.ts + build.ts.
describe('battle wire layout parity with the previous hand-written values', () => {
  it('pins record widths and capacities', () => {
    expect(BATTLE_EVENT_FIELDS).toBe(25);
    expect(BATTLE_SCORING_FIELDS).toBe(44);
    expect(BATTLE_PARTICIPANT_RECORD_FIELDS).toBe(50);
    expect(BATTLE_TEAM_RECORD_FIELDS).toBe(44);
    expect(BATTLE_ROLLUP_FIELDS).toBe(15);
    expect(BATTLE_HIGHLIGHT_FIELDS).toBe(6);
    expect(BATTLE_PARTICIPANT_SPEC_FIELDS).toBe(52);
    expect(BATTLE_OUTPUT_HEADER_DOUBLES).toBe(16);
    expect(BATTLE_SCRATCH_DOUBLES).toBe(65_536);
    expect(BATTLE_MAX_PARTICIPANTS).toBe(40);
    expect(BATTLE_MUTATION_COUNT).toBe(46);
    expect(BATTLE_MAGIC).toBe(7);
    expect(BATTLE_VERSION).toBe(1);
    expect(BATTLE_LEDGER_EVENT_FIELDS).toBe(BATTLE_EVENT_FIELDS);
    expect(BATTLE_LEDGER_SCORING_FIELDS).toBe(BATTLE_SCORING_FIELDS);
  });

  it('pins event and scoring field offsets', () => {
    expect(BATTLE_EVENT_FIELD_OFFSETS).toEqual({
      kind: 0,
      sequence: 1,
      gameNumber: 2,
      period: 3,
      clockSeconds: 4,
      payload0: 5,
      payload1: 6,
      payload2: 7,
      payload3: 8,
      payload4: 9,
      payload5: 10,
      possessionId: 11,
      reserved: 12,
    });
    expect(BATTLE_SCORING_FIELD_OFFSETS).toEqual({
      sequence: 0,
      gameNumber: 1,
      period: 2,
      clockSeconds: 3,
      possessionId: 4,
      side: 5,
      kind: 6,
      actorIndex: 7,
      beneficiaryIndex: 8,
      nominalPoints: 9,
      points: 10,
      originalEventSequence: 11,
      addendCount: 12,
      multiplierCount: 13,
      ownerCount: 14,
      owners: 15,
      addends: 20,
      multipliers: 36,
    });
  });

  it('pins participant, team, rollup, highlight, output and spec offsets', () => {
    expect(BATTLE_PARTICIPANT_RECORD_FIELD_OFFSETS).toEqual({
      participantIndex: 0,
      kind: 1,
      slotIndex: 2,
      ownerIndex: 3,
      activeSeconds: 4,
      chargedFouls: 5,
      started: 6,
      replaced: 7,
      cloneExited: 8,
      points: 9,
      stats: 10,
    });
    expect(BATTLE_TEAM_RECORD_FIELD_OFFSETS).toEqual({
      side: 0,
      points: 1,
      stats: 2,
      teamBonusPoints: 42,
      courtSeconds: 43,
    });
    expect(BATTLE_ROLLUP_RECORD_FIELD_OFFSETS).toEqual({
      ownerIndex: 0,
      mutationIndex: 1,
      side: 2,
      counters: 3,
      swapSeconds: 12,
      capSeconds: 13,
      activeSeconds: 14,
    });
    expect(BATTLE_ROLLUP_COUNTER_OFFSETS).toEqual({
      triggers: 0,
      pointsDelta: 1,
      freeThrows: 2,
      turnoversCancelled: 3,
      extraEarned: 4,
      extraUsed: 5,
      extraExpired: 6,
      swapPoints: 7,
      ratingChanges: 8,
    });
    expect(BATTLE_HIGHLIGHT_RECORD_FIELD_OFFSETS).toEqual({
      kind: 0,
      period: 1,
      clockSeconds: 2,
      participantIndex: 3,
      mutationIndex: 4,
      pointsDelta: 5,
    });
    expect(BATTLE_OUTPUT_FIELD_OFFSETS).toEqual({
      teamCount: 0,
      participantCount: 1,
      rollupCount: 2,
      highlightCount: 3,
      eventCount: 4,
      scoringCount: 5,
      period: 6,
      teamRecordFields: 7,
      participantRecordFields: 8,
      rollupFields: 9,
      highlightFields: 10,
      reserved: 11,
    });
    expect(BATTLE_PARTICIPANT_SPEC_FIELD_OFFSETS).toEqual({
      participantIndex: 0,
      height: 1,
      weight: 2,
      wingspan: 3,
      reach: 4,
      baselineHeight: 5,
      ratings: 6,
      tendencies: 24,
      evidenceMask: 47,
      slotIndex: 48,
      reboundScale: 49,
      reachUnits: 50,
      sourceOverall: 51,
    });
  });

  it('pins event identifiers and kind name order', () => {
    expect(BATTLE_EVENT_KINDS).toEqual({
      periodStart: 1,
      periodEnd: 2,
      possessionStart: 3,
      shotAttempt: 4,
      freeThrowAttempt: 5,
      rebound: 6,
      assist: 7,
      steal: 8,
      block: 9,
      turnover: 10,
      turnoverCancelled: 11,
      foul: 12,
      substitution: 13,
      shotClockViolation: 14,
      extraPossession: 15,
      clone: 16,
      timeLord: 17,
      bodySnatcher: 18,
      greatEqualizer: 19,
      fourPointDunk: 20,
      goldenAssist: 21,
      heatCheck: 22,
      putback: 23,
      andOneBonus: 24,
      doubleOrNothingFoul: 25,
      possessionRefund: 26,
      reboundLoop: 27,
      bounty: 28,
      foulRelief: 29,
      roulette: 30,
      buzzerBandit: 31,
      charityCasino: 32,
      fusionDance: 33,
      darwinism: 34,
      coldBlooded: 35,
      tripleThreat: 36,
      oopsAllCenters: 37,
      hostileTakeover: 38,
      gameEnd: 39,
    });
    expect(BATTLE_LEDGER_EVENT).toBe(BATTLE_EVENT_KINDS);
    expect(BATTLE_EVENT_KIND_NAMES).toHaveLength(39);
    expect(BATTLE_EVENT_KIND_NAMES[0]).toBe('period-start');
    expect(BATTLE_EVENT_KIND_NAMES[38]).toBe('game-end');
    expect(BATTLE_SCORING_KINDS).toEqual({ fieldGoal: 0, freeThrow: 1, adjustment: 2, bonus: 3 });
    expect(BATTLE_LEDGER_SCORING_KIND).toBe(BATTLE_SCORING_KINDS);
    expect(BATTLE_SCORING_KIND_NAMES).toEqual(['field-goal', 'free-throw', 'adjustment', 'bonus']);
    expect(BATTLE_HIGHLIGHT_KIND_NAMES).toEqual(['mutation', 'foul-out', 'negative-score']);
    expect(BATTLE_PARTICIPANT_KINDS).toEqual({ starter: 0, replacement: 1, clone: 2 });
  });

  it('pins scoring source order and participant/scoring mappings', () => {
    expect(BATTLE_SCORING_SOURCES).toEqual([
      'roulette',
      'four-point-dunk',
      'reverse-basketball',
      'golden-assist',
      'double-or-nothing',
      'heat-check',
      'second-chance-jackpot',
      'the-bounty',
      'buzzer-bandit',
      'charity-casino',
      'cold-blooded',
      'triple-threat',
    ]);
    expect(BATTLE_LEDGER_SCORING_SOURCES).toBe(BATTLE_SCORING_SOURCES);
    expect(BATTLE_SCORING_SOURCE_INDEX['double-or-nothing']).toBe(4);
    expect(BATTLE_SCORING_SOURCE_MUTATION_IDS).toEqual([
      'basketball-roulette',
      'four-point-dunk',
      'reverse-basketball',
      'golden-assist',
      'double-or-nothing',
      'heat-check',
      'second-chance-jackpot',
      'the-bounty',
      'buzzer-bandit',
      'charity-casino',
      'cold-blooded',
      'triple-threat',
    ]);
    expect(BATTLE_SCORING_SOURCE_MUTATION_INDICES).toEqual([
      31, 22, 39, 23, 40, 24, 25, 29, 32, 33, 34, 35,
    ]);
    expect(BATTLE_SCORING_SOURCE_OWNERS).toEqual([
      'shooter',
      'shooter',
      'reverse',
      'double',
      'double',
      'shooter',
      'shooter',
      'shooter',
      'shooter',
      'double',
      'shooter',
      'shooter',
    ]);
    expect(BATTLE_SCORING_SOURCE_ALL_OWNERS).toEqual([
      false,
      false,
      true,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(HAVOC_SCORING_SOURCE_MUTATION).toEqual({
      roulette: 'basketball-roulette',
      'four-point-dunk': 'four-point-dunk',
      'reverse-basketball': 'reverse-basketball',
      'golden-assist': 'golden-assist',
      'double-or-nothing': 'double-or-nothing',
      'heat-check': 'heat-check',
      'second-chance-jackpot': 'second-chance-jackpot',
      'the-bounty': 'the-bounty',
      'buzzer-bandit': 'buzzer-bandit',
      'charity-casino': 'charity-casino',
      'cold-blooded': 'cold-blooded',
      'triple-threat': 'triple-threat',
    });
  });

  it('keeps the Rust kernel on the generated battle consts', async () => {
    const rust = await Bun.file(
      new URL('../../../sim/wasm/possession-layout.gen.rs', import.meta.url),
    ).text();
    for (const line of [
      'pub const EVENT_FIELDS: usize = 25;',
      'pub const SCORING_FIELDS: usize = 44;',
      'pub const PARTICIPANT_RECORD_FIELDS: usize = 50;',
      'pub const TEAM_RECORD_FIELDS: usize = 44;',
      'pub const EV_PERIOD_START: usize = 1;',
      'pub const EV_GAME_END: usize = 39;',
      'pub const SCORING_KIND_BONUS: usize = 3;',
      'pub const PARTICIPANT_KIND_CLONE: u8 = 2;',
      'pub const MUTATION_OF_SCORING_SOURCE: [usize; 12] = [31, 22, 39, 23, 40, 24, 25, 29, 32, 33, 34, 35];',
      'pub const BATTLE_MAGIC: f64 = 7.0;',
    ]) {
      expect(rust).toContain(line);
    }
    const kernel = await Bun.file(
      new URL('../../../sim/wasm/possession.rs', import.meta.url),
    ).text();
    expect(kernel).toContain('include!("possession-layout.gen.rs");');
    for (const handwritten of [
      'const EVENT_FIELDS',
      'const SCORING_FIELDS',
      'const EV_PERIOD_START',
      'const EV_GAME_END',
      'const PARTICIPANT_RECORD_FIELDS',
      'const BATTLE_MAGIC',
      'fn mutation_of_source(source: usize) -> usize {\n    match source {',
    ]) {
      expect(kernel).not.toContain(handwritten);
    }
  });
});
