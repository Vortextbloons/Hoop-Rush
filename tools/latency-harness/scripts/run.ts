import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';if (!status['API_URL'] || !anonKey) {
  console.error('Local Supabase stack is not ready. Run `supabase start` first.');
  process.exit(1);
}if (!suffix) {
  console.error('No local Supabase database container found. Run `supabase start` first.');
  process.exit(1);
}if (exitCode !== 0) process.exit(exitCode);
console.log(
  `Results: ${resolve(harnessDir, 'results/latest.md')} and ${resolve(harnessDir, 'results/latest.json')}`,
);
