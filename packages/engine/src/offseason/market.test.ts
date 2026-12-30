import { describe, expect, it } from 'bun:test';
import {
  OFFSEASON_MOTIVATION_TAGS,
  offseasonContractGuaranteedDollarsFor,
  offseasonContractTotalDollarsFor,
  seedFromString,
  seedSchema,
  type OffseasonMotivation,
} from '@hoop-rush/data-contracts';
import { makeTradeSnapshot } from '../trade/trade-test-support.ts';
import {
  applyEarlyExtension,
  buildExtensionRecord,
  decideOption,
  evaluateEarlyExtensionDecision,
  rosterNeedFor,
  runOffseasonFreeAgency,
  waveForOverall,
} from './index.ts';

const SEED = seedSchema.parse(seedFromString('offseason-market-test-seed'));
const OTHER_SEED = seedSchema.parse(seedFromString('offseason-market-test-seed-2'));
const SEASON_YEAR = 2026;

function makeMarketSnapshot() {
  return makeTradeSnapshot({
    seasonYear: SEASON_YEAR,
    teams: [
      { teamId: 'alpha', displayName: 'Alpha', wins: 60 },
      { teamId: 'beta', displayName: 'Beta', wins: 50 },
      { teamId: 'gamma', displayName: 'Gamma', wins: 32 },
      { teamId: 'delta', displayName: 'Delta', wins: 25 },
    ],
    players: [
      {
        id: 'a-1',
        teamId: 'alpha',
        overall: 90,
        age: 27,
        salaryDollars: 30_000_000,
        yearsRemaining: 1,
        birdRights: true,
        positions: ['SF'],
      },
      {
        id: 'a-2',
        teamId: 'alpha',
        overall: 86,
        age: 28,
        salaryDollars: 25_000_000,
        yearsRemaining: 1,
        birdRights: true,
        positions: ['PG'],
      },
      {
        id: 'a-3',
        teamId: 'alpha',
        overall: 80,
        age: 29,
        salaryDollars: 15_000_000,
        yearsRemaining: 1,
        positions: ['SG'],
      },
      {
        id: 'a-4',
        teamId: 'alpha',
        overall: 70,
        age: 24,
        salaryDollars: 3_000_000,
        yearsRemaining: 1,
        positions: ['C'],
      },
      {
        id: 'b-1',
        teamId: 'beta',
        overall: 88,
        age: 26,
        salaryDollars: 28_000_000,
        yearsRemaining: 1,
        birdRights: true,
        positions: ['SF'],
      },
      {
        id: 'b-2',
        teamId: 'beta',
        overall: 82,
        age: 27,
        salaryDollars: 16_000_000,
        yearsRemaining: 1,
        positions: ['PF'],
      },
      {
        id: 'b-3',
        teamId: 'beta',
        overall: 77,
        age: 25,
        salaryDollars: 10_000_000,
        yearsRemaining: 1,
        positions: ['PG'],
      },
      {
        id: 'b-4',
        teamId: 'beta',
        overall: 66,
        age: 23,
        salaryDollars: 2_000_000,
        yearsRemaining: 1,
        positions: ['SG'],
      },
      {
        id: 'g-1',
        teamId: 'gamma',
        overall: 85,
        age: 30,
        salaryDollars: 20_000_000,
        yearsRemaining: 1,
        birdRights: true,
        positions: ['C'],
      },
      {
        id: 'g-2',
        teamId: 'gamma',
        overall: 79,
        age: 31,
        salaryDollars: 12_000_000,
        yearsRemaining: 1,
        positions: ['PF'],
      },
      {
        id: 'g-3',
        teamId: 'gamma',
        overall: 74,
        age: 29,
        salaryDollars: 6_000_000,
        yearsRemaining: 1,
        positions: ['SG'],
      },
      {
        id: 'g-4',
        teamId: 'gamma',
        overall: 64,
        age: 32,
        salaryDollars: 2_000_000,
        yearsRemaining: 1,
        positions: ['PG'],
      },
      {
        id: 'd-1',
        teamId: 'delta',
        overall: 87,
        age: 29,
        salaryDollars: 26_000_000,
        yearsRemaining: 1,
        birdRights: true,
        positions: ['SF'],
      },
      {
        id: 'd-2',
        teamId: 'delta',
        overall: 81,
        age: 30,
        salaryDollars: 14_000_000,
        yearsRemaining: 1,
        positions: ['PF'],
      },
      {
        id: 'd-3',
        teamId: 'delta',
        overall: 76,
        age: 28,
        salaryDollars: 8_000_000,
        yearsRemaining: 1,
        positions: ['PG'],
      },
      {
        id: 'd-4',
        teamId: 'delta',
        overall: 68,
        age: 26,
        salaryDollars: 2_000_000,
        yearsRemaining: 1,
        positions: ['SG'],
      },
    ],
  });
}

function playerSnapshot(input: {
  readonly id: string;
  readonly teamId: string;
  readonly overall: number;
  readonly age: number;
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly option?: boolean;
  readonly rookieScale?: boolean;
  readonly birdRights?: boolean;
}) {
  const snapshot = makeTradeSnapshot({
    seasonYear: SEASON_YEAR,
    teams: [
      { teamId: 'alpha', displayName: 'Alpha' },
      { teamId: 'beta', displayName: 'Beta' },
    ],
    players: [
      { id: 'p-other', teamId: 'beta', overall: 60, salaryDollars: 1_000_000, yearsRemaining: 2 },
      {
        id: input.id,
        teamId: input.teamId,
        overall: input.overall,
        age: input.age,
        salaryDollars: input.salaryDollars,
        yearsRemaining: input.yearsRemaining,
        option: input.option ?? false,
        rookieScale: input.rookieScale ?? false,
        birdRights: input.birdRights ?? false,
      },
    ],
  });
  const player = snapshot.players.find((entry) => entry.playerId === input.id);
  if (player === undefined) throw new Error('missing test player');
  return player;
}

describe('three-wave offseason free agency market', () => {
  it('resolves all waves deterministically with visible motivations and runner-up offers', () => {
    const snapshot = makeMarketSnapshot();
    const result = runOffseasonFreeAgency(snapshot, {
      seed: SEED,
      seasonYear: SEASON_YEAR,
      rosterMaxSize: 4,
    });

    expect(result.seasonYear).toBe(SEASON_YEAR);
    expect(result.initialFreeAgents).toHaveLength(16);
    expect(result.unsignedPlayerIds).toEqual([]);
    expect(result.signings).toHaveLength(16);
    expect(result.waves.map((wave) => wave.wave)).toEqual([
      'wave-1-star',
      'wave-2-starter',
      'wave-3-roster-fill',
    ]);
    expect(result.waves.map((wave) => wave.freeAgentCount)).toEqual([5, 7, 4]);
    expect(result.waves.map((wave) => wave.signingCount)).toEqual([5, 7, 4]);
    for (const wave of result.waves) {
      expect(wave.offerCount).toBeGreaterThan(0);
      expect(wave.totalGuaranteedDollars).toBeGreaterThan(0);
    }

    for (const freeAgent of result.initialFreeAgents) {
      expect(OFFSEASON_MOTIVATION_TAGS).toContain(freeAgent.motivation);
      expect(freeAgent.wave).toBe(waveForOverall(freeAgent.overall));
      expect(freeAgent.motivation).toBe(
        result.initialFreeAgents.find((entry) => entry.playerId === freeAgent.playerId)
          ?.motivation as OffseasonMotivation,
      );
      expect(freeAgent.positions.length).toBeGreaterThan(0);
      expect(freeAgent.franchisePatience).toBeGreaterThanOrEqual(0);
      expect(freeAgent.franchisePatience).toBeLessThanOrEqual(100);
    }
    const motivationTypes = new Set(result.initialFreeAgents.map((entry) => entry.motivation));
    expect(motivationTypes.size).toBeGreaterThan(0);

    const freeAgentById = new Map(
      result.initialFreeAgents.map((freeAgent) => [freeAgent.playerId, freeAgent]),
    );
    for (const signing of result.signings) {
      const freeAgent = freeAgentById.get(signing.playerId);
      if (freeAgent === undefined) throw new Error(`missing free agent ${signing.playerId}`);
      expect(signing.wave).toBe(freeAgent.wave);
      expect(signing.offersConsidered).toBeGreaterThan(0);
      expect(signing.reason.length).toBeGreaterThan(0);
      expect(signing.contract.totalDollars).toBe(
        offseasonContractTotalDollarsFor(
          signing.contract.firstYearSalaryDollars,
          signing.contract.years,
          signing.contract.raisePercent ?? 0,
        ),
      );
      expect(signing.contract.guaranteedDollars).toBe(
        offseasonContractGuaranteedDollarsFor(
          signing.contract.firstYearSalaryDollars,
          signing.contract.years,
          signing.contract.option,
          signing.contract.raisePercent ?? 0,
        ),
      );
      if (signing.runnerUpTeamId !== null) {
        expect(signing.runnerUpTeamId).not.toBe(signing.teamId);
        expect(signing.runnerUpContract).not.toBeNull();
      }
    }
    const topStarSigning = result.signings.find((signing) => signing.playerId === 'a-1');
    expect(topStarSigning?.wave).toBe('wave-1-star');
    expect(topStarSigning?.runnerUpTeamId).not.toBeNull();

    expect(result.finalTeams.map((team) => team.finalRosterSize)).toEqual([4, 4, 4, 4]);
    expect(result.capSheets).toHaveLength(4);

    const again = runOffseasonFreeAgency(snapshot, {
      seed: SEED,
      seasonYear: SEASON_YEAR,
      rosterMaxSize: 4,
    });
    expect(again).toEqual(result);

    const different = runOffseasonFreeAgency(snapshot, {
      seed: OTHER_SEED,
      seasonYear: SEASON_YEAR,
      rosterMaxSize: 4,
    });
    expect(different).not.toEqual(result);
    expect(different.signings).toHaveLength(16);
  });

  it('moves declined player options into the free-agent pool before bidding', () => {
    const snapshot = makeTradeSnapshot({
      seasonYear: SEASON_YEAR,
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', wins: 45 },
        { teamId: 'beta', displayName: 'Beta', wins: 45 },
      ],
      players: [
        {
          id: 'p-opt',
          teamId: 'alpha',
          overall: 88,
          age: 28,
          salaryDollars: 5_000_000,
          yearsRemaining: 1,
          option: true,
        },
        {
          id: 'p-retain',
          teamId: 'alpha',
          overall: 80,
          age: 29,
          salaryDollars: 20_000_000,
          yearsRemaining: 2,
        },
        {
          id: 'p-beta',
          teamId: 'beta',
          overall: 80,
          age: 27,
          salaryDollars: 10_000_000,
          yearsRemaining: 2,
        },
      ],
    });
    const result = runOffseasonFreeAgency(snapshot, {
      seed: SEED,
      seasonYear: SEASON_YEAR,
      rosterMaxSize: 4,
      expiryProbabilities: { 1: 1 },
    });
    const optionPlayerId = snapshot.players.find((entry) => entry.playerId === 'p-opt')?.playerId;
    expect(result.optionDecisions).toHaveLength(1);
    expect(result.optionDecisions[0]?.playerId).toBe(optionPlayerId);
    expect(result.optionDecisions[0]?.optionType).toBe('player');
    expect(result.optionDecisions[0]?.exercised).toBe(false);
    expect(result.expiredPlayerIds).toContain('p-opt');
    expect(
      result.initialFreeAgents.some((freeAgent) => freeAgent.playerId === optionPlayerId),
    ).toBe(true);
    expect(result.signings).toHaveLength(1);
    expect(result.signings[0]?.playerId).toBe(optionPlayerId);
    expect(result.signings[0]?.wave).toBe('wave-1-star');
  });

  it('applies early extensions during the offseason for retained core players', () => {
    const snapshot = makeTradeSnapshot({
      seasonYear: SEASON_YEAR,
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', wins: 60 },
        { teamId: 'beta', displayName: 'Beta', wins: 30 },
      ],
      players: [
        {
          id: 'p-core',
          teamId: 'alpha',
          overall: 88,
          age: 26,
          salaryDollars: 25_000_000,
          yearsRemaining: 2,
          positions: ['SF'],
        },
        {
          id: 'p-beta',
          teamId: 'beta',
          overall: 66,
          age: 25,
          salaryDollars: 3_000_000,
          yearsRemaining: 2,
          positions: ['PG'],
        },
      ],
    });
    const result = runOffseasonFreeAgency(snapshot, {
      seed: SEED,
      seasonYear: SEASON_YEAR,
      expiryProbabilities: {},
    });
    expect(result.initialFreeAgents).toEqual([]);
    expect(result.signings).toEqual([]);
    const coreExtension = result.extensions.find((extension) => extension.playerId === 'p-core');
    expect(coreExtension).toBeDefined();
    expect(coreExtension?.accepted).toBe(true);
    expect(coreExtension?.newYearsRemaining).toBe(5);
    expect(coreExtension?.newSalaryDollars).toBeGreaterThan(0);
    expect(coreExtension?.reason).toContain('Accepted early extension');
  });

  it('matches competing offer sheets for young restricted free agents with Bird Rights', () => {
    const snapshot = makeTradeSnapshot({
      seasonYear: SEASON_YEAR,
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', wins: 52 },
        { teamId: 'beta', displayName: 'Beta', wins: 55 },
      ],
      players: [
        {
          id: 'young-star',
          teamId: 'alpha',
          overall: 89,
          age: 22,
          salaryDollars: 12_000_000,
          yearsRemaining: 1,
          rookieScale: true,
          birdRights: true,
          positions: ['SF'],
        },
        {
          id: 'alpha-anchor',
          teamId: 'alpha',
          overall: 85,
          age: 27,
          salaryDollars: 25_000_000,
          yearsRemaining: 3,
          positions: ['PG'],
        },
        {
          id: 'beta-role',
          teamId: 'beta',
          overall: 75,
          age: 26,
          salaryDollars: 8_000_000,
          yearsRemaining: 2,
          positions: ['SG'],
        },
      ],
    });
    const result = runOffseasonFreeAgency(snapshot, {
      seed: SEED,
      seasonYear: SEASON_YEAR,
      rosterMaxSize: 5,
      expiryProbabilities: { 1: 1 },
    });
    const signing = result.signings.find((entry) => entry.playerId === 'young-star');
    expect(signing).toBeDefined();
    expect(String(signing?.teamId)).toBe('alpha');
    expect(String(signing?.incumbentTeamId)).toBe('alpha');
  });
});

describe('option decisions and early extensions', () => {
  it('exercises or declines player options based on market value', () => {
    const overpaid = playerSnapshot({
      id: 'p-opt-in',
      teamId: 'alpha',
      overall: 80,
      age: 29,
      salaryDollars: 30_000_000,
      yearsRemaining: 1,
      option: true,
    });
    const optIn = decideOption({
      player: overpaid,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      seed: SEED,
    });
    expect(optIn.optionType).toBe('player');
    expect(optIn.exercised).toBe(true);
    expect(optIn.reason).toContain('opts into');

    const underpaid = playerSnapshot({
      id: 'p-opt-out',
      teamId: 'alpha',
      overall: 88,
      age: 28,
      salaryDollars: 5_000_000,
      yearsRemaining: 1,
      option: true,
    });
    const optOut = decideOption({
      player: underpaid,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      seed: SEED,
    });
    expect(optOut.optionType).toBe('player');
    expect(optOut.exercised).toBe(false);
    expect(optOut.reason).toContain('declines');
  });

  it('makes team option calls from contract surplus and GM personality', () => {
    const bargain = playerSnapshot({
      id: 'p-team-opt',
      teamId: 'alpha',
      overall: 78,
      age: 22,
      salaryDollars: 5_000_000,
      yearsRemaining: 1,
      option: true,
      rookieScale: true,
    });
    const exercised = decideOption({
      player: bargain,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'tank-commander',
      seasonYear: SEASON_YEAR,
      seed: SEED,
    });
    expect(exercised.optionType).toBe('team');
    expect(exercised.exercised).toBe(true);
    expect(exercised.reason).toContain('Team exercises');

    const bloated = playerSnapshot({
      id: 'p-team-opt-bad',
      teamId: 'alpha',
      overall: 78,
      age: 22,
      salaryDollars: 30_000_000,
      yearsRemaining: 1,
      option: true,
      rookieScale: true,
    });
    const declined = decideOption({
      player: bloated,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'tank-commander',
      seasonYear: SEASON_YEAR,
      seed: SEED,
    });
    expect(declined.optionType).toBe('team');
    expect(declined.exercised).toBe(false);
    expect(declined.reason).toContain('Team declines');
  });

  it('offers, accepts, and refuses early extensions based on eligibility and patience', () => {
    const star = playerSnapshot({
      id: 'p-extend',
      teamId: 'alpha',
      overall: 85,
      age: 26,
      salaryDollars: 30_000_000,
      yearsRemaining: 2,
    });
    const acceptedDecision = evaluateEarlyExtensionDecision({
      player: star,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      patience: 80,
      seed: SEED,
    });
    expect(acceptedDecision.eligible).toBe(true);
    expect(acceptedDecision.offered).toBe(true);
    expect(acceptedDecision.accepted).toBe(true);
    expect(acceptedDecision.newYearsRemaining).toBe(5);
    expect(acceptedDecision.newSalaryDollars).toBeGreaterThan(0);
    const acceptedRecord = buildExtensionRecord({
      player: star,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      decision: acceptedDecision,
      patience: 80,
    });
    expect(acceptedRecord.accepted).toBe(true);
    const extended = applyEarlyExtension(star, acceptedRecord);
    expect(acceptedDecision.newSalaryDollars).not.toBeNull();
    expect(extended.contract.salaryDollars).toBe(acceptedDecision.newSalaryDollars ?? 0);
    expect(extended.contract.yearsRemaining).toBe(5);
    expect(extended.contract.birdRights).toBe(true);

    const refusedDecision = evaluateEarlyExtensionDecision({
      player: star,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      patience: 30,
      seed: SEED,
    });
    expect(refusedDecision.offered).toBe(true);
    expect(refusedDecision.accepted).toBe(false);
    expect(refusedDecision.reason).toContain('Refused early extension');
    expect(refusedDecision.reason).toContain('Extension Refusal');
    const refusedRecord = buildExtensionRecord({
      player: star,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      decision: refusedDecision,
      patience: 30,
    });
    expect(refusedRecord.accepted).toBe(false);
    expect(applyEarlyExtension(star, refusedRecord)).toBe(star);

    const ineligible = playerSnapshot({
      id: 'p-old',
      teamId: 'alpha',
      overall: 85,
      age: 35,
      salaryDollars: 30_000_000,
      yearsRemaining: 2,
    });
    const ineligibleDecision = evaluateEarlyExtensionDecision({
      player: ineligible,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      patience: 90,
      seed: SEED,
    });
    expect(ineligibleDecision.eligible).toBe(false);
    expect(ineligibleDecision.offered).toBe(false);

    const veteran = playerSnapshot({
      id: 'p-vet',
      teamId: 'alpha',
      overall: 85,
      age: 29,
      salaryDollars: 30_000_000,
      yearsRemaining: 2,
    });
    const declinedOffer = evaluateEarlyExtensionDecision({
      player: veteran,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'tank-commander',
      seasonYear: SEASON_YEAR,
      patience: 90,
      seed: SEED,
    });
    expect(declinedOffer.eligible).toBe(true);
    expect(declinedOffer.offered).toBe(false);
    expect(declinedOffer.reason).toContain('declined to offer');
  });
});

describe('roster needs', () => {
  it('prioritizes depleted positions and upgrades over the roster average', () => {
    const guardNeed = rosterNeedFor({ overall: 80, positions: ['PG'] }, [
      { overall: 75, positions: ['SF'] },
      { overall: 75, positions: ['SF'] },
      { overall: 75, positions: ['C'] },
      { overall: 75, positions: ['PF'] },
    ]);
    const crowdedGuards = rosterNeedFor({ overall: 60, positions: ['PG'] }, [
      { overall: 85, positions: ['PG'] },
      { overall: 84, positions: ['PG'] },
      { overall: 83, positions: ['SG'] },
      { overall: 82, positions: ['PG'] },
    ]);
    expect(guardNeed).toBeGreaterThan(crowdedGuards);
    expect(guardNeed).toBeGreaterThan(0.5);
  });
});
