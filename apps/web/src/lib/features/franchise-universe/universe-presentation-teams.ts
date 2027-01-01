import type { FranchiseUniverseTeam, UniverseState } from '@hoop-rush/data-contracts';
import { assetShortLabel } from './universe-presentation-state.ts';
import { teamColorsOf, teamIdentityOf } from './universe-presentation-theme.ts';

type TeamLike = Pick<FranchiseUniverseTeam, 'teamId' | 'abbreviation' | 'displayName'>;
type IdentityLike = Pick<FranchiseUniverseTeam, 'teamId' | 'abbreviation'>;

export function teamMapOf(teams: readonly FranchiseUniverseTeam[]): Map<string, FranchiseUniverseTeam> {
  return new Map(teams.map((team) => [team.teamId, team]));
}

export function teamOf(teamById: ReadonlyMap<string, FranchiseUniverseTeam>, teamId: string): FranchiseUniverseTeam {
  return (
    teamById.get(teamId) ?? {
      teamId: teamId as FranchiseUniverseTeam['teamId'],
      displayName: teamId,
      abbreviation: teamId.slice(0, 3).toUpperCase(),
      conference: 'west',
      gmPersonality: 'balanced',
    }
  );
}

function fallbackAbbr(teamId: string, fallbackName = ''): string {
  const cleaned = fallbackName
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 3)
    .toUpperCase();
  return cleaned || teamId.slice(0, 3).toUpperCase();
}

/** Canonical team presentation metadata with the neutral fallback for unknown ids. */
export function teamMetaOf(teamId: string, team?: TeamLike | null, fallbackName = '') {
  if (team !== undefined && team !== null) {
    return { identity: teamIdentityOf(team), abbr: team.abbreviation, name: team.displayName, colors: teamColorsOf(team.teamId) };
  }
  const abbreviation = fallbackAbbr(teamId, fallbackName);
  const colors = teamColorsOf(teamId);
  return {
    identity: { teamId: teamId as FranchiseUniverseTeam['teamId'], abbreviation, colors },
    abbr: abbreviation,
    name: fallbackName || teamId,
    colors,
  };
}

export function teamMetaFromMap(teamById: ReadonlyMap<string, TeamLike>, teamId: string, fallbackName = '') {
  return teamMetaOf(teamId, teamById.get(teamId), fallbackName);
}

export function teamMetaFromList(teams: readonly TeamLike[], teamId: string, fallbackName = '') {
  return teamMetaOf(
    teamId,
    teams.find((team) => team.teamId === teamId),
    fallbackName,
  );
}

export function identityForTeam(teamId: string, team?: IdentityLike | null, fallbackName = '') {
  if (team !== undefined && team !== null) return teamIdentityOf(team);
  return { teamId, abbreviation: fallbackAbbr(teamId, fallbackName), colors: teamColorsOf(teamId) };
}

export function ownerAbbrOf(teamId: string, team?: IdentityLike | null): string {
  return team?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
}

export function abbrLookupOf<K extends string>(teamById: () => ReadonlyMap<K, IdentityLike>): (teamId: string) => string {
  return (teamId) => ownerAbbrOf(teamId, teamById().get(teamId as K));
}

export function playerNameLookupOf<K extends string>(
  playerById: () => ReadonlyMap<K, { readonly displayName: string }>,
): (playerId: string) => string {
  return (playerId) => playerById().get(playerId as K)?.displayName ?? playerId;
}

export function assetLabelLookupOf<K extends string>(
  assetById: () => ReadonlyMap<K, UniverseState['draftAssets'][number]>,
  abbrOf: (teamId: string) => string,
): (assetId: string) => string {
  return (assetId) => {
    const asset = assetById().get(assetId as K);
    if (asset === undefined) return assetId;
    return assetShortLabel(asset, abbrOf);
  };
}

export function movementDir(movement: number): 'up' | 'down' | 'flat' {
  if (movement > 0) return 'up';
  if (movement < 0) return 'down';
  return 'flat';
}

export function movementLabel(movement: number): string {
  if (movement > 0) return `Jumped ${String(movement)} spot${movement === 1 ? '' : 's'}`;
  if (movement < 0) return `Slid ${String(Math.abs(movement))} spots`;
  return 'Held its slot';
}

/** Paired offensive/defensive role read when the prospect carries one, else the legacy comp label. */
export function pairedRoleLabelOf(prospect: {
  readonly offensiveRole?: string;
  readonly defensiveRole?: string;
  readonly compArchetype: string;
}): string {
  return prospect.offensiveRole !== undefined && prospect.defensiveRole !== undefined
    ? `${prospect.offensiveRole} · ${prospect.defensiveRole}`
    : prospect.compArchetype;
}

export function upsideLabelOf(prospect: { readonly floorOverall: number; readonly ceilingOverall: number }): string {
  const spread = prospect.ceilingOverall - prospect.floorOverall;
  if (spread >= 14) return 'Boom-or-bust';
  if (spread >= 9) return 'High upside';
  if (spread >= 5) return 'Some upside';
  return 'Steady floor';
}

export function gradeToneOf(grade: string): string {
  if (grade.startsWith('A') || grade.startsWith('B')) return 'var(--hs-good, #2ec971)';
  if (grade.startsWith('C')) return 'var(--hs-warn, #f0a83a)';
  return 'var(--hs-bad, #ef4d4d)';
}
