import type { UniverseDraftPickAsset, UniversePlayer, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
import { universeRegularStatsRows } from '@hoop-rush/engine';
import { teamMapOf } from './universe-presentation-teams.ts';
import { wireSimAgeLabel } from './universe-wire-social.ts';

/**
 * Deterministic rumor mill for the Around the League tab.
 *
 * Every item is derived from saved league facts (roster, contracts, standings,
 * injuries, picks, and recent deals) plus a stable hash for phrasing and age.
 * No Math.random, no stored state: the same save always shows the same rumors.
 */

export type WireRumorTag =
  | 'Rumor'
  | 'Trade talk'
  | 'Draft buzz'
  | 'Medical'
  | 'Front office'
  | 'League deal'
  | 'Award race'
  | 'Coaching'
  | 'Lottery watch'
  | 'Result';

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
  /** Simulated slot/season the underlying fact happened (ages advance with the universe clock). */
  readonly slot?: number | null;
  readonly seasonKey?: string | null;
}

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

function recordsByTeam(state: UniverseState): Map<string, { wins: number; losses: number }> {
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

function fallbackPlayer(players: readonly UniversePlayer[], state: UniverseState, userTeam: FranchiseUniverseTeam): UniversePlayer | null {
  const sorted = [...players].sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
  );
  return (
    pickOne(sorted.filter((player) => player.teamId !== userTeam.teamId).slice(0, 6), `${state.seasonKey}|fallback-star`) ??
    sorted[0] ??
    null
  );
}

function fallbackTeam(
  teams: readonly FranchiseUniverseTeam[],
  state: UniverseState,
  seed: string,
  excludeTeamId: string | null = null,
): FranchiseUniverseTeam | null {
  const candidates = teams.filter((team) => excludeTeamId === null || team.teamId !== excludeTeamId);
  return pickOne(candidates.length > 0 ? candidates : teams, `${state.seasonKey}|${seed}`);
}

function finalizeRumors(drafts: readonly RumorDraft[], state: UniverseState): WireRumor[] {
  return drafts.map((draft, index) => {
    // Facts with a real slot keep it; timeless whispers are spread over
    // the last ten slots by stable hash so their age still advances with
    // the simulated calendar instead of freezing at "2h ago" forever.
    const spreadSlot =
      draft.slot === undefined ? Math.max(0, state.season.completedRegularSlots - (fnv1a(`${draft.key}|${draft.text}`) % 10)) : draft.slot;
    return {
      id: `${draft.key}-${String(index)}`,
      tag: draft.tag,
      text: draft.text,
      teamId: draft.teamId,
      teamName: draft.teamName,
      ageLabel: wireSimAgeLabel(state, spreadSlot, draft.seasonKey ?? state.seasonKey),
    };
  });
}

/** Generated league whispers derived from the current run state. */
export function wireRumorsForState(state: UniverseState, limit = 6): WireRumor[] {
  const safeLimit = Math.max(1, Math.min(10, Math.floor(limit)));
  const teams = [...state.teams].sort((left, right) => left.teamId.localeCompare(right.teamId));
  const teamById = teamMapOf(teams);
  const userTeam = teamById.get(state.userTeamId) ?? teams.find((team) => team.teamId === state.userTeamId) ?? teams[0];
  if (userTeam === undefined) return [];

  const players = [...state.players].sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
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
    return rightPct - leftPct || (rightRecord?.wins ?? 0) - (leftRecord?.wins ?? 0) || left.teamId.localeCompare(right.teamId);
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
      )[0] ?? userStar;

  const draftPick: UniverseDraftPickAsset | null =
    [...state.draftAssets]
      .filter((asset): asset is UniverseDraftPickAsset => asset.kind === 'pick')
      .sort(
        (left, right) =>
          Number(right.round === 1) - Number(left.round === 1) ||
          left.draftYear - right.draftYear ||
          left.pickId.localeCompare(right.pickId),
      )[0] ?? null;

  const latestInjury =
    [...state.injuryEvents].reverse().find((event) => event.seasonKey === state.seasonKey) ?? [...state.injuryEvents].at(-1) ?? null;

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

  if (bestRecordTeam !== null && worstRecordTeam !== null && bestRecordTeam.teamId !== worstRecordTeam.teamId) {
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
    const wildB = fallbackTeam(teams, state, 'wild-b', wildA.teamId) ?? teams.find((team) => team.teamId !== wildA.teamId) ?? userTeam;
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
    const owner = teamById.get(draftPick.ownerTeamId) ?? teamById.get(draftPick.originalTeamId) ?? null;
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
      slot: latestInjury.slot,
      seasonKey: latestInjury.seasonKey,
    });
  }

  // Scoring race: the league's current points-per-game leader is the name
  // award voters (and rival game plans) keep circling.
  const scoringLeader = [...universeRegularStatsRows(state)]
    .filter((row) => row.gamesPlayed >= 10 && row.points > 0)
    .sort(
      (left, right) => right.points / right.gamesPlayed - left.points / left.gamesPlayed || left.playerId.localeCompare(right.playerId),
    )[0];
  if (scoringLeader !== undefined) {
    const leaderPlayer = state.players.find((player) => player.playerId === scoringLeader.playerId) ?? null;
    const leaderTeam = leaderPlayer === null ? null : (teamById.get(leaderPlayer.teamId) ?? null);
    if (leaderPlayer !== null && leaderTeam !== null) {
      const ppg = (scoringLeader.points / scoringLeader.gamesPlayed).toFixed(1);
      const variant = fnv1a(`${state.seasonKey}|scoring-leader|${leaderPlayer.playerId}`) % 2;
      push({
        key: `scoring-leader:${leaderPlayer.playerId}`,
        tag: 'Award race',
        teamId: leaderTeam.teamId,
        teamName: leaderTeam.displayName,
        text:
          variant === 0
            ? `MVP chatter is centering on ${leaderPlayer.displayName} (${leaderTeam.displayName}) — a league-best ${ppg} points per game has rival coaches redrawing coverages.`
            : `League sources say ${leaderPlayer.displayName}'s ${ppg} points per game (${leaderTeam.displayName}) has him atop early MVP straw polls.`,
      });
    }
  }

  // Stocks leader: the defensive award race has its own frontrunner, and
  // rim protection this loud bends whole offenses around it.
  const stocksLeader = [...universeRegularStatsRows(state)]
    .filter((row) => row.gamesPlayed >= 15 && row.steals + row.blocks > 0)
    .sort(
      (left, right) =>
        (right.steals + right.blocks) / right.gamesPlayed - (left.steals + left.blocks) / left.gamesPlayed ||
        left.playerId.localeCompare(right.playerId),
    )[0];
  if (stocksLeader !== undefined) {
    const stocksPlayer = state.players.find((player) => player.playerId === stocksLeader.playerId) ?? null;
    const stocksTeam = stocksPlayer === null ? null : (teamById.get(stocksPlayer.teamId) ?? null);
    if (stocksPlayer !== null && stocksTeam !== null) {
      const stocksPerGame = ((stocksLeader.steals + stocksLeader.blocks) / stocksLeader.gamesPlayed).toFixed(1);
      push({
        key: `stocks-leader:${stocksPlayer.playerId}`,
        tag: 'Award race',
        teamId: stocksTeam.teamId,
        teamName: stocksTeam.displayName,
        text: `Defensive Player of the Year chatter starts with ${stocksPlayer.displayName} (${stocksTeam.displayName}) — a league-best ${stocksPerGame} stocks per game has offenses redrawing their drive lanes.`,
      });
    }
  }

  // Hot seat: a team that has dropped nearly everything lately becomes the
  // coaching carousel's first rumor, whatever the front office says.
  const formByTeam = new Map<string, { played: number; last10Wins: number }>();
  for (const team of teams) {
    const results: boolean[] = [];
    for (const game of state.season.games) {
      if (game.phase !== 'regular') continue;
      if (game.homeTeamId === team.teamId) results.push(game.homePoints >= game.awayPoints);
      else if (game.awayTeamId === team.teamId) results.push(game.awayPoints > game.homePoints);
    }
    formByTeam.set(team.teamId, { played: results.length, last10Wins: results.slice(-10).filter(Boolean).length });
  }
  const hotSeatTeam = teams
    .filter((team) => {
      const form = formByTeam.get(team.teamId);
      return form !== undefined && form.played >= 20 && form.last10Wins <= 3;
    })
    .sort((left, right) => {
      const leftForm = formByTeam.get(left.teamId);
      const rightForm = formByTeam.get(right.teamId);
      const leftUser = left.teamId === userTeam.teamId ? 1 : 0;
      const rightUser = right.teamId === userTeam.teamId ? 1 : 0;
      return leftUser - rightUser || (leftForm?.last10Wins ?? 0) - (rightForm?.last10Wins ?? 0) || left.teamId.localeCompare(right.teamId);
    })[0];
  if (hotSeatTeam !== undefined) {
    const form = formByTeam.get(hotSeatTeam.teamId);
    push({
      key: `hot-seat:${hotSeatTeam.teamId}`,
      tag: 'Coaching',
      teamId: hotSeatTeam.teamId,
      teamName: hotSeatTeam.displayName,
      text: `The seat is warming in ${hotSeatTeam.displayName} — just ${String(form?.last10Wins ?? 0)} wins in the last 10, and rival execs are already connecting assistants to the job.`,
    });
  }

  // Lottery watch: the league's worst record deep into the season turns
  // every loss into draft equity talk.
  if (worstRecordTeam !== null) {
    const worstRecord = records.get(worstRecordTeam.teamId);
    const played = (worstRecord?.wins ?? 0) + (worstRecord?.losses ?? 0);
    if (worstRecord !== undefined && played >= 30 && worstRecord.wins / played <= 0.35) {
      push({
        key: `lottery-watch:${worstRecordTeam.teamId}`,
        tag: 'Lottery watch',
        teamId: worstRecordTeam.teamId,
        teamName: worstRecordTeam.displayName,
        text: `Tank watch: ${worstRecordTeam.displayName} (${String(worstRecord.wins)}-${String(worstRecord.losses)}) are sitting at the front of the lottery queue — every loss is being priced like draft equity.`,
      });
    }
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
    const draftTeam = (firstOrderTeamId === null ? undefined : teamById.get(firstOrderTeamId)) ?? userTeam;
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
    fallbackTeam(teams, state, 'alt-team-b', altTeam.teamId) ?? teams.find((team) => team.teamId !== altTeam.teamId) ?? userTeam;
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

  return finalizeRumors(drafts.slice(0, safeLimit), state);
}

/**
 * Game-reactive items: what the last results actually did — an eruption
 * line, a streak, a return from a long absence. Facts only, slotted at
 * the game/event they came from.
 */
export function wireGameReactionsForState(state: UniverseState, limit = 3): WireRumor[] {
  const safeLimit = Math.max(1, Math.min(5, Math.floor(limit)));
  const drafts: RumorDraft[] = [];
  const teamById = teamMapOf(state.teams);
  const userGames = state.season.games
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset);
  const last = userGames.at(-1);
  if (last !== undefined && last.boxScore !== undefined && last.boxScore.length > 0) {
    const star = [...last.boxScore].sort(
      (a, b) => b.points + b.rebounds + b.assists - (a.points + a.rebounds + a.assists) || b.points - a.points,
    )[0];
    if (star !== undefined && star.points >= 28) {
      const starTeam = teamById.get(star.teamId) ?? null;
      const isHome = last.homeTeamId === state.userTeamId;
      const userPts = isHome ? last.homePoints : last.awayPoints;
      const oppPts = isHome ? last.awayPoints : last.homePoints;
      drafts.push({
        key: `reaction-eruption:${last.gameId}`,
        tag: 'Result',
        text: `${star.displayName} erupted for ${String(star.points)} PTS · ${String(star.rebounds)} REB · ${String(star.assists)} AST in ${starTeam?.displayName ?? 'the'} ${userPts > oppPts ? 'win' : 'loss'} (${String(userPts)}–${String(oppPts)}).`,
        teamId: star.teamId,
        teamName: starTeam?.displayName ?? null,
        slot: last.slot,
        seasonKey: state.seasonKey,
      });
    }
  }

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
  if (Math.abs(streak) >= 4 && last !== undefined) {
    const userTeam = teamById.get(state.userTeamId) ?? null;
    drafts.push({
      key: `reaction-streak:${state.seasonKey}:${String(streak)}:${String(userGames.length)}`,
      tag: 'Result',
      text:
        streak > 0
          ? `${userTeam?.displayName ?? 'Your team'} have won ${String(streak)} straight — the timeline noticed.`
          : `${userTeam?.displayName ?? 'Your team'} have dropped ${String(-streak)} straight. Something has to give.`,
      teamId: state.userTeamId,
      teamName: userTeam?.displayName ?? null,
      slot: last.slot,
      seasonKey: state.seasonKey,
    });
  }

  const longAbsence = [...state.injuryEvents].reverse().find((event) => event.seasonKey === state.seasonKey && event.gamesOut >= 12);
  if (longAbsence !== undefined) {
    const health = state.season.health[longAbsence.teamId]?.players[longAbsence.playerId];
    const backNow = health === undefined || (health.injuryGamesRemaining ?? 0) === 0;
    if (backNow) {
      const team = teamById.get(longAbsence.teamId) ?? null;
      drafts.push({
        key: `reaction-return:${longAbsence.eventId}`,
        tag: 'Medical',
        text: `${longAbsence.displayName} is back after the ${longAbsence.injuryLabel} cost him ~${String(longAbsence.gamesOut)} games${team === null ? '' : ` for ${team.displayName}`}.`,
        teamId: longAbsence.teamId,
        teamName: team?.displayName ?? null,
        slot: longAbsence.slot,
        seasonKey: longAbsence.seasonKey,
      });
    }
  }

  return finalizeRumors(drafts.slice(0, safeLimit), state);
}

/** Confirmed league deals + latest game reactions up top, then generated whispers to fill the card. */
export function wireLeagueRumors(state: UniverseState, limit = 7): WireRumor[] {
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
      ageLabel: wireSimAgeLabel(state, deal.slot, deal.seasonKey),
    }));
  const reactions = wireGameReactionsForState(state, 2);
  const rumorLimit = Math.max(1, safeLimit - deals.length - reactions.length);
  return [...deals, ...reactions, ...wireRumorsForState(state, rumorLimit)].slice(0, safeLimit);
}
