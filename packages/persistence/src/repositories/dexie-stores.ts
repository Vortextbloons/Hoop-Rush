import Dexie from 'dexie';

/**
 * Dexie schema history for the single save database: store maps per schema
 * version plus the upgrade helpers. The HoopRushDatabase class and the
 * repositories live in dexie.ts / mode files; adding a mode's tables means
 * one new version block here (see packages/persistence/AGENTS.md).
 */

export const HOOP_RUSH_DATABASE_STORES_V15: Record<string, string> = {
  active: 'recordId',
  activeGames: '[runId+gameNumber], runId',
  completed: 'recordId',
  history: 'recordId, completedAtIso',
  classicDrafts: 'recordId',
  fixedFiveActive: 'roomId',
  fixedFiveCommands: '[roomId+ordinal], roomId',
  fixedFivePendingResults: 'roomId',
  fixedFiveCompleted: 'roomId',
  fixedFiveHistory: 'recordId, completedAtIso',
  draftDuelActive: 'roomId',
  draftDuelCommands: '[roomId+ordinal], roomId',
  draftDuelResults: '[roomId+gameNumber], roomId',
  draftDuelCompleted: 'roomId',
  draftDuelHistory: 'recordId, completedAtIso',
  havocActiveRuns: 'recordId',
  havocCommands: 'commandId, runId',
  havocGames: '[runId+variant+gameNumber], runId, [runId+variant]',
  havocRetainedTapes: '[runId+gameNumber], runId',
  havocCompletedRuns: 'runId',
  havocHistory: 'runId, updatedAtIso',
  havocMultiplayerActive: 'roomId',
  havocMultiplayerCommands: '[roomId+ordinal], roomId',
  havocMultiplayerResults: '[roomId+gameNumber], roomId',
  havocMultiplayerCompleted: 'roomId',
  havocMultiplayerHistory: 'recordId, completedAtIso',
  profiles: 'id',
  profileBindings: 'id',
  profileGames: 'id',
  profileSelection: 'id',
  archivedProfiles: 'id',
  havocLockedInputs: 'runId',
  capRushActive: 'recordId',
  capRushCommands: 'commandId, runId',
  capRushGames: '[runId+gameNumber], runId',
  capRushHistory: 'runId, completedAtIso',
  capRushReports: 'runId',
  capRushPlayoffGames: '[runId+gameId], runId',
  capRushLeagueGames: '[runId+gameId], runId',
  capRushLeagueAggregates: 'runId',
  capRushPlaybackEvidence: '[runId+gameKey], runId',
  capRushPlaybackCursors: '[runId+gameKey], runId',
  capRushMultiplayerActive: 'roomId',
  capRushMultiplayerCommands: '[roomId+ordinal], roomId',
  capRushMultiplayerGames: '[roomId+gameId], roomId',
  capRushMultiplayerCompleted: 'roomId',
  capRushMultiplayerHistory: 'recordId, completedAtIso',
};

export const HOOP_RUSH_DATABASE_STORES_V24: Record<string, string> = {
  ...HOOP_RUSH_DATABASE_STORES_V15,
  capRushLockedInputs: 'runId',
  capRushLeagueResults: '[runId+gameId], runId',
  fullCourtDrafts: 'runId',
  fullCourtDraftCommands: '[runId+commandId], runId',
  fullCourtSeasonCheckpoints: 'runId',
  fullCourtSeasonScores: '[runId+gameId], runId',
  fullCourtPlayoffs: 'runId',
  fullCourtCoaching: 'runId',
  fullCourtBlueprints: 'key',
  fullCourtHistory: 'runId, completedAtIso',
  fullCourtNextGamePlans: 'runId',
};

export const HOOP_RUSH_DATABASE_STORES_V25: Record<string, string> = {
  ...HOOP_RUSH_DATABASE_STORES_V24,
  fullCourtActive: 'recordId',
};

export const HOOP_RUSH_DATABASE_STORES_V32: Record<string, string> = {
  ...HOOP_RUSH_DATABASE_STORES_V25,
};

export const HOOP_RUSH_DATABASE_STORES_V33: Record<string, string> = {
  ...HOOP_RUSH_DATABASE_STORES_V32,
  rewriteRuns: 'runId, updatedAtIso',
  rewriteActive: 'recordId',
};

export const HOOP_RUSH_DATABASE_STORES_V34: Record<string, string | null> = {
  ...HOOP_RUSH_DATABASE_STORES_V33,
  capRushLeagueResults: null,
  capRushLeagueAggregates: null,
};

export const HOOP_RUSH_DATABASE_STORES_V35: Record<string, string> = {
  ...(Object.fromEntries(
    Object.entries(HOOP_RUSH_DATABASE_STORES_V34).filter(([, spec]) => spec !== null),
  ) as Record<string, string>),
  hotSeatActive: 'recordId',
  hotSeatScenarioRecords: 'scenarioId',
};

const RETIRED_STANDALONE_STORES = [
  'fullCourtDrafts',
  'fullCourtDraftCommands',
  'fullCourtSeasonCheckpoints',
  'fullCourtSeasonScores',
  'fullCourtPlayoffs',
  'fullCourtCoaching',
  'fullCourtBlueprints',
  'fullCourtHistory',
  'fullCourtNextGamePlans',
  'fullCourtActive',
  'rewriteRuns',
  'rewriteActive',
] as const;

export const HOOP_RUSH_DATABASE_STORES_V36: Record<string, string | null> = {
  ...HOOP_RUSH_DATABASE_STORES_V35,
  ...(Object.fromEntries(RETIRED_STANDALONE_STORES.map((name) => [name, null])) as Record<
    string,
    null
  >),
  hotSeatRuns: 'runId, updatedAtIso',
  hotSeatSlotSummaries: 'runId, updatedAtIso',
};

// v37 (Franchise Universe rename): the named-slot stores move from
// hotSeat* to universe*; old saves are reset (no migration) per the
// rename decision. hotSeatScenarioRecords keeps its name — it belongs
// to the Hot Seat variant specifically.
export const HOOP_RUSH_DATABASE_STORES_V37: Record<string, string | null> = {
  ...HOOP_RUSH_DATABASE_STORES_V36,
  hotSeatRuns: null,
  hotSeatSlotSummaries: null,
  hotSeatActive: null,
  universeRuns: 'runId, updatedAtIso',
  universeSlotSummaries: 'runId, updatedAtIso',
  universeActive: 'recordId',
};

export const HOOP_RUSH_DATABASE_STORES = Object.fromEntries(
  Object.entries(HOOP_RUSH_DATABASE_STORES_V37).filter(([, spec]) => spec !== null),
) as Record<string, string>;

const PROFILE_SAVE_TABLES = [
  'profiles',
  'profileBindings',
  'profileGames',
  'profileSelection',
  'archivedProfiles',
] as const;

export const GAME_MODE_SAVE_TABLES = Object.keys(HOOP_RUSH_DATABASE_STORES_V25).filter(
  (name) => !(PROFILE_SAVE_TABLES as readonly string[]).includes(name),
);

export const FULL_COURT_SAVE_TABLES = GAME_MODE_SAVE_TABLES.filter((name) =>
  name.startsWith('fullCourt'),
);

export function clearStores(
  transaction: {
    storeNames: readonly string[];
    table(name: string): { clear(): Promise<unknown> };
  },
  names: readonly string[],
): Promise<unknown> {
  return Dexie.Promise.all(
    names
      .filter((name) => transaction.storeNames.includes(name))
      .map((name) => transaction.table(name).clear()),
  );
}
