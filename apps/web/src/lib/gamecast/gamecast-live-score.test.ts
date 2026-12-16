import { expect, test } from 'bun:test';
import { gamecastLiveScore } from './gamecast-live-score.js';

const result = { home: { box: { points: 110 } }, away: { box: { points: 98 } } };
const frame = { homeScore: 40, awayScore: 35 };

test('reads the frame score while live, swapping sides for an away user', () => {
  expect(gamecastLiveScore(result, 'home', frame, false)).toEqual({
    userScore: 40,
    opponentScore: 35,
    leader: 'local',
  });
  expect(gamecastLiveScore(result, 'away', frame, false)).toEqual({
    userScore: 35,
    opponentScore: 40,
    leader: 'opponent',
  });
  expect(gamecastLiveScore(result, 'home', undefined, false)).toEqual({
    userScore: 0,
    opponentScore: 0,
    leader: null,
  });
});

test('reads the audited box points once finished, ignoring the frame', () => {
  expect(gamecastLiveScore(result, 'home', frame, true)).toEqual({
    userScore: 110,
    opponentScore: 98,
    leader: 'local',
  });
  expect(gamecastLiveScore(result, 'away', frame, true)).toEqual({
    userScore: 98,
    opponentScore: 110,
    leader: 'opponent',
  });
});
