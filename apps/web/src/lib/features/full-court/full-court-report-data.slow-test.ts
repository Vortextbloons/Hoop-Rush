import { describe, expect, test } from 'bun:test';
import {
  CAP_RUSH_CONFERENCE_GAMES_PER_TEAM,
  type FullCourtSeasonScore,
} from '@hoop-rush/data-contracts';
import {
  buildFullCourtAwards,
  buildFullCourtPlayerSeasonStats,
  createEngineContext,
  createFullCourtSeasonCheckpoint,
  fullCourtStandings,
  lockFullCourtRegularSeason,
  simulateFullCourtSeasonSlot,
} from '@hoop-rush/engine';
import { fullCourtTestSeasonLock } from './full-court-test-support.ts';

describe('final report rebuild', () => {
  test('saved season rows reproduce standings, players, and awards', () => {
    const lock = fullCourtTestSeasonLock();
    const context = createEngineContext();
    let checkpoint = createFullCourtSeasonCheckpoint(lock);
    const scores: FullCourtSeasonScore[] = [];
    for (let slot = 1; slot <= CAP_RUSH_CONFERENCE_GAMES_PER_TEAM; slot += 1) {
      const outcome = simulateFullCourtSeasonSlot(lock, checkpoint, context, {});
      if (outcome.kind !== 'simulated') break;
      checkpoint = outcome.checkpoint;
      scores.push(...outcome.scores);
    }
    expect(checkpoint.completedThroughSlot).toBe(CAP_RUSH_CONFERENCE_GAMES_PER_TEAM);

    const rebuilt = lockFullCourtRegularSeason(lock.season);
    expect(rebuilt.digest).toBe(lock.digest);

    const standings = fullCourtStandings(lock.season.teams, scores);
    expect(standings.west.length + standings.east.length).toBe(30);

    const rows = buildFullCourtPlayerSeasonStats({ teams: lock.season.teams, scores });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.games > 0)).toBe(true);
    expect(new Set(rows.map((row) => `${row.teamId}::${row.playerId}`)).size).toBe(rows.length);
    expect(new Set(rows.map((row) => row.playerId)).size).toBeLessThan(rows.length);
    expect(rows.every((row) => row.games <= CAP_RUSH_CONFERENCE_GAMES_PER_TEAM)).toBe(true);

    const awards = buildFullCourtAwards({
      teams: lock.season.teams,
      regularScores: scores,
      standings,
      completedSlots: checkpoint.completedThroughSlot,
    });
    expect(awards.hasPlayerStats).toBe(true);
    expect(awards.regularComplete).toBe(true);
    expect(awards.mvp.winner).not.toBeNull();
    expect(awards.sixthMan.winner).not.toBeNull();
  }, 900000);
});
