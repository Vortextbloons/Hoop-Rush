import type {
  HotSeatGameSummary,
  HotSeatPlayer,
  HotSeatTeam,
  SimulationRatings,
} from '@hoop-rush/data-contracts';
import type { PlayerHeroTag, PlayerHeroVital } from '#lib/components/basketball/player-hero.ts';
import { clampRating, formatHeightLabel } from '#lib/components/basketball/player-hero.ts';
import {
  formatMoneyForScenario,
  optionTypeLabel,
  contractTypeLabel,
} from './hot-seat-presentation.js';
import { formatImpact } from '#lib/player-impact.js';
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
      {
        key: 'trueShooting',
        label: 'TS%',
        name: 'True shooting percentage',
        value:
          perGame.trueShootingPct === null
            ? '—'
            : `${perGameValue(perGame.trueShootingPct * 100)}%`,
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

export interface PlayerProfileImpactInput {
  readonly index: number;
  readonly offense: number;
  readonly defense: number;
  readonly games: number;
  readonly possessions: number;
  readonly sampleMet: boolean;
}

export interface PlayerProfileImpact {
  readonly value: string;
  readonly offense: string;
  readonly defense: string;
  readonly detail: string;
  readonly tone: 'positive' | 'negative' | 'neutral';
  /** Diverging-bar geometry on a ±10 track (center = 50%). */
  readonly barLeft: number;
  readonly barWidth: number;
}

/**
 * The all-in-one impact readout (EPM/LEBRON/DARKO family): points added
 * per 100 possessions versus an average rotation player, split into its
 * offensive and defensive parts.
 */
export function playerProfileImpactOf(row: PlayerProfileImpactInput): PlayerProfileImpact {
  const scaled = Math.max(-10, Math.min(10, row.index)) * 5;
  return {
    value: formatImpact(row.index),
    offense: formatImpact(row.offense),
    defense: formatImpact(row.defense),
    detail: `${String(row.games)} GP · ${row.possessions.toLocaleString()} poss${
      row.sampleMet ? '' : ' · small sample'
    }`,
    tone: row.index > 0.05 ? 'positive' : row.index < -0.05 ? 'negative' : 'neutral',
    barLeft: scaled >= 0 ? 50 : 50 + scaled,
    barWidth: Math.abs(scaled),
  };
}

export interface PlayerProfileDetailRow {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

export interface PlayerProfileScheduleChip {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly isCurrent: boolean;
}

export interface PlayerProfileContract {
  readonly salaryLabel: string;
  readonly yearsLabel: string;
  readonly rows: readonly PlayerProfileDetailRow[];
  /** Per-year salary schedule chips (empty when the deal carries no schedule). */
  readonly schedule: readonly PlayerProfileScheduleChip[];
  readonly raiseLabel: string | null;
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
  if (contract.noTradeClause === true) {
    rows.push({ key: 'no-trade', label: 'No-trade clause', value: 'Yes' });
  }
  const signedStartYear =
    contract.signedSeasonKey !== undefined ? Number(contract.signedSeasonKey.slice(0, 4)) : null;
  const schedule: PlayerProfileScheduleChip[] = (contract.salaryScheduleDollars ?? []).map(
    (dollars, index) => ({
      key: `${String(index)}-${String(dollars)}`,
      label:
        signedStartYear !== null && Number.isFinite(signedStartYear)
          ? String((signedStartYear + index) % 100).padStart(2, '0')
          : `Yr ${String(index + 1)}`,
      value: formatMoneyForScenario(dollars, scenarioId),
      isCurrent: index === 0,
    }),
  );
  return {
    salaryLabel: formatMoneyForScenario(contract.salaryDollars, scenarioId),
    yearsLabel: `${String(years)} ${years === 1 ? 'yr' : 'yrs'} remaining`,
    rows,
    schedule,
    raiseLabel:
      contract.annualRaisePercent !== undefined && contract.annualRaisePercent > 0
        ? `+${String(contract.annualRaisePercent)}%/yr raises`
        : null,
  };
}

export interface PlayerProfileRecentGame {
  readonly key: string;
  readonly game: HotSeatGameSummary;
  readonly label: string;
  readonly opponentAbbreviation: string;
  readonly won: boolean;
  readonly scoreLabel: string;
  readonly points: number;
  readonly rebounds: number;
  readonly assists: number;
  readonly minutes: number;
}

/**
 * The player's most recent recorded games (box-score lines only exist on
 * recorded user-team games), newest first — the profile's recent-form log.
 */
export function playerProfileRecentGamesOf(
  games: readonly HotSeatGameSummary[],
  teams: readonly Pick<HotSeatTeam, 'teamId' | 'abbreviation'>[],
  playerId: HotSeatPlayer['playerId'],
  limit = 5,
): PlayerProfileRecentGame[] {
  const abbreviationOf = (teamId: string): string =>
    teams.find((team) => team.teamId === teamId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
  const rows: PlayerProfileRecentGame[] = [];
  for (const game of games) {
    const line = game.boxScore?.find((entry) => entry.playerId === playerId);
    if (line === undefined) continue;
    const isHome = line.teamId === game.homeTeamId;
    const teamPoints = isHome ? game.homePoints : game.awayPoints;
    const opponentPoints = isHome ? game.awayPoints : game.homePoints;
    const overtime = game.overtimePeriods > 0 ? ` · ${game.overtimePeriods}OT` : '';
    rows.push({
      key: game.gameId,
      game,
      label:
        game.phase === 'playoff'
          ? `R${String(game.round ?? '–')} G${String(game.gameOrdinal ?? game.slot)}`
          : `G${String(game.slot)}`,
      opponentAbbreviation: abbreviationOf(isHome ? game.awayTeamId : game.homeTeamId),
      won: teamPoints > opponentPoints,
      scoreLabel: `${String(teamPoints)}–${String(opponentPoints)}${overtime}`,
      points: line.points,
      rebounds: line.rebounds,
      assists: line.assists,
      minutes: Math.round(line.seconds / 60),
    });
  }
  return rows
    .sort(
      (left, right) =>
        right.game.dayOffset - left.game.dayOffset || right.game.slot - left.game.slot,
    )
    .slice(0, limit);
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

export interface PlayerProfileDevBar {
  readonly key: string;
  readonly label: string;
  readonly seasonKey: string;
  readonly overall: number;
  readonly potential: number;
  /** Bar height as a percentage of the padded chart scale. */
  readonly heightPct: number;
  /** Potential-tick position as a percentage of the chart height. */
  readonly potentialPct: number;
  readonly isCurrent: boolean;
}

export interface PlayerProfileDevChart {
  readonly bars: readonly PlayerProfileDevBar[];
  readonly min: number;
  readonly max: number;
}

/**
 * Season-by-season trajectory chart data: overall as bars against a
 * padded min–max scale (so a few points of growth stay visible), with
 * each season's potential as a tick. Null with fewer than two seasons.
 */
export function playerProfileDevelopmentChartOf(
  development: PlayerProfileDevelopment,
): PlayerProfileDevChart | null {
  const rows = development.rows;
  if (rows.length < 2) return null;
  const values = rows.flatMap((row) => [row.overall, row.potentialOverall]);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = Math.max(2, Math.round((rawMax - rawMin) * 0.25));
  const min = Math.max(0, rawMin - pad);
  const max = Math.min(100, rawMax + pad);
  const span = Math.max(1, max - min);
  const pctOf = (value: number): number =>
    Math.round(Math.min(100, Math.max(0, ((value - min) / span) * 100)));
  return {
    min,
    max,
    bars: rows.map((row) => ({
      key: row.key,
      label: row.seasonKey.length > 5 ? row.seasonKey.slice(2) : row.seasonKey,
      seasonKey: row.seasonKey,
      overall: row.overall,
      potential: row.potentialOverall,
      heightPct: Math.max(6, pctOf(row.overall)),
      potentialPct: pctOf(row.potentialOverall),
      isCurrent: row.isCurrent,
    })),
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
