/**
 * Shared basketball/league presentation layer (mode-agnostic).
 *
 * Every component is presentational: typed plain props in, callbacks out.
 * No engine simulation, no persistence, no mode-name branches — pages pass
 * data-mode-accent via ancestors for accent color.
 *
 * Pure number/date/sort/reveal helpers live in `#lib/format.ts` and are
 * covered by `league-ui.test.ts` next to these components.
 */
export { default as StandingsTable } from './StandingsTable.svelte';
export { default as ScheduleList } from './ScheduleList.svelte';
export { default as PlayerStatsTable } from './PlayerStatsTable.svelte';
export { default as LeadersBoard } from './LeadersBoard.svelte';
export { default as TeamStatsTable } from './TeamStatsTable.svelte';
export { default as PlayoffBracket } from './PlayoffBracket.svelte';
export { default as AwardsPanel } from './AwardsPanel.svelte';
export { default as GameBoxScore } from './GameBoxScore.svelte';
export { default as GamePlayback } from './GamePlayback.svelte';
export {
  formatTapeClock,
  framesForFranchisePlayback,
  framesForUniverseResult,
  framesFromPeriodScores,
  framesFromTape,
  franchisePlaybackResult,
  franchisePlaybackSummary,
  initialPlaybackState,
  isPlayoffResultRevealed,
  metaForFranchisePlayback,
  metaForUniverseResult,
  periodLabelFor,
  playbackFacts,
  playbackFrames,
  playbackReducer,
  revealedPlayoffResultForGame,
  revealedPlayoffResultMap,
  revealedPlayoffResults,
  tapePeriodLabel,
  type PlaybackAction,
  type PlaybackFrame,
  type PlaybackInput,
  type PlaybackMeta,
  type PlaybackSource,
  type PlaybackState,
} from './game-playback.ts';
export { default as RosterTable } from './RosterTable.svelte';
export { default as ParticipantList } from './ParticipantList.svelte';
export { default as TeamBadge } from './TeamBadge.svelte';
export { default as TeamHeader } from './TeamHeader.svelte';
export type { TeamIdentity, TeamLabelMaps, TeamNameMap } from './types.ts';
