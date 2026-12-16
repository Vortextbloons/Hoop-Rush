// Generates the possession-trip ABI constants from the declarative layout in
// `packages/engine/src/sim/wasm/possession-layout.ts`:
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
  POSSESSION_TRIP_LAYOUT as layout,
  type PossessionLayoutField,
} from '../../packages/engine/src/sim/wasm/possession-layout.ts';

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
];

interface BlockSpec {
  readonly prefix: string;
  readonly objectName: string;
  readonly typeName: string;
  readonly block: BlockOffsets;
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
];

const generatedHeader =
  '// AUTO-GENERATED by scripts/sim-wasm/generate-possession-layout.ts.\n' +
  '// Source of truth: possession-layout.ts (hand-written declarative layout).\n' +
  '// Do not edit by hand; regenerate and commit both generated files together.\n';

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
    lines.push(`pub const ${scalar.name}: usize = ${rustInt(scalar.value)};`);
  }
  lines.push('');
  for (const { prefix, block } of blocks) {
    for (const [name, offset] of block.offsets) {
      lines.push(`pub const ${prefix}_${snake(name)}: usize = ${offset};`);
    }
  }
  lines.push('');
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
