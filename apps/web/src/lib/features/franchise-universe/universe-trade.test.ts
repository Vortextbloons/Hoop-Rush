import { describe, expect, test } from 'bun:test';
import type {
  FranchiseId,
  HotSeatDraftAsset,
  HotSeatDraftBoardEntry,
  HotSeatPlayer,
  HotSeatTeamTradeEvaluationView,
  HotSeatTradeEvaluationView,
  PlayerId,
  TradeProposal,
  TradeSide,
} from '@hoop-rush/data-contracts';
import { formatMoneyForScenario } from './universe-presentation.js';
import {
  availableTradeSelection,
  buildTradeSideLines,
  draftAssetTradePieceOf,
  draftNightPiecesForTeam,
  draftPickMarketOf,
  draftProspectTargetsAtPosition,
  draftTradeVerdictOf,
  filterDraftTradePieces,
  filterTradePieces,
  formatSignedTradeMoney,
  formatSignedValue,
  headlineAssetFor,
  offerValueDelta,
  packageCountLabel,
  playerTradePieceOf,
  sortAndFilterRosterPlayers,
  sortOffersByValue,
  sumTradeSalaries,
  teamRecordLabelOf,
  teamRecordsMapOf,
  toggleTradePieceId,
  tradeCapLinesOf,
  tradeEvaluationBlockersOf,
  tradeMarketPulseOf,
  tradePartnerClosenessOf,
  tradeProposalLines,
  tradeSalaryImpact,
  tradeSelectionLines,
  tradeVerdictOf,
  type TradeVerdictInput,
} from './universe-trade.js';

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

function teamEval(
  overrides: Partial<HotSeatTeamTradeEvaluationView> = {},
): HotSeatTeamTradeEvaluationView {
  return {
    teamId: 'celtics' as FranchiseId,
    personality: 'balanced',
    incoming: { playerIds: [], assetIds: [] },
    outgoing: { playerIds: [], assetIds: [] },
    incomingValue: 0,
    outgoingValue: 0,
    netGain: 0,
    requiredNetGain: 0,
    threshold: 1,
    accepted: false,
    vetoes: [],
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
      round: 1,
      draftYear: 2026,
      pickKind: 'pick',
    });
    expect(lines[2]?.meta).toBe('Draft pick · top-3');
    expect(lines[3]?.label).toBe('2027 1st swap vs CELTICS');
    expect(lines[3]).toMatchObject({ pickKind: 'swap', round: 1, draftYear: 2027 });
    expect(lines[3]?.meta).toBe('Pick swap · lottery');
    expect(lines[4]?.meta).toBe('Draft asset details unavailable');
  });

  test('side lines carry builder assets when pricing context is provided', () => {
    const star = {
      ...player('p1', 'Brook Lopez', 92, 31_300_000),
      age: 36,
      contract: {
        salaryDollars: 31_300_000,
        yearsRemaining: 1,
        optionType: 'player',
        noTradeClause: true,
      },
    } as unknown as HotSeatPlayer;
    const players = new Map<PlayerId, HotSeatPlayer>([['p1' as PlayerId, star]]);
    const assets = new Map<string, HotSeatDraftAsset>([['a1', pickAsset('a1')]]);
    const side: TradeSide = {
      teamId: 'thunder' as FranchiseId,
      playerIds: ['p1' as PlayerId],
      assetIds: ['a1'],
    };

    const lines = buildTradeSideLines(side, players, assets, (id) => id.toUpperCase(), 'okc-2012', {
      valueByPlayerId: new Map([['p1', 34.4]]),
      valueByAssetId: new Map([['a1', 12.6]]),
      statLineByPlayerId: new Map([['p1', '18.2 / 7.1 / 1.9']]),
    });

    expect(lines[0]).toMatchObject({
      kind: 'player',
      overall: 92,
      valueLabel: 'Val 34',
      statLine: '18.2 / 7.1 / 1.9',
      locked: true,
      lockLabel: 'No-trade',
    });
    expect(lines[0]?.meta).toContain('Age 36');
    if (lines[0]?.kind === 'player') {
      expect(lines[0].tags).toEqual(expect.arrayContaining(['expiring', 'player-opt']));
    }
    expect(lines[1]).toMatchObject({ kind: 'pick', valueLabel: 'Val 13' });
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

  test('pick market surfaces rival live and future picks for targeting, excluding user and frozen picks', () => {
    const rivalFuture = {
      ...pickAsset('future-celtics', 2028),
      ownerTeamId: 'celtics',
    } as HotSeatDraftAsset;
    const frozenRival = {
      ...pickAsset('future-frozen', 2028),
      ownerTeamId: 'lakers',
    } as HotSeatDraftAsset;
    const swap = {
      ...pickAsset('future-swap', 2028, 'unprotected', 'swap'),
      ownerTeamId: 'celtics',
    } as HotSeatDraftAsset;
    const market = draftPickMarketOf({
      userId: 'thunder',
      draftYear: 2026,
      remainingSlots: [
        { pickId: 'live-1', pickNumber: 1, round: 1, teamId: 'thunder', originalTeamId: 'thunder' },
        {
          pickId: 'live-4',
          pickNumber: 4,
          round: 1,
          teamId: 'lakers',
          originalTeamId: 'celtics',
        },
        { pickId: 'live-2', pickNumber: 2, round: 1, teamId: 'celtics', originalTeamId: 'celtics' },
      ],
      draftAssets: [rivalFuture, frozenRival, swap],
      frozenAssetIds: new Set(['future-frozen']),
    });

    expect(market.live.map((entry) => [entry.id, entry.pickNumber])).toEqual([
      ['live-2', 2],
      ['live-4', 4],
    ]);
    expect(market.live[1]).toMatchObject({ originalTeamId: 'celtics', teamId: 'lakers' });
    expect(market.future.map((entry) => entry.id)).toEqual(['future-celtics']);
  });

  test('draft-night quick filters isolate picks or one position on both sides', () => {
    const pieces = draftNightPiecesForTeam({
      teamId: 'thunder',
      draftYear: 2026,
      remainingSlots: [
        { pickId: 'live-1', pickNumber: 7, round: 1, teamId: 'thunder', originalTeamId: 'thunder' },
      ],
      draftAssets: [pickAsset('future-1', 2028)],
      players: [player('p1', 'Alpha Guard', 88), player('p2', 'Beta Guard', 84)],
      abbrOf: (id) => id.toUpperCase(),
      scenarioId: 'okc-2012',
    });
    expect(filterDraftTradePieces(pieces, 'picks').map((piece) => piece.id)).toEqual([
      'live-1',
      'future-1',
    ]);
    expect(filterDraftTradePieces(pieces, 'SG').map((piece) => piece.id)).toEqual(['p1', 'p2']);
    expect(filterDraftTradePieces(pieces, 'C')).toEqual([]);
    expect(filterDraftTradePieces(pieces, 'all')).toHaveLength(4);
  });

  test('draft-lens prospect targets filter by position and stay in big-board order', () => {
    const entries = [
      {
        scouted: {
          prospectId: 'g1',
          primaryPosition: 'PG',
          scoutedOverall: 82,
          ceilingOverall: 90,
        },
        drafted: false,
      },
      {
        scouted: { prospectId: 'c1', primaryPosition: 'C', scoutedOverall: 86, ceilingOverall: 91 },
        drafted: false,
      },
      {
        scouted: {
          prospectId: 'g2',
          primaryPosition: 'PG',
          scoutedOverall: 79,
          ceilingOverall: 88,
        },
        drafted: false,
      },
      {
        scouted: {
          prospectId: 'g3',
          primaryPosition: 'PG',
          scoutedOverall: 84,
          ceilingOverall: 86,
        },
        drafted: true,
      },
    ] as unknown as HotSeatDraftBoardEntry[];
    expect(
      draftProspectTargetsAtPosition(entries, 'PG', 3).map((entry) => entry.scouted.prospectId),
    ).toEqual(['g1', 'g2']);
    expect(
      draftProspectTargetsAtPosition(entries, 'all', 2).map((entry) => entry.scouted.prospectId),
    ).toEqual(['c1', 'g1']);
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

  test('playerTradePieceOf locks no-trade clauses and attaches contract tags', () => {
    const ntc = {
      ...player('p-ntc', 'Locked Star', 92, 30_000_000),
      age: 29,
      contract: {
        salaryDollars: 30_000_000,
        yearsRemaining: 1,
        optionType: 'player',
        noTradeClause: true,
      },
      isRookie: false,
    } as unknown as HotSeatPlayer;
    const piece = playerTradePieceOf(ntc, 'okc-2012', [], null, {
      includeContractTags: true,
      statLine: '26.1 / 6.2 / 5.4 PPG/RPG/APG',
      valueLabel: 'Val 42',
    });
    expect(piece.locked).toBe(true);
    expect(piece.lockLabel).toBe('No-trade');
    expect(piece.tags).toContain('expiring');
    expect(piece.tags).toContain('player-opt');
    expect(piece.statLine).toBe('26.1 / 6.2 / 5.4 PPG/RPG/APG');
    expect(piece.valueLabel).toBe('Val 42');
  });

  test('sortAndFilterRosterPlayers filters by name/position and sorts by value, salary, and age', () => {
    const a = { ...player('pa', 'Young Guard', 80, 5_000_000), age: 21 } as HotSeatPlayer;
    const b = { ...player('pb', 'Max Wing', 88, 35_000_000), age: 28 } as HotSeatPlayer;
    const c = {
      ...player('pc', 'Vet Center', 82, 18_000_000),
      age: 33,
      positions: { primary: 'C', secondary: [], playable: ['C'] },
    } as unknown as HotSeatPlayer;
    const list = [a, b, c];

    expect(
      sortAndFilterRosterPlayers(list, { search: '', position: 'C', sort: 'overall' }).map((p) =>
        String(p.playerId),
      ),
    ).toEqual(['pc']);
    expect(
      sortAndFilterRosterPlayers(list, { search: '', position: 'ALL', sort: 'salary' }).map((p) =>
        String(p.playerId),
      ),
    ).toEqual(['pb', 'pc', 'pa']);
    expect(
      sortAndFilterRosterPlayers(list, { search: '', position: 'ALL', sort: 'age' }).map((p) =>
        String(p.playerId),
      ),
    ).toEqual(['pa', 'pb', 'pc']);
    expect(
      sortAndFilterRosterPlayers(list, {
        search: '',
        position: 'ALL',
        sort: 'value',
        valueByPlayerId: new Map([
          ['pa', 95],
          ['pb', 70],
          ['pc', 50],
        ]),
      }).map((p) => String(p.playerId)),
    ).toEqual(['pa', 'pb', 'pc']);
  });

  test('teamRecordsMapOf and tradeMarketPulseOf prioritize live offers and user rumors', () => {
    const run = {
      userTeamId: 'jazz',
      seasonKey: '2016-17',
      teams: [
        {
          teamId: 'hawks',
          displayName: 'Atlanta Hawks',
          abbreviation: 'ATL',
          conference: 'east',
          gmPersonality: 'balanced',
        },
        {
          teamId: 'jazz',
          displayName: 'Utah Jazz',
          abbreviation: 'UTA',
          conference: 'west',
          gmPersonality: 'balanced',
        },
        {
          teamId: 'celtics',
          displayName: 'Boston Celtics',
          abbreviation: 'BOS',
          conference: 'east',
          gmPersonality: 'win-now-desperate',
        },
      ],
      players: [
        { ...player('p-atl', 'Paul Millsap', 84), teamId: 'hawks' },
        { ...player('p-bos', 'Isaiah Thomas', 89), teamId: 'celtics' },
      ],
      season: {
        games: [
          {
            phase: 'regular',
            homeTeamId: 'celtics',
            awayTeamId: 'hawks',
            homePoints: 108,
            awayPoints: 99,
          },
        ],
      },
    } as unknown as Parameters<typeof teamRecordsMapOf>[0] &
      Parameters<typeof tradeMarketPulseOf>[0]['run'];
    const records = teamRecordsMapOf(run);
    expect(teamRecordLabelOf(records.get('celtics'))).toBe('1-0');
    expect(teamRecordLabelOf(records.get('hawks'))).toBe('0-1');

    // No offers or rumors -> prefers active win-now/winning rival, not alphabetical Hawks.
    const fallbackPulse = tradeMarketPulseOf({
      run,
      pendingOffers: [],
      openRumors: [],
      records,
    });
    expect(fallbackPulse?.kind).toBe('partner');
    if (fallbackPulse?.kind === 'partner') {
      expect(String(fallbackPulse.team.teamId)).toBe('celtics');
    }

    // Live offer wins over everything else.
    const livePulse = tradeMarketPulseOf({
      run,
      pendingOffers: [
        {
          offerId: 'o1',
          partnerTeamId: 'hawks',
          partnerTeamName: 'Atlanta Hawks',
          expiresSlot: 40,
          marketWindow: 'ramp-up',
          userNetGain: 3.2,
          reason: 'Looking to retool',
          proposal: { sides: [] },
        } as never,
      ],
      openRumors: [],
      records,
    });
    expect(livePulse?.kind).toBe('live-offer');
    expect(livePulse?.cta).toBe('Review offer');
  });

  test('partner closeness measures the return against the value the GM demands', () => {
    expect(tradePartnerClosenessOf(null)).toBeNull();

    // Balanced GM (threshold 1.0): wants 40 back for 40 outgoing, gets 30 → 75%.
    expect(
      tradePartnerClosenessOf(
        teamEval({ incomingValue: 30, outgoingValue: 40, requiredNetGain: 0 }),
      ),
    ).toMatchObject({
      pct: 75,
      requiredIncomingValue: 40,
      shortfallValue: 10,
      accepted: false,
      hasVetoes: false,
    });

    // Overpaying the ask saturates the bar.
    expect(
      tradePartnerClosenessOf(
        teamEval({ incomingValue: 52, outgoingValue: 40, requiredNetGain: 0, accepted: true }),
      ),
    ).toMatchObject({ pct: 100, shortfallValue: 0, accepted: true });

    // Win-now GM (threshold 0.84) needs only 42 back for 50 outgoing.
    expect(
      tradePartnerClosenessOf(
        teamEval({
          incomingValue: 42,
          outgoingValue: 50,
          requiredNetGain: -8,
          threshold: 0.84,
          accepted: true,
        }),
      ),
    ).toMatchObject({ pct: 100, requiredIncomingValue: 42, shortfallValue: 0 });

    // A veto blocks the deal even when the value bar is full.
    expect(
      tradePartnerClosenessOf(
        teamEval({ incomingValue: 50, outgoingValue: 40, requiredNetGain: 0, vetoes: ['Nope'] }),
      ),
    ).toMatchObject({ pct: 100, hasVetoes: true, accepted: false });

    // Nothing outgoing: any return closes it, no return does not.
    expect(tradePartnerClosenessOf(teamEval({ incomingValue: 0 }))?.pct).toBe(0);
    expect(tradePartnerClosenessOf(teamEval({ incomingValue: 5 }))?.pct).toBe(100);
  });

  test('cap lines project payroll before and after for every side of the cycle', () => {
    const salaries = new Map([
      ['p1', 31],
      ['p2', 23],
    ]);
    const payrolls = new Map([
      ['thunder', 100],
      ['celtics', 140],
    ]);
    const proposal: TradeProposal = {
      sides: [
        { teamId: 'thunder' as FranchiseId, playerIds: ['p1' as PlayerId], assetIds: [] },
        { teamId: 'celtics' as FranchiseId, playerIds: ['p2' as PlayerId], assetIds: [] },
      ],
    };
    expect(
      tradeCapLinesOf(
        proposal,
        (teamId) => payrolls.get(teamId) ?? 0,
        (id) => salaries.get(id),
      ),
    ).toEqual([
      { teamId: 'thunder', beforeDollars: 100, afterDollars: 92, deltaDollars: -8 },
      { teamId: 'celtics', beforeDollars: 140, afterDollars: 148, deltaDollars: 8 },
    ]);

    // Three-team cycle: each side receives its predecessor's salary.
    const threeTeam: TradeProposal = {
      sides: [
        { teamId: 'thunder' as FranchiseId, playerIds: ['pa' as PlayerId], assetIds: [] },
        { teamId: 'celtics' as FranchiseId, playerIds: ['pb' as PlayerId], assetIds: [] },
        { teamId: 'lakers' as FranchiseId, playerIds: ['pc' as PlayerId], assetIds: [] },
      ],
    };
    const cycleSalaries = new Map([
      ['pa', 10],
      ['pb', 20],
      ['pc', 30],
    ]);
    expect(
      tradeCapLinesOf(
        threeTeam,
        () => 100,
        (id) => cycleSalaries.get(id),
      ).map((line) => line.afterDollars),
    ).toEqual([120, 90, 90]);
  });

  test('evaluation blockers list violations then vetoes, deduplicated', () => {
    expect(tradeEvaluationBlockersOf(null)).toEqual([]);
    expect(
      tradeEvaluationBlockersOf(
        evaluation({
          legal: false,
          violations: [
            {
              code: 'first-apron-matching',
              teamId: 'celtics' as FranchiseId,
              message: 'Over by 8',
            },
          ],
          partner: teamEval({ vetoes: ['Over by 8', 'Needs a blue-chip'] }),
          others: [teamEval({ teamId: 'lakers' as FranchiseId, vetoes: ['Third says no'] })],
        }),
      ),
    ).toEqual([
      { teamId: 'celtics', message: 'Over by 8' },
      { teamId: 'celtics', message: 'Needs a blue-chip' },
      { teamId: 'lakers', message: 'Third says no' },
    ]);
  });
});
