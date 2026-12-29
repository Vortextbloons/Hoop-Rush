import { describe, expect, it } from 'bun:test';
import { COURT_SLOT_POSITIONS, courtSlotPositions } from './player-positions.ts';

describe('court slot positions', () => {
  it('covers the five slots in PG to C order', () => {
    expect(COURT_SLOT_POSITIONS).toHaveLength(5);
    expect(COURT_SLOT_POSITIONS[0]).toEqual({ left: 50, top: 77 });
    expect(COURT_SLOT_POSITIONS[4]).toEqual({ left: 66, top: 29 });
  });

  it('returns the shared positions by default', () => {
    expect(courtSlotPositions()).toBe(COURT_SLOT_POSITIONS);
    expect(courtSlotPositions(false)).toBe(COURT_SLOT_POSITIONS);
  });

  it('mirrors left-right for the opposite-side lineup rail', () => {
    const mirrored = courtSlotPositions(true);

    expect(mirrored).toHaveLength(5);
    expect(mirrored[1]).toEqual({ left: 78, top: 55 });
    expect(mirrored[2]).toEqual({ left: 22, top: 55 });
    expect(mirrored[0]).toEqual({ left: 50, top: 77 });
    // The canonical spots stay untouched.
    expect(COURT_SLOT_POSITIONS[1]).toEqual({ left: 22, top: 55 });
  });
});
