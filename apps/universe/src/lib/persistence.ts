/**
 * Browser-only persistence entry point for the Universe edition app.
 *
 * Constructs the fresh `UniverseEditionDatabase` with the edition's explicit
 * database name and hands out a singleton repository. The legacy database
 * class is never imported or opened: this edition's saves, history, and
 * profile live entirely apart from it.
 *
 * Callers must invoke `getUniversePersistence()` from browser code only
 * (e.g. inside `onMount`); there is deliberately no server-side fallback.
 * Listing screens read summaries/history rows through the repository and
 * never load full run states.
 */
import {
  DexieUniverseEditionRepository,
  UNIVERSE_EDITION_DATABASE_NAME,
  UniverseEditionDatabase,
  universeEditionScopeOfKind,
} from '@hoop-rush/persistence';
import { EDITION_DB_NAME } from '#lib/edition.ts';

export { UNIVERSE_EDITION_DATABASE_NAME, universeEditionScopeOfKind };
export {
  readEditionJson,
  readEditionSessionJson,
  readEditionSessionText,
  readEditionText,
  removeEditionText,
  writeEditionJson,
  writeEditionSessionJson,
  writeEditionSessionText,
  writeEditionText,
} from '#lib/saves/storage.ts';
export type { EditionStorageLike } from '#lib/saves/storage.ts';

/** Database name this app opens; asserted identical to the persistence layer's. */
export const UNIVERSE_EDITION_DB_NAME = EDITION_DB_NAME;

if (UNIVERSE_EDITION_DB_NAME !== UNIVERSE_EDITION_DATABASE_NAME) {
  throw new Error(
    `Universe edition database name mismatch: app uses ${UNIVERSE_EDITION_DB_NAME}, persistence layer expects ${UNIVERSE_EDITION_DATABASE_NAME}`,
  );
}

export interface UniversePersistence {
  db: UniverseEditionDatabase;
  repository: DexieUniverseEditionRepository;
}

let cached: UniversePersistence | null = null;

/**
 * Singleton persistence handle (database + repository over it), created on
 * first browser call. Throws with a clear message outside a browser-like
 * environment instead of failing obscurely inside Dexie.
 */
export function getUniversePersistence(): UniversePersistence {
  if (cached !== null) return cached;
  if (typeof indexedDB === 'undefined') {
    throw new Error('Universe edition persistence requires a browser with IndexedDB support');
  }
  const db = new UniverseEditionDatabase(EDITION_DB_NAME);
  cached = { db, repository: new DexieUniverseEditionRepository(db) };
  return cached;
}

/**
 * Run ids currently selected as some scope's active pointer, read from the
 * tiny `active` rows only — never from full run payloads. Listing screens
 * use this to badge the active save without loading any run state.
 * Unreadable/corrupt pointer rows are skipped.
 */
export async function listActiveRunIds(): Promise<Set<string>> {
  const { db } = getUniversePersistence();
  const runIds = new Set<string>();
  try {
    for (const row of await db.active.toArray()) {
      const runId = (row as { runId?: unknown }).runId;
      if (typeof runId === 'string' && runId !== '') runIds.add(runId);
    }
  } catch {
    // A damaged pointer table must not hide healthy saves; the shelf still
    // lists every summary, just without Active badges.
  }
  return runIds;
}

/** Display-ready message for a persistence failure caught by a screen. */
export function persistenceErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  return 'Something went wrong while talking to this edition’s storage. Your saves were not changed.';
}

/** Closes the shared database and clears the singleton (tests, teardown). */
export function disposeUniversePersistence(): void {
  if (cached === null) return;
  cached.db.close();
  cached = null;
}
