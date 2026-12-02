import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import HoopLegacyAuditionPanel from './HoopLegacyAuditionPanel.svelte';
import type { HoopLegacyAuditionView } from './hoop-legacy-view.js';

const OUTLOOK: HoopLegacyAuditionView['outlook'] = {
  minutesEstimateLabel: '18–22 min / game (estimate)',
  contractLabel: 'First-round pick · Partial guarantee',
  openingLabel: 'Open job',
  openingDetail: 'The starter is out; the backup job is open.',
  evaluation: [{ label: 'Ball security' }, { label: 'Shot creation' }],
  earnMore: 'Win the trial with ball security and shot creation.',
  ahead: [
    {
      playerId: 'p-1',
      displayName: 'Veteran Guard',
      overall: 79,
      minutesLabel: '28 min / game',
      available: true,
    },
  ],
};

function baseView(overrides: Partial<HoopLegacyAuditionView> = {}): HoopLegacyAuditionView {
  return {
    status: 'none',
    headline: 'Compete for a bigger role',
    detail: 'The staff will judge ball security and shot creation over a short trial.',
    outlook: OUTLOOK,
    actualMinutesLabel: null,
    competitors: OUTLOOK.ahead,
    gamesObserved: 0,
    reviewWindowLabel: 'Review after 3 games',
    evidenceLabel: null,
    performanceLabel: null,
    allowedDecisions: [],
    outcomeLabel: null,
    savedNote: 'Starting commits the trial and sets your workload for the next game.',
    canStart: true,
    canReview: false,
    busy: false,
    error: null,
    ...overrides,
  };
}

function renderPanel(view: HoopLegacyAuditionView): string {
  return render(HoopLegacyAuditionPanel, {
    props: { view, onStart: () => undefined, onReview: () => undefined },
  }).body;
}

describe('HoopLegacyAuditionPanel', () => {
  test('shows the opening, estimate, competitors, and start action when available', () => {
    const body = renderPanel(baseView());

    expect(body).toContain('Compete for a bigger role');
    expect(body).toContain('18–22 min / game (estimate)');
    expect(body).toContain('Open job · The starter is out; the backup job is open.');
    expect(body).toContain('Ball security · Shot creation');
    expect(body).toContain('Who is ahead');
    expect(body).toContain('Veteran Guard');
    expect(body).toContain('Review after 3 games');
    expect(body).toContain('Start rotation trial');
  });

  test('shows committed minutes and only allowed review outcomes at review', () => {
    const body = renderPanel(
      baseView({
        status: 'ready',
        headline: 'Your trial is ready for review',
        actualMinutesLabel: '24.5 min / game (committed)',
        reviewWindowLabel: '3 of 3 games committed · 0 to go',
        evidenceLabel:
          'Over 3 games at 24.5 minutes, the trial produced 1.12x the best competing rate.',
        canStart: false,
        canReview: true,
        allowedDecisions: [
          {
            decision: 'expand',
            label: 'Expand the role',
            note: 'More minutes in the next rotation.',
          },
          {
            decision: 'end',
            label: 'End the trial',
            note: 'Return to the role you held before it.',
          },
        ],
      }),
    );

    expect(body).toContain('24.5 min / game (committed)');
    expect(body).toContain('3 of 3 games committed');
    expect(body).toContain('Expand the role');
    expect(body).toContain('End the trial');
    expect(body).not.toContain('Start rotation trial');
  });

  test('shows a completed outcome without start or review actions', () => {
    const body = renderPanel(
      baseView({
        status: 'completed',
        headline: 'Trial expanded',
        outcomeLabel: 'Expanded · Rotation · 28 min / game',
        actualMinutesLabel: '26 min / game (committed)',
        canStart: false,
        canReview: false,
      }),
    );

    expect(body).toContain('Trial expanded');
    expect(body).toContain('Expanded · Rotation · 28 min / game');
    expect(body).not.toContain('Start rotation trial');
    expect(body).not.toContain('Expand the role');
  });

  test('no-ops start and review for an earlier-season trial', () => {
    const body = renderPanel(
      baseView({
        status: 'expired',
        headline: 'That trial belongs to an earlier season',
        reviewWindowLabel: 'Earlier season',
        canStart: false,
        canReview: false,
      }),
    );

    expect(body).toContain('That trial belongs to an earlier season');
    expect(body).not.toContain('Start rotation trial');
    expect(body).not.toContain('Expand the role');
  });
});
