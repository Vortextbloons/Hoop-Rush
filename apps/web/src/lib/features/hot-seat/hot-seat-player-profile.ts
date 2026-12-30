import type { HotSeatPlayer } from '@hoop-rush/data-contracts';
import {
  formatHeightLabel,
  type PlayerHeroStat,
  type PlayerHeroTag,
  type PlayerHeroVital,
} from '#lib/components/basketball/player-hero.ts';
import { formatMoneyForScenario } from './hot-seat-presentation.js';
import type { PlayerPerGame } from './hot-seat-league.ts';

/**
 * The one Hot Seat player-profile mapping. Every surface that shows a full
 * player profile (Roster dialog, team sheet, spotlight actions) renders
 * `HotSeatPlayerProfile`, which consumes these helpers, so tags, vitals,
 * and stat tiles read identically everywhere.
 */

export function playerProfileTagsOf(
  player: HotSeatPlayer,
  options: {
    readonly starter?: boolean | null;
    readonly injuryGamesRemaining?: number;
  } = {},
): PlayerHeroTag[] {
  const tags: PlayerHeroTag[] = [];
  if (options.starter !== undefined && options.starter !== null) {
    tags.push({
      label: options.starter ? 'Starter' : 'Reserve',
      tone: options.starter ? 'lime' : 'neutral',
    });
  }
  if (player.contract.rookieScale) tags.push({ label: 'Rookie scale', tone: 'neutral' });
  if (player.contract.birdRights) tags.push({ label: 'Bird rights', tone: 'neutral' });
  if (player.contract.optionType !== 'none') {
    tags.push({
      label: player.contract.optionType === 'team' ? 'Team option' : 'Player option',
      tone: 'neutral',
    });
  }
  const injuredGames = options.injuryGamesRemaining ?? 0;
  if (injuredGames > 0) {
    tags.push({ label: `Out ${String(injuredGames)}G`, tone: 'red' });
  }
  return tags;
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

export function playerProfileStatsOf(
  player: HotSeatPlayer,
  options: {
    readonly scenarioId: string | undefined;
    readonly perGame: PlayerPerGame | null;
    /** Resolved patience value; pass null to omit the tile (non-user teams). */
    readonly patience: number | null;
  },
): PlayerHeroStat[] {
  const stats: PlayerHeroStat[] = [
    {
      label: 'SALARY',
      value: formatMoneyForScenario(player.contract.salaryDollars, options.scenarioId),
    },
    { label: 'YEARS', value: `${String(player.contract.yearsRemaining)} yr` },
    {
      label: 'PPG/RPG/APG',
      value:
        options.perGame === null
          ? '—'
          : `${options.perGame.pointsPerGame.toFixed(1)}/${options.perGame.reboundsPerGame.toFixed(1)}/${options.perGame.assistsPerGame.toFixed(1)}`,
    },
    { label: 'POTENTIAL', value: String(Math.round(player.potentialOverall)) },
    {
      label: 'OFF · DEF',
      value: `${String(Math.round(player.summaryRatings.offenseRating))} · ${String(Math.round(player.summaryRatings.defenseRating))}`,
    },
  ];
  if (options.patience !== null) {
    const patience = options.patience;
    stats.push({
      label: 'PATIENCE',
      value: String(Math.round(patience)),
      tone: patience >= 65 ? 'positive' : patience >= 45 ? 'accent' : 'negative',
    });
  }
  return stats;
}
