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

  test('keeps the hub visible and shows the ticker where the sim controls were', () => {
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
    expect(body).toContain('Season simulation progress');
    expect(body).toContain('sim-tick');
    expect(body).toContain(`G${String(fixture.slot)}`);
    expect(body).toContain('101–93');
    expect(body).toContain('7–3');
    expect(body).toContain('Game day readiness');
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
});
