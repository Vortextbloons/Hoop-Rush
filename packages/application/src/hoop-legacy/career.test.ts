/* eslint-disable @typescript-eslint/require-await -- the in-memory repository mirrors the async port */
import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  HOOP_LEGACY_RULES_VERSION,
  canonicalJson,
  eraSimulationProfileSchema,
  franchiseIdSchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerReceiptSchema,
  hoopLegacyUndraftedSigningReceiptSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyDraftFacts,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyFreeAgentSigningCommitInput,
  type HoopLegacyFreeAgentSigningReceipt,
  type HoopLegacyGameFacts,
  type HoopLegacyStartCareerCommitInput,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedDeclineCommitInput,
  type HoopLegacyUndraftedDeclineReceipt,
  type HoopLegacyUndraftedSigningCommitInput,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
  type HoopLegacyUnsignedRecoveryCommitInput,
  type HoopLegacyUnsignedRecoveryReceipt,
  type ModernRoster,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  hoopLegacyStandardPresetBuild,
  simulateHoopLegacyHealthFixture,
} from '@hoop-rush/engine';
import {
  advanceHoopLegacyFixture,
  attemptHoopLegacyUnsignedRecovery,
  buildHoopLegacyFixtureSimulationRequest,
  createHoopLegacyUniverse,
  declineHoopLegacyUndraftedProspect,
  hoopLegacyGameFactsFromSimulation,
  openHoopLegacyCareer,
  openHoopLegacyUnsignedRecovery,
  signHoopLegacyUndraftedProspect,
  startHoopLegacyCareer,
  type HoopLegacyCareerCommandLookup,
  type HoopLegacyCareerRepositoryPort,
  type StartHoopLegacyCareerInput,
} from './index.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';

function additionsOf(universe: HoopLegacyUniverse) {
  return universe.league?.version === 1 ? universe.league.additions : [];
}

/** The controlled athlete's canonical row, whichever league shape the save uses. */
function controlledRowOf(universe: HoopLegacyUniverse, playerId: string) {
  const league = universe.league;
  if (league?.version === 2) {
    for (const team of league.teams) {
      const state = team.roster.find((candidate) => candidate.player.playerId === playerId);
      if (state !== undefined) {
        return {
          franchiseId: team.franchiseId,
          personId: state.personId,
          playerVersionId: state.player.playerVersionId,
          developmentCaps: state.developmentCaps,
          player: state.player,
        };
      }
    }
    return undefined;
  }
  const addition = additionsOf(universe).find(
    (candidate) => candidate.player.playerId === playerId,
  );
  return addition === undefined
    ? undefined
    : {
        franchiseId: addition.franchiseId,
        personId: addition.personId,
        playerVersionId: addition.player.playerVersionId,
        developmentCaps: addition.developmentCaps,
        player: addition.player,
      };
}

/** Every recorded pick is rostered by its picking team or released to free agency. */
function everyPickApplied(universe: HoopLegacyUniverse, draft: HoopLegacyDraftFacts): boolean {
  const league = universe.league;
  if (league?.version === 2) {
    const teamByPlayer = new Map<string, string>();
    for (const team of league.teams) {
      for (const state of team.roster) teamByPlayer.set(state.player.playerId, team.franchiseId);
    }
    const freeAgentIds = new Set(league.freeAgents.map((state) => state.player.playerId));
    return draft.picks.every(
      (pick) =>
        teamByPlayer.get(pick.prospectId) === pick.franchiseId ||
        (teamByPlayer.get(pick.prospectId) === undefined && freeAgentIds.has(pick.prospectId)),
    );
  }
  const additions = additionsOf(universe);
  return (
    additions.length === draft.picks.length &&
    draft.picks.every((pick) =>
      additions.some(
        (addition) =>
          addition.player.playerId === pick.prospectId &&
          addition.franchiseId === pick.franchiseId &&
          addition.draftPick === pick.pick,
      ),
    )
  );
}

function expectNoTeamOverRosterCap(universe: HoopLegacyUniverse): void {
  const league = universe.league;
  if (league?.version === 2) {
    for (const team of league.teams) {
      expect(team.roster.length).toBeLessThanOrEqual(20);
    }
    return;
  }
  const counts = new Map<string, number>();
  for (const franchise of universe.pinnedRoster.franchises) {
    counts.set(franchise.franchiseId, franchise.players.length);
  }
  for (const addition of additionsOf(universe)) {
    counts.set(addition.franchiseId, (counts.get(addition.franchiseId) ?? 0) + 1);
  }
  for (const count of counts.values()) {
    expect(count).toBeLessThanOrEqual(20);
  }
}

class MemoryHoopLegacyCareerRepository implements HoopLegacyCareerRepositoryPort {
  universe: HoopLegacyUniverse | null = null;
  readonly drafts = new Map<string, HoopLegacyDraftFacts>();
  readonly commands = new Map<string, HoopLegacyCareerCommandLookup>();
  readonly fixtureCommands = new Map<
    string,
    { input: HoopLegacyFixtureCommitInput; receipt: HoopLegacyFixtureCommitReceipt }
  >();
  readonly facts = new Map<string, HoopLegacyGameFacts>();

  private key(universeId: string, draftId: string): string {
    return `${universeId}:${draftId}`;
  }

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

  async commitFixture(input: HoopLegacyFixtureCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyFixtureCommitReceipt;
  }> {
    const stored = this.fixtureCommands.get(input.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.input) !== canonicalJson(input)) {
        throw new Error('fixture command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    const scheduled = universe.fixtures[universe.nextFixtureIndex];
    if (scheduled === undefined || scheduled.fixtureId !== input.facts.fixtureId) {
      throw new Error('fixture is not the next scheduled game');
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
    this.fixtureCommands.set(input.commandId, { input, receipt });
    return { status: 'committed', receipt };
  }

  async getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null> {
    if (this.universe?.universeId !== universeId) return null;
    return this.facts.get(fixtureId) ?? null;
  }

  async getDraft(universeId: string, draftId: string): Promise<HoopLegacyDraftFacts | null> {
    return this.drafts.get(this.key(universeId, draftId)) ?? null;
  }

  async getCareerCommand(commandId: string): Promise<HoopLegacyCareerCommandLookup | null> {
    return this.commands.get(commandId) ?? null;
  }

  async commitStartCareer(input: HoopLegacyStartCareerCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyStartCareerReceipt;
  }> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'start-career' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw new Error('command payload changed');
      }
      return {
        status: 'replayed',
        receipt: stored.receipt as HoopLegacyStartCareerReceipt,
      };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    const career = input.universe.career ?? null;
    if (career === null) throw new Error('missing career');
    const receipt = hoopLegacyStartCareerReceiptSchema.parse({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + 1,
      draftId: input.draft.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      outcomeKind: input.draft.userOutcome.kind,
      placementFranchiseId:
        input.draft.userOutcome.kind === 'drafted' ? input.draft.userOutcome.franchiseId : null,
    });
    this.universe = input.universe;
    this.drafts.set(this.key(input.command.universeId, input.draft.draftId), input.draft);
    this.commands.set(input.command.commandId, {
      kind: 'start-career',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitUndraftedSigning(input: HoopLegacyUndraftedSigningCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyUndraftedSigningReceipt;
  }> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'undrafted-signing' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw new Error('command payload changed');
      }
      return {
        status: 'replayed',
        receipt: stored.receipt as HoopLegacyUndraftedSigningReceipt,
      };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    const career = input.universe.career ?? null;
    if (career === null) throw new Error('missing career');
    const receipt = hoopLegacyUndraftedSigningReceiptSchema.parse({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + 1,
      draftId: input.draft.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      franchiseId: input.command.franchiseId,
      contractKind: input.command.contractKind,
    });
    this.universe = input.universe;
    this.drafts.set(this.key(input.command.universeId, input.draft.draftId), input.draft);
    this.commands.set(input.command.commandId, {
      kind: 'undrafted-signing',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitFreeAgentSigning(input: HoopLegacyFreeAgentSigningCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyFreeAgentSigningReceipt;
  }> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'free-agent-signing' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw new Error('command payload changed');
      }
      return {
        status: 'replayed',
        receipt: stored.receipt as HoopLegacyFreeAgentSigningReceipt,
      };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    const career = input.universe.career ?? null;
    if (career === null) throw new Error('missing career');
    const offer = input.command.offer;
    const receipt: HoopLegacyFreeAgentSigningReceipt = {
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: input.universe.revision,
      draftId: career.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      offerId: offer.offerId,
      franchiseId: offer.franchiseId,
      yearsRemaining: offer.yearsRemaining,
      annualSalary: offer.annualSalary,
    };
    this.universe = input.universe;
    this.commands.set(input.command.commandId, {
      kind: 'free-agent-signing',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitUnsignedRecovery(input: HoopLegacyUnsignedRecoveryCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyUnsignedRecoveryReceipt;
  }> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'unsigned-recovery' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw new Error('command payload changed');
      }
      return {
        status: 'replayed',
        receipt: stored.receipt as HoopLegacyUnsignedRecoveryReceipt,
      };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    this.universe = input.universe;
    this.commands.set(input.command.commandId, {
      kind: 'unsigned-recovery',
      command: input.command,
      receipt: input.receipt,
    });
    return { status: 'committed', receipt: input.receipt };
  }

  async commitUndraftedDecline(input: HoopLegacyUndraftedDeclineCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyUndraftedDeclineReceipt;
  }> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'undrafted-decline' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw new Error('command payload changed');
      }
      return {
        status: 'replayed',
        receipt: stored.receipt as HoopLegacyUndraftedDeclineReceipt,
      };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision) {
      throw Object.assign(new Error('stale expected revision'), { name: 'SaveStaleError' });
    }
    this.universe = input.universe;
    this.commands.set(input.command.commandId, {
      kind: 'undrafted-decline',
      command: input.command,
      receipt: input.receipt,
    });
    return { status: 'committed', receipt: input.receipt };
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
  repository: MemoryHoopLegacyCareerRepository,
  universeId: string,
  options: {
    readonly seed?: ReturnType<typeof seedSchema.parse>;
    readonly rosterOverride?: ModernRoster;
  } = {},
): Promise<HoopLegacyUniverse> {
  const [packagedRoster, profile] = await Promise.all([
    loadPackagedRoster(),
    loadPackagedProfile(),
  ]);
  const created = await createHoopLegacyUniverse(
    {
      universeId,
      universeKind: 'standard',
      seed: options.seed ?? SEED,
      roster: options.rosterOverride ?? packagedRoster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
  return created.universe;
}

async function startDraftedCareer(
  repository: MemoryHoopLegacyCareerRepository,
  universeId: string,
): Promise<Awaited<ReturnType<typeof startHoopLegacyCareer>>> {
  await createUniverse(repository, universeId);
  return startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: `${universeId}-career-command`,
      build: hoopLegacyStandardPresetBuild({ displayName: 'Drafted Rookie' }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
}

async function startUndraftedCareer(
  repository: MemoryHoopLegacyCareerRepository,
  universeId: string,
): Promise<Awaited<ReturnType<typeof startHoopLegacyCareer>>> {
  await createUniverse(repository, universeId);
  return startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: `${universeId}-career-command`,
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
    { repository },
  );
}

test('enters the draft, records the real order, picks, and scouting, and assigns a drafted rookie', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const outcome = await startDraftedCareer(repository, 'legacy-drafted-career');
  expect(outcome.kind).toBe('committed');
  if (outcome.kind === 'stale') throw new Error('Expected a committed career');
  expect(outcome.career?.status).toBe('active');
  expect(outcome.career?.placement?.kind).toBe('drafted');
  expect(outcome.pendingSigning).toBeNull();
  expect(outcome.draft?.classSize).toBe(HOOP_LEGACY_DRAFT_CLASS_SIZE);
  expect(outcome.draft?.order).toHaveLength(60);
  expect(outcome.draft?.picks).toHaveLength(60);
  expect(outcome.draft?.classSize).toBeGreaterThan(outcome.draft?.order.length ?? 0);
  expect(outcome.draft?.scouting.prospectId).toBe(outcome.career?.controlledPlayerId);
  expect(outcome.draft?.scouting.draftRange.label.length).toBeGreaterThan(0);
  expect(outcome.draft?.prospects).toHaveLength(HOOP_LEGACY_DRAFT_CLASS_SIZE);
  expect(outcome.universe.rulesVersion).toBe(HOOP_LEGACY_RULES_VERSION);

  const placement = outcome.career?.placement;
  if (placement === null || placement === undefined) throw new Error('Missing placement');
  const franchise = outcome.universe.pinnedRoster.franchises.find(
    (candidate) => candidate.franchiseId === placement.franchiseId,
  );
  if (franchise === undefined) throw new Error('Missing drafted franchise');
  expect(franchise.players.length).toBeGreaterThan(0);
  expectNoTeamOverRosterCap(outcome.universe);
  if (outcome.draft !== null) {
    expect(everyPickApplied(outcome.universe, outcome.draft)).toBe(true);
  }
  const controlled = controlledRowOf(outcome.universe, outcome.career?.controlledPlayerId ?? '');
  expect(controlled?.franchiseId).toBe(placement.franchiseId);
  expect(controlled?.personId).toBe(outcome.career?.controlledPersonId);
  expect(controlled?.playerVersionId).toBe(outcome.career?.controlledPlayerVersionId);
  if (outcome.universe.league?.version === 1) {
    const addition = additionsOf(outcome.universe).find(
      (candidate) => candidate.player.playerId === outcome.career?.controlledPlayerId,
    );
    expect(addition?.source).toBe('draft');
    expect(additionsOf(outcome.universe)).toHaveLength(60);
  }

  const reopened = await openHoopLegacyCareer(
    { universeId: outcome.universe.universeId },
    { repository },
  );
  expect(reopened?.career).toEqual(outcome.career);
  expect(reopened?.draft).toEqual(outcome.draft);
  expect(reopened?.universe.pinnedRoster).toEqual(outcome.universe.pinnedRoster);
});

test('advances the first fixture from the career revision and replays it', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const outcome = await startDraftedCareer(repository, 'legacy-career-first-game');
  if (outcome.kind !== 'committed') throw new Error('Expected a committed career');
  const expectedRevision = outcome.universe.revision;
  const dependencies = {
    repository,
    simulateFixture: (request: Parameters<typeof hoopLegacyGameFactsFromSimulation>[0]) =>
      Promise.resolve(
        hoopLegacyGameFactsFromSimulation(
          request,
          simulateHoopLegacyHealthFixture(request.input, createEngineContext(), {
            dayOffset: request.dayOffset,
          }),
        ),
      ),
  };
  const first = await advanceHoopLegacyFixture(
    {
      universeId: outcome.universe.universeId,
      expectedRevision,
      commandId: 'legacy-career-first-game-command',
    },
    dependencies,
  );
  expect(first.kind).toBe('committed');
  if (first.kind !== 'committed') throw new Error('Expected a committed fixture');
  expect(first.universe.revision).toBe(expectedRevision + 1);
  expect(first.universe.nextFixtureIndex).toBe(1);

  const replayed = await advanceHoopLegacyFixture(
    {
      universeId: outcome.universe.universeId,
      expectedRevision,
      commandId: 'legacy-career-first-game-command',
    },
    dependencies,
  );
  expect(replayed.kind).toBe('replayed');
  if (replayed.kind !== 'replayed') throw new Error('Expected a fixture replay');
  expect(replayed.facts).toEqual(first.facts);

  const stale = await advanceHoopLegacyFixture(
    {
      universeId: outcome.universe.universeId,
      expectedRevision: 0,
      commandId: 'legacy-career-first-game-stale',
    },
    dependencies,
  );
  expect(stale.kind).toBe('stale');
});

test('records the chosen portrait and keeps it across a repository reload', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const universeId = 'legacy-career-portrait';
  await createUniverse(repository, universeId);

  const outcome = await startHoopLegacyCareer(
    {
      universeId,
      expectedRevision: 0,
      commandId: 'legacy-career-portrait-command',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Portrait Rookie' }),
      portraitId: 'portrait_000042',
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (outcome.kind === 'stale') throw new Error('Expected a committed career');

  const prospect = outcome.draft?.prospects.find(
    (candidate) => candidate.prospectId === outcome.draft?.userProspectId,
  );
  expect(prospect?.portraitId).toBe('portrait_000042');

  const persisted = [...repository.drafts.values()]
    .flatMap((draft) => draft.prospects)
    .find((candidate) => candidate.prospectId === prospect?.prospectId);
  expect(persisted?.portraitId).toBe('portrait_000042');
});

test('replays a career entry idempotently and rejects changed or stale commands', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const input: StartHoopLegacyCareerInput = {
    universeId: 'legacy-career-replay',
    expectedRevision: 0,
    commandId: 'legacy-career-replay-command',
    build: hoopLegacyStandardPresetBuild({ displayName: 'Replay Rookie' }),
    startedAtIso: STARTED_AT,
  };
  await createUniverse(repository, input.universeId);
  const first = await startHoopLegacyCareer(input, { repository });
  if (first.kind !== 'committed') throw new Error('Expected a committed career');
  const replayed = await startHoopLegacyCareer(input, { repository });
  expect(replayed.kind).toBe('replayed');
  if (replayed.kind !== 'replayed') throw new Error('Expected a replay');
  expect(replayed.receipt).toEqual(first.receipt);
  expect(repository.commands.size).toBe(1);
  expect(repository.drafts.size).toBe(1);

  await expect(
    startHoopLegacyCareer(
      {
        ...input,
        build: hoopLegacyStandardPresetBuild({ displayName: 'Changed Rookie' }),
      },
      { repository },
    ),
  ).rejects.toThrow(/different career request/);

  const stale = await startHoopLegacyCareer(
    {
      ...input,
      commandId: 'legacy-career-stale-command',
      expectedRevision: 0,
    },
    { repository },
  );
  expect(stale.kind).toBe('stale');
  if (stale.kind !== 'stale') throw new Error('Expected a stale command');
  expect(stale.actualRevision).toBe(1);
});

test('stops an undrafted prospect at a durable signing decision and applies the accepted offer', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const outcome = await startUndraftedCareer(repository, 'legacy-undrafted-career');
  if (outcome.kind !== 'committed') throw new Error('Expected a committed career');
  expect(outcome.career?.status).toBe('awaiting-signing');
  expect(outcome.career?.placement).toBeNull();
  expect(outcome.career?.role).toBeNull();
  expect(outcome.draft?.userOutcome.kind).toBe('undrafted');
  expect(outcome.pendingSigning?.offers).toEqual(outcome.career?.pendingOffers);
  expect(outcome.pendingSigning?.offers.length).toBeGreaterThan(0);
  expect(
    additionsOf(outcome.universe).some(
      (addition) => addition.player.playerId === outcome.career?.controlledPlayerId,
    ),
  ).toBe(false);

  const reopened = await openHoopLegacyCareer(
    { universeId: outcome.universe.universeId },
    { repository },
  );
  expect(reopened?.pendingSigning).toEqual(outcome.pendingSigning);
  const offer = reopened?.pendingSigning?.offers[0];
  if (offer === undefined) throw new Error('Missing signing offer');
  const signingInput = {
    universeId: outcome.universe.universeId,
    expectedRevision: outcome.universe.revision,
    commandId: 'legacy-undrafted-sign-command',
    draftId: outcome.career?.draftId ?? '',
    franchiseId: offer.franchiseId,
    contractKind: offer.contractKind,
    signedAtIso: '2026-11-28T14:00:00.000Z',
  };
  const signed = await signHoopLegacyUndraftedProspect(signingInput, { repository });
  if (signed.kind !== 'committed') throw new Error('Expected a committed signing');
  expect(signed.career?.status).toBe('active');
  expect(signed.career?.placement).toMatchObject({
    kind: 'signed',
    franchiseId: offer.franchiseId,
    contractKind: offer.contractKind,
  });
  expect(signed.career?.role?.minutesPerGame).toBeGreaterThan(0);
  expect(signed.pendingSigning).toBeNull();
  expect(signed.draft?.signedFranchiseId).toBe(offer.franchiseId);
  expect(signed.draft?.signedContractKind).toBe(offer.contractKind);
  expect(signed.draft?.signedAtIso).toBe(signingInput.signedAtIso);
  expectNoTeamOverRosterCap(signed.universe);
  if (signed.draft !== null) {
    expect(everyPickApplied(signed.universe, signed.draft)).toBe(true);
  }
  const controlled = controlledRowOf(signed.universe, signed.career?.controlledPlayerId ?? '');
  expect(controlled?.franchiseId).toBe(offer.franchiseId);
  expect(controlled?.personId).toBe(signed.career?.controlledPersonId);
  expect(signed.draft?.userOutcome.kind).toBe('undrafted');
  if (signed.universe.league?.version === 1) {
    const additions = additionsOf(signed.universe);
    expect(additions).toHaveLength(61);
    const addition = additions.find(
      (candidate) => candidate.player.playerId === signed.career?.controlledPlayerId,
    );
    expect(addition?.source).toBe('undrafted-signing');
    expect(addition?.draftPick).toBeNull();
  }

  // Signing changes the jersey presentation, never the face.
  const portraitBefore = outcome.draft?.prospects.find(
    (prospect) => prospect.prospectId === outcome.draft?.userProspectId,
  )?.portraitId;
  const portraitAfter = signed.draft?.prospects.find(
    (prospect) => prospect.prospectId === signed.draft?.userProspectId,
  )?.portraitId;
  expect(portraitBefore).toBeDefined();
  expect(portraitAfter).toBe(portraitBefore);

  const reloaded = await openHoopLegacyCareer(
    { universeId: signed.universe.universeId },
    { repository },
  );
  expect(reloaded?.career).toEqual(signed.career);
  expect(reloaded?.pendingSigning).toBeNull();

  const replayed = await signHoopLegacyUndraftedProspect(signingInput, { repository });
  expect(replayed.kind).toBe('replayed');
  if (replayed.kind !== 'replayed') throw new Error('Expected a signing replay');
  expect(replayed.receipt).toEqual(signed.receipt);
  expect(replayed.universe.revision).toBe(signed.universe.revision);
  expect(additionsOf(replayed.universe).length).toBe(additionsOf(signed.universe).length);
  const signedLeague = signed.universe.league;
  const replayedLeague = replayed.universe.league;
  if (signedLeague?.version === 2 && replayedLeague?.version === 2) {
    expect(
      replayedLeague.teams.find((team) => team.franchiseId === offer.franchiseId)?.roster.length,
    ).toBe(
      signedLeague.teams.find((team) => team.franchiseId === offer.franchiseId)?.roster.length,
    );
  }

  await expect(
    signHoopLegacyUndraftedProspect(
      {
        ...signingInput,
        contractKind: offer.contractKind === 'two-way' ? 'training-camp' : 'two-way',
      },
      { repository },
    ),
  ).rejects.toThrow(/different signing request/);

  const stale = await signHoopLegacyUndraftedProspect(
    {
      ...signingInput,
      commandId: 'legacy-undrafted-stale-command',
    },
    { repository },
  );
  expect(stale.kind).toBe('stale');
  if (stale.kind !== 'stale') throw new Error('Expected a stale signing');
  expect(stale.actualRevision).toBe(2);
});

test('resolves the signed rookie into the controlled team fixture with role minutes', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const outcome = await startUndraftedCareer(repository, 'legacy-signed-fixture');
  if (outcome.kind !== 'committed') throw new Error('Expected a committed career');
  const offer = outcome.career?.pendingOffers[0];
  if (offer === undefined) throw new Error('Missing signing offer');
  const signed = await signHoopLegacyUndraftedProspect(
    {
      universeId: outcome.universe.universeId,
      expectedRevision: outcome.universe.revision,
      commandId: 'legacy-signed-fixture-sign-command',
      draftId: outcome.career?.draftId ?? '',
      franchiseId: offer.franchiseId,
      contractKind: offer.contractKind,
      signedAtIso: '2026-11-28T14:00:00.000Z',
    },
    { repository },
  );
  if (signed.kind !== 'committed') throw new Error('Expected a committed signing');
  const career = signed.career;
  if (career?.placement === null || career?.placement === undefined) {
    throw new Error('Missing signed placement');
  }
  const controlledPlayerId = career.controlledPlayerId;
  const fixture = signed.universe.fixtures.find(
    (candidate) =>
      candidate.homeFranchiseId === career.placement?.franchiseId ||
      candidate.awayFranchiseId === career.placement?.franchiseId,
  );
  if (fixture === undefined) throw new Error('Missing controlled team fixture');

  const request = buildHoopLegacyFixtureSimulationRequest({
    universe: signed.universe,
    fixture,
  });
  const controlledSide =
    request.input.home.teamId === career.placement.franchiseId
      ? request.input.home
      : request.input.away;
  expect(controlledSide.roster.some((player) => player.playerId === controlledPlayerId)).toBe(true);
  expect(controlledSide.activePlayerIds).toContain(controlledPlayerId);
  expect(controlledSide.rotation?.minuteTargets?.[controlledPlayerId]).toBe(
    career.role?.minutesPerGame,
  );
  expect(controlledSide.roster.length).toBeGreaterThan(12);
  expect(controlledSide.activePlayerIds?.length).toBe(12);

  const simulation = simulateHoopLegacyHealthFixture(request.input, createEngineContext(), {
    dayOffset: request.dayOffset,
  });
  const facts = hoopLegacyGameFactsFromSimulation(request, simulation);
  const side =
    facts.homeFranchiseId === career.placement.franchiseId
      ? facts.playerStats.home
      : facts.playerStats.away;
  const controlledStats = side.find((player) => player.playerId === controlledPlayerId);
  expect(controlledStats).toBeDefined();
  expect(controlledStats?.seconds ?? 0).toBeGreaterThan(0);
  const playerTotals = side.reduce((total, player) => total + player.seconds, 0);
  expect(playerTotals).toBeGreaterThan(0);
  expect(signed.universe.pinnedRoster.franchises.length).toBe(30);
});

test('keeps the foundation fixture path working when no career exists', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const universe = await createUniverse(repository, 'legacy-foundation-without-career');
  const fixture = universe.fixtures[0];
  if (fixture === undefined) throw new Error('Missing fixture');
  const request = buildHoopLegacyFixtureSimulationRequest({ universe, fixture });
  expect(request.input.home.roster.length).toBeGreaterThan(0);
  expect(request.input.home.activePlayerIds).toBeUndefined();
  expect(request.input.home.rotation).toBeUndefined();

  const simulation = simulateHoopLegacyHealthFixture(request.input, createEngineContext(), {
    dayOffset: request.dayOffset,
  });
  const facts = hoopLegacyGameFactsFromSimulation(request, simulation);
  expect(facts.homePoints).not.toBe(facts.awayPoints);
});

test('carries a legal 4-foot-11 rookie from the start command into a simulated fixture', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  await createUniverse(repository, 'legacy-shortest-rookie');
  const started = await startHoopLegacyCareer(
    {
      universeId: 'legacy-shortest-rookie',
      expectedRevision: 0,
      commandId: 'legacy-shortest-rookie-start',
      build: {
        displayName: 'Shortest Legal Rookie',
        age: 20,
        positions: ['PG'],
        heightInches: 59,
        weightLbs: 145,
        ratings: weakRatings(),
      },
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (started.kind !== 'committed') throw new Error('Expected a committed career');
  const career = started.career;
  if (career === null) throw new Error('Missing career');
  const stored = repository.commands.get('legacy-shortest-rookie-start');
  if (stored === undefined || stored.kind !== 'start-career') {
    throw new Error('Expected a stored start-career command');
  }
  expect(hoopLegacyStartCareerCommandSchema.parse(stored.command).build.heightInches).toBe(59);

  const draftProspect = started.draft?.prospects.find(
    (prospect) => prospect.prospectId === career.controlledPlayerId,
  );
  expect(draftProspect?.player.heightInches).toBe(59);
  expect(started.draft?.scouting.heightInches).toBe(59);

  if (career.placement === null) {
    // Undrafted rookies sign through the pending offer before they can play.
    const offer = career.pendingOffers[0];
    if (offer === undefined) throw new Error('Missing signing offer');
    const signed = await signHoopLegacyUndraftedProspect(
      {
        universeId: 'legacy-shortest-rookie',
        expectedRevision: started.universe.revision,
        commandId: 'legacy-shortest-rookie-sign',
        draftId: career.draftId,
        franchiseId: offer.franchiseId,
        contractKind: offer.contractKind,
        signedAtIso: '2026-11-28T14:00:00.000Z',
      },
      { repository },
    );
    if (signed.kind !== 'committed') throw new Error('Expected a committed signing');
    expect(signed.universe.career?.status).toBe('active');
  }

  const saved = await openHoopLegacyCareer(
    { universeId: 'legacy-shortest-rookie' },
    { repository },
  );
  if (saved === null) throw new Error('Expected the saved career to reopen');
  const savedCareer = saved.career;
  if (savedCareer === null) throw new Error('Missing saved career');
  const savedProspect = saved.draft?.prospects.find(
    (prospect) => prospect.prospectId === savedCareer.controlledPlayerId,
  );
  expect(savedProspect?.player.heightInches).toBe(59);
  const placement = savedCareer.placement;
  if (placement === null) throw new Error('Missing saved placement');
  const franchiseId = placement.franchiseId;
  const fixture = saved.universe.fixtures.find(
    (candidate) =>
      candidate.homeFranchiseId === franchiseId || candidate.awayFranchiseId === franchiseId,
  );
  if (fixture === undefined) throw new Error('Missing controlled team fixture');

  const request = buildHoopLegacyFixtureSimulationRequest({ universe: saved.universe, fixture });
  const controlledSide =
    request.input.home.teamId === franchiseId ? request.input.home : request.input.away;
  const controlled = controlledSide.roster.find(
    (player) => player.playerId === savedCareer.controlledPlayerId,
  );
  expect(controlled?.heightInches).toBe(59);
  expect(controlledSide.activePlayerIds).toContain(savedCareer.controlledPlayerId);

  const simulation = simulateHoopLegacyHealthFixture(request.input, createEngineContext(), {
    dayOffset: request.dayOffset,
  });
  const facts = hoopLegacyGameFactsFromSimulation(request, simulation);
  const side =
    facts.homeFranchiseId === franchiseId ? facts.playerStats.home : facts.playerStats.away;
  const stats = side.find((player) => player.playerId === savedCareer.controlledPlayerId);
  expect(stats).toBeDefined();
  expect(stats?.seconds ?? 0).toBeGreaterThan(0);
  expect(side.reduce((total, player) => total + player.seconds, 0)).toBeGreaterThan(0);
});

test('keeps a drafted controlled prospect rostered when his team starts full', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const universeId = 'legacy-full-roster-controlled';
  // Deterministic seed whose standard-preset rookie is drafted by the
  // 19-man pinned Grizzlies, so both of their picks cannot fit as additions.
  const seed = seedSchema.parse('00000054000000540000005400000054');
  await createUniverse(repository, universeId, { seed });
  const input = {
    universeId,
    expectedRevision: 0,
    commandId: 'legacy-full-roster-controlled-command',
    build: hoopLegacyStandardPresetBuild({ displayName: 'Full Roster Rookie' }),
    startedAtIso: STARTED_AT,
  };
  const outcome = await startHoopLegacyCareer(input, { repository });
  if (outcome.kind !== 'committed') throw new Error('Expected a committed career');
  expect(outcome.career?.status).toBe('active');
  expect(outcome.career?.placement?.kind).toBe('drafted');
  expect(outcome.career?.placement?.franchiseId).toBe(franchiseIdSchema.parse('grizzlies'));
  expect(outcome.draft?.picks).toHaveLength(60);
  if (outcome.draft !== null) {
    expect(everyPickApplied(outcome.universe, outcome.draft)).toBe(true);
  }
  expectNoTeamOverRosterCap(outcome.universe);
  const controlled = controlledRowOf(outcome.universe, outcome.career?.controlledPlayerId ?? '');
  expect(controlled?.franchiseId).toBe(franchiseIdSchema.parse('grizzlies'));
  expect(controlled?.personId).toBe(outcome.career?.controlledPersonId);
  expect(controlled?.playerVersionId).toBe(outcome.career?.controlledPlayerVersionId);
  const grizzlies = outcome.universe.pinnedRoster.franchises.find(
    (candidate) => candidate.franchiseId === 'grizzlies',
  );
  expect(grizzlies?.players.length).toBe(19);

  const reopened = await openHoopLegacyCareer({ universeId }, { repository });
  expect(reopened?.career).toEqual(outcome.career);
  expect(reopened?.draft).toEqual(outcome.draft);
  expect(reopened?.universe.pinnedRoster).toEqual(outcome.universe.pinnedRoster);

  const replayed = await startHoopLegacyCareer(input, { repository });
  expect(replayed.kind).toBe('replayed');
  if (replayed.kind !== 'replayed') throw new Error('Expected a replayed career entry');
  expect(replayed.receipt).toEqual(outcome.receipt);
  expect(replayed.universe.revision).toBe(outcome.universe.revision);
});

test('keeps the overlay entry when every pinned roster already fits its picks', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const packaged = await loadPackagedRoster();
  const rosterOverride = parseModernRoster({
    ...packaged,
    franchises: packaged.franchises.map((franchise) =>
      franchise.franchiseId === 'grizzlies'
        ? { ...franchise, players: franchise.players.slice(0, 18) }
        : franchise,
    ),
  });
  await createUniverse(repository, 'legacy-fitting-rosters', { rosterOverride });
  const outcome = await startHoopLegacyCareer(
    {
      universeId: 'legacy-fitting-rosters',
      expectedRevision: 0,
      commandId: 'legacy-fitting-rosters-command',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Fitting Rookie' }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (outcome.kind !== 'committed') throw new Error('Expected a committed career');
  expect(outcome.universe.league?.version).toBe(1);
  expect(additionsOf(outcome.universe)).toHaveLength(60);
  expectNoTeamOverRosterCap(outcome.universe);
  if (outcome.draft !== null) {
    expect(everyPickApplied(outcome.universe, outcome.draft)).toBe(true);
  }
});

test('declining undrafted offers enters recovery under the exact draft identity', async () => {
  const repository = new MemoryHoopLegacyCareerRepository();
  const outcome = await startUndraftedCareer(repository, 'legacy-undrafted-decline');
  if (outcome.kind !== 'committed') throw new Error('Expected a committed career');
  expect(outcome.career?.status).toBe('awaiting-signing');
  const careerBefore = outcome.career;
  if (careerBefore === null) throw new Error('Missing career');
  const draftBefore = outcome.draft;
  if (draftBefore === null) throw new Error('Missing draft');
  const prospectBefore = draftBefore.prospects.find(
    (candidate) => candidate.prospectId === careerBefore.controlledPlayerId,
  );
  if (prospectBefore === undefined) throw new Error('Missing controlled prospect');

  const declineInput = {
    universeId: outcome.universe.universeId,
    expectedRevision: outcome.universe.revision,
    commandId: 'legacy-undrafted-decline-command',
    draftId: careerBefore.draftId,
    declinedAtIso: '2026-11-28T15:00:00.000Z',
  };
  const declined = await declineHoopLegacyUndraftedProspect(declineInput, { repository });
  if (declined.kind !== 'committed') throw new Error('Expected a committed decline');
  expect(declined.receipt.declinedAtIso).toBe(declineInput.declinedAtIso);
  expect(declined.career?.status).toBe('free-agent');
  expect(declined.career?.placement).toBeNull();
  expect(declined.career?.role).toBeNull();
  expect(declined.career?.pendingOffers).toEqual([]);
  expect(declined.career?.controlledPlayerId).toBe(careerBefore.controlledPlayerId);
  expect(declined.career?.controlledPersonId).toBe(careerBefore.controlledPersonId);
  expect(declined.career?.controlledPlayerVersionId).toBe(careerBefore.controlledPlayerVersionId);
  expect(declined.pendingSigning).toBeNull();
  expect(declined.pendingFreeAgency?.playerId).toBe(careerBefore.controlledPlayerId);
  expect(declined.draft).toEqual(draftBefore);
  expectNoTeamOverRosterCap(declined.universe);
  expect(everyPickApplied(declined.universe, draftBefore)).toBe(true);

  const league = declined.universe.league;
  if (league?.version !== 2) throw new Error('Expected the canonical league after declining');
  const freeAgent = league.freeAgents.find(
    (candidate) => candidate.player.playerId === careerBefore.controlledPlayerId,
  );
  expect(freeAgent?.personId).toBe(careerBefore.controlledPersonId);
  expect(freeAgent?.player.playerVersionId).toBe(careerBefore.controlledPlayerVersionId);
  expect(freeAgent?.player.ratings).toEqual(prospectBefore.player.ratings);
  expect(freeAgent?.age).toBe(prospectBefore.age);
  expect(freeAgent?.developmentCaps).toEqual(prospectBefore.developmentCaps);
  expect(
    league.teams.some((team) =>
      team.roster.some((state) => state.player.playerId === careerBefore.controlledPlayerId),
    ),
  ).toBe(false);

  // The existing recovery path now serves this athlete without any new state.
  const recovery = await openHoopLegacyUnsignedRecovery(
    { universeId: outcome.universe.universeId },
    { repository },
  );
  if (recovery === null || recovery.player === null) throw new Error('Expected recovery state');
  expect(recovery.player.playerId).toBe(careerBefore.controlledPlayerId);
  expect(recovery.canAttempt).toBe(true);
  expect(recovery.openings.length).toBeGreaterThan(0);
  const opening = recovery.openings[0];
  if (opening === undefined) throw new Error('Missing recovery opening');
  const attempted = await attemptHoopLegacyUnsignedRecovery(
    {
      universeId: outcome.universe.universeId,
      expectedRevision: recovery.universe.revision,
      commandId: 'legacy-undrafted-decline-tryout',
      franchiseId: opening.franchiseId,
      focusRating: 'speed',
      committedAtIso: '2026-11-28T16:00:00.000Z',
    },
    { repository },
  );
  if (attempted.kind !== 'committed') throw new Error('Expected a committed tryout');
  expect(attempted.career?.status).toBe('free-agent');
  expect(attempted.attempts).toHaveLength(1);

  // League play continues on the canonical rosters after the decline.
  const fixtureOutcome = await advanceHoopLegacyFixture(
    {
      universeId: outcome.universe.universeId,
      expectedRevision: attempted.universe.revision,
      commandId: 'legacy-undrafted-decline-fixture',
    },
    {
      repository,
      simulateFixture: (request: Parameters<typeof hoopLegacyGameFactsFromSimulation>[0]) =>
        Promise.resolve(
          hoopLegacyGameFactsFromSimulation(
            request,
            simulateHoopLegacyHealthFixture(request.input, createEngineContext(), {
              dayOffset: request.dayOffset,
            }),
          ),
        ),
    },
  );
  expect(fixtureOutcome.kind).toBe('committed');
  if (fixtureOutcome.kind !== 'committed') throw new Error('Expected a committed fixture');
  const fixtureRevision = fixtureOutcome.universe.revision;

  // The decline replays exactly once; a stale retry is reported, not applied.
  const replayed = await declineHoopLegacyUndraftedProspect(declineInput, { repository });
  expect(replayed.kind).toBe('replayed');
  if (replayed.kind !== 'replayed') throw new Error('Expected a replayed decline');
  expect(replayed.receipt).toEqual(declined.receipt);
  expect(repository.universe?.revision).toBe(fixtureRevision);

  const stale = await declineHoopLegacyUndraftedProspect(
    { ...declineInput, commandId: 'legacy-undrafted-decline-stale' },
    { repository },
  );
  expect(stale.kind).toBe('stale');
});
