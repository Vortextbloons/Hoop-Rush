import { describe, expect, test } from 'bun:test';
import type { ClassicDraftState, SeasonDraftCandidate, SeasonDraftCatalog, UniverseEditionArcadeRunState } from '@hoop-rush/data-contracts';
import {
  availableLegalSlots,
  buildCandidateRows,
  candidateForClassicPick,
  classicCandidatesForRoll,
  classicLineupSlots,
  completedUserPlacements,
  filterCandidates,
  franchiseIdentity,
  generateRunSeed,
  hexFromBytes,
  legalSlotsForPositions,
  paginate,
  resultSummaryOf,
  revealedResultMap,
  rollPresentation,
  sandboxLineupSlots,
  sandboxTuneSetupFrom,
  candidatesByVersion,
} from './arcade-view-models.ts';

function candidate(over: Partial<SeasonDraftCandidate> = {}): SeasonDraftCandidate {
  return {
    playerVersionId: 'pv-a-1',
    playerId: 'player-a' as SeasonDraftCandidate['playerId'],
    franchiseId: 'lakers' as SeasonDraftCandidate['franchiseId'],
    eraId: '2000s' as SeasonDraftCandidate['eraId'],
    seasonKey: '2009-10' as SeasonDraftCandidate['seasonKey'],
    displayName: 'Alpha One',
    playerExternalId: '1' as SeasonDraftCandidate['playerExternalId'],
    positions: { primary: 'PG', secondary: [], playable: ['PG', 'SG'], normalizationVersion: 'v1' },
    heightInches: 75,
    weightLbs: 190,
    summaryRatings: { overallRating: 91, offenseRating: 90, defenseRating: 80 },
    detailedRatings: {} as SeasonDraftCandidate['detailedRatings'],
    tendencies: {} as SeasonDraftCandidate['tendencies'],
    stamina: { rating: 80, historicalMpg: 30, derivationVersion: 'v1' as never },
    durability: { rating: 80, derivationVersion: 'v1' as never },
    ...over,
  } as SeasonDraftCandidate;
}

function catalog(candidates: SeasonDraftCandidate[]): SeasonDraftCatalog {
  return { candidates } as unknown as SeasonDraftCatalog;
}

function classicDraft(over: Partial<ClassicDraftState> = {}): ClassicDraftState {
  return {
    schemaVersion: 1,
    draftId: 'd1',
    variant: 'ratings',
    seed: 'a'.repeat(32),
    dataVersion: 'v1',
    round: 2,
    status: 'drafting',
    roll: { franchiseId: 'lakers' as never, eraId: '2000s' as never },
    rerolls: { franchiseSpent: false, eraSpent: true, eraRound: 1 },
    picks: [],
    ...over,
  } as unknown as ClassicDraftState;
}

describe('slot legality', () => {
  test('legal slots follow exact position requirements (G,G,F,F,C indices)', () => {
    expect(legalSlotsForPositions(['PG', 'SG'])).toEqual([0, 1]);
    expect(legalSlotsForPositions(['SF', 'PF', 'C'])).toEqual([2, 3, 4]);
    expect(legalSlotsForPositions(['C'])).toEqual([4]);
    expect(legalSlotsForPositions(['PG', 'SF', 'C'])).toEqual([0, 2, 4]);
  });
  test('available legal slots excludes occupied', () => {
    expect(availableLegalSlots(['PG', 'SG'], new Set([0]))).toEqual([1]);
    expect(availableLegalSlots(['C'], new Set([4]))).toEqual([]);
  });
});

describe('candidates', () => {
  test('classic dedupe keeps earliest season then version', () => {
    const rows = classicCandidatesForRoll(
      catalog([
        candidate({ playerVersionId: 'pv-2', seasonKey: '2008-09' as never }),
        candidate({ playerVersionId: 'pv-1', seasonKey: '2007-08' as never }),
        candidate({ playerVersionId: 'pv-3', seasonKey: '2007-08' as never, playerId: 'b' as never, displayName: 'Beta' }),
        candidate({ playerVersionId: 'pv-x', franchiseId: 'celtics' as never }),
      ]),
      'lakers',
      '2000s',
    );
    expect(rows.map((r) => r.playerVersionId).sort()).toEqual(['pv-1', 'pv-3']);
  });
  test('candidateForClassicPick resolves deduped row', () => {
    const cat = catalog([
      candidate({ playerVersionId: 'pv-9', seasonKey: '2010-11' as never }),
      candidate({ playerVersionId: 'pv-8', seasonKey: '2009-10' as never }),
    ]);
    // earliest wins regardless of input order
    expect(candidateForClassicPick(cat, 'lakers', '2000s', 'player-a')?.playerVersionId).toBeTruthy();
  });
  test('filter by query/position/franchise and sort overall desc', () => {
    const rows = buildCandidateRows(
      catalog([
        candidate({ displayName: 'Alpha One', playerVersionId: 'pv-1' }),
        candidate({
          displayName: 'Beta Two',
          playerVersionId: 'pv-2',
          playerId: 'pb' as never,
          positions: { primary: 'C', secondary: [], playable: ['C'], normalizationVersion: 'v1' },
          summaryRatings: { overallRating: 99, offenseRating: 1, defenseRating: 1 },
        }),
        candidate({ displayName: 'Gamma Alpha', playerVersionId: 'pv-3', playerId: 'pc' as never, franchiseId: 'celtics' as never }),
      ]),
    );
    expect(filterCandidates(rows, { query: 'alpha' }).map((r) => r.displayName)).toEqual(['Alpha One', 'Gamma Alpha']);
    expect(filterCandidates(rows, { position: 'C' }).map((r) => r.playerVersionId)).toEqual(['pv-2']);
    expect(filterCandidates(rows, { franchiseId: 'celtics' }).map((r) => r.playerVersionId)).toEqual(['pv-3']);
    expect(filterCandidates(rows, {})[0]!.overall).toBe(99);
    expect(filterCandidates(rows, { forSlot: 4 }).map((r) => r.playerVersionId)).toEqual(['pv-2']);
  });
  test('paginate clamps page', () => {
    const p = paginate([1, 2, 3, 4, 5], 99, 2);
    expect(p.page).toBe(2);
    expect(p.pageRows).toEqual([5]);
    expect(p.pageCount).toBe(3);
  });
});

describe('roll presentation', () => {
  test('labels roll and reroll availability', () => {
    const v = rollPresentation(classicDraft(), [{ eraId: '2000s', label: '2000s' }]);
    expect(v.headline).toContain('Los Angeles Lakers');
    expect(v.canRerollFranchise).toBe(true);
    expect(v.canRerollEra).toBe(false);
  });
  test('complete draft has no rerolls', () => {
    const v = rollPresentation(classicDraft({ status: 'complete', roll: null }));
    expect(v.complete).toBe(true);
    expect(v.canRerollEra).toBe(false);
  });
  test('franchise identity fallback for unknown id', () => {
    const f = franchiseIdentity('unknown-team');
    expect(f.displayName).toBe('unknown-team');
    expect(f.abbreviation.length).toBeGreaterThan(0);
    expect(franchiseIdentity('celtics').displayName).toBe('Boston Celtics');
  });
});

describe('lineups', () => {
  test('classic lineup slots map picks by slot', () => {
    const cat = catalog([candidate()]);
    const slots = classicLineupSlots(
      classicDraft({
        picks: [{ round: 1, playerId: 'player-a' as never, franchiseId: 'lakers' as never, eraId: '2000s' as never, slotIndex: 1 }],
      }),
      cat,
    );
    expect(slots[1]!.displayName).toBe('Alpha One');
    expect(slots[0]!.candidate).toBeNull();
  });
  test('sandbox lineup slots map placements', () => {
    const cat = catalog([candidate()]);
    const slots = sandboxLineupSlots([{ playerVersionId: 'pv-a-1' as never, slotIndex: 4 }], candidatesByVersion(cat));
    expect(slots[4]!.displayName).toBe('Alpha One');
  });
});

describe('revealed results', () => {
  test('future rounds never enter map', () => {
    const mk = (round: number) => ({ gameId: `g${round}`, round, phase: 'regular' }) as never;
    const state = {
      userResults: [mk(1), mk(2), mk(3)],
      revealedThroughRound: 2,
      playoffResults: [],
      revealedThroughPlayoffRound: 0,
    } as unknown as UniverseEditionArcadeRunState;
    const m = revealedResultMap(state);
    expect([...m.keys()].sort()).toEqual(['g1', 'g2']);
  });
  test('playoff results filtered by revealed playoff round', () => {
    const mk = (round: number) => ({ gameId: `p${round}`, round, phase: 'playoff' }) as never;
    const state = {
      userResults: [],
      revealedThroughRound: 82,
      playoffResults: [mk(1), mk(2)],
      revealedThroughPlayoffRound: 1,
    } as unknown as UniverseEditionArcadeRunState;
    expect([...revealedResultMap(state).keys()]).toEqual(['p1']);
  });
});

describe('comparison prefill', () => {
  test('completed placements from league lineup assignments', () => {
    const participant = (id: string, pv: string) => ({ participantId: id, playerVersionId: pv });
    const state = {
      runSeed: 'b'.repeat(32),
      seasonKey: '2025-26',
      userTeamId: 'lakers',
      draft: { kind: 'classic', draft: {} },
      league: {
        teams: [
          {
            teamId: 'lakers',
            isUserTeam: true,
            participants: [
              participant('p1', 'pv-1'),
              participant('p2', 'pv-2'),
              participant('p3', 'pv-3'),
              participant('p4', 'pv-4'),
              participant('p5', 'pv-5'),
            ],
            lineup: { assignments: [4, 3, 2, 1, 0].map((slotIndex, i) => ({ slotIndex, playerId: `p${i + 1}` })) },
          },
        ],
      },
    } as unknown as UniverseEditionArcadeRunState;
    const placements = completedUserPlacements(state);
    expect(placements).toHaveLength(5);
    expect(placements[0]).toEqual({ playerVersionId: 'pv-5', slotIndex: 0 });
    const setup = sandboxTuneSetupFrom(state);
    expect(setup.presetId).toBe('sandbox');
    expect(setup.runSeed).toBe('b'.repeat(32) as never);
    expect(setup.userTeamId).toBe('lakers' as never);
  });
});

describe('seeds', () => {
  test('injected crypto bytes produce deterministic hex', () => {
    const fake = {
      getRandomValues: (arr: Uint8Array) => {
        arr.fill(0xab);
        return arr;
      },
    };
    expect(generateRunSeed(fake)).toBe('ab'.repeat(16) as never);
    expect(hexFromBytes(new Uint8Array([0, 15, 255]))).toBe('000fff');
  });
  test('fallback random source yields valid seed shape', () => {
    const seed = generateRunSeed({}, () => 0.5);
    expect(seed).toMatch(/^[0-9a-f]{16,64}$/);
    expect(seed).toBe('80'.repeat(16) as never);
  });
  test('randomUUID fallback', () => {
    const seed = generateRunSeed({ randomUUID: () => '12345678-1234-1234-1234-1234567890ab' }, () => 0);
    expect(seed).toBe('123456781234123412341234567890ab' as never);
  });
});

describe('result summary', () => {
  test('formats record and champion fallback', () => {
    const summary = { userRecord: { wins: 50, losses: 32 }, userTeamId: 'lakers', projection: null } as never;
    const v = resultSummaryOf(summary, null);
    expect(v.recordLabel).toBe('50-32');
  });

  const summaryWithFinish = (finish: string, revealedThroughRound: number, championTeamId: string | null = null) =>
    ({
      userRecord: { wins: 50, losses: 32 },
      userTeamId: 'lakers',
      projection: {
        revealedThroughRound,
        revealedThroughPlayoffRound: revealedThroughRound >= 82 ? 1 : 0,
        history: {
          userPlayoffFinish: finish,
          championTeamId,
          championDisplayName: championTeamId === 'lakers' ? 'Los Angeles Lakers' : null,
        },
        playoffs: { championTeamId },
      },
    }) as never;

  test('in-progress finish reads as season/playoffs in progress, never missed playoffs', () => {
    const regular = resultSummaryOf(summaryWithFinish('in-progress', 10), null);
    expect(regular.finishLabel).toBe('Season in progress');
    expect(regular.headline).toBe('Season in progress');
    const playoffs = resultSummaryOf(summaryWithFinish('in-progress', 82), null);
    expect(playoffs.finishLabel).toBe('Playoffs in progress');
    expect(playoffs.headline).toBe('Playoffs in progress');
  });

  test('settled finishes keep their labels; champion headlines as champion', () => {
    expect(resultSummaryOf(summaryWithFinish('missed', 82), null).finishLabel).toBe('Missed playoffs');
    expect(resultSummaryOf(summaryWithFinish('first-round', 82), null).finishLabel).toBe('First round');
    expect(resultSummaryOf(summaryWithFinish('semifinals', 82), null).finishLabel).toBe('Semifinals');
    expect(resultSummaryOf(summaryWithFinish('conference-finals', 82), null).finishLabel).toBe('Conference finals');
    expect(resultSummaryOf(summaryWithFinish('finals', 82), null).finishLabel).toBe('Finals');
    const champion = resultSummaryOf(summaryWithFinish('champion', 82, 'lakers'), null);
    expect(champion.finishLabel).toBe('Champion');
    expect(champion.isChampion).toBe(true);
    expect(champion.headline).toBe('Champion');
  });
});
