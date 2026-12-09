import { describe, expect, it } from 'bun:test';
import {
  REQUIRED_RATING_KEYS,
  playerIdSchema,
  seedSchema,
  type SimulationRatings,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, seedFromString } from '@hoop-rush/test-fixtures';
import {
  evaluateHoopLegacyDraftProspect,
  runHoopLegacyDraft,
  type HoopLegacyDraftTeam,
} from './draft.ts';
import {
  HOOP_LEGACY_PRE_DRAFT_RULES_VERSION,
  assessHoopLegacyPreDraft,
  hoopLegacyInterviewOptionFor,
  hoopLegacyInterviewOptionsFor,
  hoopLegacyShowcaseDefaultFor,
  hoopLegacyShowcaseOptionsFor,
  type HoopLegacyPreDraftInput,
} from './pre-draft.ts';
import {
  createHoopLegacyProspect,
  hoopLegacyStandardPresetBuild,
  type HoopLegacyProspect,
} from './prospect.ts';
import {
  HOOP_LEGACY_RISE_BACKGROUNDS,
  HOOP_LEGACY_RISE_BACKGROUND_RULES,
  hoopLegacyRiseBackgroundProfile,
} from './prospect-profile.ts';
import { estimateHoopLegacyDraftRange } from './scouting.ts';

const SEED = seedSchema.parse(seedFromString('hoop-legacy-pre-draft'));

function prospect(id = 'p-pre-draft'): HoopLegacyProspect {
  return createHoopLegacyProspect({
    build: hoopLegacyStandardPresetBuild({ playerId: playerIdSchema.parse(id) }),
    seed: SEED,
  });
}

function team(
  franchiseId: string,
  roster: HoopLegacyDraftTeam['roster'] = [],
): HoopLegacyDraftTeam {
  return { franchiseId, roster };
}

function creatorRoster(franchiseId: string): HoopLegacyDraftTeam['roster'] {
  return Array.from({ length: 3 }, (_, index) =>
    buildSimulationPlayer({
      playerId: playerIdSchema.parse(`${franchiseId}-creator-${String(index)}`),
      displayName: `${franchiseId} Creator ${String(index)}`,
      positions: ['PG'],
      ratings: Object.fromEntries(
        REQUIRED_RATING_KEYS.map((field) => [field, 85]),
      ) as SimulationRatings,
    }),
  );
}

function assessmentInput(
  player: HoopLegacyProspect,
  overrides: Partial<Omit<HoopLegacyPreDraftInput, 'prospect'>> = {},
): HoopLegacyPreDraftInput {
  return {
    seed: SEED,
    prospect: player,
    teams: [team('open'), team('guard-heavy', creatorRoster('guard-heavy'))],
    workoutFocus: 'playmaking',
    interviewRole: 'primary-creator',
    ...overrides,
  };
}

describe('Hoop Legacy pre-draft assessment', () => {
  it('returns the same persisted assessment for the same seed, build, and choices', () => {
    const player = prospect();
    const beforeRatings = { ...player.player.ratings };
    const first = assessHoopLegacyPreDraft(assessmentInput(player));
    const second = assessHoopLegacyPreDraft(assessmentInput(player));

    expect(first).toEqual(second);
    expect(first.rulesVersion).toBe(HOOP_LEGACY_PRE_DRAFT_RULES_VERSION);
    expect(first.assessmentSeed).toBe(SEED);
    expect(first.prospectSeed).toBe(player.seed);
    expect(first.prospectId).toBe(player.prospectId);
    expect(first.workout.evidence[0]?.value).toBe(player.player.ratings.ballHandling);
    expect(player.player.ratings).toEqual(beforeRatings);
    expect(first).not.toHaveProperty('truePotentialOverall');
    expect(first).not.toHaveProperty('potential');
    expect(
      first.teamReads.every((read) => read.draftAdjustment >= -2 && read.draftAdjustment <= 2),
    ).toBe(true);
    expect(first.teamReads.every((read) => read.roleNeed >= 0 && read.roleNeed <= 40)).toBe(true);
    expect(first.teamReads.every((read) => read.roleFit >= 0 && read.roleFit <= 100)).toBe(true);
    expect(first.scoutingAdjustment).toBeGreaterThanOrEqual(-2);
    expect(first.scoutingAdjustment).toBeLessThanOrEqual(2);
  });

  it('reads effective skills and position against different team needs', () => {
    const player = prospect();
    const report = assessHoopLegacyPreDraft(assessmentInput(player));
    const openRead = report.teamReads.find((read) => read.franchiseId === 'open');
    const guardHeavyRead = report.teamReads.find((read) => read.franchiseId === 'guard-heavy');

    expect(report.interview.roleFit).toBeGreaterThan(70);
    expect(report.interview.evidence.some((entry) => entry.field === 'passing')).toBe(true);
    expect(openRead).toBeDefined();
    expect(guardHeavyRead).toBeDefined();
    expect(openRead?.roleNeed).toBeGreaterThan(guardHeavyRead?.roleNeed ?? 0);
    expect(openRead?.draftAdjustment).toBeGreaterThanOrEqual(guardHeavyRead?.draftAdjustment ?? 0);
  });

  it('uses body-adjusted effective ratings as workout evidence', () => {
    const purchasedBuild = hoopLegacyStandardPresetBuild();
    const heavyGuardBuild = hoopLegacyStandardPresetBuild({
      positions: ['PG'],
      heightInches: 84,
      weightLbs: 300,
      ratings: { ...purchasedBuild.ratings, speed: 88 },
    });
    const heavyGuard = createHoopLegacyProspect({ build: heavyGuardBuild, seed: SEED });
    const report = assessHoopLegacyPreDraft(
      assessmentInput(heavyGuard, { workoutFocus: 'athleticism' }),
    );

    expect(heavyGuard.player.ratings.speed).toBeLessThan(heavyGuardBuild.ratings.speed);
    expect(report.workout.evidence.find((entry) => entry.field === 'speed')?.value).toBe(
      heavyGuard.player.ratings.speed,
    );
  });

  it('records different reads for different workout and interview choices', () => {
    const player = prospect();
    const creatorRead = assessHoopLegacyPreDraft(assessmentInput(player));
    const shooterRead = assessHoopLegacyPreDraft(
      assessmentInput(player, {
        workoutFocus: 'shooting',
        interviewRole: 'three-and-d',
      }),
    );

    expect(shooterRead.choices).not.toEqual(creatorRead.choices);
    expect(shooterRead.workout.evidence).not.toEqual(creatorRead.workout.evidence);
    expect(shooterRead.interview.evidence).not.toEqual(creatorRead.interview.evidence);
    // The interview choice alone re-reads every club's need/fit for that role.
    expect(shooterRead.teamReads).not.toEqual(creatorRead.teamReads);
    const creatorOpen = creatorRead.teamReads.find((read) => read.franchiseId === 'open');
    const shooterOpen = shooterRead.teamReads.find((read) => read.franchiseId === 'open');
    expect(creatorOpen).toBeDefined();
    expect(shooterOpen).toBeDefined();
    expect(shooterOpen?.roleFit).not.toBe(creatorOpen?.roleFit);
  });

  it('shortlists interviews by primary position and real creation skill', () => {
    const ratings = (overrides: Partial<SimulationRatings>): SimulationRatings => ({
      ...(Object.fromEntries(
        REQUIRED_RATING_KEYS.map((field) => [field, 55]),
      ) as SimulationRatings),
      ...overrides,
    });
    const idsOf = (
      positions: readonly ('PG' | 'SG' | 'SF' | 'PF' | 'C')[],
      values: SimulationRatings,
    ) => hoopLegacyInterviewOptionsFor(positions, values).map((option) => option.id);

    // A credible lead creator is pitched the starting-possessions load first.
    const leadGuard = ratings({ ballHandling: 85, passing: 82, offensiveIq: 80 });
    expect(idsOf(['PG'], leadGuard)[0]).toBe('primary-creator');
    expect(hoopLegacyInterviewOptionFor('primary-creator', ['PG'], leadGuard).prompt).toContain(
      'run an offense',
    );

    // An off-ball specialist guard is steered away from the lead-creator load.
    const offBallGuard = ratings({
      ballHandling: 52,
      passing: 54,
      offensiveIq: 58,
      threePoint: 86,
      perimeterDefense: 82,
      steal: 75,
    });
    expect(idsOf(['SG'], offBallGuard)).not.toContain('primary-creator');
    expect(idsOf(['SG'], offBallGuard)[0]).toBe('three-and-d');
    expect(hoopLegacyInterviewOptionFor('primary-creator', ['SG'], offBallGuard).note).toContain(
      'second-unit',
    );

    // Wings and bigs get their own basketball shortlists.
    for (const role of ['scoring-wing', 'three-and-d', 'connector'] as const) {
      expect(idsOf(['SF'], ratings({}))).toContain(role);
    }
    expect(idsOf(['SF'], ratings({}))).not.toContain('defensive-anchor');
    for (const role of ['defensive-anchor', 'stretch-big', 'connector'] as const) {
      expect(idsOf(['PF'], ratings({}))).toContain(role);
    }
    expect(idsOf(['C'], ratings({}))).toEqual(['defensive-anchor', 'stretch-big']);
    expect(idsOf(['C'], ratings({}))).not.toContain('primary-creator');

    // The chosen primary wins on a multirole pick: the same off-ball guard
    // pitches wing roles as a SG but guard roles as a PG.
    expect(idsOf(['SG', 'PG'], offBallGuard)).toContain('scoring-wing');
    expect(idsOf(['PG', 'SG'], offBallGuard)).not.toContain('scoring-wing');
    expect(idsOf(['PG', 'SG'], offBallGuard)).toContain('three-and-d');
  });

  it('moves the draft estimate modestly and keeps the original estimate when omitted', () => {
    const player = prospect();
    const report = assessHoopLegacyPreDraft(assessmentInput(player, { teams: [team('open')] }));
    const baseline = estimateHoopLegacyDraftRange(player);
    const informed = estimateHoopLegacyDraftRange(player, { preDraftReport: report });
    const estimateMove = Math.max(
      Math.abs(informed.lowPick - baseline.lowPick),
      Math.abs(informed.highPick - baseline.highPick),
    );

    expect(report.scoutingAdjustment).not.toBe(0);
    expect(estimateMove).toBeGreaterThan(0);
    expect(estimateMove).toBeLessThanOrEqual(2);
    expect(estimateHoopLegacyDraftRange(player)).toEqual(baseline);
    expect(informed.lowPick).toBeGreaterThanOrEqual(1);
    expect(informed.highPick).toBeLessThanOrEqual(60);
  });

  it('adds only the stored team read to that prospect’s draft score', () => {
    const player = prospect();
    const open = team('open');
    const report = assessHoopLegacyPreDraft(assessmentInput(player, { teams: [open] }));
    const baseline = evaluateHoopLegacyDraftProspect({ team: open, prospect: player });
    const informed = evaluateHoopLegacyDraftProspect({
      team: open,
      prospect: player,
      preDraftReport: report,
    });
    const other = prospect('p-other');
    const otherWithReport = evaluateHoopLegacyDraftProspect({
      team: open,
      prospect: other,
      preDraftReport: report,
    });

    expect(informed.readiness).toBe(baseline.readiness);
    expect(informed.upside).toBe(baseline.upside);
    expect(informed.teamFit).toBe(baseline.teamFit);
    expect(informed.preDraftAdjustment).toBeGreaterThanOrEqual(-2);
    expect(informed.preDraftAdjustment).toBeLessThanOrEqual(2);
    expect(informed.score).toBe(baseline.score + (informed.preDraftAdjustment ?? 0));
    expect(otherWithReport).toEqual(
      evaluateHoopLegacyDraftProspect({ team: open, prospect: other }),
    );
    expect(baseline).not.toHaveProperty('preDraftAdjustment');
  });

  it('threads the optional report through the draft board without changing the prospect', () => {
    const player = prospect();
    const open = team('open');
    const rawProspect = createHoopLegacyProspect({
      build: hoopLegacyStandardPresetBuild({
        playerId: playerIdSchema.parse('p-raw-draft-board'),
        ratings: Object.fromEntries(
          REQUIRED_RATING_KEYS.map((field) => [field, 40]),
        ) as SimulationRatings,
      }),
      seed: SEED,
    });
    const report = assessHoopLegacyPreDraft(assessmentInput(player, { teams: [open] }));
    const input = {
      seed: SEED,
      teams: [open],
      prospects: [player, rawProspect],
      userProspectId: player.prospectId,
      rounds: 1,
    } as const;
    const baseline = runHoopLegacyDraft(input);
    const informed = runHoopLegacyDraft({ ...input, preDraftReport: report });
    const baselinePick = baseline.picks.find((pick) => pick.prospectId === player.prospectId);
    const informedPick = informed.picks.find((pick) => pick.prospectId === player.prospectId);
    const teamRead = report.teamReads.find((read) => read.franchiseId === open.franchiseId);

    expect(baselinePick).toBeDefined();
    expect(informedPick).toBeDefined();
    expect(teamRead).toBeDefined();
    if (baselinePick === undefined || informedPick === undefined || teamRead === undefined) return;
    expect(informedPick.score).toBe(baselinePick.score + teamRead.draftAdjustment);
    expect(informedPick.preDraftAdjustment).toBe(teamRead.draftAdjustment);
    expect(informed.prospects[0]?.player.ratings).toEqual(player.player.ratings);
  });

  it('rejects repeated team ids and a report from another prospect', () => {
    const player = prospect();
    expect(() =>
      assessHoopLegacyPreDraft(assessmentInput(player, { teams: [team('same'), team('same')] })),
    ).toThrow('repeat franchise');

    const report = assessHoopLegacyPreDraft(assessmentInput(player));
    expect(() =>
      estimateHoopLegacyDraftRange(prospect('p-different'), { preDraftReport: report }),
    ).toThrow('different prospect');
  });

  it('orders team fits, close looks, and evidence by the agent priority', () => {
    const player = prospect();
    const teams = [
      ...Array.from({ length: 6 }, (_, index) =>
        team(`stacked-${String(index)}`, creatorRoster(`stacked-${String(index)}`)),
      ),
      ...Array.from({ length: 6 }, (_, index) => team(`open-court-${String(index)}`, [])),
    ];
    const early = assessHoopLegacyPreDraft(
      assessmentInput(player, { teams, priority: 'early-minutes' }),
    );
    const contention = assessHoopLegacyPreDraft(
      assessmentInput(player, { teams, priority: 'contention' }),
    );

    expect(early.agentPriority?.id).toBe('early-minutes');
    expect(contention.agentPriority?.id).toBe('contention');
    expect(early.showcase?.scenarioId).toBe('college');
    expect(early.teamReads.every((read) => read.reason !== undefined)).toBe(true);

    const openRead = early.teamReads.find((read) => read.franchiseId === 'open-court-0');
    const stackedRead = early.teamReads.find((read) => read.franchiseId === 'stacked-0');
    expect(openRead?.priorityFit).toBeGreaterThan(stackedRead?.priorityFit ?? 100);

    const earlyCloseLooks = early.teamReads
      .filter((read) => read.closeLook === true)
      .map((read) => read.franchiseId);
    const contentionCloseLooks = contention.teamReads
      .filter((read) => read.closeLook === true)
      .map((read) => read.franchiseId);
    expect(earlyCloseLooks).not.toEqual(contentionCloseLooks);
    expect(earlyCloseLooks.every((id) => id.startsWith('open-court'))).toBe(true);
    expect(contentionCloseLooks.every((id) => id.startsWith('stacked'))).toBe(true);
    expect(
      contention.teamReads.find((read) => read.franchiseId === 'stacked-0')?.priorityFit ?? 0,
    ).toBeGreaterThan(
      contention.teamReads.find((read) => read.franchiseId === 'open-court-0')?.priorityFit ?? 100,
    );
    expect(contention.choices.priority).toBe('contention');
    expect(contention.choices.showcase).toEqual({ skipped: true });
    expect(contention.showcase?.choiceId).not.toBe(early.showcase?.choiceId);
    expect(contention.showcase?.evidence).not.toEqual(early.showcase?.evidence);
    expect(
      assessHoopLegacyPreDraft(assessmentInput(player, { teams, priority: 'contention' })),
    ).toEqual(contention);
  });

  it('resolves a position-relevant showcase default for every background and position', () => {
    for (const background of HOOP_LEGACY_RISE_BACKGROUNDS) {
      for (const position of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
        const age = HOOP_LEGACY_RISE_BACKGROUND_RULES[background].ageRange[1];
        const profile = hoopLegacyRiseBackgroundProfile({
          background,
          age,
          positions: [position],
        });
        const player = createHoopLegacyProspect({
          seed: SEED,
          build: hoopLegacyStandardPresetBuild({
            age,
            positions: [position],
            ratings: profile.baselineRatings,
            rise: { background, age },
          }),
        });
        const input = assessmentInput(player, {
          teams: [team('open')],
          priority: 'development-support',
        });
        const skipped = assessHoopLegacyPreDraft(input);
        const optionIds = hoopLegacyShowcaseOptionsFor([position]).map((option) => option.id);
        const defaultId = hoopLegacyShowcaseDefaultFor(
          [position],
          player.player.ratings,
          'development-support',
        );

        expect(skipped.showcase?.scenarioId).toBe(background);
        const skippedChoice = skipped.showcase?.choiceId;
        if (skippedChoice === undefined) throw new Error('Expected a showcase default');
        expect(optionIds).toContain(skippedChoice);
        expect(skippedChoice).toBe(defaultId);
        expect(skipped.showcase?.skipped).toBe(true);
        expect(skipped.showcase?.evidence.length).toBeGreaterThan(0);
        expect(assessHoopLegacyPreDraft(input)).toEqual(skipped);

        const chosenId = optionIds.find((id) => id !== defaultId);
        if (chosenId === undefined) continue;
        const chosen = assessHoopLegacyPreDraft({
          ...input,
          showcase: { choiceId: chosenId },
        });
        expect(chosen.showcase?.skipped).toBe(false);
        expect(chosen.showcase?.choiceId).toBe(chosenId);
        expect(chosen.choices.showcase).toEqual({ choiceId: chosenId });
        expect(chosen.showcase?.evidence).not.toEqual(skipped.showcase?.evidence);
      }
    }
  });
});
