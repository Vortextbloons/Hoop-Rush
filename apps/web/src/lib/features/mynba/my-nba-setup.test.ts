import { describe, expect, it } from 'bun:test';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from '@hoop-rush/data-contracts';
import {
  defaultSaveName,
  isValidMyNbaSetup,
  parseMyNbaVariant,
  resolveSaveName,
  slotMetaLabel,
} from './my-nba-setup';
import type { MyNbaSaveSummary } from './my-nba-types';

describe('parseMyNbaVariant', () => {
  it('accepts the deep-link variants and defaults otherwise', () => {
    expect(parseMyNbaVariant('historical')).toBe('historical');
    expect(parseMyNbaVariant('fantasy-draft')).toBe('fantasy-draft');
    expect(parseMyNbaVariant('hot-seat')).toBe('hot-seat');
    expect(parseMyNbaVariant('franchise')).toBe('franchise');
    expect(parseMyNbaVariant('HOT-SEAT')).toBe('hot-seat');
    expect(parseMyNbaVariant(null)).toBeNull();
    expect(parseMyNbaVariant(undefined)).toBeNull();
    expect(parseMyNbaVariant('rewrite')).toBeNull();
    expect(parseMyNbaVariant('')).toBeNull();
  });
});

describe('save naming', () => {
  it('derives defaults per variant', () => {
    expect(
      defaultSaveName(
        {
          kind: 'franchise',
          seasonKey: seasonKeySchema.parse('2012-13'),
          userTeamId: franchiseIdSchema.parse('okc'),
        },
        'Thunder',
      ),
    ).toBe('Thunder 2012-13');
    expect(
      defaultSaveName(
        {
          kind: 'fantasy-draft',
          seasonKey: seasonKeySchema.parse('1995-96'),
          userTeamId: franchiseIdSchema.parse('chi'),
          playerIds: [playerIdSchema.parse('p1')],
        },
        'Bulls',
      ),
    ).toBe('Bulls 1995-96');
    expect(defaultSaveName({ kind: 'hot-seat', scenarioId: 'okc-2012' }, 'Thunder')).toBe(
      'Thunder — Hot Seat',
    );
    expect(defaultSaveName({ kind: 'historical', scenarioId: 'x' })).toBe('Historical');
  });

  it('prefers a trimmed entered name and caps length', () => {
    const setup = {
      kind: 'franchise',
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: franchiseIdSchema.parse('okc'),
    } as const;
    expect(resolveSaveName('  My   Save ', setup, 'Thunder')).toBe('My Save');
    expect(resolveSaveName('   ', setup, 'Thunder')).toBe('Thunder 2012-13');
    expect(resolveSaveName(null, setup, 'Thunder')).toBe('Thunder 2012-13');
    expect(resolveSaveName('x'.repeat(80), setup).length).toBe(48);
  });
});

describe('isValidMyNbaSetup', () => {
  it('requires the fields each variant needs', () => {
    expect(isValidMyNbaSetup({ kind: 'franchise', seasonKey: '2012-13', userTeamId: 'okc' })).toBe(
      true,
    );
    expect(isValidMyNbaSetup({ kind: 'franchise', seasonKey: '', userTeamId: 'okc' })).toBe(false);
    expect(isValidMyNbaSetup({ kind: 'hot-seat', scenarioId: 'okc-2012' })).toBe(true);
    expect(isValidMyNbaSetup({ kind: 'historical', scenarioId: '' })).toBe(false);
    expect(
      isValidMyNbaSetup({
        kind: 'fantasy-draft',
        seasonKey: '1995-96',
        userTeamId: 'chi',
        playerIds: [],
      }),
    ).toBe(false);
    expect(
      isValidMyNbaSetup({
        kind: 'fantasy-draft',
        seasonKey: '1995-96',
        userTeamId: 'chi',
        playerIds: ['a'],
      }),
    ).toBe(true);
  });
});

describe('slotMetaLabel', () => {
  it('labels a slot by kind and season', () => {
    const slot: MyNbaSaveSummary = {
      runId: 'r1',
      name: 'Thunder 2012-13',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: franchiseIdSchema.parse('okc'),
      kind: 'franchise',
      isActive: true,
    };
    expect(slotMetaLabel(slot)).toBe('Franchise · 2012-13');
  });
});
