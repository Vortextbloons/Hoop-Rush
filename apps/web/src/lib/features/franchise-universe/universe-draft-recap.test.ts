import { describe, expect, test } from 'bun:test';
import { buildUniverseDraftRecap } from './universe-draft-recap.ts';
import { buildTestLeague } from './universe-test-league.ts';

function ledgerPick(pickNumber: number, trueOverall: number) {
  return {
    kind: 'draft-pick',
    entryId: `entry-${String(pickNumber)}`,
    seasonKey: '2026-27',
    pickNumber,
    round: pickNumber <= 30 ? 1 : 2,
    prospectId: `prospect-${String(pickNumber)}`,
    prospectName: `Prospect ${String(pickNumber)}`,
    trueOverall,
    scoutedOverall: trueOverall,
    teamId: 'team-00',
    note: '',
  };
}

describe('buildUniverseDraftRecap verdicts', () => {
  test('slot value deltas grade into steal and reach verdicts, and the class reads as a heist', () => {
    const state = buildTestLeague();
    // Expected overalls: #30 -> 65.5, #5 -> 78, #40 -> 60.5 (engine curve).
    state.gmLedger.push(ledgerPick(30, 72) as never, ledgerPick(5, 76) as never, ledgerPick(40, 70) as never);

    const recap = buildUniverseDraftRecap(state);
    const draftClass = recap.classes[0];
    expect(draftClass?.draftYear).toBe(2027);
    const byPick = new Map(draftClass?.picks.map((pick) => [pick.pickNumber, pick]) ?? []);
    expect(byPick.get(30)?.verdict).toBe('Steal');
    expect(byPick.get(30)?.valueDelta).toBe(6.5);
    expect(byPick.get(5)?.verdict).toBe('Slight reach');
    expect(byPick.get(40)?.verdict).toBe('Steal');
    // Average delta (6.5 - 2 + 9.5) / 3 ≈ 4.7 clears the heist line.
    expect(draftClass?.classVerdict).toBe('Heist class');
  });

  test('a fair-value class carries no class verdict', () => {
    const state = buildTestLeague();
    state.gmLedger.push(ledgerPick(10, 75) as never);

    const recap = buildUniverseDraftRecap(state);
    expect(recap.classes[0]?.picks[0]?.verdict).toBe('Fair');
    expect(recap.classes[0]?.classVerdict).toBeNull();
  });
});
