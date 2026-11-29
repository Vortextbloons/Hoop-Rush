import {
  assignedPortraitId,
  findPortrait,
  loadPortraitLibrary,
  type PortraitId,
  type PortraitLibrary,
  type PortraitLibraryEntry,
} from '@hoop-rush/data-contracts';
import { staticAsset } from '#lib/asset-url.js';

/**
 * Published portrait library generation. Bump together with
 * `versions.library_version` in `tools/portrait-factory/config/factory.toml`
 * when the factory publishes a new generation.
 */
export const PORTRAIT_LIBRARY_VERSION = 'v1';

const LIBRARY_DIRECTORY = `portraits/${PORTRAIT_LIBRARY_VERSION}`;

export interface PortraitAssetUrls {
  readonly portrait: string;
  readonly mask: string;
}

/**
 * Served URL for a path stored in the portrait manifest. Manifest paths are
 * relative to the manifest's own directory, which is `static/portraits/<version>/`.
 */
export function portraitAssetUrl(relativePath: string): string {
  return staticAsset(`${LIBRARY_DIRECTORY}/${relativePath.replace(/^\/+/, '')}`);
}

export function portraitManifestUrl(): string {
  return portraitAssetUrl('portraits-manifest.json');
}

let libraryPromise: Promise<PortraitLibrary> | null = null;

/** Loads the library manifest once; it is small and never contains image bytes. */
export function getPortraitLibrary(): Promise<PortraitLibrary> {
  if (libraryPromise === null) {
    libraryPromise = loadPortraitLibrary(portraitManifestUrl());
    libraryPromise.catch(() => {
      libraryPromise = null;
    });
  }
  return libraryPromise;
}

export function clearPortraitLibraryCache(): void {
  libraryPromise = null;
}

export function portraitAssetUrls(entry: PortraitLibraryEntry): PortraitAssetUrls {
  return { portrait: portraitAssetUrl(entry.portrait), mask: portraitAssetUrl(entry.mask) };
}

/** Portrait and mask URLs for an assigned id, or null when the library lacks it. */
export async function resolvePortraitAssets(id: PortraitId): Promise<PortraitAssetUrls | null> {
  const library = await getPortraitLibrary();
  const entry = findPortrait(library, id);
  return entry === null ? null : portraitAssetUrls(entry);
}

export interface PortraitAssignment {
  readonly playerId: string;
  readonly portraitId?: PortraitId | null;
}

/**
 * The library entry for a player's permanent assignment.
 *
 * The assigned id is a fixed library slot, so it never moves as the library
 * grows. A development release may not carry that slot yet; in that case the
 * slot is folded into the published range so early builds still show a face.
 * Once the library carries the assigned slot, every player sits on it.
 */
export function portraitEntryFor(
  library: PortraitLibrary,
  assignment: PortraitAssignment,
): PortraitLibraryEntry | null {
  const count = library.portraits.length;
  if (count === 0) return null;
  const assigned = assignedPortraitId({
    playerId: assignment.playerId,
    portraitId: assignment.portraitId ?? undefined,
  });
  const exact = findPortrait(library, assigned);
  if (exact !== null) return exact;
  const sequence = Number(assigned.slice('portrait_'.length));
  const index = Number.isFinite(sequence) ? (sequence - 1) % count : 0;
  return library.portraits[index] ?? null;
}
