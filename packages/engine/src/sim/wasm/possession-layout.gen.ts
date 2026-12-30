
export const POSSESSION_INPUT_DOUBLES = 131072;
export const POSSESSION_OUTPUT_DOUBLES = 2048;
export const POSSESSION_HOOK_DOUBLES = 64;
export const POSSESSION_STAT_FIELDS = 40;
export const POSSESSION_MAX_UNITS = 11;
export const POSSESSION_MAX_PLAYERS_PER_SIDE = 10;
export const POSSESSION_STATIC_HEADER_DOUBLES = 32;
export const POSSESSION_DYNAMIC_HEADER_DOUBLES = 13;
export const POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET = 13;
export const POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET = 13;
export const POSSESSION_DYNAMIC_DOUBLES = 53;
export const POSSESSION_OUTPUT_HEADER_DOUBLES = 16;
export const POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET = 16;
export const POSSESSION_HOOK_SHOT_PLAN_DOUBLES = 28;
export const POSSESSION_HOOK_FOUL_DOUBLES = 8;
export const BATTLE_EVENT_FIELDS = 25;
export const BATTLE_SCORING_FIELDS = 44;
export const BATTLE_PARTICIPANT_RECORD_FIELDS = 50;
export const BATTLE_TEAM_RECORD_FIELDS = 44;
export const BATTLE_ROLLUP_FIELDS = 15;
export const BATTLE_ROLLUP_COUNTER_FIELDS = 9;
export const BATTLE_HIGHLIGHT_FIELDS = 6;
export const BATTLE_PARTICIPANT_SPEC_FIELDS = 52;
export const BATTLE_OUTPUT_HEADER_DOUBLES = 16;
export const BATTLE_MAX_PARTICIPANTS = 40;
export const BATTLE_MUTATION_COUNT = 46;
export const BATTLE_RATING_COUNT = 18;
export const BATTLE_TENDENCY_COUNT = 23;
export const BATTLE_CHANNEL_COUNT = 9;
export const BATTLE_SCRATCH_DOUBLES = 65536;
export const BATTLE_MAX_ROLLUPS = 40;
export const BATTLE_MAX_HIGHLIGHTS = 16;
export const BATTLE_SCORING_MAX_ADDENDS = 8;
export const BATTLE_SCORING_MAX_MULTIPLIERS = 4;
export const BATTLE_SCORING_MAX_OWNERS = 5;
export const BATTLE_SCORING_MAX_CONTRIBUTIONS = 8;
export const BATTLE_MAGIC = 7;
export const BATTLE_VERSION = 1;

export const POSSESSION_STATIC_VERSION = 0;
export const POSSESSION_STATIC_DYNAMIC_OFFSET = 1;
export const POSSESSION_STATIC_MEAN_TRIP_SECONDS = 2;
export const POSSESSION_STATIC_ERA_POSS_ESTIMATE = 3;
export const POSSESSION_STATIC_PASSING_ANCHOR_FACTOR = 4;
export const POSSESSION_STATIC_MINIMUM_START_SECONDS = 5;
export const POSSESSION_STATIC_MINIMUM_TRIP_SECONDS = 6;
export const POSSESSION_STATIC_SHOT_CLOCK_SECONDS = 7;
export const POSSESSION_STATIC_INBOUND_CONSUMPTION = 8;
export const POSSESSION_STATIC_CONTINUATION_CONSUMPTION = 9;
export const POSSESSION_STATIC_NON_SHOOTING_FOUL_PROBABILITY = 10;
export const POSSESSION_STATIC_OFFENSIVE_FOUL_SHARE = 11;
export const POSSESSION_STATIC_FOUL_TROUBLE_START = 12;
export const POSSESSION_STATIC_FOUL_AVOIDANCE_PER_FOUL_SQUARED = 13;
export const POSSESSION_STATIC_FOUL_AVOIDANCE_FLOOR = 14;
export const POSSESSION_STATIC_BONUS_FOULS_REGULATION = 15;
export const POSSESSION_STATIC_BONUS_FOULS_OVERTIME = 16;
export const POSSESSION_STATIC_FOULED_SHOT_MAKE_SCALE = 17;
export const POSSESSION_STATIC_HAS_HAVOC = 18;
export const POSSESSION_STATIC_HAS_EFFECTS = 19;
export const POSSESSION_STATIC_HAS_APRON = 20;
export const POSSESSION_STATIC_OFFENSIVE_REBOUND_RATE = 21;
export const POSSESSION_STATIC_OFFENSIVE_REBOUND_SCALE = 22;
export const POSSESSION_STATIC_OFFENSIVE_REBOUND_RANGE = 23;
export const POSSESSION_STATIC_OFFENSIVE_REBOUND_RIM_BONUS = 24;
export const POSSESSION_STATIC_OFFENSIVE_REBOUND_PERIMETER_PENALTY = 25;
export const POSSESSION_STATIC_DISQUALIFICATION_LIMIT = 26;
export const POSSESSION_STATIC_HOME_COUNT = 27;
export const POSSESSION_STATIC_AWAY_COUNT = 28;
export const POSSESSION_STATIC_HOME_STRUCK_FLAG = 29;
export const POSSESSION_STATIC_AWAY_STRUCK_FLAG = 30;
export const POSSESSION_STATIC_INTERNAL_RNG_FLAG = 31;

export const POSSESSION_DYNAMIC_OFFENSE = 0;
export const POSSESSION_DYNAMIC_SECONDS_REMAINING = 1;
export const POSSESSION_DYNAMIC_PERIOD_INDEX = 2;
export const POSSESSION_DYNAMIC_PERIOD_FOULS = 3;
export const POSSESSION_DYNAMIC_POSSESSION_START_INDEX = 5;
export const POSSESSION_DYNAMIC_SHOT_CLOCK = 6;
export const POSSESSION_DYNAMIC_FORCED_ACTOR = 7;
export const POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE = 9;
export const POSSESSION_DYNAMIC_RNG_STATE = 11;
export const POSSESSION_DYNAMIC_SCORE_MARGIN = 12;

export const POSSESSION_OUTPUT_ENDED = 0;
export const POSSESSION_OUTPUT_PERIOD_ENDED = 1;
export const POSSESSION_OUTPUT_SECONDS_REMAINING = 2;
export const POSSESSION_OUTPUT_PERIOD_FOULS = 3;
export const POSSESSION_OUTPUT_POSSESSION_START_INDEX = 5;
export const POSSESSION_OUTPUT_SHOT_CLOCK = 6;
export const POSSESSION_OUTPUT_HANDLER_VALID = 7;
export const POSSESSION_OUTPUT_HANDLER = 8;
export const POSSESSION_OUTPUT_SHOOTER_VALID = 9;
export const POSSESSION_OUTPUT_SHOOTER = 10;
export const POSSESSION_OUTPUT_DEFENDER_VALID = 11;
export const POSSESSION_OUTPUT_DEFENDER = 12;
export const POSSESSION_OUTPUT_TRIP_REBOUNDS = 13;
export const POSSESSION_OUTPUT_RNG_STATE = 15;

export const POSSESSION_STAT_POINTS = 0;
export const POSSESSION_STAT_FIELD_GOAL_MAKES = 1;
export const POSSESSION_STAT_FIELD_GOAL_ATTEMPTS = 2;
export const POSSESSION_STAT_THREE_MAKES = 3;
export const POSSESSION_STAT_THREE_ATTEMPTS = 4;
export const POSSESSION_STAT_FREE_THROW_MAKES = 5;
export const POSSESSION_STAT_FREE_THROW_ATTEMPTS = 6;
export const POSSESSION_STAT_OFFENSIVE_REBOUNDS = 7;
export const POSSESSION_STAT_DEFENSIVE_REBOUNDS = 8;
export const POSSESSION_STAT_ASSISTS = 9;
export const POSSESSION_STAT_STEALS = 10;
export const POSSESSION_STAT_BLOCKS = 11;
export const POSSESSION_STAT_TURNOVERS = 12;
export const POSSESSION_STAT_FOULS = 13;
export const POSSESSION_STAT_TEAM_REBOUNDS = 14;
export const POSSESSION_STAT_POSSESSIONS = 15;
export const POSSESSION_STAT_FREE_THROW_TRIPS = 16;
export const POSSESSION_STAT_REBOUND_OPPORTUNITIES = 17;
export const POSSESSION_STAT_ASSISTED_FIELD_GOALS = 18;
export const POSSESSION_STAT_UNASSISTED_FIELD_GOALS = 19;
export const POSSESSION_STAT_ASSIST_OPPORTUNITIES = 20;
export const POSSESSION_STAT_OFFENSIVE_REBOUND_CHANCES = 21;
export const POSSESSION_STAT_DEFENSIVE_REBOUND_CHANCES = 22;
export const POSSESSION_STAT_CONTESTED_SHOTS = 23;
export const POSSESSION_STAT_SHOT_CLOCK_VIOLATIONS = 24;
export const POSSESSION_STAT_ZONE_ATTEMPTS = 25;
export const POSSESSION_STAT_ZONE_MAKES = 30;
export const POSSESSION_STAT_RESERVED = 35;

export const POSSESSION_HOOK_SHOT_PLAN_DEFENDER_SLOT = 0;
export const POSSESSION_HOOK_SHOT_PLAN_CONTEST_SCALE = 1;
export const POSSESSION_HOOK_SHOT_PLAN_CONTEST_POINT_DELTA = 2;
export const POSSESSION_HOOK_SHOT_PLAN_MAKE_POINT_DELTA = 3;
export const POSSESSION_HOOK_SHOT_PLAN_BLOCK_POINT_DELTA = 4;
export const POSSESSION_HOOK_SHOT_PLAN_SHOT_KIND = 5;
export const POSSESSION_HOOK_SHOT_PLAN_PUTBACK = 6;
export const POSSESSION_HOOK_SHOT_PLAN_RESERVED = 7;
export const POSSESSION_HOOK_SHOT_PLAN_REACH_CONTEST_POINT_DELTA = 8;
export const POSSESSION_HOOK_SHOT_PLAN_REACH_BLOCK_POINT_DELTA = 18;

export const POSSESSION_HOOK_FOUL_FREE_THROWS_AWARDED = 0;
export const POSSESSION_HOOK_FOUL_BONUS_ATTEMPTS = 1;
export const POSSESSION_HOOK_FOUL_TECHNICAL_FREE_THROWS = 2;
export const POSSESSION_HOOK_FOUL_TECHNICAL_FOR_DEFENSE = 3;
export const POSSESSION_HOOK_FOUL_DOUBLE_OR_NOTHING_FREE_THROWS = 4;
export const POSSESSION_HOOK_FOUL_RESERVED = 5;

export const BATTLE_OUTPUT_TEAM_COUNT = 0;
export const BATTLE_OUTPUT_PARTICIPANT_COUNT = 1;
export const BATTLE_OUTPUT_ROLLUP_COUNT = 2;
export const BATTLE_OUTPUT_HIGHLIGHT_COUNT = 3;
export const BATTLE_OUTPUT_EVENT_COUNT = 4;
export const BATTLE_OUTPUT_SCORING_COUNT = 5;
export const BATTLE_OUTPUT_PERIOD = 6;
export const BATTLE_OUTPUT_TEAM_RECORD_FIELDS = 7;
export const BATTLE_OUTPUT_PARTICIPANT_RECORD_FIELDS = 8;
export const BATTLE_OUTPUT_ROLLUP_FIELDS = 9;
export const BATTLE_OUTPUT_HIGHLIGHT_FIELDS = 10;
export const BATTLE_OUTPUT_RESERVED = 11;

export const BATTLE_EVENT_KIND = 0;
export const BATTLE_EVENT_SEQUENCE = 1;
export const BATTLE_EVENT_GAME_NUMBER = 2;
export const BATTLE_EVENT_PERIOD = 3;
export const BATTLE_EVENT_CLOCK_SECONDS = 4;
export const BATTLE_EVENT_PAYLOAD0 = 5;
export const BATTLE_EVENT_PAYLOAD1 = 6;
export const BATTLE_EVENT_PAYLOAD2 = 7;
export const BATTLE_EVENT_PAYLOAD3 = 8;
export const BATTLE_EVENT_PAYLOAD4 = 9;
export const BATTLE_EVENT_PAYLOAD5 = 10;
export const BATTLE_EVENT_POSSESSION_ID = 11;
export const BATTLE_EVENT_RESERVED = 12;

export const BATTLE_SCORING_SEQUENCE = 0;
export const BATTLE_SCORING_GAME_NUMBER = 1;
export const BATTLE_SCORING_PERIOD = 2;
export const BATTLE_SCORING_CLOCK_SECONDS = 3;
export const BATTLE_SCORING_POSSESSION_ID = 4;
export const BATTLE_SCORING_SIDE = 5;
export const BATTLE_SCORING_KIND = 6;
export const BATTLE_SCORING_ACTOR_INDEX = 7;
export const BATTLE_SCORING_BENEFICIARY_INDEX = 8;
export const BATTLE_SCORING_NOMINAL_POINTS = 9;
export const BATTLE_SCORING_POINTS = 10;
export const BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE = 11;
export const BATTLE_SCORING_ADDEND_COUNT = 12;
export const BATTLE_SCORING_MULTIPLIER_COUNT = 13;
export const BATTLE_SCORING_OWNER_COUNT = 14;
export const BATTLE_SCORING_OWNERS = 15;
export const BATTLE_SCORING_ADDENDS = 20;
export const BATTLE_SCORING_MULTIPLIERS = 36;

export const BATTLE_PARTICIPANT_RECORD_PARTICIPANT_INDEX = 0;
export const BATTLE_PARTICIPANT_RECORD_KIND = 1;
export const BATTLE_PARTICIPANT_RECORD_SLOT_INDEX = 2;
export const BATTLE_PARTICIPANT_RECORD_OWNER_INDEX = 3;
export const BATTLE_PARTICIPANT_RECORD_ACTIVE_SECONDS = 4;
export const BATTLE_PARTICIPANT_RECORD_CHARGED_FOULS = 5;
export const BATTLE_PARTICIPANT_RECORD_STARTED = 6;
export const BATTLE_PARTICIPANT_RECORD_REPLACED = 7;
export const BATTLE_PARTICIPANT_RECORD_CLONE_EXITED = 8;
export const BATTLE_PARTICIPANT_RECORD_POINTS = 9;
export const BATTLE_PARTICIPANT_RECORD_STATS = 10;

export const BATTLE_TEAM_RECORD_SIDE = 0;
export const BATTLE_TEAM_RECORD_POINTS = 1;
export const BATTLE_TEAM_RECORD_STATS = 2;
export const BATTLE_TEAM_RECORD_TEAM_BONUS_POINTS = 42;
export const BATTLE_TEAM_RECORD_COURT_SECONDS = 43;

export const BATTLE_ROLLUP_RECORD_OWNER_INDEX = 0;
export const BATTLE_ROLLUP_RECORD_MUTATION_INDEX = 1;
export const BATTLE_ROLLUP_RECORD_SIDE = 2;
export const BATTLE_ROLLUP_RECORD_COUNTERS = 3;
export const BATTLE_ROLLUP_RECORD_SWAP_SECONDS = 12;
export const BATTLE_ROLLUP_RECORD_CAP_SECONDS = 13;
export const BATTLE_ROLLUP_RECORD_ACTIVE_SECONDS = 14;

export const BATTLE_ROLLUP_COUNTER_TRIGGERS = 0;
export const BATTLE_ROLLUP_COUNTER_POINTS_DELTA = 1;
export const BATTLE_ROLLUP_COUNTER_FREE_THROWS = 2;
export const BATTLE_ROLLUP_COUNTER_TURNOVERS_CANCELLED = 3;
export const BATTLE_ROLLUP_COUNTER_EXTRA_EARNED = 4;
export const BATTLE_ROLLUP_COUNTER_EXTRA_USED = 5;
export const BATTLE_ROLLUP_COUNTER_EXTRA_EXPIRED = 6;
export const BATTLE_ROLLUP_COUNTER_SWAP_POINTS = 7;
export const BATTLE_ROLLUP_COUNTER_RATING_CHANGES = 8;

export const BATTLE_HIGHLIGHT_RECORD_KIND = 0;
export const BATTLE_HIGHLIGHT_RECORD_PERIOD = 1;
export const BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS = 2;
export const BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX = 3;
export const BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX = 4;
export const BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA = 5;

export const BATTLE_PARTICIPANT_SPEC_PARTICIPANT_INDEX = 0;
export const BATTLE_PARTICIPANT_SPEC_HEIGHT = 1;
export const BATTLE_PARTICIPANT_SPEC_WEIGHT = 2;
export const BATTLE_PARTICIPANT_SPEC_WINGSPAN = 3;
export const BATTLE_PARTICIPANT_SPEC_REACH = 4;
export const BATTLE_PARTICIPANT_SPEC_BASELINE_HEIGHT = 5;
export const BATTLE_PARTICIPANT_SPEC_RATINGS = 6;
export const BATTLE_PARTICIPANT_SPEC_TENDENCIES = 24;
export const BATTLE_PARTICIPANT_SPEC_EVIDENCE_MASK = 47;
export const BATTLE_PARTICIPANT_SPEC_SLOT_INDEX = 48;
export const BATTLE_PARTICIPANT_SPEC_REBOUND_SCALE = 49;
export const BATTLE_PARTICIPANT_SPEC_REACH_UNITS = 50;
export const BATTLE_PARTICIPANT_SPEC_SOURCE_OVERALL = 51;

export const POSSESSION_STATIC_FIELD_OFFSETS = {
  version: 0,
  dynamicOffset: 1,
  meanTripSeconds: 2,
  eraPossEstimate: 3,
  passingAnchorFactor: 4,
  minimumStartSeconds: 5,
  minimumTripSeconds: 6,
  shotClockSeconds: 7,
  inboundConsumption: 8,
  continuationConsumption: 9,
  nonShootingFoulProbability: 10,
  offensiveFoulShare: 11,
  foulTroubleStart: 12,
  foulAvoidancePerFoulSquared: 13,
  foulAvoidanceFloor: 14,
  bonusFoulsRegulation: 15,
  bonusFoulsOvertime: 16,
  fouledShotMakeScale: 17,
  hasHavoc: 18,
  hasEffects: 19,
  hasApron: 20,
  offensiveReboundRate: 21,
  offensiveReboundScale: 22,
  offensiveReboundRange: 23,
  offensiveReboundRimBonus: 24,
  offensiveReboundPerimeterPenalty: 25,
  disqualificationLimit: 26,
  homeCount: 27,
  awayCount: 28,
  homeStruckFlag: 29,
  awayStruckFlag: 30,
  internalRngFlag: 31,
} as const;
export type PossessionStaticField = keyof typeof POSSESSION_STATIC_FIELD_OFFSETS;

export const POSSESSION_DYNAMIC_FIELD_OFFSETS = {
  offense: 0,
  secondsRemaining: 1,
  periodIndex: 2,
  periodFouls: 3,
  possessionStartIndex: 5,
  shotClock: 6,
  forcedActor: 7,
  passInterceptionChance: 9,
  rngState: 11,
  scoreMargin: 12,
} as const;
export type PossessionDynamicField = keyof typeof POSSESSION_DYNAMIC_FIELD_OFFSETS;

export const POSSESSION_OUTPUT_FIELD_OFFSETS = {
  ended: 0,
  periodEnded: 1,
  secondsRemaining: 2,
  periodFouls: 3,
  possessionStartIndex: 5,
  shotClock: 6,
  handlerValid: 7,
  handler: 8,
  shooterValid: 9,
  shooter: 10,
  defenderValid: 11,
  defender: 12,
  tripRebounds: 13,
  rngState: 15,
} as const;
export type PossessionOutputField = keyof typeof POSSESSION_OUTPUT_FIELD_OFFSETS;

export const POSSESSION_STAT_FIELD_OFFSETS = {
  points: 0,
  fieldGoalMakes: 1,
  fieldGoalAttempts: 2,
  threeMakes: 3,
  threeAttempts: 4,
  freeThrowMakes: 5,
  freeThrowAttempts: 6,
  offensiveRebounds: 7,
  defensiveRebounds: 8,
  assists: 9,
  steals: 10,
  blocks: 11,
  turnovers: 12,
  fouls: 13,
  teamRebounds: 14,
  possessions: 15,
  freeThrowTrips: 16,
  reboundOpportunities: 17,
  assistedFieldGoals: 18,
  unassistedFieldGoals: 19,
  assistOpportunities: 20,
  offensiveReboundChances: 21,
  defensiveReboundChances: 22,
  contestedShots: 23,
  shotClockViolations: 24,
  zoneAttempts: 25,
  zoneMakes: 30,
  reserved: 35,
} as const;
export type PossessionStatField = keyof typeof POSSESSION_STAT_FIELD_OFFSETS;

export const POSSESSION_HOOK_SHOT_PLAN_FIELD_OFFSETS = {
  defenderSlot: 0,
  contestScale: 1,
  contestPointDelta: 2,
  makePointDelta: 3,
  blockPointDelta: 4,
  shotKind: 5,
  putback: 6,
  reserved: 7,
  reachContestPointDelta: 8,
  reachBlockPointDelta: 18,
} as const;
export type PossessionHookShotPlanField = keyof typeof POSSESSION_HOOK_SHOT_PLAN_FIELD_OFFSETS;

export const POSSESSION_HOOK_FOUL_FIELD_OFFSETS = {
  freeThrowsAwarded: 0,
  bonusAttempts: 1,
  technicalFreeThrows: 2,
  technicalForDefense: 3,
  doubleOrNothingFreeThrows: 4,
  reserved: 5,
} as const;
export type PossessionHookFoulField = keyof typeof POSSESSION_HOOK_FOUL_FIELD_OFFSETS;

export const BATTLE_OUTPUT_FIELD_OFFSETS = {
  teamCount: 0,
  participantCount: 1,
  rollupCount: 2,
  highlightCount: 3,
  eventCount: 4,
  scoringCount: 5,
  period: 6,
  teamRecordFields: 7,
  participantRecordFields: 8,
  rollupFields: 9,
  highlightFields: 10,
  reserved: 11,
} as const;
export type BattleOutputField = keyof typeof BATTLE_OUTPUT_FIELD_OFFSETS;

export const BATTLE_EVENT_FIELD_OFFSETS = {
  kind: 0,
  sequence: 1,
  gameNumber: 2,
  period: 3,
  clockSeconds: 4,
  payload0: 5,
  payload1: 6,
  payload2: 7,
  payload3: 8,
  payload4: 9,
  payload5: 10,
  possessionId: 11,
  reserved: 12,
} as const;
export type BattleEventField = keyof typeof BATTLE_EVENT_FIELD_OFFSETS;

export const BATTLE_SCORING_FIELD_OFFSETS = {
  sequence: 0,
  gameNumber: 1,
  period: 2,
  clockSeconds: 3,
  possessionId: 4,
  side: 5,
  kind: 6,
  actorIndex: 7,
  beneficiaryIndex: 8,
  nominalPoints: 9,
  points: 10,
  originalEventSequence: 11,
  addendCount: 12,
  multiplierCount: 13,
  ownerCount: 14,
  owners: 15,
  addends: 20,
  multipliers: 36,
} as const;
export type BattleScoringField = keyof typeof BATTLE_SCORING_FIELD_OFFSETS;

export const BATTLE_PARTICIPANT_RECORD_FIELD_OFFSETS = {
  participantIndex: 0,
  kind: 1,
  slotIndex: 2,
  ownerIndex: 3,
  activeSeconds: 4,
  chargedFouls: 5,
  started: 6,
  replaced: 7,
  cloneExited: 8,
  points: 9,
  stats: 10,
} as const;
export type BattleParticipantRecordField = keyof typeof BATTLE_PARTICIPANT_RECORD_FIELD_OFFSETS;

export const BATTLE_TEAM_RECORD_FIELD_OFFSETS = {
  side: 0,
  points: 1,
  stats: 2,
  teamBonusPoints: 42,
  courtSeconds: 43,
} as const;
export type BattleTeamRecordField = keyof typeof BATTLE_TEAM_RECORD_FIELD_OFFSETS;

export const BATTLE_ROLLUP_RECORD_FIELD_OFFSETS = {
  ownerIndex: 0,
  mutationIndex: 1,
  side: 2,
  counters: 3,
  swapSeconds: 12,
  capSeconds: 13,
  activeSeconds: 14,
} as const;
export type BattleRollupRecordField = keyof typeof BATTLE_ROLLUP_RECORD_FIELD_OFFSETS;

export const BATTLE_ROLLUP_COUNTER_OFFSETS = {
  triggers: 0,
  pointsDelta: 1,
  freeThrows: 2,
  turnoversCancelled: 3,
  extraEarned: 4,
  extraUsed: 5,
  extraExpired: 6,
  swapPoints: 7,
  ratingChanges: 8,
} as const;
export type BattleRollupCounterField = keyof typeof BATTLE_ROLLUP_COUNTER_OFFSETS;

export const BATTLE_HIGHLIGHT_RECORD_FIELD_OFFSETS = {
  kind: 0,
  period: 1,
  clockSeconds: 2,
  participantIndex: 3,
  mutationIndex: 4,
  pointsDelta: 5,
} as const;
export type BattleHighlightRecordField = keyof typeof BATTLE_HIGHLIGHT_RECORD_FIELD_OFFSETS;

export const BATTLE_PARTICIPANT_SPEC_FIELD_OFFSETS = {
  participantIndex: 0,
  height: 1,
  weight: 2,
  wingspan: 3,
  reach: 4,
  baselineHeight: 5,
  ratings: 6,
  tendencies: 24,
  evidenceMask: 47,
  slotIndex: 48,
  reboundScale: 49,
  reachUnits: 50,
  sourceOverall: 51,
} as const;
export type BattleParticipantSpecField = keyof typeof BATTLE_PARTICIPANT_SPEC_FIELD_OFFSETS;

export const BATTLE_EVENT_PERIOD_START = 1;
export const BATTLE_EVENT_PERIOD_END = 2;
export const BATTLE_EVENT_POSSESSION_START = 3;
export const BATTLE_EVENT_SHOT_ATTEMPT = 4;
export const BATTLE_EVENT_FREE_THROW_ATTEMPT = 5;
export const BATTLE_EVENT_REBOUND = 6;
export const BATTLE_EVENT_ASSIST = 7;
export const BATTLE_EVENT_STEAL = 8;
export const BATTLE_EVENT_BLOCK = 9;
export const BATTLE_EVENT_TURNOVER = 10;
export const BATTLE_EVENT_TURNOVER_CANCELLED = 11;
export const BATTLE_EVENT_FOUL = 12;
export const BATTLE_EVENT_SUBSTITUTION = 13;
export const BATTLE_EVENT_SHOT_CLOCK_VIOLATION = 14;
export const BATTLE_EVENT_EXTRA_POSSESSION = 15;
export const BATTLE_EVENT_CLONE = 16;
export const BATTLE_EVENT_TIME_LORD = 17;
export const BATTLE_EVENT_BODY_SNATCHER = 18;
export const BATTLE_EVENT_GREAT_EQUALIZER = 19;
export const BATTLE_EVENT_FOUR_POINT_DUNK = 20;
export const BATTLE_EVENT_GOLDEN_ASSIST = 21;
export const BATTLE_EVENT_HEAT_CHECK = 22;
export const BATTLE_EVENT_PUTBACK = 23;
export const BATTLE_EVENT_AND_ONE_BONUS = 24;
export const BATTLE_EVENT_DOUBLE_OR_NOTHING_FOUL = 25;
export const BATTLE_EVENT_POSSESSION_REFUND = 26;
export const BATTLE_EVENT_REBOUND_LOOP = 27;
export const BATTLE_EVENT_BOUNTY = 28;
export const BATTLE_EVENT_FOUL_RELIEF = 29;
export const BATTLE_EVENT_ROULETTE = 30;
export const BATTLE_EVENT_BUZZER_BANDIT = 31;
export const BATTLE_EVENT_CHARITY_CASINO = 32;
export const BATTLE_EVENT_FUSION_DANCE = 33;
export const BATTLE_EVENT_DARWINISM = 34;
export const BATTLE_EVENT_COLD_BLOODED = 35;
export const BATTLE_EVENT_TRIPLE_THREAT = 36;
export const BATTLE_EVENT_OOPS_ALL_CENTERS = 37;
export const BATTLE_EVENT_HOSTILE_TAKEOVER = 38;
export const BATTLE_EVENT_GAME_END = 39;

export const BATTLE_EVENT_KINDS = {
  periodStart: 1,
  periodEnd: 2,
  possessionStart: 3,
  shotAttempt: 4,
  freeThrowAttempt: 5,
  rebound: 6,
  assist: 7,
  steal: 8,
  block: 9,
  turnover: 10,
  turnoverCancelled: 11,
  foul: 12,
  substitution: 13,
  shotClockViolation: 14,
  extraPossession: 15,
  clone: 16,
  timeLord: 17,
  bodySnatcher: 18,
  greatEqualizer: 19,
  fourPointDunk: 20,
  goldenAssist: 21,
  heatCheck: 22,
  putback: 23,
  andOneBonus: 24,
  doubleOrNothingFoul: 25,
  possessionRefund: 26,
  reboundLoop: 27,
  bounty: 28,
  foulRelief: 29,
  roulette: 30,
  buzzerBandit: 31,
  charityCasino: 32,
  fusionDance: 33,
  darwinism: 34,
  coldBlooded: 35,
  tripleThreat: 36,
  oopsAllCenters: 37,
  hostileTakeover: 38,
  gameEnd: 39,
} as const;
export const BATTLE_EVENT_KIND_NAMES = [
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
] as const;

export const BATTLE_SCORING_KIND_FIELD_GOAL = 0;
export const BATTLE_SCORING_KIND_FREE_THROW = 1;
export const BATTLE_SCORING_KIND_ADJUSTMENT = 2;
export const BATTLE_SCORING_KIND_BONUS = 3;

export const BATTLE_SCORING_KINDS = {
  fieldGoal: 0,
  freeThrow: 1,
  adjustment: 2,
  bonus: 3,
} as const;
export const BATTLE_SCORING_KIND_NAMES = [
  'field-goal',
  'free-throw',
  'adjustment',
  'bonus',
] as const;

export const BATTLE_HIGHLIGHT_KIND_MUTATION = 0;
export const BATTLE_HIGHLIGHT_KIND_FOUL_OUT = 1;
export const BATTLE_HIGHLIGHT_KIND_NEGATIVE_SCORE = 2;
export const BATTLE_HIGHLIGHT_KIND_NAMES = ['mutation', 'foul-out', 'negative-score'] as const;

export const BATTLE_PARTICIPANT_KIND_STARTER = 0;
export const BATTLE_PARTICIPANT_KIND_REPLACEMENT = 1;
export const BATTLE_PARTICIPANT_KIND_CLONE = 2;
export const BATTLE_PARTICIPANT_KINDS = {
  starter: 0,
  replacement: 1,
  clone: 2,
} as const;

export const BATTLE_SCORING_SOURCE_ROULETTE = 0;
export const BATTLE_SCORING_SOURCE_FOUR_POINT_DUNK = 1;
export const BATTLE_SCORING_SOURCE_REVERSE_BASKETBALL = 2;
export const BATTLE_SCORING_SOURCE_GOLDEN_ASSIST = 3;
export const BATTLE_SCORING_SOURCE_DOUBLE_OR_NOTHING = 4;
export const BATTLE_SCORING_SOURCE_HEAT_CHECK = 5;
export const BATTLE_SCORING_SOURCE_SECOND_CHANCE_JACKPOT = 6;
export const BATTLE_SCORING_SOURCE_THE_BOUNTY = 7;
export const BATTLE_SCORING_SOURCE_BUZZER_BANDIT = 8;
export const BATTLE_SCORING_SOURCE_CHARITY_CASINO = 9;
export const BATTLE_SCORING_SOURCE_COLD_BLOODED = 10;
export const BATTLE_SCORING_SOURCE_TRIPLE_THREAT = 11;

export const BATTLE_SCORING_SOURCES = [
  'roulette',
  'four-point-dunk',
  'reverse-basketball',
  'golden-assist',
  'double-or-nothing',
  'heat-check',
  'second-chance-jackpot',
  'the-bounty',
  'buzzer-bandit',
  'charity-casino',
  'cold-blooded',
  'triple-threat',
] as const;
export const BATTLE_SCORING_SOURCE_INDEX = {
  roulette: 0,
  'four-point-dunk': 1,
  'reverse-basketball': 2,
  'golden-assist': 3,
  'double-or-nothing': 4,
  'heat-check': 5,
  'second-chance-jackpot': 6,
  'the-bounty': 7,
  'buzzer-bandit': 8,
  'charity-casino': 9,
  'cold-blooded': 10,
  'triple-threat': 11,
} as const;
export const BATTLE_SCORING_SOURCE_MUTATION_IDS = [
  'basketball-roulette',
  'four-point-dunk',
  'reverse-basketball',
  'golden-assist',
  'double-or-nothing',
  'heat-check',
  'second-chance-jackpot',
  'the-bounty',
  'buzzer-bandit',
  'charity-casino',
  'cold-blooded',
  'triple-threat',
] as const;
export const BATTLE_SCORING_SOURCE_MUTATION_INDICES = [
  31, 22, 39, 23, 40, 24, 25, 29, 32, 33, 34, 35,
] as const;
export const BATTLE_SCORING_SOURCE_OWNERS = [
  'shooter',
  'shooter',
  'reverse',
  'double',
  'double',
  'shooter',
  'shooter',
  'shooter',
  'shooter',
  'double',
  'shooter',
  'shooter',
] as const;
export const BATTLE_SCORING_SOURCE_ALL_OWNERS = [
  false,
  false,
  true,
  false,
  true,
  false,
  false,
  false,
  false,
  false,
  false,
  false,
] as const;
