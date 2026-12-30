export {
  chooseOwnerMandate,
  createDefaultCoaching,
  createHotSeatState,
  ensureFutureDraftAssets,
  buildInitialDraftAssets,
  emptySeasonState,
  type CreateHotSeatStateInput,
  type HotSeatInitialTeam,
} from './state.ts';
export {
  computeHotSeatStandings,
  playoffTeamsPerConferenceFor,
  toTradeGmAssignments,
  toTradeLeagueIndex,
  toTradeLeagueSnapshot,
} from './projections.ts';
export {
  archiveHotSeatSeason,
  buildHotSeatReportCard,
  buildHotSeatSeasonArchive,
  championHistoryOf,
} from './history.ts';
export { advanceHotSeatRegular } from './phases/regular-season.ts';
export {
  advanceHotSeatPlayoffs,
  ensureHotSeatPlayoffsSeeded,
  finishForLostRoundForTotal,
  seedHotSeatPlayoffs,
} from './phases/playoffs.ts';
export {
  ensureHotSeatDraftStarted,
  generateHotSeatProspects,
  hotSeatDraftBoard,
  makeHotSeatDraftPick,
  runHotSeatDraft,
  startHotSeatDraft,
} from './phases/draft.ts';
export { advanceHotSeatOffseason } from './phases/offseason.ts';
export { advanceHotSeatProgression } from './phases/progression.ts';
export { advanceHotSeatNextSeason } from './phases/next-season.ts';
export {
  applyHotSeatCommand,
  executeHotSeatTrade,
  hotSeatCommandRejectionMessage,
  hotSeatTradeEvaluationForPartner,
  hotSeatTradeOffersForPlayer,
  hotSeatTradeOffersForUserBestPlayer,
  type HotSeatCommandEnvironment,
  type HotSeatCommandOutcome,
} from './commands.ts';
export {
  createHotSeatProspect,
  createSyntheticHotSeatPlayer,
  type SyntheticPlayerInput,
} from './player-factory.ts';
export {
  hotSeatAutoDraftSeed,
  hotSeatDraftClassSeed,
  hotSeatGameSeed,
  hotSeatLotterySeed,
  hotSeatOffseasonSeed,
  hotSeatProgressionCareerSeed,
  hotSeatScheduleSeed,
  hotSeatScoutingSeed,
} from './seeds.ts';
export { seasonKeyForYear } from './util.ts';
