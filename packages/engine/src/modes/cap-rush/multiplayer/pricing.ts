import {
  CAP_RUSH_MULTIPLAYER_DISCOUNT_AT_LEAST_90,
  CAP_RUSH_MULTIPLAYER_DISCOUNT_BELOW_90,
} from '@hoop-rush/data-contracts';
import { capRushSalaryDollars } from '../salary.ts';

export function capRushMultiplayerMinimumBidDollars(
  originalOverall: number,
  seasonKey: string,
): number {
  const solo = capRushSalaryDollars(originalOverall, seasonKey);
  const percent =
    originalOverall >= 90
      ? CAP_RUSH_MULTIPLAYER_DISCOUNT_AT_LEAST_90
      : CAP_RUSH_MULTIPLAYER_DISCOUNT_BELOW_90;
  return Math.floor((solo * percent + 50) / 100);
}
