import { describe, expect, test } from 'bun:test';
import type {
  FranchiseId,
  HotSeatIncomingTradeOffer,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTeam,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import HotSeatLiveOfferAlert from './HotSeatLiveOfferAlert.svelte';
import HotSeatShellHeader from './HotSeatShellHeader.svelte';
import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
import { HotSeatController } from './hot-seat-controller.svelte.ts';
import type { BrowserHotSeatSession } from './hot-seat-session.ts';
import { liveHotSeatIncomingOffers, offseasonPrimaryActionOf } from './hot-seat-trade.ts';

const THUNDER: HotSeatTeam = {
  teamId: 'thunder' as FranchiseId,
  displayName: 'Oklahoma City Thunder',
  abbreviation: 'OKC',
  conference: 'west',
  gmPersonality: 'balanced',
};

const CELTICS: HotSeatTeam = {
  teamId: 'celtics' as FranchiseId,
  displayName: 'Boston Celtics',
  abbreviation: 'BOS',
  conference: 'east',
  gmPersonality: 'analytics-lab',
};

function player(
  playerId: string,
  displayName: string,
  teamId: string,
  overall: number,
): HotSeatPlayer {
  return {
    playerId: playerId as PlayerId,
    displayName,
    teamId: teamId as FranchiseId,
    age: 26,
    positions: { primary: 'SG', secondary: ['PG'], playable: ['PG', 'SG'] },
    contract: {
      salaryDollars: 10_000_000,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: '2012-13',
    },
    summaryRatings: {
      overallRating: overall,
      offenseRating: overall,
      defenseRating: overall,
    },
    potentialOverall: overall,
    isRookie: false,
  } as unknown as HotSeatPlayer;
}

function liveOffer(overrides: Partial<HotSeatIncomingTradeOffer> = {}): HotSeatIncomingTradeOffer {
  return {
    offerId: 'offer-1',
    seasonKey: '2012-13' as HotSeatIncomingTradeOffer['seasonKey'],
    partnerTeamId: 'celtics' as FranchiseId,
    partnerTeamName: 'Boston Celtics',
    proposal: {
      sides: [
        { teamId: 'thunder' as FranchiseId, playerIds: ['p1' as PlayerId], assetIds: [] },
        { teamId: 'celtics' as FranchiseId, playerIds: ['p2' as PlayerId], assetIds: [] },
      ],
    },
    reason: 'We need a guard who can close games.',
    status: 'pending',
    marketWindow: 'deadline-week',
    createdSlot: 10,
    expiresSlot: 20,
    resolvedSlot: null,
    edited: false,
    userNetGain: 2,
    partnerNetGain: -1,
    ...overrides,
  };
}

function makeRun(overrides: Record<string, unknown> = {}): HotSeatState {
  return {
    runId: 'run-1',
    revision: 3,
    seasonYear: 2012,
    seasonKey: '2012-13',
    phase: 'regular-season',
    status: 'active',
    userTeamId: 'thunder',
    header: {
      scenarioId: 'okc-2012',
      tradeDeadlineSlot: 52,
      clockYears: 4,
      startedSeasonYear: 2012,
    },
    history: [],
    teams: [THUNDER, CELTICS],
    players: [
      player('p1', 'Shai Gilgeous-Alexander', 'thunder', 93),
      player('p2', 'Jayson Tatum', 'celtics', 94),
    ],
    draftAssets: [],
    season: { completedRegularSlots: 12, health: {}, games: [], playerStats: [] },
    gmLedger: [],
    patienceEvents: [],
    frozenOutcome: null,
    offseason: null,
    incomingTradeOffers: [liveOffer()],
    ...overrides,
  } as unknown as HotSeatState;
}

function alertStubController(overrides: Record<string, unknown> = {}): HotSeatController {
  return {
    activeTab: 'home',
    frontOfficeSection: 'trade',
    openTradeOffers: () => undefined,
    ...overrides,
  } as unknown as HotSeatController;
}

describe('HotSeatLiveOfferAlert', () => {
  test('renders partner, reason, package, expiry, team color, and CTA outside the Trade Room', () => {
    const { body } = render(HotSeatLiveOfferAlert, {
      props: { controller: alertStubController(), run: makeRun() },
    });

    expect(body).toContain('Live rival offer');
    expect(body).toContain('Boston Celtics put a package on the table');
    expect(body).toContain('We need a guard who can close games.');
    expect(body).toContain('You send Shai Gilgeous-Alexander');
    expect(body).toContain('You receive Jayson Tatum');
    expect(body).toContain('Act within 8 games');
    expect(body).toContain('Expires after G20');
    expect(body).toContain('Review live offers');
    // Partner team color (Celtics green) drives the alert accent.
    expect(body).toContain('--live-primary:#007a33');
  });

  test('hides inside the Trade Room itself', () => {
    const { body } = render(HotSeatLiveOfferAlert, {
      props: {
        controller: alertStubController({ activeTab: 'office', frontOfficeSection: 'trade' }),
        run: makeRun(),
      },
    });

    expect(body).not.toContain('put a package on the table');
  });

  test('shows nothing for resolved offers or derived market pitches', () => {
    const resolved = render(HotSeatLiveOfferAlert, {
      props: {
        controller: alertStubController(),
        run: makeRun({ incomingTradeOffers: [liveOffer({ status: 'declined' })] }),
      },
    });
    expect(resolved.body).not.toContain('put a package on the table');

    // A derived trade-block pitch is not an inbox offer: even with one
    // present on the controller, an empty inbox renders no alert.
    const derivedOnly = render(HotSeatLiveOfferAlert, {
      props: {
        controller: alertStubController({
          tradeBlock: { incomingOffers: [liveOffer({ offerId: 'derived-1' })] },
        }),
        run: makeRun({ incomingTradeOffers: [] }),
      },
    });
    expect(derivedOnly.body).not.toContain('put a package on the table');
    expect(derivedOnly.body).not.toContain('We need a guard');
  });

  test('survives reload: a fresh controller over a persisted live offer alerts and routes once', async () => {
    const persisted = makeRun();
    const browserSession = {
      session: {
        loadActive: () => Promise.resolve({ state: persisted, record: null }),
        listScenarioRecords: () => Promise.resolve([]),
      },
      transport: {
        capSummary: () => Promise.reject(new Error('skip')),
        seatOutlook: () => Promise.reject(new Error('skip')),
        patienceBoard: () => Promise.reject(new Error('skip')),
        standings: () => Promise.reject(new Error('skip')),
      },
      dispose: () => undefined,
    } as unknown as BrowserHotSeatSession;

    const controller = new HotSeatController(browserSession);
    await controller.load();
    expect(controller.run).not.toBeNull();

    const { body } = render(HotSeatLiveOfferAlert, {
      props: { controller, run: controller.run as HotSeatState },
    });
    expect(body).toContain('Boston Celtics put a package on the table');

    // The CTA request is consumed exactly once per click.
    controller.openTradeOffers();
    expect(controller.activeTab).toBe('office');
    expect(controller.frontOfficeSection).toBe('trade');
    expect(controller.consumeTradeViewRequest()).toBe(true);
    expect(controller.consumeTradeViewRequest()).toBe(false);
    controller.openTradeOffers();
    expect(controller.consumeTradeViewRequest()).toBe(true);
    controller.dispose();
  });
});

describe('live-offer routing and badges', () => {
  test('Trade Room opens on the incoming view when a view request is pending', () => {
    const controller = {
      busy: false,
      tradeBlock: null,
      queryLoading: {},
      queryErrors: {},
      ensureTradeBlock: () => Promise.resolve(),
      consumePendingShopTarget: () => null,
      tradeViewRequest: 1,
    } as unknown as HotSeatController;

    const { body } = render(HotSeatTradeRoom, { props: { controller, run: makeRun() } });

    expect(body).toContain('The other line');
    expect(body).toContain('Live offers (1)');
    expect(body).toContain('Expires after G20');
    expect(body).not.toContain('Build the blockbuster');
  });

  test('Trade Room opens on the builder with no pending request', () => {
    const controller = {
      busy: false,
      tradeBlock: null,
      queryLoading: {},
      queryErrors: {},
      ensureTradeBlock: () => Promise.resolve(),
      consumePendingShopTarget: () => null,
      tradeViewRequest: 0,
    } as unknown as HotSeatController;

    const { body } = render(HotSeatTradeRoom, { props: { controller, run: makeRun() } });

    expect(body).toContain('Build the blockbuster');
    expect(body).toContain('Offers (1)');
  });

  test('shell header badges the Office tab with the live offer count', () => {
    const controller = {
      activeTab: 'home',
      seatOutlook: null,
      saveStatus: 'idle',
      simPreference: 'stepped',
      setTab: () => undefined,
      backToShelf: () => undefined,
      setWireOpen: () => undefined,
      setSimPreference: () => undefined,
      openFrozenReport: () => undefined,
    } as unknown as HotSeatController;

    const { body } = render(HotSeatShellHeader, { props: { controller, run: makeRun() } });
    expect(body).toMatch(/ui-tab-badge[^>]*>1<\/span>/);

    const quiet = render(HotSeatShellHeader, {
      props: { controller, run: makeRun({ incomingTradeOffers: [] }) },
    });
    expect(quiet.body).not.toMatch(/ui-tab-badge[^>]*>1<\/span>/);
  });
});

describe('held completed offseason', () => {
  test('review blocks advancing while live, then continues after the response', () => {
    const held = makeRun({
      phase: 'options-extensions-fa',
      offseason: { completed: true },
      incomingTradeOffers: [
        liveOffer({ marketWindow: 'offseason', expiresSlot: null, createdSlot: null }),
      ],
    });
    const heldLive = liveHotSeatIncomingOffers(held).length;
    expect(heldLive).toBe(1);
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: true,
        offseasonStarted: true,
        liveOfferCount: heldLive,
        inOffseasonView: true,
      }),
    ).toEqual({ kind: 'review-live-offers', count: 1 });

    const answered = makeRun({
      phase: 'options-extensions-fa',
      offseason: { completed: true },
      incomingTradeOffers: [
        liveOffer({
          marketWindow: 'offseason',
          expiresSlot: null,
          createdSlot: null,
          status: 'accepted',
        }),
      ],
    });
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: true,
        offseasonStarted: true,
        liveOfferCount: liveHotSeatIncomingOffers(answered).length,
        inOffseasonView: false,
      }),
    ).toEqual({ kind: 'continue-to-progression' });
  });

  test('unfinished offseason keeps its existing primary actions', () => {
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: false,
        offseasonStarted: true,
        liveOfferCount: 0,
        inOffseasonView: true,
      }),
    ).toEqual({ kind: 'auto-complete' });
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: false,
        offseasonStarted: false,
        liveOfferCount: 0,
        inOffseasonView: true,
      }),
    ).toEqual({ kind: 'start-offseason' });
    expect(
      offseasonPrimaryActionOf({
        offseasonCompleted: false,
        offseasonStarted: true,
        liveOfferCount: 0,
        inOffseasonView: false,
      }),
    ).toEqual({ kind: 'open-offseason' });
  });
});
