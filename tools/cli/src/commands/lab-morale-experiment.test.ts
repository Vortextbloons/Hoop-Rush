import { describe, expect, test } from 'bun:test';
import type { SeasonDraftCatalog } from '@hoop-rush/data-contracts';
import { labCommands } from '../registry/lab.ts';
import { buildInitialHotSeatLeague, resolveHotSeatSeed } from './lab-hot-seat.ts';
import {
  careerFactsByPlayer,
  deriveHistoricalIdentity,
  historicalSchemaIdentityFor,
  type HistoricalCareerFacts,
} from './lab-morale-identities.ts';
import {
  labMoraleExperiment,
  labMoraleExperimentPayloadSchema,
  moodNudgeFor,
  nextDemandStage,
  nextPersistedMood,
  selectSpotlightPlayers,
} from './lab-morale-experiment.ts';

const HEALTHY_FACTS: HistoricalCareerFacts = {
  catalogSeasons: 9,
  totalGames: 640,
  peakMinutesPerGame: 34,
  lowAvailabilitySeasons: 0,
  ironSeasons: 6,
};

describe('historical identity derivation', () => {
  test('is deterministic and availability-driven, independent of the ~95 catalog durability rating', () => {
    const { state } = buildInitialHotSeatLeague({
      seed: resolveHotSeatSeed('7'),
      teamCount: 6,
      years: 4,
    });
    const seed = resolveHotSeatSeed('7');
    const star = [...state.players].sort(
      (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating,
    )[0];
    expect(star).toBeDefined();
    if (star === undefined) return;

    const first = deriveHistoricalIdentity(star, HEALTHY_FACTS, seed);
    const second = deriveHistoricalIdentity(star, HEALTHY_FACTS, seed);
    expect(second).toEqual(first);
    expect(first.workEthicScore).toBeGreaterThanOrEqual(0);
    expect(first.workEthicScore).toBeLessThanOrEqual(100);
    expect(first.injuryPronenessScore).toBeLessThanOrEqual(20);

    const fragileFacts: HistoricalCareerFacts = {
      ...HEALTHY_FACTS,
      lowAvailabilitySeasons: 3,
      ironSeasons: 0,
    };
    const fragile = deriveHistoricalIdentity(
      { ...star, potentialOverall: star.summaryRatings.overallRating + 8 },
      fragileFacts,
      seed,
    );
    expect(fragile.injuryPronenessScore).toBeGreaterThan(first.injuryPronenessScore + 30);
    expect(fragile.archetype).toBe('fragile-high-ceiling');

    const schemaIdentity = historicalSchemaIdentityFor(first, star);
    expect(schemaIdentity.workEthicScore).toBe(first.workEthicScore);
    expect(new Set(schemaIdentity.traits).size).toBe(schemaIdentity.traits.length);
    expect(schemaIdentity.traits.length).toBeLessThanOrEqual(4);
  });

  test('career facts count low-availability and iron seasons from anchored games', () => {
    const catalog = {
      candidates: [
        { playerId: 'p1', seasonKey: '2024-25', anchors: { gamesPlayed: 78, minutesPerGame: 34 } },
        { playerId: 'p1', seasonKey: '2025-26', anchors: { gamesPlayed: 41, minutesPerGame: 30 } },
        { playerId: 'p1', seasonKey: '2026-27', anchors: { gamesPlayed: 72, minutesPerGame: 33 } },
        { playerId: 'p2', seasonKey: '2026-27', anchors: { gamesPlayed: 70, minutesPerGame: 28 } },
      ],
    } as unknown as SeasonDraftCatalog;
    const facts = careerFactsByPlayer(catalog);
    expect(facts.get('p1')).toEqual({
      catalogSeasons: 3,
      totalGames: 191,
      peakMinutesPerGame: 34,
      lowAvailabilitySeasons: 1,
      ironSeasons: 2,
    });
    expect(facts.get('p2')?.ironSeasons).toBe(1);
  });
});

describe('persisted mood primitives', () => {
  test('furious mood forces hero-ball and taxes decisions; ecstatic mood does the opposite; neutral is inert', () => {
    const furious = moodNudgeFor({ mood: 12, chemistry: 60 });
    expect(furious.tendencies.isolationRate ?? 0).toBeGreaterThan(8);
    expect(furious.tendencies.passRate ?? 0).toBeLessThan(-5);
    expect(furious.ratings.offensiveIq ?? 0).toBeLessThan(-1);
    expect(furious.ratings.insideScoring ?? 0).toBeLessThan(0);
    expect(furious.ratings.freeThrow ?? 0).toBeLessThan(0);
    expect(furious.ratings.defensiveIq ?? 0).toBeLessThan(0);

    const ecstatic = moodNudgeFor({ mood: 92, chemistry: 72 });
    expect(ecstatic.tendencies.passRate ?? 0).toBeGreaterThan(3);
    expect(ecstatic.tendencies.turnoverRate ?? 0).toBeLessThan(0);
    expect(ecstatic.ratings.offensiveIq ?? 0).toBeGreaterThan(0);

    const neutral = moodNudgeFor({ mood: 60, chemistry: 60 });
    expect(Object.keys(neutral.ratings)).toHaveLength(0);
    expect(Object.keys(neutral.tendencies)).toHaveLength(0);
  });

  test('mentors cushion losing slides and grenades amplify them', () => {
    const base = { derivedMorale: 45, blockWinPct: 0.3 };
    const cushioned = nextPersistedMood(60, {
      ...base,
      hasMentor: true,
      mentorAura: 85,
      hasGrenade: false,
      spotlightFriction: false,
    });
    const plain = nextPersistedMood(60, {
      ...base,
      hasMentor: false,
      mentorAura: 0,
      hasGrenade: false,
      spotlightFriction: false,
    });
    const amplified = nextPersistedMood(60, {
      ...base,
      hasMentor: false,
      mentorAura: 0,
      hasGrenade: true,
      spotlightFriction: false,
    });
    expect(cushioned).toBeGreaterThan(plain);
    expect(amplified).toBeLessThan(plain);
  });

  test('demand stages escalate on thresholds and de-escalate one step at a time', () => {
    expect(
      nextDemandStage({
        previous: 'content',
        mood: 50,
        patience: 70,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 0,
      }),
    ).toBe('grumbling');
    expect(
      nextDemandStage({
        previous: 'grumbling',
        mood: 28,
        patience: 20,
        shortMinutesBlocks: 2,
        pressLeakBlocks: 2,
      }),
    ).toBe('formal-demand');
    // Formal demand is gated: neither mood nor patience alone is enough.
    expect(
      nextDemandStage({
        previous: 'press-leak',
        mood: 28,
        patience: 60,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 0,
      }),
    ).toBe('press-leak');
    // ...but a sustained press leak at low mood escalates on its own.
    expect(
      nextDemandStage({
        previous: 'press-leak',
        mood: 34,
        patience: 50,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 3,
      }),
    ).toBe('formal-demand');
    expect(
      nextDemandStage({
        previous: 'formal-demand',
        mood: 58,
        patience: 70,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 0,
      }),
    ).toBe('press-leak');
    expect(
      nextDemandStage({
        previous: 'formal-demand',
        mood: 75,
        patience: 90,
        shortMinutesBlocks: 0,
        pressLeakBlocks: 0,
      }),
    ).toBe('content');
  });
});

describe('lab morale-experiment command', () => {
  test('registers behind the lab registry with explicit experiment flags', () => {
    const spec = labCommands.find((command) => command.name === 'lab morale-experiment');
    expect(spec).toBeDefined();
    expect(spec?.options).toMatchObject({
      seed: 'string',
      teams: 'string',
      seasons: 'string',
      'probe-slots': 'string',
    });
  });

  test('selects a 6-8 player spotlight from the seeded league', () => {
    const seed = resolveHotSeatSeed('7');
    const { state } = buildInitialHotSeatLeague({ seed, teamCount: 6, years: 4 });
    const profiles = new Map(
      state.players.map((player) => [
        player.playerId,
        deriveHistoricalIdentity(player, HEALTHY_FACTS, seed),
      ]),
    );
    const spotlight = selectSpotlightPlayers(state.players, profiles);
    expect(spotlight.length).toBeGreaterThanOrEqual(6);
    expect(spotlight.length).toBeLessThanOrEqual(8);
  });

  test('runs a seeded 1-season A/B with mood-shift probe, audit, spotlight, and guardrail sections', () => {
    const report = labMoraleExperiment({
      seed: '7',
      teams: '6',
      seasons: '1',
      probeSlots: '10',
    });
    expect(report.command).toBe('lab morale-experiment');
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labMoraleExperimentPayloadSchema.parse(report.payload);
    expect(payload.command).toBe('lab morale-experiment');
    expect(payload.teamCount).toBe(6);
    expect(payload.seasonsRequested).toBe(1);
    expect(payload.arms.baseline.seasonsCompleted).toBe(1);
    expect(payload.arms.experimental.seasonsCompleted).toBe(1);
    expect(payload.moodShift).toHaveLength(3);
    expect(payload.moodShift.map((row) => row.condition)).toEqual([
      'Ecstatic',
      'Neutral',
      'Furious',
    ]);
    for (const row of payload.moodShift) {
      expect(row.games).toBeGreaterThan(0);
    }
    const byCondition = new Map(payload.moodShift.map((row) => [row.condition, row]));
    const furious = byCondition.get('Furious');
    const neutral = byCondition.get('Neutral');
    expect(furious?.assistToTurnover).not.toBeNull();
    expect(neutral?.assistToTurnover).not.toBeNull();
    if (
      furious != null &&
      neutral != null &&
      furious.assistToTurnover !== null &&
      neutral.assistToTurnover !== null
    ) {
      expect(furious.assistToTurnover).toBeLessThan(neutral.assistToTurnover);
    }
    expect(payload.spotlight.length).toBeGreaterThanOrEqual(6);
    expect(payload.spotlight.length).toBeLessThanOrEqual(8);
    expect(['ok', 'flag-eclipses-talent', 'flag-invisible']).toContain(payload.guardrail.verdict);
    if (Math.abs(payload.guardrail.weakestTeamWinsDelta) >= 6) {
      expect(payload.guardrail.verdict).toBe('flag-eclipses-talent');
    }
    expect(payload.arms.experimental.audit.meanSwing).toBeGreaterThanOrEqual(0);

    const text = report.details.join('\n');
    expect(text).toContain('BOX-SCORE MOOD SHIFT');
    expect(text).toContain('DRAMA FUNNEL & TRADE-DEMAND AUDIT');
    expect(text).toContain('HISTORICAL IDENTITY SPOTLIGHT');
    expect(text).toContain('TALENT-vs-VIBES GUARDRAIL CHECK');
  }, 120_000);

  test('rejects out-of-range experiment sizing', () => {
    expect(() => labMoraleExperiment({ teams: '5' })).toThrow('--teams');
    expect(() => labMoraleExperiment({ seasons: '4' })).toThrow('--seasons');
    expect(() => labMoraleExperiment({ probeSlots: '0' })).toThrow('--probe-slots');
  });
});
