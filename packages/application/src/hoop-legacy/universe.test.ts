/* eslint-disable @typescript-eslint/require-await -- the in-memory repository mirrors the async port */
import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_RULES_VERSION,
  canonicalJson,
  eraSimulationProfileSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyGameFacts,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  simulateHoopLegacyFixture,
  type EngineContext,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacyFixture,
  createHoopLegacyUniverse,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacyUniverse,
  type HoopLegacyFixtureSimulationRequest,
  type HoopLegacyFixtureSimulator,
  type HoopLegacyUniverseRepositoryPort,
} from './index.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';

class MemoryHoopLegacyRepository implements HoopLegacyUniverseRepositoryPort {
  universe: HoopLegacyUniverse | null = null;
  readonly facts = new Map<string, HoopLegacyGameFacts>();
  readonly commands = new Map<
    string,
    { input: HoopLegacyFixtureCommitInput; receipt: HoopLegacyFixtureCommitReceipt }
  >();

  async create(universe: HoopLegacyUniverse): Promise<HoopLegacyUniverse> {
    if (this.universe === null) {
      this.universe = universe;
      return universe;
    }
    if (canonicalJson(this.universe) !== canonicalJson(universe)) {
      throw new Error('universe already exists with different state');
    }
    return this.universe;
  }

  async open(universeId: string): Promise<HoopLegacyUniverse | null> {
    return this.universe?.universeId === universeId ? this.universe : null;
  }

  async commitFixture(
    input: HoopLegacyFixtureCommitInput,
  ): Promise<{ status: 'committed' | 'replayed'; receipt: HoopLegacyFixtureCommitReceipt }> {
    const stored = this.commands.get(input.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.input) !== canonicalJson(input)) {
        throw Object.assign(new Error('command payload changed'), { name: 'SaveConflictError' });
      }
      return { status: 'replayed', receipt: stored.receipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    const expected = universe.fixtures[universe.nextFixtureIndex];
    if (expected === undefined || expected.fixtureId !== input.facts.fixtureId) {
      throw Object.assign(new Error('not the next fixture'), { name: 'SaveConflictError' });
    }
    const receipt: HoopLegacyFixtureCommitReceipt = {
      commandId: input.commandId,
      universeId: input.universeId,
      fixtureId: input.facts.fixtureId,
      scheduleOrder: input.facts.scheduleOrder,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + 1,
      nextFixtureIndex: universe.nextFixtureIndex + 1,
    };
    this.universe = {
      ...universe,
      revision: receipt.revisionAfter,
      nextFixtureIndex: receipt.nextFixtureIndex,
    };
    this.facts.set(input.facts.fixtureId, input.facts);
    this.commands.set(input.commandId, { input, receipt });
    return { status: 'committed', receipt };
  }

  async getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null> {
    if (this.universe?.universeId !== universeId) return null;
    return this.facts.get(fixtureId) ?? null;
  }
}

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

function engineSimulator(context: EngineContext): HoopLegacyFixtureSimulator {
  return (request: HoopLegacyFixtureSimulationRequest): Promise<HoopLegacyGameFacts> =>
    Promise.resolve(
      hoopLegacyGameFactsFromSimulation(request, simulateHoopLegacyFixture(request.input, context)),
    );
}

function recordingSimulator(
  context: EngineContext,
  seen: EraSimulationProfile[],
): HoopLegacyFixtureSimulator {
  const simulate = engineSimulator(context);
  return (request) => {
    seen.push(request.input.profile);
    return simulate(request);
  };
}

test('creates the actual packaged modern league with stable identities and the shared schedule', async () => {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const repository = new MemoryHoopLegacyRepository();
  const created = await createHoopLegacyUniverse(
    {
      universeId: 'legacy-modern-test',
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );

  expect(created.universe.rulesVersion).toBe(HOOP_LEGACY_RULES_VERSION);
  expect(created.universe.seed).toBe(SEED);
  expect(created.universe.pinnedRoster.franchises).toHaveLength(30);
  expect(created.universe.pinnedProfile).toEqual(profile);
  expect(created.universe.fixtures).toHaveLength(1230);
  expect(created.universe.revision).toBe(0);
  expect(created.nextFixture).toBe(created.universe.fixtures[0] ?? null);
  expect(created.latestFacts).toBeNull();

  const franchiseById = new Map(
    roster.franchises.map((franchise) => [franchise.franchiseId, franchise]),
  );
  const appearances = new Map<string, number>();
  for (const [index, fixture] of created.universe.fixtures.entries()) {
    expect(fixture.scheduleOrder).toBe(index);
    const home = franchiseById.get(fixture.homeFranchiseId);
    const away = franchiseById.get(fixture.awayFranchiseId);
    expect(home).toBeDefined();
    expect(away).toBeDefined();
    expect(home?.displayName).not.toBe(away?.displayName);
    for (const franchiseId of [fixture.homeFranchiseId, fixture.awayFranchiseId]) {
      appearances.set(franchiseId, (appearances.get(franchiseId) ?? 0) + 1);
    }
  }
  expect(appearances.size).toBe(30);
  expect([...appearances.values()].every((count) => count === 82)).toBe(true);

  const reopened = await openHoopLegacyUniverse(
    { universeId: 'legacy-modern-test' },
    { repository },
  );
  expect(reopened?.universe).toEqual(created.universe);
  expect(reopened?.nextFixture).toEqual(created.nextFixture);
  expect(reopened?.latestFacts).toBeNull();
});

test('commits one accounted game, replays it idempotently, and reloads the same result', async () => {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const seen: EraSimulationProfile[] = [];
  const dependencies = {
    repository: new MemoryHoopLegacyRepository(),
    simulateFixture: recordingSimulator(createEngineContext(), seen),
  };
  const created = await createHoopLegacyUniverse(
    {
      universeId: 'legacy-accounted-game',
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    dependencies,
  );
  const firstFixture = created.nextFixture;
  if (firstFixture === null) throw new Error('Missing first fixture');

  const outcome = await advanceHoopLegacyFixture(
    {
      universeId: created.universe.universeId,
      expectedRevision: 0,
      commandId: 'legacy-game-command-0',
    },
    dependencies,
  );
  expect(seen).toEqual([profile]);
  expect(outcome.kind).toBe('committed');
  if (outcome.kind !== 'committed') throw new Error('Expected a committed game');
  expect(outcome.receipt).toMatchObject({
    fixtureId: firstFixture.fixtureId,
    scheduleOrder: 0,
    revisionBefore: 0,
    revisionAfter: 1,
    nextFixtureIndex: 1,
  });
  expect(outcome.facts.fixtureId).toBe(firstFixture.fixtureId);
  expect(outcome.facts.homeFranchiseId).toBe(firstFixture.homeFranchiseId);
  expect(outcome.facts.awayFranchiseId).toBe(firstFixture.awayFranchiseId);
  expect(outcome.facts.homePoints).not.toBe(outcome.facts.awayPoints);
  expect(outcome.facts.teamStats.home.periods).toHaveLength(4 + outcome.facts.overtimePeriods);
  expect(outcome.facts.teamStats.away.periods).toHaveLength(4 + outcome.facts.overtimePeriods);
  expect(outcome.facts.playerStats.home).toHaveLength(12);
  expect(outcome.facts.playerStats.away).toHaveLength(12);

  const homeRoster = created.universe.pinnedRoster.franchises.find(
    (franchise) => franchise.franchiseId === firstFixture.homeFranchiseId,
  );
  const awayRoster = created.universe.pinnedRoster.franchises.find(
    (franchise) => franchise.franchiseId === firstFixture.awayFranchiseId,
  );
  const homeIds = new Set<string>(homeRoster?.players.map((player) => player.playerId));
  const awayIds = new Set<string>(awayRoster?.players.map((player) => player.playerId));
  for (const player of outcome.facts.playerStats.home) {
    expect(homeIds.has(player.playerId)).toBe(true);
  }
  for (const player of outcome.facts.playerStats.away) {
    expect(awayIds.has(player.playerId)).toBe(true);
  }
  const playerPointTotal = (players: HoopLegacyGameFacts['playerStats']['home']): number =>
    players.reduce((total, player) => total + player.points, 0);
  expect(playerPointTotal(outcome.facts.playerStats.home)).toBe(outcome.facts.homePoints);
  expect(playerPointTotal(outcome.facts.playerStats.away)).toBe(outcome.facts.awayPoints);

  const replayed = await advanceHoopLegacyFixture(
    {
      universeId: created.universe.universeId,
      expectedRevision: 0,
      commandId: 'legacy-game-command-0',
    },
    dependencies,
  );
  expect(replayed.kind).toBe('replayed');
  if (replayed.kind !== 'replayed') throw new Error('Expected a replayed command');
  expect(replayed.receipt).toEqual(outcome.receipt);
  expect(replayed.facts).toEqual(outcome.facts);
  expect(dependencies.repository.facts.size).toBe(1);

  const reopened = await openHoopLegacyUniverse(
    { universeId: created.universe.universeId },
    dependencies,
  );
  expect(reopened?.universe.revision).toBe(1);
  expect(reopened?.universe.nextFixtureIndex).toBe(1);
  expect(reopened?.latestFacts).toEqual(outcome.facts);
  expect(reopened?.nextFixture).toEqual(created.universe.fixtures[1] ?? null);
});

test('replays the same seeded fixture identically in a separate universe', async () => {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const context = createEngineContext();
  const simulateFixture = engineSimulator(context);
  const factsFor = async (universeId: string): Promise<HoopLegacyGameFacts> => {
    const dependencies = {
      repository: new MemoryHoopLegacyRepository(),
      simulateFixture,
    };
    await createHoopLegacyUniverse(
      {
        universeId,
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      dependencies,
    );
    const outcome = await advanceHoopLegacyFixture(
      {
        universeId,
        expectedRevision: 0,
        commandId: `${universeId}-game-0`,
      },
      dependencies,
    );
    if (outcome.kind !== 'committed') {
      throw new Error(`Expected a committed game, got ${outcome.kind}`);
    }
    return outcome.facts;
  };

  const first = await factsFor('legacy-reproducible-a');
  const second = await factsFor('legacy-reproducible-b');
  expect(second).toEqual(first);
});

test('rejects a creation profile that is not the modern profile for the pinned season', async () => {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const repository = new MemoryHoopLegacyRepository();
  const create = (creationProfile: EraSimulationProfile) =>
    createHoopLegacyUniverse(
      {
        universeId: 'legacy-profile-mismatch',
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile: creationProfile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    );

  await expect(
    create(eraSimulationProfileSchema.parse({ ...profile, eraId: '1990s' })),
  ).rejects.toThrow(/2020s/);
  await expect(
    create(eraSimulationProfileSchema.parse({ ...profile, seasons: ['1999-00'] })),
  ).rejects.toThrow(/does not cover/);
  expect(repository.universe).toBeNull();
});

test('advances a reopened universe from the profile pinned at creation', async () => {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const seen: EraSimulationProfile[] = [];
  const dependencies = {
    repository: new MemoryHoopLegacyRepository(),
    simulateFixture: recordingSimulator(createEngineContext(), seen),
  };
  await createHoopLegacyUniverse(
    {
      universeId: 'legacy-pinned-profile',
      universeKind: 'standard',
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    dependencies,
  );
  const reopened = await openHoopLegacyUniverse(
    { universeId: 'legacy-pinned-profile' },
    dependencies,
  );
  expect(reopened?.universe.pinnedProfile).toEqual(profile);

  const outcome = await advanceHoopLegacyFixture(
    {
      universeId: 'legacy-pinned-profile',
      expectedRevision: 0,
      commandId: 'legacy-pinned-profile-game-0',
    },
    dependencies,
  );
  expect(outcome.kind).toBe('committed');
  expect(seen).toEqual([profile]);
});
