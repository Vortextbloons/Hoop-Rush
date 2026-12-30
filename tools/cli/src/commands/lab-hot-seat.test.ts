import { describe, expect, test } from 'bun:test';
import { UsageError } from '../args.ts';
import { labHotSeat, labHotSeatPayloadSchema } from './lab-hot-seat.ts';

describe('lab hot seat', () => {
  test('completes a deterministic four-year smoke run with receipts and locks', () => {
    const report = labHotSeat({ seed: '7', years: '4', teams: '6' });
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const payload = labHotSeatPayloadSchema.parse(report.payload);
    expect(payload.years).toBe(4);
    expect(payload.teamCount).toBe(6);
    expect(payload.status).toBe('completed');
    expect(payload.seasonsCompleted).toBe(4);
    expect(payload.history).toHaveLength(4);
    expect(payload.header.clockYears).toBe(4);
    expect(payload.header.tradeDeadlineSlot).toBe(52);
    expect(payload.header.ownerMandate.label.length).toBeGreaterThan(0);
    expect(payload.commandCount).toBeGreaterThan(40);
    expect(payload.tradesExecuted).toBeGreaterThanOrEqual(1);
    expect(payload.draftPicksLogged).toBeGreaterThanOrEqual(8);
    expect(payload.champions).toHaveLength(4);
    const receiptLabels = payload.reportCard.receipts.map((receipt) => receipt.label);
    expect(receiptLabels).toContain('Best Draft Steal');
    expect(receiptLabels).toContain('Biggest Fleece');
    expect(['Mandate Met', 'Mandate Missed']).toContain(
      payload.reportCard.receipts[0]?.label ?? '',
    );
    expect(payload.gmLedger.some((entry) => entry.kind === 'trade')).toBe(true);
    expect(payload.gmLedger.some((entry) => entry.kind === 'draft-pick')).toBe(true);
    const text = report.details.join('\n');
    expect(text).toContain('Hot Seat');
    expect(text).toContain('Report card:');
    expect(text).toContain('Owner mandate:');
    expect(text).toContain('Receipts:');
  }, 60_000);

  test('rejects clocks outside the 4-to-5-year window and odd league sizes', () => {
    expect(() => labHotSeat({ years: '3', teams: '6' })).toThrow(UsageError);
    expect(() => labHotSeat({ years: '4', teams: '5' })).toThrow(UsageError);
    expect(() => labHotSeat({ years: '4', teams: '32' })).toThrow(UsageError);
  });
});
