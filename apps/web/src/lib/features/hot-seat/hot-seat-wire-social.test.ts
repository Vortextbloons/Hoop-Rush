import { describe, expect, test } from 'bun:test';
import type { WireFeedPost } from '@hoop-rush/data-contracts';
import {
  findWireTeam,
  formatSocialCount,
  hashtagsInText,
  personasInFeed,
  wireEngagementForPost,
  wireHeatLabel,
  wirePostAgeLabel,
  wireRepliesForPost,
  wireTrendingTopics,
} from './hot-seat-wire-social.js';

function post(overrides: Partial<WireFeedPost> = {}): WireFeedPost {
  return {
    persona: 'hot-take',
    era: 'modern',
    sparkId: 'spark-1',
    playerName: 'Test Player',
    teamName: 'Philadelphia 76ers',
    headline: 'Shocking trade rocks the league',
    body: 'Fans are losing it about the #Process debate tonight.',
    ...overrides,
  };
}

describe('wire engagement', () => {
  test('is deterministic for the same post', () => {
    expect(wireEngagementForPost(post())).toEqual(wireEngagementForPost(post()));
  });

  test('differs across personas and spark ids', () => {
    const base = wireEngagementForPost(post());
    expect(wireEngagementForPost(post({ persona: 'captain-obvious' }))).not.toEqual(base);
    expect(wireEngagementForPost(post({ sparkId: 'spark-2' }))).not.toEqual(base);
  });

  test('hot takes out-engage captain-obvious posts on average', () => {
    const loud = wireEngagementForPost(post({ persona: 'hot-take' }));
    const quiet = wireEngagementForPost(post({ persona: 'captain-obvious' }));
    expect(loud.likes).toBeGreaterThan(quiet.likes);
    expect(loud.views).toBeGreaterThan(quiet.views);
  });

  test('heat label climbs with engagement', () => {
    expect(wireHeatLabel({ likes: 10, reposts: 2, replies: 1, views: 100 })).toBe('Quiet');
    expect(wireHeatLabel({ likes: 9000, reposts: 800, replies: 400, views: 9000 })).toBe(
      'Meltdown',
    );
  });
});

describe('formatSocialCount', () => {
  test('formats boundary counts X-style', () => {
    expect(formatSocialCount(0)).toBe('0');
    expect(formatSocialCount(999)).toBe('999');
    expect(formatSocialCount(1000)).toBe('1K');
    expect(formatSocialCount(1250)).toBe('1.3K');
    expect(formatSocialCount(42000)).toBe('42K');
    expect(formatSocialCount(185000)).toBe('185K');
    expect(formatSocialCount(1_250_000)).toBe('1.3M');
  });
});

describe('wire topics and replies', () => {
  test('extracts hashtags from text', () => {
    expect(hashtagsInText('All about #TrustTheProcess and #NBA today')).toEqual([
      '#TrustTheProcess',
      '#NBA',
    ]);
    expect(hashtagsInText('no tags here')).toEqual([]);
  });

  test('aggregates trending topics with hashtags weighing double', () => {
    const topics = wireTrendingTopics([
      post(),
      post({ sparkId: 'spark-2', headline: 'More #Process takes' }),
    ]);
    expect(topics[0]?.label).toBe('#Process');
    expect(topics.some((topic) => topic.label === 'Philadelphia 76ers')).toBe(true);
    expect(topics.some((topic) => topic.label === 'Test Player')).toBe(true);
  });

  test('returns two distinct deterministic replies with persona avatars', () => {
    const replies = wireRepliesForPost(post());
    expect(replies).toHaveLength(2);
    expect(replies[0]?.text).not.toBe(replies[1]?.text);
    expect(replies[0]?.persona).toBeTruthy();
    expect(wireRepliesForPost(post())).toEqual(replies);
  });

  test('assigns a stable relative timestamp per post', () => {
    expect(wirePostAgeLabel(post())).toBe(wirePostAgeLabel(post()));
    expect(wirePostAgeLabel(post()).length).toBeGreaterThan(0);
    expect(wirePostAgeLabel(post({ sparkId: 'spark-2' })).length).toBeGreaterThan(0);
  });

  test('lists personas in first-seen order', () => {
    expect(
      personasInFeed([
        post({ persona: 'stat-nerd' }),
        post({ sparkId: 's2', persona: 'insider' }),
        post({ sparkId: 's3', persona: 'stat-nerd' }),
      ]),
    ).toEqual(['stat-nerd', 'insider']);
  });

  test('matches a post team name back to a league team', () => {
    const teams = [
      { teamId: 'phi', displayName: 'Philadelphia 76ers' },
      { teamId: 'den', displayName: 'Denver Nuggets' },
    ];
    expect(findWireTeam(teams, 'Philadelphia 76ers')?.teamId).toBe('phi');
    expect(findWireTeam(teams, 'the Denver Nuggets!')?.teamId).toBe('den');
    expect(findWireTeam(teams, null)).toBeNull();
    expect(findWireTeam(teams, 'Expansion Unknowns')).toBeNull();
  });
});
