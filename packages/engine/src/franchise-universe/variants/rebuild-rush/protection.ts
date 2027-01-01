import type { RebuildRushScenarioDefinition, SeasonKey, UniverseContract, UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
import { rebuildRushDefinitionForAttempt } from './catalog.ts';
import { rebuildRushPlayerId } from './players.ts';

export interface RebuildRushProtectedPlayer {
  readonly playerId: string;
  readonly contentId: string;
  readonly displayName: string;
  readonly objectiveId: string;
  readonly objectiveLabel: string;
  /** False for retain-group members: they are lifecycle-protected (no retirement/FA loss) but may be traded above the group minimum. */
  readonly tradeBlocked: boolean;
}

/**
 * Mandatory `retain-player` objectives create a hard roster guarantee while an
 * attempt is active. The player cannot be traded, waived, or lost to retirement
 * or a career-ending injury, so a challenge can never become an unavoidable
 * softlock. Frozen/continued runs no longer enforce the guarantee.
 */
export function rebuildRushProtectedPlayers(state: Pick<UniverseState, 'challenge'>): readonly RebuildRushProtectedPlayer[] {
  const challenge = state.challenge;
  if (challenge === undefined || challenge.frozenResult !== null) return [];
  const definition = rebuildRushDefinitionForAttempt(challenge.scenarioId, challenge.contentVersion);
  if (definition === null) return [];
  return protectedPlayersForDefinition(definition);
}

function protectedPlayersForDefinition(definition: RebuildRushScenarioDefinition): RebuildRushProtectedPlayer[] {
  const protectedPlayers: RebuildRushProtectedPlayer[] = [];
  const seen = new Set<string>();
  for (const objective of definition.objectives) {
    const condition = objective.condition;
    if (condition.type !== 'retain-player') continue;
    const playerId = rebuildRushPlayerId(definition.id, condition.playerId);
    if (seen.has(playerId)) continue;
    seen.add(playerId);
    const contentPlayer = definition.roster.players.find((player) => player.id === condition.playerId);
    protectedPlayers.push({
      playerId,
      contentId: condition.playerId,
      displayName: contentPlayer?.displayName ?? condition.playerId,
      objectiveId: objective.id,
      objectiveLabel: objective.label,
      tradeBlocked: true,
    });
  }
  for (const restriction of definition.restrictions) {
    if (restriction.type === 'protect-player') {
      const playerId = rebuildRushPlayerId(definition.id, restriction.playerId);
      if (seen.has(playerId)) continue;
      seen.add(playerId);
      const contentPlayer = definition.roster.players.find((player) => player.id === restriction.playerId);
      protectedPlayers.push({
        playerId,
        contentId: restriction.playerId,
        displayName: contentPlayer?.displayName ?? restriction.playerId,
        objectiveId: restriction.id,
        objectiveLabel: restriction.label ?? 'Protected franchise player',
        tradeBlocked: true,
      });
    } else if (restriction.type === 'retain-group') {
      for (const contentPlayer of definition.roster.players) {
        if (contentPlayer.group !== restriction.group) continue;
        const playerId = rebuildRushPlayerId(definition.id, contentPlayer.id);
        if (seen.has(playerId)) continue;
        seen.add(playerId);
        protectedPlayers.push({
          playerId,
          contentId: contentPlayer.id,
          displayName: contentPlayer.displayName,
          objectiveId: restriction.id,
          objectiveLabel: restriction.label ?? `Retain at least ${String(restriction.minCount)} original ${restriction.group} players`,
          tradeBlocked: false,
        });
      }
    }
  }
  return protectedPlayers;
}

export function rebuildRushProtectedPlayer(state: Pick<UniverseState, 'challenge'>, playerId: string): RebuildRushProtectedPlayer | null {
  return rebuildRushProtectedPlayers(state).find((entry) => entry.playerId === playerId) ?? null;
}

export function rebuildRushProtectedPlayerRejection(
  state: Pick<UniverseState, 'challenge'>,
  playerId: string,
  action: 'trade' | 'waive' = 'trade',
): string | null {
  const protectedPlayer = rebuildRushProtectedPlayer(state, playerId);
  if (protectedPlayer === null || !protectedPlayer.tradeBlocked) return null;
  return `${protectedPlayer.displayName} cannot be ${action === 'waive' ? 'waived' : 'traded'} or otherwise removed while the Rebuild Rush objective “${protectedPlayer.objectiveLabel}” is active.`;
}

export function isRebuildRushProtectedPlayer(state: Pick<UniverseState, 'challenge'>, playerId: string): boolean {
  return rebuildRushProtectedPlayer(state, playerId) !== null;
}

/**
 * The one-year guarantee a protected player's expiring (or declined-option)
 * deal rolls into for the upcoming season: same salary, no option, signed
 * for the next season so the season roll keeps exactly one year on the books
 * instead of aging the guarantee straight back to expiry.
 */
export function rebuildRushProtectedRenewalContract(player: UniversePlayer, nextSeasonKey: SeasonKey): UniverseContract {
  return {
    ...player.contract,
    yearsRemaining: 1,
    optionType: 'none',
    signedSeasonKey: nextSeasonKey,
    ...(player.contract.salaryScheduleDollars === undefined ? {} : { salaryScheduleDollars: [player.contract.salaryDollars] }),
  };
}

/** Player-facing explanation recorded wherever the guarantee fires. */
export function rebuildRushProtectedRenewalReason(entry: RebuildRushProtectedPlayer, teamName: string, salaryDollars: number): string {
  const salaryMillions = (Math.max(0, salaryDollars) / 1_000_000).toFixed(1);
  return (
    `Protected franchise player: ${entry.displayName}'s contract automatically renews for one year at $${salaryMillions}M with ${teamName} — ` +
    `the Rebuild Rush objective “${entry.objectiveLabel}” keeps him on the roster, so he cannot enter free agency.`
  ).slice(0, 320);
}
