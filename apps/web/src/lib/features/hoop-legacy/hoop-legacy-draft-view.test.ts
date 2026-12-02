import { describe, expect, test } from 'bun:test';
import { buildManifest } from '@hoop-rush/test-fixtures';
import { render } from 'svelte/server';
import HoopLegacyDraftView from './HoopLegacyDraftView.svelte';
import type { HoopLegacyDraftViewProps } from './hoop-legacy-draft-view.js';

const MANIFEST = buildManifest();

const BASE_PROPS: HoopLegacyDraftViewProps = {
  manifest: MANIFEST,
  leagueLabel: '1990s · 1999-00',
  prospect: {
    displayName: 'Malachi Rivers',
    overall: 78,
    age: 19,
    positionLabel: 'Shooting guard',
    archetypeLabel: 'Secondary creator',
    portrait: { src: null, alt: null, initials: 'MR' },
  },
  outcome: {
    kind: 'undrafted',
    headline: 'Your name is still on the board',
    detail: 'No team called your name in the 60 picks.',
    pickLabel: null,
    team: null,
  },
  readout: null,
  scouting: {
    status: 'live',
    statusLabel: 'Live',
    draftRange: { low: 48, high: 60 },
    potentialRange: { low: 80, high: 88 },
    strengths: ['Playmaking'],
    weaknesses: ['Poor rebounding'],
    comparisons: [],
    outlook: 'A secondary creator who needs a defined role.',
  },
  offers: [
    {
      franchiseId: 'celtics',
      team: {
        id: 'celtics',
        label: 'Boston Celtics',
        abbreviation: 'BOS',
        teamExternalId: '1610612738',
        logoCandidates: [],
      },
      contractKind: 'two-way',
      contractLabel: 'Two-way contract',
      teamFit: 74,
      roleLabel: 'Bench role',
      minutesLabel: '10 min / game',
    },
    {
      franchiseId: 'knicks',
      team: {
        id: 'knicks',
        label: 'New York Knicks',
        abbreviation: 'NYK',
        teamExternalId: '1610612752',
        logoCandidates: [],
      },
      contractKind: 'training-camp',
      contractLabel: 'Training-camp invite',
      teamFit: 61,
      roleLabel: 'Reserve role',
      minutesLabel: '6 min / game',
    },
  ],
  classSize: 75,
  pickCount: 60,
  onSign: () => undefined,
  onContinue: () => undefined,
  onRetry: () => undefined,
};

function renderDraft(overrides: Partial<HoopLegacyDraftViewProps> = {}): string {
  return render(HoopLegacyDraftView, {
    props: { ...BASE_PROPS, ...overrides },
  }).body;
}

describe('HoopLegacyDraftView', () => {
  test('shows the undrafted outcome and the stored contract offers', () => {
    const body = renderDraft();

    expect(body).toContain('Your name is still on the board');
    expect(body).toContain('Malachi Rivers');
    expect(body).toContain('Two-way contract');
    expect(body).toContain('Training-camp invite');
    expect(body).toContain('Boston Celtics');
    expect(body).toContain('New York Knicks');
    expect(body).toContain('Team fit 74');
    expect(body).toContain('Sign with the Boston Celtics');
    expect(body).toContain('75 prospects · 60 picks');
  });

  test('shows a drafted team, pick, and the next action', () => {
    const body = renderDraft({
      outcome: {
        kind: 'drafted',
        headline: 'Drafted by the Boston Celtics',
        detail: 'Round 1, pick 12. Your first NBA roster spot is on the board.',
        pickLabel: 'Round 1 · Pick 12',
        team: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
      },
      offers: [],
    });

    expect(body).toContain('Drafted by the Boston Celtics');
    expect(body).toContain('Round 1 · Pick 12');
    expect(body).toContain('Go to career home');
    expect(body).not.toContain('Choose a contract');
  });

  test('keeps a saved-offer retry visible and usable', () => {
    const body = renderDraft({
      error: { message: 'The local save did not finish.', recoverable: true },
    });

    expect(body).toContain('Draft night stopped');
    expect(body).toContain('The local save did not finish.');
    expect(body).toContain('Try again');
    expect(body).toContain('role="alert"');
  });

  test('shows the saved outlook with estimate labels and the players ahead', () => {
    const body = renderDraft({
      outcome: {
        kind: 'drafted',
        headline: 'Drafted by the Boston Celtics',
        detail: 'Round 1, pick 25. Your first NBA roster spot is on the board.',
        pickLabel: 'Round 1 · Pick 25',
        team: { id: 'celtics', label: 'Boston Celtics', abbreviation: 'BOS' },
      },
      offers: [],
      readout: {
        whyLabel: 'Why Boston Celtics picked you',
        whyDetail: 'Readiness 78 · Team fit 74 · Round 1 · Pick 25',
        outlook: {
          minutesEstimateLabel: '22–26 min / game (estimate)',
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
        },
      },
    });

    expect(body).toContain('Why Boston Celtics picked you');
    expect(body).toContain('22–26 min / game (estimate)');
    expect(body).toContain('First-round pick · Partial guarantee');
    expect(body).toContain('Who is ahead');
    expect(body).toContain('Veteran Guard');
    expect(body).toContain('28 min / game');
    expect(body).toContain('Ball security · Shot creation');
    expect(body).toContain('Minutes and roles are estimates');
  });
});
