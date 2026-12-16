import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  POSSESSION_DYNAMIC_DOUBLES,
  POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET,
  POSSESSION_DYNAMIC_FIELD_OFFSETS,
  POSSESSION_DYNAMIC_HEADER_DOUBLES,
  POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET,
  POSSESSION_HOOK_DOUBLES,
  POSSESSION_HOOK_FOUL_DOUBLES,
  POSSESSION_HOOK_FOUL_FIELD_OFFSETS,
  POSSESSION_HOOK_SHOT_PLAN_DOUBLES,
  POSSESSION_HOOK_SHOT_PLAN_FIELD_OFFSETS,
  POSSESSION_INPUT_DOUBLES,
  POSSESSION_MAX_PLAYERS_PER_SIDE,
  POSSESSION_MAX_UNITS,
  POSSESSION_OUTPUT_DOUBLES,
  POSSESSION_OUTPUT_FIELD_OFFSETS,
  POSSESSION_OUTPUT_HEADER_DOUBLES,
  POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET,
  POSSESSION_STAT_FIELDS,
  POSSESSION_STAT_FIELD_OFFSETS,
  POSSESSION_STATIC_FIELD_OFFSETS,
  POSSESSION_STATIC_HEADER_DOUBLES,
} from './sim/wasm/possession-layout.gen.ts';

// Every literal below is the previous hand-written value from
// possession-wasm.ts (STAT_FIELDS=40, OUTPUT_DOUBLES=2048,
// INPUT_DOUBLES=131072, DYNAMIC_DOUBLES=16+2*10+2*10, HOOK_DOUBLES=64 and the
// offset literals in writeDynamic / applyOutput / applyTeam / applyPlayer /
// the shot-plan and foul hooks) and possession.rs (CAPACITY=131072,
// OUTPUT_CAPACITY=2048, STAT_FIELDS=40, MAX_UNITS=11, HOOK_OUT 64).
// If a layout change is intentional, update the pinned values here first.

describe('possession trip layout parity with the previous hand-written offsets', () => {
  it('pins the buffer capacities', () => {
    expect(POSSESSION_INPUT_DOUBLES).toBe(131_072);
    expect(POSSESSION_OUTPUT_DOUBLES).toBe(2_048);
    expect(POSSESSION_HOOK_DOUBLES).toBe(64);
    expect(POSSESSION_STAT_FIELDS).toBe(40);
    expect(POSSESSION_MAX_UNITS).toBe(11);
    expect(POSSESSION_MAX_PLAYERS_PER_SIDE).toBe(10);
  });

  it('pins the derived section sizes and offsets', () => {
    expect(POSSESSION_STATIC_HEADER_DOUBLES).toBe(40);
    expect(POSSESSION_DYNAMIC_HEADER_DOUBLES).toBe(16);
    expect(POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET).toBe(16);
    expect(POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET).toBe(16);
    expect(POSSESSION_DYNAMIC_DOUBLES).toBe(16 + 2 * 10 + 2 * 10);
    expect(POSSESSION_OUTPUT_HEADER_DOUBLES).toBe(19);
    expect(POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET).toBe(19);
    expect(POSSESSION_HOOK_SHOT_PLAN_DOUBLES).toBe(28);
    expect(POSSESSION_HOOK_FOUL_DOUBLES).toBe(8);
  });

  it('pins every static header offset', () => {
    expect(POSSESSION_STATIC_FIELD_OFFSETS).toEqual({
      version: 0,
      dynamicOffset: 1,
      meanTripSeconds: 2,
      eraPossEstimate: 3,
      passingAnchorFactor: 4,
      minimumStartSeconds: 5,
      minimumTripSeconds: 6,
      shotClockSeconds: 7,
      inboundConsumption: 8,
      continuationConsumption: 9,
      nonShootingFoulProbability: 10,
      offensiveFoulShare: 11,
      foulTroubleStart: 12,
      foulAvoidancePerFoulSquared: 13,
      foulAvoidanceFloor: 14,
      bonusFoulsRegulation: 15,
      bonusFoulsOvertime: 16,
      fouledShotMakeScale: 17,
      homeDefenseShotAdjustment: 18,
      awayTurnoverPressureAdjustment: 19,
      hasHavoc: 20,
      isTwentySecondClock: 21,
      isDeepFour: 22,
      hasRace: 23,
      hasEffects: 24,
      hasApron: 25,
      offensiveReboundRate: 26,
      offensiveReboundScale: 27,
      offensiveReboundRange: 28,
      offensiveReboundRimBonus: 29,
      offensiveReboundPerimeterPenalty: 30,
      deepFourSplit: 31,
      deepFourMakeScale: 32,
      deepFourFreeThrowMiss: 33,
      disqualificationLimit: 34,
      homeCount: 35,
      awayCount: 36,
      homeStruckFlag: 37,
      awayStruckFlag: 38,
      internalRngFlag: 39,
    });
  });

  it('pins every dynamic header offset', () => {
    expect(POSSESSION_DYNAMIC_FIELD_OFFSETS).toEqual({
      offense: 0,
      secondsRemaining: 1,
      periodIndex: 2,
      periodFouls: 3,
      possessionStartIndex: 5,
      shotClock: 6,
      raceDecided: 7,
      raceHome: 8,
      raceAway: 9,
      raceTarget: 10,
      forcedActor: 11,
      passInterceptionChance: 13,
      rngState: 15,
    });
  });

  it('pins every output header offset', () => {
    expect(POSSESSION_OUTPUT_FIELD_OFFSETS).toEqual({
      ended: 0,
      periodEnded: 1,
      secondsRemaining: 2,
      periodFouls: 3,
      possessionStartIndex: 5,
      shotClock: 6,
      handlerValid: 7,
      handler: 8,
      shooterValid: 9,
      shooter: 10,
      defenderValid: 11,
      defender: 12,
      tripRebounds: 13,
      raceHome: 15,
      raceAway: 16,
      raceDecided: 17,
      rngState: 18,
    });
  });

  it('pins every stat block offset and stride', () => {
    expect(POSSESSION_STAT_FIELD_OFFSETS).toEqual({
      points: 0,
      fieldGoalMakes: 1,
      fieldGoalAttempts: 2,
      threeMakes: 3,
      threeAttempts: 4,
      freeThrowMakes: 5,
      freeThrowAttempts: 6,
      offensiveRebounds: 7,
      defensiveRebounds: 8,
      assists: 9,
      steals: 10,
      blocks: 11,
      turnovers: 12,
      fouls: 13,
      teamRebounds: 14,
      possessions: 15,
      freeThrowTrips: 16,
      reboundOpportunities: 17,
      assistedFieldGoals: 18,
      unassistedFieldGoals: 19,
      assistOpportunities: 20,
      offensiveReboundChances: 21,
      defensiveReboundChances: 22,
      contestedShots: 23,
      shotClockViolations: 24,
      zoneAttempts: 25,
      zoneMakes: 30,
      deepAttempts: 35,
      deepMakes: 36,
      reserved: 37,
    });
  });

  it('pins every hook view offset', () => {
    expect(POSSESSION_HOOK_SHOT_PLAN_FIELD_OFFSETS).toEqual({
      defenderSlot: 0,
      contestScale: 1,
      contestPointDelta: 2,
      makePointDelta: 3,
      blockPointDelta: 4,
      shotKind: 5,
      putback: 6,
      reserved: 7,
      reachContestPointDelta: 8,
      reachBlockPointDelta: 18,
    });
    expect(POSSESSION_HOOK_FOUL_FIELD_OFFSETS).toEqual({
      freeThrowsAwarded: 0,
      bonusAttempts: 1,
      technicalFreeThrows: 2,
      technicalForDefense: 3,
      doubleOrNothingFreeThrows: 4,
      reserved: 5,
    });
  });

  it('keeps the generated Rust const block at the same hand-written values', () => {
    const rust = readFileSync(
      new URL('./sim/wasm/possession-layout.gen.rs', import.meta.url),
      'utf8',
    );
    for (const line of [
      'pub const CAPACITY: usize = 131_072;',
      'pub const OUTPUT_CAPACITY: usize = 2_048;',
      'pub const HOOK_CAPACITY: usize = 64;',
      'pub const STAT_FIELDS: usize = 40;',
      'pub const MAX_UNITS: usize = 11;',
      'pub const POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET: usize = 16;',
      'pub const POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET: usize = 19;',
      'pub const POSSESSION_STAT_ZONE_ATTEMPTS: usize = 25;',
      'pub const POSSESSION_STAT_ZONE_MAKES: usize = 30;',
      'pub const POSSESSION_HOOK_SHOT_PLAN_REACH_BLOCK_POINT_DELTA: usize = 18;',
    ]) {
      expect(rust).toContain(line);
    }
    const kernel = readFileSync(new URL('./sim/wasm/possession.rs', import.meta.url), 'utf8');
    expect(kernel).toContain('include!("possession-layout.gen.rs");');
  });
});
