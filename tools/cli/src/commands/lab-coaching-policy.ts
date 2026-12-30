import type { Seed } from '@hoop-rush/data-contracts';
import {
  createRng,
  type FullCourtCoachContext,
  type FullCourtCoachDecision,
} from '@hoop-rush/engine';
import {
  LAB_CLOSING_STYLES,
  clamp,
  type LabClosingStyle,
  type LabCoachIdentity,
  type LabMatchupPlan,
  type LabPrepId,
  type LabSchemeId,
  type LabTeamProfile,
} from './lab-coaching-schemes.ts';

export type LabSide = 'home' | 'away';

export interface LabTimeoutEvent {
  readonly kind: 'timeout';
  readonly side: LabSide;
  readonly period: number;
  readonly secondsRemaining: number;
  readonly homeScore: number;
  readonly awayScore: number;
  readonly tripOrdinal: number;
  readonly orderKey: number;
  readonly windowPointsFor: number;
  readonly windowPointsAgainst: number;
  readonly windowMargin: number;
  readonly timeoutsRemainingAfter: number;
}

export interface LabClosingRequestEvent {
  readonly kind: 'closing-request';
  readonly side: LabSide;
  readonly style: LabClosingStyle;
  readonly playerIds: readonly string[];
  readonly period: number;
  readonly secondsRemaining: number;
  readonly homeScore: number;
  readonly awayScore: number;
  readonly tripOrdinal: number;
  readonly orderKey: number;
}

export type LabChallengeType = 'foul' | 'out-of-bounds';
export type LabChallengeTrigger = 'star-foul-trouble' | 'late-close' | 'out-of-bounds' | 'foul';

export interface LabChallengeEvent {
  readonly kind: 'challenge';
  readonly challengeType: LabChallengeType;
  readonly trigger: LabChallengeTrigger;
  readonly outOfBounds: boolean;
  readonly side: LabSide;
  readonly period: number;
  readonly secondsRemaining: number;
  readonly homeScore: number;
  readonly awayScore: number;
  readonly tripOrdinal: number;
  readonly orderKey: number;
  readonly playerId: string;
  readonly playerName: string;
  readonly isStar: boolean;
  readonly foulCountBefore: number;
  readonly foulCountAfter: number;
  readonly starFoulTrouble: boolean;
  readonly lateClose: boolean;
  readonly successProbability: number;
  readonly won: boolean;
  readonly timeoutsRemainingAfter: number;
}

export type LabCoachEvent = LabTimeoutEvent | LabClosingRequestEvent | LabChallengeEvent;

export interface LabCoachPolicy {
  readonly coach: (context: FullCourtCoachContext) => FullCourtCoachDecision | void;
  readonly events: readonly LabCoachEvent[];
  readonly timeoutsRemaining: readonly [number, number];
  readonly challengeUsed: readonly [boolean, boolean];
}

const TIMEOUT_BUDGET = 3;
const RUN_WINDOW_TRIPS = 7;
const TIMEOUT_COOLDOWN_TRIPS = 8;
const CHALLENGE_TIMEOUT_COST = true;

interface RecentTrip {
  readonly homeDelta: number;
  readonly awayDelta: number;
}

function sideIndexOf(side: LabSide): 0 | 1 {
  return side === 'home' ? 0 : 1;
}

function runThresholdFor(identity: LabCoachIdentity): { margin: number; against: number } {
  if (identity === 'contender') return { margin: -5, against: 7 };
  if (identity === 'tanker') return { margin: -9, against: 9 };
  return { margin: -7, against: 8 };
}

function closingWindowSeconds(identity: LabCoachIdentity): number {
  if (identity === 'contender') return 300;
  if (identity === 'tanker') return 240;
  return 180;
}

function chooseClosingStyle(input: {
  readonly identity: LabCoachIdentity;
  readonly ownScheme: LabSchemeId | null;
  readonly opponentScheme: LabSchemeId | null;
  readonly opponentPrep: LabPrepId | null;
  readonly margin: number;
}): LabClosingStyle {
  const { identity, ownScheme, opponentScheme, opponentPrep, margin } = input;
  if (identity === 'tanker') return 'development-weird';
  const perimeterOpponent = opponentScheme === 'pace-and-space' || opponentScheme === 'motion';
  if (margin <= -6) {
    if (opponentPrep === 'pack-the-paint' && ownScheme !== 'inside-out') {
      return 'small-ball-switch';
    }
    return 'offense-first';
  }
  if (margin >= 6) {
    return perimeterOpponent ? 'small-ball-switch' : 'defense-first';
  }
  if (perimeterOpponent) return 'small-ball-switch';
  if (opponentPrep === 'pack-the-paint') return 'small-ball-switch';
  if (opponentScheme === 'inside-out' || opponentScheme === 'grit-and-grind') {
    return margin < 0 ? 'offense-first' : 'defense-first';
  }
  if (opponentScheme === 'heliocentric') {
    return margin < 0 ? 'offense-first' : 'defense-first';
  }
  if (opponentPrep === 'attack-weak-link' && identity === 'contender') {
    return margin <= 0 ? 'offense-first' : 'defense-first';
  }
  if (opponentPrep === 'blitz-the-alpha') return 'small-ball-switch';
  return margin < 0 ? 'offense-first' : 'defense-first';
}

function challengeThresholdFor(identity: LabCoachIdentity): number {
  if (identity === 'contender') return 3;
  if (identity === 'tanker') return 5;
  return 4;
}

function foulMapChanged(
  current: Readonly<Record<string, number>>,
  previous: Readonly<Record<string, number>>,
): boolean {
  for (const [playerId, count] of Object.entries(current)) {
    if (count > (previous[playerId] ?? 0)) return true;
  }
  return false;
}

export function createLabCoachPolicy(input: {
  readonly plan: LabMatchupPlan;
  readonly seed: Seed;
  readonly gameKey: string;
}): LabCoachPolicy {
  const { plan, seed, gameKey } = input;
  const profiles: readonly [LabTeamProfile, LabTeamProfile] = [plan.home, plan.away];
  const rankings = plan.closingRankings;
  const challengeRng = createRng(`lab-coaching:challenge:${seed}:${gameKey}`);
  const outOfBoundsRng = createRng(`lab-coaching:out-of-bounds:${seed}:${gameKey}`);
  const timeoutsRemaining: [number, number] = [TIMEOUT_BUDGET, TIMEOUT_BUDGET];
  const challengeUsed: [boolean, boolean] = [false, false];
  const events: LabCoachEvent[] = [];
  const recentTrips: RecentTrip[] = [];
  let lastGlobalSeconds: number | null = null;
  let lastPoints: [number, number] = [0, 0];
  let lastFouls: [Record<string, number>, Record<string, number>] = [{}, {}];
  let tripCalls = 0;
  let lastTimeoutTrip = -999;
  const lastRequestedClosing: [readonly string[] | null, readonly string[] | null] = [null, null];
  const lastClosingStyle: [LabClosingStyle | null, LabClosingStyle | null] = [null, null];
  const closingStyleChanges: [number, number] = [0, 0];
  const lastClosingStyleTrip: [number, number] = [-999, -999];

  const sideOf = (side: LabSide): 0 | 1 => sideIndexOf(side);

  const eligibleClosingFive = (
    side: LabSide,
    style: LabClosingStyle,
    fouls: Record<string, number>,
  ): readonly string[] | null => {
    const ranking = rankings[side][style];
    const eligible = ranking.filter((id) => (fouls[id] ?? 0) < 6);
    if (eligible.length < 5) {
      // Extremely rare: fall back to any non-fouled roster player in the ranking order.
      const allEligible = LAB_CLOSING_STYLES.flatMap(
        (candidateStyle) => rankings[side][candidateStyle],
      ).filter((id, index, array) => array.indexOf(id) === index && (fouls[id] ?? 0) < 6);
      if (allEligible.length < 5) return null;
      return allEligible.slice(0, 5);
    }
    return eligible.slice(0, 5);
  };

  const coach = (context: FullCourtCoachContext): FullCourtCoachDecision | void => {
    const decision: {
      homeClosingFive?: readonly string[];
      awayClosingFive?: readonly string[];
      homeTimeout?: boolean;
      awayTimeout?: boolean;
      homeChallenge?: {
        readonly playerId?: string;
        readonly upheld: boolean;
        readonly kind?: LabChallengeType;
      };
      awayChallenge?: {
        readonly playerId?: string;
        readonly upheld: boolean;
        readonly kind?: LabChallengeType;
      };
    } = {};

    const currentPoints: [number, number] = [context.homePoints, context.awayPoints];
    const isFirstCall = lastGlobalSeconds === null;
    const isTripCall =
      lastGlobalSeconds !== null && context.globalSeconds > lastGlobalSeconds + 1e-9;
    let currentTripOrdinal = Math.max(0, tripCalls - 1);
    let tripPointsScored = 0;
    if (isTripCall) {
      currentTripOrdinal = tripCalls;
      tripCalls += 1;
      const homeDelta = Math.max(0, currentPoints[0] - lastPoints[0]);
      const awayDelta = Math.max(0, currentPoints[1] - lastPoints[1]);
      tripPointsScored = homeDelta + awayDelta;
      recentTrips.push({ homeDelta, awayDelta });
      if (recentTrips.length > RUN_WINDOW_TRIPS) recentTrips.shift();
    }
    const orderKey = isTripCall ? currentTripOrdinal + 0.5 : tripCalls - 0.5;
    const marginHome = context.homePoints - context.awayPoints;

    // --- Closing lineup duel -------------------------------------------------
    for (const side of ['home', 'away'] as const) {
      const sideIndex = sideOf(side);
      const profile = profiles[sideIndex];
      const opponent = profiles[1 - sideIndex] as LabTeamProfile;
      const margin = side === 'home' ? marginHome : -marginHome;
      const inClosingWindow =
        context.period >= 4 ||
        (context.period === 3 &&
          context.secondsRemaining <= closingWindowSeconds(profile.identity) &&
          Math.abs(margin) <= 12);
      if (!inClosingWindow) continue;
      if (context.deadBall !== true) continue;
      if (profile.identity !== 'tanker' && Math.abs(margin) > 12 && context.period === 3) {
        continue;
      }
      const proposedStyle = chooseClosingStyle({
        identity: profile.identity,
        ownScheme: profile.scheme,
        opponentScheme: opponent.scheme,
        opponentPrep: opponent.prep,
        margin,
      });
      // Contenders react a little earlier than balanced teams; tankers still get weird reps.
      if (
        profile.identity === 'contender' &&
        context.period === 3 &&
        context.secondsRemaining > closingWindowSeconds(profile.identity) + 0.01
      ) {
        continue;
      }
      let style = proposedStyle;
      const priorStyle = lastClosingStyle[sideIndex];
      if (priorStyle !== null && priorStyle !== proposedStyle && profile.identity !== 'tanker') {
        const tripsSinceChange = currentTripOrdinal - lastClosingStyleTrip[sideIndex];
        const canChange =
          closingStyleChanges[sideIndex] < 2 && tripsSinceChange >= 5 && Math.abs(margin) >= 5;
        style = canChange ? proposedStyle : priorStyle;
      }
      if (style !== priorStyle) {
        if (priorStyle !== null) closingStyleChanges[sideIndex] += 1;
        lastClosingStyle[sideIndex] = style;
        lastClosingStyleTrip[sideIndex] = currentTripOrdinal;
      }
      const fouls = side === 'home' ? context.homeFouls : context.awayFouls;
      const five = eligibleClosingFive(side, style, fouls);
      if (five === null) continue;
      const previous = lastRequestedClosing[sideIndex];
      const same =
        previous !== null &&
        previous.length === five.length &&
        previous.every((id, index) => id === five[index]);
      if (same) continue;
      lastRequestedClosing[sideIndex] = five;
      if (side === 'home') decision.homeClosingFive = five;
      else decision.awayClosingFive = five;
      events.push({
        kind: 'closing-request',
        side,
        style,
        playerIds: five,
        period: context.period,
        secondsRemaining: context.secondsRemaining,
        homeScore: context.homePoints,
        awayScore: context.awayPoints,
        tripOrdinal: currentTripOrdinal,
        orderKey,
      });
    }

    if (isTripCall) {
      // --- Coach's challenge: late/close fouls first, then boundary calls ---
      const foulMaps: [Record<string, number>, Record<string, number>] = [
        context.homeFouls,
        context.awayFouls,
      ];
      const foulsChanged =
        foulMapChanged(foulMaps[0], lastFouls[0]) || foulMapChanged(foulMaps[1], lastFouls[1]);
      for (const side of ['home', 'away'] as const) {
        const sideIndex = sideOf(side);
        const profile = profiles[sideIndex];
        if (challengeUsed[sideIndex] || timeoutsRemaining[sideIndex] <= 0) continue;
        let best: {
          playerId: string;
          before: number;
          after: number;
          star: boolean;
          starFoulTrouble: boolean;
          lateClose: boolean;
          score: number;
        } | null = null;
        const rosterEntries = side === 'home' ? context.homeRoster : context.awayRoster;
        for (const entry of rosterEntries) {
          const before = lastFouls[sideIndex][entry.playerId] ?? 0;
          const after = foulMaps[sideIndex][entry.playerId] ?? 0;
          if (after <= before) continue;
          const isStar = profile.starPlayerIds.includes(entry.playerId);
          const lateClose =
            context.period >= 3 && context.secondsRemaining <= 300 && Math.abs(marginHome) <= 6;
          const starLate =
            isStar &&
            context.period >= 3 &&
            context.secondsRemaining <= 360 &&
            Math.abs(marginHome) <= 8;
          const starFoulTrouble = isStar && after >= 4;
          const score =
            (lateClose ? 4 : 0) +
            (starLate ? 3 : 0) +
            (starFoulTrouble ? 1 : 0) +
            (isStar ? 1 : 0) +
            (after >= 4 ? 1 : 0);
          if (best === null || score > best.score) {
            best = {
              playerId: entry.playerId,
              before,
              after,
              star: isStar,
              starFoulTrouble,
              lateClose: lateClose || starLate,
              score,
            };
          }
        }
        if (best === null || best.score < challengeThresholdFor(profile.identity)) continue;
        const probability = clamp(
          0.42 +
            (best.starFoulTrouble ? 0.1 : 0) +
            (best.lateClose ? 0.14 : 0) +
            (best.after >= 4 ? 0.06 : 0),
          0.25,
          0.75,
        );
        const won = challengeRng.chance(probability);
        challengeUsed[sideIndex] = true;
        if (!won && CHALLENGE_TIMEOUT_COST) {
          timeoutsRemaining[sideIndex] = Math.max(0, timeoutsRemaining[sideIndex] - 1);
        }
        const rosterEntry = rosterEntries.find((entry) => entry.playerId === best.playerId);
        const trigger: LabChallengeTrigger = best.lateClose
          ? 'late-close'
          : best.starFoulTrouble
            ? 'star-foul-trouble'
            : 'foul';
        events.push({
          kind: 'challenge',
          challengeType: 'foul',
          trigger,
          outOfBounds: false,
          side,
          period: context.period,
          secondsRemaining: context.secondsRemaining,
          homeScore: context.homePoints,
          awayScore: context.awayPoints,
          tripOrdinal: currentTripOrdinal,
          orderKey,
          playerId: best.playerId,
          playerName: rosterEntry?.displayName ?? best.playerId,
          isStar: best.star,
          foulCountBefore: best.before,
          foulCountAfter: best.after,
          starFoulTrouble: best.starFoulTrouble,
          lateClose: best.lateClose,
          successProbability: Math.round(probability * 1000) / 1000,
          won,
          timeoutsRemainingAfter: timeoutsRemaining[sideIndex],
        });
        if (side === 'home') {
          decision.homeChallenge = { playerId: best.playerId, upheld: won, kind: 'foul' };
        } else {
          decision.awayChallenge = { playerId: best.playerId, upheld: won, kind: 'foul' };
        }
      }

      // Boundary/out-of-bounds reviews only surface on clean dead-ball stops with no
      // points or fouls on the trip; keep them rarer early and louder late.
      const offenseSide = context.offenseSide;
      if (
        offenseSide !== undefined &&
        context.deadBall &&
        context.secondsRemaining > 0 &&
        tripPointsScored === 0 &&
        !foulsChanged
      ) {
        const side: LabSide = offenseSide === 0 ? 'home' : 'away';
        const sideIndex = sideOf(side);
        if (!challengeUsed[sideIndex] && timeoutsRemaining[sideIndex] > 0) {
          const lateClose =
            context.period >= 3 && context.secondsRemaining <= 300 && Math.abs(marginHome) <= 6;
          const rate = lateClose
            ? 0.06
            : context.period >= 3
              ? 0.009
              : context.period === 2
                ? 0.004
                : 0.0018;
          if (outOfBoundsRng.chance(rate)) {
            const probability = clamp(0.5 + (lateClose ? 0.08 : 0), 0.25, 0.75);
            const won = challengeRng.chance(probability);
            challengeUsed[sideIndex] = true;
            if (!won && CHALLENGE_TIMEOUT_COST) {
              timeoutsRemaining[sideIndex] = Math.max(0, timeoutsRemaining[sideIndex] - 1);
            }
            events.push({
              kind: 'challenge',
              challengeType: 'out-of-bounds',
              trigger: 'out-of-bounds',
              outOfBounds: true,
              side,
              period: context.period,
              secondsRemaining: context.secondsRemaining,
              homeScore: context.homePoints,
              awayScore: context.awayPoints,
              tripOrdinal: currentTripOrdinal,
              orderKey,
              playerId: '',
              playerName: 'Out-of-bounds call',
              isStar: false,
              foulCountBefore: 0,
              foulCountAfter: 0,
              starFoulTrouble: false,
              lateClose,
              successProbability: Math.round(probability * 1000) / 1000,
              won,
              timeoutsRemainingAfter: timeoutsRemaining[sideIndex],
            });
            if (side === 'home') {
              decision.homeChallenge = { upheld: won, kind: 'out-of-bounds' };
            } else {
              decision.awayChallenge = { upheld: won, kind: 'out-of-bounds' };
            }
          }
        }
      }

      // --- Momentum timeout: call when the opponent just authored a run ---
      if (recentTrips.length >= 4 && context.deadBall === true) {
        for (const side of ['home', 'away'] as const) {
          const sideIndex = sideOf(side);
          const profile = profiles[sideIndex];
          if (timeoutsRemaining[sideIndex] <= 0) continue;
          if (tripCalls - lastTimeoutTrip < TIMEOUT_COOLDOWN_TRIPS) continue;
          let own = 0;
          let opp = 0;
          for (const trip of recentTrips) {
            own += side === 'home' ? trip.homeDelta : trip.awayDelta;
            opp += side === 'home' ? trip.awayDelta : trip.homeDelta;
          }
          const margin = own - opp;
          const threshold = runThresholdFor(profile.identity);
          if (opp < threshold.against || margin > threshold.margin) continue;
          timeoutsRemaining[sideIndex] = Math.max(0, timeoutsRemaining[sideIndex] - 1);
          lastTimeoutTrip = tripCalls;
          events.push({
            kind: 'timeout',
            side,
            period: context.period,
            secondsRemaining: context.secondsRemaining,
            homeScore: context.homePoints,
            awayScore: context.awayPoints,
            tripOrdinal: currentTripOrdinal,
            orderKey,
            windowPointsFor: own,
            windowPointsAgainst: opp,
            windowMargin: margin,
            timeoutsRemainingAfter: timeoutsRemaining[sideIndex],
          });
          if (side === 'home') decision.homeTimeout = true;
          else decision.awayTimeout = true;
        }
      }
    }

    lastGlobalSeconds = context.globalSeconds;
    lastPoints = currentPoints;
    lastFouls = [{ ...context.homeFouls }, { ...context.awayFouls }];
    if (isFirstCall) {
      // Initialize without recording a trip; nothing else to do.
      return Object.keys(decision).length > 0 ? decision : undefined;
    }
    return Object.keys(decision).length > 0 ? decision : undefined;
  };

  return {
    coach,
    events,
    get timeoutsRemaining() {
      return [timeoutsRemaining[0], timeoutsRemaining[1]] as const;
    },
    get challengeUsed() {
      return [challengeUsed[0], challengeUsed[1]] as const;
    },
  };
}

export function closingStyleFromRequests(
  events: readonly LabCoachEvent[],
  side: LabSide,
  period: number,
  clockSeconds: number,
): LabClosingStyle | null {
  const requests = events
    .filter(
      (event): event is LabClosingRequestEvent =>
        event.kind === 'closing-request' && event.side === side,
    )
    .filter(
      (event) =>
        event.period < period ||
        (event.period === period && event.secondsRemaining >= clockSeconds - 1e-6),
    );
  if (requests.length === 0) return null;
  // Latest chronological request (highest period, then lowest remaining clock).
  const latest = [...requests].sort(
    (a, b) => a.period - b.period || b.secondsRemaining - a.secondsRemaining,
  )[0];
  return latest?.style ?? null;
}
