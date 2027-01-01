import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  type DraftPickObligation,
  type DraftProspect,
  type DraftTeam,
  type LotteryEntry,
  type Position,
  type ProspectSkillRatings,
  type ScoutedProspect,
} from '@hoop-rush/data-contracts';
import { runAutoDraft } from './auto-draft.ts';
import { NBA_LOTTERY_ODDS_PCT, lotteryOddsPctForSlot, pickProtectionTriggered, resolveDraftLottery } from './lottery.ts';
import { simulateDraftNight } from './night.ts';
import { archetypeLabelFor, scoutProspect, scoutProspects, skillGradeFor } from './scouting.ts';
import { createRng } from '../sim/rng.ts';

const tid = (value: string) => franchiseIdSchema.parse(value);

function makeEntries(): LotteryEntry[] {
  return Array.from({ length: 14 }, (_, index) => ({
    teamId: tid(`lottery-team-${String(index + 1)}`),
    displayName: `Lottery ${String(index + 1)}`,
    preLotterySlot: index + 1,
    wins: 14 + index * 2,
  }));
}

const flatSkills = (value: number): ProspectSkillRatings => ({
  shooting: value,
  creation: value,
  defense: value,
  rebounding: value,
  athleticism: value,
});

function makeProspect(overrides: Partial<DraftProspect> = {}): DraftProspect {
  const trueOverall = overrides.trueOverall ?? 80;
  return {
    prospectId: 'prospect-1',
    displayName: 'Prospect One',
    primaryPosition: 'SF',
    playablePositions: ['SF'],
    age: 21,
    trueOverall,
    trueFloorOverall: trueOverall - 7,
    trueCeilingOverall: trueOverall + 7,
    skills: flatSkills(75),
    compArchetype: 'Rotation Swingman',
    ...overrides,
  };
}

function makeScouted(overrides: Partial<ScoutedProspect> = {}): ScoutedProspect {
  const scoutedOverall = overrides.scoutedOverall ?? 80;
  return {
    prospectId: 'prospect-1',
    displayName: 'Prospect One',
    primaryPosition: 'SF',
    playablePositions: ['SF'],
    age: 21,
    scoutingLevel: 'basic',
    scoutedOverall,
    floorOverall: scoutedOverall - 5,
    ceilingOverall: scoutedOverall + 5,
    scoutedSkills: flatSkills(75),
    skillTiers: { shooting: 'B', creation: 'B', defense: 'B', rebounding: 'B', athleticism: 'B' },
    compArchetype: 'Rotation Swingman',
    blurb: 'Rotation Swingman (SF) — a steady wing.',
    ...overrides,
  };
}

function makeTeam(overrides: Partial<DraftTeam> = {}): DraftTeam {
  return {
    teamId: tid('team-a'),
    displayName: 'Team A',
    gmPersonality: 'balanced',
    rosterPositions: ['PG', 'SG', 'SF', 'PF', 'C'],
    hasFranchiseCenter: false,
    ...overrides,
  };
}

function obligation(overrides: Partial<DraftPickObligation> = {}): DraftPickObligation {
  return {
    pickId: 'pick-1',
    originalTeamId: tid('lottery-team-1'),
    currentHolderTeamId: tid('lottery-team-14'),
    protection: 'unprotected',
    ...overrides,
  };
}

describe('relative archetype classification', () => {
  const skills = (overrides: Partial<ProspectSkillRatings>): ProspectSkillRatings => ({
    shooting: 55,
    creation: 52,
    defense: 55,
    rebounding: 48,
    athleticism: 55,
    ...overrides,
  });

  test('a spiky low-mean rookie reads by shape, not absolute pro thresholds', () => {
    // 63-OVR-profile wing whose spikes are shooting + defense.
    expect(archetypeLabelFor('SF', skills({ shooting: 68, defense: 66 }))).toBe('3-and-D Wing');
    expect(archetypeLabelFor('SF', skills({ shooting: 70 }))).toBe('Floor Spacer');
    expect(archetypeLabelFor('PG', skills({ creation: 72 }))).toBe('Primary Creator');
    expect(archetypeLabelFor('PG', skills({ creation: 62 }))).toBe('Secondary Creator');
    expect(archetypeLabelFor('C', skills({ shooting: 64, rebounding: 60 }))).toBe('Stretch Five');
  });

  test('flat profiles still default, and veteran stars keep absolute labels', () => {
    expect(archetypeLabelFor('SF', flatSkills(58))).toBe('Rotation Swingman');
    expect(archetypeLabelFor('PG', flatSkills(76))).toBe('Rotation Swingman');
    expect(archetypeLabelFor('PG', skills({ creation: 88, shooting: 80, defense: 78, rebounding: 72, athleticism: 82 }))).toBe(
      'Primary Creator',
    );
    expect(archetypeLabelFor('C', skills({ shooting: 80, creation: 70, defense: 78, rebounding: 80, athleticism: 72 }))).toBe(
      'Stretch Five',
    );
  });
});

describe('NBA lottery odds', () => {
  test('matches the flattened table: worst three at 14.0%, #14 at 0.5%, summing to 100', () => {
    expect([...NBA_LOTTERY_ODDS_PCT]).toEqual([14.0, 14.0, 14.0, 12.5, 10.5, 9.0, 7.5, 6.0, 4.5, 3.0, 2.0, 1.5, 1.0, 0.5]);
    const total = NBA_LOTTERY_ODDS_PCT.reduce((sum, odds) => sum + odds, 0);
    expect(total).toBeCloseTo(100, 6);
    expect(lotteryOddsPctForSlot(1)).toBe(14.0);
    expect(lotteryOddsPctForSlot(3)).toBe(14.0);
    expect(lotteryOddsPctForSlot(14)).toBe(0.5);
    expect(() => lotteryOddsPctForSlot(15)).toThrow('1..14');
  });

  test('#1 pick frequency tracks the odds table over seeded lotteries', () => {
    const trials = 3000;
    const winsBySlot = new Array<number>(15).fill(0);
    for (let i = 0; i < trials; i += 1) {
      const result = resolveDraftLottery({ entries: makeEntries(), rng: createRng(`odds-test-${String(i)}`) });
      const winner = result.reveal.find((entry) => entry.finalPick === 1);
      if (winner !== undefined) winsBySlot[winner.preLotterySlot] = (winsBySlot[winner.preLotterySlot] ?? 0) + 1;
    }
    const rateFor = (slot: number): number => (winsBySlot[slot] ?? 0) / trials;
    for (const slot of [1, 2, 3]) {
      expect(rateFor(slot)).toBeGreaterThan(0.1);
      expect(rateFor(slot)).toBeLessThan(0.18);
    }
    expect(rateFor(14)).toBeLessThan(0.02);
    expect(rateFor(1)).toBeGreaterThan(rateFor(14));
  });

  test('reveal is a permutation and non-top-4 teams keep inverse-record order', () => {
    const result = resolveDraftLottery({ entries: makeEntries(), rng: createRng('permutation-seed') });
    expect(result.reveal.map((entry) => entry.finalPick)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(new Set(result.reveal.map((entry) => entry.teamId)).size).toBe(14);
    const rest = result.reveal.filter((entry) => entry.finalPick >= 5);
    const preSlots = rest.map((entry) => entry.preLotterySlot);
    expect(preSlots).toEqual([...preSlots].sort((a, b) => a - b));
    for (const entry of result.reveal) {
      expect(entry.movement).toBe(entry.preLotterySlot - entry.finalPick);
      expect(entry.oddsPct).toBe(lotteryOddsPctForSlot(entry.preLotterySlot));
    }
  });

  test('is deterministic for a fixed seed and varies across seeds', () => {
    const first = resolveDraftLottery({ entries: makeEntries(), rng: createRng('repeat-me') });
    const second = resolveDraftLottery({ entries: makeEntries(), rng: createRng('repeat-me') });
    expect(second).toEqual(first);
    const others = Array.from({ length: 20 }, (_, i) =>
      resolveDraftLottery({ entries: makeEntries(), rng: createRng(`other-${String(i)}`) })
        .reveal.slice(0, 4)
        .map((entry) => entry.teamId)
        .join(','),
    );
    expect(new Set(others).size).toBeGreaterThan(1);
  });
});

describe('pick protection and swap conveyance', () => {
  test('protection trigger boundaries', () => {
    expect(pickProtectionTriggered('top-3', 3)).toBe(true);
    expect(pickProtectionTriggered('top-3', 4)).toBe(false);
    expect(pickProtectionTriggered('lottery', 14)).toBe(true);
    expect(pickProtectionTriggered('lottery', 1)).toBe(true);
    expect(pickProtectionTriggered('unprotected', 1)).toBe(false);
  });

  test('unprotected pick conveys to the holder with a clear note', () => {
    const result = resolveDraftLottery({ entries: makeEntries(), picks: [obligation()], rng: createRng('convey-seed') });
    const conveyance = result.conveyances.find((entry) => entry.pickId === 'pick-1');
    expect(conveyance?.outcome).toBe('conveyed');
    expect(conveyance?.note).toContain('conveys to Lottery 14');
    const resolved = result.resolvedPicks.find((pick) => pick.originalTeamId === tid('lottery-team-1'));
    expect(resolved?.ownerTeamId).toBe(tid('lottery-team-14'));
  });

  test('top-3 protection retains the pick inside the top 3 and conveys outside it', () => {
    const entries = makeEntries();
    const protectedPick = obligation({ protection: 'top-3' });
    let retained: ReturnType<typeof resolveDraftLottery> | undefined;
    let conveyed: ReturnType<typeof resolveDraftLottery> | undefined;
    for (let i = 0; i < 200 && (retained === undefined || conveyed === undefined); i += 1) {
      const result = resolveDraftLottery({ entries, picks: [protectedPick], rng: createRng(`top3-search-${String(i)}`) });
      const note = result.conveyances.find((entry) => entry.pickId === 'pick-1');
      if (note?.outcome === 'protected-retained' && retained === undefined) retained = result;
      if (note?.outcome === 'conveyed' && conveyed === undefined) conveyed = result;
    }
    expect(retained).toBeDefined();
    expect(conveyed).toBeDefined();
    expect(retained?.conveyances[0]?.note).toContain('protection triggered');
    expect(retained?.conveyances[0]?.note).toContain('retained by Lottery 1');
    expect(conveyed?.conveyances[0]?.note).toContain('protection did not trigger');
    expect(conveyed?.conveyances[0]?.finalPick).toBeGreaterThan(3);
  });

  test('lottery protection always retains during the lottery reveal', () => {
    const result = resolveDraftLottery({
      entries: makeEntries(),
      picks: [obligation({ protection: 'lottery' })],
      rng: createRng('lottery-protected-seed'),
    });
    expect(result.conveyances[0]?.outcome).toBe('protected-retained');
    expect(result.conveyances[0]?.note).toContain('Lottery protection triggered');
    const resolved = result.resolvedPicks.find((pick) => pick.originalTeamId === tid('lottery-team-1'));
    expect(resolved?.ownerTeamId).toBe(tid('lottery-team-1'));
  });

  test('swap is exercised only when it improves the holder slot', () => {
    const entries = makeEntries();
    const swapPick = obligation({
      pickId: 'swap-pick',
      originalTeamId: tid('lottery-team-10'),
      currentHolderTeamId: tid('lottery-team-10'),
      swapCounterpartyTeamId: tid('lottery-team-1'),
    });
    let exercised: ReturnType<typeof resolveDraftLottery> | undefined;
    let declined: ReturnType<typeof resolveDraftLottery> | undefined;
    for (let i = 0; i < 400 && (exercised === undefined || declined === undefined); i += 1) {
      const result = resolveDraftLottery({ entries, picks: [swapPick], rng: createRng(`swap-search-${String(i)}`) });
      const note = result.conveyances.find((entry) => entry.outcome === 'swapped' || entry.outcome === 'swap-declined');
      if (note?.outcome === 'swapped' && exercised === undefined) exercised = result;
      if (note?.outcome === 'swap-declined' && declined === undefined) declined = result;
    }
    expect(exercised).toBeDefined();
    expect(declined).toBeDefined();
    expect(exercised?.conveyances.some((entry) => entry.note.includes('Swap exercised'))).toBe(true);
    const holderSlot = exercised?.resolvedPicks.find((pick) => pick.originalTeamId === tid('lottery-team-1'));
    expect(holderSlot?.ownerTeamId).toBe(tid('lottery-team-10'));
    expect(declined?.conveyances.some((entry) => entry.note.includes('Swap declined'))).toBe(true);
  });

  test('rejects duplicate obligations and non-lottery swap counterparties', () => {
    expect(() =>
      resolveDraftLottery({ entries: makeEntries(), picks: [obligation(), obligation({ pickId: 'pick-2' })], rng: createRng('dup-seed') }),
    ).toThrow('duplicate pick obligation');
    expect(() =>
      resolveDraftLottery({
        entries: makeEntries(),
        picks: [obligation({ swapCounterpartyTeamId: tid('playoff-team') })],
        rng: createRng('bad-swap-seed'),
      }),
    ).toThrow('not a lottery team');
  });
});

describe('scouting fog of war', () => {
  const prospect = makeProspect({
    trueOverall: 80,
    trueFloorOverall: 72,
    trueCeilingOverall: 88,
    skills: { shooting: 85, creation: 60, defense: 78, rebounding: 55, athleticism: 82 },
  });

  test('scouted range brackets the estimate and produces fuzzy scouted NBA comps', () => {
    for (const level of ['unscouted', 'basic', 'full-workout'] as const) {
      const scouted = scoutProspect(prospect, level, createRng('fog-bounds'));
      expect(scouted.floorOverall).toBeLessThanOrEqual(scouted.scoutedOverall);
      expect(scouted.scoutedOverall).toBeLessThanOrEqual(scouted.ceilingOverall);
      expect(scouted.floorOverall).toBeGreaterThanOrEqual(40);
      expect(scouted.ceilingOverall).toBeLessThanOrEqual(99);
      expect(scouted.blurb).not.toContain('\n');
      expect(scouted.blurb.length).toBeGreaterThan(10);
      expect(scouted.compArchetype.length).toBeGreaterThan(3);
      expect(scouted.blurb).toContain(scouted.compArchetype);
    }
  });

  test('more scouting narrows the range but never removes uncertainty', () => {
    const widthFor = (level: 'unscouted' | 'basic' | 'full-workout'): number => {
      const scouted = scoutProspect(prospect, level, createRng('same-stream'));
      return scouted.ceilingOverall - scouted.floorOverall;
    };
    const unscouted = widthFor('unscouted');
    const basic = widthFor('basic');
    const full = widthFor('full-workout');
    expect(basic).toBeLessThan(unscouted);
    expect(full).toBeLessThan(basic);
    expect(full).toBeGreaterThanOrEqual(4);
  });

  test('skill tiers are ordered grades derived from the noisy scouted skills', () => {
    expect(skillGradeFor(95)).toBe('A+');
    expect(skillGradeFor(86)).toBe('A');
    expect(skillGradeFor(74)).toBe('B');
    expect(skillGradeFor(40)).toBe('F');
    const scouted = scoutProspect(prospect, 'basic', createRng('tiers-seed'));
    expect(scouted.skillTiers.shooting).toBe(skillGradeFor(scouted.scoutedSkills.shooting));
    expect(scouted.skillTiers.creation).toBe(skillGradeFor(scouted.scoutedSkills.creation));
  });

  test('scouting is deterministic and per-prospect independent', () => {
    const other = makeProspect({ prospectId: 'prospect-2', displayName: 'Prospect Two', trueOverall: 70 });
    const together = scoutProspects([prospect, other], 'basic', 'class-seed');
    const alone = scoutProspects([prospect], 'basic', 'class-seed');
    expect(alone[0]).toEqual(together[0]);
    expect(scoutProspects([prospect], 'basic', 'class-seed')).toEqual(alone);
  });

  test('rejects inconsistent true ratings', () => {
    expect(() =>
      scoutProspect(makeProspect({ trueOverall: 90, trueFloorOverall: 95, trueCeilingOverall: 99 }), 'basic', createRng('bad-prospect')),
    ).toThrow('inconsistent true ratings');
  });

  test('produces occasional scout misses outside floor-ceiling on basic and unscouted reports', () => {
    const prospects = Array.from({ length: 120 }, (_, index) =>
      makeProspect({
        prospectId: `miss-${String(index)}`,
        displayName: `Miss ${String(index)}`,
        trueOverall: 75,
        trueFloorOverall: 69,
        trueCeilingOverall: 81,
      }),
    );
    const unscouted = scoutProspects(prospects, 'unscouted', 'miss-seed');
    const basic = scoutProspects(prospects, 'basic', 'miss-seed');
    const unscoutedMisses = unscouted.filter((p) => 75 < p.floorOverall || 75 > p.ceilingOverall);
    const basicMisses = basic.filter((p) => 75 < p.floorOverall || 75 > p.ceilingOverall);
    expect(unscoutedMisses.length).toBeGreaterThan(0);
    expect(basicMisses.length).toBeGreaterThan(0);
    expect(unscoutedMisses.length).toBeLessThan(40);
    expect(basicMisses.length).toBeLessThan(35);
  });

  test('elite true talent can still fall on basic reports (scouting uncertainty)', () => {
    const prospects = Array.from({ length: 120 }, (_, index) =>
      makeProspect({
        prospectId: `elite-${String(index)}`,
        displayName: `Elite ${String(index)}`,
        trueOverall: 92,
        trueFloorOverall: 85,
        trueCeilingOverall: 99,
      }),
    );
    const basic = scoutProspects(prospects, 'basic', 'elite-miss-seed');
    const deepFalls = basic.filter((p) => p.scoutedOverall <= 85);
    // High-end prospects are not shielded from misses, but most reports stay close.
    expect(deepFalls.length).toBeGreaterThan(4);
    expect(deepFalls.length).toBeLessThanOrEqual(10);
  });
});

describe('rotation-aware auto-draft', () => {
  test('balanced GM takes the best player available on the scouted board', () => {
    const board = [
      makeScouted({ prospectId: 'wing-88', displayName: 'Wing88', primaryPosition: 'SF', scoutedOverall: 88 }),
      makeScouted({ prospectId: 'wing-92', displayName: 'Wing92', primaryPosition: 'PF', scoutedOverall: 92 }),
      makeScouted({ prospectId: 'wing-84', displayName: 'Wing84', primaryPosition: 'SF', scoutedOverall: 84 }),
    ];
    const picks = runAutoDraft({ order: [{ pickNumber: 1, round: 1, teamId: tid('team-a') }], board, teams: [makeTeam()] });
    expect(picks[0]?.prospectId).toBe('wing-92');
    expect(picks[0]?.reasoning.length).toBeGreaterThan(0);
  });

  test('positional need can outweigh a small BPA gap', () => {
    const team = makeTeam({ rosterPositions: ['SF', 'PF', 'C', 'SF'] });
    const board = [
      makeScouted({ prospectId: 'wing-88', displayName: 'Wing88', primaryPosition: 'SF', scoutedOverall: 88 }),
      makeScouted({ prospectId: 'guard-85', displayName: 'Guard85', primaryPosition: 'PG', scoutedOverall: 85 }),
    ];
    const picks = runAutoDraft({ order: [{ pickNumber: 1, round: 1, teamId: tid('team-a') }], board, teams: [team] });
    expect(picks[0]?.prospectId).toBe('guard-85');
    expect(picks[0]?.scoreComponents.positionalNeed).toBeGreaterThan(3);
  });

  test('skill fit breaks a tie between same-position prospects toward the better bundle', () => {
    const team = makeTeam({ rosterPositions: ['PG', 'SG', 'SF', 'C'] });
    const glassEater = makeScouted({
      prospectId: 'pf-glass',
      displayName: 'Glass PF',
      primaryPosition: 'PF',
      scoutedOverall: 82,
      scoutedSkills: { shooting: 62, creation: 55, defense: 90, rebounding: 95, athleticism: 72 },
    });
    const softTouch = makeScouted({
      prospectId: 'pf-soft',
      displayName: 'Soft PF',
      primaryPosition: 'PF',
      scoutedOverall: 82,
      scoutedSkills: { shooting: 62, creation: 55, defense: 62, rebounding: 58, athleticism: 72 },
    });
    const picks = runAutoDraft({
      order: [{ pickNumber: 1, round: 1, teamId: tid('team-a') }],
      board: [softTouch, glassEater],
      teams: [team],
    });
    expect(picks[0]?.prospectId).toBe('pf-glass');
    expect(picks[0]?.scoreComponents.skillFit).toBeGreaterThan(1);
    expect(picks[0]?.reasoning.toLowerCase()).toContain('frontcourt');
  });

  test('win-now and youth-movement GMs split on age, floor, and ceiling', () => {
    const veteran = makeScouted({
      prospectId: 'veteran',
      displayName: 'Veteran',
      primaryPosition: 'SF',
      age: 23,
      scoutedOverall: 82,
      floorOverall: 80,
      ceilingOverall: 84,
    });
    const youngster = makeScouted({
      prospectId: 'youngster',
      displayName: 'Youngster',
      primaryPosition: 'SF',
      age: 19,
      scoutedOverall: 82,
      floorOverall: 68,
      ceilingOverall: 92,
    });
    const order = [{ pickNumber: 1, round: 1, teamId: tid('team-a') }] as const;
    const winNow = runAutoDraft({ order, board: [veteran, youngster], teams: [makeTeam({ gmPersonality: 'win-now' })] });
    const youth = runAutoDraft({ order, board: [veteran, youngster], teams: [makeTeam({ gmPersonality: 'youth-movement' })] });
    expect(winNow[0]?.prospectId).toBe('veteran');
    expect(winNow[0]?.reasoning.toLowerCase()).toContain('win-now');
    expect(youth[0]?.prospectId).toBe('youngster');
    expect(youth[0]?.reasoning.toLowerCase()).toContain('youth-movement');
  });

  test('organizational window swings close calls: rebuilding chases upside, contending takes the floor', () => {
    const veteran = makeScouted({
      prospectId: 'veteran',
      displayName: 'Veteran',
      primaryPosition: 'SF',
      age: 24,
      scoutedOverall: 84,
      floorOverall: 79,
      ceilingOverall: 89,
    });
    const youngster = makeScouted({
      prospectId: 'youngster',
      displayName: 'Youngster',
      primaryPosition: 'SF',
      age: 20,
      scoutedOverall: 82,
      floorOverall: 74,
      ceilingOverall: 90,
    });
    const order = [{ pickNumber: 1, round: 1, teamId: tid('team-a') }] as const;
    const neutral = runAutoDraft({ order, board: [veteran, youngster], teams: [makeTeam()] });
    expect(neutral[0]?.prospectId).toBe('veteran');
    const rebuilding = runAutoDraft({ order, board: [veteran, youngster], teams: [makeTeam({ rebuilding: true })] });
    expect(rebuilding[0]?.prospectId).toBe('youngster');
    expect(rebuilding[0]?.reasoning.toLowerCase()).toContain('rebuilding');

    const steady = makeScouted({
      prospectId: 'steady',
      displayName: 'Steady',
      primaryPosition: 'SF',
      age: 23,
      scoutedOverall: 83,
      floorOverall: 78,
      ceilingOverall: 88,
    });
    const boom = makeScouted({
      prospectId: 'boom',
      displayName: 'Boom',
      primaryPosition: 'SF',
      age: 20,
      scoutedOverall: 84,
      floorOverall: 68,
      ceilingOverall: 94,
    });
    const neutral2 = runAutoDraft({ order, board: [steady, boom], teams: [makeTeam()] });
    expect(neutral2[0]?.prospectId).toBe('boom');
    const contending = runAutoDraft({ order, board: [steady, boom], teams: [makeTeam({ contending: true })] });
    expect(contending[0]?.prospectId).toBe('steady');
    expect(contending[0]?.reasoning.toLowerCase()).toContain('ready-now');
  });

  test('a franchise center blocks a logjam third center but not a first elite fall', () => {
    const centers = [95, 94, 93].map((ovr, index) =>
      makeScouted({
        prospectId: `center-${String(index + 1)}`,
        displayName: `Center${String(index + 1)}`,
        primaryPosition: 'C',
        scoutedOverall: ovr,
      }),
    );
    const wings = [82, 81, 80].map((ovr, index) =>
      makeScouted({
        prospectId: `wing-${String(index + 1)}`,
        displayName: `Wing${String(index + 1)}`,
        primaryPosition: 'SF',
        scoutedOverall: ovr,
      }),
    );
    const picks = runAutoDraft({
      order: [
        { pickNumber: 1, round: 1, teamId: tid('team-a') },
        { pickNumber: 31, round: 2, teamId: tid('team-a') },
        { pickNumber: 32, round: 2, teamId: tid('team-a') },
      ],
      board: [...centers, ...wings],
      teams: [makeTeam({ hasFranchiseCenter: true })],
    });
    const centerPicks = picks.filter((pick) => pick.primaryPosition === 'C');
    expect(centerPicks.length).toBe(1);
    expect(picks.map((pick) => pick.prospectId)).toContain('wing-1');
  });

  test('never drafts three centers in a row for the same team', () => {
    const positions: Position[] = ['C', 'C', 'C', 'SF', 'SF'];
    const board = positions.map((position, index) =>
      makeScouted({
        prospectId: `p-${String(index + 1)}`,
        displayName: `P${String(index + 1)}`,
        primaryPosition: position,
        scoutedOverall: 95 - index * 3,
      }),
    );
    const picks = runAutoDraft({
      order: [
        { pickNumber: 1, round: 1, teamId: tid('team-a') },
        { pickNumber: 2, round: 1, teamId: tid('team-a') },
        { pickNumber: 3, round: 1, teamId: tid('team-a') },
      ],
      board,
      teams: [makeTeam({ rosterPositions: ['PG', 'SG', 'SF', 'PF'] })],
    });
    expect(picks[2]?.primaryPosition).toBe('SF');
  });

  test('drafts from the scouted view only: the highest scouted prospect wins', () => {
    const board = [
      makeScouted({ prospectId: 'low-scouted', displayName: 'Low', scoutedOverall: 70, ceilingOverall: 95 }),
      makeScouted({ prospectId: 'high-scouted', displayName: 'High', scoutedOverall: 90, ceilingOverall: 91 }),
    ];
    const picks = runAutoDraft({
      order: [{ pickNumber: 1, round: 1, teamId: tid('team-a') }],
      board,
      teams: [makeTeam({ rosterPositions: ['PG', 'SG', 'PF', 'C', 'SF', 'PG', 'SG'] })],
    });
    expect(picks[0]?.prospectId).toBe('high-scouted');
  });

  test('chaos GM can fall in love with a raw upside prospect and reach early when seeded', () => {
    const board = Array.from({ length: 16 }, (_, index) =>
      makeScouted({
        prospectId: `chaos-p-${String(index + 1)}`,
        displayName: `ChaosP${String(index + 1)}`,
        primaryPosition: index === 0 ? 'SF' : 'SG',
        age: index >= 5 ? 19 : 22,
        scoutedOverall: 88 - index,
        floorOverall: 74 - index,
        ceilingOverall: index >= 5 ? 92 : 89 - index,
      }),
    );
    let reached = false;
    for (let i = 0; i < 40; i += 1) {
      const picks = runAutoDraft({
        order: [{ pickNumber: 1, round: 1, teamId: tid('team-chaos') }],
        board,
        teams: [makeTeam({ teamId: tid('team-chaos'), gmPersonality: 'chaos', rosterPositions: ['PG', 'SG', 'SF', 'PF', 'C'] })],
        seed: `chaos-reach-test-${String(i)}`,
      });
      if (picks[0]?.reasoning.toLowerCase().includes('chaos gm fell in love')) {
        reached = true;
        break;
      }
    }
    expect(reached).toBe(true);
  });
});

describe('full draft night simulation', () => {
  function makeNightInput(seed = 'night-seed') {
    const entries = makeEntries();
    const playoffIds = Array.from({ length: 16 }, (_, index) => tid(`playoff-team-${String(index + 1)}`));
    const teams: DraftTeam[] = [
      ...entries.map((entry, index): DraftTeam => ({
        teamId: entry.teamId,
        displayName: entry.displayName,
        gmPersonality: index % 3 === 0 ? 'win-now' : index % 3 === 1 ? 'youth-movement' : 'balanced',
        rosterPositions: (['PG', 'SG', 'SF', 'PF', 'C'] as Position[]).filter((_, pos) => pos !== index % 5),
        hasFranchiseCenter: index % 4 === 0,
      })),
      ...playoffIds.map((teamId, index): DraftTeam => ({
        teamId,
        displayName: `Playoff ${String(index + 1)}`,
        gmPersonality: 'balanced',
        rosterPositions: ['PG', 'SG', 'SF', 'PF', 'C'],
        hasFranchiseCenter: index % 5 === 0,
      })),
    ];
    const positions: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
    const prospects: DraftProspect[] = Array.from({ length: 72 }, (_, index) => {
      const trueOverall = Math.max(62, 96 - index);
      return makeProspect({
        prospectId: `prospect-${String(index + 1)}`,
        displayName: `Prospect ${String(index + 1)}`,
        primaryPosition: positions[index % 5] ?? 'SF',
        playablePositions: [positions[index % 5] ?? 'SF'],
        age: 19 + (index % 5),
        trueOverall,
        trueFloorOverall: trueOverall - 6,
        trueCeilingOverall: Math.min(99, trueOverall + 6),
        skills: flatSkills(60 + (index % 30)),
        compArchetype: 'Rotation Swingman',
      });
    });
    return {
      seed,
      scoutingLevel: 'basic' as const,
      lotteryEntries: entries,
      pickObligations: [
        obligation({ pickId: 'night-pick', protection: 'top-3', currentHolderTeamId: playoffIds[0] ?? tid('playoff-team-1') }),
      ],
      playoffTeamIds: playoffIds,
      teams,
      prospects,
    };
  }

  test('runs 60 picks deterministically with round 2 in inverse-record order', () => {
    const input = makeNightInput();
    const first = simulateDraftNight(input);
    const second = simulateDraftNight(input);
    expect(second).toEqual(first);
    expect(first.draftPicks.length).toBe(60);
    expect(new Set(first.draftPicks.map((pick) => pick.prospectId)).size).toBe(60);
    expect(first.lottery.reveal.length).toBe(14);
    const roundOneTeams = first.draftPicks.filter((pick) => pick.round === 1).map((pick) => pick.teamId);
    const roundTwoTeams = first.draftPicks.filter((pick) => pick.round === 2).map((pick) => pick.teamId);
    const expectedRoundTwo = [
      ...[...input.lotteryEntries].sort((a, b) => a.preLotterySlot - b.preLotterySlot).map((entry) => entry.teamId),
      ...input.playoffTeamIds,
    ];
    expect(roundTwoTeams).toEqual(expectedRoundTwo);
    expect(roundOneTeams.slice(14)).toEqual(input.playoffTeamIds);
    for (const entry of [...first.grading.reaches, ...first.grading.steals]) {
      expect(entry.delta).toBeGreaterThan(0);
      expect(entry.trueRank).toBeGreaterThanOrEqual(1);
    }
  });

  test('rejects a prospect pool too small for two rounds', () => {
    const input = makeNightInput();
    expect(() => simulateDraftNight({ ...input, prospects: input.prospects.slice(0, 40) })).toThrow('at least 60 prospects');
  });
});
