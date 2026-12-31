/**
 * Shared view-model types for basketball compositions (roster rows, player
 * spotlight, minutes board, lineup slots, rotation preview). Modes map their
 * domain data into these plain shapes; shared components never import engine
 * or data-contract domain types.
 */

import type { ProspectPortraitDescriptor } from '@hoop-rush/data-contracts';

export interface PlayerNameParts {
  readonly firstName: string;
  readonly lastName: string;
}

export function splitPlayerName(displayName: string): PlayerNameParts {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: '', lastName: parts[0] ?? '' };
  return {
    firstName: parts.slice(0, -1).join(' '),
    lastName: parts[parts.length - 1] ?? '',
  };
}

export function cycleRosterIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (((current + delta) % length) + length) % length;
}

/* -------------------------------------------------------------------------- */
/* Roster list                                                                */
/* -------------------------------------------------------------------------- */

export type RosterBadgeKind = 'neutral' | 'starter' | 'out' | 'return' | 'slot' | 'warn';

export interface RosterListBadge {
  readonly label: string;
  readonly kind?: RosterBadgeKind;
}

export interface RosterListRow {
  readonly id: string;
  readonly name: string;
  /** Player id used to resolve artwork; defaults to `id`. */
  readonly portraitId?: string;
  /** Dealt deck portrait for generated players; wins over `portraitId` artwork. */
  readonly portrait?: ProspectPortraitDescriptor;
  /** Secondary line under the name (positions, age, contract notes…). */
  readonly meta?: string;
  readonly overall: number;
  readonly minutes?: number | null;
  readonly minutesUnit?: string;
  readonly badges?: readonly RosterListBadge[];
  readonly injured?: boolean;
}

export interface RosterListColumnLabels {
  readonly player?: string;
  readonly overall?: string;
  readonly minutes?: string;
  readonly actions?: string;
}

/* -------------------------------------------------------------------------- */
/* Player spotlight                                                           */
/* -------------------------------------------------------------------------- */

export type SpotlightBadgeTone = 'neutral' | 'primary' | 'accent' | 'positive' | 'negative';

export interface SpotlightBadge {
  readonly label: string;
  readonly tone?: SpotlightBadgeTone;
}

export interface SpotlightStatusCell {
  readonly label: string;
  readonly value: string;
  readonly unit?: string | null;
  readonly dotColor?: string | null;
}

export interface SpotlightProductionStat {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly name?: string;
}

export interface SpotlightProductionSplit {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  /** 0-100 track width; 0 when unrecorded. */
  readonly barWidth: number;
  readonly name?: string;
}

export interface SpotlightProduction {
  readonly meta: string;
  readonly headline: readonly SpotlightProductionStat[];
  readonly secondary?: readonly SpotlightProductionStat[];
  readonly splits?: readonly SpotlightProductionSplit[];
  readonly sectionKicker?: string;
  readonly sectionTitle?: string;
  readonly emptyTitle?: string;
  readonly emptyCopy?: string;
}

export interface SpotlightAttribute {
  readonly label: string;
  readonly value: number;
}

export interface SpotlightPlayer {
  readonly id: string;
  readonly name: string;
  readonly firstName?: string;
  readonly lastName?: string;
  readonly portraitId?: string;
  /** Dealt deck portrait for generated players; wins over `portraitId` artwork. */
  readonly portrait?: ProspectPortraitDescriptor;
  readonly positionLabel: string;
  readonly overall: number;
  readonly age?: number | string | null;
  readonly heightInches?: number | null;
  readonly weightLbs?: number | null;
  readonly potential?: number | null;
}

/* -------------------------------------------------------------------------- */
/* Minutes board                                                              */
/* -------------------------------------------------------------------------- */

export type MinutesBoardBadgeKind = 'out' | 'lock' | 'accent' | 'warn' | 'good' | 'muted';

export interface MinutesBoardBadge {
  readonly label: string;
  readonly kind?: MinutesBoardBadgeKind;
}

export interface MinutesBoardRow {
  readonly id: string;
  readonly name: string;
  readonly portraitId?: string;
  /** Dealt deck portrait for generated players; wins over `portraitId` artwork. */
  readonly portrait?: ProspectPortraitDescriptor;
  /** Position label under the name (e.g. "PG/SG"). */
  readonly meta?: string;
  /** Court slot tag for starters (e.g. "PG", "SG", "SF", "PF", "C"). */
  readonly slotLabel?: string;
  readonly overall?: number | null;
  readonly minutes: number;
  /** Unsaved minute delta vs the last saved rotation. */
  readonly delta?: number | null;
  /** Optional minutes cap (e.g. returning from injury) marked on the track. */
  readonly limitMinutes?: number | null;
  /** Optional fatigue readout (0-100) for subtle load indication. */
  readonly fatigue?: number | null;
  /** Marks a starting-five row so 0-minute warnings stay prominent. */
  readonly isStarter?: boolean;
  readonly injured?: boolean;
  readonly locked?: boolean;
  readonly badges?: readonly MinutesBoardBadge[];
  readonly disabled?: boolean;
}

export interface MinutesBoardGroup {
  readonly key: string;
  readonly label: string;
  readonly subtitle?: string;
  readonly rows: readonly MinutesBoardRow[];
}

/* -------------------------------------------------------------------------- */
/* Lineup slots                                                               */
/* -------------------------------------------------------------------------- */

export interface LineupSlotPlayer {
  readonly id: string;
  readonly name: string;
  readonly portraitId?: string;
  /** Dealt deck portrait for generated players; wins over `portraitId` artwork. */
  readonly portrait?: ProspectPortraitDescriptor;
  readonly overall: number;
  readonly positionLabel: string;
  readonly minutes?: number | null;
  readonly injured?: boolean;
  readonly badges?: readonly RosterListBadge[];
  readonly meta?: string;
}

/* -------------------------------------------------------------------------- */
/* Rotation preview                                                           */
/* -------------------------------------------------------------------------- */

export interface RotationPreviewRow {
  readonly id: string;
  readonly name: string;
  readonly portraitId?: string;
  /** Dealt deck portrait for generated players; wins over `portraitId` artwork. */
  readonly portrait?: ProspectPortraitDescriptor;
  readonly slotLabel?: string;
  readonly positionLabel?: string;
  readonly overall: number;
  readonly projectedMinutes: number;
  readonly injured?: boolean;
  readonly resting?: boolean;
  readonly returnGamesRemaining?: number;
  readonly minutesLimit?: number;
  readonly developmentFocus?: boolean;
  readonly fatigue?: number | null;
}

export interface RotationPreviewModel {
  readonly starters: readonly RotationPreviewRow[];
  readonly reserves: readonly RotationPreviewRow[];
  readonly warnings: readonly string[];
  readonly totalMinutes: number;
}
