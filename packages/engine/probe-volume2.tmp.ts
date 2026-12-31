// Throwaway before/after probe for the volume-efficiency tuner.
// Same teams run before and after the change; compare star TS% / team TS%.
import { seedSchema } from '@hoop-rush/data-contracts';
import {
  buildGameSimulationInput,
  buildSimulationPlayer,
  seedFromString,
} from '@hoop-rush/test-fixtures';
import { createEngineContext } from './src/sim/kernel.ts';
import { simulateLeagueGame } from './src/league/season.ts';
import { fullCourtTestPlayer } from './src/league-game/game-test-support.ts';
import type { SimulationPlayer } from '@hoop-rush/data-contracts';

const ctx = createEngineContext();
const profile = buildGameSimulationInput().profile;

function ts(pts: number, fga: number, fta: number): number {
  const d = 2 * (fga + 0.44 * fta);
  return d > 0 ? (pts / d) * 100 : 0;
}

/** Player with a set historical baseline: att36 = fgaPerGame at 36 mpg. */
function mk(
  prefix: string,
  index: number,
  opts: { rating: number; att36: number; usageRate: number },
): SimulationPlayer {
  const p = fullCourtTestPlayer({
    prefix,
    index,
    rating: opts.rating,
    minutesPerGame: 36,
    gamesPlayed: 70,
    usageRate: opts.usageRate,
  });
  return buildSimulationPlayer({
    ...p,
    tendencies: { ...p.tendencies, shotRate: Math.round(opts.att36 * 2.2), usageRate: opts.usageRate },
    anchors: p.anchors
      ? { ...p.anchors, fieldGoalAttemptsPerGame: opts.att36, turnoversPerGame: opts.usageRate > 25 ? 3 : 1.4 }
      : p.anchors,
  });
}

interface Scenario {
  name: string;
  starAtt36: number;
  teammatesAtt36: number[];
  starRating: number;
  teamRating: number;
  starMin: number;
  hierarchy: boolean;
  starIndex?: number;
}

const scenarios: Scenario[] = [
  { name: 'A balanced established team', starAtt36: 22, teammatesAtt36: [18, 15, 12, 10], starRating: 86, teamRating: 79, starMin: 34, hierarchy: false },
  { name: 'B heliocentric misuse (star+scrubs+primary)', starAtt36: 22, teammatesAtt36: [6, 6, 6, 6], starRating: 86, teamRating: 74, starMin: 40, hierarchy: true },
  { name: 'B2 heliocentric, star 32min', starAtt36: 22, teammatesAtt36: [6, 6, 6, 6], starRating: 86, teamRating: 74, starMin: 32, hierarchy: true },
  { name: 'C stacked stars', starAtt36: 26, teammatesAtt36: [24, 22, 20, 18], starRating: 88, teamRating: 85, starMin: 34, hierarchy: false },
  { name: 'D bench scorer forced to primary', starAtt36: 9, teammatesAtt36: [7, 6, 6, 5], starRating: 80, teamRating: 73, starMin: 36, hierarchy: true },
  { name: 'E same star as B but NO hierarchy', starAtt36: 22, teammatesAtt36: [6, 6, 6, 6], starRating: 86, teamRating: 74, starMin: 40, hierarchy: false },
];

function run(s: Scenario, games = 80) {
  const star = mk('probe', 0, { rating: s.starRating, att36: s.starAtt36, usageRate: s.starAtt36 > 18 ? 34 : 16 });
  const mates = s.teammatesAtt36.map((a, i) =>
    mk('probe', i + 1, { rating: s.teamRating, att36: a, usageRate: a > 15 ? 26 : 12 }),
  );
  const bench = [5, 6, 7].map((i) => mk('probe', i, { rating: 71, att36: 7, usageRate: 12 }));
  const roster = [star, ...mates, ...bench];
  const awayRoster = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    mk('away', i, { rating: 77, att36: [20, 16, 13, 11, 9, 8, 7, 6][i]!, usageRate: 20 }),
  );
  // minute targets sum to 240
  const rest = 240 - s.starMin;
  const mateShare = [0.3, 0.26, 0.22, 0.22];
  const minuteTargets: Record<string, number> = { [star.playerId]: s.starMin };
  mates.forEach((p, i) => { minuteTargets[p.playerId] = Math.round(rest * 0.72 * mateShare[i]!); });
  bench.forEach((p, i) => { minuteTargets[p.playerId] = Math.round(rest * 0.28 * (i === 0 ? 0.5 : 0.25)); });
  const drift = 240 - Object.values(minuteTargets).reduce((a, b) => a + b, 0);
  minuteTargets[bench[2]!.playerId] = (minuteTargets[bench[2]!.playerId] ?? 0) + drift;

  const teamInput = (teamId: string, teamRoster: SimulationPlayer[], isHome: boolean) => ({
    teamId,
    displayName: teamId,
    roster: teamRoster,
    rotation: {
      startingFive: teamRoster.slice(0, 5).map((p) => p.playerId),
      minuteTargets: isHome
        ? minuteTargets
        : Object.fromEntries(teamRoster.map((p) => [p.playerId, 30])),
    },
    availability: teamRoster.map((p) => ({
      playerId: p.playerId,
      available: true,
      energy: 1,
      staminaRating: p.playerId === star.playerId ? 92 : 75,
    })),
    ...(isHome && s.hierarchy ? { hierarchy: { primaryPlayerId: star.playerId } } : {}),
  });

  let sPts = 0, sFga = 0, sFgm = 0, sTpa = 0, sTpm = 0, sFta = 0, sTov = 0, sSec = 0;
  let tPts = 0, tFga = 0, tFta = 0, tPoss = 0, wins = 0;
  for (let i = 0; i < games; i++) {
    const { result } = simulateLeagueGame({
      descriptor: {
        gameId: `probe2-${i}`, phase: 'regular', slot: 1, round: null, seriesId: null,
        gameOrdinal: null, dayOffset: i, homeTeamId: 'home', awayTeamId: 'away',
      },
      seed: seedSchema.parse(seedFromString(`probe2-${s.name}-${i}`)),
      gameNumber: 1,
      profile,
      home: teamInput('home', roster, true),
      away: teamInput('away', awayRoster, false),
      context: ctx,
      label: 'probe2',
    });
    const line = result.home.players.find((p) => p.playerId === star.playerId)!;
    sPts += line.points; sFga += line.fga; sFgm += line.fgm; sTpa += line.tpa; sTpm += line.tpm;
    sFta += line.fta; sTov += line.turnovers; sSec += line.seconds;
    for (const p of result.home.players) {
      tPts += p.points; tFga += p.fga; tFta += p.fta; tPoss += p.fga + 0.44 * p.fta + p.turnovers;
    }
    if (result.homePoints > result.awayPoints) wins++;
  }
  const starMin = sSec / 60 / games;
  const starFgaPer36 = (sFga / games) * (36 / starMin);
  const usg = ((sFga + 0.44 * sFta + sTov) / tPoss) * 100;
  console.log(
    `${s.name}\n  star: ${starMin.toFixed(1)}min ${(sFga / games).toFixed(1)}FGA/g (${starFgaPer36.toFixed(1)}/36) USG ${usg.toFixed(1)}% | FG ${(sFgm / Math.max(1, sFga) * 100).toFixed(1)} 3P ${(sTpm / Math.max(1, sTpa) * 100).toFixed(1)} TS ${ts(sPts, sFga, sFta).toFixed(1)} | ${(sPts / games).toFixed(1)}pts ${(sTov / games).toFixed(1)}tov | teamTS ${ts(tPts, tFga, tFta).toFixed(1)} win% ${((wins / games) * 100).toFixed(0)}`,
  );
}

for (const s of scenarios) run(s);
