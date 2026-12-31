import { describe, expect, test } from 'bun:test';
import type { HotSeatOutcomeView, HotSeatState } from '@hoop-rush/data-contracts';
import {
  buildHotSeatReportModel,
  hotSeatReportAwardTeamMetaOf,
} from './universe-report-presenter.ts';

function state(overrides: Record<string, unknown> = {}): HotSeatState {
  return {
    userTeamId: 'celtics',
    status: 'completed',
    seasonYear: 2028,
    header: {
      scenarioId: null,
      startedSeasonYear: 2025,
      stretchBadges: [],
      stretchBadge: null,
    },
    teams: [
      {
        teamId: 'celtics',
        displayName: 'Boston Celtics',
        abbreviation: 'BOS',
        conference: 'east',
        gmPersonality: 'balanced',
      },
    ],
    history: [],
    frozenOutcome: null,
    ...overrides,
  } as unknown as HotSeatState;
}

function outcome(overrides: Record<string, unknown> = {}): HotSeatOutcomeView {
  return { ...overrides } as unknown as HotSeatOutcomeView;
}

describe('hot-seat report presenter', () => {
  test('derives team context, style, and fallback headers', () => {
    const model = buildHotSeatReportModel({
      run: state(),
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(model.team.displayName).toBe('Boston Celtics');
    expect(model.shortName).toBe('BOS');
    expect(model.startYear).toBe(2025);
    expect(model.reportStyle).toContain('--hs-report-accent:');
    expect(model.loading).toBe(false);
    expect(model.queryError).toBeNull();
    expect(model.report).toBeNull();

    const loadingModel = buildHotSeatReportModel({
      run: state(),
      outcome: null,
      outcomeLoading: true,
      outcomeError: 'report failed',
    });
    expect(loadingModel.loading).toBe(true);
    expect(loadingModel.queryError).toBe('report failed');
  });

  test('prefers query outcome over frozen fallbacks and derives status flags', () => {
    const run = state({
      status: 'completed',
      history: [
        {
          seasonKey: '2026',
          championTeamId: 'celtics',
          championTeamName: 'Boston Celtics',
          awards: [],
          honorTeams: [],
        },
      ],
      frozenOutcome: {
        fired: false,
        finalGrade: 'B',
        reportCard: { grade: 'C' },
        finalRoster: [{ playerId: 'p1' }],
      },
    });
    const model = buildHotSeatReportModel({
      run,
      outcome: outcome({
        reportCard: { grade: 'A' },
        frozenOutcome: { fired: true, finalGrade: 'A', finalRoster: [{ playerId: 'p2' }] },
        finalAssessment: { seasonKey: '2028' },
        canContinue: true,
        finalFinancials: { payrollDollars: 100 },
      }),
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(model.report?.grade).toBe('A');
    expect(String(model.finalAssessment?.seasonKey)).toBe('2028');
    expect(model.isFired).toBe(true);
    expect(model.grade).toBe('A');
    expect(model.goldStamp).toBe(false);
    expect(model.canContinue).toBe(true);
    expect(model.isContinued).toBe(false);
    expect(model.titles).toBe(1);
    expect(model.finalRoster).toHaveLength(1);
    expect(String(model.finalRoster[0]?.playerId)).toBe('p2');
    expect(model.finalFinancials?.payrollDollars).toBe(100);

    const frozenModel = buildHotSeatReportModel({
      run: state({
        status: 'fired',
        frozenOutcome: { fired: false, finalGrade: 'A', reportCard: { grade: 'C' } },
      }),
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(frozenModel.isFired).toBe(true);
    expect(frozenModel.grade).toBe('A');
    expect(frozenModel.report?.grade).toBe('C');
    expect(frozenModel.goldStamp).toBe(false);

    const goldModel = buildHotSeatReportModel({
      run: state({
        status: 'completed',
        frozenOutcome: { fired: false, finalGrade: 'A+' },
      }),
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(goldModel.grade).toBe('A+');
    expect(goldModel.goldStamp).toBe(true);
    expect(goldModel.canContinue).toBe(false);
  });

  test('marks continued runs and disables continue play', () => {
    const model = buildHotSeatReportModel({
      run: state({ status: 'continued' }),
      outcome: outcome({ canContinue: true }),
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(model.isContinued).toBe(true);
    expect(model.canContinue).toBe(false);
  });

  test('falls back from stretchBadges to a single stretchBadge', () => {
    const badges = [{ id: 'a', label: 'A' }];
    const withList = buildHotSeatReportModel({
      run: state({
        header: {
          scenarioId: null,
          startedSeasonYear: 2025,
          stretchBadges: badges,
          stretchBadge: { id: 'b', label: 'B' },
        },
      }),
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(withList.badges).toHaveLength(1);
    expect(withList.badges[0]?.id).toBe('a');
    expect(withList.badges[0]?.label).toBe('A');

    const single = buildHotSeatReportModel({
      run: state({
        header: {
          scenarioId: null,
          startedSeasonYear: 2025,
          stretchBadges: [],
          stretchBadge: { id: 'b', label: 'B' },
        },
      }),
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(single.badges).toHaveLength(1);
    expect(single.badges[0]?.id).toBe('b');
    expect(single.badges[0]?.label).toBe('B');

    const empty = buildHotSeatReportModel({
      run: state(),
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(empty.badges).toHaveLength(0);
  });

  test('collects postseason honors and filters Finals MVP rows', () => {
    const run = state({
      history: [
        {
          seasonKey: '2026',
          championTeamId: 'celtics',
          championTeamName: 'Boston Celtics',
          awards: [],
          honorTeams: [],
        },
        {
          seasonKey: '2027',
          championTeamId: 'lakers',
          championTeamName: 'Los Angeles Lakers',
          awards: [{ awardId: 'finals-mvp', teamId: 'lakers' }],
          honorTeams: [],
        },
      ],
    });
    const model = buildHotSeatReportModel({
      run,
      outcome: null,
      outcomeLoading: false,
      outcomeError: null,
    });
    expect(model.postseasonHonors).toHaveLength(2);
    expect(model.finalsMvpRows.map((row) => row.seasonKey)).toEqual(['2027']);
    expect(model.teamById.get('celtics')?.displayName).toBe('Boston Celtics');
  });

  test('resolves award team metadata with a fallback', () => {
    const teamById = new Map([['celtics', state().teams[0]!]]);
    const known = hotSeatReportAwardTeamMetaOf(teamById, 'celtics', 'Fallback');
    expect(known.name).toBe('Boston Celtics');
    expect(String(known.identity.teamId)).toBe('celtics');

    const unknown = hotSeatReportAwardTeamMetaOf(teamById, 'seattle', '');
    expect(unknown.name).toBe('seattle');
    expect(unknown.identity.abbreviation).toBe('SEA');
    expect(String(unknown.identity.teamId)).toBe('seattle');
  });
});
