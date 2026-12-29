// Generates the possession-trip and battle ABI constants from the declarative
// layout in `packages/engine/src/sim/wasm/possession-layout.ts`:
//   - `possession-layout.gen.ts` (TS constants + offset maps + field types)
//   - `possession-layout.gen.rs` (Rust const block included by possession.rs)
// Offsets only: no encoding, RNG, reconstruction, or memory logic is emitted.
// Output is deterministic (definition order, no timestamps) and written with
// LF endings; run twice to verify byte-identical regeneration. `--check`
// compares without writing. Plain Bun/TS with the repo's existing prettier
// dependency (same formatter use as scripts/sim-wasm/build.ts); no new deps.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import {
  BATTLE_WIRE_LAYOUT as battleLayout,
  POSSESSION_TRIP_LAYOUT as layout,
  type PossessionLayoutField,
} from '../../packages/engine/src/sim/wasm/possession-layout.ts';
import { HAVOC_MUTATION_IDS } from '../../packages/data-contracts/src/havoc-mutations.ts';
import { havocScoringSourceSchema } from '../../packages/data-contracts/src/havoc-game.ts';

interface BlockOffsets {
  readonly doubles: number;
  readonly offsets: ReadonlyMap<string, number>;
}

function blockOffsets(
  label: string,
  fields: readonly PossessionLayoutField[],
  expected?: number,
): BlockOffsets {
  const offsets = new Map<string, number>();
  let cursor = 0;
  for (const field of fields) {
    if (offsets.has(field.name)) throw new Error(`layout: duplicate ${label} field ${field.name}`);
    offsets.set(field.name, cursor);
    cursor += field.count ?? 1;
  }
  if (expected !== undefined && cursor !== expected) {
    throw new Error(`layout: ${label} spans ${cursor} doubles, expected ${expected}`);
  }
  return { doubles: cursor, offsets };
}

const capacities = layout.capacities;
const staticHeader = blockOffsets(
  'staticHeader',
  layout.staticHeader.fields,
  layout.staticHeader.doubles,
);
const dynamicHeader = blockOffsets(
  'dynamicHeader',
  layout.dynamicHeader.fields,
  layout.dynamicHeader.doubles,
);
const outputHeader = blockOffsets(
  'outputHeader',
  layout.outputHeader.fields,
  layout.outputHeader.doubles,
);
const statBlock = blockOffsets('statBlock', layout.statBlock.fields, capacities.statFields);
const hookShotPlan = blockOffsets(
  'hookShotPlan',
  layout.hookShotPlan.fields,
  layout.hookShotPlan.doubles,
);
const hookFoul = blockOffsets('hookFoul', layout.hookFoul.fields, layout.hookFoul.doubles);

// Battle kernel blocks, declared in `BATTLE_WIRE_LAYOUT` beside the trip
// layout. The same blockOffsets validation (sum of counts == declared
// doubles) applies, plus cross-checks tying counts to shared capacities.
const battle = battleLayout;
const battleOutputHeader = blockOffsets(
  'battleOutputHeader',
  battle.outputHeader.fields,
  battle.outputHeader.doubles,
);
const battleEvent = blockOffsets('battleEvent', battle.event.fields, battle.event.doubles);
const battleScoring = blockOffsets('battleScoring', battle.scoring.fields, battle.scoring.doubles);
const battleParticipantRecord = blockOffsets(
  'battleParticipantRecord',
  battle.participantRecord.fields,
  battle.participantRecord.doubles,
);
const battleTeamRecord = blockOffsets(
  'battleTeamRecord',
  battle.teamRecord.fields,
  battle.teamRecord.doubles,
);
const battleRollupRecord = blockOffsets(
  'battleRollupRecord',
  battle.rollupRecord.fields,
  battle.rollupRecord.doubles,
);
const battleRollupCounters = blockOffsets(
  'battleRollupCounters',
  battle.rollupCounters.fields,
  battle.rollupCounters.doubles,
);
const battleHighlightRecord = blockOffsets(
  'battleHighlightRecord',
  battle.highlightRecord.fields,
  battle.highlightRecord.doubles,
);
const battleParticipantSpec = blockOffsets(
  'battleParticipantSpec',
  battle.participantSpec.fields,
  battle.participantSpec.doubles,
);
function fieldCount(fields: readonly PossessionLayoutField[], name: string): number {
  const field = fields.find((candidate) => candidate.name === name);
  if (field === undefined) throw new Error(`layout: battle field ${name} is missing`);
  return field.count ?? 1;
}

function requireCount(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    throw new Error(`layout: ${label} is ${actual}, expected ${expected}`);
  }
}

requireCount(
  'battleParticipantSpec ratings',
  fieldCount(battle.participantSpec.fields, 'ratings'),
  battle.capacities.ratingCount,
);
requireCount(
  'battleParticipantSpec tendencies',
  fieldCount(battle.participantSpec.fields, 'tendencies'),
  battle.capacities.tendencyCount,
);
requireCount(
  'battleRollupRecord counters',
  fieldCount(battle.rollupRecord.fields, 'counters'),
  battleRollupCounters.doubles,
);
requireCount(
  'battleScoring owners',
  fieldCount(battle.scoring.fields, 'owners'),
  battle.capacities.scoringMaxOwners,
);
requireCount(
  'battleScoring addends',
  fieldCount(battle.scoring.fields, 'addends'),
  battle.capacities.scoringMaxAddends * 2,
);
requireCount(
  'battleScoring multipliers',
  fieldCount(battle.scoring.fields, 'multipliers'),
  battle.capacities.scoringMaxMultipliers * 2,
);
requireCount(
  'battleParticipantRecord stats',
  fieldCount(battle.participantRecord.fields, 'stats'),
  capacities.statFields,
);
requireCount(
  'battleTeamRecord stats',
  fieldCount(battle.teamRecord.fields, 'stats'),
  capacities.statFields,
);
for (const [label, names] of [
  ['battle events', battle.events],
  ['battle scoring kinds', battle.scoringKinds],
  ['battle highlight kinds', battle.highlightKinds],
  ['battle participant kinds', battle.participantKinds],
] as const) {
  if (new Set(names).size !== names.length) throw new Error(`layout: duplicate ${label}`);
}

const scoringSourceNames = battle.scoringSources.map((source) => source.name);
if (
  scoringSourceNames.length !== havocScoringSourceSchema.options.length ||
  scoringSourceNames.some((name, index) => name !== havocScoringSourceSchema.options[index])
) {
  throw new Error(
    'layout: battle scoring source order must match havocScoringSourceSchema options (wire order).',
  );
}
const mutationIndexById = new Map<string, number>(
  HAVOC_MUTATION_IDS.map((id, index) => [id, index]),
);
const scoringSourceMutationIndices = battle.scoringSources.map((source) => {
  const index = mutationIndexById.get(source.mutationId);
  if (index === undefined) {
    throw new Error(
      `layout: scoring source ${source.name} names unknown mutation ${source.mutationId}`,
    );
  }
  return index;
});

// Dynamic input sections after the 16-double header: personal fouls for both
// sides, then evidence states for both sides. Each section holds at most
// maxPlayersPerSide entries per side in the TS view length.
const dynamicPersonalFoulsOffset = dynamicHeader.doubles;
const dynamicDoubles =
  dynamicHeader.doubles + 2 * capacities.maxPlayersPerSide + 2 * capacities.maxPlayersPerSide;

const snake = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

interface Scalar {
  readonly name: string;
  readonly value: number;
  /** Rust const name when it differs from the TS name (battle widths). */
  readonly rustName?: string;
}

const scalars: Scalar[] = [
  { name: 'POSSESSION_INPUT_DOUBLES', value: capacities.inputDoubles },
  { name: 'POSSESSION_OUTPUT_DOUBLES', value: capacities.outputDoubles },
  { name: 'POSSESSION_HOOK_DOUBLES', value: capacities.hookDoubles },
  { name: 'POSSESSION_STAT_FIELDS', value: capacities.statFields },
  { name: 'POSSESSION_MAX_UNITS', value: capacities.maxUnits },
  { name: 'POSSESSION_MAX_PLAYERS_PER_SIDE', value: capacities.maxPlayersPerSide },
  { name: 'POSSESSION_STATIC_HEADER_DOUBLES', value: staticHeader.doubles },
  { name: 'POSSESSION_DYNAMIC_HEADER_DOUBLES', value: dynamicHeader.doubles },
  { name: 'POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET', value: dynamicPersonalFoulsOffset },
  { name: 'POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET', value: dynamicHeader.doubles },
  { name: 'POSSESSION_DYNAMIC_DOUBLES', value: dynamicDoubles },
  { name: 'POSSESSION_OUTPUT_HEADER_DOUBLES', value: outputHeader.doubles },
  { name: 'POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET', value: outputHeader.doubles },
  { name: 'POSSESSION_HOOK_SHOT_PLAN_DOUBLES', value: hookShotPlan.doubles },
  { name: 'POSSESSION_HOOK_FOUL_DOUBLES', value: hookFoul.doubles },
  { name: 'BATTLE_EVENT_FIELDS', value: battleEvent.doubles, rustName: 'EVENT_FIELDS' },
  { name: 'BATTLE_SCORING_FIELDS', value: battleScoring.doubles, rustName: 'SCORING_FIELDS' },
  {
    name: 'BATTLE_PARTICIPANT_RECORD_FIELDS',
    value: battleParticipantRecord.doubles,
    rustName: 'PARTICIPANT_RECORD_FIELDS',
  },
  {
    name: 'BATTLE_TEAM_RECORD_FIELDS',
    value: battleTeamRecord.doubles,
    rustName: 'TEAM_RECORD_FIELDS',
  },
  { name: 'BATTLE_ROLLUP_FIELDS', value: battleRollupRecord.doubles, rustName: 'ROLLUP_FIELDS' },
  {
    name: 'BATTLE_ROLLUP_COUNTER_FIELDS',
    value: battleRollupCounters.doubles,
    rustName: 'ROLLUP_COUNTER_FIELDS',
  },
  {
    name: 'BATTLE_HIGHLIGHT_FIELDS',
    value: battleHighlightRecord.doubles,
    rustName: 'HIGHLIGHT_FIELDS',
  },
  {
    name: 'BATTLE_PARTICIPANT_SPEC_FIELDS',
    value: battleParticipantSpec.doubles,
    rustName: 'PARTICIPANT_SPEC_FIELDS',
  },
  { name: 'BATTLE_OUTPUT_HEADER_DOUBLES', value: battleOutputHeader.doubles },
  {
    name: 'BATTLE_MAX_PARTICIPANTS',
    value: battle.capacities.maxParticipants,
    rustName: 'MAX_PARTICIPANTS',
  },
  {
    name: 'BATTLE_MUTATION_COUNT',
    value: battle.capacities.mutationCount,
    rustName: 'MUTATION_COUNT',
  },
  { name: 'BATTLE_RATING_COUNT', value: battle.capacities.ratingCount, rustName: 'RATING_COUNT' },
  {
    name: 'BATTLE_TENDENCY_COUNT',
    value: battle.capacities.tendencyCount,
    rustName: 'TENDENCY_COUNT',
  },
  {
    name: 'BATTLE_CHANNEL_COUNT',
    value: battle.capacities.channelCount,
    rustName: 'CHANNEL_COUNT',
  },
  { name: 'BATTLE_SCRATCH_DOUBLES', value: battle.capacities.scratchDoubles },
  { name: 'BATTLE_MAX_ROLLUPS', value: battle.capacities.maxRollups, rustName: 'MAX_ROLLUPS' },
  {
    name: 'BATTLE_MAX_HIGHLIGHTS',
    value: battle.capacities.maxHighlights,
    rustName: 'MAX_HIGHLIGHTS',
  },
  { name: 'BATTLE_SCORING_MAX_ADDENDS', value: battle.capacities.scoringMaxAddends },
  { name: 'BATTLE_SCORING_MAX_MULTIPLIERS', value: battle.capacities.scoringMaxMultipliers },
  { name: 'BATTLE_SCORING_MAX_OWNERS', value: battle.capacities.scoringMaxOwners },
  { name: 'BATTLE_SCORING_MAX_CONTRIBUTIONS', value: battle.capacities.scoringMaxContributions },
  { name: 'BATTLE_MAGIC', value: battle.capacities.magic },
  { name: 'BATTLE_VERSION', value: battle.capacities.version },
];

interface BlockSpec {
  readonly prefix: string;
  readonly objectName: string;
  readonly typeName: string;
  readonly block: BlockOffsets;
  /** Rust const prefix when it differs from the TS prefix. */
  readonly rustPrefix?: string;
}

const blocks: BlockSpec[] = [
  {
    prefix: 'POSSESSION_STATIC',
    objectName: 'POSSESSION_STATIC_FIELD_OFFSETS',
    typeName: 'PossessionStaticField',
    block: staticHeader,
  },
  {
    prefix: 'POSSESSION_DYNAMIC',
    objectName: 'POSSESSION_DYNAMIC_FIELD_OFFSETS',
    typeName: 'PossessionDynamicField',
    block: dynamicHeader,
  },
  {
    prefix: 'POSSESSION_OUTPUT',
    objectName: 'POSSESSION_OUTPUT_FIELD_OFFSETS',
    typeName: 'PossessionOutputField',
    block: outputHeader,
  },
  {
    prefix: 'POSSESSION_STAT',
    objectName: 'POSSESSION_STAT_FIELD_OFFSETS',
    typeName: 'PossessionStatField',
    block: statBlock,
  },
  {
    prefix: 'POSSESSION_HOOK_SHOT_PLAN',
    objectName: 'POSSESSION_HOOK_SHOT_PLAN_FIELD_OFFSETS',
    typeName: 'PossessionHookShotPlanField',
    block: hookShotPlan,
  },
  {
    prefix: 'POSSESSION_HOOK_FOUL',
    objectName: 'POSSESSION_HOOK_FOUL_FIELD_OFFSETS',
    typeName: 'PossessionHookFoulField',
    block: hookFoul,
  },
  {
    prefix: 'BATTLE_OUTPUT',
    objectName: 'BATTLE_OUTPUT_FIELD_OFFSETS',
    typeName: 'BattleOutputField',
    block: battleOutputHeader,
  },
  {
    prefix: 'BATTLE_EVENT',
    objectName: 'BATTLE_EVENT_FIELD_OFFSETS',
    typeName: 'BattleEventField',
    block: battleEvent,
  },
  {
    prefix: 'BATTLE_SCORING',
    objectName: 'BATTLE_SCORING_FIELD_OFFSETS',
    typeName: 'BattleScoringField',
    block: battleScoring,
  },
  {
    prefix: 'BATTLE_PARTICIPANT_RECORD',
    objectName: 'BATTLE_PARTICIPANT_RECORD_FIELD_OFFSETS',
    typeName: 'BattleParticipantRecordField',
    block: battleParticipantRecord,
  },
  {
    prefix: 'BATTLE_TEAM_RECORD',
    objectName: 'BATTLE_TEAM_RECORD_FIELD_OFFSETS',
    typeName: 'BattleTeamRecordField',
    block: battleTeamRecord,
  },
  {
    prefix: 'BATTLE_ROLLUP_RECORD',
    objectName: 'BATTLE_ROLLUP_RECORD_FIELD_OFFSETS',
    typeName: 'BattleRollupRecordField',
    block: battleRollupRecord,
  },
  {
    prefix: 'BATTLE_ROLLUP_COUNTER',
    objectName: 'BATTLE_ROLLUP_COUNTER_OFFSETS',
    typeName: 'BattleRollupCounterField',
    block: battleRollupCounters,
    rustPrefix: 'ROLLUP',
  },
  {
    prefix: 'BATTLE_HIGHLIGHT_RECORD',
    objectName: 'BATTLE_HIGHLIGHT_RECORD_FIELD_OFFSETS',
    typeName: 'BattleHighlightRecordField',
    block: battleHighlightRecord,
  },
  {
    prefix: 'BATTLE_PARTICIPANT_SPEC',
    objectName: 'BATTLE_PARTICIPANT_SPEC_FIELD_OFFSETS',
    typeName: 'BattleParticipantSpecField',
    block: battleParticipantSpec,
  },
];

const generatedHeader =
  '// AUTO-GENERATED by scripts/sim-wasm/generate-possession-layout.ts.\n' +
  '// Source of truth: possession-layout.ts (hand-written declarative layout).\n' +
  '// Do not edit by hand; regenerate and commit both generated files together.\n';

const kebabSnake = (name: string): string => name.replace(/-/g, '_').toUpperCase();
const kebabCamel = (name: string): string =>
  name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());

function renderTs(): string {
  const lines: string[] = [generatedHeader];
  for (const scalar of scalars) {
    lines.push(`export const ${scalar.name} = ${scalar.value};`);
  }
  lines.push('');
  for (const { prefix, block } of blocks) {
    for (const [name, offset] of block.offsets) {
      lines.push(`export const ${prefix}_${snake(name)} = ${offset};`);
    }
    lines.push('');
  }
  for (const { objectName, typeName, block } of blocks) {
    const entries = [...block.offsets].map(([name, offset]) => `  ${name}: ${offset},`).join('\n');
    lines.push(`export const ${objectName} = {\n${entries}\n} as const;`);
    lines.push(`export type ${typeName} = keyof typeof ${objectName};`);
    lines.push('');
  }
  battle.events.forEach((name, index) => {
    lines.push(`export const BATTLE_EVENT_${kebabSnake(name)} = ${index + 1};`);
  });
  lines.push('');
  const eventEntries = battle.events
    .map((name, index) => `  ${kebabCamel(name)}: ${index + 1},`)
    .join('\n');
  lines.push(`export const BATTLE_EVENT_KINDS = {\n${eventEntries}\n} as const;`);
  const quoted = (values: readonly string[]): string =>
    values.map((value) => `'${value}'`).join(', ');
  lines.push(`export const BATTLE_EVENT_KIND_NAMES = [${quoted(battle.events)}] as const;`);
  lines.push('');
  battle.scoringKinds.forEach((name, index) => {
    lines.push(`export const BATTLE_SCORING_KIND_${kebabSnake(name)} = ${index};`);
  });
  lines.push('');
  const scoringKindEntries = battle.scoringKinds
    .map((name, index) => `  ${kebabCamel(name)}: ${index},`)
    .join('\n');
  lines.push(`export const BATTLE_SCORING_KINDS = {\n${scoringKindEntries}\n} as const;`);
  lines.push(`export const BATTLE_SCORING_KIND_NAMES = [${quoted(battle.scoringKinds)}] as const;`);
  lines.push('');
  battle.highlightKinds.forEach((name, index) => {
    lines.push(`export const BATTLE_HIGHLIGHT_KIND_${kebabSnake(name)} = ${index};`);
  });
  lines.push(
    `export const BATTLE_HIGHLIGHT_KIND_NAMES = [${quoted(battle.highlightKinds)}] as const;`,
  );
  lines.push('');
  battle.participantKinds.forEach((name, index) => {
    lines.push(`export const BATTLE_PARTICIPANT_KIND_${kebabSnake(name)} = ${index};`);
  });
  const participantKindEntries = battle.participantKinds
    .map((name, index) => `  ${name}: ${index},`)
    .join('\n');
  lines.push(`export const BATTLE_PARTICIPANT_KINDS = {\n${participantKindEntries}\n} as const;`);
  lines.push('');
  battle.scoringSources.forEach((source, index) => {
    lines.push(`export const BATTLE_SCORING_SOURCE_${kebabSnake(source.name)} = ${index};`);
  });
  lines.push('');
  lines.push(`export const BATTLE_SCORING_SOURCES = [${quoted(scoringSourceNames)}] as const;`);
  const sourceIndexEntries = scoringSourceNames
    .map((name, index) => `  '${name}': ${index},`)
    .join('\n');
  lines.push(`export const BATTLE_SCORING_SOURCE_INDEX = {\n${sourceIndexEntries}\n} as const;`);
  lines.push(
    `export const BATTLE_SCORING_SOURCE_MUTATION_IDS = [${quoted(
      battle.scoringSources.map((source) => source.mutationId),
    )}] as const;`,
  );
  lines.push(
    `export const BATTLE_SCORING_SOURCE_MUTATION_INDICES = [${scoringSourceMutationIndices.join(
      ', ',
    )}] as const;`,
  );
  lines.push(
    `export const BATTLE_SCORING_SOURCE_OWNERS = [${quoted(
      battle.scoringSources.map((source) => source.owner),
    )}] as const;`,
  );
  lines.push(
    `export const BATTLE_SCORING_SOURCE_ALL_OWNERS = [${battle.scoringSources
      .map((source) => String(source.allOwners ?? false))
      .join(', ')}] as const;`,
  );
  return lines.join('\n');
}

/** Rust integer literal with underscore group separators (e.g. 131_072). */
function rustInt(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '_');
}

function renderRust(): string {
  const lines: string[] = [
    '// AUTO-GENERATED by scripts/sim-wasm/generate-possession-layout.ts.',
    '// Source of truth: possession-layout.ts (hand-written declarative layout).',
    '// Do not edit by hand; regenerate and commit both generated files together.',
    `pub const CAPACITY: usize = ${rustInt(capacities.inputDoubles)};`,
    `pub const OUTPUT_CAPACITY: usize = ${rustInt(capacities.outputDoubles)};`,
    `pub const HOOK_CAPACITY: usize = ${rustInt(capacities.hookDoubles)};`,
    `pub const STAT_FIELDS: usize = ${capacities.statFields};`,
    `pub const MAX_UNITS: usize = ${capacities.maxUnits};`,
    '',
  ];
  for (const scalar of scalars) {
    if (
      scalar.name === 'POSSESSION_INPUT_DOUBLES' ||
      scalar.name === 'POSSESSION_OUTPUT_DOUBLES' ||
      scalar.name === 'POSSESSION_HOOK_DOUBLES' ||
      scalar.name === 'POSSESSION_STAT_FIELDS' ||
      scalar.name === 'POSSESSION_MAX_UNITS'
    )
      continue;
    const rustName = scalar.rustName ?? scalar.name;
    if (rustName === 'BATTLE_MAGIC' || rustName === 'BATTLE_VERSION') {
      lines.push(`pub const ${rustName}: f64 = ${scalar.value}.0;`);
    } else {
      lines.push(`pub const ${rustName}: usize = ${rustInt(scalar.value)};`);
    }
  }
  lines.push('');
  for (const { prefix, block, rustPrefix } of blocks) {
    for (const [name, offset] of block.offsets) {
      lines.push(`pub const ${rustPrefix ?? prefix}_${snake(name)}: usize = ${offset};`);
    }
  }
  lines.push('');
  battle.events.forEach((name, index) => {
    lines.push(`pub const EV_${kebabSnake(name)}: usize = ${index + 1};`);
  });
  battle.scoringKinds.forEach((name, index) => {
    lines.push(`pub const SCORING_KIND_${kebabSnake(name)}: usize = ${index};`);
  });
  battle.highlightKinds.forEach((name, index) => {
    lines.push(`pub const BATTLE_HIGHLIGHT_KIND_${kebabSnake(name)}: usize = ${index};`);
  });
  battle.participantKinds.forEach((name, index) => {
    lines.push(`pub const PARTICIPANT_KIND_${kebabSnake(name)}: u8 = ${index};`);
  });
  battle.scoringSources.forEach((source, index) => {
    lines.push(`pub const SCORING_SOURCE_${kebabSnake(source.name)}: usize = ${index};`);
  });
  lines.push('pub const SCORING_OWNER_SHOOTER: usize = 0;');
  lines.push('pub const SCORING_OWNER_REVERSE: usize = 1;');
  lines.push('pub const SCORING_OWNER_DOUBLE: usize = 2;');
  lines.push(
    `pub const MUTATION_OF_SCORING_SOURCE: [usize; ${battle.scoringSources.length}] = [${scoringSourceMutationIndices.join(', ')}];`,
  );
  const ownerConst = (owner: string): string => `SCORING_OWNER_${owner.toUpperCase()}`;
  lines.push(
    `pub const SCORING_SOURCE_OWNER_KIND: [usize; ${battle.scoringSources.length}] = [${battle.scoringSources
      .map((source) => ownerConst(source.owner))
      .join(', ')}];`,
  );
  lines.push(
    `pub const SCORING_SOURCE_ALL_OWNERS: [bool; ${battle.scoringSources.length}] = [${battle.scoringSources
      .map((source) => String(source.allOwners ?? false))
      .join(', ')}];`,
  );
  return lines.join('\n');
}

const tsTarget = new URL(
  '../../packages/engine/src/sim/wasm/possession-layout.gen.ts',
  import.meta.url,
);
const rsTarget = new URL(
  '../../packages/engine/src/sim/wasm/possession-layout.gen.rs',
  import.meta.url,
);

const tsSource = await format(renderTs(), {
  ...(await resolveConfig(fileURLToPath(tsTarget))),
  parser: 'typescript',
});
const rsSource = renderRust();
const outputs: [URL, string][] = [
  [tsTarget, tsSource],
  [rsTarget, rsSource],
];

if (process.argv.includes('--check')) {
  for (const [target, expected] of outputs) {
    let actual = '';
    try {
      actual = readFileSync(target, 'utf8');
    } catch {
      actual = '';
    }
    if (actual !== expected) {
      throw new Error(
        `Generated layout ${fileURLToPath(target)} is stale. ` +
          'Run bun scripts/sim-wasm/generate-possession-layout.ts and commit the result.',
      );
    }
  }
  console.log('Possession layout generated files match possession-layout.ts.');
} else {
  for (const [target, source] of outputs) {
    writeFileSync(target, source);
    console.log(`Wrote ${fileURLToPath(target)}`);
  }
}
