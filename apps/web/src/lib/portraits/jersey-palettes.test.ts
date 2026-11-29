import { describe, expect, it } from 'bun:test';
import { JERSEY_PALETTES, jerseyForFranchise } from './jersey-palettes.js';

describe('jersey palettes', () => {
  it('covers every franchise with distinct home and away fabric', () => {
    const ids = Object.keys(JERSEY_PALETTES);
    expect(ids.length).toBe(30);
    for (const id of ids) {
      const palette = JERSEY_PALETTES[id];
      expect(palette).toBeDefined();
      expect(palette?.home).not.toEqual(palette?.away);
    }
  });

  it('resolves a franchise variant and defaults to home', () => {
    expect(jerseyForFranchise('lakers')).toEqual({ r: 0x55, g: 0x25, b: 0x83 });
    expect(jerseyForFranchise('lakers', 'away')).toEqual({ r: 0xfd, g: 0xb9, b: 0x27 });
  });

  it('keeps unsigned or unknown players on the neutral jersey', () => {
    expect(jerseyForFranchise(null)).toBeNull();
    expect(jerseyForFranchise(undefined)).toBeNull();
    expect(jerseyForFranchise('not-a-team')).toBeNull();
  });
});
