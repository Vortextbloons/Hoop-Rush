import { describe, expect, it } from 'bun:test';
import { buildPlayerPositions } from '../pools/positions.ts';
import { positionGroupForSource, primaryPositionForSource } from './normalize.ts';

describe('primaryPositionForSource', () => {
  it('keeps detailed labels exact', () => {
    expect(primaryPositionForSource('PG')).toBe('PG');
    expect(primaryPositionForSource('SG')).toBe('SG');
    expect(primaryPositionForSource('SF')).toBe('SF');
    expect(primaryPositionForSource('PF')).toBe('PF');
    expect(primaryPositionForSource('C')).toBe('C');
  });

  it('falls back to the first detailed position of a broad group', () => {
    // Broad labels carry no PG-vs-SG or SF-vs-PF evidence; only the group is
    // reliable, so these representatives are a legacy fallback.
    expect(primaryPositionForSource('G')).toBe('PG');
    expect(primaryPositionForSource('F')).toBe('SF');
  });

  it('takes the primary position from the first token of hyphenated labels', () => {
    expect(primaryPositionForSource('G-F')).toBe('PG');
    expect(primaryPositionForSource('F-G')).toBe('SF');
    expect(primaryPositionForSource('F-C')).toBe('SF');
    expect(primaryPositionForSource('C-F')).toBe('C');
    expect(primaryPositionForSource('G-C')).toBe('PG');
    expect(primaryPositionForSource('C-G')).toBe('C');
    expect(primaryPositionForSource('G-F-C')).toBe('PG');
    expect(primaryPositionForSource('F-G-C')).toBe('SF');
  });

  it('falls back to SF for unknown and empty labels', () => {
    expect(primaryPositionForSource('')).toBe('SF');
    expect(primaryPositionForSource('X')).toBe('SF');
  });
});

describe('positionGroupForSource', () => {
  it('reports the group of the first token', () => {
    expect(positionGroupForSource('G')).toBe('G');
    expect(positionGroupForSource('SG')).toBe('G');
    expect(positionGroupForSource('F-G')).toBe('F');
    expect(positionGroupForSource('G-F')).toBe('G');
    expect(positionGroupForSource('C-F')).toBe('C');
    expect(positionGroupForSource('PF')).toBe('F');
    expect(positionGroupForSource('C')).toBe('C');
  });
});

describe('buildPlayerPositions', () => {
  it('assigns the primary from the peak label first token, eligibility unchanged', () => {
    const { record } = buildPlayerPositions({
      careerLabels: ['F-G'],
      peakPrimary: 'F-G',
      peakSecondary: [],
    });
    expect(record.primary).toBe('SF');
    expect(record.playable).toEqual(['PF', 'PG', 'SF', 'SG']);
  });

  it('assigns a center primary for a C-F peak label', () => {
    const { record } = buildPlayerPositions({
      careerLabels: ['C-F'],
      peakPrimary: 'C-F',
      peakSecondary: [],
    });
    expect(record.primary).toBe('C');
    expect(record.playable).toEqual(['C', 'PF', 'SF']);
  });

  it('still lets an explicit override win over the label', () => {
    const { record } = buildPlayerPositions({
      careerLabels: ['F'],
      peakPrimary: 'F',
      peakSecondary: [],
      override: { primary: 'PF', secondary: ['C'] },
    });
    expect(record.primary).toBe('PF');
    expect(record.playable).toEqual(['C', 'PF']);
  });
});
