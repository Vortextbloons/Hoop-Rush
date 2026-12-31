import { describe, expect, test } from 'bun:test';
import { hotSeatStateSchema, normalizeFranchiseLabConfig } from '@hoop-rush/data-contracts';
import { createEngineContext, runFranchiseLab } from '@hoop-rush/engine';
import { UsageError } from '../args.ts';
import { resolveEraProfile } from './data-loader.ts';
import { labFranchise, labFranchisePayloadSchema } from './lab-franchise.ts';
import { buildInitialHotSeatLeague, resolveHotSeatSeed, runHotSeatLab } from './lab-hot-seat.ts';

const LAB_NOW_ISO = '2026-01-01T00:00:00.000Z';

describe('lab franchise', () => {
  test('all-off reproduces the shipped Hot Seat lab baseline bit-for-bit', () => {
    const seed = resolveHotSeatSeed('7');
    const built = buildInitialHotSeatLeague({ seed, teamCount: 6, years: 4 });
    const initialState = hotSeatStateSchema.parse(built.state);
    const before = structuredClone(initialState);
    const profile = resolveEraProfile(built.packaged, undefined, built.eraId);
    const baseline = runHotSeatLab(initialState, {
      env: { nowIso: LAB_NOW_ISO, profile, context: createEngineContext() },
    });
    const allOff = runFranchiseLab({
      initialState,
      config: normalizeFranchiseLabConfig({}),
      baseEraProfile: profile,
      nowIso: LAB_NOW_ISO,
      context: createEngineContext(),
      seasons: initialState.header.clockYears,
    });
    expect(initialState).toEqual(before);
    expect(allOff.events).toEqual([]);
    expect(allOff.coaching).toBeNull();
    expect(allOff.livingAi).toBeNull();
    expect(allOff.moraleIdentity).toBeNull();
    expect(allOff.staffMarket).toBeNull();
    expect(allOff.crisisRoster).toBeNull();
    expect(allOff.eraFidelity).toBeNull();
    expect(allOff.state).toEqual(baseline.state);
    expect(allOff.seasonsCompleted).toBe(baseline.state.history.length);
  }, 120_000);

  test('runs all six opt-in systems together with inspectable payload', () => {
    const report = labFranchise({
      seed: '7',
      teams: '6',
      seasons: '1',
      all: true,
    });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labFranchisePayloadSchema.parse(report.payload);
    expect(payload.command).toBe('lab franchise');
    expect(payload.config).toEqual({
      coaching: true,
      livingAi: true,
      moraleIdentity: true,
      staffMarket: true,
      crisisRoster: true,
      eraFidelity: true,
      eraEvolution: false,
    });
    expect(payload.teamCount).toBe(6);
    expect(payload.seasonsCompleted).toBe(1);
    expect(payload.events.length).toBeGreaterThan(0);
    expect(payload.champions).toHaveLength(1);
    expect(payload.standings).toHaveLength(6);
    expect(payload.coaching).not.toBeNull();
    expect(payload.livingAi).not.toBeNull();
    expect(payload.moraleIdentity).not.toBeNull();
    expect(payload.staffMarket).not.toBeNull();
    expect(payload.crisisRoster).not.toBeNull();
    expect(payload.eraFidelity).not.toBeNull();
    expect((payload.eraFidelity as { profileVersion: string }).profileVersion).toContain('2020s');
    expect(payload.comparison).toBeNull();
    expect(payload.engineVersion.length).toBeGreaterThan(0);
    expect(payload.dataVersion.length).toBeGreaterThan(0);
    expect(payload.durationMs).toBeGreaterThan(0);
    expect(Object.keys(payload.eventCounts).length).toBeGreaterThan(0);
    expect(payload.stateSummary.players).toBeGreaterThan(0);
    expect(payload.stateSummary.teams).toBe(6);
    const text = report.details.join('\n');
    expect(text).toContain('Run: engine');
    expect(text).toContain('Events:');
    expect(text).toContain('COACHING AGENCY');
    expect(text).toContain('LIVING 82-GAME');
    expect(text).toContain('PERSISTED MORALE');
    expect(text).toContain('STAFF & HEAD-COACH');
    expect(text).toContain('CRISIS ROSTER');
    expect(text).toContain('ERA FIDELITY');
    expect(text).toContain('STORYLINES');
  }, 90_000);

  test('individual flags isolate a single system and compare prints guardrail deltas', () => {
    const single = labFranchise({
      seed: '7',
      teams: '6',
      seasons: '1',
      coaching: true,
    });
    expect(single.ok).toBe(true);
    const singlePayload = labFranchisePayloadSchema.parse(single.payload);
    expect(singlePayload.config.coaching).toBe(true);
    expect(singlePayload.config.livingAi).toBe(false);
    expect(singlePayload.coaching).not.toBeNull();
    expect(singlePayload.livingAi).toBeNull();
    expect(singlePayload.moraleIdentity).toBeNull();
    expect(singlePayload.staffMarket).toBeNull();
    expect(singlePayload.crisisRoster).toBeNull();
    expect(singlePayload.eraFidelity).toBeNull();

    const compared = labFranchise({
      seed: '7',
      teams: '6',
      seasons: '1',
      coaching: true,
      eraFidelity: true,
      eraEvolution: true,
      compare: true,
    });
    expect(compared.ok).toBe(true);
    const comparedPayload = labFranchisePayloadSchema.parse(compared.payload);
    expect(comparedPayload.comparison).not.toBeNull();
    const era = comparedPayload.eraFidelity as {
      snapshots: Array<{ evolved: boolean }>;
    } | null;
    expect(era?.snapshots[0]?.evolved).toBe(false);
    expect(comparedPayload.events.some((event) => event.kind === 'era-style')).toBe(true);
    const text = compared.details.join('\n');
    expect(text).toContain('BASELINE vs EXPERIMENT COMPARISON');
    expect(text).toContain('Guardrail verdict:');
  }, 120_000);

  test('stress drama forces DPE and formal trade demand and reports cleanly', () => {
    const report = labFranchise({
      seed: '7',
      teams: '6',
      seasons: '1',
      all: true,
      stressDrama: true,
    });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labFranchisePayloadSchema.parse(report.payload);
    expect(payload.stressDrama).toBe(true);
    const crisis = payload.crisisRoster as {
      totalDisabledExceptions: number;
      totalHardshipSignings: number;
    };
    expect(crisis.totalDisabledExceptions).toBeGreaterThanOrEqual(1);
    expect(crisis.totalHardshipSignings).toBeGreaterThanOrEqual(1);
    const morale = payload.moraleIdentity as { stats: { formalEntries: number } };
    expect(morale.stats.formalEntries).toBeGreaterThanOrEqual(1);
    const kinds = new Set(payload.events.map((event) => event.kind));
    expect(kinds.has('crisis-disabled-exception')).toBe(true);
    expect(kinds.has('crisis-hardship-signing')).toBe(true);
    expect(kinds.has('morale-demand')).toBe(true);
    expect(kinds.has('morale-trade-demand')).toBe(true);
    const text = report.details.join('\n');
    expect(text).toContain('STRESS DRAMA');
    expect(text).toContain('forced DPE injury crunch');
  }, 120_000);

  test('rejects incompatible baseline/flag combinations', () => {
    expect(() =>
      labFranchise({ seed: '7', teams: '6', seasons: '1', baseline: true, coaching: true }),
    ).toThrow(UsageError);
    expect(() => labFranchise({ seed: '7', teams: '5', seasons: '1', all: true })).toThrow(
      UsageError,
    );
    expect(() =>
      labFranchise({ seed: '7', teams: '6', seasons: '1', baseline: true, stressDrama: true }),
    ).toThrow(UsageError);
    expect(() =>
      labFranchise({
        seed: '7',
        teams: '6',
        seasons: '1',
        all: true,
        compare: true,
        stressDrama: true,
      }),
    ).toThrow(UsageError);
    expect(() =>
      labFranchise({
        seed: '7',
        teams: '6',
        seasons: '1',
        coaching: true,
        stressDrama: true,
      }),
    ).toThrow(UsageError);
  });
});
