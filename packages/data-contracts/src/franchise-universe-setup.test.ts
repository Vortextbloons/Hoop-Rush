import { describe, expect, test } from 'bun:test';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { myNbaSetupSchema } from './franchise-universe-setup.ts';

describe('myNbaSetupSchema', () => {
  test('parses every MyNBA starting variant', () => {
    expect(
      myNbaSetupSchema.parse({
        kind: 'franchise',
        seasonKey: '2012-13',
        userTeamId: 'kings',
      }),
    ).toEqual({
      kind: 'franchise',
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: franchiseIdSchema.parse('kings'),
    });
    expect(myNbaSetupSchema.parse({ kind: 'hot-seat', scenarioId: 'okc-2012' })).toEqual({
      kind: 'hot-seat',
      scenarioId: 'okc-2012',
    });
    expect(
      myNbaSetupSchema.parse({
        kind: 'fantasy-draft',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        playerIds: ['p-one', 'p-two'],
      }),
    ).toEqual({
      kind: 'fantasy-draft',
      seasonKey: seasonKeySchema.parse('2012-13'),
      userTeamId: franchiseIdSchema.parse('thunder'),
      playerIds: [playerIdSchema.parse('p-one'), playerIdSchema.parse('p-two')],
    });
  });

  test('rejects unknown kinds, bad ids and duplicate fantasy picks', () => {
    expect(myNbaSetupSchema.safeParse({ kind: 'sandbox' }).success).toBe(false);
    // The retired historical kind no longer parses as a setup.
    expect(
      myNbaSetupSchema.safeParse({ kind: 'historical', scenarioId: '1985-86-celtics' }).success,
    ).toBe(false);
    expect(
      myNbaSetupSchema.safeParse({
        kind: 'franchise',
        seasonKey: '2012',
        userTeamId: 'kings',
      }).success,
    ).toBe(false);
    expect(
      myNbaSetupSchema.safeParse({
        kind: 'hot-seat',
        scenarioId: 'not-a-scenario',
      }).success,
    ).toBe(false);
    expect(
      myNbaSetupSchema.safeParse({
        kind: 'fantasy-draft',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        playerIds: ['p-one', 'p-one'],
      }).success,
    ).toBe(false);
    expect(
      myNbaSetupSchema.safeParse({
        kind: 'fantasy-draft',
        seasonKey: '2012-13',
        userTeamId: 'thunder',
        playerIds: [],
      }).success,
    ).toBe(false);
  });
});
