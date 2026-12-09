/**
 * Presentation contract for the local Hoop Legacy save library.
 *
 * The library controller lists saves, switches the active universe, and moves
 * backup documents across the file boundary. The view only renders these
 * values and raises intents back to the caller.
 */
export type HoopLegacyLibraryAction = () => void | Promise<void>;

export interface HoopLegacyLibraryAvailableSaveView {
  readonly kind: 'available';
  readonly id: string;
  readonly name: string;
  readonly eraLabel: string;
  readonly leagueLabel: string;
  readonly seasonLabel: string;
  readonly statusLabel: string;
  readonly seasonProgress: { readonly played: number; readonly total: number } | null;
  readonly updatedLabel: string;
  readonly archived: boolean;
  readonly current: boolean;
}

/** An incompatible save keeps its key and a label, but has no playable actions. */
export interface HoopLegacyLibraryUnavailableSaveView {
  readonly kind: 'unavailable';
  readonly id: string;
  readonly label: string;
}

export type HoopLegacyLibrarySaveView =
  HoopLegacyLibraryAvailableSaveView | HoopLegacyLibraryUnavailableSaveView;

export interface HoopLegacyLibraryFeedbackView {
  readonly tone: 'positive' | 'danger' | 'info';
  readonly title: string;
  readonly message: string;
  readonly details?: readonly string[];
}

/** The browser File is narrowed so a controller test can guard size alone. */
export interface HoopLegacyBackupFile {
  readonly name?: string;
  readonly size: number;
  text(): Promise<string>;
}

export interface HoopLegacyLibraryViewProps {
  readonly saves: readonly HoopLegacyLibrarySaveView[];
  readonly currentUniverseId: string | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly busyLabel: string | null;
  readonly feedback: HoopLegacyLibraryFeedbackView | null;
  readonly onOpen: (universeId: string) => void;
  readonly onCreate: HoopLegacyLibraryAction;
  readonly onArchive: (universeId: string) => void;
  readonly onResume: (universeId: string) => void;
  readonly onExport: (universeId: string) => void;
  readonly onImport: (file: HoopLegacyBackupFile) => void;
  readonly onDeleteUnavailable: (universeId: string) => void;
  readonly onRetry: HoopLegacyLibraryAction;
  readonly onDismissFeedback: () => void;
}

export interface HoopLegacySaveBarViewProps {
  /** Null while a new universe is still being set up. */
  readonly name: string | null;
  readonly metaLabel: string;
  readonly archived: boolean;
  readonly busy: boolean;
  readonly onOpenLibrary: HoopLegacyLibraryAction;
  readonly onResume: HoopLegacyLibraryAction;
}
