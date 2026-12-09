import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  contentHashSchema,
  hoopRushManifestSchema,
  modernRosterSchema,
  RATINGS_VERSION,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { NBA_ROOT, PUBLIC_DATA } from '../config.ts';
import { readJsonLoose, sha256File, writeJsonCompact } from '../json.ts';
import { writeManifestValidated } from '../shared/manifest.ts';
import {
  applyHoopLegacyThreePointCalibration,
  HOOP_LEGACY_RATINGS_VERSION,
} from './hoop-legacy-calibration.ts';
import {
  applyHoopLegacyThreePointCandidate,
  calibrateThreePointRatingForPlayer,
  HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES,
  HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION,
  type ThreePointPriorSample,
} from './hoop-legacy-three-point.ts';
import { createCareerThreePointPriorReader } from './hoop-legacy-three-point-prior.ts';
import { starterStats } from './ratings-test-support.ts';
import { threePointEvidence } from './statistical-attributes.ts';

const ERA = { pace: 99.8, league3PARate: 0.39 };

function shippedModernRoster(): ModernRoster {
  return modernRosterSchema.parse(readJsonLoose(join(PUBLIC_DATA, 'modern-roster.json')));
}

function modernStatsById(): Map<string, Record<string, unknown>> {
  const rows = readJsonLoose(join(NBA_ROOT, '2025-26', 'season-stats.json')) as unknown[];
  return new Map(
    rows.map((row) => {
      const value = row as Record<string, unknown>;
      return [String(value['playerExternalId']), value];
    }),
  );
}

function prior(makes: number, attempts: number, seasons = 2): ThreePointPriorSample {
  return { makes, attempts, seasons };
}

describe('Hoop Legacy three-point candidate', () => {
  it('falls back to the shipped rating without prior evidence', () => {
    const stats = starterStats({ tpa: 410, tpm: 160 });
    const baseline = threePointEvidence(stats, ERA);
    if (baseline === null) throw new Error('fixture must have three-point attempts');
    const shippedRating = Math.trunc(baseline.value);
    const noPrior = calibrateThreePointRatingForPlayer({
      stats,
      era: ERA,
      shippedRating,
      prior: undefined,
    });
    expect(noPrior.eligible).toBe(false);
    expect(noPrior.reason).toBe('thin-career-sample');
    expect(noPrior.rating).toBe(shippedRating);
    expect(noPrior.changed).toBe(false);

    const thinPrior = calibrateThreePointRatingForPlayer({
      stats,
      era: ERA,
      shippedRating,
      prior: prior(40, 199),
    });
    expect(thinPrior.reason).toBe('thin-career-sample');
    expect(thinPrior.rating).toBe(shippedRating);

    const thinCurrent = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 29, tpm: 12 }),
      era: ERA,
      shippedRating,
      prior: prior(40, 199),
    });
    expect(thinCurrent.reason).toBe('thin-career-sample');
    expect(thinCurrent.rating).toBe(shippedRating);
    expect(thinCurrent.thinCurrentSample).toBe(true);

    const zeroCurrent = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 0, tpm: 0 }),
      era: ERA,
      shippedRating,
      prior: prior(300, 900),
    });
    expect(zeroCurrent.reason).toBe('thin-current-sample');
    expect(zeroCurrent.rating).toBe(shippedRating);
    expect(zeroCurrent.eligible).toBe(false);
  });

  it('weights reliable career history over a thin current streak in both directions', () => {
    const coldCareerHotStart = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 21, tpm: 9 }),
      era: ERA,
      shippedRating: 65,
      prior: prior(58, 265, 3),
    });
    expect(coldCareerHotStart.eligible).toBe(true);
    expect(coldCareerHotStart.thinCurrentSample).toBe(true);
    expect(coldCareerHotStart.rawDelta).toBeLessThan(
      -HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.thinMaximumRatingDelta,
    );
    expect(coldCareerHotStart.boundedDelta).toBe(
      -HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.thinMaximumRatingDelta,
    );
    expect(coldCareerHotStart.rating).toBe(60);
    expect(coldCareerHotStart.effectivePriorAttempts).toBe(265 + 200);

    const hotCareerColdStart = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 14, tpm: 4 }),
      era: ERA,
      shippedRating: 60,
      prior: prior(1359, 3472, 14),
    });
    expect(hotCareerColdStart.eligible).toBe(true);
    expect(hotCareerColdStart.thinCurrentSample).toBe(true);
    expect(hotCareerColdStart.rawDelta).toBeGreaterThan(
      HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.thinMaximumRatingDelta,
    );
    expect(hotCareerColdStart.boundedDelta).toBe(
      HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.thinMaximumRatingDelta,
    );
    expect(hotCareerColdStart.rating).toBe(65);
    expect(hotCareerColdStart.effectivePriorAttempts).toBe(400 + 200);

    const boundaryPrior = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 29, tpm: 12 }),
      era: ERA,
      shippedRating: 60,
      prior: prior(70, 200),
    });
    expect(boundaryPrior.eligible).toBe(true);
    expect(boundaryPrior.thinCurrentSample).toBe(true);
  });

  it('never reads the target season or later seasons for the career prior', () => {
    const root = mkdtempSync(join(tmpdir(), 'hl-three-point-prior-'));
    try {
      const writeSeason = (season: string, rows: unknown[]) => {
        mkdirSync(join(root, season), { recursive: true });
        writeFileSync(join(root, season, 'season-stats.json'), JSON.stringify(rows));
      };
      writeSeason('2022-23', [{ playerExternalId: 'p1', tpa: 100, tpm: 40 }]);
      writeSeason('2023-24', [{ playerExternalId: 'p1', tpa: 200, tpm: 70 }]);
      writeSeason('2024-25', [{ playerExternalId: 'p1', tpa: 999, tpm: 999 }]);
      writeSeason('2025-26', [{ playerExternalId: 'p1', tpa: 999, tpm: 999 }]);
      const reader = createCareerThreePointPriorReader({
        season: '2024-25',
        nbaRoot: root,
        seasons: ['2022-23', '2023-24', '2024-25', '2025-26'],
      });
      expect(reader('p1')).toEqual({ attempts: 300, makes: 110, seasons: 2 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('bounds signed movement before rounding', () => {
    const hotPrior = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 500, tpm: 0 }),
      era: ERA,
      shippedRating: 60,
      prior: prior(10_000, 10_000),
    });
    expect(hotPrior.rawDelta).toBeGreaterThan(
      HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.maximumRatingDelta,
    );
    expect(hotPrior.boundedDelta).toBe(HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.maximumRatingDelta);
    expect(hotPrior.thinCurrentSample).toBe(false);
    expect(hotPrior.effectivePriorAttempts).toBe(200 + 200);
    expect(hotPrior.rating).toBe(63);
    expect(Number.isInteger(hotPrior.rating)).toBe(true);

    const coldPrior = calibrateThreePointRatingForPlayer({
      stats: starterStats({ tpa: 500, tpm: 300 }),
      era: ERA,
      shippedRating: 60,
      prior: prior(0, 5_000),
    });
    expect(coldPrior.rawDelta).toBeLessThan(
      -HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.maximumRatingDelta,
    );
    expect(coldPrior.boundedDelta).toBe(
      -HOOP_LEGACY_THREE_POINT_CANDIDATE_RULES.maximumRatingDelta,
    );
    expect(coldPrior.rating).toBe(57);
  });

  it('changes only three-point ratings and leaves artifacts at the shipped paths', () => {
    const roster = shippedModernRoster();
    const statsById = modernStatsById();
    const reader = createCareerThreePointPriorReader({ season: '2025-26' });
    const result = applyHoopLegacyThreePointCandidate(roster, {
      season: '2025-26',
      era: ERA,
      statsFor: (playerExternalId) => statsById.get(playerExternalId),
      priorFor: (playerExternalId) => reader(playerExternalId),
    });
    expect(result.report.playersChanged).toBeGreaterThan(0);
    expect(result.roster.source).toEqual(roster.source);
    const changedPlayer = result.report.players.find((player) => player.changed);
    if (changedPlayer === undefined) throw new Error('expected at least one changed player');
    const before = roster.franchises
      .flatMap((franchise) => franchise.players)
      .find((player) => player.playerId === `p-${changedPlayer.playerExternalId}`);
    const after = result.roster.franchises
      .flatMap((franchise) => franchise.players)
      .find((player) => player.playerId === `p-${changedPlayer.playerExternalId}`);
    if (before === undefined || after === undefined) throw new Error('changed player not found');

    const { threePoint: beforeThree, ...beforeOtherRatings } = before.ratings;
    const { threePoint: afterThree, ...afterOtherRatings } = after.ratings;
    expect(afterThree).not.toBe(beforeThree);
    expect(afterOtherRatings).toEqual(beforeOtherRatings);
    expect(after.tendencies).toEqual(before.tendencies);
    expect(after.contract).toEqual(before.contract);
    expect(after.positions).toEqual(before.positions);
    expect(after.heightInches).toBe(before.heightInches);
    expect(after.weightLbs).toBe(before.weightLbs);
    expect(after.age).toBe(before.age);
    expect(after.provenance.ratings.threePoint?.notesCode).toBe(
      HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION,
    );

    const directory = mkdtempSync(join(tmpdir(), 'hl-three-point-artifact-'));
    try {
      const manifest = hoopRushManifestSchema.parse(
        readJsonLoose(join(PUBLIC_DATA, 'manifest.json')),
      );
      const rosterPath = join(directory, 'modern-roster.json');
      writeJsonCompact(rosterPath, result.roster);
      const contentHash = sha256File(rosterPath);
      expect(modernRosterSchema.parse(readJsonLoose(rosterPath))).toEqual(result.roster);
      const manifestPath = join(directory, 'manifest.json');
      writeManifestValidated(manifestPath, {
        ...manifest,
        modernRoster: {
          url: 'modern-roster.json',
          contentHash: contentHashSchema.parse(contentHash),
        },
        startingRosters: manifest.startingRosters?.map((entry) =>
          entry.eraId === '2020s'
            ? {
                ...entry,
                url: 'modern-roster.json',
                contentHash: contentHashSchema.parse(contentHash),
              }
            : entry,
        ),
      });
      const reloaded = hoopRushManifestSchema.parse(
        JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown,
      );
      expect(reloaded.modernRoster?.contentHash).toBe(contentHashSchema.parse(contentHash));
      expect(reloaded.startingRosters?.find((entry) => entry.eraId === '2020s')?.contentHash).toBe(
        contentHashSchema.parse(contentHash),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('pins the calibration revision on the production roster path', () => {
    const roster = shippedModernRoster();
    const statsById = modernStatsById();
    const reader = createCareerThreePointPriorReader({ season: '2025-26' });
    const result = applyHoopLegacyThreePointCalibration(roster, {
      statsFor: (playerExternalId) => statsById.get(playerExternalId),
      priorFor: (playerExternalId) => reader(playerExternalId),
    });
    expect(result.roster.ratingsVersion).toBe(HOOP_LEGACY_RATINGS_VERSION);
    expect(result.roster.ratingsVersion.startsWith(RATINGS_VERSION)).toBe(true);
    expect(result.report.candidateVersion).toBe(HOOP_LEGACY_THREE_POINT_CANDIDATE_VERSION);
    expect(modernRosterSchema.safeParse(result.roster).success).toBe(true);
  });
});
