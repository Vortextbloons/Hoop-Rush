import { describe, expect, test } from 'bun:test';
import {
  FULL_COURT_COACHING_SCHEMA_VERSION,
  commandIdSchema,
  fullCourtCreateDraftCommandSchema,
  fullCourtDraftStateSchema,
  idSchema,
  seedSchema,
  type FullCourtDraftState,
  type FullCourtReportTarget,
} from '@hoop-rush/data-contracts';
import {
  applyFullCourtCommand,
  createEngineContext,
  createFullCourtDraftState,
  fullCourtDraftIndexOf,
  fullCourtSalaryDollarsOf,
  fullCourtTrainingCampSeed,
  simulateFullCourtTrainingCamp,
  type FullCourtCatalogIndex,
  type FullCourtRegularSeason,
} from '@hoop-rush/engine';
import { buildCapRushTestCatalog, capRushTestCatalogSource } from '@hoop-rush/test-fixtures';
import { render } from 'svelte/server';
import FullCourtWarRoom from './FullCourtWarRoom.svelte';
import type { FullCourtMatchupEditorContext } from './full-court-matchup-presenter.ts';
import { fullCourtTestSeasonLock } from './full-court-test-support';

const MIN_ROSTER = 6;

function completeDraft(
  index: FullCourtCatalogIndex,
  seed: FullCourtDraftState,
): FullCourtDraftState {
  const players = [...index.catalog.candidates]
    .sort((left, right) => fullCourtSalaryDollarsOf(left) - fullCourtSalaryDollarsOf(right))
    .slice(0, MIN_ROSTER);
  const picks = players.map((player, pickOrdinal) => ({
    pickOrdinal,
    player,
    salaryDollars: fullCourtSalaryDollarsOf(player),
  }));
  return fullCourtDraftStateSchema.parse({
    ...seed,
    stage: 'complete',
    picks,
    spending: picks.map((pick, ordinal) => ({
      entryId: `fcs-${String(ordinal).padStart(32, '0')}`,
      kind: 'salary',
      dollars: pick.salaryDollars,
      commandId: commandIdSchema.parse(`cmd-war-locked-${String(ordinal)}`),
      playerVersionId: pick.player.playerVersionId,
    })),
  });
}

function setup(): {
  index: FullCourtCatalogIndex;
  draft: FullCourtDraftState;
  season: FullCourtRegularSeason;
  nextFilmTarget: { kind: 'opponent-film'; gameId: string; opponentTeamId: string };
} {
  const catalog = buildCapRushTestCatalog();
  const source = capRushTestCatalogSource(catalog);
  const index = fullCourtDraftIndexOf(catalog, source);
  const seed = createFullCourtDraftState(
    fullCourtCreateDraftCommandSchema.parse({
      command: 'create-full-court-draft',
      commandId: commandIdSchema.parse('cmd-war-room'),
      runId: idSchema.parse('run-war-room'),
      runSeed: seedSchema.parse('abc123def4567890'),
      variant: 'standard',
      catalog: source,
    }),
    index,
    { pool: 'open' },
  );
  const season = fullCourtTestSeasonLock().season;
  const fixture = season.games.find(
    (game) =>
      game.slot === 1 &&
      (game.homeTeamId === season.userTeamId || game.awayTeamId === season.userTeamId),
  );
  if (fixture === undefined) throw new Error('missing first Full Court fixture');
  const opponentTeamId =
    fixture.homeTeamId === season.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
  return {
    index,
    draft: completeDraft(index, seed),
    season,
    nextFilmTarget: {
      kind: 'opponent-film',
      gameId: fixture.gameId,
      opponentTeamId,
    },
  };
}

function buy(
  index: FullCourtCatalogIndex,
  state: FullCourtDraftState,
  target: FullCourtReportTarget,
  label: string,
): FullCourtDraftState {
  // New runs gate purchases on the seeded offer; tests stage the target into it.
  const offers =
    state.perkOffers === undefined
      ? undefined
      : [target.kind, ...state.perkOffers.filter((kind) => kind !== target.kind)].slice(0, 4);
  const offered =
    offers === undefined
      ? state
      : fullCourtDraftStateSchema.parse({
          ...state,
          perkOffers: offers,
        });
  return applyFullCourtCommand(
    offered,
    {
      command: 'purchase-full-court-report',
      commandId: commandIdSchema.parse(`cmd-war-${label}`),
      runId: state.runId,
      expectedRevision: state.revision,
      target,
    },
    { index },
  ).state;
}

function renderWarRoom(input: {
  draft: FullCourtDraftState;
  season: FullCourtRegularSeason;
  practiceOpen?: boolean;
  practice?: ReturnType<typeof simulateFullCourtTrainingCamp> | null;
  matchupContext?: FullCourtMatchupEditorContext | null;
  filmCreditAvailable?: boolean;
}): string {
  return render(FullCourtWarRoom, {
    props: {
      draft: input.draft,
      season: input.season,
      busy: false,
      practiceOpen: input.practiceOpen ?? false,
      practice: input.practice ?? null,
      matchupContext: input.matchupContext ?? null,
      filmCreditAvailable: input.filmCreditAvailable ?? false,
      onRunPractice: () => undefined,
    },
  }).body;
}

describe('FullCourtWarRoom', () => {
  test('shows roster fit, training camp, and league opponent film as setup-only perks', () => {
    const { draft, season } = setup();
    const body = renderWarRoom({ draft, season });

    expect(body).toContain('aria-label="Full Court War Room roster fit"');
    expect(body).toContain('aria-label="Full Court War Room opponent film"');
    expect(body).toContain('Locked roster fit');
    expect(body).toContain('League opponent film');
    expect(body).toContain('Not purchased');
    expect(body).not.toContain('Buy roster fit');
    expect(body).not.toContain('Buy opponent film');
    expect(body).not.toContain('Book training camp');
  });

  test('reveals owned roster fit strengths and league opponent weaknesses from the setup reports', () => {
    const { index, draft, season } = setup();
    const purchased = buy(
      index,
      buy(index, draft, { kind: 'lineup-fit' }, 'fit'),
      { kind: 'opponent-film' },
      'film',
    );
    const body = renderWarRoom({ draft: purchased, season });

    expect(body).toContain('Owned');
    expect(body).toContain('aria-label="Roster strengths"');
    expect(body).toContain('OVR');
    expect(body).not.toContain('Buy opponent film');
  });

  test('shows training camp as not purchased until the setup perk is owned', () => {
    const { draft, season } = setup();
    const body = renderWarRoom({ draft, season, practiceOpen: true });

    expect(body).toContain('aria-label="Full Court War Room training camp"');
    expect(body).toContain('Not purchased at run setup.');
    expect(body).not.toContain('Book training camp');
  });

  test('shows the practice rotation, bench usage, and fatigue after camp is set up', () => {
    const { index, draft, season, nextFilmTarget } = setup();
    const purchased = buy(index, draft, { kind: 'training-camp' }, 'camp');
    const practice = simulateFullCourtTrainingCamp(
      season,
      {
        seed: fullCourtTrainingCampSeed(season.runSeed, 'fcs-training-camp-report'),
        opponentTeamId: nextFilmTarget.opponentTeamId,
      },
      createEngineContext(),
    );
    const body = renderWarRoom({
      draft: purchased,
      season,
      practiceOpen: true,
      practice,
    });

    expect(body).toContain('Booked');
    expect(body).toContain('aria-label="Practice summary"');
    expect(body).toContain('Scrimmage · not official');
    expect(body).toContain('Run scrimmage again');
    expect(body).toContain('Pull random');
    expect(body).toContain('Bench:');
    expect(body).toContain('Fatigue:');
    expect(body).toContain(practice.rotation[0]?.displayName ?? '');
    expect(body).not.toContain('Book training camp');
  });

  test('shows per-fixture defensive matchups in the War Room only when a next fixture exists', () => {
    const { draft, season, nextFilmTarget } = setup();
    const userTeam = season.teams.find((team) => team.teamId === season.userTeamId);
    const opponentTeam = season.teams.find((team) => team.teamId === nextFilmTarget.opponentTeamId);
    if (userTeam === undefined || opponentTeam === undefined) {
      throw new Error('missing teams for War Room matchup test');
    }
    const matchupContext: FullCourtMatchupEditorContext = {
      fixture: {
        gameId: nextFilmTarget.gameId,
        phase: 'regular',
        label: 'Game 1 of 82',
        dayOffset: 1,
        homeTeamId: userTeam.teamId,
        awayTeamId: opponentTeam.teamId,
        userSide: 'home',
        opponentTeamId: opponentTeam.teamId,
      },
      userTeam,
      opponentTeam,
      userHealth: null,
      opponentHealth: null,
      restingPlayerIds: [],
      coachingPlan: {
        schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
        tactics: { pace: 'balanced', offense: 'balanced', defense: 'balanced' },
      },
      assignments: [],
      forGameId: null,
      forOpponentId: null,
    };

    expect(renderWarRoom({ draft, season, matchupContext: null })).not.toContain(
      'aria-label="Full Court defensive matchups"',
    );
    const withMatchups = renderWarRoom({ draft, season, matchupContext });
    expect(withMatchups).toContain('aria-label="Full Court defensive matchups"');
    expect(withMatchups).toContain('Defensive matchups');
  });

  test('renders the Film Room and Front Office panels with credit state', () => {
    const { index, draft, season } = setup();
    const purchased = buy(index, draft, { kind: 'opponent-film' }, 'film-panel');
    const body = renderWarRoom({ draft: purchased, season, filmCreditAvailable: true });
    expect(body).toContain('aria-label="Full Court War Room film room"');
    expect(body).toContain('aria-label="Full Court War Room front office"');
    expect(body).toContain('Credit ready');
    expect(body).toContain('Front Office');
  });
});
