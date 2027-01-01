import { describe, expect, it } from 'bun:test';
import {
  STAR_PATIENCE_CONTENT_MIN,
  STAR_PATIENCE_EXTENSION_REFUSAL_MIN,
  STAR_PATIENCE_INITIAL,
  STAR_PATIENCE_RESTLESS_MIN,
  starPatienceEventSchema,
} from '@hoop-rush/data-contracts';
import {
  STAR_PATIENCE_BAND_LABELS,
  evaluateStarPatienceCheck,
  evaluateStarPatienceSeason,
  isExtensionRefused,
  patienceBandFor,
} from './index.ts';
import type { ProjectedRole } from './motivation.ts';

const STAR_ROLE: ProjectedRole = { rotationRank: 1, projectedMinutes: 35, usageRate: 0.3 };

const FOURTH_OPTION: ProjectedRole = { rotationRank: 4, projectedMinutes: 24, usageRate: 0.15 };

const MAX_SALARY = 43_750_000;

function seasonInput(overrides: {
  readonly previousPatience: number;
  readonly wins?: number;
  readonly losses?: number;
  readonly playoffResult?: 'missed-playoffs' | 'first-round' | 'second-round' | 'conference-finals' | 'finals' | 'champion';
  readonly role?: ProjectedRole;
  readonly contractYearsRemaining?: number;
  readonly salaryDollars?: number;
  readonly overall?: number;
}) {
  const wins = overrides.wins ?? 28;
  return {
    seasonYear: 2026,
    player: {
      playerId: 'p-star',
      displayName: 'Test Star',
      overall: overrides.overall ?? 99,
      age: 27,
      salaryDollars: overrides.salaryDollars ?? MAX_SALARY,
      contractYearsRemaining: overrides.contractYearsRemaining ?? 3,
    },
    team: {
      teamId: 'alpha',
      teamName: 'Alpha',
      wins,
      losses: overrides.losses ?? 82 - wins,
      playoffResult: overrides.playoffResult ?? ('missed-playoffs' as const),
    },
    role: overrides.role ?? STAR_ROLE,
    previousPatience: overrides.previousPatience,
  };
}

describe('star patience thresholds', () => {
  it('maps every band boundary deterministically', () => {
    expect(patienceBandFor(100)).toBe('content');
    expect(patienceBandFor(STAR_PATIENCE_CONTENT_MIN)).toBe('content');
    expect(patienceBandFor(STAR_PATIENCE_CONTENT_MIN - 1)).toBe('restless');
    expect(patienceBandFor(STAR_PATIENCE_RESTLESS_MIN)).toBe('restless');
    expect(patienceBandFor(STAR_PATIENCE_RESTLESS_MIN - 1)).toBe('extension-refusal');
    expect(patienceBandFor(STAR_PATIENCE_EXTENSION_REFUSAL_MIN)).toBe('extension-refusal');
    expect(patienceBandFor(STAR_PATIENCE_EXTENSION_REFUSAL_MIN - 1)).toBe('trade-demand');
    expect(patienceBandFor(0)).toBe('trade-demand');
    expect(isExtensionRefused(44)).toBe(true);
    expect(isExtensionRefused(45)).toBe(false);
    expect(isExtensionRefused(24)).toBe(true);
    expect(STAR_PATIENCE_BAND_LABELS['trade-demand']).toBe('Formal Trade Demand');
  });

  it('emits a leak-rumor event with structured facts when crossing into Restless', () => {
    const evaluation = evaluateStarPatienceSeason(seasonInput({ previousPatience: 70 }));
    expect(evaluation.previousPatience).toBe(70);
    expect(evaluation.patience).toBe(50);
    expect(evaluation.previousBand).toBe('content');
    expect(evaluation.band).toBe('restless');
    expect(evaluation.breakdown.winDelta).toBe(-14.3);
    expect(evaluation.breakdown.playoffDelta).toBe(-9);
    expect(evaluation.breakdown.roleDelta).toBe(0);
    expect(evaluation.breakdown.contractDelta).toBe(3);
    expect(evaluation.events).toHaveLength(1);
    const event = evaluation.events[0];
    expect(event?.kind).toBe('leak-rumor');
    expect(event?.band).toBe('restless');
    expect(event?.previousBand).toBe('content');
    expect(event?.facts.wins).toBe(28);
    expect(event?.facts.losses).toBe(54);
    expect(event?.facts.playoffResult).toBe('missed-playoffs');
    expect(event?.facts.previousPatience).toBe(70);
    expect(event?.facts.patience).toBe(50);
    expect(event?.facts.delta).toBe(-20);
    expect(event?.summary).toContain('Leaks and rumors surface');
    expect(starPatienceEventSchema.safeParse(event).success).toBe(true);
    expect(evaluateStarPatienceSeason(seasonInput({ previousPatience: 70 })).events[0]?.eventId).toBe(event?.eventId);
  });

  it('crosses Extension Refusal then Formal Trade Demand on further losing seasons', () => {
    const extensionRefusal = evaluateStarPatienceSeason(seasonInput({ previousPatience: 50, contractYearsRemaining: 2 }));
    expect(extensionRefusal.patience).toBe(27);
    expect(extensionRefusal.band).toBe('extension-refusal');
    expect(extensionRefusal.events.map((event) => event.kind)).toEqual(['extension-refusal']);
    expect(isExtensionRefused(extensionRefusal.patience)).toBe(true);

    const tradeDemand = evaluateStarPatienceSeason(
      seasonInput({ previousPatience: extensionRefusal.patience, wins: 30, contractYearsRemaining: 1 }),
    );
    expect(tradeDemand.patience).toBe(1);
    expect(tradeDemand.band).toBe('trade-demand');
    expect(tradeDemand.events.map((event) => event.kind)).toEqual(['trade-demand']);
    expect(tradeDemand.events[0]?.summary).toContain('Formal trade demand');
    expect(tradeDemand.events[0]?.facts.contractDelta).toBe(-5);
  });

  it('accounts for role/minutes expectations and contract status', () => {
    const normal = evaluateStarPatienceSeason(seasonInput({ previousPatience: 70, wins: 41, playoffResult: 'first-round' }));
    const underused = evaluateStarPatienceSeason(
      seasonInput({ previousPatience: 70, wins: 41, playoffResult: 'first-round', role: FOURTH_OPTION }),
    );
    expect(underused.breakdown.roleDelta).toBeLessThan(-20);
    expect(underused.patience).toBeLessThan(normal.patience);

    const expiring = evaluateStarPatienceSeason(
      seasonInput({ previousPatience: 70, wins: 41, playoffResult: 'first-round', contractYearsRemaining: 1 }),
    );
    expect(expiring.breakdown.contractDelta).toBe(-5);
    expect(expiring.patience).toBeLessThan(normal.patience);

    const underpaid = evaluateStarPatienceSeason(
      seasonInput({ previousPatience: 70, wins: 41, playoffResult: 'first-round', salaryDollars: 5_000_000 }),
    );
    expect(underpaid.breakdown.contractDelta).toBeLessThan(normal.breakdown.contractDelta);
  });

  it('evaluates a one-season star patience check with structured events', () => {
    const check = evaluateStarPatienceCheck({
      seasonYear: 2026,
      player: { playerId: 'p-star', displayName: 'Test Star', overall: 99, age: 27, salaryDollars: MAX_SALARY, contractYearsRemaining: 1 },
      team: { teamId: 'alpha', teamName: 'Alpha', wins: 28, losses: 54, playoffResult: 'missed-playoffs' },
      role: STAR_ROLE,
    });
    expect(check.patience).toBe(42);
    expect(check.band).toBe('extension-refusal');
    expect(check.events.map((event) => event.kind)).toEqual(['leak-rumor', 'extension-refusal']);
    for (const event of check.events) {
      expect(String(event.playerId)).toBe('p-star');
      expect(String(event.teamId)).toBe('alpha');
      expect(typeof event.facts.patience).toBe('number');
    }
  });
});

describe('star patience seasonal loops (stress scenarios)', () => {
  interface LoopSeason {
    readonly seasonYear: number;
    readonly wins: number;
    readonly losses: number;
    readonly playoffResult: 'missed-playoffs' | 'first-round' | 'second-round' | 'conference-finals' | 'finals' | 'champion';
    readonly contractYearsRemaining: number;
    readonly extensionOffered?: boolean;
  }

  // The old timeline/stress builder was a lab-only loop over
  // evaluateStarPatienceSeason; the loop now lives in the test.
  function runSeasons(seasons: readonly LoopSeason[], initialPatience: number = STAR_PATIENCE_INITIAL) {
    let patience = initialPatience;
    const rows: { patience: number; band: string; extensionOutcome: string }[] = [];
    const events: ReturnType<typeof evaluateStarPatienceSeason>['events'][number][] = [];
    seasons.forEach((season, index) => {
      const evaluation = evaluateStarPatienceSeason({
        seasonYear: season.seasonYear,
        player: {
          playerId: 'p-star',
          displayName: 'Test Star',
          overall: 99,
          age: 27 + index,
          salaryDollars: MAX_SALARY,
          contractYearsRemaining: season.contractYearsRemaining,
        },
        team: { teamId: 'alpha', teamName: 'Alpha', wins: season.wins, losses: season.losses, playoffResult: season.playoffResult },
        role: STAR_ROLE,
        previousPatience: patience,
      });
      rows.push({
        patience: evaluation.patience,
        band: evaluation.band,
        extensionOutcome: season.extensionOffered === true ? (isExtensionRefused(evaluation.patience) ? 'refused' : 'accepted') : 'none',
      });
      events.push(...evaluation.events);
      patience = evaluation.patience;
    });
    return { rows, events, finalPatience: patience, finalBand: patienceBandFor(patience) };
  }

  const STUCK: readonly LoopSeason[] = [
    { seasonYear: 2026, wins: 28, losses: 54, playoffResult: 'missed-playoffs', contractYearsRemaining: 3 },
    { seasonYear: 2027, wins: 27, losses: 55, playoffResult: 'missed-playoffs', contractYearsRemaining: 2, extensionOffered: true },
    { seasonYear: 2028, wins: 30, losses: 52, playoffResult: 'missed-playoffs', contractYearsRemaining: 1 },
    { seasonYear: 2029, wins: 31, losses: 51, playoffResult: 'missed-playoffs', contractYearsRemaining: 1 },
  ];
  const CONTENDER: readonly LoopSeason[] = [
    { seasonYear: 2026, wins: 58, losses: 24, playoffResult: 'conference-finals', contractYearsRemaining: 3 },
    { seasonYear: 2027, wins: 58, losses: 24, playoffResult: 'finals', contractYearsRemaining: 2, extensionOffered: true },
    { seasonYear: 2028, wins: 60, losses: 22, playoffResult: 'champion', contractYearsRemaining: 4 },
    { seasonYear: 2029, wins: 62, losses: 20, playoffResult: 'champion', contractYearsRemaining: 3 },
  ];

  it('decays a 28-win superstar to extension refusal and formal trade demand', () => {
    const stuck = runSeasons(STUCK);
    expect(stuck.finalBand).toBe('trade-demand');
    expect(stuck.finalPatience).toBe(0);
    expect(stuck.events.map((event) => event.kind)).toEqual(['leak-rumor', 'extension-refusal', 'trade-demand']);
    expect(stuck.rows).toHaveLength(4);
    expect(stuck.rows[0]?.patience).toBe(50);
    expect(stuck.rows[0]?.band).toBe('restless');
    expect(stuck.rows[1]?.band).toBe('extension-refusal');
    expect(stuck.rows[1]?.extensionOutcome).toBe('refused');
    expect(stuck.rows[2]?.band).toBe('trade-demand');
    expect(stuck.rows[2]?.extensionOutcome).toBe('none');
    expect(stuck.rows[3]?.patience).toBe(0);
    expect(stuck.events.every((event) => starPatienceEventSchema.safeParse(event).success)).toBe(true);
  });

  it('keeps a 58-win contender superstar Content with an accepted extension', () => {
    const contender = runSeasons(CONTENDER);
    expect(contender.finalBand).toBe('content');
    expect(contender.finalPatience).toBe(100);
    expect(contender.events).toEqual([]);
    expect(contender.rows[0]?.patience).toBe(98);
    expect(contender.rows[1]?.extensionOutcome).toBe('accepted');
    expect(contender.rows[3]?.patience).toBe(100);
  });

  it('is deterministic across repeated seasonal loops', () => {
    expect(runSeasons(STUCK)).toEqual(runSeasons(STUCK));
    expect(runSeasons(CONTENDER)).toEqual(runSeasons(CONTENDER));
  });

  it('flags extension refusal only once patience is low', () => {
    const high = runSeasons(
      [{ seasonYear: 2026, wins: 45, losses: 37, playoffResult: 'first-round', contractYearsRemaining: 3, extensionOffered: true }],
      48,
    );
    expect(high.rows[0]?.extensionOutcome).toBe('accepted');
    const low = runSeasons(
      [{ seasonYear: 2026, wins: 25, losses: 57, playoffResult: 'missed-playoffs', contractYearsRemaining: 1, extensionOffered: true }],
      44,
    );
    expect(low.rows[0]?.extensionOutcome).toBe('refused');
  });
});
