import {
  CLASSIC_DRAFT_SCHEMA_VERSION,
  type ClassicDraftCatalog,
  type ClassicDraftState,
  type HoopRushManifest,
  type PlayersIndex,
  type PlayersIndexEntry,
  type Seed,
} from '@hoop-rush/data-contracts';
import { challengeRepository } from '#lib/features/challenge/challenge-repo.js';
import { sortDraftRows, type DraftPresentation } from '#lib/draft-presentation.js';
import { generateSeed } from '#lib/quick-play-url.js';
function franchiseEraKey(franchiseId: string, eraId: string): string {
  return `${franchiseId}/${eraId}`;
}
const franchiseEraBucketCache = new WeakMap<
  PlayersIndex,
  ReadonlyMap<string, PlayersIndexEntry[]>
>();
function buildFranchiseEraBuckets(index: PlayersIndex): ReadonlyMap<string, PlayersIndexEntry[]> {
  const cached = franchiseEraBucketCache.get(index);
  if (cached) return cached;
  const mutable = new Map<string, PlayersIndexEntry[]>();
  for (const p of index.players) {
    const key = franchiseEraKey(p.franchiseId, p.eraId);
    const bucket = mutable.get(key);
    if (bucket) {
      bucket.push(p);
    } else {
      mutable.set(key, [p]);
    }
  }
  const buckets: ReadonlyMap<string, PlayersIndexEntry[]> = mutable;
  franchiseEraBucketCache.set(index, buckets);
  return buckets;
}
export function buildClassicCatalog(
  manifest: HoopRushManifest,
  index: PlayersIndex,
): ClassicDraftCatalog {
  const buckets = buildFranchiseEraBuckets(index);
  return manifest.pools.map((pair) => ({
    franchiseId: pair.franchiseId,
    eraId: pair.eraId,
    players: (buckets.get(franchiseEraKey(pair.franchiseId, pair.eraId)) ?? []).map((p) => ({
      playerId: p.playerId,
      positions: [...p.positionsPlayable],
    })),
  }));
}
export function classicPoolRows(
  index: PlayersIndex,
  pair: {
    franchiseId: string;
    eraId: string;
  },
  presentation: DraftPresentation,
): PlayersIndexEntry[] {
  const buckets = buildFranchiseEraBuckets(index);
  return sortDraftRows(
    buckets.get(franchiseEraKey(pair.franchiseId, pair.eraId)) ?? [],
    presentation,
  );
}
export async function saveClassicDraftState(draft: ClassicDraftState): Promise<void> {
  await challengeRepository.saveClassicDraft({
    recordId: 'classic-draft',
    saveSchemaVersion: CLASSIC_DRAFT_SCHEMA_VERSION,
    draft,
  });
}
export async function loadClassicDraftState(): Promise<ClassicDraftState | null> {
  const record = await challengeRepository.loadClassicDraft();
  return record?.draft ?? null;
}
export async function clearClassicDraftState(): Promise<void> {
  await challengeRepository.clearClassicDraft();
}
export function classicDraftSeed(): Seed {
  return generateSeed();
}
