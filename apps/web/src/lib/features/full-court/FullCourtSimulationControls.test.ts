import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import FullCourtSimulationControls from './FullCourtSimulationControls.svelte';

const base = {
  controls: {
    primary: null,
    secondary: [],
    status: 'Simulation in progress…',
  },
  busy: true,
  simulating: true,
  simProgress: { completed: 2, total: 105 },
  stopRequested: false,
  pendingForfeit: false,
  notice: null,
  onAdvance: () => {},
  onStartPlayoffs: () => {},
  onStopAfterGame: () => {},
};

describe('FullCourtSimulationControls', () => {
  for (const phase of ['regular', 'playoff'] as const) {
    test(`omits progress bar, games count, and basketball icon during ${phase} sim`, () => {
      const { body } = render(FullCourtSimulationControls, {
        props: {
          ...base,
          phase,
        },
      });
      expect(body).toContain('Pause');
      expect(body).toContain('Simulation in progress…');
      expect(body).not.toContain('role="progressbar"');
      expect(body).not.toContain('Simulating 2 of 105 games');
      expect(body).not.toContain('simulation-ball');
    });
  }
});
