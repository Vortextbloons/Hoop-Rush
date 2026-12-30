import { describe, expect, test } from 'bun:test';
import type {
  FranchiseId,
  HotSeatDraftAsset,
  HotSeatPlayer,
  HotSeatTradeEvaluationView,
  PlayerId,
  TradeProposal,
  TradeSide,
} from '@hoop-rush/data-contracts';
import { formatMoneyForScenario } from './hot-seat-presentation.js';
import {
  availableTradeSelection,
  buildTradeSideLines,
  draftAssetTradePieceOf,
  draftNightPiecesForTeam,
  draftTradeVerdictOf,
  filterTradePieces,
  formatSignedTradeMoney,
  formatSignedValue,
  headlineAssetFor,
  offerValueDelta,
  packageCountLabel,
  playerTradePieceOf,
  sortOffersByValue,
  sumTradeSalaries,
  toggleTradePieceId,
  tradeProposalLines,
  tradeSalaryImpact,
  tradeSelectionLines,
  tradeVerdictOf,
  type TradeVerdictInput,
} from './hot-seat-trade.js';

function player(
  playerId: string,
  displayName: string,
  overall: number,
  salaryDollars = 10_000_000,
): HotSeatPlayer {
  return {
    playerId: playerId as PlayerId,
    displayName,
    teamId: 'thunder' as FranchiseId,
    positions: { primary: 'SG', secondary: ['PG'], playable: ['PG', 'SG'] },
    contract: { salaryDollars, yearsRemaining: 2 },
    summaryRatings: { overallRating: overall },
  } as unknown as HotSeatPlayer;
}

function pickAsset(
  pickId: string,
  draftYear = 2026,
  protection: HotSeatDraftAsset['protection'] = 'unprotected',
  kind: 'pick' | 'swap' = 'pick',
): HotSeatDraftAsset {
  return {
    pickId,
    ownerTeamId: 'thunder',
    round: 1,
    draftYear,
    protection,
    kind,
    ...(kind === 'swap' ? { counterpartyTeamId: 'celtics' } : { originalTeamId: 'celtics' }),
  } as HotSeatDraftAsset;
}

function evaluation(
  overrides: Partial<HotSeatTradeEvaluationView> = {},
): HotSeatTradeEvaluationView {
  return {
    proposal: { sides: [] },
    legal: true,
    violations: [],
    user: null,
    partner: null,
    others: [],
    partnerAccepted: true,
    acceptedByAll: true,
    ...overrides,
  };
}

function verdictInput(overrides: Partial<TradeVerdictInput> = {}): TradeVerdictInput {
  return {
    hasUserSide: true,
    hasPartnerSide: true,
    deadlineOpen: true,
    evalBusy: false,
    evalError: null,
    evaluation: evaluation(),
    busy: false,
    ...overrides,
  };
}

describe('hot-seat trade helpers', () => {
  test('salary impact projects both sides from outgoing and incoming player salary', () => {
    expect(tradeSalaryImpact(100, 30, 12)).toEqual({
      currentSim: 100,
      projectedSim: 82,
      deltaSim: -18,
    });
    expect(tradeSalaryImpact(10, 10, 30)).toEqual({
      currentSim: 10,
      projectedSim: 30,
      deltaSim: 20,
    });
  });

  test('signed trade money distinguishes gains, losses, and zero', () => {
    const gain = formatSignedTradeMoney(5_000_000, 'okc-2012');
    const loss = formatSignedTradeMoney(-5_000_000, 'okc-2012');
    const zero = formatSignedTradeMoney(0, 'okc-2012');

    expect(gain.startsWith('+')).toBe(true);
    expect(gain).not.toContain('++');
    expect(loss.startsWith('-')).toBe(true);
    expect(zero).toBe(formatMoneyForScenario(0, 'okc-2012'));
    expect(packageCountLabel(2, 1)).toBe('2 players · 1 pick');
    expect(packageCountLabel(1, 0)).toBe('1 player · 0 picks');
  });

  test('side lines resolve real players and picks in order with graceful fallbacks', () => {
    const players = new Map<PlayerId, HotSeatPlayer>([
      ['p1' as PlayerId, player('p1', 'Shai Gilgeous-Alexander', 93, 15_000_000)],
    ]);
    const assets = new Map<string, HotSeatDraftAsset>([
      ['a1', pickAsset('a1', 2026, 'top-3')],
      ['a2', pickAsset('a2', 2027, 'lottery', 'swap')],
    ]);
    const side: TradeSide = {
      teamId: 'thunder' as FranchiseId,
      playerIds: ['p1' as PlayerId, 'missing-player' as PlayerId],
      assetIds: ['a1', 'a2', 'missing-pick'],
    };

    const lines = buildTradeSideLines(side, players, assets, (id) => id.toUpperCase(), 'okc-2012');

    expect(lines.map((line) => line.id)).toEqual([
      'p1',
      'missing-player',
      'a1',
      'a2',
      'missing-pick',
    ]);
    expect(lines[0]).toMatchObject({
      kind: 'player',
      playerId: 'p1',
      label: 'Shai Gilgeous-Alexander',
      overall: 93,
    });
    expect(lines[0]?.meta).toContain(formatMoneyForScenario(15_000_000, 'okc-2012'));
    expect(lines[1]).toMatchObject({
      kind: 'player',
      playerId: null,
      label: 'missing-player',
      overall: null,
    });
    expect(lines[2]).toMatchObject({
      kind: 'pick',
      label: '2026 1st (CELTICS)',
    });
    expect(lines[2]?.meta).toBe('Draft pick · top-3');
    expect(lines[3]?.label).toBe('2027 1st swap vs CELTICS');
    expect(lines[3]?.meta).toBe('Pick swap · lottery');
    expect(lines[4]?.meta).toBe('Draft asset details unavailable');
  });

  test('proposal lines split the user side from the incoming side', () => {
    const players = new Map<PlayerId, HotSeatPlayer>([
      ['p1' as PlayerId, player('p1', 'Jalen Williams', 86)],
      ['p2' as PlayerId, player('p2', 'Jaylen Brown', 90)],
    ]);
    const assets = new Map<string, HotSeatDraftAsset>([['a1', pickAsset('a1')]]);
    const proposal: TradeProposal = {
      sides: [
        {
          teamId: 'thunder' as FranchiseId,
          playerIds: ['p1' as PlayerId],
          assetIds: ['a1'],
        },
        { teamId: 'celtics' as FranchiseId, playerIds: ['p2' as PlayerId], assetIds: [] },
      ],
    };

    const lines = tradeProposalLines(
      proposal,
      'thunder',
      players,
      assets,
      (id) => id.toUpperCase(),
      'okc-2012',
    );

    expect(lines.sent.map((line) => line.label)).toEqual(['Jalen Williams', '2026 1st (CELTICS)']);
    expect(lines.received.map((line) => line.label)).toEqual(['Jaylen Brown']);
    expect(lines.receivedFromTeamId).toBe('celtics');
  });

  test('three-team lines receive from the predecessor in the cycle', () => {
    const players = new Map<PlayerId, HotSeatPlayer>([
      ['p1' as PlayerId, player('p1', 'Alpha Wing', 84)],
      ['p2' as PlayerId, player('p2', 'Beta Wing', 83)],
      ['p3' as PlayerId, player('p3', 'Gamma Wing', 82)],
    ]);
    const assets = new Map<string, HotSeatDraftAsset>();
    const proposal: TradeProposal = {
      sides: [
        { teamId: 'thunder' as FranchiseId, playerIds: ['p1' as PlayerId], assetIds: [] },
        { teamId: 'celtics' as FranchiseId, playerIds: ['p2' as PlayerId], assetIds: [] },
        { teamId: 'lakers' as FranchiseId, playerIds: ['p3' as PlayerId], assetIds: [] },
      ],
    };
    const lines = tradeProposalLines(
      proposal,
      'thunder',
      players,
      assets,
      (id) => id.toUpperCase(),
      'okc-2012',
    );
    expect(lines.sent.map((line) => line.label)).toEqual(['Alpha Wing']);
    expect(lines.received.map((line) => line.label)).toEqual(['Gamma Wing']);
    expect(lines.receivedFromTeamId).toBe('lakers');
  });

  test('headline asset prefers selected players, then selected picks, then best available', () => {
    const roster = [player('p1', 'Chet Holmgren', 86), player('p2', 'Shai Gilgeous-Alexander', 93)];
    const assets = [pickAsset('a1', 2026), pickAsset('a2', 2027)];

    expect(headlineAssetFor(roster, ['p1'], assets, ['a2'])).toMatchObject({
      kind: 'player',
      selected: true,
      player: { playerId: 'p1' },
    });
    expect(headlineAssetFor(roster, [], assets, ['a2'])).toMatchObject({
      kind: 'pick',
      selected: true,
      asset: { pickId: 'a2' },
    });
    expect(headlineAssetFor(roster, [], assets, [])).toMatchObject({
      kind: 'player',
      selected: false,
      player: { playerId: 'p2' },
    });
    expect(headlineAssetFor([], [], assets, [])).toMatchObject({
      kind: 'pick',
      selected: false,
      asset: { pickId: 'a1' },
    });
    expect(headlineAssetFor([], [], [], [])).toBeNull();
    expect(offerValueDelta({ returnValueToShopTeam: 12.5, outgoingValueFromShopTeam: 9.25 })).toBe(
      3.25,
    );
  });

  test('offers sort by value delta without mutating the source list', () => {
    const offers = [
      { id: 'low', returnValueToShopTeam: 10, outgoingValueFromShopTeam: 12 },
      { id: 'best', returnValueToShopTeam: 20, outgoingValueFromShopTeam: 14 },
      { id: 'even', returnValueToShopTeam: 15, outgoingValueFromShopTeam: 15 },
    ];
    expect(sortOffersByValue(offers).map((offer) => offer.id)).toEqual(['best', 'even', 'low']);
    expect(offers.map((offer) => offer.id)).toEqual(['low', 'best', 'even']);
  });

  test('verdict covers incomplete, pending, illegal, declined, locked, error, and approved states', () => {
    expect(tradeVerdictOf(verdictInput({ hasUserSide: false, hasPartnerSide: false })).tone).toBe(
      'empty',
    );
    expect(tradeVerdictOf(verdictInput({ hasPartnerSide: false })).tone).toBe('incomplete');
    expect(tradeVerdictOf(verdictInput({ evaluation: null })).tone).toBe('pending');
    expect(tradeVerdictOf(verdictInput({ evalBusy: true })).tone).toBe('pending');
    expect(tradeVerdictOf(verdictInput({ evalError: 'worker failed' }))).toMatchObject({
      tone: 'error',
      canExecute: false,
    });
    expect(tradeVerdictOf(verdictInput({ evaluation: evaluation({ legal: false }) })).tone).toBe(
      'illegal',
    );
    expect(
      tradeVerdictOf(verdictInput({ evaluation: evaluation({ partnerAccepted: false }) })).tone,
    ).toBe('declined');
    expect(
      tradeVerdictOf(verdictInput({ evaluation: evaluation({ acceptedByAll: false }) })).tone,
    ).toBe('declined');
    expect(tradeVerdictOf(verdictInput({ deadlineOpen: false }))).toMatchObject({
      tone: 'locked',
      canExecute: false,
    });
    expect(tradeVerdictOf(verdictInput()).canExecute).toBe(true);
    expect(tradeVerdictOf(verdictInput({ busy: true })).canExecute).toBe(false);
  });

  test('toggle, salary sums, and signed values are shared by both builders', () => {
    expect(toggleTradePieceId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleTradePieceId(['a', 'b'], 'a')).toEqual(['b']);
    const salaries = new Map([
      ['p1', 12],
      ['p2', 8],
    ]);
    expect(sumTradeSalaries(['p1', 'missing', 'p2'], (id) => salaries.get(id))).toBe(20);
    expect(formatSignedValue(3.25)).toBe('+3.3');
    expect(formatSignedValue(-1.5)).toBe('-1.5');
    expect(formatSignedValue(0)).toBe('+0.0');
  });

  test('piece options map players and picks into the shared row model', () => {
    const p = player('p1', 'Chet Holmgren', 87.4, 9_000_000);
    const piece = playerTradePieceOf(p, 'okc-2012', ['available']);
    expect(piece).toMatchObject({
      id: 'p1',
      kind: 'player',
      group: 'player',
      label: 'Chet Holmgren',
      overall: 87,
      playerId: 'p1',
      locked: false,
      tags: ['available'],
      salaryDollars: 9_000_000,
    });
    expect(piece.meta).toContain('SG');

    const pick = draftAssetTradePieceOf(pickAsset('a2', 2027, 'lottery', 'swap'), () => 'BOS', {
      frozen: true,
    });
    expect(pick).toMatchObject({
      kind: 'swap',
      label: '2027 1st swap vs BOS',
      frozen: true,
      trailingLabel: 'vs BOS',
    });
  });

  test('draft-night pieces order live, future, locked swaps, then locked and free players', () => {
    const lockedPlayer = {
      ...player('p9', 'No Clause', 80),
      contract: { salaryDollars: 5_000_000, yearsRemaining: 3, noTradeClause: true },
    } as unknown as HotSeatPlayer;
    const pieces = draftNightPiecesForTeam({
      teamId: 'thunder',
      draftYear: 2026,
      remainingSlots: [
        {
          pickId: 'live-1',
          pickNumber: 7,
          round: 1,
          teamId: 'thunder',
          originalTeamId: 'thunder',
        },
        {
          pickId: 'live-2',
          pickNumber: 21,
          round: 1,
          teamId: 'celtics',
          originalTeamId: 'thunder',
        },
      ],
      draftAssets: [
        pickAsset('future-1', 2028),
        pickAsset('swap-1', 2027, 'unprotected', 'swap'),
        pickAsset('past-1', 2025),
      ],
      players: [player('p1', 'Alpha', 90), lockedPlayer],
      abbrOf: (id) => id.toUpperCase(),
      scenarioId: 'okc-2012',
    });

    expect(pieces.map((piece) => piece.id)).toEqual(['live-1', 'future-1', 'swap-1', 'p1', 'p9']);
    expect(pieces[0]).toMatchObject({ kind: 'live-pick', label: '#7 live pick' });
    expect(pieces[2]).toMatchObject({ kind: 'swap', locked: true, lockLabel: 'Swap locked' });
    expect(pieces[4]).toMatchObject({ locked: true, lockLabel: 'No-trade' });
    expect(filterTradePieces(pieces, 'swap').map((piece) => piece.id)).toEqual(['swap-1']);
    expect(filterTradePieces(pieces, '  ')).toHaveLength(5);
  });

  test('selection lines and availability prune stale draft-night picks', () => {
    const pieces = draftNightPiecesForTeam({
      teamId: 'thunder',
      draftYear: 2026,
      remainingSlots: [],
      draftAssets: [pickAsset('future-1', 2028)],
      players: [player('p1', 'Alpha Wing', 88, 11_000_000)],
      abbrOf: (id) => id.toUpperCase(),
      scenarioId: 'okc-2012',
    });
    expect(
      tradeSelectionLines(pieces, ['future-1', 'p1', 'gone']).map((line) => line.label),
    ).toEqual(['2028 1st (CELTICS)', 'Alpha Wing']);
    expect(availableTradeSelection(pieces, ['p1', 'gone'], ['future-1', 'gone-2'])).toEqual({
      playerIds: ['p1' as PlayerId],
      assetIds: ['future-1'],
    });
  });

  test('draft verdict shares tones with the regular room and preserves offer gating', () => {
    const base = {
      hasUserSide: true,
      hasPartnerSide: true,
      busy: false,
      previewBusy: false,
      previewCurrent: false,
      preview: null,
    };
    expect(draftTradeVerdictOf({ ...base, hasUserSide: false, hasPartnerSide: false }).tone).toBe(
      'empty',
    );
    expect(draftTradeVerdictOf({ ...base, hasPartnerSide: false }).tone).toBe('incomplete');
    expect(draftTradeVerdictOf({ ...base, previewBusy: true }).tone).toBe('pending');
    expect(
      draftTradeVerdictOf({
        ...base,
        previewCurrent: true,
        preview: { executable: true, reasons: [] },
      }),
    ).toMatchObject({ tone: 'approved', canExecute: true });
    expect(
      draftTradeVerdictOf({
        ...base,
        previewCurrent: true,
        preview: { executable: false, reasons: ['Nope', 'Also nope'] },
      }),
    ).toMatchObject({ tone: 'declined', detail: 'Nope', canExecute: false });
    // No preview yet: the engine still prices on dispatch.
    expect(draftTradeVerdictOf(base).canExecute).toBe(true);
    expect(draftTradeVerdictOf({ ...base, busy: true }).canExecute).toBe(false);
  });
});
