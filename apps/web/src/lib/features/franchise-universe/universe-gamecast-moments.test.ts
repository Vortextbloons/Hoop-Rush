import { describe, expect, test } from 'bun:test';
import type { FullCourtTapeEvent, HotSeatGamePlayback } from '@hoop-rush/data-contracts';
import { buildHotSeatGamecastTimeline } from './hot-seat-gamecast-moments.js';

const HOME_UNIT = ['h1', 'h2', 'h3', 'h4', 'h5'];
const AWAY_UNIT = ['a1', 'a2', 'a3', 'a4', 'a5'];

function trip(
  period: number,
  clockSeconds: number,
  offense: 0 | 1,
  homeScore: number,
  awayScore: number,
): FullCourtTapeEvent {
  return {
    kind: 'trip',
    period,
    clockSeconds,
    secondsElapsed: 0,
    offense,
    ended: true,
    nextPossessionStart: 'neutral',
    homeScore,
    awayScore,
    homeUnit: HOME_UNIT,
    awayUnit: AWAY_UNIT,
  };
}

function periodStart(period: number, homeScore: number, awayScore: number): FullCourtTapeEvent {
  return { kind: 'period', period, homeScore, awayScore };
}

interface FixtureOptions {
  readonly homePoints?: number;
  readonly awayPoints?: number;
  readonly overtimePeriods?: number;
  readonly homeName?: string;
  readonly awayName?: string;
}

function makeGame(
  tape: readonly FullCourtTapeEvent[],
  options: FixtureOptions = {},
): Pick<HotSeatGamePlayback, 'result' | 'tape'> {
  const homePoints = options.homePoints ?? 100;
  const awayPoints = options.awayPoints ?? 98;
  const overtimePeriods = options.overtimePeriods ?? 0;
  const periods = 4 + overtimePeriods;
  const result = {
    home: {
      teamId: 'okc',
      displayName: options.homeName ?? 'Oklahoma City Thunder',
      box: { points: homePoints },
    },
    away: {
      teamId: 'mia',
      displayName: options.awayName ?? 'Miami Heat',
      box: { points: awayPoints },
    },
    periodScores: {
      home: Array.from({ length: periods }, () => 0),
      away: Array.from({ length: periods }, () => 0),
    },
    overtimePeriods,
    winner: homePoints > awayPoints ? 'home' : 'away',
  } as unknown as HotSeatGamePlayback['result'];
  return { result, tape: [...tape] };
}

describe('Hot Seat gamecast moments', () => {
  test('tracks a scoring run for the user and resets it when the opponent scores', () => {
    const game = makeGame([
      trip(0, 700, 0, 2, 0),
      trip(0, 680, 0, 5, 0),
      trip(0, 660, 0, 8, 0),
      trip(0, 640, 1, 8, 2),
      trip(0, 620, 0, 11, 2),
      trip(0, 600, 0, 14, 2),
      trip(0, 580, 0, 14, 2),
      trip(0, 560, 0, 16, 2),
    ]);
    const timeline = buildHotSeatGamecastTimeline(game, 'home');

    expect(timeline.stateAt(3, false).run).toEqual({
      side: 'user',
      points: 8,
      label: '8–0 run',
    });
    expect(timeline.stateAt(4, false).run).toBeNull();
    expect(timeline.stateAt(6, false).run).toEqual({
      side: 'user',
      points: 6,
      label: '6–0 run',
    });
    expect(timeline.stateAt(8, false).run).toEqual({
      side: 'user',
      points: 8,
      label: '8–0 run',
    });
    expect(timeline.stateAt(8, true).run).toBeNull();
  });

  test('flags a lead change, flips perspective for an away user, and expires after its window', () => {
    const game = makeGame([
      trip(0, 600, 0, 10, 8),
      trip(0, 570, 1, 10, 11),
      trip(0, 540, 0, 10, 11),
      trip(0, 520, 0, 10, 11),
      trip(0, 500, 0, 10, 11),
      trip(0, 480, 0, 10, 11),
      trip(0, 460, 0, 10, 11),
      trip(0, 440, 0, 10, 11),
      trip(0, 420, 0, 10, 11),
      trip(0, 400, 0, 10, 11),
    ]);

    const homeTimeline = buildHotSeatGamecastTimeline(game, 'home');
    const homeMoment = homeTimeline.stateAt(2, false).moment;
    expect(homeMoment).toEqual({
      id: 'lead-change:2',
      kind: 'lead-change',
      kicker: 'Lead change',
      title: 'Miami Heat take the lead',
      detail: '10–11 · Q1 9:30',
      side: 'opponent',
    });
    expect(homeTimeline.stateAt(4, false).moment?.id).toBe('lead-change:2');
    expect(homeTimeline.stateAt(5, false).moment).toBeNull();

    const awayTimeline = buildHotSeatGamecastTimeline(game, 'away');
    const awayMoment = awayTimeline.stateAt(2, false).moment;
    expect(awayMoment?.side).toBe('user');
    expect(awayMoment?.title).toBe('Miami Heat take the lead');
    expect(awayMoment?.detail).toBe('11–10 · Q1 9:30');
  });

  test('turns a last-second go-ahead basket into a buzzer beater and final note', () => {
    const game = makeGame(
      [
        trip(3, 300, 0, 98, 0),
        trip(3, 30, 1, 98, 100),
        trip(3, 1, 0, 101, 100),
        {
          kind: 'substitution',
          period: 3,
          clockSeconds: 0,
          side: 1,
          outPlayerId: 'a1',
          inPlayerId: 'a6',
          reason: 'closing-five',
        },
      ],
      { homePoints: 101, awayPoints: 100 },
    );
    const timeline = buildHotSeatGamecastTimeline(game, 'home');

    const live = timeline.stateAt(3, false);
    expect(live.moment).toEqual({
      id: 'buzzer-beater:3',
      kind: 'buzzer-beater',
      kicker: 'Buzzer beater',
      title: 'Oklahoma City Thunder beat the horn',
      detail: '101–100 · Q4 0:01',
      side: 'user',
    });
    expect(live.run).toBeNull();

    const final = timeline.stateAt(3, true);
    expect(final.moment).toBeNull();
    expect(final.final).toEqual({
      outcome: 'win',
      score: '101–100',
      notes: ['Buzzer beater'],
    });

    const awayFinal = buildHotSeatGamecastTimeline(game, 'away').stateAt(3, true).final;
    expect(awayFinal).toEqual({
      outcome: 'loss',
      score: '100–101',
      notes: ['Buzzer beater'],
    });
  });

  test('flags a late tie and keeps clutch state scoped to the last two minutes', () => {
    const game = makeGame([
      trip(3, 200, 1, 0, 101),
      trip(3, 90, 0, 101, 101),
      trip(3, 80, 0, 101, 101),
    ]);
    const timeline = buildHotSeatGamecastTimeline(game, 'home');
    const state = timeline.stateAt(2, false);

    expect(state.moment).toEqual({
      id: 'tie:2',
      kind: 'tie',
      kicker: 'Tied up',
      title: 'All square at 101',
      detail: 'Q4 1:30',
      side: null,
    });
    expect(state.clutch).toBe(true);

    const notClutch = makeGame([trip(3, 100, 0, 80, 0), trip(3, 100, 1, 80, 86)]);
    expect(buildHotSeatGamecastTimeline(notClutch, 'home').stateAt(2, false).clutch).toBe(false);
  });

  test('calls overtime when regulation ends tied and opens the extra period', () => {
    const game = makeGame(
      [trip(3, 0, 0, 98, 98), periodStart(4, 98, 98), trip(4, 250, 0, 98, 98)],
      { homePoints: 110, awayPoints: 108, overtimePeriods: 1 },
    );
    const timeline = buildHotSeatGamecastTimeline(game, 'home');

    expect(timeline.stateAt(1, false).moment).toEqual({
      id: 'quarter:1',
      kind: 'quarter',
      kicker: 'End of Q4',
      title: '98–98',
      detail: 'Tied game',
      side: null,
    });
    expect(timeline.stateAt(2, false).moment).toEqual({
      id: 'overtime:2',
      kind: 'overtime',
      kicker: 'Overtime',
      title: 'Extra period',
      detail: 'Tied at 98–98',
      side: null,
    });
    expect(timeline.stateAt(3, false).moment?.kind).toBe('overtime');
    expect(timeline.stateAt(3, true).final).toEqual({
      outcome: 'win',
      score: '110–108',
      notes: ['Overtime'],
    });
  });

  test('spots the end of a quarter even when substitutions follow the final trip', () => {
    const game = makeGame([
      trip(0, 300, 0, 24, 20),
      trip(0, 0, 1, 24, 22),
      {
        kind: 'substitution',
        period: 0,
        clockSeconds: 0,
        side: 0,
        outPlayerId: 'h1',
        inPlayerId: 'h6',
        reason: 'closing-five',
      },
      periodStart(1, 24, 22),
    ]);
    const timeline = buildHotSeatGamecastTimeline(game, 'home');

    expect(timeline.stateAt(2, false).moment).toEqual({
      id: 'quarter:2',
      kind: 'quarter',
      kicker: 'End of Q1',
      title: '24–22',
      detail: 'Oklahoma City Thunder leads by 2',
      side: null,
    });
  });

  test('surfaces in-game injuries as a broadcast moment and final note', () => {
    const game = makeGame([
      trip(0, 600, 0, 10, 8),
      {
        kind: 'substitution',
        period: 0,
        clockSeconds: 570,
        side: 0,
        outPlayerId: 'h1',
        inPlayerId: 'h6',
        reason: 'injury',
      },
    ]);
    (game.result.home as unknown as { players: unknown[] }).players = [
      { playerId: 'h1', displayName: 'Kevin Durant' },
    ];
    const timeline = buildHotSeatGamecastTimeline(game, 'home');
    expect(timeline.stateAt(2, false).moment).toEqual({
      id: 'injury:2',
      kind: 'injury',
      kicker: 'Injury',
      title: 'Kevin Durant injured',
      detail: 'Q1 9:30 · forced out',
      side: 'user',
    });
    expect(timeline.stateAt(2, true).final?.notes).toContain('Injury: Kevin Durant');
  });

  test('shows the quarter score line when a quarter closes without a bigger moment', () => {
    const game = makeGame([
      trip(0, 500, 0, 24, 18),
      trip(0, 300, 1, 24, 22),
      trip(0, 0, 0, 24, 22),
    ]);
    const timeline = buildHotSeatGamecastTimeline(game, 'home');
    const state = timeline.stateAt(3, false);

    expect(state.moment).toEqual({
      id: 'quarter:3',
      kind: 'quarter',
      kicker: 'End of Q1',
      title: '24–22',
      detail: 'Oklahoma City Thunder leads by 2',
      side: null,
    });
  });
});
