import { expect, test } from 'bun:test';
import { havocInstanceSeed, seedSchema } from '@hoop-rush/data-contracts';
import { createEngineContext } from '../../sim/kernel.ts';
import { fullCourtTestPreparedSeason } from './draft-test-support.ts';
import { fullCourtTrainingCampSeed, simulateFullCourtTrainingCamp } from './preparation.ts';

test('practice is deterministic, uses its own seed, and leaves the locked season untouched', () => {
  const season = fullCourtTestPreparedSeason({ commandPrefix: 'camp-' }).season;
  const fixture = season.games.find(
    (game) =>
      game.slot === 1 &&
      (game.homeTeamId === season.userTeamId || game.awayTeamId === season.userTeamId),
  );
  if (fixture === undefined) throw new Error('missing opening fixture');
  const opponentTeamId =
    fixture.homeTeamId === season.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
  const seed = fullCourtTrainingCampSeed(season.runSeed, `fcs-${'a'.repeat(32)}`);
  const before = JSON.stringify(season);
  const context = createEngineContext();

  const first = simulateFullCourtTrainingCamp(season, { seed, opponentTeamId }, context);
  const second = simulateFullCourtTrainingCamp(season, { seed, opponentTeamId }, context);

  expect(second).toEqual(first);
  expect(JSON.stringify(season)).toBe(before);
  expect(seed).not.toBe(
    havocInstanceSeed(season.runSeed, 'full-court-regular-game-v1', fixture.gameId),
  );
  expect(first.rotation).toHaveLength(
    season.teams.find((team) => team.teamId === season.userTeamId)?.roster.length ?? 0,
  );
  expect(first.rotation.filter((player) => player.starter)).toHaveLength(5);
  expect(first.rotation.reduce((total, player) => total + player.minutes, 0)).toBeGreaterThan(0);
  expect(first.bench.playersUsed).toBeGreaterThanOrEqual(0);
  expect(first.fatigue.lowestEnergy).toBeLessThanOrEqual(1);
  expect(first.fatigue.tiredPlayers).toBeLessThanOrEqual(first.rotation.length);
});

test('a later camp report id derives a different practice seed', () => {
  const season = fullCourtTestPreparedSeason({ commandPrefix: 'camp-' }).season;
  const left = fullCourtTrainingCampSeed(season.runSeed, `fcs-${'a'.repeat(32)}`);
  const right = fullCourtTrainingCampSeed(season.runSeed, `fcs-${'b'.repeat(32)}`);
  expect(left).not.toBe(right);
  expect(seedSchema.safeParse(left).success).toBe(true);
});
