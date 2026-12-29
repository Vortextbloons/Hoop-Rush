import type {
  HavocEvent,
  HavocGameInput,
  HavocScoringEntry,
  HavocTeamInput,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { SIMULATION_RATINGS, SIMULATION_TENDENCIES, seedSchema } from '@hoop-rush/data-contracts';
import {
  buildHavocGameInput,
  buildHavocSourcePlayer,
  seedFromString,
} from '@hoop-rush/test-fixtures';
import { plainSlots, scenarioSlot, type ScenarioSlot } from './parity/scenario-inputs.ts';
import { createEngineContext } from '../../sim/kernel.ts';
import { simulateHavocGame } from './game.ts';
import { auditHavocGame } from './audit.ts';
import { havocGameInputDigest, havocGameResultDigest, havocGameTapeDigest } from './digests.ts';

export {
  HIGH_USAGE,
  RIM_ATTACK,
  buildScenarioTeam,
  plainSlots,
  scenarioInstanceId,
  scenarioSlot,
  type ScenarioSlot,
} from './parity/scenario-inputs.ts';

export function humanSlotMutation(
  slot: ScenarioSlot['slot'],
  mutation: ScenarioSlot['mutations'][number],
): ScenarioSlot[] {
  return plainSlots().map((entry) =>
    entry.slot === slot ? scenarioSlot(slot, [mutation]) : entry,
  );
}

export function sourceWith(
  overrides: {
    ratings?: Partial<SimulationRatings>;
    tendencies?: Partial<SimulationTendencies>;
    heightInches?: number | null;
  } = {},
) {
  return buildHavocSourcePlayer({
    profile: {
      ratings: { ...SIMULATION_RATINGS, ...overrides.ratings },
      tendencies: { ...SIMULATION_TENDENCIES, ...overrides.tendencies },
    },
    physical: {
      heightInches: overrides.heightInches === undefined ? 76 : overrides.heightInches,
      weightLbs: 200,
    },
  });
}

export function buildScenarioInput(
  human: HavocTeamInput,
  away: HavocTeamInput,
  seedText: string,
  gameNumber = 1,
): HavocGameInput {
  return buildHavocGameInput({
    seed: seedSchema.parse(seedFromString(seedText)),
    gameNumber,
    home: human,
    away,
    humanSide: 'home',
  });
}

export interface ScenarioRun {
  input: HavocGameInput;
  result: ReturnType<typeof simulateHavocGame>['result'];
  tape: ReturnType<typeof simulateHavocGame>['tape'];
  inputDigest: string;
  resultDigest: string;
  tapeDigest: string;
}

export function eventsOf(run: ScenarioRun, kind: HavocEvent['kind']): HavocEvent[] {
  return run.tape.events.filter((event) => event.kind === kind);
}

export function entryOf(run: ScenarioRun, sequence: number | null): HavocScoringEntry | undefined {
  if (sequence === null) return undefined;
  return run.tape.scoring.find((entry) => entry.sequence === sequence);
}

export interface ScenarioOptions {
  pace?: number;
}

function applyOptions(input: HavocGameInput, options?: ScenarioOptions): HavocGameInput {
  if (options?.pace === undefined) return input;
  return {
    ...input,
    profile: {
      ...input.profile,
      parameters: { ...input.profile.parameters, pace: options.pace },
    },
  };
}

export function runScenario(
  human: HavocTeamInput,
  away: HavocTeamInput,
  seedText: string,
  gameNumber = 1,
  options?: ScenarioOptions,
): ScenarioRun {
  const input = applyOptions(buildScenarioInput(human, away, seedText, gameNumber), options);
  const simulation = simulateHavocGame(input, createEngineContext());
  const audit = auditHavocGame(input, simulation.result, simulation.tape);
  if (!audit.ok) {
    throw new Error(
      `havoc scenario audit failed for ${seedText}: ${audit.findings
        .slice(0, 3)
        .map((finding) => `${finding.code}:${finding.message}`)
        .join(' | ')}`,
    );
  }
  return {
    input,
    result: simulation.result,
    tape: simulation.tape,
    inputDigest: havocGameInputDigest(input),
    resultDigest: havocGameResultDigest(simulation.result),
    tapeDigest: havocGameTapeDigest(simulation.tape),
  };
}

export function searchScenario(
  runs: number,
  human: HavocTeamInput,
  away: HavocTeamInput,
  predicate: (run: ScenarioRun) => boolean,
  seedPrefix = 'havoc-scn',
  options?: ScenarioOptions,
): ScenarioRun | null {
  for (let index = 0; index < runs; index += 1) {
    const run = runScenario(human, away, `${seedPrefix}-${String(index)}`, 1, options);
    if (predicate(run)) return run;
  }
  return null;
}
