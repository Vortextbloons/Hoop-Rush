import type { ChallengeRun } from '@hoop-rush/data-contracts';
import {
  buildSeasonCalendarModel,
  type SeasonCalendarEntryDraft,
  type SeasonCalendarGame,
  type SeasonCalendarMonth,
} from '#lib/components/basketball/season-calendar.ts';
import {
  seasonCalendarDate,
  seasonGameDayOffsetForSlot,
} from '#lib/season-calendar-dates.js';

/** Synthetic season anchor for Challenge calendar display (2024-25). */
export const CHALLENGE_CALENDAR_SEASON_YEAR = 2024;

/**
 * Neutral-fixture view model for a Challenge bracket schedule: the bracket
 * carries no home/away, so tiles render venue-neutral. Opponents carry
 * historical season keys for identity/simulation, but display dates anchor
 * on the one synthetic season above so all 82 games form a single
 * Oct-to-Jun calendar (mirrors Cap Rush / Full Court).
 */
export interface ChallengeCalendarGame extends SeasonCalendarGame {
  readonly gameNumber: number;
  readonly monthKey: string;
}

type ChallengeEntryDraft = SeasonCalendarEntryDraft & { readonly gameNumber: number };

export interface ChallengeCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly ChallengeCalendarGame[];
  readonly playedCount: number;
  readonly nextGame: ChallengeCalendarGame | null;
  readonly latestGame: ChallengeCalendarGame | null;
}

export function buildChallengeCalendar(run: ChallengeRun): ChallengeCalendarModel {
  const opponents = new Map(
    run.bracket.opponents.map((opponent) => [opponent.opponentId, opponent]),
  );
  const byGameNumber = new Map(run.games.map((game) => [game.gameNumber, game]));
  const nextGameNumber = run.games.length >= 82 ? null : run.games.length + 1;

  const entries: ChallengeEntryDraft[] = [];
  for (let slot = 1; slot <= 82; slot += 1) {
    const entry = run.bracket.schedule[slot - 1];
    const opponent = entry === undefined ? undefined : opponents.get(entry.opponentId);
    const result = byGameNumber.get(slot) ?? null;
    entries.push({
      date: seasonCalendarDate(
        CHALLENGE_CALENDAR_SEASON_YEAR,
        seasonGameDayOffsetForSlot(slot),
      ),
      key: `challenge-${String(slot)}`,
      gameNumber: slot,
      opponentDisplayName: opponent?.displayName ?? 'Opponent',
      seasonKey: opponent?.seasonKey ?? null,
      // Bracket fixtures are venue-neutral: no home/away tint or vs/@ prefix.
      isHome: undefined,
      slotLabel: `G${String(slot)}`,
      scoreLabel:
        result === null
          ? null
          : `${String(result.home.box.points)}–${String(result.away.box.points)}`,
      result: result === null ? null : result.winner === 'home' ? 'win' : 'loss',
      isNext: slot === nextGameNumber,
      justPlayed: slot === run.games.length,
    });
  }

  const { months, games, nextGame, latestGame } = buildSeasonCalendarModel({ entries });
  return { months, games, playedCount: run.games.length, nextGame, latestGame };
}
