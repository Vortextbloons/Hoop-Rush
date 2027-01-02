import { describe, expect, test } from 'bun:test';
import type { PlayerId } from '@hoop-rush/data-contracts';
import { shopPackageLabelOf, shopTargetForPieces } from './universe-trade-pieces.ts';

const pid = (id: string): PlayerId => id as PlayerId;

describe('shopTargetForPieces', () => {
  test('no pieces shops nothing', () => {
    expect(shopTargetForPieces([], [])).toBeNull();
  });

  test('a single player or pick keeps the classic single-piece shop', () => {
    expect(shopTargetForPieces(['p1'], [])).toEqual({ kind: 'player', playerId: pid('p1') });
    expect(shopTargetForPieces([], ['a1'])).toEqual({ kind: 'draft-asset', assetId: 'a1' });
  });

  test('several pieces shop as one exact package', () => {
    expect(shopTargetForPieces(['p1', 'p2'], ['a1'])).toEqual({ kind: 'package', playerIds: [pid('p1'), pid('p2')], assetIds: ['a1'] });
    expect(shopTargetForPieces(['p1'], ['a1'])).toEqual({ kind: 'package', playerIds: [pid('p1')], assetIds: ['a1'] });
  });
});

describe('shopPackageLabelOf', () => {
  test('names up to three pieces, then summarizes the rest', () => {
    expect(shopPackageLabelOf(['A', 'B', 'C'])).toBe('A + B + C');
    expect(shopPackageLabelOf(['A', 'B', 'C', 'D', 'E'])).toBe('A + B + 3 more');
  });
});
