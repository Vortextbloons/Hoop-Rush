import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  NBA_PLAYOFF_SERIES_WINS,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyDevelopmentFocus,
  type HoopLegacyPlayerTotals,
  type HoopLegacyPregameDecision,
  type HoopLegacyRiseRatingKeyFacts,
  type HoopLegacyRiseProfileFactFacts,
  type HoopLegacyUniverse,
  type HoopRushManifest,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyCapBreakerSnapshot,
  HoopLegacyCareerSnapshot,
  HoopLegacyPlaystyleSnapshot,
  HoopLegacyPostseasonSnapshot,
} from '@hoop-rush/application/hoop-legacy';
import type { HoopLegacyPlayoffSeries } from '@hoop-rush/engine';
import { hoopLegacyTrainingFocusLabel } from './hoop-legacy-career-model.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import { hoopLegacyFixtureViewOf, hoopLegacyTeamViewOf } from './hoop-legacy-presenter.js';
import { hoopLegacySplitStatsViewOf } from './hoop-legacy-season-presenter.js';
import type {
  HoopLegacyCapBreakerAttributeView,
  HoopLegacyCapBreakersView,
  HoopLegacyCapBreakerGrantView,
  HoopLegacyCareerHistoryView,
  HoopLegacyCareerSummaryView,
  HoopLegacyFixtureView,
  HoopLegacyPlayoffBracketRoundView,
  HoopLegacyPlayoffBracketSeriesView,
  HoopLegacyPlayoffDestinationView,
  HoopLegacyPlayoffMatchupView,
  HoopLegacyPlayoffOutcomeTone,
  HoopLegacyPlayoffSeriesGameView,
  HoopLegacyPlayerDestinationView,
  HoopLegacyPlayerRatingGroupView,
  HoopLegacyPlayerRatingView,
  HoopLegacyPlaystyleControlView,
  HoopLegacyPlaystyleView,
  HoopLegacySeasonBoxFacts,
  HoopLegacySeasonBoxPlayerView,
  HoopLegacySeasonBoxView,
  HoopLegacySeasonDestinationView,
  HoopLegacySeasonResultFacts,
  HoopLegacySeasonResultView,
  HoopLegacySeasonStandingFacts,
  HoopLegacySeasonStandingsFacts,
  HoopLegacySeasonView,
  HoopLegacyStandingRowView,
  HoopLegacyStandingsView,
  HoopLegacyTeamView,
} from './hoop-legacy-view.js';
import { hoopLegacyFinalLabel } from './hoop-legacy-view.js';
import { hoopLegacyLeaguePlayerEntries } from './hoop-legacy-watch.js';

const RATING_LABELS: Readonly<Record<HoopLegacyRiseRatingKeyFacts, string>> = {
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

const RATING_GROUPS: readonly {
  readonly id: string;
  readonly label: string;
  readonly keys: readonly HoopLegacyRiseRatingKeyFacts[];
}[] = [
  {
    id: 'scoring',
    label: 'Scoring',
    keys: ['insideScoring', 'closeShot', 'midrange', 'threePoint', 'freeThrow'],
  },
  { id: 'playmaking', label: 'Playmaking', keys: ['ballHandling', 'passing', 'offensiveIq'] },
  {
    id: 'defense',
    label: 'Defense',
    keys: ['perimeterDefense', 'interiorDefense', 'steal', 'block', 'defensiveIq'],
  },
  {
    id: 'physical',
    label: 'Physical & glass',
    keys: ['speed', 'strength', 'vertical', 'offensiveRebound', 'defensiveRebound'],
  },
];

export function hoopLegacyRatingLabelOf(rating: HoopLegacyRiseRatingKeyFacts): string {
  return RATING_LABELS[rating];
}

const BACKGROUND_LABELS: Readonly<Record<string, string>> = {
  'high-school': 'High school',
  college: 'College',
  'g-league': 'G League',
  euroleague: 'EuroLeague',
};

interface LiveRatingFacts {
  readonly ratings: SimulationRatings | null;
  readonly caps: HoopLegacyDevelopmentCaps | null;
  readonly potentialOverall: number | null;
  readonly planFocus: HoopLegacyDevelopmentFocus | null;
  readonly bankedPoints: number | null;
  readonly rise: HoopLegacyRiseProfileFactFacts | null;
  readonly storyBreakers: number | null;
}

function buildNoteOf(facts: LiveRatingFacts): string | null {
  if (facts.rise !== null) {
    const parts = [
      'Rise path',
      BACKGROUND_LABELS[facts.rise.background] ?? facts.rise.background,
      `started at ${String(facts.rise.age)}`,
      `standout ${RATING_LABELS[facts.rise.standoutTool]}`,
    ];
    if (facts.rise.capBreakers.length > 0) {
      parts.push(`${String(facts.rise.capBreakers.length)} breakers`);
    }
    return parts.join(' · ');
  }
  if (facts.storyBreakers !== null) {
    return `Origin story · ${String(facts.storyBreakers)} starting breakers`;
  }
  return null;
}

/**
 * Reads the athlete the same way the career header does: the canonical live
 * roster first, then the saved first-season addition, then the draft prospect.
 * Throughout, values are the committed effective ratings, never a re-derived
 * build preview.
 */
function liveRatingFactsOf(
  universe: HoopLegacyUniverse,
  careerSnapshot: HoopLegacyCareerSnapshot,
): LiveRatingFacts {
  const playerId = careerSnapshot.career?.controlledPlayerId ?? '';
  const league = universe.league ?? null;
  const state =
    league !== null && 'teams' in league
      ? (() => {
          for (const team of league.teams) {
            const row = team.roster.find((entry) => entry.player.playerId === playerId);
            if (row !== undefined) return row;
          }
          return league.freeAgents.find((entry) => entry.player.playerId === playerId) ?? null;
        })()
      : null;
  if (state !== null) {
    return {
      ratings: state.player.ratings,
      caps: state.developmentCaps ?? null,
      potentialOverall: state.potentialOverall,
      planFocus: state.development.plan?.focus ?? null,
      bankedPoints: state.development.bankedPoints,
      rise: null,
      storyBreakers: null,
    };
  }
  const addition =
    league !== null && 'additions' in league
      ? (league.additions.find((entry) => entry.player.playerId === playerId) ?? null)
      : null;
  if (addition !== null) {
    return {
      ratings: addition.player.ratings,
      caps: addition.developmentCaps ?? null,
      potentialOverall: null,
      planFocus: null,
      bankedPoints: null,
      rise: addition.riseProfile ?? null,
      storyBreakers: addition.originStoryProfile?.capBreakers.length ?? null,
    };
  }
  const prospect =
    careerSnapshot.draft?.prospects.find((candidate) => candidate.prospectId === playerId) ?? null;
  return {
    ratings: prospect?.player.ratings ?? null,
    caps: prospect?.developmentCaps ?? null,
    potentialOverall: null,
    planFocus: null,
    bankedPoints: null,
    rise: prospect?.riseProfile ?? null,
    storyBreakers: prospect?.originStoryProfile?.capBreakers.length ?? null,
  };
}

function focusLabelOf(focus: HoopLegacyDevelopmentFocus): string {
  const key = focus as HoopLegacyRiseRatingKeyFacts;
  return Object.hasOwn(RATING_LABELS, key)
    ? RATING_LABELS[key]
    : hoopLegacyTrainingFocusLabel(focus);
}

/**
 * Renders only real breaker facts: a qualification recomputed from the saved
 * season, grants already on the career, and caps below the 99 ceiling. A save
 * with no offer and no grant renders nothing.
 */
export interface HoopLegacyCapBreakersViewInput {
  readonly universe: HoopLegacyUniverse;
  readonly capBreakers: HoopLegacyCapBreakerSnapshot | null;
  readonly ratings: SimulationRatings | null;
  readonly selectedCapGrantId?: string | null;
  readonly selectedCapRating?: HoopLegacyRiseRatingKeyFacts | null;
  readonly capBreakersBusy?: boolean;
  readonly capBreakersError?: HoopLegacySetupErrorView | null;
  readonly capBreakersResult?: string | null;
}

export function hoopLegacyCapBreakersViewOf(
  input: HoopLegacyCapBreakersViewInput,
): HoopLegacyCapBreakersView | null {
  const snapshot = input.capBreakers;
  if (snapshot === null) return null;
  const caps = snapshot.caps;
  const grants = snapshot.grants;
  const claimable =
    caps !== null &&
    snapshot.career?.status !== 'retired' &&
    snapshot.earned !== null &&
    !snapshot.earned.alreadyGranted &&
    snapshot.earned.qualification.activity !== null;
  if (!claimable && grants.length === 0) return null;

  const grantViews: HoopLegacyCapBreakerGrantView[] = grants.map((grant) => ({
    grantId: grant.grantId,
    label: grant.label,
    sourceLabel: `${grant.source.kind === 'earned' ? 'Earned' : 'Contract perk'} · ${grant.source.seasonKey}`,
    spentLabel:
      grant.spent === null
        ? null
        : `Spent on ${RATING_LABELS[grant.spent.rating]} · cap ${String(grant.spent.capBefore)} → ${String(grant.spent.capAfter)}`,
  }));
  const attributes: HoopLegacyCapBreakerAttributeView[] =
    caps === null
      ? []
      : Object.entries(caps)
          .filter(([, cap]) => cap < 99)
          .map(([key, cap]) => ({
            rating: key as HoopLegacyRiseRatingKeyFacts,
            label: RATING_LABELS[key as HoopLegacyRiseRatingKeyFacts],
            current: input.ratings?.[key as HoopLegacyRiseRatingKeyFacts] ?? 0,
            cap,
          }))
          .sort((left, right) => left.label.localeCompare(right.label));
  const unspent = grantViews.filter(
    (grant) => grants.find((candidate) => candidate.grantId === grant.grantId)?.spent === null,
  );
  const selectedGrantId =
    unspent.find((grant) => grant.grantId === input.selectedCapGrantId)?.grantId ??
    unspent[0]?.grantId ??
    null;
  const selectedRating =
    attributes.find((rating) => rating.rating === input.selectedCapRating)?.rating ??
    attributes[0]?.rating ??
    null;
  const busy = input.capBreakersBusy ?? false;
  const description = claimable
    ? `${snapshot.earned.qualification.label ?? ''} A qualifying season earned one breaker. Choose a skill below the 99 ceiling: its cap rises one point while the current rating and OVR stay put.`
    : unspent.length > 0
      ? 'Spend a saved breaker on one development cap. Current ratings and OVR stay as they are.'
      : 'Saved cap-breaker grants and where each one was spent.';
  return {
    seasonLabel: input.universe.seasonKey,
    headline: 'Cap breakers',
    description,
    earnedLabel: claimable ? (snapshot.earned.qualification.label ?? null) : null,
    grants: grantViews,
    selectedGrantId,
    attributes,
    selectedRating,
    result: input.capBreakersResult ?? null,
    canClaim: claimable && !busy,
    canSpend: selectedGrantId !== null && selectedRating !== null && !busy,
    busy,
    error: input.capBreakersError ?? null,
  };
}

const ARCHETYPE_LABELS: Readonly<Record<string, string>> = {
  primaryCreator: 'Primary creator',
  secondaryCreator: 'Secondary creator',
  floorSpacer: 'Floor spacer',
  rimRunner: 'Rim runner',
  postAnchor: 'Post anchor',
  glue: 'Glue',
};

export interface HoopLegacyPlaystyleViewInput {
  readonly snapshot: HoopLegacyPlaystyleSnapshot | null;
  /** The player's unsaved dial values; a missing key reads the saved value. */
  readonly draft?: Readonly<Partial<Record<string, number>>>;
  readonly busy?: boolean;
  readonly error?: HoopLegacySetupErrorView | null;
  readonly result?: string | null;
}

/**
 * The live style panel from the saved snapshot: control labels and summaries
 * come from the shared playstyle contract, values read the player's draft over
 * the saved tendencies, and a retired or unsigned athlete reads ineligible
 * with the reason the save itself reports.
 */
export function hoopLegacyPlaystyleViewOf(
  input: HoopLegacyPlaystyleViewInput,
): HoopLegacyPlaystyleView | null {
  const snapshot = input.snapshot;
  if (snapshot === null) return null;
  const busy = input.busy ?? false;
  const draft = input.draft ?? {};
  const controls: HoopLegacyPlaystyleControlView[] = snapshot.controls.map((control) => {
    const saved = control.value;
    const value = draft[control.key] ?? saved ?? 0;
    const dirty = saved !== null && value !== saved;
    return {
      key: control.key,
      label: control.label,
      summary: control.summary,
      value,
      statusLabel:
        saved === null
          ? null
          : dirty
            ? `Saved is ${String(saved)} · unsaved change`
            : `Saved · ${String(saved)}`,
      canClear: dirty,
      clearLabel: saved === null ? null : `Back to saved ${String(saved)}`,
    };
  });
  return {
    headline: 'Play style',
    description:
      'How often you choose each action on the court. These dials are independent of your ratings: changing style never moves a rating, a cap, or your overall, and the new choices apply from your next game on both the watched and fast paths. Role and minutes still govern how much you play.',
    archetypeLabel:
      snapshot.archetype === null ? null : (ARCHETYPE_LABELS[snapshot.archetype] ?? null),
    overall: snapshot.overall,
    controls,
    eligible: snapshot.eligible,
    ineligibleReason: snapshot.ineligibleReason,
    // Saving with no edits is allowed on purpose: the command reports
    // `unchanged` and the panel says so, instead of silently doing nothing.
    canSave: snapshot.eligible && !busy,
    busy,
    result: input.result ?? null,
    error: input.error ?? null,
  };
}

export interface HoopLegacyPlayerDestinationInput {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot;
  readonly summary: HoopLegacyCareerSummaryView;
  readonly history: HoopLegacyCareerHistoryView | null;
  readonly capBreakers: HoopLegacyCapBreakerSnapshot | null;
  readonly selectedCapGrantId?: string | null;
  readonly selectedCapRating?: HoopLegacyRiseRatingKeyFacts | null;
  readonly capBreakersBusy?: boolean;
  readonly capBreakersError?: HoopLegacySetupErrorView | null;
  readonly capBreakersResult?: string | null;
  readonly playstyle?: HoopLegacyPlaystyleSnapshot | null;
  readonly playstyleDraft?: Readonly<Partial<Record<string, number>>>;
  readonly playstyleBusy?: boolean;
  readonly playstyleError?: HoopLegacySetupErrorView | null;
  readonly playstyleResult?: string | null;
}

export function hoopLegacyPlayerDestinationViewOf(
  input: HoopLegacyPlayerDestinationInput,
): HoopLegacyPlayerDestinationView {
  const facts = liveRatingFactsOf(input.universe, input.careerSnapshot);
  const ratingGroups: HoopLegacyPlayerRatingGroupView[] = RATING_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    ratings: group.keys.map((key): HoopLegacyPlayerRatingView => ({
      label: RATING_LABELS[key],
      value: facts.ratings?.[key] ?? 0,
      cap: facts.caps?.[key] ?? null,
      note: facts.caps !== null && (facts.ratings?.[key] ?? 0) >= facts.caps[key] ? 'At cap' : null,
    })),
  }));
  const hasRatings = facts.ratings !== null;
  const capsAvailable = facts.caps !== null;
  const history = input.history?.seasons ?? [];
  return {
    displayName: input.summary.displayName,
    overall: input.summary.overall,
    potentialLabel:
      facts.potentialOverall === null ? null : `Ceiling ${String(facts.potentialOverall)} OVR`,
    positionLabel: input.summary.positionLabel,
    age: input.summary.age,
    portrait: input.summary.portrait,
    team: input.summary.team,
    bankedPoints: facts.bankedPoints,
    planLabel: facts.planFocus === null ? null : focusLabelOf(facts.planFocus),
    planNote:
      facts.planFocus === null
        ? 'No development plan is saved for this athlete. Training focus is chosen at the offseason.'
        : 'This is the saved development focus. The next offseason commits its benefits.',
    buildNote: buildNoteOf(facts),
    ratingGroups: hasRatings ? ratingGroups : [],
    capsNote: capsAvailable
      ? 'Caps are the per-attribute ceilings saved with this athlete.'
      : 'This save has no individual caps. Overall potential is the only ceiling.',
    capBreakers: hoopLegacyCapBreakersViewOf({
      universe: input.universe,
      capBreakers: input.capBreakers,
      ratings: facts.ratings,
      selectedCapGrantId: input.selectedCapGrantId,
      selectedCapRating: input.selectedCapRating,
      capBreakersBusy: input.capBreakersBusy,
      capBreakersError: input.capBreakersError,
      capBreakersResult: input.capBreakersResult,
    }),
    playstyle: hoopLegacyPlaystyleViewOf({
      snapshot: input.playstyle ?? null,
      draft: input.playstyleDraft,
      busy: input.playstyleBusy,
      error: input.playstyleError,
      result: input.playstyleResult,
    }),
    history: history.map((season) => ({
      seasonLabel: season.seasonLabel,
      teamLabel: season.team.label,
      overall: season.overall,
      gamesPlayed: season.regularSeason.gamesPlayed,
      pointsPerGame: season.regularSeason.pointsPerGame,
    })),
    historyNote:
      input.history === null
        ? 'Season history is not loaded for this save.'
        : history.length === 0
          ? 'No completed seasons yet. Ratings by season appear after the first offseason.'
          : 'Ratings recorded with each completed season.',
  };
}

function fixtureLabelOf(order: number): string {
  return `Game ${String(order + 1)}`;
}

function resultViewOf(
  facts: HoopLegacySeasonResultFacts,
  fixture: HoopLegacyFixtureView,
  userFranchiseId: string | null,
): HoopLegacySeasonResultView {
  const score = {
    home: facts.homePoints,
    away: facts.awayPoints,
    overtimePeriods: facts.overtimePeriods,
  };
  const won = userFranchiseId === null ? null : facts.winnerFranchiseId === userFranchiseId;
  return {
    id: facts.fixtureId,
    label: fixtureLabelOf(facts.scheduleOrder),
    fixture,
    score,
    finalLabel: facts.outcome === 'forfeit' ? 'Forfeit' : hoopLegacyFinalLabel(score),
    canOpenBox: facts.outcome === 'played',
    won,
    outcomeLabel:
      facts.outcome === 'forfeit'
        ? 'Saved as a forfeit.'
        : won === null
          ? 'Saved league result.'
          : won
            ? 'Your team won.'
            : 'Your team lost.',
  };
}

function seasonPlayerDirectoryOf(universe: HoopLegacyUniverse): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const franchise of universe.pinnedRoster.franchises) {
    for (const player of franchise.players) names.set(player.playerId, player.displayName);
  }
  for (const entry of hoopLegacyLeaguePlayerEntries(universe)) {
    names.set(entry.player.playerId, entry.player.displayName);
  }
  return names;
}

function standingsRowsOf(
  rows: readonly HoopLegacySeasonStandingFacts[],
  universe: HoopLegacyUniverse,
  manifest: HoopRushManifest | null,
  userFranchiseId: string | null,
): HoopLegacyStandingRowView[] {
  return [...rows]
    .sort((left, right) => left.seed - right.seed)
    .map((row) => ({
      team: hoopLegacyTeamViewOf(universe, row.teamId, manifest),
      wins: row.wins,
      losses: row.losses,
      seedLabel: `No. ${String(row.seed)}`,
      qualified: row.qualified,
      pointDifferentialLabel:
        row.pointDifferential > 0
          ? `+${String(row.pointDifferential)}`
          : String(row.pointDifferential),
      isUserTeam: row.teamId === userFranchiseId,
    }));
}

function standingsViewOf(input: HoopLegacySeasonDestinationInput): HoopLegacyStandingsView {
  const userFranchiseId = input.universe.career?.placement?.franchiseId ?? null;
  const final = input.seasonView.summary?.standings ?? null;
  if (final !== null) return final;
  if (input.standings === null) return { east: [], west: [], userTeamId: userFranchiseId };
  return {
    east: standingsRowsOf(input.standings.east, input.universe, input.manifest, userFranchiseId),
    west: standingsRowsOf(input.standings.west, input.universe, input.manifest, userFranchiseId),
    userTeamId: userFranchiseId,
  };
}

function boxPlayersOf(
  lines: HoopLegacySeasonBoxFacts['playerStats']['home'],
  directory: ReadonlyMap<string, string>,
  controlledPlayerId: string | null,
): readonly HoopLegacySeasonBoxPlayerView[] {
  return lines.map((line) => ({
    playerId: line.playerId,
    displayName: directory.get(line.playerId) ?? line.playerId,
    starter: line.started,
    minutesLabel: (line.seconds / 60).toFixed(1),
    points: line.points,
    rebounds: line.rebounds,
    assists: line.assists,
    steals: line.steals,
    blocks: line.blocks,
    fieldGoalsLabel: `${String(line.fgm)}/${String(line.fga)}`,
    threesLabel: `${String(line.tpm)}/${String(line.tpa)}`,
    freeThrowsLabel: `${String(line.ftm)}/${String(line.fta)}`,
    isControlled: line.playerId === controlledPlayerId,
  }));
}

function boxViewOf(input: HoopLegacySeasonDestinationInput): HoopLegacySeasonBoxView | null {
  const box = input.box;
  if (box === null) return null;
  const fixture = input.universe.fixtures[box.scheduleOrder];
  const resolved =
    fixture !== undefined && fixture.fixtureId === box.fixtureId
      ? fixture
      : (() => {
          const match = input.universe.fixtures.find(
            (candidate) => candidate.fixtureId === box.fixtureId,
          );
          return match ?? null;
        })();
  if (resolved === null) return null;
  const score = {
    home: box.homePoints,
    away: box.awayPoints,
    overtimePeriods: box.overtimePeriods,
  };
  const directory = seasonPlayerDirectoryOf(input.universe);
  const controlled = input.universe.career?.controlledPlayerId ?? null;
  return {
    fixture: hoopLegacyFixtureViewOf(input.universe, resolved, input.manifest),
    label: fixtureLabelOf(box.scheduleOrder),
    finalLabel: box.outcome === 'forfeit' ? 'Forfeit' : hoopLegacyFinalLabel(score),
    score,
    homeTeam: hoopLegacyTeamViewOf(input.universe, resolved.homeFranchiseId, input.manifest),
    awayTeam: hoopLegacyTeamViewOf(input.universe, resolved.awayFranchiseId, input.manifest),
    homePlayers: boxPlayersOf(box.playerStats.home, directory, controlled),
    awayPlayers: boxPlayersOf(box.playerStats.away, directory, controlled),
    note:
      box.outcome === 'forfeit'
        ? 'Saved forfeit · no player box was recorded.'
        : 'Saved box · every line comes from the committed game.',
  };
}

export interface HoopLegacySeasonDestinationInput {
  readonly universe: HoopLegacyUniverse;
  readonly seasonView: HoopLegacySeasonView;
  readonly results: readonly HoopLegacySeasonResultFacts[];
  readonly standings: HoopLegacySeasonStandingsFacts | null;
  readonly box: HoopLegacySeasonBoxFacts | null;
  readonly manifest: HoopRushManifest | null;
  readonly loading: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

export function hoopLegacySeasonDestinationViewOf(
  input: HoopLegacySeasonDestinationInput,
): HoopLegacySeasonDestinationView {
  const { universe, seasonView } = input;
  const userFranchiseId = universe.career?.placement?.franchiseId ?? null;
  const userFixtures = universe.fixtures.filter(
    (fixture) =>
      fixture.homeFranchiseId === userFranchiseId || fixture.awayFranchiseId === userFranchiseId,
  );
  const markers = seasonView.progress.markers;
  const days = new Map(input.results.map((facts) => [facts.fixtureId, facts.dayOffset]));
  const calendar = userFixtures.map((fixture, index) => {
    const marker = markers[index];
    const played = marker?.played ?? fixture.scheduleOrder < universe.nextFixtureIndex;
    const dayOffset = days.get(fixture.fixtureId);
    return {
      id: fixture.fixtureId,
      label: fixtureLabelOf(index),
      fixture: hoopLegacyFixtureViewOf(universe, fixture, input.manifest),
      status: played
        ? ('played' as const)
        : marker?.current === true
          ? ('next' as const)
          : ('upcoming' as const),
      dayLabel: dayOffset === undefined ? null : `League day ${String(dayOffset + 1)}`,
    };
  });
  const lastResult = seasonView.lastResult;
  const homeRow: HoopLegacySeasonResultView[] =
    lastResult === null
      ? []
      : [
          {
            id: `home-${lastResult.fixture.id}`,
            label: 'Last game',
            fixture: lastResult.fixture,
            score: lastResult.score,
            finalLabel: lastResult.finalLabel,
            won: lastResult.won,
            outcomeLabel: lastResult.outcomeLabel,
            canOpenBox: lastResult.savedBoxFixtureId === lastResult.fixture.id,
          },
        ];
  const savedRows: HoopLegacySeasonResultView[] = input.results.flatMap((facts) => {
    const fixture = universe.fixtures[facts.scheduleOrder];
    if (fixture === undefined || fixture.fixtureId !== facts.fixtureId) return [];
    if (facts.seasonKey !== universe.seasonKey) return [];
    if (
      lastResult !== null &&
      lastResult.fixture.id === facts.fixtureId &&
      lastResult.score.home === facts.homePoints &&
      lastResult.score.away === facts.awayPoints
    ) {
      return [];
    }
    return [
      resultViewOf(
        facts,
        hoopLegacyFixtureViewOf(universe, fixture, input.manifest),
        userFranchiseId,
      ),
    ];
  });
  const final = seasonView.stage === 'complete' && seasonView.summary !== null;
  const standings = standingsViewOf(input);
  const zeroGames = seasonView.progress.leagueGamesPlayed === 0;
  return {
    seasonLabel: universe.seasonKey,
    calendar,
    calendarNote:
      markers.length === 0
        ? 'No controlled athlete is active, so there is no personal calendar.'
        : userFixtures.length === 0
          ? 'Your first fixture has not been scheduled.'
          : `Games 1–${String(userFixtures.length)} of ${String(userFixtures.length)} · ${String(
              seasonView.progress.controlledGamesPlayed,
            )} played · ${String(HOOP_LEGACY_SEASON_FIXTURE_COUNT)} league games in the season.`,
    standings,
    standingsNote: zeroGames
      ? 'Standings appear once the first regular-season game is committed.'
      : final
        ? 'Final standings from the saved season.'
        : 'Live standings from committed regular-season games.',
    standingsLabel: final ? 'Final' : 'Live',
    results: [...homeRow, ...savedRows],
    resultsNote:
      input.error !== null
        ? `${input.error.message} The career hub result is still shown.`
        : homeRow.length + savedRows.length === 0
          ? 'No completed games are saved for your team yet.'
          : 'Scores come from the same committed boxes the career hub uses. Open a game for its saved box.',
    statLine: seasonView.statLine,
    box: boxViewOf(input),
    final,
    loading: input.loading,
    error: input.error,
  };
}

const PLAYOFF_ROUND_LABELS: Readonly<Record<number, string>> = {
  1: 'Round 1',
  2: 'Round 2',
  3: 'Conference finals',
  4: 'Finals',
};

function playoffRoundLabel(round: number): string {
  return PLAYOFF_ROUND_LABELS[round] ?? `Round ${String(round)}`;
}

function seriesWinsOf(series: HoopLegacyPlayoffSeries): readonly [number, number] {
  let high = 0;
  let low = 0;
  for (const game of series.games) {
    if (game.winnerTeamId === series.highTeamId) high += 1;
    else if (game.winnerTeamId === series.lowTeamId) low += 1;
  }
  return [high, low];
}

function seriesScoreLabelOf(
  high: HoopLegacyTeamView,
  low: HoopLegacyTeamView,
  highWins: number,
  lowWins: number,
): string {
  if (highWins === lowWins) return `Series tied ${String(highWins)}–${String(lowWins)}`;
  const leader = highWins > lowWins ? high : low;
  return `${leader.abbreviation} leads ${String(Math.max(highWins, lowWins))}–${String(Math.min(highWins, lowWins))}`;
}

function userSeriesScoreLabelOf(
  series: HoopLegacyPlayoffSeries,
  userFranchiseId: string | null,
  highWins: number,
  lowWins: number,
  neutral: string,
): string {
  if (
    userFranchiseId === null ||
    (userFranchiseId !== series.highTeamId && userFranchiseId !== series.lowTeamId)
  ) {
    return neutral;
  }
  const userWins = userFranchiseId === series.highTeamId ? highWins : lowWins;
  const opponentWins = userFranchiseId === series.highTeamId ? lowWins : highWins;
  if (userWins === opponentWins) return `Series tied ${String(userWins)}–${String(opponentWins)}`;
  return userWins > opponentWins
    ? `You lead ${String(userWins)}–${String(opponentWins)}`
    : `You trail ${String(userWins)}–${String(opponentWins)}`;
}

function playoffGamesOf(input: {
  readonly series: HoopLegacyPlayoffSeries;
  readonly nextGameOrdinal: number | null;
  readonly userFranchiseId: string | null;
  readonly universe: HoopLegacyUniverse;
  readonly manifest: HoopRushManifest | null;
}): readonly HoopLegacyPlayoffSeriesGameView[] {
  const { series, nextGameOrdinal, userFranchiseId, universe, manifest } = input;
  const high = hoopLegacyTeamViewOf(universe, series.highTeamId, manifest);
  const low = hoopLegacyTeamViewOf(universe, series.lowTeamId, manifest);
  const [highWins, lowWins] = seriesWinsOf(series);
  const decided = Math.max(highWins, lowWins) >= NBA_PLAYOFF_SERIES_WINS;
  const played = new Map(series.games.map((game) => [game.gameOrdinal, game]));
  return Array.from({ length: NBA_PLAYOFF_SERIES_WINS * 2 - 1 }, (_, index) => {
    const ordinal = index + 1;
    const game = played.get(ordinal);
    const label = `Game ${String(ordinal)}`;
    if (game === undefined) {
      const conditional = !decided && ordinal > NBA_PLAYOFF_SERIES_WINS + 1;
      const next = ordinal === nextGameOrdinal;
      return {
        id: `${series.seriesId}-${String(ordinal)}`,
        label,
        home: high,
        away: low,
        homePoints: 0,
        awayPoints: 0,
        overtimePeriods: 0,
        finalLabel: next ? 'Next' : conditional ? 'If needed' : decided ? 'Not played' : 'Upcoming',
        won: null,
        status: next
          ? ('next' as const)
          : conditional
            ? ('if-needed' as const)
            : ('upcoming' as const),
      };
    }
    const inUserSeries =
      userFranchiseId !== null &&
      (game.homeTeamId === userFranchiseId || game.awayTeamId === userFranchiseId);
    return {
      id: game.gameId,
      label,
      home: hoopLegacyTeamViewOf(universe, game.homeTeamId, manifest),
      away: hoopLegacyTeamViewOf(universe, game.awayTeamId, manifest),
      homePoints: game.homePoints,
      awayPoints: game.awayPoints,
      overtimePeriods: game.overtimePeriods,
      finalLabel: hoopLegacyFinalLabel({
        home: game.homePoints,
        away: game.awayPoints,
        overtimePeriods: game.overtimePeriods,
      }),
      won: userFranchiseId === null || !inUserSeries ? null : game.winnerTeamId === userFranchiseId,
      status: 'played' as const,
    };
  });
}

function playoffMatchupOf(input: {
  readonly series: HoopLegacyPlayoffSeries;
  readonly nextFixture: HoopLegacyPostseasonSnapshot['postseason']['nextFixture'];
  readonly userFranchiseId: string | null;
  readonly universe: HoopLegacyUniverse;
  readonly manifest: HoopRushManifest | null;
}): HoopLegacyPlayoffMatchupView {
  const { series, nextFixture, userFranchiseId, universe, manifest } = input;
  const high = hoopLegacyTeamViewOf(universe, series.highTeamId, manifest);
  const low = hoopLegacyTeamViewOf(universe, series.lowTeamId, manifest);
  const [highWins, lowWins] = seriesWinsOf(series);
  const decided = Math.max(highWins, lowWins) >= NBA_PLAYOFF_SERIES_WINS;
  const scoreLabel = seriesScoreLabelOf(high, low, highWins, lowWins);
  const isNext =
    nextFixture !== null &&
    nextFixture.round === series.round &&
    nextFixture.seriesSlot === series.seriesSlot;
  const nextGameOrdinal = isNext
    ? nextFixture.gameOrdinal
    : decided
      ? null
      : series.games.length + 1;
  return {
    round: series.round,
    roundLabel: playoffRoundLabel(series.round),
    seriesSlot: series.seriesSlot,
    home: high,
    away: low,
    homeWins: highWins,
    awayWins: lowWins,
    seriesScoreLabel: scoreLabel,
    nextGameLabel: nextGameOrdinal === null ? 'Series complete' : `Game ${String(nextGameOrdinal)}`,
    nextGameOrdinal,
    games: playoffGamesOf({ series, nextGameOrdinal, userFranchiseId, universe, manifest }),
    note:
      userFranchiseId !== null &&
      (userFranchiseId === series.highTeamId || userFranchiseId === series.lowTeamId)
        ? 'Your series · scores come from the committed playoff boxes.'
        : 'League series · your team is not in this matchup.',
  };
}

function playoffBracketOf(input: {
  readonly postseason: HoopLegacyPostseasonSnapshot['postseason'];
  readonly userFranchiseId: string | null;
  readonly universe: HoopLegacyUniverse;
  readonly manifest: HoopRushManifest | null;
}): readonly HoopLegacyPlayoffBracketRoundView[] {
  const { postseason, userFranchiseId, universe, manifest } = input;
  const rounds = new Map<number, HoopLegacyPlayoffBracketSeriesView[]>();
  const ordered = [...postseason.series].sort(
    (left, right) => left.round - right.round || left.seriesSlot - right.seriesSlot,
  );
  for (const series of ordered) {
    const high = hoopLegacyTeamViewOf(universe, series.highTeamId, manifest);
    const low = hoopLegacyTeamViewOf(universe, series.lowTeamId, manifest);
    const [highWins, lowWins] = seriesWinsOf(series);
    const row: HoopLegacyPlayoffBracketSeriesView = {
      id: series.seriesId,
      label: `#${String(series.highSeed)} ${high.abbreviation} vs #${String(series.lowSeed)} ${low.abbreviation}`,
      high,
      low,
      highWins,
      lowWins,
      scoreLabel: seriesScoreLabelOf(high, low, highWins, lowWins),
      status: Math.max(highWins, lowWins) >= NBA_PLAYOFF_SERIES_WINS ? 'complete' : 'active',
      isUserSeries:
        userFranchiseId !== null &&
        (userFranchiseId === series.highTeamId || userFranchiseId === series.lowTeamId),
    };
    const rows = rounds.get(series.round) ?? [];
    rows.push(row);
    rounds.set(series.round, rows);
  }
  return [...rounds.entries()]
    .sort(([left], [right]) => left - right)
    .map(([round, series]) => ({ label: playoffRoundLabel(round), series }));
}

function emptyPlayerTotals(): HoopLegacyPlayerTotals {
  return {
    gamesPlayed: 0,
    gamesStarted: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    defRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

function seriesLineOf(
  series: HoopLegacyPlayoffSeries | null,
  playerId: string | null,
): HoopLegacyPlayerTotals | null {
  if (series === null || playerId === null) return null;
  const total = emptyPlayerTotals();
  let found = false;
  for (const game of series.games) {
    for (const side of ['home', 'away'] as const) {
      for (const line of game.playerStats[side]) {
        if (line.playerId !== playerId) continue;
        found = true;
        total.gamesPlayed += 1;
        total.gamesStarted += line.started ? 1 : 0;
        total.seconds += line.seconds;
        total.points += line.points;
        total.rebounds += line.rebounds;
        total.offRebounds += line.offRebounds;
        total.defRebounds += line.defRebounds;
        total.assists += line.assists;
        total.steals += line.steals;
        total.blocks += line.blocks;
        total.turnovers += line.turnovers;
        total.fouls += line.fouls;
        total.fgm += line.fgm;
        total.fga += line.fga;
        total.tpm += line.tpm;
        total.tpa += line.tpa;
        total.ftm += line.ftm;
        total.fta += line.fta;
      }
    }
  }
  return found ? total : null;
}

export interface HoopLegacyPlayoffDestinationInput {
  readonly universe: HoopLegacyUniverse;
  readonly careerSummary: HoopLegacyCareerSummaryView | null;
  readonly seasonView: HoopLegacySeasonView;
  readonly postseason: HoopLegacyPostseasonSnapshot | null;
  readonly pendingDecision: HoopLegacyPregameDecision | null;
  readonly manifest: HoopRushManifest | null;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

export function hoopLegacyPlayoffDestinationViewOf(
  input: HoopLegacyPlayoffDestinationInput,
): HoopLegacyPlayoffDestinationView {
  const { universe, seasonView, postseason, pendingDecision, careerSummary, manifest } = input;
  const userFranchiseId = universe.career?.placement?.franchiseId ?? null;
  const controlledPlayerId = universe.career?.controlledPlayerId ?? null;
  const bracket =
    postseason === null
      ? []
      : playoffBracketOf({
          postseason: postseason.postseason,
          userFranchiseId,
          universe,
          manifest,
        });
  const fallback: HoopLegacyPlayoffDestinationView = {
    seasonLabel: universe.seasonKey,
    headline: 'The playoff bracket is not ready',
    description: 'Finish the regular season to open the postseason bracket.',
    outcomeTone: 'unavailable',
    outcomeLabel: 'No bracket yet',
    outcomeDetail: 'Playoff facts appear once the league completes its regular season.',
    matchup: null,
    playerName: careerSummary?.displayName ?? null,
    playerRoleLabel: careerSummary?.roleLabel ?? null,
    playerLine: null,
    playerLineNote: 'No committed playoff games are available for this save.',
    bracket,
    bracketNote: 'Only committed series appear in the bracket.',
    decision: null,
    canSimulate: seasonView.stage !== 'complete' && seasonView.canSimulateCareer && !input.busy,
    canNextGame: seasonView.canNextGame && !input.busy,
    canOpenRecap: seasonView.summary !== null,
    busy: input.busy,
    busyLabel: seasonView.busyLabel,
    error: input.error,
  };
  if (postseason === null) return fallback;

  const { postseason: facts } = postseason;
  const outcome = facts.userOutcome;
  const userSeries = [...facts.series]
    .reverse()
    .find(
      (series) =>
        userFranchiseId !== null &&
        (series.highTeamId === userFranchiseId || series.lowTeamId === userFranchiseId),
    );
  const decisionSeries =
    pendingDecision !== null && pendingDecision.phase === 'postseason'
      ? (facts.series.find(
          (series) =>
            series.round === pendingDecision.round &&
            series.seriesSlot === pendingDecision.seriesSlot,
        ) ?? null)
      : null;
  const nextFixtureSeries =
    facts.nextFixture === null
      ? null
      : (facts.series.find(
          (series) =>
            series.round === facts.nextFixture?.round &&
            series.seriesSlot === facts.nextFixture.seriesSlot,
        ) ?? null);
  const focusSeries =
    decisionSeries ?? userSeries ?? nextFixtureSeries ?? [...facts.series].reverse()[0] ?? null;
  const matchup =
    focusSeries === null
      ? null
      : playoffMatchupOf({
          series: focusSeries,
          nextFixture: facts.nextFixture,
          userFranchiseId,
          universe,
          manifest,
        });
  const playerLine = seriesLineOf(focusSeries, controlledPlayerId);
  const playerLineView = playerLine === null ? null : hoopLegacySplitStatsViewOf(playerLine);
  const neutralScore =
    matchup === null
      ? null
      : seriesScoreLabelOf(matchup.home, matchup.away, matchup.homeWins, matchup.awayWins);
  const focusWins = focusSeries === null ? null : seriesWinsOf(focusSeries);
  const perspectiveScore =
    focusSeries === null || neutralScore === null || focusWins === null
      ? neutralScore
      : userSeriesScoreLabelOf(
          focusSeries,
          userFranchiseId,
          focusWins[0],
          focusWins[1],
          neutralScore,
        );
  const gameLabel = matchup?.nextGameLabel ?? 'Next game to be scheduled';
  const roundLabel = matchup?.roundLabel ?? 'Postseason';
  const champion = facts.championTeamId !== null && facts.championTeamId === userFranchiseId;
  const eliminated = outcome?.status === 'eliminated';
  const missed = outcome?.status === 'not-qualified';
  const hasPendingDecision = pendingDecision !== null && pendingDecision.phase === 'postseason';
  const focusRound = focusSeries?.round ?? null;
  const previousWin =
    userFranchiseId !== null &&
    focusRound !== null &&
    facts.series.some((series) => {
      if (series.round >= focusRound) return false;
      if (series.highTeamId !== userFranchiseId && series.lowTeamId !== userFranchiseId) {
        return false;
      }
      const [high, low] = seriesWinsOf(series);
      const winner =
        high >= NBA_PLAYOFF_SERIES_WINS
          ? series.highTeamId
          : low >= NBA_PLAYOFF_SERIES_WINS
            ? series.lowTeamId
            : null;
      return winner === userFranchiseId;
    });
  let tone: HoopLegacyPlayoffOutcomeTone = 'live';
  let headline = `${roundLabel} · ${gameLabel} · ${perspectiveScore ?? 'Series to be seeded'}`;
  let description =
    'The bracket is moving. Simulate to your next decision or keep following the other series.';
  let outcomeLabel = 'Postseason in progress';
  let outcomeDetail = 'Scores and the bracket come from the committed playoff boxes.';
  if (champion) {
    tone = 'champion';
    headline = 'Champions · the title is yours';
    description = 'Your Finals contribution is saved with the completed season.';
    outcomeLabel = 'Championship won';
    outcomeDetail = 'Open the season recap for awards, standings, and career history.';
  } else if (eliminated) {
    tone = 'eliminated';
    headline = `Eliminated in ${roundLabel} · ${perspectiveScore ?? 'Series complete'}`;
    description = 'Your run ended here. The rest of the bracket can still be simulated.';
    outcomeLabel = `Out in ${roundLabel}`;
    outcomeDetail = 'Follow the remaining series below or advance the league to the offseason.';
  } else if (missed) {
    tone = 'missed';
    headline = `${universe.seasonKey} · Your team missed the playoffs`;
    description = 'You can still follow the bracket or advance the league to the offseason.';
    outcomeLabel = 'Missed the postseason';
    outcomeDetail = 'No playoff games are credited to your athlete in this season.';
  } else if (hasPendingDecision) {
    tone = 'live';
    headline = `${roundLabel} · ${gameLabel} · ${perspectiveScore ?? 'Series to be seeded'}`;
    description = 'Choose your approach. The result commits before Watch or Simulate shows it.';
    outcomeLabel = 'Decision required';
    outcomeDetail = 'Watch and Simulate use the same saved game for the same decision.';
  } else if (previousWin) {
    tone = 'advanced';
    headline = `${roundLabel} · New opponent: ${matchup?.away.label ?? matchup?.home.label ?? 'to be seeded'}`;
    description = 'Your team won the last round. Prepare for the next matchup.';
    outcomeLabel = `Advanced to ${roundLabel}`;
    outcomeDetail = 'The new opponent comes from the completed series in the saved bracket.';
  }
  return {
    seasonLabel: universe.seasonKey,
    headline,
    description,
    outcomeTone: tone,
    outcomeLabel,
    outcomeDetail,
    matchup,
    playerName: careerSummary?.displayName ?? null,
    playerRoleLabel: seasonView.decision?.roleLabel ?? careerSummary?.roleLabel ?? null,
    playerLine: playerLineView,
    playerLineNote:
      playerLineView !== null
        ? `This series only · ${playerLineView.gamesPlayed} committed games.`
        : missed
          ? 'Your athlete has no playoff games in this season.'
          : 'Your series line appears after your first committed playoff game.',
    bracket,
    bracketNote: 'Every series and score comes from the same saved postseason facts.',
    decision: hasPendingDecision ? seasonView.decision : null,
    canSimulate: seasonView.stage !== 'complete' && seasonView.canSimulateCareer && !input.busy,
    canNextGame: seasonView.canNextGame && !input.busy,
    canOpenRecap: seasonView.summary !== null,
    busy: input.busy,
    busyLabel: seasonView.busyLabel,
    error: input.error,
  };
}
