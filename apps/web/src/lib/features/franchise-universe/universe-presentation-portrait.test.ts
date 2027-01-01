import { describe, expect, test } from 'bun:test';
import { generatePlayerAppearance } from '@hoop-rush/engine';
import type { PlayerAppearanceConfig } from '@hoop-rush/data-contracts';
import { appearanceByPlayerIdOf, appearanceWithTeamJersey, teamColorsOf } from './universe-presentation.js';

function generatedAppearance(seed: string): PlayerAppearanceConfig {
  return generatePlayerAppearance({ seed, age: 24 });
}

describe('appearanceByPlayerIdOf', () => {
  test('keys appearances by playerId, restamps jerseys to the current club, and skips historical players', () => {
    const first = generatedAppearance('gen-1-seed');
    const second = generatedAppearance('gen-2-seed');
    const run = {
      players: [
        { playerId: 'gen-1', teamId: 'lakers', appearance: first },
        { playerId: 'hist-1', teamId: 'lakers' },
        { playerId: 'gen-2', teamId: 'celtics', appearance: second },
      ],
    } as Parameters<typeof appearanceByPlayerIdOf>[0];

    const byPlayerId = appearanceByPlayerIdOf(run);
    const lakers = teamColorsOf('lakers');
    const celtics = teamColorsOf('celtics');

    expect(byPlayerId.size).toBe(2);
    expect(byPlayerId.has('hist-1')).toBe(false);
    // Face fields preserved verbatim; only the kit follows the club.
    expect(byPlayerId.get('gen-1')?.hair).toEqual(first.hair);
    expect(byPlayerId.get('gen-1')?.head).toEqual(first.head);
    expect([...(byPlayerId.get('gen-1')?.teamColors ?? [])]).toEqual([lakers.primary, lakers.secondary, '#f3f1eb']);
    expect([...(byPlayerId.get('gen-2')?.teamColors ?? [])]).toEqual([celtics.primary, celtics.secondary, '#f3f1eb']);
  });

  test('a trade restamps the jersey without touching the face', () => {
    const appearance = generatedAppearance('traded-seed');
    const before = appearanceWithTeamJersey({ playerId: 'gen-1', teamId: 'lakers', appearance } as never);
    const after = appearanceWithTeamJersey({ playerId: 'gen-1', teamId: 'celtics', appearance } as never);
    expect(before?.hair).toEqual(after?.hair);
    expect(before?.teamColors).not.toEqual(after?.teamColors);
  });

  test('empty roster yields an empty map', () => {
    const run = { players: [] } as Parameters<typeof appearanceByPlayerIdOf>[0];
    expect(appearanceByPlayerIdOf(run).size).toBe(0);
  });
});
