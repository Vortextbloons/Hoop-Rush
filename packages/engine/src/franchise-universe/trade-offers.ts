import type {
  UniverseIncomingTradeOffer,
  UniverseState,
  UniverseTradeBlockTag,
  UniverseTradeDirection,
} from '@hoop-rush/data-contracts';
import { computeUniverseStandings } from './projections.ts';
import { compareIds } from './util.ts';

/**
 * Whether the package an offer pitches is still the package both sides
 * own. A player waived/traded away (or dropped from the roster pool at
 * rollover) or a pick that changed hands kills the offer even inside
 * its clock; acceptance validation would reject it anyway.
 */
function incomingOfferOwnershipStale(
  state: UniverseState,
  offer: UniverseIncomingTradeOffer,
): boolean {
  const teamByPlayer = new Map(
    state.players.map((player) => [player.playerId as string, player.teamId]),
  );
  const ownerByAsset = new Map(state.draftAssets.map((asset) => [asset.pickId, asset.ownerTeamId]));
  for (const side of offer.proposal.sides) {
    for (const playerId of side.playerIds) {
      if (teamByPlayer.get(playerId) !== side.teamId) return true;
    }
    for (const assetId of side.assetIds) {
      if (ownerByAsset.get(assetId) !== side.teamId) return true;
    }
  }
  return false;
}

/**
 * Whether a persisted incoming offer has run past its clock. An offer is
 * only ever live inside the market window that created it, in the season
 * that created it, through its slot clock (and never past the trade
 * deadline), and while both sides still own the pitched package. Slot
 * offers lapse in every other phase; offseason offers lapse as soon as
 * play leaves the offseason phase. A lapsed offer can never revive:
 * rollover resets the slot counter but not the season key, phase, or
 * ownership facts above.
 */
export function isUniverseIncomingOfferExpired(
  state: UniverseState,
  offer: UniverseIncomingTradeOffer,
  asOfSlot?: number,
): boolean {
  if (offer.status !== 'pending') return false;
  if (offer.seasonKey !== state.seasonKey) return true;
  if (incomingOfferOwnershipStale(state, offer)) return true;
  if (offer.marketWindow === 'offseason' || offer.expiresSlot === null) {
    return state.phase !== 'options-extensions-fa';
  }
  if (state.phase !== 'regular-season') return true;
  // Direct market ticks pass their tick slot: the sweep must honor the
  // slot being ticked, not a possibly stale completedRegularSlots. In
  // production advances the two are always equal.
  const currentSlot = asOfSlot ?? state.season.completedRegularSlots;
  if (currentSlot >= state.header.tradeDeadlineSlot) return true;
  return currentSlot > offer.expiresSlot;
}

/**
 * Open offseason rumors have no slot clock of their own: they stay open
 * for the whole offseason window and fizzle truthfully only when that
 * window closes.
 */
export function fizzleLapsedUniverseOffseasonRumors(state: UniverseState): number {
  if (state.phase === 'options-extensions-fa') return 0;
  let fizzled = 0;
  for (const rumor of state.tradeRumors) {
    if (rumor.marketWindow === 'offseason' && rumor.status === 'open') {
      rumor.status = 'fizzled';
      fizzled += 1;
    }
  }
  return fizzled;
}

/** Marks every lapsed pending offer expired. Returns how many lapsed. */
export function expireUniverseIncomingOffers(state: UniverseState, asOfSlot?: number): number {
  fizzleLapsedUniverseOffseasonRumors(state);
  let expired = 0;
  for (const offer of state.incomingTradeOffers) {
    if (isUniverseIncomingOfferExpired(state, offer, asOfSlot)) {
      offer.status = 'expired';
      expired += 1;
    }
  }
  return expired;
}

/** Live offers from the offseason window (pending, in-season, unexpired). */
export function universeHasLiveOffseasonOffer(state: UniverseState): boolean {
  return state.incomingTradeOffers.some(
    (offer) =>
      offer.status === 'pending' &&
      offer.marketWindow === 'offseason' &&
      !isUniverseIncomingOfferExpired(state, offer),
  );
}

/** Live inbox offers (pending and unexpired), oldest expiry first. */
export function universePendingIncomingOffers(state: UniverseState): UniverseIncomingTradeOffer[] {
  return state.incomingTradeOffers
    .filter((offer) => offer.status === 'pending' && !isUniverseIncomingOfferExpired(state, offer))
    .sort((left, right) => {
      const leftSlot = left.expiresSlot ?? 99;
      const rightSlot = right.expiresSlot ?? 99;
      return leftSlot - rightSlot || compareIds(left.offerId, right.offerId);
    });
}

/**
 * The user's market direction from mandate, pace, and roster age. Tags on
 * the trade block and the tone of rival interest follow this read.
 */
export function universeTradeDirectionFor(state: UniverseState): UniverseTradeDirection {
  const standings = computeUniverseStandings(state);
  const row = [...standings.east, ...standings.west].find(
    (entry) => entry.teamId === state.userTeamId,
  );
  const games = (row?.wins ?? 0) + (row?.losses ?? 0);
  const winPct =
    games > 0
      ? (row?.wins ?? 0) / games
      : (state.history[state.history.length - 1]?.standings.find(
          (entry) => entry.teamId === state.userTeamId,
        )?.wins ?? 41) / 82;
  const roster = state.players.filter((player) => player.teamId === state.userTeamId);
  const avgAge =
    roster.length === 0 ? 27 : roster.reduce((sum, player) => sum + player.age, 0) / roster.length;
  const mandateKind = state.header.ownerMandate.kind;
  const contenderMandate =
    mandateKind === 'win-championship' ||
    mandateKind === 'win-titles' ||
    mandateKind === 'reach-conference-finals' ||
    mandateKind === 'reach-finals';
  if (contenderMandate || winPct >= 0.6) {
    return {
      direction: 'contender',
      label: 'Contender',
      summary: `${state.teams.find((team) => team.teamId === state.userTeamId)?.displayName ?? 'Your team'} is built to win now — young pillars stay untouchable and picks are costly chips.`,
      winPct: Math.round(winPct * 1000) / 1000,
    };
  }
  if (winPct <= 0.38 && avgAge <= 29) {
    return {
      direction: 'rebuilder',
      label: 'Rebuilder',
      summary: 'Youth and picks are the plan — veterans are on the block for future value.',
      winPct: Math.round(winPct * 1000) / 1000,
    };
  }
  if (winPct >= 0.46) {
    return {
      direction: 'playoff-chase',
      label: 'Playoff Chase',
      summary: 'One piece from the postseason — expiring deals move, core stays together.',
      winPct: Math.round(winPct * 1000) / 1000,
    };
  }
  return {
    direction: 'treadmill',
    label: 'Treadmill',
    summary: 'Stuck in the middle — flexible pieces move at fair value, nothing is sacred.',
    winPct: Math.round(winPct * 1000) / 1000,
  };
}

const TAG_PRIORITY: readonly UniverseTradeBlockTag[] = [
  'untouchable',
  'franchise-core',
  'rival-interest',
  'demand-watch',
  'expiring',
  'available',
  'win-now-chip',
  'rebuild-chip',
  'sweetener',
  'salary-match',
];

export function _prioritizeTags(tags: readonly UniverseTradeBlockTag[]): UniverseTradeBlockTag[] {
  return TAG_PRIORITY.filter((tag) => tags.includes(tag)).slice(0, 4);
}
