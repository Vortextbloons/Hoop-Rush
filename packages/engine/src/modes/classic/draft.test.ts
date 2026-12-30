import { describe, expect, it } from 'bun:test';
import { seedFromString } from '@hoop-rush/test-fixtures';
import type {
  ClassicDraftCatalog,
  ClassicDraftState,
  EraId,
  FranchiseId,
  PlayerId,
  Position,
  SlotIndex,
} from '@hoop-rush/data-contracts';
import {
  CLASSIC_ROLL_VERSION,
  eraIdSchema,
  franchiseIdSchema,
  playerIdSchema,
  seedSchema,
} from '@hoop-rush/data-contracts';
import { validateLineup } from '../../domain/lineup.ts';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyClassicBuilderCommand,
  classicRollCandidates,
  classicRollSeed,
  createClassicDraft,
  draftClassicPlayer,
  repositionClassicPlayer,
  rerollClassicEra,
  rerollClassicFranchise,
  rollClassicPair,
} from './draft.ts';

const context = createEngineContext();
const SEED = seedSchema.parse(seedFromString('classic-draft-test'));
const pid = (value: string): PlayerId => playerIdSchema.parse(value);
const fid = (value: string): FranchiseId => franchiseIdSchema.parse(value);
const eid = (value: string): EraId => eraIdSchema.parse(value);
const SLOTS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function catalog(): ClassicDraftCatalog {
  const entries: ClassicDraftCatalog = [];
  for (const franchiseId of ['bulls', 'celtics', 'heat', 'lakers', 'spurs', 'suns']) {
    for (const eraId of ['1990s', '2010s']) {
      entries.push({
        franchiseId: fid(franchiseId),
        eraId: eid(eraId),
        players: [
          ...SLOTS.map((position) => ({
            playerId: pid(`${franchiseId}-${eraId}-${position.toLowerCase()}`),
            positions: [position] as Position[],
          })),
          {
            playerId: pid(`${franchiseId}-${eraId}-flex`),
            positions: ['PG', 'SG'] as Position[],
          },
        ],
      });
    }
  }
  return entries;
}

const CATALOG = catalog();
const create = (seed = SEED): ClassicDraftState =>
  createClassicDraft(
    { draftId: 'draft-1', variant: 'ratings', seed, dataVersion: 'data-v1', catalog: CATALOG },
    context,
  );

function entryOf(state: ClassicDraftState): ClassicDraftCatalog[number] {
  if (state.roll === null) throw new Error('expected an active roll');
  const entry = CATALOG.find(
    (candidate) =>
      candidate.franchiseId === state.roll?.franchiseId && candidate.eraId === state.roll?.eraId,
  );
  if (!entry) throw new Error('roll pair missing from catalog');
  return entry;
}

/** Drafts one legal player for the current roll, preferring an exact-position fit. */
function draftNextLegal(state: ClassicDraftState): ClassicDraftState {
  const used = new Set(state.picks.map((pick) => pick.slotIndex));
  const drafted = new Set(state.picks.map((pick) => pick.playerId));
  const players = entryOf(state).players.filter((player) => !drafted.has(player.playerId));
  const ordered = [...players].sort((a, b) => a.positions.length - b.positions.length);
  for (const player of ordered) {
    for (let slot = 0; slot < SLOTS.length; slot += 1) {
      const position = SLOTS[slot];
      if (!position) continue;
      if (!used.has(slot) && player.positions.includes(position)) {
        return draftClassicPlayer(
          state,
          CATALOG,
          { playerId: player.playerId, slotIndex: slot as SlotIndex },
          context,
        );
      }
    }
  }
  throw new Error('no legal draft available for the test helper');
}

function completeDraft(seed = SEED): ClassicDraftState {
  let state = create(seed);
  while (state.status === 'drafting') state = draftNextLegal(state);
  return state;
}

describe('classic draft creation', () => {
  it('starts round 1 drafting with an unspent reroll budget and a catalog roll', () => {
    const state = create();
    expect(state.status).toBe('drafting');
    expect(state.round).toBe(1);
    expect(state.picks).toEqual([]);
    expect(state.rerolls).toEqual({ franchiseSpent: false, eraSpent: false });
    expect(state.roll).not.toBeNull();
    expect(entryOf(state)).toBeDefined();
  });

  it('is deterministic for a seed and replays a full draft identically', () => {
    expect(create()).toEqual(create());
    expect(completeDraft()).toEqual(completeDraft());
  });

  it('derives roll seeds from seed, version, kind, and round', () => {
    expect(classicRollSeed(SEED, CLASSIC_ROLL_VERSION, 'initial', 3)).toBe(
      `${SEED}:classic-roll:${CLASSIC_ROLL_VERSION}:initial:3`,
    );
    expect(classicRollSeed(SEED, 'v9', 'era-reroll', 1)).not.toBe(
      classicRollSeed(SEED, 'v9', 'franchise-reroll', 1),
    );
  });

  it('rejects invalid or empty catalogs instead of rolling from them', () => {
    const bad = [
      {
        franchiseId: fid('lakers'),
        eraId: eid('1990s'),
        players: [{ playerId: 'x', positions: [] }],
      },
    ] as unknown as ClassicDraftCatalog;
    expect(() =>
      createClassicDraft(
        { draftId: 'd', variant: 'ratings', seed: SEED, dataVersion: 'd', catalog: bad },
        context,
      ),
    ).toThrow(/catalog is invalid/);
    expect(() =>
      createClassicDraft(
        { draftId: 'd', variant: 'ratings', seed: SEED, dataVersion: 'd', catalog: [] },
        context,
      ),
    ).toThrow(/no eligible pool|invalid/);
    expect(() => rollClassicPair(SEED, 1, 'initial', [], context)).toThrow(/no eligible pool/);
  });
});

describe('classic draft picks', () => {
  it('completes with five distinct players in five legal slots', () => {
    const done = completeDraft();
    expect(done.status).toBe('complete');
    expect(done.roll).toBeNull();
    expect(done.picks).toHaveLength(5);
    expect(new Set(done.picks.map((pick) => pick.playerId)).size).toBe(5);
    expect([...new Set(done.picks.map((pick) => pick.slotIndex))].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(done.picks.map((pick) => pick.round)).toEqual([1, 2, 3, 4, 5]);
    const positionsById = new Map(
      CATALOG.flatMap((entry) =>
        entry.players.map((player) => [player.playerId, player.positions] as const),
      ),
    );
    const validation = validateLineup({
      structure: [...SLOTS],
      assignments: done.picks.map((pick) => ({
        slotIndex: pick.slotIndex,
        playerId: pick.playerId,
        positions: positionsById.get(pick.playerId) ?? [],
      })),
    });
    expect(validation.ok).toBe(true);
  });

  it('rejects players outside the rolled pool and slots they cannot play', () => {
    const state = create();
    expect(() =>
      draftClassicPlayer(state, CATALOG, { playerId: pid('p-outsider'), slotIndex: 0 }, context),
    ).toThrow(/not in the rolled pool/);
    const guard = entryOf(state).players.find((player) => player.positions.length === 1);
    if (!guard) throw new Error('expected a single-position player in the pool');
    const wrongSlot = SLOTS.findIndex((slot) => !guard.positions.includes(slot));
    expect(() =>
      draftClassicPlayer(
        state,
        CATALOG,
        { playerId: guard.playerId, slotIndex: wrongSlot as SlotIndex },
        context,
      ),
    ).toThrow(/cannot play slot/);
  });

  it('rejects re-drafting an already drafted player and drafting after completion', () => {
    const first = draftNextLegal(create());
    const picked = first.picks[0];
    if (!picked) throw new Error('expected one pick');
    expect(() =>
      draftClassicPlayer(
        first,
        CATALOG,
        { playerId: picked.playerId, slotIndex: picked.slotIndex },
        context,
      ),
    ).toThrow(/already drafted/);
    const done = completeDraft();
    expect(() =>
      draftClassicPlayer(done, CATALOG, { playerId: pid('p-late'), slotIndex: 0 }, context),
    ).toThrow(/cannot draft in status complete/);
  });

  it('displaces an occupant when a flexible player is drafted into their slot', () => {
    const withFlex = draftClassicPlayer(
      { ...create(), roll: { franchiseId: fid('celtics'), eraId: eid('1990s') } },
      CATALOG,
      { playerId: pid('celtics-1990s-flex'), slotIndex: 0 },
      context,
    );
    const displaced = draftClassicPlayer(
      { ...withFlex, roll: { franchiseId: fid('lakers'), eraId: eid('1990s') } },
      CATALOG,
      { playerId: pid('lakers-1990s-pg'), slotIndex: 0 },
      context,
    );
    expect(
      displaced.picks.find((pick) => pick.playerId === pid('lakers-1990s-pg'))?.slotIndex,
    ).toBe(0);
    expect(
      displaced.picks.find((pick) => pick.playerId === pid('celtics-1990s-flex'))?.slotIndex,
    ).toBe(1);
  });
});

describe('classic draft rerolls', () => {
  it('filters reroll candidates to the alternate axis only', () => {
    const state = create();
    const roll = state.roll;
    if (!roll) throw new Error('expected a roll');
    const franchise = classicRollCandidates(CATALOG, state, 'franchise-reroll');
    expect(franchise.length).toBeGreaterThan(0);
    expect(
      franchise.every(
        (entry) => entry.eraId === roll.eraId && entry.franchiseId !== roll.franchiseId,
      ),
    ).toBe(true);
    const era = classicRollCandidates(CATALOG, state, 'era-reroll');
    expect(
      era.every((entry) => entry.franchiseId === roll.franchiseId && entry.eraId !== roll.eraId),
    ).toBe(true);
    expect(() => classicRollCandidates(CATALOG, { ...state, roll: null }, 'era-reroll')).toThrow(
      /requires an active draft roll/,
    );
  });

  it('spends each reroll axis once, keeping the other axis and round intact', () => {
    const state = create();
    const afterFranchise = rerollClassicFranchise(state, CATALOG, context);
    expect(afterFranchise.roll?.eraId).toBe(state.roll?.eraId);
    expect(afterFranchise.roll?.franchiseId).not.toBe(state.roll?.franchiseId);
    expect(afterFranchise.rerolls.franchiseSpent).toBe(true);
    expect(afterFranchise.rerolls.franchiseRound).toBe(1);
    expect(afterFranchise.round).toBe(1);
    expect(() => rerollClassicFranchise(afterFranchise, CATALOG, context)).toThrow(/already spent/);

    const afterEra = rerollClassicEra(afterFranchise, CATALOG, context);
    expect(afterEra.roll?.franchiseId).toBe(afterFranchise.roll?.franchiseId);
    expect(afterEra.roll?.eraId).not.toBe(afterFranchise.roll?.eraId);
    expect(afterEra.rerolls).toMatchObject({ franchiseSpent: true, eraSpent: true });
    expect(() => rerollClassicEra(afterEra, CATALOG, context)).toThrow(/already spent/);
    expect(() => rerollClassicFranchise(completeDraft(), CATALOG, context)).toThrow(/drafting/);
  });

  it('routes reroll builder commands to the matching axis', () => {
    const state = create();
    const viaCommand = applyClassicBuilderCommand(
      state,
      CATALOG,
      { kind: 'reroll', axis: 'era' },
      context,
    );
    expect(viaCommand).toEqual(rerollClassicEra(state, CATALOG, context));
  });
});

describe('classic draft repositioning', () => {
  it('keeps the same player in place, and rejects illegal moves', () => {
    const done = completeDraft();
    const guard = done.picks.find((pick) => pick.slotIndex === 0);
    if (!guard) throw new Error('expected a slot-0 pick');
    expect(repositionClassicPlayer(done, CATALOG, { playerId: guard.playerId, slotIndex: 0 })).toBe(
      done,
    );
    expect(() =>
      repositionClassicPlayer(done, CATALOG, { playerId: guard.playerId, slotIndex: 4 }),
    ).toThrow(/cannot play slot|cannot play/);
    expect(() =>
      repositionClassicPlayer(done, CATALOG, { playerId: pid('p-undrafted'), slotIndex: 1 }),
    ).toThrow(/is not drafted/);
  });
});
