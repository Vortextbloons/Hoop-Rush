/**
 * Pure view-model mapping for the Universe edition save manager, history,
 * and profile screens.
 *
 * Inputs are the lightweight repository rows (`StoredUniverseEditionSummary`,
 * `StoredUniverseEditionHistory`) — never full run states — and outputs are
 * the shared presenter shapes in `components/league/types.ts`. Everything
 * here is a deterministic function of its arguments (pass `now` explicitly
 * in tests); no storage, Dexie, or browser access happens in this module.
 *
 * Resume contract: callers select the run as its scope's active pointer via
 * `repository.selectActiveRun(scopeOfKind(kind), runId)` and then navigate
 * to `resumeHrefForKind(kind, runId)`. Mode pages primarily load through
 * `loadActiveRun(scope)`, so the active-pointer selection is what makes
 * resume reliable today; the `?runId=` query is a hint for mode pages that
 * choose to honor it.
 */
import type {
  StoredUniverseEditionHistory,
  StoredUniverseEditionProfile,
  StoredUniverseEditionSummary,
  UniverseEditionActiveScope,
  UniverseEditionCheckpoint,
  UniverseEditionSaveKind,
} from '@hoop-rush/persistence';
import type { HistoryListItem, SaveShelfItem } from '#lib/components/league/types.ts';
import { clampProgress, formatCompactDate, formatPhaseLabel, formatRecord } from '#lib/format.ts';

export type { HistoryListItem, SaveShelfItem };

/** Every save kind this edition knows, in shelf display order. */
export const ALL_SAVE_KINDS: readonly UniverseEditionSaveKind[] = ['franchise', 'rebuild-rush', 'classic', 'sandbox', 'havoc'];

const KIND_LABELS: Readonly<Record<UniverseEditionSaveKind, string>> = {
  franchise: 'Franchise',
  'rebuild-rush': 'Rebuild Rush',
  classic: 'Classic',
  sandbox: 'Sandbox',
  havoc: 'Hoop Havoc',
};

const MODE_HREFS: Readonly<Record<UniverseEditionSaveKind, string>> = {
  franchise: '/franchise-universe',
  'rebuild-rush': '/rebuild-rush',
  classic: '/classic',
  sandbox: '/sandbox',
  havoc: '/havoc',
};

/** Player-facing mode label for a save kind (e.g. "Classic"). */
export function kindLabel(kind: string | null | undefined): string {
  if (kind === null || kind === undefined) return '—';
  return KIND_LABELS[kind as UniverseEditionSaveKind] ?? formatPhaseLabel(kind);
}

/** Route that owns a save kind's mode page. */
export function modeHrefForKind(kind: UniverseEditionSaveKind): string {
  return MODE_HREFS[kind];
}

/**
 * Resume href for a run: the mode route plus a `?runId=` hint when a run id
 * is given (see the module-level resume contract).
 */
export function resumeHrefForKind(kind: UniverseEditionSaveKind, runId?: string | null): string {
  const href = modeHrefForKind(kind);
  if (runId === null || runId === undefined || runId === '') return href;
  return `${href}?runId=${encodeURIComponent(runId)}`;
}

/**
 * Active-pointer scope for a save kind. Mirrors the persistence layer's
 * `universeEditionScopeOfKind`: the two full-roster kinds share one scope.
 */
export function scopeOfKind(kind: UniverseEditionSaveKind): UniverseEditionActiveScope {
  return kind === 'franchise' || kind === 'rebuild-rush' ? 'full-roster' : kind;
}

/** True when a value is a save kind this edition can route. */
export function isSaveKind(value: string | null | undefined): value is UniverseEditionSaveKind {
  return value !== null && value !== undefined && (ALL_SAVE_KINDS as readonly string[]).includes(value);
}

/**
 * Resume href from a presenter item. `SaveShelfItem.presetId` carries the
 * save kind for rows mapped by this module; unknown presets fall back to
 * the saves page rather than guessing a route.
 */
export function resumeHrefForSaveItem(item: Pick<SaveShelfItem, 'presetId' | 'runId'>): string {
  if (!isSaveKind(item.presetId)) return '/saves';
  return resumeHrefForKind(item.presetId, item.runId);
}

/** Human label for a summary checkpoint (draft, preseason, playoffs, …). */
export function checkpointLabel(checkpoint: UniverseEditionCheckpoint | string | null | undefined): string {
  return formatPhaseLabel(checkpoint ?? null);
}

/** "41-23" for a stored record, or null when no record is stored yet. */
export function recordLabel(record: { wins: number; losses: number } | null | undefined): string | null {
  if (record === null || record === undefined) return null;
  return formatRecord(record.wins, record.losses);
}

function toTime(input: string | Date | number | null | undefined): number {
  if (input === null || input === undefined || input === '') return Number.NaN;
  const time = input instanceof Date ? input.getTime() : new Date(input).getTime();
  return Number.isNaN(time) ? Number.NaN : time;
}

/**
 * Compact relative date: "Today", "Yesterday", "3 days ago", "2 weeks ago",
 * then the compact calendar date ("Jan 5, 2026") beyond a month. Invalid
 * or missing input renders as "—". `now` is injectable for determinism.
 */
export function relativeDateLabel(input: string | Date | number | null | undefined, now: Date | number = new Date()): string {
  const time = toTime(input);
  if (Number.isNaN(time)) return '—';
  const nowTime = now instanceof Date ? now.getTime() : now;
  if (Number.isNaN(nowTime)) return formatCompactDate(time);
  const diffMs = nowTime - time;
  if (diffMs < 0) return formatCompactDate(time);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Today';
  if (minutes < 60) return minutes === 1 ? '1 min ago' : `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hr ago' : `${hours} hrs ago`;
  const days = Math.floor(hours / 24);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`;
  }
  return formatCompactDate(time);
}

/** "41-23" record label for a summary row, or null before any game is played. */
export function summaryRecordLabel(summary: Pick<StoredUniverseEditionSummary, 'userRecord'>): string | null {
  return recordLabel(summary.userRecord);
}

/**
 * Season progress fraction for the shelf bar. Completed runs read full;
 * arcade runs derive from revealed regular-season rounds (of 82). Summary
 * rows for full-roster runs carry no round counter, so progress stays null
 * there rather than inventing a number.
 */
export function progressForSummary(summary: Pick<StoredUniverseEditionSummary, 'checkpoint' | 'revealedThroughRound'>): number | null {
  if (summary.checkpoint === 'complete') return 1;
  if (summary.revealedThroughRound === undefined) return null;
  // Playoffs sit past the 82-game regular season; keep the bar below full
  // until the run actually completes.
  const base = clampProgress(summary.revealedThroughRound / 82);
  return summary.checkpoint === 'playoffs' ? Math.min(0.99, Math.max(base, 0.82)) : base;
}

/** Newest-first ordering for summaries: updated, then created, then run id. */
export function compareSummariesNewest(a: StoredUniverseEditionSummary, b: StoredUniverseEditionSummary): number {
  const byUpdated = timeOrZero(b.updatedAtIso) - timeOrZero(a.updatedAtIso);
  if (byUpdated !== 0) return byUpdated;
  const byCreated = timeOrZero(b.createdAtIso) - timeOrZero(a.createdAtIso);
  if (byCreated !== 0) return byCreated;
  return a.runId.localeCompare(b.runId);
}

function timeOrZero(iso: string): number {
  const time = toTime(iso);
  return Number.isNaN(time) ? 0 : time;
}

/** Copy of the summaries in deterministic newest-first order. */
export function sortSummariesNewest(summaries: readonly StoredUniverseEditionSummary[]): StoredUniverseEditionSummary[] {
  return [...summaries].sort(compareSummariesNewest);
}

export interface SaveSummaryFilter {
  kind?: UniverseEditionSaveKind | null;
  /** Case-insensitive substring matched against name, team, and headline. */
  query?: string | null;
}

/** Filter summaries by save kind and/or free-text query. Order is preserved. */
export function filterSummaries(
  summaries: readonly StoredUniverseEditionSummary[],
  filter: SaveSummaryFilter = {},
): StoredUniverseEditionSummary[] {
  const query = (filter.query ?? '').trim().toLowerCase();
  return summaries.filter((summary) => {
    if (filter.kind !== null && filter.kind !== undefined && summary.kind !== filter.kind) return false;
    if (query === '') return true;
    const haystacks = [summary.name, summary.teamDisplayName ?? '', summary.headline ?? ''];
    return haystacks.some((text) => text.toLowerCase().includes(query));
  });
}

/**
 * Maps one summary row onto a SaveShelf presenter item.
 * `options.isActive` marks the run its scope's active pointer selects;
 * `options.now` pins relative dates (tests).
 */
export function summaryToSaveShelfItem(
  summary: StoredUniverseEditionSummary,
  options: { isActive?: boolean; now?: Date | number } = {},
): SaveShelfItem {
  return {
    runId: summary.runId,
    name: summary.name,
    kind: kindLabel(summary.kind),
    presetId: summary.presetId,
    phaseLabel: checkpointLabel(summary.checkpoint),
    teamLabel: summary.teamDisplayName ?? summary.userTeamId ?? null,
    seasonLabel: summary.seasonKey ?? null,
    record: summaryRecordLabel(summary),
    updatedAtLabel: relativeDateLabel(summary.updatedAtIso, options.now ?? new Date()),
    isActive: options.isActive ?? false,
    checkpoint: checkpointLabel(summary.checkpoint),
    progress: progressForSummary(summary),
  };
}

/**
 * Maps summaries (newest first) onto shelf items. `activeRunIds` holds the
 * run id each scope's active pointer selects; membership marks that run
 * active. Filtering happens before this step so order stays deterministic.
 */
export function summariesToSaveShelfItems(
  summaries: readonly StoredUniverseEditionSummary[],
  options: { activeRunIds?: ReadonlySet<string>; now?: Date | number } = {},
): SaveShelfItem[] {
  const active = options.activeRunIds ?? new Set<string>();
  return sortSummariesNewest(summaries).map((summary) =>
    summaryToSaveShelfItem(summary, { isActive: active.has(summary.runId), now: options.now ?? new Date() }),
  );
}

/**
 * Result label for a completed run. History rows store no champion field,
 * so the only honest outcomes are "Champion" (when the stored headline
 * says so) and the generic "Season complete".
 */
export function historyResultLabel(row: Pick<StoredUniverseEditionHistory, 'headline'>): string {
  const headline = (row.headline ?? '').toLowerCase();
  if (headline.includes('champion')) return 'Champion';
  return 'Season complete';
}

/** Maps one history row onto a HistoryList presenter item. */
export function historyToHistoryListItem(row: StoredUniverseEditionHistory, options: { now?: Date | number } = {}): HistoryListItem {
  return {
    id: row.runId,
    modeLabel: kindLabel(row.kind),
    title: row.name,
    teamLabel: row.teamDisplayName ?? row.userTeamId ?? '—',
    franchiseId: row.userTeamId ?? null,
    abbreviation: null,
    record: recordLabel(row.userRecord),
    resultLabel: historyResultLabel(row),
    championLabel: null,
    finalsMvpLabel: null,
    dateLabel: relativeDateLabel(row.completedAtIso, options.now ?? new Date()),
    awardsCount: null,
  };
}

/** Newest completion first, run id as the deterministic tie-break. */
export function compareHistoryNewest(a: StoredUniverseEditionHistory, b: StoredUniverseEditionHistory): number {
  const byCompleted = timeOrZero(b.completedAtIso) - timeOrZero(a.completedAtIso);
  if (byCompleted !== 0) return byCompleted;
  return a.runId.localeCompare(b.runId);
}

/** Copy of the history rows in deterministic newest-first order. */
export function sortHistoryNewest(rows: readonly StoredUniverseEditionHistory[]): StoredUniverseEditionHistory[] {
  return [...rows].sort(compareHistoryNewest);
}

/** Maps history rows (newest completion first) onto list items. */
export function historyRowsToHistoryListItems(
  rows: readonly StoredUniverseEditionHistory[],
  options: { now?: Date | number } = {},
): HistoryListItem[] {
  return sortHistoryNewest(rows).map((row) => historyToHistoryListItem(row, options));
}

export interface UniverseProfileSummary {
  /** Live save slots (summary rows). */
  saveCount: number;
  /** Completed runs (history rows). */
  completedCount: number;
  /** Wins across completed runs. */
  totalWins: number;
  /** Losses across completed runs. */
  totalLosses: number;
  /** Best completed record, or null when nothing has finished. */
  bestRecord: { wins: number; losses: number } | null;
  /** "41-23" label for `bestRecord`, or null. */
  bestRecordLabel: string | null;
}

interface RecordCandidate {
  wins: number;
  losses: number;
  atIso: string;
  runId: string;
}

/**
 * Best-record ordering: more wins, then fewer losses, then the more recent
 * run, then run id — fully deterministic across equal records.
 */
function compareRecordCandidates(a: RecordCandidate, b: RecordCandidate): number {
  if (a.wins !== b.wins) return b.wins - a.wins;
  if (a.losses !== b.losses) return a.losses - b.losses;
  const byDate = timeOrZero(b.atIso) - timeOrZero(a.atIso);
  if (byDate !== 0) return byDate;
  return a.runId.localeCompare(b.runId);
}

/**
 * Derives profile aggregates from summary + history rows. Completed runs
 * are taken from history (the durable record); when no run has finished
 * yet, live-slot records stand in so an in-progress best campaign still
 * shows. The profile row itself contributes only its display name, read
 * separately via `profileDisplayName`.
 */
export function summarizeUniverseProfile(
  summaries: readonly StoredUniverseEditionSummary[],
  history: readonly StoredUniverseEditionHistory[],
): UniverseProfileSummary {
  const completed: RecordCandidate[] = [];
  let totalWins = 0;
  let totalLosses = 0;
  for (const row of history) {
    if (row.userRecord === undefined) continue;
    totalWins += row.userRecord.wins;
    totalLosses += row.userRecord.losses;
    completed.push({ wins: row.userRecord.wins, losses: row.userRecord.losses, atIso: row.completedAtIso, runId: row.runId });
  }
  let bestRecord: { wins: number; losses: number } | null = null;
  if (completed.length > 0) {
    const best = [...completed].sort(compareRecordCandidates)[0];
    if (best !== undefined) bestRecord = { wins: best.wins, losses: best.losses };
  } else {
    const live: RecordCandidate[] = summaries.flatMap((summary) =>
      summary.userRecord === undefined
        ? []
        : [{ wins: summary.userRecord.wins, losses: summary.userRecord.losses, atIso: summary.updatedAtIso, runId: summary.runId }],
    );
    const best = live.sort(compareRecordCandidates)[0];
    if (best !== undefined) bestRecord = { wins: best.wins, losses: best.losses };
  }
  return {
    saveCount: summaries.length,
    completedCount: history.length,
    totalWins,
    totalLosses,
    bestRecord,
    bestRecordLabel: recordLabel(bestRecord),
  };
}

/** Display name for a stored profile row, falling back gracefully. */
export function profileDisplayName(profile: StoredUniverseEditionProfile | null | undefined): string {
  const name = profile?.displayName?.trim();
  return name === undefined || name === '' ? 'Player' : name;
}
