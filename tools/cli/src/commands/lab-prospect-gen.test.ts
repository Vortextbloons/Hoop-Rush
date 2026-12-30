import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMockPortraitDeckManifest } from '@hoop-rush/engine';
import { prospectDraftClassSchema } from '@hoop-rush/data-contracts';
import { UsageError } from '../args.ts';
import { labProspectGen, normalizeProspectSeed } from './lab-prospect-gen.ts';

describe('lab prospect-gen argument helpers', () => {
  test('normalizes integer and hex seeds and rejects other values', () => {
    expect(normalizeProspectSeed(undefined)).toBe('prospect-gen-1');
    expect(normalizeProspectSeed('7')).toBe('prospect-gen-7');
    expect(normalizeProspectSeed('0123456789abcdef')).toBe('0123456789abcdef');
    expect(() => normalizeProspectSeed('nope')).toThrow(UsageError);
    expect(() => normalizeProspectSeed('abc')).toThrow('--seed');
  });

  test('rejects invalid numeric options with usage errors', () => {
    expect(() => labProspectGen({ classes: '0' })).toThrow('--classes');
    expect(() => labProspectGen({ classes: 'abc' })).toThrow('--classes');
    expect(() => labProspectGen({ 'class-size': '81' })).toThrow('--class-size');
    expect(() => labProspectGen({ cooldown: '19' })).toThrow('--cooldown');
    expect(() => labProspectGen({ cooldown: '26' })).toThrow('--cooldown');
    expect(() => labProspectGen({ 'start-year': '2045', classes: '10' })).toThrow('2049');
  });

  test('loads a validated external deck manifest and rejects broken JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hoop-rush-prospect-deck-'));
    try {
      const manifestPath = join(dir, 'deck.json');
      writeFileSync(manifestPath, JSON.stringify(createMockPortraitDeckManifest()));
      const report = labProspectGen({
        seed: '1',
        classes: '1',
        'class-size': '5',
        'deck-manifest': manifestPath,
      });
      expect(report.ok).toBe(true);
      expect(report.payload).toBeDefined();

      const brokenPath = join(dir, 'broken.json');
      writeFileSync(brokenPath, '{ not json');
      expect(() => labProspectGen({ 'deck-manifest': brokenPath })).toThrow('could not be read');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('lab prospect-gen command', () => {
  test('runs a 20-class audit and prints spotlights plus a passing scorecard', () => {
    const report = labProspectGen({ classes: '20', seed: '7' });
    expect(report.ok).toBe(true);
    expect(report.exitCode).toBe(0);
    expect(report.failures).toEqual([]);
    expect(report.details.some((line) => line.includes('Class Spotlight'))).toBe(true);
    expect(
      report.details.some((line) => line.includes('20-Year Variety & Anti-Clone Scorecard')),
    ).toBe(true);
    expect(report.details.some((line) => line.includes('PASS Duplicate names'))).toBe(true);
    expect(report.details.some((line) => line.includes('PASS Active portrait collisions: 0'))).toBe(
      true,
    );
    expect(report.details.some((line) => line.includes('PASS Determinism'))).toBe(true);
    const payload = report.payload as {
      classes: unknown[];
      audit: {
        classesSimulated: number;
        totalProspects: number;
        activePortraitCollisionCount: number;
      };
      determinism: { ok: boolean; digest: string };
    };
    expect(payload.classes).toHaveLength(20);
    expect(payload.audit.classesSimulated).toBe(20);
    expect(payload.audit.totalProspects).toBe(300);
    expect(payload.audit.activePortraitCollisionCount).toBe(0);
    expect(payload.determinism.ok).toBe(true);
    expect(payload.determinism.digest).toMatch(/^[0-9a-f]{32}$/);
  });

  test('small custom run validates its payload against draft class schemas', () => {
    const report = labProspectGen({
      classes: '3',
      'class-size': '8',
      seed: '0123456789abcdef',
      'start-year': '2031',
      cooldown: '20',
    });
    expect(report.ok).toBe(true);
    const payload = report.payload as { classes: unknown[] };
    expect(payload.classes).toHaveLength(3);
    for (const draftClass of payload.classes) {
      expect(prospectDraftClassSchema.safeParse(draftClass).success).toBe(true);
    }
  });

  test('same seed yields identical details and different seeds diverge', () => {
    const first = labProspectGen({ classes: '3', 'class-size': '8', seed: '9' });
    const again = labProspectGen({ classes: '3', 'class-size': '8', seed: '9' });
    const other = labProspectGen({ classes: '3', 'class-size': '8', seed: '10' });
    expect(again.details).toEqual(first.details);
    expect(other.details).not.toEqual(first.details);
  });
});
