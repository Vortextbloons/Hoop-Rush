import { describe, expect, test } from 'bun:test';
import { renderJson } from '../report.ts';
import { labPortraitDeck } from './lab-portrait-deck.ts';

describe('lab portrait-deck command', () => {
  test('runs the default 25-class audit and prints lifecycle-free deck audit, hero shelf, and blueprint', () => {
    const report = labPortraitDeck({ seed: '7' });
    expect(report.ok).toBe(true);
    expect(report.exitCode).toBe(0);
    expect(report.failures).toEqual([]);
    expect(report.details.some((line) => line.includes('25-Year Anti-Clone & Deck Audit'))).toBe(
      true,
    );
    expect(report.details.some((line) => line.includes('Customization-Ready Hero Shelf'))).toBe(
      true,
    );
    expect(
      report.details.some((line) => line.includes('Offline Portrait Generation Blueprint')),
    ).toBe(true);
    expect(report.details.some((line) => line.includes('PASS Active portrait collisions: 0'))).toBe(
      true,
    );
    expect(
      report.details.some((line) => line.includes('PASS Retirement cooldown violations (22y): 0')),
    ).toBe(true);
    expect(report.details.some((line) => line.includes('PASS Determinism'))).toBe(true);
    expect(report.details.some((line) => line.includes('Non-Hero face-gear overlay block'))).toBe(
      true,
    );
    const payload = report.payload as {
      classesRequested: number;
      classSize: number;
      deck: { schemaVersion: number; standardCount: number; heroCount: number };
      heroShelf: Array<{ supportsFaceGear: boolean; compatibleFaceGear: string[] }>;
      audit: {
        classesSimulated: number;
        totalProspects: number;
        activePortraitCollisionCount: number;
        cooldownViolationCount: number;
        sameClassLotteryRepeatCount: number;
        sameDivisionStarterTwinCount: number;
        bloodlineCount: number;
        bloodlineLookalikeMatches: number;
      };
      blueprint: {
        totalRecommendedBase: number;
        totalRecommendedHero: number;
        buckets: Array<{ demandCount: number; recommendedCount: number; promptTemplateId: string }>;
        basePromptTemplate: string;
        heroPromptTemplate: string;
      };
      determinism: { ok: boolean; digest: string };
    };
    expect(payload.classesRequested).toBe(25);
    expect(payload.classSize).toBe(12);
    expect(payload.deck.schemaVersion).toBe(2);
    expect(payload.deck.standardCount).toBe(300);
    expect(payload.deck.heroCount).toBe(28);
    expect(payload.heroShelf).toHaveLength(28);
    expect(payload.heroShelf.every((slot) => slot.supportsFaceGear)).toBe(true);
    expect(payload.heroShelf.every((slot) => slot.compatibleFaceGear.length === 8)).toBe(true);
    expect(payload.audit.classesSimulated).toBe(25);
    expect(payload.audit.totalProspects).toBe(300);
    expect(payload.audit.activePortraitCollisionCount).toBe(0);
    expect(payload.audit.cooldownViolationCount).toBe(0);
    expect(payload.audit.sameClassLotteryRepeatCount).toBe(0);
    expect(payload.audit.sameDivisionStarterTwinCount).toBe(0);
    expect(payload.audit.bloodlineLookalikeMatches).toBeGreaterThanOrEqual(0);
    expect(payload.blueprint.buckets.length).toBeGreaterThan(0);
    expect(payload.blueprint.totalRecommendedBase).toBeGreaterThanOrEqual(250);
    expect(payload.blueprint.totalRecommendedHero).toBeGreaterThan(0);
    expect(payload.blueprint.basePromptTemplate).toContain('#000000');
    expect(payload.blueprint.heroPromptTemplate).toContain('matched eye-line');
    expect(
      payload.blueprint.buckets.every((bucket) => bucket.recommendedCount >= bucket.demandCount),
    ).toBe(true);
    expect(payload.determinism.ok).toBe(true);
    expect(payload.determinism.digest).toMatch(/^[0-9a-f]{32}$/);
  });

  test('rejects invalid numeric options and seeds', () => {
    expect(() => labPortraitDeck({ classes: '0' })).toThrow('--classes');
    expect(() => labPortraitDeck({ classes: 'abc' })).toThrow('--classes');
    expect(() => labPortraitDeck({ 'class-size': '81' })).toThrow('--class-size');
    expect(() => labPortraitDeck({ cooldown: '19' })).toThrow('--cooldown');
    expect(() => labPortraitDeck({ cooldown: '26' })).toThrow('--cooldown');
    expect(() => labPortraitDeck({ 'start-year': '2045', classes: '10' })).toThrow('2049');
    expect(() => labPortraitDeck({ seed: 'nope' })).toThrow('--seed');
  });

  test('same seed is deterministic and different seeds diverge', () => {
    const first = labPortraitDeck({ classes: '3', 'class-size': '8', seed: '9' });
    const again = labPortraitDeck({ classes: '3', 'class-size': '8', seed: '9' });
    const other = labPortraitDeck({ classes: '3', 'class-size': '8', seed: '10' });
    expect(again.details).toEqual(first.details);
    expect(other.details).not.toEqual(first.details);
  });

  test('JSON output includes the bucket manifest and prompt templates for offline batch scripts', () => {
    const report = labPortraitDeck({
      classes: '3',
      'class-size': '8',
      seed: '0123456789abcdef',
      'start-year': '2031',
      cooldown: '20',
    });
    expect(report.ok).toBe(true);
    const json = JSON.parse(renderJson(report)) as {
      command: string;
      payload: {
        blueprint: {
          buckets: Array<{ promptTemplateId: string; recommendedCount: number }>;
          basePromptTemplate: string;
          heroPromptTemplate: string;
        };
        audit: { determinismDigest: string };
      };
    };
    expect(json.command).toBe('lab portrait-deck');
    expect(json.payload.blueprint.buckets.length).toBeGreaterThan(0);
    expect(
      json.payload.blueprint.buckets.every(
        (bucket) =>
          bucket.promptTemplateId === 'base-headshot-v1' ||
          bucket.promptTemplateId === 'hero-headshot-v1',
      ),
    ).toBe(true);
    expect(json.payload.blueprint.basePromptTemplate).toContain('no watermarks');
    expect(json.payload.audit.determinismDigest).toMatch(/^[0-9a-f]{32}$/);
  });
});
