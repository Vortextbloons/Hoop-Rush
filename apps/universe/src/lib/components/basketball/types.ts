/** Shared plain view-model types for basketball presentation components. */
import type { TeamNameMap } from '../../format.ts';

export type { TeamNameMap };

export interface TeamIdentity {
  teamId: string;
  displayName: string;
  abbreviation: string;
  conference?: string;
  isUserTeam?: boolean;
}

/** Optional id -> label maps pages can hand to schedule/bracket/roster views. */
export interface TeamLabelMaps {
  names?: TeamNameMap | null;
  abbreviations?: TeamNameMap | null;
}
