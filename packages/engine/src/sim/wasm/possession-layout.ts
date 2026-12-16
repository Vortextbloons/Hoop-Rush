// Declarative field layout for the possession-trip Wasm ABI (Priority 11).
//
// This is the single hand-written description of the flat double buffers
// shared by `possession.rs` (`run_trip`) and `possession-wasm.ts`. It lives
// in the engine package, beside the generated artifacts it produces, because
// `scripts/sim-wasm/` tooling has no package boundary back into engine
// sources and the wasm bindings already live under `sim/wasm/` following
// the `possession-wasm.gen.ts` pattern.
//
// It describes OFFSETS ONLY: capacities, field order, counts and strides.
// Encoding order of the variable-length team tables after the static header,
// RNG interaction, domain reconstruction (recorder application), memory and
// snapshot handling, and hook interpretation deliberately stay hand-written
// in `possession-wasm.ts` / `possession-tables.ts` / `possession.rs`.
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
