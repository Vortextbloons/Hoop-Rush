import type { UniverseGameSummary, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
import { universeScheduleForState } from '@hoop-rush/engine';
import { buildSeasonCalendarModel, type SeasonCalendarGame, type SeasonCalendarMonth } from '#lib/components/basketball/season-calendar.ts';
import { formatSeasonShortDateFromDate, seasonCalendarDateFromKey } from '#lib/season-calendar-dates.js';
import { teamIdentityOf } from './universe-presentation.ts';
import { rebuildRushPresentationFor } from './variants/rebuild-rush/rebuild-rush-presentation.js';

/**
 * One regular-season slot in the shared season-calendar shape, plus the
 * Hot Seat facts a hub inspector needs without re-deriving them.
 * `playedGame` is the completed summary, matched to the seeded fixture, or
 * `null` while the slot is unplayed. `tooltip` is a ready-made title string;
 * `detailLabel` is the visible opponent-record line the calendar renders.
 */
export interface UniverseCalendarGame extends SeasonCalendarGame {
  readonly slot: number;
  readonly dayOffset: number;
  readonly opponentTeamId: string;
  readonly playedGame: UniverseGameSummary | null;
  readonly isNextGame: boolean;
  readonly overtimePeriods: number;
  readonly tooltip: string;
}

export interface UniverseCalendarModel {
  readonly months: SeasonCalendarMonth[];
  readonly games: readonly UniverseCalendarGame[];
  readonly nextGame: UniverseCalendarGame | null;
  readonly latestGame: UniverseCalendarGame | null;
}

interface UserFixture {
  readonly gameId: string;
  readonly slot: number;
  readonly dayOffset: number;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly opponentTeamId: string;
  readonly isHome: boolean;
}

function userFixturesOf(state: UniverseState): readonly UserFixture[] {
  const schedule = universeScheduleForState(state);
  return schedule
    .filter((game) => game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)
    .map((game) => {
      const isHome = game.homeTeamId === state.userTeamId;
      return {
        gameId: game.gameId,
        slot: game.slot,
        dayOffset: game.dayOffset,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        opponentTeamId: isHome ? game.awayTeamId : game.homeTeamId,
        isHome,
      };
    })
    .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset || a.gameId.localeCompare(b.gameId));
}

// The seeded round-robin is a pure function of run seed, season year, and the
// ordered team ids, so the 82 user fixtures only need rebuilding when one of
// those changes (a season rollover changes the year). A single-entry cache
// keeps repeated renders from rebuilding every league fixture; entries are
// re-derived fresh from `state` on every call, so callers can map/select
// freely without mutating the cached fixtures.
let cachedFixtures: { readonly cacheKey: string; readonly fixtures: readonly UserFixture[] } | null = null;

function cachedUserFixturesOf(state: UniverseState): readonly UserFixture[] {
  const cacheKey = [state.runSeed, String(state.seasonYear), state.userTeamId, ...state.teams.map((team) => String(team.teamId))].join('|');
  if (cachedFixtures?.cacheKey === cacheKey) return cachedFixtures.fixtures;
  const fixtures = userFixturesOf(state);
  cachedFixtures = { cacheKey, fixtures };
  return fixtures;
}

function playedSummaryOf(
  fixture: UserFixture,
  byGameId: ReadonlyMap<string, UniverseGameSummary>,
  bySlotTeams: ReadonlyMap<string, UniverseGameSummary>,
): UniverseGameSummary | null {
  return byGameId.get(fixture.gameId) ?? bySlotTeams.get(`${String(fixture.slot)}|${fixture.homeTeamId}|${fixture.awayTeamId}`) ?? null;
}

function overtimeLabel(overtimePeriods: number): string | null {
  if (overtimePeriods <= 0) return null;
  return overtimePeriods === 1 ? 'OT' : `${String(overtimePeriods)}OT`;
}

// Commands replace the save state object rather than mutating it in place, so
// repeated hub renders of the same state can share one read-only model.
const calendarCache = new WeakMap<UniverseState, UniverseCalendarModel>();

export function buildUniverseCalendar(state: UniverseState): UniverseCalendarModel {
  const cached = calendarCache.get(state);
  if (cached !== undefined) return cached;
  const model = computeUniverseCalendar(state);
  calendarCache.set(state, model);
  return model;
}

function computeUniverseCalendar(state: UniverseState): UniverseCalendarModel {
  const fixtures = cachedUserFixturesOf(state);
  const teamById = new Map<string, FranchiseUniverseTeam>(state.teams.map((team) => [team.teamId, team]));
  const rivalryTeamId =
    state.challenge === undefined
      ? null
      : (rebuildRushPresentationFor(state.challenge.scenarioId, state.challenge.contentVersion)?.rivalry?.teamId ?? null);

  const regularSummaries = state.season.games.filter((game) => game.phase === 'regular');
  const byGameId = new Map<string, UniverseGameSummary>();
  const bySlotTeams = new Map<string, UniverseGameSummary>();
  const winsByTeam = new Map<string, number>();
  const lossesByTeam = new Map<string, number>();
  for (const summary of regularSummaries) {
    if (!byGameId.has(summary.gameId)) byGameId.set(summary.gameId, summary);
    const slotKey = `${String(summary.slot)}|${summary.homeTeamId}|${summary.awayTeamId}`;
    if (!bySlotTeams.has(slotKey)) bySlotTeams.set(slotKey, summary);
    const homeWon = summary.homePoints > summary.awayPoints;
    const winner = homeWon ? summary.homeTeamId : summary.awayTeamId;
    const loser = homeWon ? summary.awayTeamId : summary.homeTeamId;
    winsByTeam.set(winner, (winsByTeam.get(winner) ?? 0) + 1);
    lossesByTeam.set(loser, (lossesByTeam.get(loser) ?? 0) + 1);
  }

  const playedByFixture = fixtures.map((fixture) => playedSummaryOf(fixture, byGameId, bySlotTeams));
  const firstUnplayedIndex = playedByFixture.findIndex((summary) => summary === null);
  const totalGames = fixtures.length;

  const entries = fixtures.map((fixture, index) => {
    const playedGame = playedByFixture[index] ?? null;
    const opponent = teamById.get(fixture.opponentTeamId) ?? null;
    const opponentDisplayName = opponent?.displayName ?? fixture.opponentTeamId;
    const opponentAbbreviation = opponent?.abbreviation ?? fixture.opponentTeamId;
    const date = seasonCalendarDateFromKey(state.seasonKey, fixture.dayOffset);
    const dateLabel = formatSeasonShortDateFromDate(date);
    const venuePrefix = fixture.isHome ? 'vs' : '@';
    const isNextGame = index === firstUnplayedIndex;

    const userPoints = playedGame === null ? null : fixture.isHome ? playedGame.homePoints : playedGame.awayPoints;
    const opponentPoints = playedGame === null ? null : fixture.isHome ? playedGame.awayPoints : playedGame.homePoints;
    const result =
      userPoints === null || opponentPoints === null ? null : userPoints > opponentPoints ? ('win' as const) : ('loss' as const);
    const overtimePeriods = playedGame?.overtimePeriods ?? 0;
    const otLabel = overtimeLabel(overtimePeriods);
    const scoreLabel =
      userPoints === null || opponentPoints === null
        ? null
        : `${String(userPoints)}–${String(opponentPoints)}${otLabel === null ? '' : ` ${otLabel}`}`;

    const opponentWins = winsByTeam.get(fixture.opponentTeamId) ?? 0;
    const opponentLosses = lossesByTeam.get(fixture.opponentTeamId) ?? 0;
    const isRivalry = rivalryTeamId !== null && fixture.opponentTeamId === rivalryTeamId;
    const detailLabel = `${isRivalry ? '★ ' : ''}${opponentAbbreviation} ${String(opponentWins)}–${String(opponentLosses)}`;

    const gameOfSeason = `Game ${String(fixture.slot)} of ${String(totalGames)}`;
    const rivalryNote = isRivalry ? ' · Rivalry game' : '';
    const tooltip =
      playedGame !== null && userPoints !== null && opponentPoints !== null
        ? `${dateLabel} · ${venuePrefix} ${opponentDisplayName} · ${result === 'win' ? 'W' : 'L'} ${String(userPoints)}–${String(opponentPoints)}${otLabel === null ? '' : ` · ${otLabel}`} · ${gameOfSeason}${rivalryNote}`
        : `${dateLabel} · ${venuePrefix} ${opponentDisplayName} · ${gameOfSeason}${isNextGame ? ' · Next game' : ''} · ${opponentDisplayName} ${String(opponentWins)}–${String(opponentLosses)} so far${rivalryNote}`;

    return {
      date,
      key: fixture.gameId,
      slot: fixture.slot,
      dayOffset: fixture.dayOffset,
      opponentTeamId: fixture.opponentTeamId,
      playedGame,
      isNextGame,
      overtimePeriods,
      tooltip,
      opponentDisplayName,
      opponentTeam: opponent === null ? null : teamIdentityOf(opponent),
      seasonKey: state.seasonKey,
      isHome: fixture.isHome,
      slotLabel: `G${String(fixture.slot)}`,
      scoreLabel,
      result,
      isNext: isNextGame,
      detailLabel,
    };
  });

  return buildSeasonCalendarModel({
    entries,
    nextGameOf: (games) => games.find((game) => game.isNextGame) ?? null,
    latestGameOf: (games) => [...games].reverse().find((game) => game.result !== null) ?? null,
  });
}
