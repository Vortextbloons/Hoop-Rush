import { z } from 'zod';
import { fnv1a32 } from './season-hash.ts';

/**
 * Compact runtime contract for the pre-generated fictional player portraits.
 *
 * `tools/portrait-factory` writes this manifest beside the published assets.
 * Every path in an entry is relative to the manifest's own directory, so the
 * library can move between hosts without rewriting entries.
 */
export const PORTRAIT_LIBRARY_SCHEMA_VERSION = 1;

/** Permanent portrait identity, for example `portrait_001234`. */
export const portraitIdSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^portrait_\d+$/, 'portrait ids look like portrait_000001');
export type PortraitId = z.infer<typeof portraitIdSchema>;

/**
 * Appearance taxonomy ids recorded by the factory (skin tone, hairstyle, ...).
 * The game only uses them for character-creation filters, so the shape stays a
 * plain category-to-variation map instead of mirroring the taxonomy here.
 */
export const portraitAppearanceSchema = z.record(
  z.string().min(1).max(32),
  z.string().min(1).max(64),
);
export type PortraitAppearance = z.infer<typeof portraitAppearanceSchema>;

export const portraitLibraryEntrySchema = z
  .object({
    id: portraitIdSchema,
    /** Published RGBA portrait, relative to the manifest's directory. */
    portrait: z.string().min(1).max(512),
    /** Jersey coverage mask for the same portrait, relative to the manifest's directory. */
    mask: z.string().min(1).max(512),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    bytes: z.number().int().nonnegative(),
    maskBytes: z.number().int().nonnegative(),
    appearance: portraitAppearanceSchema,
  })
  .strict();
export type PortraitLibraryEntry = z.infer<typeof portraitLibraryEntrySchema>;

export const portraitLibrarySchema = z
  .object({
    schemaVersion: z.literal(PORTRAIT_LIBRARY_SCHEMA_VERSION),
    /** Asset namespace shared by every library release; part of the cache key. */
    namespace: z.string().min(1).max(64),
    libraryVersion: z.string().min(1).max(16),
    assetBase: z.string().min(1).max(64),
    count: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    portraits: z.array(portraitLibraryEntrySchema),
  })
  .superRefine((library, context) => {
    if (library.count !== library.portraits.length) {
      context.addIssue({
        code: 'custom',
        path: ['count'],
        message: 'portrait count does not match the entries',
      });
    }
  });
export type PortraitLibrary = z.infer<typeof portraitLibrarySchema>;

const libraryIndexes = new WeakMap<
  PortraitLibrary,
  ReadonlyMap<PortraitId, PortraitLibraryEntry>
>();

/** Id lookup without rescanning the 20,000-entry list on every avatar. */
export function portraitLibraryIndex(
  library: PortraitLibrary,
): ReadonlyMap<PortraitId, PortraitLibraryEntry> {
  const cached = libraryIndexes.get(library);
  if (cached !== undefined) return cached;
  const index = new Map<PortraitId, PortraitLibraryEntry>();
  for (const entry of library.portraits) index.set(entry.id, entry);
  libraryIndexes.set(library, index);
  return index;
}

export function findPortrait(
  library: PortraitLibrary,
  id: PortraitId,
): PortraitLibraryEntry | null {
  return portraitLibraryIndex(library).get(id) ?? null;
}

/**
 * Fixed portrait id space, one id per library slot forever. 20,000 matches the
 * factory target; a library release only appends, so an id above the current
 * release renders a fallback until that release ships.
 */
export const PORTRAIT_LIBRARY_CAPACITY = 20_000;

/**
 * Stable portrait id for a player identity. The derivation is the permanent
 * fallback for records created before ids were recorded, so it must not change:
 * bump the version marker instead of editing the material.
 */
export function portraitIdForPlayer(playerId: string): PortraitId {
  const slot = fnv1a32(`hoop-rush-portrait-v1\u0000${playerId}`) % PORTRAIT_LIBRARY_CAPACITY;
  return portraitIdSchema.parse(`portrait_${String(slot + 1).padStart(6, '0')}`);
}

/** The recorded assignment when present, otherwise the stable derivation. */
export function assignedPortraitId(record: {
  readonly playerId: string;
  readonly portraitId?: PortraitId | undefined;
}): PortraitId {
  return record.portraitId ?? portraitIdForPlayer(record.playerId);
}
