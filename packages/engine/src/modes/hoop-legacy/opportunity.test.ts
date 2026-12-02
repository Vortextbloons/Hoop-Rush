import { describe, expect, it } from 'bun:test';
import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import { fullCourtTestRoster } from '../full-court/game-test-support.ts';
import {
  hoopLegacyAuditionEvidenceOf,
  hoopLegacyAuditionMaxExtensions,
  hoopLegacyAuditionRoleAfter,
  hoopLegacyAuditionTrialRole,
  hoopLegacyRookieOpportunity,
  type HoopLegacyAuditionLine,
} from './opportunity.ts';

function controlledOf(roster: readonly SimulationPlayer[]): SimulationPlayer {
  const player = roster[0];
  if (player === undefined) throw new Error('test roster is empty');
  return player;
}

function thinRoster(): SimulationPlayer[] {
  return fullCourtTestRoster('thin', 12, (index) => ({
    rating: index === 0 ? 70 : 62,
    minutesPerGame: index === 0 ? 24 : 12,
  }));
}

function crowdedRoster(): SimulationPlayer[] {
  return fullCourtTestRoster('crowded', 12, (index) => ({
    rating: index === 0 ? 70 : 76,
    minutesPerGame: index === 0 ? 24 : 30,
  }));
}

describe('hoop legacy rookie opportunity', () => {
  it('projects a pick-25 guard into an open job but not a crowded one', () => {
    const thin = thinRoster();
    const thinOpportunity = hoopLegacyRookieOpportunity({
      controlledPlayerId: controlledOf(thin).playerId,
      pick: 25,
      round: 1,
      readiness: 70,
      roster: thin,
    });
    expect(thinOpportunity.role).toEqual({ assignment: 'rotation', minutesPerGame: 24 });
    expect(thinOpportunity.outlook.opening).toBe('thin-depth');
    expect(thinOpportunity.outlook.projectedMinutesLow).toBe(22);
    expect(thinOpportunity.outlook.projectedMinutesHigh).toBe(26);

    const crowded = crowdedRoster();
    const crowdedOpportunity = hoopLegacyRookieOpportunity({
      controlledPlayerId: controlledOf(crowded).playerId,
      pick: 25,
      round: 1,
      readiness: 70,
      roster: crowded,
    });
    expect(crowdedOpportunity.role).toEqual({ assignment: 'bench', minutesPerGame: 7 });
    expect(crowdedOpportunity.outlook.opening).toBe('crowded');
    expect(crowdedOpportunity.outlook.ahead.length).toBeGreaterThan(1);
    expect(crowdedOpportunity.investment).toEqual(thinOpportunity.investment);
  });

  it('gives an earlier pick more security, runway, and early minutes at the same depth', () => {
    const roster = thinRoster();
    const lotto = hoopLegacyRookieOpportunity({
      controlledPlayerId: controlledOf(roster).playerId,
      pick: 5,
      round: 1,
      readiness: 70,
      roster,
    });
    const lateFirst = hoopLegacyRookieOpportunity({
      controlledPlayerId: controlledOf(roster).playerId,
      pick: 25,
      round: 1,
      readiness: 70,
      roster,
    });
    expect(lotto.role.minutesPerGame).toBeGreaterThan(lateFirst.role.minutesPerGame);
    expect(lotto.investment.contractSecurity).toBe('guaranteed');
    expect(lateFirst.investment.contractSecurity).toBe('partial');
    expect(lotto.investment.evaluationRunwayGames).toBeGreaterThan(
      lateFirst.investment.evaluationRunwayGames,
    );
    expect(lotto.investment.developmentPriority).toBeGreaterThan(
      lateFirst.investment.developmentPriority,
    );
    expect(hoopLegacyAuditionMaxExtensions(lotto.investment)).toBeGreaterThan(
      hoopLegacyAuditionMaxExtensions(lateFirst.investment),
    );
  });

  it('keeps the undrafted baseline below a drafted pick on the same roster', () => {
    const roster = thinRoster();
    const undrafted = hoopLegacyRookieOpportunity({
      controlledPlayerId: controlledOf(roster).playerId,
      pick: null,
      round: null,
      contractKind: 'training-camp',
      readiness: 58,
      roster,
    });
    expect(undrafted.investment.tier).toBe('undrafted');
    expect(undrafted.investment.contractSecurity).toBe('camp');
    expect(undrafted.investment.evaluationRunwayGames).toBeLessThan(16);
    expect(undrafted.role.minutesPerGame).toBeLessThan(16);
  });

  it('raises the trial workload and applies expand, extend, and end outcomes', () => {
    const baseline = { assignment: 'bench' as const, minutesPerGame: 10 };
    const trial = hoopLegacyAuditionTrialRole(baseline);
    expect(trial.minutesPerGame).toBe(14);
    expect(
      hoopLegacyAuditionRoleAfter({ decision: 'expand', trialRole: trial, baselineRole: baseline })
        .minutesPerGame,
    ).toBe(18);
    expect(
      hoopLegacyAuditionRoleAfter({ decision: 'extend', trialRole: trial, baselineRole: baseline }),
    ).toEqual(trial);
    expect(
      hoopLegacyAuditionRoleAfter({ decision: 'end', trialRole: trial, baselineRole: baseline }),
    ).toEqual(baseline);
  });
});

function line(overrides: Partial<HoopLegacyAuditionLine> = {}): HoopLegacyAuditionLine {
  return {
    playerId: 'p-audition',
    seconds: 24 * 60,
    points: 12,
    rebounds: 4,
    assists: 4,
    steals: 1,
    blocks: 0,
    turnovers: 2,
    tpm: 1,
    tpa: 4,
    ...overrides,
  };
}

describe('hoop legacy audition evidence', () => {
  const criteria = ['ball-security', 'shot-creation'] as const;

  it('does not recommend a decision before the review game count', () => {
    const evidence = hoopLegacyAuditionEvidenceOf({
      athleteLines: [line(), line()],
      competitorLines: {},
      criteria: [...criteria],
      reviewAfterGames: 3,
      extensionsUsed: 0,
      maxExtensions: 1,
      evaluationRunwayGames: 16,
      opportunityOpened: false,
    });
    expect(evidence.recommendation).toBeNull();
    expect(evidence.allowedDecisions).toEqual([]);
    expect(evidence.reason).toContain('2 of 3');
  });

  it('expands a strong trial, allows an extension for a mixed one, and ends a poor one', () => {
    const competitor = [line({ seconds: 30 * 60, points: 10, assists: 2, turnovers: 4 })];
    const strong = hoopLegacyAuditionEvidenceOf({
      athleteLines: [
        line({ points: 20, assists: 6, turnovers: 1 }),
        line({ points: 18, assists: 5, turnovers: 1 }),
        line({ points: 16, assists: 7, turnovers: 2 }),
      ],
      competitorLines: { 'p-competitor': competitor },
      criteria: [...criteria],
      reviewAfterGames: 3,
      extensionsUsed: 0,
      maxExtensions: 1,
      evaluationRunwayGames: 16,
      opportunityOpened: false,
    });
    expect(strong.recommendation).toBe('expand');
    expect(strong.allowedDecisions).toContain('expand');
    expect(strong.performanceRatio).toBeGreaterThan(1);

    const strongerCompetitor = [line({ seconds: 30 * 60, points: 20, assists: 6, turnovers: 1 })];
    const mixed = hoopLegacyAuditionEvidenceOf({
      athleteLines: [
        line({ seconds: 26 * 60, points: 14, assists: 5, turnovers: 2 }),
        line({ seconds: 26 * 60, points: 13, assists: 4, turnovers: 2 }),
        line({ seconds: 26 * 60, points: 15, assists: 5, turnovers: 3 }),
      ],
      competitorLines: { 'p-competitor': strongerCompetitor },
      criteria: [...criteria],
      reviewAfterGames: 3,
      extensionsUsed: 0,
      maxExtensions: 1,
      evaluationRunwayGames: 16,
      opportunityOpened: false,
    });
    expect(mixed.allowedDecisions).toContain('extend');
    expect(mixed.allowedDecisions).not.toContain('expand');
    expect(mixed.recommendation).toBe('extend');

    const poor = hoopLegacyAuditionEvidenceOf({
      athleteLines: [
        line({ points: 2, assists: 0, turnovers: 6 }),
        line({ points: 3, assists: 1, turnovers: 5 }),
        line({ points: 1, assists: 0, turnovers: 6 }),
      ],
      competitorLines: { 'p-competitor': [line({ seconds: 32 * 60, points: 18, assists: 6 })] },
      criteria: [...criteria],
      reviewAfterGames: 3,
      extensionsUsed: 1,
      maxExtensions: 1,
      evaluationRunwayGames: 16,
      opportunityOpened: false,
    });
    expect(poor.allowedDecisions).toEqual(['end']);
    expect(poor.recommendation).toBe('end');
  });

  it('expands a below-threshold trial when a competitor is injured', () => {
    const evidence = hoopLegacyAuditionEvidenceOf({
      athleteLines: [
        line({ points: 8, assists: 3, turnovers: 3 }),
        line({ points: 9, assists: 4, turnovers: 3 }),
        line({ points: 7, assists: 3, turnovers: 4 }),
      ],
      competitorLines: {
        'p-competitor': [line({ seconds: 30 * 60, points: 18, assists: 6, turnovers: 1 })],
      },
      criteria: [...criteria],
      reviewAfterGames: 3,
      extensionsUsed: 1,
      maxExtensions: 1,
      evaluationRunwayGames: 16,
      opportunityOpened: true,
    });
    expect(evidence.allowedDecisions).toContain('expand');
  });
});
