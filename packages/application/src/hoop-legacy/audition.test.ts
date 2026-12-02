import { expect, test } from 'bun:test';
import {
  canonicalJson,
  eraSimulationProfileSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type ModernRoster,
  type SimulationRatings,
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
  openHoopLegacyRookieOpportunity,
  openHoopLegacySeason,
  reviewHoopLegacyRotationAudition,
  signHoopLegacyUndraftedProspect,
  startHoopLegacyCareer,
  startHoopLegacyRotationAudition,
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

function weakRatings(): SimulationRatings {
  return {
    insideScoring: 25,
    closeShot: 25,
    midrange: 25,
    threePoint: 25,
    freeThrow: 25,
    ballHandling: 25,
    passing: 25,
    offensiveIq: 25,
    offensiveRebound: 25,
    defensiveRebound: 25,
    perimeterDefense: 25,
    interiorDefense: 25,
    steal: 25,
    block: 25,
    defensiveIq: 25,
    speed: 25,
    strength: 25,
    vertical: 25,
  };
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

async function advanceToReview(input: {
  readonly universeId: string;
  readonly repository: MemoryHoopLegacySeasonRepository;
  readonly dependencies: ReturnType<typeof createSeasonSimulators> & {
    readonly repository: MemoryHoopLegacySeasonRepository;
  };
  readonly minimumGames?: number;
  readonly tag?: string;
}): Promise<Awaited<ReturnType<typeof openHoopLegacyRookieOpportunity>>> {
  const minimumGames = input.minimumGames ?? 3;
  const tag = input.tag ?? 'audition';
  let season = await openHoopLegacySeason({ universeId: input.universeId }, input.dependencies);
  if (season === null) throw new Error('missing season');
  for (let step = 0; step < 10; step += 1) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId: input.universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `${tag}-advance-${String(step)}`,
        maxFixtures: 64,
        committedAtIso: COMMITTED_AT,
      },
      input.dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('unexpected stale season batch');
    if (outcome.kind !== 'committed' && outcome.kind !== 'replayed') {
      throw new Error('the regular season ended before the audition review');
    }
    season = outcome;
    if (outcome.pendingDecision !== null) {
      const choice = await submitHoopLegacyPregameChoice(
        {
          universeId: input.universeId,
          expectedRevision: outcome.universe.revision,
          commandId: `${tag}-choice-${String(step)}`,
          decisionId: outcome.pendingDecision.decisionId,
          approach: 'scoring-load',
          committedAtIso: COMMITTED_AT,
        },
        input.dependencies,
      );
      if (choice.kind === 'stale') throw new Error('unexpected stale pregame choice');
      season = choice;
    }
    const read = await openHoopLegacyRookieOpportunity(
      { universeId: input.universeId },
      input.dependencies,
    );
    if (read !== null && read.audition.gamesObserved >= minimumGames) return read;
  }
  throw new Error('the audition never reached its review');
}

test('starts, reloads, reviews, and applies a rotation audition to the next watched and batch game', async () => {
  const universeId = 'legacy-audition-integration';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createUniverse(repository, universeId);
  const dependencies = { repository, ...createSeasonSimulators() };
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'audition-career',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Audition Rookie' }),
      startedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  if (career.career?.placement === null || career.career?.placement === undefined) {
    throw new Error('expected a drafted or signed career');
  }
  expect(career.career.investment).toBeDefined();
  expect(career.career.outlook).toBeDefined();

  const startInput = {
    universeId,
    expectedRevision: career.universe.revision,
    commandId: 'audition-start',
    committedAtIso: COMMITTED_AT,
  };
  const started = await startHoopLegacyRotationAudition(startInput, dependencies);
  if (started.kind !== 'committed') throw new Error('expected a committed audition');
  const auditionId = started.receipt.auditionId;
  expect(started.career.rotationAudition?.status).toBe('active');
  if (started.career.role === null) throw new Error('missing committed audition role');
  expect(started.receipt.roleAfter).toEqual(started.career.role);
  expect(started.receipt.roleAfter.minutesPerGame).toBeGreaterThanOrEqual(
    started.receipt.roleBefore.minutesPerGame,
  );
  expect(started.career.rotationAudition?.competitorPlayerIds.length).toBeGreaterThan(0);
  expect(started.audition.status).toBe('active');
  expect(started.audition.gamesUntilReview).toBe(3);

  const replayedStart = await startHoopLegacyRotationAudition(startInput, dependencies);
  expect(replayedStart.kind).toBe('replayed');
  if (replayedStart.kind !== 'replayed') throw new Error('expected a start replay');
  expect(replayedStart.receipt).toEqual(started.receipt);
  expect(replayedStart.universe.revision).toBe(started.universe.revision);

  const reloaded = await openHoopLegacyRookieOpportunity({ universeId }, dependencies);
  expect(reloaded?.career.rotationAudition).toEqual(started.career.rotationAudition);
  expect(reloaded?.investment).toEqual(started.investment);

  const reviewedFrom = await advanceToReview({ universeId, repository, dependencies });
  if (reviewedFrom === null) throw new Error('missing audition read');
  expect(reviewedFrom.audition.status).toBe('ready');
  expect(reviewedFrom.audition.evidence).not.toBeNull();
  expect(reviewedFrom.audition.allowedDecisions).toContain('end');
  expect(reviewedFrom.audition.gamesObserved).toBeGreaterThanOrEqual(3);
  expect(reviewedFrom.audition.audition?.reviewedThroughFixtureIndex).toBeNull();
  const decision: 'expand' | 'end' = reviewedFrom.audition.allowedDecisions.includes('expand')
    ? 'expand'
    : 'end';
  const roleBefore = reviewedFrom.role;

  const reviewInput = {
    universeId,
    expectedRevision: reviewedFrom.universe.revision,
    commandId: 'audition-review',
    decision,
    committedAtIso: COMMITTED_AT,
  };
  const reviewed = await reviewHoopLegacyRotationAudition(reviewInput, dependencies);
  if (reviewed.kind !== 'committed') throw new Error('expected a committed review');
  expect(reviewed.receipt.auditionId).toBe(auditionId);
  expect(reviewed.receipt.decision).toBe(decision);
  expect(reviewed.career.rotationAudition?.status).toBe('completed');
  expect(reviewed.career.rotationAudition?.outcome?.verdict).toBe(decision);
  expect(reviewed.career.rotationAudition?.reviewedThroughFixtureIndex).toBe(
    reviewed.universe.nextFixtureIndex,
  );
  if (decision === 'expand') {
    expect(reviewed.career.role?.minutesPerGame).toBeGreaterThan(roleBefore.minutesPerGame);
  } else {
    expect(reviewed.career.role?.minutesPerGame).toBe(
      reviewed.career.rotationAudition?.baselineRole.minutesPerGame,
    );
  }

  const replayedReview = await reviewHoopLegacyRotationAudition(reviewInput, dependencies);
  expect(replayedReview.kind).toBe('replayed');
  if (replayedReview.kind !== 'replayed') throw new Error('expected a review replay');
  expect(replayedReview.universe.revision).toBe(reviewed.universe.revision);

  const contest = await openHoopLegacyRookieOpportunity({ universeId }, dependencies);
  expect(contest?.career.role).toEqual(reviewed.career.role);
  expect(contest?.audition.status).toBe('completed');

  const contestSeason = await openHoopLegacySeason({ universeId }, dependencies);
  if (contestSeason === null) throw new Error('missing contest season');
  const franchiseId = reviewed.career.placement?.franchiseId;
  if (franchiseId === undefined) throw new Error('missing controlled franchise');
  const nextFixture = reviewed.universe.fixtures.find(
    (fixture, index) =>
      index >= reviewed.universe.nextFixtureIndex &&
      (fixture.homeFranchiseId === franchiseId || fixture.awayFranchiseId === franchiseId),
  );
  if (nextFixture === undefined) throw new Error('missing next controlled fixture');
  const nextRequest = buildHoopLegacySeasonFixtureRequest({
    universe: reviewed.universe,
    fixture: nextFixture,
    health: contestSeason.health ?? {},
  });
  const side =
    nextRequest.input.home.teamId === reviewed.career.placement?.franchiseId
      ? nextRequest.input.home
      : nextRequest.input.away;
  expect(side.rotation?.minuteTargets?.[reviewed.career.controlledPlayerId]).toBe(
    reviewed.career.role?.minutesPerGame,
  );

  const fast = simulateHoopLegacyHealthFixture(nextRequest.input, createEngineContext(), {
    dayOffset: nextRequest.dayOffset,
  });
  const watched = simulateRecordedHoopLegacyHealthFixture(
    nextRequest.input,
    createEngineContext(),
    { dayOffset: nextRequest.dayOffset },
  );
  if (fast.kind === 'forfeit' || watched.kind === 'forfeit') {
    throw new Error('the audition fixture unexpectedly forfeited');
  }
  const fastFacts = hoopLegacyGameFactsFromSimulation(nextRequest, fast);
  const watchedFacts = hoopLegacyGameFactsFromSimulation(nextRequest, watched);
  const controlledId = reviewed.career.controlledPlayerId;
  const fastLine = [...fastFacts.playerStats.home, ...fastFacts.playerStats.away].find(
    (line) => line.playerId === controlledId,
  );
  const watchedLine = [...watchedFacts.playerStats.home, ...watchedFacts.playerStats.away].find(
    (line) => line.playerId === controlledId,
  );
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

  const committedTrialGames = await repository.listGameFactsForPlayer(
    universeId,
    controlledId,
    reviewed.universe.seasonKey,
  );
  const trialGames = committedTrialGames.filter(
    (facts) =>
      facts.scheduleOrder >= (started.career.rotationAudition?.startedAtFixtureIndex ?? 0) &&
      facts.scheduleOrder < reviewed.universe.nextFixtureIndex,
  );
  expect(trialGames.length).toBeGreaterThanOrEqual(3);
  for (const facts of trialGames) {
    const line = [...facts.playerStats.home, ...facts.playerStats.away].find(
      (player) => player.playerId === controlledId,
    );
    expect(line?.seconds ?? 0).toBeGreaterThan(0);
  }

  const batch = await advanceHoopLegacySeason(
    {
      universeId,
      expectedRevision: contestSeason.universe.revision,
      expectedFixtureIndex: contestSeason.universe.nextFixtureIndex,
      commandId: 'audition-batch-after-review',
      maxFixtures: 64,
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (batch.kind === 'stale') throw new Error('unexpected stale batch');
  const batchFact = [...repository.facts.values()].find(
    (facts) => facts.fixtureId === nextFixture.fixtureId,
  );
  if (batchFact === undefined) throw new Error('the batch did not commit the next fixture');
  const batchLine = [...batchFact.playerStats.home, ...batchFact.playerStats.away].find(
    (line) => line.playerId === controlledId,
  );
  expect(batchLine?.seconds).toBe(fastLine?.seconds);
});

test('reviews the audition with an end decision and restores the baseline role', async () => {
  const universeId = 'legacy-audition-end';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createUniverse(repository, universeId);
  const dependencies = { repository, ...createSeasonSimulators() };
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'audition-end-career',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Audition End' }),
      startedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  const started = await startHoopLegacyRotationAudition(
    {
      universeId,
      expectedRevision: career.universe.revision,
      commandId: 'audition-end-start',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (started.kind !== 'committed') throw new Error('expected a committed audition');
  const baseline = started.career.rotationAudition?.baselineRole;
  if (baseline === undefined) throw new Error('missing audition baseline');
  const ready = await advanceToReview({ universeId, repository, dependencies });
  if (ready === null) throw new Error('missing audition read');
  let decisionPoint = ready;
  if (ready.audition.allowedDecisions.includes('extend')) {
    const extended = await reviewHoopLegacyRotationAudition(
      {
        universeId,
        expectedRevision: ready.universe.revision,
        commandId: 'audition-end-extend',
        decision: 'extend',
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (extended.kind !== 'committed') throw new Error('expected a committed extension');
    expect(extended.career.rotationAudition?.status).toBe('active');
    expect(extended.career.rotationAudition?.extensionsUsed).toBe(1);
    expect(extended.career.rotationAudition?.reviewAfterGames).toBe(5);
    expect(extended.career.rotationAudition?.reviewedThroughFixtureIndex).toBeNull();
    expect(extended.career.role).toEqual(started.career.rotationAudition?.trialRole);
    const resumed = await advanceToReview({
      universeId,
      repository,
      dependencies,
      minimumGames: 5,
      tag: 'audition-end-resume',
    });
    if (resumed === null) throw new Error('missing resumed audition read');
    decisionPoint = resumed;
  }
  const reviewed = await reviewHoopLegacyRotationAudition(
    {
      universeId,
      expectedRevision: decisionPoint.universe.revision,
      commandId: 'audition-end-review',
      decision: 'end',
      committedAtIso: COMMITTED_AT,
    },
    dependencies,
  );
  if (reviewed.kind !== 'committed') throw new Error('expected a committed review');
  expect(reviewed.career.role).toEqual(baseline);
  expect(reviewed.career.rotationAudition?.outcome?.roleAfter).toEqual(baseline);
  expect(reviewed.receipt.roleAfter).toEqual(baseline);
});

test('keeps an undrafted signing on a low-investment baseline role', async () => {
  const universeId = 'legacy-audition-undrafted';
  const repository = new MemoryHoopLegacySeasonRepository();
  await createUniverse(repository, universeId);
  const dependencies = { repository, ...createSeasonSimulators() };
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'audition-undrafted-career',
      build: {
        displayName: 'Undrafted Long Shot',
        age: 22,
        positions: ['SG'],
        heightInches: 76,
        weightLbs: 195,
        ratings: weakRatings(),
      },
      startedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  expect(career.career?.status).toBe('awaiting-signing');
  const offer = career.career?.pendingOffers[0];
  if (offer === undefined) throw new Error('missing undrafted offer');
  const signed = await signHoopLegacyUndraftedProspect(
    {
      universeId,
      expectedRevision: career.universe.revision,
      commandId: 'audition-undrafted-sign',
      draftId: career.career?.draftId ?? '',
      franchiseId: offer.franchiseId,
      contractKind: offer.contractKind,
      signedAtIso: STARTED_AT,
    },
    dependencies,
  );
  if (signed.kind !== 'committed') throw new Error('expected a committed signing');
  const read = await openHoopLegacyRookieOpportunity({ universeId }, dependencies);
  expect(read?.investment.tier).toBe('undrafted');
  expect(read?.investment.contractSecurity).toBe(
    offer.contractKind === 'two-way' ? 'two-way' : 'camp',
  );
  expect(read?.investment.evaluationRunwayGames).toBeLessThanOrEqual(8);
  expect(read?.role.minutesPerGame).toBeGreaterThan(0);
  expect(read?.role.minutesPerGame).toBeLessThan(16);
  expect(read?.audition.status).toBe('none');
  expect(read?.audition.canStart).toBe(true);
});
