import { describe, expect, test } from 'bun:test';
import type { StorySpark } from '@hoop-rush/data-contracts';
import { buildTemplateFeed, parseWireFeedResponse } from './wire-feed.ts';

function spark(overrides: Partial<StorySpark> = {}): StorySpark {
  return {
    schemaVersion: 1,
    sparkId: 'test-spark-1',
    kind: 'monster-night',
    dramaScore: 70,
    title: 'Test erupts for 40',
    summary: 'Test scored 40 points in the win.',
    playerId: 'player-1',
    playerName: 'Test Player',
    teamId: 'team-00',
    teamName: 'Team 0',
    opponentTeamId: 'team-01',
    opponentTeamName: 'Team 1',
    gameIds: ['game-1'],
    slotRange: null,
    facts: { points: 40, won: true },
    ...overrides,
  };
}

describe('wire feed headlines', () => {
  test('ordinary template posts carry no mandatory headline', () => {
    const feed = buildTemplateFeed([spark()], 'modern');
    expect(feed.posts.length).toBeGreaterThan(0);
    expect(feed.posts.every((post) => !post.headline.includes('OVERREACTION ALERT'))).toBe(true);
    expect(feed.posts.some((post) => post.headline === '')).toBe(true);
  });

  test('AI responses with empty headlines pass validation', () => {
    const response = JSON.stringify({
      posts: [
        {
          persona: 'insider',
          sparkId: 'test-spark-1',
          playerName: 'Test Player',
          teamName: 'Team 0',
          headline: '',
          body: 'Test Player scored 40 points in the win.',
        },
      ],
    });
    const feed = parseWireFeedResponse(response, [spark()], 'modern', 'test-model');
    expect(feed.posts[0]?.headline).toBe('');
    expect(feed.posts[0]?.body).toContain('40');
  });
});
