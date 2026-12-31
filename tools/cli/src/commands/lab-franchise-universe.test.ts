import { describe, expect, test } from 'bun:test';
import { UsageError } from '../args.ts';
import {
  buildInitialHotSeatLeague,
  labHotSeat,
  labHotSeatPayloadSchema,
  resolveHotSeatSeed,
  runHotSeatLab,
} from './lab-franchise-universe.ts';

describe('lab hot seat', () => {
  test('completes a deterministic four-year smoke run with receipts and locks', () => {
    const report = labHotSeat({ seed: '7', years: '4', teams: '6' });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labHotSeatPayloadSchema.parse(report.payload);
    expect(payload.scenario).toBeNull();
    expect(payload.variant).toBe('hot-seat');
    expect(payload.persistedMorale).toBe(true);
    expect(payload.livingAi).not.toBeNull();
    expect(payload.livingAi?.plans.length).toBeGreaterThan(0);
    expect(payload.livingAi?.plans.some((plan) => plan.teamId === payload.userTeamId)).toBe(false);
    expect(payload.engineVersion.length).toBeGreaterThan(0);
    expect(payload.dataVersion.length).toBeGreaterThan(0);
    expect(payload.years).toBe(4);
    expect(payload.teamCount).toBe(6);
    expect(payload.status).toBe('completed');
    expect(payload.seasonsCompleted).toBe(4);
    expect(payload.history).toHaveLength(4);
    expect(payload.header.clockYears).toBe(4);
    expect(payload.header.tradeDeadlineSlot).toBe(52);
    expect(payload.header.ownerMandate.label.length).toBeGreaterThan(0);
    expect(payload.commandCount).toBeGreaterThan(40);
    expect(payload.tradesExecuted).toBeGreaterThanOrEqual(1);
    expect(payload.draftPicksLogged).toBeGreaterThanOrEqual(8);
    expect(payload.champions).toHaveLength(4);
    const receiptLabels = payload.reportCard.receipts.map((receipt) => receipt.label);
    expect(receiptLabels).toContain('Best Draft Steal');
    expect(receiptLabels).toContain('Biggest Fleece');
    expect(['Mandate Met', 'Mandate Missed']).toContain(
      payload.reportCard.receipts[0]?.label ?? '',
    );
    expect(payload.gmLedger.some((entry) => entry.kind === 'trade')).toBe(true);
    expect(payload.gmLedger.some((entry) => entry.kind === 'draft-pick')).toBe(true);
    const text = report.details.join('\n');
    expect(text).toContain('Hot Seat');
    expect(text).toContain('Report card:');
    expect(text).toContain('Owner mandate:');
    expect(text).toContain('Receipts:');
    expect(text).toContain('Diagnostics:');
    expect(payload.diagnostics.schemaVersion).toBe(1);
    expect(payload.diagnostics.userTeamId).toBe(payload.userTeamId);
    expect(payload.diagnostics.seasons).toHaveLength(8);
    expect(payload.diagnostics.summary.seasonStartCount).toBe(4);
    expect(payload.diagnostics.summary.seasonEndCount).toBe(4);
    expect(payload.diagnostics.timeline).toHaveLength(4);
    expect(payload.diagnostics.timeline[3]?.cumulativeWins).toBeGreaterThan(0);
    expect(payload.diagnostics.summary.grade).toBe(payload.reportCard.grade);
    expect(payload.diagnostics.summary.mandateMet).toBe(payload.reportCard.mandateMet);
    for (const season of payload.diagnostics.seasons) {
      expect(season.teams).toHaveLength(payload.teamCount);
      expect(season.userTeam.teamId).toBe(payload.userTeamId);
      expect(season.ovr.mean).toBeGreaterThan(40);
      expect(season.payroll.leagueTotalDollars).toBeGreaterThan(0);
    }
  }, 60_000);

  test('builds the synthetic league on the era profile for its season year', () => {
    const built = buildInitialHotSeatLeague({
      seed: resolveHotSeatSeed('7'),
      teamCount: 6,
      years: 4,
    });
    expect(built.eraId).toBe('2020s');
    expect(built.state.seasonYear).toBeGreaterThanOrEqual(2020);
  });

  test('runner completes from a supplied initial state without mutating it', () => {
    const { state: initialState } = buildInitialHotSeatLeague({
      seed: resolveHotSeatSeed('7'),
      teamCount: 6,
      years: 4,
    });
    const before = structuredClone(initialState);
    const run = runHotSeatLab(initialState);
    expect(initialState).toEqual(before);
    expect(run.state.status).toBe('completed');
    expect(run.state.history).toHaveLength(4);
    expect(run.commandCount).toBeGreaterThan(40);
    expect(run.diagnostics.seasons).toHaveLength(8);
    expect(run.diagnostics.summary.captureCount).toBe(8);
    expect(run.diagnostics.timeline).toHaveLength(4);
    expect(run.diagnostics.summary.tradesTotal).toBeGreaterThanOrEqual(1);
  }, 60_000);

  test('rejects clocks outside the 4-to-5-year window and odd league sizes', () => {
    expect(() => labHotSeat({ years: '3', teams: '6' })).toThrow(UsageError);
    expect(() => labHotSeat({ years: '4', teams: '5' })).toThrow(UsageError);
    expect(() => labHotSeat({ years: '4', teams: '32' })).toThrow(UsageError);
    expect(() => labHotSeat({ variant: 'historical', teams: '6', seed: '7' })).toThrow(UsageError);
    expect(() => labHotSeat({ variant: 'nonsense', teams: '6', seed: '7' })).toThrow(UsageError);
    expect(() => labHotSeat({ scenario: 'okc-2012', variant: 'franchise', seed: '7' })).toThrow(
      UsageError,
    );
  });

  test('franchise variant wires persisted morale and the living-AI snapshot', () => {
    const report = labHotSeat({
      seed: '7',
      teams: '6',
      years: '1',
      variant: 'franchise',
    });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labHotSeatPayloadSchema.parse(report.payload);
    expect(payload.variant).toBe('franchise');
    expect(payload.persistedMorale).toBe(true);
    expect(payload.status).toBe('active');
    expect(payload.seasonsCompleted).toBe(1);
    expect(payload.livingAi).not.toBeNull();
    expect(payload.livingAi?.plans.length).toBeGreaterThan(0);
    expect(payload.livingAi?.plans.some((plan) => plan.teamId === payload.userTeamId)).toBe(false);
    const text = report.details.join('\n');
    expect(text).toContain('variant franchise');
    expect(text).toContain('persisted morale on');
    expect(text).toContain('Living AI snapshot:');
  }, 120_000);
});
