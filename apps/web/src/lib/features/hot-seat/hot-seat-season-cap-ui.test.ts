import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  OFFSEASON_CAP_LINE_DOLLARS,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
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
import HotSeatOverviewStakes from './HotSeatOverviewStakes.svelte';
import HotSeatRoster from './HotSeatRoster.svelte';
import HotSeatTeamSheet from './HotSeatTeamSheet.svelte';
import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';
import {
  capTierLabel,
  displayDollarsOf,
  formatMoneyForScenario,
  seasonCapLinesFor,
  teamPayrollDollarsOf,
} from './hot-seat-presentation.js';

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
    {
      teamId: OPP_TEAM,
      displayName: 'Opponent',
      abbreviation: 'OPP',
      conference: 'west' as const,
    },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25,
          primaryPosition: position,
          playablePositions: [position],
          overall: team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index,
          seed: seedSchema.parse(seedFromString(`season-cap-ui:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`season-cap-career:${playerId}`)),
          contract: {
            salaryDollars: 4_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  const created = createHotSeatState({
    runId: 'hot-seat-season-cap-ui-test',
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

function stubController(overrides: Record<string, unknown> = {}): HotSeatController {
  return {
    busy: false,
    capSummary: null,
    patienceBoard: null,
    seatOutlook: null,
    standings: null,
    tradeBlock: null,
    frontOfficeSection: 'assets',
    queryLoading: {},
    queryErrors: {},
    dispatch: () => Promise.resolve(true),
    openTeam: () => undefined,
    openShopTarget: () => undefined,
    ensureTradeBlock: () => Promise.resolve(),
    consumePendingShopTarget: () => null,
    tradeViewRequest: 0,
    ...overrides,
  } as unknown as HotSeatController;
}

describe('Hot Seat later-season cap lines (2030)', () => {
  test('roster payroll panel uses season-aware cap and apron lines, scaled once', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const lines = seasonCapLinesFor(state, summary);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';
    const money = (dollars: number) => formatMoneyForScenario(dollars, scenarioId);

    const { body } = render(HotSeatRoster, {
      props: { controller: stubController(), run: state },
    });

    expect(summary.capLineDollars ?? 0).toBeGreaterThan(OFFSEASON_CAP_LINE_DOLLARS);
    expect(body).toContain(`Player payroll · ${String(SEASON_YEAR)}`);
    expect(body).toContain(money(summary.payrollDollars));
    expect(body).toContain(money(lines.capLineDollars));
    expect(body).toContain(money(lines.firstApronDollars));
    expect(body).toContain(money(lines.secondApronDollars));
    expect(body).not.toContain(money(OFFSEASON_CAP_LINE_DOLLARS));

    const doubleScaled = formatMillions(
      displayDollarsOf(displayDollarsOf(summary.payrollDollars, scenarioId), scenarioId),
    );
    expect(body).not.toContain(doubleScaled);
  });

  test('overview payroll snapshot follows the same season lines', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const lines = seasonCapLinesFor(state, summary);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';
    const money = (dollars: number) => formatMoneyForScenario(dollars, scenarioId);

    const { body } = render(HotSeatOverviewStakes, {
      props: { controller: stubController(), run: state },
    });

    expect(body).toContain(`Payroll snapshot · ${String(SEASON_YEAR)}`);
    expect(body).toContain(money(summary.payrollDollars));
    expect(body).toContain(money(lines.capLineDollars));
    expect(body).toContain(capTierLabel(summary.tier));
    expect(body).not.toContain(money(OFFSEASON_CAP_LINE_DOLLARS));
  });

  test('rival team sheet shows engine payroll, tier, and the season cap line', () => {
    const state = buildState();
    const lines = seasonCapLinesFor(state, null);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';
    const money = (dollars: number) => formatMoneyForScenario(dollars, scenarioId);
    const team = state.teams.find((entry) => entry.teamId === OPP_TEAM);
    if (team === undefined) throw new Error('missing opponent team');

    const { body } = render(HotSeatTeamSheet, { props: { run: state, team } });

    expect(body).toContain('Payroll');
    expect(body).toContain(money(teamPayrollDollarsOf(state, OPP_TEAM)));
    expect(body).toContain(money(lines.capLineDollars));
    expect(body).not.toContain(money(OFFSEASON_CAP_LINE_DOLLARS));
  });

  test('trade room ledger compares projected payroll to season-aware lines', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const lines = seasonCapLinesFor(state, summary);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';

    const { body } = render(HotSeatTradeRoom, {
      props: { controller: stubController(), run: state },
    });

    expect(body).toContain('League review');
    expect(body).toContain(formatMillions(lines.capLineDisplay));
    expect(body).toContain(formatMillions(lines.firstApronDisplay));
    expect(body).toContain(formatMillions(lines.secondApronDisplay));
    expect(body).not.toContain(formatMoneyForScenario(OFFSEASON_CAP_LINE_DOLLARS, scenarioId));
    // Current payroll in the shop summary is the engine payroll (dead money incl.).
    expect(body).toContain(formatMoneyForScenario(summary.payrollDollars, scenarioId));
  });

  test('front office cap-and-assets panel uses the same season lines', () => {
    const state = buildState();
    const summary = buildHotSeatCapSummary(state);
    const lines = seasonCapLinesFor(state, summary);
    const scenarioId = state.header.scenarioId ?? 'okc-2012';
    const money = (dollars: number) => formatMoneyForScenario(dollars, scenarioId);

    const { body } = render(HotSeatFrontOffice, {
      props: { controller: stubController(), run: state },
    });

    expect(body).toContain('Cap &amp; assets');
    expect(body).toContain(money(summary.payrollDollars));
    expect(body).toContain(money(lines.capLineDollars));
    expect(body).toContain(money(lines.firstApronDollars));
    expect(body).toContain(capTierLabel(summary.tier));
    expect(body).not.toContain(money(OFFSEASON_CAP_LINE_DOLLARS));
  });
});
