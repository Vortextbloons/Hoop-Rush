export interface PossessionLayoutField {
  readonly name: string;
  readonly count?: number;
}

export interface PossessionLayoutBlock {
  readonly doubles: number;
  readonly fields: readonly PossessionLayoutField[];
}

export const POSSESSION_TRIP_LAYOUT = {
  capacities: {
    inputDoubles: 131_072,
    outputDoubles: 2_048,
    hookDoubles: 64,
    statFields: 40,
    maxUnits: 11,
    maxPlayersPerSide: 10,
  },
  staticHeader: {
    doubles: 32,
    fields: [
      { name: 'version' },
      { name: 'dynamicOffset' },
      { name: 'meanTripSeconds' },
      { name: 'eraPossEstimate' },
      { name: 'passingAnchorFactor' },
      { name: 'minimumStartSeconds' },
      { name: 'minimumTripSeconds' },
      { name: 'shotClockSeconds' },
      { name: 'inboundConsumption' },
      { name: 'continuationConsumption' },
      { name: 'nonShootingFoulProbability' },
      { name: 'offensiveFoulShare' },
      { name: 'foulTroubleStart' },
      { name: 'foulAvoidancePerFoulSquared' },
      { name: 'foulAvoidanceFloor' },
      { name: 'bonusFoulsRegulation' },
      { name: 'bonusFoulsOvertime' },
      { name: 'fouledShotMakeScale' },
      { name: 'hasHavoc' },
      { name: 'hasEffects' },
      { name: 'hasApron' },
      { name: 'offensiveReboundRate' },
      { name: 'offensiveReboundScale' },
      { name: 'offensiveReboundRange' },
      { name: 'offensiveReboundRimBonus' },
      { name: 'offensiveReboundPerimeterPenalty' },
      { name: 'disqualificationLimit' },
      { name: 'homeCount' },
      { name: 'awayCount' },
      { name: 'homeStruckFlag' },
      { name: 'awayStruckFlag' },
      { name: 'internalRngFlag' },
    ],
  },
  dynamicHeader: {
    doubles: 13,
    fields: [
      { name: 'offense' },
      { name: 'secondsRemaining' },
      { name: 'periodIndex' },
      { name: 'periodFouls', count: 2 },
      { name: 'possessionStartIndex' },
      { name: 'shotClock' },
      { name: 'forcedActor', count: 2 },
      { name: 'passInterceptionChance', count: 2 },
      { name: 'rngState' },
      { name: 'scoreMargin' },
    ],
  },
  outputHeader: {
    doubles: 16,
    fields: [
      { name: 'ended' },
      { name: 'periodEnded' },
      { name: 'secondsRemaining' },
      { name: 'periodFouls', count: 2 },
      { name: 'possessionStartIndex' },
      { name: 'shotClock' },
      { name: 'handlerValid' },
      { name: 'handler' },
      { name: 'shooterValid' },
      { name: 'shooter' },
      { name: 'defenderValid' },
      { name: 'defender' },
      { name: 'tripRebounds', count: 2 },
      { name: 'rngState' },
    ],
  },
  statBlock: {
    fields: [
      { name: 'points' },
      { name: 'fieldGoalMakes' },
      { name: 'fieldGoalAttempts' },
      { name: 'threeMakes' },
      { name: 'threeAttempts' },
      { name: 'freeThrowMakes' },
      { name: 'freeThrowAttempts' },
      { name: 'offensiveRebounds' },
      { name: 'defensiveRebounds' },
      { name: 'assists' },
      { name: 'steals' },
      { name: 'blocks' },
      { name: 'turnovers' },
      { name: 'fouls' },
      { name: 'teamRebounds' },
      { name: 'possessions' },
      { name: 'freeThrowTrips' },
      { name: 'reboundOpportunities' },
      { name: 'assistedFieldGoals' },
      { name: 'unassistedFieldGoals' },
      { name: 'assistOpportunities' },
      { name: 'offensiveReboundChances' },
      { name: 'defensiveReboundChances' },
      { name: 'contestedShots' },
      { name: 'shotClockViolations' },
      { name: 'zoneAttempts', count: 5 },
      { name: 'zoneMakes', count: 5 },
      { name: 'reserved', count: 5 },
    ],
  },
  hookShotPlan: {
    doubles: 28,
    fields: [
      { name: 'defenderSlot' },
      { name: 'contestScale' },
      { name: 'contestPointDelta' },
      { name: 'makePointDelta' },
      { name: 'blockPointDelta' },
      { name: 'shotKind' },
      { name: 'putback' },
      { name: 'reserved' },
      { name: 'reachContestPointDelta', count: 10 },
      { name: 'reachBlockPointDelta', count: 10 },
    ],
  },
  hookFoul: {
    doubles: 8,
    fields: [
      { name: 'freeThrowsAwarded' },
      { name: 'bonusAttempts' },
      { name: 'technicalFreeThrows' },
      { name: 'technicalForDefense' },
      { name: 'doubleOrNothingFreeThrows' },
      { name: 'reserved', count: 3 },
    ],
  },
} as const satisfies {
  capacities: Record<string, number>;
  staticHeader: PossessionLayoutBlock;
  dynamicHeader: PossessionLayoutBlock;
  outputHeader: PossessionLayoutBlock;
  statBlock: { fields: readonly PossessionLayoutField[] };
  hookShotPlan: PossessionLayoutBlock;
  hookFoul: PossessionLayoutBlock;
};

export interface BattleScoringSourceLayout {
  readonly name: string;
  readonly mutationId: string;
  readonly owner: 'shooter' | 'reverse' | 'double';
  readonly allOwners?: boolean;
}

export const BATTLE_WIRE_LAYOUT = {
  capacities: {
    maxParticipants: 40,
    mutationCount: 46,
    ratingCount: 18,
    tendencyCount: 23,
    channelCount: 9,
    scratchDoubles: 65_536,
    maxRollups: 40,
    maxHighlights: 16,
    scoringMaxAddends: 8,
    scoringMaxMultipliers: 4,
    scoringMaxOwners: 5,
    scoringMaxContributions: 8,
    magic: 7,
    version: 1,
  },
  outputHeader: {
    doubles: 16,
    fields: [
      { name: 'teamCount' },
      { name: 'participantCount' },
      { name: 'rollupCount' },
      { name: 'highlightCount' },
      { name: 'eventCount' },
      { name: 'scoringCount' },
      { name: 'period' },
      { name: 'teamRecordFields' },
      { name: 'participantRecordFields' },
      { name: 'rollupFields' },
      { name: 'highlightFields' },
      { name: 'reserved', count: 5 },
    ],
  },
  event: {
    doubles: 25,
    fields: [
      { name: 'kind' },
      { name: 'sequence' },
      { name: 'gameNumber' },
      { name: 'period' },
      { name: 'clockSeconds' },
      { name: 'payload0' },
      { name: 'payload1' },
      { name: 'payload2' },
      { name: 'payload3' },
      { name: 'payload4' },
      { name: 'payload5' },
      { name: 'possessionId' },
      { name: 'reserved', count: 13 },
    ],
  },
  scoring: {
    doubles: 44,
    fields: [
      { name: 'sequence' },
      { name: 'gameNumber' },
      { name: 'period' },
      { name: 'clockSeconds' },
      { name: 'possessionId' },
      { name: 'side' },
      { name: 'kind' },
      { name: 'actorIndex' },
      { name: 'beneficiaryIndex' },
      { name: 'nominalPoints' },
      { name: 'points' },
      { name: 'originalEventSequence' },
      { name: 'addendCount' },
      { name: 'multiplierCount' },
      { name: 'ownerCount' },
      { name: 'owners', count: 5 },
      { name: 'addends', count: 16 },
      { name: 'multipliers', count: 8 },
    ],
  },
  participantRecord: {
    doubles: 50,
    fields: [
      { name: 'participantIndex' },
      { name: 'kind' },
      { name: 'slotIndex' },
      { name: 'ownerIndex' },
      { name: 'activeSeconds' },
      { name: 'chargedFouls' },
      { name: 'started' },
      { name: 'replaced' },
      { name: 'cloneExited' },
      { name: 'points' },
      { name: 'stats', count: 40 },
    ],
  },
  teamRecord: {
    doubles: 44,
    fields: [
      { name: 'side' },
      { name: 'points' },
      { name: 'stats', count: 40 },
      { name: 'teamBonusPoints' },
      { name: 'courtSeconds' },
    ],
  },
  rollupRecord: {
    doubles: 15,
    fields: [
      { name: 'ownerIndex' },
      { name: 'mutationIndex' },
      { name: 'side' },
      { name: 'counters', count: 9 },
      { name: 'swapSeconds' },
      { name: 'capSeconds' },
      { name: 'activeSeconds' },
    ],
  },
  rollupCounters: {
    doubles: 9,
    fields: [
      { name: 'triggers' },
      { name: 'pointsDelta' },
      { name: 'freeThrows' },
      { name: 'turnoversCancelled' },
      { name: 'extraEarned' },
      { name: 'extraUsed' },
      { name: 'extraExpired' },
      { name: 'swapPoints' },
      { name: 'ratingChanges' },
    ],
  },
  highlightRecord: {
    doubles: 6,
    fields: [
      { name: 'kind' },
      { name: 'period' },
      { name: 'clockSeconds' },
      { name: 'participantIndex' },
      { name: 'mutationIndex' },
      { name: 'pointsDelta' },
    ],
  },
  participantSpec: {
    doubles: 52,
    fields: [
      { name: 'participantIndex' },
      { name: 'height' },
      { name: 'weight' },
      { name: 'wingspan' },
      { name: 'reach' },
      { name: 'baselineHeight' },
      { name: 'ratings', count: 18 },
      { name: 'tendencies', count: 23 },
      { name: 'evidenceMask' },
      { name: 'slotIndex' },
      { name: 'reboundScale' },
      { name: 'reachUnits' },
      { name: 'sourceOverall' },
    ],
  },
  events: [
    'period-start',
    'period-end',
    'possession-start',
    'shot-attempt',
    'free-throw-attempt',
    'rebound',
    'assist',
    'steal',
    'block',
    'turnover',
    'turnover-cancelled',
    'foul',
    'substitution',
    'shot-clock-violation',
    'extra-possession',
    'clone',
    'time-lord',
    'body-snatcher',
    'great-equalizer',
    'four-point-dunk',
    'golden-assist',
    'heat-check',
    'putback',
    'and-one-bonus',
    'double-or-nothing-foul',
    'possession-refund',
    'rebound-loop',
    'bounty',
    'foul-relief',
    'roulette',
    'buzzer-bandit',
    'charity-casino',
    'fusion-dance',
    'darwinism',
    'cold-blooded',
    'triple-threat',
    'oops-all-centers',
    'hostile-takeover',
    'game-end',
  ],
  scoringKinds: ['field-goal', 'free-throw', 'adjustment', 'bonus'],
  highlightKinds: ['mutation', 'foul-out', 'negative-score'],
  participantKinds: ['starter', 'replacement', 'clone'],
  scoringSources: [
    { name: 'roulette', mutationId: 'basketball-roulette', owner: 'shooter' },
    { name: 'four-point-dunk', mutationId: 'four-point-dunk', owner: 'shooter' },
    {
      name: 'reverse-basketball',
      mutationId: 'reverse-basketball',
      owner: 'reverse',
      allOwners: true,
    },
    { name: 'golden-assist', mutationId: 'golden-assist', owner: 'double' },
    {
      name: 'double-or-nothing',
      mutationId: 'double-or-nothing',
      owner: 'double',
      allOwners: true,
    },
    { name: 'heat-check', mutationId: 'heat-check', owner: 'shooter' },
    { name: 'second-chance-jackpot', mutationId: 'second-chance-jackpot', owner: 'shooter' },
    { name: 'the-bounty', mutationId: 'the-bounty', owner: 'shooter' },
    { name: 'buzzer-bandit', mutationId: 'buzzer-bandit', owner: 'shooter' },
    { name: 'charity-casino', mutationId: 'charity-casino', owner: 'double' },
    { name: 'cold-blooded', mutationId: 'cold-blooded', owner: 'shooter' },
    { name: 'triple-threat', mutationId: 'triple-threat', owner: 'shooter' },
  ],
} as const satisfies {
  capacities: Record<string, number>;
  outputHeader: PossessionLayoutBlock;
  event: PossessionLayoutBlock;
  scoring: PossessionLayoutBlock;
  participantRecord: PossessionLayoutBlock;
  teamRecord: PossessionLayoutBlock;
  rollupRecord: PossessionLayoutBlock;
  rollupCounters: PossessionLayoutBlock;
  highlightRecord: PossessionLayoutBlock;
  participantSpec: PossessionLayoutBlock;
  events: readonly string[];
  scoringKinds: readonly string[];
  highlightKinds: readonly string[];
  participantKinds: readonly string[];
  scoringSources: readonly BattleScoringSourceLayout[];
};
