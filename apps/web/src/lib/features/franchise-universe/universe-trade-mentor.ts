import type { ProgressionMentorship, TradeProposal, UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
import { universityMentorshipForRoster } from '@hoop-rush/engine';

/**
 * Development-environment impact of a proposed trade, priced with the
 * engine's own mentorship rule (see `universityMentorshipForRoster`) so
 * the confirm dialog never re-derives progression thresholds. Pure
 * before/after comparison over the user's roster: no saved state, no RNG.
 */

const LEVEL_RANK: Readonly<Record<ProgressionMentorship, number>> = { none: 0, standard: 1, elite: 2 };
/** Mentorship only moves the needle for players still climbing. */
const DEVELOPING_MAX_AGE = 25;

export interface MentorTradeImpact {
  /** Developing players whose mentorship tier drops in the after-roster. */
  readonly losses: readonly string[];
  /** Developing players whose mentorship tier rises in the after-roster. */
  readonly gains: readonly string[];
  /** Outgoing players who single-handedly held up a tier for someone. */
  readonly lostMentors: readonly string[];
  /** Incoming players who single-handedly lift a tier for someone. */
  readonly gainedMentors: readonly string[];
  readonly headline: string;
  readonly detail: string;
  readonly tone: 'warning' | 'positive';
}

function namesOf(players: readonly UniversePlayer[]): string[] {
  return players
    .slice()
    .sort(
      (left, right) =>
        right.potentialOverall - left.potentialOverall ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
        left.displayName.localeCompare(right.displayName),
    )
    .map((player) => player.displayName);
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${String(names.length - 2)} more`;
}

/** Players whose tier changes when `removed` leaves `roster`. */
function tierChangesWithout(roster: readonly UniversePlayer[], removed: UniversePlayer): UniversePlayer[] {
  const without = roster.filter((entry) => entry.playerId !== removed.playerId);
  return roster.filter(
    (player) =>
      player.playerId !== removed.playerId &&
      LEVEL_RANK[universityMentorshipForRoster(without, player)] < LEVEL_RANK[universityMentorshipForRoster(roster, player)],
  );
}

/** Players whose tier changes when `added` joins `roster`. */
function tierChangesWith(roster: readonly UniversePlayer[], added: UniversePlayer): UniversePlayer[] {
  const withAdded = [...roster, added];
  return roster.filter(
    (player) => LEVEL_RANK[universityMentorshipForRoster(withAdded, player)] > LEVEL_RANK[universityMentorshipForRoster(roster, player)],
  );
}

export function mentorTradeImpactOf(run: UniverseState, proposal: TradeProposal | null): MentorTradeImpact | null {
  if (proposal === null) return null;
  const userIndex = proposal.sides.findIndex((side) => side.teamId === run.userTeamId);
  if (userIndex < 0) return null;
  const predecessor = proposal.sides[(userIndex - 1 + proposal.sides.length) % proposal.sides.length];
  if (predecessor === undefined) return null;

  const playerById = new Map(run.players.map((player) => [player.playerId, player]));
  const beforeRoster = run.players.filter((player) => player.teamId === run.userTeamId);
  const outgoingIds = new Set(proposal.sides[userIndex]?.playerIds ?? []);
  const incoming = (predecessor.playerIds ?? [])
    .map((playerId) => playerById.get(playerId))
    .filter((player): player is UniversePlayer => player !== undefined);
  const outgoing = beforeRoster.filter((player) => outgoingIds.has(player.playerId));
  if (outgoing.length === 0 && incoming.length === 0) return null;

  const afterRoster = [...beforeRoster.filter((player) => !outgoingIds.has(player.playerId)), ...incoming];
  const beforeIds = new Set(beforeRoster.map((player) => player.playerId));

  const losses: UniversePlayer[] = [];
  const gains: UniversePlayer[] = [];
  for (const player of afterRoster) {
    if (player.age > DEVELOPING_MAX_AGE) continue;
    const afterLevel = universityMentorshipForRoster(afterRoster, player);
    const beforeLevel = beforeIds.has(player.playerId) ? universityMentorshipForRoster(beforeRoster, player) : 'none';
    if (LEVEL_RANK[afterLevel] < LEVEL_RANK[beforeLevel]) losses.push(player);
    else if (LEVEL_RANK[afterLevel] > LEVEL_RANK[beforeLevel]) gains.push(player);
  }
  if (losses.length === 0 && gains.length === 0) return null;

  const lostMentors = outgoing.filter((player) => tierChangesWithout(beforeRoster, player).length > 0);
  const gainedMentors = incoming.filter(
    (player) =>
      tierChangesWith(
        afterRoster.filter((entry) => entry.playerId !== player.playerId),
        player,
      ).length > 0,
  );

  const lossNames = namesOf(losses).slice(0, 3);
  const gainNames = namesOf(gains).slice(0, 3);
  const lostMentorNames = namesOf(lostMentors);
  const gainedMentorNames = namesOf(gainedMentors);

  if (losses.length > 0) {
    const who = joinNames(lossNames);
    const mentorPart =
      lostMentorNames.length > 0
        ? `Trading ${joinNames(lostMentorNames)} would leave ${who} without the same mentorship.`
        : `This deal would leave ${who} with a thinner development environment.`;
    return {
      losses: lossNames,
      gains: gainNames,
      lostMentors: lostMentorNames,
      gainedMentors: gainedMentorNames,
      headline: 'Development impact',
      detail: mentorPart,
      tone: 'warning',
    };
  }
  return {
    losses: lossNames,
    gains: gainNames,
    lostMentors: lostMentorNames,
    gainedMentors: gainedMentorNames,
    headline: 'Mentorship arrives',
    detail:
      gainedMentorNames.length > 0
        ? `Acquiring ${joinNames(gainedMentorNames)} brings a real mentor for ${joinNames(gainNames)}.`
        : `${joinNames(gainNames)} step into a stronger development environment.`,
    tone: 'positive',
  };
}
