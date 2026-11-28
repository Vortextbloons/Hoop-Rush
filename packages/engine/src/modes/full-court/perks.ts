import type {
  FullCourtCampFocus,
  FullCourtFilmExploit,
  PlayerId,
  SimulationPlayer,
  SimulationRatings,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import type { FullCourtTeamGameInput } from './game.ts';

/**
 * Run-perk effects that reach the simulation. Purchases live on the draft; the
 * controller projects them onto the user's next fixture.
 */
export interface FullCourtPerkEffects {
  readonly campFocus?: FullCourtCampFocus;
  readonly sportsScience?: boolean;
  readonly homeFortress?: boolean;
  readonly insurance?: boolean;
  readonly filmExploit?: FullCourtFilmExploit;
}

export interface FullCourtPerkHealth {
  /** Multiplies between-game load and cumulative-load recovery. */
  readonly recoveryScale: number;
  /** Multiplies new load added after a game. */
  readonly workloadScale: number;
  /** Extra recovery days, used by Home Fortress at home. */
  readonly recoveryDaysBonus: number;
  /** Suppresses the next time-loss injury when a charge is available. */
  readonly injuryShield: boolean;
}

const RATING_FLOOR = 0;
const RATING_CEILING = 100;
const MAX_RECOVERY_SCALE = 1.5;
const MIN_WORKLOAD_SCALE = 0.8;
const MINUTES_TO_MATTER = 10;

function clampRating(value: number): number {
  return Math.max(RATING_FLOOR, Math.min(RATING_CEILING, Math.round(value)));
}

function clampTendency(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function adjustPlayer(
  player: SimulationPlayer,
  adjust: (ratings: SimulationRatings, tendencies: SimulationTendencies) => void,
): SimulationPlayer {
  const ratings = { ...player.ratings };
  const tendencies = { ...player.tendencies };
  adjust(ratings, tendencies);
  return { ...player, ratings, tendencies };
}

function worstShooterId(roster: readonly SimulationPlayer[]): PlayerId | null {
  let best: { id: PlayerId; rating: number; minutes: number } | null = null;
  for (const player of roster) {
    const minutes = player.anchors?.minutesPerGame ?? 0;
    if (minutes < MINUTES_TO_MATTER) continue;
    if (
      best === null ||
      player.ratings.threePoint < best.rating ||
      (player.ratings.threePoint === best.rating && minutes > best.minutes)
    ) {
      best = { id: player.playerId, rating: player.ratings.threePoint, minutes };
    }
  }
  return best?.id ?? null;
}

function withFilmExploit(
  roster: readonly SimulationPlayer[],
  exploit: FullCourtFilmExploit,
  role: 'user' | 'opponent',
): readonly SimulationPlayer[] {
  if (exploit === 'dare-shooter') {
    if (role !== 'opponent') return roster;
    const id = worstShooterId(roster);
    if (id === null) return roster;
    return roster.map((player) =>
      player.playerId === id
        ? adjustPlayer(player, (ratings) => {
            ratings.threePoint = clampRating(ratings.threePoint - 6);
          })
        : player,
    );
  }
  if (exploit === 'ice-pick-and-roll') {
    if (role !== 'opponent') return roster;
    return roster.map((player) =>
      player.tendencies.usageRate >= 18
        ? adjustPlayer(player, (_ratings, tendencies) => {
            tendencies.turnoverRate = clampTendency(tendencies.turnoverRate + 3);
          })
        : player,
    );
  }
  if (role !== 'user') return roster;
  return roster.map((player) =>
    adjustPlayer(player, (ratings) => {
      ratings.offensiveRebound = clampRating(ratings.offensiveRebound + 5);
      ratings.perimeterDefense = clampRating(ratings.perimeterDefense - 2);
    }),
  );
}

/**
 * Applies camp, film, and home-court modifiers to a roster. Ratings and
 * tendencies stay inside their schema bounds; absent perks return the input.
 */
export function withFullCourtPerkTeamEffects(
  team: FullCourtTeamGameInput,
  effects: FullCourtPerkEffects | undefined,
  role: 'user' | 'opponent',
): FullCourtTeamGameInput {
  if (effects === undefined) return team;
  let roster = team.roster;
  if (role === 'user') {
    if (effects.campFocus === 'fundamentals') {
      roster = roster.map((player) =>
        adjustPlayer(player, (_ratings, tendencies) => {
          tendencies.turnoverRate = clampTendency(tendencies.turnoverRate * 0.92);
        }),
      );
    } else if (effects.campFocus === 'chemistry') {
      roster = roster.map((player) =>
        adjustPlayer(player, (ratings, tendencies) => {
          ratings.passing = clampRating(ratings.passing + 2);
          tendencies.passRate = clampTendency(tendencies.passRate * 1.05);
        }),
      );
    }
    if (effects.filmExploit !== undefined) {
      roster = withFilmExploit(roster, effects.filmExploit, 'user');
    }
  } else {
    if (effects.homeFortress === true) {
      roster = roster.map((player) =>
        player.anchors !== undefined && player.anchors.minutesPerGame < MINUTES_TO_MATTER
          ? player
          : adjustPlayer(player, (ratings, tendencies) => {
              ratings.freeThrow = clampRating(ratings.freeThrow - 3);
              tendencies.turnoverRate = clampTendency(tendencies.turnoverRate + 3);
            }),
      );
    }
    if (effects.filmExploit !== undefined) {
      roster = withFilmExploit(roster, effects.filmExploit, 'opponent');
    }
  }
  return roster === team.roster ? team : { ...team, roster };
}

/** Only the user side receives health perks. */
export function fullCourtPerkHealth(
  effects: FullCourtPerkEffects | undefined,
  role: 'user' | 'opponent',
  atHome: boolean,
): FullCourtPerkHealth | undefined {
  if (effects === undefined || role !== 'user') return undefined;
  let recoveryScale = effects.sportsScience === true ? 1.25 : 1;
  let workloadScale = effects.sportsScience === true ? 0.9 : 1;
  if (effects.campFocus === 'conditioning') {
    recoveryScale *= 1.25;
    workloadScale *= 0.9;
  }
  const injuryShield = effects.insurance === true;
  if (
    recoveryScale === 1 &&
    workloadScale === 1 &&
    !injuryShield &&
    (!effects.homeFortress || !atHome)
  ) {
    return undefined;
  }
  return {
    recoveryScale: Math.min(MAX_RECOVERY_SCALE, recoveryScale),
    workloadScale: Math.max(MIN_WORKLOAD_SCALE, workloadScale),
    recoveryDaysBonus: effects.homeFortress === true && atHome ? 1 : 0,
    injuryShield,
  };
}

const INSURANCE_REFRESH_GAMES = 20;
const INSURANCE_REFRESH_PLAYOFF_GAMES = 6;
const FILM_REFRESH_GAMES = 10;

export function fullCourtInsuranceAvailable(usedSlot: number | undefined, slot: number): boolean {
  return usedSlot === undefined || slot - usedSlot >= INSURANCE_REFRESH_GAMES;
}

export function fullCourtInsuranceAvailablePlayoffs(
  usedGame: number | undefined,
  playoffGameIndex: number,
): boolean {
  return usedGame === undefined || playoffGameIndex - usedGame >= INSURANCE_REFRESH_PLAYOFF_GAMES;
}

export function fullCourtFilmAvailable(usedSlot: number | undefined, slot: number): boolean {
  return usedSlot === undefined || slot - usedSlot >= FILM_REFRESH_GAMES;
}

export function fullCourtFilmAvailablePlayoffs(
  usedSeriesIds: readonly string[] | undefined,
  seriesId: string,
): boolean {
  return usedSeriesIds?.includes(seriesId) !== true;
}
