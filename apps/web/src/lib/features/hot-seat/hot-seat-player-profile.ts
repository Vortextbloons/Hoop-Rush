import type { HotSeatPlayer, SimulationRatings } from '@hoop-rush/data-contracts';
import type { PlayerHeroTag, PlayerHeroVital } from '#lib/components/basketball/player-hero.ts';
import { clampRating, formatHeightLabel } from '#lib/components/basketball/player-hero.ts';
import {
  formatMoneyForScenario,
  optionTypeLabel,
  contractTypeLabel,
} from './hot-seat-presentation.js';
import type { PlayerPerGame } from './hot-seat-league.ts';

/**
 * The one Hot Seat player-profile mapping. Every surface that shows a full
 * player profile (Roster dialog, team sheet, spotlight actions) renders
 * `HotSeatPlayerProfile`, which consumes these helpers, so tags, ratings,
 * production, contract, and outlook read identically everywhere.
 */

type RatingKey = keyof SimulationRatings;

export interface PlayerProfileRatingRow {
  readonly key: RatingKey;
  readonly label: string;
  readonly value: number;
}

export interface PlayerProfileRatingGroup {
  readonly key: string;
  readonly label: string;
  readonly average: number;
  readonly rows: readonly PlayerProfileRatingRow[];
}

const RATING_GROUPS: readonly {
  readonly key: string;
  readonly label: string;
  readonly rows: readonly (readonly [RatingKey, string])[];
}[] = [
  {
    key: 'scoring',
    label: 'Scoring',
    rows: [
      ['insideScoring', 'Inside Scoring'],
      ['closeShot', 'Close Shot'],
      ['midrange', 'Mid-Range'],
      ['threePoint', '3PT Shooting'],
      ['freeThrow', 'Free Throw'],
    ],
  },
  {
    key: 'playmaking',
    label: 'Playmaking',
    rows: [
      ['ballHandling', 'Ball Handling'],
      ['passing', 'Passing'],
      ['offensiveIq', 'Offensive IQ'],
    ],
  },
  {
    key: 'defense',
    label: 'Defense',
    rows: [
      ['perimeterDefense', 'Perimeter Defense'],
      ['steal', 'Steal'],
      ['interiorDefense', 'Interior Defense'],
      ['block', 'Block'],
      ['defensiveIq', 'Defensive IQ'],
    ],
  },
  {
    key: 'rebounding',
    label: 'Rebounding',
    rows: [
      ['offensiveRebound', 'Offensive Rebound'],
      ['defensiveRebound', 'Defensive Rebound'],
    ],
  },
  {
    key: 'athleticism',
    label: 'Athleticism',
    rows: [
      ['speed', 'Speed'],
      ['strength', 'Strength'],
      ['vertical', 'Vertical'],
    ],
  },
];

export function playerProfileRatingGroupsOf(
  player: Pick<HotSeatPlayer, 'detailedRatings'>,
): PlayerProfileRatingGroup[] {
  return RATING_GROUPS.map((group) => {
    const rows: PlayerProfileRatingRow[] = group.rows.map(([key, label]) => ({
      key,
      label,
      value: clampRating(player.detailedRatings[key]),
    }));
    const average = Math.round(
      rows.reduce((sum, row) => sum + row.value, 0) / Math.max(1, rows.length),
    );
    return { key: group.key, label: group.label, average, rows };
  });
}

export interface PlayerSpotlightAttribute {
  readonly label: string;
  readonly value: number;
}

/**
 * The player's highest-rated attributes across all rating groups — the
 * roster spotlight's "Key attributes" strip. Ties break alphabetically so
 * the list is stable for a given player.
 */
export function playerSpotlightAttributesOf(
  player: Pick<HotSeatPlayer, 'detailedRatings'>,
  limit = 6,
): PlayerSpotlightAttribute[] {
  return playerProfileRatingGroupsOf(player)
    .flatMap((group) => group.rows)
    .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label))
    .slice(0, limit)
    .map((row) => ({ label: row.label, value: row.value }));
}

export interface PlayerProfileStat {
  readonly key: string;
  readonly label: string;
  readonly name: string;
  readonly value: string;
}

export interface PlayerProfileShootingSplit {
  readonly key: string;
  readonly label: string;
  readonly name: string;
  readonly value: string;
  /** 0-100 track width; 0 when the split is unrecorded. */
  readonly barWidth: number;
}

export interface PlayerProfileProduction {
  readonly gamesPlayed: number;
  readonly starts: number;
  readonly headline: readonly PlayerProfileStat[];
  readonly secondary: readonly PlayerProfileStat[];
  readonly shooting: readonly PlayerProfileShootingSplit[];
}

function perGameValue(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : '—';
}

function shootingSplit(
  key: string,
  label: string,
  name: string,
  pct: number | null,
): PlayerProfileShootingSplit {
  if (pct === null || !Number.isFinite(pct)) {
    return { key, label, name, value: '—', barWidth: 0 };
  }
  return {
    key,
    label,
    name,
    value: `${(pct * 100).toFixed(1)}%`,
    barWidth: Math.max(0, Math.min(100, Math.round(pct * 100))),
  };
}

export function playerProfileProductionOf(
  perGame: PlayerPerGame | null,
): PlayerProfileProduction | null {
  if (perGame === null) return null;
  return {
    gamesPlayed: perGame.gamesPlayed,
    starts: perGame.starts,
    headline: [
      {
        key: 'points',
        label: 'PTS',
        name: 'Points per game',
        value: perGameValue(perGame.pointsPerGame),
      },
      {
        key: 'rebounds',
        label: 'REB',
        name: 'Rebounds per game',
        value: perGameValue(perGame.reboundsPerGame),
      },
      {
        key: 'assists',
        label: 'AST',
        name: 'Assists per game',
        value: perGameValue(perGame.assistsPerGame),
      },
    ],
    secondary: [
      {
        key: 'steals',
        label: 'STL',
        name: 'Steals per game',
        value: perGameValue(perGame.stealsPerGame),
      },
      {
        key: 'blocks',
        label: 'BLK',
        name: 'Blocks per game',
        value: perGameValue(perGame.blocksPerGame),
      },
      {
        key: 'turnovers',
        label: 'TOV',
        name: 'Turnovers per game',
        value: perGameValue(perGame.turnoversPerGame),
      },
      {
        key: 'minutes',
        label: 'MIN',
        name: 'Minutes per game',
        value: perGameValue(perGame.minutesPerGame),
      },
    ],
    shooting: [
      shootingSplit('fg', 'FG%', 'Field goal percentage', perGame.fgPct),
      shootingSplit('three', '3P%', 'Three-point percentage', perGame.tpPct),
      shootingSplit('ft', 'FT%', 'Free throw percentage', perGame.ftPct),
    ],
  };
}

export interface PlayerProfileDetailRow {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

export interface PlayerProfileContract {
  readonly salaryLabel: string;
  readonly yearsLabel: string;
  readonly rows: readonly PlayerProfileDetailRow[];
}

export function playerProfileContractOf(
  player: Pick<HotSeatPlayer, 'contract'>,
  scenarioId: string | undefined,
): PlayerProfileContract {
  const contract = player.contract;
  const years = contract.yearsRemaining;
  const rows: PlayerProfileDetailRow[] = [
    { key: 'option', label: 'Option', value: optionTypeLabel(contract.optionType) },
    { key: 'bird', label: 'Bird rights', value: contract.birdRights ? 'Yes' : 'No' },
  ];
  if (contract.rookieScale) {
    rows.push({ key: 'rookie', label: 'Rookie scale', value: 'Yes' });
  }
  if (contract.contractType !== undefined) {
    rows.push({
      key: 'type',
      label: 'Contract type',
      value: contractTypeLabel(contract.contractType),
    });
  }
  if (contract.signedSeasonKey !== undefined) {
    rows.push({ key: 'signed', label: 'Signed', value: contract.signedSeasonKey });
  }
  return {
    salaryLabel: formatMoneyForScenario(contract.salaryDollars, scenarioId),
    yearsLabel: `${String(years)} ${years === 1 ? 'yr' : 'yrs'} remaining`,
    rows,
  };
}

export interface PlayerProfileOutlook {
  readonly overall: number;
  readonly potential: number;
  readonly potentialGap: number;
  readonly peak: number;
  readonly trajectory: string;
  readonly durability: number;
  readonly stamina: number;
  readonly draftYear: number | null;
}

export function playerProfileOutlookOf(
  player: Pick<
    HotSeatPlayer,
    | 'summaryRatings'
    | 'potentialOverall'
    | 'peakOverall'
    | 'trajectory'
    | 'durability'
    | 'stamina'
    | 'draftYear'
  >,
): PlayerProfileOutlook {
  const overall = Math.round(player.summaryRatings.overallRating);
  const potential = Math.round(player.potentialOverall);
  return {
    overall,
    potential,
    potentialGap: Math.max(0, potential - overall),
    peak: Math.round(player.peakOverall),
    trajectory: player.trajectory,
    durability: Math.round(player.durability.rating),
    stamina: Math.round(player.stamina.rating),
    draftYear: player.draftYear,
  };
}

export function playerProfileTagsOf(
  player: HotSeatPlayer,
  options: {
    readonly starter?: boolean | null;
    readonly injuryGamesRemaining?: number;
    readonly injurySeverity?: 'day-to-day' | 'short-term' | 'long-term' | 'season-ending' | null;
  } = {},
): PlayerHeroTag[] {
  const tags: PlayerHeroTag[] = [];
  if (options.starter !== undefined && options.starter !== null) {
    tags.push({
      label: options.starter ? 'Starter' : 'Reserve',
      tone: options.starter ? 'lime' : 'neutral',
    });
  }
  if (player.rosterSlot === 'two-way') tags.push({ label: 'Two-Way', tone: 'neutral' });
  if (player.rosterSlot === 'ten-day') tags.push({ label: '10-Day', tone: 'neutral' });
  if (player.contract.rookieScale) tags.push({ label: 'Rookie scale', tone: 'neutral' });
  if (player.contract.birdRights) tags.push({ label: 'Bird rights', tone: 'neutral' });
  if (player.contract.optionType !== 'none') {
    tags.push({
      label: player.contract.optionType === 'team' ? 'Team option' : 'Player option',
      tone: 'neutral',
    });
  }
  const injuredGames = options.injuryGamesRemaining ?? 0;
  if (injuredGames > 0 || options.injurySeverity === 'season-ending') {
    tags.push({
      label:
        options.injurySeverity === 'season-ending'
          ? 'Season-ending'
          : `Out ${String(injuredGames)}G`,
      tone: 'red',
    });
  }
  return tags;
}

export interface PlayerProfileDevelopmentRow {
  readonly key: string;
  readonly seasonKey: string;
  readonly age: number;
  readonly overall: number;
  readonly offense: number;
  readonly defense: number;
  readonly potentialOverall: number;
  /** Overall change vs the previous season shown; null for the first row. */
  readonly overallDelta: number | null;
  readonly isCurrent: boolean;
}

export interface PlayerProfileDevelopment {
  readonly rows: readonly PlayerProfileDevelopmentRow[];
  /** Net overall change across the shown window; null with fewer than 2 rows. */
  readonly totalDelta: number | null;
  readonly firstSeasonKey: string | null;
}

/**
 * Season-by-season development timeline: recorded offseason snapshots
 * (oldest first) plus the live current-season row. Players on pre-history
 * saves have no snapshots yet, so the timeline is just the current row
 * until their first offseason under this schema.
 */
export function playerProfileDevelopmentOf(
  player: Pick<HotSeatPlayer, 'developmentHistory' | 'summaryRatings' | 'potentialOverall' | 'age'>,
  currentSeasonKey: string,
): PlayerProfileDevelopment {
  const snapshots = (player.developmentHistory ?? []).map((entry) => ({
    seasonKey: entry.seasonKey,
    age: entry.age,
    overall: Math.round(entry.overall),
    offense: Math.round(entry.offense),
    defense: Math.round(entry.defense),
    potentialOverall: Math.round(entry.potentialOverall),
    isCurrent: false,
  }));
  const current = {
    seasonKey: currentSeasonKey,
    age: player.age,
    overall: Math.round(player.summaryRatings.overallRating),
    offense: Math.round(player.summaryRatings.offenseRating),
    defense: Math.round(player.summaryRatings.defenseRating),
    potentialOverall: Math.round(player.potentialOverall),
    isCurrent: true,
  };
  const ordered = [...snapshots, current];
  const rows: PlayerProfileDevelopmentRow[] = ordered.map((row, index) => {
    const previous = index > 0 ? ordered[index - 1] : undefined;
    return {
      ...row,
      key: `${row.seasonKey}:${String(index)}`,
      overallDelta: previous === undefined ? null : row.overall - previous.overall,
    };
  });
  const first = rows[0];
  const last = rows.at(-1);
  return {
    rows,
    totalDelta:
      first !== undefined && last !== undefined && rows.length > 1
        ? last.overall - first.overall
        : null,
    firstSeasonKey: first?.seasonKey ?? null,
  };
}

export function playerProfileDeltaLabel(delta: number | null): string {
  if (delta === null) return '—';
  if (delta > 0) return `▲ +${String(delta)}`;
  if (delta < 0) return `▼ ${String(delta)}`;
  return '±0';
}

export function playerProfileVitalsOf(player: HotSeatPlayer): PlayerHeroVital[] {
  const vitals: PlayerHeroVital[] = [{ label: 'AGE', value: String(player.age) }];
  if (player.heightInches !== null) {
    vitals.push({ label: 'HT', value: formatHeightLabel(player.heightInches) });
  }
  if (player.weightLbs !== null) {
    vitals.push({ label: 'WT', value: String(player.weightLbs) });
  }
  return vitals;
}
