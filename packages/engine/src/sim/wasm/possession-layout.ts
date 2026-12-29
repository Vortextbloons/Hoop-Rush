// Declarative field layout for the possession-trip and battle Wasm ABIs.
//
// This is the single hand-written description of the flat double buffers
// shared by `possession.rs` (`run_trip` and the battle kernel) and
// `possession-wasm.ts` / `battle-wasm.ts`. It lives in the engine package,
// beside the generated artifacts it produces, because `scripts/sim-wasm/`
// tooling has no package boundary back into engine sources and the wasm
// bindings already live under `sim/wasm/` following the
// `possession-wasm.gen.ts` pattern.
//
// It describes OFFSETS AND IDENTIFIERS ONLY: capacities, field order,
// counts, strides, event/scoring kind ids, participant kinds, and the
// scoring-source wire order with its mutation/owner mapping. Encoding order
// of the variable-length team tables after the static header, the sequential
// battle-init stream, RNG interaction, domain reconstruction (recorder and
// tape decoding), memory and snapshot handling, and hook interpretation
// deliberately stay hand-written in `possession-wasm.ts` /
// `possession-tables.ts` / `battle-wasm.ts` / `possession.rs`.
//
// Regenerate the TS constants and the Rust const block with:
//   bun scripts/sim-wasm/generate-possession-layout.ts
// (add --check to verify the generated files are current without writing).

export interface PossessionLayoutField {
  /** camelCase field name; a count > 1 field occupies consecutive doubles. */
  readonly name: string;
  readonly count?: number;
}

export interface PossessionLayoutBlock {
  /** Total doubles occupied by the block (the sum of field counts). */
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
  // Static input header, written first by `buildStatic` in possession-wasm.ts
  // and read in order by `run_trip` in possession.rs. `dynamicOffset` is the
  // field overwritten with the total static length after encoding.
  staticHeader: {
    doubles: 40,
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
      { name: 'homeDefenseShotAdjustment' },
      { name: 'awayTurnoverPressureAdjustment' },
      { name: 'hasHavoc' },
      { name: 'isTwentySecondClock' },
      { name: 'isDeepFour' },
      { name: 'hasRace' },
      { name: 'hasEffects' },
      { name: 'hasApron' },
      { name: 'offensiveReboundRate' },
      { name: 'offensiveReboundScale' },
      { name: 'offensiveReboundRange' },
      { name: 'offensiveReboundRimBonus' },
      { name: 'offensiveReboundPerimeterPenalty' },
      { name: 'deepFourSplit' },
      { name: 'deepFourMakeScale' },
      { name: 'deepFourFreeThrowMiss' },
      { name: 'disqualificationLimit' },
      { name: 'homeCount' },
      { name: 'awayCount' },
      { name: 'homeStruckFlag' },
      { name: 'awayStruckFlag' },
      { name: 'internalRngFlag' },
    ],
  },
  // Per-trip dynamic input header written at `dynamicOffset`; the personal
  // foul section and the evidence-state section follow it with offsets that
  // depend on the two side counts (see generated section constants).
  dynamicHeader: {
    doubles: 16,
    fields: [
      { name: 'offense' },
      { name: 'secondsRemaining' },
      { name: 'periodIndex' },
      { name: 'periodFouls', count: 2 },
      { name: 'possessionStartIndex' },
      { name: 'shotClock' },
      { name: 'raceDecided' },
      { name: 'raceHome' },
      { name: 'raceAway' },
      { name: 'raceTarget' },
      { name: 'forcedActor', count: 2 },
      { name: 'passInterceptionChance', count: 2 },
      { name: 'rngState' },
    ],
  },
  // Output header written by `Trip::write_output` in possession.rs and read
  // by `applyOutput` in possession-wasm.ts; personal fouls follow it.
  outputHeader: {
    doubles: 19,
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
      { name: 'raceHome' },
      { name: 'raceAway' },
      { name: 'raceDecided' },
      { name: 'rngState' },
    ],
  },
  // One stat block (stride = capacities.statFields) per team then per
  // player, read by `applyTeam` / `applyPlayer`. Zone attempts/makes are
  // indexed by SHOT_ZONES order (5 zones).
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
      { name: 'deepAttempts' },
      { name: 'deepMakes' },
      { name: 'reserved', count: 3 },
    ],
  },
  // `hook_shot_plan` output view (28 doubles of the 64-double hook buffer).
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
  // `hook_foul` output view (8 doubles of the same hook buffer).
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

/**
 * One entry of the scoring-source wire order. `name` is the tape-facing
 * source id, `mutationId` the Havoc mutation it is attributed to, `owner`
 * which participant(s) own its points, and `allOwners` whether every owner
 * (not just the primary) is recorded in the scoring entry's owner list.
 * The generator validates `name` against the data-contracts scoring-source
 * schema and resolves `mutationId` to its canonical mutation index.
 */
export interface BattleScoringSourceLayout {
  readonly name: string;
  readonly mutationId: string;
  readonly owner: 'shooter' | 'reverse' | 'double';
  readonly allOwners?: boolean;
}

/**
 * Declarative layout of the battle kernel's numeric records, declared in
 * wire order. Event payload slots 5-10 are reused per event kind: slot 5 is
 * the first payload (actor, outcome, score, or possession id depending on
 * kind), and variable-length instance lists (great-equalizer capped ids
 * from the payload3 slot, oops-all-centers resized ids from payload4)
 * continue into the reserved tail. Slot 11 always carries the possession id
 * every event is stamped with at creation.
 */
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
  // Header of the `battle_finalize` output view read by `decodeCoreOutput`;
  // slots 7-10 echo the record widths below so a stale decoder is visible.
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
  // One scoring record. Owners occupy 5 slots, then up to 8 (source, points)
  // addend pairs and up to 4 (source, factor) multiplier pairs.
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
  // One team record in the finalize output; `stats` is the shared 40-field
  // stat block (`POSSESSION_TRIP_LAYOUT.statBlock`).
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
  // Internal per-mutation counter order carried by `rollupRecord.counters`.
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
  // One participant entry of the Rust->TS team spec (`battle_fill_team_spec`).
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
  // Event kind ids are index + 1 in this order; names are the tape kind ids.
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
  // Scoring entry kind ids are the index in this order; names are the
  // tape-facing scoring kind ids.
  scoringKinds: ['field-goal', 'free-throw', 'adjustment', 'bonus'],
  highlightKinds: ['mutation', 'foul-out', 'negative-score'],
  participantKinds: ['starter', 'replacement', 'clone'],
  // Scoring source ids are the index in this order.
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
