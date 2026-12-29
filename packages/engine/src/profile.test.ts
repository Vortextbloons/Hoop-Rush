import { describe, expect, test } from 'bun:test';
import { PROFILE_SAVE_SCHEMA_VERSION, playerProfileSchema } from '@hoop-rush/data-contracts';
import { applyAchievementUnlocks, applyProfileGame, applyProfileMatch } from './profile.ts';

const baseProfile = playerProfileSchema.parse({
  saveSchemaVersion: PROFILE_SAVE_SCHEMA_VERSION,
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Player',
  avatar: 'initials',
  border: 'classic',
  nameColor: 'white',
  title: 'none',
  featuredAchievement: null,
  achievements: [],
  games: 0,
  wins: 0,
  streak: 0,
  bestStreak: 0,
  multiplayerStreak: 0,
});

describe('applyProfileGame', () => {
  test('counts games without mistaking games in one series for separate multiplayer matches', () => {
    let profile = baseProfile;
    for (let game = 1; game <= 5; game += 1) {
      const result = applyProfileGame(profile, { won: true, multiplayer: true, players: [] });
      profile = result.profile;
    }
    expect(profile.games).toBe(5);
    expect(profile.multiplayerStreak).toBe(0);
    expect(profile.achievements).not.toContain('built-different');
    expect(profile.achievements).toContain('first-multiplayer-win');
  });
});

describe('applyProfileMatch', () => {
  test('unlocks built-different at five straight multiplayer wins and resets on a loss', () => {
    let profile = baseProfile;
    for (let match = 1; match <= 4; match += 1) {
      const result = applyProfileMatch(profile, { won: true });
      profile = result.profile;
      expect(result.unlocked).toEqual([]);
    }
    const fifth = applyProfileMatch(profile, { won: true });
    profile = fifth.profile;
    expect(fifth.unlocked).toEqual(['built-different']);
    expect(profile.multiplayerStreak).toBe(5);
    expect(profile.achievements).toContain('built-different');

    const sixth = applyProfileMatch(profile, { won: true });
    expect(sixth.unlocked).toEqual([]);

    const loss = applyProfileMatch(sixth.profile, { won: false });
    expect(loss.profile.multiplayerStreak).toBe(0);
    expect(loss.unlocked).toEqual([]);
    expect(loss.profile.achievements).toContain('built-different');
  });
});

describe('applyAchievementUnlocks', () => {
  test('keeps the first moment and skips already-earned achievements', () => {
    const first = { id: 'wilt-chamberlain-mode' as const, evidence: '101 points' };
    const repeated = { id: 'wilt-chamberlain-mode' as const, evidence: '103 points' };
    const other = { id: 'brodie-mode' as const, evidence: 'Triple-double' };

    const applied = applyAchievementUnlocks(baseProfile, [first, repeated, other]);
    expect(applied.unlocked).toEqual(['wilt-chamberlain-mode', 'brodie-mode']);
    expect(applied.profile.achievements).toEqual(['wilt-chamberlain-mode', 'brodie-mode']);
    expect(applied.profile.achievementMoments).toEqual([first, other]);

    const retried = applyAchievementUnlocks(applied.profile, [repeated]);
    expect(retried.unlocked).toEqual([]);
    expect(retried.profile.achievementMoments).toEqual([first, other]);
  });

  test('records no moments when nothing is earned', () => {
    const applied = applyAchievementUnlocks(baseProfile, []);
    expect(applied.unlocked).toEqual([]);
    expect(applied.profile.achievements).toEqual([]);
    expect(applied.profile.achievementMoments).toEqual([]);
  });
});
