import {
  storySparkSchema,
  type UniverseState,
  type StorySpark,
  type StorySparkFactValue,
  type WireEra,
  type WireFeed,
} from '@hoop-rush/data-contracts';
import { buildTemplateFeed } from '../wire/index.ts';
import { previousTeamIdOf } from './career-history.ts';
import { buildUniverseCapSummary, collectUniverseRunMetrics, draftLedgerStats, tradeLedgerStats } from './insights.ts';
import { createRng } from '../sim/rng.ts';
import { getHotSeatScenarioRule } from './variants/hot-seat/scenario-rules.ts';
import { computeUniverseStandings } from './projections.ts';
import { isUngradedUniverseRun } from './run-variant.ts';
import { round1 } from './util.ts';

interface UniverseWireOptions {
  readonly maxSparks?: number;
  readonly era?: WireEra;
}

function fit(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function makeSpark(input: {
  sparkId: string;
  kind: StorySpark['kind'];
  dramaScore: number;
  title: string;
  summary: string;
  playerId?: string | null;
  playerName?: string | null;
  teamId?: string | null;
  teamName?: string | null;
  gameId: string;
  facts?: Record<string, StorySparkFactValue>;
}): StorySpark | null {
  const facts: Record<string, StorySparkFactValue> = {};
  for (const [key, value] of Object.entries(input.facts ?? {})) {
    facts[key.slice(0, 48)] = typeof value === 'string' ? fit(value, 256) : value;
  }
  const parsed = storySparkSchema.safeParse({
    schemaVersion: 1,
    sparkId: fit(input.sparkId, 128),
    kind: input.kind,
    dramaScore: Math.max(0, Math.min(100, Math.round(input.dramaScore))),
    title: fit(input.title, 160),
    summary: fit(input.summary, 320),
    playerId: input.playerId ?? null,
    playerName: input.playerName === undefined || input.playerName === null ? null : fit(input.playerName, 96),
    teamId: input.teamId ?? null,
    teamName: input.teamName === undefined || input.teamName === null ? null : fit(input.teamName, 96),
    opponentTeamId: null,
    opponentTeamName: null,
    gameIds: [fit(input.gameId, 80)],
    slotRange: null,
    facts,
  });
  return parsed.success ? parsed.data : null;
}

function teamName(state: UniverseState, teamId: string): string {
  return state.teams.find((team) => team.teamId === teamId)?.displayName ?? teamId;
}

function userRecord(state: UniverseState): { wins: number; losses: number } {
  const standings = computeUniverseStandings(state);
  const row = [...standings.east, ...standings.west].find((entry) => entry.teamId === state.userTeamId);
  return { wins: row?.wins ?? 0, losses: row?.losses ?? 0 };
}

function buildSeasonSpark(state: UniverseState): StorySpark | null {
  const record = userRecord(state);
  const totalGames = Math.max(1, record.wins + record.losses);
  const winPace82 = Math.round((record.wins / totalGames) * 82);
  const metrics = collectUniverseRunMetrics(state, { includeCurrentSeason: true });
  const rule = getHotSeatScenarioRule(state.header.scenarioId);
  const ungraded = isUngradedUniverseRun(state);
  const team = teamName(state, state.userTeamId);
  const summary = ungraded
    ? `${team} sit at ${String(record.wins)}-${String(record.losses)} in ${state.seasonKey}.`
    : rule === null
      ? `${team} sit at ${String(record.wins)}-${String(record.losses)} in ${state.seasonKey}, chasing ${state.header.ownerMandate.label}.`
      : `${rule.label}: ${team} are ${String(record.wins)}-${String(record.losses)} in ${state.seasonKey}. Goal: ${rule.mandate.label} — ${rule.mandateEvidence(metrics)}.`;
  return makeSpark({
    sparkId: `hot-seat:season:${state.seasonKey}:${state.userTeamId}`,
    kind: 'timeline-divergence',
    dramaScore: state.header.scenarioId === undefined ? 42 : 58,
    title: ungraded ? `${state.seasonKey} Check-In: ${team}` : `${state.seasonKey} Check-In: ${state.header.ownerMandate.label}`,
    summary,
    teamId: state.userTeamId,
    teamName: teamName(state, state.userTeamId),
    gameId: `hot-seat:${state.seasonKey}:season`,
    facts: { wins: record.wins, losses: record.losses, winPace82, realWins: state.history[0]?.userRegularWins ?? 41 },
  });
}

function buildTradeSparks(state: UniverseState): StorySpark[] {
  const entries = state.gmLedger
    .filter((entry) => entry.kind === 'trade')
    .slice(-4)
    .reverse();
  const sparks: StorySpark[] = [];
  for (const entry of entries) {
    const incoming =
      entry.incomingPlayerNames.length > 0 ? entry.incomingPlayerNames.join(', ') : entry.incomingAssetLabels.join(', ') || 'assets';
    const outgoing =
      entry.outgoingPlayerNames.length > 0 ? entry.outgoingPlayerNames.join(', ') : entry.outgoingAssetLabels.join(', ') || 'assets';
    const spark = makeSpark({
      sparkId: `hot-seat:trade:${entry.entryId}`,
      kind: 'chaos-deck',
      dramaScore: 45 + Math.min(30, Math.abs(entry.netValueGain) / 4),
      title: `${entry.seasonKey} Trade with ${entry.partnerTeamName}: ${incoming} in, ${outgoing} out`,
      summary: `${entry.note} Net value swing: ${entry.netValueGain >= 0 ? '+' : ''}${round1(entry.netValueGain).toFixed(1)}.`,
      teamId: state.userTeamId,
      teamName: teamName(state, state.userTeamId),
      playerName: entry.incomingPlayerNames[0] ?? entry.outgoingPlayerNames[0] ?? null,
      gameId: `hot-seat:${entry.entryId}`,
      facts: {
        flavorNote: `The front office shook up the roster in ${entry.seasonKey}: ${entry.note}`,
        netValueGain: round1(entry.netValueGain),
        seasonYear: state.seasonYear,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildDraftSparks(state: UniverseState): StorySpark[] {
  const entries = state.gmLedger
    .filter((entry) => entry.kind === 'draft-pick')
    .slice(-4)
    .reverse();
  const sparks: StorySpark[] = [];
  for (const entry of entries) {
    const delta = entry.trueOverall - entry.scoutedOverall;
    const spark = makeSpark({
      sparkId: `hot-seat:draft:${entry.entryId}`,
      kind: 'chaos-deck',
      dramaScore: 40 + Math.min(28, Math.abs(entry.trueOverall - 70)),
      title: `Draft Pick #${String(entry.pickNumber)}: ${entry.prospectName} (${String(entry.trueOverall)} OVR)`,
      summary: `${teamName(state, entry.teamId)} selected ${entry.prospectName} in ${entry.seasonKey}. ${entry.note} Scouting delta: ${delta >= 0 ? '+' : ''}${String(delta)}.`,
      playerId: entry.historicalPlayerId ?? entry.prospectId,
      playerName: entry.prospectName,
      teamId: entry.teamId,
      teamName: entry.teamName,
      gameId: `hot-seat:${entry.entryId}`,
      facts: {
        flavorNote: `${entry.prospectName} heard his name called at Pick #${String(entry.pickNumber)} in ${entry.seasonKey}.`,
        trueOverall: entry.trueOverall,
        pickNumber: entry.pickNumber,
        seasonYear: state.seasonYear,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  const stats = draftLedgerStats(state);
  if (stats.best !== null && stats.best.stealScore >= 4) {
    const best = stats.best.entry;
    const stealScore = stats.best.stealScore;
    const spark = makeSpark({
      sparkId: `hot-seat:draft-steal:${best.entryId}`,
      kind: 'chaos-deck',
      dramaScore: 66,
      title: `Draft Steal Watch: ${best.prospectName}`,
      summary: `${best.prospectName} went at Pick #${String(best.pickNumber)} and grades ${stealScore >= 0 ? '+' : ''}${stealScore.toFixed(1)} against slot expectation (${String(best.trueOverall)} OVR).`,
      playerId: best.historicalPlayerId ?? best.prospectId,
      playerName: best.prospectName,
      teamId: best.teamId,
      teamName: best.teamName,
      gameId: `hot-seat:${best.entryId}`,
      facts: { flavorNote: `Scouts around the league are circling ${best.prospectName} as the steal of ${best.seasonKey}.`, stealScore },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildPatienceSparks(state: UniverseState): StorySpark[] {
  const sparks: StorySpark[] = [];
  const recent = state.patienceEvents.slice(-4).reverse();
  for (const event of recent) {
    const spark = makeSpark({
      sparkId: `hot-seat:patience:${event.eventId}`,
      kind: 'chaos-deck',
      dramaScore: event.kind === 'trade-demand' ? 86 : event.kind === 'extension-refusal' ? 72 : 58,
      title:
        event.kind === 'trade-demand'
          ? `${event.playerName} requests a trade from ${event.teamName}`
          : event.kind === 'extension-refusal'
            ? `${event.playerName} extension talks stall with ${event.teamName}`
            : `Leaks swirl around ${event.playerName} and ${event.teamName}`,
      summary: event.summary,
      playerId: event.playerId,
      playerName: event.playerName,
      teamId: event.teamId,
      teamName: event.teamName,
      gameId: `hot-seat:${event.eventId}`,
      facts: { flavorNote: `Star patience watch: ${event.summary}`, patience: event.patience, previousPatience: event.previousPatience },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildSeatAndBadgeSparks(state: UniverseState): StorySpark[] {
  const sparks: StorySpark[] = [];
  const assessments = state.seatAssessments.slice(-2).reverse();
  for (const assessment of assessments) {
    const spark = makeSpark({
      sparkId: `hot-seat:seat:${assessment.assessmentId}`,
      kind: 'chaos-deck',
      dramaScore: assessment.fired ? 95 : Math.max(35, 65 - assessment.warningLevel * 8),
      title: assessment.fired ? `Fired: ${assessment.headline}` : `Owner Review ${assessment.seasonKey}: ${assessment.headline}`,
      summary: `${assessment.expectationLabel} — ${assessment.summary}`,
      teamId: state.userTeamId,
      teamName: teamName(state, state.userTeamId),
      gameId: `hot-seat:${assessment.assessmentId}`,
      facts: {
        flavorNote: `The owner's review after ${assessment.seasonKey}: ${assessment.grade} (${String(assessment.score)}), seat ${assessment.seatStatus}.`,
        grade: assessment.grade,
        warningLevel: assessment.warningLevel,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  const badges = state.header.stretchBadges.slice(-2).reverse();
  for (const badge of badges) {
    const spark = makeSpark({
      sparkId: `hot-seat:badge:${badge.id}:${badge.earnedSeasonKey}`,
      kind: 'chaos-deck',
      dramaScore: 44,
      title: `Stretch Badge Unlocked: ${badge.label}`,
      summary: `${badge.detail} (${badge.earnedSeasonKey}).`,
      teamId: state.userTeamId,
      teamName: teamName(state, state.userTeamId),
      gameId: `hot-seat:badge:${badge.id}:${badge.earnedSeasonKey}`,
      facts: { flavorNote: `The fanbase is hanging a new banner: ${badge.label} — ${badge.detail}.` },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildRumorSparks(state: UniverseState): StorySpark[] {
  const rumors = state.tradeRumors
    .filter((rumor) => rumor.seasonKey === state.seasonKey)
    .slice(-6)
    .reverse();
  const sparks: StorySpark[] = [];
  for (const rumor of rumors) {
    const statusNote =
      rumor.status === 'executed'
        ? ' Talks closed into a done deal.'
        : rumor.status === 'fizzled'
          ? ' Talks have since gone cold.'
          : ` Framework watch: movement possible by ${rumor.resolveSlot === null ? 'the next market turn' : `slot ${String(rumor.resolveSlot)}`}.`;
    const spark = makeSpark({
      sparkId: `hot-seat:rumor:${rumor.rumorId}`,
      kind: 'chaos-deck',
      dramaScore: Math.max(30, Math.min(88, rumor.confidence + (rumor.status === 'executed' ? 8 : 0))),
      title: `Rumor Mill: ${rumor.headline}`,
      summary: `${rumor.detail}${statusNote}`,
      playerId: rumor.playerId,
      playerName: rumor.playerName,
      teamId: rumor.teamId,
      teamName: rumor.teamName,
      gameId: `hot-seat:${rumor.rumorId}`,
      facts: {
        flavorNote: `Market buzz (${rumor.marketWindow.replaceAll('-', ' ')}): ${rumor.headline}`,
        confidence: rumor.confidence,
        status: rumor.status,
        partnerTeamName: rumor.partnerTeamName ?? 'undisclosed',
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildAiTradeSparks(state: UniverseState): StorySpark[] {
  const transactions = state.leagueTransactions.slice(-4).reverse();
  const sparks: StorySpark[] = [];
  for (const transaction of transactions) {
    const movedNames = [
      ...transaction.teamAOutgoingPlayerNames,
      ...transaction.teamBOutgoingPlayerNames,
      ...transaction.teamCOutgoingPlayerNames,
    ];
    const maxOvr = movedNames.reduce((best, name) => {
      const player = state.players.find((entry) => entry.displayName === name);
      return Math.max(best, player?.summaryRatings.overallRating ?? 0);
    }, 0);
    const threeTeamBonus = transaction.teamCName === null ? 0 : 6;
    const baseDrama = maxOvr >= 90 ? 92 : maxOvr >= 85 ? 84 : maxOvr >= 80 ? 70 : 54;
    const isBlockbuster = maxOvr >= 85;
    const spark = makeSpark({
      sparkId: `hot-seat:league-trade:${transaction.transactionId}`,
      kind: 'chaos-deck',
      dramaScore: Math.min(98, baseDrama + threeTeamBonus),
      title:
        transaction.teamCName === null
          ? `${isBlockbuster ? 'Blockbuster Trade' : 'League Trade'}: ${transaction.teamAName} and ${transaction.teamBName}`
          : `${isBlockbuster ? 'Three-Team Blockbuster' : 'Three-Team League Trade'}: ${transaction.teamAName}, ${transaction.teamBName} + ${transaction.teamCName}`,
      summary: transaction.summary,
      teamId: transaction.teamAId,
      teamName: transaction.teamAName,
      playerName: transaction.teamAOutgoingPlayerNames[0] ?? transaction.teamBOutgoingPlayerNames[0] ?? null,
      gameId: `hot-seat:${transaction.transactionId}`,
      facts: { flavorNote: `Around the league in ${transaction.seasonKey}: ${transaction.summary}`, slot: transaction.slot ?? 0 },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildOffseasonSparks(state: UniverseState): StorySpark[] {
  const sparks: StorySpark[] = [];
  const signings = state.offseason?.signings ?? [];
  const departures = signings
    .filter((signing) => signing.teamId !== signing.incumbentTeamId && signing.overall >= 78)
    .slice(-3)
    .reverse();
  for (const signing of departures) {
    const formerTeamId = signing.incumbentTeamId;
    if (formerTeamId === null) continue;
    const spark = makeSpark({
      sparkId: `hot-seat:departure:${signing.playerId}:${state.seasonKey}`,
      kind: 'chaos-deck',
      dramaScore: signing.overall >= 85 ? 82 : 68,
      title: `${signing.displayName} leaves ${teamName(state, formerTeamId)} for ${signing.teamName}`,
      summary: `${signing.reason} The ${String(signing.overall)}-overall ${signing.displayName} signed with ${signing.teamName} for ${String(signing.contract.years)} year(s).`,
      playerId: signing.playerId,
      playerName: signing.displayName,
      teamId: signing.teamId,
      teamName: signing.teamName,
      gameId: `hot-seat:departure:${signing.playerId}`,
      facts: {
        flavorNote: `Departure watch: ${signing.displayName} moved from ${teamName(state, formerTeamId)} to ${signing.teamName}.`,
        overall: signing.overall,
        incumbentTeamId: formerTeamId,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  const retentions = signings
    .filter(
      (signing) =>
        signing.teamId === signing.incumbentTeamId &&
        signing.overall >= 85 &&
        (signing.contract.contractType === 'bird-rights' || signing.contract.contractType === 'rookie-scale'),
    )
    .slice(-2)
    .reverse();
  for (const signing of retentions) {
    const spark = makeSpark({
      sparkId: `hot-seat:retention:${signing.playerId}:${state.seasonKey}`,
      kind: 'timeline-divergence',
      dramaScore: 54,
      title: `${signing.displayName} stays home with ${signing.teamName}`,
      summary: `${signing.reason} The ${String(signing.overall)}-overall star re-signed for ${String(signing.contract.years)} year(s).`,
      playerId: signing.playerId,
      playerName: signing.displayName,
      teamId: signing.teamId,
      teamName: signing.teamName,
      gameId: `hot-seat:retention:${signing.playerId}`,
      facts: {
        flavorNote: `Retention wire: ${signing.displayName} kept the core together in ${signing.teamName}.`,
        overall: signing.overall,
        contractType: signing.contract.contractType,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  const retirements = (state.progression?.retirements ?? [])
    .filter((entry) => entry.overall >= 78 || entry.reason !== undefined)
    .slice(-4)
    .reverse();
  for (const retirement of retirements) {
    const retirementTeamId = retirement.teamId ?? state.userTeamId;
    const isInjuryRetirement = retirement.reason?.toLowerCase().includes('career-ending') === true;
    const spark = makeSpark({
      sparkId: `hot-seat:retirement:${retirement.playerId}:${retirement.seasonKey}`,
      kind: 'timeline-divergence',
      dramaScore: isInjuryRetirement ? 96 : retirement.overall >= 85 ? 88 : 72,
      title: isInjuryRetirement
        ? `${retirement.displayName} forced to retire at ${String(retirement.age)}`
        : `${retirement.displayName} retires at ${String(retirement.age)}`,
      summary: isInjuryRetirement
        ? `${retirement.displayName} (${String(retirement.overall)} overall) retired with ${teamName(state, retirementTeamId)} — ${retirement.reason ?? ''}.`
        : `${retirement.displayName} (${String(retirement.overall)} overall) announced his retirement after ${retirement.seasonKey} with ${teamName(state, retirementTeamId)}.`,
      playerId: retirement.playerId,
      playerName: retirement.displayName,
      teamId: retirementTeamId,
      teamName: teamName(state, retirementTeamId),
      gameId: `hot-seat:retirement:${retirement.playerId}`,
      facts: {
        flavorNote: isInjuryRetirement
          ? `Shock retirement: ${retirement.displayName} forced off the court — ${retirement.reason ?? ''}.`
          : `Retirement wire: ${retirement.displayName} hung them up after ${retirement.seasonKey}.`,
        overall: retirement.overall,
        age: retirement.age,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildInjurySparks(state: UniverseState): StorySpark[] {
  const recent = state.injuryEvents
    .filter(
      (event) =>
        event.seasonKey === state.seasonKey &&
        (event.careerEnding === true || event.seasonEnding === true || event.severity === 'long-term'),
    )
    .slice(-6)
    .reverse();
  const sparks: StorySpark[] = [];
  for (const event of recent) {
    const player = state.players.find((entry) => entry.playerId === event.playerId);
    const overall = player?.summaryRatings.overallRating ?? 75;
    if (event.careerEnding !== true && event.seasonEnding !== true && overall < 84) continue;
    const isCareer = event.careerEnding === true;
    const isSeason = event.seasonEnding === true;
    const dramaScore = isCareer ? 96 : isSeason ? (overall >= 85 ? 86 : 74) : 66;
    const headline = isCareer
      ? `Career-ending injury: ${event.displayName} (${event.injuryLabel})`
      : isSeason
        ? `Season over: ${event.displayName} out with ${event.injuryLabel}`
        : `Injury alert: ${event.displayName} out ${String(event.gamesOut)} games`;
    const spark = makeSpark({
      sparkId: `hot-seat:injury:${event.eventId}`,
      kind: 'chaos-deck',
      dramaScore,
      title: headline,
      summary: isCareer
        ? `${event.displayName} of ${teamName(state, event.teamId)} suffered a catastrophic ${event.injuryLabel} and is expected to retire.`
        : isSeason
          ? `${event.displayName} (${teamName(state, event.teamId)}) is done for the season with a ${event.injuryLabel}.`
          : `${event.displayName} (${teamName(state, event.teamId)}) will miss ${String(event.gamesOut)} games with a ${event.injuryLabel}.`,
      playerId: event.playerId,
      playerName: event.displayName,
      teamId: event.teamId,
      teamName: teamName(state, event.teamId),
      gameId: `hot-seat:injury:${event.eventId}`,
      facts: {
        flavorNote: isCareer
          ? `League stunned after ${event.displayName}'s ${event.injuryLabel}.`
          : `Medical update: ${event.displayName} sidelined (${event.injuryLabel}).`,
        gamesOut: event.gamesOut,
        seasonEnding: isSeason,
      },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

function buildFrontOfficeSpark(state: UniverseState): StorySpark | null {
  const cap = buildUniverseCapSummary(state);
  const trades = tradeLedgerStats(state);
  const metrics = collectUniverseRunMetrics(state, { includeCurrentSeason: true });
  const active = trades.best ?? trades.worst;
  const capLine = `$${(cap.payrollDollars / 1_000_000).toFixed(1)}M payroll, ${cap.tier.replaceAll('-', ' ')}`;
  return makeSpark({
    sparkId: `hot-seat:front-office:${state.seasonKey}:${String(state.revision)}`,
    kind: 'chaos-deck',
    dramaScore: 36,
    title: isUngradedUniverseRun(state) ? 'Front Office Audit' : `Front Office Audit: ${state.header.ownerMandate.label}`,
    summary: `Cap sheet: ${capLine}. Young core: ${String(metrics.youngCoreCount)} players age 25 or younger (${String(metrics.blueChipYoungCoreCount)} blue-chip). ${active === null ? 'No trades on record.' : `Most recent headline deal: ${active.note}`}`,
    teamId: state.userTeamId,
    teamName: teamName(state, state.userTeamId),
    gameId: `hot-seat:front-office:${state.seasonKey}`,
    facts: {
      flavorNote: `The front office ledger: ${capLine}. Young core count: ${String(metrics.youngCoreCount)}.`,
      payrollDollars: cap.payrollDollars,
      youngCoreCount: metrics.youngCoreCount,
    },
  });
}

function buildLeagueStorySparks(state: UniverseState): StorySpark[] {
  const stories = (state.leagueStories ?? [])
    .filter((story) => story.seasonKey === state.seasonKey)
    .slice(-6)
    .reverse();
  const sparks: StorySpark[] = [];
  for (const story of stories) {
    const dramaScore =
      story.kind === 'shutdown'
        ? 80
        : story.kind === 'timeline-pivot'
          ? 72
          : story.kind === 'signing'
            ? 58
            : story.kind === 'callup'
              ? 54
              : 62;
    const spark = makeSpark({
      sparkId: `hot-seat:league-story:${story.storyId}`,
      kind: story.kind === 'timeline-pivot' ? 'timeline-divergence' : 'chaos-deck',
      dramaScore,
      title: story.headline,
      summary: story.detail,
      playerId: story.playerId,
      playerName: story.playerName,
      teamId: story.teamId,
      teamName: story.teamName,
      gameId: `hot-seat:league-story:${story.storyId}`,
      facts: { flavorNote: `Around the league: ${story.headline}`, kind: story.kind, slot: story.slot ?? 0 },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

/**
 * Game-reactive sparks: the Wire responds to what just happened on the
 * floor — an eruption line in the latest user game, a streak worth
 * talking about, and a losing skid that opens a veteran's market
 * (availability flips with circumstances, per the audit). All derived
 * from recorded results/rosters at read time.
 */
function buildGameSparks(state: UniverseState): StorySpark[] {
  const sparks: StorySpark[] = [];
  const userGames = state.season.games
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset);
  const last = userGames.at(-1);
  if (last !== undefined && last.boxScore !== undefined && last.boxScore.length > 0) {
    const star = [...last.boxScore].sort(
      (a, b) => b.points + b.rebounds + b.assists - (a.points + a.rebounds + a.assists) || b.points - a.points,
    )[0];
    if (
      star !== undefined &&
      (star.points >= 28 || (star.points >= 22 && star.rebounds >= 12) || (star.points >= 20 && star.assists >= 12))
    ) {
      // Outcome and opponent are framed from the featured player's team:
      // an opponent who scores 50 against the user won that game, and the
      // story must never describe him losing to his own team.
      const starIsHome = last.homeTeamId === star.teamId;
      const starPts = starIsHome ? last.homePoints : last.awayPoints;
      const oppPts = starIsHome ? last.awayPoints : last.homePoints;
      const opponentName = teamName(state, starIsHome ? last.awayTeamId : last.homeTeamId);
      const spark = makeSpark({
        sparkId: `hot-seat:game:${last.gameId}`,
        kind: 'chaos-deck',
        dramaScore: Math.min(92, 48 + star.points),
        title: `${star.displayName} erupts for ${String(star.points)}`,
        summary: `${star.displayName} went for ${String(star.points)} PTS · ${String(star.rebounds)} REB · ${String(star.assists)} AST in the ${starPts > oppPts ? 'win' : 'loss'} over ${opponentName} (${String(starPts)}–${String(oppPts)}).`,
        playerId: star.playerId,
        playerName: star.displayName,
        teamId: star.teamId,
        teamName: teamName(state, star.teamId),
        gameId: `hot-seat:game:${last.gameId}`,
        facts: {
          flavorNote: `Last time out: ${star.displayName} ${String(star.points)}/${String(star.rebounds)}/${String(star.assists)} vs ${opponentName}.`,
          points: star.points,
          rebounds: star.rebounds,
          assists: star.assists,
          seasonYear: state.seasonYear,
        },
      });
      if (spark !== null) sparks.push(spark);
    }
  }

  // User streak worth narrating.
  let streak = 0;
  for (let index = userGames.length - 1; index >= 0; index -= 1) {
    const game = userGames[index];
    if (game === undefined) break;
    const won = game.homeTeamId === state.userTeamId ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (streak === 0) streak = won ? 1 : -1;
    else if (won && streak > 0) streak += 1;
    else if (!won && streak < 0) streak -= 1;
    else break;
  }
  if (Math.abs(streak) >= 5) {
    const teamLabel = teamName(state, state.userTeamId);
    const spark = makeSpark({
      sparkId: `hot-seat:streak:${state.seasonKey}:${String(streak)}:${String(userGames.length)}`,
      kind: 'chaos-deck',
      dramaScore: streak > 0 ? 66 : 74,
      title: streak > 0 ? `${teamLabel} have won ${String(streak)} straight` : `${teamLabel} have lost ${String(-streak)} straight`,
      summary:
        streak > 0
          ? `${teamLabel} keep stacking wins — ${String(streak)} in a row and the market is starting to price them as believers.`
          : `${teamLabel} cannot buy a basket — ${String(-streak)} straight losses, and rival front offices are circling their veterans.`,
      teamId: state.userTeamId,
      teamName: teamLabel,
      gameId: `hot-seat:streak:${state.seasonKey}`,
      facts: { flavorNote: `Streak watch: ${teamLabel} at ${String(streak)}.`, streak },
    });
    if (spark !== null) sparks.push(spark);
  }

  // Availability flip: the league's coldest team with an expiring veteran
  // is exactly who rival execs call first.
  let skidTeam: { teamId: string; losses: number } | null = null;
  for (const team of state.teams) {
    if (team.teamId === state.userTeamId) continue;
    const results: boolean[] = [];
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      if (game.homeTeamId === team.teamId) results.push(game.homePoints > game.awayPoints);
      else if (game.awayTeamId === team.teamId) results.push(game.awayPoints > game.homePoints);
    }
    let skid = 0;
    for (let index = results.length - 1; index >= 0; index -= 1) {
      if (!results[index]) skid += 1;
      else break;
    }
    if (skid >= 5 && (skidTeam === null || skid > skidTeam.losses)) skidTeam = { teamId: team.teamId, losses: skid };
  }
  if (skidTeam !== null) {
    const veteran = state.players
      .filter(
        (player) =>
          player.teamId === skidTeam.teamId &&
          player.age >= 29 &&
          player.contract.yearsRemaining <= 2 &&
          player.summaryRatings.overallRating >= 73 &&
          player.contract.noTradeClause !== true,
      )
      .sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating || a.playerId.localeCompare(b.playerId))[0];
    if (veteran !== undefined) {
      const spark = makeSpark({
        sparkId: `hot-seat:availability:${veteran.playerId}:${state.seasonKey}:${String(skidTeam.losses)}`,
        kind: 'chaos-deck',
        dramaScore: 62,
        title: `${teamName(state, skidTeam.teamId)} shop could open: ${veteran.displayName}`,
        summary: `${teamName(state, skidTeam.teamId)} have lost ${String(skidTeam.losses)} straight, and rival execs are calling about ${veteran.displayName} (${String(Math.round(veteran.summaryRatings.overallRating))} OVR, ${String(veteran.contract.yearsRemaining)} year${veteran.contract.yearsRemaining === 1 ? '' : 's'} left).`,
        playerId: veteran.playerId,
        playerName: veteran.displayName,
        teamId: skidTeam.teamId,
        teamName: teamName(state, skidTeam.teamId),
        gameId: `hot-seat:availability:${veteran.playerId}`,
        facts: { flavorNote: `Availability watch: ${veteran.displayName} could move if the skid deepens.`, skid: skidTeam.losses },
      });
      if (spark !== null) sparks.push(spark);
    }
  }
  return sparks;
}

/**
 * Situational comedy sparks: entertaining combinations of facts the
 * simulation already recorded in recent box scores. Every hook is
 * conditional on the actual line (from the featured player's team
 * perspective), so the jokes stay grounded — templates in the wire feed
 * voice them, this builder only verifies the situation happened.
 */
function buildSituationalSparks(state: UniverseState): StorySpark[] {
  const sparks: StorySpark[] = [];
  const playerById = new Map<string, UniverseState['players'][number]>();
  for (const player of [...state.players, ...state.freeAgentPlayers]) playerById.set(player.playerId, player);
  const userGames = state.season.games
    .filter((game) => (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId) && game.boxScore !== undefined)
    .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset || a.gameId.localeCompare(b.gameId))
    .slice(-4);
  const candidates: { spark: StorySpark; priority: number }[] = [];
  for (const game of userGames) {
    const lines = game.boxScore ?? [];
    // Best scoring line among established stars (85+ OVR) per team, for the
    // bench-outscores-the-expensive-seats bit.
    const starBestByTeam = new Map<string, number>();
    for (const line of lines) {
      const player = playerById.get(line.playerId);
      if (player !== undefined && player.summaryRatings.overallRating >= 85) {
        starBestByTeam.set(line.teamId, Math.max(starBestByTeam.get(line.teamId) ?? 0, line.points));
      }
    }
    for (const line of lines) {
      const player = playerById.get(line.playerId);
      const lineIsHome = game.homeTeamId === line.teamId;
      const teamPoints = lineIsHome ? game.homePoints : game.awayPoints;
      const oppPoints = lineIsHome ? game.awayPoints : game.homePoints;
      const won = teamPoints > oppPoints;
      const margin = Math.abs(teamPoints - oppPoints);
      const opponentTeamId = lineIsHome ? game.awayTeamId : game.homeTeamId;
      const opponentName = teamName(state, opponentTeamId);
      const minutes = Math.round(line.seconds / 60);
      const baseFacts = {
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        fieldGoalsMade: line.fgm,
        fieldGoalsAttempted: line.fga,
        minutes,
        freeThrowsMade: line.ftm,
        freeThrowsAttempted: line.fta,
        margin,
        opponentName,
        won,
      };
      const push = (hook: string, kind: StorySpark['kind'], dramaScore: number, priority: number, title: string) => {
        const spark = makeSpark({
          sparkId: `hot-seat:situational:${game.gameId}:${line.playerId}:${hook}`,
          kind,
          dramaScore,
          title,
          summary: `${line.displayName} (${teamName(state, line.teamId)}) vs ${opponentName}: ${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST${line.fga > 0 ? ` on ${String(line.fgm)}-for-${String(line.fga)} FG` : ''} in ${minutes} minutes, ${won ? 'win' : 'loss'} ${String(teamPoints)}–${String(oppPoints)}.`,
          playerId: line.playerId,
          playerName: line.displayName,
          teamId: line.teamId,
          teamName: teamName(state, line.teamId),
          gameId: `hot-seat:situational:${game.gameId}:${line.playerId}`,
          facts: { ...baseFacts, comedyHook: hook },
        });
        if (spark !== null) candidates.push({ spark, priority });
      };
      if (line.points >= 30 && !won && margin >= 15) {
        push('blowout-loss', 'empty-stats', 68, 5, `${line.displayName} scores ${String(line.points)} in a blowout loss`);
      } else if (player?.isRookie === true && line.points >= 35) {
        push('rookie-eruption', 'monster-night', 74, 6, `Rookie ${line.displayName} erupts for ${String(line.points)}`);
      } else if (
        player !== undefined &&
        previousTeamIdOf(player) === state.userTeamId &&
        line.teamId !== state.userTeamId &&
        line.points >= 28
      ) {
        push(
          'former-player',
          'revenge-game',
          72,
          6,
          `${line.displayName} haunts ${state.userTeamId === game.homeTeamId ? teamName(state, game.homeTeamId) : teamName(state, game.awayTeamId)}`,
        );
      } else if (minutes >= 20 && line.points === 0) {
        push('zero-points', 'chaos-deck', 58, 4, `${line.displayName} plays ${String(minutes)} minutes without scoring`);
      } else if (line.fga >= 9 && line.fgm <= 1) {
        push('brick-watch', 'chaos-deck', 60, 4, `${line.displayName} cannot buy a basket`);
      } else if (line.fta >= 8 && line.ftm / line.fta <= 0.4) {
        push('free-throws', 'chaos-deck', 56, 3, `${line.displayName} declines free points`);
      } else if (
        player !== undefined &&
        player.summaryRatings.overallRating < 78 &&
        line.points >= 20 &&
        line.points > (starBestByTeam.get(line.teamId) ?? 0)
      ) {
        push('bench-outscores-stars', 'bench-heater', 62, 5, `${line.displayName} outscored the stars`);
      } else if (
        line.points >= 7 &&
        line.points <= 12 &&
        line.rebounds >= 7 &&
        line.rebounds <= 12 &&
        line.assists >= 7 &&
        line.assists <= 12
      ) {
        push('nine-nine-nine', 'chaos-deck', 54, 3, `${line.displayName} flirts with 9/9/9`);
      } else if (player !== undefined && player.positions.playable.includes('C') && line.tpa >= 4 && line.tpm === 0) {
        push('center-threes', 'chaos-deck', 55, 3, `${line.displayName} keeps launching threes`);
      }
    }
  }
  candidates.sort((left, right) => right.priority - left.priority || right.spark.dramaScore - left.spark.dramaScore);
  for (const candidate of candidates.slice(0, 3)) sparks.push(candidate.spark);

  // Losing-team fanbase material: a long skid is never a boring Wire.
  let skid = 0;
  const orderedUserGames = [...state.season.games]
    .filter((game) => game.phase === 'regular' && (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId))
    .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset);
  for (let index = orderedUserGames.length - 1; index >= 0; index -= 1) {
    const game = orderedUserGames[index];
    if (game === undefined) break;
    const won = game.homeTeamId === state.userTeamId ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (won) break;
    skid += 1;
  }
  if (skid >= 6) {
    const spark = makeSpark({
      sparkId: `hot-seat:situational:tank:${state.userTeamId}:${state.seasonKey}:${String(skid)}`,
      kind: 'chaos-deck',
      dramaScore: 64,
      title: `${teamName(state, state.userTeamId)} have lost ${String(skid)} straight`,
      summary: `${teamName(state, state.userTeamId)} have lost ${String(skid)} straight games.`,
      teamId: state.userTeamId,
      teamName: teamName(state, state.userTeamId),
      gameId: `hot-seat:situational:tank:${state.userTeamId}`,
      facts: { comedyHook: 'tank-watch', streak: -skid },
    });
    if (spark !== null) sparks.push(spark);
  }
  return sparks;
}

/**
 * Weighted story selection (replacing drama-only sorting): guaranteed
 * coverage for the biggest major event, then a seeded draw across buckets
 * — majors, your team, individual performances, petty/unusual situational
 * bits, and the remaining league pool — so a quiet joke can out-draw a
 * fifth eruption recap. The presentation seed derives only from stable
 * run facts, so reopening the Wire shows the same feed and basketball
 * outcomes are never touched.
 */
function selectWireSparks(state: UniverseState, sparks: readonly StorySpark[], maxSparks: number): StorySpark[] {
  if (sparks.length <= maxSparks) return [...sparks].sort((a, b) => b.dramaScore - a.dramaScore);
  const rng = createRng(
    `wire-select:${state.runSeed}:${state.seasonKey}:${String(state.season.games.length)}:${String(state.gmLedger.length)}`,
  );
  const selected: StorySpark[] = [];
  const used = new Set<string>();
  const add = (spark: StorySpark): void => {
    if (used.has(spark.sparkId)) return;
    used.add(spark.sparkId);
    selected.push(spark);
  };
  const byDrama = [...sparks].sort((a, b) => b.dramaScore - a.dramaScore || a.sparkId.localeCompare(b.sparkId));
  const weightedSample = (pool: readonly StorySpark[], count: number): void => {
    const remaining = pool.filter((spark) => !used.has(spark.sparkId));
    let slots = Math.min(count, remaining.length);
    while (slots > 0 && remaining.length > 0) {
      let totalWeight = 0;
      for (const spark of remaining) totalWeight += spark.dramaScore + 20;
      let draw = rng.next() * totalWeight;
      let index = 0;
      for (; index < remaining.length - 1; index += 1) {
        const spark = remaining[index];
        if (spark === undefined) break;
        draw -= spark.dramaScore + 20;
        if (draw <= 0) break;
      }
      const picked = remaining[Math.min(index, remaining.length - 1)];
      if (picked === undefined) break;
      add(picked);
      remaining.splice(remaining.indexOf(picked), 1);
      slots -= 1;
    }
  };
  const isUserSpark = (spark: StorySpark): boolean => spark.teamId === state.userTeamId;
  const isPerformance = (spark: StorySpark): boolean =>
    spark.kind === 'monster-night' || spark.kind === 'triple-double' || typeof spark.facts['points'] === 'number';
  const isSituational = (spark: StorySpark): boolean => typeof spark.facts['comedyHook'] === 'string';

  // Guaranteed: the single biggest major event always makes the feed.
  const topMajor = byDrama.find((spark) => spark.dramaScore >= 75);
  if (topMajor !== undefined) add(topMajor);
  // Bucket draws approximating the target mix for a six-post feed.
  weightedSample(sparks.filter(isSituational), maxSparks >= 4 ? 1 : 0);
  weightedSample(sparks.filter(isUserSpark), maxSparks >= 4 ? 1 : 0);
  weightedSample(sparks.filter(isPerformance), maxSparks >= 5 ? 1 : 0);
  weightedSample(
    sparks.filter((spark) => spark.dramaScore >= 75),
    maxSparks >= 6 ? 1 : 0,
  );
  weightedSample(sparks, maxSparks);
  return selected.sort((a, b) => b.dramaScore - a.dramaScore || a.sparkId.localeCompare(b.sparkId)).slice(0, maxSparks);
}

export function projectUniverseStorySparks(state: UniverseState, options: UniverseWireOptions = {}): StorySpark[] {
  const maxSparks = Math.max(1, Math.min(12, options.maxSparks ?? 6));
  const sparks: StorySpark[] = [];
  const seasonSpark = buildSeasonSpark(state);
  if (seasonSpark !== null) sparks.push(seasonSpark);
  const frontOffice = buildFrontOfficeSpark(state);
  if (frontOffice !== null) sparks.push(frontOffice);
  sparks.push(
    ...buildTradeSparks(state),
    ...buildDraftSparks(state),
    ...buildPatienceSparks(state),
    ...buildSeatAndBadgeSparks(state),
    ...buildRumorSparks(state),
    ...buildLeagueStorySparks(state),
    ...buildInjurySparks(state),
    ...buildAiTradeSparks(state),
    ...buildGameSparks(state),
    ...buildSituationalSparks(state),
    ...buildOffseasonSparks(state),
  );
  const seen = new Set<string>();
  const deduped = sparks.filter((spark) => {
    if (seen.has(spark.sparkId)) return false;
    seen.add(spark.sparkId);
    return true;
  });
  return selectWireSparks(state, deduped, maxSparks);
}

function universeWireEra(state: UniverseState): WireEra {
  return state.seasonYear >= 2016 ? 'modern' : 'classic';
}

export function buildUniverseWireFeed(state: UniverseState, options: UniverseWireOptions = {}): WireFeed {
  const era = options.era ?? universeWireEra(state);
  return buildTemplateFeed(projectUniverseStorySparks(state, options), era);
}
