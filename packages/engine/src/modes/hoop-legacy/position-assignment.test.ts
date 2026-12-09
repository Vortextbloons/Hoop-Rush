import { describe, expect, it } from 'bun:test';
import type { FullCourtAvailabilityEntry, SimulationPlayer } from '@hoop-rush/data-contracts';
import { fullCourtTestRoster } from '../full-court/game-test-support.ts';
import {
  hoopLegacyPositionAssignmentPlan,
  hoopLegacyPositionAssignmentResolution,
  hoopLegacyPositionStartingFive,
} from './position-assignment.ts';

function withPositions(
  player: SimulationPlayer,
  positions: SimulationPlayer['positions'],
): SimulationPlayer {
  return { ...player, positions };
}

function availabilityOf(
  roster: readonly SimulationPlayer[],
  unavailable: ReadonlySet<string> = new Set(),
): FullCourtAvailabilityEntry[] {
  return roster.map((player) => ({
    playerId: player.playerId,
    available: !unavailable.has(player.playerId),
  }));
}

function rosterWithControlled(prefix: string): SimulationPlayer[] {
  const roster = fullCourtTestRoster(prefix, 10, (index) => ({
    rating: index === 0 ? 72 : 70,
    minutesPerGame: index === 0 ? 20 : 24,
  }));
  const controlled = roster[0];
  if (controlled === undefined) throw new Error('test roster is empty');
  roster[0] = withPositions(controlled, ['PG', 'SG']);
  return roster;
}

describe('hoop legacy temporary position assignment', () => {
  it('offers injury cover at an off-primary guard spot and trades off the preferred role', () => {
    const roster = rosterWithControlled('injury');
    const incumbent = roster[1];
    if (incumbent === undefined) throw new Error('missing incumbent');
    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: roster[0]?.playerId ?? '',
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
      availability: availabilityOf(roster, new Set([incumbent.playerId])),
    });
    expect(plan).not.toBeNull();
    expect(plan?.preferredPosition).toBe('PG');
    expect(plan?.assignedPosition).toBe('SG');
    expect(plan?.need).toBe('injury-cover');
    expect(plan?.reason).toContain(incumbent.displayName);
    expect(plan?.options.map((option) => option.response)).toEqual([
      'accept-minutes',
      'request-other-role',
      'prefer-position',
    ]);
    const accepted = plan?.options.find((option) => option.response === 'accept-minutes');
    expect(accepted?.role.minutesPerGame).toBe(24);
    expect(accepted?.assignedPosition).toBe('SG');
    const preferred = plan?.options.find((option) => option.response === 'prefer-position');
    expect(preferred?.assignedPosition).toBeNull();
  });

  it('stays quiet when the off-primary spot already has healthy depth', () => {
    const roster = rosterWithControlled('crowded');
    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: roster[0]?.playerId ?? '',
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
    });
    expect(plan).toBeNull();
  });

  it('uses a healthy defensive matchup at an off-primary wing when depth is covered', () => {
    const roster = rosterWithControlled('matchup');
    const controlled = roster[0];
    if (controlled === undefined) throw new Error('missing controlled player');
    roster[0] = {
      ...withPositions(controlled, ['PG', 'SF']),
      ratings: { ...controlled.ratings, perimeterDefense: 80 },
    };
    const opponent = fullCourtTestRoster('opponent', 10, (index) => ({
      rating: 74,
      usageRate: index === 2 ? 30 : 18,
    }));
    const opponentStar = opponent[2];
    if (opponentStar === undefined) throw new Error('missing opponent star');
    opponent[2] = withPositions(opponentStar, ['SF']);

    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: controlled.playerId,
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
      opponent: {
        teamId: 'opponent-team',
        displayName: 'Rival Wings',
        roster: opponent,
        availability: availabilityOf(opponent),
      },
    });
    expect(plan?.assignedPosition).toBe('SF');
    expect(plan?.need).toBe('opponent-matchup');
    expect(plan?.reason).toContain(opponentStar.displayName);
    expect(plan?.reason).toContain('Rival Wings');
  });

  it('keeps an explicit SG primary when the canonical set sorts PG first', () => {
    const roster = rosterWithControlled('explicit-primary');
    const controlled = roster[0];
    const incumbent = roster[1];
    if (controlled === undefined || incumbent === undefined) throw new Error('missing roster');
    // The PG incumbent is out; the staff needs cover at PG, the secondary spot.
    roster[1] = withPositions(incumbent, ['PG']);
    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: controlled.playerId,
      preferredPosition: 'SG',
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
      availability: availabilityOf(roster, new Set([incumbent.playerId])),
    });
    expect(plan).not.toBeNull();
    expect(plan?.preferredPosition).toBe('SG');
    expect(plan?.assignedPosition).toBe('PG');
    expect(plan?.need).toBe('injury-cover');
    expect(plan?.tradeOff).toContain('preferred SG');
    expect(plan?.options.find((option) => option.response === 'prefer-position')?.label).toBe(
      'Stay at SG',
    );
  });

  it('falls back to the first canonical position when the saved primary is not playable', () => {
    const roster = rosterWithControlled('legacy-fallback');
    const incumbent = roster[1];
    if (incumbent === undefined) throw new Error('missing incumbent');
    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: roster[0]?.playerId ?? '',
      preferredPosition: 'C',
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
      availability: availabilityOf(roster, new Set([incumbent.playerId])),
    });
    // A save written before the primary was recorded has no reliable primary;
    // the shipped fallback is the first canonical playable position.
    expect(plan?.preferredPosition).toBe('PG');
    expect(plan?.assignedPosition).toBe('SG');
  });

  it('stays quiet for a one-position athlete even with an explicit primary', () => {
    const roster = rosterWithControlled('single-position');
    const controlled = roster[0];
    if (controlled === undefined) throw new Error('missing controlled player');
    roster[0] = withPositions(controlled, ['SG']);
    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: controlled.playerId,
      preferredPosition: 'SG',
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
    });
    expect(plan).toBeNull();
  });

  it('answers each response with the roster-fit coach reply and a legal starting slot', () => {
    const roster = rosterWithControlled('reply');
    const incumbent = roster[1];
    if (incumbent === undefined) throw new Error('missing incumbent');
    const plan = hoopLegacyPositionAssignmentPlan({
      controlledPlayerId: roster[0]?.playerId ?? '',
      role: { assignment: 'rotation', minutesPerGame: 20 },
      roster,
      availability: availabilityOf(roster, new Set([incumbent.playerId])),
    });
    if (plan === null) throw new Error('expected an assignment plan');
    const accepted = hoopLegacyPositionAssignmentResolution({
      plan,
      response: 'accept-minutes',
    });
    expect(accepted.assignedPosition).toBe('SG');
    expect(accepted.roleAfter.minutesPerGame).toBe(24);
    expect(accepted.coachResponse).toContain('SG');

    const preferred = hoopLegacyPositionAssignmentResolution({
      plan,
      response: 'prefer-position',
    });
    expect(preferred.assignedPosition).toBeNull();
    expect(preferred.roleAfter.minutesPerGame).toBeLessThan(accepted.roleAfter.minutesPerGame);

    const requested = hoopLegacyPositionAssignmentResolution({
      plan,
      response: 'request-other-role',
    });
    expect(requested.coachResponse.length).toBeGreaterThan(0);

    const startingFive = hoopLegacyPositionStartingFive({
      roster,
      playerId: roster[0]?.playerId ?? '',
      position: 'SG',
    });
    expect(startingFive?.[1]).toBe(roster[0]?.playerId);
    expect(new Set(startingFive ?? []).size).toBe(5);
  });
});
