import { describe, expect, test } from 'bun:test';
import type { StorySpark } from '@hoop-rush/data-contracts';
import {
  WireFeedValidationError,
  buildTemplateFeed,
  buildWirePrompt,
  formatWireFeed,
  heroDetailFor,
  parseWireFeedResponse,
} from './wire-feed.ts';

const SPARKS: StorySpark[] = [
  {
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
    facts: {
      points: 30,
      rebounds: 12,
      assists: 11,
      fieldGoalsMade: 12,
      fieldGoalsAttempted: 20,
      margin: -17,
      won: true,
    },
  },
  {
    schemaVersion: 1,
    sparkId: 'spark-slump-p-2-games-2-5',
    kind: 'slump',
    dramaScore: 81,
    title: 'Player Two shooting 16-for-56 over 4 games',
    summary: 'Player Two is cold: 16-for-56 from the field over four games.',
    playerId: 'p-2',
    playerName: 'Player Two',
    teamId: 'team-b',
    teamName: 'Team B',
    opponentTeamId: 'team-a',
    opponentTeamName: 'Team A',
    gameIds: ['game-2', 'game-3', 'game-4', 'game-5'],
    slotRange: { first: 2, last: 5 },
    facts: {
      games: 4,
      fieldGoalsMade: 16,
      fieldGoalsAttempted: 56,
      fieldGoalPct: 0.286,
      pointsPerGame: 12,
      teamWins: 1,
    },
  },
];

function validAiPosts() {
  return SPARKS.flatMap((spark) =>
    (
      ['insider', 'hot-take', 'stat-nerd', 'petty-fan', 'player-quote', 'captain-obvious'] as const
    ).map((persona) => ({
      persona,
      sparkId: spark.sparkId,
      playerName: spark.playerName,
      teamName: spark.teamName,
      headline: `Headline about ${String(spark.facts['points'] ?? spark.facts['fieldGoalsMade'])} things`,
      body: `Body for ${persona} with grounded numbers only.`,
    })),
  ).slice(0, 6);
}

describe('template wire feed', () => {
  test('covers all six personas in both era skins and stays grounded', () => {
    for (const era of ['modern', 'classic'] as const) {
      const feed = buildTemplateFeed(SPARKS, era);
      expect(feed.source).toBe('template');
      expect(feed.model).toBeNull();
      expect(feed.era).toBe(era);
      expect(feed.posts.map((post) => post.persona)).toEqual([
        'insider',
        'hot-take',
        'stat-nerd',
        'petty-fan',
        'player-quote',
        'captain-obvious',
      ]);
      expect(feed.posts.every((post) => post.era === era)).toBe(true);
      // The template feed itself must pass the AI grounding validator.
      const roundTripped = parseWireFeedResponse(
        JSON.stringify({ posts: feed.posts }),
        SPARKS,
        era,
        'test-model',
      );
      expect(roundTripped.posts).toHaveLength(6);
    }
    const modern = buildTemplateFeed(SPARKS, 'modern');
    const classic = buildTemplateFeed(SPARKS, 'classic');
    expect(modern.posts.some((post) => post.body.includes('#HoopWire'))).toBe(true);
    expect(
      classic.posts.some((post) => /back page|radio|LETTER/i.test(post.body + post.headline)),
    ).toBe(true);
    // Deterministic.
    expect(buildTemplateFeed(SPARKS, 'modern')).toEqual(modern);
    expect(formatWireFeed(modern)[0]).toContain('modern');
  });

  test('prompt assigns one slim spark per persona with tropes and no raw facts dump', () => {
    const { system, user } = buildWirePrompt(SPARKS, 'modern');
    expect(system).toContain('ONE absurd detail');
    expect(system).toContain('captain-obvious');
    expect(system).toContain('get ready to learn Chinese');
    expect(system).toContain('I owe');
    expect(system).toContain('what happened to the game I love');
    expect(system).toContain('Never invent career history');
    expect(system).toContain('46 pts');
    expect(system).toContain('must not repeat its headline');
    expect(system).toContain('only the most recent one');
    expect(user).toContain('captain-obvious -> spark');
    // The slump spark is multi-game, so its assignment must not name
    // the most recent opponent next to a four-game stretch.
    expect(user).toContain('opponent: various over the stretch');
    expect(user).toContain('hero detail:');
    expect(user).not.toContain('fieldGoalsAttempted');
    expect(user).not.toContain('"facts"');
    const baseSpark = SPARKS[0];
    if (baseSpark === undefined) throw new Error('missing spark fixture');
    const benchSpark: StorySpark = {
      ...baseSpark,
      kind: 'bench-heater',
      facts: { games: 3, pointsPerGame: 26.3, baselinePointsPerGame: 14.1, overallRating: 73 },
    };
    expect(heroDetailFor(benchSpark)).toContain('was at 14.1');
    expect(heroDetailFor(benchSpark)).not.toContain('baseline');
    expect(heroDetailFor(benchSpark)).not.toMatch(/\bOVR\b/i);
  });

  test('validator salvages posts with baseline, spelled numbers, or repeated headlines', () => {
    const withInsider = (body: string, headline?: string) =>
      validAiPosts().map((post, index) =>
        index === 0 ? { ...post, body, headline: headline ?? post.headline } : post,
      );
    const parse = (posts: ReturnType<typeof validAiPosts>) =>
      parseWireFeedResponse(JSON.stringify({ posts }), SPARKS, 'modern', 'm');

    const baselineFeed = parse(withInsider('Player One is up from a 9 baseline.'));
    expect(baselineFeed.source).toBe('mixed');
    expect(baselineFeed.posts[0]?.headline).toStartWith('BREAKING:');

    const ovrFeed = parse(withInsider('Player One (73 OVR) caught fire.'));
    expect(ovrFeed.source).toBe('mixed');
    expect(ovrFeed.posts[0]?.headline).toStartWith('BREAKING:');

    const spelledFeed = parse(withInsider('Player One scored thirty points.'));
    expect(spelledFeed.source).toBe('mixed');

    const repeatFeed = parse(
      withInsider(
        'Headline about 30 things and even more context here.',
        'Headline about 30 things',
      ),
    );
    expect(repeatFeed.source).toBe('mixed');
  });

  test('empty spark list yields an honest quiet-slate post', () => {
    const feed = buildTemplateFeed([], 'classic');
    expect(feed.posts).toHaveLength(1);
    expect(feed.posts[0]?.persona).toBe('insider');
    expect(feed.posts[0]?.sparkId).toBeNull();
  });

  test('never wraps chaos narrator text in quotes and prints PTS/G on bench heaters', () => {
    const base = SPARKS[0];
    if (base === undefined) throw new Error('missing spark fixture');
    const chaosSpark: StorySpark = {
      ...base,
      sparkId: 'spark-chaos-deck-p-1-game-1',
      kind: 'chaos-deck',
      facts: {
        ...base.facts,
        flavorNote: 'A clip of Player One is making the podcast rounds.',
        flavorOnly: true,
      },
    };
    const heaterSpark: StorySpark = {
      ...base,
      sparkId: 'spark-bench-heater-p-1-game-1',
      kind: 'bench-heater',
      facts: {
        games: 3,
        points: 49,
        pointsPerGame: 16.3,
        minutesPerGame: 16.2,
      },
    };
    const feed = buildTemplateFeed([heaterSpark, base, base, base, chaosSpark], 'modern');
    const quotePost = feed.posts.find((post) => post.persona === 'player-quote');
    expect(quotePost?.body).toContain('making the podcast rounds');
    expect(quotePost?.body).not.toContain('“');
    expect(quotePost?.body).not.toContain('”');
    const insiderPost = feed.posts.find((post) => post.persona === 'insider');
    expect(insiderPost?.sparkId).toBe(heaterSpark.sparkId);
    const heaterFeed = buildTemplateFeed([heaterSpark], 'modern');
    expect(heaterFeed.posts.find((post) => post.persona === 'petty-fan')?.body).toContain(
      '16.3 PTS/G',
    );
    expect(heaterFeed.posts.find((post) => post.persona === 'petty-fan')?.body).not.toContain(
      '49 PTS ·',
    );
  });
});

describe('wire feed grounding validator', () => {
  test('accepts a fenced, grounded AI response', () => {
    const posts = validAiPosts().map((post, index) =>
      index === 0
        ? {
            ...post,
            headline: '30 PTS in the books',
            body: 'Player One did 30 PTS and 12 REB of damage.',
          }
        : post,
    );
    const text = '```json\n' + JSON.stringify({ posts }) + '\n```';
    const feed = parseWireFeedResponse(text, SPARKS, 'modern', 'some-model');
    expect(feed.source).toBe('ai');
    expect(feed.model).toBe('some-model');
    expect(feed.posts).toHaveLength(6);
  });

  test('salvages valid posts and template-fills invalid or missing ones', () => {
    const invented = validAiPosts().map((post, index) =>
      index === 0 ? { ...post, body: 'He scored 87 points in a historic night.' } : post,
    );
    const salvaged = parseWireFeedResponse(
      JSON.stringify({ posts: invented }),
      SPARKS,
      'modern',
      'm',
    );
    expect(salvaged.source).toBe('mixed');
    expect(salvaged.posts).toHaveLength(6);
    // Insider was replaced by the template post, the rest stayed model-written.
    expect(salvaged.posts[0]?.headline).toStartWith('BREAKING:');
    expect(salvaged.posts[1]?.headline).toContain('Headline about');

    const unknownSpark = validAiPosts().map((post, index) =>
      index === 0 ? { ...post, sparkId: 'spark-does-not-exist' } : post,
    );
    expect(
      parseWireFeedResponse(JSON.stringify({ posts: unknownSpark }), SPARKS, 'modern', 'm').source,
    ).toBe('mixed');

    const wrongName = validAiPosts().map((post, index) =>
      index === 0 ? { ...post, playerName: 'Made Up Player' } : post,
    );
    expect(
      parseWireFeedResponse(JSON.stringify({ posts: wrongName }), SPARKS, 'modern', 'm').posts[0]
        ?.playerName,
    ).toBe('Player One');

    const missingPersona = validAiPosts().slice(0, 4);
    const filled = parseWireFeedResponse(
      JSON.stringify({ posts: missingPersona }),
      SPARKS,
      'modern',
      'm',
    );
    expect(filled.source).toBe('mixed');
    expect(filled.posts).toHaveLength(6);
    expect(filled.posts[4]?.headline).toContain('Postgame');

    // Every post invalid still throws, with the first grounding error.
    const allBad = validAiPosts().map((post) => ({ ...post, body: 'He scored 87 points.' }));
    expect(() =>
      parseWireFeedResponse(JSON.stringify({ posts: allBad }), SPARKS, 'modern', 'm'),
    ).toThrow(/ungrounded/);

    expect(() => parseWireFeedResponse('no json here', SPARKS, 'modern', 'm')).toThrow(
      WireFeedValidationError,
    );
  });

  test('accepts margin written as a positive loss and hyphenated shooting lines', () => {
    const posts = validAiPosts().map((post, index) =>
      index === 0
        ? {
            ...post,
            body: 'Player One scored 30 in a 17-point loss over three games, going 12-for-20.',
          }
        : post,
    );
    const feed = parseWireFeedResponse(JSON.stringify({ posts }), SPARKS, 'modern', 'm');
    expect(feed.source).toBe('ai');
  });

  test('allows percentage renderings of fractional facts', () => {
    const posts = validAiPosts().map((post, index) =>
      index === 0
        ? {
            ...post,
            sparkId: SPARKS[1]?.sparkId ?? null,
            playerName: 'Player Two',
            teamName: 'Team B',
            headline: 'Cold shooting',
            body: 'Player Two shot 28.6% from the field over the stretch.',
          }
        : post,
    );
    // 0.286 fact -> 28.6% is a rendering of the same number (29 via variants).
    expect(() =>
      parseWireFeedResponse(JSON.stringify({ posts }), SPARKS, 'modern', 'm'),
    ).not.toThrow();
  });
});
