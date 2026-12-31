export type FranchiseEventKind =
  | 'scheme-assigned'
  | 'scheme-fit-growth'
  | 'coaching-prep'
  | 'coaching-timeout'
  | 'coaching-closing-lineup'
  | 'coaching-challenge'
  | 'coaching-identity'
  | 'staff-hire'
  | 'staff-fire'
  | 'staff-budget'
  | 'crisis-level'
  | 'crisis-hardship-signing'
  | 'crisis-disabled-exception'
  | 'crisis-load-management'
  | 'era-reprice'
  | 'era-style'
  | 'era-evolution';

export interface FranchiseEventDraft {
  readonly kind: FranchiseEventKind;
  readonly teamId?: string | null;
  readonly playerId?: string | null;
  readonly headline: string;
  readonly detail: string;
  readonly importance: 1 | 2 | 3;
}

export type FranchiseEventSink = (draft: FranchiseEventDraft) => void;

export const NO_FRANCHISE_EVENTS: FranchiseEventSink = () => {};
