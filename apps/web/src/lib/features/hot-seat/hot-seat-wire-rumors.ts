import type {
  HotSeatDraftPickAsset,
  HotSeatPlayer,
  HotSeatState,
  HotSeatTeam,
} from '@hoop-rush/data-contracts';

/**
 * Deterministic rumor mill for the Around the League tab.
 *
 * Every item is derived from saved league facts (roster, contracts, standings,
 * injuries, picks, and recent deals) plus a stable hash for phrasing and age.
 * No Math.random, no stored state: the same save always shows the same rumors.
 */

export type WireRumorTag =
  'Rumor' | 'Trade talk' | 'Draft buzz' | 'Medical' | 'Front office' | 'League deal';

export interface WireRumor {
  readonly id: string;
  readonly tag: WireRumorTag;
  readonly text: string;
  readonly teamId: string | null;
  readonly teamName: string | null;
  readonly ageLabel: string;
}

interface RumorDraft {
  readonly key: string;
  readonly tag: WireRumorTag;
  readonly text: string;
  readonly teamId: string | null;
  readonly teamName: string | null;
}

const RUMOR_AGE_LABELS = [
  '12m ago',
  '34m ago',
  '1h ago',
  '2h ago',
  '4h ago',
  'Today',
  'Yesterday',
] as const;

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function pickOne<T>(items: readonly T[], seed: string): T | null {
  if (items.length === 0) return null;
  return items[fnv1a(seed) % items.length] ?? null;
}

function teamLookupOf(teams: readonly HotSeatTeam[]): Map<string, HotSeatTeam> {
  return new Map(teams.map((team) => [team.teamId, team]));
}

function recordsByTeam(state: HotSeatState): Map<string, { wins: number; losses: number }> {
  const records = new Map<string, { wins: number; losses: number }>();
  for (const team of state.teams) records.set(team.teamId, { wins: 0, losses: 0 });
  for (const game of state.season.games) {
    if (game.phase !== 'regular') continue;
    const home = records.get(game.homeTeamId);
    const away = records.get(game.awayTeamId);
    if (home === undefined || away === undefined) continue;
    if (game.homePoints >= game.awayPoints) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
  }
  return records;
}

function fallbackPlayer(
  players: readonly HotSeatPlayer[],
  state: HotSeatState,
  userTeam: HotSeatTeam,
): HotSeatPlayer | null {
  const sorted = [...players].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      left.playerId.localeCompare(right.playerId),
  );
  return (
    pickOne(
      sorted.filter((player) => player.teamId !== userTeam.teamId).slice(0, 6),
      `${state.seasonKey}|fallback-star`,
    ) ??
    sorted[0] ??
    null
  );
}

function fallbackTeam(
  teams: readonly HotSeatTeam[],
  state: HotSeatState,
  seed: string,
  excludeTeamId: string | null = null,
): HotSeatTeam | null {
  const candidates = teams.filter(
    (team) => excludeTeamId === null || team.teamId !== excludeTeamId,
  );
  return pickOne(candidates.length > 0 ? candidates : teams, `${state.seasonKey}|${seed}`);
}

function finalizeRumors(drafts: readonly RumorDraft[]): WireRumor[] {
  return drafts.map((draft, index) => {
    const ageIndex = fnv1a(`${draft.key}|${draft.text}`) % RUMOR_AGE_LABELS.length;
    return {
      id: `${draft.key}-${index}`,
      tag: draft.tag,
      text: draft.text,
      teamId: draft.teamId,
      teamName: draft.teamName,
      ageLabel: RUMOR_AGE_LABELS[ageIndex] ?? 'Today',
    };
  });
}

/** Generated league whispers derived from the current run state. */
export function wireRumorsForState(state: HotSeatState, limit = 6): WireRumor[] {
  const safeLimit = Math.max(1, Math.min(10, Math.floor(limit)));
  const teams = [...state.teams].sort((left, right) => left.teamId.localeCompare(right.teamId));
  const teamById = teamLookupOf(teams);
  const userTeam =
    teamById.get(state.userTeamId) ??
    teams.find((team) => team.teamId === state.userTeamId) ??
    teams[0];
  if (userTeam === undefined) return [];

  const players = [...state.players].sort(
    (left, right) =>
      right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
      left.playerId.localeCompare(right.playerId),
  );
  const userStar = players.find((player) => player.teamId === userTeam.teamId) ?? null;
  const otherStars = players.filter((player) => player.teamId !== userTeam.teamId).slice(0, 6);
  const target = pickOne(otherStars, `${state.seasonKey}|target|${userTeam.teamId}`);

  const records = recordsByTeam(state);
  const playedTeams = teams.filter((team) => {
    const record = records.get(team.teamId);
    return record !== undefined && record.wins + record.losses > 0;
  });
  const sortedByRecord = [...playedTeams].sort((left, right) => {
    const leftRecord = records.get(left.teamId);
    const rightRecord = records.get(right.teamId);
    const leftGames = (leftRecord?.wins ?? 0) + (leftRecord?.losses ?? 0);
    const rightGames = (rightRecord?.wins ?? 0) + (rightRecord?.losses ?? 0);
    const leftPct = leftGames === 0 ? 0 : (leftRecord?.wins ?? 0) / leftGames;
    const rightPct = rightGames === 0 ? 0 : (rightRecord?.wins ?? 0) / rightGames;
    return (
      rightPct - leftPct ||
      (rightRecord?.wins ?? 0) - (leftRecord?.wins ?? 0) ||
      left.teamId.localeCompare(right.teamId)
    );
  });
  const bestRecordTeam = sortedByRecord[0] ?? null;
  const worstRecordTeam = sortedByRecord.at(-1) ?? null;

  const restless =
    [...state.players]
      .filter((player) => player.summaryRatings.overallRating >= 76)
      .sort(
        (left, right) =>
          left.starPatience - right.starPatience ||
          right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
          left.playerId.localeCompare(right.playerId),
      )[0] ??
    userStar ??
    null;

  const draftPick: HotSeatDraftPickAsset | null =
    [...state.draftAssets]
      .filter((asset): asset is HotSeatDraftPickAsset => asset.kind === 'pick')
      .sort(
        (left, right) =>
          Number(right.round === 1) - Number(left.round === 1) ||
          left.draftYear - right.draftYear ||
          left.pickId.localeCompare(right.pickId),
      )[0] ?? null;

  const latestInjury =
    [...state.injuryEvents].reverse().find((event) => event.seasonKey === state.seasonKey) ??
    [...state.injuryEvents].at(-1) ??
    null;

  const drafts: RumorDraft[] = [];
  const push = (draft: RumorDraft | null): void => {
    if (draft === null) return;
    if (drafts.some((existing) => existing.key === draft.key || existing.text === draft.text)) {
      return;
    }
    drafts.push(draft);
  };

  if (userStar !== null) {
    const variant = fnv1a(`${state.seasonKey}|user-star|${userStar.playerId}`) % 2;
    push({
      key: `user-star:${userStar.playerId}`,
      tag: 'Rumor',
      teamId: userTeam.teamId,
      teamName: userTeam.displayName,
      text:
        variant === 0
          ? `Rival executives are monitoring ${userTeam.displayName} and ${userStar.displayName} — one GM called them “the team everyone is waiting on” this ${state.seasonKey}.`
          : `There is quiet buzz that ${userStar.displayName} has admirers across the league, but ${userTeam.displayName} have shown zero interest in moving him.`,
    });
  }

  if (target !== null) {
    const targetTeam = teamById.get(target.teamId);
    if (targetTeam !== undefined) {
      const variant = fnv1a(`${state.seasonKey}|target|${target.playerId}`) % 2;
      push({
        key: `target:${target.playerId}`,
        tag: 'Trade talk',
        teamId: targetTeam.teamId,
        teamName: targetTeam.displayName,
        text:
          variant === 0
            ? `At least three contenders have called ${targetTeam.displayName} about ${target.displayName}, league sources said — the asking price starts with a rotation piece and a first-round pick.`
            : `Rival execs are circling ${target.displayName} (${targetTeam.displayName}) as the deadline’s top swing target, though ${targetTeam.displayName} have yet to set a price.`,
      });
    }
  }

  if (
    bestRecordTeam !== null &&
    worstRecordTeam !== null &&
    bestRecordTeam.teamId !== worstRecordTeam.teamId
  ) {
    const bestRecord = records.get(bestRecordTeam.teamId);
    const worstRecord = records.get(worstRecordTeam.teamId);
    if (bestRecord !== undefined && worstRecord !== undefined) {
      push({
        key: `market:${bestRecordTeam.teamId}:${worstRecordTeam.teamId}`,
        tag: 'Rumor',
        teamId: bestRecordTeam.teamId,
        teamName: bestRecordTeam.displayName,
        text: `${bestRecordTeam.displayName} (${String(bestRecord.wins)}-${String(bestRecord.losses)}) are scanning for wing depth while rival execs expect ${worstRecordTeam.displayName} (${String(worstRecord.wins)}-${String(worstRecord.losses)}) to be open for business, setting up a buyer-seller market.`,
      });
    }
  } else {
    const wildA = fallbackTeam(teams, state, 'wild-a') ?? userTeam;
    const wildB =
      fallbackTeam(teams, state, 'wild-b', wildA.teamId) ??
      teams.find((team) => team.teamId !== wildA.teamId) ??
      userTeam;
    push({
      key: `market-wild:${wildA.teamId}:${wildB.teamId}`,
      tag: 'Rumor',
      teamId: wildA.teamId,
      teamName: wildA.displayName,
      text: `Scouts are split on ${wildA.displayName} and ${wildB.displayName} heading into ${state.seasonKey}; one rival exec called both “wild cards” in the trade market.`,
    });
  }

  if (restless !== null && restless.starPatience <= 74) {
    const restlessTeam = teamById.get(restless.teamId)?.displayName ?? restless.teamId;
    push({
      key: `patience:${restless.playerId}`,
      tag: 'Rumor',
      teamId: restless.teamId,
      teamName: restlessTeam,
      text: `There is growing chatter around ${restless.displayName} and ${restlessTeam} after a ${String(restless.starPatience)}-patience stretch, with one source saying his camp wants to see a winner built around him.`,
    });
  }

  if (draftPick !== null) {
    const owner =
      teamById.get(draftPick.ownerTeamId) ?? teamById.get(draftPick.originalTeamId) ?? null;
    if (owner !== null) {
      const roundLabel = draftPick.round === 1 ? 'first-round' : 'second-round';
      push({
        key: `pick:${draftPick.pickId}`,
        tag: 'Draft buzz',
        teamId: owner.teamId,
        teamName: owner.displayName,
        text: `Scouts are already filing reports on the ${owner.displayName}’s ${String(draftPick.draftYear)} ${roundLabel} pick; at least two teams have called to check its price.`,
      });
    }
  }

  if (latestInjury !== null) {
    const injuryTeam = teamById.get(latestInjury.teamId)?.displayName ?? latestInjury.teamId;
    push({
      key: `injury:${latestInjury.eventId}`,
      tag: 'Medical',
      teamId: latestInjury.teamId,
      teamName: injuryTeam,
      text: `${injuryTeam} are expected to be cautious with ${latestInjury.displayName} (${latestInjury.injuryLabel}), and rival executives are watching for a short-term roster move.`,
    });
  }

  if (state.phase === 'options-extensions-fa') {
    push({
      key: 'phase:free-agency',
      tag: 'Front office',
      teamId: userTeam.teamId,
      teamName: userTeam.displayName,
      text: `Agents expect ${userTeam.displayName} to be active in free agency — rival front offices are watching their cap sheet closely.`,
    });
  } else if (state.phase === 'lottery-and-draft') {
    const firstOrderTeamId = state.draft?.order[0]?.teamId ?? null;
    const draftTeam =
      (firstOrderTeamId === null ? undefined : teamById.get(firstOrderTeamId)) ?? userTeam;
    push({
      key: `phase:draft:${draftTeam.teamId}`,
      tag: 'Draft buzz',
      teamId: draftTeam.teamId,
      teamName: draftTeam.displayName,
      text: `The lottery order is set and ${draftTeam.displayName} are already taking calls on their lottery pick, per league sources.`,
    });
  } else if (state.phase === 'progression-and-retirements' || state.phase === 'next-season-setup') {
    push({
      key: 'phase:offseason',
      tag: 'Front office',
      teamId: userTeam.teamId,
      teamName: userTeam.displayName,
      text: `Front offices are bracing for a busy offseason, with ${userTeam.displayName} expected to shop for a secondary creator.`,
    });
  }

  const altTeam = fallbackTeam(teams, state, 'alt-team', userTeam.teamId) ?? userTeam;
  const altTeamB =
    fallbackTeam(teams, state, 'alt-team-b', altTeam.teamId) ??
    teams.find((team) => team.teamId !== altTeam.teamId) ??
    userTeam;
  const altStar = fallbackPlayer(state.players, state, userTeam);
  const altStarTeam = altStar === null ? null : (teamById.get(altStar.teamId) ?? null);

  const fillers: RumorDraft[] = [];
  if (altStar !== null && altStarTeam !== null) {
    fillers.push(
      {
        key: `filler-star:${altStar.playerId}`,
        tag: 'Trade talk',
        teamId: altStarTeam.teamId,
        teamName: altStarTeam.displayName,
        text: `${altStar.displayName} has been the most-mentioned name among league executives this week, though ${altStarTeam.displayName} have downplayed any trade chatter.`,
      },
      {
        key: `filler-star-2:${altStar.playerId}`,
        tag: 'Rumor',
        teamId: altStarTeam.teamId,
        teamName: altStarTeam.displayName,
        text: `One rival scout left a recent ${altStarTeam.displayName} game convinced ${altStar.displayName} is the piece that could swing the ${state.seasonKey} title race.`,
      },
    );
  }
  fillers.push(
    {
      key: `filler-alt:${altTeam.teamId}`,
      tag: 'Rumor',
      teamId: altTeam.teamId,
      teamName: altTeam.displayName,
      text: `Several front offices are monitoring ${altTeam.displayName}’s rotation, with one rival exec predicting a trade before the deadline.`,
    },
    {
      key: `filler-alt-b:${altTeamB.teamId}`,
      tag: 'Front office',
      teamId: altTeamB.teamId,
      teamName: altTeamB.displayName,
      text: `The ${altTeamB.displayName} front office has been the most active on the phones this week, per league sources.`,
    },
    {
      key: `filler-user:${userTeam.teamId}`,
      tag: 'Rumor',
      teamId: userTeam.teamId,
      teamName: userTeam.displayName,
      text: `Rival executives expect ${userTeam.displayName} to make at least one more move before the roster locks, with wing depth at the top of the list.`,
    },
    {
      key: `filler-alt-c:${altTeam.teamId}`,
      tag: 'Rumor',
      teamId: altTeam.teamId,
      teamName: altTeam.displayName,
      text: `One rival scout called ${altTeam.displayName} “a team to watch” if they fall out of the race, pointing to their depth and flexible contracts.`,
    },
  );

  for (const filler of fillers) {
    if (drafts.length >= safeLimit) break;
    push(filler);
  }

  return finalizeRumors(drafts.slice(0, safeLimit));
}

/** Confirmed league deals up top, then generated whispers to fill the card. */
export function wireLeagueRumors(state: HotSeatState, limit = 7): WireRumor[] {
  const safeLimit = Math.max(1, Math.min(10, Math.floor(limit)));
  const deals: WireRumor[] = [...state.leagueTransactions]
    .reverse()
    .slice(0, 2)
    .map((deal) => ({
      id: `deal-${deal.transactionId}`,
      tag: 'League deal' as const,
      text: deal.summary,
      teamId: deal.teamAId,
      teamName: deal.teamAName,
      ageLabel: 'Confirmed',
    }));
  const rumorLimit = Math.max(1, safeLimit - deals.length);
  return [...deals, ...wireRumorsForState(state, rumorLimit)].slice(0, safeLimit);
}
