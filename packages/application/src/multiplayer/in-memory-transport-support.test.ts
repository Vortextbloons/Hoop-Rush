import { describe, expect, it } from 'bun:test';
import { ordinalRejectionReceipt } from './in-memory-transport-support.ts';

describe('ordinal rejection receipt', () => {
  it('uses ordinal -1 at the record revision', () => {
    const record = { snapshot: { roomId: 'room-1', revision: 5 } };
    expect(ordinalRejectionReceipt(record, 'cmd-1', 'phase')).toEqual({
      roomId: 'room-1',
      commandId: 'cmd-1',
      ordinal: -1,
      accepted: false,
      rejectionCode: 'phase',
      revision: 5,
    });
  });
});
