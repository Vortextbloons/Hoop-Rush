/**
 * Pure adapters for recorded-game playback. Every frame here is built only
 * from data recorded at sim time — period scores, explanation facts, or
 * possession-tape trips/deltas. Nothing resimulates or invents plays, so a
 * frame can never disagree with the box score it sits next to.
 */
import {
  FULL_COURT_TAPE_STAT_FIELDS,
  type FranchiseId,
  type FullCourtGameResult,
  type GameResult,
  type UniverseGamePlayback,
  type UniverseGameResult,
  type UniverseGameSummary,
} from '@hoop-rush/data-contracts';

/** Index of `points` in a tape stat line (see FULL_COURT_TAPE_STAT_FIELDS). */
export const TAPE_POINTS_INDEX = FULL_COURT_TAPE_STAT_FIELDS.indexOf('points');
/** Index of `turnovers` in a tape stat line. */
export const TAPE_TURNOVERS_INDEX = FULL_COURT_TAPE_STAT_FIELDS.indexOf('turnovers');

export type PlaybackSource = 'tape' | 'periods';

export interface PlaybackFrame {
  /** 0-based position in the timeline; frame 0 is the recorded 0–0 start. */
  index: number;
  /** 1-based period number (5 = first overtime). Frame 0 uses 0. */
  period: number;
  periodLabel: string;
  /** Recorded clock remaining in the period (`m:ss`), tape frames only. */
  clockLabel: string | null;
  homeScore: number;
  awayScore: number;
  /** What changed to reach this frame, from recorded deltas/periods only. */
  headline: string;
  source: PlaybackSource;
}

export interface PlaybackMeta {
  homeTeamId: string;
  awayTeamId: string;
  homeName: string;
  awayName: string;
  /** Honest description of where the frames came from. */
  sourceLabel: string;
  hasPlayback: boolean;
}

/** `Q1`…`Q4`, then `OT`, `2OT`, … for a 1-based period number. */
export function periodLabelFor(period: number): string {
  if (period <= 0) return 'Start';
  if (period <= 4) return `Q${period}`;
  return period === 5 ? 'OT' : `${period - 4}OT`;
}

/** Tape periods are 0-based in the engine (`period + 1` is the quarter). */
export function tapePeriodLabel(period: number): string {
  return periodLabelFor(period + 1);
}

/** Remaining-in-period clock (`720` → `12:00`, `65` → `1:05`). */
export function formatTapeClock(clockSeconds: number): string {
  const total = Math.max(0, Math.floor(clockSeconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Cumulative period-by-period frames: frame 0 is 0–0, then one frame per
 * recorded period with the running total. `periodScores` are per-period
 * points, so frame scores are sums — never the per-period values themselves.
 */
export function framesFromPeriodScores(periodScores: GameResult['periodScores'], source: PlaybackSource = 'periods'): PlaybackFrame[] {
  const frames: PlaybackFrame[] = [
    {
      index: 0,
      period: 0,
      periodLabel: 'Start',
      clockLabel: null,
      homeScore: 0,
      awayScore: 0,
      headline: 'Opening tip — recorded 0–0 start',
      source,
    },
  ];
  let home = 0;
  let away = 0;
  const count = Math.max(periodScores.home.length, periodScores.away.length);
  for (let i = 0; i < count; i += 1) {
    home += periodScores.home[i] ?? 0;
    away += periodScores.away[i] ?? 0;
    const label = periodLabelFor(i + 1);
    frames.push({
      index: frames.length,
      period: i + 1,
      periodLabel: label,
      clockLabel: null,
      homeScore: home,
      awayScore: away,
      headline: `End of ${label} — recorded period score`,
      source,
    });
  }
  return frames;
}

function tapePlayerNames(result: FullCourtGameResult): Map<string, string> {
  const names = new Map<string, string>();
  for (const player of [...result.home.players, ...result.away.players]) names.set(player.playerId, player.displayName);
  return names;
}

/**
 * Frames from a recorded possession tape: one frame per recorded trip (plus
 * period markers), carrying the trip's recorded scores/clock. Scoring
 * headlines use the trip's actual stat deltas — line index 0 is `points`
 * per `FULL_COURT_TAPE_STAT_FIELDS` — mapped through the result's recorded
 * player names. Falls back to period frames when the tape has no trips.
 */
export function framesFromTape(playback: UniverseGamePlayback): PlaybackFrame[] {
  const { result, tape } = playback;
  const names = tapePlayerNames(result);
  const frames: PlaybackFrame[] = [
    {
      index: 0,
      period: 0,
      periodLabel: 'Start',
      clockLabel: null,
      homeScore: 0,
      awayScore: 0,
      headline: 'Opening tip — recorded 0–0 start',
      source: 'tape',
    },
  ];
  for (const event of tape) {
    if (event.kind === 'trip') {
      const scorers = (event.deltas ?? [])
        .filter((d) => TAPE_POINTS_INDEX >= 0 && (d.line[TAPE_POINTS_INDEX] ?? 0) > 0)
        .map((d) => `+${d.line[TAPE_POINTS_INDEX]} PTS ${names.get(d.playerId) ?? d.playerId}`);
      const turnovers = (event.deltas ?? [])
        .filter((d) => TAPE_TURNOVERS_INDEX >= 0 && (d.line[TAPE_TURNOVERS_INDEX] ?? 0) > 0)
        .map((d) => `${names.get(d.playerId) ?? d.playerId} turnover`);
      const headline =
        scorers.length > 0 ? scorers.join(' · ') : turnovers.length > 0 ? turnovers.join(' · ') : 'Recorded trip — no scoring change';
      frames.push({
        index: frames.length,
        period: event.period + 1,
        periodLabel: tapePeriodLabel(event.period),
        clockLabel: formatTapeClock(event.clockSeconds),
        homeScore: event.homeScore,
        awayScore: event.awayScore,
        headline,
        source: 'tape',
      });
    } else if (event.kind === 'period') {
      frames.push({
        index: frames.length,
        period: event.period + 1,
        periodLabel: tapePeriodLabel(event.period),
        clockLabel: '0:00',
        homeScore: event.homeScore,
        awayScore: event.awayScore,
        headline: `End of ${tapePeriodLabel(event.period)} — recorded period score`,
        source: 'tape',
      });
    }
    // substitution / technical events carry no score step; skipping them
    // keeps every frame a real score/clock state from the tape.
  }
  if (frames.length <= 1) return framesFromPeriodScores(result.periodScores, 'tape');
  return frames;
}

/** Frames for a recorded arcade result, or [] when no playback was kept. */
export function framesForUniverseResult(result: UniverseGameResult | null | undefined): PlaybackFrame[] {
  if (result?.playback === undefined) return [];
  return framesFromPeriodScores(result.playback.periodScores);
}

/** Frames for a franchise playback; tape when present, periods otherwise. */
export function framesForFranchisePlayback(playback: UniverseGamePlayback | null | undefined): PlaybackFrame[] {
  if (playback === null || playback === undefined) return [];
  return framesFromTape(playback);
}

export type PlaybackInput =
  | { readonly kind: 'universe-result'; readonly result: UniverseGameResult }
  | { readonly kind: 'franchise'; readonly playback: UniverseGamePlayback };

/** Unified frame builder for both recorded shapes. */
export function playbackFrames(input: PlaybackInput): PlaybackFrame[] {
  return input.kind === 'universe-result' ? framesForUniverseResult(input.result) : framesForFranchisePlayback(input.playback);
}

export function metaForUniverseResult(result: UniverseGameResult | null | undefined): PlaybackMeta | null {
  if (result === null || result === undefined) return null;
  return {
    homeTeamId: result.homeTeamId,
    awayTeamId: result.awayTeamId,
    homeName: result.home.displayName,
    awayName: result.away.displayName,
    sourceLabel: 'Recorded period-by-period playback from the played game',
    hasPlayback: result.playback !== undefined,
  };
}

export function metaForFranchisePlayback(playback: UniverseGamePlayback | null | undefined): PlaybackMeta | null {
  if (playback === null || playback === undefined) return null;
  const hasTrips = playback.tape.some((e) => e.kind === 'trip');
  return {
    homeTeamId: playback.result.home.teamId,
    awayTeamId: playback.result.away.teamId,
    homeName: playback.result.home.displayName,
    awayName: playback.result.away.displayName,
    sourceLabel: hasTrips
      ? 'Recorded possession-tape playback from the played game'
      : 'Recorded period-by-period playback from the played game',
    hasPlayback: true,
  };
}

/** The raw recorded engine result behind a franchise playback. */
export function franchisePlaybackResult(playback: UniverseGamePlayback | null | undefined): FullCourtGameResult | null {
  return playback?.result ?? null;
}

/** Recorded explanation facts behind an arcade playback, if kept. */
export function playbackFacts(result: UniverseGameResult | null | undefined): GameResult['facts'] {
  return result?.playback?.facts ?? [];
}

/**
 * Adapts a recorded franchise result into the stored-summary shape
 * `BoxScoreTable` renders, using only the recorded boxes — never the
 * current rosters. `gameId`/`slot` are display placeholders for a replay
 * that was never persisted as a summary.
 */
export function franchisePlaybackSummary(playback: UniverseGamePlayback, phase: 'regular' | 'playoff' = 'regular'): UniverseGameSummary {
  const { result } = playback;
  const lines = [
    ...result.home.players.map((p) => ({ player: p, teamId: result.home.teamId as FranchiseId })),
    ...result.away.players.map((p) => ({ player: p, teamId: result.away.teamId as FranchiseId })),
  ].map(({ player: p, teamId }) => ({
    playerId: p.playerId,
    teamId,
    displayName: p.displayName,
    seconds: p.seconds,
    points: p.points,
    rebounds: p.rebounds.total,
    assists: p.assists,
    steals: p.steals,
    blocks: p.blocks,
    turnovers: p.turnovers,
    fgm: p.fieldGoals.made,
    fga: p.fieldGoals.attempted,
    tpm: p.threes.made,
    tpa: p.threes.attempted,
    ftm: p.freeThrows.made,
    fta: p.freeThrows.attempted,
    ...(p.injuredInGame === true ? { injuredInGame: true } : {}),
  }));
  return {
    gameId: `replay-${result.gameNumber}`,
    phase,
    slot: 0,
    round: null,
    seriesId: null,
    gameOrdinal: null,
    dayOffset: 0,
    homeTeamId: result.home.teamId as FranchiseId,
    awayTeamId: result.away.teamId as FranchiseId,
    homePoints: result.home.box.points,
    awayPoints: result.away.box.points,
    overtimePeriods: result.overtimePeriods,
    boxScore: lines,
  };
}

/* ---------------- playback position reducer ---------------- */

export interface PlaybackState {
  readonly index: number;
  readonly playing: boolean;
}

export type PlaybackAction =
  | { readonly type: 'play' }
  | { readonly type: 'pause' }
  | { readonly type: 'toggle' }
  | { readonly type: 'next' }
  | { readonly type: 'prev' }
  | { readonly type: 'restart' }
  | { readonly type: 'seek'; readonly index: number }
  | { readonly type: 'tick' };

export function initialPlaybackState(): PlaybackState {
  return { index: 0, playing: false };
}

function clampIndex(index: number, frameCount: number): number {
  if (frameCount <= 0) return 0;
  return Math.min(Math.max(0, index), frameCount - 1);
}

/**
 * Pure position transitions. `tick` (autoplay) advances one frame and stops
 * at the final frame; seeking/restarting pauses nothing implicitly except
 * `restart`, which returns to frame 0 paused.
 */
export function playbackReducer(state: PlaybackState, action: PlaybackAction, frameCount: number): PlaybackState {
  switch (action.type) {
    case 'play':
      return { index: clampIndex(state.index, frameCount), playing: frameCount > 1 };
    case 'pause':
      return { ...state, playing: false };
    case 'toggle':
      return state.playing ? { ...state, playing: false } : { index: clampIndex(state.index, frameCount), playing: frameCount > 1 };
    case 'next':
      return { ...state, index: clampIndex(state.index + 1, frameCount) };
    case 'prev':
      return { ...state, index: clampIndex(state.index - 1, frameCount) };
    case 'restart':
      return { index: 0, playing: false };
    case 'seek':
      return { ...state, index: clampIndex(action.index, frameCount) };
    case 'tick': {
      if (!state.playing || frameCount <= 1) return state;
      const next = state.index + 1;
      return next >= frameCount - 1 ? { index: frameCount - 1, playing: false } : { index: next, playing: true };
    }
  }
}

/* ---------------- reveal-safe playoff results ---------------- */

/**
 * True only for playoff results in a round the run has revealed. Callers
 * must use this (or the map helpers below) before a playoff score can
 * render or open — unrevealed rounds stay unreachable even if a projection
 * bracket already lists their series.
 */
export function isPlayoffResultRevealed(result: UniverseGameResult, revealedThroughPlayoffRound: number | null | undefined): boolean {
  if (result.phase !== 'playoff') return false;
  if (revealedThroughPlayoffRound === null || revealedThroughPlayoffRound === undefined) return false;
  return result.round <= revealedThroughPlayoffRound;
}

export function revealedPlayoffResults(results: readonly UniverseGameResult[], revealedThroughPlayoffRound: number): UniverseGameResult[] {
  return results.filter((r) => isPlayoffResultRevealed(r, revealedThroughPlayoffRound));
}

export function revealedPlayoffResultMap(
  results: readonly UniverseGameResult[],
  revealedThroughPlayoffRound: number,
): Map<string, UniverseGameResult> {
  const map = new Map<string, UniverseGameResult>();
  for (const r of revealedPlayoffResults(results, revealedThroughPlayoffRound)) map.set(r.gameId, r);
  return map;
}

/** Resolve one bracket game to its result only when that round is revealed. */
export function revealedPlayoffResultForGame(
  results: ReadonlyMap<string, UniverseGameResult>,
  gameId: string,
  revealedThroughPlayoffRound: number | null | undefined,
): UniverseGameResult | null {
  const result = results.get(gameId);
  if (result === undefined || !isPlayoffResultRevealed(result, revealedThroughPlayoffRound)) return null;
  return result;
}
