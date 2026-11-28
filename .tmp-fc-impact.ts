import { createEngineContext } from './packages/engine/src/sim/kernel.ts';
import { runFullCourtGame } from './packages/engine/src/modes/full-court/game.ts';
import {
  fullCourtTestInput,
  fullCourtTestRoster,
} from './packages/engine/src/modes/full-court/game-test-support.ts';

const context = createEngineContext();
const awayRoster = fullCourtTestRoster('impact-away', 9, () => ({
  rating: 78,
  minutesPerGame: 30,
}));

function run(label: string, starters: number, bench: number): void {
  const roster = fullCourtTestRoster(`impact-${label}`, 9, (index) => ({
    rating: index < 5 ? 88 : 55,
    minutesPerGame: index < 5 ? 36 : 18,
  }));
  const minuteTargets = Object.fromEntries(
    roster.map((player, index) => [player.playerId, index < 5 ? starters : bench]),
  );
  const rotation = {
    startingFive: roster.slice(0, 5).map((player) => player.playerId),
    minuteTargets,
  };
  const availability = roster.map((player) => ({
    playerId: player.playerId,
    available: true,
    staminaRating: 75,
  }));
  let margin = 0;
  let homePoints = 0;
  let awayPoints = 0;
  let q4 = 0;
  let aq4 = 0;
  let starterMinutes = 0;
  let endEnergy = 0;
  const N = 400;
  for (let seed = 0; seed < N; seed += 1) {
    const game = fullCourtTestInput({
      seed: `impact-${label}-${String(seed)}`,
      homeRoster: roster,
      awayRoster,
      homeRotation: rotation,
      homeAvailability: availability,
    });
    const { result } = runFullCourtGame(game, context);
    const hp = result.periodScores.home.reduce((sum, value) => sum + value, 0);
    const ap = result.periodScores.away.reduce((sum, value) => sum + value, 0);
    margin += hp - ap;
    homePoints += hp;
    awayPoints += ap;
    q4 += result.periodScores.home[3] ?? 0;
    aq4 += result.periodScores.away[3] ?? 0;
    starterMinutes += result.home.players
      .slice(0, 5)
      .reduce((sum, player) => sum + player.minutes, 0);
    endEnergy +=
      result.home.players.slice(0, 5).reduce((sum, player) => sum + player.energyRemaining, 0) / 5;
  }
  console.log(
    JSON.stringify({
      label,
      margin: +(margin / N).toFixed(2),
      home: +(homePoints / N).toFixed(1),
      away: +(awayPoints / N).toFixed(1),
      q4: +(q4 / N).toFixed(1),
      aq4: +(aq4 / N).toFixed(1),
      starterMinutes: +(starterMinutes / N).toFixed(1),
      endEnergy: +(endEnergy / N).toFixed(3),
    }),
  );
}

run('34-17.5', 34, 17.5);
run('40-10', 40, 10);
run('44-5', 44, 5);
run('48-0', 48, 0);
