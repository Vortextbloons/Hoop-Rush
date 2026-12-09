import { expect, test } from 'bun:test';
import {
  canonicalJson,
  eraSimulationProfileSchema,
  hoopLegacyUniverseSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyUniverse,
  type ModernRoster,
  type ModernRosterFranchise,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyHealthFixture,
  simulateRecordedHoopLegacyHealthFixture,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacyPositionAssignment,
  openHoopLegacySeason,
  respondHoopLegacyPositionAssignment,
  startHoopLegacyCareer,
  submitHoopLegacyPregameChoice,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const COMMITTED_AT = '2026-11-28T14:00:00.000Z';

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

async function createUniverse(
  repository: MemoryHoopLegacySeasonRepository,
  universeId: string,
): Promise<void> {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  await createHoopLegacyUniverse(
    {
      universeId,
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
}

/**
 * Leaves exactly one low-workload guard at the target spot for a real thin
 * rotation. The guards moved off the target spot become established options
 * at the other guard spot, so preferring the primary is a real minutes risk
 * regardless of the packaged roster's fringe ratings.
 */
function thinGuardDepth(
  franchise: ModernRosterFranchise,
  target: 'PG' | 'SG' | 'SF' | 'PF' | 'C',
): ModernRosterFranchise {
  const replacement = target === 'PG' ? 'SG' : 'PG';
  let kept = false;
  let establishedOptions = 0;
  return {
    ...franchise,
    players: franchise.players.map((player) => {
      if (!player.positions.playable.includes(target)) return player;
      if (!kept) {
        kept = true;
        return player;
      }
      const established = establishedOptions < 2;
      if (established) establishedOptions += 1;
      return {
        ...player,
        ratings: established
          ? (Object.fromEntries(
              Object.keys(player.ratings).map((key) => [key, 85]),
            ) as typeof player.ratings)
          : player.ratings,
        positions: {
          ...player.positions,
          primary: replacement,
          secondary: [],
          playable: [replacement],
          sourceLabels: [replacement],
        },
      };
    }),
  };
}

/**
 * Leaves one guard at the target spot in whichever league shape the save
 * uses: the pinned snapshot for overlay saves, the canonical roster row for
 * canonical saves. The controlled athlete keeps his recorded positions.
 */
function withThinGuardDepth(
  universe: HoopLegacyUniverse,
  franchiseId: string,
  target: 'PG' | 'SG' = 'SG',
): HoopLegacyUniverse {
  const replacement = target === 'PG' ? 'SG' : 'PG';
  const league = universe.league;
  if (league?.version === 2) {
    const controlledPlayerId = universe.career?.controlledPlayerId;
    let kept = false;
    let establishedOptions = 0;
    return {
      ...universe,
      league: {
        ...league,
        teams: league.teams.map((team) => {
          if (team.franchiseId !== franchiseId) return team;
          return {
            ...team,
            roster: team.roster.map((state) => {
              if (state.player.playerId === controlledPlayerId) return state;
              if (!state.player.positions.includes(target)) return state;
              if (!kept) {
                kept = true;
                return state;
              }
              const established = establishedOptions < 2;
              if (established) establishedOptions += 1;
              return {
                ...state,
                player: {
                  ...state.player,
                  ...(established
                    ? {
                        overall: 85,
                        ratings: Object.fromEntries(
                          Object.keys(state.player.ratings).map((key) => [key, 85]),
                        ) as typeof state.player.ratings,
                      }
                    : {}),
                  positions: [replacement] as const,
                },
              };
            }),
          };
        }),
      },
    };
  }
  return {
    ...universe,
    pinnedRoster: {
      ...universe.pinnedRoster,
      franchises: universe.pinnedRoster.franchises.map((franchise) =>
        franchise.franchiseId === franchiseId ? thinGuardDepth(franchise, target) : franchise,
      ),
    },
  };
}

test('offers, commits, reloads, and applies a temporary position assignment to the next game', async () => {
  const universeId = 'legacy-position-integration';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createUniverse(repository, universeId);
  const dependencies = { repository, ...createSeasonSimulators() };
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'position-career',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Position Rookie' }),
      startedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  if (career.career?.placement == null) throw new Error('expected a placement');
  const franchiseId = career.career.placement.franchiseId;

  const opening = await advanceHoopLegacySeason(
    {
      universeId,
      expectedRevision: career.universe.revision,
      expectedFixtureIndex: career.universe.nextFixtureIndex,
      commandId: 'position-advance',
      maxFixtures: 64,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (opening.kind !== 'committed' && opening.kind !== 'replayed') {
    throw new Error('expected the season to reach its opener decision');
  }
  if (opening.pendingDecision === null) throw new Error('expected a pending opener decision');
  const decision = opening.pendingDecision;

  const universe = repository.universe;
  if (universe === null) throw new Error('missing universe');
  repository.universe = hoopLegacyUniverseSchema.parse(withThinGuardDepth(universe, franchiseId));

  const pending = await openHoopLegacyPositionAssignment({ universeId }, dependencies);
  if (pending === null) throw new Error('missing position assignment read');
  expect(pending.status).toBe('pending');
  expect(pending.offer).not.toBeNull();
  expect(pending.offer?.assignedPosition).toBe('SG');
  expect(pending.offer?.preferredPosition).toBe('PG');
  expect(pending.offer?.need).toBe('thin-rotation');
  expect(pending.offer?.reason.length).toBeGreaterThan(0);
  expect(pending.allowedResponses).toEqual([
    'accept-minutes',
    'request-other-role',
    'prefer-position',
  ]);
  const offer = pending.offer;
  if (offer === null) throw new Error('missing offer');

  const roleBefore = pending.career.role;
  if (roleBefore === null) throw new Error('missing role');
  const response = await respondHoopLegacyPositionAssignment(
    {
      universeId,
      expectedRevision: pending.universe.revision,
      commandId: 'position-response',
      offerId: offer.offerId,
      response: 'accept-minutes',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (response.kind !== 'committed') throw new Error('expected a committed response');
  expect(response.receipt.coachResponse.length).toBeGreaterThan(0);
  expect(response.receipt.positionAfter).toBe('SG');
  expect(response.receipt.roleAfter.minutesPerGame).toBeGreaterThan(roleBefore.minutesPerGame);
  expect(response.assignment?.response).toBe('accept-minutes');
  expect(response.gamesRemaining).toBeGreaterThanOrEqual(1);
  expect(response.career.role).toEqual(response.receipt.roleAfter);

  const reloaded = await openHoopLegacyPositionAssignment({ universeId }, dependencies);
  expect(reloaded?.status).toBe('resolved');
  expect(reloaded?.offer).toBeNull();
  expect(reloaded?.assignment).toEqual(response.assignment);

  const duplicate = respondHoopLegacyPositionAssignment(
    {
      universeId,
      expectedRevision: response.universe.revision,
      commandId: 'position-response-duplicate',
      offerId: offer.offerId,
      response: 'accept-minutes',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  await expect(duplicate).rejects.toMatchObject({ name: 'SaveConflictError' });

  const replay = await respondHoopLegacyPositionAssignment(
    {
      universeId,
      expectedRevision: pending.universe.revision,
      commandId: 'position-response',
      offerId: offer.offerId,
      response: 'accept-minutes',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  expect(replay.kind).toBe('replayed');

  const season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');
  const nextFixture = response.universe.fixtures[response.universe.nextFixtureIndex];
  if (nextFixture === undefined) throw new Error('missing next fixture');
  const nextRequest = buildHoopLegacySeasonFixtureRequest({
    universe: response.universe,
    fixture: nextFixture,
    health: season.health ?? {},
  });
  const side =
    nextRequest.input.home.teamId === franchiseId ? nextRequest.input.home : nextRequest.input.away;
  expect(side.rotation?.minuteTargets?.[response.career.controlledPlayerId]).toBe(
    response.receipt.roleAfter.minutesPerGame,
  );
  expect(side.rotation?.startingFive?.[1]).toBe(response.career.controlledPlayerId);
  expect(side.rotation?.startingFive).toHaveLength(5);

  const beyondFixture = response.universe.fixtures.find(
    (fixture, index) =>
      index > (response.assignment?.throughScheduleOrder ?? 0) &&
      (fixture.homeFranchiseId === franchiseId || fixture.awayFranchiseId === franchiseId),
  );
  if (beyondFixture === undefined) throw new Error('missing fixture beyond the window');
  const beyondRequest = buildHoopLegacySeasonFixtureRequest({
    universe: response.universe,
    fixture: beyondFixture,
    health: season.health ?? {},
  });
  const beyondSide =
    beyondRequest.input.home.teamId === franchiseId
      ? beyondRequest.input.home
      : beyondRequest.input.away;
  expect(beyondSide.rotation?.startingFive).toBeUndefined();

  const fast = simulateHoopLegacyHealthFixture(nextRequest.input, createEngineContext(), {
    dayOffset: nextRequest.dayOffset,
  });
  const watched = simulateRecordedHoopLegacyHealthFixture(
    nextRequest.input,
    createEngineContext(),
    { dayOffset: nextRequest.dayOffset },
  );
  if (fast.kind === 'forfeit' || watched.kind === 'forfeit') {
    throw new Error('the position assignment fixture unexpectedly forfeited');
  }
  const fastFacts = hoopLegacyGameFactsFromSimulation(nextRequest, fast);
  const watchedFacts = hoopLegacyGameFactsFromSimulation(nextRequest, watched);
  const controlledId = response.career.controlledPlayerId;
  const fastLine = [...fastFacts.playerStats.home, ...fastFacts.playerStats.away].find(
    (line) => line.playerId === controlledId,
  );
  const watchedLine = [...watchedFacts.playerStats.home, ...watchedFacts.playerStats.away].find(
    (line) => line.playerId === controlledId,
  );
  expect(fastLine?.started).toBe(true);
  expect(fastLine?.seconds ?? 0).toBeGreaterThan(0);
  expect(watchedLine).toEqual(fastLine);
  expect(canonicalJson(watchedFacts)).toBe(canonicalJson(fastFacts));
  const expectedTeamSeconds = (240 + fastFacts.overtimePeriods * 5) * 60;
  expect(fastFacts.playerStats.home.reduce((total, line) => total + line.seconds, 0)).toBe(
    expectedTeamSeconds,
  );
  expect(fastFacts.playerStats.away.reduce((total, line) => total + line.seconds, 0)).toBe(
    expectedTeamSeconds,
  );

  const approachRequest = buildHoopLegacySeasonFixtureRequest({
    universe: response.universe,
    fixture: nextFixture,
    health: season.health ?? {},
    approach: 'scoring-load',
  });
  const fastApproach = simulateHoopLegacyHealthFixture(
    approachRequest.input,
    createEngineContext(),
    { dayOffset: approachRequest.dayOffset },
  );
  const watchedApproach = simulateRecordedHoopLegacyHealthFixture(
    approachRequest.input,
    createEngineContext(),
    { dayOffset: approachRequest.dayOffset },
  );
  if (fastApproach.kind === 'forfeit' || watchedApproach.kind === 'forfeit') {
    throw new Error('the approach fixture unexpectedly forfeited');
  }
  const fastApproachFacts = hoopLegacyGameFactsFromSimulation(approachRequest, fastApproach);
  const watchedApproachFacts = hoopLegacyGameFactsFromSimulation(approachRequest, watchedApproach);
  expect(canonicalJson(watchedApproachFacts)).toBe(canonicalJson(fastApproachFacts));
  const fastApproachLine = [
    ...fastApproachFacts.playerStats.home,
    ...fastApproachFacts.playerStats.away,
  ].find((line) => line.playerId === controlledId);
  expect(fastApproachLine?.started).toBe(true);

  const choice = await submitHoopLegacyPregameChoice(
    {
      universeId,
      expectedRevision: response.universe.revision,
      commandId: 'position-choice',
      decisionId: decision.decisionId,
      approach: 'scoring-load',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (choice.kind !== 'committed') throw new Error('expected a committed pregame choice');
  const committed = [...repository.facts.values()].find(
    (facts) => facts.fixtureId === nextFixture.fixtureId,
  );
  if (committed === undefined) throw new Error('the choice did not commit the next fixture');
  const committedLine = [...committed.playerStats.home, ...committed.playerStats.away].find(
    (line) => line.playerId === controlledId,
  );
  expect(committedLine?.seconds).toBe(fastApproachLine?.seconds);
  expect(committedLine?.started).toBe(true);
});

test('keeps the preferred position and cuts minutes when the staff has another option', async () => {
  const universeId = 'legacy-position-prefer';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createUniverse(repository, universeId);
  const dependencies = { repository, ...createSeasonSimulators() };
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'position-prefer-career',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Preferred Rookie' }),
      startedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (career.kind !== 'committed' || career.career?.placement == null) {
    throw new Error('expected a committed career');
  }
  const franchiseId = career.career.placement.franchiseId;
  const opening = await advanceHoopLegacySeason(
    {
      universeId,
      expectedRevision: career.universe.revision,
      expectedFixtureIndex: career.universe.nextFixtureIndex,
      commandId: 'position-prefer-advance',
      maxFixtures: 64,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (opening.kind !== 'committed' && opening.kind !== 'replayed') {
    throw new Error('expected the opener decision');
  }
  const universe = repository.universe;
  if (universe === null) throw new Error('missing universe');
  repository.universe = hoopLegacyUniverseSchema.parse(withThinGuardDepth(universe, franchiseId));

  const pending = await openHoopLegacyPositionAssignment({ universeId }, dependencies);
  if (pending === null) throw new Error('missing position read');
  const offer = pending.offer;
  if (offer === null) throw new Error('missing position offer');
  const roleBefore = pending.career.role;
  if (roleBefore === null) throw new Error('missing role');
  const response = await respondHoopLegacyPositionAssignment(
    {
      universeId,
      expectedRevision: pending.universe.revision,
      commandId: 'position-prefer-response',
      offerId: offer.offerId,
      response: 'prefer-position',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (response.kind !== 'committed') throw new Error('expected a committed preference');
  expect(response.receipt.positionAfter).toBeNull();
  expect(response.receipt.roleAfter.minutesPerGame).toBeLessThan(roleBefore.minutesPerGame);
  expect(response.receipt.coachResponse.length).toBeGreaterThan(0);
  const nextFixture = response.universe.fixtures[response.universe.nextFixtureIndex];
  if (nextFixture === undefined) throw new Error('missing next fixture');
  const request = buildHoopLegacySeasonFixtureRequest({
    universe: response.universe,
    fixture: nextFixture,
  });
  const side = request.input.home.teamId === franchiseId ? request.input.home : request.input.away;
  expect(side.rotation?.startingFive).toBeUndefined();
  expect(side.rotation?.minuteTargets?.[response.career.controlledPlayerId]).toBe(
    response.receipt.roleAfter.minutesPerGame,
  );
});

test('keeps an SG primary with a PG secondary through draft, save, and the coach offer', async () => {
  const universeId = 'legacy-position-sg-primary';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createUniverse(repository, universeId);
  const dependencies = { repository, ...createSeasonSimulators() };
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'position-sg-career',
      build: hoopLegacyStandardPresetBuild({
        displayName: 'Shooting Guard First',
        positions: ['SG', 'PG'],
      }),
      startedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (career.kind !== 'committed' || career.career?.placement == null) {
    throw new Error('expected a drafted career');
  }
  expect(career.career.placement.kind).toBe('drafted');
  // The explicit primary is durable on the career and the saved draft prospect,
  // while both playable positions stay in canonical order everywhere else.
  expect(career.career.primaryPosition).toBe('SG');
  const draft = career.draft;
  if (draft === null) throw new Error('missing saved draft');
  const prospect = draft.prospects.find(
    (candidate) => candidate.prospectId === career.career?.controlledPlayerId,
  );
  expect(prospect?.primaryPosition).toBe('SG');
  expect(prospect?.player.positions).toEqual(['PG', 'SG']);
  expect(draft.scouting.positions).toEqual(['PG', 'SG']);

  const franchiseId = career.career.placement.franchiseId;
  const opening = await advanceHoopLegacySeason(
    {
      universeId,
      expectedRevision: career.universe.revision,
      expectedFixtureIndex: career.universe.nextFixtureIndex,
      commandId: 'position-sg-advance',
      maxFixtures: 64,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (opening.kind !== 'committed' && opening.kind !== 'replayed') {
    throw new Error('expected the opener decision');
  }
  const universe = repository.universe;
  if (universe === null) throw new Error('missing universe');
  repository.universe = hoopLegacyUniverseSchema.parse(
    withThinGuardDepth(universe, franchiseId, 'PG'),
  );

  const pending = await openHoopLegacyPositionAssignment({ universeId }, dependencies);
  if (pending === null) throw new Error('missing position read');
  expect(pending.career.primaryPosition).toBe('SG');
  expect(pending.offer?.preferredPosition).toBe('SG');
  expect(pending.offer?.assignedPosition).toBe('PG');
  expect(pending.offer?.need).toBe('thin-rotation');
  expect(
    pending.offer?.options.find((option) => option.response === 'prefer-position')?.label,
  ).toBe('Stay at SG');

  // A fresh read of the saved universe reaches the same offer.
  const reloaded = await openHoopLegacyPositionAssignment({ universeId }, dependencies);
  expect(reloaded?.offer).toEqual(pending.offer);
});
