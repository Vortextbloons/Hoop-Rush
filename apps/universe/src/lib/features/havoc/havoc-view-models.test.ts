import { describe, expect, test } from 'bun:test';
import type {
  HavocDraftCard,
  HavocDraftState,
  HavocMutationDefinition,
  UniverseEditionArcadeRunState,
  UniverseEditionHavocComparison,
} from '@hoop-rush/data-contracts';
import {
  canRunComparison,
  cardToView,
  comparisonStatusLabel,
  comparisonToView,
  draftToView,
  effectiveStatChanges,
  formatProfileOperation,
  formatSigned,
  formatSignedPerGame,
  havocLineupSlots,
  havocRunPath,
  mutatedFiveFromState,
  mutationEffectsLabel,
  mutationTitle,
  mutationToView,
  normalizeSeedInput,
  perGame,
  seedInputError,
  statChangesLabel,
} from './havoc-view-models.ts';

const DEFINITIONS: HavocMutationDefinition[] = [
  {
    mutationId: 'growth-spurt',
    tier: 1,
    name: 'Growth Spurt',
    description: 'Adds height and rebounding.',
    downside: '',
    operations: [
      { op: 'height-add', minInches: 6, maxInches: 12 },
      { op: 'add-rating', field: 'offensiveRebound', value: 10 },
    ],
    eventRules: [],
  } as HavocMutationDefinition,
  {
    mutationId: 'the-specialist',
    tier: 1,
    name: 'The Specialist',
    description: 'One category goes elite.',
    downside: 'Everything else suffers.',
    operations: [{ op: 'set-category-ratings', value: 99 }],
    eventRules: [],
  } as HavocMutationDefinition,
];

function card(over: Partial<HavocDraftCard> = {}): HavocDraftCard {
  const ratings = { threePoint: 60, speed: 70, passing: 50, interiorDefense: 40 } as never;
  const tendencies = { passRate: 30, shotRate: 50 } as never;
  return {
    cardId: `hvc-${'a'.repeat(32)}`,
    offerId: `hvo-${'b'.repeat(32)}`,
    cardIndex: 0,
    slot: 'PG',
    tier: 2,
    nickname: 'The Accident',
    source: {
      playerId: 'player-a',
      playerVersionId: 'pv-a-1',
      displayName: 'Alpha One',
      franchiseId: 'lakers',
      eraId: '2000s',
      seasonKey: '2009-10',
      positions: ['PG', 'SG'],
      originalOverall: 88,
      overallSource: 'catalog',
      profile: { ratings, tendencies },
      physical: { heightInches: 74, weightLbs: 190 },
      ...over.source,
    },
    mutations: over.mutations ?? [{ mutationId: 'growth-spurt', sampledHeightDelta: 9 }],
    effective: {
      ratings: { threePoint: 85, speed: 70, passing: 50, interiorDefense: 40 },
      tendencies: { passRate: 10, shotRate: 50 },
      physical: {
        baselineHeightInches: 74,
        baselineHeightSource: 'source',
        heightInches: 83,
        weightLbs: 190,
        wingspanDeltaInches: 0,
        reachUnits: 0,
      },
      authoritativeChannels: [],
      ...over.effective,
    },
    ...over,
  } as unknown as HavocDraftCard;
}

function draft(over: Partial<HavocDraftState> = {}): HavocDraftState {
  return {
    schemaVersion: 1,
    runId: 'run-1',
    revision: 0,
    runSeed: 'a'.repeat(32),
    versionSet: {},
    catalog: {},
    round: 2,
    slot: 'SG',
    offerId: `hvo-${'b'.repeat(32)}`,
    offerIndex: 0,
    cards: [card({ slot: 'SG' as never })],
    rerollUsed: false,
    picks: [{ pickOrdinal: 0, slot: 'PG', claimKey: { playerId: 'player-a', seasonKey: '2009-10' }, card: card() }],
    status: 'drafting',
    ...over,
  } as unknown as HavocDraftState;
}

function participantTotals(points: number, rebounds: number, assists: number, gp = 82) {
  return {
    gamesPlayed: gp,
    minutes: gp * 30,
    points,
    fieldGoals: { made: 100, attempted: 200 },
    threes: { made: 10, attempted: 30 },
    freeThrows: { made: 20, attempted: 25 },
    rebounds: { total: rebounds, offensive: 100, defensive: rebounds - 100 },
    assists,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    adjustments: 0,
  };
}

function comparison(): UniverseEditionHavocComparison {
  const games = Array.from({ length: 82 }, (_, i) => ({
    round: i + 1,
    gameId: `g${i + 1}`,
    opponentTeamId: 'celtics',
    userHome: i % 2 === 0,
    seed: 'a'.repeat(32),
    mutated: { userScore: 110, opponentScore: 100, outcome: 'win', resultDigest: 'd' },
    baseline: { userScore: 100, opponentScore: 102, outcome: 'loss', resultDigest: 'd' },
    deltas: { pointsFor: 10, pointsAgainst: -2, margin: 12 },
    flips: { mutatedWinBaselineLoss: i < 6, baselineWinMutatedLoss: false },
  }));
  return {
    version: 1,
    mutated: { wins: 50, losses: 32, pointsFor: 9000, pointsAgainst: 8800, differential: 200, adjustments: 0 },
    baseline: { wins: 44, losses: 38, pointsFor: 8800, pointsAgainst: 8760, differential: 40, adjustments: 0 },
    winsDelta: 6,
    differentialDelta: 160,
    games,
    participants: [
      {
        slotIndex: 0,
        slot: 'PG',
        sourcePlayerId: 'player-a',
        playerVersionId: 'pv-a-1',
        displayName: 'Alpha One',
        mutationIds: ['growth-spurt'],
        mutatedParticipantId: 'mp-1',
        baselineParticipantId: 'bp-1',
        mutated: participantTotals(2460, 820, 656),
        baseline: participantTotals(2050, 656, 574),
        deltas: {
          gamesPlayed: 0,
          minutes: 0,
          points: 410,
          fieldGoals: { made: 0, attempted: 0 },
          threes: { made: 0, attempted: 0 },
          freeThrows: { made: 0, attempted: 0 },
          rebounds: { total: 164, offensive: 0, defensive: 164 },
          assists: 82,
          steals: 0,
          blocks: 0,
          turnovers: 0,
          fouls: 0,
          adjustments: 0,
        },
      },
    ],
  } as unknown as UniverseEditionHavocComparison;
}

function runState(over: Record<string, unknown> = {}): UniverseEditionArcadeRunState {
  return {
    presetId: 'havoc',
    userTeamId: 'lakers',
    revealedThroughRound: 82,
    havoc: { comparisonStatus: 'not-started', baselineUserResults: [], comparison: null },
    league: null,
    ...over,
  } as unknown as UniverseEditionArcadeRunState;
}

describe('mutation presentation', () => {
  test('title-cases mutation ids', () => {
    expect(mutationTitle('growth-spurt')).toBe('Growth Spurt');
    expect(mutationTitle('mr-everything')).toBe('Mr Everything');
  });
  test('formats profile operations for players', () => {
    expect(formatProfileOperation({ op: 'add-rating', field: 'threePoint', value: 18 })).toBe('+18 Three point');
    expect(formatProfileOperation({ op: 'add-rating', field: 'midrange', value: -35 })).toBe('-35 Midrange');
    expect(formatProfileOperation({ op: 'cap-tendency', field: 'passRate', value: 10 })).toBe('Caps Pass rate tendency at 10');
    expect(formatProfileOperation({ op: 'height-add', minInches: 6, maxInches: 12 })).toBe('Adds 6–12 in of height');
    expect(formatProfileOperation({ op: 'raise-rating', field: 'passing', value: 99 })).toBe('Raises Passing to 99');
  });
  test('mutation view uses definition name/description/effects and sampled detail', () => {
    const view = mutationToView({ mutationId: 'growth-spurt', sampledHeightDelta: 9 }, DEFINITIONS);
    expect(view.name).toBe('Growth Spurt');
    expect(view.description).toBe('Adds height and rebounding.');
    expect(view.tierLabel).toBe('Tier 1');
    expect(view.detail).toBe('+9 in height on this card');
    expect(view.effects).toContain('Adds 6–12 in of height');
    expect(mutationEffectsLabel({ mutationId: 'growth-spurt', sampledHeightDelta: 9 }, DEFINITIONS)).toContain('+9 in height');
  });
  test('specialist detail and no-definition fallback', () => {
    const view = mutationToView({ mutationId: 'the-specialist', specialistCategory: 'scoring' }, DEFINITIONS);
    expect(view.detail).toBe('Scoring specialist on this card');
    const fallback = mutationToView({ mutationId: 'glass-cannon' });
    expect(fallback.name).toBe('Glass Cannon');
    expect(fallback.description).toBe('');
    expect(fallback.effects).toEqual([]);
  });
});

describe('card presentation', () => {
  test('effective stat changes diff ratings, tendencies, and height, largest first', () => {
    const changes = effectiveStatChanges(card());
    expect(changes[0]).toEqual({ label: 'Three point', delta: 25, kind: 'rating' });
    expect(changes).toContainEqual({ label: 'Pass rate tendency', delta: -20, kind: 'tendency' });
    expect(changes).toContainEqual({ label: 'Height', delta: 9, kind: 'height' });
    expect(changes.map((c) => c.label)).not.toContain('Speed');
  });
  test('stat changes label', () => {
    expect(statChangesLabel(card(), 2)).toBe('Three point +25 · Pass rate tendency -20');
  });
  test('card view maps identity, nickname, tier, and mutations', () => {
    const view = cardToView(card(), DEFINITIONS, [{ eraId: '2000s', label: '2000s' }]);
    expect(view.displayName).toBe('Alpha One');
    expect(view.nickname).toBe('The Accident');
    expect(view.positionsLabel).toBe('PG/SG');
    expect(view.seasonLabel).toBe('2009-10');
    expect(view.franchiseLabel).toBe('Los Angeles Lakers');
    expect(view.eraLabel).toBe('2000s');
    expect(view.overall).toBe(88);
    expect(view.tierLabel).toBe('Tier 2');
    expect(view.mutationNames).toEqual(['Growth Spurt']);
    expect(view.heightLabel).toBe('74→83 in');
    expect(view.playerVersionId).toBe('pv-a-1');
  });
});

describe('draft presentation', () => {
  test('round/slot labels and reroll availability while drafting', () => {
    const view = draftToView(draft(), DEFINITIONS);
    expect(view.roundLabel).toBe('Round 2 of 5');
    expect(view.headline).toBe('Round 2 of 5 · pick a SG');
    expect(view.slotLabel).toBe('Shooting guard');
    expect(view.canReroll).toBe(true);
    expect(view.pickCount).toBe(1);
    expect(view.canLock).toBe(false);
  });
  test('spent reroll disables reroll', () => {
    expect(draftToView(draft({ rerollUsed: true })).canReroll).toBe(false);
  });
  test('complete draft can lock and cannot reroll', () => {
    const slotOrder = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    const picks = Array.from({ length: 5 }, (_, i) => ({
      pickOrdinal: i,
      slot: slotOrder[i]!,
      claimKey: { playerId: `p${i}` as never, seasonKey: '2009-10' as never },
      card: card({ slot: slotOrder[i] as never }),
    }));
    const view = draftToView(draft({ status: 'complete', round: 5, picks }) as never);
    expect(view.complete).toBe(true);
    expect(view.canLock).toBe(true);
    expect(view.canReroll).toBe(false);
    expect(view.headline).toContain('lock your mutants');
  });
  test('lineup slots map picks and leave the rest empty', () => {
    const slots = havocLineupSlots(draft(), DEFINITIONS);
    expect(slots).toHaveLength(5);
    expect(slots[0]!.requirement).toBe('PG');
    expect(slots[0]!.card?.displayName).toBe('Alpha One');
    expect(slots[0]!.mutationNames).toEqual(['Growth Spurt']);
    expect(slots[1]!.card).toBeNull();
  });
});

describe('comparison view-model', () => {
  test('maps mutated vs baseline arms, deltas, flips, and per-game stats', () => {
    const view = comparisonToView({ status: 'complete', comparison: comparison() }, runState(), DEFINITIONS);
    expect(view.isComplete).toBe(true);
    expect(view.mutatedRecord).toBe('50-32');
    expect(view.baselineRecord).toBe('44-38');
    expect(view.winsDeltaLabel).toBe('+6');
    expect(view.differentialDeltaLabel).toBe('+160');
    expect(view.gamesCount).toBe(82);
    expect(view.mutatedWinBaselineLoss).toBe(6);
    expect(view.baselineWinMutatedLoss).toBe(0);
    const p = view.participants[0]!;
    expect(p.displayName).toBe('Alpha One');
    expect(p.mutationNames).toEqual(['Growth Spurt']);
    expect(p.ppgMutated).toBe('30.0');
    expect(p.ppgBaseline).toBe('25.0');
    expect(p.deltaPpg).toBe('+5.0');
    expect(p.rpgMutated).toBe('10.0');
    expect(p.deltaRpg).toBe('+2.0');
    expect(p.apgMutated).toBe('8.0');
    expect(p.deltaApg).toBe('+1.0');
    expect(p.pointsDelta).toBe(410);
  });
  test('not-started comparison has no arms and status label', () => {
    const view = comparisonToView({ status: 'not-started', comparison: null }, runState({ revealedThroughRound: 40 }));
    expect(view.isComplete).toBe(false);
    expect(view.mutatedRecord).toBe('—');
    expect(view.participants).toEqual([]);
    expect(view.statusLabel).toBe('Power-off comparison not run yet');
    expect(comparisonStatusLabel('unavailable')).toBe('Comparison unavailable for this run');
  });
  test('canRunComparison only after round 82 and before completion', () => {
    expect(canRunComparison(runState())).toBe(true);
    expect(canRunComparison(runState({ revealedThroughRound: 81 }))).toBe(false);
    expect(canRunComparison(runState({ havoc: { comparisonStatus: 'complete', baselineUserResults: [], comparison: null } }))).toBe(false);
    expect(canRunComparison(null)).toBe(false);
  });
  test('per-game formatting guards zero games', () => {
    expect(perGame(100, 0)).toBe('—');
    expect(perGame(100, 4)).toBe('25.0');
    expect(formatSigned(3)).toBe('+3');
    expect(formatSigned(-2)).toBe('-2');
    expect(formatSignedPerGame(-0.5)).toBe('-0.5');
  });
});

describe('locked mutations, paths, seeds', () => {
  test('mutated five ordered by slot with mutation names', () => {
    const state = runState({
      league: {
        teams: [
          {
            teamId: 'lakers',
            isUserTeam: true,
            participants: [
              { participantId: 'p1', displayName: 'Alpha One', mutationIds: ['growth-spurt'] },
              { participantId: 'p2', displayName: 'Beta Two', mutationIds: ['glass-cannon'] },
            ],
            lineup: {
              assignments: [
                { slotIndex: 4, playerId: 'p2' },
                { slotIndex: 0, playerId: 'p1' },
              ],
            },
          },
        ],
      },
    });
    const five = mutatedFiveFromState(state, DEFINITIONS);
    expect(five.map((f) => f.slotIndex)).toEqual([0, 4]);
    expect(five[0]!.mutationNames).toEqual(['Growth Spurt']);
    expect(five[1]!.mutationNames).toEqual(['Glass Cannon']);
    expect(mutatedFiveFromState(runState())).toEqual([]);
  });
  test('run path encodes runId', () => {
    expect(havocRunPath('run 1/2')).toBe('/havoc?runId=run%201%2F2');
  });
  test('seed input normalization and errors', () => {
    expect(normalizeSeedInput('  AB12 ')).toBe('ab12' as never);
    expect(normalizeSeedInput('')).toBeUndefined();
    expect(normalizeSeedInput('   ')).toBeUndefined();
    expect(seedInputError('')).toBeNull();
    expect(seedInputError('xyz')).toContain('hex');
    expect(seedInputError('abcdef0123456789')).toBeNull();
  });
});
