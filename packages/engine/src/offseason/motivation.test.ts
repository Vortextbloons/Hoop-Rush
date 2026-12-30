import { describe, expect, it } from 'bun:test';
import {
  OFFSEASON_MOTIVATION_TAGS,
  seedFromString,
  seedSchema,
  type OffseasonContractType,
  type OffseasonMotivation,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_MOTIVATION_LABELS,
  assignFreeAgentMotivations,
  buildContractOffer,
  championshipOddsFromWins,
  counterOfferForFreeAgent,
  evaluateFreeAgentOffers,
  motivationForPlayer,
  motivationWeightsFor,
  projectRoleForPlayer,
  roleUtilityFor,
  type FreeAgentEvaluationPlayer,
  type FreeAgentOfferCandidate,
  type FreeAgentPitch,
  type ProjectedRole,
} from './index.ts';

const SEED = seedSchema.parse(seedFromString('motivation-test-seed'));
const SEASON_YEAR = 2026;

function role(overrides: Partial<ProjectedRole> = {}): ProjectedRole {
  return {
    rotationRank: 1,
    projectedMinutes: 35,
    usageRate: 0.3,
    ...overrides,
  };
}

const STAR_OPTION = role();
const FOURTH_OPTION = role({ rotationRank: 4, projectedMinutes: 26, usageRate: 0.17 });

function candidate(
  teamId: string,
  wins: number,
  teamRole: ProjectedRole,
  input: {
    readonly salaryDollars: number;
    readonly years: number;
    readonly option?: 'none' | 'team' | 'player';
    readonly contractType?: OffseasonContractType;
    readonly pitch?: FreeAgentPitch;
  },
): FreeAgentOfferCandidate {
  return {
    team: {
      teamId,
      displayName: teamId.toUpperCase(),
      wins,
      role: teamRole,
      ...(input.pitch === undefined ? {} : { pitch: input.pitch }),
    },
    offer: buildContractOffer({
      offerId: `offer-${teamId}-${String(input.salaryDollars)}-${String(input.years)}-${input.option ?? 'none'}`,
      teamId,
      playerId: 'p-1',
      contractType: input.contractType ?? 'cap-space',
      firstYearSalaryDollars: input.salaryDollars,
      years: input.years,
      option: input.option ?? 'none',
    }),
  };
}

function player(
  motivation: OffseasonMotivation,
  overrides: Partial<FreeAgentEvaluationPlayer> = {},
): FreeAgentEvaluationPlayer {
  return {
    playerId: 'p-1',
    displayName: 'Test Veteran',
    age: 30,
    overall: 80,
    motivation,
    incumbentTeamId: null,
    franchisePatience: 50,
    ...overrides,
  };
}

describe('free-agent motivation tags', () => {
  it('assigns seeded, visible, deterministic motivation tags', () => {
    const first = motivationForPlayer(
      { playerId: 'p-1', age: 31, overall: 82, birdRights: true },
      SEED,
      SEASON_YEAR,
    );
    const second = motivationForPlayer(
      { playerId: 'p-1', age: 31, overall: 82, birdRights: true },
      SEED,
      SEASON_YEAR,
    );
    expect(first).toBe(second);
    expect(OFFSEASON_MOTIVATION_TAGS).toContain(first);
    expect(OFFSEASON_MOTIVATION_LABELS[first].length).toBeGreaterThan(0);
    expect(OFFSEASON_MOTIVATION_LABELS).toEqual({
      'ring-chaser': 'Ring Chaser',
      'bag-chaser': 'Bag Chaser',
      'spotlight-seeker': 'Spotlight Seeker',
      loyalist: 'Loyalist',
    });

    const players = [
      { playerId: 'p-1', age: 22, overall: 88, birdRights: false },
      { playerId: 'p-2', age: 27, overall: 84, birdRights: true },
      { playerId: 'p-3', age: 34, overall: 79, birdRights: true },
      { playerId: 'p-4', age: 30, overall: 74, birdRights: false },
    ];
    const assignments = assignFreeAgentMotivations(players, SEED, SEASON_YEAR);
    expect(assignments.map((entry) => entry.playerId)).toEqual(['p-1', 'p-2', 'p-3', 'p-4']);
    expect(assignFreeAgentMotivations(players, SEED, SEASON_YEAR)).toEqual(assignments);
    for (const assignment of assignments) {
      expect(OFFSEASON_MOTIVATION_TAGS).toContain(assignment.motivation);
    }
  });

  it('projects rotation roles/usage and title odds with sensible ordering', () => {
    const roster = [
      { overall: 90, positions: ['SF'] as const },
      { overall: 88, positions: ['PG'] as const },
      { overall: 86, positions: ['C'] as const },
    ];
    const fourth = projectRoleForPlayer(
      { overall: 82, positions: ['SG'] },
      roster.map((member) => ({ overall: member.overall, positions: [...member.positions] })),
    );
    expect(fourth.rotationRank).toBe(4);
    expect(fourth.projectedMinutes).toBe(26);
    expect(roleUtilityFor(STAR_OPTION)).toBeGreaterThan(roleUtilityFor(FOURTH_OPTION));
    expect(championshipOddsFromWins(58)).toBeGreaterThan(0.3);
    expect(championshipOddsFromWins(58)).toBeGreaterThan(championshipOddsFromWins(28) * 10);
  });
});

describe('motivation-driven offer selection', () => {
  it('lets a veteran Ring Chaser take a minimum discount to join a top contender', () => {
    const result = evaluateFreeAgentOffers({
      player: player('ring-chaser', { age: 34, overall: 80 }),
      offers: [
        candidate('rebuilder', 25, STAR_OPTION, {
          salaryDollars: 12_000_000,
          years: 2,
        }),
        candidate('contender', 58, FOURTH_OPTION, {
          salaryDollars: 2_500_000,
          years: 1,
          contractType: 'veteran-minimum',
        }),
      ],
    });
    expect(result.winningTeamId).toBe('contender');
    expect(result.runnerUpTeamId).toBe('rebuilder');
    expect(result.winningOffer?.contractType).toBe('veteran-minimum');
    expect(result.winningOffer?.guaranteedDollars).toBeLessThan(
      result.runnerUpOffer?.guaranteedDollars ?? 0,
    );
    expect(result.winningScore?.titleScore ?? 0).toBeGreaterThan(
      result.runnerUpScore?.titleScore ?? 0,
    );
    expect(result.reason).toContain('Ring Chaser');
    expect(result.reason.toLowerCase()).toContain('title');
  });

  it('makes a Spotlight Seeker reject a 4th-option role on a great team for a starring role', () => {
    const result = evaluateFreeAgentOffers({
      player: player('spotlight-seeker', { age: 27, overall: 86 }),
      offers: [
        candidate('contender', 60, FOURTH_OPTION, {
          salaryDollars: 30_000_000,
          years: 4,
        }),
        candidate('rebuilder', 30, STAR_OPTION, {
          salaryDollars: 15_000_000,
          years: 4,
        }),
      ],
    });
    expect(result.winningTeamId).toBe('rebuilder');
    expect(result.runnerUpTeamId).toBe('contender');
    expect(result.winningScore?.roleUtility).toBeGreaterThan(
      result.runnerUpScore?.roleUtility ?? 0,
    );
    expect(result.winningOffer?.guaranteedDollars).toBeLessThan(
      result.runnerUpOffer?.guaranteedDollars ?? 0,
    );
    expect(result.reason).toContain('Spotlight Seeker');
    expect(result.reason).toContain('1st option');
    expect(result.reason).toContain('4th option');
  });

  it('makes a Bag Chaser follow highest guaranteed dollars regardless of record or total', () => {
    const result = evaluateFreeAgentOffers({
      player: player('bag-chaser', { age: 28, overall: 84 }),
      offers: [
        candidate('contender', 60, FOURTH_OPTION, {
          salaryDollars: 25_000_000,
          years: 4,
          option: 'player',
        }),
        candidate('rebuilder', 25, FOURTH_OPTION, {
          salaryDollars: 20_000_000,
          years: 4,
        }),
      ],
    });
    expect(result.winningTeamId).toBe('rebuilder');
    expect(result.winningOffer?.guaranteedDollars).toBe(80_000_000);
    expect(result.runnerUpOffer?.totalDollars).toBe(100_000_000);
    expect(result.runnerUpOffer?.guaranteedDollars).toBe(75_000_000);
    expect(result.reason).toContain('Bag Chaser');
    expect(result.reason).toContain('$80.0M');
  });

  it('lets a Loyalist take a home-team discount while Content and leave when patience breaks', () => {
    const offers = [
      candidate('home', 45, STAR_OPTION, { salaryDollars: 10_000_000, years: 4 }),
      candidate('outsider', 55, STAR_OPTION, { salaryDollars: 20_000_000, years: 4 }),
    ];
    const loyal = evaluateFreeAgentOffers({
      player: player('loyalist', {
        age: 29,
        overall: 84,
        incumbentTeamId: 'home',
        franchisePatience: 85,
      }),
      offers,
    });
    expect(loyal.winningTeamId).toBe('home');
    expect(loyal.runnerUpTeamId).toBe('outsider');
    expect(loyal.winningOffer?.guaranteedDollars).toBeLessThan(
      loyal.runnerUpOffer?.guaranteedDollars ?? 0,
    );
    expect(loyal.winningScore?.loyaltyApplied).toBe(true);
    expect(loyal.reason).toContain('Loyalist stayed');
    expect(loyal.reason).toContain('home-team discount');

    const broken = evaluateFreeAgentOffers({
      player: player('loyalist', {
        age: 29,
        overall: 84,
        incumbentTeamId: 'home',
        franchisePatience: 50,
      }),
      offers,
    });
    expect(broken.winningTeamId).toBe('outsider');
    expect(broken.runnerUpTeamId).toBe('home');
    expect(broken.runnerUpScore?.loyaltyApplied).toBe(false);
    expect(broken.reason).toContain('Loyalist left');
    expect(broken.reason.toLowerCase()).toContain('patience broke');
  });

  it('breaks exact scoring ties deterministically by contract then team id', () => {
    const identical = [
      candidate('beta', 50, STAR_OPTION, { salaryDollars: 10_000_000, years: 2 }),
      candidate('alpha', 50, STAR_OPTION, { salaryDollars: 10_000_000, years: 2 }),
    ];
    const first = evaluateFreeAgentOffers({
      player: player('bag-chaser'),
      offers: identical,
    });
    const second = evaluateFreeAgentOffers({
      player: player('bag-chaser'),
      offers: [...identical].reverse(),
    });
    expect(first.winningTeamId).toBe('alpha');
    expect(second.winningTeamId).toBe('alpha');
    expect(first.winningScore?.totalScore).toBe(second.winningScore?.totalScore);
  });

  it('stops prime stars from taking a minimum to chase a ring, while veterans still can', () => {
    const offers = [
      candidate('contender', 64, STAR_OPTION, {
        salaryDollars: 2_500_000,
        years: 2,
        contractType: 'veteran-minimum',
      }),
      candidate('mediocre-rich', 45, STAR_OPTION, {
        salaryDollars: 50_000_000,
        years: 4,
      }),
    ];
    const prime = evaluateFreeAgentOffers({
      player: player('ring-chaser', {
        age: 26,
        overall: 96,
        expectedAnnualSalaryDollars: 50_000_000,
      }),
      offers,
    });
    expect(prime.winningTeamId).toBe('mediocre-rich');
    expect(prime.runnerUpScore?.moneyFloorPenalty ?? 0).toBeGreaterThan(0);

    const veteran = evaluateFreeAgentOffers({
      player: player('ring-chaser', {
        age: 34,
        overall: 96,
        expectedAnnualSalaryDollars: 50_000_000,
      }),
      offers,
    });
    expect(veteran.winningTeamId).toBe('contender');
    expect(veteran.runnerUpScore?.moneyFloorPenalty).toBe(0);

    expect(
      motivationWeightsFor({ age: 26, overall: 96, birdRights: true })['ring-chaser'],
    ).toBeLessThan(motivationWeightsFor({ age: 34, overall: 96, birdRights: true })['ring-chaser']);
  });

  it('keeps young players off ring-chaser and stops older vets from taking 50% cuts for usage', () => {
    expect(motivationWeightsFor({ age: 20, overall: 89, birdRights: false })['ring-chaser']).toBe(
      0,
    );
    expect(
      motivationWeightsFor({ age: 36, overall: 82, birdRights: false })['spotlight-seeker'],
    ).toBe(0);

    const vetResult = evaluateFreeAgentOffers({
      player: player('spotlight-seeker', { age: 36, overall: 82 }),
      offers: [
        candidate('team-small', 48, STAR_OPTION, { salaryDollars: 6_000_000, years: 2 }),
        candidate(
          'team-big',
          42,
          role({ rotationRank: 2, projectedMinutes: 33, usageRate: 0.26 }),
          {
            salaryDollars: 12_000_000,
            years: 2,
          },
        ),
      ],
    });
    expect(vetResult.winningTeamId).toBe('team-big');
  });

  it('lets a promised star role flip a Spotlight Seeker who would otherwise chase the open role', () => {
    const contenderWithPromise = candidate('contender', 60, FOURTH_OPTION, {
      salaryDollars: 30_000_000,
      years: 4,
      pitch: { role: 'star', minutes: 34, development: 55, city: 85 },
    });
    const rebuilder = candidate('rebuilder', 30, STAR_OPTION, {
      salaryDollars: 15_000_000,
      years: 4,
      pitch: { development: 55, city: 40 },
    });
    const result = evaluateFreeAgentOffers({
      player: player('spotlight-seeker', { age: 27, overall: 86 }),
      offers: [contenderWithPromise, rebuilder],
    });
    expect(result.winningTeamId).toBe('contender');
    expect(result.winningScore?.effectiveRole.rotationRank).toBe(1);
    expect(result.winningScore?.promisedMinutes).toBe(34);
    // The promise lifts a 4th-option projection to a genuine 1st-option role.
    expect(result.winningScore?.roleUtility ?? 0).toBeGreaterThanOrEqual(
      (result.runnerUpScore?.roleUtility ?? 0) - 5,
    );
    expect(result.reason).toContain('1st option');
  });

  it('scores development and city only when a pitch is present, leaving pitch-free totals untouched', () => {
    const plain = candidate('alpha', 50, STAR_OPTION, {
      salaryDollars: 12_000_000,
      years: 3,
    });
    const zeroPitch = candidate('alpha', 50, STAR_OPTION, {
      salaryDollars: 12_000_000,
      years: 3,
      pitch: { development: 0, city: 0 },
    });
    const richPitch = candidate('alpha', 50, STAR_OPTION, {
      salaryDollars: 12_000_000,
      years: 3,
      pitch: { development: 90, city: 90 },
    });
    const evalPlayer = player('spotlight-seeker', { age: 24, overall: 84 });
    const plainResult = evaluateFreeAgentOffers({ player: evalPlayer, offers: [plain] });
    const zeroResult = evaluateFreeAgentOffers({ player: evalPlayer, offers: [zeroPitch] });
    const richResult = evaluateFreeAgentOffers({ player: evalPlayer, offers: [richPitch] });
    expect(zeroResult.winningScore?.totalScore).toBe(plainResult.winningScore?.totalScore);
    expect(plainResult.winningScore?.developmentScore).toBe(0);
    expect(plainResult.winningScore?.cityScore).toBe(0);
    expect(richResult.winningScore?.developmentScore ?? 0).toBeGreaterThan(0);
    expect(richResult.winningScore?.cityScore ?? 0).toBeGreaterThan(0);
    expect(richResult.winningScore?.totalScore ?? 0).toBeGreaterThan(
      plainResult.winningScore?.totalScore ?? 0,
    );

    // Bag Chasers ignore city/development entirely, pitch or not.
    const bagPlayer = player('bag-chaser', { age: 24, overall: 84 });
    const bagRich = evaluateFreeAgentOffers({ player: bagPlayer, offers: [richPitch] });
    const bagPlain = evaluateFreeAgentOffers({ player: bagPlayer, offers: [plain] });
    expect(bagRich.winningScore?.totalScore).toBe(bagPlain.winningScore?.totalScore);
  });

  it('counters deterministically: beats the rival annual number and asks for a real role', () => {
    const currentOffer = buildContractOffer({
      offerId: 'offer-current',
      teamId: 'user-team',
      playerId: 'p-1',
      contractType: 'cap-space',
      firstYearSalaryDollars: 10_000_000,
      years: 3,
      option: 'none',
    });
    const rivalOffer = buildContractOffer({
      offerId: 'offer-rival',
      teamId: 'rival-team',
      playerId: 'p-1',
      contractType: 'cap-space',
      firstYearSalaryDollars: 14_000_000,
      years: 4,
      option: 'none',
    });
    const input = {
      player: player('spotlight-seeker', { age: 27, overall: 86 }),
      currentOffer,
      rivalOffer,
      projectedRole: FOURTH_OPTION,
    };
    const first = counterOfferForFreeAgent(input);
    const second = counterOfferForFreeAgent(input);
    expect(first).toEqual(second);
    expect(first.salaryDollars).toBeGreaterThanOrEqual(14_000_000);
    expect(first.years).toBe(4);
    expect(first.role).toBe('star');
    expect(first.minutes ?? 0).toBeGreaterThanOrEqual(32);
    expect(first.note).toContain('Camp wants the keys');
  });
});
