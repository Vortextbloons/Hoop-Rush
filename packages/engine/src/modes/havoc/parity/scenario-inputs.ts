import type { HavocAuthoritativeChannel, HavocMutationId, HavocParticipant, HavocTeamInput, Position, SimulationRatings, SimulationTendencies } from '@hoop-rush/data-contracts';
import { SIMULATION_RATINGS, SIMULATION_TENDENCIES, playerIdSchema } from '@hoop-rush/data-contracts';
import { buildHavocEffectiveProfile, buildHavocParticipant, buildHavocSourcePlayer, buildHavocTeamInput } from '@hoop-rush/test-fixtures';export interface ScenarioSlot {
  slot: Position;
  mutations: HavocMutationId[];
  ratings?: Partial<SimulationRatings>;
  tendencies?: Partial<SimulationTendencies>;
  overall?: number;
  heightInches?: number | null;
  physical?: {
    heightInches?: number;
    wingspanDeltaInches?: number;
    reachUnits?: number;
  };
  authoritativeChannels?: HavocAuthoritativeChannel[];
  clone?: boolean;
}

export const RIM_ATTACK: Partial<SimulationRatings> = {
  insideScoring: 99,
  closeShot: 95,
  midrange: 80,
  threePoint: 55,
  freeThrow: 90,
  ballHandling: 95,
  passing: 75,
  offensiveIq: 90,
  offensiveRebound: 90,
  defensiveRebound: 60,
  perimeterDefense: 70,
  interiorDefense: 60,
  steal: 65,
  block: 55,
  defensiveIq: 70,
  speed: 99,
  strength: 85,
  vertical: 99,
};

export const HIGH_USAGE: Partial<SimulationTendencies> = {
  usageRate: 45,
  shotRate: 99,
  driveRate: 95,
  rimFrequency: 100,
  shortMidFrequency: 35,
  longMidFrequency: 5,
  cornerThreeFrequency: 5,
  aboveBreakThreeFrequency: 5,
  threePointRate: 10,
  freeThrowRate: 95,
  turnoverRate: 35,
  isolationRate: 45,
  pickAndRollBallHandlerRate: 40,
  pickAndRollRollManRate: 20,
  spotUpRate: 10,
  transitionRate: 30,
  cutRate: 20,
  foulRate: 35,
  stealAttemptRate: 15,
  blockAttemptRate: 10,
  crashOffensiveGlassRate: 95,
  passRate: 5,
};const SLOT_ORDER: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

export function scenarioInstanceId(index: number): string {
  return `hvi-${(index + 16).toString(16).padStart(32, '0')}`;
}

export function scenarioSlot(
  slot: ScenarioSlot['slot'],
  mutations: ScenarioSlot['mutations'],
  overrides: Partial<ScenarioSlot> = {},
): ScenarioSlot {
  return { slot, mutations, ratings: RIM_ATTACK, tendencies: HIGH_USAGE, ...overrides };
}

export function plainSlots(): ScenarioSlot[] {
  return SLOT_ORDER.map((position) => scenarioSlot(position, []));
}

export function buildScenarioTeam(
  side: 'human' | 'opponent',
  slots: readonly ScenarioSlot[],
  options: { playerIdTag?: string } = {},
): HavocTeamInput {
  const base = side === 'human' ? 1 : 101;
  const tag = options.playerIdTag ?? 'scn';
  const starters: HavocParticipant[] = slots.map((entry, index) => {
    const source = buildHavocSourcePlayer({
      playerId: playerIdSchema.parse(`p-${side}-${tag}-${String(index + 1)}`),
      displayName: `${side} ${entry.slot}`,
      positions: [entry.slot],
      originalOverall: entry.overall ?? (side === 'human' ? 88 - index : 80),
      profile: {
        ratings: { ...SIMULATION_RATINGS, ...entry.ratings },
        tendencies: { ...SIMULATION_TENDENCIES, ...entry.tendencies },
      },
      physical: {
        heightInches: entry.heightInches === undefined ? 78 : entry.heightInches,
        weightLbs: 215,
      },
    });
    const baseEffective = buildHavocEffectiveProfile(source, {
      authoritativeChannels: entry.authoritativeChannels ?? [],
    });
    const effective =
      entry.physical === undefined
        ? baseEffective
        : buildHavocEffectiveProfile(source, {
            authoritativeChannels: entry.authoritativeChannels ?? [],
            physical: { ...baseEffective.physical, ...entry.physical },
          });
    return buildHavocParticipant({
      instanceId: scenarioInstanceId(base + index),
      kind: 'starter',
      slot: entry.slot,
      source,
      mutationPackage: entry.mutations.map((mutationId) => ({ mutationId })),
      effective,
    });
  });
  const replacements: HavocParticipant[] = starters.map((starter, index) =>
    buildHavocParticipant({
      instanceId: scenarioInstanceId(base + 10 + index),
      kind: 'replacement',
      slot: starter.slot,
      ownerInstanceId: starter.instanceId,
      source: starter.source,
      mutationPackage: [],
      effective: buildHavocEffectiveProfile(starter.source),
    }),
  );
  const clones: HavocParticipant[] = starters
    .filter((_starter, index) => {
      const entry = slots[index];
      return (
        entry !== undefined && (entry.clone === true || entry.mutations.includes('clone-army'))
      );
    })
    .map((starter, cloneIndex) =>
      buildHavocParticipant({
        instanceId: scenarioInstanceId(base + 20 + cloneIndex),
        kind: 'clone',
        slot: starter.slot,
        ownerInstanceId: starter.instanceId,
        source: starter.source,
        mutationPackage: [],
        effective: starter.effective,
      }),
    );
  return buildHavocTeamInput(side, { starters, replacements, clones });
}