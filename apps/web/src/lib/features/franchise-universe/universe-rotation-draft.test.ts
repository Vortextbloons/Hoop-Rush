import { describe, expect, test } from 'bun:test';
import type { UniversePlayer } from '@hoop-rush/data-contracts';
import { buildTestLeague } from './universe-test-league.ts';
import {
  applyDraftMinutesEdit,
  rebalanceDraftMinutes,
  toggleDraftLock,
  validateRotationDraft,
  type UniverseRotationDraft,
} from './universe-rotation-draft.ts';

function rosterOf(): UniversePlayer[] {
  const run = buildTestLeague();
  return run.players.filter((player) => player.teamId === run.userTeamId);
}

/** Starters 34/32/30/28/26 (=150), bench 24/22/20/14/10 (=90) — exactly 240. */
function baseDraft(roster: readonly UniversePlayer[]): UniverseRotationDraft {
  const targets = [34, 32, 30, 28, 26, 24, 22, 20, 14, 10];
  return {
    startingFive: roster.slice(0, 5).map((player) => player.playerId),
    minuteTargets: Object.fromEntries(roster.map((player, index) => [String(player.playerId), targets[index] ?? 0])),
    lockedIds: [],
    editedIds: [],
  };
}

const idOf = (roster: readonly UniversePlayer[], index: number): string => String(roster[index]!.playerId);
const totalOf = (draft: UniverseRotationDraft): number => Object.values(draft.minuteTargets).reduce((sum, value) => sum + value, 0);

describe('live auto-balance on manual minute edits', () => {
  test('raising a starter absorbs the difference across untouched players only', () => {
    const roster = rosterOf();
    const draft = baseDraft(roster);
    const star = idOf(roster, 0);
    const next = applyDraftMinutesEdit(draft, roster, star, 40);
    expect(next.minuteTargets[star]).toBe(40);
    expect(totalOf(next)).toBe(240);
    expect(next.editedIds).toContain(star);
    // Every untouched player gave minutes back, proportionally: the
    // 32-minute starter loses at least as much as the 10-minute bench player.
    for (let index = 1; index < roster.length; index += 1) {
      expect(next.minuteTargets[idOf(roster, index)]!).toBeLessThanOrEqual(draft.minuteTargets[idOf(roster, index)]!);
    }
    const bigLoss = draft.minuteTargets[idOf(roster, 1)]! - next.minuteTargets[idOf(roster, 1)]!;
    const smallLoss = draft.minuteTargets[idOf(roster, 9)]! - next.minuteTargets[idOf(roster, 9)]!;
    expect(bigLoss).toBeGreaterThanOrEqual(smallLoss);
  });

  test('a second edit protects the first edited player', () => {
    const roster = rosterOf();
    const first = applyDraftMinutesEdit(baseDraft(roster), roster, idOf(roster, 0), 40);
    const second = applyDraftMinutesEdit(first, roster, idOf(roster, 5), 30);
    expect(second.minuteTargets[idOf(roster, 0)]).toBe(40);
    expect(second.minuteTargets[idOf(roster, 5)]).toBe(30);
    expect(totalOf(second)).toBe(240);
    expect(second.editedIds).toEqual(expect.arrayContaining([idOf(roster, 0), idOf(roster, 5)]));
  });

  test('locked players never move during live auto-balance', () => {
    const roster = rosterOf();
    const draft: UniverseRotationDraft = { ...baseDraft(roster), lockedIds: [idOf(roster, 2)] };
    const next = applyDraftMinutesEdit(draft, roster, idOf(roster, 0), 38);
    expect(next.minuteTargets[idOf(roster, 2)]).toBe(30);
    expect(totalOf(next)).toBe(240);
  });

  test('injured players are excluded from the absorbing pool', () => {
    const roster = rosterOf();
    const injured = new Set([idOf(roster, 8)]);
    const next = applyDraftMinutesEdit(baseDraft(roster), roster, idOf(roster, 9), 0, { injuredIds: injured });
    // Bench player's 10 minutes are redistributed to healthy untouched
    // players; the injured player's target is untouched.
    expect(next.minuteTargets[idOf(roster, 8)]).toBe(14);
    expect(next.minuteTargets[idOf(roster, 9)]).toBe(0);
    expect(totalOf(next)).toBe(240);
  });

  test('pool floors and caps hold: starters keep 1 minute, nobody passes 48', () => {
    const roster = rosterOf();
    const draft = baseDraft(roster);
    // Starter index 4 sits at 26; drain the pool hard via a +20 edit on
    // player 0 while a pool starter is already at the 1-minute floor.
    const floored: UniverseRotationDraft = { ...draft, minuteTargets: { ...draft.minuteTargets, [idOf(roster, 4)]: 1 } };
    // Rebalance fixture to exactly 240 before editing: move the removed
    // 25 from starter 4 onto bench player 9 (10 -> 35, still legal).
    const fixture: UniverseRotationDraft = { ...floored, minuteTargets: { ...floored.minuteTargets, [idOf(roster, 9)]: 35 } };
    expect(totalOf(fixture)).toBe(240);
    const next = applyDraftMinutesEdit(fixture, roster, idOf(roster, 0), 48);
    expect(next.minuteTargets[idOf(roster, 4)]).toBe(1);
    for (const player of roster) {
      expect(next.minuteTargets[String(player.playerId)]!).toBeLessThanOrEqual(48);
    }
    expect(totalOf(next)).toBe(240);
  });

  test('when the untouched pool cannot absorb, the edit stands and validation reports the gap', () => {
    const roster = rosterOf();
    const poolPlayer = idOf(roster, 9);
    const lockedIds = roster.map((player) => String(player.playerId)).filter((id) => id !== poolPlayer && id !== idOf(roster, 0));
    // Exactly 240 with the sole pool player already at 46 minutes.
    const targets = [30, 28, 26, 24, 22, 20, 18, 16, 10, 46];
    const draft: UniverseRotationDraft = {
      ...baseDraft(roster),
      minuteTargets: Object.fromEntries(roster.map((player, index) => [String(player.playerId), targets[index] ?? 0])),
      lockedIds,
    };
    expect(totalOf(draft)).toBe(240);
    // Freeing 10 minutes from player 0 leaves the pool player able to
    // absorb only +2 (46 -> 48) of them.
    const next = applyDraftMinutesEdit(draft, roster, idOf(roster, 0), 20);
    expect(next.minuteTargets[idOf(roster, 0)]).toBe(20);
    expect(next.minuteTargets[poolPlayer]).toBe(48);
    const validation = validateRotationDraft(next, roster);
    expect(validation.valid).toBe(false);
    expect(validation.remainingMinutes).toBe(8);
  });

  test('promoting a zero-minute player to starter absorbs his first minute from the pool', () => {
    const roster = rosterOf();
    const base = baseDraft(roster);
    const promoted = idOf(roster, 9);
    const startingFive = roster.slice(0, 5).map((player) => player.playerId);
    startingFive[4] = roster[9]!.playerId;
    const draft: UniverseRotationDraft = {
      ...base,
      startingFive,
      minuteTargets: { ...base.minuteTargets, [promoted]: 0, [idOf(roster, 0)]: 44 },
    };
    expect(totalOf(draft)).toBe(240);
    const next = applyDraftMinutesEdit(draft, roster, promoted, 1);
    expect(next.minuteTargets[promoted]).toBe(1);
    expect(totalOf(next)).toBe(240);
  });

  test('a lock protects an untouched player across a sequence of edits', () => {
    const roster = rosterOf();
    const locked = toggleDraftLock(baseDraft(roster), idOf(roster, 3));
    let draft = applyDraftMinutesEdit(locked, roster, idOf(roster, 0), 40);
    draft = applyDraftMinutesEdit(draft, roster, idOf(roster, 1), 36);
    draft = applyDraftMinutesEdit(draft, roster, idOf(roster, 5), 18);
    expect(draft.minuteTargets[idOf(roster, 3)]).toBe(28);
    expect(totalOf(draft)).toBe(240);
  });

  test('unlocking a touched player makes him balanceable again', () => {
    const roster = rosterOf();
    let draft = applyDraftMinutesEdit(baseDraft(roster), roster, idOf(roster, 0), 40);
    draft = toggleDraftLock(draft, idOf(roster, 0));
    draft = toggleDraftLock(draft, idOf(roster, 0));
    expect(draft.editedIds).not.toContain(idOf(roster, 0));
    const next = applyDraftMinutesEdit(draft, roster, idOf(roster, 1), 37);
    // Player 0 is back in the untouched pool and absorbs part of the +5.
    expect(next.minuteTargets[idOf(roster, 0)]!).toBeLessThan(40);
    expect(totalOf(next)).toBe(240);
  });

  test('explicit Auto-balance never moves a locked player', () => {
    const roster = rosterOf();
    const locked = toggleDraftLock(baseDraft(roster), idOf(roster, 2));
    const edited = applyDraftMinutesEdit(locked, roster, idOf(roster, 0), 40);
    const balanced = rebalanceDraftMinutes(edited, roster, {});
    expect(balanced.minuteTargets[idOf(roster, 2)]).toBe(30);
    expect(totalOf(balanced)).toBe(240);
  });

  test('explicit Auto-balance rebalances from locks alone and clears the touched set', () => {
    const roster = rosterOf();
    const edited = applyDraftMinutesEdit(baseDraft(roster), roster, idOf(roster, 0), 40);
    const balanced = rebalanceDraftMinutes(edited, roster, {});
    expect(balanced.editedIds).toEqual([]);
    expect(totalOf(balanced)).toBe(240);
    expect(validateRotationDraft(balanced, roster).valid).toBe(true);
  });
});
