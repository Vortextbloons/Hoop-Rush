import { describe, expect, test } from 'bun:test';
import type {
  FranchiseId,
  HotSeatDraftAsset,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTeam,
  HotSeatTradeEvaluationView,
  PlayerId,
} from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import HotSeatTradeAssetPicker from './HotSeatTradeAssetPicker.svelte';
import HotSeatTradeOfferCard from './HotSeatTradeOfferCard.svelte';
import HotSeatTradePartnerPicker from './HotSeatTradePartnerPicker.svelte';
import HotSeatTradeReview from './HotSeatTradeReview.svelte';
import HotSeatTradeRoom from './HotSeatTradeRoom.svelte';
import HotSeatTradeTeamColumn from './HotSeatTradeTeamColumn.svelte';
import type { HotSeatController } from './hot-seat-controller.svelte.js';
import { formatMoneyForScenario } from './hot-seat-presentation.js';
import type { TradeAssetLine, TradeVerdict } from './hot-seat-trade.js';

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
  salaryDollars = 10_000_000,
): HotSeatPlayer {
  return {
    playerId: playerId as PlayerId,
    displayName,
    teamId: teamId as FranchiseId,
    age: 26,
    positions: { primary: 'SG', secondary: ['PG'], playable: ['PG', 'SG'] },
    contract: {
      salaryDollars,
      yearsRemaining: 2,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      signedSeasonKey: '2012-13',
    },
    summaryRatings: {
      overallRating: overall,
      offenseRating: Math.min(100, overall + 1),
      defenseRating: Math.max(0, overall - 3),
    },
    potentialOverall: overall,
    isRookie: false,
  } as unknown as HotSeatPlayer;
}

function pick(ownerTeamId: string, pickId = 'pick-2026-1'): HotSeatDraftAsset {
  return {
    pickId,
    ownerTeamId: ownerTeamId as FranchiseId,
    kind: 'pick',
    originalTeamId: 'celtics' as FranchiseId,
    round: 1,
    draftYear: 2026,
    protection: 'unprotected',
  };
}

const THRESHOLDS = {
  capLineDisplay: 140_000_000,
  firstApronDisplay: 178_000_000,
  secondApronDisplay: 207_000_000,
};

const SENT_LINES: readonly TradeAssetLine[] = [
  {
    kind: 'player',
    id: 'p1',
    playerId: 'p1',
    label: 'Shai Gilgeous-Alexander',
    meta: 'SG · 3y · $15M',
    overall: 93,
  },
  {
    kind: 'pick',
    id: 'pick-2026-1',
    label: '2026 1st (BKN)',
    meta: 'Draft pick · unprotected',
  },
];

const RECEIVED_LINES: readonly TradeAssetLine[] = [
  {
    kind: 'player',
    id: 'p2',
    playerId: 'p2',
    label: 'Jayson Tatum',
    meta: 'SF · 2y · $32M',
    overall: 94,
  },
];

function evaluationFixture(): HotSeatTradeEvaluationView {
  return {
    proposal: { sides: [] },
    legal: true,
    violations: [],
    user: {
      teamId: 'thunder' as FranchiseId,
      personality: 'balanced',
      incoming: { playerIds: [], assetIds: [] },
      outgoing: { playerIds: [], assetIds: [] },
      incomingValue: 30,
      outgoingValue: 26,
      netGain: 4,
      requiredNetGain: 0,
      threshold: 2,
      accepted: true,
      vetoes: [],
    },
    partner: {
      teamId: 'celtics' as FranchiseId,
      personality: 'analytics-lab',
      incoming: { playerIds: [], assetIds: [] },
      outgoing: { playerIds: [], assetIds: [] },
      incomingValue: 26,
      outgoingValue: 30,
      netGain: 3,
      requiredNetGain: 1.5,
      threshold: 2,
      accepted: true,
      vetoes: [],
    },
    others: [],
    partnerAccepted: true,
    acceptedByAll: true,
  };
}

describe('HotSeatTradeTeamColumn', () => {
  test('renders headline portrait, selected gold slots, pick slots, and salary impact', () => {
    const roster = [
      player('p1', 'Shai Gilgeous-Alexander', 'thunder', 93, 15_000_000),
      player('p2', 'Chet Holmgren', 'thunder', 86, 8_000_000),
    ];
    const assets = [pick('thunder')];
    const { body } = render(HotSeatTradeTeamColumn, {
      props: {
        side: 'user',
        team: THUNDER,
        seasonKey: '2012-13',
        scenarioId: 'okc-2012',
        roster,
        assets,
        selectedPlayerIds: ['p1'],
        selectedAssetIds: ['pick-2026-1'],
        currentPayrollSim: 23_000_000,
        projectedPayrollSim: 30_000_000,
        payrollDeltaSim: 7_000_000,
        abbrOf: (id: string) => (id === 'celtics' ? 'BOS' : id.toUpperCase()),
        onTogglePlayer: () => undefined,
        onToggleAsset: () => undefined,
      },
    });

    expect(body).toContain('Your franchise');
    expect(body).toContain('Oklahoma City Thunder');
    expect(body).toContain('Headline piece');
    expect(body).toContain('Shai Gilgeous-Alexander');
    expect(body).toContain('Chet Holmgren');
    expect(body).toContain('2026 1st (BOS)');
    expect(body).toContain('93');
    expect(body).toContain('Salary impact');
    expect(body).toContain(`+${formatMoneyForScenario(7_000_000, 'okc-2012')}`);
    expect(body.match(/aria-pressed="true"/g)?.length).toBe(2);
    expect(body.match(/aria-pressed="false"/g)?.length).toBe(1);
    expect(body).toContain('Add Chet Holmgren, SG, 86 overall');
    expect(body).toContain('Remove Shai Gilgeous-Alexander, SG, 93 overall');
  });

  test('marks a frozen second-apron pick in its slot', () => {
    const { body } = render(HotSeatTradeTeamColumn, {
      props: {
        side: 'user',
        team: THUNDER,
        seasonKey: '2012-13',
        scenarioId: 'okc-2012',
        roster: [player('p1', 'Shai Gilgeous-Alexander', 'thunder', 93, 15_000_000)],
        assets: [pick('thunder')],
        selectedPlayerIds: [],
        selectedAssetIds: [],
        currentPayrollSim: 15_000_000,
        projectedPayrollSim: 15_000_000,
        payrollDeltaSim: 0,
        abbrOf: (id: string) => (id === 'celtics' ? 'BOS' : id.toUpperCase()),
        frozenAssetIds: new Set(['pick-2026-1']),
        onTogglePlayer: () => undefined,
        onToggleAsset: () => undefined,
      },
    });

    expect(body).toContain('Frozen · 2nd apron penalty');
    expect(body).toContain('frozen by the second-apron penalty and cannot be traded');
  });

  test('renders partner GM identity and an empty pick cupboard message', () => {
    const roster = [player('p2', 'Jayson Tatum', 'celtics', 94, 32_000_000)];
    const { body } = render(HotSeatTradeTeamColumn, {
      props: {
        side: 'partner',
        team: CELTICS,
        seasonKey: '2012-13',
        scenarioId: 'okc-2012',
        roster,
        assets: [],
        selectedPlayerIds: [],
        selectedAssetIds: [],
        currentPayrollSim: 32_000_000,
        projectedPayrollSim: 32_000_000,
        payrollDeltaSim: 0,
        abbrOf: (id: string) => id.toUpperCase(),
        onTogglePlayer: () => undefined,
        onToggleAsset: () => undefined,
      },
    });

    expect(body).toContain('Trade partner');
    expect(body).toContain('Analytics GM');
    expect(body).toContain('Top target');
    expect(body).toContain('No owned draft picks or swaps in the cupboard.');
    expect(body).toContain('0 selected');
  });
});

describe('HotSeatTradeOfferCard', () => {
  test('renders two-sided package details, value, quote, and actions', () => {
    const { body } = render(HotSeatTradeOfferCard, {
      props: {
        partner: CELTICS,
        seasonKey: '2012-13',
        sent: SENT_LINES,
        received: RECEIVED_LINES,
        reason: 'We need a guard who can close games.',
        partnerPersonality: 'analytics-lab',
        valueDelta: 4.2,
        variant: 'shop',
        best: true,
        acceptDisabled: false,
        onEdit: () => undefined,
        onAccept: () => undefined,
      },
    });

    expect(body).toContain('Shop offer');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('Best offer');
    expect(body).toContain('Value +4.2');
    expect(body).toContain('You send');
    expect(body).toContain('You receive');
    expect(body).toContain('Shai Gilgeous-Alexander');
    expect(body).toContain('2026 1st (BKN)');
    expect(body).toContain('Jayson Tatum');
    expect(body).toContain('We need a guard who can close games.');
    expect(body).toContain('Edit in builder');
    expect(body).toContain('Accept deal');
  });

  test('disables accepting when the trade window is locked and labels incoming offers', () => {
    const { body } = render(HotSeatTradeOfferCard, {
      props: {
        partner: null,
        seasonKey: '2012-13',
        sent: [],
        received: RECEIVED_LINES,
        reason: 'Take this package.',
        partnerPersonality: 'win-now-desperate',
        valueDelta: -1.5,
        variant: 'incoming',
        acceptDisabled: true,
        acceptTitle: 'Trade deadline passed',
        onEdit: () => undefined,
        onAccept: () => undefined,
      },
    });

    expect(body).toContain('Incoming rival offer');
    expect(body).toContain('Rival front office');
    expect(body).toContain('Value -1.5');
    expect(body).toContain('No outgoing pieces');
    expect(body).toContain('Trade deadline passed');
    const acceptIndex = body.indexOf('Accept deal');
    expect(acceptIndex).toBeGreaterThan(0);
    expect(body.slice(Math.max(0, acceptIndex - 320), acceptIndex)).toContain('disabled');
  });
});

describe('HotSeatTradeReview', () => {
  function renderReview(
    overrides: {
      verdict?: TradeVerdict;
      evaluation?: HotSeatTradeEvaluationView | null;
      evalBusy?: boolean;
      evalError?: string | null;
      busy?: boolean;
    } = {},
  ) {
    const evaluation =
      overrides.evaluation === undefined ? evaluationFixture() : overrides.evaluation;
    return render(HotSeatTradeReview, {
      props: {
        evaluation,
        verdict:
          overrides.verdict ??
          ({
            tone: 'approved',
            label: 'Both sides approve',
            detail: 'The package is legal and accepted.',
            canExecute: true,
          } satisfies TradeVerdict),
        evalBusy: overrides.evalBusy ?? false,
        evalError: overrides.evalError ?? null,
        busy: overrides.busy ?? false,
        scenarioId: 'okc-2012',
        payrollSim: 120_000_000,
        projectedPayrollSim: 128_000_000,
        payrollDeltaSim: 8_000_000,
        thresholds: THRESHOLDS,
        onRetry: () => undefined,
        onExecute: () => undefined,
      },
    });
  }

  test('renders approved verdict, ledger, evaluation cards, and ready execute state', () => {
    const { body } = renderReview();

    expect(body).toContain('League review');
    expect(body).toContain('Both sides approve');
    expect(body).toContain('data-ready="true"');
    expect(body).toContain('Execute trade');
    expect(body).toContain('Your side');
    expect(body).toContain('Partner · Analytics');
    expect(body).toContain('+4.0');
    expect(body).toContain('Needs 1.5');
    expect(body).toContain('Existing CBA &amp; rival rules');
  });

  test('renders illegal violations, error retry, and non-ready verdict states', () => {
    const illegal = renderReview({
      verdict: {
        tone: 'illegal',
        label: 'Trade is illegal',
        detail: 'Fix the rule violations below.',
        canExecute: false,
      },
      evaluation: {
        ...evaluationFixture(),
        legal: false,
        partnerAccepted: false,
        acceptedByAll: false,
        violations: [
          {
            code: 'salary-match',
            teamId: 'thunder' as FranchiseId,
            message: 'Incoming salary exceeds the allowable return.',
          },
        ],
      },
    });
    expect(illegal.body).toContain('Trade is illegal');
    expect(illegal.body).toContain('Incoming salary exceeds the allowable return.');
    expect(illegal.body).toContain('data-ready="false"');
    const illegalExecute = illegal.body.indexOf('Execute trade');
    expect(illegal.body.slice(Math.max(0, illegalExecute - 360), illegalExecute)).toContain(
      'disabled',
    );

    const failed = renderReview({
      verdict: {
        tone: 'error',
        label: 'Review failed',
        detail: 'Retry the evaluation.',
        canExecute: false,
      },
      evaluation: null,
      evalError: 'worker timed out',
    });
    expect(failed.body).toContain('Evaluation failed');
    expect(failed.body).toContain('worker timed out');
    expect(failed.body).toContain('Retry review');
  });
});

describe('HotSeatTradeRoom', () => {
  test('opens on the prominent two-sided builder with empty ledger guidance', () => {
    const run = {
      runId: 'run-1',
      revision: 0,
      seasonYear: 2012,
      seasonKey: '2012-13',
      phase: 'regular-season',
      userTeamId: 'thunder',
      header: {
        scenarioId: 'okc-2012',
        tradeDeadlineSlot: 52,
      },
      teams: [THUNDER, CELTICS],
      players: [
        player('p1', 'Shai Gilgeous-Alexander', 'thunder', 93, 15_000_000),
        player('p2', 'Jayson Tatum', 'celtics', 94, 32_000_000),
      ],
      draftAssets: [pick('thunder')],
      season: { completedRegularSlots: 12 },
    } as unknown as HotSeatState;
    const controller = {
      busy: false,
      tradeBlock: null,
      queryLoading: {},
      queryErrors: {},
      ensureTradeBlock: () => Promise.resolve(),
    } as unknown as HotSeatController;

    const { body } = render(HotSeatTradeRoom, { props: { controller, run } });

    expect(body).toContain('Trade war room');
    expect(body).toContain('Builder');
    expect(body).toContain('Shop');
    expect(body).toContain('Offers (0)');
    expect(body).toContain('Build the blockbuster');
    expect(body).toContain('Oklahoma City Thunder');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('Trade partner');
    expect(body).toContain('Trade with Boston Celtics, Analytics GM');
    expect(body).toContain('Build a two-sided deal');
    expect(body).toContain('League review');
    expect(body).toContain('Execute trade');
    expect(body).not.toContain('Put a piece on the block');
  });
});

describe('HotSeatTradeAssetPicker', () => {
  const baseProps = {
    players: [
      player('p1', 'Shai Gilgeous-Alexander', 'thunder', 93, 15_000_000),
      player('p2', 'Chet Holmgren', 'thunder', 86, 8_000_000),
    ],
    assets: [pick('thunder')],
    scenarioId: 'okc-2012',
    team: THUNDER,
    teamColors: { primary: '#007ac1', secondary: '#ef3b24' },
    abbrOf: (id: string) => (id === 'celtics' ? 'BOS' : id.toUpperCase()),
    busy: false,
    disabled: false,
    disabledReason: null,
    onChangeKind: () => undefined,
    onSelectPlayer: () => undefined,
    onSelectAsset: () => undefined,
    onShop: () => undefined,
  };

  test('renders headshot player cards and the selected target spotlight', () => {
    const { body } = render(HotSeatTradeAssetPicker, {
      props: {
        ...baseProps,
        kind: 'player',
        selectedPlayerId: 'p1',
        selectedAssetId: '',
      },
    });

    expect(body).toContain('Search players');
    expect(body).toContain('2 of 2 players');
    expect(body).toContain('Select Shai Gilgeous-Alexander, SG, 93 overall');
    expect(body).toContain('Chet Holmgren');
    expect(body).toMatch(/class="shop-player-card[^"]*"[^>]*data-selected="true"/);
    expect(body).toContain('Selected target');
    expect(body).toContain('Salary');
    expect(body).toContain('Offense');
    expect(body).toContain('Defense');
    expect(body).toContain('Shop target');
  });

  test('renders draft pick cards and pick target spotlight', () => {
    const { body } = render(HotSeatTradeAssetPicker, {
      props: {
        ...baseProps,
        kind: 'draft-asset',
        selectedPlayerId: '',
        selectedAssetId: 'pick-2026-1',
      },
    });

    expect(body).toContain('Search draft picks');
    expect(body).toContain('1 of 1 pick');
    expect(body).toContain('2026 1st (BOS)');
    expect(body).toContain('Draft pick');
    expect(body).toContain('unprotected');
    expect(body).toContain('Selected target');
    expect(body).toContain('Shop target');
  });
});

describe('HotSeatTradePartnerPicker', () => {
  test('renders team logo tiles with GM personality and selected state', () => {
    const { body } = render(HotSeatTradePartnerPicker, {
      props: {
        teams: [CELTICS, THUNDER],
        selectedTeamId: 'celtics',
        seasonKey: '2012-13',
        onSelect: () => undefined,
      },
    });

    expect(body).toContain('Boston Celtics');
    expect(body).toContain('Analytics GM');
    expect(body).toContain('Oklahoma City Thunder');
    expect(body).toContain('Balanced GM');
    expect(body).toContain('Trade with Boston Celtics, Analytics GM');
    expect(body.match(/aria-pressed="true"/g)?.length).toBe(1);
  });
});
