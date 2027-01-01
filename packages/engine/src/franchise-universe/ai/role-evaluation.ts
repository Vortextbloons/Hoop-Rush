import type { UniversePlayer, UniverseState, TradeGmPersonality, TradeProposal } from '@hoop-rush/data-contracts';
import { canPlay } from '../../domain/positions.ts';
import { TRADE_GM_PERSONALITY_LABELS } from '../../trade/valuation.ts';
import { compareIds, round1 } from '../util.ts';
import { teamRoster } from '../systems/util.ts';
import type { UniverseExperimentPlayerSnapshot, UniversePlayerRole, UniverseTeamTimeline } from './types.ts';

export { teamRoster };

export function sortedByOverall(players: readonly UniversePlayer[]): UniversePlayer[] {
  return [...players].sort(
    (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
  );
}

export function gmOf(state: UniverseState, teamId: string): TradeGmPersonality {
  return state.teams.find((team) => team.teamId === teamId)?.gmPersonality ?? 'balanced';
}

export function gmLabel(personality: TradeGmPersonality): string {
  return TRADE_GM_PERSONALITY_LABELS[personality];
}

export function injuryEntry(
  state: UniverseState,
  teamId: string,
  playerId: string,
): UniverseState['season']['health'][string]['players'][string] | undefined {
  return state.season.health[teamId]?.players[playerId];
}

export function classifyUniversePlayerRole(player: UniversePlayer): UniversePlayerRole {
  const ratings = player.detailedRatings;
  const big = canPlay(player.positions.playable, 'C') || player.positions.primary === 'PF';
  if (big) {
    const rim = (ratings.block + ratings.interiorDefense + ratings.defensiveRebound + ratings.strength) / 4;
    const stretch = (ratings.threePoint + ratings.midrange + ratings.freeThrow + ratings.offensiveIq) / 4;
    const glass = (ratings.offensiveRebound + ratings.defensiveRebound + ratings.strength + ratings.interiorDefense) / 4;
    if (stretch >= rim && stretch >= glass && ratings.threePoint >= 66) return 'stretch-big';
    if (rim >= glass) return 'rim-protector';
    return 'glass-cleaner';
  }
  const handle = (ratings.ballHandling + ratings.passing + ratings.offensiveIq + ratings.speed) / 4;
  const shoot = (ratings.threePoint + ratings.midrange + ratings.freeThrow + ratings.offensiveIq) / 4;
  const defense = (ratings.perimeterDefense + ratings.steal + ratings.defensiveIq + ratings.speed) / 4;
  if (player.positions.primary === 'PG' || (handle >= 70 && handle >= shoot && handle >= defense)) {
    return 'ballhandler';
  }
  if (shoot >= defense && ratings.threePoint >= 64) return 'wing-shooter';
  if (defense >= shoot) return 'wing-defender';
  return 'wing-shooter';
}

export function roleNeedForUniversePlayer(player: UniversePlayer): UniversePlayerRole {
  const primary = player.positions.primary;
  const role = classifyUniversePlayerRole(player);
  if (primary === 'C' || primary === 'PF') {
    if (role === 'stretch-big' && player.detailedRatings.threePoint < 72) return 'rim-protector';
    return role;
  }
  if (primary === 'PG') return 'ballhandler';
  if (primary === 'SG' || primary === 'SF') {
    return role === 'ballhandler' ? 'wing-shooter' : role;
  }
  return role;
}

export function roleFitScoreFor(input: {
  readonly player: UniversePlayer;
  readonly need: UniversePlayerRole;
  readonly timeline: UniverseTeamTimeline;
  readonly gmPersonality: TradeGmPersonality;
}): number {
  const { player, need, timeline } = input;
  const ratings = player.detailedRatings;
  let positional = 0.2;
  if (need === 'rim-protector' || need === 'glass-cleaner' || need === 'stretch-big') {
    positional = canPlay(player.positions.playable, 'C')
      ? 1
      : canPlay(player.positions.playable, 'PF')
        ? 0.75
        : canPlay(player.positions.playable, 'SF')
          ? 0.25
          : 0.05;
  } else if (need === 'ballhandler') {
    positional = canPlay(player.positions.playable, 'PG')
      ? 1
      : canPlay(player.positions.playable, 'SG')
        ? 0.78
        : canPlay(player.positions.playable, 'SF')
          ? 0.3
          : 0.05;
  } else {
    positional = canPlay(player.positions.playable, 'SF')
      ? 1
      : canPlay(player.positions.playable, 'SG') || canPlay(player.positions.playable, 'PF')
        ? 0.68
        : 0.2;
  }
  let skill = 60;
  switch (need) {
    case 'ballhandler':
      skill =
        0.35 * ratings.ballHandling + 0.25 * ratings.passing + 0.2 * ratings.offensiveIq + 0.1 * ratings.speed + 0.1 * ratings.threePoint;
      break;
    case 'rim-protector':
      skill =
        0.32 * ratings.block +
        0.28 * ratings.interiorDefense +
        0.18 * ratings.defensiveRebound +
        0.12 * ratings.strength +
        0.1 * ratings.defensiveIq;
      break;
    case 'glass-cleaner':
      skill =
        0.3 * ratings.offensiveRebound +
        0.35 * ratings.defensiveRebound +
        0.15 * ratings.strength +
        0.1 * ratings.interiorDefense +
        0.1 * ratings.vertical;
      break;
    case 'stretch-big':
      skill =
        0.4 * ratings.threePoint +
        0.2 * ratings.midrange +
        0.2 * ratings.defensiveRebound +
        0.1 * ratings.interiorDefense +
        0.1 * ratings.freeThrow;
      break;
    case 'wing-shooter':
      skill =
        0.4 * ratings.threePoint +
        0.2 * ratings.midrange +
        0.15 * ratings.freeThrow +
        0.15 * ratings.perimeterDefense +
        0.1 * ratings.speed;
      break;
    case 'wing-defender':
      skill =
        0.35 * ratings.perimeterDefense + 0.2 * ratings.steal + 0.2 * ratings.defensiveIq + 0.15 * ratings.speed + 0.1 * ratings.threePoint;
      break;
  }
  // One ranking score: role skill + current ability + positional fit, with a
  // single timeline tilt (contenders buy prime years, rebuilders buy youth
  // and upside). GM personality already shapes trade dollar values in
  // trade/valuation.ts, so it is not re-applied here.
  const overall = player.summaryRatings.overallRating;
  let score = skill * 0.72 + overall * 0.18 + positional * 14;
  if (timeline === 'soft-retool' || timeline === 'full-tank') {
    score += Math.max(0, 27 - player.age) * 1.15 + Math.max(0, player.potentialOverall - overall) * 0.45;
    score -= Math.max(0, player.age - 28) * 1.4;
  } else if (timeline === 'all-in-contender' || timeline === 'playoff-hopeful') {
    if (player.age >= 25 && player.age <= 33) score += 4;
    if (player.age <= 20) score -= 3;
  }
  return round1(score);
}

export type SpecialistKind = 'shot-blocker' | 'microwave-scorer' | 'defensive-pest';

export interface SpecialistCandidate {
  readonly player: UniversePlayer;
  readonly kind: SpecialistKind;
  readonly score: number;
}

export function specialistCandidatesFor(players: readonly UniversePlayer[]): SpecialistCandidate[] {
  const candidates: SpecialistCandidate[] = [];
  for (const player of players) {
    const r = player.detailedRatings;
    if (canPlay(player.positions.playable, 'C') || canPlay(player.positions.playable, 'PF')) {
      const score = 0.45 * r.block + 0.25 * r.interiorDefense + 0.18 * r.defensiveRebound + 0.12 * r.strength;
      if (score >= 52) {
        candidates.push({ player, kind: 'shot-blocker', score });
      }
    }
    if (canPlay(player.positions.playable, 'PG') || canPlay(player.positions.playable, 'SG') || canPlay(player.positions.playable, 'SF')) {
      const usage = player.tendencies.usageRate;
      const microwave = 0.35 * r.threePoint + 0.22 * r.midrange + 0.15 * r.freeThrow + 0.13 * r.offensiveIq + 0.15 * Math.min(40, usage);
      if ((usage >= 20 || (r.threePoint >= 72 && (r.ballHandling >= 68 || r.offensiveIq >= 70))) && microwave >= 56) {
        candidates.push({ player, kind: 'microwave-scorer', score: microwave });
      }
      const pest = 0.35 * r.steal + 0.3 * r.perimeterDefense + 0.2 * r.defensiveIq + 0.15 * r.speed;
      if ((r.steal >= 65 || r.perimeterDefense >= 68) && pest >= 54) {
        candidates.push({ player, kind: 'defensive-pest', score: pest });
      }
    }
  }
  return candidates.sort(
    (left, right) =>
      right.score + right.player.summaryRatings.overallRating * 0.12 - (left.score + left.player.summaryRatings.overallRating * 0.12) ||
      compareIds(left.player.playerId, right.player.playerId),
  );
}

const BLOOD_RIVAL_PAIRS: ReadonlySet<string> = new Set(
  [
    ['lakers', 'celtics'],
    ['knicks', 'nets'],
    ['clippers', 'lakers'],
    ['warriors', 'cavaliers'],
    ['warriors', 'lakers'],
    ['celtics', 'sixers'],
    ['heat', 'knicks'],
    ['bulls', 'pistons'],
    ['spurs', 'rockets'],
    ['mavericks', 'spurs'],
    ['suns', 'spurs'],
    ['bucks', 'bulls'],
  ].map(([first, second]) => [first, second].sort().join('|')),
);

export function areBloodRivals(leftTeamId: string, rightTeamId: string): boolean {
  return BLOOD_RIVAL_PAIRS.has([leftTeamId, rightTeamId].sort().join('|'));
}

export function isYoungCorePlayer(player: UniversePlayer): boolean {
  const overall = player.summaryRatings.overallRating;
  return overall >= 82 || (player.age <= 23 && (overall >= 78 || player.potentialOverall - overall >= 8));
}

export function playerSnapshot(player: UniversePlayer): UniverseExperimentPlayerSnapshot {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    age: player.age,
    overall: Math.round(player.summaryRatings.overallRating),
    role: classifyUniversePlayerRole(player),
  };
}

export const UNIVERSE_ROLE_NEED_LABELS: Readonly<Record<UniversePlayerRole, string>> = {
  ballhandler: 'a lead ballhandler',
  'wing-shooter': 'perimeter shooting',
  'wing-defender': 'a defensive wing',
  'rim-protector': 'rim protection',
  'glass-cleaner': 'rebounding',
  'stretch-big': 'a stretch big',
};

export interface UniverseTeamShoppingList {
  /** Up to three roster needs, most pressing first. */
  readonly needs: UniversePlayerRole[];
  /** Roles with rotation depth to spare (the tradeable surplus). */
  readonly surplus: UniversePlayerRole[];
  /** Human phrases for `needs`, parallel to the role list. */
  readonly labels: string[];
}

const ALL_ROLES: UniversePlayerRole[] = ['ballhandler', 'wing-shooter', 'wing-defender', 'rim-protector', 'glass-cleaner', 'stretch-big'];

/**
 * A team's specific shopping list: what its actual rotation lacks,
 * derived from position playable-depth, role classification of the top
 * nine, and where its team profile sits against the league (elite
 * offense leaky defense wants a stopper, not the best available scorer).
 * Pure derivation from the current roster — the living market uses it to
 * rank fits, Rival Intel shows it to the user. No RNG.
 */
export function shoppingListForTeam(state: UniverseState, teamId: string): UniverseTeamShoppingList {
  const roster = teamRoster(state, teamId);
  const rotation = sortedByOverall(roster).slice(0, 9);
  const counts = new Map<UniversePlayerRole, number>();
  for (const player of rotation) {
    const role = classifyUniversePlayerRole(player);
    counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  const scores = new Map<UniversePlayerRole, number>(ALL_ROLES.map((role) => [role, Math.max(0, 2 - (counts.get(role) ?? 0)) * 2]));
  const playableCount = (positions: readonly string[]): number =>
    rotation.filter((player) => positions.some((pos) => player.positions.playable.includes(pos as never))).length;
  const add = (role: UniversePlayerRole, points: number): void => {
    scores.set(role, (scores.get(role) ?? 0) + points);
  };
  if (playableCount(['PG']) < 2) add('ballhandler', 3);
  if (playableCount(['SF', 'SG']) < 4) add('wing-shooter', 1.5);
  if (playableCount(['C', 'PF']) < 3) {
    add('glass-cleaner', 2);
    add('rim-protector', 1);
  }
  // League-relative team profile from rotation averages.
  const teamAverages = (teamRosterPlayers: readonly UniversePlayer[]) => {
    const top = sortedByOverall(teamRosterPlayers).slice(0, 9);
    const avg = (fn: (p: UniversePlayer) => number): number =>
      top.length === 0 ? 0 : top.reduce((sum, player) => sum + fn(player), 0) / top.length;
    return {
      offense: avg((p) => p.summaryRatings.offenseRating),
      defense: avg((p) => p.summaryRatings.defenseRating),
      defensiveRebound: avg((p) => p.detailedRatings.defensiveRebound),
      benchOverall:
        top.slice(5).length === 0 ? 0 : top.slice(5).reduce((sum, p) => sum + p.summaryRatings.overallRating, 0) / top.slice(5).length,
    };
  };
  const leagueProfiles = state.teams.map((team) => teamAverages(teamRoster(state, team.teamId)));
  const threshold = (values: number[], fraction: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
  };
  const mine = teamAverages(roster);
  const defenseLow = threshold(
    leagueProfiles.map((p) => p.defense),
    1 / 3,
  );
  const offenseHigh = threshold(
    leagueProfiles.map((p) => p.offense),
    2 / 3,
  );
  const offenseLow = threshold(
    leagueProfiles.map((p) => p.offense),
    1 / 3,
  );
  const reboundLow = threshold(
    leagueProfiles.map((p) => p.defensiveRebound),
    1 / 3,
  );
  const benchLow = threshold(
    leagueProfiles.map((p) => p.benchOverall),
    1 / 3,
  );
  if (mine.defense <= defenseLow) {
    add('wing-defender', 3);
    if (mine.offense >= offenseHigh) add('rim-protector', 2);
  }
  if (mine.offense <= offenseLow) {
    add('ballhandler', 2);
    add('wing-shooter', 2);
  }
  if (mine.defensiveRebound <= reboundLow) add('glass-cleaner', 2.5);
  if (mine.benchOverall > 0 && mine.benchOverall <= benchLow) {
    // Thin bench: the least-covered rotation role is the sixth-man need.
    const weakest = ALL_ROLES.reduce((best, role) => ((counts.get(role) ?? 0) < (counts.get(best) ?? 0) ? role : best), ALL_ROLES[0]!);
    add(weakest, 1.5);
  }
  const needs = ALL_ROLES.filter((role) => (scores.get(role) ?? 0) >= 2)
    .sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0) || ALL_ROLES.indexOf(a) - ALL_ROLES.indexOf(b))
    .slice(0, 3);
  const surplus = ALL_ROLES.filter((role) => (counts.get(role) ?? 0) >= 3);
  return { needs, surplus, labels: needs.map((role) => UNIVERSE_ROLE_NEED_LABELS[role]) };
}

/**
 * Consecutive first-round playoff exits ending with the most recent
 * archived season (organizational memory: three straight early exits
 * raise a front office's urgency). A deeper run or a missed postseason
 * breaks the streak.
 */
export function consecutiveFirstRoundExits(state: UniverseState, teamId: string): number {
  let streak = 0;
  for (let index = state.history.length - 1; index >= 0; index -= 1) {
    const series = (state.history[index]?.playoffs?.series ?? []).filter((entry) => entry.round === 1);
    if (series.length === 0) break;
    const mine = series.find((entry) => entry.highTeamId === teamId || entry.lowTeamId === teamId);
    if (mine === undefined) break;
    let wins = 0;
    let losses = 0;
    for (const game of mine.games) {
      if (game.winnerTeamId === teamId) wins += 1;
      else losses += 1;
    }
    if (wins >= 4) break;
    if (losses < 4) break;
    streak += 1;
  }
  return streak;
}

export function teamNeedRole(roster: readonly UniversePlayer[]): UniversePlayerRole {
  const countAt = (position: string): number => roster.filter((player) => player.positions.primary === position).length;
  if (countAt('PG') === 0) return 'ballhandler';
  if (countAt('C') === 0) return 'rim-protector';
  if (countAt('SF') + countAt('SG') <= 3) return 'wing-shooter';
  if (countAt('PF') + countAt('C') <= 3) return 'glass-cleaner';
  const first = roster[0];
  return first === undefined ? 'wing-shooter' : classifyUniversePlayerRole(first);
}

export function describeReturn(incomingPlayers: readonly UniverseExperimentPlayerSnapshot[], incomingAssets: readonly string[]): string {
  const parts: string[] = [];
  for (const asset of incomingAssets) parts.push(asset);
  for (const player of incomingPlayers) {
    parts.push(`${player.displayName}${player.age === null ? '' : ` (${String(player.age)}, ${String(player.overall ?? 0)} OVR)`}`);
  }
  if (parts.length === 0) return 'no return';
  return parts.slice(0, 4).join(' + ') + (parts.length > 4 ? ` + ${String(parts.length - 4)} more` : '');
}

export function proposalKey(proposal: TradeProposal): string {
  return JSON.stringify(
    proposal.sides.map((side) => ({ teamId: side.teamId, players: [...side.playerIds].sort(), assets: [...side.assetIds].sort() })),
  );
}
