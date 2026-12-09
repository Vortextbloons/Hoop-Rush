import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  canonicalJson,
  eraSimulationProfileSchema,
  hoopLegacyStartCareerCommandSchema,
  parseModernRoster,
  seedSchema,
  type EraSimulationProfile,
  type ModernRoster,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import {
  createHoopLegacyProspect,
  evaluateHoopLegacyDraftProspect,
  hoopLegacyOriginStoryBuild,
  hoopLegacyStandardPresetBuild,
} from '@hoop-rush/engine';
import {
  HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES,
  createHoopLegacyUniverse,
  openHoopLegacyCareer,
  previewHoopLegacyCareerBuild,
  hoopLegacyLiveRosterPlayers,
  reportHoopLegacyDraftClass,
  startHoopLegacyCareer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository } from './season-test-support.ts';

const SEED = seedSchema.parse('89abcdef01234567'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

async function createUniverse(
  repository: MemoryHoopLegacySeasonRepository,
  universeId: string,
  universeKind: 'standard' | 'custom',
) {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  const created = await createHoopLegacyUniverse(
    {
      universeId,
      universeKind,
      seed: SEED,
      roster,
      profile,
      createdAtIso: CREATED_AT,
    },
    { repository },
  );
  return created.universe;
}

function expensiveBuild() {
  return {
    displayName: 'Lab Prospect',
    age: 20,
    positions: ['PG'] as const,
    heightInches: 76,
    weightLbs: 195,
    ratings: Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, 90])) as SimulationRatings,
  };
}

describe('Hoop Legacy career entry setup and reports', () => {
  it('keeps Rise on budget and accepts Lab builds only in custom universes', async () => {
    const build = expensiveBuild();
    const risePreview = previewHoopLegacyCareerBuild({ build });
    const labPreview = previewHoopLegacyCareerBuild({ build, setup: { mode: 'lab' } });

    expect(risePreview.setupRules.universeClassification).toBe('standard');
    expect(risePreview.preview.issues.some((issue) => issue.code === 'budget-exceeded')).toBe(true);
    expect(labPreview.setupRules.universeClassification).toBe('custom');
    expect(labPreview.preview.valid).toBe(true);
    expect(labPreview.preview.budget).toBeNull();

    const standardRepository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(standardRepository, 'entry-lab-standard', 'standard');
    await expect(
      startHoopLegacyCareer(
        {
          universeId: 'entry-lab-standard',
          expectedRevision: 0,
          commandId: 'entry-lab-standard-start',
          build,
          setup: { mode: 'lab' },
          startedAtIso: STARTED_AT,
        },
        { repository: standardRepository },
      ),
    ).rejects.toThrow('lab setup requires a custom universe');

    const customRepository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(customRepository, 'entry-lab-custom', 'custom');
    const started = await startHoopLegacyCareer(
      {
        universeId: 'entry-lab-custom',
        expectedRevision: 0,
        commandId: 'entry-lab-custom-start',
        build,
        setup: { mode: 'lab' },
        startedAtIso: STARTED_AT,
      },
      { repository: customRepository },
    );

    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed Lab career');
    expect(started.draft?.setup?.mode).toBe('lab');
    expect(started.draft?.setup?.universeClassification).toBe('custom');
    expect(started.draft?.preDraftReport?.choices).toEqual(HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES);
  });

  it('stores a fictional Origin Story, accepted assessment, and exact report across reload and replay', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    const universe = await createUniverse(repository, 'entry-origin-story', 'standard');
    const storyId = 'small-guard-big-stage' as const;
    const setup = {
      mode: 'origin-stories' as const,
      storyId,
      objectiveIds: ['small-guard-rotation'],
    };
    const build = hoopLegacyOriginStoryBuild(storyId);
    const preDraftChoices = {
      workoutFocus: 'interior-defense' as const,
      interviewRole: 'defensive-anchor' as const,
    };
    const command = {
      universeId: 'entry-origin-story',
      expectedRevision: 0,
      commandId: 'entry-origin-story-start',
      build,
      setup,
      preDraftChoices,
      portraitId: 'portrait_000042',
      startedAtIso: STARTED_AT,
    };

    const report = reportHoopLegacyDraftClass({
      universe,
      build,
      setup,
      preDraftChoices,
      portraitId: command.portraitId,
    });
    const baselineReport = reportHoopLegacyDraftClass({
      universe,
      build,
      setup,
      portraitId: command.portraitId,
    });
    const started = await startHoopLegacyCareer(command, { repository });

    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed Origin Story career');
    const savedDraft = started.draft;
    expect(savedDraft).not.toBeNull();
    if (savedDraft === null) throw new Error('Expected saved draft facts');

    expect(report.preDraftReport.scoutingAdjustment).not.toBe(0);
    expect(report.scouting.draftRange).not.toEqual(baselineReport.scouting.draftRange);
    expect(canonicalJson(savedDraft.scouting)).toBe(canonicalJson(report.scouting));
    expect(savedDraft.setup).toEqual(report.setup);
    expect(savedDraft.setup).toMatchObject({
      rulesVersion: 'hoop-legacy-setup-v1',
      originStoriesVersion: 'hoop-legacy-origin-stories-v1',
      mode: 'origin-stories',
      universeClassification: 'standard',
      story: { id: storyId, version: 1 },
      objectiveIds: setup.objectiveIds,
      buildProvenance: { source: 'origin-story', portraitId: command.portraitId },
    });
    expect(savedDraft.setup?.buildProvenance.buildDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalJson(savedDraft.preDraftReport)).toBe(canonicalJson(report.preDraftReport));
    expect(savedDraft.preDraftReport?.choices).toEqual(preDraftChoices);
    expect(savedDraft.classSize).toBe(report.classSize);
    expect(canonicalJson(savedDraft.order)).toBe(canonicalJson(report.draft.order));
    expect(canonicalJson(savedDraft.userOutcome)).toBe(canonicalJson(report.draft.userOutcome));
    const userPick = savedDraft.picks.find((pick) => pick.prospectId === savedDraft.userProspectId);
    expect(userPick).toBeDefined();
    if (userPick === undefined) throw new Error('Expected the controlled prospect pick');
    expect(userPick.preDraftAdjustment).toBe(
      savedDraft.preDraftReport?.teamReads.find((read) => read.franchiseId === userPick.franchiseId)
        ?.draftAdjustment,
    );
    const controlledProspect = createHoopLegacyProspect({
      build,
      seed: universe.seed,
      ordinal: 0,
      portraitId: command.portraitId,
      buildRules: { mode: 'origin-stories' },
    });
    const team = {
      franchiseId: userPick.franchiseId,
      roster: hoopLegacyLiveRosterPlayers(universe, userPick.franchiseId),
    };
    const baseScore = evaluateHoopLegacyDraftProspect({ team, prospect: controlledProspect }).score;
    const assessedScore = evaluateHoopLegacyDraftProspect({
      team,
      prospect: controlledProspect,
      preDraftReport: report.preDraftReport,
    }).score;
    expect(userPick.score).toBe(assessedScore);
    expect(assessedScore).toBe(baseScore + (userPick.preDraftAdjustment ?? 0));

    const reopened = await openHoopLegacyCareer({ universeId: command.universeId }, { repository });
    expect(reopened?.draft).toEqual(savedDraft);
    const replayed = await startHoopLegacyCareer(command, { repository });
    expect(replayed.kind).toBe('replayed');
    if (replayed.kind === 'stale') throw new Error('Expected the saved career replay');
    expect(canonicalJson(replayed.draft)).toBe(canonicalJson(savedDraft));
    expect(repository.careerCommands.get(command.commandId)?.command).toMatchObject({
      setup,
      preDraftChoices,
    });
  });

  it('keeps existing Rise callers on the same stored defaults when a command is retried', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    await createUniverse(repository, 'entry-default-rise', 'standard');
    const command = {
      universeId: 'entry-default-rise',
      expectedRevision: 0,
      commandId: 'entry-default-rise-start',
      build: hoopLegacyStandardPresetBuild({ displayName: 'Default Rise Rookie' }),
      startedAtIso: STARTED_AT,
    };
    const started = await startHoopLegacyCareer(command, { repository });
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed career');
    const stored = repository.careerCommands.get(command.commandId);
    if (stored === undefined || stored.kind !== 'start-career') {
      throw new Error('Expected a stored start-career command');
    }
    const storedCommand = hoopLegacyStartCareerCommandSchema.parse(stored.command);
    const { setup: _setup, preDraftChoices: _choices, ...legacyCommand } = storedCommand;
    void _setup;
    void _choices;
    repository.careerCommands.set(command.commandId, { ...stored, command: legacyCommand });

    const replayed = await startHoopLegacyCareer(command, { repository });
    expect(replayed.kind).toBe('replayed');
    if (replayed.kind === 'stale') throw new Error('Expected the stored career replay');
    expect(replayed.draft?.setup?.mode).toBe('rise');
    expect(replayed.draft?.preDraftReport?.choices).toEqual(HOOP_LEGACY_DEFAULT_PRE_DRAFT_CHOICES);
  });

  it('stores the Rise agent priority and showcase evidence across a draft reload', async () => {
    const repository = new MemoryHoopLegacySeasonRepository();
    const universe = await createUniverse(repository, 'entry-rise-pre-draft', 'standard');
    const build = hoopLegacyStandardPresetBuild({
      displayName: 'Pre-Draft Rise Rookie',
      rise: { background: 'college', age: 19 },
    });
    const earlyChoices = {
      workoutFocus: 'shooting' as const,
      interviewRole: 'three-and-d' as const,
      priority: 'early-minutes' as const,
      showcase: { choiceId: 'space-the-floor' as const },
    };
    const contentionChoices = {
      ...earlyChoices,
      priority: 'contention' as const,
    };
    const report = reportHoopLegacyDraftClass({
      universe,
      build,
      setup: { mode: 'rise' },
      preDraftChoices: earlyChoices,
    });
    const contention = reportHoopLegacyDraftClass({
      universe,
      build,
      setup: { mode: 'rise' },
      preDraftChoices: contentionChoices,
    });

    expect(report.preDraftReport.agentPriority?.id).toBe('early-minutes');
    expect(report.preDraftReport.showcase?.choiceId).toBe('space-the-floor');
    expect(report.preDraftReport.showcase?.skipped).toBe(false);
    expect(report.scouting.preDraft?.agentPriority.id).toBe('early-minutes');
    expect(report.scouting.preDraft?.showcase.evidence).toEqual([
      ...(report.preDraftReport.showcase?.evidence ?? []),
    ]);
    expect(contention.preDraftReport.agentPriority?.id).toBe('contention');
    const earlyCloseLooks = report.preDraftReport.teamReads
      .filter((read) => read.closeLook === true)
      .map((read) => read.franchiseId);
    const contentionCloseLooks = contention.preDraftReport.teamReads
      .filter((read) => read.closeLook === true)
      .map((read) => read.franchiseId);
    expect(earlyCloseLooks).not.toEqual(contentionCloseLooks);

    const command = {
      universeId: 'entry-rise-pre-draft',
      expectedRevision: 0,
      commandId: 'entry-rise-pre-draft-start',
      build,
      setup: { mode: 'rise' as const },
      preDraftChoices: earlyChoices,
      startedAtIso: STARTED_AT,
    };
    const started = await startHoopLegacyCareer(command, { repository });
    expect(started.kind).toBe('committed');
    if (started.kind === 'stale') throw new Error('Expected a committed Rise career');
    const savedDraft = started.draft;
    if (savedDraft === null) throw new Error('Expected saved draft facts');
    expect(savedDraft.preDraftReport?.agentPriority?.id).toBe('early-minutes');
    expect(savedDraft.preDraftReport?.showcase?.choiceId).toBe('space-the-floor');
    expect(savedDraft.preDraftReport?.choices).toEqual(earlyChoices);
    expect(savedDraft.scouting.preDraft?.showcase.choiceId).toBe('space-the-floor');
    expect(canonicalJson(savedDraft.preDraftReport)).toBe(canonicalJson(report.preDraftReport));

    const reopened = await openHoopLegacyCareer({ universeId: command.universeId }, { repository });
    expect(canonicalJson(reopened?.draft)).toBe(canonicalJson(savedDraft));
    expect(reopened?.draft?.scouting.preDraft?.showcase.evidence).toEqual([
      ...(report.preDraftReport.showcase?.evidence ?? []),
    ]);
  });
});
