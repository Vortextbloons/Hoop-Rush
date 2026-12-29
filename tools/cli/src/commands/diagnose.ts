import { createEngineContext } from '@hoop-rush/engine';
import type { EraSimulationProfile } from '@hoop-rush/data-contracts';
import { makeReport, type CliReport } from '../report.ts';
import { simSeasonReportSchema } from '../report-schemas.ts';
import { buildInput, fixtureSeed, loadFixture, runSingleGame, UsageError } from './sim.ts';
import { createPackagedData } from './data-loader.ts';
import { parseCount } from '../args.ts';
import { round1, round2, round3 } from '../stats.ts';
function loadProfile(): EraSimulationProfile {
  return createPackagedData().eraProfile();
}
interface SeasonPlayer {
  playerId: string;
  displayName: string;
  games: number;
  points: number;
  fieldGoalMakes: number;
  fieldGoalAttempts: number;
  threeMakes: number;
  threeAttempts: number;
  freeThrowMakes: number;
  freeThrowAttempts: number;
  assists: number;
  rebounds: number;
  turnovers: number;
  usage: number;
  perGameFieldGoalPct: number[];
  perGameFreeThrowPct: number[];
  perGameFieldGoalAttempts: number[];
  perGameFreeThrowAttempts: number[];
}
export function simSeason(args: {
  fixture?: string;
  samples?: string;
  profile?: string;
}): CliReport {
  const fixtureId = args.fixture ?? 'equal';
  const seasonSamples = parseCount(args.samples, '--samples', 1);
  if (seasonSamples < 1 || seasonSamples > 10) {
    throw new UsageError('--samples must be between 1 and 10 (each sample is an 82-game season)');
  }
  if (args.profile !== undefined) {
    throw new UsageError('--profile is not supported for sim season (packaged profile is used)');
  }
  const profile = loadProfile();
  const fixture = loadFixture(fixtureId);
  const allSeasons: Array<{
    season: number;
    players: SeasonPlayer[];
  }> = [];
  const varianceFailures: string[] = [];
  for (let s = 0; s < seasonSamples; s += 1) {
    const players = new Map<string, SeasonPlayer>();
    for (let g = 0; g < 82; g += 1) {
      const input = buildInput({
        fixture,
        profile,
        seed: fixtureSeed(fixtureId, s * 1000 + g),
        variant: false,
      });
      const { result } = runSingleGame(input);
      for (const box of result.home.players) {
        const acc = players.get(box.playerId) ?? {
          playerId: box.playerId,
          displayName:
            fixture.home.players.find((p) => p.playerId === box.playerId)?.displayName ??
            box.playerId,
          games: 0,
          points: 0,
          fieldGoalMakes: 0,
          fieldGoalAttempts: 0,
          threeMakes: 0,
          threeAttempts: 0,
          freeThrowMakes: 0,
          freeThrowAttempts: 0,
          assists: 0,
          rebounds: 0,
          turnovers: 0,
          usage: 0,
          perGameFieldGoalPct: [],
          perGameFreeThrowPct: [],
          perGameFieldGoalAttempts: [],
          perGameFreeThrowAttempts: [],
        };
        acc.games += 1;
        acc.points += box.points;
        acc.fieldGoalMakes += box.fieldGoals.made;
        acc.fieldGoalAttempts += box.fieldGoals.attempted;
        acc.threeMakes += box.threes.made;
        acc.threeAttempts += box.threes.attempted;
        acc.freeThrowMakes += box.freeThrows.made;
        acc.freeThrowAttempts += box.freeThrows.attempted;
        acc.assists += box.assists;
        acc.rebounds += box.rebounds.total;
        acc.turnovers += box.turnovers;
        if (box.diagnostics) acc.usage += box.diagnostics.usage;
        acc.perGameFieldGoalPct.push(
          box.fieldGoals.attempted > 0 ? box.fieldGoals.made / box.fieldGoals.attempted : 0,
        );
        acc.perGameFreeThrowPct.push(
          box.freeThrows.attempted > 0 ? box.freeThrows.made / box.freeThrows.attempted : 0,
        );
        acc.perGameFieldGoalAttempts.push(box.fieldGoals.attempted);
        acc.perGameFreeThrowAttempts.push(box.freeThrows.attempted);
        players.set(box.playerId, acc);
      }
    }
    allSeasons.push({ season: s + 1, players: [...players.values()] });
  }
  const rows = allSeasons.map(({ season, players }) => ({
    season,
    players: players
      .map((p) => {
        const games = Math.max(1, p.games);
        return {
          playerId: p.playerId,
          displayName: p.displayName,
          games: p.games,
          pointsPerGame: round1(p.points / games),
          fieldGoalPct: round3(p.fieldGoalMakes / Math.max(1, p.fieldGoalAttempts)),
          threePointPct: round3(p.threeMakes / Math.max(1, p.threeAttempts)),
          freeThrowPct: round3(p.freeThrowMakes / Math.max(1, p.freeThrowAttempts)),
          assistsPerGame: round1(p.assists / games),
          reboundsPerGame: round1(p.rebounds / games),
          turnoversPerGame: round1(p.turnovers / games),
          usagePerGame: round1(p.usage / games),
          variance: {
            fieldGoalRatio: round2(
              varianceRatio(
                p.perGameFieldGoalPct,
                p.perGameFieldGoalAttempts,
                p.fieldGoalMakes / Math.max(1, p.fieldGoalAttempts),
              ),
            ),
            freeThrowRatio: round2(
              varianceRatio(
                p.perGameFreeThrowPct,
                p.perGameFreeThrowAttempts,
                p.freeThrowMakes / Math.max(1, p.freeThrowAttempts),
              ),
            ),
          },
        };
      })
      .sort((a, b) => b.usagePerGame - a.usagePerGame),
  }));
  const RATIO_BAND: [number, number] = [0.5, 2.0];
  for (const { season, players } of allSeasons) {
    for (const p of players) {
      const games = p.games;
      for (const [label, ratio] of [
        [
          'fieldGoal',
          varianceRatio(
            p.perGameFieldGoalPct,
            p.perGameFieldGoalAttempts,
            p.fieldGoalMakes / Math.max(1, p.fieldGoalAttempts),
          ),
        ],
        [
          'freeThrow',
          varianceRatio(
            p.perGameFreeThrowPct,
            p.perGameFreeThrowAttempts,
            p.freeThrowMakes / Math.max(1, p.freeThrowAttempts),
          ),
        ],
      ] as const) {
        if (games < 20 || ratio < RATIO_BAND[0] || ratio > RATIO_BAND[1]) {
          varianceFailures.push(
            `${p.playerId} season ${String(season)} ${label} variance ratio ${ratio.toFixed(2)} outside ${String(RATIO_BAND[0])}..${String(RATIO_BAND[1])}`,
          );
        }
      }
    }
  }
  const payload = simSeasonReportSchema.parse({
    schemaVersion: 1,
    command: 'sim season',
    fixture: fixtureId,
    seasons: seasonSamples,
    engineVersion: createEngineContext().engineVersion,
    profileVersion: profile.profileVersion,
    varianceRatioBand: [...RATIO_BAND],
    rows,
  });
  const details = [
    `fixture ${fixtureId} · ${String(seasonSamples)} season(s) of 82 games · engine ${payload.engineVersion} · profile ${payload.profileVersion}`,
    `variance ratio band ${String(RATIO_BAND[0])}..${String(RATIO_BAND[1])} (1.0 = per-game variance matches binomial)`,
    ...rows.flatMap(({ season, players }) => [
      `season ${String(season)}:`,
      ...players.map(
        (p) =>
          `  ${p.playerId}: ${String(p.pointsPerGame)} ppg · FG ${p.fieldGoalPct.toFixed(3)} · 3P ${p.threePointPct.toFixed(3)} · FT ${p.freeThrowPct.toFixed(3)} · var ${p.variance.fieldGoalRatio.toFixed(2)}/${p.variance.freeThrowRatio.toFixed(2)}`,
      ),
    ]),
  ];
  return makeReport(
    'sim season',
    { fixture: fixtureId, seasons: seasonSamples },
    { details, failures: varianceFailures, payload },
  );
}
function varianceRatio(
  perGameRates: readonly number[],
  perGameAttempts: readonly number[],
  seasonRate: number,
): number {
  const games = perGameRates.length;
  if (games === 0) return 0;
  const mean = perGameRates.reduce((a, b) => a + b, 0) / games;
  const variance = perGameRates.reduce((a, b) => a + (b - mean) ** 2, 0) / games;
  const meanAttempts = perGameAttempts.reduce((a, b) => a + b, 0) / games;
  const binomial = (seasonRate * (1 - seasonRate)) / Math.max(1, meanAttempts);
  return binomial <= 0 ? 0 : Math.sqrt(variance / binomial);
}
