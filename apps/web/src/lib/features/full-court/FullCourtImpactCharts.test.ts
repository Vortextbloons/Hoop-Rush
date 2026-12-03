import { describe, expect, it } from 'bun:test';
import { render } from 'svelte/server';
import FullCourtImpactCharts from './FullCourtImpactCharts.svelte';

describe('FullCourtImpactCharts', () => {
  it('renders signed impact, box production and on-court form', () => {
    const { body } = render(FullCourtImpactCharts, {
      props: {
        index: 3.3,
        offense: 5.1,
        defense: -1.8,
        factors: [{ key: 'shooting', label: 'Scoring efficiency', percentile: 92 }],
        form: [4, 9, -2],
      },
    });
    expect(body).toContain('+3.3');
    expect(body).toContain('+5.1');
    expect(body).toContain('−1.8');
    expect(body).toContain('Offense');
    expect(body).toContain('Defense');
    expect(body).toContain('Scoring efficiency');
    expect(body).toContain('92%');
    expect(body).toContain('On-court net rating by game');
  });

  it('omits production and form when there is no sample', () => {
    const { body } = render(FullCourtImpactCharts, {
      props: { index: 0, offense: 0, defense: 0, factors: [], form: [] },
    });
    expect(body).not.toContain('Box-score production');
    expect(body).not.toContain('On-court net rating by game');
  });
});
