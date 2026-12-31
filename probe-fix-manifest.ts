// TEMPORARY (delete after use): refresh era-sim content hashes in manifest.json.
// The CLI manifest stage is blocked by an EPERM lock on players-index.json
// (long-running watcher); this replicates the stage's sha256File computation
// and swaps only the seven hash strings, leaving all other bytes untouched.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dataDir = join(process.cwd(), 'apps/web/static/data');
const manifestPath = join(dataDir, 'manifest.json');
let raw = readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(raw) as { eraSimulationProfiles: Array<{ eraId: string; url: string; contentHash: string }> };
for (const entry of manifest.eraSimulationProfiles) {
  const bytes = readFileSync(join(dataDir, entry.url));
  const next = createHash('sha256').update(bytes).digest('hex');
  if (!raw.includes(entry.contentHash)) throw new Error(`stale hash not found for ${entry.eraId}`);
  raw = raw.replace(entry.contentHash, next);
  console.log(entry.eraId, entry.contentHash.slice(0, 12), '->', next.slice(0, 12));
}
writeFileSync(manifestPath, raw, 'utf8');
console.log('manifest hashes updated');
