import type {
  HoopLegacyCareerSnapshot,
  HoopLegacyRookieOpportunitySnapshot,
} from '@hoop-rush/application/hoop-legacy';
import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  franchiseAbbreviation,
  playerIdSchema,
  resolveHistoricalIdentitySpans,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type HoopRushManifest,
  type HoopLegacyAuditionVerdict,
  type HoopLegacyCareer,
  type HoopLegacyDraftFacts,
  type HoopLegacyDraftTier,
  type HoopLegacyGameFacts,
  type HoopLegacyOpeningKind,
  type HoopLegacyRookieOutlook,
  type HoopLegacyScheduledFixture,
  type HoopLegacyUndraftedContractKind,
  type HoopLegacyUniverse,
  type ModernRosterFranchise,
  type PlayerId,
  type PortraitLibrary,
  type PortraitId,
  type Position,
} from '@hoop-rush/data-contracts';
import { HOOP_LEGACY_ERA_IDS, type HoopLegacyEraId } from './hoop-legacy-assets.js';
import { portraitAssetUrl, portraitEntryFor } from '#lib/portraits/portrait-assets.js';
import {
  hoopLegacyArchetypeLabel,
  hoopLegacyPositionLabel,
  hoopLegacySavedPathViewOf,
  hoopLegacyScoutingViewOf,
} from './hoop-legacy-builder-presenter.js';
import { hoopLegacyControlledPlayerStateOf } from './hoop-legacy-career-model.js';
import type { HoopLegacyDraftOutcomeView } from './hoop-legacy-draft-view.js';
import {
  hoopLegacyContractKindLabel,
  hoopLegacyDraftRoundLabel,
  hoopLegacyPickLabel,
} from './hoop-legacy-draft-view.js';
import { HOOP_LEGACY_AUDITION_REVIEW_GAMES, listHoopLegacyOriginStories } from '@hoop-rush/engine';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';
import type {
  HoopLegacyCareerModeView,
  HoopLegacyEraArtworkView,
  HoopLegacyEraPlayerView,
  HoopLegacyEraTeamView,
} from './hoop-legacy-setup-view.js';
import type {
  HoopLegacyFeaturedOpponentView,
  HoopLegacyPortraitView,
  HoopLegacyScoreView,
  HoopLegacyTeamView,
  HoopLegacyViewAction,
} from './hoop-legacy-view.js';
import { ROLE_LABELS } from './hoop-legacy-view.js';

const ERA_LABELS: Readonly<Record<HoopLegacyEraId, string>> = {
  '1990s': '1990s',
  '2000s': '2000s',
  '2010s': '2010s',
  '2020s': 'Modern',
};

const ERA_DESCRIPTIONS: Readonly<Record<HoopLegacyEraId, string>> = {
  '1990s': 'Physical half-court basketball. Opens on the 1999-00 snapshot.',
  '2000s': 'Iso scoring, big-man anchors, and a slower half court. Opens on 2009-10.',
  '2010s': 'Spacing, switching, and the rise of the three-point wing. Opens on 2018-19.',
  '2020s': 'The latest validated roster and simulation profile.',
};

const ERA_SUPPLEMENT: Partial<Readonly<Record<HoopLegacyEraId, string>>> = {
  '1990s':
    '1999-00 needs a 30th club: a neutral supplemental roster of real players outside the 29 tracked opening-night teams fills the league-format slot.',
};

const FEATURED_TEAMS: Readonly<Record<HoopLegacyEraId, readonly string[]>> = {
  '1990s': ['lakers', 'spurs', 'blazers', 'knicks'],
  '2000s': ['lakers', 'celtics', 'cavaliers', 'magic'],
  '2010s': ['warriors', 'raptors', 'bucks', 'sixers'],
  '2020s': ['lakers', 'celtics', 'nuggets', 'thunder'],
};

const ERA_PLAYERS: Readonly<
  Partial<
    Record<
      HoopLegacyEraId,
      {
        readonly playerId: PlayerId;
        readonly playerExternalId: string;
        readonly displayName: string;
        readonly note: string;
      }
    >
  >
> = {
  '1990s': {
    playerId: playerIdSchema.parse('p-406'),
    playerExternalId: '406',
    displayName: "Shaquille O'Neal",
    note: 'Dominant interior anchor',
  },
  '2000s': {
    playerId: playerIdSchema.parse('p-2544'),
    playerExternalId: '2544',
    displayName: 'LeBron James',
    note: 'MVP-level wing creator',
  },
  '2010s': {
    playerId: playerIdSchema.parse('p-202695'),
    playerExternalId: '202695',
    displayName: 'Kawhi Leonard',
    note: 'Two-way Finals MVP',
  },
  '2020s': {
    playerId: playerIdSchema.parse('p-203999'),
    playerExternalId: '203999',
    displayName: 'Nikola Jokić',
    note: 'Passing big and reigning MVP',
  },
};

const DRAFT_TIER_LABELS: Readonly<Record<HoopLegacyDraftTier, string>> = {
  lottery: 'Lottery pick',
  'first-round': 'First-round pick',
  'second-round': 'Second-round pick',
  undrafted: 'Undrafted',
};

const CONTRACT_SECURITY_LABELS: Readonly<
  Record<HoopLegacyRookieOutlook['investment']['contractSecurity'], string>
> = {
  guaranteed: 'Guaranteed',
  partial: 'Partial guarantee',
  'non-guaranteed': 'Non-guaranteed',
  'two-way': 'Two-way',
  camp: 'Camp invite',
};

const OPENING_LABELS: Readonly<Record<HoopLegacyOpeningKind, string>> = {
  'open-job': 'Open job',
  injury: 'Injury cover',
  'thin-depth': 'Thin depth',
  'versatile-cover': 'Two-position cover',
  crowded: 'Crowded rotation',
  'no-role': 'No clear role',
};

const CRITERION_LABELS: Readonly<Record<HoopLegacyRookieOutlook['evaluation'][number], string>> = {
  'ball-security': 'Ball security',
  'shot-creation': 'Shot creation',
  spacing: 'Spacing',
  'perimeter-defense': 'Perimeter defense',
  rebounding: 'Rebounding',
  'rim-protection': 'Rim protection',
};

const VERDICT_LABELS: Readonly<Record<HoopLegacyAuditionVerdict, string>> = {
  expand: 'Expanded',
  extend: 'Extended',
  end: 'Ended',
};

const VERDICT_ACTIONS: Readonly<
  Record<HoopLegacyAuditionVerdict, { readonly label: string; readonly note: string }>
> = {
  expand: { label: 'Expand the role', note: 'More minutes in the next rotation.' },
  extend: { label: 'Extend the trial', note: 'Keep the workload for a longer look.' },
  end: { label: 'End the trial', note: 'Return to the role you held before it.' },
};

function minutesText(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function minutesLabel(value: number): string {
  return `${minutesText(value)} min / game`;
}

function competitorViewOf(entry: {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly minutesPerGame: number;
  readonly available: boolean;
}) {
  return {
    playerId: entry.playerId,
    displayName: entry.displayName,
    overall: entry.overall,
    minutesLabel: minutesLabel(entry.minutesPerGame),
    available: entry.available,
  };
}

export type HoopLegacyOpportunityCompetitorView = ReturnType<typeof competitorViewOf>;

export function hoopLegacyOpportunityOutlookViewOf(outlook: HoopLegacyRookieOutlook) {
  return {
    minutesEstimateLabel: `${minutesText(outlook.projectedMinutesLow)}–${minutesText(outlook.projectedMinutesHigh)} min / game (estimate)`,
    contractLabel: `${DRAFT_TIER_LABELS[outlook.investment.tier]} · ${CONTRACT_SECURITY_LABELS[outlook.investment.contractSecurity]}`,
    openingLabel: OPENING_LABELS[outlook.opening],
    openingDetail: outlook.openingReason,
    evaluation: outlook.evaluation.map((criterion) => ({
      label: CRITERION_LABELS[criterion],
    })),
    earnMore: outlook.earnMore,
    ahead: outlook.ahead.map(competitorViewOf),
  };
}

export type HoopLegacyOpportunityOutlookView = ReturnType<
  typeof hoopLegacyOpportunityOutlookViewOf
>;

export function hoopLegacyDraftReadoutOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly draft: HoopLegacyDraftFacts;
  readonly manifest: HoopRushManifest | null;
}) {
  const { career, draft } = input;
  if (career.outlook == null) return null;
  const pick = draft.picks.find((candidate) => candidate.prospectId === career.controlledPlayerId);
  const signedTeamId = draft.signedFranchiseId;
  const offer =
    signedTeamId !== null && draft.signedContractKind !== null
      ? draft.undraftedOffers.find(
          (candidate) =>
            candidate.franchiseId === signedTeamId &&
            candidate.contractKind === draft.signedContractKind,
        )
      : undefined;
  const teamId = pick?.franchiseId ?? signedTeamId;
  const team =
    teamId === null ? null : hoopLegacyTeamViewOf(input.universe, teamId, input.manifest);
  const contractLabel = hoopLegacyContractKindLabel(draft.signedContractKind ?? 'training-camp');
  return {
    whyLabel: pick === undefined ? 'Why this fit' : `Why ${team?.label ?? 'the team'} picked you`,
    whyDetail:
      pick === undefined
        ? offer === undefined
          ? contractLabel
          : `Team fit ${String(offer.teamFit)} · ${contractLabel}`
        : `Readiness ${String(pick.readiness)} · Team fit ${String(pick.teamFit)} · ${hoopLegacyPickLabel(pick.pick, pick.round)}`,
    outlook: hoopLegacyOpportunityOutlookViewOf(career.outlook),
  };
}

export type HoopLegacyDraftReadoutView = NonNullable<ReturnType<typeof hoopLegacyDraftReadoutOf>>;

/** The Home-slice audition, derived only from the saved opportunity snapshot. */
export function hoopLegacyAuditionViewOf(input: {
  readonly snapshot: HoopLegacyRookieOpportunitySnapshot | null;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}) {
  const snapshot = input.snapshot;
  if (snapshot === null) return null;
  const read = snapshot.audition;
  const outlook = hoopLegacyOpportunityOutlookViewOf(snapshot.outlook);
  const competitors =
    read.status === 'none' ? outlook.ahead : read.competitors.map(competitorViewOf);
  const evidence = read.evidence;
  const outcome = read.audition?.outcome ?? null;
  const reviewAfter = read.reviewAfterGames ?? HOOP_LEGACY_AUDITION_REVIEW_GAMES;
  const evidenceLabel = outcome?.reason ?? evidence?.reason ?? null;
  const ratio = outcome?.performanceRatio ?? evidence?.performanceRatio ?? null;
  const actual = outcome?.minutesPerGame ?? evidence?.minutesPerGame;
  const allowedDecisions = read.allowedDecisions.map((decision) => ({
    decision,
    label: VERDICT_ACTIONS[decision].label,
    note: VERDICT_ACTIONS[decision].note,
  }));
  const headline =
    read.status === 'none'
      ? 'Compete for a bigger role'
      : read.status === 'active'
        ? 'Rotation trial in progress'
        : read.status === 'ready'
          ? 'Your trial is ready for review'
          : read.status === 'completed'
            ? `Trial ${VERDICT_LABELS[outcome?.verdict ?? 'end'].toLowerCase()}`
            : 'That trial belongs to an earlier season';
  const detail =
    read.status === 'none'
      ? `The staff will judge ${outlook.evaluation.map((criterion) => criterion.label.toLowerCase()).join(' and ')} over a short trial.`
      : read.status === 'active'
        ? `The coach reviews after ${String(reviewAfter)} committed games.`
        : read.status === 'ready'
          ? (evidenceLabel ?? 'The trial is ready for a coach review.')
          : read.status === 'completed'
            ? (outcome?.reason ?? 'The role change is saved with the league.')
            : 'It cannot be reviewed in this season.';
  const reviewWindowLabel =
    read.status === 'none'
      ? `Review after ${String(reviewAfter)} games`
      : read.status === 'completed'
        ? `Reviewed after ${String(outcome?.gamesObserved ?? read.gamesObserved)} games`
        : read.status === 'expired'
          ? 'Earlier season'
          : `${String(read.gamesObserved)} of ${String(reviewAfter)} games committed · ${String(read.gamesUntilReview)} to go`;
  return {
    status: read.status,
    headline,
    detail,
    outlook,
    actualMinutesLabel: actual === undefined ? null : `${minutesLabel(actual)} (committed)`,
    competitors,
    gamesObserved: read.gamesObserved,
    reviewWindowLabel,
    evidenceLabel,
    performanceLabel: ratio === null ? null : `${String(ratio)}× the best competing rate`,
    allowedDecisions,
    outcomeLabel:
      read.status === 'completed' && outcome !== null
        ? `${VERDICT_LABELS[outcome.verdict]} · ${ROLE_LABELS[outcome.roleAfter.assignment]} · ${minutesLabel(outcome.roleAfter.minutesPerGame)}`
        : null,
    savedNote:
      read.status === 'active' || read.status === 'ready'
        ? 'Saved with the league. Reloading this save returns to the same trial.'
        : read.status === 'completed'
          ? 'The new role is saved and feeds the next game.'
          : read.status === 'expired'
            ? 'No action is available for this trial.'
            : 'Starting commits the trial and sets your workload for the next game.',
    canStart: read.canStart && competitors.length > 0,
    canReview: read.canReview && allowedDecisions.length > 0,
    busy: input.busy,
    error: input.error,
  };
}

export type HoopLegacyAuditionView = NonNullable<ReturnType<typeof hoopLegacyAuditionViewOf>>;
export type HoopLegacyAuditionDecisionView = HoopLegacyAuditionView['allowedDecisions'][number];

const POSITION_LABEL: Readonly<Record<Position, string>> = {
  PG: hoopLegacyPositionLabel('PG'),
  SG: hoopLegacyPositionLabel('SG'),
  SF: hoopLegacyPositionLabel('SF'),
  PF: hoopLegacyPositionLabel('PF'),
  C: hoopLegacyPositionLabel('C'),
};

const CAREER_MODE_VIEWS: readonly HoopLegacyCareerModeView[] = [
  {
    id: 'rise',
    label: 'The Rise',
    description:
      'The standard rookie path: build a prospect, get drafted, and play a first season.',
    classificationLabel: 'Standard league',
    detail: 'The shared build budget and every legality rule apply.',
  },
  {
    id: 'lab',
    label: 'The Lab',
    description: 'Build without a budget and test unusual prospects in a saved custom league.',
    classificationLabel: 'Custom league',
    detail:
      'No budget limit. Ratings still cap at 90 and every body and position rule still applies.',
  },
  {
    id: 'origin-stories',
    label: 'Origin Stories',
    description:
      'Start from a fictional prospect with a written backstory and optional objectives.',
    classificationLabel: 'Standard league',
    detail: 'Each story supplies a starting build you can still edit before draft night.',
  },
];

/** The three career-entry paths, Rise first. */
export function hoopLegacyCareerModeViews(): HoopLegacyCareerModeView[] {
  return CAREER_MODE_VIEWS.map((mode) => ({ ...mode }));
}

function storyClassificationLabel(classification: 'standard' | 'custom'): string {
  return classification === 'custom' ? 'Custom league' : 'Standard league';
}

/** Fictional origin stories from the engine catalog, with their objectives. */
export function hoopLegacyOriginStoryViews() {
  return listHoopLegacyOriginStories().map((story) => ({
    id: story.id,
    title: story.title,
    circumstances: story.circumstances,
    classificationLabel: storyClassificationLabel(story.universeClassification),
    objectives: story.optionalObjectives.map((objective) => ({ ...objective })),
  }));
}

export type HoopLegacyOriginStoryOptionView = ReturnType<typeof hoopLegacyOriginStoryViews>[number];
export type HoopLegacyOriginStoryObjectiveView =
  HoopLegacyOriginStoryOptionView['objectives'][number];

export function hoopLegacyEraLabel(eraId: string): string {
  const label = (ERA_LABELS as Readonly<Record<string, string | undefined>>)[eraId];
  return label ?? eraId;
}

function characterInitials(displayName: string): string {
  return (
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase() || 'HL'
  );
}

export function hoopLegacyPortraitViewOf(
  library: PortraitLibrary | null,
  playerId: string,
  displayName: string,
  portraitId?: PortraitId | null,
): HoopLegacyPortraitView {
  const initials = characterInitials(displayName);
  if (library === null) {
    return { id: null, src: null, alt: `Portrait of ${displayName}`, initials };
  }
  const entry = portraitEntryFor(library, { playerId, portraitId: portraitId ?? null });
  if (entry === null) {
    return { id: null, src: null, alt: `Portrait of ${displayName}`, initials };
  }
  return {
    id: entry.id,
    src: portraitAssetUrl(entry.portrait),
    alt: `Portrait of ${displayName}`,
    initials,
  };
}

function seasonSpanOf(
  manifest: HoopRushManifest | null,
  eraId: string,
  franchiseId: string,
  seasonKey: string,
) {
  if (manifest === null) return null;
  return (
    resolveHistoricalIdentitySpans(manifest, franchiseId, eraId).find(
      (span) => span.fromSeasonKey <= seasonKey && seasonKey <= span.throughSeasonKey,
    ) ?? null
  );
}

function eraTeamViewOf(
  manifest: HoopRushManifest,
  franchiseId: string,
  seasonKey: string,
): HoopLegacyEraTeamView | null {
  const slot = manifest.modernFranchiseSlots.find((entry) => entry.franchiseId === franchiseId);
  if (slot === undefined) return null;
  const era = manifest.eras.find(
    (candidate) => candidate.fromSeasonKey <= seasonKey && seasonKey <= candidate.toSeasonKey,
  );
  const span = era === undefined ? null : seasonSpanOf(manifest, era.eraId, franchiseId, seasonKey);
  return {
    franchiseId,
    teamExternalId: slot.teamExternalId,
    label: span?.displayName ?? slot.displayName,
    abbreviation: span?.abbreviation ?? franchiseAbbreviation(franchiseId),
    logoCandidates: span?.logoCandidates ?? [],
  };
}

function eraPlayerViewOf(
  eraId: HoopLegacyEraId,
  startingSeasonLabel: string,
): HoopLegacyEraPlayerView | null {
  const star = ERA_PLAYERS[eraId];
  if (star === undefined) return null;
  return {
    playerId: star.playerId,
    playerExternalId: star.playerExternalId,
    altIds: { nbaHeadshotAvailable: true },
    displayName: star.displayName,
    seasonLabel: startingSeasonLabel,
    note: star.note,
  };
}

function supplementalTeamViewOf(
  manifest: HoopRushManifest,
  eraId: HoopLegacyEraId,
): HoopLegacyEraTeamView | null {
  if (eraId !== '1990s') return null;
  const slot = manifest.modernFranchiseSlots.find((entry) => entry.franchiseId === 'pelicans');
  if (slot === undefined) return null;
  return {
    franchiseId: 'pelicans',
    teamExternalId: slot.teamExternalId,
    label: '1999-00 Supplemental',
    abbreviation: 'SUP',
    neutral: true,
    neutralLabel: 'League-format supplement',
  };
}

/** Builds the setup screen's choices from the packaged manifest and profiles. */
export function hoopLegacyEraOptionsOf(
  manifest: HoopRushManifest,
  profiles: readonly EraSimulationProfile[],
) {
  return HOOP_LEGACY_ERA_IDS.map((eraId) => {
    const entry = startingRosterEntryFor(manifest, eraId);
    const profile = profiles.find((candidate) => candidate.eraId === eraId) ?? null;
    const seasonLabels = [...(profile?.seasons ?? [])].sort();
    const startingSeasonLabel = entry?.seasonKey ?? seasonLabels[seasonLabels.length - 1] ?? '';
    const teams = FEATURED_TEAMS[eraId]
      .map((franchiseId) => eraTeamViewOf(manifest, franchiseId, startingSeasonLabel))
      .filter((team): team is HoopLegacyEraTeamView => team !== null);
    const supplemental = supplementalTeamViewOf(manifest, eraId);
    if (supplemental !== null) teams.push(supplemental);
    const available =
      entry !== null && profile !== null && profile.seasons.includes(entry.seasonKey);
    return {
      id: eraId,
      label: ERA_LABELS[eraId],
      startingSeasonLabel,
      seasonLabels,
      description: ERA_DESCRIPTIONS[eraId],
      supplementalNote: ERA_SUPPLEMENT[eraId] ?? null,
      teams,
      player: eraPlayerViewOf(eraId, startingSeasonLabel),
      available,
      unavailableReason: available ? null : 'This era is not packaged in the current data build.',
    };
  });
}

export type HoopLegacyEraOptionView = ReturnType<typeof hoopLegacyEraOptionsOf>[number] & {
  readonly artwork?: HoopLegacyEraArtworkView | null;
};

function franchiseOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): ModernRosterFranchise | undefined {
  return universe.pinnedRoster.franchises.find(
    (franchise) => franchise.franchiseId === franchiseId,
  );
}

export function hoopLegacyTeamViewForSeason(
  universe: HoopLegacyUniverse,
  franchiseId: string,
  seasonKey: string,
  manifest: HoopRushManifest | null,
): HoopLegacyTeamView {
  const franchise = franchiseOf(universe, franchiseId);
  if (franchise === undefined) {
    return {
      id: franchiseId,
      label: franchiseId,
      abbreviation: franchiseAbbreviation(franchiseId),
    };
  }
  if (franchise.provenance?.kind === 'supplemental') {
    return {
      id: franchiseId,
      label: franchise.displayName,
      abbreviation: 'SUP',
      teamExternalId: franchise.teamExternalId,
      neutral: true,
    };
  }
  const span = seasonSpanOf(manifest, universe.pinnedProfile.eraId, franchiseId, seasonKey);
  return {
    id: franchiseId,
    label: span?.displayName ?? franchise.displayName,
    abbreviation: span?.abbreviation ?? franchiseAbbreviation(franchiseId),
    teamExternalId: franchise.teamExternalId,
    logoCandidates: span?.logoCandidates ?? [],
  };
}

export function hoopLegacyTeamViewOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
  manifest: HoopRushManifest | null,
): HoopLegacyTeamView {
  return hoopLegacyTeamViewForSeason(universe, franchiseId, universe.seasonKey, manifest);
}

function careerTeamOf(
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer | null,
  manifest: HoopRushManifest | null,
): HoopLegacyTeamView {
  const placement = career?.placement ?? null;
  if (placement === null) {
    return { id: '', label: 'Unsigned', abbreviation: '—' };
  }
  return hoopLegacyTeamViewOf(universe, placement.franchiseId, manifest);
}

function careerSummaryOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot | null;
  readonly manifest: HoopRushManifest | null;
  readonly portraitLibrary: PortraitLibrary | null;
}) {
  const career = input.careerSnapshot?.career ?? null;
  const draft = input.careerSnapshot?.draft ?? null;
  if (career === null) return null;
  const prospect = draft?.prospects.find(
    (candidate) => candidate.prospectId === career.controlledPlayerId,
  );
  const player = hoopLegacyControlledPlayerStateOf(input.universe, career, draft);
  const displayName = player.displayName;
  const team =
    career.placement !== null
      ? careerTeamOf(input.universe, career, input.manifest)
      : career.retirement?.franchiseId !== null && career.retirement?.franchiseId !== undefined
        ? hoopLegacyTeamViewOf(input.universe, career.retirement.franchiseId, input.manifest)
        : {
            id: '',
            label: career.status === 'free-agent' ? 'Free agent' : 'No team',
            abbreviation: '—',
          };
  const placement =
    career.placement?.kind === 'drafted'
      ? `Drafted ${hoopLegacyPickLabel(career.placement.pick, career.placement.round)}`
      : career.placement?.kind === 'signed'
        ? `Signed ${hoopLegacyContractKindLabel(career.placement.contractKind).toLowerCase()}`
        : career.placement?.kind === 'free-agent'
          ? 'Signed as a free agent'
          : career.status === 'free-agent'
            ? 'Free agent · no team'
            : career.status === 'retired'
              ? `Retired after ${career.retirement?.seasonKey ?? input.universe.seasonKey}`
              : 'Awaiting signing';
  const roleLabel =
    career.role === null
      ? career.status === 'free-agent'
        ? 'Free agent'
        : career.status === 'retired'
          ? 'Retired'
          : 'No role'
      : ROLE_LABELS[career.role.assignment];
  const statusLabel =
    career.status === 'active'
      ? 'Active roster'
      : career.status === 'free-agent'
        ? 'Free agent'
        : career.status === 'retired'
          ? 'Retired'
          : 'Awaiting signing';
  return {
    displayName,
    age: player.age,
    overall: player.overall,
    positionLabel: player.positions.map((position) => POSITION_LABEL[position]).join(' / '),
    archetypeLabel: hoopLegacyArchetypeLabel(
      prospect?.archetype ?? draft?.scouting.archetype ?? 'glue',
    ),
    team,
    roleLabel,
    minutesLabel: career.role === null ? '—' : `${String(career.role.minutesPerGame)} min / game`,
    placementLabel: placement,
    seasonLabel: input.universe.seasonKey,
    portrait: hoopLegacyPortraitViewOf(
      input.portraitLibrary,
      career.controlledPlayerId,
      displayName,
      prospect?.portraitId ?? null,
    ),
    status: career.status,
    statusLabel,
    statusDetail:
      career.status === 'retired'
        ? `${career.retirement?.reason === 'voluntary' ? 'Voluntary' : 'Natural'} retirement at age ${String(career.retirement?.age ?? player.age)} · ${String(career.retirement?.overall ?? player.overall)} OVR.`
        : career.status === 'free-agent'
          ? 'The athlete is unsigned. Pick a saved veteran offer to get back on the floor.'
          : null,
    retirementLabel:
      career.retirement === null || career.retirement === undefined
        ? null
        : `Retired after ${career.retirement.seasonKey}`,
  };
}

export type HoopLegacyCareerSummaryView = NonNullable<ReturnType<typeof careerSummaryOf>>;

export function hoopLegacyUniverseViewOf(
  universe: HoopLegacyUniverse,
  manifest: HoopRushManifest | null = null,
  careerSnapshot: HoopLegacyCareerSnapshot | null = null,
  portraitLibrary: PortraitLibrary | null = null,
) {
  const eraLabel = hoopLegacyEraLabel(universe.pinnedProfile.eraId);
  return {
    id: universe.universeId,
    name: `${eraLabel} League`,
    leagueLabel: `${eraLabel} · ${universe.seasonKey}`,
    seasonLabel: universe.seasonKey,
    teamCount: universe.pinnedRoster.franchises.length,
    career: careerSummaryOf({ universe, careerSnapshot, manifest, portraitLibrary }),
  };
}

export type HoopLegacyUniverseView = Omit<
  ReturnType<typeof hoopLegacyUniverseViewOf>,
  'id' | 'seasonLabel'
> & {
  readonly id: string;
  readonly seasonLabel: string;
  /** Display-ready local-save note; omit when the universe has not been saved. */
  readonly savedAtLabel?: string | null;
};

export function hoopLegacyFormattedCount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function hoopLegacyFixtureViewOf(
  universe: HoopLegacyUniverse,
  fixture: HoopLegacyScheduledFixture,
  manifest: HoopRushManifest | null = null,
) {
  return {
    id: fixture.fixtureId,
    label: `League game ${String(fixture.scheduleOrder + 1)} of ${hoopLegacyFormattedCount(HOOP_LEGACY_SEASON_FIXTURE_COUNT)}`,
    home: hoopLegacyTeamViewOf(universe, fixture.homeFranchiseId, manifest),
    away: hoopLegacyTeamViewOf(universe, fixture.awayFranchiseId, manifest),
  };
}

export type HoopLegacyFixtureView = Omit<ReturnType<typeof hoopLegacyFixtureViewOf>, 'id'> & {
  readonly id: string;
  readonly featuredOpponent?: HoopLegacyFeaturedOpponentView | null;
};

export function hoopLegacyScoreViewOf(facts: HoopLegacyGameFacts): HoopLegacyScoreView {
  return {
    home: facts.homePoints,
    away: facts.awayPoints,
    overtimePeriods: facts.overtimePeriods,
  };
}

export function hoopLegacyDraftViewOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot;
  readonly manifest: HoopRushManifest | null;
  readonly portraitLibrary: PortraitLibrary | null;
  readonly busy: boolean;
  readonly error: { readonly message: string; readonly recoverable: boolean } | null;
  readonly onSign: (franchiseId: string, contractKind: HoopLegacyUndraftedContractKind) => void;
  readonly onDecline?: HoopLegacyViewAction;
  readonly declineBusy?: boolean;
  readonly onContinue: HoopLegacyViewAction;
  readonly onRetry?: HoopLegacyViewAction;
}) {
  const { universe, careerSnapshot, manifest, portraitLibrary } = input;
  const career = careerSnapshot.career;
  const draft = careerSnapshot.draft;
  if (career === null || draft === null) return null;
  const prospect = draft.prospects.find(
    (candidate) => candidate.prospectId === career.controlledPlayerId,
  );
  if (prospect === undefined) return null;
  const displayName = prospect.player.displayName;
  const prospectView = {
    displayName,
    overall: prospect.overall,
    age: prospect.age,
    positionLabel: prospect.player.positions
      .map((position) => POSITION_LABEL[position])
      .join(' / '),
    archetypeLabel: hoopLegacyArchetypeLabel(prospect.archetype),
    portrait: hoopLegacyPortraitViewOf(
      portraitLibrary,
      career.controlledPlayerId,
      displayName,
      prospect.portraitId ?? null,
    ),
  };
  const outcome = draftOutcomeOf({ universe, draft, manifest });
  const offers = (careerSnapshot.pendingSigning?.offers ?? []).map((offer) => ({
    franchiseId: offer.franchiseId,
    team: hoopLegacyTeamViewOf(universe, offer.franchiseId, manifest),
    contractKind: offer.contractKind,
    contractLabel: hoopLegacyContractKindLabel(offer.contractKind),
    teamFit: offer.teamFit,
    roleLabel: offer.contractKind === 'two-way' ? 'Bench role' : 'Reserve role',
    minutesLabel: offer.contractKind === 'two-way' ? '10 min / game' : '6 min / game',
  }));
  return {
    manifest,
    leagueLabel: `${hoopLegacyEraLabel(universe.pinnedProfile.eraId)} · ${universe.seasonKey}`,
    prospect: prospectView,
    outcome,
    readout: hoopLegacyDraftReadoutOf({ universe, career, draft, manifest }),
    scouting: hoopLegacyScoutingViewOf(
      draft.scouting,
      null,
      prospect.riseProfile === undefined
        ? null
        : hoopLegacySavedPathViewOf(prospect.riseProfile, universe.pinnedRoster.source.seasonKey),
    ),
    offers,
    classSize: draft.classSize,
    pickCount: draft.order.length,
    busy: input.busy,
    busyLabel: 'Signing the contract…',
    error: input.error,
    onSign: input.onSign,
    ...(input.onDecline === undefined ? {} : { onDecline: input.onDecline }),
    declineBusy: input.declineBusy ?? false,
    onContinue: input.onContinue,
    ...(input.onRetry === undefined ? {} : { onRetry: input.onRetry }),
  };
}

export type HoopLegacyDraftViewProps = NonNullable<ReturnType<typeof hoopLegacyDraftViewOf>> & {
  readonly declineLabel?: string;
};
export type HoopLegacyDraftProspectView = HoopLegacyDraftViewProps['prospect'];
export type HoopLegacyDraftOfferView = HoopLegacyDraftViewProps['offers'][number];
export type HoopLegacyDraftErrorView = NonNullable<HoopLegacyDraftViewProps['error']>;

function draftOutcomeOf(input: {
  readonly universe: HoopLegacyUniverse;
  readonly draft: HoopLegacyDraftFacts;
  readonly manifest: HoopRushManifest | null;
}): HoopLegacyDraftOutcomeView {
  const outcome = input.draft.userOutcome;
  if (outcome.kind === 'drafted') {
    const team = hoopLegacyTeamViewOf(input.universe, outcome.franchiseId, input.manifest);
    return {
      kind: 'drafted',
      headline: `Drafted by the ${team.label}`,
      detail: `${hoopLegacyDraftRoundLabel(outcome.round)}, pick ${String(outcome.pick)}. Your first NBA roster spot is on the board.`,
      pickLabel: hoopLegacyPickLabel(outcome.pick, outcome.round),
      team,
    };
  }
  if (input.draft.signedFranchiseId !== null && input.draft.signedContractKind !== null) {
    const team = hoopLegacyTeamViewOf(
      input.universe,
      input.draft.signedFranchiseId,
      input.manifest,
    );
    const contractLabel = hoopLegacyContractKindLabel(input.draft.signedContractKind);
    return {
      kind: 'undrafted',
      headline: `Signed with the ${team.label}`,
      detail: `${contractLabel}. Your rookie role and first chance at minutes are saved with the league.`,
      pickLabel: contractLabel,
      team,
      signed: true,
    };
  }
  return {
    kind: 'undrafted',
    headline: 'Your name is still on the board',
    detail:
      'No team called your name in the 60 picks. The league saved the contract offers below; choose the situation that gives you the clearest path to minutes.',
    pickLabel: null,
    team: null,
  };
}
