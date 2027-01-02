import { describe, expect, test } from 'bun:test';
import type { UniverseGamePlayback, UniverseGameResult } from '@hoop-rush/data-contracts';
import {
  formatTapeClock,
  framesForFranchisePlayback,
  framesForUniverseResult,
  framesFromPeriodScores,
  franchisePlaybackSummary,
  initialPlaybackState,
  isPlayoffResultRevealed,
  metaForFranchisePlayback,
  metaForUniverseResult,
  periodLabelFor,
  playbackFacts,
  playbackFrames,
  playbackReducer,
  revealedPlayoffResultForGame,
  revealedPlayoffResultMap,
  revealedPlayoffResults,
  tapePeriodLabel,
} from './game-playback.ts';

function universeResult(over: Record<string, unknown> = {}): UniverseGameResult {
  return {
    gameId: 'ug-test-1',
    phase: 'regular',
    round: 1,
    slot: 1,
    isUserGame: true,
    seed: 'seed-1',
    homeTeamId: 'celtics',
    awayTeamId: 'lakers',
    homeScore: 110,
    awayScore: 100,
    winnerTeamId: 'celtics',
    overtimePeriods: 0,
    home: { teamId: 'celtics', displayName: 'Boston Celtics', players: [] },
    away: { teamId: 'lakers', displayName: 'Los Angeles Lakers', players: [] },
    ...over,
  } as unknown as UniverseGameResult;
}

function playbackResult(periodScores: { home: number[]; away: number[] }, facts: unknown[] = []) {
  return {
    seed: 'seed-1',
    dataVersion: 'v1',
    periodScores,
    facts,
    home: { teamId: 'celtics', displayName: 'Boston Celtics' },
    away: { teamId: 'lakers', displayName: 'Los Angeles Lakers' },
  };
}

/** Tape stat line: index 0 = points, index 12 = turnovers (FULL_COURT_TAPE_STAT_FIELDS). */
function tapeLine(points = 0, turnovers = 0): number[] {
  const line = new Array(14).fill(0);
  line[0] = points;
  line[12] = turnovers;
  return line;
}

function fullCourtPlayer(playerId: string, displayName: string) {
  return {
    playerId,
    displayName,
    seconds: 1800,
    points: 20,
    fieldGoals: { made: 8, attempted: 15 },
    threes: { made: 2, attempted: 5 },
    freeThrows: { made: 2, attempted: 2 },
    rebounds: { total: 9, offensive: 3, defensive: 6 },
    assists: 4,
    steals: 1,
    blocks: 0,
    turnovers: 2,
  };
}

function franchisePlayback(tape: unknown[]): UniverseGamePlayback {
  return {
    result: {
      gameNumber: 7,
      seed: 42,
      home: { teamId: 'celtics', displayName: 'Boston Celtics', box: { points: 110 }, players: [fullCourtPlayer('p-alpha', 'Alpha One')] },
      away: {
        teamId: 'lakers',
        displayName: 'Los Angeles Lakers',
        box: { points: 100 },
        players: [fullCourtPlayer('p-bravo', 'Bravo Nine')],
      },
      periodScores: { home: [30, 25, 28, 27], away: [25, 26, 24, 25] },
      overtimePeriods: 0,
    },
    tape,
  } as unknown as UniverseGamePlayback;
}

describe('period frames', () => {
  test('cumulative Q1–Q4 frames from per-period scores', () => {
    const frames = framesFromPeriodScores({ home: [30, 25, 28, 27], away: [25, 26, 24, 25] });
    expect(frames.map((f) => f.periodLabel)).toEqual(['Start', 'Q1', 'Q2', 'Q3', 'Q4']);
    expect(frames[0]).toMatchObject({ homeScore: 0, awayScore: 0 });
    expect(frames[1]).toMatchObject({ homeScore: 30, awayScore: 25 });
    expect(frames[4]).toMatchObject({ homeScore: 110, awayScore: 100 });
    expect(frames.every((f) => f.source === 'periods')).toBe(true);
  });

  test('overtime periods extend the labels (OT, 2OT) and keep summing', () => {
    const frames = framesFromPeriodScores({ home: [25, 25, 25, 25, 12, 8], away: [25, 25, 25, 25, 12, 8] });
    expect(frames.at(-2)?.periodLabel).toBe('OT');
    expect(frames.at(-1)).toMatchObject({ periodLabel: '2OT', homeScore: 120, awayScore: 120 });
    expect(periodLabelFor(5)).toBe('OT');
    expect(tapePeriodLabel(4)).toBe('OT');
    expect(tapePeriodLabel(0)).toBe('Q1');
  });

  test('universe result without playback yields no frames (honest fallback)', () => {
    expect(framesForUniverseResult(universeResult())).toEqual([]);
    expect(framesForUniverseResult(null)).toEqual([]);
    expect(metaForUniverseResult(universeResult())).toMatchObject({ hasPlayback: false, homeName: 'Boston Celtics' });
  });

  test('universe result with playback yields its recorded period frames and facts', () => {
    const result = universeResult({
      playback: playbackResult({ home: [30, 25, 28, 27], away: [25, 26, 24, 25] }, [
        { kind: 'turnoverMargin', teamId: 'celtics', magnitude: 0.2, evidence: {}, playerIds: [] },
      ]),
    });
    const frames = framesForUniverseResult(result);
    expect(frames).toHaveLength(5);
    expect(frames.at(-1)).toMatchObject({ homeScore: 110, awayScore: 100 });
    expect(playbackFacts(result)).toHaveLength(1);
    expect(metaForUniverseResult(result)?.hasPlayback).toBe(true);
    expect(playbackFrames({ kind: 'universe-result', result })).toEqual(frames);
  });
});

describe('franchise tape frames', () => {
  test('trip frames carry recorded scores, clock, and real scoring deltas', () => {
    const playback = franchisePlayback([
      {
        kind: 'trip',
        period: 0,
        clockSeconds: 660,
        homeScore: 3,
        awayScore: 0,
        offense: 0,
        deltas: [{ playerId: 'p-alpha', line: tapeLine(3) }],
      },
      {
        kind: 'trip',
        period: 0,
        clockSeconds: 600,
        homeScore: 3,
        awayScore: 2,
        offense: 1,
        deltas: [{ playerId: 'p-bravo', line: tapeLine(2) }],
      },
      { kind: 'period', period: 0, homeScore: 30, awayScore: 25 },
    ]);
    const frames = framesForFranchisePlayback(playback);
    expect(frames[1]).toMatchObject({ periodLabel: 'Q1', clockLabel: '11:00', homeScore: 3, awayScore: 0 });
    expect(frames[1]?.headline).toBe('+3 PTS Alpha One');
    expect(frames[2]?.headline).toBe('+2 PTS Bravo Nine');
    expect(frames[3]).toMatchObject({ periodLabel: 'Q1', clockLabel: '0:00', homeScore: 30, awayScore: 25 });
    expect(metaForFranchisePlayback(playback)).toMatchObject({ hasPlayback: true, homeName: 'Boston Celtics' });
    expect(metaForFranchisePlayback(playback)?.sourceLabel).toContain('possession-tape');
  });

  test('a scoreless trip with a turnover delta is labeled from the delta, not invented', () => {
    const playback = franchisePlayback([
      {
        kind: 'trip',
        period: 1,
        clockSeconds: 300,
        homeScore: 30,
        awayScore: 25,
        offense: 0,
        deltas: [{ playerId: 'p-alpha', line: tapeLine(0, 1) }],
      },
    ]);
    const frames = framesForFranchisePlayback(playback);
    expect(frames[1]).toMatchObject({ periodLabel: 'Q2', clockLabel: '5:00', headline: 'Alpha One turnover' });
  });

  test('tape without trips falls back to recorded period frames', () => {
    const playback = franchisePlayback([
      { kind: 'substitution', period: 0, clockSeconds: 600, side: 0, outPlayerId: 'p-alpha', inPlayerId: 'p-x', reason: 'fatigue' },
    ]);
    const frames = framesForFranchisePlayback(playback);
    expect(frames.map((f) => f.periodLabel)).toEqual(['Start', 'Q1', 'Q2', 'Q3', 'Q4']);
    expect(frames.at(-1)).toMatchObject({ homeScore: 110, awayScore: 100 });
    expect(framesForFranchisePlayback(null)).toEqual([]);
  });

  test('franchise summary adapter reads the recorded boxes only', () => {
    const summary = franchisePlaybackSummary(franchisePlayback([]), 'playoff');
    expect(summary).toMatchObject({ phase: 'playoff', homeTeamId: 'celtics', awayTeamId: 'lakers', homePoints: 110, awayPoints: 100 });
    expect(summary.boxScore).toHaveLength(2);
    expect(summary.boxScore?.[0]).toMatchObject({ playerId: 'p-alpha', teamId: 'celtics', points: 20, fgm: 8, rebounds: 9 });
    expect(summary.boxScore?.[1]).toMatchObject({ playerId: 'p-bravo', teamId: 'lakers' });
  });
});

describe('playback reducer', () => {
  test('play/pause/toggle and step clamping', () => {
    let s = initialPlaybackState();
    s = playbackReducer(s, { type: 'play' }, 5);
    expect(s).toEqual({ index: 0, playing: true });
    s = playbackReducer(s, { type: 'next' }, 5);
    expect(s.index).toBe(1);
    s = playbackReducer(s, { type: 'prev' }, 5);
    expect(s.index).toBe(0);
    s = playbackReducer(s, { type: 'prev' }, 5);
    expect(s.index).toBe(0);
    s = playbackReducer(s, { type: 'toggle' }, 5);
    expect(s.playing).toBe(false);
    s = playbackReducer(s, { type: 'toggle' }, 5);
    expect(s.playing).toBe(true);
  });

  test('tick advances and stops paused at the final frame', () => {
    let s = { index: 3, playing: true };
    s = playbackReducer(s, { type: 'tick' }, 5);
    expect(s).toEqual({ index: 4, playing: false });
    s = playbackReducer(s, { type: 'tick' }, 5);
    expect(s).toEqual({ index: 4, playing: false });
  });

  test('restart and seek clamp to the timeline', () => {
    let s = playbackReducer({ index: 4, playing: true }, { type: 'restart' }, 5);
    expect(s).toEqual({ index: 0, playing: false });
    s = playbackReducer(s, { type: 'seek', index: 99 }, 5);
    expect(s.index).toBe(4);
    s = playbackReducer(s, { type: 'seek', index: -3 }, 5);
    expect(s.index).toBe(0);
    expect(playbackReducer(s, { type: 'play' }, 0)).toEqual({ index: 0, playing: false });
    expect(playbackReducer(s, { type: 'play' }, 1).playing).toBe(false);
  });
});

describe('revealed playoff filtering', () => {
  const r1 = universeResult({ gameId: 'upg-r1', phase: 'playoff', round: 1 });
  const r2 = universeResult({ gameId: 'upg-r2', phase: 'playoff', round: 2 });
  const regular = universeResult({ gameId: 'ug-reg', phase: 'regular', round: 1 });

  test('only playoff results in revealed rounds pass', () => {
    expect(revealedPlayoffResults([r1, r2, regular], 1)).toEqual([r1]);
    expect(isPlayoffResultRevealed(r2, 2)).toBe(true);
    expect(isPlayoffResultRevealed(r2, 1)).toBe(false);
    expect(isPlayoffResultRevealed(r1, null)).toBe(false);
    expect(isPlayoffResultRevealed(regular, 4)).toBe(false);
  });

  test('map + per-game lookup can never surface an unrevealed score', () => {
    const all = new Map([
      [r1.gameId, r1],
      [r2.gameId, r2],
    ]);
    expect([...revealedPlayoffResultMap([r1, r2], 1).keys()]).toEqual(['upg-r1']);
    expect(revealedPlayoffResultForGame(all, 'upg-r1', 1)).toBe(r1);
    expect(revealedPlayoffResultForGame(all, 'upg-r2', 1)).toBeNull();
    expect(revealedPlayoffResultForGame(all, 'upg-r2', null)).toBeNull();
    expect(revealedPlayoffResultForGame(all, 'missing', 4)).toBeNull();
  });
});

describe('clock formatting', () => {
  test('remaining-seconds clock renders m:ss', () => {
    expect(formatTapeClock(720)).toBe('12:00');
    expect(formatTapeClock(65)).toBe('1:05');
    expect(formatTapeClock(0)).toBe('0:00');
    expect(formatTapeClock(599.9)).toBe('9:59');
  });
});
