import { describe, expect, test } from 'bun:test';
import { createFullCourtSeasonCheckpoint } from '@hoop-rush/engine';
import { buildFullCourtSeasonCalendar } from './full-court-season-calendar.ts';
import { fullCourtUserSchedule } from './full-court-season-presenter.ts';
import { fullCourtTestSeasonLock } from './full-court-test-support.ts';

const lock = fullCourtTestSeasonLock();

describe('fullCourtUserSchedule day offsets', () => {
  test('carries the locked fixture day offset for display', () => {
    const schedule = fullCourtUserSchedule(lock, []);
    expect(schedule).toHaveLength(82);
    const fixture = lock.season.games.find(
      (game) =>
        game.slot === schedule[0]?.slot &&
        (game.homeTeamId === lock.season.userTeamId || game.awayTeamId === lock.season.userTeamId),
    );
    expect(schedule[0]?.dayOffset).toBe(fixture?.dayOffset);
    expect(schedule[0]?.slot).toBe(1);
  });
});

describe('buildFullCourtSeasonCalendar', () => {
  test('anchors dates on 2024 and marks next/latest games', () => {
    const all = fullCourtUserSchedule(lock, []);
    const first = all[0];
    if (first === undefined) throw new Error('Missing first schedule cell');
    const played = [
      {
        ...first,
        result: {
          won: true,
          forfeit: false,
          doubleForfeit: false,
          userPoints: 110,
          opponentPoints: 100,
          scoreLabel: '110–100',
          compactLabel: '110–100',
        },
      },
    ];
    const calendar = buildFullCourtSeasonCalendar({
      schedule: [...played, ...all.slice(1)],
      selectedSlot: 2,
    });
    expect(calendar.games).toHaveLength(82);
    expect(calendar.games[0]).toMatchObject({ slot: 1, result: 'win', scoreLabel: '110–100' });
    expect(calendar.games[1]).toMatchObject({ slot: 2, selected: true, result: null });
    expect(calendar.nextGame?.slot).toBe(2);
    expect(calendar.latestGame?.slot).toBe(1);
    expect(calendar.months[0]).toMatchObject({ key: '2024-10', shortLabel: 'Oct', meta: '1–0' });
  });

  test('checkpoint exposes the same fixture days for the opening slot', () => {
    const checkpoint = createFullCourtSeasonCheckpoint(lock);
    expect(checkpoint.completedThroughSlot).toBe(0);
    const calendar = buildFullCourtSeasonCalendar({ schedule: fullCourtUserSchedule(lock, []) });
    expect(calendar.nextGame?.slot).toBe(1);
    expect(calendar.latestGame).toBeNull();
  });
});
