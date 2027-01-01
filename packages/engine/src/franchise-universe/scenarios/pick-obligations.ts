import type { FranchiseId, PickProtection, UniverseDraftAsset, UniverseState } from '@hoop-rush/data-contracts';
import { compareIds } from '../util.ts';

export interface ScenarioPickObligation {
  readonly kind: 'pick' | 'swap' | 'remove';
  readonly draftYear: number;
  readonly round: 1 | 2;
  readonly originalTeamId?: FranchiseId;
  readonly ownerTeamId?: FranchiseId;
  readonly counterpartyTeamId?: FranchiseId;
  readonly protection?: PickProtection;
}

/**
 * Historical starts carry no randomized debt: every baseline pick is the
 * original team's own unprotected pick, then modeled obligations move,
 * protect, or remove picks. Shared by Hot Seat and Rebuild Rush.
 */
export function applyPickObligations(state: UniverseState, obligations: readonly ScenarioPickObligation[]): UniverseState {
  const teamIds = new Set<string>(state.teams.map((team) => team.teamId));
  const assets: UniverseDraftAsset[] = state.draftAssets.map((asset) =>
    asset.kind === 'pick' ? { ...asset, ownerTeamId: asset.originalTeamId, protection: 'unprotected' as const } : { ...asset },
  );
  const findPickIndex = (originalTeamId: string, draftYear: number, round: 1 | 2): number =>
    assets.findIndex(
      (asset) => asset.kind === 'pick' && asset.originalTeamId === originalTeamId && asset.draftYear === draftYear && asset.round === round,
    );

  for (const obligation of obligations) {
    if (obligation.kind === 'remove') {
      if (obligation.originalTeamId === undefined) continue;
      const index = findPickIndex(obligation.originalTeamId, obligation.draftYear, obligation.round);
      if (index >= 0) assets.splice(index, 1);
      continue;
    }
    if (obligation.kind === 'swap') {
      if (
        obligation.ownerTeamId === undefined ||
        obligation.counterpartyTeamId === undefined ||
        !teamIds.has(obligation.ownerTeamId) ||
        !teamIds.has(obligation.counterpartyTeamId)
      ) {
        continue;
      }
      const pickId = `swap-${obligation.ownerTeamId}-${String(obligation.draftYear)}-r${String(obligation.round)}`;
      const existing = assets.findIndex((asset) => asset.pickId === pickId);
      const swap: UniverseDraftAsset = {
        pickId,
        kind: 'swap',
        counterpartyTeamId: obligation.counterpartyTeamId,
        round: obligation.round,
        draftYear: obligation.draftYear,
        protection: obligation.protection ?? 'unprotected',
        ownerTeamId: obligation.ownerTeamId,
      };
      if (existing >= 0) assets[existing] = swap;
      else assets.push(swap);
      continue;
    }
    if (
      obligation.originalTeamId === undefined ||
      obligation.ownerTeamId === undefined ||
      !teamIds.has(obligation.originalTeamId) ||
      !teamIds.has(obligation.ownerTeamId)
    ) {
      continue;
    }
    const index = findPickIndex(obligation.originalTeamId, obligation.draftYear, obligation.round);
    if (index >= 0) {
      const current = assets[index];
      if (current?.kind === 'pick') {
        assets[index] = { ...current, ownerTeamId: obligation.ownerTeamId, protection: obligation.protection ?? current.protection };
      }
    } else {
      assets.push({
        pickId: `pick-${obligation.originalTeamId}-${String(obligation.draftYear)}-r${String(obligation.round)}`,
        kind: 'pick',
        originalTeamId: obligation.originalTeamId,
        ownerTeamId: obligation.ownerTeamId,
        round: obligation.round,
        draftYear: obligation.draftYear,
        protection: obligation.protection ?? 'unprotected',
      });
    }
  }

  return { ...state, draftAssets: assets.sort((left, right) => compareIds(left.pickId, right.pickId)) };
}
