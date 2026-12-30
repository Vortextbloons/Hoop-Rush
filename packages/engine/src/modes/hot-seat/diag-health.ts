import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  hotSeatRotationProjection,
} from './index.ts';
import { scheduleForState, simulateHotSeatGame } from './phases/game-sim.ts';
import { seasonKeyForYear } from './util.ts';
import { resolveHotSeatRotation } from './rotation.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');
function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-health-test:${label}`));
}
function buildLeague(): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    { teamId: USER_TEAM, displayName: 'User Team', abbreviation: 'USR', conference: 'east' as const },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25 + (index % 6),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 1 + (index % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({ runId: 'hot-seat-health-test', runSeed: RUN_SEED, nowIso: NOW, seasonYear, userTeamId: USER_TEAM, clockYears: 4, teams, players });
}
function userRoster(state: HotSeatState) {
  return state.players.filter((p) => p.teamId === state.userTeamId).sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
}
function nextUserDescriptor(state: HotSeatState) {
  const fixture = scheduleForState(state).find((g) => g.slot > state.season.completedRegularSlots && (g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId));
  if (!fixture) throw new Error('missing');
  return { gameId: fixture.gameId, phase: 'regular' as const, slot: fixture.slot, round: null, seriesId: null, gameOrdinal: null, dayOffset: fixture.dayOffset, homeTeamId: fixture.homeTeamId, awayTeamId: fixture.awayTeamId };
}

const base = buildLeague();
base.healthSettings = { injuryFrequency: 0, trainingStaffQuality: 'standard' };
const star = userRoster(base)[0]!;
const state = structuredClone(base);
const entry = state.season.health[USER_TEAM]!.players[star.playerId]!;
entry.injuryGamesRemaining = 1;
entry.injuryLabel = 'hamstring strain';
entry.injurySeverity = 'short-term';

const firstDescriptor = nextUserDescriptor(state);
console.log('[DEBUG-return] star', star.playerId, 'baselineMpg anchors', star.anchors, 'stamina', star.stamina);
simulateHotSeatGame(state, firstDescriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext());
const recovered = state.season.health[USER_TEAM]!.players[star.playerId]!;
console.log('[DEBUG-return] after missed game', JSON.stringify(recovered));
state.season.completedRegularSlots = firstDescriptor.slot;
const limit = recovered.minutesLimit ?? 0;
let guard = 0;
while (guard < 6 && (state.season.health[USER_TEAM]!.players[star.playerId]!.returnGamesRemaining ?? 0) > 0) {
  guard += 1;
  const descriptor = nextUserDescriptor(state);
  const hBefore = state.season.health[USER_TEAM]!.players[star.playerId]!;
  const proj = hotSeatRotationProjection(state);
  const projRow = proj.players.find((p) => p.playerId === star.playerId);
  const roster = userRoster(state);
  const res = resolveHotSeatRotation(roster, state.coaching, state.season.health[USER_TEAM], { phase: state.phase, dayOffset: descriptor.dayOffset });
  const simulated = simulateHotSeatGame(state, descriptor, DEFAULT_ERA_SIM_PROFILE, createEngineContext(), { record: guard === 1 });
  const box = simulated.result.homeTeamId === USER_TEAM ? simulated.result.home : simulated.result.away;
  const line = box.players.find((p) => p.playerId === star.playerId);
  const hAfter = state.season.health[USER_TEAM]!.players[star.playerId]!;
  console.log('[DEBUG-return] game', guard, 'slot', descriptor.slot, 'OT', simulated.result.overtimePeriods,
    'limitCaptured', limit, 'limitBefore', hBefore.minutesLimit, 'returnBefore', hBefore.returnGamesRemaining,
    'projMinutes', projRow?.projectedMinutes, 'resolvedTarget', res.minuteTargets[star.playerId], 'starter', res.starters.includes(star.playerId),
    'actualSec', line?.seconds, 'actualMin', line ? line.seconds / 60 : null, 'plannedSec(raw)', (simulated.result as unknown as { home: { players: { playerId: string; plannedSeconds?: number }[] }; away: { players: { playerId: string; plannedSeconds?: number }[] } }).home.players.concat((simulated.result as never as { away: { players: { playerId: string; plannedSeconds?: number }[] } }).away.players).find((p) => p.playerId === star.playerId)?.plannedSeconds,
    'returnAfter', hAfter.returnGamesRemaining, 'limitAfter', hAfter.minutesLimit, 'score', simulated.result.homePoints, simulated.result.awayPoints,
    'periodScores', box.quarters);
  if (simulated.playback) {
    const subs = simulated.playback.tape.filter((t) => t.kind === 'substitution' && (t.outPlayerId === star.playerId || t.inPlayerId === star.playerId));
    console.log('[DEBUG-return] tape subs for star', JSON.stringify(subs));
  }
  const userBoxRaw = simulated.result.homeTeamId === USER_TEAM ? simulated.result.home : simulated.result.away;
  void userBoxRaw;
  state.season.completedRegularSlots = descriptor.slot;
}
console.log('[DEBUG-return] settled', JSON.stringify(state.season.health[USER_TEAM]!.players[star.playerId]!));
