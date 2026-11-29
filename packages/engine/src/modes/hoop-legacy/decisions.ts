import { HOOP_LEGACY_APPROACHES } from '@hoop-rush/data-contracts';

/**
 * V1 pregame decisions are intentionally sparse. Routine fixtures simulate in
 * batches; these controlled-athlete games stop for a strategy choice roughly
 * once every ten appearances plus the season opener and finale.
 */
export const HOOP_LEGACY_PREGAME_DECISION_GAME_NUMBERS = [
  1, 11, 21, 31, 41, 51, 61, 71, 82,
] as const;

export function hoopLegacyIsMeaningfulRegularGame(controlledGameNumber: number): boolean {
  return HOOP_LEGACY_PREGAME_DECISION_GAME_NUMBERS.includes(
    controlledGameNumber as (typeof HOOP_LEGACY_PREGAME_DECISION_GAME_NUMBERS)[number],
  );
}

/**
 * A playoff series stops for the opener and every close-out opportunity
 * (games five through seven). Games two through four resolve with the saved
 * role and the same deterministic rules.
 */
export function hoopLegacyIsMeaningfulPlayoffGame(gameOrdinal: number): boolean {
  return gameOrdinal === 1 || gameOrdinal >= 5;
}

export const HOOP_LEGACY_PREGAME_APPROACH_OPTIONS = HOOP_LEGACY_APPROACHES;
