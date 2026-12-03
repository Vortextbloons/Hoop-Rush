import { describe, expect, test } from 'bun:test';
import type { FullCourtSeasonScore } from '@hoop-rush/data-contracts';
import { createFullCourtSeasonCheckpoint } from '@hoop-rush/engine';
import { render } from 'svelte/server';
import FullCourtSeasonView from './FullCourtSeasonView.svelte';
import { fullCourtSimulationNotice } from './full-court-season-presenter.ts';
import { fullCourtTestSeasonLock } from './full-court-test-support.ts';

const lock = fullCourtTestSeasonLock();
const checkpoint = createFullCourtSeasonCheckpoint(lock);
const userTeamId = lock.season.userTeamId;
const fixture = lock.season.games.find(
  (game) => game.slot === 20 && (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId),
);
if (fixture === undefined) throw new Error('Missing user review fixture');
const score: FullCourtSeasonScore = {
  gameId: fixture.gameId,
  slot: fixture.slot,
  homeTeamId: fixture.homeTeamId,
  awayTeamId: fixture.awayTeamId,
  outcome: {
    kind: 'played',
    homePoints: fixture.homeTeamId === userTeamId ? 101 : 93,
    awayPoints: fixture.awayTeamId === userTeamId ? 101 : 93,
  },
};
const base = {
  lock,
  checkpoint,
  scores: [],
  playoff: null,
  pendingForfeit: false,
  busy: false,
  onAdvance: () => {},
  onStartPlayoffs: () => {},
};

describe('FullCourtSeasonView', () => {
  test('renders play and sim choices in the mobile action bar', () => {
    const { body } = render(FullCourtSeasonView, { props: base });
    expect(body).toContain('Play next game');
    expect(body).toContain('aria-label="Games to simulate"');
    expect(body).toContain('Sim remaining games');
    expect(body).toContain('safe-area-inset-bottom');
  });

  test('keeps the hub visible without the ticker during a sim', () => {
    const { body } = render(FullCourtSeasonView, {
      props: {
        ...base,
        busy: true,
        simulating: true,
        simProgress: { completed: 1, total: 5, latestScore: score, record: { wins: 7, losses: 3 } },
        simTicker: [
          {
            gameId: fixture.gameId,
            slot: fixture.slot,
            opponentTeamId:
              fixture.homeTeamId === userTeamId ? fixture.awayTeamId : fixture.homeTeamId,
            userHome: fixture.homeTeamId === userTeamId,
            scoreLabel: '101–93',
            won: true,
            record: { wins: 7, losses: 3 },
          },
        ],
        onStopAfterGame: () => {},
      },
    });
    expect(body).toContain('Pause');
    expect(body).not.toContain('role="progressbar"');
    expect(body).not.toContain('simulation-ball');
    expect(body).toContain('Game day readiness');
    expect(body).toContain('record-bump');
    expect(body).toContain('data-result="win"');
    expect(body).not.toContain('sim-tick');
    expect(body).not.toContain('Recent simulated results');
    expect(body).not.toContain(`G${String(fixture.slot)}`);
    expect(body).not.toContain('Games to simulate');
  });

  test('renders the scheduled review with actions for rotation and tactics', () => {
    const { body } = render(FullCourtSeasonView, {
      props: {
        ...base,
        checkpoint: { ...checkpoint, completedThroughSlot: 20 },
        scores: [score],
        notice: fullCourtSimulationNotice({ kind: 'review', slot: 20 }, String, String),
        onEditRotation: () => {},
        onEditGamePlan: () => {},
      },
    });
    expect(body).toContain('Games 1–20');
    expect(body).toContain('+8 points');
    expect(body).toContain('Adjust rotation');
    expect(body).toContain('Review tactics');
  });

  test('renders roster stats, moments, and lineup analysis on the Team tab', () => {
    const { body } = render(FullCourtSeasonView, { props: { ...base, section: 'team' } });
    expect(body).toContain('Full Court team stats');
    expect(body).toContain('Notable Moments');
    expect(body).toContain('Player Impact');
    expect(body.indexOf('Full Court lineup lab')).toBeLessThan(body.indexOf('Notable Moments'));
  });

  test('keeps award races on their own tab', () => {
    const props = { ...base, scores: [score] };
    const awardsBody = render(FullCourtSeasonView, {
      props: { ...props, section: 'awards' },
    }).body;
    const teamBody = render(FullCourtSeasonView, { props: { ...props, section: 'team' } }).body;

    expect(awardsBody).toContain('Awards Race');
    expect(teamBody).not.toContain('Awards Race');
  });
});
