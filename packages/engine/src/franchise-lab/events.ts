import type { FranchiseLabEvent } from '@hoop-rush/data-contracts';

export type LabEventKind = FranchiseLabEvent['kind'];

export interface LabEventDraft {
  readonly kind: LabEventKind;
  readonly teamId?: string | null;
  readonly playerId?: string | null;
  readonly headline: string;
  readonly detail: string;
  readonly importance: 1 | 2 | 3;
}

export type LabEventSink = (draft: LabEventDraft) => void;

export function truncateText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
