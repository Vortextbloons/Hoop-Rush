import { UsageError } from '../args.ts';
import {
  LAB_CATALOG,
  RELATED_ENGINE_HARNESSES,
  labCatalogEntry,
  type LabCatalogEntry,
} from '../lab-catalog.ts';
import { makeReport, type CliReport } from '../report.ts';
import { commandHelp, declaredOptions } from '../registry/core.ts';
import { labCommands } from '../registry/lab.ts';

function optionSummary(entry: LabCatalogEntry): string[] {
  const spec = labCommands.find((command) => command.name === entry.command);
  if (spec === undefined) return [];
  return Object.entries(declaredOptions(spec)).map(([name, isString]) =>
    isString ? `--${name} <value>` : `--${name}`,
  );
}

function entryPayload(entry: LabCatalogEntry): Record<string, unknown> {
  return {
    id: entry.id,
    command: entry.command,
    title: entry.title,
    kind: entry.kind,
    temporary: entry.temporary,
    summary: entry.summary,
    systems: [...entry.systems],
    output: [...entry.output],
    smokeArgs: entry.smokeArgs === null ? null : [...entry.smokeArgs],
    examples: [...entry.examples],
    options: optionSummary(entry),
  };
}

export function labOverview(
  args: { verbose?: boolean; extraTokens?: readonly string[] } = {},
): CliReport {
  const extra = args.extraTokens ?? [];
  if (extra.length > 0) {
    throw new UsageError(
      `unknown lab "${extra.join(' ')}"; try "lab" for the catalog or "lab info <lab>" for details`,
    );
  }
  const registered = labCommands.filter(
    (command) => command.name === 'lab' || command.name.startsWith('lab '),
  );
  const registeredNames = new Set(registered.map((command) => command.name));
  const catalogNames = new Set(LAB_CATALOG.map((entry) => entry.command));
  const missingCatalog = registered
    .filter((command) => !catalogNames.has(command.name))
    .map((command) => command.name);
  const missingRegistry = LAB_CATALOG.filter((entry) => !registeredNames.has(entry.command)).map(
    (entry) => entry.command,
  );
  const missingHelp = registered
    .filter((command) => command.help === undefined || command.help.trim() === '')
    .map((command) => command.name);
  const failures: string[] = [
    ...missingCatalog.map((name) => `registered command missing from lab catalog: ${name}`),
    ...missingRegistry.map((name) => `lab catalog entry is not registered: ${name}`),
    ...missingHelp.map((name) => `registered lab command has no help entry: ${name}`),
  ];
  const experiments = LAB_CATALOG.filter((entry) => entry.kind === 'experiment');
  const tools = LAB_CATALOG.filter((entry) => entry.kind === 'tool');
  const details: string[] = [
    `Lab Catalog — ${String(experiments.length)} experiment(s) · ${String(tools.length)} tool(s) · ${String(registered.length)} registered · wiring ${failures.length === 0 ? 'OK' : 'FAILED'}`,
  ];

  const describe = (entry: LabCatalogEntry): string[] => {
    const narrow = entry.id.padEnd(20);
    const lines = [
      `  ${narrow} ${entry.temporary ? '[temporary] ' : ''}${entry.summary}`,
      `  ${' '.repeat(20)} systems: ${entry.systems.length === 0 ? '—' : entry.systems.join(', ')}`,
    ];
    if (args.verbose === true) {
      lines.push(`  ${' '.repeat(20)} declares: ${optionSummary(entry).join(' ')}`);
      lines.push(`  ${' '.repeat(20)} output: ${entry.output.join('; ')}`);
      lines.push(
        `  ${' '.repeat(20)} smoke:  ${entry.smokeArgs === null ? '—' : `bun run hoop-rush ${entry.command} ${entry.smokeArgs.join(' ')} --format json`}`,
      );
      for (const example of entry.examples) lines.push(`  ${' '.repeat(20)} example: ${example}`);
    } else if (entry.smokeArgs !== null) {
      lines.push(
        `  ${' '.repeat(20)} smoke:  bun run hoop-rush ${entry.command} ${entry.smokeArgs.join(' ')}`,
      );
    }
    return lines;
  };

  details.push('', 'Experiments:');
  for (const entry of experiments) details.push(...describe(entry));
  details.push('', 'Lab tooling:');
  for (const entry of tools) details.push(...describe(entry));
  details.push('', 'Related engine harnesses:');
  for (const harness of RELATED_ENGINE_HARNESSES) {
    details.push(`  ${harness.command.padEnd(20)} ${harness.summary}`);
  }
  details.push(
    '',
    'Quick smoke everything: bun run hoop-rush lab smoke',
    'Inspect one lab:         bun run hoop-rush lab info <lab>',
  );

  const payload = {
    schemaVersion: 1,
    command: 'lab',
    wiring: {
      ok: failures.length === 0,
      registeredCount: registered.length,
      experiments: experiments.length,
      tools: tools.length,
      missingCatalog,
      missingRegistry,
      missingHelp,
    },
    experiments: experiments.map(entryPayload),
    tools: tools.map(entryPayload),
    related: RELATED_ENGINE_HARNESSES.map((entry) => ({ ...entry })),
  };

  return makeReport('lab', { verbose: args.verbose === true }, { details, failures, payload });
}

export function labInfo(args: { id?: string; verbose?: boolean } = {}): CliReport {
  const rawId = args.id?.trim();
  if (rawId === undefined || rawId === '') {
    throw new UsageError('lab info requires a lab id (try: bun run hoop-rush lab)');
  }
  const entry = labCatalogEntry(rawId);
  if (entry === undefined) {
    const ids = LAB_CATALOG.map((candidate) => candidate.id).join(', ');
    throw new UsageError(`unknown lab "${rawId}" (known: ${ids})`);
  }
  const spec = labCommands.find((command) => command.name === entry.command);
  if (spec === undefined) {
    throw new UsageError(`lab "${entry.id}" is cataloged but not registered in the CLI`);
  }
  const options = declaredOptions(spec);
  const help = spec.help ?? commandHelp(spec);
  const smokeCommand =
    entry.smokeArgs === null
      ? null
      : `bun run hoop-rush ${entry.command} ${entry.smokeArgs.join(' ')} --format json`;
  const details: string[] = [
    `${entry.command} — ${entry.title}${entry.temporary ? ' (temporary experiment)' : ''}`,
    `Purpose: ${entry.summary}`,
    `Systems: ${entry.systems.length === 0 ? '—' : entry.systems.join(', ')}`,
    `Output: ${entry.output.join('; ')}`,
    `Options: ${Object.entries(options)
      .map(([name, isString]) => (isString ? `--${name} <value>` : `--${name}`))
      .join(' ')}`,
    `Smoke: ${smokeCommand ?? '—'}`,
    'Examples:',
    ...entry.examples.map((example) => `  ${example}`),
    'Help:',
    ...help.split('\n'),
  ];
  if (args.verbose === true) {
    details.push('Output sections:');
    for (const section of entry.output) details.push(`  - ${section}`);
  }
  const payload = {
    schemaVersion: 1,
    command: 'lab info',
    lab: {
      ...entryPayload(entry),
      help,
      options: options,
    },
  };
  return makeReport(
    'lab info',
    { lab: entry.id, verbose: args.verbose === true },
    { details, payload },
  );
}
