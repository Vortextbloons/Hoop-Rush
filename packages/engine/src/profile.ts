import type { AchievementId, AchievementUnlock, PlayerProfile } from '@hoop-rush/data-contracts';

export interface ProfileGameFacts {
  won: boolean;
  multiplayer: boolean;
  players: readonly { points: number; assists: number; steals: number; blocks: number }[];
}

export interface ProfileMutation {
  profile: PlayerProfile;
  unlocked: AchievementId[];
}

export function applyProfileGame(profile: PlayerProfile, facts: ProfileGameFacts): ProfileMutation {
  const streak = facts.won ? profile.streak + 1 : 0;
  const earned: AchievementId[] = ['welcome'];
  if (facts.multiplayer && facts.won) earned.push('first-multiplayer-win');
  if (facts.players.some((player) => player.steals >= 3)) earned.push('hands-off');
  if (facts.players.some((player) => player.blocks >= 3)) earned.push('no-easy-buckets');
  if (facts.won && facts.players.some((player) => player.assists >= 8 && player.points < 5))
    earned.push('silent-carry');
  const unlocked = earned.filter((id) => !profile.achievements.includes(id));
  return {
    profile: {
      ...profile,
      games: profile.games + 1,
      wins: profile.wins + Number(facts.won),
      streak,
      bestStreak: Math.max(profile.bestStreak, streak),
      achievements: [...profile.achievements, ...unlocked],
    },
    unlocked,
  };
}

/** Folds one completed multiplayer match into the profile's win streak. */
export function applyProfileMatch(
  profile: PlayerProfile,
  facts: { won: boolean },
): ProfileMutation {
  const multiplayerStreak = facts.won ? profile.multiplayerStreak + 1 : 0;
  const unlocked: AchievementId[] =
    multiplayerStreak >= 5 && !profile.achievements.includes('built-different')
      ? ['built-different']
      : [];
  return {
    profile: {
      ...profile,
      multiplayerStreak,
      achievements: [...profile.achievements, ...unlocked],
    },
    unlocked,
  };
}

/**
 * Applies achievement unlocks to a profile. The first moment recorded for an
 * achievement wins: already-earned ids and repeats inside one candidate list
 * are dropped, so retrying an event never rewrites its evidence.
 */
export function applyAchievementUnlocks(
  profile: PlayerProfile,
  candidates: readonly AchievementUnlock[],
): ProfileMutation {
  const earned = new Set(profile.achievements);
  const moments = candidates.filter(({ id }) => {
    if (earned.has(id)) return false;
    earned.add(id);
    return true;
  });
  return {
    profile: {
      ...profile,
      achievements: [...earned],
      achievementMoments: [...(profile.achievementMoments ?? []), ...moments],
    },
    unlocked: moments.map(({ id }) => id),
  };
}
