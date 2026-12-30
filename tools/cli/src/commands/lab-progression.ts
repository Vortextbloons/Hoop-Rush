import {
  progressionMentorshipSchema,
  progressionSanitySummarySchema,
  seedFromString,
  seedSchema,
  type CollectionCatalog,
  type PlayerProgressionResult,
  type ProgressionMentorship,
  type ProgressionSanitySummary,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  createRng,
  progressionSummaryOf,
  shuffle,
  simulatePlayerProgression,
} from '@hoop-rush/engine';
import { parseCount, UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, type PackagedData } from './data-loader.ts';

type CollectionCard = CollectionCatalog['cards'][number];

type CohortTier = 'Rookie' | 'Prime' | 'Veteran';

interface TierConfig {
  tier: CohortTier;
  age: number;
  minOverall: number;
  maxOverall: number;
  count: number;
  minutesPresets: readonly number[];
}

const COHORT_TIERS: readonly TierConfig[] = [
  {
    tier: 'Rookie',
    age: 19,
    minOverall: 60,
    maxOverall: 73,
    count: 3,
    minutesPresets: [10, 22, 32],
  },
  {
    tier: 'Prime',
    age: 25,
    minOverall: 77,
    maxOverall: 86,
    count: 3,
    minutesPresets: [33, 35, 36],
  },
  {
    tier: 'Veteran',
    age: 33,
    minOverall: 80,
    maxOverall: 89,
    count: 3,
    minutesPresets: [24, 28, 32],
  },
];

export interface SampleProgressionPlayer {
  card: CollectionCard;
  tier: CohortTier;
  age: number;
  minutesPerGame: number;
  baselineOverall: number;
}

export interface SampleProgressionCohort {
  players: SampleProgressionPlayer[];
  catalogVersion: string;
  dataVersion: string;
}

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function overallOfCard(card: CollectionCard): number {
  return (
    card.summarySource?.overallRating ??
    progressionSummaryOf(card.detailedRatings, card.tendencies, card.positions).overall
  );
}

export function loadSampleProgressionCohort(
  data: PackagedData,
  seed: Seed,
): SampleProgressionCohort {
  const catalog = data.collectionCatalog();
  const baseCards = catalog.cards
    .filter((card) => card.family === 'Base' && card.availability === 'active')
    .map((card) => ({ card, overall: overallOfCard(card) }))
    .sort((a, b) => a.card.cardId.localeCompare(b.card.cardId));
  const selectedIds = new Set<string>();
  const selectedNames = new Set<string>();
  const players: SampleProgressionPlayer[] = [];

  for (const config of COHORT_TIERS) {
    const pool = baseCards.filter(
      ({ card, overall }) =>
        overall >= config.minOverall &&
        overall <= config.maxOverall &&
        !selectedIds.has(card.playerId) &&
        !selectedNames.has(card.displayName),
    );
    if (pool.length < config.count) {
      throw new Error(
        `lab progression: catalog has only ${String(pool.length)} eligible ${config.tier.toLowerCase()} cards for band ${String(config.minOverall)}-${String(config.maxOverall)} OVR`,
      );
    }
    const rng = createRng(`${seed}/lab-progression/cohort/${config.tier}`);
    const ordered = shuffle(pool, rng);
    const minutes = shuffle(config.minutesPresets, rng);
    let picked = 0;
    for (const entry of ordered) {
      if (picked >= config.count) break;
      if (selectedIds.has(entry.card.playerId) || selectedNames.has(entry.card.displayName)) {
        continue;
      }
      selectedIds.add(entry.card.playerId);
      selectedNames.add(entry.card.displayName);
      players.push({
        card: entry.card,
        tier: config.tier,
        age: config.age,
        minutesPerGame: minutes[picked] ?? config.minutesPresets[0] ?? 24,
        baselineOverall: entry.overall,
      });
      picked += 1;
    }
  }

  return {
    players,
    catalogVersion: catalog.catalogVersion,
    dataVersion: catalog.dataVersion,
  };
}

export function summarizeProgressionCohort(
  results: readonly PlayerProgressionResult[],
): ProgressionSanitySummary {
  const playerCount = results.length;
  if (playerCount === 0) {
    throw new Error('lab progression: cannot summarize an empty cohort');
  }
  const projectedRows = results.flatMap((result) => result.rows.slice(1));
  const playerSeasons = projectedRows.length;
  const maxOverall = Math.max(
    ...results.flatMap((result) => result.rows.map((row) => row.overall)),
  );
  const highOverallSeasons = projectedRows.filter((row) => row.overall >= 95).length;
  const highOverallShare = playerSeasons === 0 ? 0 : highOverallSeasons / playerSeasons;
  const playersReaching95 = results.filter((result) =>
    result.rows.some((row) => row.overall >= 95),
  ).length;
  const initialAverage =
    results.reduce((sum, result) => sum + (result.rows[0]?.overall ?? 0), 0) / playerCount;
  const finalAverage =
    results.reduce((sum, result) => {
      const rows = result.rows;
      return sum + (rows[rows.length - 1]?.overall ?? 0);
    }, 0) / playerCount;
  const averageOverallDrift = finalAverage - initialAverage;
  const rookieThreshold = 5;
  const rookieResults = results.filter((result) => result.startingAge <= 22);
  const rookieBreakoutCount = rookieResults.filter((result) => {
    const baseline = result.rows[0]?.overall ?? 0;
    return result.rows.slice(1, 6).some((row) => row.overall - baseline >= rookieThreshold);
  }).length;
  const rookieBreakoutRate =
    rookieResults.length === 0 ? 0 : rookieBreakoutCount / rookieResults.length;

  const flags: string[] = [];
  if (highOverallShare > 0.05) {
    flags.push(
      `OVR inflation: ${String(highOverallSeasons)}/${String(playerSeasons)} simulated player-seasons (${(highOverallShare * 100).toFixed(1)}%) finished at 95+ OVR (limit 5%)`,
    );
  }
  if (playersReaching95 / playerCount > 0.2) {
    flags.push(
      `OVR inflation: ${String(playersReaching95)}/${String(playerCount)} players reached 95+ OVR`,
    );
  }
  if (averageOverallDrift > 4) {
    flags.push(
      `league-wide OVR inflation: average OVR drifted ${averageOverallDrift >= 0 ? '+' : ''}${averageOverallDrift.toFixed(2)} across the cohort`,
    );
  }
  if (rookieResults.length > 0 && rookieBreakoutCount === 0) {
    flags.push(
      `rookies never broke out: 0/${String(rookieResults.length)} young players gained >= +${String(rookieThreshold)} OVR within 5 offseasons`,
    );
  }
  const summary: ProgressionSanitySummary = {
    ok: flags.length === 0,
    playerCount,
    playerSeasons,
    maxOverall,
    highOverallSeasons,
    highOverallShare: roundTo(highOverallShare, 4),
    playersReaching95,
    averageOverallInitial: roundTo(initialAverage, 2),
    averageOverallFinal: roundTo(finalAverage, 2),
    averageOverallDrift: roundTo(averageOverallDrift, 2),
    rookieCount: rookieResults.length,
    rookieBreakoutCount,
    rookieBreakoutRate: roundTo(rookieBreakoutRate, 4),
    rookieBreakoutThreshold: rookieThreshold,
    flags,
  };
  return progressionSanitySummarySchema.parse(summary);
}

function resolveLabSeed(raw: string | null | undefined): Seed {
  if (raw === null || raw === undefined || raw.trim() === '') {
    throw new UsageError('lab progression requires --seed <n>');
  }
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{16,64}$/.test(trimmed)) {
    return seedSchema.parse(trimmed.toLowerCase());
  }
  return seedSchema.parse(seedFromString(`lab-progression:${trimmed}`));
}

function resolveMentorship(raw: string | null | undefined): ProgressionMentorship {
  if (raw === null || raw === undefined) return 'standard';
  const parsed = progressionMentorshipSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UsageError(`--mentorship must be none, standard, or elite (got "${raw}")`);
  }
  return parsed.data;
}

function formatSigned(value: number, digits: number): string {
  const threshold = 0.5 * 10 ** -digits;
  if (Math.abs(value) < threshold) return (0).toFixed(digits);
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function formatPlayerTable(result: PlayerProgressionResult): string[] {
  const lines: string[] = [];
  const width = (value: string, size: number): string => value.padEnd(size);
  const right = (value: string, size: number): string => value.padStart(size);
  lines.push(
    `Yr${' '.repeat(2)}${right('Age', 3)}  ${right('OVR', 3)}  ${right('MPG', 4)}  ${right('AthlΔ', 6)}  ${right('ShotΔ', 6)}  ${right('IQΔ', 6)}  ${width('Role', 8)}  Top tendency shift`,
  );
  lines.push(
    `${'-'.repeat(3)}  ${'-'.repeat(3)}  ${'-'.repeat(3)}  ${'-'.repeat(4)}  ${'-'.repeat(6)}  ${'-'.repeat(6)}  ${'-'.repeat(6)}  ${'-'.repeat(8)}  ${'-'.repeat(24)}`,
  );
  for (const row of result.rows) {
    const yearLabel = `${String(row.year)}${row.retired ? '*' : ''}`;
    const topShift =
      row.topTendencyShift === null
        ? '—'
        : `${row.topTendencyShift.tendency} ${formatSigned(row.topTendencyShift.delta, 2)}`;
    lines.push(
      `${right(yearLabel, 3)}  ${right(String(row.age), 3)}  ${right(String(row.overall), 3)}  ${right(row.minutesPerGame.toFixed(1), 4)}  ${right(formatSigned(row.familyDeltas.athleticism, 1), 6)}  ${right(formatSigned(row.familyDeltas.shooting, 1), 6)}  ${right(formatSigned(row.familyDeltas.iq, 1), 6)}  ${width(row.role, 8)}  ${topShift}`,
    );
  }
  return lines;
}

export function labProgression(input: {
  seed?: string | null;
  years?: string | null;
  mentorship?: string | null;
  manifest?: string | null;
  verbose?: boolean;
}): CliReport {
  const seed = resolveLabSeed(input.seed);
  const years = parseCount(input.years ?? undefined, '--years', 10);
  if (years < 1 || years > 30) {
    throw new UsageError(`--years must be between 1 and 30 (got ${String(years)})`);
  }
  const mentorship = resolveMentorship(input.mentorship);
  const data = createPackagedData(input.manifest ?? undefined);
  const cohort = loadSampleProgressionCohort(data, seed);
  const results = cohort.players.map((entry) =>
    simulatePlayerProgression({
      seed,
      years,
      player: {
        playerId: entry.card.playerId,
        displayName: entry.card.displayName,
        positions: entry.card.positions,
        age: entry.age,
        ratings: entry.card.detailedRatings,
        tendencies: entry.card.tendencies,
        minutesPerGame: entry.minutesPerGame,
        mentorship,
        ...(entry.card.summarySource === undefined
          ? {}
          : { baselineSummary: entry.card.summarySource }),
      },
    }),
  );
  const summary = summarizeProgressionCohort(results);

  const details: string[] = [
    `seed ${seed} · ${String(years)} offseasons · mentorship ${mentorship} · catalog ${cohort.catalogVersion} (${cohort.dataVersion})`,
    `sample cohort: ${String(cohort.players.length)} real players from the packaged collection catalog (19yo rookies, 25yo primes, 33yo veterans)`,
    '',
  ];

  results.forEach((result, index) => {
    const entry = cohort.players[index];
    if (entry === undefined) return;
    const card = entry.card;
    const retirement =
      result.retirement === null
        ? `none within ${String(years)} offseasons (through age ${String(result.rows[result.rows.length - 1]?.age ?? result.startingAge)})`
        : `Year ${String(result.retirement.year)} (age ${String(result.retirement.age)}, OVR ${String(result.retirement.overall)})`;
    details.push(
      `[${String(index + 1)}/${String(results.length)}] ${card.displayName} (${card.positions.join('/')}) · ${String(entry.age)}yo ${entry.tier.toLowerCase()} · ${entry.minutesPerGame.toFixed(1)} MPG · source ${card.seasonKey} (${card.franchiseId}/${card.eraId})`,
    );
    const potential =
      input.verbose === true ? ` · potential ${result.potentialOverall.toFixed(1)} OVR` : '';
    details.push(
      `      trajectory: ${result.trajectory}${potential} · retirement: ${retirement} · peak OVR ${String(result.peakOverall)} · * marks final offseason`,
    );
    details.push(...formatPlayerTable(result).map((line) => `      ${line}`));
    details.push('');
  });

  details.push('Sanity summary');
  details.push(
    `  players ${String(summary.playerCount)} · simulated player-seasons ${String(summary.playerSeasons)} · max OVR ${String(summary.maxOverall)}`,
  );
  details.push(
    `  95+ OVR seasons ${String(summary.highOverallSeasons)}/${String(summary.playerSeasons)} (${(summary.highOverallShare * 100).toFixed(1)}%) · players reaching 95+ ${String(summary.playersReaching95)}/${String(summary.playerCount)}`,
  );
  details.push(
    `  average OVR ${summary.averageOverallInitial.toFixed(1)} -> ${summary.averageOverallFinal.toFixed(1)} (drift ${formatSigned(summary.averageOverallDrift, 1)})`,
  );
  details.push(
    `  rookie breakout (>= +${String(summary.rookieBreakoutThreshold)} OVR within 5 offseasons) ${String(summary.rookieBreakoutCount)}/${String(summary.rookieCount)} (${(summary.rookieBreakoutRate * 100).toFixed(1)}%)`,
  );
  if (summary.flags.length === 0) {
    details.push('  PASS: no league-wide OVR inflation or stalled rookie class detected');
  } else {
    for (const flag of summary.flags) details.push(`  FLAG: ${flag}`);
  }

  return makeReport(
    'lab progression',
    {
      seed,
      years,
      mentorship,
      manifest: input.manifest ?? 'default',
    },
    {
      details,
      failures: summary.flags,
      payload: {
        seed,
        years,
        mentorship,
        catalogVersion: cohort.catalogVersion,
        results,
        summary,
      },
    },
  );
}
