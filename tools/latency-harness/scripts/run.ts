import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const harnessDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function run(command: string[], cwd: string, env: Record<string, string>): Promise<number> {
  const proc = Bun.spawn(command, {
    cwd,
    env: { ...process.env, ...env },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  return proc.exited;
}

async function output(command: string[], cwd: string): Promise<string> {
  const proc = Bun.spawn(command, { cwd, stdout: 'pipe', stderr: 'pipe' });
  const text = await new Response(proc.stdout).text();
  await proc.exited;
  return text;
}

async function supabaseStatus(): Promise<Record<string, string>> {
  const text = await output(['supabase', 'status'], harnessDir);
  const result: Record<string, string> = {};
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') result[key] = value;
    }
    return result;
  } catch {
    for (const line of text.split(/\r?\n/)) {
      const match = /^([A-Z0-9_]+):\s*(.+)$/.exec(line.trim());
      if (match) result[match[1] ?? ''] = (match[2] ?? '').trim();
    }
    return result;
  }
}

const status = await supabaseStatus();
const anonKey = status['ANON_KEY'];
if (!status['API_URL'] || !anonKey) {
  console.error('Local Supabase stack is not ready. Run `supabase start` first.');
  process.exit(1);
}

const containers = (await output(['docker', 'ps', '--format', '{{.Names}}'], harnessDir))
  .split(/\r?\n/)
  .map((name) => name.trim());
const dbContainer = containers.find((name) => /^supabase_db_/.test(name));
const suffix = dbContainer?.replace(/^supabase_db_/, '');
if (!suffix) {
  console.error('No local Supabase database container found. Run `supabase start` first.');
  process.exit(1);
}

const env: Record<string, string> = {
  SUPABASE_NETWORK: process.env.SUPABASE_NETWORK ?? `supabase_network_${suffix}`,
  SUPABASE_URL: process.env.SUPABASE_URL ?? `http://supabase_kong_${suffix}:8000`,
  SUPABASE_ANON_KEY: anonKey,
  DATABASE_URL:
    process.env.DATABASE_URL ?? `postgres://postgres:postgres@supabase_db_${suffix}:5432/postgres`,
  TRANSPORTS: process.env.TRANSPORTS ?? 'cdc,broadcast',
  PAIR_MATRIX: process.env.PAIR_MATRIX ?? '1,4,8',
  MESSAGES_PER_PAIR: process.env.MESSAGES_PER_PAIR ?? '20',
  WARMUP_PER_PAIR: process.env.WARMUP_PER_PAIR ?? '3',
  PAYLOAD_BYTES: process.env.PAYLOAD_BYTES ?? '0',
  EVENT_TIMEOUT_MS: process.env.EVENT_TIMEOUT_MS ?? '8000',
  DEBUG: process.env.DEBUG ?? '0',
};

const exitCode = await run(
  [
    'docker',
    'compose',
    'up',
    '--build',
    '--abort-on-container-exit',
    '--exit-code-from',
    'latency-harness',
  ],
  harnessDir,
  env,
);
if (exitCode !== 0) process.exit(exitCode);
console.log(
  `Results: ${resolve(harnessDir, 'results/latest.md')} and ${resolve(harnessDir, 'results/latest.json')}`,
);
