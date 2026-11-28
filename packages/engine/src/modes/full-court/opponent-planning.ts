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

export function projectFullCourtMatchup(
  home: FullCourtTeamGameInput,
  away: FullCourtTeamGameInput,
  baseProfile: EraSimulationProfile,
): { readonly home: number; readonly away: number } {
  const homeTactics = resolveFullCourtTactics(home.tactics);
  const awayTactics = resolveFullCourtTactics(away.tactics);
  const profile = fullCourtProfiledPace(
    baseProfile,
    fullCourtPaceMultiplier([homeTactics, awayTactics]),
  );
  const homeLineups = projectedLineups(home, homeTactics);
  const awayLineups = projectedLineups(away, awayTactics);
  let homePoints = 0;
  let awayPoints = 0;
  const tripSeconds = meanTripSeconds(profile);
  for (const [index, team] of homeLineups.entries()) {
    const opponent = awayLineups[index];
    if (opponent === undefined) throw new Error('Projected matchup has missing lineup samples');
    const [projectedHome, projectedAway] = projectExpectedScoring({
      team,
      prep: applyFullCourtTacticsToPrep(
        prepareTeam(team, profile),
        team.players,
        profile,
        homeTactics,
        awayTactics.defense,
        home.hierarchy,
      ),
      opponent,
      opponentPrep: applyFullCourtTacticsToPrep(
        prepareTeam(opponent, profile),
        opponent.players,
        profile,
        awayTactics,
        homeTactics.defense,
        away.hierarchy,
      ),
      profile,
      adjustments: [
        {
          make: fullCourtMakeAdjustment(awayTactics.defense, homeTactics) / 1e6,
          turnover: fullCourtTurnoverAdjustment(homeTactics) / 1e6,
        },
        {
          make: fullCourtMakeAdjustment(homeTactics.defense, awayTactics) / 1e6,
          turnover: fullCourtTurnoverAdjustment(awayTactics) / 1e6,
        },
      ],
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

export function planFullCourtOpponent<T extends FullCourtTeamGameInput>(
  team: T,
  references: readonly FullCourtTeamGameInput[],
  profile: EraSimulationProfile,
): T {
  const eligible = references.filter((reference) => reference.teamId !== team.teamId);
  if (eligible.length === 0) return team;
  const opponents = eligible.filter(
    (_, index) =>
      index === Math.floor(eligible.length / 4) || index === Math.floor((eligible.length * 3) / 4),
  );
  const baseline = resolveFullCourtTactics(team.tactics);
  const automatic = resolveRotationPlan(team.roster, {}, team.availability);
  const marginOf = (candidate: T): number =>
    opponents.reduce((total, opponent) => {
      const result = projectFullCourtMatchup(candidate, opponent, profile);
      return total + result.home - result.away;
    }, 0) / opponents.length;
  let best = team;
  let bestMargin = marginOf(team);
  const startingFive = automatic.startingSlots.map((index) => {
    const player = team.roster[index];
    if (player === undefined) throw new Error('Automatic lineup has an invalid rotation slot');
    return player.playerId;
  });
  const alternative = { ...team, rotation: { ...team.rotation, startingFive } };
  const alternativeMargin = marginOf(alternative);
  if (alternativeMargin > bestMargin + 0.5) {
    best = alternative;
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
  const focusedMargin = marginOf(focused);
  if (focusedMargin > bestMargin + 0.5) {
    best = focused;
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
  for (const tactic of tactics) {
    const candidate = { ...rotationChoice, tactics: tactic };
    const margin = marginOf(candidate);
    if (margin > bestMargin + 0.5) {
      best = candidate;
      bestMargin = margin;
    }
  }
  return best;
}
