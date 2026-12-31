import { describe, expect, test } from 'bun:test';
import type { HotSeatCommandDraft } from '@hoop-rush/application/hot-seat';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import type { BrowserHotSeatSession } from './hot-seat-session.ts';
import { HotSeatController } from './hot-seat-controller.svelte.ts';
import { seasonTransitionSteps } from './hot-seat-presentation.ts';

function makeRun(
  overrides: { phase?: HotSeatState['phase']; completedRegularSlots?: number } = {},
): HotSeatState {
  const completedRegularSlots = overrides.completedRegularSlots ?? 0;
  return {
    schemaVersion: 1,
    runId: 'run-1',
    runSeed: '0123456789abcdef0123456789abcdef',
    status: 'active',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    seasonYear: 2012,
    seasonKey: '2012-13',
    phase: overrides.phase ?? 'regular-season',
    revision: 0,
    userTeamId: 'thunder',
    header: {
      clockYears: 4,
      startedSeasonYear: 2012,
      tradeDeadlineSlot: 52,
      scenarioId: 'okc-2012',
      ownerMandate: {
        kind: 'win-titles',
        label: 'Win 2 Championships',
        description: 'Raise two banners.',
        targetWins: null,
        targetPlayoffs: null,
        targetTitles: 2,
        targetSeriesWins: null,
      },
      stretchBadge: null,
      stretchBadges: [],
    },
    teams: [
      {
        teamId: 'thunder',
        displayName: 'Oklahoma City Thunder',
        abbreviation: 'OKC',
        conference: 'west',
        gmPersonality: 'balanced',
      },
    ],
    players: [],
    draftAssets: [],
    gmLedger: [],
    coaching: {},
    season: { completedRegularSlots, games: [], playerStats: [], health: {} },
    playoffs: null,
    draft: null,
    offseason: null,
    progression: null,
    history: [],
    seatAssessments: [],
    frozenOutcome: null,
    patienceEvents: [],
    leagueTransactions: [],
    incomingTradeOffers: [],
  } as unknown as HotSeatState;
}

function makeController(initial: HotSeatState) {
  let state = initial;
  const dispatched: HotSeatCommandDraft[] = [];
  const browserSession = {
    session: {
      loadActive: () => Promise.resolve({ state, record: null }),
      listScenarioRecords: () => Promise.resolve([]),
      dispatch: (draft: HotSeatCommandDraft) => {
        dispatched.push(draft);
        if (draft.type === 'advance-hot-seat-regular') {
          state = {
            ...state,
            revision: state.revision + 1,
            season: {
              ...state.season,
              completedRegularSlots: state.season.completedRegularSlots + draft.slots,
            },
          };
        } else {
          state = { ...state, revision: state.revision + 1 };
        }
        return Promise.resolve({
          state,
          result: {
            schemaVersion: 1,
            commandId: `cmd-${String(dispatched.length)}`,
            runId: state.runId,
            commandType: draft.type,
            status: 'accepted',
            rejection: null,
            revisionBefore: state.revision - 1,
            revisionAfter: state.revision,
            phaseAfter: state.phase,
            seasonYearAfter: state.seasonYear,
            statusAfter: state.status,
            summary: 'OK',
            notes: [],
          },
        });
      },
    },
    transport: {
      capSummary: () => Promise.reject(new Error('skip')),
      seatOutlook: () => Promise.reject(new Error('skip')),
      standings: () => Promise.reject(new Error('skip')),
      patienceBoard: () => Promise.reject(new Error('skip')),
    },
    dispose: () => undefined,
  } as unknown as BrowserHotSeatSession;
  const controller = new HotSeatController(browserSession);
  controller.run = initial;
  return { controller, dispatched, getState: () => state };
}

describe('Hot Seat navigation reorganization', () => {
  test('defaults to Home and routes Team and Office sections', () => {
    const { controller } = makeController(makeRun());
    expect(controller.activeTab).toBe('home');
    expect(controller.teamSection).toBe('roster');

    controller.openTeam('rotation');
    expect(controller.activeTab).toBe('team');
    expect(controller.teamSection).toBe('rotation');

    controller.openTeam('locker-room');
    expect(controller.teamSection).toBe('locker-room');

    controller.openTeam('staff');
    expect(controller.teamSection).toBe('staff');

    controller.openFrontOffice('trade');
    expect(controller.activeTab).toBe('office');
    expect(controller.frontOfficeSection).toBe('trade');

    controller.openFrontOffice('transition');
    expect(controller.frontOfficeSection).toBe('transition');

    controller.setTab('around');
    expect(controller.activeTab).toBe('around');

    controller.setTab('awards');
    expect(controller.activeTab).toBe('awards');

    controller.setTab('legacy');
    expect(controller.activeTab).toBe('legacy');
  });

  test('defaults Office to transition during seasonal phases and assets after the deadline', () => {
    for (const phase of [
      'lottery-and-draft',
      'options-extensions-fa',
      'progression-and-retirements',
      'next-season-setup',
    ] as const) {
      const { controller } = makeController(makeRun({ phase }));
      controller.openFrontOffice();
      expect(controller.frontOfficeSection).toBe('transition');
    }

    const { controller } = makeController(
      makeRun({ phase: 'regular-season', completedRegularSlots: 60 }),
    );
    controller.openFrontOffice();
    expect(controller.frontOfficeSection).toBe('assets');
  });

  test('quick sim preference advances in chunks without GameCast recording', async () => {
    const { controller, dispatched, getState } = makeController(
      makeRun({ completedRegularSlots: 0 }),
    );
    controller.setSimPreference('quick');
    const advanced = await controller.simRegularToSlot(51);
    expect(advanced).toBe(true);
    expect(getState().season.completedRegularSlots).toBe(51);
    expect(dispatched).toEqual([
      { type: 'advance-hot-seat-regular', slots: 10, pauseForNewOffers: true },
      { type: 'advance-hot-seat-regular', slots: 10, pauseForNewOffers: true },
      { type: 'advance-hot-seat-regular', slots: 10, pauseForNewOffers: true },
      { type: 'advance-hot-seat-regular', slots: 10, pauseForNewOffers: true },
      { type: 'advance-hot-seat-regular', slots: 10, pauseForNewOffers: true },
      { type: 'advance-hot-seat-regular', slots: 1, pauseForNewOffers: true },
    ]);
    controller.setSimPreference('stepped');
  });

  test('season transition steps track the active phase', () => {
    expect(seasonTransitionSteps('lottery-and-draft').map((step) => step.state)).toEqual([
      'current',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
    expect(seasonTransitionSteps('progression-and-retirements').map((step) => step.state)).toEqual([
      'complete',
      'complete',
      'current',
      'upcoming',
    ]);
    expect(seasonTransitionSteps('regular-season').every((step) => step.state === 'upcoming')).toBe(
      true,
    );
  });
});
