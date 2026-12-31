import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  prospectPortraitDescriptorSchema,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import {
  createSyntheticHotSeatPlayer,
  generateHotSeatProspects,
  generateHotSeatUdfaProspects,
  revealHotSeatLottery,
  runHotSeatDraft,
  signHotSeatUdfa,
  startHotSeatDraft,
  type HotSeatInitialTeam,
} from './index.ts';
import type { HotSeatHistoricalCatalog } from './variants/hot-seat/scenarios/types.ts';
import { createHotSeatState } from './state.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`portrait-deal-test:${label}`));
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`portrait-deal test: expected ${label} to be defined`);
  }
  return value;
}

function buildLeague(seasonYear = 2026): HotSeatState {
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: 6 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(i)}`),
    displayName: `Team ${String(i)}`,
    abbreviation: `T${String(i)}`,
    conference: i < 3 ? 'east' : 'west',
  }));
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let p = 0; p < 8; p += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(p)}`);
      const primary = (['PG', 'SG', 'SF', 'PF', 'C'] as const)[p % 5] ?? 'SF';
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(p)}`,
          teamId: team.teamId,
          age: 24,
          primaryPosition: primary,
          playablePositions: [primary],
          overall: 70,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'run-portrait-deal-test',
    runSeed: RUN_SEED,
    seasonYear,
    userTeamId: must(teams[0], 'first team').teamId,
    teams,
    players,
    nowIso: '2026-01-01T00:00:00.000Z',
  });
}

describe('synthetic class portraits', () => {
  test('every synthetic prospect gets a unique schema-valid standard portrait, deterministically', () => {
    const state = buildLeague();
    const prospects = generateHotSeatProspects(state, 2027);
    expect(prospects).toHaveLength(60);
    const portraitIds = new Set<string>();
    for (const prospect of prospects) {
      expect(prospect.portrait).toBeDefined();
      expect(prospectPortraitDescriptorSchema.safeParse(prospect.portrait).success).toBe(true);
      expect(prospect.portrait?.tier).toBe('standard');
      portraitIds.add(prospect.portrait?.portraitId ?? '');
    }
    expect(portraitIds.size).toBe(60);

    const again = generateHotSeatProspects(state, 2027);
    expect(again.map((prospect) => prospect.portrait)).toEqual(
      prospects.map((prospect) => prospect.portrait),
    );
  });

  test('a signed player portrait is not redealt to the next class', () => {
    const state = buildLeague();
    const firstClass = generateHotSeatProspects(state, 2027);
    const taken = must(firstClass[0]?.portrait, 'first dealt portrait');
    const signedId = playerIdSchema.parse('player-portrait-seed');
    const teamId = must(state.teams[0], 'first team').teamId;
    const signed = createSyntheticHotSeatPlayer({
      playerId: signedId,
      playerVersionId: playerVersionId(signedId, teamId, 'hot-seat', seasonKeyForYear(2026)),
      displayName: 'Already Signed',
      teamId,
      age: 21,
      primaryPosition: 'SF',
      playablePositions: ['SF'],
      overall: 72,
      seed: testSeed('signed-profile'),
      trajectorySeed: testSeed('signed-career'),
      contract: {
        salaryDollars: 3_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: false,
        signedSeasonKey: seasonKeyForYear(2026),
      },
      isRookie: true,
      draftYear: 2027,
    });
    state.players.push({ ...signed, portrait: taken });

    const nextClass = generateHotSeatProspects(state, 2028);
    expect(nextClass.some((prospect) => prospect.portrait?.portraitId === taken.portraitId)).toBe(
      false,
    );
  });
});

describe('historical classes and graduation', () => {
  test('historical prospects keep photos (no dealt portrait); synthetic fillers and graduates carry portraits', () => {
    const seasonKey = seasonKeySchema.parse('2023-24');
    const race = buildSeasonDraftCandidate({ franchiseId: 'team-01', eraId: '2010s', index: 3 });
    const realPlayerId = 'p-hist-portrait';
    const realPlayer = {
      ...race,
      playerId: playerIdSchema.parse(realPlayerId),
      playerVersionId: playerVersionId(
        playerIdSchema.parse(realPlayerId),
        franchiseIdSchema.parse('team-01'),
        '2010s',
        seasonKey,
      ),
      franchiseId: franchiseIdSchema.parse('team-01'),
      seasonKey,
      displayName: 'Era Wing Portrait',
      age: 23,
      isRookie: false,
      draftYear: 2019,
      draftPick: 1,
      summaryRatings: { ...race.summaryRatings, overallRating: 90 },
    };
    const filler = buildSeasonDraftCandidate({
      franchiseId: 'team-02',
      eraId: '2010s',
      index: 4,
    });
    const catalog: HotSeatHistoricalCatalog = {
      schemaVersion: 1,
      catalogVersion: 'portrait-deal-test-catalog',
      seasons: [
        {
          seasonKey,
          seasonYear: 2023,
          teams: [
            {
              teamId: franchiseIdSchema.parse('team-01'),
              displayName: 'Team 1',
              abbreviation: 'T1',
              conference: 'east',
              roster: [realPlayer],
            },
            {
              teamId: franchiseIdSchema.parse('team-02'),
              displayName: 'Team 2',
              abbreviation: 'T2',
              conference: 'west',
              roster: [{ ...filler, draftYear: 2016, isRookie: false, age: 26 }],
            },
          ],
        },
      ],
    };

    const state = buildLeague(2018);
    startHotSeatDraft(state);
    const prospects = generateHotSeatProspects(
      state,
      2019,
      must(state.draft, 'draft').classSeed,
      catalog,
    );
    const historical = must(
      prospects.find((prospect) => prospect.displayName === 'Era Wing Portrait'),
      'historical prospect',
    );
    expect(historical.historicalPlayerId).toBe(realPlayerId);
    expect(historical.portrait).toBeUndefined();
    const synthetics = prospects.filter((prospect) => prospect.historicalPlayerId === undefined);
    expect(synthetics.length).toBeGreaterThan(0);
    expect(synthetics.every((prospect) => prospect.portrait !== undefined)).toBe(true);

    revealHotSeatLottery(state, 99);
    runHotSeatDraft(state, catalog);
    expect(state.draft?.completed).toBe(true);
    const graduatedHistorical = state.players.find((player) => player.playerId === realPlayerId);
    expect(graduatedHistorical?.displayName).toBe('Era Wing Portrait');
    expect(graduatedHistorical?.portrait).toBeUndefined();
    const graduatedSynthetic = state.players.filter(
      (player) => player.draftYear === 2019 && player.playerId !== realPlayerId,
    );
    expect(graduatedSynthetic.length).toBeGreaterThan(0);
    expect(graduatedSynthetic.every((player) => player.portrait !== undefined)).toBe(true);
    expect(hotSeatStateSchema.safeParse(state).success).toBe(true);
  });

  test('UDFA pool prospects carry portraits and signing copies onto the player', () => {
    const state = buildLeague();
    startHotSeatDraft(state);
    revealHotSeatLottery(state, 99);
    runHotSeatDraft(state);
    expect(state.draft?.completed).toBe(true);

    const pool = generateHotSeatUdfaProspects(state);
    expect(pool.length).toBeGreaterThan(0);
    expect(pool.every((prospect) => prospect.portrait !== undefined)).toBe(true);

    const target = must(pool[0], 'first UDFA prospect');
    const { player } = signHotSeatUdfa(state, target.prospectId);
    expect(player.portrait).toEqual(target.portrait);
    expect(hotSeatStateSchema.safeParse(state).success).toBe(true);
  });
});
