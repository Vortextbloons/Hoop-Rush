import { describe, expect, test } from 'bun:test';
import {
  EXTENDED_RATING_KEYS,
  EXTENDED_RATING_SOURCE,
  HISTORICAL_SPLIT_SCENARIOS,
  historicalSplitsArtifactSchema,
  type ExtendedRatingKey,
  type HistoricalSplitsArtifact,
  type HistoricalSplitsScenarioModel,
} from '@hoop-rush/data-contracts';
import { estimateAttributes } from '../ratings/statistical-attributes.ts';
import type { DerivationInput } from '../ratings/v2.ts';
import { extractHistoricalSplitFeatures, historicalSplitScenarioForSeason, predictHistoricalSplits } from './historical-splits.ts';
import { maskHistoricalStats, trainHistoricalSplits } from './train-historical-splits.ts';
import { fnv1a32 } from './math.ts';

const era = { pace: 100, league3PARate: 0.39, league2pPct: 0.53, leaguePpg: 105 };

const modernStats = {
  gamesPlayed: 72,
  minutes: 2400,
  points: 1400,
  rebounds: 650,
  offensiveRebounds: 180,
  defensiveRebounds: 470,
  assists: 260,
  steals: 80,
  blocks: 120,
  turnovers: 170,
  fouls: 190,
  fgm: 520,
  fga: 1050,
  tpm: 90,
  tpa: 260,
  ftm: 270,
  fta: 330,
  potentialAssists: 520,
  secondaryAssists: 55,
  passes: 2600,
  passingMinutes: 2400,
  drives: 420,
  drivesMinutes: 2400,
  hustleMinutes: 2400,
  deflections: 130,
  contestedShots3pt: 180,
  boxOuts: 120,
  trackedDefensiveRebounds: 300,
  defRebChances: 520,
  avgSpeed: 4.4,
};

const minimal1960sStats = {
  gamesPlayed: 75,
  minutes: 2800,
  points: 1500,
  rebounds: 1100,
  assists: 350,
  fouls: 220,
  fgm: 560,
  fga: 1250,
  ftm: 380,
  fta: 480,
};

function inputWith(stats: Record<string, unknown>): DerivationInput {
  return { season: '2024-25', position: 'C', heightInches: 84, weightLbs: 255, age: 27, stats, era };
}

function artifactWith(overrides: Partial<Record<ExtendedRatingKey, Partial<HistoricalSplitsScenarioModel>>>): HistoricalSplitsArtifact {
  const targets: HistoricalSplitsArtifact['targets'] = {} as HistoricalSplitsArtifact['targets'];
  for (const key of EXTENDED_RATING_KEYS) {
    const scenarios = {} as HistoricalSplitsArtifact['targets'][ExtendedRatingKey]['scenarios'];
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      scenarios[scenario] = { intercept: 0, coefficients: {}, enabled: false, confidenceWeight: 0, maxDelta: 16, ...overrides[key] };
    }
    targets[key] = { sourceCore: EXTENDED_RATING_SOURCE[key], scenarios };
  }
  const parsed = historicalSplitsArtifactSchema.safeParse({
    artifactVersion: 'historical-splits-v2',
    schemaVersion: 1,
    fitCohort: {
      seasons: ['2020-21'],
      holdoutSeasons: ['2024-25'],
      holdoutFold: { modulus: 5, fold: 0, description: 'test fold' },
      maskScenarios: [...HISTORICAL_SPLIT_SCENARIOS],
      description: 'test artifact',
    },
    featureNames: ['core_block'],
    normalization: { core_block: { mean: 50, std: 20 } },
    regularization: { lambda: 40 },
    targets,
    generatedBy: 'historical-splits.test',
  });
  if (!parsed.success) throw new Error(`test artifact invalid: ${parsed.error.message}`);
  return parsed.data;
}

describe('extractHistoricalSplitFeatures', () => {
  test('flags fields a 1960s box score never recorded and fills priors', () => {
    const core = { block: 90 } as never;
    const features = extractHistoricalSplitFeatures(minimal1960sStats, core, {
      position: 'C',
      heightInches: 82,
      weightLbs: 240,
      age: 29,
      era,
    });
    expect(features.hasSteals).toBe(0);
    expect(features.hasBlocks).toBe(0);
    expect(features.hasTurnovers).toBe(0);
    expect(features.hasThree).toBe(0);
    expect(features.hasRebSplit).toBe(0);
    expect(features.core_block).toBe(90);
    expect(Number.isFinite(features.stlPer100)).toBe(true);
    expect(features.drebPer100 ?? 0).toBeGreaterThan(features.orebPer100 ?? 0);
  });
});

describe('maskHistoricalStats', () => {
  test('minimal mask removes traditional advanced fields, box mask keeps them', () => {
    const minimal = maskHistoricalStats(modernStats, 'pre-1974');
    expect(minimal.steals).toBeUndefined();
    expect(minimal.blocks).toBeUndefined();
    expect(minimal.potentialAssists).toBeUndefined();
    expect(minimal.points).toBe(modernStats.points);
    const box = maskHistoricalStats(modernStats, '1980-1996');
    expect(box.steals).toBe(modernStats.steals);
    expect(box.potentialAssists).toBeUndefined();
    const zoneEra = maskHistoricalStats({ ...modernStats, shotZones: { insideFgm: 1 } }, '1997-2013');
    expect(zoneEra.shotZones).toBeDefined();
    expect(zoneEra.potentialAssists).toBeUndefined();
  });
});

describe('historical splits artifact', () => {
  test('schema requires a target for every extended key', () => {
    const artifact = artifactWith({});
    const broken = { ...artifact, targets: { ...artifact.targets } };
    delete (broken.targets as Record<string, unknown>).rimProtection;
    expect(historicalSplitsArtifactSchema.safeParse(broken).success).toBe(false);
  });

  test('predictor clamps deltas and honors confidence weight', () => {
    const artifact = artifactWith({ rimProtection: { enabled: true, intercept: 40, confidenceWeight: 0.7, maxDelta: 16 } });
    const predictions = predictHistoricalSplits(artifact, { core_block: 90 }, '1997-2013');
    expect(predictions.rimProtection?.delta).toBe(16);
    expect(predictions.rimProtection?.weight).toBe(0.7);
    expect(predictions.courtVision).toBeUndefined();
  });

  test('season maps to the evidence scenario that was actually recorded', () => {
    expect(historicalSplitScenarioForSeason('1965-66')).toBe('pre-1974');
    expect(historicalSplitScenarioForSeason('1975-76')).toBe('1974-1977');
    expect(historicalSplitScenarioForSeason('1978-79')).toBe('1978-1979');
    expect(historicalSplitScenarioForSeason('1990-91')).toBe('1980-1996');
    expect(historicalSplitScenarioForSeason('2005-06')).toBe('1997-2013');
    expect(historicalSplitScenarioForSeason(null)).toBe('1997-2013');
  });
});

describe('estimateAttributes hybrid layers', () => {
  test('tracking evidence produces derived court vision from potential assists per possession', () => {
    const estimates = estimateAttributes(inputWith(modernStats), undefined, null);
    expect(estimates.courtVision.kind).toBe('derived');
    expect(estimates.courtVision.notesCode).toBe('historical-splits-evidence-v1');
    expect(estimates.boxOut.kind).toBe('derived');
    expect(estimates.rimProtection.notesCode).toBe('statistical-prior-v1');
  });

  test('nested shot zones are flattened so post scoring can use zone evidence', () => {
    const stats = { ...modernStats, shotZones: { insideFgm: 200, insideFga: 300, closeFgm: 120, closeFga: 240, midFgm: 90, midFga: 220 } };
    delete (stats as Record<string, unknown>).deflections;
    const estimates = estimateAttributes(inputWith(stats), undefined, null);
    expect(estimates.postScoring.kind).toBe('derived');
    expect(estimates.postScoring.notesCode).toBe('historical-splits-evidence-v1');
  });

  test('inconsistent shot zones are rejected instead of leaking into evidence', () => {
    const stats = { ...modernStats, shotZones: { insideFgm: 60, insideFga: 100, closeFgm: 40, closeFga: 100, midFgm: 30, midFga: 100 } };
    const estimates = estimateAttributes(inputWith(stats), undefined, null);
    expect(estimates.postScoring.kind).toBe('estimated');
    expect(estimates.postScoring.notesCode).toBe('statistical-prior-v1');
  });

  test('without tracking or model, minimal-era splits keep incumbent estimated formulas', () => {
    const estimates = estimateAttributes(inputWith(minimal1960sStats), undefined, null);
    expect(estimates.rimProtection.kind).toBe('estimated');
    expect(estimates.rimProtection.notesCode).toBe('statistical-prior-v1');
    expect(estimates.courtVision.kind).toBe('estimated');
  });

  test('model prediction shrinks toward the core and is marked reconstructed', () => {
    const artifact = artifactWith({ rimProtection: { enabled: true, intercept: 10, confidenceWeight: 0.7 } });
    const stats = { ...modernStats };
    delete (stats as Record<string, unknown>).defFgPct;
    delete (stats as Record<string, unknown>).defRimFga;
    const estimates = estimateAttributes(inputWith(stats), undefined, artifact);
    const core = estimates.interiorDefense.value;
    expect(estimates.rimProtection.kind).toBe('reconstructed');
    expect(estimates.rimProtection.notesCode).toBe('historical-splits-model-v2');
    // weight 0.7 * sampleFactor 1 * kindFactor for an estimated core (0.8) = 0.56
    expect(estimates.rimProtection.value).toBeCloseTo(core + 10 * 0.56, 5);
  });

  test('explicit scenario override selects that scenario model, not the season-label model', () => {
    const artifact = artifactWith({ rimProtection: { enabled: true, intercept: 0, confidenceWeight: 0.7 } });
    artifact.targets.rimProtection.scenarios['pre-1974'] = {
      intercept: 20,
      coefficients: {},
      enabled: true,
      confidenceWeight: 0.7,
      maxDelta: 30,
    };
    artifact.targets.rimProtection.scenarios['1997-2013'] = {
      intercept: -20,
      coefficients: {},
      enabled: true,
      confidenceWeight: 0.7,
      maxDelta: 30,
    };
    const asPre1974 = estimateAttributes(inputWith(modernStats), undefined, artifact, 'pre-1974');
    const asModern = estimateAttributes(inputWith(modernStats), undefined, artifact, '1997-2013');
    const core = asPre1974.interiorDefense.value;
    // weight 0.7 * sampleFactor 1 * kindFactor 0.8 (estimated core) = 0.56
    expect(asPre1974.rimProtection.value).toBeCloseTo(core + 20 * 0.56, 5);
    expect(asModern.rimProtection.value).toBeCloseTo(core - 20 * 0.56, 5);
  });

  test('without override, missing defensive stats auto-select the pre-1974 model', () => {
    const artifact = artifactWith({ rimProtection: { enabled: true, intercept: 0, confidenceWeight: 0.7 } });
    artifact.targets.rimProtection.scenarios['pre-1974'] = {
      intercept: 20,
      coefficients: {},
      enabled: true,
      confidenceWeight: 0.7,
      maxDelta: 30,
    };
    for (const scenario of HISTORICAL_SPLIT_SCENARIOS) {
      if (scenario !== 'pre-1974') artifact.targets.rimProtection.scenarios[scenario].enabled = false;
    }
    const stats = { ...modernStats };
    delete (stats as Record<string, unknown>).steals;
    delete (stats as Record<string, unknown>).blocks;
    const estimates = estimateAttributes(inputWith(stats), undefined, artifact);
    expect(estimates.rimProtection.kind).toBe('reconstructed');
    expect(estimates.rimProtection.value).toBeCloseTo(estimates.interiorDefense.value + 20 * 0.56, 5);
  });

  test('tracking evidence wins over an enabled model prediction', () => {
    const artifact = artifactWith({ courtVision: { enabled: true, intercept: 12, confidenceWeight: 0.7 } });
    const estimates = estimateAttributes(inputWith(modernStats), undefined, artifact);
    expect(estimates.courtVision.kind).toBe('derived');
    expect(estimates.courtVision.notesCode).toBe('historical-splits-evidence-v1');
  });
});

describe('trainHistoricalSplits holdout semantics', () => {
  const zoneStats = {
    ...modernStats,
    shotZones: { insideFgm: 200, insideFga: 300, closeFgm: 120, closeFga: 240, midFgm: 90, midFga: 220 },
  };

  test('holdout seasons never train, fold players never train, evidence overrides are not scored', () => {
    let foldId = '';
    const trainIds: string[] = [];
    for (let i = 0; i < 1000 && (foldId === '' || trainIds.length < 160); i += 1) {
      const candidate = `trainer-player-${i}`;
      if (fnv1a32(candidate) % 5 === 0) {
        if (foldId === '') foldId = candidate;
      } else {
        trainIds.push(candidate);
      }
    }
    expect(foldId).not.toBe('');
    expect(trainIds.length).toBe(160);
    const rowFor = (playerId: string, season: string) => ({
      playerId,
      season,
      position: 'C',
      heightInches: 84,
      weightLbs: 255,
      age: 27,
      era,
      stats: zoneStats,
    });
    const firstTrainId = trainIds[0] ?? 'trainer-player-0';
    const { artifact, report } = trainHistoricalSplits(
      [
        ...trainIds.map((id) => rowFor(id, '2021-22')),
        rowFor(firstTrainId, '2022-23'),
        rowFor(firstTrainId, '2024-25'),
        rowFor(foldId, '2021-22'),
        rowFor(foldId, '2022-23'),
        rowFor(foldId, '2024-25'),
      ],
      { holdoutFromSeason: '2022-23' },
    );
    // Temporal separation: no holdout-season rows in training, for any player.
    expect(artifact.fitCohort.seasons).toEqual(['2021-22']);
    expect(artifact.fitCohort.holdoutSeasons).toEqual(['2022-23', '2024-25']);
    // Genuine model predictions are scored (court vision in a box mask).
    const courtVision = report.find((entry) => entry.key === 'courtVision' && entry.scenario === '1980-1996');
    expect(courtVision?.count).toBe(2);
    // Evidence overrides are excluded: contact finishing's zone evidence
    // survives the 1997-2013 mask, so the model never genuinely predicts it.
    const contact = report.find((entry) => entry.key === 'contactFinishing' && entry.scenario === '1997-2013');
    expect(contact?.count).toBe(0);
    expect(contact?.enabled).toBe(false);
  });
});
