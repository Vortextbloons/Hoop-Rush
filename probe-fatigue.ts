// TEMP AUDIT PROBE - delete after use. Fatigue (intra-game energy + starting fatigue) effect on efficiency.
import { createEngineContext } from './packages/engine/src/sim/kernel.ts';
import { simulateLeagueGame } from './packages/engine/src/league/season.ts';
import { createPackagedData, resolveEraProfile } from './tools/cli/src/commands/data-loader.ts';
import { seedFromString, seedSchema, type SimulationPlayer, type SeasonDraftCandidate } from './packages/data-contracts/src/index.ts';
import type { FullCourtTeamGameInput } from './packages/engine/src/league-game/game.ts';

const GAMES = 160;
const data = createPackagedData();
const catalog = data.draftCatalog().candidates;
const context = createEngineContext();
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

function targetsFor(starId: string, starMpg: number, roster: SimulationPlayer[], starters: string[]): Record<string, number> {
  const benchTotal = Math.round((240 - starMpg) * 0.38);
  const bench = roster.filter((p) => !starters.includes(p.playerId));
  const otherStarters = starters.filter((id) => id !== starId);
  const t: Record<string, number> = { [starId]: starMpg };
  const starterShare = Math.floor((240 - starMpg - benchTotal) / Math.max(1, otherStarters.length));
  otherStarters.forEach((id, i) => {
    t[id] = i === otherStarters.length - 1 ? 240 - starMpg - benchTotal - starterShare * (otherStarters.length - 1) : starterShare;
  });
  const benchShare = Math.floor(benchTotal / Math.max(1, bench.length));
  bench.forEach((p, i) => {
    t[p.playerId] = i === bench.length - 1 ? benchTotal - benchShare * (bench.length - 1) : benchShare;
  });
  return t;
}
function evenTargets(roster: SimulationPlayer[], starters: string[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const p of roster) t[p.playerId] = starters.includes(p.playerId) ? 32 : 16;
  return t;
}
function avail(roster: SimulationPlayer[], starId: string, starEnergy: number, starStaminaRating?: number, benchEnergy = 0.92) {
  return roster.map((p) => ({
    playerId: p.playerId,
    available: true,
    energy: p.playerId === starId ? starEnergy : benchEnergy,
    ...(p.playerId === starId && starStaminaRating !== undefined ? { staminaRating: starStaminaRating } : {}),
  }));
}

interface FocalSpec {
  name: string;
  season: string;
  era: string;
  slotPos: string;
}
const FOCALS: FocalSpec[] = [
  { name: 'Stephen Curry', season: '2015-16', era: '2010s', slotPos: 'PG' },
  { name: 'Nikola Jokic', season: '2022-23', era: '2020s', slotPos: 'C' },
  { name: 'Klay Thompson', season: '2015-16', era: '2010s', slotPos: 'SG' },
];
interface Scen {
  id: string;
  starMpg: number;
  starEnergy: number;
  starStamina?: number;
}
const SCENARIOS: Scen[] = [
  { id: 'mpg36-fresh', starMpg: 36, starEnergy: 1 },
  { id: 'mpg36-energy.70', starMpg: 36, starEnergy: 0.7 },
  { id: 'mpg36-energy.50', starMpg: 36, starEnergy: 0.5 },
  { id: 'mpg36-energy.30', starMpg: 36, starEnergy: 0.3 },
  { id: 'mpg24-fresh', starMpg: 24, starEnergy: 1 },
  { id: 'mpg44-fresh', starMpg: 44, starEnergy: 1 },
  { id: 'mpg36-stamina45', starMpg: 36, starEnergy: 1, starStamina: 45 },
  { id: 'mpg36-stamina95', starMpg: 36, starEnergy: 1, starStamina: 95 },
  { id: 'mpg36-energy.50-stamina95', starMpg: 36, starEnergy: 0.5, starStamina: 95 },
];

const results: unknown[] = [];
for (const spec of FOCALS) {
  const focal = toSim(resolvePlayer(spec.name, spec.season));
  const profile = resolveEraProfile(data, undefined, spec.era);
  const mirrorSeason = spec.season;
  const used = new Set<string>([focal.playerId]);
  const homeRoster: SimulationPlayer[] = [];
  const starters: string[] = [];
  for (const pos of SLOTS) {
    if (pos === spec.slotPos) {
      homeRoster.push(focal);
      starters.push(focal.playerId);
      continue;
    }
    const c = pickMirror(mirrorSeason, pos, used);
    used.add(c.playerId);
    const p = toSim(c);
    homeRoster.push(p);
    starters.push(p.playerId);
  }
  for (const pos of SLOTS) {
    const c = pickMirror(mirrorSeason, pos, used);
    used.add(c.playerId);
    homeRoster.push(toSim(c));
  }
  const oppUsed = new Set<string>();
  const oppRoster: SimulationPlayer[] = [];
  const oppStarters: string[] = [];
  for (const pos of SLOTS) {
    const c = pickMirror(mirrorSeason, pos, oppUsed);
    oppUsed.add(c.playerId);
    const p = toSim(c);
    oppRoster.push(p);
    oppStarters.push(p.playerId);
  }
  for (const pos of SLOTS) {
    const c = pickMirror(mirrorSeason, pos, oppUsed);
    oppUsed.add(c.playerId);
    oppRoster.push(toSim(c));
  }
  const oppTargets = evenTargets(oppRoster, oppStarters);

  for (const scen of SCENARIOS) {
    const targets = targetsFor(focal.playerId, scen.starMpg, homeRoster, starters);
    let pts = 0,
      fgm = 0,
      fga = 0,
      tpm = 0,
      tpa = 0,
      ftm = 0,
      fta = 0,
      tov = 0,
      sec = 0,
      energyEnd = 0,
      margin = 0,
      games = 0;
    for (let i = 0; i < GAMES; i++) {
      const venueHome = i % 2 === 0;
      const homeInput: FullCourtTeamGameInput = {
        teamId: venueHome ? 'home-team' : 'opp-team',
        displayName: 'Home',
        roster: venueHome ? homeRoster : oppRoster,
        rotation: {
          startingFive: venueHome ? starters : oppStarters,
          minuteTargets: venueHome ? targets : oppTargets,
          substitutionPriority: venueHome ? targets : oppTargets,
        },
        availability: venueHome
          ? avail(homeRoster, focal.playerId, scen.starEnergy, scen.starStamina)
          : avail(oppRoster, '', 1, undefined, 1),
      };
      const awayInput: FullCourtTeamGameInput = {
        teamId: venueHome ? 'opp-team' : 'home-team',
        displayName: 'Away',
        roster: venueHome ? oppRoster : homeRoster,
        rotation: {
          startingFive: venueHome ? oppStarters : starters,
          minuteTargets: venueHome ? oppTargets : targets,
          substitutionPriority: venueHome ? oppTargets : targets,
        },
        availability: venueHome
          ? avail(oppRoster, '', 1, undefined, 1)
          : avail(homeRoster, focal.playerId, scen.starEnergy, scen.starStamina),
      };
      const seed = seedSchema.parse(seedFromString(`probe-fat:${spec.name}:${scen.id}:${i}`));
      const { result, raw } = simulateLeagueGame({
        descriptor: {
          gameId: `g${i}`,
          phase: 'regular',
          slot: (i % 82) + 1,
          round: null,
          seriesId: null,
          gameOrdinal: null,
          dayOffset: i,
          homeTeamId: homeInput.teamId,
          awayTeamId: awayInput.teamId,
        },
        seed,
        gameNumber: (i % 82) + 1,
        profile,
        home: homeInput,
        away: awayInput,
        context,
        label: 'probe-fat',
      });
      const homeIsFocal = venueHome;
      const boxSide = homeIsFocal ? result.home : result.away;
      const line = boxSide.players.find((p) => p.playerId === focal.playerId)!;
      pts += line.points;
      fgm += line.fgm;
      fga += line.fga;
      tpm += line.tpm;
      tpa += line.tpa;
      ftm += line.ftm;
      fta += line.fta;
      tov += line.turnovers;
      sec += line.seconds;
      const rawSide = homeIsFocal ? raw.home : raw.away;
      const rawLine = rawSide.players.find((p) => p.playerId === focal.playerId);
      energyEnd += rawLine?.energyRemaining ?? 0;
      margin += homeIsFocal ? result.homePoints - result.awayPoints : result.awayPoints - result.homePoints;
      games += 1;
    }
    const mpg = sec / 60 / games;
    const ts = pts / Math.max(1, 2 * (fga + 0.44 * fta));
    const row = {
      player: spec.name,
      scenario: scen.id,
      starMpgTarget: scen.starMpg,
      startEnergy: scen.starEnergy,
      staminaRating: scen.starStamina ?? null,
      games,
      mpg: Math.round(mpg * 10) / 10,
      ppg: Math.round((pts / games) * 10) / 10,
      pts36: Math.round((pts / games) * (36 / mpg) * 10) / 10,
      fga36: Math.round((fga / games) * (36 / mpg) * 10) / 10,
      fgPct: Math.round((fgm / fga) * 1000) / 10,
      efgPct: Math.round(((fgm + 0.5 * tpm) / fga) * 1000) / 10,
      tsPct: Math.round(ts * 1000) / 10,
      tpPct: tpa > 0 ? Math.round((tpm / tpa) * 1000) / 10 : null,
      tov36: Math.round((tov / games) * (36 / mpg) * 10) / 10,
      energyEndAvg: Math.round((energyEnd / games) * 1000) / 1000,
      margin: Math.round((margin / games) * 100) / 100,
      histMpg: focal.anchors?.minutesPerGame ?? null,
      usageTendency: focal.tendencies.usageRate,
    };
    results.push(row);
    console.log(
      `${spec.name} [${scen.id}] MPG ${row.mpg} (tgt ${scen.starMpg}) TS ${row.tsPct}% eFG ${row.efgPct}% pts36 ${row.pts36} FGA36 ${row.fga36} TOV36 ${row.tov36} Eend ${row.energyEndAvg} margin ${row.margin}`,
    );
  }
}
import { writeFileSync } from 'node:fs';
writeFileSync('probe-fatigue-results.json', JSON.stringify({ rows: results, games: GAMES }, null, 2));
console.log('wrote probe-fatigue-results.json');
