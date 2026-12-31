import type { UniverseDraftAsset, UniverseState } from '@hoop-rush/data-contracts';
import type { TradeShopTarget } from '../trade/finder.ts';
import { rosterSlotOf } from './roster.ts';

export function _standardSlotCounts(state: UniverseState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const team of state.teams) counts.set(team.teamId, 0);
  for (const player of state.players) {
    if (rosterSlotOf(player) === 'two-way') continue;
    counts.set(player.teamId, (counts.get(player.teamId) ?? 0) + 1);
  }
  return counts;
}

export function _twoWayCounts(state: UniverseState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const team of state.teams) counts.set(team.teamId, 0);
  for (const player of state.players) {
    if (rosterSlotOf(player) !== 'two-way') continue;
    counts.set(player.teamId, (counts.get(player.teamId) ?? 0) + 1);
  }
  return counts;
}

export function _assetShortLabel(asset: UniverseDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  if (asset.kind === 'swap') {
    return `${String(asset.draftYear)} ${round}-round swap (${asset.protection})`;
  }
  return `${String(asset.draftYear)} ${round}-round pick (${asset.protection})`;
}

export function _shopTargetFor(
  target:
    | { readonly kind: 'player'; readonly id: string }
    | { readonly kind: 'draft-asset'; readonly id: string },
  teamId: string,
): TradeShopTarget {
  if (target.kind === 'player') {
    return { kind: 'player', teamId, playerId: target.id };
  }
  return { kind: 'draft-asset', teamId, assetId: target.id };
}
