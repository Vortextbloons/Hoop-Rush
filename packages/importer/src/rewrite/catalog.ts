import { join } from 'node:path';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { readJson, sha256Hex, writeJsonCompact } from '../json.ts';
import { canonicalPlayerName } from '../identity.ts';
import {
  asArray,
  asRecord,
  clamp,
  eraIdOf,
  numberOf,
  playerCandidateBaseOf,
  round1,
  round2,
  stringOf,
  type JsonRecord,
} from '../shared/catalog-records.ts';

import catalogData from '../data/rewrite-catalog.json';

const SCENARIOS = catalogData.scenarios as unknown as readonly ScenarioSeed[];
const HISTORICAL_TEAM_NAMES = catalogData.historicalTeamNames as Readonly<
  Record<
    string,
    Readonly<Record<string, { readonly displayName: string; readonly abbreviation: string }>>
  >
>;
const SEASON_COACHES = catalogData.seasonCoaches as Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

interface ScenarioSeed {
  readonly id: string;
  readonly seasonKey: string;
  readonly franchiseId: string;
  readonly teamName: string;
  readonly characterName: string;
  readonly characterNote: string;
  readonly coachName: string;
  readonly nativeSystem: string;
  readonly coachSystemLabel: string;
  readonly directiveTitle: string;
  readonly directiveDescription: string;
  readonly benchmarkSummary: string;
  readonly realPlayoffWins: number;
  readonly realPlayoffLosses: number;
  readonly realPlayoffPointDifferential: number;
  readonly realPlayoffFinish:
    'missed' | 'first-round' | 'semifinals' | 'conference-finals' | 'finals' | 'champion';
  readonly firstRoundBestOf: 5 | 7;
  readonly realTeamRatings: {
    readonly pace: number;
    readonly offRtg: number;
    readonly defRtg: number;
  };
}

interface RawPlayer {
  readonly externalId: string;
  readonly id: string;
  readonly teamExternalId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly position: string;
  readonly secondaryPositions: readonly string[];
  readonly heightInches: number | null;
  readonly weightLbs: number | null;
  readonly age: number;
  readonly draftYear: number;
  readonly ratings: JsonRecord;
  readonly tendencies: JsonRecord;
  readonly anchors: JsonRecord;
  readonly summaryRatings: { overallRating: number; offenseRating: number; defenseRating: number };
}

interface RawSeasonStats {
  readonly playerExternalId: string;
  readonly teamExternalId: string;
  readonly gamesPlayed: number;
  readonly starts: number;
  readonly points: number;
  readonly rebounds: number;
  readonly offensiveRebounds: number;
  readonly assists: number;
  readonly turnovers: number;
  readonly fieldGoalsAttempted: number;
  readonly freeThrowsAttempted: number;
}

function rawPlayerOf(value: unknown): RawPlayer {
  const player = asRecord(value);
  return {
    externalId: stringOf(player.externalId),
    id: stringOf(player.id),
    teamExternalId: stringOf(player.teamExternalId),
    firstName: stringOf(player.firstName),
    lastName: stringOf(player.lastName),
    position: stringOf(player.position, 'F'),
    secondaryPositions: asArray(player.secondaryPositions).map(String),
    heightInches: typeof player.heightInches === 'number' ? player.heightInches : null,
    weightLbs: typeof player.weightLbs === 'number' ? player.weightLbs : null,
    age: Math.round(numberOf(player.age, 25)),
    draftYear: Math.round(numberOf(player.draftYear, 0)),
    ratings: asRecord(player.ratings),
    tendencies: asRecord(player.tendencies),
    anchors: asRecord(player.anchors),
    summaryRatings: {
      overallRating: Math.round(numberOf(asRecord(player.summaryRatings).overallRating, 70)),
      offenseRating: Math.round(numberOf(asRecord(player.summaryRatings).offenseRating, 68)),
      defenseRating: Math.round(numberOf(asRecord(player.summaryRatings).defenseRating, 68)),
    },
  };
}

function rawSeasonStatsOf(value: unknown): RawSeasonStats {
  const line = asRecord(value);
  return {
    playerExternalId: stringOf(line.playerExternalId),
    teamExternalId: stringOf(line.teamExternalId),
    gamesPlayed: Math.round(numberOf(line.gamesPlayed)),
    starts: Math.round(numberOf(line.starts)),
    points: numberOf(line.points),
    rebounds: numberOf(line.rebounds),
    offensiveRebounds: numberOf(line.offensiveRebounds),
    assists: numberOf(line.assists),
    turnovers: numberOf(line.turnovers),
    fieldGoalsAttempted: numberOf(line.fga),
    freeThrowsAttempted: numberOf(line.fta),
  };
}

function playerCandidateOf(input: {
  readonly player: RawPlayer;
  readonly franchiseId: string;
  readonly eraId: string;
  readonly seasonKey: string;
  readonly draftCatalogByVersion: ReadonlyMap<string, JsonRecord>;
  readonly priorRosterIds: ReadonlySet<string>;
}): JsonRecord {
  return playerCandidateBaseOf(input);
}
function teamRealStatsOf(input: {
  readonly roster: readonly RawPlayer[];
  readonly stats: readonly RawSeasonStats[];
  readonly realWins: number;
  readonly realLosses: number;
  readonly override?: ScenarioSeed['realTeamRatings'];
}): JsonRecord {
  const hasTeamStats =
    input.stats.length > 0 && input.stats.some((line) => line.teamExternalId !== '');
  const games = Math.max(1, input.realWins + input.realLosses);
  const totals = input.stats.reduce(
    (sum, line) => ({
      points: sum.points + line.points,
      rebounds: sum.rebounds + line.rebounds,
      offensiveRebounds: sum.offensiveRebounds + line.offensiveRebounds,
      assists: sum.assists + line.assists,
      turnovers: sum.turnovers + line.turnovers,
      fga: sum.fga + line.fieldGoalsAttempted,
      fta: sum.fta + line.freeThrowsAttempted,
    }),
    { points: 0, rebounds: 0, offensiveRebounds: 0, assists: 0, turnovers: 0, fga: 0, fta: 0 },
  );
  const ordered = [...input.roster].sort(
    (left, right) => numberOf(right.anchors.minutesPerGame) - numberOf(left.anchors.minutesPerGame),
  );
  const benchPointsEstimate = ordered.slice(5).reduce((sum, player) => {
    const points =
      numberOf(player.anchors.pointsPerGame) * numberOf(player.anchors.gamesPlayed, 82);
    return sum + points;
  }, 0);
  const rosterPointsEstimate = ordered.reduce((sum, player) => {
    const points =
      numberOf(player.anchors.pointsPerGame) * numberOf(player.anchors.gamesPlayed, 82);
    return sum + points;
  }, 0);
  const estimatedPointsPerGame = rosterPointsEstimate / games;
  const possessions = hasTeamStats
    ? Math.max(1, totals.fga + 0.44 * totals.fta + totals.turnovers - totals.offensiveRebounds)
    : Math.max(1, games * (input.override?.pace ?? 96));
  const pace = round1(possessions / games);
  const pointsForRating = hasTeamStats ? totals.points : estimatedPointsPerGame * games;
  const offRtg = input.override
    ? round1(input.override.offRtg)
    : round1((pointsForRating / possessions) * 100);
  const defRtg = input.override ? round1(input.override.defRtg) : round1(offRtg - 0.2);
  const netRtg = round1(offRtg - defRtg);
  const homeGames = Math.round(games / 2);
  const awayGames = games - homeGames;
  const homeWins = clamp(Math.round(input.realWins * 0.55), 0, homeGames);
  const awayWins = clamp(input.realWins - homeWins, 0, awayGames);
  return {
    pace: input.override ? round1(input.override.pace) : pace,
    offRtg,
    defRtg,
    netRtg,
    benchScoring: round1(benchPointsEstimate / games),
    homeWins,
    homeLosses: homeGames - homeWins,
    awayWins,
    awayLosses: awayGames - awayWins,
  };
}

export interface RewriteCatalogBuildResult {
  readonly catalog: JsonRecord;
  readonly scenarioCount: number;
  readonly playerCount: number;
}

export function buildRewriteCatalog(): RewriteCatalogBuildResult {
  const manifest = asRecord(readJson(join(PUBLIC_DATA, 'manifest.json')));
  const modernSlots = asArray(manifest.modernFranchiseSlots).map(asRecord);
  const franchiseByExternalId = new Map<string, string>();
  const modernNameByFranchise = new Map<string, string>();
  for (const slot of modernSlots) {
    const externalId = stringOf(slot.teamExternalId);
    const franchiseId = stringOf(slot.franchiseId);
    if (externalId === '' || franchiseId === '') continue;
    franchiseByExternalId.set(externalId, franchiseId);
    modernNameByFranchise.set(franchiseId, stringOf(slot.displayName, franchiseId));
  }
  const draftCatalogPath = join(PUBLIC_DATA, 'draft-catalog.json');
  let draftCatalogByVersion = new Map<string, JsonRecord>();
  try {
    const draftCatalog = asRecord(readJson(draftCatalogPath));
    draftCatalogByVersion = new Map(
      asArray(draftCatalog.candidates)
        .map(asRecord)
        .filter((candidate) => typeof candidate.playerVersionId === 'string')
        .map((candidate) => [candidate.playerVersionId as string, candidate]),
    );
  } catch {
    draftCatalogByVersion = new Map();
  }

  let playerCount = 0;
  const scenarios = SCENARIOS.map((seed) => {
    const seasonDir = join(NBA_ROOT, seed.seasonKey);
    const rosterRaw = asArray(readJson(join(seasonDir, 'roster.json')));
    const teamsRaw = asArray(readJson(join(seasonDir, 'teams.json'))).map(asRecord);
    const standings = asRecord(readJson(join(seasonDir, 'standings.json')));
    const statsRaw = asArray(readJson(join(seasonDir, 'season-stats.json'))).map(rawSeasonStatsOf);
    const startYear = Number(seed.seasonKey.slice(0, 4));
    const previousSeasonKey = `${String(startYear - 1)}-${String(startYear % 100).padStart(2, '0')}`;
    let priorRosterIds = new Set<string>();
    try {
      priorRosterIds = new Set(
        asArray(readJson(join(NBA_ROOT, previousSeasonKey, 'roster.json')))
          .map(rawPlayerOf)
          .map((player) => player.externalId),
      );
    } catch {
      priorRosterIds = new Set();
    }
    const players = rosterRaw.map(rawPlayerOf);
    const eraId = eraIdOf(seed.seasonKey);
    const teamMetaByExternalId = new Map<string, JsonRecord>(
      teamsRaw.map((team) => [stringOf(team.externalId), team]),
    );
    const teamExternalIds = [...new Set(players.map((player) => player.teamExternalId))].sort();
    const statsByTeam = new Map<string, RawSeasonStats[]>();
    for (const line of statsRaw) {
      const list = statsByTeam.get(line.teamExternalId) ?? [];
      list.push(line);
      statsByTeam.set(line.teamExternalId, list);
    }
    const teams = teamExternalIds.map((externalId) => {
      const franchiseId = franchiseByExternalId.get(externalId);
      if (franchiseId === undefined) {
        throw new Error(`Rewrite: unknown franchise for external id ${externalId}`);
      }
      const meta = teamMetaByExternalId.get(externalId) ?? {};
      const colorsRaw = asRecord(meta.colors);
      const historical = HISTORICAL_TEAM_NAMES[seed.seasonKey]?.[franchiseId];
      const displayName =
        historical?.displayName ??
        modernNameByFranchise.get(franchiseId) ??
        stringOf(meta.name, franchiseId);
      const abbreviation =
        historical?.abbreviation ??
        stringOf(meta.abbreviation, franchiseId.slice(0, 3).toUpperCase());
      const conferenceRaw = stringOf(meta.conference, 'East').toLowerCase();
      const conference = conferenceRaw === 'west' ? 'west' : 'east';
      const winPct = numberOf(standings[externalId], 0.5);
      const realWins = Math.round(clamp(winPct, 0, 1) * 82);
      const realLosses = 82 - realWins;
      const rosterPlayers = players
        .filter((player) => player.teamExternalId === externalId)
        .sort(
          (left, right) =>
            numberOf(right.anchors.minutesPerGame) - numberOf(left.anchors.minutesPerGame) ||
            numberOf(right.anchors.pointsPerGame) - numberOf(left.anchors.pointsPerGame) ||
            left.externalId.localeCompare(right.externalId),
        );
      const roster = rosterPlayers.map((player) => {
        const candidate = playerCandidateOf({
          player,
          franchiseId,
          eraId,
          seasonKey: seed.seasonKey,
          draftCatalogByVersion,
          priorRosterIds,
        });
        playerCount += 1;
        return candidate;
      });
      const isScenarioTeam = franchiseId === seed.franchiseId;
      const realStats = teamRealStatsOf({
        roster: rosterPlayers,
        stats: statsByTeam.get(externalId) ?? [],
        realWins,
        realLosses,
        ...(isScenarioTeam ? { override: seed.realTeamRatings } : {}),
      });
      const coachName = SEASON_COACHES[seed.seasonKey]?.[franchiseId];
      return {
        teamId: franchiseId,
        displayName,
        ...(coachName !== undefined ? { coachName } : {}),
        abbreviation,
        conference,
        colors: {
          primary: stringOf(colorsRaw.primary, '#f97316'),
          secondary: stringOf(colorsRaw.secondary, '#f5f5f4'),
        },
        realWins,
        realLosses,
        realWinPct: round2(realWins / 82),
        realStats,
        roster,
      };
    });
    const scenarioTeam = teams.find((team) => team.teamId === seed.franchiseId);
    if (scenarioTeam === undefined) {
      throw new Error(`Rewrite: scenario team ${seed.franchiseId} missing from ${seed.seasonKey}`);
    }
    const scenarioRoster = players.filter(
      (player) =>
        player.teamExternalId === teamExternalIdFor(seed.franchiseId, franchiseByExternalId),
    );
    const lastName = seed.characterName.split(' ').at(-1) ?? seed.characterName;
    const starRaw =
      scenarioRoster.find(
        (player) => `${player.firstName} ${player.lastName}` === seed.characterName,
      ) ??
      scenarioRoster.find((player) =>
        `${player.firstName} ${player.lastName}`.includes(lastName),
      ) ??
      [...scenarioRoster].sort(
        (left, right) =>
          numberOf(right.anchors.pointsPerGame) - numberOf(left.anchors.pointsPerGame),
      )[0];
    if (starRaw === undefined) {
      throw new Error(`Rewrite: real star ${seed.characterName} missing for ${seed.id}`);
    }
    const [starFirstName, starLastName] = canonicalPlayerName(
      starRaw.externalId,
      starRaw.firstName,
      starRaw.lastName,
    );
    const realStar = {
      playerId: `p-${starRaw.externalId}`,
      displayName: `${starFirstName} ${starLastName}`.trim(),
      ppg: round1(numberOf(starRaw.anchors.pointsPerGame)),
      rpg: round1(numberOf(starRaw.anchors.reboundsPerGame)),
      apg: round1(numberOf(starRaw.anchors.assistsPerGame)),
    };
    return {
      id: seed.id,
      seasonKey: seed.seasonKey,
      eraId,
      teamId: seed.franchiseId,
      teamName: scenarioTeam.displayName,
      city: scenarioTeam.displayName.split(' ').slice(0, -1).join(' '),
      abbreviation: scenarioTeam.abbreviation,
      colors: scenarioTeam.colors,
      conference: scenarioTeam.conference,
      characterName: seed.characterName,
      characterNote: seed.characterNote,
      coachName: seed.coachName,
      nativeSystem: seed.nativeSystem,
      coachSystemLabel: seed.coachSystemLabel,
      directiveTitle: seed.directiveTitle,
      directiveDescription: seed.directiveDescription,
      benchmarkSummary: seed.benchmarkSummary,
      realWins: scenarioTeam.realWins,
      realLosses: scenarioTeam.realLosses,
      realPlayoffWins: seed.realPlayoffWins,
      realPlayoffLosses: seed.realPlayoffLosses,
      realPlayoffPointDifferential: seed.realPlayoffPointDifferential,
      realPlayoffFinish: seed.realPlayoffFinish,
      realChampion: seed.realPlayoffFinish === 'champion',
      firstRoundBestOf: seed.firstRoundBestOf,
      seasonLeaguePace: seasonLeaguePaceOf(seasonDir, teams),
      realStar,
      fidelityMarginWins: 3,
      teams,
    };
  });

  const catalogVersion = 'rewrite-catalog-v1';
  const dataVersion = stringOf(manifest.dataVersion, 'rewrite-local');
  const content = {
    schemaVersion: 1,
    catalogVersion,
    dataVersion,
    scenarios,
  };
  return { catalog: content, scenarioCount: scenarios.length, playerCount };
}

function seasonLeaguePaceOf(
  seasonDir: string,
  teams: readonly { readonly realStats: { readonly pace?: unknown } }[],
): number {
  try {
    const rows = asArray(readJson(join(seasonDir, 'stints.json'))).map(asRecord);
    let possessions = 0;
    let minutes = 0;
    for (const row of rows) {
      possessions +=
        numberOf(row.fga) +
        0.44 * numberOf(row.fta) +
        numberOf(row.turnovers) -
        numberOf(row.offensiveRebounds);
      minutes += numberOf(row.minutes);
    }
    if (minutes <= 0 || possessions <= 0) throw new Error('empty stint totals');
    return round1((240 * possessions) / minutes);
  } catch {
    const total = teams.reduce((sum, team) => sum + numberOf(team.realStats.pace), 0);
    return round1(teams.length > 0 ? total / teams.length : 96);
  }
}

function teamExternalIdFor(
  franchiseId: string,
  franchiseByExternalId: ReadonlyMap<string, string>,
): string {
  for (const [externalId, mapped] of franchiseByExternalId) {
    if (mapped === franchiseId) return externalId;
  }
  throw new Error(`Rewrite: no external id for franchise ${franchiseId}`);
}

export function writeRewriteCatalog(): {
  readonly path: string;
  readonly scenarioCount: number;
  readonly playerCount: number;
  readonly contentHash: string;
  readonly bytes: number;
} {
  const { catalog, scenarioCount, playerCount } = buildRewriteCatalog();
  const path = join(PUBLIC_DATA, 'rewrite', 'catalog.json');
  writeJsonCompact(path, catalog);
  const text = JSON.stringify(catalog);
  return {
    path,
    scenarioCount,
    playerCount,
    contentHash: sha256Hex(text),
    bytes: Buffer.byteLength(text, 'utf8'),
  };
}
