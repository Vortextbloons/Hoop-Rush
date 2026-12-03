import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  commandIdSchema,
  idSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedSchema,
  type HoopLegacyCapBreakerGrant,
  type HoopLegacyPlayerSeasonSummary,
  type HoopLegacyPlayerTotals,
  type SimulationPlayer,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer } from '@hoop-rush/test-fixtures';
import {
  HOOP_LEGACY_FREE_AGENCY_CAP_BREAKER_PERK_ONE_IN,
  createHoopLegacyContractCapBreakerGrant,
  hoopLegacyEarnedCapBreakerQualification,
  hoopLegacyFreeAgentMarketCarriesCapBreakerPerk,
  spendHoopLegacyCapBreaker,
} from './cap-breaker.ts';
import { createHoopLegacyFreeAgentOffers } from './free-agency.ts';

const zeroTotals: HoopLegacyPlayerTotals = {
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

function ratingsAt(value: number): SimulationRatings {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, value])) as SimulationRatings;
}

const SEASON_KEY = seasonKeySchema.parse('2025-26');

function seasonLine(
  overrides: Partial<HoopLegacyPlayerTotals> = {},
): HoopLegacyPlayerSeasonSummary {
  return {
    playerId: playerIdSchema.parse('p-cap-breaker'),
    displayName: 'Cap Breaker',
    franchiseId: null,
    role: { assignment: 'rotation', minutesPerGame: 26 },
    seasonKey: SEASON_KEY,
    regularSeason: { ...zeroTotals, ...overrides },
    playoffs: { ...zeroTotals },
    totals: { ...zeroTotals, ...overrides },
    career: {
      regularSeason: { ...zeroTotals, ...overrides },
      playoffs: { ...zeroTotals },
      totals: { ...zeroTotals, ...overrides },
    },
  };
}

function player(overrides: Partial<SimulationPlayer> = {}): SimulationPlayer {
  const playerId = playerIdSchema.parse('p-cap-breaker');
  return buildSimulationPlayer({
    playerId,
    playerVersionId: playerVersionId(playerId, 'lakers', '2020s', '2025-26'),
    displayName: 'Cap Breaker',
    positions: ['SG'],
    overall: 70,
    ratings: ratingsAt(70),
    ...overrides,
  });
}

function grant(): HoopLegacyCapBreakerGrant {
  return {
    grantId: idSchema.parse('hl-cap-breaker-test-grant'),
    source: { kind: 'earned', seasonKey: SEASON_KEY, activity: 'perimeter-defense' },
    label: 'Test breaker',
    grantedAtIso: '2026-11-28T12:00:00.000Z',
    spent: null,
  };
}

describe('hoop legacy earned cap breakers', () => {
  it('qualifies a low-scoring guard through perimeter defense', () => {
    const qualification = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({
        gamesPlayed: 70,
        seconds: 70 * 27 * 60,
        points: 560,
        steals: 105,
        blocks: 12,
        assists: 140,
      }),
      positions: ['PG'],
      role: { assignment: 'rotation', minutesPerGame: 27 },
    });
    expect(qualification.activity).toBe('perimeter-defense');
    expect(qualification.label).toContain('steals');
  });

  it('qualifies a low-scoring center through rim protection and a big through the glass', () => {
    const rim = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({
        gamesPlayed: 64,
        seconds: 64 * 25 * 60,
        points: 512,
        blocks: 110,
        rebounds: 512,
      }),
      positions: ['C'],
      role: { assignment: 'starter', minutesPerGame: 25 },
    });
    expect(rim.activity).toBe('rim-protection');

    const glass = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({
        gamesPlayed: 70,
        seconds: 70 * 30 * 60,
        points: 700,
        rebounds: 700,
        blocks: 40,
      }),
      positions: ['C'],
      role: { assignment: 'starter', minutesPerGame: 30 },
    });
    expect(glass.activity).toBe('rebounding');
  });

  it('qualifies a wing spacer without a high scoring load', () => {
    const qualification = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({
        gamesPlayed: 72,
        seconds: 72 * 28 * 60,
        points: 720,
        tpm: 180,
        tpa: 450,
        steals: 50,
        blocks: 20,
      }),
      positions: ['SF'],
      role: { assignment: 'starter', minutesPerGame: 28 },
    });
    expect(qualification.activity).toBe('spacing');
  });

  it('rejects a reserve, a short season, and a low-minute sample', () => {
    const reserve = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({ gamesPlayed: 70, seconds: 70 * 27 * 60, steals: 150 }),
      positions: ['PG'],
      role: { assignment: 'reserve', minutesPerGame: 8 },
    });
    expect(reserve.activity).toBeNull();

    const short = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({ gamesPlayed: 10, seconds: 10 * 27 * 60, steals: 30 }),
      positions: ['PG'],
      role: { assignment: 'rotation', minutesPerGame: 27 },
    });
    expect(short.activity).toBeNull();

    const lowMinutes = hoopLegacyEarnedCapBreakerQualification({
      summary: seasonLine({ gamesPlayed: 70, seconds: 70 * 8 * 60, steals: 120 }),
      positions: ['PG'],
      role: { assignment: 'bench', minutesPerGame: 8 },
    });
    expect(lowMinutes.activity).toBeNull();
  });
});

describe('hoop legacy cap-breaker spending', () => {
  it('raises exactly one cap point and leaves the current rating and overall intact', () => {
    const before = player();
    const caps = { ...before.ratings, threePoint: 92 };
    const result = spendHoopLegacyCapBreaker({
      player: { player: before, developmentCaps: caps },
      grants: [grant()],
      grantId: grant().grantId,
      rating: 'threePoint',
      atIso: '2026-11-28T13:00:00.000Z',
      commandId: commandIdSchema.parse('spend-1'),
      revisionAfter: 8,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected a successful spend');
    expect(result.capBefore).toBe(92);
    expect(result.capAfter).toBe(93);
    expect(result.developmentCaps.threePoint).toBe(93);
    expect(result.current).toBe(before.ratings.threePoint);
    expect(result.overall).toBe(70);
    expect(result.grant.spent).toEqual({
      rating: 'threePoint',
      atIso: '2026-11-28T13:00:00.000Z',
      commandId: commandIdSchema.parse('spend-1'),
      revisionAfter: 8,
      capBefore: 92,
      capAfter: 93,
    });
    expect(before.ratings.threePoint).toBe(70);
    expect(before.overall).toBe(70);
  });

  it('refuses a spent grant, an unknown grant, an uncapped career, and the 99 ceiling', () => {
    const spentGrant: HoopLegacyCapBreakerGrant = {
      ...grant(),
      spent: {
        rating: 'threePoint',
        atIso: '2026-11-28T13:00:00.000Z',
        commandId: commandIdSchema.parse('spend-1'),
        revisionAfter: 8,
        capBefore: 92,
        capAfter: 93,
      },
    };
    const base = {
      atIso: '2026-11-28T13:00:00.000Z',
      commandId: commandIdSchema.parse('spend-2'),
      revisionAfter: 9,
    };
    expect(
      spendHoopLegacyCapBreaker({
        ...base,
        player: { player: player(), developmentCaps: { ...player().ratings } },
        grants: [spentGrant],
        grantId: spentGrant.grantId,
        rating: 'speed',
      }),
    ).toEqual({ ok: false, reason: 'already-spent' });
    expect(
      spendHoopLegacyCapBreaker({
        ...base,
        player: { player: player(), developmentCaps: { ...player().ratings } },
        grants: [grant()],
        grantId: 'missing-grant',
        rating: 'speed',
      }),
    ).toEqual({ ok: false, reason: 'unknown-grant' });
    expect(
      spendHoopLegacyCapBreaker({
        ...base,
        player: { player: player() },
        grants: [grant()],
        grantId: grant().grantId,
        rating: 'speed',
      }),
    ).toEqual({ ok: false, reason: 'uncapped-career' });
    const capped = { ...player().ratings, speed: 99 };
    expect(
      spendHoopLegacyCapBreaker({
        ...base,
        player: { player: player(), developmentCaps: capped },
        grants: [grant()],
        grantId: grant().grantId,
        rating: 'speed',
      }),
    ).toEqual({ ok: false, reason: 'at-ceiling' });
  });
});

describe('hoop legacy rare contract cap-breaker perk', () => {
  const teams = [
    { franchiseId: 'lakers', roster: [] },
    { franchiseId: 'celtics', roster: [] },
    { franchiseId: 'bulls', roster: [] },
  ];

  it('attaches at most one deterministic perk to a real offer', () => {
    const candidateSeed = Array.from({ length: 200 }, (_, index) =>
      seedSchema.parse(`${index.toString(16).padStart(16, '0')}`),
    ).find((seed) =>
      hoopLegacyFreeAgentMarketCarriesCapBreakerPerk({
        seed,
        seasonKey: SEASON_KEY,
        playerId: player().playerId,
      }),
    );
    expect(candidateSeed).toBeDefined();
    if (candidateSeed === undefined) return;
    const offers = createHoopLegacyFreeAgentOffers({
      seed: candidateSeed,
      seasonKey: SEASON_KEY,
      player: { player: player(), age: 27 },
      teams,
    });
    expect(offers).toHaveLength(3);
    expect(offers.filter((offer) => offer.perk === 'cap-breaker')).toHaveLength(1);
    expect(offers[0]?.perk).toBe('cap-breaker');
    expect(
      createHoopLegacyFreeAgentOffers({
        seed: candidateSeed,
        seasonKey: SEASON_KEY,
        player: { player: player(), age: 27 },
        teams,
      }),
    ).toEqual(offers);
    expect(HOOP_LEGACY_FREE_AGENCY_CAP_BREAKER_PERK_ONE_IN).toBe(8);
  });

  it('uses a stable contract grant identity', () => {
    const first = createHoopLegacyContractCapBreakerGrant({
      offerId: 'hl-fa-offer-test',
      franchiseId: 'lakers',
      seasonKey: SEASON_KEY,
      grantedAtIso: '2026-11-28T12:00:00.000Z',
    });
    const second = createHoopLegacyContractCapBreakerGrant({
      offerId: 'hl-fa-offer-test',
      franchiseId: 'lakers',
      seasonKey: SEASON_KEY,
      grantedAtIso: '2026-11-29T12:00:00.000Z',
    });
    expect(first.grantId).toBe(second.grantId);
    expect(first.spent).toBeNull();
  });
});
