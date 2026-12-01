import {
  HOOP_LEGACY_SAVE_SCHEMA_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT,
  HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION,
  HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES,
  hoopLegacyUniverseBundleSchema,
  hoopLegacyUniverseNameSchema,
  idSchema,
  isHoopLegacyUnavailableUniverseLibraryEntry,
  type HoopLegacyBundleImportResult,
  type HoopLegacyUniverseBundle,
  type HoopLegacyUniverseLibraryEntry,
  type HoopLegacyUniverseLibraryItem,
  type HoopLegacyUniverseLibraryMetadata,
} from '@hoop-rush/data-contracts';
import { createHoopLegacyUniverse } from './universe.ts';
import type { CreateHoopLegacyUniverseInput, HoopLegacyUniverseSnapshot } from './universe.ts';
import type { HoopLegacyUniverseRepositoryPort } from './ports.ts';

/**
 * Narrow persistence boundary for the local universe library. The Dexie
 * repository satisfies it structurally; this package never imports persistence.
 */
export interface HoopLegacyLibraryRepositoryPort {
  list(): Promise<HoopLegacyUniverseLibraryItem[]>;
  saveMetadata(
    metadata: HoopLegacyUniverseLibraryMetadata,
  ): Promise<HoopLegacyUniverseLibraryEntry>;
  setArchived(input: {
    readonly universeId: string;
    readonly archived: boolean;
    readonly updatedAtIso: string;
  }): Promise<HoopLegacyUniverseLibraryEntry>;
  exportBundle(universeId: string, exportedAtIso: string): Promise<HoopLegacyUniverseBundle | null>;
  importBundle(
    bundle: HoopLegacyUniverseBundle,
    importedAtIso: string,
  ): Promise<HoopLegacyBundleImportResult>;
}

export interface HoopLegacyLibraryDependencies {
  readonly repository: HoopLegacyLibraryRepositoryPort;
  readonly nowIso?: () => string;
}

export interface HoopLegacyLibraryCreationDependencies {
  readonly universe: HoopLegacyUniverseRepositoryPort;
  readonly library: HoopLegacyLibraryRepositoryPort;
  readonly nowIso?: () => string;
}

export interface CreateHoopLegacyUniverseInLibraryInput extends CreateHoopLegacyUniverseInput {
  readonly name: string;
}

export interface HoopLegacyUniverseLibraryCreation {
  readonly snapshot: HoopLegacyUniverseSnapshot;
  readonly entry: HoopLegacyUniverseLibraryEntry;
}

export interface ListHoopLegacyUniversesInput {
  /** Archived universes stay listed by default so the player can resume them. */
  readonly includeArchived?: boolean;
}

export interface ArchiveHoopLegacyUniverseInput {
  readonly universeId: string;
}

export interface ExportHoopLegacyUniverseInput {
  readonly universeId: string;
}

export interface HoopLegacyUniverseExport {
  readonly bundle: HoopLegacyUniverseBundle;
  readonly json: string;
  readonly fileName: string;
  readonly byteLength: number;
}

export interface ImportHoopLegacyUniverseInput {
  /** Raw JSON text from a file picker or share sheet. */
  readonly json: string;
}

export type HoopLegacyUniverseImportRejectionReason =
  'too-large' | 'malformed' | 'unsupported' | 'invalid' | 'conflict';

export type HoopLegacyUniverseImportResult =
  | {
      readonly status: 'imported';
      readonly entry: HoopLegacyUniverseLibraryEntry;
      readonly bundle: HoopLegacyUniverseBundle;
    }
  | {
      readonly status: 'rejected';
      readonly reason: HoopLegacyUniverseImportRejectionReason;
      readonly message: string;
      readonly diagnostics?: readonly string[];
      readonly conflictingIds?: readonly string[];
    };

function nowIsoOf(dependencies: { readonly nowIso?: () => string }): string {
  return (dependencies.nowIso ?? (() => new Date().toISOString()))();
}

function bundleByteLength(json: string): number {
  return new TextEncoder().encode(json).byteLength;
}

function exportFileName(name: string, seasonKey: string): string {
  const slug =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '') || 'hoop-legacy';
  return `${slug}-${seasonKey}.hoop-legacy.json`;
}

function rejection(
  reason: HoopLegacyUniverseImportRejectionReason,
  message: string,
  details: {
    readonly diagnostics?: readonly string[];
    readonly conflictingIds?: readonly string[];
  } = {},
): HoopLegacyUniverseImportResult {
  return {
    status: 'rejected',
    reason,
    message,
    ...(details.diagnostics === undefined ? {} : { diagnostics: details.diagnostics }),
    ...(details.conflictingIds === undefined ? {} : { conflictingIds: details.conflictingIds }),
  };
}

/**
 * Creates a universe through the existing foundation command, then registers
 * its local picker label. The universe remains readable if the label write is
 * interrupted because listing derives a default label from the save.
 */
export async function createHoopLegacyUniverseInLibrary(
  input: CreateHoopLegacyUniverseInLibraryInput,
  dependencies: HoopLegacyLibraryCreationDependencies,
): Promise<HoopLegacyUniverseLibraryCreation> {
  const { name, ...createInput } = input;
  const validatedName = hoopLegacyUniverseNameSchema.parse(name);
  const snapshot = await createHoopLegacyUniverse(createInput, {
    repository: dependencies.universe,
  });
  const entry = await dependencies.library.saveMetadata({
    universeId: snapshot.universe.universeId,
    name: validatedName,
    archived: false,
    updatedAtIso: nowIsoOf(dependencies),
  });
  return { snapshot, entry };
}

export async function listHoopLegacyUniverses(
  input: ListHoopLegacyUniversesInput,
  dependencies: HoopLegacyLibraryDependencies,
): Promise<HoopLegacyUniverseLibraryItem[]> {
  const entries = await dependencies.repository.list();
  return input.includeArchived === false
    ? entries.filter(
        (entry) => isHoopLegacyUnavailableUniverseLibraryEntry(entry) || !entry.archived,
      )
    : entries;
}

export async function archiveHoopLegacyUniverse(
  input: ArchiveHoopLegacyUniverseInput,
  dependencies: HoopLegacyLibraryDependencies,
): Promise<HoopLegacyUniverseLibraryEntry> {
  return dependencies.repository.setArchived({
    universeId: idSchema.parse(input.universeId),
    archived: true,
    updatedAtIso: nowIsoOf(dependencies),
  });
}

export async function resumeHoopLegacyUniverse(
  input: ArchiveHoopLegacyUniverseInput,
  dependencies: HoopLegacyLibraryDependencies,
): Promise<HoopLegacyUniverseLibraryEntry> {
  return dependencies.repository.setArchived({
    universeId: idSchema.parse(input.universeId),
    archived: false,
    updatedAtIso: nowIsoOf(dependencies),
  });
}

/** Serializes one complete universe, including completed-season history. */
export async function exportHoopLegacyUniverse(
  input: ExportHoopLegacyUniverseInput,
  dependencies: HoopLegacyLibraryDependencies,
): Promise<HoopLegacyUniverseExport> {
  const universeId = idSchema.parse(input.universeId);
  const bundle = await dependencies.repository.exportBundle(universeId, nowIsoOf(dependencies));
  if (bundle === null) {
    throw new Error(`Hoop Legacy universe ${universeId} does not exist`);
  }
  const json = JSON.stringify(bundle);
  const byteLength = bundleByteLength(json);
  if (byteLength > HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES) {
    throw new Error(
      `Hoop Legacy backup is ${String(byteLength)} bytes, above the ${String(HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES)} byte limit`,
    );
  }
  return {
    bundle,
    json,
    fileName: exportFileName(bundle.name, bundle.universe.seasonKey),
    byteLength,
  };
}

/**
 * Validates a portable document before the repository sees it. A bundle that
 * names an existing universe is rejected whole; nothing is overwritten.
 */
export async function importHoopLegacyUniverse(
  input: ImportHoopLegacyUniverseInput,
  dependencies: HoopLegacyLibraryDependencies,
): Promise<HoopLegacyUniverseImportResult> {
  const byteLength = bundleByteLength(input.json);
  if (byteLength > HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES) {
    return rejection(
      'too-large',
      `Hoop Legacy backup is ${String(byteLength)} bytes, above the ${String(HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES)} byte limit`,
    );
  }
  let document: unknown;
  try {
    document = JSON.parse(input.json);
  } catch {
    return rejection('malformed', 'Hoop Legacy backup is not valid JSON');
  }
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return rejection('malformed', 'Hoop Legacy backup must be a JSON object');
  }
  const header = document as Record<string, unknown>;
  if (header.format !== HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT) {
    return rejection('invalid', 'This file is not a Hoop Legacy universe backup');
  }
  if (header.formatVersion !== HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION) {
    return rejection(
      'unsupported',
      `Hoop Legacy backup format ${String(header.formatVersion)} is not supported`,
    );
  }
  if (header.saveSchemaVersion !== HOOP_LEGACY_SAVE_SCHEMA_VERSION) {
    return rejection(
      'unsupported',
      `Hoop Legacy save schema ${String(header.saveSchemaVersion)} is not supported`,
    );
  }
  const parsed = hoopLegacyUniverseBundleSchema.safeParse(document);
  if (!parsed.success) {
    return rejection('invalid', 'Hoop Legacy backup failed validation', {
      diagnostics: parsed.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.join('.') || 'bundle'}: ${issue.message}`),
    });
  }
  const result = await dependencies.repository.importBundle(parsed.data, nowIsoOf(dependencies));
  if (result.status === 'conflict') {
    return rejection('conflict', result.message, { conflictingIds: result.conflictingIds });
  }
  return {
    status: 'imported',
    entry: result.entry,
    bundle: parsed.data,
  };
}
