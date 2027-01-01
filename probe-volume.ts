// TEMP AUDIT PROBE - delete after use. Volume vs efficiency curve (fixed-five batch path).
import { createEngineContext } from './packages/engine/src/sim/kernel.ts';
import { createGameBatchSimulator } from './packages/engine/src/sim/game.ts';
import { prepareTeam, LEAGUE_TALENT_COMPRESSION } from './packages/engine/src/sim/prepare.ts';
import { teamFieldGoalAttemptsPer36, shotVolumePenalty } from './packages/engine/src/sim/offense.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import {
  seedFromString,
  seedSchema,
  type SimulationPlayer,
  type SimulationTeam,
  type SeasonDraftCandidate,
} from './packages/data-contracts/src/index.ts';

const GAMES = 400;
const data = createPackagedData();
const catalog = data.draftCatalog().candidates;
const context = createEngineContext();
const simulate = createGameBatchSimulator(context);

const normName = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function resolvePlayer(name: string, season: string): SeasonDraftCandidate {
  const byName = catalog.filter((c) => normName(c.displayName) === normName(name));
  const exact = byName.filter((c) => c.seasonKey === season);
  const pool = exact.length > 0 ? exact : byName;
  const targetYear = Number(season.slice(0, 4));
  return [...pool].sort(
    (a, b) => Math.abs(Number(a.seasonKey.slice(0, 4)) - targetYear) - Math.abs(Number(b.seasonKey.slice(0, 4)) - targetYear),
  )[0]!;
}
function toSim(c: SeasonDraftCandidate): SimulationPlayer {
  return {
    playerId: c.playerId,
    playerVersionId: c.playerVersionId,
    displayName: c.displayName,
    positions: [...c.positions.playable],
    heightInches: c.heightInches,
    weightLbs: c.weightLbs,
    ratings: c.detailedRatings,
    tendencies: c.tendencies,
    ...(c.anchors === undefined ? {} : { anchors: c.anchors }),
    ...(c.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: c.reconstructedThreePoint }),
    overall: c.summaryRatings.overallRating,
  } as SimulationPlayer;
}
function pickMirror(seasonKey: string, position: string, exclude: Set<string>): SeasonDraftCandidate {
  const cands = catalog.filter(
    (c) => c.seasonKey === seasonKey && c.positions.playable.includes(position as never) && !exclude.has(c.playerId),
  );
  return [...cands].sort(
    (a, b) =>
      Math.abs(a.summaryRatings.overallRating - 75.5) - Math.abs(b.summaryRatings.overallRating - 75.5) ||
      (a.playerId < b.playerId ? -1 : 1),
  )[0]!;
}
const SLOTS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function scrub(p: SimulationPlayer, extreme: boolean): SimulationPlayer {
  return {
    ...p,
    anchors: undefined,
    reconstructedThreePoint: undefined,
    tendencies: {
      ...p.tendencies,
      shotRate: extreme ? 8 : 18,
      usageRate: extreme ? 4 : 8,
      isolationRate: 2,
      pickAndRollBallHandlerRate: 2,
      postUpRate: 2,
      passRate: 50,
      turnoverRate: Math.min(100, p.tendencies.turnoverRate),
    },
  } as SimulationPlayer;
}
function boosted(p: SimulationPlayer, level: number): SimulationPlayer {
  // level 1 = moderate boost, 2 = extreme. Ratings & anchors untouched.
  const t = { ...p.tendencies };
  if (level === 1) {
    t.isolationRate = Math.min(100, t.isolationRate + 18);
    t.pickAndRollBallHandlerRate = Math.min(100, t.pickAndRollBallHandlerRate + 18);
    t.passRate = Math.max(0, t.passRate - 12);
    t.shotRate = Math.min(100, t.shotRate + 15);
    t.usageRate = Math.min(100, t.usageRate + 10);
  } else {
    t.isolationRate = Math.min(100, t.isolationRate + 40);
    t.pickAndRollBallHandlerRate = Math.min(100, t.pickAndRollBallHandlerRate + 40);
    t.passRate = 0;
    t.shotRate = 100;
    t.usageRate = 100;
    t.postUpRate = Math.min(100, t.postUpRate + 20);
  }
  return { ...p, tendencies: t };
}

interface FocalSpec {
  name: string;
  season: string;
  era: string;
  mirrorSeason: string;
  slotPos: string;
}
const FOCALS: FocalSpec[] = [
  { name: 'Allen Iverson', season: '2002-03', era: '2000s', mirrorSeason: '2002-03', slotPos: 'SG' },
  { name: 'LeBron James', season: '2008-09', era: '2000s', mirrorSeason: '2008-09', slotPos: 'SF' },
  { name: 'Carmelo Anthony', season: '2012-13', era: '2010s', mirrorSeason: '2012-13', slotPos: 'SF' },
  { name: 'Stephen Curry', season: '2015-16', era: '2010s', mirrorSeason: '2015-16', slotPos: 'PG' },
  { name: 'Kevin Durant', season: '2016-17', era: '2010s', mirrorSeason: '2016-17', slotPos: 'SF' },
  { name: 'Russell Westbrook', season: '2016-17', era: '2010s', mirrorSeason: '2016-17', slotPos: 'PG' },
  { name: 'Andre Roberson', season: '2016-17', era: '2010s', mirrorSeason: '2016-17', slotPos: 'SG' },
  { name: 'Joel Embiid', season: '2022-23', era: '2020s', mirrorSeason: '2022-23', slotPos: 'C' },
  { name: 'Nikola Jokic', season: '2022-23', era: '2020s', mirrorSeason: '2022-23', slotPos: 'C' },
  { name: 'Shai Gilgeous-Alexander', season: '2022-23', era: '2020s', mirrorSeason: '2022-23', slotPos: 'SG' },
];

interface Agg {
  games: number;
  pts: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  tov: number;
  min: number;
  teamInv: number;
  teamPts: number;
  teamFga: number;
  rimAtt: number;
  rimMade: number;
}
const empty = (): Agg => ({
  games: 0,
  pts: 0,
  fgm: 0,
  fga: 0,
  tpm: 0,
  tpa: 0,
  ftm: 0,
  fta: 0,
  tov: 0,
  min: 0,
  teamInv: 0,
  teamPts: 0,
  teamFga: 0,
  rimAtt: 0,
  rimMade: 0,
});

const results: unknown[] = [];
for (const spec of FOCALS) {
  const focalCand = resolvePlayer(spec.name, spec.season);
  const profile = resolveEraProfile(data, undefined, spec.era);
  const teamFga36 = teamFieldGoalAttemptsPer36(profile);
  // opponent mirror five
  const used = new Set<string>([focalCand.playerId]);
  const oppPlayers = SLOTS.map((pos) => {
    const c = pickMirror(spec.mirrorSeason, pos, used);
    used.add(c.playerId);
    return toSim(c);
  });
  const opponent: SimulationTeam = { teamId: 'opp', displayName: 'mirror', players: oppPlayers };
  // natural teammates
  const used2 = new Set<string>([focalCand.playerId, ...oppPlayers.map((p) => p.playerId)]);
  const naturalTeam = SLOTS.map((pos) => {
    if (pos === spec.slotPos) return toSim(focalCand);
    const c = pickMirror(spec.mirrorSeason, pos, used2);
    used2.add(c.playerId);
    return toSim(c);
  });
  const focalIdx = SLOTS.indexOf(spec.slotPos as never);
  const focalBase = naturalTeam[focalIdx]!;
  const scenarios: { id: string; team: SimulationTeam }[] = [
    { id: 'natural', team: { teamId: 't-natural', displayName: 'natural', players: naturalTeam } },
    {
      id: 'heliocentric',
      team: {
        teamId: 't-forced',
        displayName: 'forced',
        players: naturalTeam.map((p, i) => (i === focalIdx ? boosted(p, 1) : scrub(p, false))),
      },
    },
    {
      id: 'extreme',
      team: {
        teamId: 't-extreme',
        displayName: 'extreme',
        players: naturalTeam.map((p, i) => (i === focalIdx ? boosted(p, 2) : scrub(p, true))),
      },
    },
    // control: same boosted tendencies but teammates natural (isolates tendency forcing vs teammate weakness)
    {
      id: 'boosted-only',
      team: { teamId: 't-boosted', displayName: 'boosted', players: naturalTeam.map((p, i) => (i === focalIdx ? boosted(p, 2) : p)) },
    },
  ];
  for (const sc of scenarios) {
    const prep = prepareTeam(sc.team, profile, { talentCompression: LEAGUE_TALENT_COMPRESSION, interactionPass: true });
    const key = prep.keyOf(focalBase);
    const slot = prep.slotByPlayerId.get(key) ?? focalIdx;
    const demand = prep.offense.demands[slot];
    const penalty = prep.volumePenalty.get(key) ?? 0;
    const agg = empty();
    let marginSum = 0;
    for (let i = 0; i < GAMES; i++) {
      const venueHome = i % 2 === 0;
      const seed = seedSchema.parse(seedFromString(`probe-vol:${spec.name}:${i}`));
      const input = {
        schemaVersion: 2 as const,
        seed,
        gameNumber: (i % 82) + 1,
        dataVersion: profile.dataVersion,
        profile,
        home: venueHome ? sc.team : opponent,
        away: venueHome ? opponent : sc.team,
      };
      const result = simulate(input);
      const side = venueHome ? result.home : result.away;
      const box = side.players[focalIdx]!;
      agg.games += 1;
      agg.pts += box.points;
      agg.fgm += box.fieldGoals.made;
      agg.fga += box.fieldGoals.attempted;
      agg.tpm += box.threes.made;
      agg.tpa += box.threes.attempted;
      agg.ftm += box.freeThrows.made;
      agg.fta += box.freeThrows.attempted;
      agg.tov += box.turnovers;
      agg.min += box.minutes;
      const rim = box.diagnostics?.shotZones.find((z) => z.zone === 'rim');
      agg.rimAtt += rim?.attempts ?? 0;
      agg.rimMade += rim?.makes ?? 0;
      const teamInv = side.players.reduce((s, p) => s + p.fieldGoals.attempted + 0.44 * p.freeThrows.attempted + p.turnovers, 0);
      agg.teamInv += teamInv;
      agg.teamPts += side.box.points;
      agg.teamFga += side.box.fieldGoals.attempted;
      marginSum += side.box.points - (venueHome ? result.away.box.points : result.home.box.points);
    }
    const g = agg.games;
    const ts = agg.pts / Math.max(1, 2 * (agg.fga + 0.44 * agg.fta));
    const efg = (agg.fgm + 0.5 * agg.tpm) / Math.max(1, agg.fga);
    const inv = agg.fga + 0.44 * agg.fta + agg.tov;
    const usg = inv / Math.max(1, agg.teamInv);
    const fga36 = (agg.fga / g) * (36 / (agg.min / g));
    const row = {
      player: spec.name,
      season: focalCand.seasonKey,
      ovr: focalCand.summaryRatings.overallRating,
      era: spec.era,
      scenario: sc.id,
      focalSlot: spec.slotPos,
      histFgaPerGame: focalCand.anchors?.fieldGoalAttemptsPerGame ?? null,
      histMpg: focalCand.anchors?.minutesPerGame ?? null,
      histFgPct: focalCand.anchors?.fieldGoalPct ?? null,
      hist3P: focalCand.anchors?.threePointPct ?? null,
      baseAtt36: demand ? (demand.observedAttemptsPer36 ?? demand.attemptsPer36) : null,
      demandSource: demand?.source,
      projectedShare: prep.offense.shotShares[slot] ?? null,
      teamFga36: Math.round(teamFga36 * 10) / 10,
      volumePenaltyProbPts: Math.round(penalty * 1000) / 10,
      selfPen: Math.round((prep.selfVolumePenalty.get(key) ?? 0) * 1000) / 10,
      asstPen: Math.round((prep.assistedVolumePenalty.get(key) ?? 0) * 1000) / 10,
      games: g,
      mpg: Math.round((agg.min / g) * 10) / 10,
      ppg: Math.round((agg.pts / g) * 10) / 10,
      fgaPerGame: Math.round((agg.fga / g) * 10) / 10,
      fga36: Math.round(fga36 * 10) / 10,
      fgPct: Math.round((agg.fgm / agg.fga) * 1000) / 10,
      efgPct: Math.round(efg * 1000) / 10,
      tsPct: Math.round(ts * 1000) / 10,
      tpPct: agg.tpa > 0 ? Math.round((agg.tpm / agg.tpa) * 1000) / 10 : null,
      tpAr: Math.round((agg.tpa / agg.fga) * 1000) / 10,
      ftRate: Math.round((agg.fta / agg.fga) * 1000) / 10,
      tovPct: Math.round((agg.tov / Math.max(1, inv)) * 1000) / 10,
      usgPct: Math.round(usg * 1000) / 10,
      rimRate: Math.round((agg.rimAtt / agg.fga) * 1000) / 10,
      rimPct: agg.rimAtt > 0 ? Math.round((agg.rimMade / agg.rimAtt) * 1000) / 10 : null,
      teamPpg: Math.round((agg.teamPts / g) * 10) / 10,
      margin: Math.round((marginSum / g) * 100) / 100,
      ratings: {
        three: focalBase.ratings.threePoint,
        pullUp: focalBase.ratings.pullUpThree,
        catchShoot: focalBase.ratings.catchAndShootThree,
        shotSel: focalBase.ratings.shotSelection,
        offIq: focalBase.ratings.offensiveIq,
        handle: focalBase.ratings.ballHandling,
      },
    };
    results.push(row);
    console.log(
      `${spec.name} [${sc.id}] USG ${row.usgPct}% FGA36 ${row.fga36} base ${row.baseAtt36} pen ${row.volumePenaltyProbPts}pp | TS ${row.tsPct}% eFG ${row.efgPct}% 3PAr ${row.tpAr}% @${row.tpPct} TOV ${row.tovPct}% rimRate ${row.rimRate}% | ${row.ppg}ppg margin ${row.margin}`,
    );
  }
}
// penalty curve unit grid
const grid: unknown[] = [];
for (const excessAtt36 of [0, 2, 4, 6, 8, 10, 15, 20, 30]) {
  const baseline = 18;
  const teamFga = 88;
  const p = shotVolumePenalty({ baselineAtt36: baseline, projectedAtt36: baseline + excessAtt36, teamFgaPer36: teamFga });
  grid.push({ excessAtt36, excessUsagePts: Math.round((excessAtt36 / teamFga) * 1000) / 10, penaltyProbPts: Math.round(p * 1000) / 10 });
}
console.log('PENALTY GRID (baseline 18 att/36, team 88 FGA/36):', JSON.stringify(grid));
import { writeFileSync } from 'node:fs';
writeFileSync('probe-volume-results.json', JSON.stringify({ rows: results, grid, gamesPerScenario: GAMES }, null, 2));
console.log('wrote probe-volume-results.json');
