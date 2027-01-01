import { teamNameOf } from './systems/util.ts';
import { UNIVERSE_MAX_ROSTER_SIZE } from '@hoop-rush/data-contracts';
import type {
  FranchiseId,
  UniverseOffseasonFreeAgent,
  UniverseOffseasonState,
  UniverseRolePromise,
  UniverseState,
  OffseasonContractOffer,
  OffseasonWave,
  TradeGmPersonality,
  TradePlayer,
} from '@hoop-rush/data-contracts';
import { fnv1a32 } from '../sim/rng.ts';
import {
  CONTENT_BIRD_INCUMBENT_POLICY,
  ROLE_PROMISE_TEMPLATES,
  projectRoleForPlayer,
  roundToHundredThousands,
} from '../offseason/index.ts';
import type { FreeAgentOfferCandidate, FreeAgentPitch, ProjectedRole } from '../offseason/index.ts';
import { generateOfferFromTeam } from '../offseason/market.ts';
import { universeOffseasonSessionSeed } from './seeds.ts';
import { universeHardCapViolationMessage } from './hard-cap.ts';
import { universeAutomationSettingsOf } from './automation-settings.ts';
import { clamp } from './util.ts';
import {
  _freeAgentPlayerOf,
  _payscaleForTeam,
  _rosterRolePlayers,
  _standardSlotCountFor,
  _standingsRecord,
  _toTradePlayer,
} from './offseason-session-support.ts';

export function _generateOfferForTeam(input: {
  state: UniverseState;
  session: UniverseOffseasonState;
  fa: UniverseOffseasonFreeAgent;
  wave: OffseasonWave;
  teamId: string;
  personality: TradeGmPersonality;
}): OffseasonContractOffer | null {
  const { state, session, fa, wave, teamId, personality } = input;
  const { roster, payrollDollars, capSheet, usedTools } = _payscaleForTeam(state, session, teamId);
  const record = _standingsRecord(state, teamId);
  const signedIds = new Set(session.signings.map((signing) => signing.playerId));
  // Delegated (staff) bids on primary targets compete at market: floor the
  // salary multiplier at 95-100% of expected salary for starters/stars so
  // the staff GM doesn't get shut out of every Wave 1-2 negotiation with
  // bargain bids. Depth waves keep the bargain hunt, and CPU teams are
  // untouched. Staff aggressiveness shifts the floor ±3 points
  // (conservative = bargain hunter, aggressive = pay to get your guy).
  const isDelegatedUserBid = teamId === String(state.userTeamId) && wave !== 'wave-3-roster-fill';
  const salaryMultiplierFloor = isDelegatedUserBid
    ? (() => {
        const overall = fa.player.summaryRatings.overallRating;
        const base = overall >= 82 ? 1.0 : overall >= 78 ? 0.97 : 0.95;
        const aggressiveness = universeAutomationSettingsOf(state).aggressiveness;
        const shift = aggressiveness === 'conservative' ? -0.03 : aggressiveness === 'aggressive' ? 0.03 : 0;
        return Math.max(0.9, Math.min(1.05, base + shift));
      })()
    : undefined;
  return generateOfferFromTeam({
    fa: {
      player: _toTradePlayer(_freeAgentPlayerOf(fa)),
      incumbentTeamId: fa.incumbentTeamId,
      incumbentTeamName: fa.incumbentTeamName,
      birdRights: fa.birdRights,
      motivation: fa.motivation,
      wave: fa.wave,
      expectedSalaryDollars: fa.expectedSalaryDollars,
      franchisePatience: fa.franchisePatience,
    },
    team: {
      teamId: teamId as FranchiseId,
      displayName: teamNameOf(state, teamId),
      wins: record.wins,
      losses: record.losses,
      personality,
      roster: roster.map(_toTradePlayer),
      seasonYear: state.seasonYear,
      baseSeasonYear: state.header.startedSeasonYear,
      payrollDollars,
      birdRightsCapHoldDollars: 0,
      birdRightsCapHoldByPlayer: new Map(),
      lockedTier: capSheet.tier,
      usedTools: new Set(usedTools),
      birdRightsFreeAgentIds: session.freeAgents
        .filter((entry) => entry.incumbentTeamId === teamId && entry.birdRights && !signedIds.has(entry.player.playerId))
        .map((entry) => entry.player.playerId),
      capSheet,
    },
    wave,
    seasonYear: state.seasonYear,
    baseSeasonYear: state.header.startedSeasonYear,
    rosterMaxSize: UNIVERSE_MAX_ROSTER_SIZE,
    rosterSize: _standardSlotCountFor(state, teamId),
    seed: universeOffseasonSessionSeed(state.runSeed, state.seasonYear, `bid:${wave}:${teamId}:${fa.player.playerId}`),
    birdIncumbentPolicy: CONTENT_BIRD_INCUMBENT_POLICY,
    chaosInterestChance: 0.82,
    needThreshold: 0.18,
    ...(fa.player.contract.rookieScalePick === undefined ? {} : { rookieScalePick: fa.player.contract.rookieScalePick }),
    rookieScaleDollars: ({ wave: offerWave, toolMaxSalaryDollars, targetSalaryDollars }) =>
      offerWave === 'wave-3-roster-fill'
        ? Math.min(toolMaxSalaryDollars, Math.round(fa.expectedSalaryDollars * 0.55))
        : Math.min(toolMaxSalaryDollars, roundToHundredThousands(targetSalaryDollars)),
    postLegalityCheck: (offer) => universeHardCapViolationMessage(state, teamId, payrollDollars + offer.firstYearSalaryDollars) === null,
    ...(salaryMultiplierFloor === undefined ? {} : { salaryMultiplierFloor }),
  });
}

export function _tradePlayerFromEntry(entry: UniverseOffseasonFreeAgent): TradePlayer {
  return _toTradePlayer(_freeAgentPlayerOf(entry));
}

interface TeamPitchScores {
  readonly contender: number;
  readonly loyalty: number;
  readonly development: number;
  readonly city: number;
}

/**
 * Development-staff quality a camp can hear about in the room (0-100):
 * the development coach weighted like the runtime growth multiplier
 * (see `staffDevelopmentMultiplier`), with the head coach's development
 * touch making up the rest. Neutral 50 when the staff snapshot is absent
 * (legacy saves, bare engine fixtures), so seeded paths without a staff
 * market are untouched.
 */
export function developmentStaffScoreForTeam(state: UniverseState, teamId: string): number {
  const staff = state.franchiseSystems?.staff?.teams.find((entry) => entry.teamId === teamId)?.staff;
  if (staff === undefined) return 50;
  const head = staff['head-coach']?.attributes.development ?? 50;
  const developmentCoach = staff['development-coach']?.attributes.development ?? 50;
  return Math.round(head * 0.3 + developmentCoach * 0.7);
}

/** Deterministic non-money pitch a club can make to one camp (0-100 each). */
export function _pitchScoresForTeam(state: UniverseState, fa: UniverseOffseasonFreeAgent, teamId: string): TeamPitchScores {
  const record = _standingsRecord(state, teamId);
  const contender = Math.round(Math.max(2, Math.min(98, ((record.wins - 18) / 44) * 100)));
  const loyalty = teamId === fa.incumbentTeamId ? (fa.franchisePatience >= 65 ? 88 : fa.franchisePatience >= 45 ? 62 : 38) : 12;
  const roster = state.players.filter((player) => player.teamId === teamId);
  const youngQuality = roster.filter((player) => player.age <= 25 && player.summaryRatings.overallRating >= 70).length;
  const youngShare = roster.length === 0 ? 0 : youngQuality / roster.length;
  const team = state.teams.find((entry) => entry.teamId === teamId);
  const personalityBoost = team?.gmPersonality === 'tank-commander' ? 12 : team?.gmPersonality === 'analytics-lab' ? 7 : 0;
  // Camps hear about the development staff, most keenly when the free
  // agent is young enough that his next leap is the whole decision.
  // Tightly capped so a great staff is a tie-breaker, not a paycut.
  const staffScore = developmentStaffScoreForTeam(state, teamId);
  const staffWeight = fa.player.age <= 24 ? 0.22 : fa.player.age <= 28 ? 0.14 : 0.07;
  const staffAdjustment = Math.round(clamp(staffScore - 50, -40, 45) * staffWeight);
  const development = Math.round(Math.max(8, Math.min(94, 34 + youngShare * 110 + personalityBoost + staffAdjustment)));
  const city = 35 + (fnv1a32(teamId) % 61);
  return { contender, loyalty, development, city };
}

export function _pitchForTeam(
  state: UniverseState,
  fa: UniverseOffseasonFreeAgent,
  teamId: string,
  role: ProjectedRole,
  promise?: UniverseRolePromise,
  providedScores?: TeamPitchScores,
): FreeAgentPitch {
  const scores = providedScores ?? _pitchScoresForTeam(state, fa, teamId);
  if (promise === undefined) {
    return { development: scores.development, city: scores.city };
  }
  const template = ROLE_PROMISE_TEMPLATES[promise.role];
  const promisedMinutes = promise.minutes ?? template.projectedMinutes;
  const gap = role.rotationRank - template.rotationRank;
  const credibility = gap <= 0 ? 1 : gap === 1 ? 0.85 : 0.65;
  return {
    role: promise.role,
    minutes: Math.max(4, Math.round(promisedMinutes * credibility)),
    development: scores.development,
    city: scores.city,
  };
}

export function _offerEvaluationCandidate(input: {
  state: UniverseState;
  fa: UniverseOffseasonFreeAgent;
  offer: OffseasonContractOffer;
  teamId: string;
  promise?: UniverseRolePromise;
}): FreeAgentOfferCandidate {
  const { state, fa, offer, teamId, promise } = input;
  const roster = state.players.filter((player) => player.teamId === teamId);
  const tradePlayer = _tradePlayerFromEntry(fa);
  const role: ProjectedRole = projectRoleForPlayer(
    { overall: offer.playerId === tradePlayer.playerId ? tradePlayer.overall : 70, positions: tradePlayer.positions },
    _rosterRolePlayers(roster),
  );
  const record = _standingsRecord(state, teamId);
  return {
    offer,
    team: {
      teamId,
      displayName: teamNameOf(state, teamId),
      wins: record.wins,
      role,
      pitch: _pitchForTeam(state, fa, teamId, role, promise),
    },
  };
}
