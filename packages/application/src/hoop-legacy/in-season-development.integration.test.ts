import { expect, test } from 'bun:test';
import {
  eraSimulationProfileSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyUniverse,
  type ModernRoster,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { hoopLegacyOverallOf, hoopLegacyStandardPresetBuild } from '@hoop-rush/engine';
import {
  advanceHoopLegacySeason,
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyControlledDevelopmentState,
  openHoopLegacySeason,
  startHoopLegacyCareer,
  submitHoopLegacyPregameChoice,
  type HoopLegacySeasonSnapshot,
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

function boundaryRatings(): SimulationRatings {
  const ratings = Object.fromEntries(
    Object.keys(hoopLegacyStandardPresetBuild().ratings).map((key) => [key, 60]),
  ) as SimulationRatings;
  ratings.midrange = 67;
  return ratings;
}

function controlledRequestPlayer(
  universe: HoopLegacyUniverse,
  fixture: NonNullable<HoopLegacySeasonSnapshot['nextFixture']>,
  playerId: string,
) {
  const request = buildHoopLegacySeasonFixtureRequest({ universe, fixture });
  const roster = [...request.input.home.roster, ...request.input.away.roster];
  const player = roster.find((candidate) => candidate.playerId === playerId);
  if (player === undefined) throw new Error('controlled athlete is missing from the next fixture');
  return player;
}

function optionOverall(
  player: SimulationPlayer,
  option: {
    readonly rating: keyof SimulationRatings;
    readonly current: number;
    readonly points: number;
  },
): number {
  return hoopLegacyOverallOf(
    { ...player.ratings, [option.rating]: option.current + option.points },
    player.positions,
  );
}

async function firstOffer(
  universeId: string,
  maxFixtures: number,
): Promise<{ readonly season: HoopLegacySeasonSnapshot; readonly factCount: number }> {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const repository = new MemoryHoopLegacySeasonRepository();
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
  const career = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: `${universeId}-career`,
      build: hoopLegacyStandardPresetBuild({
        displayName: 'In Season Rookie',
        ratings: boundaryRatings(),
      }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  const dependencies = { repository, ...createSeasonSimulators() };
  let season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');
  for (let step = 0; step < 800; step += 1) {
    if (season.pendingDevelopment !== null) {
      return { season, factCount: repository.facts.size };
    }
    if (season.pendingDecision !== null) {
      const choice = await submitHoopLegacyPregameChoice(
        {
          universeId,
          expectedRevision: season.universe.revision,
          commandId: `${universeId}-skip-${String(season.universe.revision)}`,
          decisionId: season.pendingDecision.decisionId,
          approach: 'scoring-load',
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      if (choice.kind === 'stale') throw new Error('unexpected stale choice');
      season = choice;
      continue;
    }
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `${universeId}-batch-${String(season.universe.revision)}`,
        maxFixtures,
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('unexpected stale batch');
    season = outcome;
  }
  throw new Error('no in-season development offer was queued');
}

test(
  'queues the same skill offer across fast batches and single-game stops',
  async () => {
    const [fast, single] = await Promise.all([
      firstOffer('legacy-development-fast', 64),
      firstOffer('legacy-development-single', 1),
    ]);
    const fastOffer = fast.season.pendingDevelopment;
    const singleOffer = single.season.pendingDevelopment;
    expect(fastOffer).not.toBeNull();
    expect(singleOffer).not.toBeNull();
    expect(fastOffer?.options).toEqual(singleOffer?.options);
    expect(fastOffer?.available).toBe(singleOffer?.available);
    expect(fastOffer?.gameNumber).toBe(21);
    expect(fast.factCount).toBe(single.factCount);
  },
  { timeout: 240_000 },
);

test(
  'queues, reloads, and commits in-season skill growth through the real season command path',
  async () => {
    const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
    const universeId = 'legacy-in-season-development';
    const repository = new MemoryHoopLegacySeasonRepository();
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
    const career = await startHoopLegacyCareer(
      {
        universeId,
        expectedRevision: 0,
        commandId: `${universeId}-career`,
        build: hoopLegacyStandardPresetBuild({
          displayName: 'In Season Rookie',
          ratings: boundaryRatings(),
        }),
        startedAtIso: STARTED_AT,
      },
      { repository },
    );
    if (career.kind !== 'committed') throw new Error('expected a committed career');
    const dependencies = { repository, ...createSeasonSimulators() };
    const playerId = repository.universe?.career?.controlledPlayerId;
    if (playerId === undefined) throw new Error('missing controlled athlete');

    let season = await openHoopLegacySeason({ universeId }, dependencies);
    if (season === null) throw new Error('missing season');

    const untilDevelopment = async (): Promise<HoopLegacySeasonSnapshot> => {
      for (let step = 0; step < 40; step += 1) {
        if (season === null) throw new Error('missing season');
        if (season.pendingDevelopment !== null) return season;
        if (season.pendingDecision !== null) {
          const choice = await submitHoopLegacyPregameChoice(
            {
              universeId,
              expectedRevision: season.universe.revision,
              commandId: `${universeId}-skip-${String(season.universe.revision)}`,
              decisionId: season.pendingDecision.decisionId,
              approach: 'scoring-load',
              committedAtIso: COMMITTED_AT,
            },
            dependencies,
          );
          if (choice.kind === 'stale') throw new Error('unexpected stale choice');
          season = choice;
          continue;
        }
        const outcome = await advanceHoopLegacySeason(
          {
            universeId,
            expectedRevision: season.universe.revision,
            expectedFixtureIndex: season.universe.nextFixtureIndex,
            commandId: `${universeId}-batch-${String(season.universe.revision)}-${String(step)}`,
            maxFixtures: 64,
            committedAtIso: COMMITTED_AT,
          },
          dependencies,
        );
        if (outcome.kind === 'stale') throw new Error('unexpected stale batch');
        season = outcome;
      }
      throw new Error('no in-season development offer was queued');
    };

    const first = await untilDevelopment();
    const firstOffer = first.pendingDevelopment;
    if (firstOffer === null) throw new Error('missing first development offer');
    expect(first.pendingDecision).not.toBeNull();
    expect(firstOffer.options.every((option) => option.headroom > 0)).toBe(true);

    const reloaded = await openHoopLegacySeason({ universeId }, dependencies);
    expect(reloaded?.pendingDevelopment).toEqual(firstOffer);

    const playerBefore = hoopLegacyControlledDevelopmentState(first.universe);
    if (playerBefore === null) throw new Error('missing controlled player state');
    const overallBefore = hoopLegacyOverallOf(
      playerBefore.player.ratings,
      playerBefore.player.positions,
    );
    const movingOption = firstOffer.options.find(
      (option) => optionOverall(playerBefore.player, option) !== overallBefore,
    );
    if (movingOption === undefined) throw new Error('no offered skill can move the rounded OVR');

    const firstCommandId = `${universeId}-first-development`;
    const firstChoice = await submitHoopLegacyPregameChoice(
      {
        universeId,
        expectedRevision: first.universe.revision,
        commandId: firstCommandId,
        decisionId: first.pendingDecision?.decisionId ?? '',
        approach: 'creation-load',
        development: { offerId: firstOffer.offerId, rating: movingOption.rating },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (firstChoice.kind === 'stale') throw new Error('unexpected stale development choice');
    expect(firstChoice.kind).toBe('committed');
    const firstRecap = firstChoice.receipt.development ?? null;
    if (firstRecap === null) throw new Error('missing committed development recap');
    expect(firstRecap.applied).toBe(true);
    expect(firstRecap.after).toBe(movingOption.current + movingOption.points);
    expect(firstRecap.overallBefore).toBe(overallBefore);
    expect(firstRecap.overallAfter).not.toBe(firstRecap.overallBefore);

    const committedUniverse = firstChoice.universe;
    const controlledFranchiseId = committedUniverse.career?.placement?.franchiseId;
    if (controlledFranchiseId === undefined) throw new Error('missing controlled franchise');
    const nextControlledFixture = committedUniverse.fixtures
      .slice(committedUniverse.nextFixtureIndex)
      .find(
        (fixture) =>
          fixture.homeFranchiseId === controlledFranchiseId ||
          fixture.awayFranchiseId === controlledFranchiseId,
      );
    if (nextControlledFixture === undefined) throw new Error('missing next controlled fixture');
    const nextGamePlayer = controlledRequestPlayer(
      committedUniverse,
      nextControlledFixture,
      playerId,
    );
    expect(nextGamePlayer.ratings[movingOption.rating]).toBe(firstRecap.after);
    expect(nextGamePlayer.overall).toBe(firstRecap.overallAfter);

    const replay = await submitHoopLegacyPregameChoice(
      {
        universeId,
        expectedRevision: first.universe.revision,
        commandId: firstCommandId,
        decisionId: first.pendingDecision?.decisionId ?? '',
        approach: 'creation-load',
        development: { offerId: firstOffer.offerId, rating: movingOption.rating },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (replay.kind !== 'replayed') throw new Error('expected an idempotent replay');
    expect(replay.receipt).toEqual(firstChoice.receipt);
    expect(replay.universe.revision).toBe(firstChoice.universe.revision);
    expect(replay.lastDevelopment).toEqual(firstRecap);

    season = firstChoice;
    const second = await untilDevelopment();
    const secondOffer = second.pendingDevelopment;
    if (secondOffer === null) throw new Error('missing second development offer');
    const playerSecond = hoopLegacyControlledDevelopmentState(second.universe);
    if (playerSecond === null) throw new Error('missing controlled player state');
    const secondBefore = hoopLegacyOverallOf(
      playerSecond.player.ratings,
      playerSecond.player.positions,
    );
    const steadyOption = secondOffer.options.find(
      (option) => optionOverall(playerSecond.player, option) === secondBefore,
    );
    if (steadyOption === undefined) throw new Error('no offered skill keeps the rounded OVR');

    const secondChoice = await submitHoopLegacyPregameChoice(
      {
        universeId,
        expectedRevision: second.universe.revision,
        commandId: `${universeId}-second-development`,
        decisionId: second.pendingDecision?.decisionId ?? '',
        approach: 'scoring-load',
        development: { offerId: secondOffer.offerId, rating: steadyOption.rating },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    if (secondChoice.kind === 'stale') throw new Error('unexpected stale second development');
    const secondRecap = secondChoice.receipt.development ?? null;
    if (secondRecap === null) throw new Error('missing second development recap');
    expect(secondRecap.applied).toBe(true);
    expect(secondRecap.overallAfter).toBe(secondRecap.overallBefore);

    const afterReload = await openHoopLegacySeason({ universeId }, dependencies);
    expect(afterReload?.lastDevelopment).toEqual(secondRecap);
    expect(afterReload?.pendingDevelopment).toBeNull();
    const reloadedPlayer = hoopLegacyControlledDevelopmentState(
      afterReload?.universe ?? secondChoice.universe,
    );
    expect(reloadedPlayer?.player.ratings[steadyOption.rating]).toBe(secondRecap.after);
    expect(reloadedPlayer?.player.overall).toBe(secondRecap.overallAfter);
  },
  { timeout: 240_000 },
);
