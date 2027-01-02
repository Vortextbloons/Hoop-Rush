import type { Position, ShotZone } from '@hoop-rush/data-contracts';
import type { ActionType } from './usage.ts';

export interface PositionResponsibilityModifiers {
  initiation: number;
  pnrHandler: number;
  rollMan: number;
  postUp: number;
  rebounding: number;
  rimProtection: number;
}

export const ENGINE_VERSION = 'm3-engine-v32';

export const ENGINE_CONSTANTS = {
  version: ENGINE_VERSION,
  offensiveAllocation: {
    minimumDemand: 0.5,
    evidenceMinutes: 1000,
    neutralAttemptsPer36: 12,
    fallbackShotWeight: 0.65,
    finishingDemandExponent: 1.25,
    creationPassingExponent: 0.75,
  },

  // Skill-curve volume tuner: efficiency falls when a player's projected
  // usage in this lineup exceeds the role his efficiency was established at
  // (his historical attempts/36 baseline). Research anchors (Witus 2008
  // lineup study via Paine; APBRmetrics regression; Oliver skill curves)
  // put the causal cost near 0.3-0.9 TS points per excess usage point;
  // 0.5 is the conservative middle. Excess-only, with a deadband, so
  // players at their established role are untouched.
  volumeEfficiency: { tsPointsPerUsagePoint: 0.5, deadbandUsagePoints: 3, maxTsPoints: 9 },
  // Extreme-workload tier (league interaction pass): beyond a 40% share of
  // team field-goal attempts, costs rise again. The direct make-probability
  // tier is deliberately small — most of the intended difficulty lands in
  // the interaction tables instead (rim deterrence and creation bonuses
  // degrade with projected share in interactions.ts), so defenses visibly
  // respond with worse shots rather than the same shots simply missing
  // more. 40% of FGA is forgiving: it sits above the highest recorded
  // season usage rates (~41.7% of plays including free throws and
  // turnovers, Basketball-Reference), so only true hero-ball lineups pay.
  // Creator modulation (offense.ts) keeps genuinely elite creators
  // distinct from merely good ones across the whole creation range.
  extremeVolume: { thresholdSharePct: 40, tsPointsPerExcessPoint: 0.22, maxTsPoints: 4 },
  // Static offensive role awareness (league interaction pass): established
  // poor shooters — measured against their own shot diet (expected points
  // per attempt over their zone mix, plus historical eFG%), never a raw
  // rating average, so a 92-rated three-point specialist or a rim-running
  // lob threat is not misread as inefficient — defer finishing weight when
  // the lineup has credible creators to absorb the shots. Cuts land mostly
  // on self-created attempts (assistedCutShare preserves assisted looks).
  // Ratings/anchors only (never current-season results), bounded, and
  // fully inactive below lineupPivot on the top-two creation average.
  roleDiscipline: {
    maxDemandCut: 0.28,
    assistedCutShare: 0.35,
    dietPpsRange: 0.3,
    creatorPivot: 0.72,
    creatorRange: 0.24,
    lineupPivot: 0.62,
    lineupRange: 0.2,
    anchorEfgRange: 0.06,
    ratingsOnlyEvidence: 0.7,
  },

  zoneBaseMake: { rim: 0.62, shortMid: 0.46, longMid: 0.44, cornerThree: 0.43, aboveBreakThree: 0.4 } as const satisfies Record<
    ShotZone,
    number
  >,
  zoneMakeFloor: { rim: 0.24, shortMid: 0.2, longMid: 0.18, cornerThree: 0.15, aboveBreakThree: 0.12 } as const satisfies Record<
    ShotZone,
    number
  >,
  skillRange: 0.095,
  contestMax: 0.1,
  contestMin: -0.05,
  contestRatioPivot: 66,
  contestRatioRange: 28,
  eraEfficiencyWeight: 0.35,
  shotQuality: {
    isolation: { rim: 0, shortMid: -0.005, longMid: -0.01, cornerThree: 0, aboveBreakThree: 0 },
    pickAndRoll: { rim: 0.01, shortMid: 0, longMid: 0, cornerThree: 0, aboveBreakThree: 0 },
    pickAndRollRoll: { rim: 0.02, shortMid: 0, longMid: 0, cornerThree: 0, aboveBreakThree: 0 },
    postUp: { rim: -0.005, shortMid: -0.005, longMid: 0, cornerThree: 0, aboveBreakThree: 0 },
    spotUp: { rim: 0, shortMid: 0, longMid: 0, cornerThree: 0, aboveBreakThree: 0 },
    cut: { rim: 0.03, shortMid: 0, longMid: 0, cornerThree: 0, aboveBreakThree: 0 },
    transition: { rim: 0.03, shortMid: 0.02, longMid: 0, cornerThree: 0, aboveBreakThree: 0 },
  } as const satisfies Record<ActionType, Record<ShotZone, number>>,
  spacingBonusScale: 0.06,

  threePointRateWeight: 0.35,
  eraZoneMixBlend: 0.55,
  observedThreePointBlend: 0.7,
  anchoredThreePointSkillRange: 0.075,
  threePointCalibrationOffset: -0.012,
  threePointEvidenceMinimum: 0.02,
  threePointLowVolumeThreshold: 0.06,
  threePointLowVolumeCap: 0.08,
  threePointLowVolumeEraPull: 0.05,
  threePointEraPull: 0.3,

  twoPointAnchorMin: 0.82,
  twoPointAnchorMax: 1.32,
  twoPointAnchorSkillScale: 0.3,
  transitionStartMultiplier: {
    neutral: 1,
    madeBasket: 0.45,
    deadBall: 0.35,
    liveTurnover: 2.15,
    defensiveRebound: 1.55,
    offensiveRebound: 0.2,
  } as const,

  turnoverObservedBlend: 0.62,
  turnoverNeutralPressure: 0.63,
  turnoverNeutralHandling: 0.3,
  turnoverNeutralPassing: 0.15,
  turnoverPressureWeight: 0.12,
  turnoverHandlingWeight: 0.03,
  turnoverPassingWeight: 0.02,
  turnoverMin: 0.03,
  turnoverMax: 0.3,

  stealNeutralAbility: 61,
  blockRimMax: 0.24,
  blockMidMax: 0.12,
  blockThreeMax: 0.04,
  blockDriveBonus: 0.03,
  blockAnchorFloorPer48: 0.8,
  blockAnchorScale: 0.04,
  blockAnchorMax: 0.1,

  shootingFoulScale: 1.75,
  assistCreditScale: 1.1,
  fouledShotMakeScale: 0.95,
  observedFoulDrawBlend: 0.7,
  offensiveFoulShare: 0.32,
  foulTroubleStart: 2,
  foulAvoidancePerFoulSquared: 0.18,
  foulAvoidanceFloor: 0.1,
  freeThrowAnchorRating: 75,
  bonusFoulsRegulation: 5,
  bonusFoulsOvertime: 2,
  observedFreeThrowBlend: 0.72,
  freeThrowCalibrationOffset: -0.001,

  offensiveReboundScale: 0.055,
  offensiveReboundRange: 50,
  offensiveReboundRimBonus: 0.045,
  offensiveReboundPerimeterPenalty: 0.04,
  reboundEvidenceMinutes: 1800,
  reboundEvidenceMaxWeight: 0.7,
  reboundEvidenceReferencePer36: 6,
  reboundEvidenceMaxRateRatio: 3,

  shotClockSeconds: 24,
  minimumTripSeconds: 1,
  minimumStartSeconds: 0.5,
  inboundConsumption: 2,
  continuationConsumption: 3,
  estimateToTripsFactor: 0.93,

  positionResponsibility: {
    PG: { initiation: 1.04, pnrHandler: 1.1, rollMan: 0.94, postUp: 0.94, rebounding: 0.96, rimProtection: 0.9 },
    SG: { initiation: 1.02, pnrHandler: 1.05, rollMan: 0.94, postUp: 0.94, rebounding: 0.975, rimProtection: 0.9 },
    SF: { initiation: 1.01, pnrHandler: 1.02, rollMan: 1, postUp: 1.04, rebounding: 1, rimProtection: 0.9 },
    PF: { initiation: 1.01, pnrHandler: 1.02, rollMan: 1, postUp: 1.04, rebounding: 1.02, rimProtection: 1.04 },
    C: { initiation: 0.96, pnrHandler: 0.92, rollMan: 1.08, postUp: 1.08, rebounding: 1.05, rimProtection: 1.1 },
  } as const satisfies Record<Position, PositionResponsibilityModifiers>,
  // Basketball interaction pass (league-scoped): possession advantage,
  // off-ball gravity, action-specific turnovers, rim deterrence, baseline
  // block compensation, rebound/pace matchup terms, defensive adaptation.
  // Enabled per-prep via TeamPrepOptions.interactionPass; battle modes omit
  // it and receive neutral (zero) interaction tables.
  interaction: {
    passedCreationScale: 0.085,
    selfCreationScale: 0.05,
    passedCreationMax: 0.055,
    selfCreationMax: 0.035,
    creationFloor: -0.015,
    pressureNeutral: 0.68,
    pressureWeight: 0.35,
    actionRiskShare: 0.35,
    rimDeterrenceMax: 0.22,
    rimDeterrencePivot: 79,
    rimDeterrenceRange: 40,
    // Rim-protector availability: a rim-bound defender occupied by a stretch
    // shooter is pulled away from help; mobile defenders recover more.
    stretchPullThreshold: 0.2,
    stretchPullRange: 0.65,
    stretchMobilityRecovery: 0.45,
    rimAvailabilityMin: 0.55,
    // Defensive positioning cost: a pulled-away defender is worse positioned
    // to box out and secure the defensive rebound.
    reboundAvailabilityScale: 0.12,
    // Per-defender rim involvement for rebounding commitment and fouls.
    // Relative to the same rating scale as rim deterrence, pivoted near an
    // average defender so only genuine rim protectors pay the tradeoff.
    defenderRimPivot: 72,
    defenderRimRange: 30,
    rimFoulScale: 0.35,
    closeoutFoulScale: 0.25,
    reboundExtraScale: 0.04,
    assistedVolumePenaltyShare: 0.7,
    // League-mean recalibration: interaction effects (deterrence selection,
    // assisted-shot discount, risk selection, plus the new interior-gravity
    // and foul-trouble differentials) lift raw FG% several points; this
    // uniform make-probability offset restores the league mean while
    // preserving differential effects. League-scoped like the rest of the
    // pass. Negative since the team-rhythm defensive response (kernel) taxes
    // offenses coming off made baskets; the offset buys the mean back so
    // only the run-damping differential remains.
    leagueMakeOffset: -0.0805,
    // Extra rim-only offset: deterrence selection + baseline-block division
    // lift rim% more than other zones.
    leagueRimMakeOffsetExtra: 0.024,
    paceFactorMin: 0.93,
    paceFactorMax: 1.09,
    // Scales defensive adaptation in the kernel: per-shooter run-off is
    // capped at 2.25x and per-shooter contest heat at 3.25x, while the team
    // rhythm response (recent team makes raise coverage for everyone) uses
    // the full strength.
    adaptationStrength: 5.35,
    // Workload response: projected share above 40% of team FGA degrades the
    // shooter's diet through the interaction tables themselves — creation
    // advantage falls (more contested self-creation) and rim deterrence
    // scales up (help loads on the repeated driver, redirecting attempts).
    // Ramps 40%->65% share, modulated by creator quality (offense.ts).
    workloadCreationPenalty: 0.16,
    workloadDeterrenceScale: 0.8,
    // Paint/lob gravity: a dominant post/roll finisher collapses help and
    // creates cleaner perimeter looks for teammates. Anchored to Shaq
    // 2000-01 on/off (Lakers ORtg 112.4 on vs 98.0 off, +14.4; team eFG
    // +9.1pp, Basketball-Reference) but bounded as a differential so it
    // cannot become a league-wide shooting bump. Pivot 1.7 targets only
    // genuine post/lob hubs (~top 15% of interior threats).
    interiorGravityPivot: 1.7,
    interiorGravityRange: 2.2,
    interiorGravityMax: 0.035,
    interiorGravitySecondWeight: 0.25,
    // Secondary creation: a second high-IQ creator produces 4-on-3 layups
    // and extra-pass threes next to a primary star. Signed around the
    // lineup second-best creator median (~0.66) so average lineups cancel
    // and only matchup fit moves; bounded +/-1.6pp on threes.
    secondaryCreationPivot: 0.66,
    secondaryCreationRange: 0.12,
    secondaryCreationScale: 0.016,
    // Weak-link hunting: offenses attack a defender far worse than his own
    // team's zone mean. IT 2016-17 anchor: Boston was ~9 pts/100 worse
    // defensively with Thomas on (99.7 off vs ~108.6 on). Only defenders
    // >~9.8 rating points below the team mean are boosted, bounded to
    // 0.95-1.35x mean contest weight, so balanced teams are unchanged.
    weakLinkGapThreshold: 0.28,
    weakLinkGapRange: 0.45,
    weakLinkMinShare: 0.95,
    weakLinkMaxShare: 1.35,
  },

  positionResponsibilityBound: 0.12,
  positionMatchBonus: 1.35,
  perimeterMatchBonus: 2.5,
} as const;
