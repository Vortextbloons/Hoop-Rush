import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  OFFSEASON_CAP_LINE_DOLLARS,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCapSummary,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  buildHotSeatCapSummary,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  seasonKeyForYear,
} from '@hoop-rush/engine';
import { render } from 'svelte/server';
import { formatMillions } from '#lib/format.js';
import HotSeatFrontOffice from './HotSeatFrontOffice.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';
import { displayDollarsOf, formatMoneyForScenario } from './hot-seat-presentation.js';

const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');
const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const SEASON_YEAR = 2030;

function buildState(): HotSeatState {
  const startYear = 2026;
  const seasonKey = seasonKeyForYear(startYear);
  const teams = [
    {
      teamId: USER_TEAM,
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east' as const,
    },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const isStar = team.teamId === USER_TEAM && index === 0;
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: isStar ? 'Test Star' : `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: isStar ? 30 : 25,
          primaryPosition: position,
          playablePositions: [position],
          overall: team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index,
          seed: seedSchema.parse(seedFromString(`cap-sheet-ui:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`cap-sheet-career:${playerId}`)),
          contract: isStar
            ? {
                salaryDollars: 30_000_000,
                yearsRemaining: 3,
                optionType: 'team',
                rookieScale: false,
                birdRights: true,
                noTradeClause: true,
                annualRaisePercent: 5,
                salaryScheduleDollars: [30_000_000, 31_500_000, 33_100_000],
                signedSeasonKey: seasonKey,
              }
            : {
                salaryDollars: 4_000_000,
                yearsRemaining: 2,
                optionType: 'none',
                rookieScale: false,
                birdRights: false,
                signedSeasonKey: seasonKey,
              },
          isRookie: false,
          draftYear: isStar ? 2018 : null,
        }),
      );
    }
  }
  const created = createHotSeatState({
    runId: 'hot-seat-cap-sheet-ui-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear: startYear,
    userTeamId: USER_TEAM,
    clockYears: 5,
    teams,
    players,
  });
  // Four seasons past the opening year: cap lines must have grown.
  return { ...created, seasonYear: SEASON_YEAR, seasonKey: seasonKeyForYear(SEASON_YEAR) };
}

function fixtureController(capSummary: HotSeatCapSummary | null): HotSeatController {
  return {
    frontOfficeSection: 'assets',
    busy: false,
    capSummary,
    queryLoading: {},
    queryErrors: {},
    dispatch: () => Promise.resolve(true),
    ensureCap: () => Promise.resolve(),
    setFrontOfficeSection: () => undefined,
  } as unknown as HotSeatController;
}

describe('HotSeatFrontOffice season-aware cap sheet', () => {
  test('renders engine cap lines, tax, aprons, and contract schedules once-scaled', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';
    const money = (dollars: number) => formatMoneyForScenario(dollars, scenarioId);

    const { body } = render(HotSeatFrontOffice, {
      props: { controller: fixtureController(summary), run: state },
    });

    // Season-aware headline (2030, not the opening year) and line strip.
    expect(body).toContain(`cap sheet · ${String(SEASON_YEAR)}`);
    expect(body).toContain(money(summary.payrollDollars));
    expect(body).toContain(money(summary.capLineDollars ?? 0));
    expect(body).toContain('1st apron');
    expect(body).toContain(money(summary.firstApronDollars ?? 0));
    expect(body).toContain(money(summary.secondApronDollars ?? 0));
    expect(body).toContain('Luxury tax bill');
    expect(body).toContain(money(summary.taxLineDollars ?? 0));
    expect(body).toContain('Dead money');
    expect(body).toContain('Room to 1st apron');

    // Static opening-year cap must not be presented as this season's line.
    expect(summary.capLineDollars).toBeGreaterThan(OFFSEASON_CAP_LINE_DOLLARS);
    expect(body).not.toContain(money(OFFSEASON_CAP_LINE_DOLLARS));

    // Historical display conversion happens exactly once: the double-scaled
    // payroll figure must not appear.
    const doubleScaled = formatMillions(
      displayDollarsOf(displayDollarsOf(summary.payrollDollars, scenarioId), scenarioId),
    );
    expect(body).not.toContain(doubleScaled);

    // Star contract: future salaries, raises, option, NTC, Bird, max tier.
    const star = summary.contracts.find((entry) => entry.displayName === 'Test Star');
    if (star === undefined) throw new Error('missing star contract in cap summary');
    expect(body).toContain('Test Star');
    expect(body).toContain(money(31_500_000));
    expect(body).toContain(money(33_100_000));
    expect(body).toContain('+5%/yr raises');
    expect(body).toContain('Team option');
    expect(body).toContain('Bird rights');
    expect(body).toContain('No-trade clause');
    expect(body).toContain('35% max (10+ years)');
    if (star.maxSalaryDollars !== undefined) {
      expect(body).toContain(money(star.maxSalaryDollars));
    }
  });

  test('falls back to the sync engine projection before the worker cache lands', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';

    const { body } = render(HotSeatFrontOffice, {
      props: { controller: fixtureController(null), run: state },
    });

    expect(body).toContain(formatMoneyForScenario(summary.capLineDollars ?? 0, scenarioId));
    expect(body).toContain('Luxury tax bill');
    expect(body).toContain('Test Star');
  });
});
