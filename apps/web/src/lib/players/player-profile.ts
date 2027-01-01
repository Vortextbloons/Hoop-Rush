import { initialsOf } from '#lib/branding.js';
import { formatFixed, formatPercent } from '#lib/format.js';
import {
  ACTION_LABELS,
  PROFILE_RATING_GROUPS,
  PROFILE_RATING_LABELS,
  SHOT_ZONE_KEYS,
  SHOT_ZONE_LABELS,
  type PlayerProfileInput,
  type PlayerProfileShare,
  type PlayerProfileStatGroup,
  type PlayerProfileStats,
  type PlayerProfileView,
} from './player-profile-constants.ts';
import type { PlayerProfileReference } from './player-profile-references.ts';
import {
  HABIT_RULES,
  MAX_HABITS,
  MAX_STRENGTHS,
  MAX_WEAKNESSES,
  STRENGTH_RULES,
  WEAKNESS_RULES,
  allTraitsOf,
  summaryOf,
  traitsOf,
  type TraitContext,
} from './player-profile-traits.ts';
import { archetypeOf } from './player-profile-archetypes.ts';

export {
  ACTION_LABELS,
  PROFILE_RATING_GROUPS,
  PROFILE_RATING_KEYS,
  PROFILE_RATING_LABELS,
  SHOT_ZONE_LABELS,
  ZERO_RATINGS,
  ZERO_TENDENCIES,
  type PlayerProfileInput,
  type PlayerProfileRatingGroup,
  type PlayerProfileRatingRow,
  type PlayerProfileShare,
  type PlayerProfileStatGroup,
  type PlayerProfileStatRow,
  type PlayerProfileStats,
  type PlayerProfileTrait,
  type PlayerProfileView,
  type PlayerProfileWorkload,
  type RatingKey,
  type TendencyKey,
} from './player-profile-constants.ts';
export { buildPlayerProfileReferences } from './player-profile-references.ts';
export type { PlayerProfileReference, PlayerProfileReferences, ProfileSample } from './player-profile-references.ts';
export { defaultSlotForPositions } from './player-profile-archetypes.ts';

function heightLabel(heightInches: number | null): string | null {
  if (heightInches === null) return null;
  return `${String(Math.floor(heightInches / 12))}'${String(heightInches % 12)}"`;
}

function weightLabel(weightLbs: number | null): string | null {
  return weightLbs === null ? null : `${String(weightLbs)} lbs`;
}

function positionsLabel(positions: readonly string[]): string {
  return positions.length === 0 ? '\u2014' : positions.slice(0, 2).join('/');
}

function formatStat(value: number | null, digits = 1): string {
  return value === null || !Number.isFinite(value) ? '\u2014' : formatFixed(value, digits);
}

function formatStatPct(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '\u2014' : formatPercent(value);
}

function productionGroupsOf(stats: PlayerProfileStats | null | undefined): PlayerProfileStatGroup[] | null {
  if (stats === null || stats === undefined) return null;
  return [
    {
      title: 'Per game',
      rows: [
        { label: 'Minutes', value: formatStat(stats.minutes) },
        { label: 'Points', value: formatStat(stats.points) },
        { label: 'Rebounds', value: formatStat(stats.rebounds) },
        { label: 'Assists', value: formatStat(stats.assists) },
        { label: 'Steals', value: formatStat(stats.steals) },
        { label: 'Blocks', value: formatStat(stats.blocks) },
        { label: 'Turnovers', value: formatStat(stats.turnovers) },
      ],
    },
    {
      title: 'Shooting',
      rows: [
        { label: 'FG%', value: formatStatPct(stats.fgPct) },
        { label: '3P%', value: formatStatPct(stats.threePct) },
        { label: 'FT%', value: formatStatPct(stats.ftPct) },
        { label: 'eFG%', value: formatStatPct(stats.efgPct) },
        { label: 'TS%', value: formatStatPct(stats.tsPct) },
      ],
    },
    {
      title: 'Advanced',
      rows: [
        { label: 'USG%', value: stats.usageRate === null ? '\u2014' : `${formatStat(stats.usageRate)}%` },
        { label: 'PER', value: formatStat(stats.per) },
        { label: 'BPM', value: formatStat(stats.boxPlusMinus) },
        { label: 'Games', value: String(stats.gamesPlayed) },
      ],
    },
  ];
}

function normalizeShares(entries: readonly { readonly label: string; readonly weight: number }[]): PlayerProfileShare[] {
  const total = entries.reduce((sum, entry) => sum + Math.max(0, entry.weight), 0);
  if (!(total > 0)) return [];
  return entries
    .map((entry) => ({ label: entry.label, share: Math.max(0, entry.weight) / total }))
    .filter((entry) => entry.share > 0)
    .sort((left, right) => right.share - left.share);
}

/**
 * What a season actually recorded decides how much of a historical player's
 * profile is evidence versus reconstruction. Tracking-era seasons need no
 * disclosure; earlier ones get a quiet label so 41 precise-looking numbers
 * are not mistaken for 41 measurements.
 */
function evidenceLabelOf(seasonKey: string | null): string | null {
  if (seasonKey === null) return null;
  if (seasonKey < '1973-74') return 'Historical ratings · reconstructed era';
  if (seasonKey < '1979-80') return 'Historical ratings · limited recording era';
  if (seasonKey < '1996-97') return 'Historical ratings · pre-tracking era';
  if (seasonKey < '2013-14') return 'Historical ratings · shot zones only';
  return null;
}

export function buildPlayerProfile(input: PlayerProfileInput, reference: PlayerProfileReference | null): PlayerProfileView {
  const context: TraitContext = {
    ratings: input.ratings,
    tendencies: input.tendencies,
    rating: (key) => reference?.rating(key, input.ratings[key]) ?? 0,
    tendency: (key) => reference?.tendency(key, input.tendencies[key]) ?? 0,
  };

  const strengths = traitsOf(STRENGTH_RULES, context, MAX_STRENGTHS, false);
  const weaknesses = traitsOf(WEAKNESS_RULES, context, MAX_WEAKNESSES, true);
  const habits = traitsOf(HABIT_RULES, context, MAX_HABITS, false);
  const allStrengths = allTraitsOf(STRENGTH_RULES, context);
  const allWeaknesses = allTraitsOf(WEAKNESS_RULES, context);
  const shotDiet = normalizeShares(
    SHOT_ZONE_KEYS.map((key, index) => ({ label: SHOT_ZONE_LABELS[index] ?? key, weight: input.tendencies[key] })),
  );
  const actions = normalizeShares(ACTION_LABELS.map(([key, label]) => ({ label, weight: input.tendencies[key] })));

  const anchors = input.anchors ?? null;
  const workload =
    anchors === null
      ? null
      : {
          minutes: anchors.minutesPerGame,
          shotAttempts: anchors.fieldGoalAttemptsPerGame ?? null,
          usage: input.tendencies.usageRate,
          usagePercentile: context.tendency('usageRate'),
        };

  const ratingGroups = PROFILE_RATING_GROUPS.map((group) => ({
    title: group.title,
    rows: group.keys
      .map((key) => ({ label: PROFILE_RATING_LABELS[key], value: input.ratings[key], percentile: context.rating(key) }))
      .sort((left, right) => right.percentile - left.percentile),
  }));

  return {
    displayName: input.displayName,
    initials: initialsOf(input.displayName),
    franchiseLabel: input.franchiseLabel,
    seasonKey: input.seasonKey,
    positionsLabel: positionsLabel(input.positions),
    heightLabel: heightLabel(input.heightInches),
    weightLabel: weightLabel(input.weightLbs),
    overall: input.overall,
    offense: input.offense,
    defense: input.defense,
    archetype: archetypeOf(allStrengths, allWeaknesses, input.positions, input.tendencies, context, input.slot, input.heightInches),
    summary: summaryOf(strengths, weaknesses),
    evidenceLabel: evidenceLabelOf(input.seasonKey),
    strengths,
    weaknesses,
    workload,
    shotDiet: shotDiet.length > 0 ? shotDiet : null,
    actions: actions.length > 0 ? actions : null,
    habits,
    ratingGroups,
    production: productionGroupsOf(input.stats),
    postseason: input.postseason ?? null,
    cohort: reference === null ? null : { label: reference.cohortLabel, size: reference.sampleSize },
  };
}

export interface PlayerProfileTraitChip {
  readonly label: string;
  readonly tone: 'good' | 'bad';
}

export function traitChipsOf(profile: PlayerProfileView, perTone = 3): readonly PlayerProfileTraitChip[] {
  return [
    ...profile.strengths.slice(0, perTone).map((trait) => ({ label: trait.label, tone: 'good' as const })),
    ...profile.weaknesses.slice(0, perTone).map((trait) => ({ label: trait.label, tone: 'bad' as const })),
  ];
}
