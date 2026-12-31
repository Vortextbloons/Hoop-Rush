import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import { buildHotSeatCapSummary } from './insights.ts';
import { createHotSeatState } from './state.ts';
import { createSyntheticHotSeatPlayer } from './player-factory.ts';
import { seasonKeyForYear } from './util.ts';
import { offseasonCapRulesFor } from '../../offseason/index.ts';

const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');
const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const START_YEAR = 2026;
const SEASON_YEAR = 2030;

function buildState(): HotSeatState {
  const seasonKey = seasonKeyForYear(START_YEAR);
  const teams = [
    {
      teamId: USER_TEAM,
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east' as const,
    },
    {
      teamId: OPP_TEAM,
      displayName: 'Opponent',
      abbreviation: 'OPP',
      conference: 'west' as const,
    },
  ];
  const make = (
    teamId: typeof USER_TEAM,
    index: number,
    contract: HotSeatPlayer['contract'],
    extra: { age: number; overall: number; draftYear: number | null },
  ): HotSeatPlayer => {
    const playerId = playerIdSchema.parse(`econ-${teamId}-${String(index)}`);
    return createSyntheticHotSeatPlayer({
      playerId,
      playerVersionId: playerVersionId(playerId, teamId, 'hot-seat', seasonKey),
      displayName: `${teamId} Player ${String(index)}`,
      teamId,
      age: extra.age,
      primaryPosition: 'SF',
      playablePositions: ['SF'],
      overall: extra.overall,
      seed: seedSchema.parse(seedFromString(`econ:${playerId}`)),
      trajectorySeed: seedSchema.parse(seedFromString(`econ-career:${playerId}`)),
      contract,
      isRookie: false,
      draftYear: extra.draftYear,
    });
  };
  const players = [
    make(
      USER_TEAM,
      0,
      {
        salaryDollars: 120_000_000,
        yearsRemaining: 3,
        optionType: 'player',
        rookieScale: false,
        birdRights: true,
        noTradeClause: true,
        annualRaisePercent: 4,
        salaryScheduleDollars: [120_000_000, 124_800_000, 129_600_000],
        signedSeasonKey: seasonKey,
      },
      { age: 32, overall: 92, draftYear: 2014 },
    ),
    make(
      USER_TEAM,
      1,
      {
        salaryDollars: 95_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: true,
        birdRights: false,
        rookieScalePick: 5,
        signedSeasonKey: seasonKey,
      },
      { age: 21, overall: 82, draftYear: 2029 },
    ),
    make(
      OPP_TEAM,
      0,
      {
        salaryDollars: 2_000_000,
        yearsRemaining: 1,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        signedSeasonKey: seasonKey,
      },
      { age: 25, overall: 70, draftYear: null },
    ),
    make(
      OPP_TEAM,
      1,
      {
        salaryDollars: 2_000_000,
        yearsRemaining: 1,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        signedSeasonKey: seasonKey,
      },
      { age: 25, overall: 70, draftYear: null },
    ),
  ];
  const created = createHotSeatState({
    runId: 'hot-seat-economics-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear: START_YEAR,
    userTeamId: USER_TEAM,
    clockYears: 5,
    teams,
    players,
  });
  return {
    ...created,
    seasonYear: SEASON_YEAR,
    seasonKey: seasonKeyForYear(SEASON_YEAR),
  };
}

describe('Hot Seat cap summary economics', () => {
  test('projects grown season lines, progressive tax, apron pick penalty, and contract detail', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const rules = offseasonCapRulesFor(SEASON_YEAR, START_YEAR);

    expect(summary.seasonYear).toBe(SEASON_YEAR);
    expect(summary.payrollDollars).toBe(215_000_000);
    expect(summary.capLineDollars).toBe(rules.salaryCapDollars);
    expect(summary.taxLineDollars).toBe(rules.taxLineDollars);
    expect(summary.firstApronDollars).toBe(rules.firstApronDollars);
    expect(summary.secondApronDollars).toBe(rules.secondApronDollars);
    expect(summary.maxSalaryDollars).toBe(rules.maxSalaryDollars);
    expect(summary.tier).toBe('above-second-apron');
    expect(summary.hardCappedAt).toBe('second-apron');
    expect(summary.apronPickPenaltyYear).toBe(SEASON_YEAR + 1);
    expect(summary.luxuryTaxDollars).toBeGreaterThan(0);
    expect(summary.capSpaceDollars).toBe(0);
    expect(summary.payrollDollars).toBeGreaterThan(summary.secondApronDollars ?? 0);

    const veteran = summary.contracts.find((entry) => entry.playerId === 'econ-team-user-0');
    expect(veteran?.noTradeClause).toBe(true);
    expect(veteran?.optionType).toBe('player');
    expect(veteran?.annualRaisePercent).toBe(4);
    expect(veteran?.salaryScheduleDollars).toEqual([120_000_000, 124_800_000, 129_600_000]);
    expect(veteran?.yearsOfService).toBe(16);
    expect(veteran?.maxSalaryDollars).toBe(rules.maxSalaryDollars);
    const rookie = summary.contracts.find((entry) => entry.playerId === 'econ-team-user-1');
    expect(rookie?.rookieScalePick).toBe(5);
    expect(rookie?.rookieScale).toBe(true);
    expect(hotSeatStateSchema.parse(state)).toEqual(state);
  });

  test('keeps legacy contract saves parseable and derives flat schedules', () => {
    const state = buildState();
    const legacy = {
      ...state,
      players: state.players.map((player) => {
        const {
          salaryScheduleDollars: _schedule,
          annualRaisePercent: _raise,
          noTradeClause: _ntc,
          rookieScalePick: _pick,
          ...contract
        } = player.contract;
        void _schedule;
        void _raise;
        void _ntc;
        void _pick;
        return { ...player, contract };
      }),
    };
    const parsed = hotSeatStateSchema.parse(legacy);
    const summary = buildHotSeatCapSummary(parsed);
    const veteran = summary.contracts.find((entry) => entry.playerId === 'econ-team-user-0');
    expect(veteran?.noTradeClause).toBe(false);
    expect(veteran?.salaryScheduleDollars).toEqual([120_000_000, 120_000_000, 120_000_000]);
    expect(veteran?.rookieScalePick).toBeUndefined();
  });
});
