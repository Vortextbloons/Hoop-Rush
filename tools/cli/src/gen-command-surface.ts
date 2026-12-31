import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderText } from './report.ts';
import { COMMON_OPTIONS } from './registry/core.ts';
import { COMMANDS, buildHelpText } from './registry/index.ts';
import type { CliReport } from './report.ts';

const FIXTURES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');

const options: Record<string, Record<string, string>> = {};
for (const command of COMMANDS) {
  options[command.name] = { ...command.options, ...COMMON_OPTIONS };
}

const helpReport: CliReport = {
  schemaVersion: 1,
  command: 'help',
  ok: true,
  exitCode: 0,
  input: {},
  details: [buildHelpText(COMMANDS).trimEnd()],
  failures: [],
};

writeFileSync(
  resolve(FIXTURES_DIR, 'command-options.json'),
  `${JSON.stringify(options, null, 2)}\n`,
);
writeFileSync(resolve(FIXTURES_DIR, 'help.txt'), `${renderText(helpReport)}\n`);
console.log(`wrote ${String(COMMANDS.length)} command option sets + help surface`);
