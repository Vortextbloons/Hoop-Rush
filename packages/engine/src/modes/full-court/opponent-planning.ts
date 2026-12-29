import type {
  EraSimulationProfile,
  FullCourtTactics,
  SimulationTeam,
} from '@hoop-rush/data-contracts';
import { projectExpectedScoring } from '../../projection/expected-ledger.ts';
import { meanTripSeconds, REGULATION_TOTAL_SECONDS } from '../../sim/clock.ts';
import { ENGINE_CONSTANTS } from '../../sim/constants.ts';
import { prepareTeam } from '../../sim/prepare.ts';
import type { FullCourtTeamGameInput } from './game.ts';
import {
  allocateSeconds,
  fatigueLevelOf,
  fatiguedPlayer,
  FULL_COURT_MAX_PLAYER_SECONDS,
  FULL_COURT_REGULATION_TEAM_SECONDS,
  resolveRotationPlan,
  simulateFullCourtRotation,
} from './rotation.ts';
import {
  applyFullCourtTacticsToPrep,
  fullCourtMakeAdjustment,
  fullCourtPaceMultiplier,
  fullCourtPressureEnergyScale,
  fullCourtProfiledPace,
  fullCourtTurnoverAdjustment,
  resolveFullCourtTactics,
} from './tactics.ts';

const STEP_SECONDS = 120;
const SAMPLE_SECONDS = [240, 1320, 2760];

function projectedLineups(
  team: FullCourtTeamGameInput,
  tactics: FullCourtTactics,
): SimulationTeam[] {
  const plan = resolveRotationPlan(team.roster, team.rotation, team.availability);
  const projection = simulateFullCourtRotation(plan, {
    stepSeconds: STEP_SECONDS,
    exertionScale: fullCourtPressureEnergyScale(tactics),
    sampleSeconds: SAMPLE_SECONDS,
  });
  return projection.samples.map((sample) => ({
    teamId: team.teamId,
    displayName: team.displayName,
    players: sample.slots.map((index) => {
      const player = plan.roster[index];
      if (player === undefined) throw new Error('Projected lineup has an invalid rotation slot');
      return fatiguedPlayer(player, fatigueLevelOf(sample.energies[index] ?? 1));
    }),
  }));
}

interface MatchupPrepCache {
  readonly basePreps: WeakMap<
    EraSimulationProfile,
    WeakMap<readonly SimulationTeam['players'][number][], ReturnType<typeof prepareTeam>>
  >;
  readonly tacticalPreps: WeakMap<
    ReturnType<typeof prepareTeam>,
    Map<string, ReturnType<typeof prepareTeam>>
  >;
}

function cachedPreparedTeam(
  cache: MatchupPrepCache | undefined,
  team: SimulationTeam,
  profile: EraSimulationProfile,
): ReturnType<typeof prepareTeam> {
  if (cache === undefined) return prepareTeam(team, profile);
  let byPlayers = cache.basePreps.get(profile);
  if (byPlayers === undefined) {
    byPlayers = new WeakMap();
    cache.basePreps.set(profile, byPlayers);
  }
  let prep = byPlayers.get(team.players);
  if (prep === undefined) {
    prep = prepareTeam(team, profile);
    byPlayers.set(team.players, prep);
  }
  return prep;
}

function cachedTacticalPrep(
  cache: MatchupPrepCache | undefined,
  team: SimulationTeam,
  profile: EraSimulationProfile,
  ownTactics: FullCourtTactics,
  opponentDefense: FullCourtTactics['defense'],
  hierarchy: FullCourtTeamGameInput['hierarchy'],
): ReturnType<typeof prepareTeam> {
  const base = cachedPreparedTeam(cache, team, profile);
  if (cache === undefined || hierarchy !== undefined) {
    return applyFullCourtTacticsToPrep(
      base,
      team.players,
      profile,
      ownTactics,
      opponentDefense,
      hierarchy,
    );
  }
  const key = `${ownTactics.offense}|${ownTactics.defense}|${ownTactics.ballMovement === true ? '1' : '0'}|${opponentDefense}`;
  let byKey = cache.tacticalPreps.get(base);
  if (byKey === undefined) {
    byKey = new Map();
    cache.tacticalPreps.set(base, byKey);
  }
  let prep = byKey.get(key);
  if (prep === undefined) {
    prep = applyFullCourtTacticsToPrep(
      base,
      team.players,
      profile,
      ownTactics,
      opponentDefense,
      hierarchy,
    );
    byKey.set(key, prep);
  }
  return prep;
}

function projectExpectedMatchup(
  home: FullCourtTeamGameInput,
  homeTactics: FullCourtTactics,
  homeLineups: readonly SimulationTeam[],
  away: FullCourtTeamGameInput,
  awayTactics: FullCourtTactics,
  awayLineups: readonly SimulationTeam[],
  baseProfile: EraSimulationProfile,
  prepCache?: MatchupPrepCache,
): { readonly home: number; readonly away: number } {
  const profile = fullCourtProfiledPace(
    baseProfile,
    fullCourtPaceMultiplier([homeTactics, awayTactics]),
  );
  const homePreps = homeLineups.map((team) =>
    cachedTacticalPrep(prepCache, team, profile, homeTactics, awayTactics.defense, home.hierarchy),
  );
  const awayPreps = awayLineups.map((team) =>
    cachedTacticalPrep(prepCache, team, profile, awayTactics, homeTactics.defense, away.hierarchy),
  );
  const adjustments = [
    {
      make: fullCourtMakeAdjustment(awayTactics.defense, homeTactics) / 1e6,
      turnover: fullCourtTurnoverAdjustment(homeTactics) / 1e6,
    },
    {
      make: fullCourtMakeAdjustment(homeTactics.defense, awayTactics) / 1e6,
      turnover: fullCourtTurnoverAdjustment(awayTactics) / 1e6,
    },
  ] as const;
  let homePoints = 0;
  let awayPoints = 0;
  const tripSeconds = meanTripSeconds(profile);
  for (const [index, team] of homeLineups.entries()) {
    const opponent = awayLineups[index];
    if (opponent === undefined) throw new Error('Projected matchup has missing lineup samples');
    const [projectedHome, projectedAway] = projectExpectedScoring({
      team,
      prep:
        homePreps[index] ??
        applyFullCourtTacticsToPrep(
          prepareTeam(team, profile),
          team.players,
          profile,
          homeTactics,
          awayTactics.defense,
          home.hierarchy,
        ),
      opponent,
      opponentPrep:
        awayPreps[index] ??
        applyFullCourtTacticsToPrep(
          prepareTeam(opponent, profile),
          opponent.players,
          profile,
          awayTactics,
          homeTactics.defense,
          away.hierarchy,
        ),
      profile,
      adjustments,
    });
    const continuationSeconds =
      (projectedHome.offensiveRebounds + projectedAway.offensiveRebounds) *
      ENGINE_CONSTANTS.continuationConsumption;
    const inboundSeconds =
      (projectedHome.nonShootingFoulRate + projectedAway.nonShootingFoulRate) *
      100 *
      (1 - ENGINE_CONSTANTS.offensiveFoulShare) *
      ENGINE_CONSTANTS.inboundConsumption;
    const scale =
      REGULATION_TOTAL_SECONDS /
      ((200 * tripSeconds + continuationSeconds + inboundSeconds) * homeLineups.length);
    homePoints += projectedHome.points * scale;
    awayPoints += projectedAway.points * scale;
  }
  return { home: homePoints, away: awayPoints };
}

export function projectFullCourtMatchup(
  home: FullCourtTeamGameInput,
  away: FullCourtTeamGameInput,
  baseProfile: EraSimulationProfile,
): { readonly home: number; readonly away: number } {
  const homeTactics = resolveFullCourtTactics(home.tactics);
  const awayTactics = resolveFullCourtTactics(away.tactics);
  return projectExpectedMatchup(
    home,
    homeTactics,
    projectedLineups(home, homeTactics),
    away,
    awayTactics,
    projectedLineups(away, awayTactics),
    baseProfile,
  );
}

export function planFullCourtOpponent<T extends FullCourtTeamGameInput>(
  team: T,
  references: readonly FullCourtTeamGameInput[],
  profile: EraSimulationProfile,
): T {
  const eligible = references.filter((reference) => reference.teamId !== team.teamId);
  if (eligible.length === 0) return team;
  const opponentIndexes = [
    ...new Set(
      [Math.floor(eligible.length / 4), Math.floor((eligible.length * 3) / 4)].filter(
        (index) => index >= 0 && index < eligible.length,
      ),
    ),
  ];
  const opponents = opponentIndexes
    .map((index) => eligible[index])
    .filter((opponent): opponent is FullCourtTeamGameInput => opponent !== undefined)
    .map((opponent) => {
      const tactics = resolveFullCourtTactics(opponent.tactics);
      return { opponent, tactics, lineups: projectedLineups(opponent, tactics) };
    });
  const baseline = resolveFullCourtTactics(team.tactics);
  const automatic = resolveRotationPlan(team.roster, {}, team.availability);
  const prepCache: MatchupPrepCache = {
    basePreps: new WeakMap(),
    tacticalPreps: new WeakMap(),
  };
  const marginOf = (candidate: T, precomputedLineups?: readonly SimulationTeam[]): number => {
    const candidateTactics = resolveFullCourtTactics(candidate.tactics);
    const candidateLineups = precomputedLineups ?? projectedLineups(candidate, candidateTactics);
    let total = 0;
    for (const entry of opponents) {
      const result = projectExpectedMatchup(
        candidate,
        candidateTactics,
        candidateLineups,
        entry.opponent,
        entry.tactics,
        entry.lineups,
        profile,
        prepCache,
      );
      total += result.home - result.away;
    }
    return total / opponents.length;
  };
  let best = team;
  let bestLineups = projectedLineups(team, baseline);
  let bestMargin = marginOf(team, bestLineups);
  const startingFive = automatic.startingSlots.map((index) => {
    const player = team.roster[index];
    if (player === undefined) throw new Error('Automatic lineup has an invalid rotation slot');
    return player.playerId;
  });
  const alternative = { ...team, rotation: { ...team.rotation, startingFive } };
  const alternativeLineups = projectedLineups(
    alternative,
    resolveFullCourtTactics(alternative.tactics),
  );
  const alternativeMargin = marginOf(alternative, alternativeLineups);
  if (alternativeMargin > bestMargin + 0.5) {
    best = alternative;
    bestLineups = alternativeLineups;
    bestMargin = alternativeMargin;
  }
  const focusedMinutes = allocateSeconds(
    automatic.targetSeconds.map((seconds, index) =>
      automatic.startingSlots.includes(index) ? seconds * 1.35 : seconds,
    ),
    FULL_COURT_REGULATION_TEAM_SECONDS,
    FULL_COURT_MAX_PLAYER_SECONDS,
  );
  const focused = {
    ...best,
    rotation: {
      ...best.rotation,
      minuteTargets: Object.fromEntries(
        team.roster.map(({ playerId }, index) => [playerId, (focusedMinutes[index] ?? 0) / 60]),
      ),
    },
  };
  const focusedLineups = projectedLineups(focused, resolveFullCourtTactics(focused.tactics));
  const focusedMargin = marginOf(focused, focusedLineups);
  if (focusedMargin > bestMargin + 0.5) {
    best = focused;
    bestLineups = focusedLineups;
    bestMargin = focusedMargin;
  }
  const tactics: FullCourtTactics[] = [
    { ...baseline, offense: 'perimeter' },
    { ...baseline, offense: 'interior' },
    { ...baseline, offense: 'ball-movement' },
    { ...baseline, defense: 'protect-paint' },
    { ...baseline, defense: 'pressure' },
  ];
  const rotationChoice = best;
  const baseExertion = fullCourtPressureEnergyScale(baseline);
  for (const tactic of tactics) {
    const candidate = { ...rotationChoice, tactics: tactic };
    const precomputed =
      fullCourtPressureEnergyScale(tactic) === baseExertion ? bestLineups : undefined;
    const margin = marginOf(candidate, precomputed);
    if (margin > bestMargin + 0.5) {
      best = candidate;
      bestMargin = margin;
    }
  }
  return best;
}
