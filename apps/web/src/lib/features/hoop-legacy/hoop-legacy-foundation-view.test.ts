import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import HoopLegacyFoundationView from './HoopLegacyFoundationView.svelte';
import {
  hoopLegacyFinalLabel,
  hoopLegacyWinner,
  type HoopLegacyFixtureView,
  type HoopLegacyViewState,
} from './hoop-legacy-view.js';

const UNIVERSE = {
  id: 'universe-modern-2025',
  name: 'Modern League',
  seasonLabel: '2025–26',
  teamCount: 30,
  savedAtLabel: 'Saved just now',
} as const;

const FIXTURE: HoopLegacyFixtureView = {
  id: 'fixture-1',
  label: 'Game 1 of 82',
  away: { id: 'den', label: 'Denver Nuggets', abbreviation: 'DEN' },
  home: { id: 'bos', label: 'Boston Celtics', abbreviation: 'BOS' },
};

const NEXT_FIXTURE: HoopLegacyFixtureView = {
  id: 'fixture-2',
  label: 'Game 2 of 82',
  away: { id: 'gsw', label: 'Golden State Warriors', abbreviation: 'GSW' },
  home: { id: 'lal', label: 'Los Angeles Lakers', abbreviation: 'LAL' },
};

function renderState(state: HoopLegacyViewState): string {
  return render(HoopLegacyFoundationView, {
    props: {
      state,
      onCreateUniverse: () => undefined,
      onSimulate: () => undefined,
      onReloadUniverse: () => undefined,
      onAbandonRun: () => undefined,
      onRetry: () => undefined,
    },
  }).body;
}

describe('HoopLegacyFoundationView', () => {
  test('launch invites the player to create the modern universe', () => {
    const body = renderState({ phase: 'launch' });

    expect(body).toContain('Start your universe');
    expect(body).toContain('A 30-team league, ready to run.');
    expect(body).toContain('30 modern franchises');
    expect(body).toContain('82 games per team');
    expect(body).toContain('Create universe');
    expect(body).not.toContain('Simulate game');
  });

  test('loading announces progress without showing stale actions', () => {
    const body = renderState({ phase: 'loading' });

    expect(body).toContain('Opening your universe');
    expect(body).toContain('role="status"');
    expect(body).toContain('aria-busy="true"');
    expect(body).not.toContain('Create universe');
    expect(body).not.toContain('Simulate game');
  });

  test('ready shows the saved universe identity, real team labels, and the fixture', () => {
    const body = renderState({
      phase: 'ready',
      universe: UNIVERSE,
      fixture: FIXTURE,
    });

    expect(body).toContain('The league is ready');
    expect(body).toContain('data-universe-id="universe-modern-2025"');
    expect(body).toContain('Modern League');
    expect(body).toContain('2025–26');
    expect(body).toContain('30 teams');
    expect(body).toContain('Game 1 of 82');
    expect(body).toContain('Denver Nuggets');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('DEN');
    expect(body).toContain('BOS');
    expect(body).toContain('Simulate game');
    expect(body).toContain('Reload saved universe');
  });

  test('simulating locks the action and reports progress', () => {
    const body = renderState({
      phase: 'simulating',
      universe: UNIVERSE,
      fixture: FIXTURE,
      progress: { completed: 1, total: 2 },
    });

    expect(body).toContain('Simulating');
    expect(body).toContain('aria-valuenow="1"');
    expect(body).toContain('aria-valuemax="2"');
    expect(body).toContain('Simulating game…');
    expect(body).toContain('disabled');
    expect(body).not.toContain('Simulate game</button>');
    expect(body).not.toContain('Reload saved universe');
  });

  test('saved renders the input score, winner, and the next fixture action', () => {
    const body = renderState({
      phase: 'saved',
      universe: UNIVERSE,
      fixture: FIXTURE,
      score: { home: 112, away: 108 },
      nextFixture: NEXT_FIXTURE,
    });

    expect(body).toContain('Result saved');
    expect(body).toContain('Latest result');
    expect(body).toContain('Final');
    expect(body).toContain('112');
    expect(body).toContain('108');
    expect(body).toContain('Boston Celtics win');
    expect(body).toContain('Saved locally');
    expect(body).toContain('Saved just now');
    expect(body).toContain('Simulate next game');
    expect(body).toContain('Reload saved universe');
    expect(body).toContain('Golden State Warriors');
    expect(body).toContain('Los Angeles Lakers');
  });

  test('saved without a next fixture falls back to reloading the universe', () => {
    const body = renderState({
      phase: 'saved',
      universe: UNIVERSE,
      fixture: FIXTURE,
      score: { home: 108, away: 112, overtimePeriods: 1 },
      nextFixture: null,
    });

    expect(body).toContain('Final / OT');
    expect(body).toContain('Denver Nuggets win');
    expect(body).toContain('112–108');
    expect(body).toContain('Reload saved universe');
    expect(body).not.toContain('Simulate next game');
  });

  test('render is stable when the same saved universe is reloaded', () => {
    const state = {
      phase: 'saved',
      universe: UNIVERSE,
      fixture: FIXTURE,
      score: { home: 112, away: 108 },
      nextFixture: null,
    } as const;

    const first = renderState(state);
    const second = renderState(state);

    expect(first).toBe(second);
    expect(first).toContain('data-universe-id="universe-modern-2025"');
    expect(first).toContain('112');
    expect(first).toContain('108');
  });

  test('recoverable error offers retry and reload', () => {
    const body = renderState({
      phase: 'error',
      message: 'The scheduled fixture could not be read.',
      recoverable: true,
    });

    expect(body).toContain('Universe unavailable');
    expect(body).toContain('The scheduled fixture could not be read.');
    expect(body).toContain('role="alert"');
    expect(body).toContain('Try again');
    expect(body).toContain('Reload saved universe');
    expect(body).not.toContain('Simulate game');
  });

  test('unrecoverable error offers reload and abandon actions', () => {
    const body = renderState({
      phase: 'error',
      message: 'This universe was saved with an unsupported ruleset.',
      recoverable: false,
    });

    expect(body).toContain('This universe was saved with an unsupported ruleset.');
    expect(body).not.toContain('Try again');
    expect(body).toContain('Reload saved universe');
    expect(body).toContain('Abandon run');
  });

  test('derives final labels and winners from the input score', () => {
    expect(hoopLegacyWinner({ home: 112, away: 108 })).toBe('home');
    expect(hoopLegacyWinner({ home: 108, away: 112 })).toBe('away');
    expect(hoopLegacyWinner({ home: 108, away: 108 })).toBe('tie');
    expect(hoopLegacyFinalLabel({ home: 112, away: 108 })).toBe('Final');
    expect(hoopLegacyFinalLabel({ home: 112, away: 108, overtimePeriods: 1 })).toBe('Final / OT');
    expect(hoopLegacyFinalLabel({ home: 112, away: 108, overtimePeriods: 2 })).toBe('Final / 2OT');
  });
});
