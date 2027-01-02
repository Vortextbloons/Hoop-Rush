import type { SeasonDraftCandidate, SeasonDraftCatalog, SeasonKey } from '@hoop-rush/data-contracts';
import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
import type { UniverseHistoricalCatalog, UniverseHistoricalPlayer, UniverseHistoricalSeason } from './types.ts';

/** Structural shape of a shipped league-scenario catalog adapted below. */
export interface RewriteCatalog {
  readonly catalogVersion: string;
  readonly dataVersion: string;
  readonly scenarios: readonly RewriteCatalogScenario[];
}

export interface RewriteCatalogScenario {
  readonly seasonKey: SeasonKey;
  readonly teams: readonly RewriteCatalogTeam[];
}

export interface RewriteCatalogTeam {
  readonly teamId: UniverseHistoricalSeason['teams'][number]['teamId'];
  readonly displayName: string;
  readonly abbreviation: string;
  readonly conference: 'east' | 'west';
  readonly roster: readonly RewriteCatalogPlayer[];
}

export interface RewriteCatalogPlayer extends SeasonDraftCandidate {
  readonly isRookie?: boolean;
}

const MODERN_CONFERENCE: Readonly<Record<string, 'east' | 'west'>> = {
  hawks: 'east',
  celtics: 'east',
  nets: 'east',
  hornets: 'east',
  bulls: 'east',
  cavaliers: 'east',
  pistons: 'east',
  heat: 'east',
  bucks: 'east',
  knicks: 'east',
  magic: 'east',
  sixers: 'east',
  pacers: 'east',
  raptors: 'east',
  wizards: 'east',
  mavericks: 'west',
  nuggets: 'west',
  warriors: 'west',
  rockets: 'west',
  clippers: 'west',
  lakers: 'west',
  grizzlies: 'west',
  timberwolves: 'west',
  pelicans: 'west',
  thunder: 'west',
  suns: 'west',
  blazers: 'west',
  kings: 'west',
  spurs: 'west',
  jazz: 'west',
};

export function historicalSeasonOf(catalog: UniverseHistoricalCatalog, seasonKey: string): UniverseHistoricalSeason | undefined {
  return catalog.seasons.find((season) => season.seasonKey === seasonKey);
}

export function historicalSeasonKeys(catalog: UniverseHistoricalCatalog): string[] {
  return catalog.seasons.map((season) => season.seasonKey);
}

/**
 * Adapt the shipped Rewrite catalog (12 fixed scenarios) into the Hot Seat
 * historical shape. SAS 2023-24 matches exactly; other seasons are the
 * nearest Rewrite league for that franchise, so draftYear is only known
 * for rookies there.
 */
export function historicalCatalogFromRewrite(catalog: RewriteCatalog): UniverseHistoricalCatalog {
  const bySeason = new Map<string, UniverseHistoricalSeason>();
  for (const scenario of catalog.scenarios) {
    const seasonYear = Number(scenario.seasonKey.slice(0, 4));
    const existing = bySeason.get(scenario.seasonKey);
    const season: UniverseHistoricalSeason = {
      seasonKey: scenario.seasonKey,
      seasonYear,
      teams: scenario.teams.map((team) => ({
        teamId: team.teamId,
        displayName: team.displayName,
        abbreviation: team.abbreviation,
        conference: team.conference,
        roster: team.roster.map((player): UniverseHistoricalPlayer => ({
          ...player,
          draftYear: player.isRookie ? seasonYear : null,
          draftPick: null,
          contractYearsRemaining: null,
          contractOption: null,
        })),
      })),
    };
    if (existing === undefined) bySeason.set(scenario.seasonKey, season);
  }
  return {
    schemaVersion: 1,
    catalogVersion: `rewrite-adapter:${catalog.catalogVersion}`,
    dataVersion: catalog.dataVersion,
    seasons: [...bySeason.values()].sort((a, b) => a.seasonKey.localeCompare(b.seasonKey)),
  };
}

/**
 * Adapt the shipped season draft catalog. Candidates carry no age or
 * draftYear, and each season only holds a pool subset, so this is a
 * fallback source — the dedicated historical catalog is authoritative.
 */
export function historicalCatalogFromDraftCatalog(catalog: SeasonDraftCatalog): UniverseHistoricalCatalog {
  const bySeason = new Map<string, Map<string, UniverseHistoricalPlayer[]>>();
  for (const candidate of catalog.candidates) {
    let teams = bySeason.get(candidate.seasonKey);
    if (teams === undefined) {
      teams = new Map();
      bySeason.set(candidate.seasonKey, teams);
    }
    const roster = teams.get(candidate.franchiseId) ?? [];
    roster.push({ ...candidate, draftYear: null, draftPick: null, contractYearsRemaining: null, contractOption: null });
    teams.set(candidate.franchiseId, roster);
  }
  const seasons: UniverseHistoricalSeason[] = [...bySeason.entries()].map(([seasonKey, teams]) => ({
    seasonKey: seasonKey as SeasonKey,
    seasonYear: Number(seasonKey.slice(0, 4)),
    teams: [...teams.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([teamId, roster]) => ({
        teamId: roster[0]?.franchiseId ?? (teamId as UniverseHistoricalSeason['teams'][number]['teamId']),
        displayName: teamId,
        abbreviation: franchiseAbbreviation(teamId),
        conference: MODERN_CONFERENCE[teamId] ?? 'east',
        roster,
      })),
  }));
  return {
    schemaVersion: 1,
    catalogVersion: `draft-catalog-adapter:${catalog.catalogVersion}`,
    dataVersion: catalog.dataVersion,
    seasons: seasons.sort((a, b) => a.seasonKey.localeCompare(b.seasonKey)),
  };
}
