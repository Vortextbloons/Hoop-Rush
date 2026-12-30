import type {
  DraftLotteryResult,
  DraftPickObligation,
  LotteryEntry,
  PickConveyance,
  PickProtection,
} from '@hoop-rush/data-contracts';
import type { Rng } from '../sim/rng.ts';

// Flattened NBA lottery odds (percent chance of winning the #1 pick by
// pre-lottery slot): the worst three teams share 14.0% each, stepping down
// to 0.5% for slot 14. The four entries sum to 100.
export const NBA_LOTTERY_ODDS_PCT: readonly number[] = [
  14.0, 14.0, 14.0, 12.5, 10.5, 9.0, 7.5, 6.0, 4.5, 3.0, 2.0, 1.5, 1.0, 0.5,
];

export function lotteryOddsPctForSlot(preLotterySlot: number): number {
  if (!Number.isInteger(preLotterySlot) || preLotterySlot < 1 || preLotterySlot > 14) {
    throw new Error(`lotteryOddsPctForSlot: slot must be 1..14 (got ${String(preLotterySlot)})`);
  }
  const odds = NBA_LOTTERY_ODDS_PCT[preLotterySlot - 1];
  if (odds === undefined)
    throw new Error(`lotteryOddsPctForSlot: no odds for slot ${String(preLotterySlot)}`);
  return odds;
}

export function pickProtectionTriggered(protection: PickProtection, finalPick: number): boolean {
  if (protection === 'top-3') return finalPick <= 3;
  if (protection === 'lottery') return finalPick <= 14;
  return false;
}

export interface ResolveDraftLotteryInput {
  entries: readonly LotteryEntry[];
  picks?: readonly DraftPickObligation[];
  rng: Rng;
}

interface LotterySlot {
  finalPick: number;
  originalTeamId: LotteryEntry['teamId'];
  ownerTeamId: LotteryEntry['teamId'];
}

function validateEntries(entries: readonly LotteryEntry[]): void {
  if (entries.length !== 14) {
    throw new Error(`draft lottery requires exactly 14 entries (got ${String(entries.length)})`);
  }
  const slots = new Set<number>();
  const teams = new Set<string>();
  for (const entry of entries) {
    slots.add(entry.preLotterySlot);
    teams.add(entry.teamId);
  }
  if (slots.size !== 14) {
    throw new Error('draft lottery preLotterySlot values must be a permutation of 1..14');
  }
  if (teams.size !== 14) {
    throw new Error('draft lottery teamIds must be unique');
  }
}

function validateObligations(
  picks: readonly DraftPickObligation[],
  entryTeamIds: ReadonlySet<string>,
): void {
  const originals = new Set<string>();
  for (const pick of picks) {
    if (!entryTeamIds.has(pick.originalTeamId)) {
      throw new Error(
        `pick obligation ${pick.pickId}: original team ${pick.originalTeamId} is not a lottery team`,
      );
    }
    if (originals.has(pick.originalTeamId)) {
      throw new Error(`duplicate pick obligation for original team ${pick.originalTeamId}`);
    }
    originals.add(pick.originalTeamId);
    if (pick.swapCounterpartyTeamId != null) {
      if (!entryTeamIds.has(pick.swapCounterpartyTeamId)) {
        throw new Error(
          `pick obligation ${pick.pickId}: swap counterparty ${pick.swapCounterpartyTeamId} is not a lottery team`,
        );
      }
      if (pick.swapCounterpartyTeamId === pick.originalTeamId) {
        throw new Error(`pick obligation ${pick.pickId}: a team cannot swap with itself`);
      }
    }
  }
}

function weightedDraw<T>(items: readonly T[], weights: readonly number[], rng: Rng): T {
  let total = 0;
  for (const weight of weights) total += weight;
  let roll = rng.next() * total;
  for (let i = 0; i < items.length; i += 1) {
    const weight = weights[i] ?? 0;
    if (roll < weight) {
      const item = items[i];
      if (item === undefined) throw new Error('draft lottery draw: index out of range');
      return item;
    }
    roll -= weight;
  }
  const last = items[items.length - 1];
  if (last === undefined) throw new Error('draft lottery draw: empty pool');
  return last;
}

function protectionLabel(protection: PickProtection): string {
  if (protection === 'top-3') return 'Top-3';
  if (protection === 'lottery') return 'Lottery';
  return 'Unprotected';
}

/**
 * Draws the top 4 picks by sequential weighted sampling without replacement
 * from the flattened odds table, slots the remaining teams 5..14 by inverse
 * record (pre-lottery order), then resolves pick protections and swaps so
 * every conveyance is explained in the reveal notes.
 */
export function resolveDraftLottery(input: ResolveDraftLotteryInput): DraftLotteryResult {
  const { entries, rng } = input;
  const picks = input.picks ?? [];
  validateEntries(entries);
  const entryByTeam = new Map(entries.map((entry) => [entry.teamId, entry]));
  validateObligations(picks, new Set(entryByTeam.keys()));

  const bySlot = [...entries].sort((a, b) => a.preLotterySlot - b.preLotterySlot);
  const remaining = [...bySlot];
  const topFour: LotteryEntry[] = [];
  while (topFour.length < 4) {
    const weights = remaining.map((entry) => lotteryOddsPctForSlot(entry.preLotterySlot));
    const winner = weightedDraw(remaining, weights, rng);
    topFour.push(winner);
    remaining.splice(remaining.indexOf(winner), 1);
  }
  const finalOrder = [...topFour, ...remaining];

  const reveal = finalOrder.map((entry, index) => {
    const finalPick = index + 1;
    return {
      finalPick,
      preLotterySlot: entry.preLotterySlot,
      teamId: entry.teamId,
      displayName: entry.displayName,
      oddsPct: lotteryOddsPctForSlot(entry.preLotterySlot),
      movement: entry.preLotterySlot - finalPick,
    };
  });

  const slots: LotterySlot[] = finalOrder.map((entry, index) => ({
    finalPick: index + 1,
    originalTeamId: entry.teamId,
    ownerTeamId: entry.teamId,
  }));
  const slotOfOriginal = new Map(slots.map((slot) => [slot.originalTeamId, slot]));
  const holderNames = new Map<string, string>(
    picks
      .filter((pick) => pick.currentHolderDisplayName != null)
      .map((pick) => [
        pick.currentHolderTeamId,
        pick.currentHolderDisplayName ?? pick.currentHolderTeamId,
      ]),
  );
  const nameOf = (teamId: LotteryEntry['teamId']): string =>
    entryByTeam.get(teamId)?.displayName ?? holderNames.get(teamId) ?? teamId;

  const conveyances: PickConveyance[] = [];
  for (const pick of picks) {
    const slot = slotOfOriginal.get(pick.originalTeamId);
    if (slot === undefined) throw new Error(`pick obligation ${pick.pickId}: missing lottery slot`);
    const conveyed = pick.currentHolderTeamId !== pick.originalTeamId;
    if (!conveyed && pick.protection === 'unprotected') continue;
    if (pickProtectionTriggered(pick.protection, slot.finalPick)) {
      slot.ownerTeamId = pick.originalTeamId;
      conveyances.push({
        pickId: pick.pickId,
        finalPick: slot.finalPick,
        originalTeamId: pick.originalTeamId,
        holderTeamId: pick.currentHolderTeamId,
        outcome: 'protected-retained',
        note: `Pick #${String(slot.finalPick)} retained by ${nameOf(pick.originalTeamId)}; ${protectionLabel(pick.protection)} protection triggered — does not convey to ${nameOf(pick.currentHolderTeamId)} this year`,
      });
    } else {
      slot.ownerTeamId = pick.currentHolderTeamId;
      conveyances.push({
        pickId: pick.pickId,
        finalPick: slot.finalPick,
        originalTeamId: pick.originalTeamId,
        holderTeamId: pick.currentHolderTeamId,
        outcome: 'conveyed',
        note:
          pick.protection === 'unprotected'
            ? `Pick #${String(slot.finalPick)} conveys to ${nameOf(pick.currentHolderTeamId)} (unprotected)`
            : `Pick #${String(slot.finalPick)} conveys to ${nameOf(pick.currentHolderTeamId)}; protection did not trigger`,
      });
    }
  }

  for (const pick of picks) {
    if (pick.swapCounterpartyTeamId == null) continue;
    const mySlot = slotOfOriginal.get(pick.originalTeamId);
    const counterSlot = slotOfOriginal.get(pick.swapCounterpartyTeamId);
    if (mySlot === undefined || counterSlot === undefined) {
      throw new Error(`pick obligation ${pick.pickId}: missing swap slot`);
    }
    if (mySlot.ownerTeamId !== pick.currentHolderTeamId) {
      conveyances.push({
        pickId: pick.pickId,
        finalPick: mySlot.finalPick,
        originalTeamId: pick.originalTeamId,
        holderTeamId: pick.currentHolderTeamId,
        outcome: 'swap-declined',
        note: `Swap right on Pick #${String(mySlot.finalPick)} not exercised for ${nameOf(pick.currentHolderTeamId)}: the pick was retained by ${nameOf(pick.originalTeamId)}`,
      });
      continue;
    }
    if (counterSlot.ownerTeamId !== pick.swapCounterpartyTeamId) {
      conveyances.push({
        pickId: pick.pickId,
        finalPick: mySlot.finalPick,
        originalTeamId: pick.originalTeamId,
        holderTeamId: pick.currentHolderTeamId,
        outcome: 'swap-declined',
        note: `Swap declined: ${nameOf(pick.swapCounterpartyTeamId)}'s pick (#${String(counterSlot.finalPick)}) is owned by ${nameOf(counterSlot.ownerTeamId)}`,
      });
      continue;
    }
    if (counterSlot.finalPick < mySlot.finalPick) {
      counterSlot.ownerTeamId = pick.currentHolderTeamId;
      mySlot.ownerTeamId = pick.swapCounterpartyTeamId;
      conveyances.push({
        pickId: pick.pickId,
        finalPick: counterSlot.finalPick,
        originalTeamId: pick.swapCounterpartyTeamId,
        holderTeamId: pick.currentHolderTeamId,
        outcome: 'swapped',
        note: `Swap exercised: ${nameOf(pick.currentHolderTeamId)} swaps Pick #${String(mySlot.finalPick)} for Pick #${String(counterSlot.finalPick)} with ${nameOf(pick.swapCounterpartyTeamId)}`,
      });
    } else {
      conveyances.push({
        pickId: pick.pickId,
        finalPick: mySlot.finalPick,
        originalTeamId: pick.originalTeamId,
        holderTeamId: pick.currentHolderTeamId,
        outcome: 'swap-declined',
        note: `Swap declined: Pick #${String(counterSlot.finalPick)} would not improve on Pick #${String(mySlot.finalPick)} for ${nameOf(pick.currentHolderTeamId)}`,
      });
    }
  }

  return {
    reveal,
    conveyances,
    resolvedPicks: slots.map((slot) => ({
      finalPick: slot.finalPick,
      originalTeamId: slot.originalTeamId,
      ownerTeamId: slot.ownerTeamId,
    })),
  };
}
