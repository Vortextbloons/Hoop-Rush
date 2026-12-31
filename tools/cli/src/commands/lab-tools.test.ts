import { describe, expect, test } from 'bun:test';
import { UsageError } from '../args.ts';
import { LAB_CATALOG } from '../lab-catalog.ts';
import { COMMANDS } from '../registry/index.ts';
import { labCommands } from '../registry/lab.ts';
import { labInfo, labOverview } from './lab-overview.ts';
import { labSmoke } from './lab-smoke.ts';

describe('lab catalog and overview', () => {
  test('catalog covers every registered lab command and reports wiring OK', () => {
    const catalogNames = new Set(LAB_CATALOG.map((entry) => entry.command));
    const dispatchNames = new Set(COMMANDS.map((command) => command.name));
    for (const command of labCommands) {
      expect(catalogNames.has(command.name)).toBe(true);
      expect(dispatchNames.has(command.name)).toBe(true);
    }
    const report = labOverview();
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = report.payload as {
      wiring: { ok: boolean; registeredCount: number; experiments: number; tools: number };
      experiments: Array<{ id: string; systems: string[]; smokeArgs: string[] | null }>;
      tools: Array<{ id: string }>;
      related: Array<{ command: string }>;
    };
    expect(payload.wiring.ok).toBe(true);
    expect(payload.wiring.experiments).toBe(12);
    expect(payload.wiring.tools).toBe(3);
    expect(payload.wiring.registeredCount).toBe(labCommands.length);
    expect(payload.experiments).toHaveLength(12);
    expect(payload.experiments.every((entry) => entry.systems.length > 0)).toBe(true);
    expect(payload.experiments.every((entry) => entry.smokeArgs !== null)).toBe(true);
    expect(payload.tools.map((entry) => entry.id)).toEqual(['overview', 'info', 'smoke']);
    expect(payload.related.some((entry) => entry.command === 'sim game')).toBe(true);
    const text = report.details.join('\n');
    expect(text).toContain('wiring OK');
    expect(text).toContain('Related engine harnesses:');
    expect(text).toContain('lab franchise');
    expect(text).toContain('sim challenge');
  });

  test('overview verbose exposes options, outputs, and examples; unknown action errors', () => {
    const verbose = labOverview({ verbose: true });
    const text = verbose.details.join('\n');
    expect(text).toContain('declares:');
    expect(text).toContain('output:');
    expect(text).toContain('example:');
    expect(() => labOverview({ extraTokens: ['nope'] })).toThrow(UsageError);
  });
});

describe('lab info', () => {
  test('resolves ids and full lab commands and prints help/options/examples', () => {
    const byId = labInfo({ id: 'franchise' });
    expect(byId.ok).toBe(true);
    const payload = byId.payload as {
      lab: { command: string; id: string; options: Record<string, boolean>; help: string };
    };
    expect(payload.lab.command).toBe('lab franchise');
    expect(payload.lab.id).toBe('franchise');
    expect(payload.lab.options.all).toBe(false);
    expect(payload.lab.options.seed).toBe(true);
    expect(payload.lab.help).toContain('--stress-drama');
    const text = byId.details.join('\n');
    expect(text).toContain('lab franchise — Franchise proving ground');
    expect(text).toContain('Smoke: bun run hoop-rush lab franchise');
    expect(text).toContain('bun run hoop-rush lab franchise --seed 7');

    const byCommand = labInfo({ id: 'lab hot-seat' });
    expect((byCommand.payload as { lab: { id: string } }).lab.id).toBe('hot-seat');
    expect(byCommand.details.join('\n')).toContain('--variant');
  });

  test('rejects missing and unknown lab ids', () => {
    expect(() => labInfo({})).toThrow(UsageError);
    expect(() => labInfo({ id: 'nope' })).toThrow('unknown lab "nope"');
  });
});

describe('lab smoke runner', () => {
  test('runs a selected lab subset through CLI subprocesses and reports timings/results', async () => {
    const report = await labSmoke({
      only: 'draft,prospect-gen',
      jobs: '2',
      'timeout-ms': '120000',
    });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = report.payload as {
      command: string;
      jobs: number;
      wallMs: number;
      results: Array<{
        id: string;
        command: string;
        ok: boolean;
        durationMs: number;
        summary: string;
      }>;
    };
    expect(payload.command).toBe('lab smoke');
    expect(payload.jobs).toBe(2);
    expect(payload.wallMs).toBeGreaterThan(0);
    expect(payload.results.map((result) => result.id)).toEqual(['draft', 'prospect-gen']);
    expect(payload.results.every((result) => result.ok)).toBe(true);
    expect(payload.results.every((result) => result.durationMs > 0)).toBe(true);
    expect(payload.results[0]?.summary).toContain('Draft Lottery');
    const text = report.details.join('\n');
    expect(text).toContain('PASS lab draft');
    expect(text).toContain('PASS lab prospect-gen');
    expect(text).toContain('All selected labs passed.');
  }, 120_000);

  test('rejects unknown or empty lab selections', async () => {
    await expect(labSmoke({ only: 'nope' })).rejects.toThrow('unknown lab(s)');
    await expect(labSmoke({ only: 'lab' })).rejects.toThrow('unknown lab(s)');
  });
});
