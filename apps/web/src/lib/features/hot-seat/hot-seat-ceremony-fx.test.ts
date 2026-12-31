import { describe, expect, test } from 'bun:test';
import {
  AWARD_CONFETTI,
  BURST_SPARKS,
  ENVELOPE_SPARKS,
  HIGHLIGHT_CONFETTI,
  RISING_EMBERS,
} from './hot-seat-awards-night-fx.ts';
import { SPARKS, ordinal, pickTierLabel } from './hot-seat-draft-pick-theater.ts';

describe('hot seat ceremony fx', () => {
  test('keeps award night particle arrays deterministic', () => {
    expect(AWARD_CONFETTI).toHaveLength(20);
    expect(HIGHLIGHT_CONFETTI).toHaveLength(12);
    expect(BURST_SPARKS).toHaveLength(16);
    expect(RISING_EMBERS).toHaveLength(12);
    expect(ENVELOPE_SPARKS).toHaveLength(7);
    expect(AWARD_CONFETTI[0]).toEqual({
      x: 4,
      delay: 0,
      duration: 2200,
      rotate: 260,
      drift: -26,
      tone: 'gold',
      shape: 'shard',
    });
    expect(HIGHLIGHT_CONFETTI[11]).toEqual({
      x: 80,
      delay: 620,
      duration: 2700,
      rotate: -350,
      drift: -24,
      tone: 'white',
      shape: 'rect',
    });
    expect(BURST_SPARKS[15]).toEqual({
      dx: '-120px',
      dy: '-100px',
      rotate: '700deg',
      delay: '150ms',
      duration: 1060,
      tone: 'gold',
      shape: 'streamer',
    });
    expect(RISING_EMBERS[11]).toEqual({
      x: 96,
      delay: 250,
      duration: 3300,
      drift: 12,
      size: 3,
      tone: 'white',
    });
    expect(ENVELOPE_SPARKS[6]).toEqual({
      x: -1,
      y: 54,
      size: 0.36,
      delay: 800,
      duration: 2500,
    });
  });

  test('keeps draft pick theater sparks deterministic', () => {
    expect(SPARKS).toHaveLength(14);
    expect(SPARKS[0]).toEqual({
      sx: '-88px',
      sy: '-74px',
      rot: '-52deg',
      delay: '0ms',
      dur: '1100ms',
      tone: 'gold',
    });
    expect(SPARKS[13]).toEqual({
      sx: '-100px',
      sy: '-120px',
      rot: '74deg',
      delay: '235ms',
      dur: '1200ms',
      tone: 'gold',
    });
  });

  test('formats draft pick ordinals with teen exceptions', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 14, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '14th',
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
    ]);
  });

  test('labels draft pick tiers at boundaries', () => {
    expect(pickTierLabel(1)).toBe('No. 1 overall');
    expect(pickTierLabel(2)).toBe('Top-four pick');
    expect(pickTierLabel(4)).toBe('Top-four pick');
    expect(pickTierLabel(5)).toBe('Lottery pick');
    expect(pickTierLabel(14)).toBe('Lottery pick');
    expect(pickTierLabel(15)).toBe('First-round pick');
  });
});
