import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  type HoopLegacyAppliedApproach,
  type HoopLegacyApproachChoice,
  type HoopLegacyCareerRole,
  type HoopLegacyDevelopmentOffer,
  type HoopLegacyDevelopmentRecap,
  type HoopLegacyPlayerSeasonSummary,
  type HoopLegacyPlayerTotals,
  type HoopLegacyPositionNeed,
  type HoopLegacyPositionResponse,
  type HoopLegacyPregameDecision,
  type HoopLegacyRiseRatingKeyFacts,
  type HoopLegacySeasonSummary,
  type HoopLegacyUniverse,
  type PortraitLibrary,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyCareerSnapshot,
  HoopLegacyPositionAssignmentSnapshot,
  HoopLegacySeasonSnapshot,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_POSITION_ASSIGNMENT_GAMES,
  HOOP_LEGACY_PREGAME_DECISION_GAME_NUMBERS,
} from '@hoop-rush/engine';
import { formatAverage, formatShootingPercentage, recordLabel } from '#lib/format.js';
import { hoopLegacyPositionLabel } from './hoop-legacy-builder-presenter.js';
import { hoopLegacyLeaguePlayerEntries } from './hoop-legacy-watch.js';
import { hoopLegacyControlledHealthViewOf } from './hoop-legacy-health-view.js';
import {
  hoopLegacyFixtureViewOf,
  hoopLegacyPortraitViewOf,
  hoopLegacyTeamViewOf,
} from './hoop-legacy-presenter.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import type {
  HoopLegacyApproachOptionView,
  HoopLegacyAwardView,
  HoopLegacyChoiceResultView,
  HoopLegacyDecisionView,
  HoopLegacyDevelopmentOptionView,
  HoopLegacyDevelopmentRecapView,
  HoopLegacyDevelopmentView,
  HoopLegacyFeaturedOpponentView,
  HoopLegacyFixtureView,
  HoopLegacyHealthView,
  HoopLegacyLeaderGroupView,
  HoopLegacyNewsItemView,
  HoopLegacyOpportunityCompetitorView,
  HoopLegacyPlayerRecapView,
  HoopLegacyPositionAssignmentView,
  HoopLegacySeasonGameMarkerView,
  HoopLegacySeasonProgressView,
  HoopLegacySeasonStatLineView,
  HoopLegacySeasonSummaryView,
  HoopLegacySeasonView,
  HoopLegacySplitStatsView,
  HoopLegacyStandingRowView,
  HoopLegacyStandingsView,
  HoopLegacyTeamRecordView,
} from './hoop-legacy-view.js';

const APPROACH_LABELS: Readonly<Record<HoopLegacyApproachChoice, string>> = {
  'scoring-load': 'Take the scoring load',
  'creation-load': 'Run the offense',
  'defensive-assignment': 'Take the assignment',
};

const APPROACH_SHORT_LABELS: Readonly<Record<HoopLegacyApproachChoice, string>> = {
  'scoring-load': 'Scoring load',
  'creation-load': 'Creation load',
  'defensive-assignment': 'Defensive assignment',
};

const APPROACH_DESCRIPTIONS: Readonly<Record<HoopLegacyApproachChoice, string>> = {
  'scoring-load':
    'Play through your shot. Your usage rises and the offense runs through you while your role minutes hold.',
  'creation-load':
    'Handle more creation duty. You set up teammates and pressure the defense as a passer.',
  'defensive-assignment':
    "Guard the opponent's top perimeter threat and set the defensive tone for the group.",
};

const ROLE_LABELS: Readonly<Record<HoopLegacyCareerRole['assignment'], string>> = {
  starter: 'Starter',
  rotation: 'Rotation',
  bench: 'Bench',
  reserve: 'Reserve',
};

const POSITION_NEED_LABELS: Readonly<Record<HoopLegacyPositionNeed, string>> = {
  'injury-cover': 'Injury cover',
  'thin-rotation': 'Thin rotation',
  'opponent-matchup': 'Matchup need',
};

function positionCompetitorViewOf(entry: {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly minutesPerGame: number;
  readonly available: boolean;
}): HoopLegacyOpportunityCompetitorView {
  return {
    playerId: entry.playerId,
    displayName: entry.displayName,
    overall: entry.overall,
    minutesLabel: `${String(entry.minutesPerGame)} min / game`,
    available: entry.available,
  };
}

const DEVELOPMENT_RATING_LABELS: Readonly<Record<HoopLegacyRiseRatingKeyFacts, string>> = {
  insideScoring: 'Inside scoring',
  closeShot: 'Close shot',
  midrange: 'Midrange',
  threePoint: 'Three-point',
  freeThrow: 'Free throw',
  ballHandling: 'Ball handling',
  passing: 'Passing',
  offensiveIq: 'Offensive IQ',
  offensiveRebound: 'Offensive rebound',
  defensiveRebound: 'Defensive rebound',
  perimeterDefense: 'Perimeter defense',
  interiorDefense: 'Interior defense',
  steal: 'Steal',
  block: 'Block',
  defensiveIq: 'Defensive IQ',
  speed: 'Speed',
  strength: 'Strength',
  vertical: 'Vertical',
};

const AWARD_LABELS: Readonly<Record<string, string>> = {
  mvp: 'League MVP',
  dpoy: 'Defensive Player of the Year',
  'sixth-man': 'Sixth Man of the Year',
  'scoring-champ': 'Scoring champion',
  'finals-mvp': 'Finals MVP',
};

const LEADER_LABELS: Readonly<Record<string, string>> = {
  scoring: 'Scoring',
  rebounding: 'Rebounding',
  assists: 'Assists',
};

const ROUND_LABELS: Readonly<Record<number, string>> = {
  1: 'First round',
  2: 'Conference semifinals',
  3: 'Conference finals',
  4: 'Finals',
};

export interface HoopLegacyChoiceOutcomeState {
  readonly phase: 'regular-season' | 'postseason';
  readonly fixtureId: string;
  readonly scheduleOrder: number | null;
  readonly round: number | null;
  readonly seriesSlot: number | null;
  readonly gameOrdinal: number | null;
  readonly homeFranchiseId: string;
  readonly awayFranchiseId: string;
  readonly homePoints: number;
  readonly awayPoints: number;
  readonly overtimePeriods: number;
  readonly applied: HoopLegacyAppliedApproach | null;
  readonly outcome: 'played' | 'forfeit';
  readonly forfeitFranchiseIds: readonly string[];
  readonly injuries: readonly {
    readonly playerId: string;
    readonly gamesMissed: number;
  }[];
}

export interface HoopLegacySeasonViewInput {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot;
  readonly season: HoopLegacySeasonSnapshot;
  readonly summary: HoopLegacySeasonSummary | null;
  /** Committed current-season totals for the controlled athlete, when active. */
  readonly statLine: HoopLegacyPlayerSeasonSummary | null;
  readonly manifest: HoopRushManifest | null;
  readonly portraitLibrary: PortraitLibrary | null;
  readonly selectedApproach: HoopLegacyApproachChoice | null;
  readonly selectedDevelopment: HoopLegacyRiseRatingKeyFacts | null;
  readonly developmentSkipped: boolean;
  /** The committed reply read from the save, shared with the pregame card. */
  readonly positionAssignment: HoopLegacyPositionAssignmentSnapshot | null;
  /** The reply being retried, if any; never a second decision stop. */
  readonly positionResponse: HoopLegacyPositionResponse | null;
  readonly positionError: HoopLegacySetupErrorView | null;
  readonly lastChoice: HoopLegacyChoiceOutcomeState | null;
  readonly busy: boolean;
  readonly pauseRequested: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

interface PlayerIdentity {
  readonly playerId: string;
  readonly displayName: string;
  readonly franchiseId: string;
  readonly playerExternalId?: string;
}

function playerDirectoryOf(universe: HoopLegacyUniverse): ReadonlyMap<string, PlayerIdentity> {
  const directory = new Map<string, PlayerIdentity>();
  for (const franchise of universe.pinnedRoster.franchises) {
    for (const player of franchise.players) {
      directory.set(player.playerId, {
        playerId: player.playerId,
        displayName: player.displayName,
        franchiseId: franchise.franchiseId,
        playerExternalId: player.playerExternalId,
      });
    }
  }
  for (const entry of hoopLegacyLeaguePlayerEntries(universe)) {
    directory.set(entry.player.playerId, {
      ...directory.get(entry.player.playerId),
      playerId: entry.player.playerId,
      displayName: entry.player.displayName,
      franchiseId: entry.franchiseId,
    });
  }
  return directory;
}

function controlledPlayerIdOf(universe: HoopLegacyUniverse): string | null {
  return universe.career?.controlledPlayerId ?? null;
}

function controlledFranchiseIdOf(universe: HoopLegacyUniverse): string | null {
  return universe.career?.placement?.franchiseId ?? null;
}

function controlledHealthOf(input: HoopLegacySeasonViewInput) {
  const career = input.careerSnapshot.career;
  if (career === null) return null;
  return hoopLegacyControlledHealthViewOf({
    universe: input.universe,
    career,
    health: input.season.health,
    stage: input.season.stage,
    nextFixture: input.season.nextFixture,
    pendingDecision: input.season.pendingDecision,
  });
}

function playerNameOf(universe: HoopLegacyUniverse, playerId: string): string | null {
  for (const franchise of universe.pinnedRoster.franchises) {
    const player = franchise.players.find((candidate) => candidate.playerId === playerId);
    if (player !== undefined) return player.displayName;
  }
  const addition = hoopLegacyLeaguePlayerEntries(universe).find(
    (candidate) => candidate.player.playerId === playerId,
  );
  return addition?.player.displayName ?? null;
}

function seasonGameMarkers(
  universe: HoopLegacyUniverse,
  controlledFranchiseId: string,
  nextFixtureIndex: number,
  pending: boolean,
): {
  readonly markers: readonly HoopLegacySeasonGameMarkerView[];
  readonly played: number;
  readonly total: number;
} {
  const controlledFixtures = universe.fixtures.filter(
    (fixture) =>
      fixture.homeFranchiseId === controlledFranchiseId ||
      fixture.awayFranchiseId === controlledFranchiseId,
  );
  const played = controlledFixtures.filter(
    (fixture) => fixture.scheduleOrder < nextFixtureIndex,
  ).length;
  const meaningful = new Set<number>(HOOP_LEGACY_PREGAME_DECISION_GAME_NUMBERS);
  const markers = controlledFixtures.map((_, index) => {
    const gameNumber = index + 1;
    return {
      gameNumber,
      played: index < played,
      meaningful: meaningful.has(gameNumber),
      current: pending && index === played,
    };
  });
  return { markers, played, total: controlledFixtures.length };
}

function progressOf(
  input: HoopLegacySeasonViewInput,
  franchiseId: string | null,
): HoopLegacySeasonProgressView {
  const games =
    franchiseId === null
      ? { markers: [], played: 0, total: 0 }
      : seasonGameMarkers(
          input.universe,
          franchiseId,
          input.universe.nextFixtureIndex,
          input.season.pendingDecision !== null,
        );
  return {
    controlledGamesPlayed: games.played,
    controlledGamesTotal: games.total,
    leagueGamesPlayed: input.universe.nextFixtureIndex,
    leagueGamesTotal: HOOP_LEGACY_SEASON_FIXTURE_COUNT,
    playoffGamesPlayed: input.season.playoffGamesPlayed,
    markers: games.markers,
  };
}

function defenseSideLabel(decision: HoopLegacyPregameDecision): string {
  return decision.side === 'home' ? 'Home' : 'Away';
}

/**
 * The opponent player the Game Day matchup features: the highest overall on
 * that franchise in the live league read, when that read carries overalls.
 * Older saves without one simply feature nobody instead of guessing.
 */
function featuredOpponentOf(
  universe: HoopLegacyUniverse,
  opponentFranchiseId: string,
): HoopLegacyFeaturedOpponentView | null {
  let best: HoopLegacyFeaturedOpponentView | null = null;
  for (const entry of hoopLegacyLeaguePlayerEntries(universe)) {
    if (entry.franchiseId !== opponentFranchiseId) continue;
    const overall = entry.player.overall;
    if (overall === undefined) continue;
    if (
      best === null ||
      overall > best.overall ||
      (overall === best.overall && entry.player.displayName < best.displayName)
    ) {
      best = {
        playerId: entry.player.playerId,
        displayName: entry.player.displayName,
        overall,
      };
    }
  }
  return best;
}

function fixtureWithFeaturedOpponent(
  universe: HoopLegacyUniverse,
  fixture: HoopLegacyFixtureView,
  controlledFranchiseId: string | null,
): HoopLegacyFixtureView {
  const opponentFranchiseId =
    controlledFranchiseId === null
      ? null
      : fixture.home.id === controlledFranchiseId
        ? fixture.away.id
        : fixture.away.id === controlledFranchiseId
          ? fixture.home.id
          : null;
  if (opponentFranchiseId === null) return fixture;
  return {
    ...fixture,
    featuredOpponent: featuredOpponentOf(universe, opponentFranchiseId),
  };
}

function decisionFixtureViewOf(
  universe: HoopLegacyUniverse,
  decision: HoopLegacyPregameDecision,
  manifest: HoopRushManifest | null,
): HoopLegacyFixtureView {
  const opponentFranchiseId =
    decision.side === 'home' ? decision.awayFranchiseId : decision.homeFranchiseId;
  const featuredOpponent = featuredOpponentOf(universe, opponentFranchiseId);
  if (decision.phase === 'regular-season' && decision.scheduleOrder !== null) {
    const fixture = universe.fixtures[decision.scheduleOrder];
    if (fixture !== undefined) {
      return {
        ...hoopLegacyFixtureViewOf(universe, fixture, manifest),
        featuredOpponent,
      };
    }
  }
  return {
    id: decision.fixtureId,
    label:
      decision.round === null || decision.gameOrdinal === null
        ? 'Playoff game'
        : `${ROUND_LABELS[decision.round] ?? 'Playoffs'} · Game ${String(decision.gameOrdinal)}`,
    home: hoopLegacyTeamViewOf(universe, decision.homeFranchiseId, manifest),
    away: hoopLegacyTeamViewOf(universe, decision.awayFranchiseId, manifest),
    featuredOpponent,
  };
}

function decisionViewOf(input: HoopLegacySeasonViewInput): HoopLegacyDecisionView | null {
  const decision = input.season.pendingDecision;
  if (decision === null) return null;
  const fixture = decisionFixtureViewOf(input.universe, decision, input.manifest);
  const opponent = decision.side === 'home' ? fixture.away : fixture.home;
  const options: HoopLegacyApproachOptionView[] = decision.options.map((id) => ({
    id,
    label: APPROACH_LABELS[id],
    description: APPROACH_DESCRIPTIONS[id],
  }));
  const selected = options.some((option) => option.id === input.selectedApproach)
    ? input.selectedApproach
    : null;
  const controlledGames = progressOf(input, controlledFranchiseIdOf(input.universe));
  const headline =
    decision.phase === 'regular-season'
      ? `Game ${String(controlledGames.controlledGamesPlayed + 1)} needs a plan`
      : `${ROUND_LABELS[decision.round ?? 0] ?? 'Playoffs'} · Game ${String(decision.gameOrdinal ?? 1)}`;
  const description =
    decision.phase === 'regular-season'
      ? `Your ${ROLE_LABELS[decision.role.assignment].toLowerCase()} role gives you ${String(decision.role.minutesPerGame)} minutes against the ${opponent.label}. Choose how you want to play before the tip.`
      : `The ${fixture.home.label} host the ${fixture.away.label}. Set your approach before this playoff game.`;
  return {
    decisionId: decision.decisionId,
    phaseLabel: decision.phase === 'regular-season' ? 'Regular season' : 'Playoffs',
    headline,
    description,
    fixture,
    opponent,
    sideLabel: defenseSideLabel(decision),
    roleLabel: ROLE_LABELS[decision.role.assignment],
    minutesLabel: `${String(decision.role.minutesPerGame)} min / game`,
    options,
    selectedApproach: selected,
    development: developmentViewOf(input),
    positionAssignment: positionAssignmentViewOf(input),
    canSubmit: selected !== null && !input.busy,
    canWatch: selected !== null && !input.busy,
    busy: input.busy,
    health: controlledHealthOf(input),
  };
}

/**
 * Presents the queued skill offer beside the approach choice. It reads only
 * the saved offer and the same role facts the decision already shows, so the
 * player can compare skills without a second stop or a re-derived projection.
 */
function developmentViewOf(input: HoopLegacySeasonViewInput): HoopLegacyDevelopmentView | null {
  const offer: HoopLegacyDevelopmentOffer | null = input.season.pendingDevelopment;
  const decision = input.season.pendingDecision;
  if (offer === null || decision === null) return null;
  const selected = offer.options.some((option) => option.rating === input.selectedDevelopment)
    ? input.selectedDevelopment
    : null;
  const options: HoopLegacyDevelopmentOptionView[] = offer.options.map((option) => ({
    rating: option.rating,
    label: DEVELOPMENT_RATING_LABELS[option.rating],
    current: option.current,
    cap: option.cap,
    headroom: option.headroom,
    points: option.points,
    effectLabel: `${String(option.current)} → ${String(option.current + option.points)} · ${String(
      option.headroom - option.points,
    )} room left to a ${String(option.cap)} cap`,
  }));
  const roleLabel = ROLE_LABELS[decision.role.assignment];
  const minutes = String(decision.role.minutesPerGame);
  return {
    offerId: offer.offerId,
    windowLabel: `Your game ${String(offer.gameNumber)} · midseason session`,
    headline: 'Train one skill before tip-off',
    detail:
      'Pick one skill to train with this game, or skip and keep every rating as it is. The block commits with the game result and the next game reads the saved rating and overall.',
    roleContext: `Your ${roleLabel.toLowerCase()} role gets ${minutes} minutes a game${
      offer.available ? '' : ', and you are out for this game so physical work is not on the table'
    }.`,
    options,
    selectedRating: selected,
    skipped: input.developmentSkipped,
    busy: input.busy,
  };
}

/**
 * Presents the temporary assignment on the same stop as the approach choice.
 * Every fact comes from the application read: the pending offer, the saved
 * reply, or the expired window. It never adds a stop or re-derives a role.
 */
export function positionAssignmentViewOf(
  input: HoopLegacySeasonViewInput,
): HoopLegacyPositionAssignmentView | null {
  const read = input.positionAssignment;
  if (read === null || read.status === 'none') return null;
  const offer = read.offer;
  const assignment = read.assignment;
  const source = offer ?? assignment?.offer;
  if (source === undefined) return null;
  const preferred = hoopLegacyPositionLabel(source.preferredPosition);
  const assigned = hoopLegacyPositionLabel(source.assignedPosition);
  const pending = read.status === 'pending' && offer !== null;
  const options = pending
    ? offer.options.map((option) => ({
        response: option.response,
        label: option.label,
        summary: option.summary,
        tradeOff: option.tradeOff,
        roleLabel: ROLE_LABELS[option.role.assignment],
        minutesLabel: `${String(option.role.minutesPerGame)} min / game`,
        positionLabel:
          option.assignedPosition === null
            ? `Keep ${preferred}`
            : `Cover ${hoopLegacyPositionLabel(option.assignedPosition)}`,
      }))
    : [];
  return {
    status: read.status,
    headline: pending
      ? `Your coach needs ${assigned} cover`
      : read.status === 'resolved'
        ? `Saved reply · ${assigned} cover`
        : `The ${assigned} window is over`,
    needLabel: POSITION_NEED_LABELS[source.need],
    reasonLabel: source.reason,
    preferredPositionLabel: preferred,
    assignedPositionLabel: assigned,
    tradeOffLabel: source.tradeOff,
    ahead: source.ahead.map(positionCompetitorViewOf),
    options,
    selectedResponse:
      pending && input.positionResponse !== null
        ? input.positionResponse
        : (assignment?.response ?? null),
    coachResponseLabel: assignment?.coachResponse ?? null,
    windowLabel: pending
      ? `Starts with this game · ${String(HOOP_LEGACY_POSITION_ASSIGNMENT_GAMES)} controlled games`
      : read.status === 'resolved'
        ? `${String(read.gamesRemaining)} of ${String(HOOP_LEGACY_POSITION_ASSIGNMENT_GAMES)} controlled games left`
        : 'Window closed',
    savedNote: pending
      ? 'Saving a reply keeps this stop open. Watch and Simulate still work.'
      : read.status === 'resolved'
        ? 'Saved with the league. Reloading returns to the same reply.'
        : 'No reply is needed for an earlier window.',
    canRespond:
      pending && read.canRespond && read.allowedResponses.length > 0 && offer.options.length === 3,
    busy: input.busy,
    error: input.positionError,
  };
}

/** Formats the saved recap for both the career hub and the Player screen. */
export function hoopLegacyDevelopmentRecapViewOf(
  recap: HoopLegacyDevelopmentRecap,
): HoopLegacyDevelopmentRecapView {
  const skillLabel = DEVELOPMENT_RATING_LABELS[recap.rating];
  const unchangedOverall = recap.overallBefore === recap.overallAfter;
  return {
    skillLabel,
    before: recap.before,
    after: recap.after,
    cap: recap.cap,
    pointsLabel: recap.applied ? `+${String(recap.points)}` : 'No gain · already at cap',
    overallBefore: recap.overallBefore,
    overallAfter: recap.overallAfter,
    overallLabel: `${String(recap.overallBefore)} → ${String(recap.overallAfter)}`,
    unchangedOverall,
    applied: recap.applied,
    reasonLabel: recap.applied ? 'Skill gained' : 'Capped',
    note: recap.applied
      ? unchangedOverall
        ? `${skillLabel} improved, but your rounded OVR held steady.`
        : 'Your overall moved with the skill gain.'
      : `${skillLabel} was already at its cap, so ratings and OVR stayed put.`,
  };
}

function appliedLabelOf(applied: HoopLegacyAppliedApproach, universe: HoopLegacyUniverse): string {
  const base = APPROACH_SHORT_LABELS[applied.approach];
  switch (applied.note) {
    case 'applied': {
      const opponent =
        applied.assignedOpponentPlayerId === null
          ? null
          : playerNameOf(universe, applied.assignedOpponentPlayerId);
      return opponent === null
        ? `${base} applied.`
        : `${base} applied · matched up with ${opponent}.`;
    }
    case 'not-dressed':
      return `${base} had no effect: you were not dressed for this game.`;
    case 'unavailable':
      return `${base} had no effect: you were unavailable.`;
    case 'no-minutes':
      return `${base} had no effect: your role had no minutes.`;
    case 'no-opponent-target':
      return `${base} had no effect: no matchup target was available.`;
  }
}

function lastChoiceViewOf(
  input: HoopLegacySeasonViewInput,
  last: HoopLegacyChoiceOutcomeState | null,
): HoopLegacyChoiceResultView | null {
  if (last === null) return null;
  const fixture =
    last.phase === 'regular-season' && last.scheduleOrder !== null
      ? (() => {
          const scheduled = input.universe.fixtures[last.scheduleOrder];
          return scheduled === undefined
            ? null
            : hoopLegacyFixtureViewOf(input.universe, scheduled, input.manifest);
        })()
      : null;
  const home = hoopLegacyTeamViewOf(input.universe, last.homeFranchiseId, input.manifest);
  const away = hoopLegacyTeamViewOf(input.universe, last.awayFranchiseId, input.manifest);
  const resolvedFixture = fixture ?? {
    id: last.fixtureId,
    label:
      last.round === null || last.gameOrdinal === null
        ? 'Playoff game'
        : `${ROUND_LABELS[last.round] ?? 'Playoffs'} · Game ${String(last.gameOrdinal)}`,
    home,
    away,
  };
  const userFranchiseId = controlledFranchiseIdOf(input.universe);
  const userSide =
    userFranchiseId === null
      ? null
      : resolvedFixture.home.id === userFranchiseId
        ? 'home'
        : resolvedFixture.away.id === userFranchiseId
          ? 'away'
          : null;
  const winner = last.homePoints > last.awayPoints ? 'home' : 'away';
  const won = userSide === null ? null : winner === userSide;
  const forfeit =
    last.outcome === 'forfeit' && last.forfeitFranchiseIds.length > 0
      ? last.forfeitFranchiseIds
          .map(
            (franchiseId) =>
              hoopLegacyTeamViewOf(input.universe, franchiseId, input.manifest).label,
          )
          .join(' and ')
      : null;
  const controlledId = controlledPlayerIdOf(input.universe);
  const injury =
    controlledId === null
      ? null
      : (last.injuries.find((entry) => entry.playerId === controlledId) ?? null);
  return {
    fixture: resolvedFixture,
    score: {
      home: last.homePoints,
      away: last.awayPoints,
      overtimePeriods: last.overtimePeriods,
    },
    finalLabel:
      last.outcome === 'forfeit'
        ? 'Forfeit'
        : last.overtimePeriods <= 0
          ? 'Final'
          : last.overtimePeriods === 1
            ? 'Final / OT'
            : `Final / ${String(last.overtimePeriods)}OT`,
    appliedLabel: last.applied === null ? null : appliedLabelOf(last.applied, input.universe),
    outcomeLabel:
      forfeit !== null
        ? `${forfeit} forfeited 2–0 with fewer than five available players.`
        : won === null
          ? 'The result is saved.'
          : won
            ? `${winner === 'home' ? resolvedFixture.home.label : resolvedFixture.away.label} win.`
            : 'Your team lost, but the result is saved.',
    won,
    userSide,
    outcome: last.outcome,
    injuryLabel:
      injury === null
        ? null
        : `You are out for ${String(injury.gamesMissed)} ${injury.gamesMissed === 1 ? 'game' : 'games'}.`,
    savedBoxFixtureId:
      last.phase === 'regular-season' && last.outcome === 'played' ? last.fixtureId : null,
    assignedOpponentPlayerId:
      last.applied?.note === 'applied' ? last.applied.assignedOpponentPlayerId : null,
  };
}

export function hoopLegacySplitStatsViewOf(
  totals: HoopLegacyPlayerTotals,
): HoopLegacySplitStatsView {
  const games = totals.gamesPlayed;
  return {
    gamesPlayed: String(games),
    minutesPerGame: formatAverage(totals.seconds / 60, games),
    pointsPerGame: formatAverage(totals.points, games),
    reboundsPerGame: formatAverage(totals.rebounds, games),
    assistsPerGame: formatAverage(totals.assists, games),
    stealsPerGame: formatAverage(totals.steals, games),
    blocksPerGame: formatAverage(totals.blocks, games),
    fieldGoalPct: formatShootingPercentage(totals.fgm, totals.fga),
    threePointPct: formatShootingPercentage(totals.tpm, totals.tpa),
    freeThrowPct: formatShootingPercentage(totals.ftm, totals.fta),
  };
}

/**
 * Formats the compact career-home stat line: games played, minutes, points,
 * rebounds, assists, steals, and blocks for the regular season, with the
 * postseason split beside it when the athlete has played there.
 */
function statLineViewOf(
  player: HoopLegacyPlayerSeasonSummary | null,
): HoopLegacySeasonStatLineView | null {
  if (player === null) return null;
  const regular = hoopLegacySplitStatsViewOf(player.regularSeason);
  const playoffs = hoopLegacySplitStatsViewOf(player.playoffs);
  return {
    gamesPlayed: regular.gamesPlayed,
    minutesPerGame: regular.minutesPerGame,
    pointsPerGame: regular.pointsPerGame,
    reboundsPerGame: regular.reboundsPerGame,
    assistsPerGame: regular.assistsPerGame,
    stealsPerGame: regular.stealsPerGame,
    blocksPerGame: regular.blocksPerGame,
    playoffGamesPlayed: playoffs.gamesPlayed,
    playoffMinutesPerGame: playoffs.minutesPerGame,
    playoffPointsPerGame: playoffs.pointsPerGame,
    playoffReboundsPerGame: playoffs.reboundsPerGame,
    playoffAssistsPerGame: playoffs.assistsPerGame,
    playoffStealsPerGame: playoffs.stealsPerGame,
    playoffBlocksPerGame: playoffs.blocksPerGame,
    hasPlayoffs: player.playoffs.gamesPlayed > 0,
  };
}

function playerRecapOf(input: HoopLegacySeasonViewInput): HoopLegacyPlayerRecapView | null {
  const summary = input.summary;
  const player = summary?.controlledPlayer ?? null;
  if (summary === null || player === null) return null;
  const prospect = input.careerSnapshot.draft?.prospects.find(
    (candidate) => candidate.prospectId === player.playerId,
  );
  const franchiseId = player.franchiseId ?? controlledFranchiseIdOf(input.universe) ?? '';
  return {
    displayName: player.displayName,
    team: hoopLegacyTeamViewOf(input.universe, franchiseId, input.manifest),
    roleLabel: player.role === null ? 'Role unavailable' : ROLE_LABELS[player.role.assignment],
    portrait: hoopLegacyPortraitViewOf(
      input.portraitLibrary,
      player.playerId,
      player.displayName,
      prospect?.portraitId ?? null,
    ),
    regularSeason: hoopLegacySplitStatsViewOf(player.regularSeason),
    playoffs: hoopLegacySplitStatsViewOf(player.playoffs),
    careerTotalsLabel: `${String(player.career.totals.points)} pts · ${String(
      player.career.totals.rebounds,
    )} reb · ${String(player.career.totals.assists)} ast in ${String(
      player.career.totals.gamesPlayed,
    )} career games`,
  };
}

function awardViewsOf(
  input: HoopLegacySeasonViewInput,
  directory: ReadonlyMap<string, PlayerIdentity>,
): HoopLegacyAwardView[] {
  const summary = input.summary;
  if (summary === null) return [];
  const controlledId = controlledPlayerIdOf(input.universe);
  const prospect = input.careerSnapshot.draft?.prospects.find(
    (candidate) => candidate.prospectId === controlledId,
  );
  const awards = [
    summary.awards.mvp,
    summary.awards.defensivePlayerOfTheYear,
    summary.awards.sixthManOfTheYear,
    summary.awards.scoringChampion,
    summary.awards.finalsMvp,
  ];
  const views: HoopLegacyAwardView[] = [];
  for (const award of awards) {
    if (award === null) continue;
    const identity = directory.get(award.playerId);
    const isUser = award.playerId === controlledId;
    views.push({
      id: award.awardId,
      label: AWARD_LABELS[award.awardId] ?? award.awardId,
      playerId: award.playerId,
      playerName: award.displayName,
      team: hoopLegacyTeamViewOf(input.universe, award.franchiseId, input.manifest),
      summary: award.summary,
      isUser,
      ...(identity?.playerExternalId === undefined
        ? {}
        : { playerExternalId: identity.playerExternalId }),
      portrait: isUser
        ? hoopLegacyPortraitViewOf(
            input.portraitLibrary,
            award.playerId,
            award.displayName,
            prospect?.portraitId ?? null,
          )
        : null,
    });
  }
  return views;
}

function leaderViewsOf(
  input: HoopLegacySeasonViewInput,
  directory: ReadonlyMap<string, PlayerIdentity>,
): HoopLegacyLeaderGroupView[] {
  const summary = input.summary;
  if (summary === null) return [];
  const controlledId = controlledPlayerIdOf(input.universe);
  return (['scoring', 'rebounding', 'assists'] as const)
    .map((id) => ({
      id,
      label: LEADER_LABELS[id] ?? id,
      rows: summary.awards.leaders[id].slice(0, 3).map((leader) => ({
        playerId: leader.playerId,
        playerExternalId: directory.get(leader.playerId)?.playerExternalId,
        playerName: directory.get(leader.playerId)?.displayName ?? leader.displayName,
        team: hoopLegacyTeamViewOf(input.universe, leader.franchiseId, input.manifest),
        valueLabel: leader.value.toFixed(1),
        isUser: leader.playerId === controlledId,
      })),
    }))
    .filter((group) => group.rows.length > 0);
}

function standingsOf(input: HoopLegacySeasonViewInput): HoopLegacyStandingsView {
  const summary = input.summary;
  const userTeamId = controlledFranchiseIdOf(input.universe);
  const rowsOf = (
    rows: HoopLegacySeasonSummary['standings']['east'],
  ): HoopLegacyStandingRowView[] =>
    [...rows]
      .sort((left, right) => left.seed - right.seed)
      .map((row) => ({
        team: hoopLegacyTeamViewOf(input.universe, row.teamId, input.manifest),
        wins: row.wins,
        losses: row.losses,
        seedLabel: `No. ${String(row.seed)}`,
        qualified: row.qualified,
        pointDifferentialLabel:
          row.pointDifferential > 0
            ? `+${String(row.pointDifferential)}`
            : String(row.pointDifferential),
        isUserTeam: row.teamId === userTeamId,
      }));
  return summary === null
    ? { east: [], west: [], userTeamId }
    : {
        east: rowsOf(summary.standings.east),
        west: rowsOf(summary.standings.west),
        userTeamId,
      };
}

function teamRecordOf(input: HoopLegacySeasonViewInput): HoopLegacyTeamRecordView | null {
  const summary = input.summary;
  const record = summary?.teamRecord ?? null;
  const userTeamId = controlledFranchiseIdOf(input.universe);
  if (summary === null || record === null || userTeamId === null) return null;
  const champion = summary.championFranchiseId === userTeamId;
  const finals = summary.runnerUpFranchiseId === userTeamId;
  const outcome = champion
    ? { label: 'Champions', tone: 'champion' as const }
    : finals
      ? { label: 'Finals', tone: 'finals' as const }
      : record.qualified
        ? { label: 'Playoff team', tone: 'playoffs' as const }
        : { label: 'Missed playoffs', tone: 'missed' as const };
  return {
    team: hoopLegacyTeamViewOf(input.universe, userTeamId, input.manifest),
    recordLabel: recordLabel(record.wins, record.losses),
    seedLabel: `No. ${String(record.seed)} seed`,
    playoffRecordLabel:
      record.playoffWins + record.playoffLosses === 0
        ? 'No playoff games'
        : `${String(record.playoffWins)}–${String(record.playoffLosses)} in the playoffs`,
    outcomeLabel: outcome.label,
    outcomeTone: outcome.tone,
  };
}

function summaryViewOf(input: HoopLegacySeasonViewInput): HoopLegacySeasonSummaryView | null {
  const summary = input.summary;
  if (summary === null) return null;
  const directory = playerDirectoryOf(input.universe);
  const champion = hoopLegacyTeamViewOf(
    input.universe,
    summary.championFranchiseId,
    input.manifest,
  );
  const runnerUp = hoopLegacyTeamViewOf(
    input.universe,
    summary.runnerUpFranchiseId,
    input.manifest,
  );
  return {
    headline: `${champion.label} win the title`,
    description: `${champion.label} beat the ${runnerUp.label} for the ${input.universe.seasonKey} championship. Your season is saved with its standings, awards, and statistical recap.`,
    completedLabel: `Completed ${summary.completedAtIso.slice(0, 10)}`,
    champion,
    runnerUp,
    championIsUser: summary.championFranchiseId === controlledFranchiseIdOf(input.universe),
    teamRecord: teamRecordOf(input),
    playerRecap: playerRecapOf(input),
    awards: awardViewsOf(input, directory),
    leaders: leaderViewsOf(input, directory),
    standings: standingsOf(input),
  };
}

function newsOf(
  input: HoopLegacySeasonViewInput,
  decision: HoopLegacyDecisionView | null,
  lastResult: HoopLegacyChoiceResultView | null,
  summary: HoopLegacySeasonSummaryView | null,
  health: HoopLegacyHealthView | null,
): HoopLegacyNewsItemView[] {
  const items: HoopLegacyNewsItemView[] = [];
  const career = input.careerSnapshot.career;
  if (career?.status === 'retired') {
    const retirement = career.retirement;
    items.push({
      id: 'career-retired',
      tone: 'accent',
      title: 'Career complete',
      body: `Retired after ${retirement?.seasonKey ?? input.universe.seasonKey} at age ${String(
        retirement?.age ?? 0,
      )} with ${String(retirement?.overall ?? 0)} OVR. The league keeps running.`,
    });
  } else if (career?.status === 'free-agent') {
    items.push({
      id: 'career-free-agent',
      tone: 'accent',
      title: 'Free agent',
      body: 'The athlete is unsigned. Pick a saved veteran offer before the season moves on.',
    });
  } else if (career?.placement !== null && career?.placement !== undefined) {
    const team = hoopLegacyTeamViewOf(input.universe, career.placement.franchiseId, input.manifest);
    items.push({
      id: 'placement',
      tone: 'positive',
      title:
        career.placement.kind === 'drafted'
          ? `Drafted by the ${team.label}`
          : `Signed with the ${team.label}`,
      body:
        career.placement.kind === 'drafted'
          ? `Round ${String(career.placement.round)}, pick ${String(career.placement.pick)}. Your first NBA season is on the calendar.`
          : `The contract is signed. Your first NBA season is on the calendar.`,
    });
  }
  if (health !== null && health.tone === 'unavailable') {
    items.push({
      id: 'injury-report',
      tone: 'accent',
      title: 'Injury report',
      body: `${health.label}. ${health.detail}`,
    });
  } else if (health !== null && health.tone === 'fatigued') {
    items.push({
      id: 'workload-report',
      tone: 'info',
      title: 'Workload watch',
      body: health.detail,
    });
  }
  if (decision !== null) {
    items.push({
      id: 'next-decision',
      tone: 'accent',
      title: 'Your next game needs a plan',
      body: `${decision.opponent.label} are next. Pick an approach before tip-off to set how your athlete plays.`,
    });
  }
  if (lastResult !== null) {
    const applied = lastResult.appliedLabel === null ? '' : ` ${lastResult.appliedLabel}`;
    items.push({
      id: 'last-result',
      tone: 'info',
      title: `${lastResult.fixture.away.label} at ${lastResult.fixture.home.label}`,
      body:
        lastResult.outcome === 'forfeit'
          ? `${lastResult.outcomeLabel}${applied}`
          : `${lastResult.finalLabel}: ${String(lastResult.score.away)}–${String(
              lastResult.score.home,
            )}.${applied}`,
    });
  }
  if (summary !== null) {
    items.push({
      id: 'season-complete',
      tone: 'positive',
      title: 'Season complete',
      body: summary.description,
    });
  }
  return items.slice(0, 5);
}

export function hoopLegacySeasonViewOf(input: HoopLegacySeasonViewInput): HoopLegacySeasonView {
  const franchiseId = controlledFranchiseIdOf(input.universe);
  const decision = decisionViewOf(input);
  const lastResult = lastChoiceViewOf(input, input.lastChoice);
  const summary = summaryViewOf(input);
  const progress = progressOf(input, franchiseId);
  const health = controlledHealthOf(input);
  const career = input.careerSnapshot.career;
  const leagueOnly = career !== null && career.status !== 'active';
  const stage = input.season.stage;
  const stageLabel =
    stage === 'complete'
      ? 'Season complete'
      : stage === 'postseason'
        ? 'Playoffs'
        : 'Regular season';
  const statusLabel =
    stage === 'complete'
      ? 'Saved season'
      : stage === 'postseason'
        ? `Playoffs · ${String(input.season.playoffGamesPlayed)} games played`
        : leagueOnly
          ? `League · ${String(progress.leagueGamesPlayed)} of ${String(progress.leagueGamesTotal)} games`
          : `${String(progress.controlledGamesPlayed)} of ${String(
              progress.controlledGamesTotal,
            )} games`;
  const headline =
    stage === 'complete'
      ? (summary?.headline ?? 'Your season is complete')
      : input.busy
        ? 'Simulating your season'
        : decision !== null
          ? decision.headline
          : stage === 'postseason'
            ? 'The playoffs are live'
            : leagueOnly
              ? 'The league is moving'
              : progress.controlledGamesPlayed === 0
                ? 'Your season starts here'
                : 'The season is moving';
  const description =
    stage === 'complete'
      ? (summary?.description ??
        'The season is saved on this device with its final standings and awards.')
      : input.busy
        ? input.pauseRequested
          ? 'Finishing the current batch, then pausing at the last committed boundary.'
          : 'Games are simulating in the worker and committing in schedule order. Progress below is durable.'
        : decision !== null
          ? decision.description
          : leagueOnly
            ? 'The league is running without a controlled athlete. Every result still commits before it is shown.'
            : stage === 'postseason'
              ? 'Advance the next playoff game or fast-forward to the next decision. Every result commits before it is shown.'
              : progress.controlledGamesPlayed === 0
                ? 'Your league calendar and first matchup are set. Simulate your career to the first meaningful game.'
                : 'Simulate your career to the next meaningful game, or take it one batch at a time.';
  const nextFixture =
    input.season.nextFixture === null
      ? null
      : fixtureWithFeaturedOpponent(
          input.universe,
          hoopLegacyFixtureViewOf(input.universe, input.season.nextFixture, input.manifest),
          franchiseId,
        );
  return {
    stage,
    stageLabel,
    statusLabel,
    headline,
    description,
    progress,
    statLine: statLineViewOf(input.statLine),
    nextFixture,
    decision,
    developmentRecap:
      input.season.lastDevelopment === null
        ? null
        : hoopLegacyDevelopmentRecapViewOf(input.season.lastDevelopment),
    lastResult,
    summary,
    news: newsOf(input, decision, lastResult, summary, health),
    busy: input.busy,
    busyLabel:
      input.pauseRequested && input.busy ? 'Pausing after this batch…' : 'Simulating your season…',
    paused: input.pauseRequested,
    pauseRequested: input.pauseRequested,
    canSimulateCareer: !input.busy && stage !== 'complete' && decision === null,
    canNextGame: !input.busy && stage !== 'complete' && decision === null,
    canPause: input.busy && !input.pauseRequested,
    error: input.error,
    health,
    simulateLabel: leagueOnly ? 'Simulate league' : 'Simulate career',
    leagueOnly,
  };
}

export { APPROACH_DESCRIPTIONS, APPROACH_LABELS, ROLE_LABELS };
