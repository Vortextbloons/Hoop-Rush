import { describe, expect, it } from 'bun:test';
import { FULL_COURT_DEFAULT_MONEY } from '@hoop-rush/data-contracts';
import { drawFullCourtRoundOffer } from './draft-offer.ts';
import { fullCourtTestSetup } from './draft-test-support.ts';

describe('drawFullCourtRoundOffer', () => {
  it('draws 8 distinct cards deterministically with varied star counts and shuffled order', () => {
    const setup = fullCourtTestSetup();
    const first = drawFullCourtRoundOffer({
      index: setup.index,
      state: setup.state,
      round: 0,
    });
    const second = drawFullCourtRoundOffer({
      index: setup.index,
      state: setup.state,
      round: 0,
    });

    expect(first).toBeDefined();
    expect(first?.cards).toHaveLength(8);
    expect(first).toEqual(second);

    const playerIds = new Set(first?.cards.map((card) => card.player.playerId));
    expect(playerIds.size).toBe(8);
    expect(first?.cards.map((card) => card.player.playerVersionId)).toEqual([
      'pv-bb27ba9755c0bf73011778e5b7fa43e7',
      'pv-b30ac291148fb3c57cb7f5e77915e6a1',
      'pv-5733c9a6cf2575cad9294fbc75009cf6',
      'pv-ec737bf1c60c782daf9481ab439f1881',
      'pv-06a2ade29e8cbe763fdcea880c2b5bb2',
      'pv-bd321008a8048f7448ccd37e7104af58',
      'pv-f6567a2519f773a1050e1a3f259a1435',
      'pv-46d5f84fd1bfa3b3e11ac25923b4495f',
    ]);

    // Check across multiple rounds that star counts vary and card order is not strictly OVR-descending.
    const starCounts = new Set<number>();
    let foundNonDescending = false;
    for (let round = 0; round < 12; round += 1) {
      const offer = drawFullCourtRoundOffer({
        index: setup.index,
        state: { ...setup.state, money: FULL_COURT_DEFAULT_MONEY },
        round,
      });
      expect(offer?.cards).toHaveLength(8);
      const stars =
        offer?.cards.filter((card) => card.bucket === 'elite' || card.bucket === 'star').length ??
        0;
      starCounts.add(stars);
      const overalls = offer?.cards.map((card) => card.player.originalOverall) ?? [];
      for (let i = 1; i < overalls.length; i += 1) {
        const prev = overalls[i - 1];
        const curr = overalls[i];
        if (prev !== undefined && curr !== undefined && curr > prev) {
          foundNonDescending = true;
        }
      }
    }
    expect(starCounts.size).toBeGreaterThan(1);
    expect(foundNonDescending).toBe(true);
  });

  it('chaos boards are all-wildcard and deterministic', () => {
    const setup = fullCourtTestSetup();
    const chaosState = { ...setup.state, chaos: true as const };
    const first = drawFullCourtRoundOffer({ index: setup.index, state: chaosState, round: 0 });
    const second = drawFullCourtRoundOffer({ index: setup.index, state: chaosState, round: 0 });
    expect(first).toEqual(second);
    expect(first?.cards).toHaveLength(8);
    expect(first?.cards.every((card) => card.bucket === 'wildcard')).toBe(true);
    expect(new Set(first?.cards.map((card) => card.player.playerId)).size).toBe(8);
    expect(first?.cards.map((card) => card.player.playerVersionId)).not.toEqual(
      drawFullCourtRoundOffer({ index: setup.index, state: setup.state, round: 0 })?.cards.map(
        (card) => card.player.playerVersionId,
      ),
    );
  });
});
