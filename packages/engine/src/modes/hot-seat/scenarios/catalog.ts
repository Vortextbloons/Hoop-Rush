import type { RewriteCatalog, SeasonDraftCatalog, SeasonKey } from '@hoop-rush/data-contracts';
import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
import type {
  HotSeatHistoricalCatalog,
  HotSeatHistoricalPlayer,
  HotSeatHistoricalSeason,
} from './types.ts';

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

export function historicalSeasonOf(
  catalog: HotSeatHistoricalCatalog,
  seasonKey: string,
): HotSeatHistoricalSeason | undefined {
  return catalog.seasons.find((season) => season.seasonKey === seasonKey);
}

export function historicalSeasonKeys(catalog: HotSeatHistoricalCatalog): string[] {
  return catalog.seasons.map((season) => season.seasonKey);
}

/**
 * Adapt the shipped Rewrite catalog (12 fixed scenarios) into the Hot Seat
 * historical shape. SAS 2023-24 matches exactly; other seasons are the
 * nearest Rewrite league for that franchise, so draftYear is only known
 * for rookies there.
 */
export function historicalCatalogFromRewrite(catalog: RewriteCatalog): HotSeatHistoricalCatalog {
  const bySeason = new Map<string, HotSeatHistoricalSeason>();
  for (const scenario of catalog.scenarios) {
    const seasonYear = Number(scenario.seasonKey.slice(0, 4));
    const existing = bySeason.get(scenario.seasonKey);
    const season: HotSeatHistoricalSeason = {
      seasonKey: scenario.seasonKey,
      seasonYear,
      teams: scenario.teams.map((team) => ({
        teamId: team.teamId,
        displayName: team.displayName,
        abbreviation: team.abbreviation,
        conference: team.conference,
        roster: team.roster.map((player): HotSeatHistoricalPlayer => ({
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
export function historicalCatalogFromDraftCatalog(
  catalog: SeasonDraftCatalog,
): HotSeatHistoricalCatalog {
  const bySeason = new Map<string, Map<string, HotSeatHistoricalPlayer[]>>();
  for (const candidate of catalog.candidates) {
    let teams = bySeason.get(candidate.seasonKey);
    if (teams === undefined) {
      teams = new Map();
      bySeason.set(candidate.seasonKey, teams);
    }
    const roster = teams.get(candidate.franchiseId) ?? [];
    roster.push({
      ...candidate,
      draftYear: null,
      draftPick: null,
      contractYearsRemaining: null,
      contractOption: null,
    });
    teams.set(candidate.franchiseId, roster);
  }
  const seasons: HotSeatHistoricalSeason[] = [...bySeason.entries()].map(([seasonKey, teams]) => ({
    seasonKey: seasonKey as SeasonKey,
    seasonYear: Number(seasonKey.slice(0, 4)),
    teams: [...teams.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([teamId, roster]) => ({
        teamId:
          roster[0]?.franchiseId ?? (teamId as HotSeatHistoricalSeason['teams'][number]['teamId']),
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

export function historicalPlayerByName(
  season: HotSeatHistoricalSeason,
  displayName: string,
): HotSeatHistoricalPlayer | undefined {
  for (const team of season.teams) {
    const player = team.roster.find((candidate) => candidate.displayName === displayName);
    if (player !== undefined) return player;
  }
  return undefined;
}
