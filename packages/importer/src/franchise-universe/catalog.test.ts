import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { sha256File } from '../json.ts';
import {
  HOT_SEAT_HISTORICAL_SEASONS,
  buildHotSeatHistoricalCatalog,
  missingHotSeatHistoricalSources,
  writeHotSeatHistoricalCatalog,
} from './catalog.ts';

type CatalogPlayer = {
  displayName: string;
  playerId: string;
  playerVersionId: string;
  franchiseId: string;
  seasonKey: string;
  positions: { primary: string; playable: string[] };
  summaryRatings: { overallRating: number };
  draftYear: number | null;
  draftPick: number | null;
  age: number;
  isRookie: boolean;
};

type CatalogTeam = {
  teamId: string;
  displayName: string;
  abbreviation: string;
  conference: string;
  roster: CatalogPlayer[];
};

type PackagedCatalog = {
  schemaVersion: number;
  catalogVersion: string;
  dataVersion: string;
  seasons: Array<{ seasonKey: string; seasonYear: number; teams: CatalogTeam[] }>;
};

const packagedPath = join(PUBLIC_DATA, 'hot-seat', 'catalog.json');
const packaged = JSON.parse(readFileSync(packagedPath, 'utf8')) as PackagedCatalog;
const packagedManifest = JSON.parse(readFileSync(join(PUBLIC_DATA, 'manifest.json'), 'utf8')) as {
  dataVersion: string;
};

function playersOf(seasonKey: string): CatalogPlayer[] {
  const season = packaged.seasons.find((entry) => entry.seasonKey === seasonKey);
  return season?.teams.flatMap((team) => team.roster) ?? [];
}

describe('packaged Hot Seat historical catalog', () => {
  test('carries the packaged manifest dataVersion and the expected seasons', () => {
    expect(packaged.schemaVersion).toBe(1);
    expect(packaged.catalogVersion).toBe('hot-seat-historical-v1');
    expect(packaged.dataVersion).not.toBe('');
    expect(packaged.dataVersion).toBe(packagedManifest.dataVersion);
    expect(packaged.seasons.map((season) => season.seasonKey)).toEqual([
      ...HOT_SEAT_HISTORICAL_SEASONS,
    ]);
  });

  test('every season has 30 teams with unique, well-formed rosters', () => {
    let playerCount = 0;
    for (const season of packaged.seasons) {
      expect(season.seasonYear).toBe(Number(season.seasonKey.slice(0, 4)));
      expect(season.teams).toHaveLength(30);
      expect(new Set(season.teams.map((team) => team.teamId)).size).toBe(30);
      const allIds: string[] = [];
      for (const team of season.teams) {
        expect(team.displayName).not.toBe('');
        expect(team.abbreviation).not.toBe('');
        expect(['east', 'west']).toContain(team.conference);
        expect(team.roster.length).toBeGreaterThan(0);
        for (const player of team.roster) {
          allIds.push(player.playerId);
          expect(player.displayName).not.toBe('');
          expect(player.playerVersionId).not.toBe('');
          expect(player.seasonKey).toBe(season.seasonKey);
          expect(player.franchiseId).toBe(team.teamId);
          expect(player.positions.playable).toContain(player.positions.primary);
          expect(Number.isFinite(player.summaryRatings.overallRating)).toBe(true);
          expect(player.age).toBeGreaterThanOrEqual(18);
          expect(player.age).toBeLessThanOrEqual(45);
          if (player.draftPick !== null) {
            expect(player.draftPick).toBeGreaterThanOrEqual(1);
            expect(player.draftPick).toBeLessThanOrEqual(100);
          }
        }
      }
      expect(new Set(allIds).size).toBe(allIds.length);
      playerCount += allIds.length;
    }
    expect(playerCount).toBeGreaterThan(4000);
  });

  test('real starting leagues, historical names, and rookie classes are packaged', () => {
    const season2012 = packaged.seasons.find((season) => season.seasonKey === '2012-13');
    const thunder2012 = season2012?.teams.find((team) => team.teamId === 'thunder');
    expect(thunder2012?.roster.map((player) => player.displayName)).toContain('Kevin Durant');
    expect(thunder2012?.roster.map((player) => player.displayName)).toContain('Russell Westbrook');
    expect(season2012?.teams.find((team) => team.teamId === 'pelicans')?.displayName).toBe(
      'New Orleans Hornets',
    );
    expect(season2012?.teams.find((team) => team.teamId === 'hornets')?.displayName).toBe(
      'Charlotte Bobcats',
    );

    const nets2013 = packaged.seasons
      .find((season) => season.seasonKey === '2013-14')
      ?.teams.find((team) => team.teamId === 'nets');
    expect(nets2013?.roster.map((player) => player.displayName)).toContain('Kevin Garnett');
    expect(nets2013?.roster.map((player) => player.displayName)).toContain('Paul Pierce');
    const giannis = playersOf('2013-14').find(
      (player) => player.displayName === 'Giannis Antetokounmpo',
    );
    expect(giannis?.draftYear).toBe(2013);
    expect(giannis?.draftPick).toBe(15);
    expect(giannis?.isRookie).toBe(true);

    const wemby = playersOf('2023-24').find((player) => player.displayName === 'Victor Wembanyama');
    expect(wemby?.isRookie).toBe(true);
    expect(wemby?.draftYear).toBe(2023);
    expect(wemby?.draftPick).toBe(1);

    const noel = playersOf('2013-14').find((player) => player.displayName === 'Nerlens Noel');
    expect(noel?.draftYear).toBe(2013);
    expect(noel?.draftPick).toBe(6);
    const embiid = playersOf('2014-15').find((player) => player.displayName === 'Joel Embiid');
    expect(embiid?.draftYear).toBe(2014);
    expect(embiid?.draftPick).toBe(3);
    const simmons = playersOf('2016-17').find((player) => player.displayName === 'Ben Simmons');
    expect(simmons?.draftYear).toBe(2016);
    expect(simmons?.draftPick).toBe(1);
  });
});

describe('Hot Seat historical catalog source provenance', () => {
  test('missing sources are a hard error listing every required file, never a silent partial build', () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'hot-seat-catalog-sources-'));
    const options = { publicDataDir: emptyDir, nbaRoot: emptyDir };
    const missing = missingHotSeatHistoricalSources(options);
    expect(missing.length).toBeGreaterThan(0);
    expect(new Set(missing).size).toBe(missing.length);
    expect(missing).toContain(join(emptyDir, 'manifest.json'));
    expect(missing).toContain(join(emptyDir, 'draft-catalog.json'));
    expect(missing).toContain(join(emptyDir, '2012-13', 'roster.json'));
    expect(missing).toContain(join(emptyDir, '2012-13', 'teams.json'));
    expect(missing).toContain(join(emptyDir, '2011-12', 'roster.json'));
    expect(() => buildHotSeatHistoricalCatalog(options)).toThrow(
      /Hot Seat historical catalog regeneration needs every source file/,
    );
  });
});

const missingSources = missingHotSeatHistoricalSources();

describe.skipIf(missingSources.length > 0)(
  'deterministic rebuild when raw sources are available',
  () => {
    test('rebuild matches the packaged catalog byte-for-byte and hashes every source', () => {
      const built = buildHotSeatHistoricalCatalog();
      const packagedText = readFileSync(packagedPath, 'utf8');
      expect(JSON.parse(packagedText)).toEqual(built.catalog);
      expect(`${JSON.stringify(built.catalog)}\n`).toBe(packagedText);
      expect(built.seasonCount).toBe(HOT_SEAT_HISTORICAL_SEASONS.length);
      expect(built.playerCount).toBeGreaterThan(4000);

      expect(built.provenance.dataVersion).toBe(packaged.dataVersion);
      expect(built.provenance.manifestSha256).toBe(sha256File(join(PUBLIC_DATA, 'manifest.json')));
      expect(built.provenance.draftCatalogSha256).toBe(
        sha256File(join(PUBLIC_DATA, 'draft-catalog.json')),
      );
      expect(built.provenance.seasons.map((season) => season.seasonKey)).toEqual([
        ...HOT_SEAT_HISTORICAL_SEASONS,
      ]);
      expect(built.provenance.seasons[0]?.priorSeasonKey).toBe('2011-12');
      const sha256 = /^[0-9a-f]{64}$/;
      for (const season of built.provenance.seasons) {
        expect(season.rosterSha256).toMatch(sha256);
        expect(season.teamsSha256).toMatch(sha256);
        expect(season.priorRosterSha256).toMatch(sha256);
      }
      expect(built.provenance.seasons[0]?.rosterSha256).toBe(
        sha256File(join(NBA_ROOT, '2012-13', 'roster.json')),
      );
      expect(built.provenance.seasons[0]?.priorRosterSha256).toBe(
        sha256File(join(NBA_ROOT, '2011-12', 'roster.json')),
      );
    });

    test('writing is idempotent: identical bytes are not rewritten', () => {
      const outDir = mkdtempSync(join(tmpdir(), 'hot-seat-catalog-write-'));
      const outputPath = join(outDir, 'catalog.json');
      const first = writeHotSeatHistoricalCatalog({ outputPath });
      expect(first.changed).toBe(true);
      expect(readFileSync(outputPath, 'utf8')).toBe(readFileSync(packagedPath, 'utf8'));
      const second = writeHotSeatHistoricalCatalog({ outputPath });
      expect(second.changed).toBe(false);
      expect(second.contentHash).toBe(first.contentHash);
      expect(second.bytes).toBe(first.bytes);
    });
  },
);
