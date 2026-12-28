import { expect, test } from 'bun:test';
import {
  canonicalJson,
  eraSimulationProfileSchema,
  hoopLegacySeasonCheckpointSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyUniverse,
  type ModernRoster,
  type SimulationPlayer,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyPlayerOverall,
  hoopLegacyWithControlledTendencies,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyFixture,
} from '@hoop-rush/engine';
import {
  buildHoopLegacySeasonFixtureRequest,
  createHoopLegacyUniverse,
  hoopLegacyLiveRosterPlayers,
  openHoopLegacyPlaystyle,
  startHoopLegacyCareer,
  updateHoopLegacyPlaystyle,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository } from './season-test-support.ts';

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

function controlledPlayerOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): SimulationPlayer | undefined {
  const league = universe.league;
  if (league?.version === 1) {
    return league.additions.find((candidate) => candidate.player.playerId === playerId)?.player;
  }
  if (league?.version === 2) {
    return (
      league.teams
        .flatMap((team) => team.roster)
        .find((state) => state.player.playerId === playerId)?.player ??
      league.freeAgents.find((state) => state.player.playerId === playerId)?.player
    );
  }
  return undefined;
}

async function playstyleCareer(input?: { universeId?: string }) {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const universeId = input?.universeId ?? 'playstyle-career';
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
  const started = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: `${universeId}-career`,
      build: hoopLegacyStandardPresetBuild({
        displayName: 'Playstyle',
        rise: { background: 'college' },
        tendencies: { shotRate: 8, threePointRate: 34 },
      }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (started.kind !== 'committed') throw new Error('expected a committed career');
  const universe = started.universe;
  const career = universe.career;
  if (career === null || career === undefined || career.status !== 'active') {
    throw new Error('expected an active drafted career');
  }
  repository.season = hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: 1,
    universeId,
    seasonKey: universe.seasonKey,
    stage: 'regular-season',
    pendingDecision: null,
    playoffGamesPlayed: 0,
    championFranchiseId: null,
    runnerUpFranchiseId: null,
    summaryId: null,
    completedAtIso: null,
    updatedAtIso: COMMITTED_AT,
  });
  return { universeId, repository, universe, career };
}

test(
  'creation choices reach the draft, roster, and fixture request; a career update persists atomically without touching history',
  async () => {
    const setup = await playstyleCareer();
    const dependencies = { repository: setup.repository };
    const career = setup.career;
    const franchiseId = career.placement?.franchiseId;
    if (franchiseId === undefined) throw new Error('missing placement');

    const beforePlayer = controlledPlayerOf(setup.universe, career.controlledPlayerId);
    if (beforePlayer === undefined) throw new Error('missing controlled player');
    expect(beforePlayer.tendencies.shotRate).toBe(8);
    expect(beforePlayer.tendencies.threePointRate).toBe(34);
    expect(hoopLegacyLiveRosterPlayers(setup.universe, franchiseId)).toContainEqual(beforePlayer);

    const draftBefore = await setup.repository.getDraft(setup.universeId, career.draftId);
    if (draftBefore === null) throw new Error('missing draft facts');
    const draftProspect = draftBefore.prospects.find(
      (prospect) => prospect.prospectId === career.controlledPlayerId,
    );
    expect(draftProspect?.player.tendencies.shotRate).toBe(8);
    expect(draftProspect?.player.tendencies.threePointRate).toBe(34);

    const opened = await openHoopLegacyPlaystyle({ universeId: setup.universeId }, dependencies);
    if (opened === null) throw new Error('missing playstyle snapshot');
    expect(opened.eligible).toBe(true);
    expect(opened.controls.find((control) => control.key === 'shotRate')?.value).toBe(8);
    expect(opened.overall).toBe(hoopLegacyPlayerOverall(beforePlayer));

    const fixtures = setup.universe.fixtures.filter(
      (fixture) =>
        fixture.homeFranchiseId === franchiseId || fixture.awayFranchiseId === franchiseId,
    );
    const firstFixture = fixtures[0];
    if (firstFixture === undefined) throw new Error('missing controlled fixture');
    const controlledInRequest = (universe: HoopLegacyUniverse) => {
      const request = buildHoopLegacySeasonFixtureRequest({ universe, fixture: firstFixture });
      const side =
        request.input.home.teamId === franchiseId ? request.input.home : request.input.away;
      return side.roster.find((player) => player.playerId === career.controlledPlayerId);
    };
    expect(controlledInRequest(setup.universe)?.tendencies.shotRate).toBe(8);
    expect(controlledInRequest(setup.universe)?.tendencies.threePointRate).toBe(34);

    const checkpointBefore = canonicalJson(setup.repository.season);

    const outcome = await updateHoopLegacyPlaystyle(
      {
        universeId: setup.universeId,
        expectedRevision: setup.universe.revision,
        commandId: 'playstyle-update-1',
        tendencies: {
          shotRate: 40,
          threePointRate: 12,
          rimFrequency: 55,
          passRate: 38,
          isolationRate: 24,
        },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    expect(outcome.kind).toBe('committed');
    if (outcome.kind !== 'committed') throw new Error('expected a committed playstyle update');
    expect(outcome.receipt.tendenciesBefore.shotRate).toBe(8);
    expect(outcome.receipt.tendenciesAfter.shotRate).toBe(40);
    expect(outcome.receipt.tendenciesAfter.threePointRate).toBe(12);
    expect(outcome.receipt.overall).toBe(hoopLegacyPlayerOverall(beforePlayer));
    expect(outcome.universe.revision).toBe(setup.universe.revision + 1);
    expect(canonicalJson(outcome.career)).toBe(canonicalJson(career));

    const afterPlayer = controlledPlayerOf(outcome.universe, career.controlledPlayerId);
    if (afterPlayer === undefined) throw new Error('missing updated player');
    expect(afterPlayer.ratings).toEqual(beforePlayer.ratings);
    expect(hoopLegacyPlayerOverall(afterPlayer)).toBe(hoopLegacyPlayerOverall(beforePlayer));
    expect(afterPlayer.tendencies).toMatchObject({
      shotRate: 40,
      threePointRate: 12,
      rimFrequency: 55,
      passRate: 38,
      isolationRate: 24,
    });
    for (const [key, value] of Object.entries(beforePlayer.tendencies)) {
      if (!(key in outcome.receipt.tendenciesAfter)) {
        expect(afterPlayer.tendencies[key as keyof typeof afterPlayer.tendencies]).toBe(value);
      }
    }

    // Draft evidence and the season checkpoint are history: neither moves.
    const draftAfter = await setup.repository.getDraft(setup.universeId, career.draftId);
    expect(canonicalJson(draftAfter)).toBe(canonicalJson(draftBefore));
    expect(canonicalJson(setup.repository.season)).toBe(checkpointBefore);

    const reopened = await openHoopLegacyPlaystyle({ universeId: setup.universeId }, dependencies);
    expect(reopened?.tendencies?.shotRate).toBe(40);
    expect(reopened?.controls.find((control) => control.key === 'rimFrequency')?.value).toBe(55);
    expect(controlledInRequest(outcome.universe)?.tendencies.shotRate).toBe(40);
    expect(controlledInRequest(outcome.universe)?.tendencies.threePointRate).toBe(12);
    expect(controlledInRequest(outcome.universe)?.tendencies.rimFrequency).toBe(55);

    const replay = await updateHoopLegacyPlaystyle(
      {
        universeId: setup.universeId,
        expectedRevision: setup.universe.revision,
        commandId: 'playstyle-update-1',
        tendencies: {
          shotRate: 40,
          threePointRate: 12,
          rimFrequency: 55,
          passRate: 38,
          isolationRate: 24,
        },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    expect(replay.kind).toBe('replayed');
    expect(setup.repository.universe?.revision).toBe(outcome.universe.revision);
    expect(
      [...setup.repository.careerCommands.values()].filter((entry) => entry.kind === 'playstyle'),
    ).toHaveLength(1);

    const stale = await updateHoopLegacyPlaystyle(
      {
        universeId: setup.universeId,
        expectedRevision: setup.universe.revision,
        commandId: 'playstyle-update-stale',
        tendencies: { shotRate: 1 },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    expect(stale.kind).toBe('stale');
    expect(setup.repository.universe?.revision).toBe(outcome.universe.revision);

    const unchanged = await updateHoopLegacyPlaystyle(
      {
        universeId: setup.universeId,
        expectedRevision: outcome.universe.revision,
        commandId: 'playstyle-update-unchanged',
        tendencies: { shotRate: 40 },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    expect(unchanged.kind).toBe('unchanged');
    expect(setup.repository.universe?.revision).toBe(outcome.universe.revision);

    const lowVolume = hoopLegacyWithControlledTendencies(
      outcome.universe,
      career.controlledPlayerId,
      { shotRate: 8 },
    );
    if (lowVolume === null) throw new Error('missing live player');
    const ctx = createEngineContext();
    const attempts = (universe: HoopLegacyUniverse) => {
      let total = 0;
      for (const fixture of fixtures) {
        const request = buildHoopLegacySeasonFixtureRequest({ universe, fixture });
        const result = simulateHoopLegacyFixture(request.input, ctx).result;
        const line = [...result.home.players, ...result.away.players].find(
          (player) => player.playerId === career.controlledPlayerId,
        );
        total += line?.fieldGoals.attempted ?? 0;
      }
      return total;
    };
    const beforeAttempts = attempts(lowVolume);
    const afterAttempts = attempts(outcome.universe);
    expect(beforeAttempts).toBeGreaterThan(0);
    expect(afterAttempts).toBeGreaterThan(beforeAttempts);
  },
  { timeout: 120_000 },
);

test(
  'a universe without a controlled career reads ineligible and refuses the update',
  async () => {
    const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
    const repository = new MemoryHoopLegacySeasonRepository();
    await createHoopLegacyUniverse(
      {
        universeId: 'playstyle-empty',
        universeKind: 'standard',
        seed: SEED,
        roster,
        profile,
        createdAtIso: CREATED_AT,
      },
      { repository },
    );
    const dependencies = { repository };
    const opened = await openHoopLegacyPlaystyle({ universeId: 'playstyle-empty' }, dependencies);
    expect(opened?.eligible).toBe(false);
    expect(opened?.tendencies).toBeNull();
    const outcome = await updateHoopLegacyPlaystyle(
      {
        universeId: 'playstyle-empty',
        expectedRevision: 0,
        commandId: 'playstyle-empty-update',
        tendencies: { shotRate: 40 },
        committedAtIso: COMMITTED_AT,
      },
      dependencies,
    );
    expect(outcome.kind).toBe('ineligible');
    expect(repository.universe?.revision).toBe(0);
  },
  { timeout: 120_000 },
);
