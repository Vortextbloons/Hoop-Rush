import { describe, expect, test } from 'bun:test';
import {
  storySparkReportSchema,
  storySparkSchema,
  wireFeedSchema,
  type StorySpark,
  type WireFeed,
} from './story-sparks.ts';

const SPARK: StorySpark = {
  schemaVersion: 1,
  sparkId: 'spark-triple-double-p-1-game-1',
  kind: 'triple-double',
  dramaScore: 74,
  title: '30 PTS · 12 REB · 11 AST vs Team B',
  summary: 'Player One posted 30 points, 12 rebounds and 11 assists against Team B.',
  playerId: 'p-1',
  playerName: 'Player One',
  teamId: 'team-a',
  teamName: 'Team A',
  opponentTeamId: 'team-b',
  opponentTeamName: 'Team B',
  gameIds: ['game-1'],
  slotRange: { first: 1, last: 1 },
  facts: { points: 30, rebounds: 12, assists: 11, won: true },
};

describe('story spark schema', () => {
  test('accepts a compact factual spark and a top-5 report', () => {
    expect(storySparkSchema.parse(SPARK)).toEqual(SPARK);
    expect(
      storySparkReportSchema.parse({
        schemaVersion: 1,
        scenarioId: '1995-96-bulls',
        seasonKey: '1995-96',
        eraId: '1990s',
        runSeed: '0123456789abcdef',
        gamesScanned: 0,
        slotsScanned: 0,
        sparks: [SPARK],
      }).sparks,
    ).toHaveLength(1);
  });

  test('rejects out-of-range drama, unknown kinds, nested facts, and inverted slots', () => {
    expect(storySparkSchema.safeParse({ ...SPARK, dramaScore: 101 }).success).toBe(false);
    expect(storySparkSchema.safeParse({ ...SPARK, dramaScore: 74.5 }).success).toBe(false);
    expect(storySparkSchema.safeParse({ ...SPARK, kind: 'viral-moment' }).success).toBe(false);
    expect(
      storySparkSchema.safeParse({ ...SPARK, facts: { nested: { points: 30 } } }).success,
    ).toBe(false);
    expect(
      storySparkSchema.safeParse({
        ...SPARK,
        facts: { points: Number.POSITIVE_INFINITY },
      }).success,
    ).toBe(false);
    expect(storySparkSchema.safeParse({ ...SPARK, slotRange: { first: 9, last: 2 } }).success).toBe(
      false,
    );
    expect(storySparkSchema.safeParse({ ...SPARK, gameIds: [] }).success).toBe(false);
    expect(storySparkSchema.safeParse({ ...SPARK, playerId: null, teamId: null }).success).toBe(
      false,
    );
  });

  test('report caps the spark list at five', () => {
    const sparks = Array.from({ length: 6 }, (_, index) => ({
      ...SPARK,
      sparkId: `spark-${String(index)}`,
    }));
    expect(
      storySparkReportSchema.safeParse({
        schemaVersion: 1,
        scenarioId: null,
        seasonKey: null,
        eraId: null,
        runSeed: null,
        gamesScanned: 6,
        slotsScanned: 6,
        sparks,
      }).success,
    ).toBe(false);
  });
});

describe('wire feed schema', () => {
  test('accepts a five-voice feed and rejects bad persona or era skins', () => {
    const feed: WireFeed = {
      schemaVersion: 1,
      era: 'modern',
      source: 'template',
      model: null,
      posts: [
        {
          persona: 'insider',
          era: 'modern',
          sparkId: SPARK.sparkId,
          playerName: 'Player One',
          teamName: 'Team A',
          headline: 'Triple-double in the books',
          body: 'Player One did it again.',
        },
      ],
    };
    expect(wireFeedSchema.parse(feed)).toEqual(feed);
    expect(
      wireFeedSchema.safeParse({
        ...feed,
        posts: [{ ...feed.posts[0], persona: 'podcaster' }],
      }).success,
    ).toBe(false);
    expect(
      wireFeedSchema.safeParse({
        ...feed,
        posts: [{ ...feed.posts[0], era: 'future' }],
      }).success,
    ).toBe(false);
    expect(wireFeedSchema.safeParse({ ...feed, posts: [] }).success).toBe(false);
  });
});
