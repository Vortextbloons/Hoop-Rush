import type { FranchiseId, UniverseState, UniverseTradeRumorKind, PlayerId, TradeProposal } from '@hoop-rush/data-contracts';
import { shuffle, type Rng } from '../sim/rng.ts';
import { validateTrade } from '../trade/legality.ts';
import type { TradeLeagueIndex } from '../trade/valuation.ts';
import { patienceBandFor } from '../offseason/patience.ts';
import { buildUniverseMoraleContext, evaluateUniverseMoraleWithContext } from './morale.ts';
import { buildUniversePatienceBoard } from './patience.ts';
import { _passesNeutralFairnessForIndex, universeTeamTradeAcceptanceForIndex } from './trade-tools.ts';
import { universeCapRulesFor, universeTeamPayrollDollars } from './hard-cap.ts';
import { compareIds } from './util.ts';
import { _proposalTotalPlayers } from './ai-gm-support.ts';

export interface _MarketCandidate {
  readonly sellerTeamId: FranchiseId;
  readonly playerId: PlayerId | null;
  readonly assetId: string | null;
  readonly kind: UniverseTradeRumorKind;
}

export function _marketCandidates(state: UniverseState, rng: Rng, includeUserTeamAsAi = false): _MarketCandidate[] {
  const isAiTeam = (teamId: string): boolean => includeUserTeamAsAi || teamId !== state.userTeamId;
  const candidates: _MarketCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: _MarketCandidate): void => {
    const key = `${candidate.sellerTeamId}:${candidate.playerId ?? ''}:${candidate.assetId ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(candidate);
  };
  const aiPlayers = [...state.players]
    .filter((player) => isAiTeam(player.teamId))
    .sort((left, right) => compareIds(left.playerId, right.playerId));

  const demandIds = new Set(
    buildUniversePatienceBoard(state)
      .players.filter(
        (player) => isAiTeam(player.teamId) && player.band === 'trade-demand' && patienceBandFor(player.patience) === 'trade-demand',
      )
      .map((player) => player.playerId as string),
  );
  // Also fold locker-room public demands (e.g. broken promises / benching)
  // so unhappy players actually spark rumors and trades.
  const moraleContext = buildUniverseMoraleContext(state);
  for (const team of state.teams) {
    if (!isAiTeam(team.teamId)) continue;
    for (const assessment of evaluateUniverseMoraleWithContext(moraleContext, team.teamId).publicDemands) {
      if (assessment.overall >= 78) demandIds.add(assessment.playerId);
    }
  }
  for (const player of aiPlayers) {
    if (demandIds.has(player.playerId) && player.summaryRatings.overallRating >= 78) {
      add({ sellerTeamId: player.teamId, playerId: player.playerId, assetId: null, kind: 'star-demand' });
    }
  }
  for (const team of [...state.teams].sort((left, right) => compareIds(left.teamId, right.teamId))) {
    if (!isAiTeam(team.teamId)) continue;
    const roster = aiPlayers.filter((player) => player.teamId === team.teamId);
    const sample = <T>(pool: readonly T[], count: number): T[] => shuffle(pool, rng).slice(0, count);
    const byOverall = [...roster].sort(
      (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
    );
    const untouchableIds = new Set(byOverall.slice(0, 2).map((player) => player.playerId));
    if (team.gmPersonality === 'tank-commander') {
      const vets = roster
        .filter((player) => player.age >= 27 || player.summaryRatings.overallRating >= 78)
        .sort(
          (left, right) =>
            right.age - left.age ||
            right.summaryRatings.overallRating - left.summaryRatings.overallRating ||
            compareIds(left.playerId, right.playerId),
        )
        .slice(0, 3);
      for (const player of sample(vets, 2)) {
        add({ sellerTeamId: team.teamId, playerId: player.playerId, assetId: null, kind: 'seller-window' });
      }
    }
    const expiring = roster
      .filter((player) => player.contract.yearsRemaining <= 2 && player.age >= 28 && player.summaryRatings.overallRating >= 74)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    for (const player of sample(expiring, 2)) {
      add({ sellerTeamId: team.teamId, playerId: player.playerId, assetId: null, kind: 'salary-dump' });
    }
    // Apron escape valve: a team at/over the 2nd apron actively shops its
    // expensive non-core contracts (not just expiring ones) so the market
    // produces dump deals — vet (+ pick sweetener via proposal search)
    // onto under-cap teams — instead of freezing with nobody able to match.
    const capRules = universeCapRulesFor(state);
    if (universeTeamPayrollDollars(state, team.teamId) > capRules.secondApronDollars) {
      const dumps = roster
        .filter(
          (player) =>
            !untouchableIds.has(player.playerId) &&
            player.contract.salaryDollars >= capRules.salaryCapDollars * 0.06 &&
            player.summaryRatings.overallRating <= 84 &&
            player.age >= 25,
        )
        .sort((left, right) => right.contract.salaryDollars - left.contract.salaryDollars || compareIds(left.playerId, right.playerId));
      for (const player of sample(dumps, 3)) {
        add({ sellerTeamId: team.teamId, playerId: player.playerId, assetId: null, kind: 'salary-dump' });
      }
    }
    // Rotation swaps keep the market from being only expiring veterans and
    // unhappy stars: mid-level teams dangle a middle piece, contenders
    // dangle one to upgrade around, and win-now offices dangle a young
    // bench piece they cannot develop. Samples rotate tick to tick.
    const rotationPool = roster.filter(
      (player) =>
        !untouchableIds.has(player.playerId) &&
        player.summaryRatings.overallRating >= 73 &&
        player.summaryRatings.overallRating <= 84 &&
        player.age >= 24 &&
        player.age <= 31,
    );
    if (rotationPool.length > 0 && rng.chance(0.4)) {
      const pick = rng.pick(rotationPool);
      add({ sellerTeamId: team.teamId, playerId: pick.playerId, assetId: null, kind: 'quiet-feeler' });
    }
    if ((team.gmPersonality === 'win-now-desperate' || team.gmPersonality === 'chaos-gm') && rotationPool.length > 0 && rng.chance(0.5)) {
      const pick = rng.pick(rotationPool);
      add({ sellerTeamId: team.teamId, playerId: pick.playerId, assetId: null, kind: 'buyer-window' });
    }
    if (team.gmPersonality === 'win-now-desperate' && rng.chance(0.3)) {
      const youngBench = roster.filter(
        (player) =>
          !untouchableIds.has(player.playerId) &&
          player.age <= 24 &&
          player.summaryRatings.overallRating >= 70 &&
          player.summaryRatings.overallRating <= 80,
      );
      if (youngBench.length > 0) {
        add({ sellerTeamId: team.teamId, playerId: rng.pick(youngBench).playerId, assetId: null, kind: 'quiet-feeler' });
      }
    }
    if (team.gmPersonality === 'chaos-gm' && roster.length > 0 && rng.chance(0.45)) {
      const starters = roster.filter((player) => player.summaryRatings.overallRating >= 76);
      const pick = (starters.length > 0 ? rng.pick(starters) : undefined) ?? roster[0];
      if (pick !== undefined) {
        add({ sellerTeamId: team.teamId, playerId: pick.playerId, assetId: null, kind: 'quiet-feeler' });
      }
    }
    // Win-now / chaos offices actively dangle future firsts mid-season;
    // steadier front offices only listen on a first occasionally, cutting
    // down on empty pick-for-pick churn without making picks untradable.
    const shopsFirst = team.gmPersonality === 'win-now-desperate' || team.gmPersonality === 'chaos-gm' || rng.chance(0.25);
    if (shopsFirst) {
      const picks = state.draftAssets
        .filter(
          (asset) =>
            asset.ownerTeamId === team.teamId &&
            asset.kind === 'pick' &&
            asset.round === 1 &&
            asset.draftYear > state.seasonYear &&
            asset.protection !== 'lottery',
        )
        .sort((left, right) => compareIds(left.pickId, right.pickId));
      const pick = picks[0];
      if (pick !== undefined) {
        add({ sellerTeamId: team.teamId, playerId: null, assetId: pick.pickId, kind: 'pick-shopping' });
      }
    }
    if (team.gmPersonality === 'tank-commander' && rng.chance(0.3)) {
      const seconds = state.draftAssets
        .filter(
          (asset) => asset.ownerTeamId === team.teamId && asset.kind === 'pick' && asset.round === 2 && asset.draftYear > state.seasonYear,
        )
        .sort((left, right) => compareIds(left.pickId, right.pickId));
      const pick = seconds[0];
      if (pick !== undefined) {
        add({ sellerTeamId: team.teamId, playerId: null, assetId: pick.pickId, kind: 'pick-shopping' });
      }
    }
  }
  return candidates.sort((left, right) => {
    const leftKey = `${left.sellerTeamId}:${left.playerId ?? left.assetId ?? ''}`;
    const rightKey = `${right.sellerTeamId}:${right.playerId ?? right.assetId ?? ''}`;
    return compareIds(leftKey, rightKey);
  });
}

export function _proposalPassesSafeguards(index: TradeLeagueIndex, proposal: TradeProposal): boolean {
  if (_proposalTotalPlayers(proposal) === 0) return false;
  if (!validateTrade(index.snapshot, proposal).legal) return false;
  if (!_passesNeutralFairnessForIndex(index, proposal)) return false;
  for (const side of proposal.sides) {
    const acceptance = universeTeamTradeAcceptanceForIndex(index, proposal, side.teamId);
    if (acceptance === null || !acceptance.accepted || acceptance.fleecing || acceptance.fleeced || acceptance.youngCoreBlocked) {
      return false;
    }
  }
  return true;
}

export interface _FoundProposal {
  readonly proposal: TradeProposal;
  readonly partnerTeamId: FranchiseId;
  readonly demandDriven?: boolean;
}

/**
 * Dedicated blockbuster package builder for players formally demanding a
 * trade. Unlike the standard 3-item `shopTradePlayer` search (which stalls
 * under package diminishing returns), this builds realistic NBA star-demand
 * hauls: 1-2 salary-matching players (young pieces or starters) plus up to
 * 3-4 first-round picks, checking salary legality, roster bounds, hard caps,
 * and buyer willingness.
 */
