import { describe, expect, test } from 'bun:test';
import type { FullCourtAwardsBoard, FullCourtPlayerSeasonRow } from '@hoop-rush/engine';
import { render } from 'svelte/server';
import FullCourtReportStats from './FullCourtReportStats.svelte';

const row: FullCourtPlayerSeasonRow = {
  playerId: 'p-1',
  displayName: 'Alex Star',
  positions: ['SG'],
  teamId: 'lakers',
  teamName: 'Lakers',
  games: 82,
  starts: 82,
  minutes: 2400,
  mpg: 29.3,
  ppg: 24.5,
  rpg: 6.1,
  apg: 5.2,
  spg: 1.2,
  bpg: 0.4,
  topg: 2.1,
  tpmPg: 2.5,
  fgPct: 48.2,
  tpPct: 38.1,
  ftPct: 84,
  tsPct: 58.4,
  points: 2009,
  rebounds: 500,
  offRebounds: 60,
  defRebounds: 440,
  assists: 426,
  steals: 98,
  blocks: 33,
  turnovers: 172,
  fouls: 190,
  fgm: 720,
  fga: 1494,
  tpm: 205,
  tpa: 538,
  ftm: 364,
  fta: 433,
  gameScorePg: 17.2,
};

const awards = {
  hasPlayerStats: false,
  regularComplete: true,
  mvp: { id: 'mvp', title: 'MVP', subtitle: 'Most Valuable', winner: null, finalists: [] },
  dpoy: { id: 'dpoy', title: 'DPOY', subtitle: 'Defender', winner: null, finalists: [] },
  sixthMan: { id: 'sixth-man', title: 'Sixth Man', subtitle: 'Bench', winner: null, finalists: [] },
  scoringChamp: {
    id: 'scoring-champ',
    title: 'Scoring',
    subtitle: 'Points',
    winner: null,
    finalists: [],
  },
  finalsMvp: {
    id: 'finals-mvp',
    title: 'Finals MVP',
    subtitle: 'June',
    winner: null,
    finalists: [],
  },
  allLeagueFirst: [],
  allLeagueSecond: [],
  leaders: { scoring: [], rebounding: [], assists: [], steals: [], blocks: [], threes: [] },
} as unknown as FullCourtAwardsBoard;

describe('FullCourtReportStats', () => {
  test('renders the saved roster through the shared player stats section', () => {
    const body = render(FullCourtReportStats, {
      props: {
        awards,
        rosterStats: [row],
        userTeamId: 'lakers',
        standings: { west: [], east: [], qualifiedTeamIds: [] },
      },
    }).body;

    expect(body).toContain('Season averages');
    expect(body).toContain('ui-stats-section');
    expect(body).toContain('Alex Star');
    expect(body).toContain('SG · 82 starts');
    expect(body).toContain('MPG');
    expect(body).toContain('FG%');
    expect(body).toContain('48.2%');
  });
});
