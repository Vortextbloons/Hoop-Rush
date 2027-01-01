import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { seedFromString, seedSchema } from '@hoop-rush/data-contracts';
import { buildPlayerReactions } from './lab-franchise-universe.ts';
import { buildCustomUniverseLeague, customRosterFileSchema, loadCustomRosterFile } from './lab-franchise-universe-roster.ts';
import { loadFixture } from './sim.ts';

const SEED = seedSchema.parse(seedFromString('lab-roster-test'));
const NOW_ISO = '2026-01-01T00:00:00.000Z';
const EXAMPLE_ROSTER = resolve(import.meta.dir, '../fixtures/custom-roster.example.json');

describe('custom roster file', () => {
  test('builds the example league with overrides, fillers, and protections', () => {
    const built = buildCustomUniverseLeague({
      roster: loadCustomRosterFile(EXAMPLE_ROSTER),
      seed: SEED,
      years: 1,
      variant: 'franchise',
      persistedMorale: true,
      nowIso: NOW_ISO,
    });
    expect(String(built.state.userTeamId)).toBe('hawks');
    expect(built.state.teams).toHaveLength(6);
    expect(built.customPlayerCount).toBe(5);
    expect(built.filledPlayerCount).toBeGreaterThan(0);

    const star = built.state.players.find((player) => player.displayName === 'Disgruntled Star');
    expect(star?.detailedRatings.threePoint).toBe(90);
    expect(star?.starPatience).toBe(28);
    // The fixture asks for an 88-overall star (with 3PT/inside overrides on
    // top); the summary must land on the calibrated displayed scale, not
    // the ~20-points-lower raw progression scale.
    expect(star?.summaryRatings.overallRating).toBeGreaterThanOrEqual(85);

    const prospect = built.state.players.find((player) => player.displayName === 'Young Prospect');
    expect(prospect?.isRookie).toBe(true);
    expect(prospect?.potentialOverall).toBe(88);

    for (const team of built.state.teams) {
      const rostered = built.state.players.filter((player) => player.teamId === team.teamId);
      expect(rostered.length).toBeGreaterThanOrEqual(12);
    }
    // protectedPlayerNames + protectFromTrade on the user team
    expect(built.protectedPlayerIds).toHaveLength(2);
  });

  test('a one-player spec file gets a full filled league', () => {
    const roster = customRosterFileSchema.parse({
      userTeamId: 'lakers',
      teamCount: 6,
      players: [{ displayName: 'Solo Star', teamId: 'lakers', primaryPosition: 'PG', overall: 90 }],
    });
    const built = buildCustomUniverseLeague({
      roster,
      seed: SEED,
      years: 1,
      variant: 'franchise',
      persistedMorale: false,
      nowIso: NOW_ISO,
    });
    const star = built.state.players.find((player) => player.displayName === 'Solo Star');
    // No rating overrides: the requested overall is hit exactly.
    expect(star?.summaryRatings.overallRating).toBe(90);
    expect(String(star?.teamId)).toBe('lakers');
    expect(star?.positions.primary).toBe('PG');
    expect(built.state.teams).toHaveLength(6);
    expect(built.state.players.length).toBe(72);
  });

  test('rejects players on unknown teams', () => {
    const roster = customRosterFileSchema.parse({
      userTeamId: 'hawks',
      teams: [
        { teamId: 'hawks', conference: 'east' },
        { teamId: 'celtics', conference: 'east' },
        { teamId: 'knicks', conference: 'east' },
        { teamId: 'lakers', conference: 'west' },
        { teamId: 'nuggets', conference: 'west' },
        { teamId: 'suns', conference: 'west' },
      ],
      players: [{ displayName: 'Nowhere Man', teamId: 'warriors', overall: 80 }],
    });
    expect(() => buildCustomUniverseLeague({ roster, seed: SEED, years: 1, persistedMorale: true, nowIso: NOW_ISO })).toThrow(
      '--roster: players[0] references team warriors',
    );
  });

  test('player reactions expose patience band and morale for the user team', () => {
    const built = buildCustomUniverseLeague({
      roster: loadCustomRosterFile(EXAMPLE_ROSTER),
      seed: SEED,
      years: 1,
      variant: 'franchise',
      persistedMorale: true,
      nowIso: NOW_ISO,
    });
    const reactions = buildPlayerReactions(built.state);
    expect(reactions.userTeam.length).toBe(12);
    const star = reactions.userTeam.find((reaction) => reaction.displayName === 'Disgruntled Star');
    expect(star?.starPatience).toBe(28);
    expect(star?.patienceBand).toBe('extension-refusal');
    // Pre-season: persisted mood is assigned by the first simulated slot,
    // so the reaction snapshot reports null rather than inventing a mood.
    expect(star?.persistedMood).toBeNull();
    expect(star?.morale).toBeGreaterThanOrEqual(0);
    expect(reactions.counts.userTeamPlayers).toBe(12);
  });
});

describe('relative path resolution', () => {
  test('repo-root-relative roster paths work from the CLI package cwd', () => {
    const cwd = process.cwd();
    try {
      // `bun run hoop-rush` executes with tools/cli as cwd.
      process.chdir(resolve(import.meta.dir, '../..'));
      const roster = loadCustomRosterFile('tools/cli/src/fixtures/custom-roster.example.json');
      expect(roster.players).toHaveLength(5);
      const fixture = loadFixture('tools/cli/src/fixtures/equal.json');
      expect(fixture.fixtureId).toBe('equal');
    } finally {
      process.chdir(cwd);
    }
  });
});

describe('sim fixture by path', () => {
  test('loads a custom fixture file by .json path', () => {
    const fixture = loadFixture(resolve(import.meta.dir, '../fixtures/equal.json'));
    expect(fixture.fixtureId).toBe('equal');
    expect(fixture.home.players).toHaveLength(5);
  });

  test('catalog ids still load, unknown ids still fail', () => {
    expect(loadFixture('equal').fixtureId).toBe('equal');
    expect(() => loadFixture('does-not-exist')).toThrow('fixture not found');
  });
});
