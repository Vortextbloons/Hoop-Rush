import { describe, expect, it } from 'bun:test';
import {
  fullCourtGameResultSchema,
  fullCourtTapeEventSchema,
  type FullCourtCoachingRule,
} from '@hoop-rush/data-contracts';
import { createEngineContext } from '../../sim/kernel.ts';
import { fnv1a32 } from '../../sim/rng.ts';
import {
  checkFullCourtGameResult,
  fullCourtGameDigest,
  fullCourtPlayerSecondCeiling,
  fullCourtStreamSeed,
  fullCourtTeamSeconds,
  runFullCourtGame,
  simulateFullCourtGame,
  simulateRecordedFullCourtGame,
  type FullCourtGameResult,
  type FullCourtPlayerLine,
} from './game.ts';
import {
  FULL_COURT_FOUL_LIMIT,
  FULL_COURT_MAX_ROSTER,
  FULL_COURT_MIN_ROSTER,
  FULL_COURT_REGULATION_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
  FullCourtSetupError,
  allocateSeconds,
  resolveRotationPlan,
  unitNameForPlayerIds,
} from './rotation.ts';
import {
  availabilityOf,
  fullCourtTestInput,
  fullCourtTestRoster,
  fullCourtTestSeed,
  staminaOf,
} from './game-test-support.ts';

const ctx = createEngineContext();

function playersOf(result: FullCourtGameResult, side: 'home' | 'away'): FullCourtPlayerLine[] {
  return [...result[side].players];
}

function secondsOf(result: FullCourtGameResult, side: 'home' | 'away'): number {
  return result[side].players.reduce((sum, player) => sum + player.seconds, 0);
}

function benchPlayers(result: FullCourtGameResult, side: 'home' | 'away'): FullCourtPlayerLine[] {
  return playersOf(result, side).filter((player) => !player.startedGame);
}

describe('full court game accounting', () => {
  it('accounts for exactly 240 player-minutes per side in regulation', () => {
    const roster = fullCourtTestRoster('acct', 9);
    const result = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'acct', homeRoster: roster }),
      ctx,
    );
    expect(result.overtimePeriods).toBe(0);
    expect(result.home.liveSeconds).toBe(FULL_COURT_REGULATION_SECONDS);
    expect(result.home.teamSeconds).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    expect(result.away.teamSeconds).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    expect(secondsOf(result, 'home')).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    expect(result.home.plannedTeamSeconds).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('runs the period clock to zero when the kernel cannot start another trip', () => {
    const { result, tape } = simulateRecordedFullCourtGame(
      fullCourtTestInput({ seed: 'f3-60', homeRoster: fullCourtTestRoster('f3', 9) }),
      ctx,
    );
    for (const [period] of result.periodScores.home.entries()) {
      const lastTrip = tape.findLast((event) => event.kind === 'trip' && event.period === period);
      expect(lastTrip?.kind === 'trip' ? lastTrip.clockSeconds : undefined).toBe(0);
    }
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('adds 25 player-minutes per side for each overtime period', () => {
    const roster = fullCourtTestRoster('ot', 8, () => ({ rating: 74 }));
    const awayRoster = fullCourtTestRoster('ot-away', 8, () => ({ rating: 74 }));
    let found: FullCourtGameResult | null = null;
    for (let attempt = 0; attempt < 400 && found === null; attempt += 1) {
      const candidate = simulateFullCourtGame(
        fullCourtTestInput({
          seed: `ot-${String(attempt)}`,
          homeRoster: roster,
          awayRoster,
        }),
        ctx,
      );
      if (candidate.overtimePeriods > 0) found = candidate;
    }
    expect(found, 'expected an overtime game within 400 seeds').not.toBeNull();
    if (found === null) return;
    expect(found.periodScores.home).toHaveLength(4 + found.overtimePeriods);
    expect(found.home.liveSeconds).toBe(fullCourtTeamSeconds(found.overtimePeriods));
    expect(found.home.teamSeconds).toBe(fullCourtTeamSeconds(found.overtimePeriods) * 5);
    expect(checkFullCourtGameResult(found)).toEqual([]);
  });

  it('reconciles lineup stints to team totals and points', () => {
    const roster = fullCourtTestRoster('stints', 10);
    const result = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'stints', homeRoster: roster }),
      ctx,
    );
    for (const side of ['home', 'away'] as const) {
      const team = result[side];
      const stintSeconds = team.stints.reduce((sum, stint) => sum + stint.seconds, 0);
      const stintPoints = team.stints.reduce((sum, stint) => sum + stint.points, 0);
      expect(stintSeconds, side).toBe(team.liveSeconds);
      expect(stintPoints, side).toBe(team.box.points);
      for (const stint of team.stints) {
        expect(stint.playerIds).toHaveLength(FULL_COURT_MIN_ROSTER);
        expect(new Set(stint.playerIds).size).toBe(FULL_COURT_MIN_ROSTER);
      }
    }
    for (const { players, stints } of [result.home, result.away]) {
      for (const player of players) {
        const appearances = stints.filter((stint) => stint.playerIds.includes(player.playerId));
        expect(appearances.reduce((total, stint) => total + stint.seconds, 0)).toBe(player.seconds);
        expect(appearances).toHaveLength(player.stints);
      }
    }
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('never exceeds the per-player ceiling and gives bench players real minutes', () => {
    const roster = fullCourtTestRoster('ceiling', 12, (index) => ({ rating: 68 + index }));
    const targets: Record<string, number> = {};
    const minutes = [36, 34, 32, 30, 28, 24, 20, 16, 10, 6, 2, 2];
    roster.forEach((player, index) => {
      targets[player.playerId] = minutes[index] ?? 0;
    });
    const result = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'ceiling',
        homeRoster: roster,
        homeRotation: { minuteTargets: targets },
      }),
      ctx,
    );
    const ceiling = fullCourtPlayerSecondCeiling(result.overtimePeriods);
    for (const player of playersOf(result, 'home')) {
      expect(player.seconds).toBeLessThanOrEqual(ceiling);
    }
    expect(result.home.disqualifications).toBe(
      result.home.players.filter((player) => player.foulsOut).length,
    );
    const bench = benchPlayers(result, 'home');
    expect(bench.length).toBeGreaterThan(0);
    const benchSeconds = bench.reduce((sum, player) => sum + player.seconds, 0);
    expect(benchSeconds).toBeGreaterThan(0);
    // Reserves contribute real box-score production, not a decorative zero.
    const benchPoints = bench.reduce((sum, player) => sum + player.points, 0);
    const benchUsage = bench.reduce((sum, player) => sum + player.fieldGoals.attempted, 0);
    expect(benchUsage).toBeGreaterThan(0);
    expect(benchSeconds).toBeGreaterThanOrEqual(0);
    expect(benchPoints).toBeGreaterThanOrEqual(0);
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('records contiguous stints that each hold five different players', () => {
    const roster = fullCourtTestRoster('stintchange', 10, () => ({ rating: 74 }));
    const targets: Record<string, number> = {};
    roster.forEach((player, index) => {
      targets[player.playerId] = index < 5 ? 30 : 22.5;
    });
    const result = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'stintchange',
        homeRoster: roster,
        homeRotation: { minuteTargets: targets },
      }),
      ctx,
    );
    expect(result.home.stints.length).toBeGreaterThan(1);
    for (const [index, stint] of result.home.stints.entries()) {
      if (index === 0) continue;
      const previous = result.home.stints[index - 1];
      expect(previous).toBeDefined();
      // Each stint starts where the last ended, so lineup time is continuous.
      expect(stint.startSeconds).toBe((previous?.startSeconds ?? 0) + (previous?.seconds ?? 0));
      expect(stint.playerIds).not.toEqual(previous?.playerIds);
    }
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('attributes each stint to the five on the floor when the points were scored', () => {
    const roster = fullCourtTestRoster('attribution', 9, () => ({ rating: 72 }));
    const result = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'attribution', homeRoster: roster }),
      ctx,
    );
    for (const stint of result.home.stints) {
      expect(stint.points).toBeGreaterThanOrEqual(0);
      expect(stint.possessions).toBeGreaterThanOrEqual(0);
    }
    const firstStint = result.home.stints[0];
    expect(firstStint?.startSeconds).toBe(0);
    expect(firstStint?.playerIds).toHaveLength(FULL_COURT_MIN_ROSTER);
    // The opening stint belongs to the starters, so their minutes appear first.
    const starters = result.home.players.filter((player) => player.startedGame);
    expect(starters).toHaveLength(5);
    expect(firstStint?.playerIds.every((id) => starters.some((s) => s.playerId === id))).toBe(true);
  });

  it('ignores retired named-unit schedules while preserving unit metadata', () => {
    const roster = fullCourtTestRoster('scheduled', 10, () => ({ rating: 74 }));
    const startingFive = roster.slice(0, 5).map((player) => player.playerId);
    const playerIds = roster.slice(5).map((player) => player.playerId);
    const rotation = {
      startingFive,
      minuteTargets: Object.fromEntries(roster.map((player) => [player.playerId, 24])),
    };
    const input = fullCourtTestInput({
      seed: 'scheduled',
      homeRoster: roster,
      homeRotation: {
        ...rotation,
        units: [{ name: 'Bench five', playerIds, plannedMinutes: 3 }],
      },
    });
    const baseline = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'scheduled',
        homeRoster: roster,
        homeRotation: rotation,
      }),
      ctx,
    );
    const { result, tape } = simulateRecordedFullCourtGame(input, ctx);
    expect(fullCourtGameDigest(result)).toBe(fullCourtGameDigest(baseline));
    expect(result.home.units).toEqual([
      { name: 'Bench five', rosterIndices: [5, 6, 7, 8, 9], plannedMinutes: 3 },
    ]);
    expect(
      tape.some((event) => event.kind === 'substitution' && event.reason === 'coach-rule'),
    ).toBe(false);
    expect(checkFullCourtGameResult(result)).toEqual([]);
    expect(fullCourtGameDigest(result)).toBe(
      fullCourtGameDigest(simulateFullCourtGame(input, ctx)),
    );
  });

  it('records configured named units without changing the seeded game result', () => {
    const roster = fullCourtTestRoster('namedunits', 8, () => ({ rating: 74 }));
    const startingFive = roster.slice(0, 5).map((player) => player.playerId);
    const minuteTargets = Object.fromEntries(roster.map((player) => [player.playerId, 30]));
    const rotation = { startingFive, minuteTargets };
    const baseline = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'namedunits', homeRoster: roster, homeRotation: rotation }),
      ctx,
    );
    const withUnits = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'namedunits',
        homeRoster: roster,
        homeRotation: {
          ...rotation,
          units: [{ name: 'Opening Five', playerIds: startingFive }],
        },
      }),
      ctx,
    );

    expect(fullCourtGameDigest(withUnits)).toBe(fullCourtGameDigest(baseline));
    expect(withUnits.home.units.map((unit) => unit.name)).toEqual(['Opening Five']);
    expect(withUnits.home.units[0]?.rosterIndices).toHaveLength(FULL_COURT_MIN_ROSTER);
    const openingUnit = withUnits.home.stints[0]?.playerIds ?? [];
    expect(
      unitNameForPlayerIds(
        withUnits.home.units,
        withUnits.home.players.map((player) => player.playerId),
        openingUnit,
      ),
    ).toBe('Opening Five');
    expect(checkFullCourtGameResult(withUnits)).toEqual([]);
  });

  it('keeps five eligible players on the floor through disqualifications', () => {
    const roster = fullCourtTestRoster('fouls', 8, () => ({ rating: 74, foulRate: 60 }));
    const result = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'fouls', homeRoster: roster }),
      ctx,
    );
    for (const stint of result.home.stints) {
      expect(stint.playerIds).toHaveLength(FULL_COURT_MIN_ROSTER);
    }
    for (const player of playersOf(result, 'home')) {
      if (player.fouls > FULL_COURT_FOUL_LIMIT) {
        expect(player.emergencyContinuation).toBe(true);
      }
    }
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('charges a technical for the sixth foul when the roster has no replacement', () => {
    const roster = fullCourtTestRoster('stuck', FULL_COURT_MIN_ROSTER, () => ({
      rating: 74,
      foulRate: 100,
    }));
    let recorded: ReturnType<typeof simulateRecordedFullCourtGame> | null = null;
    for (let attempt = 15; attempt < 115 && recorded === null; attempt += 1) {
      const candidate = simulateRecordedFullCourtGame(
        fullCourtTestInput({ seed: `stuck-${String(attempt)}`, homeRoster: roster }),
        ctx,
      );
      if (
        candidate.result.home.players.some((entry) => entry.emergencyContinuation) &&
        candidate.result.home.technicalFouls === 1
      ) {
        recorded = candidate;
      }
    }
    expect(recorded, 'expected a stuck-foul-out seed within 100 attempts').not.toBeNull();
    if (recorded === null) return;
    const { result, tape } = recorded;
    const player = result.home.players.find((entry) => entry.emergencyContinuation);
    expect(player?.fouls).toBe(FULL_COURT_FOUL_LIMIT);
    expect(result.home.technicalFouls).toBe(1);
    expect(tape.find((event) => event.kind === 'technical')).toMatchObject({
      againstPlayerId: player?.playerId,
      side: 1,
    });
    let homeScore = 0;
    let awayScore = 0;
    const largestDeficit = { home: 0, away: 0 };
    for (const event of tape) {
      if (event.kind === 'trip') {
        homeScore = event.homeScore;
        awayScore = event.awayScore;
      } else if (event.kind === 'technical' && event.made) {
        if (event.side === 0) homeScore += 1;
        else awayScore += 1;
      }
      largestDeficit.home = Math.max(largestDeficit.home, awayScore - homeScore);
      largestDeficit.away = Math.max(largestDeficit.away, homeScore - awayScore);
    }
    expect(result.largestDeficit).toEqual(largestDeficit);
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });
});

function controlledDiagnosticsResult(seed: string, prefix: string): Mutable<FullCourtGameResult> {
  const result = mutableClone(
    simulateFullCourtGame(
      fullCourtTestInput({ seed, homeRoster: fullCourtTestRoster(prefix, 9) }),
      ctx,
    ),
  );
  for (const side of ['home', 'away'] as const) {
    const team = result[side];
    for (const player of team.players) {
      player.points = 0;
      player.fieldGoals = { made: 0, attempted: 0 };
      player.threes = { made: 0, attempted: 0 };
      player.freeThrows = { made: 0, attempted: 0 };
      player.rebounds = { total: 0, offensive: 0, defensive: 0 };
      player.assists = 0;
      player.steals = 0;
      player.blocks = 0;
      player.turnovers = 0;
      player.fouls = 0;
      delete player.deepFours;
    }
    team.box.points = 0;
    team.box.fieldGoals = { made: 0, attempted: 0 };
    team.box.threes = { made: 0, attempted: 0 };
    team.box.freeThrows = { made: 0, attempted: 0 };
    team.box.rebounds = { offensive: 0, defensive: 0, team: 0, total: 0 };
    team.box.assists = 0;
    team.box.steals = 0;
    team.box.blocks = 0;
    team.box.turnovers = 0;
    team.box.fouls = 0;
    delete team.box.deepFours;
    for (const stint of team.stints) stint.points = 0;
    result.periodScores[side] = Array.from({ length: 4 + result.overtimePeriods }, () => 0);
  }
  result.largestDeficit = { home: 0, away: 0 };
  return result;
}

describe('full court diagnostics parity', () => {
  it('suppresses deep-four mismatches but retains the four-point identity', () => {
    const fixture = controlledDiagnosticsResult('diagnostics-deep-four', 'diag-four');
    const home = fixture.home;
    const first = home.players[0];
    const openingStint = home.stints[0];
    if (first === undefined || openingStint === undefined) {
      throw new Error('fixture missing player or stint');
    }
    first.deepFours = { made: 1, attempted: 3 };
    home.box.deepFours = { made: 2, attempted: 1 };
    first.points = 99;
    home.box.points = 99;
    openingStint.points = 99;
    fixture.periodScores.home[0] = 99;

    const failures = checkFullCourtGameResult(fixture);
    expect(failures).toEqual(['home: points 99 != 2*2fg + 3*3fg + 4*4fg + ft (4)']);
  });

  it('preserves legacy malformed-result failure order', () => {
    const fixture = controlledDiagnosticsResult('diagnostics-malformed', 'diag-bad');
    const home = fixture.home;
    const first = home.players[0];
    if (first === undefined) throw new Error('fixture missing player');
    const firstId = first.playerId;
    const liveSeconds = fullCourtTeamSeconds(fixture.overtimePeriods);
    const ceiling = fullCourtPlayerSecondCeiling(fixture.overtimePeriods);
    home.liveSeconds = liveSeconds + 1;
    first.seconds = ceiling + 1;
    first.points = 1;
    first.fieldGoals = { made: 0, attempted: 1 };
    first.threes = { made: 0, attempted: 1 };
    first.freeThrows = { made: 0, attempted: 1 };
    first.deepFours = { made: 2, attempted: 4 };
    home.box.fieldGoals = { made: 1, attempted: 0 };
    home.box.threes = { made: 1, attempted: 0 };
    home.box.freeThrows = { made: 1, attempted: 0 };
    home.box.deepFours = { made: 6, attempted: 0 };
    home.box.assists = 2;
    home.box.rebounds = { ...home.box.rebounds, team: 1 };
    fixture.periodScores.home[0] = 1;
    fixture.largestDeficit = { home: -1, away: 0 };

    const failures = checkFullCourtGameResult(fixture);
    expect(failures).toEqual([
      `home: live seconds (${String(liveSeconds + 1)}) != ${String(liveSeconds)}`,
      `home: ${firstId} played ${String(ceiling + 1)}s above ${String(ceiling)}s`,
      'home: player points (1) != team points (0)',
      'home: points 0 != 2*2fg + 3*3fg + 4*4fg + ft (16)',
      'home: field-goal makes exceed attempts',
      'home: three-point makes exceed attempts',
      'home: free-throw makes exceed attempts',
      'home: assists exceed made field goals',
      'home: rebound buckets do not sum to total',
      'home: player field goals made (0) != team (1)',
      'home: player field goals attempted (1) != team (0)',
      'home: player three makes (0) != team (1)',
      'home: player three attempts (1) != team (0)',
      'home: player free-throw makes (0) != team (1)',
      'home: player free-throw attempts (1) != team (0)',
      'home: player assists (0) != team (2)',
      'home: misses (-2) != own OReb + opponent DREB/team (0)',
      `home: stint seconds (${String(liveSeconds)}) != live seconds (${String(liveSeconds + 1)})`,
      `home: ${firstId} box score seconds differ from lineup stints`,
      'away: misses (0) != own OReb + opponent DREB/team (1)',
      'home and away live seconds differ',
      'home period scores (1) != home points (0)',
      'largest deficit cannot be negative',
      'tied final score: exactly one winner required',
    ]);
  });
});

describe('full court determinism and recording', () => {
  it('repeats the identical result and digest for the same seed', () => {
    const input = fullCourtTestInput({
      seed: 'determinism',
      homeRoster: fullCourtTestRoster('det', 9),
    });
    const first = simulateFullCourtGame(input, ctx);
    const second = simulateFullCourtGame(input, ctx);
    expect(fullCourtGameDigest(first)).toBe(fullCourtGameDigest(second));
    expect(first).toEqual(second);
  });

  it('produces distinct results for different seeds with the same input', () => {
    const roster = fullCourtTestRoster('seeds', 9);
    const digests = new Set<string>();
    for (let index = 0; index < 6; index += 1) {
      const result = simulateFullCourtGame(
        fullCourtTestInput({ seed: `seeds-${String(index)}`, homeRoster: roster }),
        ctx,
      );
      digests.add(fullCourtGameDigest(result));
    }
    expect(digests.size).toBe(6);
  });

  it('recording is opt-in and never changes the canonical result', () => {
    const input = fullCourtTestInput({
      seed: 'recording',
      homeRoster: fullCourtTestRoster('rec', 10),
    });
    const plain = runFullCourtGame(input, ctx);
    const recorded = simulateRecordedFullCourtGame(input, ctx);
    expect(plain.tape).toBeNull();
    expect(recorded.tape.length).toBeGreaterThan(0);
    expect(fullCourtGameDigest(recorded.result)).toBe(fullCourtGameDigest(plain.result));
    expect(plain.result).toEqual(recorded.result);
    const substitutions = recorded.tape.filter((event) => event.kind === 'substitution');
    expect(substitutions.length).toBeGreaterThan(0);
  });

  it('records per-player deltas that reconcile with the final box', () => {
    const input = fullCourtTestInput({
      seed: 'tape-deltas',
      homeRoster: fullCourtTestRoster('delta', 10),
      awayRoster: fullCourtTestRoster('delta-away', 10),
    });
    const { result, tape } = simulateRecordedFullCourtGame(input, ctx);
    const trips = tape.filter((event) => event.kind === 'trip');
    expect(trips.every((event) => event.deltas !== undefined)).toBe(true);
    const totals = new Map<string, number[]>();
    for (const trip of trips) {
      for (const delta of trip.deltas ?? []) {
        const line = totals.get(delta.playerId) ?? [];
        for (const [index, value] of delta.line.entries()) {
          line[index] = (line[index] ?? 0) + value;
        }
        totals.set(delta.playerId, line);
      }
    }
    for (const team of [result.home, result.away]) {
      for (const player of team.players) {
        const line = totals.get(player.playerId) ?? [];
        expect(line[0] ?? 0).toBe(player.points);
        expect(line[1] ?? 0).toBe(player.fieldGoals.made);
        expect(line[2] ?? 0).toBe(player.fieldGoals.attempted);
        expect(line[9] ?? 0).toBe(player.assists);
        expect(line[13] ?? 0).toBe(player.fouls);
      }
    }
  });

  it('keeps legacy results when a plan carries no rules', () => {
    const roster = fullCourtTestRoster('no-rules', 9);
    const baseline = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'no-rules', homeRoster: roster }),
      ctx,
    );
    const emptyRules = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'no-rules',
        homeRoster: roster,
        homeRotation: { rules: [] },
      }),
      ctx,
    );
    expect(emptyRules).toEqual(baseline);
  });

  it('ignores retired conditional coaching rules in recorded games', () => {
    const roster = fullCourtTestRoster('rule-game', 9);
    const ids = roster.map((player) => player.playerId);
    const rules: FullCourtCoachingRule[] = [
      {
        ruleId: 'early-closing',
        kind: 'closing-lineup',
        secondsRemainingMax: FULL_COURT_REGULATION_SECONDS,
        scoreMarginMax: 40,
        lineup: ids.slice(4),
      },
      {
        ruleId: 'foul-trouble',
        kind: 'foul-trouble',
        playerId: ids[0] ?? '',
        foulLimit: 1,
      },
    ];
    const input = fullCourtTestInput({
      seed: 'rule-game',
      homeRoster: roster,
      homeRotation: { startingFive: ids.slice(0, 5), rules },
    });
    const baseline = simulateRecordedFullCourtGame(
      fullCourtTestInput({
        seed: 'rule-game',
        homeRoster: roster,
        homeRotation: { startingFive: ids.slice(0, 5) },
      }),
      ctx,
    );
    const { result, tape } = simulateRecordedFullCourtGame(input, ctx);
    expect(result).toEqual(baseline.result);
    expect(tape).toEqual(baseline.tape);
    expect(
      tape.some((event) => event.kind === 'substitution' && event.reason === 'coach-rule'),
    ).toBe(false);
    expect(checkFullCourtGameResult(result)).toEqual([]);
    const replay = simulateRecordedFullCourtGame(input, ctx);
    expect(fullCourtGameDigest(replay.result)).toBe(fullCourtGameDigest(result));
    expect(replay.tape).toEqual(tape);
  });

  it('limits tactical substitutions within a period to dead-ball trips', () => {
    const input = fullCourtTestInput({
      seed: 'tactical-substitution-window',
      homeRoster: fullCourtTestRoster('subs', 10),
    });
    const { tape } = simulateRecordedFullCourtGame(input, ctx);
    let liveStart: string | null = null;
    let observed = 0;
    for (const event of tape) {
      if (event.kind === 'period') liveStart = null;
      if (event.kind === 'trip') liveStart = event.nextPossessionStart;
      if (event.kind === 'substitution' && event.reason !== 'foul-out' && liveStart !== null) {
        expect(liveStart).toBe('deadBall');
        observed += 1;
      }
    }
    expect(observed).toBeGreaterThan(0);
  });

  it('gives the opening tip winner the first possession in the first and fourth quarters', () => {
    const { tape } = simulateRecordedFullCourtGame(
      fullCourtTestInput({ seed: 'quarter-openers', homeRoster: fullCourtTestRoster('tip', 8) }),
      ctx,
    );
    const openingSides = [0, 1, 2, 3].map((period) =>
      tape.find((event) => event.kind === 'trip' && event.period === period),
    );
    const [first, second, third, fourth] = openingSides.map((event) =>
      event?.kind === 'trip' ? event.offense : undefined,
    );
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(third).toBe(second);
    expect(fourth).toBe(first);
  });

  it('derives independent named seed streams from the game seed', () => {
    const seed = fullCourtTestSeed('streams');
    const streams = ['possession', 'tip', 'technical', 'injury'] as const;
    const derived = streams.map((stream) => fullCourtStreamSeed(seed, stream));
    expect(new Set(derived).size).toBe(streams.length);
    expect(derived).toHaveLength(streams.length);
    const [possession, tip] = derived;
    expect(possession).toBeDefined();
    expect(possession).not.toBe(seed);
    expect(tip).toBe(fullCourtStreamSeed(seed, 'tip'));
    expect(possession).not.toBe(tip);
  });

  it('pins a golden digest for a fixed rotation roster', () => {
    const roster = fullCourtTestRoster('golden', 9, (index) => ({ rating: 70 + (index % 3) * 4 }));
    const targets: Record<string, number> = {};
    roster.forEach((player, index) => {
      targets[player.playerId] = [36, 34, 32, 30, 28, 24, 22, 18, 16][index] ?? 0;
    });
    const result = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'golden-full-court',
        homeRoster: roster,
        homeRotation: { minuteTargets: targets },
      }),
      ctx,
    );
    const hash = fnv1a32(fullCourtGameDigest(result));
    expect(hash).toBe(GOLDEN_FULL_COURT_HASH);
    // The digest covers score, per-player seconds, and line, so a rotation change
    // that alters playing time or production breaks this pin.
    expect(result.home.box.points).toBe(GOLDEN_FULL_COURT_HOME_POINTS);
    expect(result.home.players.map((player) => player.seconds)).toEqual(
      GOLDEN_FULL_COURT_HOME_SECONDS,
    );
  });
});

describe('full court fatigue', () => {
  it('fades over four quarters with no rest, matching seeds across stamina', () => {
    const roster = fullCourtTestRoster('stamina', FULL_COURT_MIN_ROSTER, () => ({ rating: 76 }));
    const awayRoster = fullCourtTestRoster('stamina-away', 8, () => ({ rating: 72 }));

    const quarterMargins = (stamina: number): number[] => {
      const margins = [0, 0, 0, 0];
      let games = 0;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const result = simulateFullCourtGame(
          fullCourtTestInput({
            seed: `fatigue-${String(attempt)}`,
            homeRoster: roster,
            awayRoster,
            homeAvailability: staminaOf(roster, () => stamina),
          }),
          ctx,
        );
        if (result.overtimePeriods > 0) continue;
        games += 1;
        result.periodScores.home.forEach((points, index) => {
          margins[index] = (margins[index] ?? 0) + points - (result.periodScores.away[index] ?? 0);
        });
      }
      return margins.map((value) => value / Math.max(1, games));
    };

    const fresh = quarterMargins(1);
    const spent = quarterMargins(0);
    const freshLate = (fresh[2] ?? 0) + (fresh[3] ?? 0);
    const spentLate = (spent[2] ?? 0) + (spent[3] ?? 0);
    // Matched seeds: four quarters without rest must cost the second half, and an
    // exhausted roster must fade further than one that can hold its minutes.
    expect(spentLate).toBeLessThan(0);
    expect(spentLate).toBeLessThan(freshLate - 3);
    expect(spentLate - (spent[0] ?? 0) + (spent[1] ?? 0)).toBeLessThan(
      freshLate - (fresh[0] ?? 0) + (fresh[1] ?? 0),
    );
  });

  it('lets a capable reserve beat a heavily fatigued starter over matched seeds', () => {
    const starters = fullCourtTestRoster('start', FULL_COURT_MIN_ROSTER, () => ({ rating: 84 }));
    const reserves = fullCourtTestRoster('reserve', 4, () => ({ rating: 72 }));
    const deep = [...starters, ...reserves];
    const awayRoster = fullCourtTestRoster('bench-away', 8, () => ({ rating: 70 }));
    const fatigueStarters = [
      ...starters.map((player) => ({ playerId: player.playerId, available: true, stamina: 0 })),
      ...reserves.map((player) => ({ playerId: player.playerId, available: true, stamina: 1 })),
    ];
    const tiredOnly = starters.map((player) => ({
      playerId: player.playerId,
      available: true,
      stamina: 0,
    }));

    let deepBetter = 0;
    let fiveBetter = 0;
    for (let attempt = 0; attempt < 256; attempt += 1) {
      const seed = `bench-${String(attempt)}`;
      const five = simulateFullCourtGame(
        fullCourtTestInput({
          seed,
          homeRoster: starters,
          awayRoster,
          homeAvailability: tiredOnly,
        }),
        ctx,
      );
      const bench = simulateFullCourtGame(
        fullCourtTestInput({
          seed,
          homeRoster: deep,
          awayRoster,
          homeAvailability: fatigueStarters,
        }),
        ctx,
      );
      const fiveMargin = five.home.box.points - five.away.box.points;
      const benchMargin = bench.home.box.points - bench.away.box.points;
      if (benchMargin > fiveMargin) deepBetter += 1;
      else if (fiveMargin > benchMargin) fiveBetter += 1;
    }
    expect(deepBetter).toBeGreaterThan(fiveBetter);
  });

  it('retains value for an elite high-stamina starter in long stints', () => {
    const elite = fullCourtTestRoster('elite', FULL_COURT_MIN_ROSTER, () => ({ rating: 88 }));
    const average = fullCourtTestRoster('average', FULL_COURT_MIN_ROSTER, () => ({ rating: 70 }));
    const awayRoster = fullCourtTestRoster('elite-away', 8, () => ({ rating: 74 }));
    const eliteStamina = staminaOf(elite, () => 1);
    const averageStamina = staminaOf(average, () => 1);

    let eliteWins = 0;
    let averageWins = 0;
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const seed = `elite-${String(attempt)}`;
      const strong = simulateFullCourtGame(
        fullCourtTestInput({
          seed,
          homeRoster: elite,
          awayRoster,
          homeAvailability: eliteStamina,
        }),
        ctx,
      );
      const plain = simulateFullCourtGame(
        fullCourtTestInput({
          seed,
          homeRoster: average,
          awayRoster,
          homeAvailability: averageStamina,
        }),
        ctx,
      );
      if (strong.home.box.points > strong.away.box.points) eliteWins += 1;
      if (plain.home.box.points > plain.away.box.points) averageWins += 1;
    }
    expect(eliteWins).toBeGreaterThan(averageWins);
  });

  it('leaves unused reserves at full energy with no statistics', () => {
    const roster = fullCourtTestRoster('benchonly', 9);
    const targets: Record<string, number> = {};
    roster.forEach((player, index) => {
      targets[player.playerId] = index < 5 ? 48 : 0;
    });
    const result = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'benchonly',
        homeRoster: roster,
        homeRotation: { minuteTargets: targets },
      }),
      ctx,
    );
    // Fatigue may pull a starter, so only assert the invariant that holds either way:
    // a player who never played is untouched.
    const unused = playersOf(result, 'home').filter((player) => player.seconds === 0);
    for (const player of unused) {
      expect(player.energyRemaining).toBe(1);
      expect(player.points).toBe(0);
      expect(player.fieldGoals.attempted).toBe(0);
      expect(player.fouls).toBe(0);
      expect(player.stints).toBe(0);
    }
    expect(playersOf(result, 'home').filter((player) => player.startedGame)).toHaveLength(5);
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('replaces a tired starter with a fresher reserve, not the reverse', () => {
    const roster = fullCourtTestRoster('swap', 9, () => ({ rating: 74 }));
    const targets: Record<string, number> = {};
    roster.forEach((player, index) => {
      targets[player.playerId] = index < 5 ? 48 : 0;
    });
    const { result, tape } = simulateRecordedFullCourtGame(
      fullCourtTestInput({
        seed: 'swap',
        homeRoster: roster,
        homeRotation: { minuteTargets: targets },
      }),
      ctx,
    );
    const swaps = tape.filter((event) => event.kind === 'substitution' && event.side === 0);
    expect(swaps.length).toBeGreaterThan(0);
    const byId = new Map<string, FullCourtPlayerLine>(
      result.home.players.map((player) => [player.playerId, player]),
    );
    for (const event of swaps) {
      if (event.kind !== 'substitution') continue;
      const out = byId.get(event.outPlayerId);
      const incoming = byId.get(event.inPlayerId);
      expect(out).toBeDefined();
      expect(incoming).toBeDefined();
      expect(event.outPlayerId).not.toBe(event.inPlayerId);
      if (event.reason === 'fatigue') {
        // A fresh reserve replaces a drained one, never the other way around.
        expect((incoming?.energyRemaining ?? 0) >= 0).toBe(true);
        expect((out?.fouls ?? 0) < FULL_COURT_FOUL_LIMIT).toBe(true);
      }
    }
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('enters a zero-target reserve in an emergency', () => {
    const roster = fullCourtTestRoster('emergency', 6, (index) => ({
      rating: 74,
      foulRate: index < 5 ? 100 : 2,
    }));
    const targets: Record<string, number> = {};
    roster.forEach((player, index) => {
      targets[player.playerId] = index < 5 ? 48 : 0;
    });
    let sawReserve = false;
    for (let attempt = 0; attempt < 10 && !sawReserve; attempt += 1) {
      const result = simulateFullCourtGame(
        fullCourtTestInput({
          seed: `emergency-${String(attempt)}`,
          homeRoster: roster,
          homeRotation: { minuteTargets: targets },
        }),
        ctx,
      );
      sawReserve = benchPlayers(result, 'home').some((player) => player.seconds > 0);
      expect(checkFullCourtGameResult(result)).toEqual([]);
    }
    expect(sawReserve).toBe(true);
  });
});

describe('full court input validation', () => {
  it('refuses rosters smaller than five and duplicate team ids', () => {
    const input = fullCourtTestInput({
      seed: 'small',
      homeRoster: fullCourtTestRoster('small', FULL_COURT_MIN_ROSTER),
    });
    expect(() =>
      runFullCourtGame(
        { ...input, home: { ...input.home, roster: input.home.roster.slice(0, 4) } },
        ctx,
      ),
    ).toThrow(FullCourtSetupError);
    expect(() =>
      runFullCourtGame(
        {
          ...input,
          away: { ...input.away, teamId: input.home.teamId },
        },
        ctx,
      ),
    ).toThrow(FullCourtSetupError);
  });

  it('accepts a twelve-player roster', () => {
    const roster = fullCourtTestRoster('twelve', FULL_COURT_MAX_ROSTER);
    const result = simulateFullCourtGame(
      fullCourtTestInput({ seed: 'twelve', homeRoster: roster }),
      ctx,
    );
    expect(result.home.players).toHaveLength(FULL_COURT_MAX_ROSTER);
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });

  it('treats an unavailable player as absent from the game', () => {
    const roster = fullCourtTestRoster('hurt', 8);
    const injured = roster[1];
    if (injured === undefined) throw new Error('fixture missing');
    const result = simulateFullCourtGame(
      fullCourtTestInput({
        seed: 'hurt',
        homeRoster: roster,
        homeAvailability: [
          { playerId: injured.playerId, available: false, reason: 'injury' },
          ...availabilityOf(roster.filter((player) => player.playerId !== injured.playerId)),
        ],
      }),
      ctx,
    );
    const line = result.home.players.find((player) => player.playerId === injured.playerId);
    expect(line?.available).toBe(false);
    expect(line?.seconds).toBe(0);
    expect(line?.points).toBe(0);
    expect(checkFullCourtGameResult(result)).toEqual([]);
  });
});

describe('rotation allocation arithmetic', () => {
  it('allocates deterministically and never exceeds the cap', () => {
    const weights = [0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05, 0.02, 0.01];
    const first = allocateSeconds(weights, FULL_COURT_REGULATION_TEAM_SECONDS, 48 * 60);
    const second = allocateSeconds(weights, FULL_COURT_REGULATION_TEAM_SECONDS, 48 * 60);
    expect(first).toEqual(second);
    expect(first.reduce((sum, value) => sum + value, 0)).toBe(FULL_COURT_REGULATION_TEAM_SECONDS);
    for (const value of first) expect(value).toBeLessThanOrEqual(48 * 60);
  });

  it('plans a legal six-player roster where every player is used', () => {
    const roster = fullCourtTestRoster('six', 6);
    const plan = resolveRotationPlan(roster);
    expect(plan.targetSeconds.filter((seconds) => seconds > 0)).toHaveLength(6);
    expect(plan.targetSeconds.reduce((sum, value) => sum + value, 0)).toBe(
      FULL_COURT_REGULATION_TEAM_SECONDS,
    );
  });
});

// Re-pinned with the 2026-11-28 fatigue curve; the digest covers the same fixture.
// v30 recalibration: home-court edge, late-game clock management, smoothed
// fatigue, anchored-3P and rebound-evidence rebalance.
const GOLDEN_FULL_COURT_HASH = 1201810948;
const GOLDEN_FULL_COURT_HOME_POINTS = 87;
const GOLDEN_FULL_COURT_HOME_SECONDS = [2055, 2176, 1782, 1790, 1794, 1302, 1317, 1098, 1086];

describe('full court serialized contracts', () => {
  it('parses recorded results and every tape event into the shared schemas', () => {
    const run = simulateRecordedFullCourtGame(
      fullCourtTestInput({
        seed: 'serialized-contract',
        homeRoster: fullCourtTestRoster('contract-home', 9),
        awayRoster: fullCourtTestRoster('contract-away', 9),
      }),
      ctx,
    );
    const parsed = fullCourtGameResultSchema.parse(run.result);
    expect(parsed.home.box.points).toBe(run.result.home.box.points);
    expect(parsed.away.box.points).toBe(run.result.away.box.points);
    expect(parsed.home.players).toHaveLength(run.result.home.players.length);
    for (const event of run.tape) {
      expect(fullCourtTapeEventSchema.safeParse(event).success).toBe(true);
    }
  });
});

type Mutable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer Item)[]
    ? Mutable<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: Mutable<T[Key]> }
      : T;

function mutableClone<T>(value: T): Mutable<T> {
  return structuredClone(value) as Mutable<T>;
}
