import type {
  FranchiseId,
  HotSeatContract,
  HotSeatMandate,
  PickProtection,
  SeasonDraftCandidate,
  SeasonKey,
} from '@hoop-rush/data-contracts';

/**
 * Startable scenario ids. This mirrors `HOT_SEAT_STARTABLE_SCENARIO_IDS` in
 * data-contracts. The `HotSeatScenarioId` type additionally keeps the
 * retired `phi-2013` (matching the save-carried union in data-contracts) so
 * the legacy definition still types; it cannot be started because it is
 * absent from this list and from `HOT_SEAT_SCENARIOS`.
 */
export const HOT_SEAT_SCENARIO_IDS = ['okc-2012', 'bkn-2013', 'sas-2023', 'det-2023'] as const;
export type HotSeatScenarioId = (typeof HOT_SEAT_SCENARIO_IDS)[number] | 'phi-2013';

export interface HotSeatHistoricalPlayer extends SeasonDraftCandidate {
  readonly age?: number;
  readonly isRookie?: boolean;
  readonly draftYear?: number | null;
  readonly draftPick?: number | null;
  readonly contractYearsRemaining?: number | null;
  readonly contractOption?: 'none' | 'team' | 'player' | null;
}

export interface HotSeatHistoricalTeam {
  readonly teamId: FranchiseId;
  readonly displayName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
  readonly roster: readonly HotSeatHistoricalPlayer[];
}

export interface HotSeatHistoricalSeason {
  readonly seasonKey: SeasonKey;
  readonly seasonYear: number;
  readonly teams: readonly HotSeatHistoricalTeam[];
}

export interface HotSeatHistoricalCatalog {
  readonly schemaVersion: 1;
  readonly catalogVersion: string;
  readonly dataVersion?: string;
  readonly seasons: readonly HotSeatHistoricalSeason[];
}

export interface HotSeatScenarioContractSpec {
  readonly playerName?: string;
  readonly playerId?: string;
  readonly salaryDollars: number;
  readonly yearsRemaining: number;
  readonly optionType: HotSeatContract['optionType'];
  readonly rookieScale: boolean;
  readonly birdRights: boolean;
  readonly contractType?: HotSeatContract['contractType'];
}

export interface HotSeatScenarioRosterMove {
  readonly kind: 'move-player' | 'remove-player';
  readonly playerName?: string;
  readonly playerId?: string;
  readonly fromTeamId?: FranchiseId;
  readonly toTeamId?: FranchiseId;
  readonly note: string;
}

export interface HotSeatScenarioPickObligation {
  readonly kind: 'pick' | 'swap' | 'remove';
  readonly draftYear: number;
  readonly round: 1 | 2;
  readonly originalTeamId?: FranchiseId;
  readonly ownerTeamId?: FranchiseId;
  readonly counterpartyTeamId?: FranchiseId;
  readonly protection?: PickProtection;
  readonly note: string;
}

export interface HotSeatScenarioGoal {
  readonly championships?: number;
  readonly finalsAppearances?: number;
  readonly conferenceFinalsAppearances?: number;
  readonly playoffSeriesWins?: number;
  readonly playoffBerths?: number;
}

/**
 * A fully custom user-team roster (the generic custom-scenario lever): the
 * user franchise's catalog players are discarded and replaced with seeded
 * synthetic players at `overallTarget` on expiring veteran-minimum deals.
 * The rest of the league still comes from the historical catalog season.
 */
export interface HotSeatScenarioCustomRosterSpec {
  /** Overall fed to the synthetic factory; summaries land within ~3 of it. */
  readonly overallTarget: number;
  /** Exact roster size built for the user team (the mode minimum). */
  readonly rosterSize: number;
}

export interface HotSeatScenarioDefinition {
  readonly id: HotSeatScenarioId;
  readonly title: string;
  readonly premise: string;
  readonly seasonYear: number;
  readonly seasonKey: SeasonKey;
  readonly userTeamId: FranchiseId;
  readonly clockYears: 4;
  readonly mandate: HotSeatMandate;
  readonly goal: HotSeatScenarioGoal;
  readonly featuredPlayerNames: readonly string[];
  readonly rosterMoves: readonly HotSeatScenarioRosterMove[];
  readonly contractSpecs: readonly HotSeatScenarioContractSpec[];
  readonly pickObligations: readonly HotSeatScenarioPickObligation[];
  /**
   * When set, the user team starts from a custom synthetic roster instead
   * of its catalog roster (see `HotSeatScenarioCustomRosterSpec`).
   */
  readonly customUserRoster?: HotSeatScenarioCustomRosterSpec;
  readonly dataNotes: readonly string[];
}

export interface CreateHotSeatScenarioStateInput {
  readonly scenarioId: HotSeatScenarioId;
  readonly runId: string;
  readonly catalog: HotSeatHistoricalCatalog;
  readonly runSeed: import('@hoop-rush/data-contracts').Seed;
  readonly nowIso: string;
  readonly injuryFrequency?: number;
}
