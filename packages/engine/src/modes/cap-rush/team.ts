import type { CapRushSourcePlayer, HavocTeamInput, Position } from '@hoop-rush/data-contracts';
import { POSITIONS, havocTeamInputSchema } from '@hoop-rush/data-contracts';
import { buildHavocOpponentTeam } from '../havoc/opponents.ts';
import { capRushEffectiveProfileOf, capRushHavocSourceOf } from './effective-profile.ts';

export interface CapRushTeamPick {
  readonly pickOrdinal: number;
  readonly slot: Position;
}

export function capRushTeamInput<Pick extends CapRushTeamPick>(input: {
  readonly picks: readonly Pick[];
  readonly teamId: string;
  readonly displayName: string;
  readonly payrollDollars: number;
  readonly sourceOf: (pick: Pick) => CapRushSourcePlayer;
  readonly mutationPackageOf: (pick: Pick) => HavocTeamInput['starters'][number]['mutationPackage'];
  readonly starterInstanceIdOf: (pick: Pick) => string;
  readonly replacementInstanceIdOf: (pick: Pick) => string;
  readonly missingStarterError: (ordinal: number) => Error;
}): HavocTeamInput {
  const ordered = [...input.picks].sort(
    (left, right) => POSITIONS.indexOf(left.slot) - POSITIONS.indexOf(right.slot),
  );
  const starters = ordered.map((pick) => {
    const source = input.sourceOf(pick);
    const mutationPackage = input.mutationPackageOf(pick);
    return {
      instanceId: input.starterInstanceIdOf(pick),
      kind: 'starter' as const,
      slot: pick.slot,
      ownerInstanceId: null,
      mutationPackage,
      source: capRushHavocSourceOf(source),
      effective: capRushEffectiveProfileOf({
        player: source,
        slot: pick.slot,
        payrollDollars: input.payrollDollars,
        mutationPackage,
      }),
    };
  });
  const replacements = ordered.map((pick, ordinal) => {
    const starter = starters[ordinal];
    if (starter === undefined) throw input.missingStarterError(ordinal);
    const source = input.sourceOf(pick);
    return {
      instanceId: input.replacementInstanceIdOf(pick),
      kind: 'replacement' as const,
      slot: pick.slot,
      ownerInstanceId: starter.instanceId,
      mutationPackage: [],
      source: capRushHavocSourceOf(source),
      effective: capRushEffectiveProfileOf({
        player: source,
        slot: pick.slot,
        payrollDollars: input.payrollDollars,
        mutationPackage: [],
      }),
    };
  });
  return havocTeamInputSchema.parse({
    side: 'human',
    teamId: input.teamId,
    displayName: input.displayName,
    starters,
    replacements,
    clones: [],
  });
}

export function capRushOpponentTeamOf(
  input: Parameters<typeof buildHavocOpponentTeam>[0],
): HavocTeamInput {
  const team = buildHavocOpponentTeam(input).team;
  const withSeason = (participant: HavocTeamInput['starters'][number]) => ({
    ...participant,
    source: { ...participant.source, seasonKey: input.opponent.seasonKey },
  });
  return {
    ...team,
    starters: team.starters.map(withSeason),
    replacements: team.replacements.map(withSeason),
  };
}
