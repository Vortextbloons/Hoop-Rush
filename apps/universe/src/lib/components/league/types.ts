/**
 * Plain view models for the shared save/history presenters.
 * Pages map their storage records onto these shapes; the presenters
 * themselves never touch persistence.
 */

export interface SaveShelfItem {
  runId: string;
  name: string;
  /** Mode/preset label shown verbatim (e.g. "Classic", "Franchise"). */
  kind: string;
  presetId: string;
  /** Human phase label, e.g. "Regular season" or "Playoffs". */
  phaseLabel: string;
  teamLabel?: string | null;
  seasonLabel?: string | null;
  /** Record label, e.g. "41-23". */
  record?: string | null;
  /** Pre-formatted last-played label, e.g. "Jan 5, 2026". */
  updatedAtLabel: string;
  isActive: boolean;
  checkpoint?: string | null;
  /** 0..1 fraction (values >1 are read as percents). */
  progress?: number | null;
}

export interface HistoryListItem {
  id: string;
  /** Mode label, e.g. "Classic". */
  modeLabel: string;
  title?: string | null;
  teamLabel: string;
  franchiseId?: string | null;
  abbreviation?: string | null;
  record?: string | null;
  /** e.g. "Champion", "Lost in the Finals", "Missed playoffs". */
  resultLabel: string;
  championLabel?: string | null;
  finalsMvpLabel?: string | null;
  dateLabel?: string | null;
  awardsCount?: number | null;
}
