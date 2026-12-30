import { describe, expect, test } from 'bun:test';
import type { HotSeatPlayer } from '@hoop-rush/data-contracts';
import {
  attributeComparisons,
  cycleRosterIndex,
  playerNameParts,
  ROSTER_ATTRIBUTE_BASELINE_LABEL,
} from './hot-seat-roster-presenter.js';

function ratings(overrides: Record<string, number> = {}) {
  const base = {
    insideScoring: 60,
    closeShot: 60,
    midrange: 60,
    threePoint: 60,
    freeThrow: 60,
    ballHandling: 60,
    passing: 60,
    offensiveIq: 60,
    offensiveRebound: 60,
    defensiveRebound: 60,
    perimeterDefense: 60,
    interiorDefense: 60,
    steal: 60,
    block: 60,
    defensiveIq: 60,
    speed: 60,
    strength: 60,
    vertical: 60,
    ...overrides,
  };
  return base;
}

function playerWithRatings(overrides: Record<string, number> = {}): HotSeatPlayer {
  return { detailedRatings: ratings(overrides) } as unknown as HotSeatPlayer;
}

describe('hot seat roster presenter', () => {
  test('splits display names into a small first name and oversized surname', () => {
    expect(playerNameParts('Jalen Johnson')).toEqual({
      firstName: 'Jalen',
      lastName: 'Johnson',
    });
    expect(playerNameParts('Michael Carter-Williams')).toEqual({
      firstName: 'Michael',
      lastName: 'Carter-Williams',
    });
    expect(playerNameParts('Wembanyama')).toEqual({
      firstName: '',
      lastName: 'Wembanyama',
    });
  });

  test('compares real attribute groups against a rounded team baseline', () => {
    const star = playerWithRatings({
      insideScoring: 90,
      closeShot: 80,
      threePoint: 84,
      passing: 80,
      ballHandling: 70,
      offensiveIq: 72,
      speed: 80,
      strength: 70,
      vertical: 90,
    });
    const teammate = playerWithRatings({
      insideScoring: 50,
      closeShot: 50,
      threePoint: 60,
      passing: 60,
      ballHandling: 60,
      offensiveIq: 60,
      speed: 60,
      strength: 60,
      vertical: 60,
    });
    const rows = attributeComparisons(star, [star, teammate]);
    expect(rows).toHaveLength(8);
    expect(ROSTER_ATTRIBUTE_BASELINE_LABEL).toBe('Team avg');
    const inside = rows.find((row) => row.key === 'inside');
    expect(inside).toEqual({
      key: 'inside',
      label: 'Inside Scoring',
      value: 85,
      baseline: 68,
      delta: 17,
    });
    expect(rows.find((row) => row.key === 'three')?.baseline).toBe(72);
    expect(rows.find((row) => row.key === 'playmaking')?.value).toBe(74);
    expect(rows.find((row) => row.key === 'athleticism')?.value).toBe(80);
  });

  test('cycles selection forward and backward with wrap-around', () => {
    expect(cycleRosterIndex(0, -1, 5)).toBe(4);
    expect(cycleRosterIndex(4, 1, 5)).toBe(0);
    expect(cycleRosterIndex(2, 1, 5)).toBe(3);
    expect(cycleRosterIndex(0, 1, 0)).toBe(0);
  });
});
