import { describe, expect, test } from 'bun:test';
import {
  CORE_RATING_KEYS,
  EXTENDED_RATING_SOURCE,
  SIMULATION_RATINGS,
  SIMULATION_TENDENCIES,
  seasonKeySchema,
  simulationRatingsSchema,
  summaryRatingsOfRatings,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  abilitySummaryFor,
  applyOverallEvaluation,
  currentAbilityForPlayer,
  evaluateUniverseOverall,
  performanceOverallOf,
  reviewUniverseSeasonOveralls,
} from './overall.ts';
import {
  createSyntheticUniversePlayer,
  createUniverseProspect,
  createUniverseProspectClass,
  newProspectClassBuildState,
} from './player-factory.ts';
import { seedFromString, seedSchema } from '@hoop-rush/data-contracts';

function statLine(input: {
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fga: number;
  fta: number;
  trueShooting: number;
  games?: number;
  minutes?: number;
}) {
  const games = input.games ?? 72;
  const fgm = Math.round(((input.trueShooting * 2 * (input.fga + 0.44 * input.fta) + 0.8 * input.fta) * games) / 2);
  return {
    playerId: 'p-test',
    teamId: 'team-test',
    gamesPlayed: games,
    starts: games,
    seconds: games * (input.minutes ?? 34) * 60,
    points: input.points * games,
    rebounds: input.rebounds * games,
    offRebounds: Math.round(input.rebounds * games * 0.15),
    assists: input.assists * games,
    steals: input.steals * games,
    blocks: input.blocks * games,
    turnovers: input.turnovers * games,
    fouls: 2 * games,
    fgm,
    fga: input.fga * games,
    tpm: games,
    tpa: 3 * games,
    ftm: Math.round(0.8 * input.fta * games),
    fta: input.fta * games,
  } as never;
}

describe('three-signal overall evaluation', () => {
  test('performance evaluation matches the audited production archetypes', () => {
    const cases: readonly [string, ReturnType<typeof statLine>, number, number][] = [
      [
        '32/7/7 elite efficiency',
        statLine({ points: 32, rebounds: 7, assists: 7, steals: 1.5, blocks: 0.8, turnovers: 3.2, fga: 22, fta: 7, trueShooting: 0.63 }),
        97,
        99,
      ],
      [
        '25/10/10 65% TS',
        statLine({ points: 25, rebounds: 10, assists: 10, steals: 1.6, blocks: 0.7, turnovers: 3.5, fga: 17, fta: 6, trueShooting: 0.65 }),
        95,
        98,
      ],
      [
        '28/5/5 average efficiency',
        statLine({ points: 28, rebounds: 5, assists: 5, steals: 0.8, blocks: 0.3, turnovers: 3, fga: 22, fta: 6, trueShooting: 0.55 }),
        88,
        92,
      ],
      [
        '20/5/4 strong defense',
        statLine({ points: 20, rebounds: 5, assists: 4, steals: 2.5, blocks: 1, turnovers: 2, fga: 15, fta: 5, trueShooting: 0.58 }),
        86,
        91,
      ],
      [
        '14/10/2 rim protection',
        statLine({ points: 14, rebounds: 10, assists: 2, steals: 0.6, blocks: 3, turnovers: 1.5, fga: 10, fta: 4, trueShooting: 0.62 }),
        84,
        89,
      ],
      [
        // Per-36 grading: 12 PPG in 24 MPG is an 18-per-36 efficient sixth
        // man, no longer tanked toward deep-bench overall territory.
        '12 PPG specialist at 24 MPG',
        statLine({
          points: 12,
          rebounds: 3,
          assists: 2,
          steals: 0.7,
          blocks: 0.3,
          turnovers: 1,
          fga: 9,
          fta: 3,
          trueShooting: 0.6,
          games: 65,
          minutes: 24,
        }),
        82,
        87,
      ],
    ];
    for (const [label, stats, min, max] of cases) {
      const value = performanceOverallOf(stats);
      expect(value, label).not.toBeNull();
      expect(value ?? 0, label).toBeGreaterThanOrEqual(min);
      expect(value ?? 0, label).toBeLessThanOrEqual(max);
    }
    expect(
      performanceOverallOf(
        statLine({ points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0, turnovers: 0, fga: 0, fta: 0, trueShooting: 0 }),
      ),
    ).toBeNull();
  });

  test('per-36 grading keeps sixth men from the low-minute cliff', () => {
    // Identical per-36 rates at different minute loads: the 18-MPG sixth
    // man grades within a couple points of the 36-MPG starter (the small
    // starter-load bonus), instead of the old 79-vs-99 per-game cliff.
    const starAt = (mpg: number) =>
      statLine({
        points: 28 * (mpg / 36),
        rebounds: 9 * (mpg / 36),
        assists: 8 * (mpg / 36),
        steals: 1.2 * (mpg / 36),
        blocks: 0.6 * (mpg / 36),
        turnovers: 2 * (mpg / 36),
        fga: 19 * (mpg / 36),
        fta: 6 * (mpg / 36),
        trueShooting: 0.62,
        minutes: mpg,
      });
    const bench = performanceOverallOf(starAt(18)) ?? 0;
    const sixth = performanceOverallOf(starAt(24)) ?? 0;
    const starter = performanceOverallOf(starAt(36)) ?? 0;
    const heavy = performanceOverallOf(starAt(40)) ?? 0;
    expect(bench).toBeGreaterThanOrEqual(95);
    expect(sixth).toBeGreaterThanOrEqual(95);
    expect(starter - bench).toBeLessThanOrEqual(2);
    expect(heavy).toBeGreaterThan(starter);
    expect(heavy - bench).toBeLessThanOrEqual(4);
  });

  test('assist credit tapers and turnovers cancel volume passing', () => {
    const passingAt = (apg: number, tov: number) =>
      performanceOverallOf(
        statLine({ points: 16, rebounds: 5, assists: apg, steals: 1, blocks: 0.3, turnovers: tov, fga: 12, fta: 4, trueShooting: 0.58 }),
      ) ?? 0;
    // 4 → 18 APG buys little once credit tapers past ~6 APG (per-36).
    expect(passingAt(18, 2.5) - passingAt(4, 2.5)).toBeLessThanOrEqual(6);
    // Careless volume passing nets nothing against clean 10-APG play.
    expect(passingAt(18, 6)).toBeLessThanOrEqual(passingAt(10, 2));
  });

  test('lineup impact moves the offseason overall by whole points', () => {
    const player = createSyntheticUniversePlayer({
      playerId: 'p-impact-teeth' as never,
      playerVersionId: 'pv-impact-teeth' as never,
      displayName: 'Impact Teeth',
      teamId: 't-impact' as never,
      age: 27,
      primaryPosition: 'SF',
      playablePositions: ['SF'],
      overall: 80,
      seed: seedSchema.parse(seedFromString('impact-teeth-player')),
      trajectorySeed: seedSchema.parse(seedFromString('impact-teeth-career')),
      contract: {
        salaryDollars: 10_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: true,
        signedSeasonKey: seasonKeySchema.parse('2026-27'),
      },
      isRookie: false,
      draftYear: null,
    });
    const stats = statLine({
      points: 26,
      rebounds: 8,
      assists: 7,
      steals: 1.2,
      blocks: 0.7,
      turnovers: 2.5,
      fga: 18,
      fta: 6,
      trueShooting: 0.62,
    });
    const evaluate = (impactIndex: number) =>
      evaluateUniverseOverall({
        ratings: player.detailedRatings,
        tendencies: player.tendencies,
        positions: ['SF'],
        age: 27,
        currentOverall: 80,
        seasonKey: '2026-27',
        stats: stats as never,
        impactIndex,
        priorSeasons: 1,
        mode: 'offseason',
        abilityOverride: 80,
        offenseAbilityOverride: player.summaryRatings.offenseRating,
        defenseAbilityOverride: player.summaryRatings.defenseRating,
      });
    const winning = evaluate(8);
    const neutral = evaluate(0);
    const losing = evaluate(-6);
    expect(winning.weights.impact).toBeGreaterThanOrEqual(0.2);
    expect(winning.overall - neutral.overall).toBeGreaterThanOrEqual(2);
    expect(neutral.overall - losing.overall).toBeGreaterThanOrEqual(2);
  });

  test('small samples lean on ability and in-season checks move at most a point or two', () => {
    const ability = abilitySummaryFor({ ratings: SIMULATION_RATINGS, tendencies: SIMULATION_TENDENCIES, positions: ['PG', 'SG'] }).overall;
    const tenGames = statLine({
      points: 30,
      rebounds: 7,
      assists: 8,
      steals: 1.5,
      blocks: 0.5,
      turnovers: 3,
      fga: 20,
      fta: 7,
      trueShooting: 0.64,
      games: 10,
      minutes: 34,
    });
    const inSeason = evaluateUniverseOverall({
      ratings: SIMULATION_RATINGS,
      tendencies: SIMULATION_TENDENCIES,
      positions: ['PG', 'SG'],
      age: 27,
      currentOverall: ability,
      seasonKey: '2026-27',
      stats: tenGames as never,
      mode: 'in-season',
      abilityOverride: ability,
      offenseAbilityOverride: ability,
      defenseAbilityOverride: ability,
    });
    expect(inSeason.abilityOverall).toBe(ability);
    expect(Math.abs(inSeason.overall - ability)).toBeLessThanOrEqual(1);
    expect(inSeason.weights.ability).toBeGreaterThan(0.75);
    expect(inSeason.review.reasons.length).toBeGreaterThan(0);

    const tiny = evaluateUniverseOverall({
      ratings: SIMULATION_RATINGS,
      tendencies: SIMULATION_TENDENCIES,
      positions: ['PG', 'SG'],
      age: 27,
      currentOverall: ability,
      seasonKey: '2026-27',
      stats: { ...(tenGames as object), gamesPlayed: 3, seconds: 3 * 30 * 60 } as never,
      mode: 'in-season',
      abilityOverride: ability,
      offenseAbilityOverride: ability,
      defenseAbilityOverride: ability,
    });
    expect(tiny.weights.performance).toBeLessThan(inSeason.weights.performance);
    expect(Math.abs(tiny.overall - ability)).toBeLessThanOrEqual(1);
  });

  test('offseason ability reconciles gradually and overall remains bounded by ability', () => {
    const ratings = { ...SIMULATION_RATINGS };
    const mapped = abilitySummaryFor({ ratings, tendencies: SIMULATION_TENDENCIES, positions: ['SF'] }).overall;
    const current = Math.max(40, mapped - 10);
    const stats = statLine({
      points: 27,
      rebounds: 8,
      assists: 7,
      steals: 1.4,
      blocks: 0.7,
      turnovers: 3,
      fga: 19,
      fta: 7,
      trueShooting: 0.62,
    });
    const evaluated = evaluateUniverseOverall({
      ratings,
      tendencies: SIMULATION_TENDENCIES,
      positions: ['SF'],
      age: 27,
      currentOverall: current,
      seasonKey: '2026-27',
      stats: stats as never,
      mode: 'offseason',
      abilityOverride: current,
      offenseAbilityOverride: current,
      defenseAbilityOverride: current,
    });
    // Ability closes at most 3 of the gap in one offseason, and the
    // performance correction is capped so one hot season cannot explode OVR.
    expect(evaluated.abilityOverall).toBeGreaterThanOrEqual(current);
    expect(evaluated.abilityOverall).toBeLessThanOrEqual(current + 3);
    expect(Math.abs(evaluated.overall - evaluated.abilityOverall)).toBeLessThanOrEqual(6);
    expect(evaluated.review.delta).toBe(evaluated.overall - current);
    expect(evaluated.review.performanceOverall).not.toBeNull();
    expect(evaluated.review.reasons.length).toBeGreaterThan(0);

    const noEvidence = evaluateUniverseOverall({
      ratings,
      tendencies: SIMULATION_TENDENCIES,
      positions: ['SF'],
      age: 27,
      currentOverall: current,
      seasonKey: '2026-27',
      mode: 'offseason',
      abilityOverride: current,
      offenseAbilityOverride: current,
      defenseAbilityOverride: current,
    });
    expect(noEvidence.overall).toBe(current);
    expect(noEvidence.abilityOverall).toBe(current);
  });

  test('player review state drives ability anchor and profile breakdown', () => {
    const player = createSyntheticUniversePlayer({
      playerId: 'p-overall' as never,
      playerVersionId: 'pv-overall' as never,
      displayName: 'Overall Test',
      teamId: 't-overall' as never,
      age: 26,
      primaryPosition: 'SG',
      playablePositions: ['SG'],
      overall: 82,
      seed: seedSchema.parse(seedFromString('overall-test-player')),
      trajectorySeed: seedSchema.parse(seedFromString('overall-test-career')),
      contract: {
        salaryDollars: 10_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: true,
        signedSeasonKey: seasonKeySchema.parse('2026-27'),
      },
      isRookie: false,
      draftYear: null,
    });
    expect(player.summaryRatings.overallRating).toBe(82);
    expect(currentAbilityForPlayer(player)).toBe(82);
    const review = evaluateUniverseOverall({
      ratings: player.detailedRatings,
      tendencies: player.tendencies,
      positions: player.positions.playable,
      age: player.age,
      currentOverall: 82,
      seasonKey: '2026-27',
      mode: 'in-season',
      abilityOverride: 82,
      offenseAbilityOverride: player.summaryRatings.offenseRating,
      defenseAbilityOverride: player.summaryRatings.defenseRating,
      slot: 41,
    });
    applyOverallEvaluation(player, review);
    expect(player.overallReview?.abilityOverall).toBe(82);
    expect(player.overallReview?.updatedAtSlot).toBe(41);
    expect(currentAbilityForPlayer(player)).toBe(82);
    expect(player.summaryRatings.offenseRating).toBe(review.offenseAbility);
  });
});

describe('extended rating model', () => {
  test('legacy 18-key rating objects expand from their source skills', () => {
    const legacy = Object.fromEntries(CORE_RATING_KEYS.map((key) => [key, SIMULATION_RATINGS[key]])) as Partial<SimulationRatings>;
    const parsed = simulationRatingsSchema.parse(legacy);
    for (const [extended, source] of Object.entries(EXTENDED_RATING_SOURCE)) {
      expect(parsed[extended as keyof SimulationRatings]).toBe(parsed[source as keyof SimulationRatings]);
    }
    const mapped = summaryRatingsOfRatings(parsed, SIMULATION_TENDENCIES, undefined, 'G');
    expect(mapped.overallRating).toBeGreaterThan(50);
    expect(mapped.overallRating).toBeLessThanOrEqual(100);
  });

  test('generated prospects carry real weaknesses, bust floors and calibrated overalls', () => {
    const spreads: number[] = [];
    let leastFloorGap = 99;
    for (let cls = 0; cls < 12; cls += 1) {
      const prospect = createUniverseProspect({
        draftYear: 2026 + cls,
        index: cls % 3,
        classSeed: seedSchema.parse(seedFromString(`weakness-class-${cls}`)),
        profileSeed: seedSchema.parse(seedFromString(`weakness-profile-${cls}`)),
      });
      const values = CORE_RATING_KEYS.map((key) => prospect.detailedRatings[key]);
      spreads.push(Math.max(...values) - Math.min(...values));
      leastFloorGap = Math.min(leastFloorGap, prospect.trueOverall - prospect.trueFloorOverall);
    }
    expect(spreads.some((spread) => spread >= 20)).toBe(true);
    expect(spreads.every((spread) => spread >= 10)).toBe(true);
    expect(leastFloorGap).toBeGreaterThanOrEqual(5);
  });

  test('hidden gems give late picks a rare masked star ceiling (rev2+ only)', () => {
    let lateGems = 0;
    let lateTotal = 0;
    for (let c = 0; c < 60; c++) {
      const cls = createUniverseProspectClass({
        draftYear: 2030 + c,
        classSeed: seedSchema.parse(seedFromString(`gem-class-${c}`)),
        profileSeedFor: (index: number) => seedSchema.parse(seedFromString(`gem-prof-${c}-${index}`)),
        buildState: newProspectClassBuildState(),
      });
      cls.forEach((prospect, index) => {
        if (index < 29) return;
        lateTotal += 1;
        if (prospect.trueCeilingOverall >= 86 && prospect.trueOverall <= 72) lateGems += 1;
      });
    }
    // ~0.6% of picks 30-60 carry a masked 86+ ceiling: expect roughly
    // 11 per 60 classes, never a flood.
    expect(lateGems).toBeGreaterThanOrEqual(5);
    expect(lateGems / lateTotal).toBeLessThan(0.02);
    // Pre-audit (revision 0) boards keep their exact legacy shapes: no gems.
    const legacy = createUniverseProspectClass({
      draftYear: 2030,
      classSeed: seedSchema.parse(seedFromString('gem-class-0')),
      profileSeedFor: (index: number) => seedSchema.parse(seedFromString(`gem-prof-0-${index}`)),
      buildState: newProspectClassBuildState(),
      startingQualityRevision: 0,
    });
    expect(legacy.filter((prospect, index) => index >= 29 && prospect.trueCeilingOverall >= 86 && prospect.trueOverall <= 72)).toHaveLength(
      0,
    );
    // Late-draft starter tier: a slice of picks 15+ carry a masked 81-85
    // specialist ceiling (high floor, capped below superstar territory).
    let specialists = 0;
    let latePool = 0;
    const pgProspects: ReturnType<typeof createUniverseProspectClass>[number][] = [];
    for (let c = 0; c < 60; c++) {
      const cls = createUniverseProspectClass({
        draftYear: 2030 + c,
        classSeed: seedSchema.parse(seedFromString(`gem-class-${c}`)),
        profileSeedFor: (index: number) => seedSchema.parse(seedFromString(`gem-prof-${c}-${index}`)),
        buildState: newProspectClassBuildState(),
      });
      cls.forEach((prospect, index) => {
        if (prospect.primaryPosition === 'PG') pgProspects.push(prospect);
        if (index < 14) return;
        latePool += 1;
        if (prospect.trueCeilingOverall >= 81 && prospect.trueCeilingOverall <= 85 && prospect.trueOverall <= 68) specialists += 1;
      });
    }
    expect(specialists).toBeGreaterThan(30);
    expect(specialists / latePool).toBeLessThan(0.3);
    // PG molds separate: score-first volume, table-setter passing, and
    // pull-up shooting tails all exist in meaningful shares.
    const pgShare = (pred: (p: (typeof pgProspects)[number]) => boolean): number =>
      pgProspects.length === 0 ? 0 : pgProspects.filter(pred).length / pgProspects.length;
    expect(pgShare((p) => p.tendencies.usageRate >= 28)).toBeGreaterThan(0.15);
    expect(pgShare((p) => p.tendencies.passRate >= 48)).toBeGreaterThan(0.1);
    expect(pgShare((p) => p.tendencies.threePointRate >= 38)).toBeGreaterThan(0.08);
    // Modern stretch centers: bypassed 3PT penalty + wing-volume 3PT diet,
    // era-gated so 1990s classes keep traditional paint centers.
    const modernCenters: ReturnType<typeof createUniverseProspectClass>[number][] = [];
    const oldCenters: ReturnType<typeof createUniverseProspectClass>[number][] = [];
    for (let c = 0; c < 40; c++) {
      modernCenters.push(
        ...createUniverseProspectClass({
          draftYear: 2030 + (c % 7),
          classSeed: seedSchema.parse(seedFromString(`stc-modern2030-${c}`)),
          profileSeedFor: (index: number) => seedSchema.parse(seedFromString(`stp-modern2030-${c}-${index}`)),
          buildState: newProspectClassBuildState(),
        }).filter((p) => p.primaryPosition === 'C'),
      );
      oldCenters.push(
        ...createUniverseProspectClass({
          draftYear: 1996 + (c % 7),
          classSeed: seedSchema.parse(seedFromString(`stc-1996-${c}`)),
          profileSeedFor: (index: number) => seedSchema.parse(seedFromString(`stp-1996-${c}-${index}`)),
          buildState: newProspectClassBuildState(),
        }).filter((p) => p.primaryPosition === 'C'),
      );
    }
    const modernShooters = modernCenters.filter((p) => p.detailedRatings.threePoint >= 65);
    const oldShooters = oldCenters.filter((p) => p.detailedRatings.threePoint >= 65);
    expect(modernShooters.length).toBeGreaterThanOrEqual(3);
    expect(modernShooters.every((p) => p.tendencies.threePointRate >= 20)).toBe(true);
    expect(oldShooters.length).toBeLessThanOrEqual(2);
  }, 30_000);

  test('synthetic factory lands on the requested displayed overall', () => {
    for (const overall of [60, 72, 84, 93]) {
      const player = createSyntheticUniversePlayer({
        playerId: `p-cal-${overall}` as never,
        playerVersionId: `pv-cal-${overall}` as never,
        displayName: `Cal ${overall}`,
        teamId: 't' as never,
        age: 26,
        primaryPosition: 'SF',
        playablePositions: ['SF'],
        overall,
        seed: seedSchema.parse(seedFromString(`cal-${overall}`)),
        trajectorySeed: seedSchema.parse(seedFromString(`cal-career-${overall}`)),
        contract: {
          salaryDollars: 5_000_000,
          yearsRemaining: 1,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: seasonKeySchema.parse('2026-27'),
        },
        isRookie: false,
        draftYear: null,
      });
      expect(player.summaryRatings.overallRating).toBe(overall);
    }
  });
});

describe('in-season review cadence', () => {
  test('review only triggers after ten additional games', () => {
    const player = createSyntheticUniversePlayer({
      playerId: 'p-cadence' as never,
      playerVersionId: 'pv-cadence' as never,
      displayName: 'Cadence Test',
      teamId: 't-cadence' as never,
      age: 26,
      primaryPosition: 'PG',
      playablePositions: ['PG'],
      overall: 78,
      seed: seedSchema.parse(seedFromString('cadence-player')),
      trajectorySeed: seedSchema.parse(seedFromString('cadence-career')),
      contract: {
        salaryDollars: 8_000_000,
        yearsRemaining: 2,
        optionType: 'none',
        rookieScale: false,
        birdRights: true,
        signedSeasonKey: seasonKeySchema.parse('2026-27'),
      },
      isRookie: false,
      draftYear: null,
    });
    const state = {
      runSeed: seedSchema.parse('0123456789abcdef0123456789abcdef'),
      seasonYear: 2026,
      seasonKey: '2026-27',
      userTeamId: player.teamId,
      players: [player],
      teams: [{ teamId: player.teamId, displayName: 'Team', abbreviation: 'TST', conference: 'east' }],
      draftAssets: [],
      season: {
        completedRegularSlots: 9,
        games: [],
        playerStats: [
          {
            playerId: player.playerId,
            teamId: player.teamId,
            gamesPlayed: 9,
            starts: 9,
            seconds: 9 * 32 * 60,
            points: 9 * 22,
            rebounds: 9 * 5,
            offRebounds: 9 * 1,
            assists: 9 * 6,
            steals: 9,
            blocks: 3,
            turnovers: 20,
            fouls: 15,
            fgm: 70,
            fga: 150,
            tpm: 15,
            tpa: 40,
            ftm: 43,
            fta: 50,
          },
        ],
        health: {},
        standings: undefined,
      },
      history: [],
    } as never;
    expect(reviewUniverseSeasonOveralls(state, { slot: 9 })).toBe(0);
    (
      state as { season: { playerStats: Array<{ gamesPlayed: number }>; completedRegularSlots: number } }
    ).season.playerStats[0]!.gamesPlayed = 10;
    (state as { season: { completedRegularSlots: number } }).season.completedRegularSlots = 10;
    expect(reviewUniverseSeasonOveralls(state, { slot: 10 })).toBe(1);
    expect(player.overallReview?.sampleGames).toBe(10);
  });
});
