import {
  franchiseIdSchema,
  seasonDraftCandidateSchema,
  seasonKeySchema,
  type UniverseContract,
} from '@hoop-rush/data-contracts';
import type {
  UniverseHistoricalCatalog,
  UniverseHistoricalPlayer,
  UniverseHistoricalSeason,
  UniverseHistoricalTeam,
} from './types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(path: string, message: string): never {
  throw new Error(`hot seat historical catalog: ${path} ${message}`);
}

function requiredString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) fail(path, 'must be a nonempty string');
  return value;
}

function optionalInt(value: unknown, path: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(path, `must be an integer in ${String(min)}..${String(max)}`);
  }
  return value;
}

function nullableInt(
  value: unknown,
  path: string,
  min: number,
  max: number,
): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return optionalInt(value, path, min, max);
}

function parsePlayer(
  value: unknown,
  path: string,
  seasonKey: string,
  teamId: string,
): UniverseHistoricalPlayer {
  if (!isRecord(value)) fail(path, 'must be an object');
  const parsed = seasonDraftCandidateSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const issuePath = issue !== undefined ? `${path}.${issue.path.join('.')}` : path;
    fail(issuePath, issue !== undefined ? issue.message : 'invalid player candidate');
  }
  const candidate = parsed.data;
  if (candidate.seasonKey !== seasonKey) {
    fail(`${path}.seasonKey`, `must be ${seasonKey} (got ${String(candidate.seasonKey)})`);
  }
  if (candidate.franchiseId !== teamId) {
    fail(`${path}.franchiseId`, `must be ${teamId} (got ${String(candidate.franchiseId)})`);
  }
  const age = optionalInt(value.age, `${path}.age`, 18, 45);
  if (value.isRookie !== undefined && typeof value.isRookie !== 'boolean') {
    fail(`${path}.isRookie`, 'must be a boolean');
  }
  const draftYear = nullableInt(value.draftYear, `${path}.draftYear`, 1900, 2100);
  const draftPick = nullableInt(value.draftPick, `${path}.draftPick`, 1, 100);
  const contractYearsRemaining = nullableInt(
    value.contractYearsRemaining,
    `${path}.contractYearsRemaining`,
    1,
    5,
  );
  let contractOption: UniverseHistoricalPlayer['contractOption'];
  if (value.contractOption === undefined || value.contractOption === null) {
    contractOption = value.contractOption === null ? null : undefined;
  } else if (
    value.contractOption === 'none' ||
    value.contractOption === 'team' ||
    value.contractOption === 'player'
  ) {
    contractOption = value.contractOption satisfies UniverseContract['optionType'];
  } else {
    fail(`${path}.contractOption`, "must be 'none', 'team', 'player', or null");
  }
  return {
    ...candidate,
    ...(age !== undefined ? { age } : {}),
    ...(draftYear !== undefined ? { draftYear } : {}),
    ...(draftPick !== undefined ? { draftPick } : {}),
    ...(typeof value.isRookie === 'boolean' ? { isRookie: value.isRookie } : {}),
    ...(contractYearsRemaining !== undefined ? { contractYearsRemaining } : {}),
    ...(contractOption !== undefined ? { contractOption } : {}),
  };
}

/**
 * Runtime boundary parser for historical catalog JSON arriving from the
 * CLI, a worker, or a fetched static asset. Typed in-memory catalogs do
 * not need it; untrusted shapes should enter through here. Player rows
 * are validated with the shared season draft candidate schema, season
 * and franchise ownership must match their containing blocks, and
 * duplicate seasons or players within a season are rejected.
 */
export function parseUniverseHistoricalCatalog(value: unknown): UniverseHistoricalCatalog {
  if (!isRecord(value)) fail('$', 'must be an object');
  if (value.schemaVersion !== 1) fail('$.schemaVersion', 'must be 1');
  const catalogVersion = requiredString(value.catalogVersion, '$.catalogVersion');
  if (value.dataVersion !== undefined && typeof value.dataVersion !== 'string') {
    fail('$.dataVersion', 'must be a string');
  }
  if (!Array.isArray(value.seasons) || value.seasons.length === 0) {
    fail('$.seasons', 'must be a nonempty array');
  }

  const seenSeasons = new Set<string>();
  const seasons: UniverseHistoricalSeason[] = value.seasons.map((seasonValue, seasonIndex) => {
    const path = `$.seasons[${String(seasonIndex)}]`;
    if (!isRecord(seasonValue)) fail(path, 'must be an object');
    const seasonKeyParsed = seasonKeySchema.safeParse(seasonValue.seasonKey);
    if (!seasonKeyParsed.success) fail(`${path}.seasonKey`, 'must be a valid season key');
    const seasonKey = seasonKeyParsed.data;
    if (seenSeasons.has(seasonKey)) fail(`${path}.seasonKey`, `duplicate season ${seasonKey}`);
    seenSeasons.add(seasonKey);
    const expectedYear = Number(seasonKey.slice(0, 4));
    if (seasonValue.seasonYear !== expectedYear) {
      fail(`${path}.seasonYear`, `must be ${String(expectedYear)} for season ${seasonKey}`);
    }
    if (!Array.isArray(seasonValue.teams) || seasonValue.teams.length === 0) {
      fail(`${path}.teams`, 'must be a nonempty array');
    }
    const seenTeams = new Set<string>();
    const seenPlayers = new Set<string>();
    const teams: UniverseHistoricalTeam[] = seasonValue.teams.map((teamValue, teamIndex) => {
      const teamPath = `${path}.teams[${String(teamIndex)}]`;
      if (!isRecord(teamValue)) fail(teamPath, 'must be an object');
      const teamIdParsed = franchiseIdSchema.safeParse(teamValue.teamId);
      if (!teamIdParsed.success) fail(`${teamPath}.teamId`, 'must be a valid franchise id');
      const teamId = teamIdParsed.data;
      if (seenTeams.has(teamId)) fail(`${teamPath}.teamId`, `duplicate team ${teamId}`);
      seenTeams.add(teamId);
      if (teamValue.conference !== 'east' && teamValue.conference !== 'west') {
        fail(`${teamPath}.conference`, "must be 'east' or 'west'");
      }
      if (!Array.isArray(teamValue.roster) || teamValue.roster.length === 0) {
        fail(`${teamPath}.roster`, 'must be a nonempty array');
      }
      const roster = teamValue.roster.map((playerValue, playerIndex) => {
        const player = parsePlayer(
          playerValue,
          `${teamPath}.roster[${String(playerIndex)}]`,
          seasonKey,
          teamId,
        );
        if (seenPlayers.has(player.playerId)) {
          fail(
            `${teamPath}.roster[${String(playerIndex)}].playerId`,
            `duplicate player ${player.playerId} in season ${seasonKey}`,
          );
        }
        seenPlayers.add(player.playerId);
        return player;
      });
      return {
        teamId,
        displayName: requiredString(teamValue.displayName, `${teamPath}.displayName`),
        abbreviation: requiredString(teamValue.abbreviation, `${teamPath}.abbreviation`),
        conference: teamValue.conference,
        roster,
      };
    });
    return { seasonKey, seasonYear: expectedYear, teams };
  });

  return {
    schemaVersion: 1,
    catalogVersion,
    ...(typeof value.dataVersion === 'string' ? { dataVersion: value.dataVersion } : {}),
    seasons,
  };
}
