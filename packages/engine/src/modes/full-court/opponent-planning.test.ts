import { expect, test } from 'bun:test';
import { runFullCourtGameWithHealth } from './health.ts';
import { createEngineContext } from '../../sim/kernel.ts';
import { simulateFullCourtGame } from './game.ts';
import { fullCourtTestInput, fullCourtTestRoster, fullCourtTestSeed } from './game-test-support.ts';
import { planFullCourtOpponent, projectFullCourtMatchup } from './opponent-planning.ts';

test('projected scores and strength differences track seeded Full Court games', () => {
  const context = createEngineContext();
  const comparisons = [62, 74, 86].map((rating) => {
    const input = fullCourtTestInput({
      seed: 'projection',
      homeRoster: fullCourtTestRoster('projection-home', 9, (index) => ({
        rating: rating - index,
      })),
      awayRoster: fullCourtTestRoster('projection-away', 9, (index) => ({ rating: 74 - index })),
    });
    const home = {
      ...input.home,
      tactics: { pace: 'balanced', offense: 'interior', defense: 'pressure' } as const,
    };
    const predicted = projectFullCourtMatchup(home, input.away, input.profile);
    let homePoints = 0;
    let awayPoints = 0;
    const samples = 48;
    for (let index = 0; index < samples; index++) {
      const result = simulateFullCourtGame(
        {
          ...input,
          home,
          seed: fullCourtTestSeed(`projection-${String(index)}`),
        },
        context,
      );
      homePoints += result.home.box.points / samples;
      awayPoints += result.away.box.points / samples;
    }
    expect(Math.abs(predicted.home - homePoints)).toBeLessThan(9);
    expect(Math.abs(predicted.away - awayPoints)).toBeLessThan(9);
    expect(Math.abs(predicted.home - predicted.away - homePoints + awayPoints)).toBeLessThan(11);
    return { projected: predicted.home - predicted.away, simulated: homePoints - awayPoints };
  });
  const [weak, even, strong] = comparisons;
  if (weak === undefined || even === undefined || strong === undefined) {
    throw new Error('Expected three matchup comparisons');
  }
  expect(strong.projected).toBeGreaterThan(even.projected);
  expect(even.projected).toBeGreaterThan(weak.projected);
  expect(strong.simulated).toBeGreaterThan(even.simulated);
  expect(even.simulated).toBeGreaterThan(weak.simulated);
});

test('projection tracks pace and asymmetric depth against paired full games', () => {
  const context = createEngineContext();
  const input = fullCourtTestInput({
    seed: 'pace-and-depth',
    homeRoster: fullCourtTestRoster('short-rotation', 6, (index) => ({
      rating: index === 5 ? 66 : 81,
      minutesPerGame: 33,
    })),
    awayRoster: fullCourtTestRoster('deep-rotation', 12, (index) => ({
      rating: 81 - index,
      minutesPerGame: 29,
    })),
  });
  const comparisons = (['slow', 'fast'] as const).map((pace) => {
    const home = {
      ...input.home,
      tactics: { pace, offense: 'ball-movement', defense: 'balanced' } as const,
    };
    const away = {
      ...input.away,
      tactics: { pace, offense: 'perimeter', defense: 'protect-paint' } as const,
    };
    const prediction = projectFullCourtMatchup(home, away, input.profile);
    let homePoints = 0;
    let awayPoints = 0;
    const samples = 48;
    for (let index = 0; index < samples; index++) {
      const result = simulateFullCourtGame(
        {
          ...input,
          home,
          away,
          seed: fullCourtTestSeed(`pace-and-depth-${String(index)}`),
        },
        context,
      );
      homePoints += result.home.box.points / samples;
      awayPoints += result.away.box.points / samples;
    }
    expect(Math.abs(prediction.home - homePoints)).toBeLessThan(9);
    expect(Math.abs(prediction.away - awayPoints)).toBeLessThan(9);
    expect(Math.abs(prediction.home - prediction.away - homePoints + awayPoints)).toBeLessThan(9);
    return { projected: prediction.home + prediction.away, simulated: homePoints + awayPoints };
  });
  const [slow, fast] = comparisons;
  if (slow === undefined || fast === undefined) throw new Error('Expected both pace comparisons');
  expect(fast.projected).toBeGreaterThan(slow.projected);
  expect(fast.simulated).toBeGreaterThan(slow.simulated);
});

test('opponent plans are deterministic and improve the projected matchup', () => {
  const input = fullCourtTestInput({
    seed: 'planning',
    homeRoster: fullCourtTestRoster('planner', 10, (index) => ({ rating: index < 5 ? 60 : 88 })),
  });
  const home = {
    ...input.home,
    rotation: { startingFive: input.home.roster.slice(0, 5).map((player) => player.playerId) },
  };
  const planned = planFullCourtOpponent(home, [input.away], input.profile);
  const before = projectFullCourtMatchup(home, input.away, input.profile);
  const after = projectFullCourtMatchup(planned, input.away, input.profile);
  expect(planned).toEqual(planFullCourtOpponent(home, [input.away], input.profile));
  expect(planned.roster).toBe(home.roster);
  expect(after.home - after.away).toBeGreaterThan(before.home - before.away + 0.5);

  const context = createEngineContext();
  let pairedGain = 0;
  // 512 paired samples: at 128 the simulated gain (~+0.7/game true value) is
  // within noise of zero; the projection assertion above carries the signal.
  const samples = 512;
  for (let index = 0; index < samples; index++) {
    const seed = fullCourtTestSeed(`loadout-${String(index)}`);
    const baselineGame = simulateFullCourtGame({ ...input, seed, home }, context);
    const plannedGame = simulateFullCourtGame({ ...input, seed, home: planned }, context);
    pairedGain +=
      plannedGame.home.box.points -
      plannedGame.away.box.points -
      (baselineGame.home.box.points - baselineGame.away.box.points);
  }
  expect(pairedGain / samples).toBeGreaterThan(0);
});

test('fixture planning chooses available starters and preserves replay parity', () => {
  const input = fullCourtTestInput({
    seed: 'available-opponent-lineup',
    homeRoster: fullCourtTestRoster('opponent', 12, (index) => ({
      rating: index < 5 ? 60 : 90,
    })),
  });
  const home = {
    ...input.home,
    rotation: { startingFive: input.home.roster.slice(0, 5).map((player) => player.playerId) },
  };
  const unavailable = home.roster.at(-1)?.playerId;
  if (unavailable === undefined) throw new Error('Expected a player to rest');
  const game = { ...input, home };
  const options = {
    restingPlayerIds: { home: [unavailable] },
  };
  const context = createEngineContext();
  const baseline = runFullCourtGameWithHealth(game, 0, context, options);
  const planned = runFullCourtGameWithHealth(game, 0, context, {
    ...options,
    opponentPlanningSide: 'home',
  });
  if (baseline.kind !== 'played' || planned.kind !== 'played') {
    throw new Error('Expected both games to be played');
  }
  const starters = planned.result.home.players.filter((player) => player.startedGame);
  expect(starters.map((player) => player.playerId).sort()).toEqual(
    home.roster
      .slice(5, 10)
      .map((player) => player.playerId)
      .sort(),
  );
  expect(
    planned.result.away.players
      .filter((player) => player.startedGame)
      .map(({ playerId }) => playerId),
  ).toEqual(
    baseline.result.away.players
      .filter((player) => player.startedGame)
      .map(({ playerId }) => playerId),
  );
  const recorded = runFullCourtGameWithHealth(game, 0, context, {
    ...options,
    opponentPlanningSide: 'home',
    record: true,
  });
  if (recorded.kind !== 'played') throw new Error('Expected a recorded game');
  expect(recorded.result).toEqual(planned.result);
});
