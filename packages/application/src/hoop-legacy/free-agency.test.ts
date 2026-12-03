import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  REQUIRED_RATING_KEYS,
  eraSimulationProfileSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  parseModernRoster,
  playerVersionIdSchema,
  seasonKeySchema,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyCareer,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyPlayerState,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import {
  hoopLegacyFreeAgentMarketCarriesCapBreakerPerk,
  hoopLegacyPersonId,
  hoopLegacyPlayerOverall,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacySeason,
  createHoopLegacyUniverse,
  hoopLegacyPinnedPlayerVersionId,
  openHoopLegacyCapBreakers,
  openHoopLegacyFreeAgency,
  openHoopLegacySeason,
  signHoopLegacyFreeAgent,
  spendHoopLegacyCapBreaker,
  submitHoopLegacyPregameChoice,
  toHoopLegacySimulationPlayer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const SIGNED_AT = '2026-11-28T14:00:00.000Z';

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

function careerIdFor(universeId: string): HoopLegacyCareer['careerId'] {
  return idSchema.parse(`hl-career-${universeId}`);
}

async function unsignedCareerUniverse(input: {
  readonly universeId: string;
  readonly repository: MemoryHoopLegacySeasonRepository;
  readonly fullTeamIndex?: number;
  readonly seed?: ReturnType<typeof seedSchema.parse>;
  readonly developmentCaps?: HoopLegacyDevelopmentCaps;
}): Promise<{
  readonly universe: HoopLegacyUniverse;
  readonly player: HoopLegacyPlayerState;
}> {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  await createHoopLegacyUniverse(
    {
      universeId: input.universeId,
      universeKind: 'standard',
      seed: input.seed ?? SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository: input.repository },
  );
  const created = input.repository.universe;
  if (created === null) throw new Error('missing created universe');

  const teams = created.pinnedRoster.franchises.map((franchise) => ({
    franchiseId: franchise.franchiseId,
    roster: franchise.players.map((player) => {
      const simulation = toHoopLegacySimulationPlayer(
        player,
        hoopLegacyPinnedPlayerVersionId(created, franchise.franchiseId, player.playerId),
      );
      const versionId = simulation.playerVersionId;
      if (versionId === undefined) throw new Error('missing player version');
      return {
        player: simulation,
        personId: hoopLegacyPersonId(created.seed, player.playerId),
        age: player.age,
        contract: { yearsRemaining: 3, annualSalary: 2_000_000 },
        potentialOverall: null,
        availability: { playerId: player.playerId, available: true },
        development: { bankedPoints: 0, plan: null },
      };
    }),
  }));
  const controlledTeam = teams[0];
  if (controlledTeam === undefined) throw new Error('missing controlled team');
  const controlled = controlledTeam.roster[0];
  if (controlled === undefined) throw new Error('missing controlled player');
  controlledTeam.roster = controlledTeam.roster.filter(
    (candidate) => candidate.player.playerId !== controlled.player.playerId,
  );
  const player: HoopLegacyPlayerState = {
    ...controlled,
    contract: { yearsRemaining: 0, annualSalary: controlled.contract.annualSalary },
    ...(input.developmentCaps === undefined ? {} : { developmentCaps: input.developmentCaps }),
  };
  if (player.player.playerVersionId === undefined) {
    throw new Error('missing controlled player version');
  }
  const career: HoopLegacyCareer = {
    careerId: careerIdFor(input.universeId),
    controlledPlayerId: player.player.playerId,
    controlledPersonId: player.personId,
    controlledPlayerVersionId: playerVersionIdSchema.parse(player.player.playerVersionId),
    draftId: idSchema.parse(`hl-draft-${input.universeId}`),
    status: 'free-agent',
    placement: null,
    role: null,
    pendingOffers: [],
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: STARTED_AT,
  };
  const universe = hoopLegacyUniverseSchema.parse({
    ...created,
    revision: created.revision + 1,
    league: { version: 2, teams, freeAgents: [player] },
    career,
  });
  input.repository.universe = universe;
  return { universe, player };
}

test('signs a veteran offer, resumes the profile, and reloads the active season', async () => {
  const universeId = 'legacy-free-agent';
  const repository = new MemoryHoopLegacySeasonRepository();
  const { player } = await unsignedCareerUniverse({ universeId, repository });

  const opened = await openHoopLegacyFreeAgency({ universeId }, { repository });
  if (opened === null || opened.pendingFreeAgency === null) {
    throw new Error('expected a pending free-agent decision');
  }
  expect(opened.pendingFreeAgency.offers.length).toBeGreaterThan(0);
  const offer = opened.pendingFreeAgency.offers[0];
  if (offer === undefined) throw new Error('missing offer');

  const tampered = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-tampered',
      offer: { ...offer, annualSalary: offer.annualSalary + 1 },
      signedAtIso: SIGNED_AT,
    },
    { repository },
  ).catch((error: unknown) => error);
  expect(tampered).toBeInstanceOf(Error);
  expect((tampered as Error).name).toBe('SaveConflictError');
  expect(repository.universe?.career?.status).toBe('free-agent');

  const signed = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-signing',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(signed.kind).toBe('committed');
  if (signed.kind !== 'committed') throw new Error('expected a committed signing');
  const career = signed.career;
  expect(career?.status).toBe('active');
  expect(career?.placement).toEqual({ kind: 'free-agent', franchiseId: offer.franchiseId });
  expect(career?.role).toEqual(offer.role);
  expect(career?.controlledPlayerId).toBe(player.player.playerId);
  expect(career?.controlledPlayerVersionId).toBe(player.player.playerVersionId);

  const league = signed.universe.league;
  if (league?.version !== 2) throw new Error('missing canonical league');
  const team = league.teams.find((candidate) => candidate.franchiseId === offer.franchiseId);
  const signedPlayer = team?.roster.find(
    (candidate) => candidate.player.playerId === player.player.playerId,
  );
  expect(signedPlayer?.age).toBe(player.age);
  expect(signedPlayer?.personId).toBe(player.personId);
  expect(signedPlayer?.player.displayName).toBe(player.player.displayName);
  expect(signedPlayer?.player.playerVersionId).toBe(player.player.playerVersionId);
  expect(signedPlayer?.development).toEqual(player.development);
  expect(signedPlayer?.contract).toEqual({
    yearsRemaining: offer.yearsRemaining,
    annualSalary: offer.annualSalary,
  });
  expect(
    league.freeAgents.some((candidate) => candidate.player.playerId === player.player.playerId),
  ).toBe(false);

  const reopened = await openHoopLegacyFreeAgency({ universeId }, { repository });
  expect(reopened?.career?.status).toBe('active');
  expect(reopened?.pendingFreeAgency).toBeNull();

  const replay = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-signing',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(replay.kind).toBe('replayed');
  if (replay.kind !== 'replayed') throw new Error('expected a replayed signing');
  expect(replay.universe.revision).toBe(signed.universe.revision);

  const stale = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-stale',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(stale.kind).toBe('stale');

  const dependencies = { repository, ...createSeasonSimulators() };
  let season = await openHoopLegacySeason({ universeId }, dependencies);
  if (season === null) throw new Error('missing season');
  for (let step = 0; step < 4 && season.universe.nextFixtureIndex === 0; step += 1) {
    const outcome = await advanceHoopLegacySeason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedFixtureIndex: season.universe.nextFixtureIndex,
        commandId: `free-agent-season-${String(step)}`,
        maxFixtures: 1,
        committedAtIso: SIGNED_AT,
      },
      dependencies,
    );
    if (outcome.kind === 'stale') throw new Error('unexpected stale season batch');
    season = outcome;
    if (season.pendingDecision !== null) {
      const choice = await submitHoopLegacyPregameChoice(
        {
          universeId,
          expectedRevision: season.universe.revision,
          commandId: `free-agent-choice-${String(step)}`,
          decisionId: season.pendingDecision.decisionId,
          approach: 'scoring-load',
          committedAtIso: SIGNED_AT,
        },
        dependencies,
      );
      if (choice.kind === 'stale') throw new Error('unexpected stale choice');
      season = choice;
    }
  }
  expect(season.universe.nextFixtureIndex).toBeGreaterThan(0);
  expect(season.universe.career?.status).toBe('active');
  expect(season.universe.career?.placement).toEqual({
    kind: 'free-agent',
    franchiseId: offer.franchiseId,
  });
});

test('keeps undoable offers visible after a pending free-agent reload', async () => {
  const universeId = 'legacy-free-agent-pending';
  const repository = new MemoryHoopLegacySeasonRepository();
  await unsignedCareerUniverse({ universeId, repository });
  const first = await openHoopLegacyFreeAgency({ universeId }, { repository });
  const second = await openHoopLegacyFreeAgency({ universeId }, { repository });
  expect(first?.pendingFreeAgency?.offers).toEqual(second?.pendingFreeAgency?.offers);
  expect(first?.career?.status).toBe('free-agent');

  const stored = first?.pendingFreeAgency?.offers ?? [];
  if (first?.career === null || first?.career === undefined) {
    throw new Error('expected a free-agent career');
  }
  repository.universe = hoopLegacyUniverseSchema.parse({
    ...first.universe,
    career: { ...first.career, freeAgentOffers: stored },
  });
  const reopened = await openHoopLegacyFreeAgency({ universeId }, { repository });
  expect(reopened?.pendingFreeAgency?.offers).toEqual(stored);
});

test('rejects a saved offer when the franchise has filled its roster', async () => {
  const universeId = 'legacy-free-agent-full-roster';
  const repository = new MemoryHoopLegacySeasonRepository();
  await unsignedCareerUniverse({ universeId, repository });
  const opened = await openHoopLegacyFreeAgency({ universeId }, { repository });
  if (opened === null || opened.pendingFreeAgency === null || opened.career === null) {
    throw new Error('expected a pending free-agent decision');
  }
  const offer = opened.pendingFreeAgency.offers[0];
  if (offer === undefined) throw new Error('missing offer');
  const league = opened.universe.league;
  if (league?.version !== 2) throw new Error('missing canonical league');
  const teams = league.teams.map((team) => ({ ...team, roster: [...team.roster] }));
  const target = teams.find((team) => team.franchiseId === offer.franchiseId);
  if (target === undefined) throw new Error('missing offered team');
  while (target.roster.length < HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
    const donor = teams.find(
      (team) => team.franchiseId !== target.franchiseId && team.roster.length > 5,
    );
    const player = donor?.roster.pop();
    if (donor === undefined || player === undefined) throw new Error('missing donor player');
    target.roster.push(player);
  }
  repository.universe = hoopLegacyUniverseSchema.parse({
    ...opened.universe,
    career: {
      ...opened.career,
      freeAgentOffers: opened.pendingFreeAgency.offers,
    },
    league: { ...league, teams },
  });
  const outcome = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-full-roster',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  ).catch((error: unknown) => error);
  expect(outcome).toBeInstanceOf(Error);
  expect((outcome as Error).name).toBe('SaveConflictError');
  expect((outcome as Error).message).toContain('no room');
  const storedUniverse = repository.universe;
  expect(storedUniverse.career?.status).toBe('free-agent');
});

function capsAt(base: number, threePoint: number): HoopLegacyDevelopmentCaps {
  return Object.fromEntries(
    REQUIRED_RATING_KEYS.map((key) => [key, key === 'threePoint' ? threePoint : base]),
  ) as HoopLegacyDevelopmentCaps;
}

async function seedWithPerkForRoster(wanted = true): Promise<ReturnType<typeof seedSchema.parse>> {
  const roster = await loadPackagedRoster();
  const playerId = roster.franchises[0]?.players[0]?.playerId;
  if (playerId === undefined) throw new Error('missing roster player');
  for (let index = 0; index < 200; index += 1) {
    const seed = seedSchema.parse(index.toString(16).padStart(16, '0'));
    if (
      hoopLegacyFreeAgentMarketCarriesCapBreakerPerk({
        seed,
        seasonKey: seasonKeySchema.parse('2025-26'),
        playerId,
      }) === wanted
    ) {
      return seed;
    }
  }
  throw new Error('missing perk seed');
}

test('grants a rare contract perk once, survives a reload, and spends it once', async () => {
  const universeId = 'legacy-free-agent-perk';
  const repository = new MemoryHoopLegacySeasonRepository();
  const seed = await seedWithPerkForRoster();
  const developmentCaps = capsAt(90, 92);
  const { player } = await unsignedCareerUniverse({
    universeId,
    repository,
    seed,
    developmentCaps,
  });
  const opened = await openHoopLegacyFreeAgency({ universeId }, { repository });
  if (opened === null || opened.pendingFreeAgency === null) {
    throw new Error('expected a pending free-agent decision');
  }
  expect(opened.career?.capBreakerGrants ?? []).toHaveLength(0);
  const offer = opened.pendingFreeAgency.offers.find(
    (candidate) => candidate.perk === 'cap-breaker',
  );
  if (offer === undefined) throw new Error('expected a cap-breaker offer');

  const signed = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-perk-signing',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(signed.kind).toBe('committed');
  if (signed.kind !== 'committed') throw new Error('expected a committed signing');
  const grant = signed.career?.capBreakerGrants?.[0];
  expect(grant?.source.kind).toBe('contract');
  expect(grant?.spent).toBeNull();
  expect(signed.receipt.capBreakerGrantId).toBe(grant?.grantId);

  const replay = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-perk-signing',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(replay.kind).toBe('replayed');
  expect(repository.universe?.career?.capBreakerGrants).toHaveLength(1);

  const retried = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-perk-retry',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(retried.kind).toBe('stale');
  expect(repository.universe?.career?.capBreakerGrants).toHaveLength(1);

  const before = await openHoopLegacyCapBreakers({ universeId }, { repository });
  const currentBefore = player.player.ratings.threePoint;
  const overallBefore = hoopLegacyPlayerOverall(player.player);
  if (grant === undefined) throw new Error('missing grant');
  const spent = await spendHoopLegacyCapBreaker(
    {
      universeId,
      expectedRevision: signed.universe.revision,
      commandId: 'free-agent-perk-spend',
      grantId: grant.grantId,
      rating: 'threePoint',
      committedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(spent.kind).toBe('committed');
  if (spent.kind !== 'committed') throw new Error('expected a committed spend');
  expect(spent.caps?.threePoint).toBe((before?.caps?.threePoint ?? 0) + 1);
  expect(spent.receipt.current).toBe(currentBefore);
  expect(spent.receipt.overall).toBe(overallBefore);
  const league = spent.universe.league;
  if (league?.version !== 2) throw new Error('missing canonical league');
  const signedPlayer = league.teams
    .flatMap((team) => team.roster)
    .find((state) => state.player.playerId === player.player.playerId);
  expect(signedPlayer?.player.ratings.threePoint).toBe(currentBefore);
  expect(signedPlayer === undefined ? null : hoopLegacyPlayerOverall(signedPlayer.player)).toBe(
    overallBefore,
  );
  expect(signedPlayer?.developmentCaps?.threePoint).toBe((before?.caps?.threePoint ?? 0) + 1);

  const reopened = await openHoopLegacyCapBreakers({ universeId }, { repository });
  expect(reopened?.grants[0]?.spent?.rating).toBe('threePoint');
  expect(reopened?.caps?.threePoint).toBe((before?.caps?.threePoint ?? 0) + 1);

  const duplicateSpend = await spendHoopLegacyCapBreaker(
    {
      universeId,
      expectedRevision: spent.universe.revision,
      commandId: 'free-agent-perk-spend-retry',
      grantId: grant.grantId,
      rating: 'speed',
      committedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(duplicateSpend.kind).toBe('already-spent');
  expect(repository.universe?.revision).toBe(spent.universe.revision);
});

test('an ordinary veteran offer grants no cap breaker', async () => {
  const universeId = 'legacy-free-agent-ordinary';
  const repository = new MemoryHoopLegacySeasonRepository();
  const seed = await seedWithPerkForRoster(false);
  await unsignedCareerUniverse({ universeId, repository, seed });
  const opened = await openHoopLegacyFreeAgency({ universeId }, { repository });
  if (opened === null || opened.pendingFreeAgency === null) {
    throw new Error('expected a pending free-agent decision');
  }
  const offer = opened.pendingFreeAgency.offers.find((candidate) => candidate.perk === undefined);
  if (offer === undefined) throw new Error('expected an ordinary offer');
  const signed = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'free-agent-ordinary-signing',
      offer,
      signedAtIso: SIGNED_AT,
    },
    { repository },
  );
  expect(signed.kind).toBe('committed');
  if (signed.kind !== 'committed') throw new Error('expected a committed signing');
  expect(signed.career?.capBreakerGrants ?? []).toHaveLength(0);
  expect(signed.receipt.capBreakerGrantId).toBeUndefined();
});
