import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  seasonKeySchema,
  type Seed,
} from '@hoop-rush/data-contracts';
import { createUniverseBaseState } from './state.ts';
import { createSyntheticUniversePlayer } from './player-factory.ts';
import { _pitchScoresForTeam, developmentStaffScoreForTeam } from './offseason-offers.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`offseason-staff-pitch-test:${label}`));
}

function buildState() {
  const teamId = franchiseIdSchema.parse('team-00');
  const playerId = playerIdSchema.parse('player-team-00-0');
  const player = createSyntheticUniversePlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, teamId, 'universe', '2026-27'),
    displayName: 'Fixture Player',
    teamId,
    age: 31,
    primaryPosition: 'PG',
    playablePositions: ['PG'],
    overall: 68,
    seed: testSeed(`profile:${playerId}`),
    trajectorySeed: testSeed(`career:${playerId}`),
    contract: {
      salaryDollars: 4_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeySchema.parse('2026-27'),
    },
    isRookie: false,
    draftYear: null,
  });
  const otherTeamId = franchiseIdSchema.parse('team-01');
  const otherPlayerId = playerIdSchema.parse('player-team-01-0');
  const otherPlayer = createSyntheticUniversePlayer({
    playerId: otherPlayerId,
    playerVersionId: playerVersionId(otherPlayerId, otherTeamId, 'universe', '2026-27'),
    displayName: 'Other Fixture',
    teamId: otherTeamId,
    age: 26,
    primaryPosition: 'C',
    playablePositions: ['C'],
    overall: 70,
    seed: testSeed(`profile:${otherPlayerId}`),
    trajectorySeed: testSeed(`career:${otherPlayerId}`),
    contract: {
      salaryDollars: 4_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
      signedSeasonKey: seasonKeySchema.parse('2026-27'),
    },
    isRookie: false,
    draftYear: null,
  });
  return createUniverseBaseState({
    runId: 'offseason-staff-pitch-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear: 2026,
    userTeamId: teamId,
    teams: [
      { teamId, displayName: 'Fixture Club', abbreviation: 'FIX', conference: 'east' },
      { teamId: franchiseIdSchema.parse('team-01'), displayName: 'Other Club', abbreviation: 'OTH', conference: 'west' },
    ],
    players: [player, otherPlayer],
  });
}

function youngFreeAgent(age = 22): { age: number; incumbentTeamId: string; franchisePatience: number } {
  return { age, incumbentTeamId: 'team-99', franchisePatience: 50 };
}

function asFreeAgent(fa: ReturnType<typeof youngFreeAgent>) {
  return { player: { age: fa.age }, incumbentTeamId: fa.incumbentTeamId, franchisePatience: fa.franchisePatience } as never;
}

describe('development staff in the free-agent pitch', () => {
  test('without a staff snapshot the pitch is the legacy neutral score', () => {
    const state = buildState();
    expect(developmentStaffScoreForTeam(state, 'team-00')).toBe(50);
    const scores = _pitchScoresForTeam(state, asFreeAgent(youngFreeAgent()), 'team-00');
    expect(scores.development).toBeGreaterThanOrEqual(8);
    expect(scores.development).toBeLessThanOrEqual(94);
  });

  test('a strong development staff lifts the pitch, most for young free agents', () => {
    const state = buildState();
    const baseline = _pitchScoresForTeam(state, asFreeAgent(youngFreeAgent()), 'team-00').development;
    const member = (development: number) => ({ attributes: { development } });
    state.franchiseSystems = {
      staff: {
        teams: [
          {
            teamId: 'team-00',
            budgetDollars: 0,
            staff: {
              'head-coach': member(80),
              'assistant-coach': null,
              'development-coach': member(90),
              'performance-staff': null,
              scout: null,
            },
          },
        ],
      },
    } as never;

    expect(developmentStaffScoreForTeam(state, 'team-00')).toBe(87);
    const lifted = _pitchScoresForTeam(state, asFreeAgent(youngFreeAgent()), 'team-00').development;
    expect(lifted).toBeGreaterThan(baseline);
    expect(lifted - baseline).toBeLessThanOrEqual(10);

    const veteranLift = _pitchScoresForTeam(state, asFreeAgent(youngFreeAgent(33)), 'team-00').development;
    const veteranBaseline = _pitchScoresForTeam(buildState(), asFreeAgent(youngFreeAgent(33)), 'team-00').development;
    expect(veteranLift - veteranBaseline).toBeLessThan(lifted - baseline);
  });
});
