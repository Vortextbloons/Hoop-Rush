import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type PlayerId,
  type Position,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import {
  FANTASY_DRAFT_ROSTER_SIZE,
  buildFantasyDraftState,
  fantasyDraftCanFieldStartingFive,
  validateFantasyDraftSelection,
} from './fantasy-draft.ts';
import type {
  HotSeatHistoricalCatalog,
  HotSeatHistoricalPlayer,
  HotSeatHistoricalTeam,
} from '../../variants/hot-seat/scenarios/types.ts';

const RUN_SEED = seedSchema.parse(seedFromString('fantasy-draft-test'));
const NOW = '2026-01-01T00:00:00.000Z';
const SEASON_KEY = seasonKeySchema.parse('2012-13');
const THUNDER = franchiseIdSchema.parse('thunder');
const SLOTS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function makePlayer(input: {
  readonly name: string;
  readonly teamId: string;
  readonly primary: Position;
  readonly playable?: readonly Position[];
  readonly overall: number;
  readonly index: number;
}): HotSeatHistoricalPlayer {
  const base = buildSeasonDraftCandidate({
    franchiseId: input.teamId,
    eraId: '2010s',
    index: input.index,
  });
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const playerId = playerIdSchema.parse(`p-fantasy-${slug}`);
  const playable = [...(input.playable ?? [input.primary])].sort() as Position[];
  return {
    ...base,
    playerId,
    playerVersionId: playerVersionId(playerId, input.teamId, '2010s', SEASON_KEY),
    franchiseId: franchiseIdSchema.parse(input.teamId),
    seasonKey: seasonKeySchema.parse(SEASON_KEY),
    displayName: input.name,
    positions: {
      primary: input.primary,
      secondary: [],
      playable,
      normalizationVersion: base.positions.normalizationVersion,
    },
    summaryRatings: {
      overallRating: input.overall,
      offenseRating: input.overall,
      defenseRating: input.overall,
    },
    age: 26,
    draftYear: 2008,
    draftPick: null,
    isRookie: false,
    contractYearsRemaining: 2,
    contractOption: 'none',
  };
}

function makeTeam(
  teamId: string,
  abbreviation: string,
  conference: 'east' | 'west',
  roster: readonly HotSeatHistoricalPlayer[],
): HotSeatHistoricalTeam {
  return {
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `${teamId} display`,
    abbreviation,
    conference,
    roster,
  };
}

/** Pool where every slot has natural coverage on multiple teams. */
function buildCatalog(playersPerTeam: number): HotSeatHistoricalCatalog {
  const teamIds: readonly [string, string, 'east' | 'west'][] = [
    ['thunder', 'OKC', 'west'],
    ['rockets', 'HOU', 'west'],
    ['heat', 'MIA', 'east'],
    ['celtics', 'BOS', 'east'],
  ];
  const teams = teamIds.map(([teamId, abbreviation, conference]) => {
    const roster: HotSeatHistoricalPlayer[] = [];
    for (let index = 0; index < playersPerTeam; index += 1) {
      const primary = SLOTS[index % SLOTS.length] ?? 'SF';
      const adjacent = SLOTS[(index + 1) % SLOTS.length] ?? 'SG';
      roster.push(
        makePlayer({
          name: `${teamId} p${String(index)}`,
          teamId,
          primary,
          playable: [primary, adjacent],
          overall: 88 - index,
          index: index * 7 + teamId.length,
        }),
      );
    }
    return makeTeam(teamId, abbreviation, conference, roster);
  });
  return {
    schemaVersion: 1,
    catalogVersion: 'fantasy-fixture-v1',
    seasons: [
      {
        seasonKey: seasonKeySchema.parse(SEASON_KEY),
        seasonYear: 2012,
        teams,
      },
    ],
  };
}

function poolOf(catalog: HotSeatHistoricalCatalog): HotSeatHistoricalPlayer[] {
  return catalog.seasons[0]?.teams.flatMap((team) => team.roster) ?? [];
}

/** One playable player per slot, then the best remaining overall. */
function legalPicks(catalog: HotSeatHistoricalCatalog, excludeCenters = false): PlayerId[] {
  const pool = [...poolOf(catalog)].sort(
    (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating,
  );
  const picks: HotSeatHistoricalPlayer[] = [];
  for (const slot of SLOTS) {
    if (excludeCenters && slot === 'C') continue;
    const found = pool.find(
      (player) =>
        !picks.some((picked) => picked.playerId === player.playerId) &&
        player.positions.playable.includes(slot),
    );
    if (found !== undefined) picks.push(found);
  }
  for (const player of pool) {
    if (picks.length >= FANTASY_DRAFT_ROSTER_SIZE) break;
    if (!picks.some((picked) => picked.playerId === player.playerId)) picks.push(player);
  }
  return picks.map((player) => playerIdSchema.parse(player.playerId));
}

function buildWith(catalog: HotSeatHistoricalCatalog, playerIds: readonly PlayerId[]) {
  return buildFantasyDraftState({
    setup: {
      kind: 'fantasy-draft',
      seasonKey: SEASON_KEY,
      userTeamId: THUNDER,
      playerIds: [...playerIds],
    },
    catalog,
    runId: 'run-fantasy-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
  });
}

describe('validateFantasyDraftSelection', () => {
  test('accepts a legal 12 with full slot coverage', () => {
    const catalog = buildCatalog(8);
    const result = validateFantasyDraftSelection(poolOf(catalog), legalPicks(catalog));
    expect(result).toEqual({ ok: true, issues: [] });
  });

  test('rejects wrong counts, duplicates, and unknown players', () => {
    const catalog = buildCatalog(8);
    const pool = poolOf(catalog);
    const picks = legalPicks(catalog);
    expect(validateFantasyDraftSelection(pool, picks.slice(0, 11)).ok).toBe(false);
    const duplicated = [...picks.slice(0, 11), picks[0] ?? playerIdSchema.parse('p-fantasy-ghost')];
    expect(validateFantasyDraftSelection(pool, duplicated).issues.join(' ')).toContain('duplicate');
    const unknown = [...picks.slice(0, 11), playerIdSchema.parse('p-fantasy-ghost')];
    expect(validateFantasyDraftSelection(pool, unknown).issues.join(' ')).toContain(
      'not in this season',
    );
  });

  test('rejects a roster with no playable center', () => {
    const catalog = buildCatalog(8);
    const result = validateFantasyDraftSelection(poolOf(catalog), legalPicks(catalog, true));
    expect(result.ok).toBe(false);
    expect(result.issues.join(' ')).toContain('starting five');
  });

  test('matching finds a five when greedy slot order would fail', () => {
    const flexible = (playable: readonly Position[]) => ({
      positions: { playable: [...playable] },
    });
    expect(
      fantasyDraftCanFieldStartingFive([
        flexible(['PG', 'SG']),
        flexible(['PG']),
        flexible(['SG', 'SF']),
        flexible(['SF', 'PF']),
        flexible(['PF', 'C']),
      ]),
    ).toBe(true);
    expect(
      fantasyDraftCanFieldStartingFive([
        flexible(['PG', 'SG']),
        flexible(['PG']),
        flexible(['SG', 'SF']),
        flexible(['SF', 'PF']),
        flexible(['SF', 'PF']),
      ]),
    ).toBe(false);
  });
});

describe('buildFantasyDraftState', () => {
  test('builds a schema-valid ungraded run with the drafted roster', () => {
    const catalog = buildCatalog(8);
    const picks = legalPicks(catalog);
    const state = buildWith(catalog, picks);

    expect(state.variant).toBe('fantasy-draft');
    expect(state.status).toBe('active');
    expect(state.revision).toBe(0);
    expect(state.seasonKey).toBe(SEASON_KEY);
    expect(state.seasonYear).toBe(2012);
    expect(state.userTeamId).toBe(THUNDER);
    expect(state.header.scenarioId).toBeUndefined();
    expect(() => hotSeatStateSchema.parse(state)).not.toThrow();

    const userRoster = state.players.filter((player) => player.teamId === 'thunder');
    expect(userRoster.map((player) => player.playerId).sort()).toEqual([...picks].sort());
    for (const team of state.teams) {
      const count = state.players.filter((player) => player.teamId === team.teamId).length;
      expect(count).toBeGreaterThanOrEqual(FANTASY_DRAFT_ROSTER_SIZE);
      expect(count).toBeLessThanOrEqual(15);
    }
  });

  test('never duplicates a player across rosters and free agents', () => {
    const catalog = buildCatalog(15);
    const state = buildWith(catalog, legalPicks(catalog));
    const allIds = [
      ...state.players.map((player) => player.playerId as string),
      ...state.freeAgentPlayers.map((player) => player.playerId as string),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(state.freeAgentPlayers.length).toBeGreaterThan(0);
    const poolIds = new Set(poolOf(catalog).map((player) => player.playerId as string));
    for (const freeAgent of state.freeAgentPlayers) {
      expect(poolIds.has(freeAgent.playerId)).toBe(true);
    }
  });

  test('is deterministic for a run seed and diverges for another seed', () => {
    const catalog = buildCatalog(8);
    const picks = legalPicks(catalog);
    const first = buildWith(catalog, picks);
    const second = buildWith(catalog, picks);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));

    const other = buildFantasyDraftState({
      setup: {
        kind: 'fantasy-draft',
        seasonKey: SEASON_KEY,
        userTeamId: THUNDER,
        playerIds: picks,
      },
      catalog,
      runId: 'run-fantasy-test-2',
      runSeed: seedSchema.parse(seedFromString('fantasy-draft-other')),
      nowIso: NOW,
    });
    const aiAssignment = (assigned: typeof first) =>
      assigned.players
        .filter((player) => player.teamId !== 'thunder')
        .map((player) => `${player.playerId}@${player.teamId}`)
        .sort()
        .join(',');
    expect(aiAssignment(other)).not.toBe(aiAssignment(first));
  });

  test('throws clear errors for unknown season, team, and illegal picks', () => {
    const catalog = buildCatalog(8);
    expect(() =>
      buildFantasyDraftState({
        setup: {
          kind: 'fantasy-draft',
          seasonKey: seasonKeySchema.parse('1999-00'),
          userTeamId: THUNDER,
          playerIds: legalPicks(catalog),
        },
        catalog,
        runId: 'run-x',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow('no 1999-00 season');
    expect(() =>
      buildFantasyDraftState({
        setup: {
          kind: 'fantasy-draft',
          seasonKey: SEASON_KEY,
          userTeamId: franchiseIdSchema.parse('spurs'),
          playerIds: legalPicks(catalog),
        },
        catalog,
        runId: 'run-x',
        runSeed: RUN_SEED,
        nowIso: NOW,
      }),
    ).toThrow('not in 2012-13');
    expect(() => buildWith(catalog, legalPicks(catalog, true))).toThrow('starting five');
    expect(() => buildWith(catalog, legalPicks(catalog).slice(0, 10))).toThrow('exactly 12');
  });
});
