import type { FranchiseId, UniverseState, PlayerId, TradeOffer, TradeProposal, TradeSide } from '@hoop-rush/data-contracts';
import { shuffle, type Rng } from '../sim/rng.ts';
import { shopTradeDraftAsset, shopTradePlayer } from '../trade/finder.ts';
import { validateTrade } from '../trade/legality.ts';
import { draftAssetTradeValue, playerTradeValue } from '../trade/valuation.ts';
import { universeTeamTradeAcceptanceForIndex, universeTradeRosterBoundsForPhase } from './trade-tools.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { compareIds } from './util.ts';
import { _aiTradePolicyViolation, _baselineStandardCounts, _proposalHardCapLegal, _rosterCountsAfter } from './ai-gm-support.ts';
import { _proposalPassesSafeguards } from './ai-gm-market.ts';
import type { _FoundProposal, _MarketCandidate } from './ai-gm-market.ts';
import { universeCapRulesFor, universeTeamPayrollDollars } from './hard-cap.ts';
import { computeUniverseStandings } from './projections.ts';

/**
 * Dedicated blockbuster package builder for players formally demanding a
 * trade. Unlike the standard 3-item `shopTradePlayer` search (which stalls
 * under package diminishing returns), this builds realistic NBA star-demand
 * hauls: 1-2 salary-matching players (young pieces or starters) plus up to
 * 3-4 first-round picks, checking salary legality, roster bounds, hard caps,
 * and buyer willingness.
 */
function findStarDemandBlockbuster(
  state: UniverseState,
  sellerTeamId: FranchiseId,
  playerId: PlayerId,
  rng: Rng,
  includeUserTeamAsAi = false,
  index: ReturnType<typeof toTradeLeagueIndex> = toTradeLeagueIndex(state),
): _FoundProposal | null {
  const star = index.playerById.get(playerId);
  if (star === undefined || star.teamId !== sellerTeamId) return null;
  const starValue = playerTradeValue(index, playerId, sellerTeamId);
  const bounds = universeTradeRosterBoundsForPhase(state.phase);
  const baseline = _baselineStandardCounts(state);
  const starSalary = star.contract.salaryDollars;
  const contenders = [...state.teams]
    .filter((team) => team.teamId !== sellerTeamId && (includeUserTeamAsAi || team.teamId !== state.userTeamId))
    .filter((team) => !(team.gmPersonality === 'tank-commander' && star.age >= 26))
    .map((team) => {
      const teamPlayers = index.playersByTeam.get(team.teamId) ?? [];
      const avgOvr =
        teamPlayers.length === 0
          ? 65
          : [...teamPlayers]
              .sort((a, b) => b.overall - a.overall)
              .slice(0, 5)
              .reduce((sum, p) => sum + p.overall, 0) / Math.min(5, teamPlayers.length);
      const personalityBoost =
        team.gmPersonality === 'win-now-desperate' ? 8 : team.gmPersonality === 'chaos-gm' ? 6 : team.gmPersonality === 'balanced' ? 2 : 0;
      return { team, score: avgOvr + personalityBoost + rng.next() * 4 };
    })
    .sort((left, right) => right.score - left.score || compareIds(left.team.teamId, right.team.teamId));

  // Choose the fairest passing haul across contenders instead of the first
  // minimally-acceptable one: closeness to a 1.0x raw return for the star,
  // with a small preference for packages spending fewer picks.
  let best: { readonly found: _FoundProposal; readonly score: number } | null = null;
  for (const { team: buyer } of contenders.slice(0, 12)) {
    const buyerPlayers = [...(index.playersByTeam.get(buyer.teamId) ?? [])].sort(
      (left, right) =>
        Math.abs(left.contract.salaryDollars - starSalary) - Math.abs(right.contract.salaryDollars - starSalary) ||
        right.overall - left.overall ||
        compareIds(left.playerId, right.playerId),
    );
    const matchingPlayers = buyerPlayers.filter((player) => player.overall >= 72);
    const firstRoundPicks = [...(index.assetsByTeam.get(buyer.teamId) ?? [])]
      .filter((asset) => asset.kind === 'pick' && asset.round === 1 && asset.year > state.seasonYear)
      .sort((left, right) => left.year - right.year || compareIds(left.assetId, right.assetId));

    const playerBundles: PlayerId[][] = [];
    for (const headliner of matchingPlayers.slice(0, 4)) {
      playerBundles.push([headliner.playerId]);
    }
    for (let i = 0; i < Math.min(3, matchingPlayers.length); i += 1) {
      for (let j = i + 1; j < Math.min(5, matchingPlayers.length); j += 1) {
        const first = matchingPlayers[i];
        const second = matchingPlayers[j];
        if (first === undefined || second === undefined) continue;
        playerBundles.push([first.playerId, second.playerId]);
      }
    }

    for (const outgoingPlayers of playerBundles) {
      const playerRawValue = outgoingPlayers.reduce((sum, id) => sum + playerTradeValue(index, id, sellerTeamId), 0);
      const maxPicksToTry = Math.min(4, firstRoundPicks.length);
      for (let pickCount = 0; pickCount <= maxPicksToTry; pickCount += 1) {
        const assetIds = firstRoundPicks.slice(0, pickCount).map((asset) => asset.assetId);
        const pickRawValue = assetIds.reduce((sum, id) => sum + draftAssetTradeValue(index, id, sellerTeamId), 0);
        const totalSellerRaw = playerRawValue + pickRawValue;
        // Seller accepts a realistic star-demand haul (0.75x-1.30x raw).
        if (starValue > 0 && totalSellerRaw < starValue * 0.75) continue;
        if (starValue > 0 && totalSellerRaw > starValue * 1.3) continue;
        const proposal: TradeProposal = {
          sides: [
            { teamId: sellerTeamId, playerIds: [playerId], assetIds: [] },
            { teamId: buyer.teamId, playerIds: outgoingPlayers, assetIds },
          ],
        };
        if (!validateTrade(index.snapshot, proposal).legal) continue;
        if (!_proposalHardCapLegal(state, proposal)) continue;
        let withinBounds = true;
        for (const [teamId, count] of _rosterCountsAfter(state, proposal)) {
          const effectiveMin = Math.min(bounds.min, baseline.get(teamId) ?? bounds.min);
          if (count < effectiveMin || count > bounds.max) withinBounds = false;
        }
        if (!withinBounds) continue;
        const buyerAcceptance = universeTeamTradeAcceptanceForIndex(index, proposal, buyer.teamId);
        if (buyerAcceptance === null || buyerAcceptance.fleeced || buyerAcceptance.youngCoreBlocked) {
          continue;
        }
        // Buyer jumps at acquiring a demanding star if raw value is fair
        // (even if diminishing weights penalize outgoing pick stacks).
        const buyerStarValue = playerTradeValue(index, playerId, buyer.teamId);
        const buyerOutgoingRaw = buyerAcceptance.outgoingRawValue;
        if (buyerOutgoingRaw > 0 && buyerStarValue / buyerOutgoingRaw < 0.9) continue;
        if (_aiTradePolicyViolation(state, proposal) !== null) continue;
        const fairRatio = starValue > 0 ? totalSellerRaw / starValue : 1;
        const score = Math.abs(fairRatio - 1) + pickCount * 0.03 + outgoingPlayers.length * 0.01;
        if (best === null || score < best.score) {
          best = { found: { proposal, partnerTeamId: buyer.teamId, demandDriven: true }, score };
        }
      }
    }
  }
  return best?.found ?? null;
}

/**
 * Salary-dump builder for the apron escape valve: an over-2nd-apron seller
 * moves an expensive non-core vet for a materially cheaper, roughly
 * value-equivalent return (plus the cheapest pick sweetener that balances
 * the package), landing the salary on an under-apron partner. Packages
 * must pass the same safeguards as every other AI deal — the relief is
 * the salary delta, not a value fleecing.
 */
function findSalaryDumpProposal(
  state: UniverseState,
  sellerTeamId: FranchiseId,
  playerId: PlayerId,
  includeUserTeamAsAi = false,
  index: ReturnType<typeof toTradeLeagueIndex> = toTradeLeagueIndex(state),
): _FoundProposal | null {
  const vet = index.playerById.get(playerId);
  if (vet === undefined || vet.teamId !== sellerTeamId) return null;
  const rules = universeCapRulesFor(state);
  if (universeTeamPayrollDollars(state, sellerTeamId) <= rules.secondApronDollars) return null;
  const vetSalary = vet.contract.salaryDollars;
  if (vetSalary < rules.salaryCapDollars * 0.06) return null;
  const standings = computeUniverseStandings(state);
  const winsByTeam = new Map([...standings.east, ...standings.west].map((row) => [row.teamId as string, row.wins]));
  const partners = [...state.teams]
    .filter((team) => team.teamId !== sellerTeamId && (includeUserTeamAsAi || team.teamId !== state.userTeamId))
    .sort(
      (a, b) => (winsByTeam.get(a.teamId as string) ?? 41) - (winsByTeam.get(b.teamId as string) ?? 41) || compareIds(a.teamId, b.teamId),
    );
  const sellerAssets = [...(index.assetsByTeam.get(sellerTeamId) ?? [])].filter((asset) => asset.kind === 'pick');
  const sweeteners: string[][] = [[]];
  const nearestSecond = sellerAssets
    .filter((asset) => asset.round === 2 && asset.year > state.seasonYear)
    .sort((a, b) => a.year - b.year || compareIds(a.assetId, b.assetId))[0];
  if (nearestSecond !== undefined) sweeteners.push([nearestSecond.assetId]);
  const nearestFirst = sellerAssets
    .filter((asset) => asset.round === 1 && asset.year > state.seasonYear && asset.protection !== 'lottery')
    .sort((a, b) => a.year - b.year || compareIds(a.assetId, b.assetId))[0];
  if (nearestFirst !== undefined) sweeteners.push([nearestFirst.assetId]);
  for (const partner of partners) {
    const partnerPayroll = universeTeamPayrollDollars(state, partner.teamId);
    if (partnerPayroll + vetSalary > rules.firstApronDollars) continue;
    const incomingPlayers = [...(index.playersByTeam.get(partner.teamId) ?? [])]
      .filter((player) => player.contract.salaryDollars <= vetSalary * 0.55)
      .sort(
        (a, b) =>
          playerTradeValue(index, b.playerId, sellerTeamId) - playerTradeValue(index, a.playerId, sellerTeamId) ||
          compareIds(a.playerId, b.playerId),
      )
      .slice(0, 5);
    for (const sweetener of sweeteners) {
      for (const incoming of incomingPlayers) {
        const proposal: TradeProposal = {
          sides: [
            { teamId: sellerTeamId, playerIds: [playerId], assetIds: sweetener },
            { teamId: partner.teamId, playerIds: [incoming.playerId], assetIds: [] },
          ],
        };
        if (_aiTradePolicyViolation(state, proposal) !== null) continue;
        if (!_proposalHardCapLegal(state, proposal)) continue;
        if (_proposalPassesSafeguards(index, proposal)) {
          return { proposal, partnerTeamId: partner.teamId };
        }
      }
    }
  }
  return null;
}

export function _findProposalForCandidate(
  state: UniverseState,
  candidate: _MarketCandidate,
  rng: Rng,
  options: {
    readonly allowThreeTeam: boolean;
    readonly includeUserTeamAsAi?: boolean;
    readonly index?: ReturnType<typeof toTradeLeagueIndex>;
  },
): _FoundProposal | null {
  const includeUserTeamAsAi = options.includeUserTeamAsAi === true;
  const index = options.index ?? toTradeLeagueIndex(state);
  if (candidate.kind === 'star-demand' && candidate.playerId !== null) {
    const blockbuster = findStarDemandBlockbuster(state, candidate.sellerTeamId, candidate.playerId, rng, includeUserTeamAsAi, index);
    if (blockbuster !== null) return blockbuster;
  }
  if (candidate.kind === 'salary-dump' && candidate.playerId !== null) {
    const dump = findSalaryDumpProposal(state, candidate.sellerTeamId, candidate.playerId, includeUserTeamAsAi, index);
    if (dump !== null) return dump;
  }
  let offers: TradeOffer[];
  try {
    offers =
      candidate.playerId !== null
        ? shopTradePlayer(index, candidate.sellerTeamId, candidate.playerId, { maxOffers: 5 })
        : shopTradeDraftAsset(index, candidate.sellerTeamId, candidate.assetId ?? '', { maxOffers: 5 });
  } catch {
    offers = [];
  }
  const viable = offers.filter(
    (offer) =>
      offer.partnerTeamId !== candidate.sellerTeamId &&
      (includeUserTeamAsAi || offer.partnerTeamId !== state.userTeamId) &&
      _aiTradePolicyViolation(state, offer.proposal) === null &&
      _proposalPassesSafeguards(index, offer.proposal),
  );
  if (viable.length > 0) {
    // Every viable offer already cleared acceptance and the neutral
    // fairness band, so pick across the whole set instead of always
    // taking the seller's single most favorable framework.
    const offer = viable[rng.nextInt(0, viable.length - 1)] ?? viable[0];
    if (offer !== undefined) {
      return { proposal: offer.proposal, partnerTeamId: offer.partnerTeamId };
    }
  }
  if (options.allowThreeTeam && candidate.playerId !== null) {
    const threeTeam = findUniverseThreeTeamProposal(state, candidate.sellerTeamId, candidate.playerId, includeUserTeamAsAi, rng, index);
    if (threeTeam !== null) {
      const partner = threeTeam.sides[1];
      if (partner !== undefined) {
        return { proposal: threeTeam, partnerTeamId: partner.teamId };
      }
    }
  }
  return null;
}

/**
 * Bounded deterministic search for a three-team cycle around one shopped
 * player: seller A sends the target to B, B sends a single piece to C, and
 * C sends a single piece back to A. First passing cycle in seeded partner
 * order wins (sorted order when no rng is supplied).
 */
export function findUniverseThreeTeamProposal(
  state: UniverseState,
  sellerTeamId: FranchiseId,
  playerId: PlayerId,
  includeUserTeamAsAi = false,
  rng?: Rng,
  index: ReturnType<typeof toTradeLeagueIndex> = toTradeLeagueIndex(state),
): TradeProposal | null {
  const target = index.playerById.get(playerId);
  if (target === undefined || target.teamId !== sellerTeamId) return null;
  type Item = { readonly playerIds: readonly PlayerId[]; readonly assetIds: readonly TradeSide['assetIds'][number][] };
  const itemsFor = (teamId: string, minOverall: number, take: number): Item[] => {
    const players = [...(index.playersByTeam.get(teamId) ?? [])]
      .filter((player) => player.overall >= minOverall && player.playerId !== playerId)
      .sort((left, right) => right.overall - left.overall || compareIds(left.playerId, right.playerId))
      .slice(0, take)
      .map((player) => ({ playerIds: [player.playerId], assetIds: [] }));
    const picks = [...(index.assetsByTeam.get(teamId) ?? [])]
      .filter((asset) => asset.kind === 'pick' && asset.round === 1)
      .sort((left, right) => compareIds(left.assetId, right.assetId))
      .slice(0, 2);
    const pickItems = picks.map((asset) => ({ playerIds: [], assetIds: [asset.assetId] }));
    const comboItems: Item[] = [];
    const leadPlayer = players[0];
    const leadPick = picks[0];
    if (leadPlayer !== undefined && leadPick !== undefined) {
      comboItems.push({ playerIds: [...leadPlayer.playerIds], assetIds: [leadPick.assetId] });
    }
    return [...players, ...comboItems, ...pickItems];
  };
  const sortedPartners = [...state.teams]
    .filter((team) => team.teamId !== sellerTeamId && (includeUserTeamAsAi || team.teamId !== state.userTeamId))
    .sort((left, right) => compareIds(left.teamId, right.teamId));
  // Seeded shuffle so repeated searches do not always land on the first
  // alphabetical partner/third-team cycle that happens to pass.
  const partnerTeams = rng === undefined ? sortedPartners : shuffle(sortedPartners, rng);
  let attempts = 0;
  for (const partner of partnerTeams) {
    const partnerItems = itemsFor(partner.teamId, 72, 6);
    if (partnerItems.length === 0) continue;
    const thirdTeams = partnerTeams.filter((team) => team.teamId !== partner.teamId);
    for (const third of thirdTeams) {
      const thirdItems = itemsFor(third.teamId, 68, 4);
      for (const partnerItem of partnerItems) {
        for (const thirdItem of thirdItems) {
          attempts += 1;
          if (attempts > 1200) return null;
          const proposal: TradeProposal = {
            sides: [
              { teamId: sellerTeamId, playerIds: [playerId], assetIds: [] },
              { teamId: partner.teamId, playerIds: [...partnerItem.playerIds], assetIds: [...partnerItem.assetIds] },
              { teamId: third.teamId, playerIds: [...thirdItem.playerIds], assetIds: [...thirdItem.assetIds] },
            ],
          };
          if (!_proposalPassesSafeguards(index, proposal)) continue;
          const bounds = universeTradeRosterBoundsForPhase(state.phase);
          const baseline = _baselineStandardCounts(state);
          const counts = _rosterCountsAfter(state, proposal);
          let withinBounds = true;
          for (const [teamId, count] of counts) {
            const effectiveMin = Math.min(bounds.min, baseline.get(teamId) ?? bounds.min);
            if (count < effectiveMin || count > bounds.max) withinBounds = false;
          }
          if (!withinBounds) continue;
          return proposal;
        }
      }
    }
  }
  return null;
}
