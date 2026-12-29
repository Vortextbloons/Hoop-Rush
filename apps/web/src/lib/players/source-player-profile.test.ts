import { describe, expect, it } from 'bun:test';
import {
  capRushSourcePlayerSchema,
  playerVersionId,
  type CapRushSourcePlayer,
} from '@hoop-rush/data-contracts';
import {
  buildSourcePlayerProfile,
  sourcePlayerProfileInput,
  sourcePlayerProfileSamples,
} from './source-player-profile.ts';

function sourcePlayer(): CapRushSourcePlayer {
  return capRushSourcePlayerSchema.parse({
    playerId: 'p-adapter',
    playerVersionId: playerVersionId('p-adapter', 'lakers', '1990s', '1999-00'),
    displayName: 'Adapter Player',
    franchiseId: 'lakers',
    eraId: '1990s',
    seasonKey: '1999-00',
    positions: ['PG', 'SG'],
    originalOverall: 84,
    physical: { heightInches: 76, weightLbs: 190 },
    profile: {
      ratings: {
        insideScoring: 70,
        closeShot: 68,
        midrange: 66,
        threePoint: 80,
        freeThrow: 82,
        ballHandling: 75,
        passing: 78,
        offensiveIq: 74,
        offensiveRebound: 40,
        defensiveRebound: 55,
        perimeterDefense: 72,
        interiorDefense: 50,
        steal: 70,
        block: 45,
        defensiveIq: 72,
        speed: 74,
        strength: 60,
        vertical: 66,
      },
      tendencies: {
        usageRate: 24,
        passRate: 22,
        shotRate: 30,
        driveRate: 20,
        postUpRate: 5,
        rimFrequency: 26,
        shortMidFrequency: 20,
        longMidFrequency: 16,
        cornerThreeFrequency: 10,
        aboveBreakThreeFrequency: 18,
        threePointRate: 30,
        freeThrowRate: 24,
        turnoverRate: 12,
        isolationRate: 10,
        pickAndRollBallHandlerRate: 28,
        pickAndRollRollManRate: 8,
        spotUpRate: 20,
        transitionRate: 16,
        cutRate: 9,
        foulRate: 4,
        stealAttemptRate: 9,
        blockAttemptRate: 8,
        crashOffensiveGlassRate: 10,
      },
    },
  });
}

describe('source player profile adapter', () => {
  it('maps catalog identity and ratings without inventing production', () => {
    const input = sourcePlayerProfileInput(sourcePlayer(), 'LAL');

    expect(input.displayName).toBe('Adapter Player');
    expect(input.franchiseLabel).toBe('LAL');
    expect(input.seasonKey).toBe('1999-00');
    expect(input.overall).toBe(84);
    expect(input.ratings.passing).toBe(78);
    expect(input.tendencies.usageRate).toBe(24);
    expect(input.slot).toBe('PG');
    expect(input.stats).toBeUndefined();
  });

  it('accepts an explicit slot and optional season production', () => {
    const input = sourcePlayerProfileInput(sourcePlayer(), 'LAL', {
      slot: 'SG',
      stats: {
        gamesPlayed: 82,
        minutes: 34,
        points: 21.4,
        rebounds: 4.8,
        assists: 6.1,
        steals: 1.5,
        blocks: 0.3,
        turnovers: 2.6,
        fgPct: 0.47,
        threePct: 0.38,
        ftPct: 0.81,
        tsPct: 0.58,
        efgPct: 0.52,
        usageRate: 26.4,
        per: 18.2,
        boxPlusMinus: 3.1,
      },
    });

    expect(input.slot).toBe('SG');
    expect(input.stats?.points).toBe(21.4);
  });

  it('builds the full profile view in one step, defaulting the slot by size', () => {
    const view = buildSourcePlayerProfile(sourcePlayer(), 'LAL', null);

    expect(view.displayName).toBe('Adapter Player');
    expect(view.franchiseLabel).toBe('LAL');
    expect(view.overall).toBe(84);
    expect(view.positionsLabel).toBe('PG/SG');
    expect(view.cohort).toBeNull();
    expect(view.production).toBeNull();
  });

  it('looks the cohort up by the resolved slot', () => {
    const seen: string[] = [];
    const references = {
      forSlot(slot: string) {
        seen.push(slot);
        return null;
      },
    };

    buildSourcePlayerProfile(sourcePlayer(), 'LAL', references);
    expect(seen).toEqual(['PG']);

    buildSourcePlayerProfile(sourcePlayer(), 'LAL', references, { slot: 'SG' });
    expect(seen).toEqual(['PG', 'SG']);
  });

  it('passes season production through to the Stats tab groups', () => {
    const view = buildSourcePlayerProfile(sourcePlayer(), 'LAL', null, {
      stats: {
        gamesPlayed: 82,
        minutes: 34,
        points: 21.4,
        rebounds: 4.8,
        assists: 6.1,
        steals: 1.5,
        blocks: 0.3,
        turnovers: 2.6,
        fgPct: 0.47,
        threePct: 0.38,
        ftPct: 0.81,
        tsPct: 0.58,
        efgPct: 0.52,
        usageRate: 26.4,
        per: 18.2,
        boxPlusMinus: 3.1,
      },
    });

    expect(view.production?.[0]?.rows).toContainEqual({ label: 'Points', value: '21.4' });
  });

  it('builds percentile samples from the same catalog pool', () => {
    const samples = sourcePlayerProfileSamples([sourcePlayer()]);

    expect(samples).toHaveLength(1);
    expect(samples[0]?.positions).toEqual(['PG', 'SG']);
    expect(samples[0]?.playerId).toBe('p-adapter');
    expect(samples[0]?.heightInches).toBe(76);
    expect(samples[0]?.ratings.passing).toBe(78);
    expect(samples[0]?.tendencies.usageRate).toBe(24);
  });
});
