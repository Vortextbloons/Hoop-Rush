import { describe, expect, it } from 'bun:test';
import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import { createEngineContext } from '../../sim/kernel.ts';
import { checkFullCourtGameResult, runFullCourtGame } from './game.ts';
import { fullCourtTestInput, fullCourtTestRoster } from './game-test-support.ts';
import {
  fullCourtFilmAvailable,
  fullCourtFilmAvailablePlayoffs,
  fullCourtInsuranceAvailable,
  fullCourtInsuranceAvailablePlayoffs,
  fullCourtPerkHealth,
  withFullCourtPerkTeamEffects,
} from './perks.ts';

function player(roster: readonly SimulationPlayer[], index: number): SimulationPlayer {
  const found = roster[index];
  if (found === undefined) throw new Error('missing test player');
  return found;
}

describe('full court perk effects', () => {
  it('reduces turnovers with the Fundamentals camp focus', () => {
    const roster = fullCourtTestRoster('camp', 8);
    const before = player(roster, 0).tendencies.turnoverRate;
    const after = withFullCourtPerkTeamEffects(
      { teamId: 'user', displayName: 'User', roster },
      { campFocus: 'fundamentals' },
      'user',
    );
    expect(player(after.roster, 0).tendencies.turnoverRate).toBeCloseTo(before * 0.92, 6);
  });

  it('adds passing and ball movement with the Chemistry camp focus', () => {
    const roster = fullCourtTestRoster('chem', 8);
    const before = player(roster, 0);
    const after = withFullCourtPerkTeamEffects(
      { teamId: 'user', displayName: 'User', roster },
      { campFocus: 'chemistry' },
      'user',
    );
    expect(player(after.roster, 0).ratings.passing).toBe(before.ratings.passing + 2);
    expect(player(after.roster, 0).tendencies.passRate).toBeCloseTo(
      before.tendencies.passRate * 1.05,
      6,
    );
  });

  it('drops the weakest high-minute shooter by six three-point rating', () => {
    const roster = fullCourtTestRoster('film', 8);
    const weak = player(roster, 2);
    const withWeakShooter = roster.map((entry, index) =>
      index === 2 ? { ...weak, ratings: { ...weak.ratings, threePoint: 52 } } : entry,
    );
    const after = withFullCourtPerkTeamEffects(
      { teamId: 'opponent', displayName: 'Opponent', roster: withWeakShooter },
      { filmExploit: 'dare-shooter' },
      'opponent',
    );
    expect(player(after.roster, 2).ratings.threePoint).toBe(46);
  });

  it('raises ball-handler turnovers with the pick-and-roll exploit', () => {
    const roster = fullCourtTestRoster('pnr', 8, () => ({ usageRate: 28 }));
    const before = player(roster, 0).tendencies.turnoverRate;
    const after = withFullCourtPerkTeamEffects(
      { teamId: 'opponent', displayName: 'Opponent', roster },
      { filmExploit: 'ice-pick-and-roll' },
      'opponent',
    );
    expect(player(after.roster, 0).tendencies.turnoverRate).toBe(before + 3);
  });

  it('trades transition defense for offensive rebounding on the glass', () => {
    const roster = fullCourtTestRoster('glass', 8);
    const before = player(roster, 0);
    const after = withFullCourtPerkTeamEffects(
      { teamId: 'user', displayName: 'User', roster },
      { filmExploit: 'crash-glass' },
      'user',
    );
    expect(player(after.roster, 0).ratings.offensiveRebound).toBe(
      before.ratings.offensiveRebound + 5,
    );
    expect(player(after.roster, 0).ratings.perimeterDefense).toBe(
      before.ratings.perimeterDefense - 2,
    );
  });

  it('makes opponents shoot worse from the line and turn it over at home', () => {
    const roster = fullCourtTestRoster('home', 8);
    const before = player(roster, 0);
    const after = withFullCourtPerkTeamEffects(
      { teamId: 'opponent', displayName: 'Opponent', roster },
      { homeFortress: true },
      'opponent',
    );
    expect(player(after.roster, 0).ratings.freeThrow).toBe(before.ratings.freeThrow - 3);
    expect(player(after.roster, 0).tendencies.turnoverRate).toBe(
      before.tendencies.turnoverRate + 3,
    );
  });

  it('stacks recovery perks but clamps them', () => {
    expect(fullCourtPerkHealth({ sportsScience: true }, 'user', false)).toMatchObject({
      recoveryScale: 1.25,
      workloadScale: 0.9,
      injuryShield: false,
    });
    const stacked = fullCourtPerkHealth(
      { sportsScience: true, campFocus: 'conditioning' },
      'user',
      false,
    );
    expect(stacked?.recoveryScale).toBe(1.5);
    expect(stacked?.workloadScale).toBe(0.81);
  });

  it('adds a recovery day only for the user at home', () => {
    expect(fullCourtPerkHealth({ homeFortress: true }, 'user', true)).toMatchObject({
      recoveryDaysBonus: 1,
    });
    expect(fullCourtPerkHealth({ homeFortress: true }, 'user', false)).toBeUndefined();
    expect(fullCourtPerkHealth({ homeFortress: true }, 'opponent', true)).toBeUndefined();
  });

  it('refreshes insurance every 20 games or 6 playoff games', () => {
    expect(fullCourtInsuranceAvailable(undefined, 1)).toBe(true);
    expect(fullCourtInsuranceAvailable(1, 20)).toBe(false);
    expect(fullCourtInsuranceAvailable(1, 21)).toBe(true);
    expect(fullCourtInsuranceAvailablePlayoffs(undefined, 0)).toBe(true);
    expect(fullCourtInsuranceAvailablePlayoffs(0, 5)).toBe(false);
    expect(fullCourtInsuranceAvailablePlayoffs(0, 6)).toBe(true);
  });

  it('refreshes film every 10 games or once per playoff series', () => {
    expect(fullCourtFilmAvailable(undefined, 1)).toBe(true);
    expect(fullCourtFilmAvailable(1, 10)).toBe(false);
    expect(fullCourtFilmAvailable(1, 11)).toBe(true);
    expect(fullCourtFilmAvailablePlayoffs(undefined, 'fcp-1-0')).toBe(true);
    expect(fullCourtFilmAvailablePlayoffs(['fcp-1-0'], 'fcp-1-0')).toBe(false);
    expect(fullCourtFilmAvailablePlayoffs(['fcp-1-0'], 'fcp-2-0')).toBe(true);
  });

  it('keeps game accounting and seeded results stable with every perk active', () => {
    const homeRoster = fullCourtTestRoster('perk-game-home', 8);
    const awayRoster = fullCourtTestRoster('perk-game-away', 8, () => ({ rating: 72 }));
    const game = fullCourtTestInput({ seed: 'perk-game', homeRoster, awayRoster });
    const effects = {
      campFocus: 'chemistry' as const,
      sportsScience: true,
      homeFortress: true,
      insurance: true,
      filmExploit: 'dare-shooter' as const,
    };
    const perkGame = {
      ...game,
      home: withFullCourtPerkTeamEffects(game.home, effects, 'user'),
      away: withFullCourtPerkTeamEffects(game.away, effects, 'opponent'),
    };
    const context = createEngineContext();
    const first = runFullCourtGame(perkGame, context);
    const second = runFullCourtGame(perkGame, context);
    expect(checkFullCourtGameResult(first.result)).toEqual([]);
    expect(second.result).toEqual(first.result);
  });
});
