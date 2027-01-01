import {
  WIRE_PERSONAS,
  wireAiFeedResponseSchema,
  wireEraSchema,
  wireFeedSchema,
  type StorySpark,
  type WireAiFeedResponse,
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

const fit = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`);

function factLine(spark: StorySpark): string {
  const facts = spark.facts;
  const parts: string[] = [];
  const num = (key: string): number | null => {
    const value = facts[key];
    return typeof value === 'number' ? value : null;
  };
  const multiGame = spark.kind === 'bench-heater' || spark.kind === 'slump' || spark.kind === 'minutes-drama';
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
  won: ['We did our job. Somebody else can do the talking.', 'Film does not lie, and neither does the scoreboard. Next question.'],
  lost: ['We saw the film. Nobody in that locker room is running from that one.', 'That one is on us. We will answer it on the floor.'],
  drama: ['Ask me again after the next win. Actually, ask me anyway.', 'I said what I said. Box score says the rest.'],
};

/** Stable FNV-1a hash of a spark id: presentation variety without RNG state. */
function sparkHash(sparkId: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < sparkId.length; index += 1) {
    hash ^= sparkId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function pickVariant(spark: StorySpark, variants: readonly string[]): string {
  return variants[sparkHash(spark.sparkId) % variants.length] ?? variants[0] ?? '';
}

function quoteFor(spark: StorySpark): string {
  const pool = spark.facts.won === true ? QUOTES['won'] : spark.facts.won === false ? QUOTES['lost'] : QUOTES['drama'];
  return pickVariant(spark, pool ?? QUOTES['drama'] ?? ['No comment beyond the box score.']);
}

function factNumber(spark: StorySpark, key: string): number | null {
  const value = spark.facts[key];
  return typeof value === 'number' ? value : null;
}

function comedyHookOf(spark: StorySpark): string | null {
  const value = spark.facts['comedyHook'];
  return typeof value === 'string' ? value : null;
}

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
      if (blocks !== null && blocks >= 5) return `${String(points)} points with ${String(blocks)} blocks`;
      if (steals !== null && steals >= 4) return `${String(points)} points with ${String(steals)} steals`;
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
 * Voices that fit a story: a blowout-loss eruption belongs to the petty
 * fan before the insider, a brick-watch to the stat account, a blockbuster
 * trade to the insider. The six personas stay; which one speaks (and how
 * often) follows the story instead of a fixed rotation.
 */
function preferredPersonasFor(spark: StorySpark): readonly WirePersona[] {
  switch (comedyHookOf(spark)) {
    case 'blowout-loss':
      return ['petty-fan', 'captain-obvious', 'stat-nerd'];
    case 'rookie-eruption':
      return ['hot-take', 'petty-fan', 'insider'];
    case 'former-player':
      return ['petty-fan', 'hot-take', 'insider'];
    case 'brick-watch':
    case 'zero-points':
    case 'center-threes':
    case 'free-throws':
    case 'nine-nine-nine':
      return ['stat-nerd', 'petty-fan', 'hot-take'];
    case 'bench-outscores-stars':
      return ['petty-fan', 'stat-nerd', 'hot-take'];
    case 'tank-watch':
      return ['petty-fan', 'captain-obvious', 'hot-take'];
    default:
      break;
  }
  switch (spark.kind) {
    case 'empty-stats':
      return ['captain-obvious', 'stat-nerd', 'petty-fan'];
    case 'monster-night':
    case 'triple-double':
      return ['hot-take', 'stat-nerd', 'insider'];
    case 'revenge-game':
      return ['petty-fan', 'hot-take', 'insider'];
    case 'bench-heater':
      return ['stat-nerd', 'petty-fan', 'hot-take'];
    case 'slump':
      return ['stat-nerd', 'captain-obvious', 'petty-fan'];
    case 'minutes-drama':
      return ['insider', 'petty-fan', 'player-quote'];
    case 'timeline-divergence':
      return ['stat-nerd', 'insider', 'captain-obvious'];
    case 'chaos-deck':
      return spark.dramaScore >= 80 ? ['insider', 'hot-take', 'petty-fan'] : ['insider', 'stat-nerd', 'petty-fan'];
  }
}

export function assignWirePersonas(sparks: readonly StorySpark[]): WirePersonaAssignment[] {
  const assignments: WirePersonaAssignment[] = [];
  const counts = new Map<WirePersona, number>();
  for (const spark of sparks) {
    const preferred = preferredPersonasFor(spark);
    const rotation = sparkHash(spark.sparkId) % preferred.length;
    const rotated = [...preferred.slice(rotation), ...preferred.slice(0, rotation)];
    rotated.sort((left, right) => (counts.get(left) ?? 0) - (counts.get(right) ?? 0));
    const persona = rotated[0] ?? 'insider';
    counts.set(persona, (counts.get(persona) ?? 0) + 1);
    assignments.push({ persona, spark });
  }
  return assignments;
}

/**
 * Situational lines for verified comedy hooks (see the universe wire's
 * situational sparks). Insider and player-quote voices deliberately skip
 * these: the comedy lands by contrast with their straight delivery.
 */
function hookLineFor(persona: WirePersona, spark: StorySpark, subject: string): string | null {
  const hook = comedyHookOf(spark);
  if (hook === null) return null;
  const points = factNumber(spark, 'points');
  const margin = factNumber(spark, 'margin');
  const minutes = factNumber(spark, 'minutes');
  switch (hook) {
    case 'blowout-loss':
      if (persona === 'petty-fan')
        return `${subject} scored ${String(points)} and his team lost by ${String(margin)}. somehow that is losing twice`;
      if (persona === 'stat-nerd') return `${String(points)} points in a ${String(margin)}-point loss. the plus-minus has questions.`;
      if (persona === 'captain-obvious') return `${subject} scored ${String(points)}. the other team scored more. play better defense.`;
      return null;
    case 'zero-points':
      if (persona === 'petty-fan') return `played ${String(minutes)} minutes and scored zero. clocked in, never clocked in`;
      if (persona === 'stat-nerd') return `${subject}: ${String(minutes)} minutes, 0 points. minutes are not the same as attending.`;
      return null;
    case 'brick-watch': {
      const made = factNumber(spark, 'fieldGoalsMade');
      const attempted = factNumber(spark, 'fieldGoalsAttempted');
      if (persona === 'stat-nerd')
        return `${subject} shot ${String(made)}-for-${String(attempted)}. at some point the rim deserves an apology`;
      if (persona === 'petty-fan') return `went ${String(made)}-for-${String(attempted)} and kept shooting like the rim owed him money`;
      return null;
    }
    case 'rookie-eruption':
      if (persona === 'hot-take')
        return `a rookie just scored ${String(points)}. i have reviewed the draft footage and i always believed in him`;
      if (persona === 'petty-fan') return `the rookie scored ${String(points)} and my scouting report is in the trash where it belongs`;
      return null;
    case 'former-player':
      if (persona === 'petty-fan') return `we developed him beautifully for somebody else. ${String(points)} against us, of course`;
      if (persona === 'hot-take')
        return `${subject} scored ${String(points)} against his old team. this is going to be an extremely uncomfortable press conference`;
      return null;
    case 'free-throws': {
      const made = factNumber(spark, 'freeThrowsMade');
      const attempted = factNumber(spark, 'freeThrowsAttempted');
      if (persona === 'stat-nerd')
        return `${subject} shot ${String(made)}-for-${String(attempted)} at the line. the league keeps offering free points and he keeps declining`;
      if (persona === 'petty-fan') return `free points. he declines them. every time.`;
      return null;
    }
    case 'bench-outscores-stars':
      if (persona === 'petty-fan') return `the expensive seats are on the bench apparently. ${subject} dropped ${String(points)}.`;
      if (persona === 'stat-nerd')
        return `bench piece ${subject}: ${String(points)} points, more than the stars. payroll remains undefeated at losing`;
      return null;
    case 'nine-nine-nine': {
      const rebounds = factNumber(spark, 'rebounds');
      const assists = factNumber(spark, 'assists');
      if (persona === 'stat-nerd')
        return `${subject} assembled ${String(points)}/${String(rebounds)}/${String(assists)}. the most irritating stat line ever made`;
      if (persona === 'captain-obvious') return `${subject} nearly triple-doubled. nearly counts, probably.`;
      return null;
    }
    case 'center-threes': {
      const attempted = factNumber(spark, 'fieldGoalsAttempted');
      if (persona === 'petty-fan') return `the defense has started treating his jumper as a pass`;
      if (persona === 'stat-nerd')
        return `the center went 0-for-${String(attempted)} from deep. spacing is a team concept, not a personal one`;
      return null;
    }
    case 'tank-watch': {
      const streak = Math.abs(factNumber(spark, 'streak') ?? 0);
      if (persona === 'petty-fan')
        return `officially opening the draft scouting department from my couch. ${String(streak)} straight losses`;
      if (persona === 'captain-obvious')
        return `you lose ${String(streak)} straight, you usually lose the next one too. just an observation`;
      return null;
    }
    default:
      return null;
  }
}

/**
 * Posts read like people posting: no mandatory headline, no article
 * scaffolding. Insiders earn a headline only for genuine major news;
 * everyone else is one or two unpolished sentences built from the facts.
 */
function templatePostText(persona: WirePersona, spark: StorySpark, era: WireEra): { headline: string; body: string } {
  const subject = spark.playerName ?? spark.teamName ?? 'The league';
  const line = factLine(spark);
  const shortLine = line.split(' · ').slice(0, 2).join(' · ');
  const points = factNumber(spark, 'points');
  const modern = era === 'modern';
  const hookLine = modern ? hookLineFor(persona, spark, subject) : null;
  if (hookLine !== null) {
    return { headline: '', body: fit(hookLine, 360) };
  }
  switch (persona) {
    case 'insider':
      return modern
        ? {
            headline: spark.dramaScore >= 85 ? fit(spark.title, 160) : '',
            body: fit(
              pickVariant(spark, [
                `${spark.summary} Sources around the league are circling this one.`,
                `${spark.summary} Hearing the same from two front offices this morning. More soon.`,
                spark.summary,
              ]),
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
            headline: '',
            body: fit(
              pickVariant(
                spark,
                points !== null
                  ? [
                      `${subject} scored ${String(points)}?? in this economy??`,
                      `${subject} really did that (${shortLine}) and we are supposed to react normally?`,
                      `nobody is logging off after ${subject} did that. nobody.`,
                    ]
                  : [
                      `${subject} discourse is officially out of control after that one`,
                      `if you were not locked in for that you simply were not watching`,
                      `${subject} did that and the timeline has not been normal since`,
                    ],
              ),
              360,
            ),
          }
        : {
            headline: '',
            body: fit(
              `Callers are lining up around the block about ${subject} (${line}). This is officially radio gold, proper box-office nonsense.`,
              360,
            ),
          };
    case 'stat-nerd':
      return modern
        ? {
            headline: '',
            body: fit(
              pickVariant(spark, [
                `${subject}: ${line}. that's the post.`,
                `${line}. context matters and somehow it makes it louder.`,
                `${subject} — ${line}. denominator checked, still loud.`,
              ]),
              360,
            ),
          }
        : { headline: '', body: fit(`As the agate clerks would put it: ${line}. Clip and save.`, 360) };
    case 'petty-fan':
      return modern
        ? {
            headline: '',
            body: fit(
              pickVariant(spark, [
                `${subject} really expected us to scroll past that (${shortLine})`,
                `the burner accounts have receipts and they are framed on the wall. ${subject} knows what he did`,
                `watching ${subject} discourse from behind a locked account like everyone else`,
              ]),
              360,
            ),
          }
        : {
            headline: '',
            body: fit(
              `Dear sports desk: ${subject} (${line}) happened in front of paying customers. Some of us noticed. All of us are writing in about it.`,
              360,
            ),
          };
    case 'player-quote': {
      const flavorNote = typeof spark.facts.flavorNote === 'string' ? spark.facts.flavorNote : null;
      if (flavorNote !== null && comedyHookOf(spark) === null) {
        return modern
          ? { headline: '', body: fit(`“${quoteFor(spark)}” — ${flavorNote}`, 360) }
          : { headline: '', body: fit(`${flavorNote} Reporters are still waiting on an on-the-record reply.`, 360) };
      }
      return modern
        ? { headline: '', body: fit(`“${quoteFor(spark)}”`, 360) }
        : { headline: '', body: fit(`“${quoteFor(spark)}” — as heard on the late radio hit.`, 360) };
    }
    case 'captain-obvious':
      return modern
        ? {
            headline: '',
            body: fit(
              pickVariant(spark, [
                `${spark.summary} When that happens, the other team usually has to play better. Just an observation.`,
                `incredible scenes: ${subject} did the thing and the scoreboard noticed`,
                `${subject}. points were scored. games were won. water remains wet`,
              ]),
              360,
            ),
          }
        : {
            headline: '',
            body: fit(`${spark.summary} Folks, that is what the scoreboard says. Play better defense, win more games.`, 360),
          };
  }
}

export function buildTemplateFeed(sparks: readonly StorySpark[], era: WireEra): WireFeed {
  if (sparks.length === 0) {
    const quiet =
      era === 'modern'
        ? { headline: '', body: 'quiet slate around the league. nothing cleared the bar, so the feed stays boring on purpose.' }
        : { headline: '', body: 'Nothing in this block cleared the verified-drama bar, so the back page stays honest and brief.' };
    return wireFeedSchema.parse({
      schemaVersion: 1,
      era,
      source: 'template',
      model: null,
      posts: [{ persona: 'insider', era, sparkId: null, playerName: null, teamName: null, headline: quiet.headline, body: quiet.body }],
    });
  }
  const posts = assignWirePersonas(sparks).map(({ persona, spark }) => {
    const { headline, body } = templatePostText(persona, spark, era);
    return { persona, era, sparkId: spark.sparkId, playerName: spark.playerName, teamName: spark.teamName, headline, body };
  });
  return wireFeedSchema.parse({ schemaVersion: 1, era, source: 'template', model: null, posts });
}

export function formatWireFeed(feed: WireFeed): string[] {
  const lines: string[] = [`Hoop Wire (${feed.era} skin · source: ${feed.source}${feed.model === null ? '' : ` · model: ${feed.model}`})`];
  for (const post of feed.posts) {
    const subject = post.playerName ?? post.teamName ?? post.sparkId ?? 'League-wide';
    lines.push('', `[${WIRE_PERSONA_LABELS[post.persona]}] ${subject}`, post.headline, post.body);
  }
  return lines;
}

export function buildWirePrompt(sparks: readonly StorySpark[], era: WireEra): { system: string; user: string } {
  const eraSkin =
    era === 'modern'
      ? 'modern NBA social/podcast voice: timelines, burner accounts, group chats, hashtags sparingly'
      : 'classic newspaper back-page and sports-talk radio voice: agate-type box scores, letter-to-the-editor callers, press-room quotes';
  const assignments = assignWirePersonas(sparks);
  const userLines: string[] = [`Era: ${era}`, '', 'Assignments. Write exactly one post per assignment using only its own block:', ''];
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
    const multiGame =
      spark.kind === 'bench-heater' || spark.kind === 'slump' || spark.kind === 'minutes-drama' || spark.kind === 'timeline-divergence';
    const opponentText = multiGame ? 'various over the stretch' : (spark.opponentTeamName ?? 'none');
    const resultText = multiGame ? `tonight: ${result}` : result;
    const hook = comedyHookOf(spark);
    userLines.push(
      `${persona} -> spark ${spark.sparkId}`,
      `player: ${spark.playerName ?? 'none'} | team: ${spark.teamName ?? 'none'} | opponent: ${opponentText} | kind: ${spark.kind} | ${resultText}`,
      `hero detail: ${heroDetailFor(spark)}`,
      ...(hook === null ? [] : [`angle: ${hook}`]),
      '',
    );
  }
  if (assignments.length === 0) {
    userLines.push('No sparks cleared the bar. Write one quiet insider post with no numbers.');
  }
  return {
    // Compact prompt: the game decides what to write about, which account
    // posts, and what is true; the model only writes the message. Story
    // selection, accounts, timestamps, and engagement stay outside the
    // prompt so the offline template feed carries the same personality.
    system: [
      'Write short posts for a fictional basketball social feed. Use only supplied facts. Match each account voice: insider (dry, first to report, headline only for major news), hot-take (overreacts to one detail), stat-nerd (one number, deadpan), petty-fan (burner account, lowercase welcome), player-quote (one short quote in quotation marks), captain-obvious (deadpan restatement of the obvious).',
      `Era skin: ${eraSkin}. Vary length, capitalization, and tone naturally. No headlines or recaps for ordinary posts; humor fits the event and the angle when given. Plain words, no press-release voice.`,
      'Never invent statistics, scores, transactions, quotes, history, or names not in that assignment block. Write numbers as digits. Never write "OVR" or "baseline".',
      'Return ONLY a JSON object shaped as {"posts":[{"persona":"insider","sparkId":"...","playerName":"...","teamName":"...","headline":"","body":"..."}]} with exactly one post per assignment block. Headline stays empty unless an insider breaking announcement. Copy sparkId, playerName, and teamName from the block.',
    ].join('\n'),
    user: userLines.join('\n'),
  };
}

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

type AiFeedPostInput = WireAiFeedResponse['posts'][number];

export function parseWireFeedResponse(text: string, sparks: readonly StorySpark[], era: WireEra, model: string): WireFeed {
  const parsed = wireAiFeedResponseSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) {
    throw new WireFeedValidationError(`model feed fails schema: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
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
        throw new WireFeedValidationError(`model feed names ${post.playerName} for a spark about ${spark.playerName ?? 'someone else'}`);
      }
      if (post.teamName !== null && post.teamName !== spark.teamName) {
        throw new WireFeedValidationError(`model feed names team ${post.teamName} for a spark about ${String(spark.teamName)}`);
      }
    } else {
      if (post.playerName !== null && !sparks.some((candidate) => candidate.playerName === post.playerName)) {
        throw new WireFeedValidationError(`model feed invents player name: ${post.playerName}`);
      }
      if (post.teamName !== null && !sparks.some((candidate) => candidate.teamName === post.teamName)) {
        throw new WireFeedValidationError(`model feed invents team name: ${post.teamName}`);
      }
    }
    const combined = `${post.headline} ${post.body}`;
    if (/\bbaseline\b/i.test(combined)) {
      throw new WireFeedValidationError(`model feed uses the word baseline (persona: ${post.persona})`);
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
    // Empty headlines are the norm for ordinary posts; every string starts
    // with the empty string, so the repeat check only applies to real ones.
    if (post.headline.trim() !== '' && normalize(post.body).startsWith(normalize(post.headline))) {
      throw new WireFeedValidationError(`model feed repeats its headline in the body (persona: ${post.persona})`);
    }
    const allowed = spark === undefined ? allAllowed : allowedNumbersForSpark(spark);
    for (const token of extractNumbers(`${post.headline} ${post.body}`)) {
      if (!allowed.has(canonicalNumber(token))) {
        throw new WireFeedValidationError(`model feed uses ungrounded number ${token} (persona: ${post.persona})`);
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
  const templateByPersona = new Map(buildTemplateFeed(sparks, era).posts.map((post) => [post.persona, post]));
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
  return wireFeedSchema.parse({ schemaVersion: 1, era, source: filled ? 'mixed' : 'ai', model, posts });
}
