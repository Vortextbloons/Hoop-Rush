import { describe, expect, test } from 'bun:test';
import {
  capRushSourcePlayerSchema,
  playerVersionId,
  POSITIONS,
  type CapRushSourcePlayer,
  type Position,
} from '@hoop-rush/data-contracts';
import { render } from 'svelte/server';
import CapRushLineup from './CapRushLineup.svelte';

function sourcePlayer(overrides: Partial<CapRushSourcePlayer> = {}): CapRushSourcePlayer {
  return capRushSourcePlayerSchema.parse({
    playerId: 'p-lineup',
    playerVersionId: playerVersionId('p-lineup', 'lakers', '1990s', '1999-00'),
    displayName: 'Lineup Player',
    franchiseId: 'lakers',
    eraId: '1990s',
    seasonKey: '1999-00',
    positions: ['PG'],
    originalOverall: 88,
    physical: { heightInches: 75, weightLbs: 185 },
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
    ...overrides,
  });
}

function slotsWith(filled: Partial<Record<Position, CapRushSourcePlayer>>) {
  return POSITIONS.map((slot) => ({
    slot,
    player: filled[slot] ?? null,
    salaryDollars: filled[slot] ? 12_000_000 : 0,
    highestPaid: false,
  }));
}

describe('CapRushLineup court', () => {
  test('renders filled and open slots on the mirrored shared court', () => {
    const { body } = render(CapRushLineup, {
      props: {
        slots: slotsWith({ PG: sourcePlayer() }),
        art: null,
        locked: null,
        payrollDollars: 12_000_000,
        references: null,
      },
    });

    expect(body).toContain('Lineup Player');
    expect(body).toContain('$12M');
    expect(body).toContain('Open SG');
    expect(body).toContain('Open C');
    // Mirrored rail: SG sits right, SF sits left.
    expect(body).toContain('left: 78%');
    expect(body).toContain('top: 55%');
    expect(body).toContain('left: 22%');
    expect(body).toContain('1/5');
  });
});
