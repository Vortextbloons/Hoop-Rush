import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
  REQUIRED_RATING_KEYS,
  eraSimulationProfileSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonSummarySchema,
  idSchema,
  parseModernRoster,
  playerIdSchema,
  seasonKeySchema,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyCareerRole,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyLeague,
  type HoopLegacyPlayerTotals,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { hoopLegacyPlayerOverall, hoopLegacyStandardPresetBuild } from '@hoop-rush/engine';
import {
  claimHoopLegacyEarnedCapBreaker,
  createHoopLegacyUniverse,
  openHoopLegacyCapBreakers,
  spendHoopLegacyCapBreaker,
  startHoopLegacyCareer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const COMMITTED_AT = '2026-11-28T14:00:00.000Z';

const ZERO_TOTALS: HoopLegacyPlayerTotals = {
  gamesPlayed: 0,
  gamesStarted: 0,
  seconds: 0,
  points: 0,
  rebounds: 0,
  offRebounds: 0,
  defRebounds: 0,
  assists: 0,
  steals: 0,
  blocks: 0,
  turnovers: 0,
  fouls: 0,
  fgm: 0,
  fga: 0,
  tpm: 0,
  tpa: 0,
  ftm: 0,
  fta: 0,
};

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

function completeCheckpoint(input: {
  universeId: string;
  seasonKey: ReturnType<typeof seasonKeySchema.parse>;
  championFranchiseId: string;
  runnerUpFranchiseId: string;
}) {
  return hoopLegacySeasonCheckpointSchema.parse({
    schemaVersion: 1,
    universeId: input.universeId,
    seasonKey: input.seasonKey,
    stage: 'complete',
    pendingDecision: null,
    playoffGamesPlayed: 0,
    championFranchiseId: input.championFranchiseId,
    runnerUpFranchiseId: input.runnerUpFranchiseId,
    summaryId: idSchema.parse('season-summary-cap-breaker-test'),
    completedAtIso: COMMITTED_AT,
    updatedAtIso: COMMITTED_AT,
  });
}

function seasonSummary(input: {
  universe: HoopLegacyUniverse;
  controlledPlayerId: string;
  role: HoopLegacyCareerRole;
  regularSeason: HoopLegacyPlayerTotals;
}) {
  const franchises = input.universe.pinnedRoster.franchises;
  const rows = franchises.map((franchise, index) => ({
    teamId: franchise.franchiseId,
    displayName: franchise.displayName,
    conference: index < 15 ? ('west' as const) : ('east' as const),
    division: (['atlantic', 'central', 'southeast', 'northwest', 'pacific', 'southwest'] as const)[
      index % 6
    ] as 'atlantic' | 'central' | 'southeast' | 'northwest' | 'pacific' | 'southwest',
    wins: 41,
    losses: 41,
    conferenceWins: 20,
    conferenceLosses: 20,
    pointsFor: 9000,
    pointsAgainst: 9000,
    pointDifferential: 0,
    seed: (index % 15) + 1,
    qualified: index % 15 < 8,
  }));
  const west = rows.slice(0, 15);
  const east = rows.slice(15);
  const champion = franchises[0];
  const runnerUp = franchises[15];
  if (champion === undefined || runnerUp === undefined) throw new Error('missing summary teams');
  return hoopLegacySeasonSummarySchema.parse({
    schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
    summaryId: idSchema.parse(`summary-${input.universe.seasonKey}`),
    universeId: input.universe.universeId,
    seasonKey: input.universe.seasonKey,
    completedAtIso: COMMITTED_AT,
    championFranchiseId: champion.franchiseId,
    runnerUpFranchiseId: runnerUp.franchiseId,
    standings: {
      west,
      east,
      qualifiedTeamIds: [...west.slice(0, 8), ...east.slice(0, 8)].map((row) => row.teamId),
    },
    awards: {
      schemaVersion: HOOP_LEGACY_SEASON_SUMMARY_SCHEMA_VERSION,
      mvp: null,
      defensivePlayerOfTheYear: null,
      sixthManOfTheYear: null,
      scoringChampion: null,
      finalsMvp: null,
      allLeagueFirst: [],
      allLeagueSecond: [],
      leaders: {
        scoring: [],
        rebounding: [],
        assists: [],
        steals: [],
        blocks: [],
        threes: [],
      },
    },
    controlledPlayer: {
      playerId: playerIdSchema.parse(input.controlledPlayerId),
      displayName: 'Cap Breaker',
      franchiseId: input.universe.career?.placement?.franchiseId ?? null,
      role: input.role,
      seasonKey: input.universe.seasonKey,
      regularSeason: input.regularSeason,
      playoffs: { ...ZERO_TOTALS },
      totals: input.regularSeason,
      career: {
        regularSeason: input.regularSeason,
        playoffs: { ...ZERO_TOTALS },
        totals: input.regularSeason,
      },
    },
    teamRecord: null,
  });
}

function defensiveLine(): HoopLegacyPlayerTotals {
  return {
    ...ZERO_TOTALS,
    gamesPlayed: 70,
    gamesStarted: 70,
    seconds: 70 * 28 * 60,
    points: 560,
    rebounds: 210,
    assists: 140,
    steals: 105,
    blocks: 20,
    fgm: 210,
    fga: 490,
    tpm: 70,
    tpa: 210,
    ftm: 70,
    fta: 90,
  };
}

function controlledPlayerOf(universe: HoopLegacyUniverse, playerId: string) {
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

function controlledCapsOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): HoopLegacyDevelopmentCaps | undefined {
  const league = universe.league;
  if (league?.version === 1) {
    return league.additions.find((candidate) => candidate.player.playerId === playerId)
      ?.developmentCaps;
  }
  if (league?.version === 2) {
    return (
      league.teams
        .flatMap((team) => team.roster)
        .find((state) => state.player.playerId === playerId)?.developmentCaps ??
      league.freeAgents.find((state) => state.player.playerId === playerId)?.developmentCaps
    );
  }
  return undefined;
}

function withControlledCaps(
  universe: HoopLegacyUniverse,
  playerId: string,
  caps: HoopLegacyDevelopmentCaps,
): HoopLegacyUniverse {
  const league = universe.league;
  let nextLeague: HoopLegacyLeague | undefined;
  if (league?.version === 1) {
    nextLeague = {
      ...league,
      additions: league.additions.map((candidate) =>
        candidate.player.playerId === playerId
          ? { ...candidate, developmentCaps: caps }
          : candidate,
      ),
    };
  } else if (league?.version === 2) {
    const withCaps = (state: (typeof league.teams)[number]['roster'][number]) =>
      state.player.playerId === playerId ? { ...state, developmentCaps: caps } : state;
    nextLeague = {
      ...league,
      teams: league.teams.map((team) => ({ ...team, roster: team.roster.map(withCaps) })),
      freeAgents: league.freeAgents.map(withCaps),
    };
  }
  return nextLeague === undefined ? universe : { ...universe, league: nextLeague };
}

async function cappedCareer(input?: { universeId?: string }) {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const universeId = input?.universeId ?? 'cap-breaker-earned';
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
        displayName: 'Cap Breaker',
        rise: { background: 'college' },
      }),
      startedAtIso: STARTED_AT,
    },
    { repository },
  );
  if (career.kind !== 'committed') throw new Error('expected a committed career');
  if (career.universe.career == null) throw new Error('missing career');
  const controlled = {
    ...career.universe.career,
    role: { assignment: 'starter' as const, minutesPerGame: 28 },
  };
  const universe = { ...career.universe, career: controlled };
  repository.universe = universe;
  const addition = {
    player: controlledPlayerOf(universe, controlled.controlledPlayerId),
    developmentCaps: controlledCapsOf(universe, controlled.controlledPlayerId),
  };
  if (addition.player === undefined || addition.developmentCaps === undefined) {
    throw new Error('expected a capped standard career');
  }
  const [champion, runnerUp] = universe.pinnedRoster.franchises;
  if (champion === undefined || runnerUp === undefined) throw new Error('missing franchises');
  repository.season = completeCheckpoint({
    universeId,
    seasonKey: universe.seasonKey,
    championFranchiseId: champion.franchiseId,
    runnerUpFranchiseId: runnerUp.franchiseId,
  });
  repository.summaries.set(
    `${universeId}:${universe.seasonKey}`,
    seasonSummary({
      universe,
      controlledPlayerId: controlled.controlledPlayerId,
      role: controlled.role,
      regularSeason: defensiveLine(),
    }),
  );
  const dependencies = { repository, ...createSeasonSimulators() };
  return { universeId, repository, universe, career: controlled, addition, dependencies };
}

test(
  'claims one earned breaker from committed defense, then spends it once without moving ratings or OVR',
  async () => {
    const setup = await cappedCareer();
    const opened = await openHoopLegacyCapBreakers(
      { universeId: setup.universeId },
      setup.dependencies,
    );
    expect(opened?.earned?.qualification.activity).toBe('perimeter-defense');
    expect(opened?.earned?.alreadyGranted).toBe(false);

    const claimed = await claimHoopLegacyEarnedCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: setup.universe.revision,
        commandId: 'earned-cap-breaker-1',
        seasonKey: setup.universe.seasonKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(claimed.kind).toBe('committed');
    if (claimed.kind !== 'committed') throw new Error('expected a committed earned grant');
    const grant = claimed.grants.find((candidate) => candidate.source.kind === 'earned');
    expect(grant).toBeDefined();
    if (grant === undefined) throw new Error('missing earned grant');
    expect(grant.spent).toBeNull();
    expect(claimed.career?.capBreakerGrants).toHaveLength(1);

    const replay = await claimHoopLegacyEarnedCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: setup.universe.revision,
        commandId: 'earned-cap-breaker-1',
        seasonKey: setup.universe.seasonKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(replay.kind).toBe('replayed');

    const duplicate = await claimHoopLegacyEarnedCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: claimed.universe.revision,
        commandId: 'earned-cap-breaker-2',
        seasonKey: claimed.universe.seasonKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(duplicate.kind).toBe('already-granted');
    expect(setup.repository.universe?.career?.capBreakerGrants).toHaveLength(1);

    const beforePlayer = controlledPlayerOf(claimed.universe, setup.career.controlledPlayerId);
    const beforeCaps = claimed.caps;
    if (beforePlayer === undefined || beforeCaps === null) throw new Error('missing capped player');
    const beforeOverall = hoopLegacyPlayerOverall(beforePlayer);
    const ratingKey = REQUIRED_RATING_KEYS.find((key) => beforeCaps[key] < 99);
    if (ratingKey === undefined) throw new Error('missing a cap below the ceiling');
    const currentBefore = beforePlayer.ratings[ratingKey];

    const spent = await spendHoopLegacyCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: claimed.universe.revision,
        commandId: 'cap-breaker-spend-1',
        grantId: grant.grantId,
        rating: ratingKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(spent.kind).toBe('committed');
    if (spent.kind !== 'committed') throw new Error('expected a committed spend');
    expect(spent.receipt.capAfter).toBe(spent.receipt.capBefore + 1);
    expect(spent.receipt.current).toBe(currentBefore);
    expect(spent.receipt.overall).toBe(beforeOverall);
    const afterPlayer = controlledPlayerOf(spent.universe, setup.career.controlledPlayerId);
    if (afterPlayer === undefined) throw new Error('missing spent player');
    expect(afterPlayer.ratings[ratingKey]).toBe(currentBefore);
    expect(hoopLegacyPlayerOverall(afterPlayer)).toBe(beforeOverall);
    expect(spent.caps?.[ratingKey]).toBe(beforeCaps[ratingKey] + 1);
    const earnedAfter = spent.grants.find((candidate) => candidate.grantId === grant.grantId);
    expect(earnedAfter?.spent?.rating).toBe(ratingKey);

    const reopen = await openHoopLegacyCapBreakers(
      { universeId: setup.universeId },
      setup.dependencies,
    );
    expect(reopen?.caps?.[ratingKey]).toBe(beforeCaps[ratingKey] + 1);
    expect(
      reopen?.grants.find((candidate) => candidate.grantId === grant.grantId)?.spent,
    ).not.toBeNull();

    const spendReplay = await spendHoopLegacyCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: claimed.universe.revision,
        commandId: 'cap-breaker-spend-1',
        grantId: grant.grantId,
        rating: ratingKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(spendReplay.kind).toBe('replayed');
    const spendDuplicate = await spendHoopLegacyCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: spent.universe.revision,
        commandId: 'cap-breaker-spend-2',
        grantId: grant.grantId,
        rating: ratingKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(spendDuplicate.kind).toBe('already-spent');
    expect(setup.repository.universe?.revision).toBe(spent.universe.revision);
  },
  { timeout: 60_000 },
);

test(
  'does not waste an earned breaker when the selected cap is already at 99',
  async () => {
    const setup = await cappedCareer({ universeId: 'cap-breaker-ceiling' });
    const claimed = await claimHoopLegacyEarnedCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: setup.universe.revision,
        commandId: 'earned-cap-breaker-ceiling',
        seasonKey: setup.universe.seasonKey,
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    if (claimed.kind !== 'committed') throw new Error('expected a committed grant');
    const grant = claimed.grants.find((candidate) => candidate.source.kind === 'earned');
    if (grant === undefined) throw new Error('missing grant');
    const universe = claimed.universe;
    const controlled = universe.career;
    if (controlled === null || controlled === undefined) throw new Error('missing career');
    const caps = controlledCapsOf(universe, controlled.controlledPlayerId);
    if (caps === undefined) {
      throw new Error('missing caps');
    }
    const maxed = { ...caps, speed: 99 };
    setup.repository.universe = withControlledCaps(universe, controlled.controlledPlayerId, maxed);
    const outcome = await spendHoopLegacyCapBreaker(
      {
        universeId: setup.universeId,
        expectedRevision: universe.revision,
        commandId: 'cap-breaker-spend-ceiling',
        grantId: grant.grantId,
        rating: 'speed',
        committedAtIso: COMMITTED_AT,
      },
      setup.dependencies,
    );
    expect(outcome.kind).toBe('ineligible');
    const stored = setup.repository.universe;
    expect(stored.revision).toBe(universe.revision);
    const earned = stored.career?.capBreakerGrants?.find(
      (candidate) => candidate.grantId === grant.grantId,
    );
    expect(earned?.spent).toBeNull();
  },
  { timeout: 60_000 },
);
