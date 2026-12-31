import { calibrateCommands } from './calibrate.ts';
import { capRushCommands } from './cap-rush.ts';
import { dataCommands } from './data.ts';
import { havocCommands } from './havoc.ts';
import { labCommands } from './lab.ts';
import { simCommands } from './sim.ts';
import { projectionCommands } from './projection.ts';
import { importCommands } from './import.ts';
import { modeAuditCommands } from './audit.ts';
import { perfCommands } from './perf.ts';
import { helpReport, type CommandSpec } from './core.ts';

export { buildHelpText, declaredOptions, helpReport, makeCommandArgs, usageError } from './core.ts';
export type { CommandSpec } from './core.ts';

const AREA_COMMANDS: Record<string, CommandSpec> = {};
for (const commands of [
  calibrateCommands,
  capRushCommands,
  dataCommands,
  havocCommands,
  labCommands,
  simCommands,
  projectionCommands,
  importCommands,
  modeAuditCommands,
  perfCommands,
]) {
  for (const command of commands) {
    if (AREA_COMMANDS[command.name] !== undefined) {
      throw new Error(`duplicate CLI command: ${command.name}`);
    }
    AREA_COMMANDS[command.name] = command;
  }
}

const ORDERED_COMMAND_NAMES = `calibrate overall
data validate
data coverage
data lineage-audit
data derive
havoc simulate
havoc audit
lab
lab info
lab smoke
lab progression
cap-rush benchmark
sim game
sim batch
sim season
sim challenge
lab wire
bracket audit
classic audit
sandbox audit
rewrite audit
lab draft
lab trade
lab free-agency
lab hot-seat
lab ai-management
lab franchise
lab morale-experiment
lab coaching-experiment
lab prospect-gen
lab portrait-deck
benchmark
perf report
perf engine
perf cap-rush
perf projection
perf latency
perf harness
replay
calibrate run
calibrate sensitivity
calibrate ratings
projection base
projection build
projection calibrate-base
projection validate
projection benchmark
import ratings
import pools
import era-profile
import full-court-health
import rewrite-catalog
import manifest
import freeze
import run-all`.split('\n');

export const COMMAND_ORDER: readonly string[] = ORDERED_COMMAND_NAMES;

for (const name of Object.keys(AREA_COMMANDS)) {
  if (!COMMAND_ORDER.includes(name)) {
    throw new Error(`CLI command missing from COMMAND_ORDER: ${name}`);
  }
}

export const COMMANDS: readonly CommandSpec[] = [
  {
    name: 'help',
    options: {},
    help: '  help                   Show this help',
    run: () => helpReport(COMMANDS),
  },
  ...COMMAND_ORDER.map((name) => {
    const command = AREA_COMMANDS[name];
    if (command === undefined) throw new Error(`unknown CLI command: ${name}`);
    return command;
  }),
];
