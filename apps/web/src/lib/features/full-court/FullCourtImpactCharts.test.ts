import { describe, expect, it } from 'bun:test';
import { render } from 'svelte/server';
import FullCourtImpactCharts from './FullCourtImpactCharts.svelte';
import { fullCourtImpactView } from './full-court-impact-view.ts';
import type { FullCourtImpactRow } from '@hoop-rush/engine';

const row: FullCourtImpactRow = {
  player: { playerId: 'luka', displayName: 'Luka Dončić' },
  games: 77,
  possessions: 3200,
  sampleMet: true,
  index: 82,
  offense: 91,
  defense: 64,
  twoWay: 76,
  context: 71,
  offensiveRapm: 5.1,
  defensiveRapm: 1.8,
  factors: [
    { key: 'oshooting', label: 'Shooting', percentile: 92, delta: 3.4 },
    { key: 'oball', label: 'Ball security', percentile: 61, delta: -0.3 },
    { key: 'orebound', label: 'Second chances', percentile: 70, delta: 1.1 },
    { key: 'dshooting', label: 'Points allowed', percentile: 66, delta: -2.2 },
    { key: 'dturnover', label: 'Disruption', percentile: 58, delta: 0.4 },
    { key: 'drebound', label: 'Defensive glass', percentile: 74, delta: 1.6 },
  ],
  form: [4, 9, -2, 12, 7, 3],
  summary: 'Lineup-adjusted offense grades elite and defense strong.',
};

describe('FullCourtImpactCharts', () => {
  it('renders the gauge, radar, six-factor bars, and game form', () => {
    const view = fullCourtImpactView(row);
    const { body } = render(FullCourtImpactCharts, {
      props: {
        index: view.index,
        offense: view.offense,
        defense: view.defense,
        twoWay: view.twoWay,
        factors: view.factors,
        form: view.form,
      },
    });
    expect(body).toContain('Impact index 82 out of 100');
    expect(body).not.toContain('>IMPACT<');
    expect(body).toContain('Offense');
    expect(body).toContain('Defense');
    expect(body).toContain('Two-way');
    expect(body).toContain('Impact profile');
    expect(body).toContain('Six factors vs league');
    expect(body).toContain('Shooting');
    expect(body).toContain('Defensive glass');
    expect(body).toContain('Game-by-game net rating');
  });

  it('omits the radar and form when there is no sample', () => {
    const { body } = render(FullCourtImpactCharts, {
      props: { index: 50, offense: 50, defense: 50, twoWay: 50, factors: [], form: [] },
    });
    expect(body).not.toContain('Impact profile');
    expect(body).not.toContain('Game-by-game net rating');
    expect(body).not.toContain('>IMPACT<');
  });
});
