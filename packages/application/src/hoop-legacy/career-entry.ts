import {
  HOOP_LEGACY_DRAFT_CLASS_SIZE,
  canonicalJson,
  contentHashSchema,
  hoopLegacyCareerSetupSchema,
  hoopLegacyPreDraftChoicesSchema,
  hoopLegacyPreDraftReportSchema,
  hoopLegacyProspectBuildSchema,
  hoopLegacyScoutReportSchema,
  portraitIdSchema,
  playerVersionIdSchema,
  seasonDigestHex,
  type HoopLegacyCareerSetup,
  type HoopLegacyCareerSetupSelection,
  type HoopLegacyPreDraftChoices,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  assertHoopLegacyBuild,
  assessHoopLegacyPreDraft,
  createHoopLegacyProspect,
  generateHoopLegacyDraftClass,
  getHoopLegacyOriginStory,
  previewHoopLegacyBuild,
  resolveHoopLegacySetup,
  runHoopLegacyDraft,
  scoutHoopLegacyProspect,
  type HoopLegacyBuildInput,
  type HoopLegacyBuildPreview,
  type HoopLegacyDraftResult,
  type HoopLegacyPreDraftReport,
  type HoopLegacyProspect,
  type HoopLegacySetupRules,
  type HoopLegacyUnrestrictedBuildPreview,
} from '@hoop-rush/engine';
import { hoopLegacyLiveRosterPlayers } from './game.ts';

export const HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES: HoopLegacyPreDraftChoices =
  hoopLegacyPreDraftChoicesSchema.parse({
    workoutFocus: 'shooting',
    interviewRole: 'primary-creator',
  });

export interface PreviewHoopLegacyCareerBuildInput {
  readonly build: HoopLegacyBuildInput;
  readonly setup?: HoopLegacyCareerSetupSelection;
}

export interface HoopLegacyCareerBuildPreview {
  readonly setupRules: HoopLegacySetupRules;
  readonly preview: HoopLegacyBuildPreview | HoopLegacyUnrestrictedBuildPreview;
}

export function previewHoopLegacyCareerBuild(
  input: PreviewHoopLegacyCareerBuildInput,
): HoopLegacyCareerBuildPreview {
  const setupRules = resolveSetup(input.setup);
  return {
    setupRules,
    preview: previewHoopLegacyBuild(input.build, setupRules.buildRules),
  };
}

export interface ReportHoopLegacyDraftClassInput extends PreviewHoopLegacyCareerBuildInput {
  readonly universe: HoopLegacyUniverse;
  readonly preDraftChoices?: HoopLegacyPreDraftChoices;
  readonly portraitId?: string;
}

interface HoopLegacyDraftClassReportFields {
  readonly setup: HoopLegacyCareerSetup;
  readonly choices: HoopLegacyPreDraftChoices;
  readonly classSize: number;
  readonly pickCount: number;
  readonly preDraftReport: HoopLegacyPreDraftReport;
  readonly scouting: ReturnType<typeof scoutHoopLegacyProspect>;
}

export interface HoopLegacyDraftClassReport extends HoopLegacyDraftClassReportFields {
  /** Public build facts omit the hidden potential ceiling. */
  readonly controlledProspect: Omit<HoopLegacyProspect, 'truePotentialOverall'>;
  readonly draft: Pick<
    HoopLegacyDraftResult,
    'draftId' | 'order' | 'userOutcome' | 'undraftedOffers'
  >;
}

interface PreparedHoopLegacyCareerEntry extends HoopLegacyDraftClassReportFields {
  readonly controlledProspect: HoopLegacyProspect;
  readonly draft: HoopLegacyDraftResult;
}

function resolveSetup(selection?: HoopLegacyCareerSetupSelection): HoopLegacySetupRules {
  const setup = selection ?? { mode: 'rise' as const };
  switch (setup.mode) {
    case 'rise':
      return resolveHoopLegacySetup({ mode: 'rise' });
    case 'lab':
      return resolveHoopLegacySetup({ mode: 'lab' });
    case 'origin-stories':
      return resolveHoopLegacySetup({ mode: 'origin-stories', storyId: setup.storyId });
  }
}

function selectedObjectives(selection?: HoopLegacyCareerSetupSelection): readonly string[] {
  if (selection?.mode !== 'origin-stories') return [];
  const objectives = selection.objectiveIds ?? [];
  const story = getHoopLegacyOriginStory(selection.storyId);
  const allowed = new Set(story.optionalObjectives.map((objective) => objective.id));
  if (new Set(objectives).size !== objectives.length) {
    throw new Error('hoop legacy: origin story objective choices must be unique');
  }
  for (const objectiveId of objectives) {
    if (!allowed.has(objectiveId)) {
      throw new Error(
        `hoop legacy: origin story ${selection.storyId} does not include objective ${objectiveId}`,
      );
    }
  }
  return [...objectives];
}

function buildDigest(build: HoopLegacyBuildInput) {
  const material = canonicalJson(build);
  return contentHashSchema.parse(
    `${seasonDigestHex(`hoop-legacy-career-build-v1:${material}`)}${seasonDigestHex(`hoop-legacy-career-build-v2:${material}`)}`,
  );
}

export function stableHoopLegacyPlayerVersionId(
  seed: string,
  dataVersion: string,
  playerId: string,
): ReturnType<typeof playerVersionIdSchema.parse> {
  return playerVersionIdSchema.parse(
    `pv-${seasonDigestHex(`hoop-legacy-player-version-v1\u0000${seed}\u0000${dataVersion}\u0000${playerId}`)}`,
  );
}

export function prepareHoopLegacyCareerEntry(
  input: ReportHoopLegacyDraftClassInput,
): PreparedHoopLegacyCareerEntry {
  const setupRules = resolveSetup(input.setup);
  if (input.universe.universeKind !== setupRules.universeClassification) {
    throw new Error(
      `hoop legacy: ${setupRules.mode} setup requires a ${setupRules.universeClassification} universe`,
    );
  }

  const build = hoopLegacyProspectBuildSchema.parse(input.build) as HoopLegacyBuildInput;
  const objectiveIds = selectedObjectives(input.setup);
  const buildPreview = previewHoopLegacyCareerBuild({ build, setup: input.setup });
  if (!buildPreview.preview.valid) {
    assertHoopLegacyBuild(build, setupRules.buildRules);
  }
  const portraitId =
    input.portraitId === undefined ? undefined : portraitIdSchema.parse(input.portraitId);
  const controlled = createHoopLegacyProspect({
    build,
    seed: input.universe.seed,
    ordinal: 0,
    buildRules: setupRules.buildRules,
    ...(portraitId === undefined ? {} : { portraitId }),
  });
  const classProspects: HoopLegacyProspect[] = [
    controlled,
    ...generateHoopLegacyDraftClass({
      seed: input.universe.seed,
      size: HOOP_LEGACY_DRAFT_CLASS_SIZE - 1,
    }),
  ].map((prospect) => ({
    ...prospect,
    player: {
      ...prospect.player,
      playerVersionId: stableHoopLegacyPlayerVersionId(
        input.universe.seed,
        input.universe.source.dataVersion,
        prospect.player.playerId,
      ),
    },
  }));
  const versionedControlled = classProspects[0];
  if (versionedControlled === undefined) {
    throw new Error('hoop legacy: generated draft class is missing its controlled prospect');
  }
  const teams = input.universe.pinnedRoster.franchises.map((franchise) => ({
    franchiseId: franchise.franchiseId,
    roster: hoopLegacyLiveRosterPlayers(input.universe, franchise.franchiseId),
  }));
  const choices = hoopLegacyPreDraftChoicesSchema.parse(
    input.preDraftChoices ?? HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
  );
  /**
   * The agent priority and background showcase belong to The Rise. Origin
   * Stories and The Lab keep their shipped combine/interview assessment and do
   * not receive pre-draft team steering.
   */
  const riseChoices =
    setupRules.mode === 'rise'
      ? {
          ...(choices.priority === undefined ? {} : { priority: choices.priority }),
          ...(choices.showcase === undefined ? {} : { showcase: choices.showcase }),
        }
      : {};
  const preDraftReport = hoopLegacyPreDraftReportSchema.parse(
    assessHoopLegacyPreDraft({
      seed: input.universe.seed,
      prospect: versionedControlled,
      teams,
      workoutFocus: choices.workoutFocus,
      interviewRole: choices.interviewRole,
      ...riseChoices,
    }),
  );
  const draft = runHoopLegacyDraft({
    seed: input.universe.seed,
    teams,
    prospects: classProspects,
    userProspectId: versionedControlled.prospectId,
    preDraftReport,
  });
  const scouting = hoopLegacyScoutReportSchema.parse(
    scoutHoopLegacyProspect(versionedControlled, {
      pickCount: draft.order.length,
      classProspects,
      preDraftReport,
    }),
  );

  const buildSource = setupRules.mode === 'origin-stories' ? 'origin-story' : 'player-authored';
  const setupFact = hoopLegacyCareerSetupSchema.parse({
    rulesVersion: setupRules.rulesVersion,
    mode: setupRules.mode,
    universeClassification: input.universe.universeKind,
    ...(setupRules.mode === 'origin-stories'
      ? {
          originStoriesVersion: setupRules.originStoriesVersion,
          story: setupRules.story,
        }
      : {}),
    objectiveIds,
    buildProvenance: {
      source: buildSource,
      buildDigest: buildDigest(build),
      portraitId: versionedControlled.portraitId ?? null,
    },
  });
  return {
    setup: setupFact,
    choices,
    controlledProspect: versionedControlled,
    classSize: classProspects.length,
    pickCount: draft.order.length,
    preDraftReport,
    scouting,
    draft,
  };
}

export function reportHoopLegacyDraftClass(
  input: ReportHoopLegacyDraftClassInput,
): HoopLegacyDraftClassReport {
  const prepared = prepareHoopLegacyCareerEntry(input);
  const { truePotentialOverall: _hiddenPotential, ...controlledProspect } =
    prepared.controlledProspect;
  void _hiddenPotential;
  const { draftId, order, userOutcome, undraftedOffers } = prepared.draft;
  return {
    setup: prepared.setup,
    choices: prepared.choices,
    controlledProspect,
    classSize: prepared.classSize,
    pickCount: prepared.pickCount,
    preDraftReport: prepared.preDraftReport,
    scouting: prepared.scouting,
    draft: { draftId, order, userOutcome, undraftedOffers },
  };
}
