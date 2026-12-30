import { expect, test } from 'bun:test';
import type { GameResult, PlayerId } from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import GamecastRecap from './GamecastRecap.svelte';
import type { GamecastRecordedGame, GamecastPlayer } from './gamecast-types';

function playerLine(playerId: string, displayName: string, minutes: number, points: number) {
  return {
    playerId: playerId as PlayerId,
    displayName,
    minutes,
    points,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
  };
}

function teamOf(players: ReturnType<typeof playerLine>[], points: number) {
  return {
    players,
    box: {
      points,
      rebounds: { total: 0 },
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fouls: 0,
      fieldGoals: { made: 0, attempted: 0 },
      threes: { made: 0, attempted: 0 },
      freeThrows: { made: 0, attempted: 0 },
    },
  };
}

function fixture(): {
  output: GamecastRecordedGame;
  players: Record<string, GamecastPlayer>;
} {
  const home = teamOf(
    [
      playerLine('p-1', 'Bench Guard', 12, 4),
      playerLine('p-2', 'Star Guard', 38, 29),
      playerLine('p-3', 'Wing', 26, 11),
    ],
    44,
  );
  const away = teamOf([playerLine('p-4', 'Opponent', 40, 40)], 40);
  const players: Record<string, GamecastPlayer> = {};
  for (const line of [...home.players, ...away.players]) {
    players[line.playerId] = { playerId: line.playerId, displayName: line.displayName };
  }
  return {
    players,
    output: {
      gameNumber: 1,
      homeParticipantId: 'p1',
      awayParticipantId: 'p2',
      result: {
        gameNumber: 1,
        winner: 'home',
        home,
        away,
        facts: [],
      } as unknown as GameResult,
      tape: [],
    },
  };
}

test('puts Continue and Watch again at the top and sorts box scores by minutes', () => {
  const { output, players } = fixture();
  const { body } = render(GamecastRecap, {
    props: {
      output,
      localParticipantId: 'p1',
      players,
      readyCountdownMs: null,
      localReady: false,
      awaitingContinue: true,
      oncontinue: () => {},
      onready: () => {},
      onreplay: () => {},
    },
  });

  const headEnd = body.indexOf('</header>');
  expect(headEnd).toBeGreaterThan(0);
  expect(body.slice(0, headEnd)).toContain('head-replay');
  expect(body.slice(0, headEnd)).toContain('Watch again');
  expect(body.slice(0, headEnd)).toContain('head-actions');
  expect(body.slice(0, headEnd)).toContain('Continue');
  expect(body).not.toContain('class="ready"');

  const star = body.indexOf('Star Guard');
  const wing = body.indexOf('Wing');
  const bench = body.indexOf('Bench Guard');
  expect(star).toBeGreaterThan(0);
  expect(star).toBeLessThan(wing);
  expect(wing).toBeLessThan(bench);
});
