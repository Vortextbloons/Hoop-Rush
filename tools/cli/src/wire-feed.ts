import { z } from 'zod';
import {
  WIRE_PERSONAS,
  wireEraSchema,
  wireFeedSchema,
  wirePersonaSchema,
  type StorySpark,
  type WireEra,
  type WireFeed,
  type WireFeedPost,
  type WirePersona,
} from '@hoop-rush/data-contracts';

export { WIRE_PERSONAS };
export type { WireEra, WireFeed, WireFeedPost, WirePersona };

export const WIRE_PERSONA_LABELS: Record<WirePersona, string> = {
  insider: 'The Insider',
  'hot-take': 'The Hot-Take Screamer',
  'stat-nerd': 'The Stat Nerd',
  'petty-fan': 'Petty Fan / Burner Account',
  'player-quote': 'Player / Coach Quote',
  'captain-obvious': 'Captain Obvious',
};

export class WireFeedValidationError extends Error {}

const fit = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;

function factLine(spark: StorySpark): string {
  const facts = spark.facts;
  const parts: string[] = [];
  const num = (key: string): number | null => {
    const value = facts[key];
    return typeof value === 'number' ? value : null;
  };
  const multiGame =
    spark.kind === 'bench-heater' || spark.kind === 'slump' || spark.kind === 'minutes-drama';
  if (!multiGame && num('points') !== null) parts.push(`${String(num('points'))} PTS`);
  if (num('rebounds') !== null) parts.push(`${String(num('rebounds'))} REB`);
  if (num('assists') !== null) parts.push(`${String(num('assists'))} AST`);
  if (num('steals') !== null) parts.push(`${String(num('steals'))} STL`);
  if (num('blocks') !== null) parts.push(`${String(num('blocks'))} BLK`);
  if (num('fieldGoalsMade') !== null && num('fieldGoalsAttempted') !== null) {
    parts.push(`${String(num('fieldGoalsMade'))}/${String(num('fieldGoalsAttempted'))} FG`);
  }
  if ((multiGame || num('points') === null) && num('pointsPerGame') !== null) {
    parts.push(`${String(num('pointsPerGame'))} PTS/G`);
  }
  if (num('minutesPerGame') !== null) parts.push(`${String(num('minutesPerGame'))} MPG`);
  if (num('wins') !== null && num('losses') !== null) {
    parts.push(`${String(num('wins'))}-${String(num('losses'))} record`);
  }
  if (num('winPace82') !== null) parts.push(`${String(num('winPace82'))}-win pace`);
  return parts.join(' · ') || spark.title;
}

const QUOTES: Record<string, readonly string[]> = {
  won: [
    'We did our job. Somebody else can do the talking.',
    'Film does not lie, and neither does the scoreboard. Next question.',
  ],
  lost: [
    'We saw the film. Nobody in that locker room is running from that one.',
    'That one is on us. We will answer it on the floor.',
  ],
  drama: [
    'Ask me again after the next win. Actually, ask me anyway.',
    'I said what I said. Box score says the rest.',
  ],
};

function quoteFor(spark: StorySpark): string {
  const pool =
    spark.facts.won === true
      ? QUOTES['won']
      : spark.facts.won === false
        ? QUOTES['lost']
        : QUOTES['drama'];
  const index = Math.abs(spark.sparkId.length) % (pool?.length ?? 1);
  return pool?.[index] ?? 'No comment beyond the box score.';
}

/**
 * The one absurd detail a post is allowed to build on. Deliberately
 * narrow: the model gets this and a result line, not the full box score,
 * so posts come out like fan posts instead of stat recitals.
 */
export function heroDetailFor(spark: StorySpark): string {
  const facts = spark.facts;
  const num = (key: string): number | null => {
    const value = facts[key];
    return typeof value === 'number' ? value : null;
  };
  const points = num('points');
  const shooting =
    num('fieldGoalsMade') !== null && num('fieldGoalsAttempted') !== null
      ? ` on ${String(num('fieldGoalsMade'))}-for-${String(num('fieldGoalsAttempted'))}`
      : '';
  switch (spark.kind) {
    case 'empty-stats':
      return `${String(points)} points in a ${String(Math.abs(num('margin') ?? 0))}-point loss${shooting}`;
    case 'triple-double':
      return `${String(points)} PTS, ${String(num('rebounds'))} REB, ${String(num('assists'))} AST triple-double`;
    case 'monster-night': {
      const blocks = num('blocks');
      const steals = num('steals');
      if (blocks !== null && blocks >= 5)
        return `${String(points)} points with ${String(blocks)} blocks`;
      if (steals !== null && steals >= 4)
        return `${String(points)} points with ${String(steals)} steals`;
      return `${String(points)} points${shooting}`;
    }
    case 'revenge-game':
      return `${String(points)} points after averaging ${String(num('priorPointsPerGameVsOpponent'))} against ${spark.opponentTeamName ?? 'them'}`;
    case 'bench-heater':
      return `${String(num('pointsPerGame'))} a game over ${String(num('games'))} games off the bench (was at ${String(num('baselinePointsPerGame'))} a game before)`;
    case 'slump':
      return `${String(num('fieldGoalsMade'))}-for-${String(num('fieldGoalsAttempted'))} over ${String(num('games'))} games`;
    case 'minutes-drama':
      return `${String(num('minutesPerGame'))} minutes a night instead of ${String(num('expectedMinutesPerGame'))}`;
    case 'timeline-divergence':
      return `${String(num('wins'))}-${String(num('losses'))} record, ${String(num('winPace82'))}-win pace against ${String(num('realWins'))} real wins`;
    case 'chaos-deck':
      return typeof facts.flavorNote === 'string' ? facts.flavorNote : spark.title;
  }
}

export interface WirePersonaAssignment {
  persona: WirePersona;
  spark: StorySpark;
}

/**
 * One spark per persona. Captain Obvious gets the most screenshot-able
 * spark (an empty-stats line first, then a monster night, then a
 * timeline swing). Other personas take sparks in ranked order and wrap
 * around when a block produced fewer than five sparks.
 */
export function assignWirePersonas(sparks: readonly StorySpark[]): WirePersonaAssignment[] {
  if (sparks.length === 0) return [];
  const usedIds = new Set<string>();
  const assignments: WirePersonaAssignment[] = [];
  const captainPreferred = (pool: readonly StorySpark[]): StorySpark | undefined =>
    pool.find((spark) => spark.kind === 'empty-stats') ??
    pool.find((spark) => spark.kind === 'monster-night') ??
    pool.find((spark) => spark.kind === 'timeline-divergence') ??
    pool[0];

  for (const [index, persona] of WIRE_PERSONAS.entries()) {
    let spark: StorySpark | undefined;
    if (persona === 'captain-obvious') {
      const unused = sparks.filter((entry) => !usedIds.has(entry.sparkId));
      spark = captainPreferred(unused.length > 0 ? unused : sparks);
    } else {
      spark = sparks[index] ?? sparks[0];
    }
    if (spark !== undefined) {
      usedIds.add(spark.sparkId);
      assignments.push({ persona, spark });
    }
  }
  return assignments;
}

function templatePostText(
  persona: WirePersona,
  spark: StorySpark,
  era: WireEra,
): { headline: string; body: string } {
  const subject = spark.playerName ?? spark.teamName ?? 'The league';
  const line = factLine(spark);
  const modern = era === 'modern';
  switch (persona) {
    case 'insider':
      return modern
        ? {
            headline: fit(`BREAKING: ${spark.title}`, 160),
            body: fit(
              `${spark.summary} Sources around the league are circling this one, and honestly the box score is loud enough without us embellishing a thing. #HoopWire`,
              360,
            ),
          }
        : {
            headline: fit(spark.title, 160),
            body: fit(
              `${spark.summary} The back pages will have plenty to say by morning, and for once the agate type alone tells the story.`,
              360,
            ),
          };
    case 'hot-take':
      return modern
        ? {
            headline: fit(`OVERREACTION ALERT: ${spark.title}`, 160),
            body: fit(
              `${subject} really did THAT (${line}) and we are supposed to keep this a normal-sized reaction? Absolutely not. This is a group-chat emergency.`,
              360,
            ),
          }
        : {
            headline: fit(`SPORTS-TALK MELTDOWN: ${spark.title}`, 160),
            body: fit(
              `Callers are lining up around the block about ${subject} (${line}). This is officially radio gold, proper box-office nonsense.`,
              360,
            ),
          };
    case 'stat-nerd':
      return modern
        ? {
            headline: fit(`Cherry-picked and peer-reviewed by the timeline: ${line}`, 160),
            body: fit(
              `${spark.summary} Filtered exactly how we like it: ${line}. Small sample, enormous vibes, zero apologies.`,
              360,
            ),
          }
        : {
            headline: fit(`_BY THE NUMBERS_: ${line}`, 160),
            body: fit(
              `${spark.summary} As the agate clerks would put it: ${line}. Clip and save.`,
              360,
            ),
          };
    case 'petty-fan':
      return modern
        ? {
            headline: fit(`Petty fan check on ${subject}`, 160),
            body: fit(
              `${subject} put up ${line} and expected everyone to just scroll past?? The burner accounts have receipts and they are framed on the wall.`,
              360,
            ),
          }
        : {
            headline: fit(`LETTER TO THE EDITOR: ${subject}`, 160),
            body: fit(
              `Dear sports desk: ${subject} (${line}) happened in front of paying customers. Some of us noticed. All of us are writing in about it.`,
              360,
            ),
          };
    case 'player-quote': {
      const flavorNote = typeof spark.facts.flavorNote === 'string' ? spark.facts.flavorNote : null;
      if (flavorNote !== null) {
        return modern
          ? {
              headline: fit(`Locker-room buzz: ${subject}`, 160),
              body: fit(`${flavorNote} No official comment from ${subject} yet.`, 360),
            }
          : {
              headline: fit(`NOTES FROM THE PRESS ROOM: ${subject}`, 160),
              body: fit(
                `${flavorNote} Reporters are still waiting on an on-the-record reply.`,
                360,
              ),
            };
      }
      return modern
        ? {
            headline: fit(`Postgame, no filter: ${subject}`, 160),
            body: fit(`“${quoteFor(spark)}”`, 360),
          }
        : {
            headline: fit(`FROM THE PRESS ROOM: ${subject}`, 160),
            body: fit(`“${quoteFor(spark)}” — as heard on the late radio hit.`, 360),
          };
    }
    case 'captain-obvious':
      return modern
        ? {
            headline: fit(`Captain Obvious checks in: ${subject}`, 160),
            body: fit(
              `${spark.summary} When that happens, the other team usually has to play better. Just an observation.`,
              360,
            ),
          }
        : {
            headline: fit(`CAPTAIN OBVIOUS SAYS IT PLAIN: ${subject}`, 160),
            body: fit(
              `${spark.summary} Folks, that is what the scoreboard says. Play better defense, win more games.`,
              360,
            ),
          };
  }
}

/** Deterministic offline feed: one post per persona, numbers only from sparks. */
export function buildTemplateFeed(sparks: readonly StorySpark[], era: WireEra): WireFeed {
  if (sparks.length === 0) {
    const quiet =
      era === 'modern'
        ? {
            headline: 'Quiet slate around the league',
            body: 'No box score cleared the verified-drama bar in this block, so the feed stays honest and boring. The sparks will be back when the numbers are.',
          }
        : {
            headline: 'A QUIET NIGHT IN THE AGATE TYPE',
            body: 'Nothing in this block cleared the verified-drama bar, so the back page stays honest and brief. Drama, when it comes, will be in the numbers.',
          };
    return wireFeedSchema.parse({
      schemaVersion: 1,
      era,
      source: 'template',
      model: null,
      posts: [
        {
          persona: 'insider',
          era,
          sparkId: null,
          playerName: null,
          teamName: null,
          headline: quiet.headline,
          body: quiet.body,
        },
      ],
    });
  }
  const posts = assignWirePersonas(sparks).map(({ persona, spark }) => {
    const { headline, body } = templatePostText(persona, spark, era);
    return {
      persona,
      era,
      sparkId: spark.sparkId,
      playerName: spark.playerName,
      teamName: spark.teamName,
      headline,
      body,
    };
  });
  return wireFeedSchema.parse({ schemaVersion: 1, era, source: 'template', model: null, posts });
}

export function formatWireFeed(feed: WireFeed): string[] {
  const lines: string[] = [
    `Hoop Wire (${feed.era} skin · source: ${feed.source}${feed.model === null ? '' : ` · model: ${feed.model}`})`,
  ];
  for (const post of feed.posts) {
    const subject = post.playerName ?? post.teamName ?? post.sparkId ?? 'League-wide';
    lines.push('', `[${WIRE_PERSONA_LABELS[post.persona]}] ${subject}`, post.headline, post.body);
  }
  return lines;
}

export function buildWirePrompt(
  sparks: readonly StorySpark[],
  era: WireEra,
): { system: string; user: string } {
  const eraSkin =
    era === 'modern'
      ? 'modern NBA social/podcast voice: timelines, burner accounts, group chats, hashtags sparingly'
      : 'classic newspaper back-page and sports-talk radio voice: agate-type box scores, letter-to-the-editor callers, press-room quotes';
  const assignments = assignWirePersonas(sparks);
  const userLines: string[] = [
    `Era: ${era}`,
    '',
    'Assignments. Write exactly one post per persona using only its own block:',
    '',
  ];
  for (const assignment of assignments) {
    const { persona, spark } = assignment;
    const marginValue = spark.facts.margin;
    const result =
      typeof marginValue !== 'number'
        ? 'result not listed'
        : marginValue > 0
          ? `won by ${String(marginValue)}`
          : marginValue < 0
            ? `lost by ${String(Math.abs(marginValue))}`
            : 'tied';
    // Multi-game sparks span several opponents. Naming the most recent
    // one next to a stretch average makes the model claim every game
    // was against that team, so multi-game assignments omit it.
    const multiGame =
      spark.kind === 'bench-heater' ||
      spark.kind === 'slump' ||
      spark.kind === 'minutes-drama' ||
      spark.kind === 'timeline-divergence';
    const opponentText = multiGame
      ? 'various over the stretch'
      : (spark.opponentTeamName ?? 'none');
    const resultText = multiGame ? `tonight: ${result}` : result;
    userLines.push(
      `${persona} -> spark ${spark.sparkId}`,
      `player: ${spark.playerName ?? 'none'} | team: ${spark.teamName ?? 'none'} | opponent: ${opponentText} | kind: ${spark.kind} | ${resultText}`,
      `hero detail: ${heroDetailFor(spark)}`,
      '',
    );
  }
  if (assignments.length === 0) {
    userLines.push('No sparks cleared the bar. Write one quiet insider post with no numbers.');
  }
  return {
    system: [
      'You are Hoop Wire, the in-universe media feed for a basketball simulation.',
      'Write exactly six posts, one per persona, using only the assignment block for that persona in the user message: insider (dry breaking-news voice, locker-room sources, no hype), hot-take (wild overreaction, leap to the wildest conclusion the one detail supports), stat-nerd (exactly one cherry-picked number or shooting split, in a full sentence naming the player and the opponent. One number does the talking, but the sentence still needs a subject and a verb, never a bare number), petty-fan (burner account, pure pettiness and delusion), player-quote (one salty or cryptic quote in quotation marks, no stat recital), captain-obvious (a legendary ex-player account in the Magic Johnson mold, deadpan and painfully obvious: restate the result and the lesson a child could see, with total confidence. Screenshot bait).',
      `Era skin: ${eraSkin}.`,
      'HUMOR RULE: real NBA humor comes from delusion, pettiness, wild overreactions, and bizarre specificity, not from reciting stats. Each post picks ONE absurd detail from its assigned hero detail and ignores the rest of the stat line. Never list a full box score. At most three numbers per post, four for stat-nerd. If a post reads like a recap paragraph, rewrite it like a fan post with a grudge. Write every stat, score, margin, and shooting split with digits (46 pts, 16-for-20, lost by 17). Never spell numbers out as words. The stat-nerd body must not repeat its headline. The headline makes the claim, the body adds new context in different words.',
      'BURNER TROPES (petty-fan only, use at most one and only when the assigned spark fits): a bench or role player suddenly heated up, use the apology bit ("I owe X an apology. I was not really familiar with your game") or demand a statue after three good games. A star bricked shot after shot in the hero detail, use "get ready to learn Chinese". A cursed stat combo or shooting disaster, use "what happened to the game I love".',
      'WRITING STYLE (unslop): write like a person talking basketball, not like a press release. Cut puffery and promotional words (pivotal, vibrant, breathtaking, groundbreaking, renowned, nestled, stunning, must-visit). Use plain words. Say "is" or "has", not "serves as", "stands as", "boasts", or "features". Cut AI vocabulary (additionally, crucial, delve, enduring, enhance, fostering, garner, interplay, intricate, showcase, tapestry, testament, underscore). Cut filler ("in order to", "due to the fact that", "it is important to note that"). Cut superficial -ing tails (highlighting, ensuring, showcasing) and stock framing ("despite challenges, continues to thrive"). Use em dashes sparingly, a couple in a feed is fine, but let periods and commas do most of the work. Use straight quotes. Do not use colons as mid-sentence connectors. Do not use bold labels followed by colons. Headlines use sentence case. No decorative emojis. State points directly, no "not just X, but Y" framing. Do not force groups of three. Do not cycle synonyms for one person or team, pick one name and repeat it. No false ranges ("from X to Y") unless X and Y sit on a real scale. No vague attributions ("experts believe", "industry reports suggest", "some critics argue"). Name the spark fact or cut the claim. No chatbot phrases or sycophancy ("I hope this helps", "great question", "of course", "certainly"). No generic conclusions. Avoid abstract metaphor nouns (substrate, wedge, vector, nexus, paradigm, flywheel, north star, gold-plating, ratchet, endgame). Use the concrete word for the thing.',
      'Voice: have a point of view and react to the facts instead of listing them neutrally. Vary rhythm. Short sentences work. Then a longer one that takes its time. Be specific. Name the number, the opponent, or the minutes from the spark. Say what happened, not how it feels. Prefer active voice and name the actor. Cut adverbs that prop up weak verbs. One idea per sentence. Prefer the plain word ("use", not "utilize"). If a line could run unchanged in any team coverage, cut it and write the fact from this spark instead.',
      'GROUNDING RULES (strict): each post may use only its own assignment block in the user message. Never invent stats, scores, dates, standings, injuries, trades, or names that are not in that block. Every number in a headline or body must appear in that assignment hero detail or result line. Do not move numbers between posts. A rematch or bounce-back spark means the player struggled against this opponent earlier in this sim. It never means he played for that team. Never invent career history, former teams, trades, being let go, homecomings, or drafts. Multi-game stretches cover several opponents. Never claim every game in a stretch was against the listed opponent. For a multi-game hero detail, the listed opponent is only the most recent one, so never attach that opponent to the stretch average.',
      'Chaos-deck assignments carry a flavor hook: riff on it as flavor, never as reported fact, and add no new numbers.',
      'Return ONLY a JSON object shaped as {"posts":[{"persona":"insider","sparkId":"...","playerName":"...","teamName":"...","headline":"...","body":"..."}]} with exactly one post per persona, six in total. Copy sparkId, playerName, and teamName from the assignment block for that persona.',
    ].join('\n'),
    user: userLines.join('\n'),
  };
}

const aiFeedResponseSchema = z.object({
  posts: z
    .array(
      z.object({
        persona: wirePersonaSchema,
        sparkId: z.string().min(1).max(128).nullable(),
        playerName: z.string().min(1).max(96).nullable(),
        teamName: z.string().min(1).max(96).nullable(),
        headline: z.string().min(1).max(160),
        body: z.string().min(1).max(360),
      }),
    )
    .min(1)
    .max(12),
});

// Stat-size numbers spelled out ("forty-nine", "sixteen-for-26") read
// wrong on NBA Twitter. Small counts in plain prose ("three games",
// "won two") stay legal, so the pattern starts at fifteen.
const SPELLED_NUMBER_PATTERN =
  /\b(?:fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(?:one|two|three|four|five|six|seven|eight|nine))?\b/i;

export function extractNumbers(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(?<![\w])-?\d[\d,]*(?:\.\d+)?%?/g)) {
    found.push(match[0]);
  }
  return found;
}

function canonicalNumber(token: string): string {
  const value = Number.parseFloat(token.replace(/,/g, ''));
  return Number.isFinite(value) ? String(value) : token;
}

function addNumberVariants(set: Set<string>, value: number): void {
  set.add(String(value));
  set.add(String(Math.trunc(value)));
  set.add(String(Math.round(value)));
  // A margin of -17 is naturally written "lost by 17".
  if (value < 0) {
    set.add(String(Math.abs(value)));
    set.add(String(Math.abs(Math.trunc(value))));
    set.add(String(Math.abs(Math.round(value))));
  }
  if (value > 0 && value < 1) {
    set.add(String(Math.round(value * 100)));
    set.add(String(Math.round(value * 1000) / 10));
  }
}

export function allowedNumbersForSpark(spark: StorySpark): Set<string> {
  const set = new Set<string>();
  const harvest = (text: string): void => {
    for (const token of extractNumbers(text)) {
      const value = Number.parseFloat(token.replace(/,/g, ''));
      if (Number.isFinite(value)) addNumberVariants(set, value);
    }
  };
  harvest(spark.title);
  harvest(spark.summary);
  set.add(String(spark.dramaScore));
  if (spark.slotRange !== null) {
    addNumberVariants(set, spark.slotRange.first);
    addNumberVariants(set, spark.slotRange.last);
  }
  for (const value of Object.values(spark.facts)) {
    if (typeof value === 'number') addNumberVariants(set, value);
    else if (typeof value === 'string') harvest(value);
  }
  return set;
}

function extractJsonObject(text: string): unknown {
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new WireFeedValidationError('model response contains no JSON object');
  }
  try {
    return JSON.parse(unfenced.slice(start, end + 1)) as unknown;
  } catch {
    throw new WireFeedValidationError('model response is not valid JSON');
  }
}

type AiFeedPostInput = z.infer<typeof aiFeedResponseSchema>['posts'][number];

/**
 * Validate an AI response post by post against the sparks: known spark
 * references and names, and numeric grounding. Valid posts are kept.
 * Invalid or missing personas are filled from the template feed, so one
 * bad post does not throw away a slow model call. The feed source is
 * "mixed" when any post was filled, "ai" when every model post passed.
 * Throws only when the response is not JSON, fails schema, or no post
 * validates at all.
 */
export function parseWireFeedResponse(
  text: string,
  sparks: readonly StorySpark[],
  era: WireEra,
  model: string,
): WireFeed {
  const parsed = aiFeedResponseSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) {
    throw new WireFeedValidationError(
      `model feed fails schema: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
    );
  }
  const byId = new Map(sparks.map((spark) => [spark.sparkId, spark]));
  const allAllowed = new Set<string>();
  for (const spark of sparks) {
    for (const value of allowedNumbersForSpark(spark)) allAllowed.add(value);
  }
  const validatePost = (post: AiFeedPostInput): WireFeedPost => {
    let spark: StorySpark | undefined;
    if (post.sparkId !== null) {
      spark = byId.get(post.sparkId);
      if (spark === undefined) {
        throw new WireFeedValidationError(`model feed references unknown spark: ${post.sparkId}`);
      }
    }
    if (spark !== undefined) {
      if (post.playerName !== null && post.playerName !== spark.playerName) {
        throw new WireFeedValidationError(
          `model feed names ${post.playerName} for a spark about ${spark.playerName ?? 'someone else'}`,
        );
      }
      if (post.teamName !== null && post.teamName !== spark.teamName) {
        throw new WireFeedValidationError(
          `model feed names team ${post.teamName} for a spark about ${String(spark.teamName)}`,
        );
      }
    } else {
      if (
        post.playerName !== null &&
        !sparks.some((candidate) => candidate.playerName === post.playerName)
      ) {
        throw new WireFeedValidationError(`model feed invents player name: ${post.playerName}`);
      }
      if (
        post.teamName !== null &&
        !sparks.some((candidate) => candidate.teamName === post.teamName)
      ) {
        throw new WireFeedValidationError(`model feed invents team name: ${post.teamName}`);
      }
    }
    const combined = `${post.headline} ${post.body}`;
    if (/\bbaseline\b/i.test(combined)) {
      throw new WireFeedValidationError(
        `model feed uses the word baseline (persona: ${post.persona})`,
      );
    }
    if (/\bOVR\b/i.test(combined)) {
      throw new WireFeedValidationError(`model feed uses the word OVR (persona: ${post.persona})`);
    }
    if (SPELLED_NUMBER_PATTERN.test(combined)) {
      throw new WireFeedValidationError(`model feed spells out numbers (persona: ${post.persona})`);
    }
    const normalize = (value: string): string =>
      value
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.!?]+$/, '');
    if (normalize(post.body).startsWith(normalize(post.headline))) {
      throw new WireFeedValidationError(
        `model feed repeats its headline in the body (persona: ${post.persona})`,
      );
    }
    const allowed = spark === undefined ? allAllowed : allowedNumbersForSpark(spark);
    for (const token of extractNumbers(`${post.headline} ${post.body}`)) {
      if (!allowed.has(canonicalNumber(token))) {
        throw new WireFeedValidationError(
          `model feed uses ungrounded number ${token} (persona: ${post.persona})`,
        );
      }
    }
    return {
      persona: post.persona,
      era: wireEraSchema.parse(era),
      sparkId: post.sparkId,
      playerName: post.playerName,
      teamName: post.teamName,
      headline: post.headline,
      body: post.body,
    };
  };
  const validByPersona = new Map<WirePersona, WireFeedPost>();
  let firstError: string | null = null;
  for (const post of parsed.data.posts) {
    if (validByPersona.has(post.persona)) continue;
    try {
      validByPersona.set(post.persona, validatePost(post));
    } catch (error) {
      firstError ??= error instanceof Error ? error.message : String(error);
    }
  }
  if (validByPersona.size === 0) {
    throw new WireFeedValidationError(firstError ?? 'model feed contains no valid posts');
  }
  const templateByPersona = new Map(
    buildTemplateFeed(sparks, era).posts.map((post) => [post.persona, post]),
  );
  let filled = false;
  const posts: WireFeedPost[] = [];
  for (const persona of WIRE_PERSONAS) {
    const valid = validByPersona.get(persona);
    if (valid !== undefined) {
      posts.push(valid);
    } else {
      const template = templateByPersona.get(persona);
      if (template !== undefined) {
        filled = true;
        posts.push(template);
      }
    }
  }
  return wireFeedSchema.parse({
    schemaVersion: 1,
    era,
    source: filled ? 'mixed' : 'ai',
    model,
    posts,
  });
}
