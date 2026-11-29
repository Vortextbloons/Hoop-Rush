import { hoopLegacyPlayoffDayOffset, hoopLegacyRegularSeasonDayOffset } from '@hoop-rush/engine';
import type {
  HoopLegacyCareer,
  HoopLegacyPregameDecision,
  HoopLegacyTeamHealthMap,
  HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyHealthView } from './hoop-legacy-view.js';

const HOOP_LEGACY_HEAVY_LOAD = 6_000;

export interface HoopLegacyControlledHealthInput {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer;
  readonly health: HoopLegacyTeamHealthMap | undefined;
  readonly stage: 'regular-season' | 'postseason' | 'complete';
  readonly nextFixture: HoopLegacyUniverse['fixtures'][number] | null;
  readonly pendingDecision: HoopLegacyPregameDecision | null;
}

function nextGameDay(input: HoopLegacyControlledHealthInput): number | null {
  const seasonNumber = input.universe.seasonNumber ?? 1;
  if (input.stage === 'postseason') {
    const decision = input.pendingDecision;
    if (decision === null || decision.round === null || decision.gameOrdinal === null) {
      return null;
    }
    return hoopLegacyPlayoffDayOffset(seasonNumber, decision.round, decision.gameOrdinal);
  }
  if (input.nextFixture !== null) {
    return hoopLegacyRegularSeasonDayOffset(seasonNumber, input.nextFixture.scheduleOrder);
  }
  return null;
}

function gamesBeforeReturn(
  input: HoopLegacyControlledHealthInput,
  franchiseId: string,
  day: number,
  returnDay: number,
): number {
  if (input.stage !== 'regular-season') return 0;
  const seasonNumber = input.universe.seasonNumber ?? 1;
  return input.universe.fixtures.filter((fixture) => {
    if (fixture.homeFranchiseId !== franchiseId && fixture.awayFranchiseId !== franchiseId) {
      return false;
    }
    const fixtureDay = hoopLegacyRegularSeasonDayOffset(seasonNumber, fixture.scheduleOrder);
    return fixtureDay >= day && fixtureDay < returnDay;
  }).length;
}

/** Reads the controlled athlete's current injury or workload state for the next game. */
export function hoopLegacyControlledHealthViewOf(
  input: HoopLegacyControlledHealthInput,
): HoopLegacyHealthView | null {
  const franchiseId = input.career.placement?.franchiseId ?? null;
  if (franchiseId === null || input.career.role === null) return null;
  const row = input.health?.[franchiseId]?.players[input.career.controlledPlayerId];
  if (row === undefined) return null;
  const day = nextGameDay(input) ?? input.health?.[franchiseId]?.throughDay ?? 0;
  const returnDay = row.availableFromDay;
  if (returnDay !== null && returnDay > day) {
    const games = gamesBeforeReturn(input, franchiseId, day, returnDay);
    return {
      tone: 'unavailable',
      label: games > 0 ? `Out · ${String(games)} ${games === 1 ? 'game' : 'games'}` : 'Out',
      detail:
        games > 0
          ? `Expected back after ${String(games)} more ${games === 1 ? 'game' : 'games'}.`
          : 'The medical staff has not cleared a return yet.',
    };
  }
  if (returnDay !== null && returnDay <= day) {
    return {
      tone: 'available',
      label: 'Cleared to play',
      detail: 'The injury has healed and the athlete is available for this game.',
    };
  }
  const load = Math.round((row.loadBasisPoints / 100) * 10) / 10;
  if (row.loadBasisPoints >= HOOP_LEGACY_HEAVY_LOAD) {
    return {
      tone: 'fatigued',
      label: 'Heavy workload',
      detail: `Recent workload is ${String(load)}%. Minutes may be managed.`,
    };
  }
  return {
    tone: 'available',
    label: 'Available',
    detail: `Recent workload is ${String(load)}%.`,
  };
}
