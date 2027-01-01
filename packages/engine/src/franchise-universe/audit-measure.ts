// TEMPORARY before/after audit measurement harness. Delete before commit.
/* eslint-disable no-console */
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type Seed,
  type UniversePlayer,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate, DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../sim/kernel.ts';
import { applyUniverseCommand, createUniverseBaseState, createSyntheticUniversePlayer, createUniverseRuntimeDriver } from './index.ts';
import type { UniverseCommandEnvironment, UniverseInitialTeam } from './index.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
void buildSeasonDraftCandidate;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`audit-measure:${label}`));
}

function buildLeague(): UniverseState {
  const teams: UniverseInitialTeam[] = Array.from({ length: 10 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(i)}`),
    displayName: `Team ${String(i)}`,
    abbreviation: `T${String(i)}`,
    conference: i < 5 ? ('east' as const) : ('west' as const),
  }));
  const players: UniversePlayer[] = [];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  for (const [teamIndex, team] of teams.entries()) {
    for (let p = 0; p < 12; p += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(p)}`);
      const primary = positions[p % positions.length] ?? 'SF';
      const overall = 68 + ((p * 7 + teamIndex * 3) % 20);
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'universe', '2026-27'),
          displayName: `Team ${String(teamIndex)} Player ${String(p)}`,
          teamId: team.teamId,
          age: 21 + ((p + teamIndex) % 11),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000 + overall * 120_000,
            yearsRemaining: 1 + ((p + teamIndex) % 4),
            optionType: 'none',
            rookieScale: false,
            birdRights: p % 2 === 0,
            signedSeasonKey: seasonKeySchema.parse('2026-27'),
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createUniverseBaseState({
    runId: 'audit-measure',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: 2026,
    userTeamId: teams[0]!.teamId,
    teams,
    players,
  });
}

let state = buildLeague();
// A role promise with the post-fix fields when present; harmless before.
(state as unknown as Record<string, unknown>).rolePromises = { 'player-team-00-0': { teamId: 'team-00', role: 'star', minutes: 34 } };
const context = createEngineContext();
const before = { pendingOfferIds: new Set<string>(), missedOffers: 0, chunks: 0, pausedChunks: 0, slotsRequested: 0, slotsSimulated: 0 };

function envFor(): UniverseCommandEnvironment {
  return { nowIso: NOW, profile: DEFAULT_ERA_SIM_PROFILE, context, experiment: createUniverseRuntimeDriver(state) };
}

while (state.season.completedRegularSlots < 82) {
  const pendingBefore = new Set(state.incomingTradeOffers.filter((o) => o.status === 'pending').map((o) => o.offerId));
  before.pendingOfferIds = pendingBefore;
  const command = {
    type: 'advance-hot-seat-regular' as const,
    slots: 10,
    record: true,
    pauseForNewOffers: true,
    commandId: `measure-${String(before.chunks)}`,
    runId: state.runId,
    expectedRevision: state.revision,
  };
  const outcome = applyUniverseCommand(state, command as never, envFor());
  if (outcome.result.status !== 'accepted') {
    console.log('REJECTED', JSON.stringify(outcome.result).slice(0, 400));
    break;
  }
  state = outcome.state;
  before.chunks += 1;
  const resultJson = JSON.stringify(outcome.result);
  const paused = /"pausedForNewOffers":true/.test(resultJson);
  if (paused) before.pausedChunks += 1;
  const simulatedMatch = resultJson.match(/"simulatedSlots":(\d+)/);
  const simulated = simulatedMatch ? Number(simulatedMatch[1]) : 10;
  before.slotsRequested += 10;
  before.slotsSimulated += simulated;
  // Offers created AND expired inside this chunk, never pending at a chunk boundary.
  for (const offer of state.incomingTradeOffers) {
    if (offer.status === 'expired' && !pendingBefore.has(offer.offerId) && offer.createdSlot !== null) {
      const chunkStart = state.season.completedRegularSlots - simulated;
      if (offer.createdSlot > chunkStart) before.missedOffers += 1;
    }
  }
  if (before.chunks > 30) break;
}

const rumors = state.tradeRumors;
const rumorByStatus = (s: string) => rumors.filter((r) => r.status === s).length;
const games = state.season.games;
const userGames = games.filter((g) => g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId);
const notes = games.filter((g) => (g.coachingNotes?.length ?? 0) > 0);
const storyKinds = new Map<string, number>();
for (const story of state.leagueStories) storyKinds.set(story.kind, (storyKinds.get(story.kind) ?? 0) + 1);
const offerByStatus = new Map<string, number>();
for (const o of state.incomingTradeOffers) offerByStatus.set(o.status, (offerByStatus.get(o.status) ?? 0) + 1);

const metrics = {
  slots: state.season.completedRegularSlots,
  games: games.length,
  userGames: userGames.length,
  aiTrades: state.leagueTransactions.length,
  rumorsTotal: rumors.length,
  rumorsExecuted: rumorByStatus('executed'),
  rumorsFizzled: rumorByStatus('fizzled'),
  rumorsOpen: rumorByStatus('open'),
  rumorsWithProposal: rumors.filter((r) => r.proposal !== null).length,
  executedRumorShare: rumors.length === 0 ? 0 : Math.round((rumorByStatus('executed') / rumors.length) * 100),
  incomingOffersRetained: state.incomingTradeOffers.length,
  offersByStatus: Object.fromEntries(offerByStatus),
  missedOffersWithinChunk: before.missedOffers,
  pauseChunks: before.pausedChunks,
  totalChunks: before.chunks,
  slotsSimulatedVsRequested: `${String(before.slotsSimulated)}/${String(before.slotsRequested)}`,
  injuries: state.injuryEvents.length,
  userTeamInjuries: state.injuryEvents.filter((e) => e.teamId === state.userTeamId).length,
  leagueStories: state.leagueStories.length,
  storyKinds: Object.fromEntries(storyKinds),
  gamesWithCoachingNotes: notes.length,
  rolePromisesRetained: Object.keys(state.rolePromises ?? {}).length,
};
console.log('AUDIT_METRICS_JSON ' + JSON.stringify(metrics, null, 1));
